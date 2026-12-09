/**
 * Os trechos da base de conhecimento (M9-14, decisão 0081): o texto de um documento vira pedaços de cerca de 1.200
 * caracteres, cortados nos títulos de seção (linhas começadas por #, como no Markdown), nos parágrafos e, no fim, nas
 * frases, guardando a página (nos PDFs) e o título da seção. É o que a busca procura e o que o agente recebe.
 */

/** O tamanho que um trecho procura ter. */
export const TAMANHO_DO_TRECHO = 1200;
/** Um parágrafo maior que isto é cortado em frases (e, sem frases, em palavras). */
const TAMANHO_MAXIMO = 1600;

export interface PaginaDeTexto {
  /** A página do PDF; nulo nos textos e nos arquivos de texto. */
  pagina: number | null;
  texto: string;
}

export interface Trecho {
  ordem: number;
  pagina: number | null;
  secao: string | null;
  texto: string;
}

const TITULO = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/;

/** Corta um texto grande em partes de até "tamanho", preferindo o fim de uma frase e depois um espaço. */
export function cortar(texto: string, tamanho = TAMANHO_DO_TRECHO): string[] {
  const partes: string[] = [];
  let resto = texto.trim();
  while (resto.length > tamanho) {
    const janela = resto.slice(0, tamanho);
    const fimDeFrase = Math.max(janela.lastIndexOf(". "), janela.lastIndexOf("! "), janela.lastIndexOf("? "));
    const espaco = janela.lastIndexOf(" ");
    const corte = fimDeFrase > tamanho / 2 ? fimDeFrase + 1 : espaco > tamanho / 2 ? espaco : tamanho;
    partes.push(resto.slice(0, corte).trim());
    resto = resto.slice(corte).trim();
  }
  if (resto) partes.push(resto);
  return partes;
}

/** Divide as páginas do documento em trechos, na ordem. */
export function dividirEmTrechos(paginas: PaginaDeTexto[]): Trecho[] {
  const trechos: Trecho[] = [];
  let secao: string | null = null;
  let atual: string[] = [];
  let tamanhoAtual = 0;
  let paginaAtual: number | null = null;

  const fechar = () => {
    const texto = atual.join("\n\n").trim();
    if (texto) trechos.push({ ordem: trechos.length + 1, pagina: paginaAtual, secao, texto });
    atual = [];
    tamanhoAtual = 0;
  };
  const juntar = (paragrafo: string) => {
    if (tamanhoAtual > 0 && tamanhoAtual + paragrafo.length + 2 > TAMANHO_DO_TRECHO) fechar();
    atual.push(paragrafo);
    tamanhoAtual += paragrafo.length + 2;
  };

  for (const p of paginas) {
    // Página nova, trecho novo: a fonte que o agente cita aponta para a página certa.
    if (p.pagina !== paginaAtual) {
      fechar();
      paginaAtual = p.pagina;
    }
    const limpo = p.texto.replace(/\r\n?/g, "\n").replaceAll(String.fromCharCode(0), "");
    let paragrafo: string[] = [];
    const fecharParagrafo = () => {
      const texto = paragrafo
        .join(" ")
        .replace(/[ \t]+/g, " ")
        .trim();
      paragrafo = [];
      if (!texto) return;
      if (texto.length <= TAMANHO_MAXIMO) juntar(texto);
      else for (const parte of cortar(texto)) juntar(parte);
    };
    for (const linha of limpo.split("\n")) {
      const titulo = TITULO.exec(linha);
      if (titulo?.[1]) {
        fecharParagrafo();
        fechar();
        secao = titulo[1].slice(0, 200);
        continue;
      }
      if (!linha.trim()) fecharParagrafo();
      else paragrafo.push(linha.trim());
    }
    fecharParagrafo();
  }
  fechar();
  return trechos;
}

/** De onde veio o trecho, para o agente citar: o título, a página do PDF ou a seção. */
export function fonteDoTrecho(titulo: string, pagina: number | null, secao: string | null): string {
  if (pagina) return `${titulo}, página ${pagina}`;
  if (secao) return `${titulo}, seção "${secao}"`;
  return titulo;
}
