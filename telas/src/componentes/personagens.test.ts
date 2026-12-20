import { PERSONAGENS } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import { GALERIA } from "./personagens.ts";

/** Os pontos de um personagem numa grade, como o motor faz (sem o canvas). */
function pontos(nome: (typeof PERSONAGENS)[number], p: { piscar: number; boca: number; t: number }) {
  const personagem = GALERIA[nome];
  const saida: { x: number; y: number; b: number; marca: number }[] = [];
  for (let y = -1; y <= 1; y += 0.02)
    for (let x = -1; x <= 1; x += 0.02) {
      const [b, marca] = personagem.sombra(x, y, p);
      if (b >= 0.04) saida.push({ x, y, b, marca });
    }
  return saida;
}

describe("a galeria do rosto animado (M12-18)", () => {
  it("tem um desenho para cada personagem do contrato", () => {
    expect(Object.keys(GALERIA).sort()).toEqual([...PERSONAGENS].sort());
  });

  it.each(PERSONAGENS)("%s desenha pontos e mexe a boca quando fala", (nome) => {
    const parado = pontos(nome, { piscar: 1, boca: 0, t: 1 });
    const falando = pontos(nome, { piscar: 1, boca: 0.07, t: 1 });
    expect(parado.length).toBeGreaterThan(300);
    // Algum ponto muda entre parado e falando, e os que mudam ficam na área que o motor redesenha.
    const chave = (q: { x: number; y: number }) => `${q.x.toFixed(2)},${q.y.toFixed(2)}`;
    const antes = new Map(parado.map((q) => [chave(q), q.b]));
    const mudaram = falando.filter((q) => Math.abs((antes.get(chave(q)) ?? 0) - q.b) > 0.01);
    expect(mudaram.length).toBeGreaterThan(0);
    const personagem = GALERIA[nome];
    for (const q of mudaram) expect(personagem.muda(q.x, q.y)).toBe(true);
  });

  it.each(PERSONAGENS.filter((p) => p !== "esfera" && p !== "onda"))("%s tem olhos que piscam", (nome) => {
    const abertos = pontos(nome, { piscar: 1, boca: 0, t: 1 }).filter((q) => q.marca === 2).length;
    const fechados = pontos(nome, { piscar: 0.1, boca: 0, t: 1 }).filter((q) => q.marca === 2).length;
    expect(abertos).toBeGreaterThan(fechados);
  });
});
