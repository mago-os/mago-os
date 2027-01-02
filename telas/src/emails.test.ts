import type { MensagemDaConversa } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import { assuntoCom, destinatariosDaResposta, escreverEnderecos, lerEnderecos } from "./emails.ts";

const msg = (
  direcao: "chegou" | "saiu",
  de: string,
  para: string[],
  cc: string[] = [],
): MensagemDaConversa => ({
  id: "00000000-0000-7000-8000-000000000001",
  conversaId: "00000000-0000-7000-8000-000000000002",
  direcao,
  autor: direcao === "chegou" ? "contato" : "pessoa",
  autorPessoaId: null,
  autorAgenteId: null,
  tipo: "texto",
  texto: "oi",
  enviadaEm: "2027-01-02T10:00:00.000Z",
  peloCelular: false,
  entrega: null,
  motivoDaFalha: null,
  arquivo: null,
  email: {
    de: { endereco: de, nome: null },
    para: para.map((endereco) => ({ endereco, nome: null })),
    cc: cc.map((endereco) => ({ endereco, nome: null })),
    assunto: "Orçamento",
  },
});

describe("visão E-mails", () => {
  it("lê a lista de endereços, com nome, sem repetir, e separa os que não são endereço", () => {
    expect(
      lerEnderecos('Ana <Ana@X.com.br>, bia@y.com; "Caio Lima" <caio@z.com>\nana@x.com.br, errado'),
    ).toEqual({
      enderecos: [
        { endereco: "ana@x.com.br", nome: "Ana" },
        { endereco: "bia@y.com", nome: null },
        { endereco: "caio@z.com", nome: "Caio Lima" },
      ],
      ruins: ["errado"],
    });
    expect(
      escreverEnderecos([
        { endereco: "a@b.com", nome: "A" },
        { endereco: "c@d.com", nome: null },
      ]),
    ).toBe("A <a@b.com>, c@d.com");
  });

  it("responder vai a quem escreveu; a todos, com os outros em cópia e sem a empresa", () => {
    const empresa = new Set(["suporte@loja.com.br"]);
    const troca = [
      msg("chegou", "carla@cliente.com", ["suporte@loja.com.br"], ["davi@cliente.com"]),
      msg("saiu", "suporte@loja.com.br", ["carla@cliente.com"]),
    ];
    expect(destinatariosDaResposta(troca, false, empresa)).toEqual({
      para: [{ endereco: "carla@cliente.com", nome: null }],
      cc: [],
    });
    expect(destinatariosDaResposta(troca, true, empresa)).toEqual({
      para: [{ endereco: "carla@cliente.com", nome: null }],
      cc: [{ endereco: "davi@cliente.com", nome: null }],
    });
    // A troca que a empresa começou, sem resposta ainda: vai de novo a quem recebeu.
    expect(
      destinatariosDaResposta([msg("saiu", "suporte@loja.com.br", ["nora@n.com"])], true, empresa).para,
    ).toEqual([{ endereco: "nora@n.com", nome: null }]);
  });

  it("o assunto da resposta e do encaminhamento não repete o prefixo", () => {
    expect(assuntoCom("Re", "Orçamento")).toBe("Re: Orçamento");
    expect(assuntoCom("Re", "RE: Orçamento")).toBe("RE: Orçamento");
    expect(assuntoCom("Enc", "Fwd: Nota")).toBe("Fwd: Nota");
    expect(assuntoCom("Enc", null)).toBe("Enc: (sem assunto)");
  });
});
