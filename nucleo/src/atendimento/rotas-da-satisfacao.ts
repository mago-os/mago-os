/**
 * Rotas da pesquisa de satisfação (M11-11, decisão 0114) e do painel do atendimento (M11-12, decisão 0115). A da equipe (Atendimento > Satisfação e o painel do M11-12)
 * pede "atendimento: ver", com o alcance virando o filtro. As públicas (sem login, em /publico/pesquisas/*) só alcançam
 * a pesquisa do link: a página mostra o nome da empresa e do que se trata, e grava a nota uma vez só.
 */
import {
  conferir,
  FiltroDaSatisfacao,
  FiltroDoPainel,
  PedidoDeNota,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { painelDoAtendimento } from "./painel.ts";
import { listarSatisfacao, pesquisaDoLink, pesquisaPublica, responderPesquisa } from "./satisfacao.ts";
import { quemOlhaChamados, RecusaDoAtendimento } from "./servico.ts";

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const naoEncontrada = (resposta: FastifyReply) =>
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Pesquisa não encontrada." });

export function registrarRotasDaSatisfacao(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  app.get(
    "/atendimento/satisfacao",
    { preHandler: verificador.exigir("atendimento", "ver") },
    async (pedido, resposta) => {
      const q = { ...(pedido.query as Record<string, unknown>) };
      for (const k of Object.keys(q)) if (q[k] === "") delete q[k];
      for (const k of ["dias", "notaAte"])
        if (typeof q[k] === "string" && /^\d+$/.test(q[k])) q[k] = Number(q[k]);
      if (q.paraMelhoria === "true" || q.paraMelhoria === "false") q.paraMelhoria = q.paraMelhoria === "true";
      const r = conferir(FiltroDaSatisfacao, q);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao, permissoes } = acessoDo(pedido);
      return {
        satisfacao: await comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, (c) =>
          listarSatisfacao(c, [quemOlhaChamados(permissoes, sessao.pessoa.id, "ver")], r.valor),
        ),
      };
    },
  );

  // O painel do atendimento (M11-12): só leitura, no mesmo alcance. A exportação em CSV sai deste mesmo painel.
  app.get(
    "/atendimento/painel",
    { preHandler: verificador.exigir("atendimento", "ver") },
    async (pedido, resposta) => {
      const q = { ...(pedido.query as Record<string, unknown>) };
      for (const k of Object.keys(q)) if (q[k] === "") delete q[k];
      if (typeof q.dias === "string" && /^\d+$/.test(q.dias)) q.dias = Number(q.dias);
      const r = conferir(FiltroDoPainel, q);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao, permissoes } = acessoDo(pedido);
      return {
        painel: await comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, (c) =>
          painelDoAtendimento(c, [quemOlhaChamados(permissoes, sessao.pessoa.id, "ver")], r.valor),
        ),
      };
    },
  );

  // As públicas: só a pesquisa do link, na empresa dela.
  const peloLink = async (pedido: FastifyRequest) =>
    pesquisaDoLink(poolApp, (pedido.params as { codigo: string }).codigo);

  app.get("/publico/pesquisas/:codigo", async (pedido, resposta) => {
    const alvo = await peloLink(pedido);
    if (!alvo) return naoEncontrada(resposta);
    const p = await comEmpresa(poolApp, alvo.empresaId, (c) => pesquisaPublica(c, alvo.pesquisaId));
    if (!p) return naoEncontrada(resposta);
    resposta.header("cache-control", "no-store");
    return { pesquisa: p };
  });

  app.post("/publico/pesquisas/:codigo", { bodyLimit: 4096 }, async (pedido, resposta) => {
    const r = conferir(PedidoDeNota, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const alvo = await peloLink(pedido);
    if (!alvo) return naoEncontrada(resposta);
    let feito: Awaited<ReturnType<typeof responderPesquisa>>;
    try {
      feito = await comEmpresa(poolApp, alvo.empresaId, (c) =>
        responderPesquisa(c, alvo.pesquisaId, r.valor.nota, r.valor.comentario),
      );
    } catch (erro) {
      if (erro instanceof RecusaDoAtendimento)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      throw erro;
    }
    if (feito === "nao") return naoEncontrada(resposta);
    if (feito === "respondida")
      return resposta
        .code(409)
        .send({ code: "JA_RESPONDIDA", message: "Esta pesquisa já foi respondida. Obrigado!" });
    if (feito === "vencida")
      return resposta.code(410).send({
        code: "VENCIDA",
        message: "O prazo para responder esta pesquisa terminou. Obrigado mesmo assim!",
      });
    await auditar(
      poolApp,
      {
        empresaId: alvo.empresaId,
        ator: { tipo: "sistema", servico: "pesquisa-publica" },
        acao: "atendimento.pesquisa_respondida",
        alvo: { tipo: "pesquisa_de_satisfacao", id: alvo.pesquisaId },
        origem: { canal: "sistema", ip: origemDoPedido(pedido).ip, aparelho: null },
        rastreio: pedido.id,
        // Só a nota: o comentário é dado pessoal.
        detalhes: { nota: r.valor.nota },
      },
      pedido.log,
    );
    return { respondida: true };
  });
}
