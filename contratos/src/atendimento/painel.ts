/**
 * O painel do atendimento (M11-12, decisão 0115): os chamados em andamento por situação e por fila, os que estão perto
 * do prazo e os estourados, o tempo médio da primeira resposta e da solução (em minutos de horário de atendimento; a
 * solução sem as pausas, pelo relógio do prazo), os chamados por categoria e a satisfação média, no geral e por pessoa
 * e agente, no período. Só leitura, no alcance de quem vê. A exportação em CSV sai do mesmo painel (`painelEmCsv`).
 */
import { type Static, Type } from "typebox";
import { Id, OuNulo } from "../comum.ts";
import { SituacaoDoChamado } from "./chamados.ts";

export const DIAS_DO_PAINEL_PADRAO = 30;
export const MAXIMO_DE_DIAS_DO_PAINEL = 365;

const Nome = Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false });
const Minutos = OuNulo(
  Type.Number({ description: "Média em minutos de horário de atendimento (nula sem dados)." }),
);

export const FiltroDoPainel = Type.Object(
  {
    dias: Type.Optional(
      Type.Integer({
        minimum: 1,
        maximum: MAXIMO_DE_DIAS_DO_PAINEL,
        description: "O período: os últimos N dias (padrão 30).",
      }),
    ),
    filaId: Type.Optional(Id),
    pessoaId: Type.Optional(Id),
    agenteId: Type.Optional(Id),
  },
  { additionalProperties: false },
);
export type FiltroDoPainel = Static<typeof FiltroDoPainel>;

/** Uma linha por pessoa ou agente que atendeu. */
export const AtendimentoDeQuem = Type.Object(
  {
    pessoa: OuNulo(Nome),
    agente: OuNulo(Nome),
    /** Em andamento agora (não resolvidos nem fechados). */
    emAndamento: Type.Integer(),
    /** Resolvidos no período. */
    resolvidos: Type.Integer(),
    minutosAtePrimeiraResposta: Minutos,
    minutosAteSolucao: Minutos,
    /** Pesquisas respondidas no período e a média das notas. */
    respondidas: Type.Integer(),
    media: OuNulo(Type.Number()),
  },
  { additionalProperties: false },
);
export type AtendimentoDeQuem = Static<typeof AtendimentoDeQuem>;

export const PainelDoAtendimento = Type.Object(
  {
    dias: Type.Integer(),
    emAndamentoPorSituacao: Type.Array(
      Type.Object(
        { situacao: SituacaoDoChamado, quantidade: Type.Integer() },
        { additionalProperties: false },
      ),
    ),
    emAndamentoPorFila: Type.Array(
      Type.Object({ fila: OuNulo(Nome), quantidade: Type.Integer() }, { additionalProperties: false }),
    ),
    /** Em andamento, já no aviso de "perto do prazo" e ainda dentro dele. */
    vencendo: Type.Integer(),
    /** Em andamento com o prazo da resposta ou da solução estourado. */
    estourados: Type.Integer(),
    /** Abertos e resolvidos no período. */
    abertos: Type.Integer(),
    resolvidos: Type.Integer(),
    minutosAtePrimeiraResposta: Minutos,
    minutosAteSolucao: Minutos,
    porCategoria: Type.Array(
      Type.Object({ categoria: OuNulo(Nome), quantidade: Type.Integer() }, { additionalProperties: false }),
    ),
    satisfacao: Type.Object(
      { respondidas: Type.Integer(), media: OuNulo(Type.Number()) },
      { additionalProperties: false },
    ),
    porQuem: Type.Array(AtendimentoDeQuem),
  },
  { additionalProperties: false },
);
export type PainelDoAtendimento = Static<typeof PainelDoAtendimento>;

/** Os minutos para ler: "45 min", "3 h 20 min", "2 d 4 h" (um dia de 24 horas). */
export function tempoParaMostrar(minutos: number | null): string {
  if (minutos === null) return "sem dados";
  const m = Math.round(minutos);
  if (m < 60) return `${m} min`;
  if (m < 24 * 60) {
    const resto = m % 60;
    return resto ? `${Math.floor(m / 60)} h ${resto} min` : `${Math.floor(m / 60)} h`;
  }
  const horas = Math.floor((m % (24 * 60)) / 60);
  return horas ? `${Math.floor(m / (24 * 60))} d ${horas} h` : `${Math.floor(m / (24 * 60))} d`;
}

const celula = (x: string | number | null) => {
  if (x === null) return "";
  const t = String(x);
  return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
const numero = (x: number | null) => (x === null ? "" : String(Math.round(x * 10) / 10).replace(".", ","));

/** O painel em CSV (separado por ponto e vírgula, para o Excel em português): uma linha por pessoa ou agente. */
export function painelEmCsv(p: PainelDoAtendimento): string {
  const linhas = [
    [
      "Pessoa",
      "Agente",
      "Em andamento",
      `Resolvidos (${p.dias} dias)`,
      "Primeira resposta (min úteis)",
      "Solução (min úteis)",
      "Pesquisas respondidas",
      "Satisfação média",
    ].join(";"),
  ];
  for (const q of p.porQuem)
    linhas.push(
      [
        celula(q.pessoa?.nome ?? null),
        celula(q.agente?.nome ?? null),
        q.emAndamento,
        q.resolvidos,
        numero(q.minutosAtePrimeiraResposta),
        numero(q.minutosAteSolucao),
        q.respondidas,
        numero(q.media),
      ].join(";"),
    );
  linhas.push(
    [
      "Total",
      "",
      p.emAndamentoPorSituacao.reduce((s, x) => s + x.quantidade, 0),
      p.resolvidos,
      numero(p.minutosAtePrimeiraResposta),
      numero(p.minutosAteSolucao),
      p.satisfacao.respondidas,
      numero(p.satisfacao.media),
    ].join(";"),
  );
  return `${linhas.join("\r\n")}\r\n`;
}
