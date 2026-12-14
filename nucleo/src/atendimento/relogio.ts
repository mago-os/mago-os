/**
 * O relógio do prazo do atendimento (M11-02, decisão 0103): a conta em horário de atendimento (dias da semana,
 * intervalos e feriados, no fuso da empresa). Funções puras, fáceis de testar com qualquer momento.
 */
import type { HorarioDeAtendimento } from "@mago-os/contratos";
import { diaNoFuso, momentoNoFuso } from "../rotinas/horarios.ts";

export interface Calendario {
  fuso: string;
  horario: HorarioDeAtendimento;
  /** Os feriados (AAAA-MM-DD), em que nada conta. */
  feriados: ReadonlySet<string>;
}

const MINUTO = 60_000;
/** Até onde procurar (um calendário só com feriados não trava a conta). */
const DIAS_NO_MAXIMO = 800;

function diaSeguinte(dia: string): string {
  const [a, m, d] = dia.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10);
}

function diaDaSemana(dia: string): number {
  const [a, m, d] = dia.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d)).getUTCDay();
}

/** Os trechos de atendimento do dia, em milissegundos UTC, na ordem. */
function trechosDoDia(dia: string, cal: Calendario): [number, number][] {
  if (cal.feriados.has(dia)) return [];
  const intervalos = cal.horario[String(diaDaSemana(dia))] ?? [];
  return intervalos
    .map(([inicio, fim]): [number, number] => [
      momentoNoFuso(dia, inicio, cal.fuso).getTime(),
      fim === "24:00"
        ? momentoNoFuso(diaSeguinte(dia), "00:00", cal.fuso).getTime()
        : momentoNoFuso(dia, fim, cal.fuso).getTime(),
    ])
    .filter(([s, e]) => e > s)
    .sort((x, y) => x[0] - y[0]);
}

/** Quantos minutos de atendimento há entre dois momentos (zero se o fim vem antes). */
export function minutosUteis(de: Date, ate: Date, cal: Calendario): number {
  const inicio = de.getTime();
  const fim = ate.getTime();
  if (fim <= inicio) return 0;
  let total = 0;
  let dia = diaNoFuso(new Date(inicio - 24 * 3600_000), cal.fuso);
  const ultimo = diaNoFuso(new Date(fim + 24 * 3600_000), cal.fuso);
  for (let i = 0; i < 40_000 && dia <= ultimo; i += 1) {
    for (const [s, e] of trechosDoDia(dia, cal)) {
      const a = Math.max(s, inicio);
      const b = Math.min(e, fim);
      if (b > a) total += b - a;
    }
    dia = diaSeguinte(dia);
  }
  return total / MINUTO;
}

/** O momento em que se completam os minutos de atendimento contados a partir de "de". */
export function somarMinutosUteis(de: Date, minutos: number, cal: Calendario): Date {
  if (minutos <= 0) return de;
  let falta = minutos * MINUTO;
  const inicio = de.getTime();
  let dia = diaNoFuso(new Date(inicio - 24 * 3600_000), cal.fuso);
  for (let i = 0; i < DIAS_NO_MAXIMO; i += 1) {
    for (const [s, e] of trechosDoDia(dia, cal)) {
      const a = Math.max(s, inicio);
      if (e <= a) continue;
      if (e - a >= falta) return new Date(a + falta);
      falta -= e - a;
    }
    dia = diaSeguinte(dia);
  }
  // Sem horário nenhum à frente (tudo feriado): conta o relógio corrido, para nunca ficar sem prazo.
  return new Date(inicio + minutos * MINUTO);
}
