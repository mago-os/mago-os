/**
 * O texto dos arquivos da base de conhecimento (M9-14, decisão 0081): PDF (com o unpdf, a leitura de PDF do Firefox
 * para servidor), texto e Markdown (UTF-8). O formato é conferido pelo conteúdo; o PDF sem texto (só imagem) e o
 * arquivo que não é texto são recusados com o motivo.
 */
import { CARACTERES_MAXIMOS_DO_DOCUMENTO, type TipoDeArquivoDaBase } from "@mago-os/contratos";
import { extractText, getDocumentProxy } from "unpdf";
import type { PaginaDeTexto } from "./trechos.ts";

export class RecusaDoArquivo extends Error {}

/** Páginas que o PDF pode ter (um livro inteiro passaria do limite de texto de qualquer jeito). */
const PAGINAS_MAXIMAS = 1000;
/** Quanto tempo a leitura de um PDF pode levar. */
const TEMPO_MAXIMO_MS = 30_000;

export interface TextoDoArquivo {
  paginas: PaginaDeTexto[];
  /** O texto inteiro (o que fica no documento). */
  texto: string;
  /** Páginas do PDF; nulo nos arquivos de texto. */
  totalDePaginas: number | null;
}

export function semCaracteresDeControle(t: string): string {
  // O banco não guarda o caractere nulo; os outros de controle (fora quebra de linha e tabulação) só atrapalham.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: é justamente para tirar os caracteres de controle.
  return t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
}

function conferirTamanho(texto: string) {
  if (!texto.trim()) throw new RecusaDoArquivo("O arquivo não tem texto.");
  if (texto.length > CARACTERES_MAXIMOS_DO_DOCUMENTO)
    throw new RecusaDoArquivo(
      "O texto passa de 300 mil caracteres (umas 150 páginas). Divida em documentos menores.",
    );
}

/** Lê o texto do arquivo enviado. */
export async function textoDoArquivo(tipo: TipoDeArquivoDaBase, dados: Buffer): Promise<TextoDoArquivo> {
  if (tipo === "application/pdf") {
    if (dados.subarray(0, 5).toString("latin1") !== "%PDF-")
      throw new RecusaDoArquivo("O arquivo não é um PDF.");
    let paginasDoPdf: string[];
    let total: number;
    try {
      // O documento do pdf.js é fechado no fim, também quando o tempo acaba (a leitura para e a memória volta).
      let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
      let encerrado = false;
      const fechar = () => {
        encerrado = true;
        void pdf?.loadingTask.destroy().catch(() => {});
      };
      const leitura = (async () => {
        pdf = await getDocumentProxy(new Uint8Array(dados));
        if (encerrado) {
          fechar();
          throw new RecusaDoArquivo("O PDF demorou demais para ser lido.");
        }
        if (pdf.numPages > PAGINAS_MAXIMAS) throw new RecusaDoArquivo("O PDF passa de 1.000 páginas.");
        const r = await extractText(pdf, { mergePages: false });
        return { total: r.totalPages, paginas: r.text };
      })();
      let relogio: ReturnType<typeof setTimeout> | undefined;
      const limite = new Promise<never>((_, recusar) => {
        relogio = setTimeout(
          () => recusar(new RecusaDoArquivo("O PDF demorou demais para ser lido.")),
          TEMPO_MAXIMO_MS,
        );
      });
      const r = await Promise.race([leitura, limite]).finally(() => {
        clearTimeout(relogio);
        fechar();
      });
      paginasDoPdf = r.paginas;
      total = r.total;
    } catch (erro) {
      if (erro instanceof RecusaDoArquivo) throw erro;
      throw new RecusaDoArquivo("Não deu para ler o PDF (ele pode estar com senha ou danificado).");
    }
    const paginas = paginasDoPdf.map((t, i) => ({ pagina: i + 1, texto: semCaracteresDeControle(t) }));
    const texto = paginas
      .map((p) => p.texto.trim())
      .filter(Boolean)
      .join("\n\n");
    if (texto.replace(/\s/g, "").length < 20)
      throw new RecusaDoArquivo(
        "Este PDF não tem texto (parece uma imagem escaneada). Mande um PDF com texto ou cole o conteúdo como texto.",
      );
    conferirTamanho(texto);
    return { paginas, texto, totalDePaginas: total };
  }
  // Texto e Markdown: UTF-8 de verdade (um arquivo binário renomeado é recusado).
  let texto: string;
  try {
    texto = new TextDecoder("utf-8", { fatal: true }).decode(dados);
  } catch {
    throw new RecusaDoArquivo("O arquivo não é texto (UTF-8).");
  }
  if (texto.includes("\u0000")) throw new RecusaDoArquivo("O arquivo não é texto (UTF-8).");
  texto = semCaracteresDeControle(texto.replace(/^﻿/, ""));
  conferirTamanho(texto);
  return { paginas: [{ pagina: null, texto }], texto, totalDePaginas: null };
}
