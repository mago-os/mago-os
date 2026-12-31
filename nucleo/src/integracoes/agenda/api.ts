/**
 * O que o Mago OS usa da API do Google Agenda (M13-02, decisão 0153), em tipos próprios. A camada do Google
 * (`provedores/google.ts`) fala com a API de verdade; o Google falso dos testes (`agenda/falso.ts`) faz o mesmo papel
 * em memória. Só os campos que o Mago OS lê ou manda.
 */
import type { Credencial } from "../provedores.ts";

/** O começo ou o fim: `date` (dia inteiro, AAAA-MM-DD) ou `dateTime` (RFC 3339) com o fuso. */
export interface DataDoGoogle {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

export interface EventoNoGoogle {
  id: string;
  iCalUID: string;
  etag: string;
  status: "confirmed" | "tentative" | "cancelled";
  /** A última mudança no Google (RFC 3339). */
  updated: string;
  summary?: string;
  description?: string;
  location?: string;
  hangoutLink?: string;
  start?: DataDoGoogle;
  end?: DataDoGoogle;
  /** RRULE, EXDATE e RDATE, como o Google guarda. */
  recurrence?: string[];
  /** Nas ocorrências (e nas exceções) de uma série: o id da série e o começo original desta vez. */
  recurringEventId?: string;
  originalStartTime?: DataDoGoogle;
  organizer?: { self?: boolean; email?: string };
  attendees?: { self?: boolean; email?: string; responseStatus?: string }[];
  /** transparent: não ocupa o horário. */
  transparency?: string;
  eventType?: string;
  extendedProperties?: { private?: Record<string, string> };
  reminders?: { useDefault: boolean; overrides?: { method: string; minutes: number }[] };
}

export interface AgendaNoGoogle {
  id: string;
  summary: string;
  backgroundColor?: string;
  primary?: boolean;
  /** owner ou writer: pode criar e mudar eventos. reader ou freeBusyReader: só ler. */
  accessRole: string;
  timeZone?: string;
}

export interface PaginaDeEventos {
  itens: EventoNoGoogle[];
  proximaPagina: string | null;
  /** O syncToken, que vem só na última página. */
  pontoDaLeitura: string | null;
}

export interface PedidoDeLeitura {
  /** O syncToken da leitura anterior: traz só o que mudou depois dele (inclusive o que foi apagado). */
  ponto?: string;
  pagina?: string;
  /** Sem ponto: a janela (RFC 3339). */
  de?: string;
  ate?: string;
  /** true: cada ocorrência das séries vem separada (para as agendas "só ocupado"). */
  ocorrencias?: boolean;
}

/** O syncToken venceu (o Google respondeu 410): a agenda precisa ser lida de novo, inteira. */
export class PontoDaLeituraVencido extends Error {
  constructor() {
    super("O ponto da leitura da agenda venceu.");
    this.name = "PontoDaLeituraVencido";
  }
}

/** O Google recusou o pedido em si (não é a conexão): ex.: o evento não pode ser mudado por esta pessoa. */
export class RecusaDoGoogle extends Error {
  readonly status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem.slice(0, 300));
    this.name = "RecusaDoGoogle";
    this.status = status;
  }
}

export interface ApiDaAgenda {
  listarAgendas(cred: Credencial): Promise<AgendaNoGoogle[]>;
  listarEventos(cred: Credencial, agenda: string, p: PedidoDeLeitura): Promise<PaginaDeEventos>;
  /** Um evento (null quando não existe mais). */
  buscar(cred: Credencial, agenda: string, id: string): Promise<EventoNoGoogle | null>;
  /** As ocorrências de uma série numa janela. */
  ocorrencias(
    cred: Credencial,
    agenda: string,
    eventoId: string,
    de: string,
    ate: string,
  ): Promise<EventoNoGoogle[]>;
  /** Cria a cópia do evento na agenda, com o iCalUID do Mago OS e sem mandar convite (events.import). */
  importar(cred: Credencial, agenda: string, corpo: Partial<EventoNoGoogle>): Promise<EventoNoGoogle>;
  /** Muda só os campos que vieram (events.patch, sem mandar convite). */
  mudar(
    cred: Credencial,
    agenda: string,
    id: string,
    corpo: Partial<EventoNoGoogle>,
  ): Promise<EventoNoGoogle>;
  /** Apaga (sem mandar aviso). Já apagado não é erro. */
  apagar(cred: Credencial, agenda: string, id: string): Promise<void>;
  /**
   * M13-05: pede ao Google o aviso de mudança da agenda (events.watch). O Google chama o endereço com o id do canal e
   * o segredo (token) quando algo muda. Devolve o id do recurso (para parar) e quando o canal vence.
   */
  vigiar(
    cred: Credencial,
    agenda: string,
    canal: CanalPedido,
  ): Promise<{ idDoRecurso: string; venceEm: Date }>;
  /** Para o canal (channels.stop). Já parado não é erro. */
  pararDeVigiar(cred: Credencial, canal: { id: string; idDoRecurso: string }): Promise<void>;
}

export interface CanalPedido {
  id: string;
  segredo: string;
  endereco: string;
  segundos: number;
}
