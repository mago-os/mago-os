/** O arquivo de agenda do convite ao contato (M13-04, decisão 0155). */
import { describe, expect, it } from "vitest";
import { arquivoDeAgenda, dobrar, type EventoNoArquivo, escaparTexto } from "./icalendar.ts";

const base: EventoNoArquivo = {
  uid: "abc@osmago.com",
  sequencia: 3,
  metodo: "REQUEST",
  titulo: "Reunião de alinhamento",
  descricao: "Pauta: proposta, prazos; próximos passos",
  local: null,
  link: "https://meet.example.com/xyz",
  inicio: { dia: "2027-01-07", hora: "15:00" },
  fim: { dia: "2027-01-07", hora: "16:00" },
  diaInteiro: false,
  fuso: "America/Sao_Paulo",
  repeticao: [],
  recorrenciaDe: null,
  organizador: { nome: "Empresa Falsa", email: "contato@empresa.test" },
  convidado: { nome: "Ana Souza", email: "ana@cliente.test" },
  agora: new Date("2026-12-30T12:00:00Z"),
};

describe("arquivo de agenda", () => {
  it("convite: o horário no fuso do evento, o organizador, o convidado e as linhas em CRLF", () => {
    const ics = arquivoDeAgenda(base);
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    const texto = ics.replace(/\r\n /g, "");
    expect(texto).toContain("METHOD:REQUEST");
    expect(texto).toContain("UID:abc@osmago.com");
    expect(texto).toContain("SEQUENCE:3");
    expect(texto).toContain("DTSTAMP:20261230T120000Z");
    expect(texto).toContain("DTSTART;TZID=America/Sao_Paulo:20270107T150000");
    expect(texto).toContain("DTEND;TZID=America/Sao_Paulo:20270107T160000");
    expect(texto).toContain("DESCRIPTION:Pauta: proposta\\, prazos\\; próximos passos\\n\\nLink da reunião:");
    expect(texto).toContain("LOCATION:https://meet.example.com/xyz");
    expect(texto).toContain('ORGANIZER;CN="Empresa Falsa":mailto:contato@empresa.test');
    expect(texto).toContain("mailto:ana@cliente.test");
    expect(texto).toContain("STATUS:CONFIRMED");
  });

  it("cancelamento: METHOD e STATUS de cancelado, com o mesmo UID", () => {
    const texto = arquivoDeAgenda({ ...base, metodo: "CANCEL" });
    expect(texto).toContain("METHOD:CANCEL");
    expect(texto).toContain("STATUS:CANCELLED");
    expect(texto).toContain("UID:abc@osmago.com");
  });

  it("dia inteiro: datas sem hora, e o fim no dia seguinte (exclusivo)", () => {
    const texto = arquivoDeAgenda({
      ...base,
      diaInteiro: true,
      inicio: { dia: "2027-01-07", hora: null },
      fim: { dia: "2027-01-08", hora: null },
    });
    expect(texto).toContain("DTSTART;VALUE=DATE:20270107");
    expect(texto).toContain("DTEND;VALUE=DATE:20270109");
  });

  it("série: a repetição; a vez mudada leva o RECURRENCE-ID e não a repetição", () => {
    const serie = arquivoDeAgenda({ ...base, repeticao: ["RRULE:FREQ=WEEKLY;BYDAY=TH"] });
    expect(serie).toContain("RRULE:FREQ=WEEKLY;BYDAY=TH");
    const vez = arquivoDeAgenda({
      ...base,
      repeticao: ["RRULE:FREQ=WEEKLY;BYDAY=TH"],
      recorrenciaDe: { dia: "2027-01-14", hora: "15:00" },
    });
    expect(vez).toContain("RECURRENCE-ID;TZID=America/Sao_Paulo:20270114T150000");
    expect(vez).not.toContain("RRULE");
  });

  it("escapa e dobra sem cortar letra", () => {
    expect(escaparTexto("a;b,c\\d\ne")).toBe("a\\;b\\,c\\\\d\\ne");
    const longa = `SUMMARY:${"ção".repeat(40)}`;
    const dobrada = dobrar(longa);
    expect(dobrada.replace(/\r\n /g, "")).toBe(longa);
    expect(dobrada.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  });
});
