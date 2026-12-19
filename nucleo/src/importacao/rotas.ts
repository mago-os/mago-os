/**
 * As rotas da importação de um agente (M12-13, decisão 0131): analisar (não salva nada) e importar (uma transação).
 * Quem cria agentes e edita instruções (o administrador, no padrão). A camada da empresa pede o mesmo "editar
 * instruções", que a pessoa já tem.
 */
import {
  conferirPedidoDeAnaliseDaImportacao,
  conferirPedidoDeImportacao,
  type Problema,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar } from "../auditoria/registrar.ts";
import { RecusaDaBase } from "../conhecimento/servico.ts";
import { RecusaDaMemoria } from "../memorias/servico.ts";
import { acessoDo, type Verificador } from "../permissoes/verificar.ts";
import {
  analisarImportacao,
  contagemDasPecas,
  importar,
  type OpcoesDaImportacao,
  RecusaDaImportacao,
} from "./servico.ts";

/** 25 MB de PDFs em base64, mais o texto das peças. */
const TAMANHO_DO_PEDIDO = 40 * 1024 * 1024;

function invalido(resposta: FastifyReply, problemas: Problema[]) {
  const p = problemas[0];
  return resposta.code(400).send({
    code: "PEDIDO_INVALIDO",
    message: p ? `Confira ${p.caminho || "o pedido"}: ${p.mensagem}.` : "Confira os campos e tente de novo.",
  });
}

const comRecusa = async (resposta: FastifyReply, trabalho: () => Promise<unknown>) => {
  try {
    return await trabalho();
  } catch (erro) {
    if (erro instanceof RecusaDaImportacao || erro instanceof RecusaDaBase || erro instanceof RecusaDaMemoria)
      return resposta.code(400).send({ code: "RECUSADO", message: erro.message });
    throw erro;
  }
};

export function registrarRotasDaImportacao(
  app: FastifyInstance,
  verificador: Verificador,
  o: OpcoesDaImportacao,
  acordar: (empresaId: string, execucaoId: string) => void = () => {},
): void {
  const podeEditarInstrucoes = (pedido: FastifyRequest) =>
    (acessoDo(pedido).permissoes.modulos.get("instrucoes")?.acoes.editar ?? "nada") !== "nada";
  const semPermissao = (resposta: FastifyReply) =>
    resposta.code(403).send({
      code: "SEM_PERMISSAO",
      message: "Importar um agente pede permissão para criar agentes e editar instruções.",
    });
  const registrar = (pedido: FastifyRequest, agenteId: string, detalhes: Record<string, unknown>) => {
    const { sessao } = acessoDo(pedido);
    return auditar(
      o.poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao: "agente.importou",
        alvo: { tipo: "agente", id: agenteId },
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  };

  app.post(
    "/agentes/importacao/analisar",
    { preHandler: verificador.exigir("agentes", "criar"), bodyLimit: TAMANHO_DO_PEDIDO },
    async (pedido, resposta) => {
      if (!podeEditarInstrucoes(pedido)) return semPermissao(resposta);
      const r = conferirPedidoDeAnaliseDaImportacao(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao } = acessoDo(pedido);
      return { proposta: await analisarImportacao(o, sessao.empresaId, sessao.pessoa.id, r.valor) };
    },
  );

  app.post(
    "/agentes/importacao",
    { preHandler: verificador.exigir("agentes", "criar"), bodyLimit: TAMANHO_DO_PEDIDO },
    async (pedido, resposta) => {
      if (!podeEditarInstrucoes(pedido)) return semPermissao(resposta);
      const r = conferirPedidoDeImportacao(pedido.body);
      if (!r.ok) return invalido(resposta, r.problemas);
      const { sessao, permissoes } = acessoDo(pedido);
      return comRecusa(resposta, async () => {
        const { resultado, execucoes } = await importar(
          o,
          {
            empresaId: sessao.empresaId,
            pessoaId: sessao.pessoa.id,
            administrador: permissoes.perfil === "administrador",
          },
          r.valor,
        );
        for (const e of execucoes) acordar(sessao.empresaId, e);
        // Só a origem e as contagens: nada do texto importado vai para a auditoria.
        await registrar(pedido, resultado.agenteId, {
          origem: r.valor.origem,
          destino: r.valor.destino.tipo,
          pecas: contagemDasPecas(r.valor.pecas),
          pdfs: r.valor.pdfs.length,
          instrucoesEmProva: resultado.instrucoesEmProva,
          camadaDaEmpresa: resultado.camadaDaEmpresa,
        });
        return resposta.code(resultado.criouAgente ? 201 : 200).send({ resultado });
      });
    },
  );
}
