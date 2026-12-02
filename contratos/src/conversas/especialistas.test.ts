import { describe, expect, it } from "vitest";
import { conferirPedidoDeEspecialistas, conferirPedidoDeNovoEspecialista } from "./especialistas.ts";

const A = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const B = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";
const especialista = (agenteId: string) => ({
  agenteId,
  assuntos: ["desconto"],
  etapas: [B],
  descontoMaximoPorcento: 10,
  valorMinimoCentavos: 100000,
});

describe("agentes especialistas do canal", () => {
  it("aceita até cinco, sem o mesmo agente duas vezes", () => {
    expect(conferirPedidoDeEspecialistas({ especialistas: [especialista(A)] }).ok).toBe(true);
    expect(conferirPedidoDeEspecialistas({ especialistas: [especialista(A), especialista(A)] }).ok).toBe(
      false,
    );
    expect(
      conferirPedidoDeEspecialistas({ especialistas: [{ ...especialista(A), descontoMaximoPorcento: 101 }] })
        .ok,
    ).toBe(false);
    expect(
      conferirPedidoDeEspecialistas({
        especialistas: [{ ...especialista(A), descontoMaximoPorcento: null, valorMinimoCentavos: null }],
      }).ok,
    ).toBe(true);
  });

  it("o especialista em branco precisa do nome", () => {
    expect(conferirPedidoDeNovoEspecialista({ modelo: "negociacao" }).ok).toBe(true);
    expect(conferirPedidoDeNovoEspecialista({ modelo: "em_branco" }).ok).toBe(false);
    expect(conferirPedidoDeNovoEspecialista({ modelo: "em_branco", nome: "Suporte técnico" }).ok).toBe(true);
  });
});
