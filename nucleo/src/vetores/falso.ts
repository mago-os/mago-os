/**
 * Um vetorizador falso para os testes (M12-02): sem modelo, previsível. Palavras do mesmo grupo de sentido caem na
 * mesma dimensão ("demora" e "prazo"; "pagar" e "pix"); as outras, numa dimensão pelo próprio texto. Assim os testes
 * provam o caminho (vetor gravado, busca, junção, filtros) sem carregar o modelo de verdade.
 */
import type { Vetorizador } from "./cliente.ts";
import { DIMENSOES } from "./nome.ts";

const GRUPOS: string[][] = [
  ["prazo", "demora", "demorar", "tempo", "entrega", "entregar", "pronto", "dias", "quando"],
  ["pagamento", "pagar", "pago", "pix", "boleto", "cartao", "credito", "parcelar"],
  ["garantia", "defeito", "conserto", "troca", "trocar", "quebrou"],
];

const semAcento = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function dimensao(palavra: string): number {
  const g = GRUPOS.findIndex((grupo) => grupo.includes(palavra));
  if (g >= 0) return g;
  let h = 0;
  for (const ch of palavra) h = (h * 31 + (ch.codePointAt(0) ?? 0)) % (DIMENSOES - GRUPOS.length);
  return GRUPOS.length + h;
}

export function vetorFalso(texto: string): number[] {
  const v = new Array<number>(DIMENSOES).fill(0);
  const palavras = semAcento(texto).match(/[a-z]{3,}/g) ?? [];
  // As palavras de sentido pesam mais que as outras (como o modelo de verdade, que ignora as vazias).
  for (const p of palavras) v[dimensao(p)] = (v[dimensao(p)] ?? 0) + (dimensao(p) < GRUPOS.length ? 3 : 0.3);
  const norma = Math.hypot(...v) || 1;
  return v.map((x) => x / norma);
}

export function vetorizadorFalso(o: { falhar?: boolean } = {}): Vetorizador & { pedidos: number } {
  const v = {
    modelo: "falso",
    pedidos: 0,
    async vetorizar(textos: string[]) {
      v.pedidos += 1;
      if (o.falhar) throw new Error("serviço fora do ar");
      return textos.map(vetorFalso);
    },
  };
  return v;
}
