import { describe, expect, it } from "vitest";
import { leImagens, tipoDeImagemParaOModelo } from "./contas-de-ia.ts";

describe("modelos que leem imagens (M12-10)", () => {
  it("reconhece pelo começo do nome, sem o prefixo do provedor", () => {
    expect(leImagens("claude-sonnet-5-5")).toBe(true);
    expect(leImagens("openai/gpt-5-mini")).toBe(true);
    expect(leImagens("gpt-4o-mini")).toBe(true);
    expect(leImagens("o4-mini")).toBe(true);
    expect(leImagens("deepseek-chat")).toBe(false);
    expect(leImagens("llama-3.3-70b")).toBe(false);
  });
  it("a marca do administrador vale sobre o nome", () => {
    expect(leImagens("deepseek-chat", true)).toBe(true);
    expect(leImagens("claude-haiku-5-5", false)).toBe(false);
  });
  it("só os tipos de imagem que os modelos aceitam", () => {
    expect(tipoDeImagemParaOModelo("image/JPEG")).toBe("image/jpeg");
    expect(tipoDeImagemParaOModelo("image/webp; charset=x")).toBe("image/webp");
    expect(tipoDeImagemParaOModelo("image/heic")).toBeNull();
    expect(tipoDeImagemParaOModelo("application/pdf")).toBeNull();
  });
});
