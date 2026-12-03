import { describe, expect, it } from "vitest";
import { conferir } from "../comum.ts";
import { conferirPedidoDeCadencia, RegrasDeCadencia } from "./cadencias.ts";

describe("cadências", () => {
  it("pede ao menos um passo, até 10, cada um com texto", () => {
    const passo = { esperaEmDias: 1, modo: "texto", texto: "Oi! Conseguiu ver a proposta?" };
    expect(conferirPedidoDeCadencia({ nome: "Pós-proposta", passos: [passo] }).ok).toBe(true);
    expect(conferirPedidoDeCadencia({ nome: "Vazia", passos: [] }).ok).toBe(false);
    expect(conferirPedidoDeCadencia({ nome: "Longa", passos: Array(11).fill(passo) }).ok).toBe(false);
    expect(conferirPedidoDeCadencia({ nome: "Espera", passos: [{ ...passo, esperaEmDias: 61 }] }).ok).toBe(
      false,
    );
  });

  it("as regras: silêncio em horas e limite de 1 a 14 por semana", () => {
    expect(
      conferir(RegrasDeCadencia, { silencioInicio: "21:00", silencioFim: "08:00", limitePorSemana: 3 }).ok,
    ).toBe(true);
    expect(
      conferir(RegrasDeCadencia, { silencioInicio: "21:00", silencioFim: "08:00", limitePorSemana: 0 }).ok,
    ).toBe(false);
  });
});
