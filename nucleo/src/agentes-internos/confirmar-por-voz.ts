/**
 * O "sim" ou o "não" à ação guardada na conversa falada (M12-15, decisão 0133). Só quem pediu decide, dentro do prazo.
 * Confirmada, roda exatamente a chamada guardada, como o agente e com a permissão de quem pediu, sem a IA gerar de
 * novo: um erro de reconhecimento não muda o valor nem o destinatário. As regras do agente continuam valendo (o que
 * pede aprovação vai para a aprovação). O resultado entra na conversa e no passo a passo da execução.
 */
import type { ConfirmacaoDeVoz, DeclaracaoDeModulo } from "@mago-os/contratos";
import type { FastifyBaseLogger } from "fastify";
import type pg from "pg";
import type { OpcoesDaChave } from "../agentes/chaves.ts";
import { conferenciaDe } from "../agentes/regras.ts";
import { auditar, type DadosDoEvento } from "../auditoria/registrar.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { RecusaDaFerramenta } from "../mcp/index.ts";
import { executarComoOAgente } from "./aprovacoes.ts";
import {
  buscarConfirmacaoParaDecidir,
  type ConfirmacaoGuardada,
  confirmacaoParaATela,
  marcarConfirmacao,
} from "./conversa-falada.ts";
import { buscarConversa, gravarMensagem } from "./dados.ts";
import { registrarPasso } from "./passos.ts";

export interface OpcoesDaConfirmacao {
  poolApp: pg.Pool;
  catalogo: Map<string, DeclaracaoDeModulo>;
  opcoesMcp: OpcoesDaChave;
  acordar(empresaId: string, execucaoId: string): void;
}

export interface PedidoDeDecidirPorVoz {
  empresaId: string;
  pessoaId: string;
  conversaId: string;
  confirmacaoId: string;
  decisao: "confirmar" | "cancelar";
  porVoz: boolean;
  origem: DadosDoEvento["origem"];
  rastreio?: string | null;
  log: FastifyBaseLogger;
}

export type ResultadoDaConfirmacao =
  | { confirmacao: ConfirmacaoDeVoz }
  | { erro: "nao_encontrada" }
  | { erro: "mudou"; message: string };

export async function decidirPorVoz(
  o: OpcoesDaConfirmacao,
  d: PedidoDeDecidirPorVoz,
): Promise<ResultadoDaConfirmacao> {
  const naEmpresa = <T>(trabalho: (c: pg.PoolClient) => Promise<T>) =>
    comPessoa(o.poolApp, d.pessoaId, d.empresaId, trabalho);

  // 1. Confere e marca numa transação só: dois "sim" ao mesmo tempo não rodam a ação duas vezes.
  type Conferida =
    | { erro: "nao_encontrada" }
    | { erro: "mudou"; message: string }
    | { cancelada: ConfirmacaoGuardada }
    | { confirmada: ConfirmacaoGuardada };
  const conferida = await naEmpresa<Conferida>(async (c) => {
    const g = await buscarConfirmacaoParaDecidir(c, d.confirmacaoId);
    if (!g || g.pessoaId !== d.pessoaId || g.conversaId !== d.conversaId)
      return { erro: "nao_encontrada" as const };
    if (g.situacao !== "pendente") return { erro: "mudou" as const, message: "Essa ação já foi decidida." };
    if (Date.parse(g.venceEm) <= Date.now()) {
      await marcarConfirmacao(c, g.id, "cancelada", "Passou o prazo para confirmar.");
      return { erro: "mudou" as const, message: "Passou o prazo para confirmar. Peça de novo." };
    }
    if (conferenciaDe(g.parametros) !== g.conferencia) {
      await marcarConfirmacao(c, g.id, "falhou", "A ação guardada mudou.");
      return { erro: "mudou" as const, message: "A ação guardada mudou. Peça de novo." };
    }
    const conversa = await buscarConversa(c, g.conversaId);
    if (!conversa) return { erro: "nao_encontrada" as const };
    await gravarMensagem(
      c,
      conversa,
      { tipo: "pessoa", pessoaId: d.pessoaId },
      d.decisao === "confirmar" ? "Sim" : "Não",
      {
        canal: "app",
        porVoz: d.porVoz,
      },
    );
    if (d.decisao === "cancelar") {
      await marcarConfirmacao(c, g.id, "cancelada", "Cancelada pela pessoa.");
      await gravarMensagem(c, conversa, { tipo: "sistema" }, `Cancelado: ${g.resumo}`);
      return { cancelada: { ...g, situacao: "cancelada" as const, observacao: "Cancelada pela pessoa." } };
    }
    await marcarConfirmacao(c, g.id, "confirmada", null);
    return { confirmada: g };
  });
  if ("erro" in conferida) return conferida;
  const registrar = (acao: string, g: ConfirmacaoGuardada, detalhes: Record<string, unknown>) =>
    auditar(
      o.poolApp,
      {
        empresaId: d.empresaId,
        ator: { tipo: "pessoa", pessoaId: d.pessoaId },
        acao,
        alvo: { tipo: "conversa", id: g.conversaId },
        origem: d.origem,
        rastreio: d.rastreio ?? null,
        detalhes: { ferramenta: g.ferramenta, porVoz: d.porVoz, ...detalhes },
      },
      d.log,
    );
  if ("cancelada" in conferida) {
    await registrar("conversa_falada.cancelou", conferida.cancelada, {});
    return { confirmacao: confirmacaoParaATela(conferida.cancelada) };
  }

  // 2. Roda a chamada guardada como o agente (fora da transação), com as regras valendo.
  const g = conferida.confirmada;
  let resultado: unknown = null;
  let erro: string | null = null;
  try {
    resultado = await executarComoOAgente(
      o,
      d.empresaId,
      {
        id: g.id,
        agenteId: g.agenteId,
        pedidoPor: g.pessoaId,
        execucaoId: g.execucaoId,
        tarefaId: null,
        acao: g.ferramenta,
        parametros: g.parametros,
        criadaEm: g.criadaEm,
      },
      d.log,
      {},
    );
  } catch (e) {
    if (e instanceof RecusaDaFerramenta) erro = e.message;
    else {
      d.log.error({ erro: e, confirmacaoId: g.id }, "Conversa falada: a ação confirmada falhou");
      erro = "Não foi possível concluir a ação agora.";
    }
  }
  const foiParaAprovacao =
    !erro &&
    resultado !== null &&
    typeof resultado === "object" &&
    "pedidoDeAprovacao" in (resultado as Record<string, unknown>);
  const observacao = erro
    ? erro.slice(0, 1000)
    : foiParaAprovacao
      ? "Foi para a aprovação: a regra do agente pede a aprovação de uma pessoa."
      : "Feito.";
  const final = await comEmpresa(o.poolApp, d.empresaId, async (c) => {
    await marcarConfirmacao(c, g.id, erro ? "falhou" : "confirmada", observacao);
    const conversa = await buscarConversa(c, g.conversaId);
    if (conversa)
      await gravarMensagem(
        c,
        conversa,
        { tipo: "sistema" },
        erro
          ? `Não deu certo: ${g.resumo}. ${erro}`
          : foiParaAprovacao
            ? `Foi para a aprovação: ${g.resumo}.`
            : `Feito: ${g.resumo}.`,
      );
    await registrarPasso(c, {
      execucaoId: g.execucaoId,
      agenteId: g.agenteId,
      tarefaId: null,
      tipo: "ferramenta",
      ferramenta: g.ferramenta,
      entrada: g.parametros,
      resultado: erro ?? resultado,
      erro: erro !== null,
    });
    return { ...g, situacao: (erro ? "falhou" : "confirmada") as ConfirmacaoDeVoz["situacao"], observacao };
  });
  await registrar("conversa_falada.confirmou", g, { feito: !erro, aprovacao: foiParaAprovacao });
  return { confirmacao: confirmacaoParaATela(final) };
}
