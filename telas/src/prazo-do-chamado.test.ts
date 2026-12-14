import { describe, expect, it } from "vitest";
import { estadoDoPrazo, tempoEmPalavras } from "./prazo-do-chamado.ts";

const agora = new Date("2026-12-14T10:00:00.000Z");
const base = {
  responderAte: null,
  resolverAte: null,
  parado: false,
  estourouResposta: false,
  estourouSolucao: false,
  perto: false,
};

describe("prazo do chamado", () => {
  it("o tempo em palavras", () => {
    expect(tempoEmPalavras(45)).toBe("45 min");
    expect(tempoEmPalavras(-190)).toBe("3 h");
    expect(tempoEmPalavras(60 * 24)).toBe("1 dia");
    expect(tempoEmPalavras(60 * 72)).toBe("3 dias");
  });
  it("a cor segue o estouro, o aviso e o relógio parado", () => {
    expect(estadoDoPrazo(null, agora)).toBeNull();
    expect(estadoDoPrazo({ ...base, responderAte: "2026-12-14T12:00:00.000Z" }, agora)).toEqual({
      cor: "ok",
      texto: "Responder em 2 h",
    });
    expect(estadoDoPrazo({ ...base, resolverAte: "2026-12-14T10:30:00.000Z", perto: true }, agora)).toEqual({
      cor: "perto",
      texto: "Resolver em 30 min",
    });
    expect(
      estadoDoPrazo({ ...base, resolverAte: "2026-12-14T09:00:00.000Z", estourouSolucao: true }, agora)?.cor,
    ).toBe("estourado");
    expect(estadoDoPrazo({ ...base, parado: true }, agora)).toEqual({ cor: "parado", texto: "Prazo parado" });
  });
});
