/**
 * Busca por data (M12-02, decisão 0121, item 6): sem IA, por regras. Acha o período na pergunta ("em junho", "semana
 * passada", "de março a maio", "15/06") e devolve as datas (no fuso da empresa) e a pergunta sem ele, para a busca por
 * palavras não exigir a palavra "junho". Sem período reconhecido, devolve nulo e não filtra.
 */

export interface Periodo {
  /** Primeiro e último dia, "AAAA-MM-DD", inclusive. */
  de: string;
  ate: string;
  /** A pergunta sem o período. */
  resto: string;
}

const MESES = [
  "janeiro",
  "fevereiro",
  "marco",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const MES = `(${MESES.join("|")})`;

const semAcento = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const dois = (n: number) => String(n).padStart(2, "0");
const dia = (a: number, m: number, d: number) => `${a}-${dois(m)}-${dois(d)}`;
const ultimoDia = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();
const deslocar = (a: number, m: number, d: number, dias: number) => {
  const x = new Date(Date.UTC(a, m - 1, d + dias));
  return { a: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() };
};

/** Hoje no fuso, em números. */
function hojeNoFuso(agora: Date, fuso: string): { a: number; m: number; d: number; semana: number } {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: fuso,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(agora);
  const p = (t: string) => partes.find((x) => x.type === t)?.value ?? "";
  const semana = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p("weekday"));
  return { a: Number(p("year")), m: Number(p("month")), d: Number(p("day")), semana };
}

export function acharPeriodo(
  pergunta: string,
  agora = new Date(),
  fuso = "America/Sao_Paulo",
): Periodo | null {
  const t = semAcento(pergunta);
  const h = hojeNoFuso(agora, fuso);
  const hoje = dia(h.a, h.m, h.d);
  // O ano do mês sem ano: o mais recente que já começou.
  const anoDoMes = (m: number) => (m > h.m ? h.a - 1 : h.a);
  const mesInteiro = (a: number, m: number) => ({ de: dia(a, m, 1), ate: dia(a, m, ultimoDia(a, m)) });

  const regras: [RegExp, (r: RegExpExecArray) => { de: string; ate: string } | null][] = [
    [
      new RegExp(`\\b(?:de|entre) ${MES}(?: de (\\d{4}))? (?:a|ate|e) ${MES}(?: de (\\d{4}))?\\b`),
      (r) => {
        const m1 = MESES.indexOf(r[1] as string) + 1;
        const m2 = MESES.indexOf(r[3] as string) + 1;
        const a2 = r[4] ? Number(r[4]) : r[2] ? Number(r[2]) : anoDoMes(m2);
        const a1 = r[2] ? Number(r[2]) : m1 <= m2 ? a2 : a2 - 1;
        return { de: dia(a1, m1, 1), ate: dia(a2, m2, ultimoDia(a2, m2)) };
      },
    ],
    [
      /\b(?:nos )?ultimos (\d{1,3}) dias\b/,
      (r) => {
        const n = Math.max(1, Number(r[1]));
        const x = deslocar(h.a, h.m, h.d, -(n - 1));
        return { de: dia(x.a, x.m, x.d), ate: hoje };
      },
    ],
    [
      /\bsemana passada\b/,
      () => {
        const seg = deslocar(h.a, h.m, h.d, -h.semana - 7);
        const dom = deslocar(seg.a, seg.m, seg.d, 6);
        return { de: dia(seg.a, seg.m, seg.d), ate: dia(dom.a, dom.m, dom.d) };
      },
    ],
    [
      /\b(?:n?esta|n?essa) semana\b/,
      () => {
        const seg = deslocar(h.a, h.m, h.d, -h.semana);
        return { de: dia(seg.a, seg.m, seg.d), ate: hoje };
      },
    ],
    [
      /\bmes passado\b/,
      () => {
        const x = deslocar(h.a, h.m, 1, -1);
        return mesInteiro(x.a, x.m);
      },
    ],
    [/\b(?:n?este|n?esse) mes\b/, () => ({ de: dia(h.a, h.m, 1), ate: hoje })],
    [/\bano passado\b/, () => ({ de: dia(h.a - 1, 1, 1), ate: dia(h.a - 1, 12, 31) })],
    [/\b(?:n?este|n?esse) ano\b/, () => ({ de: dia(h.a, 1, 1), ate: hoje })],
    [
      /\bontem\b/,
      () => {
        const x = deslocar(h.a, h.m, h.d, -1);
        const o = dia(x.a, x.m, x.d);
        return { de: o, ate: o };
      },
    ],
    [/\bhoje\b/, () => ({ de: hoje, ate: hoje })],
    [
      /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/,
      (r) => {
        const d = Number(r[1]);
        const m = Number(r[2]);
        if (m < 1 || m > 12 || d < 1) return null;
        const a = r[3] ? Number(r[3]) : m > h.m || (m === h.m && d > h.d) ? h.a - 1 : h.a;
        if (d > ultimoDia(a, m)) return null;
        return { de: dia(a, m, d), ate: dia(a, m, d) };
      },
    ],
    [
      new RegExp(`\\b${MES} de (\\d{4})\\b`),
      (r) => mesInteiro(Number(r[2]), MESES.indexOf(r[1] as string) + 1),
    ],
    [
      new RegExp(`\\b(?:em|no mes de|durante) ${MES}\\b`),
      (r) => {
        const m = MESES.indexOf(r[1] as string) + 1;
        return mesInteiro(anoDoMes(m), m);
      },
    ],
    [
      /\b(?:em|no ano de|durante) (20\d{2})\b/,
      (r) => ({ de: dia(Number(r[1]), 1, 1), ate: dia(Number(r[1]), 12, 31) }),
    ],
  ];

  for (const [re, fazer] of regras) {
    const r = re.exec(t);
    if (!r) continue;
    const p = fazer(r);
    if (!p) continue;
    // Tira o trecho da pergunta original (mesmo comprimento: só os acentos mudaram).
    const resto = `${pergunta.slice(0, r.index)} ${pergunta.slice(r.index + r[0].length)}`
      .replace(/\s+/g, " ")
      .replace(/\s+([?.!,])/g, "$1")
      .trim();
    return { ...p, resto };
  }
  return null;
}
