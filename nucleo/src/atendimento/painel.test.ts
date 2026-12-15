import { HORARIO_PADRAO } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import { type ChamadoDoPainel, contasDoPainel } from "./painel.ts";
import type { Calendario } from "./relogio.ts";

const cal: Calendario = {
  fuso: "America/Sao_Paulo",
  horario: HORARIO_PADRAO,
  feriados: new Set(["2026-12-25"]),
};
const sp = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`);
const ana = { id: "0193d6a0-0000-7000-8000-00000000000a", nome: "Ana" };
const bia = { id: "0193d6a0-0000-7000-8000-00000000000b", nome: "Bia" };
const robo = { id: "0193d6a0-0000-7000-8000-00000000000c", nome: "Robô" };
const fila = { id: "0193d6a0-0000-7000-8000-00000000000f", nome: "Suporte" };
const AGORA = sp("2026-12-28", "12:00");

function chamado(p: Partial<ChamadoDoPainel>): ChamadoDoPainel {
  return {
    situacao: "aberto",
    fila: null,
    categoria: null,
    pessoa: ana,
    agente: null,
    criadoEm: sp("2026-12-21", "09:00"),
    primeiraRespostaEm: null,
    resolvidoEm: null,
    minutosContados: 0,
    estourou: false,
    vencendo: false,
    ...p,
  };
}

describe("contas do painel do atendimento", () => {
  it("a primeira resposta conta só o horário de atendimento (noite, fim de semana e feriado de fora)", () => {
    const p = contasDoPainel(
      [
        // Sexta 17h, respondido segunda 9h: 2 horas úteis.
        chamado({ criadoEm: sp("2026-12-18", "17:00"), primeiraRespostaEm: sp("2026-12-21", "09:00") }),
        // Quinta 24 às 17h, respondido segunda 28 às 8h30 (Natal no meio): 1h30.
        chamado({ criadoEm: sp("2026-12-24", "17:00"), primeiraRespostaEm: sp("2026-12-28", "08:30") }),
      ],
      [],
      cal,
      30,
      AGORA,
    );
    expect(p.minutosAtePrimeiraResposta).toBe(105);
  });

  it("a solução usa o relógio do prazo, que não conta as pausas (esperando o cliente)", () => {
    const p = contasDoPainel(
      [
        chamado({ situacao: "resolvido", resolvidoEm: sp("2026-12-22", "10:00"), minutosContados: 90 }),
        chamado({ situacao: "fechado", resolvidoEm: sp("2026-12-23", "10:00"), minutosContados: 30 }),
        // Resolvido antes do período: fora da média.
        chamado({
          situacao: "fechado",
          criadoEm: sp("2026-10-01", "09:00"),
          resolvidoEm: sp("2026-10-02", "10:00"),
          minutosContados: 999,
        }),
      ],
      [],
      cal,
      30,
      AGORA,
    );
    expect(p.resolvidos).toBe(2);
    expect(p.minutosAteSolucao).toBe(60);
    expect(p.abertos).toBe(2);
  });

  it("em andamento por situação e fila, vencendo e estourados, por categoria e por quem", () => {
    const p = contasDoPainel(
      [
        chamado({ situacao: "novo", fila, estourou: true, vencendo: true }),
        chamado({ fila, vencendo: true, pessoa: bia }),
        chamado({ situacao: "esperando_cliente", agente: robo }),
        chamado({
          situacao: "resolvido",
          resolvidoEm: sp("2026-12-27", "10:00"),
          minutosContados: 40,
          pessoa: bia,
        }),
      ],
      [
        { nota: 5, pessoa: bia, agente: null },
        { nota: 2, pessoa: ana, agente: robo },
        { nota: 4, pessoa: ana, agente: null },
      ],
      cal,
      30,
      AGORA,
    );
    expect(p.emAndamentoPorSituacao).toEqual([
      { situacao: "novo", quantidade: 1 },
      { situacao: "aberto", quantidade: 1 },
      { situacao: "esperando_cliente", quantidade: 1 },
      { situacao: "esperando_terceiros", quantidade: 0 },
    ]);
    expect(p.emAndamentoPorFila).toEqual([
      { fila, quantidade: 2 },
      { fila: null, quantidade: 1 },
    ]);
    expect(p.estourados).toBe(1);
    expect(p.vencendo).toBe(1);
    expect(p.satisfacao).toEqual({ respondidas: 3, media: 3.7 });
    const deBia = p.porQuem.find((q) => q.pessoa?.id === bia.id);
    expect(deBia).toMatchObject({
      emAndamento: 1,
      resolvidos: 1,
      minutosAteSolucao: 40,
      respondidas: 1,
      media: 5,
    });
    // A nota do agente conta para o agente, não para a pessoa responsável pelo chamado.
    expect(p.porQuem.find((q) => q.agente?.id === robo.id)).toMatchObject({
      emAndamento: 1,
      respondidas: 1,
      media: 2,
    });
    expect(p.porQuem.find((q) => q.pessoa?.id === ana.id)).toMatchObject({
      emAndamento: 2,
      respondidas: 1,
      media: 4,
    });
  });
});
