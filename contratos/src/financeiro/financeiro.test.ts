import { describe, expect, it } from "vitest";
import {
  CATEGORIAS_DOS_MODELOS,
  conferirPedidoDeCentroDeCusto,
  dinheiroParaMostrar,
  MODELOS_DO_PLANO_DE_CONTAS,
  NOMES_DOS_MODELOS,
} from "./financeiro.ts";

describe("financeiro (contratos)", () => {
  it("cada modelo tem receitas e despesas, sem nome repetido no mesmo tipo e nos limites do banco", () => {
    for (const m of MODELOS_DO_PLANO_DE_CONTAS) {
      expect(NOMES_DOS_MODELOS[m]).toBeTruthy();
      for (const tipo of ["receita", "despesa"] as const) {
        const lista = CATEGORIAS_DOS_MODELOS[m][tipo];
        expect(lista.length).toBeGreaterThan(0);
        const nomes = lista.flatMap((c) => [c.nome, ...(c.filhas ?? [])]).map((n) => n.toLowerCase());
        expect(new Set(nomes).size, `${m}/${tipo}`).toBe(nomes.length);
        expect(nomes.every((n) => n.length >= 1 && n.length <= 120)).toBe(true);
      }
    }
  });

  it("o centro de custo liga a um projeto ou a um contato, não aos dois", () => {
    const id = "01900000-0000-7000-8000-000000000001";
    expect(conferirPedidoDeCentroDeCusto({ nome: "X", projetoId: id }).ok).toBe(true);
    expect(conferirPedidoDeCentroDeCusto({ nome: "X", projetoId: id, contatoId: id }).ok).toBe(false);
    expect(conferirPedidoDeCentroDeCusto({ nome: " " }).ok).toBe(false);
  });

  it("mostra o dinheiro na moeda certa", () => {
    expect(dinheiroParaMostrar(150000, "BRL")).toBe("R$ 1.500,00");
    expect(dinheiroParaMostrar(-2550, "BRL")).toBe("-R$ 25,50");
    expect(dinheiroParaMostrar(100, "USD")).toContain("1,00");
  });
});
