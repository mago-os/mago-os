/**
 * A resposta em áudio (M12-14, decisão 0132): as regras, sem IA, que decidem o que vira fala, o que vai por escrito
 * logo depois e em que idioma. A conversa falada com o coordenador (M12-15, decisão 0133) usa as mesmas regras na
 * tela, com o fim "Os detalhes estão na tela."
 */
import { CARACTERES_MAXIMOS_DA_FALA } from "../agentes/contas-de-ia.ts";

export type IdiomaDaFala = "pt" | "en";

/** O fim do áudio quando a resposta tem detalhes que vão por escrito. */
export const AVISO_DOS_DETALHES: Record<IdiomaDaFala, string> = {
  pt: "Mandei os detalhes por escrito.",
  en: "I sent the details in writing.",
};

/** O fim da fala na conversa falada com o coordenador (M12-15): os detalhes ficam na tela. */
export const AVISO_DA_TELA: Record<IdiomaDaFala, string> = {
  pt: "Os detalhes estão na tela.",
  en: "The details are on the screen.",
};

/** A resposta fixa ao áudio sem conta de transcrição (uma vez a cada 24 horas por conversa). */
export const RESPOSTA_AO_AUDIO_SEM_TRANSCRICAO: Record<IdiomaDaFala, string> = {
  pt: "Recebi seu áudio. Vou pedir para uma pessoa da equipe ouvir e já te respondo.",
  en: "I got your audio message. I will ask someone from the team to listen to it and get back to you shortly.",
};

const BLOCO_DE_CODIGO = /```[\s\S]*?```/g;
const LINK = /\b(?:https?:\/\/|www\.)\S+/gi;
const EMAIL = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g;
const TELEFONE = /(?:\+\d{1,3}[\s.-]?)?\(?\d{2}\)?[\s.-]?\d{4,5}[\s.-]?\d{4}\b/g;
const DINHEIRO = /(?:R\$|US\$|\$|€|£)\s?\d[\d.,]*/gi;
const NUMERO_LONGO = /\b\d[\d.\-/]{2,}\d\b/g;
const LINHA_DE_LISTA = /^\s*(?:[-*•]|\d+[.)])\s+/m;

/** Os pedaços que não se falam bem: ficam para o texto escrito. */
function temDetalhes(texto: string): boolean {
  if (LINHA_DE_LISTA.test(texto)) return true;
  for (const r of [BLOCO_DE_CODIGO, LINK, EMAIL, TELEFONE, DINHEIRO]) {
    r.lastIndex = 0;
    if (r.test(texto)) return true;
  }
  NUMERO_LONGO.lastIndex = 0;
  for (const m of texto.match(NUMERO_LONGO) ?? []) if (m.replace(/\D/g, "").length >= 4) return true;
  return false;
}

/** O texto sem os pedaços que vão por escrito (o áudio não lê link, código nem lista). */
function semDetalhes(texto: string): string {
  const linhas = texto
    .replace(BLOCO_DE_CODIGO, " ")
    .split("\n")
    .filter((l) => !LINHA_DE_LISTA.test(l));
  return linhas
    .join("\n")
    .replace(LINK, " ")
    .replace(EMAIL, " ")
    .replace(TELEFONE, " ")
    .replace(DINHEIRO, " ")
    .replace(NUMERO_LONGO, (m) => (m.replace(/\D/g, "").length >= 4 ? " " : m))
    .replace(/[*_`#>]+/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([,;:])(?=\s*[.!?]?\s*$)/gm, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/**
 * O que a resposta vira: o texto falado e, quando há detalhes, a resposta inteira por escrito logo depois. Nulo: a
 * resposta é longa demais para virar áudio (vai só por escrito).
 */
export function prepararFala(
  texto: string,
  idioma: IdiomaDaFala,
  fim: string = AVISO_DOS_DETALHES[idioma],
): { falado: string; textoDepois: string | null } | null {
  const limpo = texto.trim();
  if (!limpo || limpo.length > CARACTERES_MAXIMOS_DA_FALA) return null;
  if (!temDetalhes(limpo)) return { falado: limpo.replace(/[*_`#>]+/g, ""), textoDepois: null };
  const falado = semDetalhes(limpo);
  return { falado: falado ? `${falado}${/[.!?]$/.test(falado) ? "" : "."} ${fim}` : fim, textoDepois: limpo };
}

const PALAVRAS: Record<IdiomaDaFala, Set<string>> = {
  pt: new Set(
    "o a os as um uma de do da dos das em no na nos nas que para por com não nao sim é eu você voce meu minha seu sua isso esse essa este esta obrigado obrigada olá ola oi tudo bem quero preciso pode como quando onde qual quanto mais muito também tambem já ja ainda então entao porque mas está esta estou tenho tem vai vou fazer dia hoje amanhã amanha".split(
      " ",
    ),
  ),
  en: new Set(
    "the a an of to in on at for with and or not yes is are was were i you my your it this that these those thanks thank hello hi all good want need can could how when where which what more very also already still then because but have has will would do does did today tomorrow please".split(
      " ",
    ),
  ),
};

/** O idioma do texto, pelas palavras comuns; nulo na dúvida (poucas palavras ou empate). */
export function idiomaDoTexto(texto: string): IdiomaDaFala | null {
  const palavras = texto
    .toLowerCase()
    .normalize("NFC")
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
  let pt = 0;
  let en = 0;
  for (const p of palavras) {
    if (PALAVRAS.pt.has(p) && !PALAVRAS.en.has(p)) pt++;
    else if (PALAVRAS.en.has(p) && !PALAVRAS.pt.has(p)) en++;
  }
  if (pt + en < 2 || pt === en) return null;
  return pt > en ? "pt" : "en";
}

/** Os segundos falados, por estimativa (cerca de 14 caracteres por segundo na velocidade normal). */
export function segundosFalados(texto: string, velocidade = 1): number {
  return Math.max(1, Math.round(texto.length / 14 / velocidade));
}

/**
 * A fala curta da conversa falada com o coordenador (28/12/2026, pedido do Sandro): a resposta inteira fica na tela, e a
 * voz recebe só as primeiras frases, sem lista, link nem código, com "Os detalhes estão na tela." quando cortou algo.
 * Assim o modelo de voz lê e fala menos (cada minuto de voz em tempo real custa).
 */
export function falaCurta(texto: string, idioma: IdiomaDaFala, frases = 2): string {
  const limpo = texto.trim();
  const aviso = AVISO_DA_TELA[idioma];
  if (!limpo) return aviso;
  const comDetalhes = temDetalhes(limpo);
  const base = (comDetalhes ? semDetalhes(limpo) : limpo.replace(/[*_`#>]+/g, ""))
    .replace(/\s+/g, " ")
    .trim();
  // Frase: até o ponto final, de exclamação ou de interrogação seguido de espaço (ou o fim do texto).
  const partes = (base.match(/.+?[.!?]+(?=\s|$)|.+$/g) ?? []).map((f) => f.trim()).filter(Boolean);
  let falado = partes.slice(0, frases).join(" ");
  let cortou = comDetalhes || partes.length > frases;
  if (falado.length > 400) {
    falado = `${falado.slice(0, 400).replace(/\s+\S*$/, "")}...`;
    cortou = true;
  }
  if (!falado) return aviso;
  return cortou ? `${falado}${/[.!?]$/.test(falado) ? "" : "."} ${aviso}` : falado;
}
