import { describe, expect, it } from "vitest";
import { interpretarFicha, semNumerosDeFato } from "./ficha.ts";

describe("números internos dos fatos", () => {
  it("saem do texto que a equipe lê", () => {
    expect(
      semNumerosDeFato(
        "Os nomes do filho divergem: Pedro Henrique em F5 e João em F14, ambos corrigidos pela equipe. F15 não diz de qual filho fala.",
      ),
    ).toBe(
      "Os nomes do filho divergem: Pedro Henrique e João, ambos corrigidos pela equipe. não diz de qual filho fala.",
    );
    expect(semNumerosDeFato("O desconto não bate (F2, F3).")).toBe("O desconto não bate.");
    expect(semNumerosDeFato("Sem número nenhum, R$ 198,80.")).toBe("Sem número nenhum, R$ 198,80.");
  });

  it("a resposta do modelo guarda o fato apontado e o texto limpo", () => {
    const r = interpretarFicha(
      {
        cartao: "Cliente do curso.",
        ficha: "- Quer o NetXpert.",
        atencao: [{ texto: "Pedro Henrique em F1 e João em F2 divergem.", fatos: ["F2", "F1"] }],
      },
      [{ id: "a" }, { id: "b" }],
    );
    expect(r?.atencao).toEqual([{ texto: "Pedro Henrique e João divergem.", fatoId: "b" }]);
  });
});
