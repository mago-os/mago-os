import { HORARIO_PADRAO } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import { type Calendario, minutosUteis, somarMinutosUteis } from "./relogio.ts";

const cal: Calendario = {
  fuso: "America/Sao_Paulo",
  horario: HORARIO_PADRAO,
  feriados: new Set(["2026-12-25"]),
};
// São Paulo não tem horário de verão: 08:00 local = 11:00 UTC.
const sp = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`);

describe("relógio do atendimento", () => {
  it("conta só no horário: segunda 17h + 2h termina terça 9h", () => {
    expect(somarMinutosUteis(sp("2026-12-14", "17:00"), 120, cal)).toEqual(sp("2026-12-15", "09:00"));
  });

  it("antes da abertura começa às 8h e no fim de semana pula para segunda", () => {
    expect(somarMinutosUteis(sp("2026-12-14", "06:00"), 30, cal)).toEqual(sp("2026-12-14", "08:30"));
    expect(somarMinutosUteis(sp("2026-12-19", "10:00"), 60, cal)).toEqual(sp("2026-12-21", "09:00"));
  });

  it("pula o feriado", () => {
    // Quinta 24 às 17h + 2h: sexta 25 é Natal, então segunda 28 às 9h.
    expect(somarMinutosUteis(sp("2026-12-24", "17:00"), 120, cal)).toEqual(sp("2026-12-28", "09:00"));
  });

  it("mede os minutos úteis entre dois momentos", () => {
    expect(minutosUteis(sp("2026-12-14", "17:00"), sp("2026-12-15", "09:00"), cal)).toBe(120);
    expect(minutosUteis(sp("2026-12-19", "09:00"), sp("2026-12-20", "20:00"), cal)).toBe(0);
    expect(minutosUteis(sp("2026-12-15", "09:00"), sp("2026-12-14", "09:00"), cal)).toBe(0);
  });

  it("vários intervalos no dia e o fim às 24:00", () => {
    const c: Calendario = {
      fuso: "America/Sao_Paulo",
      horario: {
        "1": [
          ["08:00", "12:00"],
          ["13:00", "24:00"],
        ],
      },
      feriados: new Set(),
    };
    expect(somarMinutosUteis(sp("2026-12-14", "11:30"), 60, c)).toEqual(sp("2026-12-14", "13:30"));
    expect(minutosUteis(sp("2026-12-14", "00:00"), sp("2026-12-15", "00:00"), c)).toBe(15 * 60);
  });

  it("no fuso com horário de verão, a hora local vale nos dois lados da troca", () => {
    const lisboa: Calendario = { fuso: "Europe/Lisbon", horario: HORARIO_PADRAO, feriados: new Set() };
    // Sexta 27/03/2026 às 17h (UTC+0) + 2h: segunda 30/03 às 9h (já UTC+1).
    expect(somarMinutosUteis(new Date("2026-03-27T17:00:00Z"), 120, lisboa)).toEqual(
      new Date("2026-03-30T08:00:00Z"),
    );
  });
});
