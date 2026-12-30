import { describe, expect, it } from "vitest";
import type { LinhaDoFato } from "./ficha.ts";
import { interpretarSugestao, textoDaSugestao } from "./sugestao.ts";

const fato = (id: string, texto: string, corrigido = false): LinhaDoFato => ({
  id,
  texto,
  tipo: "fato",
  dito_por: "contato",
  nao_verificado: !corrigido,
  confianca: "media",
  valido_desde: "2026-12-20",
  valido_ate: null,
  prazo: null,
  situacao_do_compromisso: null,
  tarefa_id: null,
  corrigido_por: corrigido ? "p1" : null,
  corrigido_em: corrigido ? new Date() : null,
  atualizado_em: new Date(),
  importancia: 0,
  provas: [{ tipo: "conversa", id: "c1", citacao: "meu filho se chama João", em: "2026-12-22T19:54:00Z" }],
  vezes: 1,
});
const valem = [fato("a", "O filho se chama Pedro Henrique", true), fato("b", "O filho se chama João")];

describe("sugerir correção", () => {
  it("o texto ao coordenador traz o ponto, quem disse e as frases", () => {
    const t = textoDaSugestao("Os nomes do filho divergem.", valem);
    expect(t).toContain("Ponto de atenção: Os nomes do filho divergem.");
    expect(t).toContain("[F1] (fato) O filho se chama Pedro Henrique (disse a equipe, corrigido");
    expect(t).toContain('"meu filho se chama João" (2026-12-22)');
  });

  it("aceita só fatos que existem, uma vez cada; corrigir sem texto novo vira manter; tira F e CPF do texto", () => {
    const s = interpretarSugestao(
      {
        itens: [
          { fato: "F2", acao: "apagar", motivo: "Contradiz F1, corrigido pela equipe." },
          { fato: "F2", acao: "manter", motivo: "Repetido." },
          { fato: "F1", acao: "corrigir", texto_novo: "O filho se chama Pedro Henrique", motivo: "Igual." },
          { fato: "F7", acao: "apagar", motivo: "Não existe." },
          { fato: "F1", acao: "inventada", motivo: "?" },
        ],
        perguntar: "Confirmar o CPF 529.982.247-25 com o cliente.",
      },
      valem,
    );
    expect(s.itens).toEqual([
      {
        fatoId: "b",
        textoAtual: "O filho se chama João",
        acao: "apagar",
        textoNovo: null,
        motivo: "Contradiz, corrigido pela equipe.",
      },
      {
        fatoId: "a",
        textoAtual: "O filho se chama Pedro Henrique",
        acao: "manter",
        textoNovo: null,
        motivo: "Igual.",
      },
    ]);
    expect(s.perguntar).not.toContain("529.982.247-25");
  });

  it("escrever correção: o que a pessoa escreveu vai primeiro; o fato novo só vale nesse caso, sem repetir", () => {
    const t = textoDaSugestao("Os nomes divergem.", valem, "É João, pode apagar o outro.");
    expect(t.startsWith("O que a pessoa da equipe escreveu: É João, pode apagar o outro.")).toBe(true);
    const entrada = { itens: [], fato_novo: "O filho faz aniversário em maio" };
    expect(interpretarSugestao(entrada, valem, true).fatoNovo).toBe("O filho faz aniversário em maio");
    expect(interpretarSugestao(entrada, valem).fatoNovo).toBeNull();
    expect(
      interpretarSugestao({ itens: [], fato_novo: "O filho se chama João" }, valem, true).fatoNovo,
    ).toBeNull();
  });
});
