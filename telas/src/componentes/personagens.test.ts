import { PERSONAGENS, PERSONAGENS_FUTURISTAS } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import { GALERIA } from "./personagens.ts";
import { ehRostoDeLuz, type QuadroDoRosto, ROSTOS_DE_LUZ } from "./rostos-de-luz.ts";

const DE_PONTOS = PERSONAGENS.filter((p) => !ehRostoDeLuz(p));

/** Os pontos de um personagem numa grade, como o motor faz (sem o canvas). */
function pontos(nome: keyof typeof GALERIA, p: { piscar: number; boca: number; t: number }) {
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
    expect([...Object.keys(GALERIA), ...Object.keys(ROSTOS_DE_LUZ)].sort()).toEqual([...PERSONAGENS].sort());
    expect(Object.keys(ROSTOS_DE_LUZ).sort()).toEqual([...PERSONAGENS_FUTURISTAS].sort());
  });

  it.each(DE_PONTOS)("%s desenha pontos e mexe a boca quando fala", (nome) => {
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

  it.each(DE_PONTOS.filter((p) => p !== "esfera" && p !== "onda"))("%s tem olhos que piscam", (nome) => {
    const abertos = pontos(nome, { piscar: 1, boca: 0, t: 1 }).filter((q) => q.marca === 2).length;
    const fechados = pontos(nome, { piscar: 0.1, boca: 0, t: 1 }).filter((q) => q.marca === 2).length;
    expect(abertos).toBeGreaterThan(fechados);
  });
});

/** Um canvas de mentira que anota cada chamada e cada cor, para comparar dois quadros sem navegador. */
function anotar(nome: keyof typeof ROSTOS_DE_LUZ, muda: Partial<QuadroDoRosto>): string[] {
  const chamadas: string[] = [];
  const anota =
    (quem: string) =>
    (...args: unknown[]) => {
      for (const a of args)
        if (typeof a === "number" && !Number.isFinite(a)) throw new Error(`${nome}: ${quem} recebeu ${a}`);
      chamadas.push(`${quem}(${args.filter((a) => typeof a !== "object").join(",")})`);
      return { addColorStop: anota("cor") };
    };
  const falso = (alvo: object) =>
    new Proxy(alvo, {
      get: (_, nomeDaChamada) => anota(String(nomeDaChamada)),
      set: (_, campo, valor) => {
        chamadas.push(`${String(campo)}=${typeof valor === "object" ? "" : valor}`);
        return true;
      },
    });
  class CaminhoFalso {
    constructor() {
      // biome-ignore lint/correctness/noConstructorReturn: o caminho de mentira também anota.
      return falso({}) as CaminhoFalso;
    }
  }
  const antes = globalThis.Path2D;
  globalThis.Path2D = CaminhoFalso as unknown as typeof Path2D;
  try {
    ROSTOS_DE_LUZ[nome].desenhar(falso({}) as CanvasRenderingContext2D, {
      t: 1.3,
      fase: 0.6,
      ouvir: 0,
      pensar: 0,
      falar: 0,
      som: 0,
      voz: 0,
      piscar: 1,
      detalhe: 1,
      ...muda,
    });
  } finally {
    globalThis.Path2D = antes;
  }
  return chamadas;
}

describe("os rostos futuristas (decisão 0148)", () => {
  it.each(PERSONAGENS_FUTURISTAS)("%s muda ao ouvir, ao pensar e com o volume da voz", (nome) => {
    const parado = anotar(nome, {});
    expect(parado.length).toBeGreaterThan(40);
    expect(anotar(nome, {})).toEqual(parado);
    expect(anotar(nome, { ouvir: 1, som: 0.6 })).not.toEqual(parado);
    expect(anotar(nome, { pensar: 1 })).not.toEqual(parado);
    const baixo = anotar(nome, { falar: 1, voz: 0.2 });
    expect(baixo).not.toEqual(parado);
    expect(anotar(nome, { falar: 1, voz: 0.9 })).not.toEqual(baixo);
  });

  it.each(PERSONAGENS_FUTURISTAS)("%s desenha menos no ícone pequeno e no aparelho fraco", (nome) => {
    expect(anotar(nome, { detalhe: 0.35 }).length).toBeLessThanOrEqual(anotar(nome, {}).length);
  });

  it.each(["mago_neon", "holograma", "androide", "circuito"] as const)("%s tem olhos que piscam", (nome) => {
    expect(anotar(nome, { piscar: 0.1 })).not.toEqual(anotar(nome, {}));
  });
});
