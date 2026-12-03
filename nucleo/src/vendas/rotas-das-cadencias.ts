/**
 * Rotas das cadências de follow-up (M9-09, decisão 0077). Módulo "vendas": ver as cadências e as regras, quem vê
 * vendas; criar e mudar as cadências e as regras, quem tem "aprovar" (o administrador); pôr e parar o negócio numa
 * cadência, quem edita o negócio (com o alcance dele).
 */
import {
  conferir,
  conferirPedidoDeCadencia,
  PedidoDeEntrarNaCadencia,
  type Problema,
  RegrasDeCadencia,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  buscarRegras,
  entrarNaCadencia,
  inscricoesDoNegocio,
  listarCadencias,
  pararCadenciaDoNegocio,
  salvarCadencia,
  salvarRegras,
} from "./cadencias.ts";
import { RecusaDeVendas } from "./recusa.ts";
import { type AcaoEmVendas, buscarNegocio, quemOlhaNegocios } from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply, o = "Negócio") =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrado.` });

const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
  try {
    return await trabalho();
  } catch (erro) {
    if (erro instanceof RecusaDeVendas)
      return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
    throw erro;
  }
};

export function registrarRotasDasCadencias(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const olha = (pedido: FastifyRequest, acao: AcaoEmVendas) => {
    const { sessao, permissoes } = acessoDo(pedido);
    return quemOlhaNegocios(permissoes, sessao.pessoa.id, acao);
  };
  const registrar = (
    pedido: FastifyRequest,
    acao: string,
    alvo: { tipo: string; id: string },
    detalhes = {},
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

  // As cadências: ver, quem vê vendas; criar e mudar, quem tem "aprovar".
  app.get("/vendas/cadencias", { preHandler: verificador.exigir("vendas", "ver") }, async (pedido) => {
    const soAtivas = (pedido.query as { ativas?: string }).ativas === "1";
    return { cadencias: await naEmpresa(pedido, (c) => listarCadencias(c, soAtivas)) };
  });
  const salvar = async (pedido: FastifyRequest, resposta: FastifyReply, id: string | null) => {
    const r = conferirPedidoDeCadencia(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    return comRecusa(resposta, async () => {
      const cadencia = await naEmpresa(pedido, (c) =>
        salvarCadencia(c, acessoDo(pedido).sessao.pessoa.id, id, r.valor),
      );
      if (!cadencia)
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Cadência não encontrada." });
      await registrar(
        pedido,
        "cadencia.mudou",
        { tipo: "cadencia", id: cadencia.id },
        { criou: id === null, ativa: cadencia.ativa, passos: cadencia.passos.length },
      );
      return resposta.code(id ? 200 : 201).send({ cadencia });
    });
  };
  app.post("/vendas/cadencias", { preHandler: verificador.exigir("vendas", "aprovar") }, (pedido, resposta) =>
    salvar(pedido, resposta, null),
  );
  app.post(
    "/vendas/cadencias/:id",
    { preHandler: verificador.exigir("vendas", "aprovar") },
    (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id))
        return resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Cadência não encontrada." });
      return salvar(pedido, resposta, id);
    },
  );

  // As regras da empresa (Vendas > Configurações).
  app.get(
    "/vendas/regras-das-cadencias",
    { preHandler: verificador.exigir("vendas", "ver") },
    async (pedido) => ({
      regras: await naEmpresa(pedido, buscarRegras),
    }),
  );
  app.post(
    "/vendas/regras-das-cadencias",
    { preHandler: verificador.exigir("vendas", "aprovar") },
    async (pedido, resposta) => {
      const r = conferir(RegrasDeCadencia, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const regras = await naEmpresa(pedido, (c) => salvarRegras(c, r.valor));
      await registrar(
        pedido,
        "vendas.salvou_regras_das_cadencias",
        { tipo: "empresa", id: acessoDo(pedido).sessao.empresaId },
        regras,
      );
      return { regras };
    },
  );

  // Na ficha do negócio: as inscrições (ver), pôr numa cadência e parar (editar), com o alcance de quem pede.
  app.get(
    "/vendas/negocios/:id/cadencias",
    { preHandler: verificador.exigir("vendas", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const lista = await naEmpresa(pedido, async (c) =>
        (await buscarNegocio(c, [olha(pedido, "ver")], id)) ? inscricoesDoNegocio(c, id) : null,
      );
      return lista ? { inscricoes: lista } : naoEncontrado(resposta);
    },
  );
  app.post(
    "/vendas/negocios/:id/cadencias",
    { preHandler: verificador.exigir("vendas", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferir(PedidoDeEntrarNaCadencia, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const inscricao = await naEmpresa(pedido, async (c) =>
          (await buscarNegocio(c, [olha(pedido, "editar"), olha(pedido, "ver")], id))
            ? entrarNaCadencia(c, id, r.valor.cadenciaId, "manual", {
                pessoaId: acessoDo(pedido).sessao.pessoa.id,
                agenteId: null,
              })
            : null,
        );
        if (!inscricao) return naoEncontrado(resposta);
        await registrar(
          pedido,
          "negocio.entrou_na_cadencia",
          { tipo: "negocio", id },
          { cadenciaId: r.valor.cadenciaId, inscricaoId: inscricao.id },
        );
        return resposta.code(201).send({ inscricao });
      });
    },
  );
  app.post(
    "/vendas/negocios/:id/cadencias/parar",
    { preHandler: verificador.exigir("vendas", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const parou = await naEmpresa(pedido, async (c) =>
        (await buscarNegocio(c, [olha(pedido, "editar"), olha(pedido, "ver")], id))
          ? pararCadenciaDoNegocio(c, id)
          : null,
      );
      if (parou === null) return naoEncontrado(resposta);
      if (parou) await registrar(pedido, "negocio.parou_a_cadencia", { tipo: "negocio", id });
      return { parou };
    },
  );
}
