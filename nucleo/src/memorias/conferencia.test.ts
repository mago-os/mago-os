import { describe, expect, it } from "vitest";
import { conferirResposta, destinoDaConferencia } from "./conferencia.ts";

describe("conferência das memórias", () => {
  it("o que o modelo não devolve certo conta como não", () => {
    expect(conferirResposta({ saude: "sim", manipulacao: 1, motivo: 3 })).toEqual({
      saude: false,
      manipulacao: false,
      contradiz: false,
      motivo: "",
    });
    expect(conferirResposta(null).contradiz).toBe(false);
  });

  it("saúde recusa; manipulação de cliente recusa; contradição da equipe vai para aprovação", () => {
    const nao = { saude: false, manipulacao: false, contradiz: false, motivo: "" };
    expect(destinoDaConferencia({ ...nao, saude: true }, false).situacao).toBe("recusada");
    expect(destinoDaConferencia({ ...nao, manipulacao: true }, true).situacao).toBe("recusada");
    expect(destinoDaConferencia({ ...nao, contradiz: true }, true).situacao).toBe("recusada");
    expect(destinoDaConferencia({ ...nao, contradiz: true }, false).situacao).toBe("aprovar");
    expect(destinoDaConferencia(nao, true).situacao).toBe("ativa");
  });
});
