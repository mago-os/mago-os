import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CORES_DAS_PESSOAS,
  corDaPessoa,
  dasPessoasDaConversa,
  nomeNaConversa,
  primeiroNome,
} from "./pessoas-na-conversa";

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, "0")}`;

/** Contraste WCAG entre duas cores #rrggbb. */
function contraste(a: string, b: string): number {
  const luz = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

describe("pessoas na conversa", () => {
  it("mostra o primeiro nome, com (você) para a própria pessoa", () => {
    const nomes = { [id(1)]: "Sandro Nolasco", [id(2)]: "Gil  da Silva" };
    expect(primeiroNome("  Ana Maria Lima ")).toBe("Ana");
    expect(nomeNaConversa(id(1), id(1), nomes)).toBe("Sandro (você)");
    expect(nomeNaConversa(id(2), id(1), nomes)).toBe("Gil");
    expect(nomeNaConversa(id(9), id(1), nomes)).toBe("Alguém da equipe");
    expect(nomeNaConversa(id(9), id(9), nomes)).toBe("Você");
  });

  it("as 8 primeiras pessoas da empresa nunca repetem cor, e a cor de ninguém muda quando alguém entra", () => {
    // A posição vem com a conversa: a ordem de entrada na empresa, calculada no servidor sobre todas as pessoas.
    const pessoas = Array.from({ length: 8 }, (_, i) => ({
      id: id(100 - i),
      primeiroNome: `P${i}`,
      posicao: i,
    }));
    const { posicoes, nomes } = dasPessoasDaConversa(pessoas);
    expect(nomes[id(100)]).toBe("P0");
    const cores = pessoas.map((p) => corDaPessoa(p.id, posicoes).texto);
    expect(new Set(cores).size).toBe(8);
    const comMaisUma = dasPessoasDaConversa([...pessoas, { id: id(50), primeiroNome: "Nova", posicao: 8 }]);
    expect(pessoas.map((p) => corDaPessoa(p.id, comMaisUma.posicoes).texto)).toEqual(cores);
  });

  it("sem a posição, a cor sai do id e é sempre a mesma", () => {
    expect(corDaPessoa(id(7))).toEqual(corDaPessoa(id(7)));
    expect(CORES_DAS_PESSOAS).toContainEqual(corDaPessoa(id(7)));
  });

  it("cada cor tem contraste AA com o fundo, no tema claro e no escuro", () => {
    const css = readFileSync(new URL("./estilo.css", import.meta.url), "utf8");
    const blocos = css.split(/\n(?=:root|@media|@supports|@theme)/);
    const claro = blocos.find((b) => b.startsWith(":root {")) ?? "";
    const escuro = blocos.find((b) => b.startsWith(':root[data-theme="dark"]')) ?? "";
    const valor = (bloco: string, nome: string) => {
      const achado = new RegExp(`--${nome}:\\s*(#[0-9a-f]{6})`, "i").exec(bloco)?.[1];
      if (!achado) throw new Error(`${nome} não encontrado`);
      return achado;
    };
    for (const [bloco, fundos] of [
      [claro, ["bg", "card"]],
      [escuro, ["bg", "card"]],
    ] as const) {
      for (let i = 1; i <= CORES_DAS_PESSOAS.length; i++) {
        for (const fundo of fundos)
          expect(
            contraste(valor(bloco, `pessoa-${i}`), valor(bloco, fundo)),
            `pessoa-${i} sobre ${fundo}`,
          ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
