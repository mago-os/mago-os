import { describe, expect, it } from "vitest";
import { type MovimentoDoFluxo, montarFluxo } from "./fluxo.ts";

const m = (dia: string, tipo: MovimentoDoFluxo["tipo"], centavos: number, moeda: "BRL" | "USD" = "BRL") => ({
  moeda,
  dia,
  tipo,
  centavos,
});

describe("montarFluxo", () => {
  it("o que vem antes do período forma o saldo inicial, e cada período fecha com o saldo do fim", () => {
    const [brl] = montarFluxo({
      de: "2026-12-01",
      ate: "2026-12-03",
      agrupar: "dia",
      comSaldo: true,
      movimentos: [
        m("2026-11-01", "abertura", 10_000),
        m("2026-11-20", "saida_realizada", 2_000),
        m("2026-12-01", "entrada_realizada", 5_000),
        m("2026-12-02", "saida_prevista", 20_000),
        m("2026-12-03", "entrada_prevista", 8_000),
      ],
    });
    expect(brl?.saldoInicialCentavos).toBe(8_000);
    expect(brl?.periodos.map((p) => p.saldoFinalCentavos)).toEqual([13_000, -7_000, 1_000]);
    expect(brl?.periodos.map((p) => p.negativo)).toEqual([false, true, false]);
    expect(brl?.primeiroNegativo).toBe("2026-12-02");
  });

  it("separa as moedas sem converter e põe o real primeiro", () => {
    const moedas = montarFluxo({
      de: "2026-12-01",
      ate: "2026-12-31",
      agrupar: "mes",
      comSaldo: true,
      movimentos: [
        m("2026-12-05", "entrada_realizada", 100, "USD"),
        m("2026-12-05", "entrada_realizada", 300),
      ],
      moedas: ["USD"],
    });
    expect(moedas.map((x) => [x.moeda, x.periodos[0]?.saldoFinalCentavos])).toEqual([
      ["BRL", 300],
      ["USD", 100],
    ]);
  });

  it("transferência muda o saldo sem virar entrada nem saída, e no consolidado se anula", () => {
    const [brl] = montarFluxo({
      de: "2026-12-01",
      ate: "2026-12-07",
      agrupar: "semana",
      comSaldo: true,
      movimentos: [m("2026-12-02", "transferencia", -500), m("2026-12-02", "transferencia", 500)],
    });
    const p = brl?.periodos[0];
    expect(p?.transferenciasCentavos).toBe(0);
    expect(p?.entradasRealizadasCentavos).toBe(0);
    expect(p?.saidasRealizadasCentavos).toBe(0);
    expect(p?.saldoFinalCentavos).toBe(0);
  });

  it("sem saldo (centro de custo), acumula o resultado a partir de zero e nunca marca negativo", () => {
    const [brl] = montarFluxo({
      de: "2026-12-01",
      ate: "2026-12-02",
      agrupar: "dia",
      comSaldo: false,
      movimentos: [m("2026-11-30", "entrada_realizada", 999), m("2026-12-01", "saida_realizada", 300)],
    });
    expect(brl?.saldoInicialCentavos).toBe(0);
    expect(brl?.periodos.map((p) => p.saldoFinalCentavos)).toEqual([-300, -300]);
    expect(brl?.periodos.some((p) => p.negativo)).toBe(false);
  });
});
