/**
 * O arquivo de agenda (iCalendar, RFC 5545) que vai no convite ao contato (M13-04, decisão 0155, pergunta B): abre em
 * qualquer agenda (Google, Outlook, Apple). O mesmo evento tem sempre o mesmo UID; a mudança sobe o SEQUENCE e o
 * cancelamento vai com METHOD:CANCEL. A vez mudada de uma série leva o UID da série e o RECURRENCE-ID da vez original.
 *
 * O horário vai com o fuso do evento (TZID com o nome IANA, que as agendas reconhecem), para a repetição atravessar o
 * horário de verão sem andar.
 */

export interface EventoNoArquivo {
  uid: string;
  /** Sobe a cada mudança (a agenda do contato troca a versão antiga pela nova). */
  sequencia: number;
  metodo: "REQUEST" | "CANCEL";
  titulo: string;
  descricao: string | null;
  local: string | null;
  link: string | null;
  inicio: { dia: string; hora: string | null };
  fim: { dia: string; hora: string | null };
  diaInteiro: boolean;
  fuso: string;
  /** As linhas RRULE da série (vazio: evento único). */
  repeticao: string[];
  /** Na vez mudada de uma série: o começo original dela (o dia e a hora da série, no fuso). */
  recorrenciaDe: { dia: string; hora: string | null } | null;
  organizador: { nome: string; email: string };
  convidado: { nome: string; email: string };
  /** O momento em que o arquivo foi gerado (DTSTAMP). */
  agora: Date;
}

/** Escapa o texto (barra, ponto e vírgula, vírgula e quebra de linha). */
export function escaparTexto(t: string): string {
  return t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** O valor de um parâmetro (CN): entre aspas, sem aspas, sem quebra de linha. */
const parametro = (t: string) =>
  `"${t
    .replace(/["\r\n]/g, " ")
    .trim()
    .slice(0, 100)}"`;

/** Dobra a linha em 75 bytes, sem cortar no meio de uma letra (RFC 5545, seção 3.1). */
export function dobrar(linha: string): string {
  const partes: string[] = [];
  let atual = "";
  let bytes = 0;
  for (const letra of linha) {
    const tamanho = Buffer.byteLength(letra);
    const limite = partes.length === 0 ? 75 : 74;
    if (bytes + tamanho > limite) {
      partes.push(atual);
      atual = "";
      bytes = 0;
    }
    atual += letra;
    bytes += tamanho;
  }
  partes.push(atual);
  return partes.join("\r\n ");
}

const compacto = (dia: string) => dia.replace(/-/g, "");
const horaCompacta = (hora: string) => `${hora.replace(":", "")}00`;

function somarUmDia(dia: string): string {
  const d = new Date(`${dia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function momento(nome: string, m: { dia: string; hora: string | null }, diaInteiro: boolean, fuso: string) {
  return diaInteiro || !m.hora
    ? `${nome};VALUE=DATE:${compacto(m.dia)}`
    : `${nome};TZID=${fuso}:${compacto(m.dia)}T${horaCompacta(m.hora)}`;
}

function utc(d: Date): string {
  return d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** O arquivo .ics do convite (ou do cancelamento), com as linhas terminadas em CRLF. */
export function arquivoDeAgenda(e: EventoNoArquivo): string {
  const descricao = [e.descricao?.trim(), e.link ? `Link da reunião: ${e.link}` : null]
    .filter(Boolean)
    .join("\n\n");
  const linhas = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Mago OS//Agenda//PT",
    "CALSCALE:GREGORIAN",
    `METHOD:${e.metodo}`,
    "BEGIN:VEVENT",
    `UID:${e.uid}`,
    `SEQUENCE:${Math.max(0, Math.floor(e.sequencia))}`,
    `DTSTAMP:${utc(e.agora)}`,
    momento("DTSTART", e.inicio, e.diaInteiro, e.fuso),
    e.diaInteiro
      ? `DTEND;VALUE=DATE:${compacto(somarUmDia(e.fim.dia))}`
      : momento("DTEND", e.fim, false, e.fuso),
    ...(e.recorrenciaDe ? [momento("RECURRENCE-ID", e.recorrenciaDe, e.diaInteiro, e.fuso)] : e.repeticao),
    `SUMMARY:${escaparTexto(e.titulo)}`,
    ...(descricao ? [`DESCRIPTION:${escaparTexto(descricao)}`] : []),
    ...(e.local ? [`LOCATION:${escaparTexto(e.local)}`] : e.link ? [`LOCATION:${escaparTexto(e.link)}`] : []),
    ...(e.link ? [`URL:${e.link}`] : []),
    `ORGANIZER;CN=${parametro(e.organizador.nome)}:mailto:${e.organizador.email}`,
    `ATTENDEE;CN=${parametro(e.convidado.nome)};ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${e.convidado.email}`,
    `STATUS:${e.metodo === "CANCEL" ? "CANCELLED" : "CONFIRMED"}`,
    "TRANSP:OPAQUE",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${linhas.map(dobrar).join("\r\n")}\r\n`;
}
