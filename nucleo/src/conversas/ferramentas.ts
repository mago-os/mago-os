/**
 * Ferramentas das conversas para os agentes (regra 12): listar e ver (M8-01, decisão 0051 item 7) e as ações (M8-11,
 * decisão 0060): mandar mensagem ao contato, escrever nota, atribuir e resolver. As mesmas para os internos (com o
 * alcance de quem pediu e o do responsável pelo agente) e para o MCP (com o do responsável pelo agente externo). O
 * texto das mensagens é sempre texto de outros (M4-04). Mandar mensagem pede aprovação por padrão (catálogo de ações):
 * quando chega aqui, já foi aprovada ou o administrador liberou.
 */
import { type FiltroDeConversas, FORMATO_DE_EMAIL } from "@mago-os/contratos";
import type pg from "pg";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { auditar, type DadosDoEvento } from "../auditoria/registrar.ts";
import { escreverEmailNovo } from "../email/visao.ts";
import { comEmpresa } from "../empresa.ts";
import { arquivoDaMidia, RecusaDasMidias } from "../vendas/midias.ts";
import { passarConversaPara } from "./acoes.ts";
import { criarMensagemQueSai } from "./envio.ts";
import {
  type AcaoNasConversas,
  buscarConversa,
  listarConversas,
  mensagensDaConversa,
  type QuemOlhaConversas,
  RecusaDasConversas,
  resolverConversa,
} from "./servico.ts";

export const FERRAMENTAS_DE_CONVERSAS = [
  "listar_conversas",
  "ver_conversa",
  "mandar_mensagem_ao_contato",
  "escrever_nota_na_conversa",
  "atribuir_conversa",
  "resolver_conversa",
  // M9-05 (decisão 0073): mandar uma mídia comercial na conversa (pede aprovação por padrão, como a mensagem).
  "enviar_midia",
  // M13-06 (decisão 0157): um e-mail novo por uma caixa da empresa (sempre pede aprovação: destinatário novo).
  "escrever_email",
] as const;
export type FerramentaDeConversas = (typeof FERRAMENTAS_DE_CONVERSAS)[number];

export const eFerramentaDeConversas = (nome: string): nome is FerramentaDeConversas =>
  (FERRAMENTAS_DE_CONVERSAS as readonly string[]).includes(nome);

/** Quantas mensagens ver_conversa mostra (as últimas). */
export const MENSAGENS_NA_FERRAMENTA = 50;

export interface ContextoDasConversas {
  poolApp: pg.Pool;
  empresaId: string;
  /** Quem olha, por ação (vale o menor de todos). */
  olham: (acao: AcaoNasConversas) => QuemOlhaConversas[];
  /** Limite de linhas da lista (o MCP devolve até 100). */
  limiteDaLista: number;
  /** O agente que age (as ações ficam no nome dele). */
  agente: { id: string; nome: string };
  /** Põe a mensagem na fila de envio ao contato; sem ela, mandar mensagem recusa. */
  enviarAoContato?: ((empresaId: string, mensagemId: string) => Promise<void>) | undefined;
  /** O depósito e o antivírus (para mandar mídia comercial); sem eles, mandar mídia recusa. */
  arquivos?: ServicosDosAnexos | null | undefined;
  origem: DadosDoEvento["origem"];
  rastreio: string | null;
  log: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
  /** Detalhes que vão em toda auditoria (ex.: quem pediu). */
  detalhes?: Record<string, unknown>;
}

export async function executarFerramentaDeConversas(
  ctx: ContextoDasConversas,
  nome: FerramentaDeConversas,
  entrada: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (ctx.olham("ver").some((q) => q.alcance === "nada"))
    throw new RecusaDasConversas("Quem você atende não pode ver as conversas com contatos.");
  const naEmpresa = <T>(trabalho: (c: pg.PoolClient) => Promise<T>) =>
    comEmpresa(ctx.poolApp, ctx.empresaId, trabalho);
  const naoAchou = () => new RecusaDasConversas("Conversa não encontrada entre as que você alcança.");
  const conversaId = entrada.conversaId as string;
  const registrar = (acao: string, detalhes: Record<string, unknown>) =>
    auditar(
      ctx.poolApp,
      {
        empresaId: ctx.empresaId,
        ator: { tipo: "agente", agenteId: ctx.agente.id },
        acao,
        alvo: { tipo: "conversa", id: conversaId },
        origem: ctx.origem,
        rastreio: ctx.rastreio,
        detalhes: { ...ctx.detalhes, ...detalhes },
      },
      ctx.log,
    );
  /** A conversa que quem olha alcança para a ação (com a linha travada, para mudar). */
  const daAcao = async (c: pg.PoolClient, acao: AcaoNasConversas) => {
    const olham = ctx.olham(acao);
    if (olham.some((q) => q.alcance === "nada"))
      throw new RecusaDasConversas("Quem você atende não pode fazer isso nas conversas.");
    const conversa = await buscarConversa(c, olham, conversaId, true);
    if (!conversa) throw naoAchou();
    return conversa;
  };

  switch (nome) {
    case "listar_conversas":
      return {
        conversas: await naEmpresa((c) =>
          listarConversas(c, ctx.olham("ver"), entrada as FiltroDeConversas, ctx.limiteDaLista),
        ),
      };
    case "ver_conversa": {
      const feito = await naEmpresa(async (c) => {
        const conversa = await buscarConversa(c, ctx.olham("ver"), conversaId);
        if (!conversa) return null;
        return { conversa, mensagens: await mensagensDaConversa(c, conversaId, MENSAGENS_NA_FERRAMENTA) };
      });
      if (!feito) throw naoAchou();
      return feito;
    }
    case "mandar_mensagem_ao_contato": {
      const enviar = ctx.enviarAoContato;
      if (!enviar) throw new RecusaDasConversas("O envio aos contatos não está ligado neste ambiente.");
      const mensagemId = await naEmpresa(async (c) => {
        const conversa = await daAcao(c, "criar");
        return criarMensagemQueSai(
          { poolApp: ctx.poolApp, arquivos: null },
          c,
          ctx.empresaId,
          conversa,
          { agenteId: ctx.agente.id },
          { texto: entrada.texto as string },
        );
      });
      await enviar(ctx.empresaId, mensagemId);
      await registrar("conversa.enviou", { mensagemId, comArquivo: false });
      return { conversaId, mensagemId };
    }
    case "enviar_midia": {
      const enviar = ctx.enviarAoContato;
      if (!enviar) throw new RecusaDasConversas("O envio aos contatos não está ligado neste ambiente.");
      const arquivos = ctx.arquivos ?? null;
      const midiaId = entrada.midiaId as string;
      const mensagemId = await naEmpresa(async (c) => {
        const conversa = await daAcao(c, "criar");
        if (conversa.canal.provedor === "site")
          throw new RecusaDasConversas(
            "Pelo chat do site, por enquanto, só texto: descreva ou mande o link.",
          );
        const arquivo = await arquivoDaMidia(c, arquivos, midiaId).catch((erro) => {
          if (erro instanceof RecusaDasMidias) throw new RecusaDasConversas(erro.message);
          throw erro;
        });
        return criarMensagemQueSai(
          { poolApp: ctx.poolApp, arquivos },
          c,
          ctx.empresaId,
          conversa,
          { agenteId: ctx.agente.id },
          {
            ...(typeof entrada.legenda === "string" && entrada.legenda.trim()
              ? { texto: entrada.legenda }
              : {}),
            arquivo,
          },
        );
      });
      await enviar(ctx.empresaId, mensagemId);
      await registrar("conversa.enviou", { mensagemId, comArquivo: true, midiaId });
      return { conversaId, mensagemId };
    }
    case "escrever_email": {
      const enviar = ctx.enviarAoContato;
      if (!enviar) throw new RecusaDasConversas("O envio aos contatos não está ligado neste ambiente.");
      const enderecos = (x: unknown) =>
        (Array.isArray(x) ? x : [])
          .filter((e): e is string => typeof e === "string")
          .map((e) => ({ endereco: e.trim().toLowerCase(), nome: null }));
      const para = enderecos(entrada.para);
      const cc = enderecos(entrada.cc);
      const ruim = [...para, ...cc].find((e) => !FORMATO_DE_EMAIL.test(e.endereco));
      if (ruim) throw new RecusaDasConversas(`Confira o endereço ${ruim.endereco}.`);
      const criar = ctx.olham("criar");
      if (criar.some((q) => q.alcance === "nada"))
        throw new RecusaDasConversas("Quem você atende não pode escrever nas conversas.");
      // Quem pediu (ou, pelo MCP, o responsável pelo agente) fica com a troca nova.
      const donoId = criar[0]?.pessoaId as string;
      const feito = await naEmpresa((c) =>
        escreverEmailNovo(
          { poolApp: ctx.poolApp, arquivos: null },
          c,
          ctx.empresaId,
          { agenteId: ctx.agente.id, responsavelId: donoId },
          { ver: ctx.olham("ver"), criar },
          {
            canalId: entrada.canalId as string,
            para,
            cc,
            assunto: entrada.assunto as string,
            texto: entrada.texto as string,
          },
        ),
      );
      await enviar(ctx.empresaId, feito.mensagemId);
      await auditar(
        ctx.poolApp,
        {
          empresaId: ctx.empresaId,
          ator: { tipo: "agente", agenteId: ctx.agente.id },
          acao: "email.escreveu",
          alvo: { tipo: "conversa", id: feito.conversaId },
          origem: ctx.origem,
          rastreio: ctx.rastreio,
          detalhes: { ...ctx.detalhes, mensagemId: feito.mensagemId, destinatarios: para.length + cc.length },
        },
        ctx.log,
      );
      return feito;
    }
    case "escrever_nota_na_conversa": {
      const mensagemId = await naEmpresa(async (c) => {
        const conversa = await daAcao(c, "criar");
        const m = await c.query<{ id: string }>(
          `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, autor_agente_id, tipo, texto)
           values (empresa_ativa(), $1, $2, 'interna', 'agente', $3, 'nota', $4) returning id`,
          [conversa.id, conversa.canal.id, ctx.agente.id, (entrada.texto as string).trim()],
        );
        return m.rows[0]?.id as string;
      });
      await registrar("conversa.anotou", { mensagemId, mencoes: [] });
      return { conversaId, mensagemId };
    }
    case "atribuir_conversa": {
      const pessoaId = entrada.pessoaId as string;
      const conversa = await naEmpresa(async (c) => {
        const atual = await daAcao(c, "editar");
        await passarConversaPara(c, ctx.poolApp, ctx.empresaId, atual, pessoaId, {
          pessoaId: null,
          nome: ctx.agente.nome,
        });
        return (await buscarConversa(c, ctx.olham("ver"), conversaId)) ?? atual;
      });
      await registrar("conversa.passou", { para: pessoaId });
      return { conversa };
    }
    case "resolver_conversa": {
      const conversa = await naEmpresa(async (c) => {
        const atual = await daAcao(c, "editar");
        if (atual.situacao === "resolvida") throw new RecusaDasConversas("A conversa já está resolvida.");
        await resolverConversa(c, atual.id, null);
        return (await buscarConversa(c, ctx.olham("ver"), conversaId)) ?? atual;
      });
      await registrar("conversa.resolveu", {});
      return { conversa };
    }
  }
}
