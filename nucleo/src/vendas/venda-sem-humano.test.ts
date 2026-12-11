import { describe, expect, it } from "vitest";
import { maiorDescontoPermitido, textoDoResumo } from "./venda-sem-humano.ts";

const itens = [{ precoCentavos: 500000, quantidade: 1 }];

describe("venda sem humano", () => {
  it("o maior desconto respeita o desconto máximo e o valor mínimo do agente", () => {
    expect(maiorDescontoPermitido(itens, { descontoMaximoPorcento: null, valorMinimoCentavos: null })).toBe(
      0,
    );
    expect(maiorDescontoPermitido(itens, { descontoMaximoPorcento: 10, valorMinimoCentavos: null })).toBe(10);
    // R$ 5.000,00 com piso de R$ 4.600,00: no máximo 8%.
    expect(maiorDescontoPermitido(itens, { descontoMaximoPorcento: 10, valorMinimoCentavos: 460000 })).toBe(
      8,
    );
    // Já no piso (ou abaixo): nenhum desconto.
    expect(maiorDescontoPermitido(itens, { descontoMaximoPorcento: 10, valorMinimoCentavos: 500000 })).toBe(
      0,
    );
    // Piso que não dá um % redondo: arredonda para baixo e nunca fica abaixo do piso.
    const d = maiorDescontoPermitido([{ precoCentavos: 33333, quantidade: 3 }], {
      descontoMaximoPorcento: 50,
      valorMinimoCentavos: 77777,
    });
    expect(Math.round(99999 * (1 - d / 100))).toBeGreaterThanOrEqual(77777);
    expect(d).toBeGreaterThan(22);
  });

  it("o texto do resumo diz o dia e os números, no singular e no plural", () => {
    expect(
      textoDoResumo("WhatsApp vendas", {
        canalId: "x",
        dia: "2026-12-09",
        ganhos: 1,
        valorGanhoCentavos: 250000,
        perdidos: 2,
        propostasEnviadas: 3,
        descontosDados: 0,
        cobrancasGeradas: 1,
        cobrancasPagas: 0,
      }),
    ).toBe(
      "Venda sem humano no canal WhatsApp vendas, 09/12/2026: 1 negócio ganho (R$ 2.500,00), 2 perdidos, 3 propostas enviadas, 0 descontos dados, 1 cobrança gerada, 0 cobranças pagas.",
    );
  });
});
