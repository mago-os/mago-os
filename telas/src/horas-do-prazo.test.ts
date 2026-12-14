import { describe, expect, it } from "vitest";
import { minutosDoTexto, textoDosMinutos } from "./horas-do-prazo.ts";

describe("horas do prazo", () => {
  it("lê as horas escritas", () => {
    expect(minutosDoTexto("4")).toBe(240);
    expect(minutosDoTexto("1,5")).toBe(90);
    expect(minutosDoTexto("0,5")).toBe(30);
    expect(minutosDoTexto("1h30")).toBe(90);
    expect(minutosDoTexto(" ")).toBeNull();
    expect(minutosDoTexto("abc")).toBeUndefined();
    expect(minutosDoTexto("-2")).toBeUndefined();
    expect(minutosDoTexto("0")).toBeUndefined();
  });
  it("escreve os minutos", () => {
    expect(textoDosMinutos(45)).toBe("45 min");
    expect(textoDosMinutos(240)).toBe("4h");
    expect(textoDosMinutos(90)).toBe("1h30");
    expect(textoDosMinutos(null)).toBe("sem prazo");
  });
});
