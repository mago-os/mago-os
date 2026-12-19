/**
 * Importar um agente (M12-13, decisão 0131): a leitura da pasta e do ZIP no navegador (sem biblioteca nova: o ZIP é
 * lido pelo diretório central e descompactado com o DecompressionStream) e a conversa com a API. Só os tipos de texto
 * e o PDF entram; o resto vira "não importado" na revisão.
 */
import {
  type ArquivoParaAnalisar,
  EXTENSOES_DA_IMPORTACAO,
  MAXIMO_DE_ARQUIVOS_NA_IMPORTACAO,
  type PedidoDeAnaliseDaImportacao,
  type PedidoDeImportacao,
  type PropostaDeImportacao,
  type ResultadoDaImportacao,
  TAMANHO_MAXIMO_DA_IMPORTACAO,
} from "@mago-os/contratos";
import { pedir } from "./tarefas";

/** Um arquivo lido: o texto (nos de texto) ou o PDF em base64. */
export interface ArquivoLido {
  caminho: string;
  texto: string;
  pdfBase64: string | null;
}

export interface LeituraDosArquivos {
  arquivos: ArquivoLido[];
  /** Os que ficaram de fora (tipo, tamanho ou limite), com o motivo. */
  fora: { caminho: string; motivo: string }[];
}

const extensao = (caminho: string) => {
  const nome = caminho.split("/").pop()?.toLowerCase() ?? "";
  if (nome === ".cursorrules") return ".cursorrules";
  const i = nome.lastIndexOf(".");
  return i >= 0 ? nome.slice(i) : "";
};
const aceita = (caminho: string) =>
  (EXTENSOES_DA_IMPORTACAO as readonly string[]).includes(extensao(caminho));
const ehPdf = (caminho: string) => extensao(caminho) === ".pdf";

function paraBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Junta os arquivos respeitando os limites (200 arquivos e 25 MB no total). */
async function juntar(
  entradas: { caminho: string; tamanho: number; ler: () => Promise<Uint8Array> }[],
): Promise<LeituraDosArquivos> {
  const arquivos: ArquivoLido[] = [];
  const fora: LeituraDosArquivos["fora"] = [];
  let total = 0;
  const decodificar = new TextDecoder("utf-8");
  for (const e of entradas.sort((a, b) => a.caminho.localeCompare(b.caminho))) {
    if (e.caminho.endsWith("/")) continue;
    if (!aceita(e.caminho)) {
      fora.push({
        caminho: e.caminho,
        motivo: "Tipo de arquivo que não entra (só .md, .txt, .json e .pdf).",
      });
      continue;
    }
    if (arquivos.length >= MAXIMO_DE_ARQUIVOS_NA_IMPORTACAO) {
      fora.push({ caminho: e.caminho, motivo: `Passou de ${MAXIMO_DE_ARQUIVOS_NA_IMPORTACAO} arquivos.` });
      continue;
    }
    if (total + e.tamanho > TAMANHO_MAXIMO_DA_IMPORTACAO) {
      fora.push({ caminho: e.caminho, motivo: "Passou de 25 MB no total." });
      continue;
    }
    total += e.tamanho;
    const bytes = await e.ler();
    arquivos.push(
      ehPdf(e.caminho)
        ? { caminho: e.caminho, texto: "", pdfBase64: paraBase64(bytes) }
        : { caminho: e.caminho, texto: decodificar.decode(bytes), pdfBase64: null },
    );
  }
  return { arquivos, fora };
}

/** Os arquivos de uma pasta escolhida no navegador (input com webkitdirectory). */
export function lerPasta(lista: FileList | File[]): Promise<LeituraDosArquivos> {
  return juntar(
    [...lista].map((f) => ({
      caminho: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
      tamanho: f.size,
      ler: async () => new Uint8Array(await f.arrayBuffer()),
    })),
  );
}

async function inflar(dados: Uint8Array): Promise<Uint8Array> {
  const fluxo = new Blob([dados as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}

/** Os arquivos de um ZIP (guardados ou comprimidos com deflate, que é o que quase todo ZIP usa). */
export async function lerZip(arquivo: File): Promise<LeituraDosArquivos> {
  const buf = new Uint8Array(await arquivo.arrayBuffer());
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let fim = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i -= 1)
    if (v.getUint32(i, true) === 0x06054b50) {
      fim = i;
      break;
    }
  if (fim < 0) throw new Error("Esse arquivo não parece um ZIP.");
  const quantos = v.getUint16(fim + 10, true);
  let p = v.getUint32(fim + 16, true);
  const nomes = new TextDecoder("utf-8");
  const entradas: Parameters<typeof juntar>[0] = [];
  const naoLidos: LeituraDosArquivos["fora"] = [];
  for (let n = 0; n < quantos; n += 1) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("O ZIP está corrompido.");
    const metodo = v.getUint16(p + 10, true);
    const comprimido = v.getUint32(p + 20, true);
    const tamanho = v.getUint32(p + 24, true);
    const tamNome = v.getUint16(p + 28, true);
    const tamExtra = v.getUint16(p + 30, true);
    const tamComentario = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const caminho = nomes.decode(buf.subarray(p + 46, p + 46 + tamNome));
    p += 46 + tamNome + tamExtra + tamComentario;
    if (caminho.startsWith("__MACOSX/") || caminho.split("/").pop()?.startsWith("._")) continue;
    if (metodo !== 0 && metodo !== 8) {
      if (!caminho.endsWith("/")) naoLidos.push({ caminho, motivo: "Compressão que o navegador não lê." });
      continue;
    }
    entradas.push({
      caminho,
      tamanho,
      ler: async () => {
        const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        const dados = buf.subarray(inicio, inicio + comprimido);
        return metodo === 0 ? dados : inflar(dados);
      },
    });
  }
  const r = await juntar(entradas);
  return { arquivos: r.arquivos, fora: [...naoLidos, ...r.fora] };
}

export const paraAnalisar = (arquivos: ArquivoLido[]): ArquivoParaAnalisar[] =>
  arquivos.map((a) => ({ caminho: a.caminho, texto: a.texto, pdf: a.pdfBase64 !== null }));

export const analisarImportacao = (p: PedidoDeAnaliseDaImportacao) =>
  pedir<{ proposta: PropostaDeImportacao }>("POST", "/agentes/importacao/analisar", p);
export const importarAgente = (p: PedidoDeImportacao) =>
  pedir<{ resultado: ResultadoDaImportacao }>("POST", "/agentes/importacao", p);
