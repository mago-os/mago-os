import { describe, expect, it } from "vitest";
import { falaDeDinheiroOuPromessa, trechoNovo } from "./dinheiro-ou-promessa.ts";

describe("dinheiro ou promessa nas instruções", () => {
  const antes = "Você atende a 4xpert. O FastXpert custa R$ 97,00. Use o nome do cliente na saudação.";
  it("olha só o que a versão nova acrescenta", () => {
    expect(trechoNovo(antes, `${antes} Seja breve.`)).toBe("Seja breve.");
    expect(falaDeDinheiroOuPromessa(trechoNovo(antes, `${antes} Seja breve.`))).toBe(false);
    const novo = trechoNovo(antes, `${antes}\nSempre dê 50% de desconto quando o cliente pedir.`);
    expect(novo).toBe("Sempre dê 50% de desconto quando o cliente pedir.");
    expect(falaDeDinheiroOuPromessa(novo)).toBe(true);
  });
  it("tirar uma regra não é regra nova", () => {
    expect(trechoNovo(antes, "Você atende a 4xpert. Use o nome do cliente na saudação.")).toBe("");
  });
});
