/**
 * Rotas das transferências, dos saldos e do fluxo de caixa (M10-03, decisão 0086). Módulo "financeiro", sempre com
 * "ver dados sensíveis" (saldos e fluxo são sensíveis):
 * - ver: o fluxo de caixa, os saldos e a lista de transferências;
 * - editar: registrar e estornar transferências, com o segundo fator ligado (mexe no dinheiro das contas).
 * Os valores nunca entram na auditoria.
 */
import {
  conferir,
  conferirPedidoDeTransferencia,
  FiltroDeTransferencias,
  FiltroDoFluxoDeCaixa,
  PedidoDeEstornoDaTransferencia,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { temSegundoFator } from "../acesso/dois-fatores.ts";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  calcularFluxoDeCaixa,
  estornarTransferencia,
  listarTransferencias,
  registrarTransferencia,
  saldosDasContas,
} from "./fluxo.ts";
import { hojeNaEmpresa } from "./lancamentos.ts";
import { RecusaDoFinanceiro } from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

/** Tira os campos vazios da consulta. */
function consulta(query: unknown): Record<string, unknown> {
  const q = { ...(query as Record<string, unknown>) };
  for (const k of Object.keys(q)) if (q[k] === "") delete q[k];
  return q;
}

export function registrarRotasDoFluxo(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const registrar = (pedido: FastifyRequest, acao: string, id: string, detalhes: Record<string, unknown>) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo: "transferencia_financeira", id },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  };
  /** Saldos, fluxo e transferências: só para quem vê os dados sensíveis do financeiro. */
  const semSensiveis = (pedido: FastifyRequest, resposta: FastifyReply) => {
    if (acessoDo(pedido).permissoes.modulos.get("financeiro")?.verSensiveis === true) return false;
    resposta.code(403).send({
      code: "SEM_PERMISSAO",
      message: "Saldos e fluxo de caixa só para quem pode ver os dados sensíveis do financeiro.",
    });
    return true;
  };
  const semSegundoFator = (pedido: FastifyRequest, resposta: FastifyReply) => {
    if (temSegundoFator(acessoDo(pedido).sessao.estado.dois)) return false;
    resposta.code(403).send({
      code: "SEGUNDO_FATOR_NECESSARIO",
      message: "Para registrar transferências, ligue a verificação em duas etapas na sua conta.",
    });
    return true;
  };
  const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDoFinanceiro)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      const e = erro as { code?: string };
      if (e.code === "23503" || e.code === "23514")
        return resposta
          .code(400)
          .send({ code: "RECUSADO", message: "Confira as contas: as duas desta empresa e da mesma moeda." });
      throw erro;
    }
  };
  const exigir = (acao: "ver" | "editar") => ({ preHandler: verificador.exigir("financeiro", acao) });

  app.get("/financeiro/fluxo-de-caixa", exigir("ver"), async (pedido, resposta) => {
    if (semSensiveis(pedido, resposta)) return;
    const r = conferir(FiltroDoFluxoDeCaixa, consulta(pedido.query));
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, () =>
      naEmpresa(pedido, async (c) => calcularFluxoDeCaixa(c, r.valor, await hojeNaEmpresa(c))),
    );
  });

  app.get("/financeiro/saldos", exigir("ver"), async (pedido, resposta) => {
    if (semSensiveis(pedido, resposta)) return;
    return naEmpresa(pedido, async (c) => ({
      hoje: await hojeNaEmpresa(c),
      ...(await saldosDasContas(c, await hojeNaEmpresa(c))),
    }));
  });

  app.get("/financeiro/transferencias", exigir("ver"), async (pedido, resposta) => {
    if (semSensiveis(pedido, resposta)) return;
    const r = conferir(FiltroDeTransferencias, consulta(pedido.query));
    if (!r.ok) return invalido(resposta, r.problemas);
    return { transferencias: await naEmpresa(pedido, (c) => listarTransferencias(c, r.valor)) };
  });

  app.post("/financeiro/transferencias", exigir("editar"), async (pedido, resposta) => {
    if (semSensiveis(pedido, resposta) || semSegundoFator(pedido, resposta)) return;
    const r = conferirPedidoDeTransferencia(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const pessoaId = acessoDo(pedido).sessao.pessoa.id;
    return comRecusa(resposta, async () => {
      const t = await naEmpresa(pedido, async (c) =>
        registrarTransferencia(c, pessoaId, r.valor, await hojeNaEmpresa(c)),
      );
      await registrar(pedido, "financeiro.transferiu", t.id, {
        contaDeSaidaId: t.contaDeSaidaId,
        contaDeEntradaId: t.contaDeEntradaId,
      });
      return resposta.code(201).send({ transferencia: t });
    });
  });

  app.post("/financeiro/transferencias/:id/estornar", exigir("editar"), async (pedido, resposta) => {
    if (semSensiveis(pedido, resposta) || semSegundoFator(pedido, resposta)) return;
    const { id } = pedido.params as { id: string };
    const naoEncontrada = () =>
      resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Transferência não encontrada." });
    if (!UUID.test(id)) return naoEncontrada();
    const r = conferir(PedidoDeEstornoDaTransferencia, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const pessoaId = acessoDo(pedido).sessao.pessoa.id;
    return comRecusa(resposta, async () => {
      const t = await naEmpresa(pedido, (c) => estornarTransferencia(c, pessoaId, id, r.valor.motivo));
      if (!t) return naoEncontrada();
      await registrar(pedido, "financeiro.estornou_transferencia", t.id, {});
      return { transferencia: t };
    });
  });
}
