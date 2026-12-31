/** O fuso estimado pelo telefone do contato (M13-04, decisão 0155, pergunta A). */
import { describe, expect, it } from "vitest";
import { fusoPeloTelefone } from "./fuso-do-contato.ts";

describe("fuso pelo telefone", () => {
  it("Brasil: pelo DDD", () => {
    expect(fusoPeloTelefone("+5511999990000")).toBe("America/Sao_Paulo");
    expect(fusoPeloTelefone("+5592999990000")).toBe("America/Manaus");
    expect(fusoPeloTelefone("+5568999990000")).toBe("America/Rio_Branco");
    expect(fusoPeloTelefone("+556533330000")).toBe("America/Cuiaba");
    expect(fusoPeloTelefone("(67) 99999-0000")).toBe("America/Campo_Grande");
  });

  it("outros países: pelo DDI", () => {
    expect(fusoPeloTelefone("+351912345678")).toBe("Europe/Lisbon");
    expect(fusoPeloTelefone("+14155550100")).toBe("America/New_York");
    expect(fusoPeloTelefone("+447700900123")).toBe("Europe/London");
  });

  it("sem telefone ou DDI desconhecido: nulo (vale o da empresa)", () => {
    expect(fusoPeloTelefone(null)).toBeNull();
    expect(fusoPeloTelefone("+999123456")).toBeNull();
  });
});
