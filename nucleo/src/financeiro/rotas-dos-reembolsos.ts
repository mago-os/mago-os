/**
 * Rotas do Meu financeiro (M10-02, decisão 0085):
 * - /meu-financeiro/...: toda pessoa ativa da empresa (como os avisos), só os próprios pedidos e dados;
 * - /financeiro/reembolsos/...: quem tem "aprovar" no financeiro vê todos e decide. Os dados para receber de quem
 *   pediu só aparecem para quem vê os dados sensíveis do financeiro.
 * Os valores e os dados bancários nunca entram na auditoria.
 */
import {
  conferir,
  conferirDadosParaReceber,
  conferirPedidoDeReembolso,
  DecisaoDoReembolso,
  FiltroDeReembolsos,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { auditar } from "../auditoria/registrar.ts";
import { comPessoa } from "../empresa.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import { hojeNaEmpresa } from "./lancamentos.ts";
import {
  apagarDadosParaReceber,
  buscarReembolso,
  comprovanteDoReembolso,
  decidirReembolso,
  gravarDadosParaReceber,
  lerDadosParaReceber,
  listarReembolsos,
  pedirReembolso,
} from "./reembolsos.ts";
import { guardarComprovante } from "./rotas-dos-lancamentos.ts";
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
  resposta.code(404).send({ code: "NAO_ENCONTRADO", message: "Pedido de reembolso não encontrado." });

export function registrarRotasDosReembolsos(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
  arquivos: ServicosDosAnexos | null,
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
        alvo: { tipo: "reembolso", id },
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
  // Toda pessoa ativa da empresa (o mesmo portão dos avisos e das notificações).
  const qualquerPessoa = { preHandler: verificador.exigir("tarefas", "ver") };
  const quemAprova = { preHandler: verificador.exigir("financeiro", "aprovar") };
  const download = async (
    resposta: FastifyReply,
    c: { caminho: string; nome: string; tipo: string } | null,
  ) => {
    if (!c) return naoEncontrado(resposta);
    if (!arquivos)
      return resposta.code(503).send({ code: "SEM_ARQUIVOS", message: "Os arquivos não estão ligados." });
    return resposta.redirect(arquivos.deposito.linkDeDownload(c.caminho, c.nome, c.tipo, 300).url, 302);
  };

  app.get("/meu-financeiro", qualquerPessoa, async (pedido) => {
    const { sessao } = acessoDo(pedido);
    return naEmpresa(pedido, async (c) => ({
      reembolsos: await listarReembolsos(c, { daPessoa: sessao.pessoa.id }),
      dadosParaReceber: await lerDadosParaReceber(c, sessao.pessoa.id),
    }));
  });

  app.post(
    "/meu-financeiro/reembolsos",
    { ...qualquerPessoa, bodyLimit: 36 * 1024 * 1024 },
    async (pedido, resposta) => {
      const r = conferirPedidoDeReembolso(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      return comRecusa(resposta, async () => {
        const arquivo = await guardarComprovante(
          arquivos,
          sessao.empresaId,
          r.valor.comprovante.tipo,
          r.valor.comprovante.arquivo,
        );
        const reembolso = await naEmpresa(pedido, async (c) => {
          const id = await pedirReembolso(
            c,
            {
              pessoaId: sessao.pessoa.id,
              descricao: r.valor.descricao,
              valorCentavos: r.valor.valorCentavos,
              moeda: r.valor.moeda ?? "BRL",
              gastoEm: r.valor.gastoEm,
              categoriaId: r.valor.categoriaId ?? null,
              comprovante: { ...r.valor.comprovante, tamanho: arquivo.tamanho, caminho: arquivo.caminho },
            },
            await hojeNaEmpresa(c),
          );
          return buscarReembolso(c, id);
        });
        if (!reembolso) return naoEncontrado(resposta);
        await registrar(pedido, "financeiro.pediu_reembolso", reembolso.id, {});
        return resposta.code(201).send(reembolso);
      });
    },
  );

  app.get("/meu-financeiro/reembolsos/:id/comprovante", qualquerPessoa, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const { sessao } = acessoDo(pedido);
    return download(
      resposta,
      await naEmpresa(pedido, (c) => comprovanteDoReembolso(c, id, sessao.pessoa.id)),
    );
  });

  app.post("/meu-financeiro/dados-para-receber", qualquerPessoa, async (pedido, resposta) => {
    const r = conferirDadosParaReceber(pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { sessao } = acessoDo(pedido);
    await naEmpresa(pedido, (c) => gravarDadosParaReceber(c, sessao.pessoa.id, r.valor));
    await registrar(pedido, "financeiro.mudou_dados_para_receber", sessao.pessoa.id, {});
    return { ok: true };
  });

  app.delete("/meu-financeiro/dados-para-receber", qualquerPessoa, async (pedido) => {
    const { sessao } = acessoDo(pedido);
    await naEmpresa(pedido, (c) => apagarDadosParaReceber(c, sessao.pessoa.id));
    await registrar(pedido, "financeiro.apagou_dados_para_receber", sessao.pessoa.id, {});
    return { ok: true };
  });

  app.get("/financeiro/reembolsos", quemAprova, async (pedido, resposta) => {
    const q = { ...(pedido.query as Record<string, string>) } as Record<string, unknown>;
    if (typeof q.situacoes === "string") q.situacoes = q.situacoes.split(",").filter(Boolean);
    if (q.pessoaId === "") delete q.pessoaId;
    const r = conferir(FiltroDeReembolsos, q);
    if (!r.ok) return invalido(resposta, r.problemas);
    return { reembolsos: await naEmpresa(pedido, (c) => listarReembolsos(c, r.valor)) };
  });

  app.get("/financeiro/reembolsos/:id", quemAprova, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const sensiveis = acessoDo(pedido).verSensiveis;
    const feito = await naEmpresa(pedido, async (c) => {
      const reembolso = await buscarReembolso(c, id);
      if (!reembolso) return null;
      return {
        reembolso,
        dadosParaReceber: sensiveis ? await lerDadosParaReceber(c, reembolso.pessoaId) : null,
        podeVerDadosParaReceber: sensiveis,
      };
    });
    return feito ?? naoEncontrado(resposta);
  });

  app.get("/financeiro/reembolsos/:id/comprovante", quemAprova, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    return download(resposta, await naEmpresa(pedido, (c) => comprovanteDoReembolso(c, id, null)));
  });

  app.post("/financeiro/reembolsos/:id/decidir", quemAprova, async (pedido, resposta) => {
    const { id } = pedido.params as { id: string };
    if (!UUID.test(id)) return naoEncontrado(resposta);
    const r = conferir(DecisaoDoReembolso, pedido.body);
    if (!r.ok) return invalido(resposta, r.problemas);
    const { sessao } = acessoDo(pedido);
    return comRecusa(resposta, async () => {
      const feito = await naEmpresa(pedido, async (c) => {
        const d = await decidirReembolso(c, sessao.pessoa.id, id, r.valor, await hojeNaEmpresa(c));
        return d ? { ...d, reembolso: await buscarReembolso(c, id) } : null;
      });
      if (!feito) return naoEncontrado(resposta);
      await registrar(
        pedido,
        feito.situacao === "aprovado" ? "financeiro.aprovou_reembolso" : "financeiro.recusou_reembolso",
        id,
        { lancamentoId: feito.lancamentoId },
      );
      return feito.reembolso;
    });
  });
}
