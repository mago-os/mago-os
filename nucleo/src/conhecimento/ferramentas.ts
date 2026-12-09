/**
 * Ferramentas da base de conhecimento para os agentes internos (M9-14, regra 12, decisão 0081): consultar, listar e
 * ver executam; escrever pede aprovação por padrão (a regra é conferida antes de chegar aqui). Tudo só nos documentos
 * com as etiquetas que o agente consulta, e com a permissão de quem pediu e a do responsável pelo agente (vale a menor).
 */
import type { EntradaDeEscreverNaBase, EntradaDeListarDocumentosDaBase } from "@mago-os/contratos";
import type pg from "pg";
import { auditar, type DadosDoEvento } from "../auditoria/registrar.ts";
import { comEmpresa } from "../empresa.ts";
import type { PermissoesNaEmpresa } from "../permissoes/verificar.ts";
import {
  conhecimentoDoAgente,
  consultarBase,
  criarDocumento,
  listarDocumentos,
  mudarDocumento,
  parteDoDocumento,
  RecusaDaBase,
} from "./servico.ts";

export const FERRAMENTAS_DA_BASE = [
  "consultar_base_de_conhecimento",
  "listar_documentos_da_base",
  "ver_documento_da_base",
  "escrever_na_base",
] as const;
export type FerramentaDaBase = (typeof FERRAMENTAS_DA_BASE)[number];

export const eFerramentaDaBase = (nome: string): nome is FerramentaDaBase =>
  (FERRAMENTAS_DA_BASE as readonly string[]).includes(nome);

/** As ferramentas que devolvem texto da base (vai ao modelo como texto da empresa, não como dado de fora). */
export const FERRAMENTAS_QUE_DEVOLVEM_A_BASE: readonly string[] = [
  "consultar_base_de_conhecimento",
  "ver_documento_da_base",
];

/** A pessoa pode fazer a ação na base (o alcance é tudo ou nada). */
export const podeNaBase = (p: PermissoesNaEmpresa, acao: "ver" | "criar" | "editar") =>
  (p.modulos.get("conhecimento")?.acoes[acao] ?? "nada") !== "nada";

export interface ContextoDaBase {
  poolApp: pg.Pool;
  empresaId: string;
  agenteId: string;
  /** Em nome de quem o agente escreve (quem pediu). */
  autorId: string | null;
  /** As permissões de todos que limitam o agente (vale o menor). */
  permissoes: PermissoesNaEmpresa[];
  origem: DadosDoEvento["origem"];
  rastreio: string | null;
  detalhes: Record<string, unknown>;
  log: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
}

export async function executarFerramentaDaBase(
  ctx: ContextoDaBase,
  nome: FerramentaDaBase,
  entrada: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const naEmpresa = <T>(trabalho: (c: pg.PoolClient) => Promise<T>) =>
    comEmpresa(ctx.poolApp, ctx.empresaId, trabalho);
  const pode = (acao: "ver" | "criar" | "editar") => ctx.permissoes.every((p) => podeNaBase(p, acao));
  if (!pode("ver")) throw new RecusaDaBase("Quem você atende não pode ver a base de conhecimento.");

  switch (nome) {
    case "consultar_base_de_conhecimento": {
      const trechos = await naEmpresa((c) => consultarBase(c, ctx.agenteId, entrada.pergunta as string));
      return trechos.length
        ? { trechos }
        : {
            trechos,
            mensagem:
              "A base não tem nada sobre isso entre os documentos que você consulta. Tente outras palavras; se ainda assim não achar, não invente.",
          };
    }
    case "listar_documentos_da_base": {
      const f = entrada as EntradaDeListarDocumentosDaBase;
      const documentos = await naEmpresa((c) =>
        listarDocumentos(c, f, { agenteId: ctx.agenteId, limite: 100 }),
      );
      return {
        documentos: documentos.map((d) => ({
          id: d.id,
          titulo: d.titulo,
          etiquetas: d.etiquetas,
          inicio: d.inicio,
          caracteres: d.caracteres,
        })),
      };
    }
    case "ver_documento_da_base": {
      const parte = await naEmpresa((c) =>
        parteDoDocumento(
          c,
          ctx.agenteId,
          entrada.documentoId as string,
          (entrada.parte as number | undefined) ?? 1,
        ),
      );
      if (!parte) throw new RecusaDaBase("Documento não encontrado entre os que você consulta.");
      return parte;
    }
    case "escrever_na_base": {
      const e = entrada as EntradaDeEscreverNaBase;
      if (!pode(e.documentoId ? "editar" : "criar"))
        throw new RecusaDaBase("Quem você atende não pode mudar a base de conhecimento.");
      // Só com as etiquetas que o próprio agente consulta, e só documento escrito na tela que ele alcança.
      // A conferência roda na mesma transação que grava, com o documento travado (e o agente, para ninguém mudar as
      // etiquetas dele no meio): o que vale é a situação na hora de gravar. Só com as etiquetas que o próprio agente
      // consulta, e só documento escrito na tela que ele alcança. Na troca, as etiquetas que o agente não consulta
      // ficam no documento (os outros agentes continuam lendo).
      const conferir = async (c: pg.PoolClient, antes: { origem: string; etiquetas: string[] } | null) => {
        await c.query("select 1 from agentes where id = $1 and empresa_id = empresa_ativa() for share", [
          ctx.agenteId,
        ]);
        const minhas = new Set((await conhecimentoDoAgente(c, ctx.agenteId)).etiquetas);
        if (!e.etiquetas.every((x) => minhas.has(x)))
          throw new RecusaDaBase("Use só as etiquetas que você consulta.");
        if (!antes) return e.etiquetas;
        if (!(await parteDoDocumento(c, ctx.agenteId, e.documentoId as string)))
          throw new RecusaDaBase("Documento não encontrado entre os que você consulta.");
        if (antes.origem !== "texto")
          throw new RecusaDaBase("Esse documento é um arquivo: só uma pessoa troca, pela tela.");
        return [...antes.etiquetas.filter((x) => !minhas.has(x)), ...e.etiquetas];
      };
      const quem = { empresaId: ctx.empresaId, pessoaId: ctx.autorId, agenteId: ctx.agenteId };
      const feito = e.documentoId
        ? await mudarDocumento(
            ctx.poolApp,
            null,
            quem,
            e.documentoId,
            { titulo: e.titulo, texto: e.texto, etiquetas: e.etiquetas },
            conferir,
          )
        : {
            documento: await criarDocumento(
              ctx.poolApp,
              null,
              quem,
              { titulo: e.titulo, texto: e.texto, etiquetas: e.etiquetas },
              conferir,
            ),
            campos: null,
          };
      if (!feito) throw new RecusaDaBase("Documento não encontrado entre os que você consulta.");
      if (feito.campos?.length === 0)
        return {
          documentoId: feito.documento.id,
          titulo: feito.documento.titulo,
          mensagem: "Nada mudou no documento.",
        };
      await auditar(
        ctx.poolApp,
        {
          empresaId: ctx.empresaId,
          ator: { tipo: "agente", agenteId: ctx.agenteId },
          acao: e.documentoId ? "conhecimento.mudou" : "conhecimento.criou",
          alvo: { tipo: "documento_de_conhecimento", id: feito.documento.id },
          origem: ctx.origem,
          rastreio: ctx.rastreio,
          detalhes: { ...ctx.detalhes, origem: "texto", ...(feito.campos ? { campos: feito.campos } : {}) },
        },
        ctx.log,
      );
      return {
        documentoId: feito.documento.id,
        titulo: feito.documento.titulo,
        mensagem: e.documentoId ? "Texto do documento trocado na base." : "Documento criado na base.",
      };
    }
  }
}
