import type pg from "pg";
import { describe, expect, it } from "vitest";
import type { RodarClaudeCode } from "./claude-code.ts";
import type { Cofre } from "./cofre.ts";
import { ErroDoModelo, modelosFalsos } from "./conversa.ts";
import { pedirComFerramenta, rodaPeloClaudeCode } from "./pedido-com-ferramenta.ts";

const conta = {
  poolApp: {} as pg.Pool,
  empresaId: "e",
  cofre: {} as Cofre,
  contaId: "c",
  cifrada: Buffer.from("x"),
};
const pedido = {
  modelo: "modelo-bom",
  sistema: "Faça a triagem.",
  texto: "O chamado.",
  ferramenta: { nome: "triar", descricao: "Registra.", entrada: { type: "object" } },
  maximoDeTokens: 100,
};

describe("pedido com uma ferramenta (decisão 0117)", () => {
  it("só o plano da Anthropic vai pelo Claude Code", () => {
    expect(rodaPeloClaudeCode({ provedor: "anthropic", credencial: "assinatura" })).toBe(true);
    expect(rodaPeloClaudeCode({ provedor: "anthropic", credencial: "chave_de_api" })).toBe(false);
    expect(rodaPeloClaudeCode({ provedor: "chatgpt", credencial: "assinatura" })).toBe(false);
  });

  it("pela chave de API (e pelo ChatGPT), a conversa direta", async () => {
    const modelos = modelosFalsos([
      () => ({ chamadas: [{ id: "1", nome: "triar", entrada: { tom: "calmo" } }] }),
    ]);
    const r = await pedirComFerramenta(
      { modelos },
      { provedor: "anthropic", credencial: "chave_de_api", endereco: null, chave: "sk" },
      conta,
      pedido,
    );
    expect(r.entrada).toEqual({ tom: "calmo" });
    expect(modelos.pedidos[0]).toMatchObject({ modelo: "modelo-bom", partes: [{ texto: "O chamado." }] });
  });

  it("pelo plano da Anthropic, o Claude Code com a ferramenta; sem ele, recusa", async () => {
    const modelos = modelosFalsos([]);
    const chamados: string[][] = [];
    const claudeCode: RodarClaudeCode = async (p) => {
      chamados.push(p.ferramentas.map((f) => f.nome));
      await p.executar("triar", { tom: "irritado" });
      // A segunda chamada não troca a primeira.
      await p.executar("triar", { tom: "calmo" });
      return { texto: null, tokens: { entrada: 3, saida: 2, cache: 0 } };
    };
    const acesso = {
      provedor: "anthropic" as const,
      credencial: "assinatura" as const,
      endereco: null,
      chave: "t",
    };
    const r = await pedirComFerramenta({ modelos, claudeCode }, acesso, conta, pedido);
    expect(r).toEqual({ entrada: { tom: "irritado" }, tokens: { entrada: 3, saida: 2, cache: 0 } });
    expect(chamados).toEqual([["triar"]]);
    expect(modelos.pedidos).toHaveLength(0);
    await expect(pedirComFerramenta({ modelos }, acesso, conta, pedido)).rejects.toBeInstanceOf(ErroDoModelo);
  });
});
