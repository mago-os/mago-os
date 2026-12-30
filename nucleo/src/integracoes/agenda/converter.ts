/**
 * Um evento entre o Mago OS e o Google (M13-02, decisão 0153). Funções puras.
 *
 * O Mago OS guarda o começo e o fim como dia e hora no fuso do evento; o Google manda o momento (com o fuso ao lado)
 * ou o dia (dia inteiro, com o fim no dia seguinte ao último). O link da reunião vai no campo "local" quando o
 * evento não tem lugar, e volta de lá.
 */
import { createHash } from "node:crypto";
import { DIAS_MAXIMOS_DO_EVENTO, type RegraDeRecorrencia } from "@mago-os/contratos";
import { diaNoFuso } from "../../rotinas/horarios.ts";
import type { DataDoGoogle, EventoNoGoogle } from "./api.ts";
import { regraParaRrule, somarDias } from "./repeticao.ts";

/** Os campos do evento que andam entre os dois lados. */
export interface DadosDaAgenda {
  titulo: string;
  descricao: string | null;
  inicio: { dia: string; hora: string | null };
  fim: { dia: string; hora: string | null };
  diaInteiro: boolean;
  fuso: string;
  local: string | null;
  link: string | null;
  regra: RegraDeRecorrencia | null;
  situacao: "marcado" | "cancelado";
  /** M13-03: os feriados que a repetição pula (vão ao Google como EXDATE). */
  diasPulados?: string[];
}

const LINK = /^https:\/\/\S+$/;

function fusoValido(fuso: string | undefined): fuso is string {
  if (!fuso) return false;
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone: fuso });
    return true;
  } catch {
    return false;
  }
}

/** A hora (HH:MM) que o relógio do fuso marca no momento. */
function horaNoFuso(momento: Date, fuso: string): string {
  const p = new Intl.DateTimeFormat("en-GB", {
    timeZone: fuso,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(momento);
  const h = p.find((x) => x.type === "hour")?.value ?? "00";
  const m = p.find((x) => x.type === "minute")?.value ?? "00";
  return `${h}:${m}`;
}

/** O dia e a hora de uma data do Google no fuso. */
export function noFuso(d: DataDoGoogle, fuso: string): { dia: string; hora: string | null } {
  if (d.date) return { dia: d.date, hora: null };
  const momento = new Date(d.dateTime ?? "");
  return { dia: diaNoFuso(momento, fuso), hora: horaNoFuso(momento, fuso) };
}

/** O fuso do evento: o que o Google manda com o começo, senão o da agenda. */
export function fusoDoEvento(ev: EventoNoGoogle, fusoDaAgenda: string): string {
  const tz = ev.start?.timeZone;
  return fusoValido(tz) ? tz : fusoDaAgenda;
}

/**
 * O evento do Google nos campos do Mago OS (sem a repetição). "longo" quando passa dos 14 dias que um evento do Mago
 * OS pode durar (entra só como horário ocupado).
 */
export function doGoogle(ev: EventoNoGoogle, fusoDaAgenda: string): Omit<DadosDaAgenda, "regra"> | "longo" {
  const fuso = fusoDoEvento(ev, fusoDaAgenda);
  const diaInteiro = Boolean(ev.start?.date);
  const inicio = noFuso(ev.start ?? {}, fuso);
  let fim = noFuso(ev.end ?? ev.start ?? {}, fuso);
  // No Google o fim do dia inteiro é o dia seguinte ao último.
  if (diaInteiro) fim = { dia: somarDias(fim.dia, -1), hora: null };
  if (diaInteiro && fim.dia < inicio.dia) fim = { dia: inicio.dia, hora: null };
  if (!diaInteiro && `${fim.dia}T${fim.hora}` <= `${inicio.dia}T${inicio.hora}`) {
    // Evento de duração zero: o Mago OS precisa de um fim depois do começo.
    const [h, m] = (inicio.hora ?? "00:00").split(":").map(Number) as [number, number];
    const minutos = h * 60 + m + 1;
    fim =
      minutos >= 24 * 60
        ? { dia: somarDias(inicio.dia, 1), hora: "00:00" }
        : {
            dia: inicio.dia,
            hora: `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`,
          };
  }
  if ((Date.parse(fim.dia) - Date.parse(inicio.dia)) / 86_400_000 > DIAS_MAXIMOS_DO_EVENTO) return "longo";
  const lugar = ev.location?.trim() || null;
  const lugarEhLink = lugar !== null && LINK.test(lugar) && lugar.length <= 500;
  const link = ev.hangoutLink && LINK.test(ev.hangoutLink) ? ev.hangoutLink : lugarEhLink ? lugar : null;
  return {
    titulo: (ev.summary?.trim() || "(Sem título)").slice(0, 200),
    descricao: ev.description ? ev.description.slice(0, 10000) : null,
    inicio,
    fim,
    diaInteiro,
    fuso,
    local: lugarEhLink ? null : (lugar?.slice(0, 300) ?? null),
    link,
    situacao: ev.status === "cancelled" ? "cancelado" : "marcado",
  };
}

function paraData(m: { dia: string; hora: string | null }, diaInteiro: boolean, fuso: string, fim: boolean) {
  if (diaInteiro) return { date: fim ? somarDias(m.dia, 1) : m.dia };
  return { dateTime: `${m.dia}T${m.hora ?? "00:00"}:00`, timeZone: fuso };
}

/** Os dias pulados da repetição, no formato do Google (no fuso do evento, na hora do começo). */
export function exdates(d: DadosDaAgenda): string[] {
  const dias = d.diasPulados ?? [];
  if (!d.regra || dias.length === 0) return [];
  const compacto = (dia: string) => dia.replaceAll("-", "");
  if (d.diaInteiro) return [`EXDATE;VALUE=DATE:${dias.map(compacto).join(",")}`];
  const hora = `${(d.inicio.hora ?? "00:00").replace(":", "")}00`;
  return [`EXDATE;TZID=${d.fuso}:${dias.map((x) => `${compacto(x)}T${hora}`).join(",")}`];
}

/** O evento do Mago OS no formato do Google (sem os campos de cada envio: iCalUID e lembretes). */
export function paraGoogle(d: DadosDaAgenda, comRepeticao: boolean): Partial<EventoNoGoogle> {
  return {
    summary: d.titulo,
    description: d.descricao ?? "",
    location: d.local ?? d.link ?? "",
    start: paraData(d.inicio, d.diaInteiro, d.fuso, false),
    end: paraData(d.fim, d.diaInteiro, d.fuso, true),
    ...(comRepeticao
      ? {
          recurrence: d.regra
            ? [...regraParaRrule(d.regra, { inicioDia: d.inicio.dia, ...d }), ...exdates(d)]
            : [],
        }
      : {}),
  };
}

/** O resumo do que anda entre os lados: o mesmo resumo dos dois lados quer dizer "nada mudou" (sem eco). */
export function resumoDe(d: DadosDaAgenda): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        d.titulo,
        d.descricao ?? "",
        d.inicio.dia,
        d.diaInteiro ? null : d.inicio.hora,
        d.fim.dia,
        d.diaInteiro ? null : d.fim.hora,
        d.diaInteiro,
        d.fuso,
        d.local ?? "",
        d.link ?? "",
        d.regra ?? null,
        d.situacao,
        ...(d.diasPulados?.length ? [d.diasPulados] : []),
      ]),
    )
    .digest("hex")
    .slice(0, 32);
}

/** A resposta da pessoa no Google: organizadora vai; convidada, o que respondeu. */
export function respostaNoGoogle(ev: EventoNoGoogle): "pendente" | "vou" | "nao_vou" | "talvez" {
  if (ev.organizer?.self) return "vou";
  const eu = ev.attendees?.find((a) => a.self);
  switch (eu?.responseStatus) {
    case "accepted":
      return "vou";
    case "declined":
      return "nao_vou";
    case "tentative":
      return "talvez";
    default:
      return eu ? "pendente" : "vou";
  }
}

export const RESPOSTA_PARA_O_GOOGLE: Record<string, string> = {
  vou: "accepted",
  nao_vou: "declined",
  talvez: "tentative",
  pendente: "needsAction",
};

/** O dia da ocorrência original de uma série, no fuso da série. */
export function diaDaOcorrencia(original: DataDoGoogle, fusoDaSerie: string): string {
  return original.date ?? diaNoFuso(new Date(original.dateTime ?? ""), fusoDaSerie);
}

/** O que não é compromisso: o lugar de trabalho e os aniversários dos contatos. */
export function ehCompromisso(ev: EventoNoGoogle): boolean {
  return !["workingLocation", "birthday"].includes(ev.eventType ?? "default");
}
