import { describe, expect, it } from "vitest";
import { fimDoSilencio, pediuParaSair } from "./cadencias.ts";

describe("cadências: as regras sem banco", () => {
  it("reconhece quem pede para sair (a mensagem inteira ou a frase clara)", () => {
    for (const t of [
      "SAIR",
      "Parar",
      " stop ",
      "Não quero mais receber mensagens",
      "por favor parem de me mandar isso",
    ])
      expect(pediuParaSair(t), t).toBe(true);
    for (const t of [
      "Vou sair agora, falo depois",
      "Pode parar de mandar o boleto antigo e mandar o novo?",
      "oi",
    ])
      expect(pediuParaSair(t), t).toBe(false);
  });

  it("o silêncio no fuso da empresa, passando ou não da meia-noite", () => {
    const regras = { silencioInicio: "21:00", silencioFim: "08:00", limitePorSemana: 3 };
    const fuso = "America/Sao_Paulo";
    // 12h: fora do silêncio.
    expect(fimDoSilencio(regras, fuso, new Date("2030-01-10T15:00:00Z"))).toBeNull();
    // 23h30: até as 8h do dia seguinte.
    expect(fimDoSilencio(regras, fuso, new Date("2030-01-11T02:30:00Z"))?.toISOString()).toBe(
      "2030-01-11T11:00:00.000Z",
    );
    // 2h: até as 8h do mesmo dia; às 8h em ponto, já não.
    expect(fimDoSilencio(regras, fuso, new Date("2030-01-11T05:00:00Z"))?.toISOString()).toBe(
      "2030-01-11T11:00:00.000Z",
    );
    expect(fimDoSilencio(regras, fuso, new Date("2030-01-11T11:00:00Z"))).toBeNull();
    // Silêncio no mesmo dia (12h às 14h) e silêncio desligado (início igual ao fim).
    const almoco = { ...regras, silencioInicio: "12:00", silencioFim: "14:00" };
    expect(fimDoSilencio(almoco, fuso, new Date("2030-01-10T16:00:00Z"))?.toISOString()).toBe(
      "2030-01-10T17:00:00.000Z",
    );
    expect(
      fimDoSilencio({ ...regras, silencioFim: "21:00" }, fuso, new Date("2030-01-11T02:30:00Z")),
    ).toBeNull();
  });
});
