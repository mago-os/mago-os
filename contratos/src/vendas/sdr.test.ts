import { describe, expect, it } from "vitest";
import { conferirNotaDoLead, conferirPerfilDeClienteIdeal } from "./sdr.ts";

describe("agente SDR (M9-06)", () => {
  it("a nota vai de 0 a 100, com o motivo", () => {
    expect(conferirNotaDoLead({ valor: 80, motivo: "Clínica em SP, orçamento acima do mínimo" }).ok).toBe(
      true,
    );
    expect(conferirNotaDoLead({ valor: 101, motivo: "x" }).ok).toBe(false);
    expect(conferirNotaDoLead({ valor: 50, motivo: "  " }).ok).toBe(false);
  });
  it("o perfil de cliente ideal tem a duração da reunião de 30, 45 ou 60 minutos", () => {
    const base = {
      texto: "Clínicas e consultórios",
      segmentos: ["clínicas"],
      portes: ["pequena"],
      regioes: ["São Paulo"],
      orcamentoMinimoCentavos: 100000,
      vendedorPadraoId: null,
      duracaoDaReuniao: 30,
    };
    expect(conferirPerfilDeClienteIdeal(base).ok).toBe(true);
    expect(conferirPerfilDeClienteIdeal({ ...base, duracaoDaReuniao: 20 }).ok).toBe(false);
    expect(conferirPerfilDeClienteIdeal({ ...base, portes: ["gigante"] }).ok).toBe(false);
  });
});
