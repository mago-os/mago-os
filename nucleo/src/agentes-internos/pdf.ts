/**
 * Os agentes leem PDF (decisão 0140). O texto é tirado pelo servidor (unpdf, sem IA e sem custo), das 10 primeiras
 * páginas. O PDF sem texto (papel digitalizado) é cortado nas 10 primeiras páginas (pdf-lib) para ir ao modelo que lê.
 */
import { PDFDocument } from "pdf-lib";
import { getDocumentProxy } from "unpdf";

/** Até quanto o PDF pode ter para a IA ler. */
export const BYTES_MAXIMOS_DO_PDF = 10 * 1024 * 1024;
/** Quantas páginas o agente lê. */
export const PAGINAS_LIDAS_DO_PDF = 10;
/** Até quantos caracteres do texto tirado vão ao agente. */
export const CARACTERES_MAXIMOS_DO_PDF = 30_000;
/** Abaixo disso (caracteres por página, em média), o PDF é tratado como sem texto (digitalizado). */
const CARACTERES_POR_PAGINA_COM_TEXTO = 50;
/** Quanto tempo a leitura de um PDF pode levar. */
const TEMPO_MAXIMO_MS = 20_000;

export class PdfIlegivel extends Error {
  override name = "PdfIlegivel";
}

export interface TextoDoPdf {
  /** O texto das primeiras páginas, até CARACTERES_MAXIMOS_DO_PDF (vazio no PDF sem texto). */
  texto: string;
  totalDePaginas: number;
  /** O PDF tem texto que dá para ler (senão, é digitalizado e precisa do modelo que lê). */
  temTexto: boolean;
}

export function ePdf(dados: Buffer): boolean {
  return dados.subarray(0, 5).toString("latin1") === "%PDF-";
}

function semControle(t: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: tira os caracteres de controle (fora quebra e tabulação).
  return t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
}

/** Tira o texto das primeiras páginas do PDF. PDF com senha, quebrado ou lento demais: PdfIlegivel. */
export async function textoDoPdf(dados: Buffer): Promise<TextoDoPdf> {
  if (!ePdf(dados)) throw new PdfIlegivel("não é um PDF");
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
  let encerrado = false;
  const fechar = () => {
    encerrado = true;
    void pdf?.loadingTask.destroy().catch(() => {});
  };
  let relogio: ReturnType<typeof setTimeout> | undefined;
  try {
    const leitura = (async () => {
      pdf = await getDocumentProxy(new Uint8Array(dados));
      if (encerrado) throw new PdfIlegivel("demorou demais");
      const total = pdf.numPages;
      const paginas: string[] = [];
      for (let n = 1; n <= Math.min(total, PAGINAS_LIDAS_DO_PDF); n++) {
        const pagina = await pdf.getPage(n);
        const conteudo = await pagina.getTextContent();
        paginas.push(
          conteudo.items.map((i) => ("str" in i ? `${i.str}${i.hasEOL ? "\n" : " "}` : "")).join(""),
        );
      }
      return { total, paginas };
    })();
    const limite = new Promise<never>((_, recusar) => {
      relogio = setTimeout(() => recusar(new PdfIlegivel("demorou demais")), TEMPO_MAXIMO_MS);
    });
    const r = await Promise.race([leitura, limite]);
    const paginas = r.paginas.map((t) =>
      semControle(t)
        .replace(/[ \t]+/g, " ")
        .trim(),
    );
    const texto = paginas.filter(Boolean).join("\n\n");
    const lidas = Math.max(1, paginas.length);
    return {
      texto: texto.slice(0, CARACTERES_MAXIMOS_DO_PDF),
      totalDePaginas: r.total,
      temTexto: texto.replace(/\s/g, "").length / lidas >= CARACTERES_POR_PAGINA_COM_TEXTO,
    };
  } catch (erro) {
    if (erro instanceof PdfIlegivel) throw erro;
    throw new PdfIlegivel("com senha ou com defeito");
  } finally {
    clearTimeout(relogio);
    fechar();
  }
}

/** O PDF só com as primeiras páginas (o digitalizado que vai ao modelo); o de poucas páginas volta como está. */
export async function primeirasPaginas(dados: Buffer, totalDePaginas: number): Promise<Buffer> {
  if (totalDePaginas <= PAGINAS_LIDAS_DO_PDF) return dados;
  const origem = await PDFDocument.load(dados, { ignoreEncryption: false });
  const novo = await PDFDocument.create();
  const copiadas = await novo.copyPages(
    origem,
    Array.from({ length: PAGINAS_LIDAS_DO_PDF }, (_, i) => i),
  );
  for (const p of copiadas) novo.addPage(p);
  return Buffer.from(await novo.save());
}
