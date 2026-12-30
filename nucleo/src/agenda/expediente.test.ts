import { describe, expect, it } from "vitest";
import { momentoNoFuso } from "../rotinas/horarios.ts";
import {
  avisoDoHorario,
  type Disponibilidade,
  dentroDoExpediente,
  diaDaSemana,
  expedienteEmTexto,
  horaNoFuso,
  horariosEmQueTodosPodem,
} from "./expediente.ts";

const SP = "America/Sao_Paulo";
const LISBOA = "Europe/Lisbon";
const COMERCIAL = {
  "1": [
    ["09:00", "12:00"],
    ["13:00", "18:00"],
  ],
  "2": [
    ["09:00", "12:00"],
    ["13:00", "18:00"],
  ],
  "3": [
    ["09:00", "12:00"],
    ["13:00", "18:00"],
  ],
  "4": [
    ["09:00", "12:00"],
    ["13:00", "18:00"],
  ],
  "5": [
    ["09:00", "12:00"],
    ["13:00", "18:00"],
  ],
} as Record<string, [string, string][]>;

const pessoa = (x: Partial<Disponibilidade> = {}): Disponibilidade => ({
  pessoaId: "p1",
  nome: "Ana",
  fuso: SP,
  expediente: COMERCIAL,
  segueFeriados: true,
  ausente: new Set(),
  ...x,
});
const em = (dia: string, hora: string, fuso = SP) => momentoNoFuso(dia, hora, fuso);

describe("expediente", () => {
  it("o dia da semana e a hora no fuso", () => {
    expect(diaDaSemana("2027-01-04")).toBe("1");
    expect(diaDaSemana("2027-01-03")).toBe("0");
    expect(horaNoFuso(em("2027-01-04", "09:30"), LISBOA)).toBe("12:30");
  });

  it("cabe no expediente só dentro de um dos intervalos (o almoço fica de fora)", () => {
    expect(dentroDoExpediente(COMERCIAL, SP, em("2027-01-04", "09:00"), em("2027-01-04", "10:00"))).toBe(
      true,
    );
    expect(dentroDoExpediente(COMERCIAL, SP, em("2027-01-04", "11:30"), em("2027-01-04", "12:30"))).toBe(
      false,
    );
    expect(dentroDoExpediente(COMERCIAL, SP, em("2027-01-04", "17:30"), em("2027-01-04", "18:30"))).toBe(
      false,
    );
    expect(dentroDoExpediente(COMERCIAL, SP, em("2027-01-03", "10:00"), em("2027-01-03", "11:00"))).toBe(
      false,
    );
  });

  it("vale no fuso de cada pessoa: 10h em São Paulo é 13h em Lisboa", () => {
    const lisboa = pessoa({ fuso: LISBOA });
    expect(
      avisoDoHorario(lisboa, new Map(), em("2027-01-04", "10:00"), em("2027-01-04", "11:00")),
    ).toBeNull();
    // 9h em São Paulo é o almoço em Lisboa.
    expect(
      avisoDoHorario(lisboa, new Map(), em("2027-01-04", "09:00"), em("2027-01-04", "10:00"))?.motivo,
    ).toBe("fora_do_expediente");
    expect(
      avisoDoHorario(lisboa, new Map(), em("2027-01-04", "15:30"), em("2027-01-04", "16:30"))?.motivo,
    ).toBe("fora_do_expediente");
  });

  it("o texto do expediente do dia", () => {
    expect(expedienteEmTexto(COMERCIAL, "2027-01-04")).toBe("9h às 12h e 13h às 18h");
    expect(expedienteEmTexto(COMERCIAL, "2027-01-03")).toBe("não trabalha nesse dia");
  });

  it("ausência, depois feriado, depois expediente; quem não segue os feriados não ganha o aviso", () => {
    const feriados = new Map([["2027-01-25", "Aniversário de São Paulo"]]);
    const de = em("2027-01-25", "10:00");
    const ate = em("2027-01-25", "11:00");
    expect(avisoDoHorario(pessoa(), feriados, de, ate)).toEqual({
      motivo: "feriado",
      texto: "feriado: Aniversário de São Paulo",
    });
    expect(avisoDoHorario(pessoa({ segueFeriados: false }), feriados, de, ate)).toBeNull();
    expect(avisoDoHorario(pessoa({ ausente: new Set(["2027-01-25"]) }), feriados, de, ate)?.motivo).toBe(
      "ausente",
    );
    // Evento de dia inteiro não olha o expediente, só ausência e feriado.
    expect(
      avisoDoHorario(pessoa(), new Map(), em("2027-01-23", "00:00"), em("2027-01-24", "00:00"), true),
    ).toBeNull();
  });
});

describe("horários em que todos podem", () => {
  const agora = em("2027-01-04", "08:00");
  const base = {
    feriados: new Map<string, string>(),
    ocupados: [],
    fuso: SP,
    de: "2027-01-04",
    ate: "2027-01-10",
    duracaoEmMinutos: 60,
    agora,
  };

  it("até 5, no máximo 2 por dia, a partir de 1 hora depois de agora", () => {
    const r = horariosEmQueTodosPodem({ ...base, pessoas: [pessoa()] });
    expect(r).toHaveLength(5);
    expect(r.map((x) => `${x.dia} ${x.hora}`)).toEqual([
      "2027-01-04 09:00",
      "2027-01-04 10:00",
      "2027-01-05 09:00",
      "2027-01-05 10:00",
      "2027-01-06 09:00",
    ]);
  });

  it("pula o que alguém tem marcado e cruza o fuso de quem está em Lisboa", () => {
    const ocupado = {
      pessoaId: "p2",
      de: em("2027-01-04", "09:00").getTime(),
      ate: em("2027-01-04", "11:00").getTime(),
    };
    const r = horariosEmQueTodosPodem({
      ...base,
      ocupados: [ocupado],
      pessoas: [pessoa(), pessoa({ pessoaId: "p2", fuso: LISBOA })],
    });
    // Lisboa trabalha até 18h de lá (15h em São Paulo), com almoço 13h às 14h de lá (10h às 11h em São Paulo).
    expect(r[0]).toMatchObject({ dia: "2027-01-04", hora: "11:00" });
    expect(r.every((x) => horaNoFuso(x.fim, LISBOA) <= "18:00")).toBe(true);
  });

  it("sem ninguém disponível, nada", () => {
    expect(horariosEmQueTodosPodem({ ...base, pessoas: [pessoa({ expediente: {} })] })).toEqual([]);
  });
});
