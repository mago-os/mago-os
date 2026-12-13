/**
 * Rotas da régua de cobrança (M10-08, decisão 0091): ver as réguas com "ver" no financeiro; criar e mudar com
 * "aprovar" (configurar); ver a régua de um lançamento com "ver" e parar ou retomar com "editar", no alcance. As regras
 * da cobrança (M10-14, decisão 0097: canais, silêncio, dias e limite): ver com "ver", mudar com "aprovar". Os textos e
 * os valores nunca entram na auditoria.
 */
import {
  conferir,
  conferirPedidoDeRegua,
  PedidoDaReguaDoLancamento,
  type Problema,
  RegrasDaCobranca,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { buscarLancamento, hojeNaEmpresa } from "./lancamentos.ts";
import { buscarRegrasDaCobranca, salvarRegrasDaCobranca } from "./regras-da-cobranca.ts";
import { listarReguas, pararOuRetomarRegua, salvarRegua, verReguaDoLancamento } from "./regua.ts";
import { RecusaDoFinanceiro } from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

export function registrarRotasDaRegua(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const registrar = (
    pedido: FastifyRequest,
    acao: string,
    alvo: { tipo: string; id: string },
    detalhes: Record<string, unknown>,
  ) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo,
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  };
  const exigir = (acao: "ver" | "editar" | "aprovar") => ({
    preHandler: verificador.exigir("financeiro", acao),
  });
  const naoEncontrada = (resposta: FastifyReply, o = "Régua") =>
    resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrada.` });

  // Com o fuso da empresa: a hora do envio vale nele, e a tela mostra qual é (ajuste de 13/12/2026).
  app.get("/financeiro/reguas", exigir("ver"), async (pedido) =>
    naEmpresa(pedido, async (c) => ({
      reguas: await listarReguas(c),
      fuso:
        (
          await c.query<{ fuso: string }>(
            "select fuso_horario as fuso from empresas where id = empresa_ativa()",
          )
        ).rows[0]?.fuso ?? "America/Sao_Paulo",
    })),
  );

  app.get("/financeiro/regras-da-cobranca", exigir("ver"), async (pedido) => ({
    regras: await naEmpresa(pedido, (c) => buscarRegrasDaCobranca(c)),
  }));
  app.post("/financeiro/regras-da-cobranca", exigir("aprovar"), async (pedido, resposta) => {
    const r = conferir(RegrasDaCobranca, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const regras = await naEmpresa(pedido, (c) => salvarRegrasDaCobranca(c, r.valor));
    const { sessao } = acessoDo(pedido);
    await registrar(
      pedido,
      "financeiro.mudou_regras_da_cobranca",
      { tipo: "empresa", id: sessao.empresaId },
      { canais: regras.canais, diasDaSemana: regras.diasDaSemana, limitePorSemana: regras.limitePorSemana },
    );
    return { regras };
  });

  const salvar = async (pedido: FastifyRequest, resposta: FastifyReply, id: string | null) => {
    const r = conferirPedidoDeRegua(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    try {
      const regua = await naEmpresa(pedido, (c) =>
        salvarRegua(c, r.valor, acessoDo(pedido).sessao.pessoa.id, id),
      );
      if (!regua) return naoEncontrada(resposta);
      await registrar(
        pedido,
        id ? "financeiro.mudou_regua" : "financeiro.criou_regua",
        { tipo: "regua_de_cobranca", id: regua.id },
        { ativa: regua.ativa, padrao: regua.padrao, passos: regua.passos.length },
      );
      if (!id) resposta.code(201);
      return { regua };
    } catch (erro) {
      if (erro instanceof RecusaDoFinanceiro)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      throw erro;
    }
  };
  app.post("/financeiro/reguas", exigir("aprovar"), (pedido, resposta) => salvar(pedido, resposta, null));
  app.post("/financeiro/reguas/:id", exigir("aprovar"), (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrada(resposta);
    return salvar(pedido, resposta, id);
  });

  app.get("/financeiro/lancamentos/:id/regua", exigir("ver"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrada(resposta, "Conta");
    const { filtro } = acessoDo(pedido);
    const regua = await naEmpresa(pedido, async (c) =>
      (await buscarLancamento(c, id, filtro, await hojeNaEmpresa(c))) ? verReguaDoLancamento(c, id) : null,
    );
    return regua ? { regua } : naoEncontrada(resposta, "Conta");
  });

  app.post("/financeiro/lancamentos/:id/regua", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrada(resposta, "Conta");
    const r = conferir(PedidoDaReguaDoLancamento, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { filtro } = acessoDo(pedido);
    const regua = await naEmpresa(pedido, async (c) => {
      const l = await buscarLancamento(c, id, filtro, await hojeNaEmpresa(c));
      if (!l || l.tipo !== "receita") return null;
      await pararOuRetomarRegua(c, id, r.valor.acao);
      return verReguaDoLancamento(c, id);
    });
    if (!regua) return naoEncontrada(resposta, "Conta");
    await registrar(
      pedido,
      r.valor.acao === "parar" ? "financeiro.parou_regua" : "financeiro.retomou_regua",
      { tipo: "lancamento_financeiro", id },
      {},
    );
    return { regua };
  });
}
