import { describe, expect, it } from "vitest";
import { idiomaDoTexto, prepararFala, segundosFalados } from "./fala.ts";

describe("a resposta em áudio (M12-14)", () => {
  it("resposta simples vira só áudio", () => {
    expect(prepararFala("Oi, Clara! Recebi seu pedido e já estou cuidando dele.", "pt")).toEqual({
      falado: "Oi, Clara! Recebi seu pedido e já estou cuidando dele.",
      textoDepois: null,
    });
  });

  it("link, valor, número longo, lista e código vão por escrito logo depois", () => {
    const casos = [
      "Segue o link para pagar: https://pague.invalid/abc",
      "O total fica em R$ 1.250,00 por mês.",
      "Seu protocolo é 2026-4815.",
      "Mande para financeiro@empresa.invalid que eu confiro.",
      "Ligue no (11) 98888-7777 depois das dez.",
      "Os passos são:\n- abrir o app\n- clicar em entrar",
      "Rode isto:\n```\nnpm install\n```",
    ];
    for (const texto of casos) {
      const r = prepararFala(texto, "pt");
      expect(r?.textoDepois, texto).toBe(texto);
      expect(r?.falado, texto).toMatch(/Mandei os detalhes por escrito\.$/);
    }
    const r = prepararFala("Segue o link para pagar: https://pague.invalid/abc", "pt");
    expect(r?.falado).not.toContain("https");
    expect(prepararFala("Here is the link: https://x.invalid", "en")?.falado).toMatch(
      /I sent the details in writing\.$/,
    );
  });

  it("número curto não vira detalhe", () => {
    expect(prepararFala("Chego em 2 dias, às 10 horas.", "pt")?.textoDepois).toBeNull();
  });

  it("resposta longa demais vai só por escrito", () => {
    expect(prepararFala("palavra ".repeat(200), "pt")).toBeNull();
    expect(prepararFala("   ", "pt")).toBeNull();
  });

  it("o idioma sai pelas palavras comuns; na dúvida, nulo", () => {
    expect(idiomaDoTexto("Oi, tudo bem? Eu quero saber o preço do site")).toBe("pt");
    expect(idiomaDoTexto("Hi, I would like to know the price of the website")).toBe("en");
    expect(idiomaDoTexto("Ok")).toBeNull();
    expect(idiomaDoTexto("")).toBeNull();
  });

  it("os segundos falados acompanham a velocidade", () => {
    expect(segundosFalados("a".repeat(140))).toBe(10);
    expect(segundosFalados("a".repeat(140), 2)).toBe(5);
    expect(segundosFalados("")).toBe(1);
  });
});
