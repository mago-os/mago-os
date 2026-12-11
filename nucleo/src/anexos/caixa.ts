/**
 * Caixa única de arquivos recebidos (M10-09, decisão 0092): o arquivo que a pessoa manda por um canal (Telegram,
 * WhatsApp ou o chat do app) espera um uso por até 24 horas, na tabela arquivos_recebidos. Só quem mandou usa, uma vez.
 *
 * O Telegram guarda só o número do arquivo no canal (baixado na hora de usar). Os outros canais guardam o arquivo no
 * depósito, em caixa/<empresa>/<arquivo> (o banco confere que o caminho é sempre o da empresa e do próprio arquivo).
 * O guardado sai do depósito quando o arquivo vence ou depois de usado, pela fila dos arquivos para apagar.
 */
import { randomUUID } from "node:crypto";
import {
  type CanalDoArquivoRecebido,
  extensaoBloqueada,
  HORAS_PARA_USAR_O_ARQUIVO_RECEBIDO,
  TAMANHO_MAXIMO_DO_ARQUIVO_RECEBIDO,
} from "@mago-os/contratos";
import type pg from "pg";
import { comEmpresa } from "../empresa.ts";
import type { Deposito } from "./deposito.ts";

/** Tipos (MIME) que rodam programa: valem como a lista de extensões, para o arquivo que chega sem nome. */
const TIPOS_QUE_RODAM_PROGRAMA =
  /(msdownload|msdos-program|x-executable|x-sh\b|x-bat|x-msi|ms-installer|portable-executable|java-archive|android\.package-archive|apple-diskimage|x-ms-shortcut)/;

/** O arquivo é de um tipo que roda programa, pelo nome ou pelo tipo. */
export function arquivoQueRodaPrograma(a: { nome: string; tipo: string }): boolean {
  return extensaoBloqueada(a.nome) || TIPOS_QUE_RODAM_PROGRAMA.test(a.tipo);
}

/** Por que o arquivo não entrou na caixa (a mensagem vai para quem mandou). */
export class RecusaDaCaixa extends Error {}

/** As recusas da caixa, como chegam a quem mandou (o WhatsApp confere o tamanho e o tipo antes de baixar). */
export const RECUSAS_DA_CAIXA = {
  vazio: "O arquivo chegou vazio.",
  grande: "Esse arquivo passa de 25 MB, o limite para o Mago OS receber.",
  programa:
    "Esse tipo de arquivo não é aceito (pode rodar um programa). Mande outro formato, como PDF ou imagem.",
} as const;

/** O arquivo conferido e já gravado no depósito, esperando o registro na caixa (na transação de quem chamou). */
export interface ArquivoPreparado {
  id: string;
  nome: string;
  tipo: string;
  tamanho: number;
  caminho: string;
}

/**
 * Confere o tamanho e o tipo que roda programa e grava o arquivo no depósito, em caixa/<empresa>/<id>. O registro vem
 * depois, com registrarArquivoRecebido; se ele não acontecer, quem chamou apaga o caminho do depósito.
 */
export async function prepararArquivoRecebido(
  deposito: Deposito,
  empresaId: string,
  a: { nome: string; tipo: string; dados: Buffer },
): Promise<ArquivoPreparado> {
  const nome = a.nome
    .replace(/[\r\n/\\]/g, "_")
    .trim()
    .slice(0, 200);
  const tipo = a.tipo.toLowerCase();
  if (a.dados.length === 0) throw new RecusaDaCaixa(RECUSAS_DA_CAIXA.vazio);
  if (a.dados.length > TAMANHO_MAXIMO_DO_ARQUIVO_RECEBIDO) throw new RecusaDaCaixa(RECUSAS_DA_CAIXA.grande);
  if (!nome || arquivoQueRodaPrograma({ nome, tipo })) throw new RecusaDaCaixa(RECUSAS_DA_CAIXA.programa);
  const id = randomUUID();
  const caminho = `caixa/${empresaId}/${id}`;
  await deposito.gravar(caminho, a.dados, tipo);
  return { id, nome, tipo, tamanho: a.dados.length, caminho };
}

/** Registra na caixa o arquivo preparado, de quem mandou e pelo canal, por 24 horas. Roda na transação da empresa. */
export async function registrarArquivoRecebido(
  c: pg.PoolClient,
  pessoaId: string,
  canal: Exclude<CanalDoArquivoRecebido, "telegram">,
  p: ArquivoPreparado,
): Promise<void> {
  await c.query(
    `insert into arquivos_recebidos (id, empresa_id, pessoa_id, canal, nome, tipo, tamanho, caminho, vence_em)
     values ($1, empresa_ativa(), $2, $3, $4, $5, $6, $7, now() + make_interval(hours => $8))`,
    [p.id, pessoaId, canal, p.nome, p.tipo, p.tamanho, p.caminho, HORAS_PARA_USAR_O_ARQUIVO_RECEBIDO],
  );
}

/**
 * Guarda na caixa um arquivo que chegou com os bytes (WhatsApp e app). Confere o tamanho e o tipo que roda programa;
 * o antivírus e o tipo real são conferidos no uso (anexo ou comprovante), como no Telegram. Devolve o id.
 */
export async function guardarArquivoRecebido(
  poolApp: pg.Pool,
  deposito: Deposito,
  empresaId: string,
  a: {
    pessoaId: string;
    canal: Exclude<CanalDoArquivoRecebido, "telegram">;
    nome: string;
    tipo: string;
    dados: Buffer;
  },
): Promise<string> {
  const p = await prepararArquivoRecebido(deposito, empresaId, a);
  try {
    await comEmpresa(poolApp, empresaId, (c) => registrarArquivoRecebido(c, a.pessoaId, a.canal, p));
  } catch (erro) {
    // O que foi gravado não fica perdido no depósito.
    await deposito.apagar(p.caminho).catch(() => {});
    throw erro;
  }
  return p.id;
}

export interface ArquivoDaCaixa {
  id: string;
  canal: CanalDoArquivoRecebido;
  nome: string;
  tipo: string;
  tamanho: number | null;
  situacao: "esperando" | "anexado" | "usado" | "vencido";
  /** Ainda dentro das 24 horas. */
  noPrazo: boolean;
  /** Já é o comprovante de um pedido de reembolso. */
  comprovante: boolean;
  idNoCanal: string | null;
  caminho: string | null;
}

/** O arquivo de quem mandou (nunca o de outra pessoa nem o de outra empresa), ou nulo. */
export async function arquivoDeQuemMandou(
  c: pg.PoolClient,
  arquivoId: string,
  pessoaId: string,
  o: { travar?: boolean } = {},
): Promise<ArquivoDaCaixa | null> {
  const r = await c.query<{
    id: string;
    canal: CanalDoArquivoRecebido;
    nome: string;
    tipo: string;
    tamanho: string | null;
    situacao: ArquivoDaCaixa["situacao"];
    no_prazo: boolean;
    comprovante: boolean;
    id_no_canal: string | null;
    caminho: string | null;
  }>(
    `select a.id, a.canal, a.nome, a.tipo, a.tamanho, a.situacao, a.vence_em > now() as no_prazo,
            exists (select 1 from reembolsos x where x.empresa_id = a.empresa_id and x.arquivo_do_telegram_id = a.id)
              as comprovante,
            a.id_no_canal, a.caminho
       from arquivos_recebidos a
      where a.id = $1 and a.empresa_id = empresa_ativa() and a.pessoa_id = $2${o.travar ? " for update of a" : ""}`,
    [arquivoId, pessoaId],
  );
  const a = r.rows[0];
  if (!a) return null;
  return {
    id: a.id,
    canal: a.canal,
    nome: a.nome,
    tipo: a.tipo,
    tamanho: a.tamanho === null ? null : Number(a.tamanho),
    situacao: a.situacao,
    noPrazo: a.no_prazo,
    comprovante: a.comprovante,
    idNoCanal: a.id_no_canal,
    caminho: a.caminho,
  };
}

/** Os bytes do arquivo: do Telegram pelo número, dos outros canais do depósito. */
export async function bytesDoArquivo(
  a: Pick<ArquivoDaCaixa, "idNoCanal" | "caminho">,
  s: { telegram: { baixar(id: string): Promise<Buffer> } | null; deposito: Deposito },
): Promise<Buffer> {
  if (a.idNoCanal) {
    if (!s.telegram) throw new Error("O Telegram não está ligado neste ambiente");
    return s.telegram.baixar(a.idNoCanal);
  }
  if (a.caminho) return s.deposito.ler(a.caminho);
  throw new Error("O arquivo não está mais guardado");
}

/**
 * Depois do uso: o arquivo guardado sai do depósito (pela fila dos arquivos para apagar). O do Telegram não tem nada
 * guardado. Roda na transação que marcou o uso.
 */
export async function soltarDoDeposito(c: pg.PoolClient, arquivoId: string): Promise<void> {
  await c.query(
    `with guardado as (
       select id, caminho from arquivos_recebidos
        where id = $1 and empresa_id = empresa_ativa() and caminho is not null and situacao <> 'esperando'
        for update
     ), solto as (
       update arquivos_recebidos a set caminho = null from guardado g where a.id = g.id returning g.caminho
     )
     insert into arquivos_para_apagar (empresa_id, caminho) select empresa_ativa(), caminho from solto`,
    [arquivoId],
  );
}

/**
 * O que passou das 24 horas sem uso vence (o guardado vai para a fila de apagar). Com um pedido de aprovação para
 * anexar esperando decisão, o arquivo não vence (a aprovação vale 24 horas). Roda na transação da empresa.
 */
export async function vencerArquivosRecebidos(c: pg.PoolClient): Promise<number> {
  const r = await c.query<{ n: number }>(
    `with vencidos as (
       select a.id, a.caminho from arquivos_recebidos a
        where a.empresa_id = empresa_ativa() and a.situacao = 'esperando' and a.vence_em < now()
          and not exists (select 1 from aprovacoes p where p.empresa_id = a.empresa_id and p.acao = 'anexar_arquivo'
                            and p.situacao = 'pendente' and p.parametros ->> 'arquivoId' = a.id::text)
        for update of a
     ), feito as (
       update arquivos_recebidos a set situacao = 'vencido', caminho = null from vencidos v where a.id = v.id
       returning v.caminho
     ), apagar as (
       insert into arquivos_para_apagar (empresa_id, caminho)
       select empresa_ativa(), caminho from feito where caminho is not null
     )
     select count(*)::int as n from feito`,
  );
  return r.rows[0]?.n ?? 0;
}
