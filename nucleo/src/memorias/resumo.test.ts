import { describe, expect, it } from "vitest";
import { textoDoResumo } from "./resumo.ts";

describe("resumo semanal da memória", () => {
  const zero = { novas: 0, mudadas: 0, recusadas: 0, apagadas: 0, pendentes: 0 };
  it("sem nada a contar, não manda", () => {
    expect(textoDoResumo(zero, null)).toBeNull();
  });
  it("conta o que mudou e lembra as pendentes", () => {
    expect(textoDoResumo({ ...zero, novas: 3, recusadas: 1, pendentes: 2 }, null)).toBe(
      "Memória dos agentes na última semana: 3 novas e 1 recusada. 2 memórias esperam aprovação.",
    );
    expect(textoDoResumo({ ...zero, pendentes: 1 }, "comercial")).toBe(
      "Memória dos agentes da área comercial: 1 memória espera aprovação.",
    );
  });
});
