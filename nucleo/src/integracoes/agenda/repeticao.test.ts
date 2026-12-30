import type { RegraDeRecorrencia } from "@mago-os/contratos";
import { describe, expect, it } from "vitest";
import { doGoogle, paraGoogle, respostaNoGoogle, resumoDe } from "./converter.ts";
import { idDaOcorrencia, regraParaRrule, rruleParaRegra } from "./repeticao.ts";

const SP = "America/Sao_Paulo";

describe("repetição entre o Mago OS e o Google", () => {
  it("vai e volta igual nas formas que o Mago OS guarda", () => {
    const casos: RegraDeRecorrencia[] = [
      { frequencia: "diaria", intervalo: 1 },
      { frequencia: "semanal", intervalo: 2, diasDaSemana: [1, 3, 5] },
      { frequencia: "mensal", intervalo: 1, diaDoMes: 15 },
      { frequencia: "mensal", intervalo: 1, diaDoMes: 31 },
      { frequencia: "anual", intervalo: 1, vezes: 5 },
      { frequencia: "semanal", intervalo: 1, diasDaSemana: [2], ate: "2027-03-30" },
    ];
    for (const regra of casos) {
      for (const diaInteiro of [true, false]) {
        const linhas = regraParaRrule(regra, { inicioDia: "2027-01-05", diaInteiro, fuso: SP });
        const volta = rruleParaRegra(linhas, "2027-01-05", SP);
        expect(volta?.regra, `${JSON.stringify(regra)} ${linhas[0]}`).toEqual(
          regra.frequencia === "mensal" ? regra : { ...regra },
        );
      }
    }
  });

  it("o dia 31 cai no último dia dos meses curtos, como no Mago OS", () => {
    expect(
      regraParaRrule(
        { frequencia: "mensal", intervalo: 1, diaDoMes: 31 },
        {
          inicioDia: "2027-01-31",
          diaInteiro: true,
          fuso: SP,
        },
      ),
    ).toEqual(["RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30,31;BYSETPOS=-1"]);
  });

  it("o fim por data vale até o fim daquele dia no fuso do evento", () => {
    const [l] = regraParaRrule(
      { frequencia: "diaria", intervalo: 1, ate: "2027-02-10" },
      {
        inicioDia: "2027-02-01",
        diaInteiro: false,
        fuso: SP,
      },
    );
    expect(l).toBe("RRULE:FREQ=DAILY;UNTIL=20270211T025959Z");
    expect(rruleParaRegra([l as string], "2027-02-01", SP)?.regra.ate).toBe("2027-02-10");
  });

  it("o que não cabe volta nulo (entra ocorrência por ocorrência)", () => {
    for (const r of [
      "RRULE:FREQ=MONTHLY;BYDAY=2TU",
      "RRULE:FREQ=MONTHLY;BYDAY=-1FR",
      "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE",
      "RRULE:FREQ=HOURLY",
      "RRULE:FREQ=YEARLY;BYMONTH=3,6",
      "RRULE:FREQ=MONTHLY;BYMONTHDAY=30",
    ])
      expect(rruleParaRegra([r], "2027-01-05", SP), r).toBeNull();
    expect(rruleParaRegra(["RRULE:FREQ=DAILY", "RDATE:20270110"], "2027-01-05", SP)).toBeNull();
  });

  it("as vezes canceladas (EXDATE) voltam como dias no fuso do evento", () => {
    const r = rruleParaRegra(
      [
        "RRULE:FREQ=DAILY",
        "EXDATE;TZID=America/Sao_Paulo:20270107T090000,20270109T090000",
        "EXDATE:20270111T120000Z",
      ],
      "2027-01-05",
      SP,
    );
    expect(r?.canceladas).toEqual(["2027-01-07", "2027-01-09", "2027-01-11"]);
  });

  it("o id da ocorrência segue o formato do Google", () => {
    expect(
      idDaOcorrencia("abc", {
        dia: "2027-01-07",
        momento: new Date("2027-01-07T12:00:00Z"),
        diaInteiro: false,
      }),
    ).toBe("abc_20270107T120000Z");
    expect(idDaOcorrencia("abc", { dia: "2027-01-07", momento: new Date(), diaInteiro: true })).toBe(
      "abc_20270107",
    );
  });
});

describe("evento entre o Mago OS e o Google", () => {
  const base = {
    id: "x",
    iCalUID: "x@google.com",
    etag: '"1"',
    status: "confirmed" as const,
    updated: "2027-01-01T00:00:00Z",
  };

  it("o momento do Google vira dia e hora no fuso do evento", () => {
    const d = doGoogle(
      {
        ...base,
        summary: "Reunião",
        start: { dateTime: "2027-01-05T12:00:00Z", timeZone: SP },
        end: { dateTime: "2027-01-05T13:30:00Z", timeZone: SP },
      },
      "UTC",
    );
    expect(d).toMatchObject({
      inicio: { dia: "2027-01-05", hora: "09:00" },
      fim: { hora: "10:30" },
      fuso: SP,
    });
  });

  it("o dia inteiro tem o fim no último dia (o Google manda o seguinte)", () => {
    const d = doGoogle({ ...base, start: { date: "2027-01-05" }, end: { date: "2027-01-07" } }, SP);
    expect(d).toMatchObject({ diaInteiro: true, inicio: { dia: "2027-01-05" }, fim: { dia: "2027-01-06" } });
    if (d === "longo") throw new Error();
    expect(paraGoogle({ ...d, regra: null }, false).end).toEqual({ date: "2027-01-07" });
  });

  it("sem título vira (Sem título); o link no lugar vira o link", () => {
    const d = doGoogle(
      {
        ...base,
        location: "https://meet.example.com/abc",
        start: { date: "2027-01-05" },
        end: { date: "2027-01-06" },
      },
      SP,
    );
    expect(d).toMatchObject({ titulo: "(Sem título)", link: "https://meet.example.com/abc", local: null });
  });

  it("o evento de mais de 14 dias é longo (só ocupa o horário)", () => {
    expect(doGoogle({ ...base, start: { date: "2027-01-01" }, end: { date: "2027-02-01" } }, SP)).toBe(
      "longo",
    );
  });

  it("o resumo muda só quando algo que anda entre os lados muda", () => {
    const d = doGoogle(
      { ...base, summary: "A", start: { date: "2027-01-05" }, end: { date: "2027-01-06" } },
      SP,
    );
    if (d === "longo") throw new Error();
    const a = resumoDe({ ...d, regra: null });
    expect(resumoDe({ ...d, regra: null })).toBe(a);
    expect(resumoDe({ ...d, titulo: "B", regra: null })).not.toBe(a);
  });

  it("a resposta: quem organiza vai; convidada, o que respondeu", () => {
    expect(respostaNoGoogle({ ...base, organizer: { self: true } })).toBe("vou");
    expect(
      respostaNoGoogle({
        ...base,
        organizer: { email: "o@x" },
        attendees: [{ email: "eu@x", self: true, responseStatus: "declined" }],
      }),
    ).toBe("nao_vou");
    expect(
      respostaNoGoogle({ ...base, organizer: { email: "o@x" }, attendees: [{ email: "eu@x", self: true }] }),
    ).toBe("pendente");
  });
});
