import { PERSONAGENS } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import { type QuadroDoRosto, ROSTOS_DE_LUZ } from "./rostos-de-luz.ts";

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

describe("a galeria do rosto animado (decisão 0148)", () => {
  it("tem um desenho para cada rosto do contrato", () => {
    expect(Object.keys(ROSTOS_DE_LUZ).sort()).toEqual([...PERSONAGENS].sort());
  });

  it.each(PERSONAGENS)("%s muda ao ouvir, ao pensar e com o volume da voz", (nome) => {
    const parado = anotar(nome, {});
    expect(parado.length).toBeGreaterThan(40);
    expect(anotar(nome, {})).toEqual(parado);
    expect(anotar(nome, { ouvir: 1, som: 0.6 })).not.toEqual(parado);
    expect(anotar(nome, { pensar: 1 })).not.toEqual(parado);
    const baixo = anotar(nome, { falar: 1, voz: 0.2 });
    expect(baixo).not.toEqual(parado);
    expect(anotar(nome, { falar: 1, voz: 0.9 })).not.toEqual(baixo);
  });

  it.each(PERSONAGENS)("%s desenha menos no ícone pequeno e no aparelho fraco", (nome) => {
    expect(anotar(nome, { detalhe: 0.35 }).length).toBeLessThanOrEqual(anotar(nome, {}).length);
  });

  it.each(["mago_neon", "holograma", "androide", "circuito"] as const)("%s tem olhos que piscam", (nome) => {
    expect(anotar(nome, { piscar: 0.1 })).not.toEqual(anotar(nome, {}));
  });
});
