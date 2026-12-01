import type { ConversaComContato, MensagemDaConversa } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import { ladoDa, montarLinha, rotuloDoDia } from "./linha-da-conversa";

const AGORA = new Date(2026, 11, 1, 16, 0);
const em = (dia: number, hora: number, minuto: number) => new Date(2026, 11, dia, hora, minuto).toISOString();

let n = 0;
function msg(parcial: Partial<MensagemDaConversa> & { enviadaEm: string }): MensagemDaConversa {
  n += 1;
  return {
    id: `00000000-0000-7000-8000-${String(n).padStart(12, "0")}`,
    conversaId: "00000000-0000-7000-8000-000000000999",
    direcao: "chegou",
    autor: "contato",
    autorPessoaId: null,
    autorAgenteId: null,
    tipo: "texto",
    texto: "oi",
    peloCelular: false,
    entrega: null,
    motivoDaFalha: null,
    arquivo: null,
    ...parcial,
  };
}

const conversa = (parcial: Partial<ConversaComContato> = {}) =>
  ({
    situacao: "esperando_equipe",
    resolvidaEm: null,
    resolvidaPor: null,
    passagem: null,
    ...parcial,
  }) as ConversaComContato;

const nomeDe = (id: string) => (id === "p1" ? "Sandro" : "Alguém");

describe("linha da conversa", () => {
  it("cada autor tem o seu lado e o seu tom", () => {
    expect(ladoDa(msg({ enviadaEm: em(1, 9, 0) }))).toBe("contato");
    expect(ladoDa(msg({ enviadaEm: em(1, 9, 0), direcao: "saiu", autor: "pessoa" }))).toBe("equipe");
    expect(ladoDa(msg({ enviadaEm: em(1, 9, 0), direcao: "saiu", autor: "agente" }))).toBe("agente");
    expect(ladoDa(msg({ enviadaEm: em(1, 9, 0), direcao: "saiu", autor: "sistema" }))).toBe("automatica");
    expect(ladoDa(msg({ enviadaEm: em(1, 9, 0), direcao: "interna", autor: "agente", tipo: "nota" }))).toBe(
      "nota",
    );
  });

  it("junta as mensagens seguidas do mesmo autor em até 5 minutos e separa os dias", () => {
    const linha = montarLinha(
      conversa(),
      [
        msg({ enviadaEm: em(0, 22, 0) }),
        msg({ enviadaEm: em(1, 9, 0) }),
        msg({ enviadaEm: em(1, 9, 4) }),
        msg({ enviadaEm: em(1, 9, 20) }),
        msg({
          enviadaEm: em(1, 9, 21),
          direcao: "saiu",
          autor: "pessoa",
          autorPessoaId: "p1",
          entrega: "lida",
        }),
        msg({
          enviadaEm: em(1, 9, 22),
          direcao: "saiu",
          autor: "pessoa",
          autorPessoaId: "p2",
          entrega: "lida",
        }),
      ],
      nomeDe,
      AGORA,
    );
    expect(linha.map((i) => (i.tipo === "grupo" ? `${i.lado}:${i.mensagens.length}` : i.tipo))).toEqual([
      "dia",
      "contato:1",
      "dia",
      "contato:2",
      "contato:1",
      "equipe:1",
      "equipe:1",
    ]);
    expect(linha[0]).toMatchObject({ tipo: "dia", rotulo: "Ontem" });
    expect(linha[2]).toMatchObject({ tipo: "dia", rotulo: "Hoje" });
  });

  it("põe a passagem, o aviso ao gestor e a resolução na hora certa, sem juntar os grupos em volta", () => {
    const linha = montarLinha(
      conversa({
        situacao: "resolvida",
        resolvidaEm: em(1, 10, 0),
        resolvidaPor: "p1",
        passagem: { em: em(1, 9, 2), motivo: "pediu_pessoa", resumo: null, escaladaEm: em(1, 9, 3) },
      }),
      [msg({ enviadaEm: em(1, 9, 0) }), msg({ enviadaEm: em(1, 9, 4) })],
      nomeDe,
      AGORA,
    );
    expect(
      linha.map((i) =>
        i.tipo === "acontecimento" ? i.texto : i.tipo === "grupo" ? i.mensagens.length : i.rotulo,
      ),
    ).toEqual([
      "Hoje",
      1,
      "Passada para a equipe (o cliente pediu uma pessoa)",
      "Ninguém assumiu a tempo: o gestor foi avisado",
      1,
      "Resolvida por Sandro",
    ]);
  });

  it("diz Ontem e põe o ano nas datas de outro ano", () => {
    expect(rotuloDoDia(em(0, 8, 0), AGORA)).toBe("Ontem");
    expect(rotuloDoDia(em(-1, 8, 0), AGORA)).toBe("29 de novembro");
    expect(rotuloDoDia(new Date(2025, 0, 5, 12).toISOString(), AGORA)).toBe("5 de janeiro de 2025");
  });
});
