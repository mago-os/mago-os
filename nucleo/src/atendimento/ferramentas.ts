/**
 * Ferramentas dos chamados para os agentes (M11-01, regra 12, decisão 0102): listar, ver, abrir, escrever nota interna
 * e mudar a situação. As mesmas para os internos (com o alcance de quem pediu e o do responsável pelo agente, o menor) e
 * para o MCP (com o do responsável). M11-05 (decisão 0106): responder ao cliente segue o modo do canal (o agente de fora
 * só sugere), e o agente só resolve ou fecha o chamado depois que o cliente responde. M11-06 (decisão 0109): procurar na
 * central de ajuda (só o publicado) e sugerir um artigo a partir de um chamado resolvido (fica em rascunho).
 */
import {
  conferir,
  conferirPedidoDeChamado,
  EntradaDeMudarSituacaoDoChamado,
  EntradaDeNotaNoChamado,
  EntradaDeProcurarNaCentral,
  EntradaDeResponderChamado,
  EntradaDeSugerirArtigo,
  EntradaDeVerChamado,
  EntradaDeVerSatisfacao,
  FiltroDeChamados,
} from "@mago-os/contratos";
import type pg from "pg";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { auditar, type DadosDoEvento } from "../auditoria/registrar.ts";
import type { QuemOlhaContatos } from "../contatos/servico.ts";
import { comEmpresa } from "../empresa.ts";
import { buscarNaCentral, linkDoArtigo, sugerirArtigo } from "./central.ts";
import { garantirFilaPadrao, listarCategorias, listarFilas } from "./filas.ts";
import { listarSatisfacao } from "./satisfacao.ts";
import {
  type AcaoNoAtendimento,
  type AutorDoChamado,
  buscarChamado,
  chamadoCompleto,
  criarChamado,
  escreverNoChamado,
  listarChamados,
  mudarChamado,
  naoAlcanca,
  type QuemOlhaChamados,
  RecusaDoAtendimento,
} from "./servico.ts";
import { clienteRespondeuPorUltimo, RECUSA_DO_RESOLVIDO, responderComoAgente } from "./sugestoes.ts";

export const FERRAMENTAS_DO_ATENDIMENTO = [
  "listar_chamados",
  "ver_chamado",
  "abrir_chamado",
  "escrever_nota_no_chamado",
  "responder_chamado",
  "mudar_situacao_do_chamado",
  "ver_filas_do_atendimento",
  "ver_satisfacao",
  "procurar_na_central",
  "sugerir_artigo",
] as const;
export type FerramentaDoAtendimento = (typeof FERRAMENTAS_DO_ATENDIMENTO)[number];

export const eFerramentaDoAtendimento = (nome: string): nome is FerramentaDoAtendimento =>
  (FERRAMENTAS_DO_ATENDIMENTO as readonly string[]).includes(nome);

export interface ContextoDoAtendimento {
  poolApp: pg.Pool;
  empresaId: string;
  agenteId: string;
  /** Em nome de quem o agente age (quem pediu; no MCP, o responsável pelo agente). */
  autorId: string | null;
  olham: (acao: AcaoNoAtendimento) => QuemOlhaChamados[];
  /** Quem olha os contatos (o chamado só nasce para um contato que todos veem). */
  olhamContatos: QuemOlhaContatos[];
  origem: DadosDoEvento["origem"];
  rastreio: string | null;
  detalhes: Record<string, unknown>;
  log: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
  /** O agente de fora (MCP): a resposta ao cliente sempre espera uma pessoa (M11-05). */
  externo: boolean;
  /** Os anexos e a fila de envio, para a resposta que sai pela conversa (sem eles, a resposta espera uma pessoa). */
  arquivos?: ServicosDosAnexos | null;
  enviar?: (empresaId: string, mensagemId: string) => Promise<void>;
  /** O endereço público do Mago OS, para o link dos artigos da central (M11-06). */
  urlPublica?: string | null;
}

const problema = (r: { problemas: { caminho: string; mensagem: string }[] }) =>
  new RecusaDoAtendimento(`Confira ${r.problemas[0]?.caminho || "o pedido"}: ${r.problemas[0]?.mensagem}.`);

export async function executarFerramentaDoAtendimento(
  ctx: ContextoDoAtendimento,
  nome: FerramentaDoAtendimento,
  entrada: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const naEmpresa = <T>(trabalho: (c: pg.PoolClient) => Promise<T>) =>
    comEmpresa(ctx.poolApp, ctx.empresaId, trabalho);
  const ver = ctx.olham("ver");
  if (naoAlcanca(ver)) throw new RecusaDoAtendimento("Quem você atende não pode ver os chamados.");
  const autor: AutorDoChamado = { pessoaId: ctx.autorId, agenteId: ctx.agenteId };
  const registrar = (acao: string, id: string, detalhes: Record<string, unknown> = {}) =>
    auditar(
      ctx.poolApp,
      {
        empresaId: ctx.empresaId,
        ator: { tipo: "agente", agenteId: ctx.agenteId },
        acao,
        alvo: { tipo: "chamado", id },
        origem: ctx.origem,
        rastreio: ctx.rastreio,
        detalhes: { ...ctx.detalhes, ...detalhes },
      },
      ctx.log,
    );
  const com = (acao: AcaoNoAtendimento, recusa: string) => {
    const olham = ctx.olham(acao);
    if (naoAlcanca(olham)) throw new RecusaDoAtendimento(recusa);
    return [...olham, ...ver];
  };

  switch (nome) {
    case "ver_satisfacao": {
      const r = conferir(EntradaDeVerSatisfacao, entrada);
      if (!r.ok) throw problema(r);
      return naEmpresa((c) => listarSatisfacao(c, ver, r.valor));
    }
    case "ver_filas_do_atendimento":
      return naEmpresa(async (c) => {
        await garantirFilaPadrao(c);
        return { filas: await listarFilas(c), categorias: await listarCategorias(c, true) };
      });
    case "procurar_na_central": {
      const r = conferir(EntradaDeProcurarNaCentral, entrada);
      if (!r.ok) throw problema(r);
      return naEmpresa(async (c) => {
        const achados = await buscarNaCentral(c, r.valor.pergunta, 5);
        const artigos = [];
        for (const a of achados)
          artigos.push({ ...a, link: await linkDoArtigo(c, ctx.urlPublica ?? null, a.id) });
        return achados.length > 0
          ? { artigos }
          : { artigos, mensagem: "Nenhum artigo publicado da central de ajuda fala disso." };
      });
    }
    case "sugerir_artigo": {
      const olham = com("criar", "Quem você atende não pode escrever artigos da central.");
      const r = conferir(EntradaDeSugerirArtigo, entrada);
      if (!r.ok) throw problema(r);
      const artigo = await naEmpresa((c) => sugerirArtigo(c, olham, ctx.agenteId, r.valor));
      await auditar(
        ctx.poolApp,
        {
          empresaId: ctx.empresaId,
          ator: { tipo: "agente", agenteId: ctx.agenteId },
          acao: "central.sugeriu_artigo",
          alvo: { tipo: "artigo_de_ajuda", id: artigo.id },
          origem: ctx.origem,
          rastreio: ctx.rastreio,
          detalhes: { ...ctx.detalhes, chamadoId: r.valor.chamadoId },
        },
        ctx.log,
      );
      return {
        artigo,
        mensagem:
          "O artigo ficou em rascunho. Quem cuida do chamado recebeu o aviso para revisar e publicar.",
      };
    }
    case "listar_chamados": {
      const r = conferir(FiltroDeChamados, entrada);
      if (!r.ok) throw problema(r);
      return { chamados: await naEmpresa((c) => listarChamados(c, ver, r.valor, 100)) };
    }
    case "ver_chamado": {
      const r = conferir(EntradaDeVerChamado, entrada);
      if (!r.ok) throw problema(r);
      const completo = await naEmpresa((c) => chamadoCompleto(c, ver, r.valor.chamadoId));
      if (!completo) throw new RecusaDoAtendimento("Chamado não encontrado entre os que você alcança.");
      return completo;
    }
    case "abrir_chamado": {
      const criar = ctx.olham("criar");
      if (naoAlcanca(criar)) throw new RecusaDoAtendimento("Quem você atende não pode abrir chamados.");
      const r = conferirPedidoDeChamado(entrada);
      if (!r.ok) throw problema(r);
      // Quem só alcança os próprios chamados não passa o chamado para outra pessoa (deixaria de vê-lo).
      if (
        criar.some(
          (q) =>
            q.alcance === "meus" && r.valor.responsavelPessoaId && r.valor.responsavelPessoaId !== q.pessoaId,
        )
      )
        throw new RecusaDoAtendimento("Quem você atende só pode abrir chamados que fiquem com ele.");
      const chamado = await naEmpresa((c) =>
        criarChamado(
          c,
          autor,
          {
            ...r.valor,
            // Com a fila ou a categoria escolhida, a fila distribui; senão, fica com quem pediu.
            responsavelPessoaId:
              r.valor.responsavelPessoaId ?? (r.valor.filaId || r.valor.categoriaId ? null : ctx.autorId),
          },
          "agente",
          { olhamContatos: ctx.olhamContatos },
        ),
      );
      await registrar("chamado.criou", chamado.id, { origem: "agente" });
      return { chamado };
    }
    case "escrever_nota_no_chamado": {
      const olham = com("criar", "Quem você atende não pode escrever nos chamados.");
      const r = conferir(EntradaDeNotaNoChamado, entrada);
      if (!r.ok) throw problema(r);
      if (!r.valor.texto.trim()) throw new RecusaDoAtendimento("Escreva o texto da nota.");
      const chamado = await naEmpresa((c) =>
        escreverNoChamado(c, olham, autor, r.valor.chamadoId, { tipo: "nota", texto: r.valor.texto }),
      );
      if (!chamado) throw new RecusaDoAtendimento("Chamado não encontrado entre os que você alcança.");
      await registrar("chamado.anotou", chamado.id);
      return { chamado };
    }
    case "responder_chamado": {
      const olham = com("criar", "Quem você atende não pode responder nos chamados.");
      const r = conferir(EntradaDeResponderChamado, entrada);
      if (!r.ok) throw problema(r);
      const feito = await naEmpresa((c) =>
        responderComoAgente(
          { poolApp: ctx.poolApp, arquivos: ctx.arquivos ?? null, urlPublica: ctx.urlPublica ?? null },
          c,
          ctx.empresaId,
          olham,
          { pessoaId: ctx.autorId, agenteId: ctx.agenteId },
          // Sem a fila de envio, a resposta não sai sozinha: espera uma pessoa.
          { ...r.valor, externo: ctx.externo || !ctx.enviar },
        ),
      );
      if (!feito) throw new RecusaDoAtendimento("Chamado não encontrado entre os que você alcança.");
      if (feito.mensagemId && ctx.enviar) await ctx.enviar(ctx.empresaId, feito.mensagemId);
      await registrar(feito.como === "enviada" ? "chamado.respondeu" : "chamado.sugeriu", feito.chamado.id, {
        canal: r.valor.canal ?? null,
      });
      return {
        chamado: feito.chamado,
        resposta: feito.como,
        mensagem:
          feito.como === "enviada"
            ? "Resposta enviada ao cliente."
            : "A resposta ficou esperando o responsável pelo chamado enviar ou descartar.",
      };
    }
    case "mudar_situacao_do_chamado": {
      const olham = com("editar", "Quem você atende não pode mudar chamados.");
      const r = conferir(EntradaDeMudarSituacaoDoChamado, entrada);
      if (!r.ok) throw problema(r);
      const feito = await naEmpresa(async (c) => {
        // A trava do "resolvido" (M11-05): o agente só resolve ou fecha depois da resposta do cliente.
        if (!(await buscarChamado(c, olham, r.valor.chamadoId))) return null;
        if (
          (r.valor.situacao === "resolvido" || r.valor.situacao === "fechado") &&
          !(await clienteRespondeuPorUltimo(c, r.valor.chamadoId))
        )
          throw new RecusaDoAtendimento(RECUSA_DO_RESOLVIDO);
        return mudarChamado(c, olham, autor, r.valor.chamadoId, { situacao: r.valor.situacao });
      });
      if (!feito) throw new RecusaDoAtendimento("Chamado não encontrado entre os que você alcança.");
      if (feito.campos.length > 0)
        await registrar("chamado.mudou", feito.chamado.id, {
          campos: feito.campos,
          de: feito.situacaoAntes,
          para: feito.chamado.situacao,
        });
      return { chamado: feito.chamado };
    }
  }
}
