import { describe, expect, it } from "vitest";
import { cortar, dividirEmTrechos, fonteDoTrecho, TAMANHO_DO_TRECHO } from "./trechos.ts";

describe("trechos da base de conhecimento", () => {
  it("corta nos títulos de seção e guarda a seção de cada trecho", () => {
    const t = dividirEmTrechos([
      {
        pagina: null,
        texto:
          "Introdução curta.\n\n# Trocas\n\nTrocamos em até 7 dias.\n\n## Garantia\n\nGarantia de 90 dias.",
      },
    ]);
    expect(t.map((x) => [x.secao, x.texto])).toEqual([
      [null, "Introdução curta."],
      ["Trocas", "Trocamos em até 7 dias."],
      ["Garantia", "Garantia de 90 dias."],
    ]);
    expect(t.map((x) => x.ordem)).toEqual([1, 2, 3]);
  });

  it("junta parágrafos pequenos até o tamanho do trecho e nunca passa muito dele", () => {
    const paragrafo = "Uma frase de exemplo com algumas palavras. ".repeat(10).trim();
    const t = dividirEmTrechos([{ pagina: null, texto: Array(12).fill(paragrafo).join("\n\n") }]);
    expect(t.length).toBeGreaterThan(1);
    for (const x of t) expect(x.texto.length).toBeLessThanOrEqual(TAMANHO_DO_TRECHO + 2);
  });

  it("um parágrafo enorme vira partes cortadas no fim das frases", () => {
    const enorme = "Esta é uma frase completa sobre o prazo. ".repeat(100);
    const partes = cortar(enorme);
    expect(partes.length).toBeGreaterThan(2);
    for (const p of partes) expect(p.endsWith(".")).toBe(true);
    expect(partes.join(" ").replace(/\s+/g, " ")).toBe(enorme.trim().replace(/\s+/g, " "));
  });

  it("cada página do PDF começa um trecho novo, com o número da página", () => {
    const t = dividirEmTrechos([
      { pagina: 1, texto: "Política de trocas." },
      { pagina: 2, texto: "Garantia de 90 dias." },
    ]);
    expect(t.map((x) => [x.pagina, x.texto])).toEqual([
      [1, "Política de trocas."],
      [2, "Garantia de 90 dias."],
    ]);
  });

  it("a fonte cita a página, a seção ou só o título", () => {
    expect(fonteDoTrecho("Política", 3, "Trocas")).toBe("Política, página 3");
    expect(fonteDoTrecho("FAQ", null, "Prazos")).toBe('FAQ, seção "Prazos"');
    expect(fonteDoTrecho("FAQ", null, null)).toBe("FAQ");
  });
});
