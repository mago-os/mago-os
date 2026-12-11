import { describe, expect, it } from "vitest";
import {
  conferirPedidoDeTransferencia,
  type FluxoDeCaixa,
  fluxoEmCsv,
  periodoPadraoDoFluxo,
  periodosDoFluxo,
  somarDiasAoDia,
} from "./fluxo.ts";

const A = "019a0000-0000-7000-8000-000000000001";
const B = "019a0000-0000-7000-8000-000000000002";

describe("fluxo de caixa: datas", () => {
  it("soma dias atravessando o mês e o ano", () => {
    expect(somarDiasAoDia("2026-12-31", 1)).toBe("2027-01-01");
    expect(somarDiasAoDia("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("o período padrão vai do começo do mês passado ao fim do mês que vem", () => {
    expect(periodoPadraoDoFluxo("2026-12-11")).toEqual({ de: "2026-11-01", ate: "2027-01-31" });
    expect(periodoPadraoDoFluxo("2026-01-31")).toEqual({ de: "2025-12-01", ate: "2026-02-28" });
  });

  it("agrupa por dia, semana (segunda a domingo) e mês, cortando nas pontas", () => {
    expect(periodosDoFluxo("2026-12-10", "2026-12-12", "dia")).toEqual([
      { inicio: "2026-12-10", fim: "2026-12-10" },
      { inicio: "2026-12-11", fim: "2026-12-11" },
      { inicio: "2026-12-12", fim: "2026-12-12" },
    ]);
    // 10/12/2026 é quinta-feira.
    expect(periodosDoFluxo("2026-12-10", "2026-12-22", "semana")).toEqual([
      { inicio: "2026-12-10", fim: "2026-12-13" },
      { inicio: "2026-12-14", fim: "2026-12-20" },
      { inicio: "2026-12-21", fim: "2026-12-22" },
    ]);
    expect(periodosDoFluxo("2026-11-15", "2027-01-10", "mes")).toEqual([
      { inicio: "2026-11-15", fim: "2026-11-30" },
      { inicio: "2026-12-01", fim: "2026-12-31" },
      { inicio: "2027-01-01", fim: "2027-01-10" },
    ]);
    expect(periodosDoFluxo("2026-12-12", "2026-12-11", "dia")).toEqual([]);
  });
});

describe("transferência", () => {
  it("recusa a mesma conta na saída e na entrada", () => {
    const r = conferirPedidoDeTransferencia({
      contaDeSaidaId: A,
      contaDeEntradaId: A,
      valorCentavos: 100,
      feitaEm: "2026-12-11",
    });
    expect(r.ok).toBe(false);
    expect(
      conferirPedidoDeTransferencia({
        contaDeSaidaId: A,
        contaDeEntradaId: B,
        valorCentavos: 100,
        feitaEm: "2026-12-11",
      }).ok,
    ).toBe(true);
  });
});

describe("exportação", () => {
  it("gera o CSV com ponto e vírgula, vírgula nos centavos e valores negativos", () => {
    const fluxo: FluxoDeCaixa = {
      de: "2026-12-01",
      ate: "2026-12-31",
      agrupar: "mes",
      hoje: "2026-12-11",
      comSaldo: true,
      saldos: [],
      consolidado: [],
      moedas: [
        {
          moeda: "BRL",
          saldoInicialCentavos: 1000,
          primeiroNegativo: "2026-12-01",
          periodos: [
            {
              inicio: "2026-12-01",
              fim: "2026-12-31",
              entradasRealizadasCentavos: 150000,
              saidasRealizadasCentavos: 5,
              entradasPrevistasCentavos: 0,
              saidasPrevistasCentavos: 200000,
              transferenciasCentavos: 0,
              saldoFinalCentavos: -48995,
              negativo: true,
            },
          ],
        },
      ],
    };
    const linhas = fluxoEmCsv(fluxo).trim().split("\r\n");
    expect(linhas[0]).toContain("Saldo no fim");
    expect(linhas[1]).toBe("BRL;2026-12-01;2026-12-31;1500,00;0,05;0,00;2000,00;0,00;-489,95");
  });
});
