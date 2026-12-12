/**
 * Rotas das propostas (M9-08, decisão 0076). Na empresa (módulo "vendas": ver, criar o rascunho, editar e enviar) e
 * as públicas da página do link (sem login, em /publico/propostas/*), que só alcançam a proposta do link.
 */
import {
  conferir,
  conferirPedidoDeEnviarProposta,
  PedidoDeAceite,
  PedidoDeCodigoDoAceite,
  PedidoDeMudarProposta,
  PedidoDeProposta,
  PedidoDeRecusa,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { quemOlhaConversas } from "../conversas/servico.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  abrirPropostaPublica,
  aceitarProposta,
  apagarRascunho,
  arquivoDaProposta,
  buscarProposta,
  criarProposta,
  enviarProposta,
  listarPropostas,
  logoPublico,
  mudarProposta,
  type OpcoesDasPropostas,
  pdfPublico,
  pedirCodigoDoAceite,
  propostaDoLink,
  recusarProposta,
} from "./propostas.ts";
import { type AcaoEmVendas, quemOlhaNegocios, RecusaDeVendas } from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrada = (resposta: FastifyReply) =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Proposta não encontrada." });

const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
  try {
    return await trabalho();
  } catch (erro) {
    if (erro instanceof RecusaDeVendas)
      return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
    throw erro;
  }
};

const pdf = (resposta: FastifyReply, a: { dados: Buffer; nome: string }) =>
  resposta
    .header("content-type", "application/pdf")
    .header("content-disposition", `inline; filename="${a.nome}"`)
    .header("cache-control", "private, no-store")
    .send(a.dados);

export interface OpcoesDasRotasDasPropostas extends OpcoesDasPropostas {
  verificador: Verificador;
}

export function registrarRotasDasPropostas(app: FastifyInstance, o: OpcoesDasRotasDasPropostas): void {
  const { verificador, poolApp } = o;
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const olha = (pedido: FastifyRequest, acao: AcaoEmVendas) => {
    const { sessao, permissoes } = acessoDo(pedido);
    return quemOlhaNegocios(permissoes, sessao.pessoa.id, acao);
  };
  const registrar = (pedido: FastifyRequest, acao: string, id: string, detalhes = {}) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo: { tipo: "proposta", id },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  };

  app.get(
    "/vendas/negocios/:id/propostas",
    { preHandler: verificador.exigir("vendas", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrada(resposta);
      const lista = await naEmpresa(pedido, (c) => listarPropostas(c, o, [olha(pedido, "ver")], id));
      return lista ? { propostas: lista } : naoEncontrada(resposta);
    },
  );

  app.post(
    "/vendas/propostas",
    { preHandler: verificador.exigir("vendas", "criar") },
    async (pedido, resposta) => {
      const r = conferir(PedidoDeProposta, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      return comRecusa(resposta, async () => {
        const proposta = await naEmpresa(pedido, (c) =>
          criarProposta(
            c,
            [olha(pedido, "criar"), olha(pedido, "ver")],
            { pessoaId: sessao.pessoa.id, agenteId: null },
            r.valor,
          ),
        );
        if (!proposta)
          return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Negócio não encontrado." });
        await registrar(pedido, "proposta.criou", proposta.id, {
          negocioId: proposta.negocioId,
          numero: proposta.numero,
        });
        return resposta.code(201).send({ proposta });
      });
    },
  );

  app.get(
    "/vendas/propostas/:id",
    { preHandler: verificador.exigir("vendas", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrada(resposta);
      const proposta = await naEmpresa(pedido, (c) => buscarProposta(c, o, [olha(pedido, "ver")], id));
      return proposta ? { proposta } : naoEncontrada(resposta);
    },
  );

  app.post(
    "/vendas/propostas/:id",
    { preHandler: verificador.exigir("vendas", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrada(resposta);
      const r = conferir(PedidoDeMudarProposta, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      return comRecusa(resposta, async () => {
        const proposta = await naEmpresa(pedido, (c) =>
          mudarProposta(
            c,
            [olha(pedido, "editar"), olha(pedido, "ver")],
            { pessoaId: sessao.pessoa.id, agenteId: null },
            id,
            r.valor,
          ),
        );
        if (!proposta) return naoEncontrada(resposta);
        await registrar(pedido, "proposta.mudou", proposta.id, { versao: proposta.versao, de: id });
        return { proposta };
      });
    },
  );

  // Apagar o rascunho que nunca foi enviado (ajuste da M9-08, decisão 0098).
  app.delete(
    "/vendas/propostas/:id",
    { preHandler: verificador.exigir("vendas", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrada(resposta);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) =>
          apagarRascunho(c, [olha(pedido, "editar"), olha(pedido, "ver")], id),
        );
        if (!feito) return naoEncontrada(resposta);
        await registrar(pedido, "proposta.apagou", id, { negocioId: feito.negocioId, numero: feito.numero });
        return { ok: true };
      });
    },
  );

  app.post(
    "/vendas/propostas/:id/enviar",
    { preHandler: verificador.exigir("vendas", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrada(resposta);
      const r = conferirPedidoDeEnviarProposta(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao, permissoes } = acessoDo(pedido);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) =>
          enviarProposta(
            c,
            o,
            sessao.empresaId as string,
            [olha(pedido, "editar"), olha(pedido, "ver")],
            [quemOlhaConversas(permissoes, sessao.pessoa.id, "criar")],
            { pessoaId: sessao.pessoa.id, agenteId: null },
            id,
            r.valor,
          ),
        );
        if (!feito) return naoEncontrada(resposta);
        if (feito.mensagemId) await o.enviar(sessao.empresaId as string, feito.mensagemId);
        await registrar(pedido, "proposta.enviou", id, { meio: r.valor.meio });
        return feito;
      });
    },
  );

  for (const qual of ["pdf", "comprovante"] as const)
    app.get(
      `/vendas/propostas/:id/${qual}`,
      { preHandler: verificador.exigir("vendas", "ver") },
      async (pedido, resposta) => {
        const { id } = pedido.params as { id: string };
        if (!UUID.test(id)) return naoEncontrada(resposta);
        const a = await naEmpresa(pedido, (c) => arquivoDaProposta(c, o, [olha(pedido, "ver")], id, qual));
        return a ? pdf(resposta, a) : naoEncontrada(resposta);
      },
    );

  // As rotas públicas (o contato, pelo link): só a proposta do link, na empresa dela.
  const peloLink = async <T>(
    pedido: FastifyRequest,
    resposta: FastifyReply,
    trabalho: (c: pg.PoolClient, alvo: { empresaId: string; propostaId: string }) => Promise<T>,
  ) => {
    const { codigo } = pedido.params as { codigo: string };
    const alvo = await propostaDoLink(poolApp, codigo);
    if (!alvo) return naoEncontrada(resposta);
    return comRecusa(resposta, () => comEmpresa(poolApp, alvo.empresaId, (c) => trabalho(c, alvo)));
  };
  const daOrigem = (pedido: FastifyRequest) => {
    const origem = origemDoPedido(pedido);
    const agente = pedido.headers["user-agent"];
    return {
      ip: origem.ip,
      aparelho: (Array.isArray(agente) ? agente[0] : agente)?.slice(0, 500) ?? origem.aparelho,
    };
  };
  const registrarPublico = (
    empresaId: string,
    acao: string,
    id: string,
    pedido: FastifyRequest,
    detalhes = {},
  ) =>
    auditar(
      poolApp,
      {
        empresaId,
        ator: { tipo: "sistema", servico: "proposta-publica" },
        acao,
        alvo: { tipo: "proposta", id },
        origem: { canal: "sistema", ip: daOrigem(pedido).ip, aparelho: null },
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );

  app.get("/publico/propostas/:codigo", async (pedido, resposta) =>
    peloLink(pedido, resposta, async (c, alvo) => {
      const p = await abrirPropostaPublica(c, alvo.propostaId);
      if (!p) return naoEncontrada(resposta);
      resposta.header("cache-control", "no-store");
      return { proposta: p };
    }),
  );
  app.get("/publico/propostas/:codigo/pdf", async (pedido, resposta) =>
    peloLink(pedido, resposta, async (c, alvo) => {
      const a = await pdfPublico(c, o, alvo.propostaId);
      return a ? pdf(resposta, a) : naoEncontrada(resposta);
    }),
  );
  app.get("/publico/propostas/:codigo/logo", async (pedido, resposta) =>
    peloLink(pedido, resposta, async (c) => {
      const l = await logoPublico(c);
      return l
        ? resposta
            .header("content-type", l.tipo)
            .header("cache-control", "private, max-age=300")
            .send(l.imagem)
        : naoEncontrada(resposta);
    }),
  );
  // As ações: a transação termina antes de a mensagem ir à fila e de a auditoria ser gravada.
  const alvoDo = (pedido: FastifyRequest) =>
    propostaDoLink(poolApp, (pedido.params as { codigo: string }).codigo);
  app.post("/publico/propostas/:codigo/codigo", { bodyLimit: 4096 }, async (pedido, resposta) => {
    const r = conferir(PedidoDeCodigoDoAceite, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const alvo = await alvoDo(pedido);
    if (!alvo) return naoEncontrada(resposta);
    return comRecusa(resposta, async () => {
      const feito = await comEmpresa(poolApp, alvo.empresaId, (c) =>
        pedirCodigoDoAceite(c, alvo.propostaId, r.valor.nome, daOrigem(pedido)),
      );
      await o.enviar(alvo.empresaId, feito.mensagemId);
      return { por: feito.por };
    });
  });
  app.post("/publico/propostas/:codigo/aceitar", { bodyLimit: 4096 }, async (pedido, resposta) => {
    const r = conferir(PedidoDeAceite, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const alvo = await alvoDo(pedido);
    if (!alvo) return naoEncontrada(resposta);
    return comRecusa(resposta, async () => {
      const feito = await comEmpresa(poolApp, alvo.empresaId, (c) =>
        aceitarProposta(c, o, alvo.empresaId, alvo.propostaId, r.valor, daOrigem(pedido)),
      );
      if ("erro" in feito) return resposta.code(400).send({ code: "CODIGO_ERRADO", message: feito.erro });
      // A cobrança mandada pela conversa (M10-06) vai à fila depois do commit (no silêncio da cobrança, espera o fim).
      if (feito.mensagemDaCobranca)
        await o.enviar(alvo.empresaId, feito.mensagemDaCobranca, feito.esperaDaCobranca);
      await registrarPublico(alvo.empresaId, "proposta.aceita", alvo.propostaId, pedido);
      return { situacao: feito.situacao, aceitaEm: feito.aceite?.em ?? null };
    });
  });
  app.post("/publico/propostas/:codigo/recusar", { bodyLimit: 4096 }, async (pedido, resposta) => {
    const r = conferir(PedidoDeRecusa, pedido.body ?? {});
    if (!r.ok) return invalido(resposta, r.problemas);
    const alvo = await alvoDo(pedido);
    if (!alvo) return naoEncontrada(resposta);
    return comRecusa(resposta, async () => {
      await comEmpresa(poolApp, alvo.empresaId, (c) =>
        recusarProposta(c, alvo.propostaId, r.valor.motivo ?? null),
      );
      await registrarPublico(alvo.empresaId, "proposta.recusada", alvo.propostaId, pedido);
      return { situacao: "recusada" };
    });
  });
}
