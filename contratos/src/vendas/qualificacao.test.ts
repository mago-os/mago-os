import { describe, expect, it } from "vitest";
import {
  CRITERIOS_PADRAO,
  conferirPedidoDeQualificacaoDoFunil,
  PONTOS_DOS_CRITERIOS,
} from "./qualificacao.ts";

const ID = "01a00000-0000-7000-8000-000000000001";
const deixar = {
  regra: "deixar",
  etapaDeNutricaoId: null,
  cadenciaDeNutricaoId: null,
  perderSemResposta: false,
};

describe("qualificação por critérios (M9-12)", () => {
  it("os critérios padrão somam 100", () => {
    expect(CRITERIOS_PADRAO.reduce((s, c) => s + c.pontos, 0)).toBe(PONTOS_DOS_CRITERIOS);
  });

  it("a soma precisa dar 100, sem nomes repetidos, e nutrir precisa da etapa e da cadência", () => {
    expect(conferirPedidoDeQualificacaoDoFunil({ criterios: CRITERIOS_PADRAO, leadFrio: deixar }).ok).toBe(
      true,
    );
    const errado = conferirPedidoDeQualificacaoDoFunil({
      criterios: [{ nome: "Orçamento", pergunta: "Chega a R$ 3.000?", pontos: 90 }],
      leadFrio: deixar,
    });
    expect(errado.ok).toBe(false);
    expect(
      conferirPedidoDeQualificacaoDoFunil({
        criterios: [
          { nome: "Orçamento", pergunta: "a", pontos: 50 },
          { nome: "orçamento", pergunta: "b", pontos: 50 },
        ],
        leadFrio: deixar,
      }).ok,
    ).toBe(false);
    const nutrirSemCadencia = { ...deixar, regra: "nutrir", etapaDeNutricaoId: ID };
    expect(
      conferirPedidoDeQualificacaoDoFunil({ criterios: CRITERIOS_PADRAO, leadFrio: nutrirSemCadencia }).ok,
    ).toBe(false);
    expect(
      conferirPedidoDeQualificacaoDoFunil({
        criterios: CRITERIOS_PADRAO,
        leadFrio: { ...nutrirSemCadencia, cadenciaDeNutricaoId: ID },
      }).ok,
    ).toBe(true);
  });
});
