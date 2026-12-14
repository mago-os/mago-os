import { describe, expect, it } from "vitest";
import { preencherRespostaPronta } from "./respostas-prontas.ts";

describe("respostas prontas", () => {
  it("troca os campos conhecidos e deixa os outros", () => {
    expect(
      preencherRespostaPronta("Olá, {primeiro_nome}! O chamado #{numero} está resolvido. {outro}", {
        primeiro_nome: "Clara",
        numero: "12",
      }),
    ).toBe("Olá, Clara! O chamado #12 está resolvido. {outro}");
  });
  it("campo sem valor fica como está", () => {
    expect(preencherRespostaPronta("{empresa}", {})).toBe("{empresa}");
  });
});
