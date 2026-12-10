import { describe, expect, it } from "vitest";
import { conferir } from "../comum.ts";
import { conferirPedidoDeCadencia, partesDaEspera, RegrasDeCadencia } from "./cadencias.ts";

describe("cadências", () => {
  it("pede ao menos um passo, até 10, cada um com texto", () => {
    const passo = { esperaEmMinutos: 1440, modo: "texto", texto: "Oi! Conseguiu ver a proposta?" };
    expect(conferirPedidoDeCadencia({ nome: "Pós-proposta", passos: [passo] }).ok).toBe(true);
    expect(conferirPedidoDeCadencia({ nome: "Vazia", passos: [] }).ok).toBe(false);
    expect(conferirPedidoDeCadencia({ nome: "Longa", passos: Array(11).fill(passo) }).ok).toBe(false);
    expect(
      conferirPedidoDeCadencia({ nome: "Espera", passos: [{ ...passo, esperaEmMinutos: 61 * 1440 }] }).ok,
    ).toBe(false);
  });

  it("espera em minutos: o primeiro passo pode sair na hora; os seguintes, pelo menos 15 minutos depois", () => {
    const passo = (esperaEmMinutos: number) => ({ esperaEmMinutos, modo: "texto", texto: "Oi!" });
    expect(conferirPedidoDeCadencia({ nome: "Rápida", passos: [passo(0), passo(15), passo(90)] }).ok).toBe(
      true,
    );
    const curta = conferirPedidoDeCadencia({ nome: "Curta", passos: [passo(0), passo(10)] });
    expect(curta.ok).toBe(false);
    expect(!curta.ok && curta.problemas[0]?.mensagem).toContain("15 minutos");
    expect(partesDaEspera(2 * 1440 + 3 * 60 + 15)).toEqual({ dias: 2, horas: 3, minutos: 15 });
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
