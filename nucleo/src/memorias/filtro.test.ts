import { describe, expect, it } from "vitest";
import { cartaoValido, cpfValido, falaDeDinheiroOuPromessa, filtrarSensiveis } from "./filtro.ts";

describe("filtro das memórias", () => {
  it("mascara o CPF válido e deixa o número parecido que não é CPF", () => {
    expect(cpfValido("529.982.247-25")).toBe(true);
    expect(cpfValido("111.111.111-11")).toBe(false);
    const f = filtrarSensiveis("O CPF do João é 529.982.247-25 e o pedido é 123.456.789-00");
    expect(f.texto).toBe("O CPF do João é [CPF removido] e o pedido é 123.456.789-00");
    expect(f.removidos).toEqual(["cpf"]);
    expect(filtrarSensiveis("cpf 52998224725").texto).toBe("cpf [CPF removido]");
  });

  it("mascara o cartão que passa no Luhn e deixa um telefone", () => {
    expect(cartaoValido("4111 1111 1111 1111")).toBe(true);
    const f = filtrarSensiveis("Pagou com 4111 1111 1111 1111; telefone 11 98765-4321");
    expect(f.texto).toBe("Pagou com [cartão removido]; telefone 11 98765-4321");
    expect(f.removidos).toEqual(["cartao"]);
  });

  it("mascara senhas e chaves e guarda só o tipo", () => {
    const f = filtrarSensiveis("A senha do painel é Abc@123 e a chave sk-ant-api03-abcdefghijklmnop");
    expect(f.texto).toBe("A senha do painel é [senha removida] e a chave [chave removida]");
    expect(f.removidos.sort()).toEqual(["chave", "senha"]);
    expect(filtrarSensiveis("token: ghp_abcdefghijklmnopqrstuvwxyz123456").texto).toBe(
      "token: [chave removida]",
    );
  });

  it("deixa a memória sem nada sensível como está", () => {
    const f = filtrarSensiveis("O Sandro prefere relatórios em tópicos");
    expect(f).toEqual({ texto: "O Sandro prefere relatórios em tópicos", removidos: [] });
  });

  it("reconhece dinheiro ou promessa por palavras", () => {
    expect(falaDeDinheiroOuPromessa("Damos 10% de desconto na implantação")).toBe(true);
    expect(falaDeDinheiroOuPromessa("O preço do site é R$ 5 mil")).toBe(true);
    expect(falaDeDinheiroOuPromessa("Prazo de entrega de 15 dias")).toBe(true);
    expect(falaDeDinheiroOuPromessa("Garantia de 90 dias")).toBe(true);
    expect(falaDeDinheiroOuPromessa("A primeira consultoria é grátis")).toBe(true);
    expect(falaDeDinheiroOuPromessa("O Sandro prefere relatórios em tópicos")).toBe(false);
    expect(falaDeDinheiroOuPromessa("Cumprimente o cliente pelo nome")).toBe(false);
  });
});
