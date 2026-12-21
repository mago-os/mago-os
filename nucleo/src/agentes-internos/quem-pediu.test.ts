import { describe, expect, it } from "vitest";
import { quemPediuEntra, textoDeQuemPediu } from "./quem-pediu.ts";

describe("quem está falando com o agente", () => {
  it("diz o nome e o perfil, e que eu, meu e minhas são da pessoa", () => {
    const texto = textoDeQuemPediu({ nome: "  Pedro   Silva ", perfil: "funcionario", area: null });
    expect(texto).toContain("# Quem está falando com você");
    expect(texto).toContain("Pedro Silva, funcionário nesta empresa.");
    expect(texto).toContain("não pergunte o nome dela");
    expect(texto).toContain("Este dado vem do login.");
  });

  it("o gestor leva a área dele", () => {
    expect(textoDeQuemPediu({ nome: "Ana", perfil: "gestor_area", area: "pos_venda" })).toContain(
      "Ana, gestor de área (pos venda) nesta empresa.",
    );
    expect(textoDeQuemPediu({ nome: "Rui", perfil: "administrador", area: null })).toContain(
      "Rui, administrador nesta empresa.",
    );
  });

  it("não entra no atendimento nem no teste de um agente de atendimento", () => {
    expect(quemPediuEntra("conversa", "coordenador")).toBe(true);
    expect(quemPediuEntra("tarefa", "especialista")).toBe(true);
    expect(quemPediuEntra("delegacao", "especialista")).toBe(true);
    expect(quemPediuEntra("teste", "coordenador")).toBe(true);
    expect(quemPediuEntra("atendimento", "atendimento")).toBe(false);
    expect(quemPediuEntra("teste", "atendimento")).toBe(false);
  });
});
