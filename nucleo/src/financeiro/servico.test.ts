import type { CategoriaFinanceira } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import { camposQueMudaram, emOrdemDeArvore, paraConta } from "./servico.ts";

const agora = "2026-12-10T12:00:00.000Z";
const cat = (
  id: string,
  nome: string,
  tipo: "receita" | "despesa",
  pai: string | null,
  nivel: number,
  ordem: number,
): CategoriaFinanceira => ({
  id,
  nome,
  tipo,
  codigo: null,
  categoriaPaiId: pai,
  nivel,
  ordem,
  situacao: "ativa",
  criadoEm: agora,
  atualizadoEm: agora,
});

describe("serviço do financeiro", () => {
  it("põe o plano em ordem de árvore: receitas antes, cada filha logo depois da mãe, pela ordem", () => {
    const lista = [
      cat("d2", "Pessoal", "despesa", null, 1, 2),
      cat("d21", "Salários", "despesa", "d2", 2, 1),
      cat("d1", "Impostos", "despesa", null, 1, 1),
      cat("r1", "Vendas", "receita", null, 1, 1),
      cat("d211", "13º", "despesa", "d21", 3, 1),
      cat("d22", "Benefícios", "despesa", "d2", 2, 0),
    ];
    expect(emOrdemDeArvore(lista).map((c) => c.id)).toEqual(["r1", "d1", "d2", "d22", "d21", "d211"]);
  });

  it("a conta só leva os dados sensíveis para quem pode vê-los", () => {
    const linha = {
      id: "c1",
      nome: "Banco",
      tipo: "conta_corrente",
      banco: null,
      codigo_do_banco: null,
      agencia: "1234",
      numero: "999",
      moeda: "BRL",
      saldo_inicial_centavos: "150000",
      saldo_inicial_em: "2026-12-01",
      padrao_para_receber: false,
      situacao: "ativa",
      criado_em: new Date(agora),
      atualizado_em: new Date(agora),
    };
    const sem = paraConta(linha as never, false);
    expect(sem.sensiveis).toBe(false);
    expect(JSON.stringify(sem)).not.toMatch(/1234|999|150000/);
    const com = paraConta(linha as never, true);
    expect(com).toMatchObject({
      sensiveis: true,
      agencia: "1234",
      numero: "999",
      saldoInicialCentavos: 150000,
    });
  });

  it("lista só os campos que mudaram", () => {
    expect(camposQueMudaram({ a: 1, b: "x", c: null }, { a: 1, b: "y", c: 2 })).toEqual(["b", "c"]);
  });
});
