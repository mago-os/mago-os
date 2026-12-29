import { describe, expect, it } from "vitest";
import { conferir } from "../comum.ts";
import {
  INSTRUCOES_DA_VOZ_EM_TEMPO_REAL,
  instrucoesDaVozEmTempoReal,
  PedidoDePreferenciaDeVoz,
} from "./voz-em-tempo-real.ts";

describe("o nome do coordenador na voz (decisão 0147)", () => {
  it("sem nome, ou com o nome Coordenador, a voz fica como antes", () => {
    expect(INSTRUCOES_DA_VOZ_EM_TEMPO_REAL.split("\n")[0]).toBe(
      "Você é o coordenador do Mago OS, numa conversa falada.",
    );
    expect(instrucoesDaVozEmTempoReal("Coordenador")).toBe(INSTRUCOES_DA_VOZ_EM_TEMPO_REAL);
    expect(instrucoesDaVozEmTempoReal(null)).toBe(INSTRUCOES_DA_VOZ_EM_TEMPO_REAL);
  });

  it("com nome, a voz se apresenta por ele, e o resto das instruções não muda", () => {
    const comNome = instrucoesDaVozEmTempoReal("  Mago\n ");
    const linhas = comNome.split("\n");
    expect(linhas[0]).toBe("Você é Mago, o coordenador da empresa no Mago OS, numa conversa falada.");
    expect(linhas[1]).toContain("diga que é Mago, o coordenador da empresa no Mago OS");
    expect(linhas.slice(2)).toEqual(INSTRUCOES_DA_VOZ_EM_TEMPO_REAL.split("\n").slice(2));
  });

  it("a pessoa escolhe um nome de 1 a 40 caracteres, numa linha só, ou nulo", () => {
    expect(conferir(PedidoDePreferenciaDeVoz, { nomeDoCoordenador: "Merlin" }).ok).toBe(true);
    expect(conferir(PedidoDePreferenciaDeVoz, { nomeDoCoordenador: null }).ok).toBe(true);
    expect(conferir(PedidoDePreferenciaDeVoz, { nomeDoCoordenador: "" }).ok).toBe(false);
    expect(conferir(PedidoDePreferenciaDeVoz, { nomeDoCoordenador: "   " }).ok).toBe(false);
    expect(conferir(PedidoDePreferenciaDeVoz, { nomeDoCoordenador: "a\nb" }).ok).toBe(false);
    expect(conferir(PedidoDePreferenciaDeVoz, { nomeDoCoordenador: "x".repeat(41) }).ok).toBe(false);
  });
});
