/**
 * Rotas da base de conhecimento (M9-14, decisão 0081). Ver: quem tem "ver" da base (todos, por padrão); criar e
 * mudar (inclui arquivar): o administrador e quem ele liberar. As etiquetas de cada agente: "ver" e "editar" de
 * agentes.
 */
import {
  conferir,
  conferirPedidoDeDocumentoDaBase,
  conferirPedidoDeMudarDocumentoDaBase,
  FiltroDaBase,
  PedidoDeConhecimentoDoAgente,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  arquivoDoDocumento,
  buscarDocumento,
  conhecimentoDoAgente,
  criarDocumento,
  definirConhecimentoDoAgente,
  listarDocumentos,
  mudarDocumento,
  RecusaDaBase,
} from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** O arquivo vem em base64 (25 MB viram cerca de 34 MB). */
const LIMITE_DO_CORPO = 36 * 1024 * 1024;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

export function registrarRotasDaBase(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
  arquivos: ServicosDosAnexos | null,
): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };
  const quemPede = (pedido: FastifyRequest) => {
    const { sessao } = acessoDo(pedido);
    return { empresaId: sessao.empresaId, pessoaId: sessao.pessoa.id };
  };
  const registrar = (
    pedido: FastifyRequest,
    acao: string,
    alvo: { tipo: string; id: string },
    detalhes: Record<string, unknown> = {},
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
  const naoEncontrado = (resposta: FastifyReply, o = "Documento") =>
    resposta.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrado.` });
  const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
    try {
      return await trabalho();
    } catch (erro) {
      if (erro instanceof RecusaDaBase)
        return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
      throw erro;
    }
  };

  app.get(
    "/conhecimento",
    { preHandler: verificador.exigir("conhecimento", "ver") },
    async (pedido, resposta) => {
      const q = { ...(pedido.query as Record<string, string>) } as Record<string, unknown>;
      for (const k of Object.keys(q)) if (q[k] === "") delete q[k];
      if (q.todos !== undefined) q.todos = q.todos === "1" || q.todos === "true";
      const r = conferir(FiltroDaBase, q);
      if (!r.ok) return invalido(resposta, r.problemas);
      return { documentos: await naEmpresa(pedido, (c) => listarDocumentos(c, r.valor)) };
    },
  );

  app.get(
    "/conhecimento/:id",
    { preHandler: verificador.exigir("conhecimento", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const documento = await naEmpresa(pedido, (c) => buscarDocumento(c, id));
      return documento ? { documento } : naoEncontrado(resposta);
    },
  );

  app.post(
    "/conhecimento",
    { preHandler: verificador.exigir("conhecimento", "criar"), bodyLimit: LIMITE_DO_CORPO },
    async (pedido, resposta) => {
      const r = conferirPedidoDeDocumentoDaBase(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const documento = await criarDocumento(poolApp, arquivos, quemPede(pedido), r.valor);
        await registrar(
          pedido,
          "conhecimento.criou",
          { tipo: "documento_de_conhecimento", id: documento.id },
          {
            origem: documento.origem,
            ...(documento.arquivo
              ? { tipo: documento.arquivo.tipo, tamanho: documento.arquivo.tamanho }
              : {}),
            etiquetas: documento.etiquetas.length,
          },
        );
        return resposta.code(201).send({ documento });
      });
    },
  );

  app.post(
    "/conhecimento/:id",
    { preHandler: verificador.exigir("conhecimento", "editar"), bodyLimit: LIMITE_DO_CORPO },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const r = conferirPedidoDeMudarDocumentoDaBase(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await mudarDocumento(poolApp, arquivos, quemPede(pedido), id, r.valor);
        if (!feito) return naoEncontrado(resposta);
        if (feito.campos.length)
          await registrar(
            pedido,
            feito.campos.length === 1 && feito.campos[0] === "arquivado"
              ? feito.documento.arquivado
                ? "conhecimento.arquivou"
                : "conhecimento.desarquivou"
              : "conhecimento.mudou",
            { tipo: "documento_de_conhecimento", id },
            { campos: feito.campos },
          );
        return { documento: feito.documento };
      });
    },
  );

  // O arquivo: um link curto do depósito (o PDF abre na tela; o resto baixa).
  app.get(
    "/conhecimento/:id/arquivo",
    { preHandler: verificador.exigir("conhecimento", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!arquivos)
        return resposta.code(503).send({ code: "SEM_ARQUIVOS", message: "Os arquivos não estão ligados." });
      if (!UUID.test(id)) return naoEncontrado(resposta);
      const a = await naEmpresa(pedido, (c) => arquivoDoDocumento(c, id));
      if (!a) return naoEncontrado(resposta);
      const link = arquivos.deposito.linkDeDownload(a.caminho, a.nome, a.tipo, 300);
      return resposta.redirect(link.url, 302);
    },
  );

  app.get(
    "/agentes/:id/conhecimento",
    { preHandler: verificador.exigir("agentes", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta, "Agente");
      const feito = await naEmpresa(pedido, async (c) => {
        const existe = await c.query("select 1 from agentes where id = $1 and empresa_id = empresa_ativa()", [
          id,
        ]);
        return existe.rowCount ? conhecimentoDoAgente(c, id) : null;
      });
      return feito ? { conhecimento: feito } : naoEncontrado(resposta, "Agente");
    },
  );

  app.post(
    "/agentes/:id/conhecimento",
    { preHandler: verificador.exigir("agentes", "editar") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      if (!UUID.test(id)) return naoEncontrado(resposta, "Agente");
      const r = conferir(PedidoDeConhecimentoDoAgente, pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      return comRecusa(resposta, async () => {
        const feito = await naEmpresa(pedido, async (c) => {
          const mudou = await definirConhecimentoDoAgente(c, id, r.valor.etiquetas);
          return mudou === null ? null : { mudou, conhecimento: await conhecimentoDoAgente(c, id) };
        });
        if (!feito) return naoEncontrado(resposta, "Agente");
        if (feito.mudou)
          await registrar(
            pedido,
            "agente.mudou_conhecimento",
            { tipo: "agente", id },
            { etiquetas: r.valor.etiquetas.length },
          );
        return { conhecimento: feito.conhecimento };
      });
    },
  );
}
