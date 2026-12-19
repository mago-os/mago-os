import { describe, expect, it } from "vitest";
import { CATALOGO_DE_ACOES } from "../agentes/regras.ts";
import { confirmaNaVoz, FERRAMENTAS_QUE_CONFIRMAM_NA_VOZ, respostaDaConfirmacao } from "./conversa-falada.ts";

/** As ações do atendimento (só o agente que atende o cliente usa; não rodam na conversa com o coordenador). */
const SO_DO_ATENDIMENTO = new Set([
  "responder_ao_cliente",
  "enviar_midia_ao_cliente",
  "enviar_proposta_ao_cliente",
]);

describe("conversa falada com o coordenador (M12-15)", () => {
  it("toda ação de dinheiro, de envio para fora ou de apagar espera a confirmação falada", () => {
    const perigosa =
      /^(lancar_|dar_baixa|criar_cobranca|decidir_reembolso|pedir_reembolso|enviar_|mandar_|responder_|esquecer|apagar)/;
    const faltam = CATALOGO_DE_ACOES.filter(
      (a) => a.mudaDados && perigosa.test(a.acao) && !SO_DO_ATENDIMENTO.has(a.acao) && !confirmaNaVoz(a.acao),
    ).map((a) => a.acao);
    expect(faltam).toEqual([]);
  });

  it("a lista só tem ações que existem e que mudam dados", () => {
    for (const f of FERRAMENTAS_QUE_CONFIRMAM_NA_VOZ) {
      const acao = CATALOGO_DE_ACOES.find((a) => a.acao === f);
      expect(acao?.mudaDados, f).toBe(true);
    }
  });

  it("só a resposta curta e clara confirma ou cancela", () => {
    expect(respostaDaConfirmacao("Sim")).toBe("sim");
    expect(respostaDaConfirmacao("pode, sim!")).toBe("sim");
    expect(respostaDaConfirmacao("Confirmo.")).toBe("sim");
    expect(respostaDaConfirmacao("não")).toBe("nao");
    expect(respostaDaConfirmacao("Cancela")).toBe("nao");
    expect(respostaDaConfirmacao("sim, mas manda para a Ana")).toBeNull();
    expect(respostaDaConfirmacao("quanto falta pagar?")).toBeNull();
  });
});
