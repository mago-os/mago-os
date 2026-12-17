import { describe, expect, it } from "vitest";
import { acharPeriodo } from "./datas.ts";

// Quinta, 17/12/2026, 15h em São Paulo.
const agora = new Date("2026-12-17T18:00:00Z");
const p = (t: string) => acharPeriodo(t, agora, "America/Sao_Paulo");

describe("busca por data", () => {
  it("mês sem ano: o mais recente que já começou", () => {
    expect(p("o que aconteceu com a Clínica Sorriso em junho?")).toEqual({
      de: "2026-06-01",
      ate: "2026-06-30",
      resto: "o que aconteceu com a Clínica Sorriso?",
    });
    expect(p("em dezembro")?.de).toBe("2026-12-01");
  });
  it("mês com ano, ano, intervalo de meses", () => {
    expect(p("pedidos de março de 2025")).toMatchObject({ de: "2025-03-01", ate: "2025-03-31" });
    expect(p("o que mudou em 2025")).toMatchObject({ de: "2025-01-01", ate: "2025-12-31" });
    expect(p("de março a maio")).toMatchObject({ de: "2026-03-01", ate: "2026-05-31" });
    expect(p("de novembro a fevereiro")).toMatchObject({ de: "2025-11-01", ate: "2026-02-28" });
  });
  it("relativos ao dia de hoje", () => {
    expect(p("hoje")).toMatchObject({ de: "2026-12-17", ate: "2026-12-17" });
    expect(p("ontem")).toMatchObject({ de: "2026-12-16", ate: "2026-12-16" });
    expect(p("semana passada")).toMatchObject({ de: "2026-12-07", ate: "2026-12-13" });
    expect(p("nesta semana")).toMatchObject({ de: "2026-12-14", ate: "2026-12-17" });
    expect(p("mês passado")).toMatchObject({ de: "2026-11-01", ate: "2026-11-30" });
    expect(p("nos últimos 30 dias")).toMatchObject({ de: "2026-11-18", ate: "2026-12-17" });
    expect(p("ano passado")).toMatchObject({ de: "2025-01-01", ate: "2025-12-31" });
  });
  it("datas escritas", () => {
    expect(p("o que o cliente disse em 15/06")).toMatchObject({ de: "2026-06-15", ate: "2026-06-15" });
    expect(p("no dia 20/12")).toMatchObject({ de: "2025-12-20" });
    expect(p("em 31/02")).toBeNull();
  });
  it("sem período, não filtra", () => {
    expect(p("qual o prazo de entrega?")).toBeNull();
    expect(p("o maio é o mês das noivas")).toBeNull();
  });
});
