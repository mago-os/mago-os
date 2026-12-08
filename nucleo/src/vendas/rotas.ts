/**
 * Rotas de vendas (M9-04, decisão 0072). Módulo de permissão "vendas": ver, criar, editar (inclui mover e fechar) e
 * aprovar (configurar funis e motivos de perda; padrão: o administrador). O alcance vira o filtro. Cada mudança vira
 * evento de auditoria.
 */
import {
  conferir,
  conferirNotaDoLead,
  conferirPedidoDeFunil,
  conferirPedidoDeMudarNegocio,
  conferirPedidoDeNegocio,
  conferirPerfilDeClienteIdeal,
  FiltroDeNegocios,
  Id,
  NegocioNoCanal,
  PedidoDeMoverNegocio,
  type Problema,
  Texto,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { Type } from "typebox";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { quemOlhaContatos } from "../contatos/servico.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { acaoDoMovimento } from "./ferramentas.ts";
import { buscarPerfil, darNota, salvarPerfil, usarAgenteSdr } from "./sdr.ts";
import {
  type AcaoEmVendas,
  acontecimentosDoNegocio,
  arquivarFunil,
  buscarNegocio,
  criarNegocio,
  listarFunis,
  listarMotivos,
  listarNegocios,
  moverNegocio,
  mudarNegocio,
  quemOlhaNegocios,
  RecusaDeVendas,
  salvarFunil,
  salvarMotivos,
} from "./servico.ts";
import { devolverConversasAoGeral } from "./times.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PedidoDeMotivos = Type.Object(
  {
    motivos: Type.Array(
      Type.Object(
        { id: Type.Optional(Id), nome: Texto(80, "Motivo."), arquivado: Type.Optional(Type.Boolean()) },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 30 },
    ),
  },
  { additionalProperties: false },
);

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrado = (resposta: FastifyReply) =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Negócio não encontrado." });

export function registrarRotasDeVendas(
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
  const autor = (pedido: FastifyRequest) => ({ pessoaId: acessoDo(pedido).sessao.pessoa.id, agenteId: null });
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
  const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDeVendas)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      throw erro;
    }
  };

  // Funis e motivos: ver, todos que veem vendas; mudar, quem tem "aprovar" (o administrador).
  app.get("/vendas/funis", { preHandler: verificador.exigir("vendas", "ver") }, async (pedido) => {
    const todos = (pedido.query as { arquivados?: string }).arquivados === "1";
    return { funis: await naEmpresa(pedido, (c) => listarFunis(c, todos)) };
  });
  app.post(
    "/vendas/funis",
    { preHandler: verificador.exigir("vendas", "aprovar") },
    async (pedido, resposta) => {
      const r = conferirPedidoDeFunil(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        // M9-13: um funil padrão novo muda o time de quem usa o padrão.
        const funil = await naEmpresa(pedido, async (c) => {
          const f = await salvarFunil(c, null, r.valor);
          await devolverConversasAoGeral(c);
          return f;
        });
        await registrar(pedido, "funil.mudou", { tipo: "funil", id: funil.id }, { criou: true });
        return resposta.code(201).send({ funil });
      });
    },
  );
  app.post(
    "/vendas/funis/:id",
    { preHandler: verificador.exigir("vendas", "aprovar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const corpo = (pedido.body ?? {}) as { arquivado?: unknown };
      if (typeof corpo.arquivado === "boolean" && Object.keys(corpo).length === 1)
        return comRecusa(resposta, async () => {
          await naEmpresa(pedido, async (c) => {
            await arquivarFunil(c, id, corpo.arquivado as boolean);
            await devolverConversasAoGeral(c);
          });
          await registrar(pedido, "funil.mudou", { tipo: "funil", id }, { arquivado: corpo.arquivado });
          return { ok: true };
        });
      const r = conferirPedidoDeFunil(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const funil = await naEmpresa(pedido, async (c) => {
          const f = await salvarFunil(c, id, r.valor);
          await devolverConversasAoGeral(c);
          return f;
        });
        await registrar(pedido, "funil.mudou", { tipo: "funil", id });
        return { funil };
      });
    },
  );
  app.get("/vendas/motivos", { preHandler: verificador.exigir("vendas", "ver") }, async (pedido) => {
    const todos = (pedido.query as { arquivados?: string }).arquivados === "1";
    return { motivos: await naEmpresa(pedido, (c) => listarMotivos(c, todos)) };
  });
  app.post(
    "/vendas/motivos",
    { preHandler: verificador.exigir("vendas", "aprovar") },
    async (pedido, resposta) => {
      const r = conferir(PedidoDeMotivos, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const motivos = await naEmpresa(pedido, (c) => salvarMotivos(c, r.valor.motivos));
        await registrar(pedido, "funil.mudou", {
          tipo: "motivos_de_perda",
          id: acessoDo(pedido).sessao.empresaId,
        });
        return { motivos };
      });
    },
  );

  // Negócios.
  app.get(
    "/vendas/negocios",
    { preHandler: verificador.exigir("vendas", "ver") },
    async (pedido, resposta) => {
      const q = { ...(pedido.query as Record<string, string>) };
      for (const k of Object.keys(q)) if (q[k] === "") delete q[k];
      const r = conferir(FiltroDeNegocios, q);
      if (!r.ok) return invalido(resposta, r.problemas);
      return { negocios: await naEmpresa(pedido, (c) => listarNegocios(c, [olha(pedido, "ver")], r.valor)) };
    },
  );

  app.post(
    "/vendas/negocios",
    { preHandler: verificador.exigir("vendas", "criar") },
    async (pedido, resposta) => {
      const r = conferirPedidoDeNegocio(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const negocio = await naEmpresa(pedido, (c) =>
          criarNegocio(c, [olha(pedido, "criar")], autor(pedido), r.valor, "manual", null, [
            quemOlhaContatos(acessoDo(pedido).permissoes, acessoDo(pedido).sessao.pessoa.id, "ver"),
          ]),
        );
        await registrar(pedido, "negocio.criou", { tipo: "negocio", id: negocio.id }, { origem: "manual" });
        return resposta.code(201).send({ negocio });
      });
    },
  );

  app.get(
    "/vendas/negocios/:id",
    { preHandler: verificador.exigir("vendas", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const feito = await naEmpresa(pedido, async (c) => {
        const negocio = await buscarNegocio(c, [olha(pedido, "ver")], id);
        return negocio ? { negocio, acontecimentos: await acontecimentosDoNegocio(c, id) } : null;
      });
      return feito ?? naoEncontrado(resposta);
    },
  );

  app.post(
    "/vendas/negocios/:id",
    { preHandler: verificador.exigir("vendas", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferirPedidoDeMudarNegocio(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) =>
          mudarNegocio(c, [olha(pedido, "editar"), olha(pedido, "ver")], autor(pedido), id, r.valor),
        );
        if (!feito) return naoEncontrado(resposta);
        if (feito.campos.length > 0)
          await registrar(pedido, "negocio.mudou", { tipo: "negocio", id }, { campos: feito.campos });
        return { negocio: feito.negocio };
      });
    },
  );

  app.post(
    "/vendas/negocios/:id/mover",
    { preHandler: verificador.exigir("vendas", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferir(PedidoDeMoverNegocio, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) =>
          moverNegocio(c, [olha(pedido, "editar"), olha(pedido, "ver")], autor(pedido), id, r.valor),
        );
        if (!feito) return naoEncontrado(resposta);
        if (feito.deEtapaId !== feito.paraEtapaId)
          await registrar(
            pedido,
            acaoDoMovimento(feito),
            { tipo: "negocio", id },
            {
              deEtapaId: feito.deEtapaId,
              paraEtapaId: feito.paraEtapaId,
              ...(feito.negocio.motivoDaPerda ? { motivoDaPerdaId: feito.negocio.motivoDaPerda.id } : {}),
            },
          );
        return { negocio: feito.negocio };
      });
    },
  );

  // A nota do lead (M9-06): uma pessoa também dá ou corrige, na ficha do negócio.
  app.post(
    "/vendas/negocios/:id/nota",
    { preHandler: verificador.exigir("vendas", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferirNotaDoLead(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, (c) =>
          darNota(c, [olha(pedido, "editar"), olha(pedido, "ver")], autor(pedido), id, r.valor),
        );
        if (!feito) return naoEncontrado(resposta);
        await registrar(
          pedido,
          "negocio.avaliou",
          { tipo: "negocio", id },
          { nota: r.valor.valor, quente: feito.ficouQuente },
        );
        return { negocio: feito.negocio };
      });
    },
  );

  // O perfil de cliente ideal (M9-06): ver, quem vê vendas; mudar, quem tem "aprovar" (o administrador).
  app.get("/vendas/perfil", { preHandler: verificador.exigir("vendas", "ver") }, async (pedido) => ({
    perfil: await naEmpresa(pedido, buscarPerfil),
  }));
  app.post(
    "/vendas/perfil",
    { preHandler: verificador.exigir("vendas", "aprovar") },
    async (pedido, resposta) => {
      const r = conferirPerfilDeClienteIdeal(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const perfil = await naEmpresa(pedido, (c) =>
          salvarPerfil(c, acessoDo(pedido).sessao.pessoa.id, r.valor),
        );
        await registrar(pedido, "vendas.salvou_perfil", {
          tipo: "empresa",
          id: acessoDo(pedido).sessao.empresaId,
        });
        return { perfil };
      });
    },
  );

  // "Usar o agente SDR" num canal (M9-06): quem configura canais, como "Usar o agente Atendimento".
  app.post(
    "/canais/:id/sdr",
    { preHandler: verificador.exigir("canais", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return resposta.code(404).send({ code: "NAO_ENCONTRADO" });
      const feito = await naEmpresa(pedido, (c) => usarAgenteSdr(c, acessoDo(pedido).sessao.pessoa.id, id));
      if (!feito) return resposta.code(404).send({ code: "NAO_ENCONTRADO" });
      await registrar(pedido, "canal.usou_sdr", { tipo: "canal", id }, feito);
      return resposta.code(feito.criou ? 201 : 200).send(feito);
    },
  );

  // A opção do canal (Configurações > Canais): quem configura canais.
  app.get(
    "/canais/:id/negocio",
    { preHandler: verificador.exigir("canais", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return resposta.code(404).send({ code: "NAO_ENCONTRADO" });
      const r = await naEmpresa(pedido, (c) =>
        c.query<{ ligado: boolean; funil: string | null }>(
          `select negocio_para_contato_novo as ligado, funil_para_contato_novo as funil from canais_de_contato
          where id = $1 and empresa_id = empresa_ativa()`,
          [id],
        ),
      );
      const l = r.rows[0];
      return l
        ? { criarParaContatoNovo: l.ligado, funilId: l.funil }
        : resposta.code(404).send({ code: "NAO_ENCONTRADO" });
    },
  );
  app.post(
    "/canais/:id/negocio",
    { preHandler: verificador.exigir("canais", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return resposta.code(404).send({ code: "NAO_ENCONTRADO" });
      const r = conferir(NegocioNoCanal, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const feito = await naEmpresa(pedido, async (c) => {
        if (r.valor.funilId) {
          const f = await c.query(
            "select 1 from funis where id = $1 and empresa_id = empresa_ativa() and not arquivado",
            [r.valor.funilId],
          );
          if (!f.rowCount) return "funil";
        }
        const u = await c.query(
          `update canais_de_contato set negocio_para_contato_novo = $2, funil_para_contato_novo = $3, atualizado_em = now()
          where id = $1 and empresa_id = empresa_ativa()`,
          [id, r.valor.criarParaContatoNovo, r.valor.funilId],
        );
        // M9-13: o funil do canal escolhe o time; o especialista de outro time devolve a conversa ao geral.
        if (u.rowCount) await devolverConversasAoGeral(c);
        return u.rowCount ? "ok" : null;
      });
      if (feito === "funil")
        return resposta.code(400).send({ code: "RECUSADO", message: "Funil não encontrado." });
      if (!feito) return resposta.code(404).send({ code: "NAO_ENCONTRADO" });
      await registrar(
        pedido,
        "canal.mudou",
        { tipo: "canal", id },
        { negocioParaContatoNovo: r.valor.criarParaContatoNovo },
      );
      return r.valor;
    },
  );
}
