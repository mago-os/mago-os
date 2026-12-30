/**
 * A repetição dos eventos entre o Mago OS e o Google (M13-02, decisão 0153, item 4). Funções puras.
 *
 * O Mago OS guarda a repetição como as tarefas (`RegraDeRecorrencia`): todo dia, semana, mês ou ano, com intervalo,
 * dias da semana (semanal), dia do mês (mensal; o 31 cai no último dia dos meses mais curtos), fim numa data ou
 * depois de N vezes. O Google guarda a RRULE do iCalendar, que diz muito mais. O que cabe na regra do Mago OS vira
 * uma série; o resto (ex.: "na segunda terça do mês") volta como null e entra ocorrência por ocorrência.
 */
import type { RegraDeRecorrencia } from "@mago-os/contratos";
import { diaNoFuso, momentoNoFuso } from "../../rotinas/horarios.ts";

const SIGLAS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
const FREQ: Record<RegraDeRecorrencia["frequencia"], string> = {
  diaria: "DAILY",
  semanal: "WEEKLY",
  mensal: "MONTHLY",
  anual: "YEARLY",
};
const DE_FREQ: Record<string, RegraDeRecorrencia["frequencia"]> = {
  DAILY: "diaria",
  WEEKLY: "semanal",
  MONTHLY: "mensal",
  YEARLY: "anual",
};

export function somarDias(dia: string, n: number): string {
  const [a, m, d] = dia.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

const compacto = (dia: string) => dia.replaceAll("-", "");
const deCompacto = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
/** 2026-12-30T13:00:00.000Z -> 20261230T130000Z */
const utcCompacto = (d: Date) => `${d.toISOString().slice(0, 19).replaceAll(/[-:]/g, "")}Z`;

/**
 * O dia do mês: do 29 ao 31, "o último que existe entre o 28 e ele" (BYSETPOS=-1), como o Mago OS faz com os meses
 * mais curtos. Sem isso, o Google pularia os meses que não têm o dia.
 */
function diaDoMesEmRrule(dia: number): string {
  if (dia < 29) return `BYMONTHDAY=${dia}`;
  const dias = [];
  for (let d = 28; d <= dia; d++) dias.push(d);
  return `BYMONTHDAY=${dias.join(",")};BYSETPOS=-1`;
}

/** A regra do Mago OS em RRULE, no fuso do evento (o fim por data vale até o fim daquele dia). */
export function regraParaRrule(
  regra: RegraDeRecorrencia,
  e: { inicioDia: string; diaInteiro: boolean; fuso: string },
): string[] {
  const partes = [`FREQ=${FREQ[regra.frequencia]}`];
  if (regra.intervalo > 1) partes.push(`INTERVAL=${regra.intervalo}`);
  if (regra.frequencia === "semanal") {
    partes.push("WKST=SU");
    if (regra.diasDaSemana)
      partes.push(
        `BYDAY=${[...regra.diasDaSemana]
          .sort()
          .map((d) => SIGLAS[d])
          .join(",")}`,
      );
  }
  if (regra.frequencia === "mensal") {
    const dia = regra.diaDoMes ?? Number(e.inicioDia.slice(8, 10));
    partes.push(diaDoMesEmRrule(dia));
  }
  if (regra.ate)
    partes.push(
      e.diaInteiro
        ? `UNTIL=${compacto(regra.ate)}`
        : `UNTIL=${utcCompacto(new Date(momentoNoFuso(somarDias(regra.ate, 1), "00:00", e.fuso).getTime() - 1000))}`,
    );
  if (regra.vezes != null) partes.push(`COUNT=${regra.vezes}`);
  return [`RRULE:${partes.join(";")}`];
}

export interface RepeticaoDoGoogle {
  regra: RegraDeRecorrencia;
  /** Os dias cancelados (EXDATE), no fuso do evento. */
  canceladas: string[];
}

/** O dia de um valor de EXDATE ou UNTIL (AAAAMMDD, AAAAMMDDTHHMMSS ou com Z), no fuso do evento. */
function diaDoValor(valor: string, fuso: string, fusoDoValor: string | null): string {
  if (/^\d{8}$/.test(valor)) return deCompacto(valor);
  const m = /^(\d{8})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(valor);
  if (!m) return deCompacto(valor.slice(0, 8));
  const dia = deCompacto(m[1] as string);
  const hora = `${m[2]}:${m[3]}`;
  const momento = m[5] ? new Date(`${dia}T${hora}:${m[4]}Z`) : momentoNoFuso(dia, hora, fusoDoValor ?? fuso);
  return diaNoFuso(momento, fuso);
}

/**
 * A RRULE do Google na regra do Mago OS, ou null quando ela não cabe. `inicioDia` é o dia do começo do evento (no
 * fuso dele).
 */
export function rruleParaRegra(linhas: string[], inicioDia: string, fuso: string): RepeticaoDoGoogle | null {
  const rrules = linhas.filter((l) => l.startsWith("RRULE:"));
  if (rrules.length !== 1 || linhas.some((l) => l.startsWith("RDATE") || l.startsWith("EXRULE"))) return null;
  const campos = new Map<string, string>();
  for (const p of (rrules[0] as string).slice(6).split(";")) {
    const [k, v] = p.split("=");
    if (k && v !== undefined) campos.set(k.toUpperCase(), v);
  }
  const frequencia = DE_FREQ[campos.get("FREQ") ?? ""];
  if (!frequencia) return null;
  const intervalo = Number(campos.get("INTERVAL") ?? "1");
  if (!Number.isInteger(intervalo) || intervalo < 1 || intervalo > 365) return null;
  const regra: RegraDeRecorrencia = { frequencia, intervalo };
  const conhecidos = new Set([
    "FREQ",
    "INTERVAL",
    "UNTIL",
    "COUNT",
    "WKST",
    "BYDAY",
    "BYMONTHDAY",
    "BYSETPOS",
    "BYMONTH",
  ]);
  if ([...campos.keys()].some((k) => !conhecidos.has(k))) return null;
  const [, mesDoInicio, diaDoInicio] = inicioDia.split("-").map(Number) as [number, number, number];

  const byday = campos.get("BYDAY");
  if (byday !== undefined) {
    if (frequencia !== "semanal") return null;
    const dias: number[] = [];
    for (const s of byday.split(",")) {
      const i = SIGLAS.indexOf(s as (typeof SIGLAS)[number]);
      if (i < 0) return null; // "2TU", "-1FR": ordinal, não cabe
      dias.push(i);
    }
    // A semana do Mago OS começa no domingo: com intervalo e vários dias, só cabe se o Google contar igual.
    if (intervalo > 1 && dias.length > 1 && (campos.get("WKST") ?? "MO") !== "SU") return null;
    regra.diasDaSemana = [...new Set(dias)].sort();
  }

  const bymonthday = campos.get("BYMONTHDAY");
  const bysetpos = campos.get("BYSETPOS");
  if (bymonthday !== undefined) {
    if (frequencia === "anual") {
      if (Number(bymonthday) !== diaDoInicio) return null;
    } else if (frequencia !== "mensal") return null;
    else {
      const dias = bymonthday.split(",").map(Number);
      if (
        dias.length === 1 &&
        bysetpos === undefined &&
        (dias[0] as number) >= 1 &&
        (dias[0] as number) <= 28
      ) {
        regra.diaDoMes = dias[0] as number;
      } else if (
        bysetpos === "-1" &&
        dias[0] === 28 &&
        dias.every((d, i) => d === 28 + i) &&
        dias.length >= 2
      ) {
        regra.diaDoMes = dias[dias.length - 1] as number;
      } else if (dias.length === 1 && bysetpos === undefined && (dias[0] as number) >= 29) {
        // O Google pula os meses sem o dia; o Mago OS cairia no último. Só cabe se for o dia do começo... e mesmo
        // assim o fevereiro mudaria. Melhor ocorrência por ocorrência.
        return null;
      } else return null;
    }
  } else if (bysetpos !== undefined) return null;
  if (frequencia === "mensal" && regra.diaDoMes === undefined && diaDoInicio >= 29) return null;

  const bymonth = campos.get("BYMONTH");
  if (bymonth !== undefined && !(frequencia === "anual" && Number(bymonth) === mesDoInicio)) return null;

  const until = campos.get("UNTIL");
  if (until) regra.ate = diaDoValor(until, fuso, null);
  const count = campos.get("COUNT");
  if (count) {
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1 || n > 1000) return null;
    regra.vezes = n;
  }

  const canceladas: string[] = [];
  for (const l of linhas.filter((x) => x.startsWith("EXDATE"))) {
    const [cabeca, valores] = l.split(":");
    const tz = /TZID=([^;:]+)/.exec(cabeca ?? "")?.[1] ?? null;
    for (const v of (valores ?? "").split(",")) if (v) canceladas.push(diaDoValor(v, fuso, tz));
  }
  return { regra, canceladas };
}

/**
 * O id que o Google dá à ocorrência de uma série: `<id da série>_<começo original>`, com o dia (dia inteiro) ou o
 * momento em UTC.
 */
export function idDaOcorrencia(
  idDaSerie: string,
  inicioOriginal: { dia: string; momento: Date; diaInteiro: boolean },
) {
  return `${idDaSerie}_${inicioOriginal.diaInteiro ? compacto(inicioOriginal.dia) : utcCompacto(inicioOriginal.momento)}`;
}
