import type { AcontecimentoDoChamado } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import { entregaDaResposta, nomeDoAutor, textoDoAcontecimento } from "./linha-do-chamado.ts";

const ac = (
  tipo: AcontecimentoDoChamado["tipo"],
  detalhes: Record<string, unknown> = {},
): AcontecimentoDoChamado => ({
  id: "01a2744e-731d-77a4-ba51-5f751571456c",
  tipo,
  autor: { tipo: "pessoa", id: "01a2744e-731d-77a4-ba51-5f751571456d", nome: "Gil" },
  texto: null,
  detalhes,
  em: "2026-12-14T10:00:00.000Z",
});

describe("linha do tempo do chamado", () => {
  it("diz o canal da resposta e como saiu", () => {
    expect(textoDoAcontecimento(ac("resposta", { canal: "email" }))).toBe("respondeu ao cliente por e-mail");
    expect(textoDoAcontecimento(ac("resposta"))).toBe("respondeu ao cliente");
    expect(textoDoAcontecimento(ac("resposta", { canal: "conversa", pelaCaixa: true }))).toBe(
      "respondeu ao cliente pela caixa de conversas",
    );
    expect(textoDoAcontecimento(ac("resposta", { canal: "email", sugestaoId: "s1" }))).toBe(
      "respondeu ao cliente por e-mail, com a sugestão do agente",
    );
    expect(textoDoAcontecimento(ac("criou", { origem: "conversa" }))).toBe(
      "abriu o chamado a partir da conversa",
    );
    expect(entregaDaResposta({ entrega: "falhou", motivo: "O provedor recusou." })).toEqual({
      texto: "Não saiu: O provedor recusou.",
      falhou: true,
    });
    expect(entregaDaResposta({ canal: "portal" })).toBeNull();
  });

  it("descreve as mudanças com os nomes", () => {
    const nomes = (campo: string, valor: unknown) =>
      campo === "responsavelPessoaId" && valor === "p1" ? "Mia" : null;
    expect(
      textoDoAcontecimento(
        ac("mudou", {
          campos: ["situacao", "responsavelPessoaId", "naFila"],
          mudancas: {
            situacao: { para: "resolvido" },
            responsavelPessoaId: { para: "p1" },
            naFila: { para: false },
          },
        }),
        nomes,
      ),
    ).toBe("mudou a situação para Resolvido e o responsável para Mia e pegou o chamado da fila");
    expect(textoDoAcontecimento(ac("mudou", { campos: ["titulo"], mudancas: {} }))).toBe("mudou o título");
    expect(
      textoDoAcontecimento(ac("mudou", { campos: ["agenteId"], mudancas: { agenteId: { para: null } } })),
    ).toBe("tirou o agente");
  });

  it("juntar, dividir e a tarefa", () => {
    expect(textoDoAcontecimento(ac("juntou", { chamados: [{ numero: 4 }] }))).toBe(
      "juntou o chamado Nº 4 a este",
    );
    expect(textoDoAcontecimento(ac("foi_juntado", { numero: 2 }))).toBe("juntou este chamado ao Nº 2");
    expect(textoDoAcontecimento(ac("dividiu", { numero: 9 }))).toBe("dividiu o chamado: nasceu o Nº 9");
    expect(textoDoAcontecimento(ac("criou_tarefa", { titulo: "Ligar" }))).toBe('criou a tarefa "Ligar"');
    expect(nomeDoAutor({ ...ac("fechou_sozinho"), autor: { tipo: "sistema" } })).toBe("Mago OS");
  });
});
