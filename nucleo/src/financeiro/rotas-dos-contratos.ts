/**
 * Rotas dos contratos recorrentes (M10-07, decisão 0090): ver com "ver" no financeiro (no alcance), criar com
 * "criar", mudar, pausar, retomar, encerrar e decidir o reajuste com "editar" (no alcance). Os valores nunca entram na
 * auditoria. Com o Asaas, cada período lançado aqui (ao criar, mudar ou retomar) ganha a cobrança, e a mensagem com o
 * link vai à fila de envio depois do commit.
 */
import {
  conferir,
  conferirPedidoDeContrato,
  conferirPedidoDeMudarContrato,
  FiltroDeContratos,
  PedidoDeEncerrarContrato,
  PedidoDeReajuste,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import type { ServicosDeCobranca } from "./cobrancas.ts";
import {
  buscarContrato,
  type CobrarPeriodos,
  criarContrato,
  decidirReajuste,
  encerrarContrato,
  listarContratos,
  mudarContrato,
  pausarOuRetomar,
  verContrato,
} from "./contratos.ts";
import { hojeNaEmpresa } from "./lancamentos.ts";
import { esperaDoSilencio } from "./regras-da-cobranca.ts";
import { RecusaDoFinanceiro } from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply) =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Contrato não encontrado." });

export interface OpcoesDosContratos {
  /** O cofre e os conectores do Asaas (sem eles, só os lançamentos). */
  pagamentos?: ServicosDeCobranca | null;
  /** Leva a mensagem com o link da cobrança à fila de envio. */
  /** `segundos`: quanto a mensagem espera antes de sair (o silêncio da cobrança, M10-14). */
  enviar?: (empresaId: string, mensagemId: string, segundos?: number) => Promise<void>;
}

export function registrarRotasDosContratos(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
  opcoes: OpcoesDosContratos = {},
): void {
  const cobrarDe = (pedido: FastifyRequest): CobrarPeriodos | null =>
    opcoes.pagamentos ? { servicos: opcoes.pagamentos, empresaId: acessoDo(pedido).sessao.empresaId } : null;
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  // M10-14: no silêncio da cobrança, a mensagem da fatura espera o fim dele para sair pelo WhatsApp.
  const mandar = async (pedido: FastifyRequest, mensagens: string[]) => {
    if (!mensagens.length || !opcoes.enviar) return;
    const espera = await naEmpresa(pedido, (c) => esperaDoSilencio(c));
    for (const m of mensagens) await opcoes.enviar(acessoDo(pedido).sessao.empresaId, m, espera);
  };
  const registrar = (pedido: FastifyRequest, acao: string, id: string, detalhes: Record<string, unknown>) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo: "contrato_financeiro", id },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  };
  const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDoFinanceiro)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      if ((erro as { code?: string }).code === "23503")
        return resposta
          .code(400)
          .send({ code: "RECUSADO", message: "Não encontrei o que foi indicado nesta empresa." });
      throw erro;
    }
  };
  const exigir = (acao: "ver" | "criar" | "editar") => ({
    preHandler: verificador.exigir("financeiro", acao),
  });

  app.get("/financeiro/contratos", exigir("ver"), async (pedido, resposta) => {
    const q = { ...(pedido.query as Record<string, string>) };
    for (const k of Object.keys(q)) if (q[k] === "") delete q[k];
    const r = conferir(FiltroDeContratos, q);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { filtro } = acessoDo(pedido);
    const contratos = await naEmpresa(pedido, (c) => listarContratos(c, r.valor, filtro));
    return { contratos };
  });

  app.get("/financeiro/contratos/:id", exigir("ver"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const { filtro } = acessoDo(pedido);
    const visto = await naEmpresa(pedido, async (c) => verContrato(c, id, filtro, await hojeNaEmpresa(c)));
    return visto ?? naoEncontrado(resposta);
  });

  app.post("/financeiro/contratos", exigir("criar"), async (pedido, resposta) => {
    const r = conferirPedidoDeContrato(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { sessao } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const { id, mensagens } = await criarContrato(
          c,
          { pessoaId: sessao.pessoa.id },
          r.valor,
          await hojeNaEmpresa(c),
          {},
          cobrarDe(pedido),
        );
        return { contrato: await buscarContrato(c, id, { tipo: "tudo" }), mensagens };
      });
      const contrato = feito.contrato;
      if (!contrato) return naoEncontrado(resposta);
      await mandar(pedido, feito.mensagens);
      await registrar(pedido, "financeiro.criou_contrato", contrato.id, {
        periodicidade: contrato.periodicidade,
        itens: contrato.itens.length,
      });
      return resposta.code(201).send({ contrato });
    });
  });

  app.post("/financeiro/contratos/:id", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const r = conferirPedidoDeMudarContrato(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { filtro } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const k = await buscarContrato(c, id, filtro);
        if (!k) return null;
        const mensagens = await mudarContrato(c, k, r.valor, await hojeNaEmpresa(c), cobrarDe(pedido));
        return { contrato: await buscarContrato(c, id, { tipo: "tudo" }), mensagens };
      });
      const contrato = feito?.contrato;
      if (!feito || !contrato) return naoEncontrado(resposta);
      await mandar(pedido, feito.mensagens);
      await registrar(pedido, "financeiro.mudou_contrato", id, { campos: Object.keys(r.valor).sort() });
      return { contrato };
    });
  });

  for (const [rota, pausar] of [
    ["pausar", true],
    ["retomar", false],
  ] as const)
    app.post(`/financeiro/contratos/:id/${rota}`, exigir("editar"), async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const { filtro } = acessoDo(pedido);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, async (c) => {
          const k = await buscarContrato(c, id, filtro);
          if (!k) return null;
          const mensagens = await pausarOuRetomar(c, k, pausar, await hojeNaEmpresa(c), cobrarDe(pedido));
          return { contrato: await buscarContrato(c, id, { tipo: "tudo" }), mensagens };
        });
        const contrato = feito?.contrato;
        if (!feito || !contrato) return naoEncontrado(resposta);
        await mandar(pedido, feito.mensagens);
        await registrar(
          pedido,
          pausar ? "financeiro.pausou_contrato" : "financeiro.retomou_contrato",
          id,
          {},
        );
        return { contrato };
      });
    });

  app.post("/financeiro/contratos/:id/encerrar", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const r = conferir(PedidoDeEncerrarContrato, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { filtro } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const k = await buscarContrato(c, id, filtro);
        if (!k) return null;
        const cancelados = await encerrarContrato(c, k, r.valor.motivo, r.valor.cancelarEmAberto ?? false);
        return { contrato: await buscarContrato(c, id, { tipo: "tudo" }), cancelados };
      });
      if (!feito) return naoEncontrado(resposta);
      await registrar(pedido, "financeiro.encerrou_contrato", id, { cancelados: feito.cancelados.length });
      return feito;
    });
  });

  app.post("/financeiro/contratos/:id/reajuste", exigir("editar"), async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const r = conferir(PedidoDeReajuste, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { filtro } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const contrato = await naEmpresa(pedido, async (c) => {
        const k = await buscarContrato(c, id, filtro);
        if (!k) return null;
        await decidirReajuste(c, k, r.valor, await hojeNaEmpresa(c));
        return buscarContrato(c, id, { tipo: "tudo" });
      });
      if (!contrato) return naoEncontrado(resposta);
      await registrar(
        pedido,
        r.valor.aplicar ? "financeiro.reajustou_contrato" : "financeiro.manteve_valor_do_contrato",
        id,
        {},
      );
      return { contrato };
    });
  });
}
