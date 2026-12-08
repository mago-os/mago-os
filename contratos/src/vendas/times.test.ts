import { describe, expect, it } from "vitest";
import { conferir } from "../comum.ts";
import { conferirPedidoDeTimeDeVendas, PedidoDeDuplicarAgente, PedidoDeDuplicarSkill } from "./times.ts";

const A = "01a25770-0000-7000-8000-000000000001";
const B = "01a25770-0000-7000-8000-000000000002";
const especialista = (agenteId: string) => ({
  agenteId,
  assuntos: ["desconto"],
  etapas: [],
  descontoMaximoPorcento: 10,
  valorMinimoCentavos: null,
});

describe("time de vendas do funil", () => {
  it("aceita o geral com especialistas e o time vazio (volta ao padrão)", () => {
    expect(conferirPedidoDeTimeDeVendas({ agenteGeralId: A, especialistas: [especialista(B)] }).ok).toBe(
      true,
    );
    expect(conferirPedidoDeTimeDeVendas({ agenteGeralId: null, especialistas: [] }).ok).toBe(true);
  });
  it("recusa agente repetido, o geral como especialista e especialista sem geral", () => {
    expect(
      conferirPedidoDeTimeDeVendas({ agenteGeralId: A, especialistas: [especialista(B), especialista(B)] })
        .ok,
    ).toBe(false);
    expect(conferirPedidoDeTimeDeVendas({ agenteGeralId: A, especialistas: [especialista(A)] }).ok).toBe(
      false,
    );
    expect(conferirPedidoDeTimeDeVendas({ agenteGeralId: null, especialistas: [especialista(B)] }).ok).toBe(
      false,
    );
  });
});

describe("agentes personalizáveis", () => {
  it("duplicar o agente pede o nome; duplicar a skill pede nomes no formato das skills", () => {
    expect(conferir(PedidoDeDuplicarAgente, { nome: "SDR Tráfego" }).ok).toBe(true);
    expect(conferir(PedidoDeDuplicarAgente, {}).ok).toBe(false);
    expect(
      conferir(PedidoDeDuplicarSkill, { skillDaPlataforma: "qualificar-lead", nome: "qualificar-clinicas" })
        .ok,
    ).toBe(true);
    expect(
      conferir(PedidoDeDuplicarSkill, { skillDaPlataforma: "qualificar-lead", nome: "Qualificar Clínicas" })
        .ok,
    ).toBe(false);
  });
});
