/**
 * Rotas da qualificação por critérios (M9-12, decisão 0079). Módulo "vendas": ver os critérios do funil e a conta da
 * nota do negócio, quem vê vendas; mudar os critérios e pedir a sugestão da IA, quem tem "aprovar"; marcar critérios na
 * ficha, quem edita o negócio (com o alcance dele).
 */
import {
  conferir,
  conferirPedidoDeQualificacaoDoFunil,
  PedidoDeMarcarCriterios,
  PedidoDeSugestaoDeCriterios,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  marcarCriterios,
  qualificacaoDoFunil,
  qualificacaoDoNegocio,
  salvarQualificacaoDoFunil,
} from "./qualificacao.ts";
import { RecusaDeVendas } from "./recusa.ts";
import { type AcaoEmVendas, buscarNegocio, quemOlhaNegocios } from "./servico.ts";
import { type OpcoesDaSugestao, sugerirCriterios } from "./sugestao-de-criterios.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply, o: string) =>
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

export interface OpcoesDasRotasDaQualificacao extends OpcoesDaSugestao {
  verificador: Verificador;
}

export function registrarRotasDaQualificacao(app: FastifyInstance, o: OpcoesDasRotasDaQualificacao): void {
  const { verificador, poolApp } = o;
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

  // Os critérios do funil e a regra do lead frio (Vendas › Configurações, no editor do funil).
  app.get(
    "/vendas/funis/:id/qualificacao",
    { preHandler: verificador.exigir("vendas", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta, "Funil");
      const q = await naEmpresa(pedido, (c) => qualificacaoDoFunil(c, id));
      return q ? { qualificacao: q } : naoEncontrado(resposta, "Funil");
    },
  );
  app.post(
    "/vendas/funis/:id/qualificacao",
    { preHandler: verificador.exigir("vendas", "aprovar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta, "Funil");
      const r = conferirPedidoDeQualificacaoDoFunil(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const q = await naEmpresa(pedido, (c) => salvarQualificacaoDoFunil(c, id, r.valor));
        if (!q) return naoEncontrado(resposta, "Funil");
        await registrar(
          pedido,
          "funil.mudou_qualificacao",
          { tipo: "funil", id },
          { criterios: q.criterios.length, leadFrio: q.leadFrio.regra },
        );
        return { qualificacao: q };
      });
    },
  );
  app.post(
    "/vendas/funis/:id/qualificacao/sugerir",
    { preHandler: verificador.exigir("vendas", "aprovar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta, "Funil");
      const r = conferir(PedidoDeSugestaoDeCriterios, pedido.body ?? {});
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const criterios = await sugerirCriterios(
          o,
          acessoDo(pedido).sessao.empresaId,
          acessoDo(pedido).sessao.pessoa.id,
          id,
          r.valor.objetivo ?? null,
        );
        await registrar(
          pedido,
          "funil.pediu_sugestao_de_criterios",
          { tipo: "funil", id },
          { criterios: criterios.length },
        );
        return { criterios };
      });
    },
  );

  // A conta da nota na ficha do negócio e as marcas de uma pessoa.
  app.get(
    "/vendas/negocios/:id/qualificacao",
    { preHandler: verificador.exigir("vendas", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta, "Negócio");
      const q = await naEmpresa(pedido, async (c) =>
        (await buscarNegocio(c, [olha(pedido, "ver")], id)) ? qualificacaoDoNegocio(c, id) : null,
      );
      return q ? { qualificacao: q } : naoEncontrado(resposta, "Negócio");
    },
  );
  app.post(
    "/vendas/negocios/:id/qualificacao",
    { preHandler: verificador.exigir("vendas", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta, "Negócio");
      const r = conferir(PedidoDeMarcarCriterios, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) =>
          marcarCriterios(
            c,
            [olha(pedido, "editar"), olha(pedido, "ver")],
            { pessoaId: acessoDo(pedido).sessao.pessoa.id, agenteId: null },
            id,
            r.valor.marcas,
            null,
          ),
        );
        if (!feito) return naoEncontrado(resposta, "Negócio");
        await registrar(
          pedido,
          "negocio.avaliou",
          { tipo: "negocio", id },
          { nota: feito.qualificacao.nota, quente: feito.ficouQuente, leadFrio: feito.leadFrio },
        );
        return { qualificacao: feito.qualificacao, leadFrio: feito.leadFrio };
      });
    },
  );
}
