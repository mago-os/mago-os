import { describe, expect, it } from "vitest";
import { type PainelDoAtendimento, painelEmCsv, tempoParaMostrar } from "./painel.ts";

describe("painel do atendimento", () => {
  it("mostra o tempo em minutos, horas e dias", () => {
    expect(tempoParaMostrar(null)).toBe("sem dados");
    expect(tempoParaMostrar(45.4)).toBe("45 min");
    expect(tempoParaMostrar(60)).toBe("1 h");
    expect(tempoParaMostrar(200)).toBe("3 h 20 min");
    expect(tempoParaMostrar(52 * 60)).toBe("2 d 4 h");
    expect(tempoParaMostrar(48 * 60)).toBe("2 d");
  });

  it("exporta uma linha por pessoa ou agente e o total, com vírgula decimal e aspas quando precisa", () => {
    const p: PainelDoAtendimento = {
      dias: 30,
      emAndamentoPorSituacao: [
        { situacao: "novo", quantidade: 2 },
        { situacao: "aberto", quantidade: 1 },
      ],
      emAndamentoPorFila: [],
      vencendo: 0,
      estourados: 0,
      abertos: 4,
      resolvidos: 2,
      minutosAtePrimeiraResposta: 12.5,
      minutosAteSolucao: null,
      porCategoria: [],
      satisfacao: { respondidas: 1, media: 4 },
      porQuem: [
        {
          pessoa: { id: "0193d6a0-0000-7000-8000-000000000001", nome: 'Ana "Atende"; Silva' },
          agente: null,
          emAndamento: 3,
          resolvidos: 2,
          minutosAtePrimeiraResposta: 12.5,
          minutosAteSolucao: null,
          respondidas: 1,
          media: 4,
        },
      ],
    };
    expect(painelEmCsv(p).split("\r\n")).toEqual([
      "Pessoa;Agente;Em andamento;Resolvidos (30 dias);Primeira resposta (min úteis);Solução (min úteis);Pesquisas respondidas;Satisfação média",
      '"Ana ""Atende""; Silva";;3;2;12,5;;1;4',
      "Total;;3;2;12,5;;1;4",
      "",
    ]);
  });
});
