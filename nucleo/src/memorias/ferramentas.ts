/**
 * As ferramentas da memória para os agentes internos e externos (M12-01, regra 12, decisão 0120): lembrar,
 * buscar_memoria e esquecer. As travas de escopo ficam aqui:
 * - o atendimento grava e busca só no contato da conversa, e o que grava é "não verificado" (veio do cliente);
 * - empresa e área só com uma pessoa da equipe por trás e sem texto de outros lido na execução;
 * - pessoa: só sobre quem pediu; agente: só o próprio; contato: só um que quem pediu e o responsável alcançam.
 */
import {
  conferirEntradaDeLembrar,
  type EntradaDeBuscarMemoria,
  type EntradaDeLembrar,
  MEMORIAS_NA_BUSCA,
  type OrigemDaMemoria,
} from "@mago-os/contratos";
import type pg from "pg";
import { auditar, type DadosDoEvento } from "../auditoria/registrar.ts";
import { condicaoDosContatos, quemOlhaContatos } from "../contatos/servico.ts";
import { comEmpresa } from "../empresa.ts";
import type { PermissoesNaEmpresa } from "../permissoes/verificar.ts";
import { acharPeriodo } from "../vetores/datas.ts";
import { areasDaPessoa } from "./contexto.ts";
import { ligadosDoContato } from "./ligacoes.ts";
import {
  type AlcanceDasMemorias,
  apagarMemoria,
  buscarMemoria,
  eAdministradorOuGestor,
  gravarMemoria,
  listarMemorias,
  mudarMemoria,
  paraAchada,
  type QuemMexe,
  RecusaDaMemoria,
} from "./servico.ts";

export const FERRAMENTAS_DA_MEMORIA = ["lembrar", "buscar_memoria", "esquecer"] as const;
export type FerramentaDaMemoria = (typeof FERRAMENTAS_DA_MEMORIA)[number];

export const eFerramentaDaMemoria = (nome: string): nome is FerramentaDaMemoria =>
  (FERRAMENTAS_DA_MEMORIA as readonly string[]).includes(nome);

export interface ContextoDaMemoria {
  poolApp: pg.Pool;
  empresaId: string;
  agenteId: string;
  /** O atendimento (conversa com cliente) só mexe no contato da conversa. */
  atendimento: { contatoId: string } | null;
  /** A pessoa da equipe que pediu (nula: o sistema, um cliente ou um agente externo sem pessoa). */
  pedidaPor: string | null;
  /** O agente leu texto de outros nesta execução (M4-04): o que ele grava não vira regra. */
  leuTextoDeOutros: boolean;
  /** Agente externo: grava em nome do responsável por ele, sempre com a conferência. */
  externo: boolean;
  /** As permissões que limitam o agente (quem pediu e o responsável; vale a menor). */
  permissoes: { pessoaId: string; permissoes: PermissoesNaEmpresa }[];
  origem: OrigemDaMemoria;
  origemId: string | null;
  auditoria: {
    origem: DadosDoEvento["origem"];
    rastreio: string | null;
    detalhes: Record<string, unknown>;
  };
  log: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
}

/** O que o agente alcança na memória (para buscar, mudar e esquecer). */
export async function alcanceDoAgente(c: pg.PoolClient, ctx: ContextoDaMemoria): Promise<AlcanceDasMemorias> {
  if (ctx.atendimento)
    return {
      tudo: false,
      empresa: false,
      areas: [],
      agentes: [],
      pessoaId: null,
      contatos: null,
      contatoIds: [ctx.atendimento.contatoId],
    };
  return {
    tudo: false,
    empresa: true,
    areas: await areasDaPessoa(c, ctx.pedidaPor),
    agentes: [ctx.agenteId],
    pessoaId: ctx.pedidaPor,
    contatos:
      ctx.permissoes.length > 0
        ? ctx.permissoes.map((p) => quemOlhaContatos(p.permissoes, p.pessoaId, "ver"))
        : null,
  };
}

const UMA_PESSOA =
  "Isso vira regra para os agentes: só com uma pessoa da equipe pedindo e sem ter lido texto de clientes nesta tarefa. Grave no contato, ou peça a uma pessoa da equipe.";

/** As travas de escopo (decisão 0120, item 3.2). Devolve a entrada com o dono certo. */
async function conferirEscopo(
  c: pg.PoolClient,
  ctx: ContextoDaMemoria,
  e: EntradaDeLembrar,
): Promise<{ naoVerificada: boolean }> {
  if (ctx.atendimento) {
    if (e.escopo !== "contato" || (e.contatoId && e.contatoId !== ctx.atendimento.contatoId))
      throw new RecusaDaMemoria("No atendimento, grave só sobre o cliente desta conversa (escopo contato).");
    return { naoVerificada: true };
  }
  switch (e.escopo) {
    case "empresa":
    case "area": {
      if (ctx.leuTextoDeOutros || (!ctx.pedidaPor && !ctx.externo)) throw new RecusaDaMemoria(UMA_PESSOA);
      if (e.escopo === "area" && ctx.pedidaPor) {
        const areas = await areasDaPessoa(c, ctx.pedidaPor);
        if (!areas.includes(e.area as string) && !(await eAdministradorOuGestor(c, ctx.pedidaPor, null)))
          throw new RecusaDaMemoria("Quem pediu não faz parte desta área.");
      }
      return { naoVerificada: false };
    }
    case "pessoa":
      if (!ctx.pedidaPor || e.pessoaId !== ctx.pedidaPor)
        throw new RecusaDaMemoria("Grave preferências só da pessoa que pediu a tarefa.");
      return { naoVerificada: false };
    case "agente":
      if (e.agenteId !== ctx.agenteId) throw new RecusaDaMemoria("Grave só as suas próprias memórias.");
      if (ctx.leuTextoDeOutros) throw new RecusaDaMemoria(UMA_PESSOA);
      return { naoVerificada: false };
    case "contato": {
      const alcance = await alcanceDoAgente(c, ctx);
      const valores: unknown[] = [e.contatoId];
      const ve =
        alcance.contatos &&
        (
          await c.query(
            `select 1 from contatos k where k.id = $1 and k.empresa_id = empresa_ativa()
                and ${condicaoDosContatos(alcance.contatos, valores)}`,
            valores,
          )
        ).rows.length > 0;
      if (!ve) throw new RecusaDaMemoria("Contato não encontrado entre os que quem pediu pode ver.");
      // Sem pessoa por trás, ou depois de ler texto de outros, é o que se ouviu do cliente: só dado.
      return { naoVerificada: ctx.leuTextoDeOutros || !ctx.pedidaPor };
    }
  }
}

export async function executarFerramentaDaMemoria(
  ctx: ContextoDaMemoria,
  nome: FerramentaDaMemoria,
  entrada: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const quem: QuemMexe = { pessoaId: null, agenteId: ctx.agenteId, pedidaPor: ctx.pedidaPor };
  const registrar = (acao: string, alvo: string, detalhes: Record<string, unknown>) =>
    auditar(
      ctx.poolApp,
      {
        empresaId: ctx.empresaId,
        ator: { tipo: "agente", agenteId: ctx.agenteId },
        acao,
        alvo: { tipo: "memoria", id: alvo },
        origem: ctx.auditoria.origem,
        rastreio: ctx.auditoria.rastreio,
        detalhes: { ...ctx.auditoria.detalhes, ...detalhes },
      },
      ctx.log,
    );

  switch (nome) {
    case "lembrar": {
      const r = conferirEntradaDeLembrar(
        ctx.atendimento ? { ...entrada, contatoId: ctx.atendimento.contatoId } : entrada,
      );
      if (!r.ok) throw new RecusaDaMemoria(r.problemas.map((p) => p.mensagem).join("; "));
      const e = r.valor;
      const feito = await comEmpresa(ctx.poolApp, ctx.empresaId, async (c) => {
        const { naoVerificada } = await conferirEscopo(c, ctx, e);
        if (e.memoriaId) {
          const alcance = await alcanceDoAgente(c, ctx);
          const achada = (await listarMemorias(c, alcance, { id: e.memoriaId }, 1))[0];
          if (!achada || achada.escopo !== e.escopo)
            throw new RecusaDaMemoria("Memória não encontrada entre as que você pode mudar.");
          const m = await mudarMemoria(c, quem, e.memoriaId, {
            texto: e.texto,
            ...(e.validaAte !== undefined ? { validaAte: e.validaAte } : {}),
          });
          if (!m) throw new RecusaDaMemoria("Esta memória não pode mais ser mudada.");
          return { ...m, mudou: true };
        }
        const g = await gravarMemoria(c, quem, {
          texto: e.texto,
          escopo: e.escopo,
          ...(e.area ? { area: e.area } : {}),
          ...(e.pessoaId ? { pessoaId: e.pessoaId } : {}),
          ...(e.agenteId ? { agenteId: e.agenteId } : {}),
          ...(e.contatoId ? { contatoId: e.contatoId } : {}),
          validaAte: e.validaAte ?? null,
          origem: ctx.origem,
          origemId: ctx.origemId,
          naoVerificada,
        });
        return { ...g, mudou: false };
      });
      if (feito.parecida)
        return {
          memoriaId: feito.parecida.id,
          situacao: feito.parecida.situacao,
          parecida: paraAchada(feito.parecida),
          mensagem:
            "Já existe uma memória muito parecida. Se a nova traz algo a mais, chame lembrar de novo com o memoriaId dela e o texto completo.",
        };
      await registrar(feito.mudou ? "memoria.mudou" : "memoria.gravou", feito.memoria.id, {
        escopo: feito.memoria.escopo,
        ...(feito.removidos.length > 0 ? { removidos: feito.removidos } : {}),
      });
      const s = feito.memoria.situacao;
      return {
        memoriaId: feito.memoria.id,
        situacao: s,
        mensagem:
          s === "aguardando_aprovacao"
            ? "Guardada, mas só vale depois que uma pessoa aprovar (fala de dinheiro ou de promessa ao cliente)."
            : feito.removidos.length > 0
              ? "Guardada, sem os dados sensíveis (eles nunca ficam na memória)."
              : "Guardada. Vale a partir das próximas tarefas.",
      };
    }
    case "buscar_memoria": {
      const e = entrada as EntradaDeBuscarMemoria;
      const { memorias, ligados } = await comEmpresa(ctx.poolApp, ctx.empresaId, async (c) => {
        const alcance = await alcanceDoAgente(c, ctx);
        // M12-02: o período na pergunta filtra pela data; a busca por palavras segue sem ele.
        const fuso = await c.query<{ fuso_horario: string }>(
          "select fuso_horario from empresas where id = empresa_ativa()",
        );
        const periodo = e.pergunta ? acharPeriodo(e.pergunta, new Date(), fuso.rows[0]?.fuso_horario) : null;
        const texto = periodo ? periodo.resto : e.pergunta;
        const achadas = await listarMemorias(
          c,
          alcance,
          {
            situacao: "ativa",
            ...(texto ? { texto } : {}),
            ...(periodo ? { periodo: { de: periodo.de, ate: periodo.ate } } : {}),
            ...(e.escopo ? { escopo: e.escopo } : {}),
            ...(e.contatoId ? { contatoId: e.contatoId } : {}),
          },
          MEMORIAS_NA_BUSCA * 2,
        );
        // M12-02: as ligações do contato pedido (ou do da memória mais próxima). No atendimento, não: o cliente
        // não vê negócios nem chamados de dentro da empresa.
        const contatoId = e.contatoId ?? achadas.find((m) => m.contatoId)?.contatoId ?? null;
        const ligados =
          contatoId && !ctx.atendimento ? await ligadosDoContato(c, contatoId, ctx.permissoes) : [];
        return { memorias: achadas, ligados };
      });
      const achadas = memorias
        .filter((m) => !m.vencida)
        .slice(0, MEMORIAS_NA_BUSCA)
        .map(paraAchada);
      const comLigados = ligados.length > 0 ? { ligados } : {};
      return achadas.length > 0
        ? { memorias: achadas, ...comLigados }
        : { memorias: achadas, ...comLigados, mensagem: "Nada na memória sobre isso. Não invente." };
    }
    case "esquecer": {
      if (ctx.atendimento) throw new RecusaDaMemoria("No atendimento, quem apaga memórias é a equipe.");
      const id = entrada.memoriaId as string;
      const feito = await comEmpresa(ctx.poolApp, ctx.empresaId, async (c) => {
        const alcance = await alcanceDoAgente(c, ctx);
        const m = (await listarMemorias(c, alcance, { id }, 1))[0];
        if (!m) throw new RecusaDaMemoria("Memória não encontrada entre as que você pode apagar.");
        // Regra da empresa ou da área: só a pedido de quem a administra.
        const regra = m.escopo === "empresa" || m.escopo === "area";
        if (regra && !(ctx.pedidaPor && (await eAdministradorOuGestor(c, ctx.pedidaPor, m.area))))
          throw new RecusaDaMemoria("Só um administrador ou o gestor da área pode apagar esta memória.");
        await apagarMemoria(c, quem, id);
        return buscarMemoria(c, id);
      });
      await registrar("memoria.apagou", id, { escopo: feito?.escopo });
      return {
        memoriaId: id,
        mensagem: "Apagada. Sai das próximas tarefas na hora; dá para desfazer pela tela em até 30 dias.",
      };
    }
  }
}
