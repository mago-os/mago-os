/**
 * O modelo de verdade (M12-02, decisão 0121). Roda quando ele está na pasta (pnpm vetores:baixar no Mac; no GitHub, a
 * verificação baixa e guarda em cache); sem ele, o teste é pulado com aviso. Os outros testes usam o vetorizador falso.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { conferirPedido } from "./servidor.ts";

const pasta = process.env.MAGO_MODELOS ?? fileURLToPath(new URL("../../../.modelos", import.meta.url));
const temModelo = existsSync(`${pasta}/Xenova/multilingual-e5-small/onnx/model_quantized.onnx`);
if (!temModelo)
  console.warn("Modelo da busca por significado ausente: rode pnpm vetores:baixar para testar.");

const produto = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);

describe("serviço vetores", () => {
  it("confere o pedido", () => {
    expect(conferirPedido({ textos: ["a"], tipo: "trecho" })).toEqual({ textos: ["a"], tipo: "trecho" });
    expect(conferirPedido({ textos: [], tipo: "trecho" })).toMatch(/de 1 a 64/);
    expect(conferirPedido({ textos: ["a"], tipo: "outro" })).toMatch(/tipo/);
    expect(conferirPedido({ textos: [1], tipo: "trecho" })).toMatch(/só texto/);
  });
});

describe.skipIf(!temModelo)("modelo multilingual-e5-small", () => {
  it("acha pelo significado, em português e em inglês", async () => {
    const { carregarModelo, vetorizarComModelo } = await import("./modelo.ts");
    const m = await carregarModelo(pasta);
    const trechos = await vetorizarComModelo(
      m,
      ["O prazo de entrega dos sites é de 30 dias úteis.", "Aceitamos pagamento por Pix e boleto."],
      "trecho",
    );
    const [prazo, pagamento] = trechos as [number[], number[]];
    expect(prazo).toHaveLength(384);
    const perguntas = await vetorizarComModelo(
      m,
      ["quanto tempo demora para ficar pronto?", "posso pagar com cartão?", "how long does delivery take?"],
      "pergunta",
    );
    const [demora, cartao, ingles] = perguntas as [number[], number[], number[]];
    expect(produto(demora, prazo)).toBeGreaterThan(produto(demora, pagamento));
    expect(produto(cartao, pagamento)).toBeGreaterThan(produto(cartao, prazo));
    expect(produto(ingles, prazo)).toBeGreaterThan(produto(ingles, pagamento));
  }, 60_000);
});
