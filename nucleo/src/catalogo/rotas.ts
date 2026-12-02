/**
 * Rotas do catálogo (M9-03, decisão 0071). Módulo de permissão "catalogo": ver (todos), criar e editar (inclui
 * arquivar; o administrador e quem ele liberar). Nada se apaga de vez. Cada mudança vira evento de auditoria.
 */
import {
  conferir,
  conferirPedidoDeItemDoCatalogo,
  conferirPedidoDeMudarItemDoCatalogo,
  conferirPedidoDeMudarPacote,
  conferirPedidoDePacote,
  FiltroDoCatalogo,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { registrarMudanca } from "./ferramentas.ts";
import {
  buscarItem,
  buscarPacote,
  criarItem,
  criarPacote,
  listarCatalogo,
  mudarItem,
  mudarPacote,
  RecusaDoCatalogo,
} from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply) =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Não encontrado no catálogo." });

export function registrarRotasDoCatalogo(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const registrar =
    (pedido: FastifyRequest, tipo: string) =>
    (acao: string, id: string, detalhes: Record<string, unknown>) => {
      const { sessao } = acessoDo(pedido);
      return auditar(
        poolApp,
        {
          empresaId: sessao.empresaId,
          ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
          acao,
          alvo: { tipo, id },
          origem: origemDoPedido(pedido),
          rastreio: pedido.id,
          detalhes,
        },
        pedido.log,
      );
    };
  /** Recusas do catálogo viram 400 com a mensagem; o resto segue como erro. */
  const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDoCatalogo)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      throw erro;
    }
  };

  app.get("/catalogo", { preHandler: verificador.exigir("catalogo", "ver") }, async (pedido, resposta) => {
    const q = { ...(pedido.query as Record<string, string>) };
    for (const k of Object.keys(q)) if (q[k] === "") delete q[k];
    const r = conferir(FiltroDoCatalogo, q);
    if (!r.ok) return invalido(resposta, r.problemas);
    return { itens: await naEmpresa(pedido, (c) => listarCatalogo(c, r.valor)) };
  });

  app.get(
    "/catalogo/itens/:id",
    { preHandler: verificador.exigir("catalogo", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const item = await naEmpresa(pedido, (c) => buscarItem(c, id));
      return item ? { item } : naoEncontrado(resposta);
    },
  );

  app.post(
    "/catalogo/itens",
    { preHandler: verificador.exigir("catalogo", "criar") },
    async (pedido, resposta) => {
      const r = conferirPedidoDeItemDoCatalogo(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const { sessao } = acessoDo(pedido);
        const item = await naEmpresa(pedido, (c) =>
          criarItem(c, { pessoaId: sessao.pessoa.id, agenteId: null }, r.valor),
        );
        await registrar(pedido, "item_do_catalogo")("catalogo.criou", item.id, { tipo: item.tipo });
        return resposta.code(201).send({ item });
      });
    },
  );

  app.post(
    "/catalogo/itens/:id",
    { preHandler: verificador.exigir("catalogo", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferirPedidoDeMudarItemDoCatalogo(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) => mudarItem(c, id, r.valor));
        if (!feito) return naoEncontrado(resposta);
        await registrarMudanca(registrar(pedido, "item_do_catalogo"), id, feito);
        return { item: feito.item };
      });
    },
  );

  app.get(
    "/catalogo/pacotes/:id",
    { preHandler: verificador.exigir("catalogo", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const pacote = await naEmpresa(pedido, (c) => buscarPacote(c, id));
      return pacote ? { pacote } : naoEncontrado(resposta);
    },
  );

  app.post(
    "/catalogo/pacotes",
    { preHandler: verificador.exigir("catalogo", "criar") },
    async (pedido, resposta) => {
      const r = conferirPedidoDePacote(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const { sessao } = acessoDo(pedido);
        const pacote = await naEmpresa(pedido, (c) => criarPacote(c, sessao.pessoa.id, r.valor));
        await registrar(pedido, "pacote_do_catalogo")("catalogo.criou", pacote.id, { tipo: "pacote" });
        return resposta.code(201).send({ pacote });
      });
    },
  );

  app.post(
    "/catalogo/pacotes/:id",
    { preHandler: verificador.exigir("catalogo", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferirPedidoDeMudarPacote(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) => mudarPacote(c, id, r.valor));
        if (!feito) return naoEncontrado(resposta);
        const reg = registrar(pedido, "pacote_do_catalogo");
        if (feito.campos.includes("situacao"))
          await reg(
            feito.pacote.situacao === "arquivado" ? "catalogo.arquivou" : "catalogo.desarquivou",
            id,
            {},
          );
        const outros = feito.campos.filter((x) => x !== "situacao");
        if (outros.length > 0) await reg("catalogo.mudou", id, { campos: outros });
        return { pacote: feito.pacote };
      });
    },
  );
}
