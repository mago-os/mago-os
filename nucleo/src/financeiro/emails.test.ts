import { describe, expect, it } from "vitest";
import { remetenteDaEmpresa } from "../acesso/carteiro.ts";
import { montarEmailDaEmpresa } from "./emails.ts";

describe("e-mail da empresa ao cliente (M10-13)", () => {
  it("o remetente leva o nome da empresa sem o que quebra o cabeçalho", () => {
    expect(remetenteDaEmpresa("4xpert")).toBe('"4xpert via Mago OS" <cobranca@osmago.com>');
    expect(remetenteDaEmpresa('Ação "A" <x@y>,\r\nBcc: z')).toBe(
      '"Ação A x@y Bcc: z via Mago OS" <cobranca@osmago.com>',
    );
    expect(remetenteDaEmpresa("  ")).toBe('"Empresa via Mago OS" <cobranca@osmago.com>');
  });

  it("monta o html escapado e o texto, com as parcelas e os links, sem o travessão", () => {
    const { html, text } = montarEmailDaEmpresa({
      empresa: "Loja <b>",
      temLogo: true,
      contato: "Clara",
      titulo: "Venda confirmada",
      paragrafos: ["Olá, Clara!"],
      itens: [{ nome: "Site", quantidade: 1, valorCentavos: 300_000 }],
      totalCentavos: 300_000,
      moeda: "BRL",
      parcelas: [
        {
          descricao: "Parcela 1/2",
          vencimento: "2027-01-10",
          valorCentavos: 150_000,
          link: "https://pagar.invalid/1",
        },
        { descricao: "Parcela 2/2", vencimento: "2027-02-10", valorCentavos: 150_000, link: null },
      ],
      linkDaProposta: "https://app.invalid/p/abc",
      rodape: "Rodapé.",
    });
    expect(html).toContain("Loja &lt;b&gt;");
    expect(html).toContain('src="cid:logo-da-empresa"');
    expect(html).toContain("https://pagar.invalid/1");
    expect(html).toContain("Vence em 10/01/2027");
    expect(text).toContain("Pagar: https://pagar.invalid/1");
    expect(text).toContain("Parcela 2/2: vence em 10/02/2027, R$ 1.500,00");
    expect(text).toContain("O link de pagamento vem a seguir.");
    expect(text).toContain("Total: R$ 3.000,00");
    expect(`${html}${text}`).not.toContain("—");
  });
});
