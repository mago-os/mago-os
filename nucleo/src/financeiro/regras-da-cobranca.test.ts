import { REGRAS_DA_COBRANCA_PADRAO } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import {
  canaisEmOrdem,
  diaDaSemanaNoFuso,
  reguaPodeMandar,
  segundosAteOFimDoSilencio,
} from "./regras-da-cobranca.ts";

const SP = "America/Sao_Paulo";

describe("regras da cobrança", () => {
  it("os canais saem na ordem do contrato, sem repetir e só os conhecidos", () => {
    expect(canaisEmOrdem(["email", "whatsapp", "email", "sms"])).toEqual(["whatsapp", "email"]);
    expect(canaisEmOrdem([])).toEqual([]);
  });

  it("o dia da semana é o do fuso da empresa", () => {
    // Domingo, 13/12/2026, 01:00 em UTC ainda é sábado em São Paulo (22h).
    const agora = new Date("2026-12-13T01:00:00Z");
    expect(diaDaSemanaNoFuso(agora, "UTC")).toBe(0);
    expect(diaDaSemanaNoFuso(agora, SP)).toBe(6);
  });

  it("nos valores iniciais, a régua não manda no domingo nem no silêncio das 20h às 8h", () => {
    const r = REGRAS_DA_COBRANCA_PADRAO;
    expect(reguaPodeMandar(r, SP, new Date("2026-12-14T13:00:00Z"))).toBe(true); // segunda, 10h
    expect(reguaPodeMandar(r, SP, new Date("2026-12-13T13:00:00Z"))).toBe(false); // domingo, 10h
    expect(reguaPodeMandar(r, SP, new Date("2026-12-14T23:30:00Z"))).toBe(false); // segunda, 20h30
    expect(reguaPodeMandar(r, SP, new Date("2026-12-14T10:30:00Z"))).toBe(false); // segunda, 7h30
  });

  it("a mensagem da fatura espera até o fim do silêncio", () => {
    const r = REGRAS_DA_COBRANCA_PADRAO;
    // Segunda, 23h em São Paulo: espera até as 8h de terça (9 horas).
    expect(segundosAteOFimDoSilencio(r, SP, new Date("2026-12-15T02:00:00Z"))).toBe(9 * 3600);
    // Terça, 6h30: espera 1h30.
    expect(segundosAteOFimDoSilencio(r, SP, new Date("2026-12-15T09:30:00Z"))).toBe(90 * 60);
    // Fora do silêncio, sai na hora.
    expect(segundosAteOFimDoSilencio(r, SP, new Date("2026-12-15T15:00:00Z"))).toBe(0);
    // Sem silêncio (início igual ao fim).
    expect(
      segundosAteOFimDoSilencio(
        { ...r, silencioInicio: "00:00", silencioFim: "00:00" },
        SP,
        new Date("2026-12-15T02:00:00Z"),
      ),
    ).toBe(0);
  });
});
