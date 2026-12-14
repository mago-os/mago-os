/**
 * Filas, categorias, prazos (SLA) e horário do atendimento (M11-02, decisão 0103).
 *
 * Regras:
 * 1. Fila: um grupo de pessoas (e agentes) que atende um tipo de chamado, com um gestor. Toda empresa tem uma fila
 *    padrão (criada sozinha quando falta), e toda fila tem ao menos uma pessoa: não se tira a última.
 * 2. Distribuição: "manual" (o chamado fica na fila, com quem cuida dela, até alguém pegar) ou "rodízio" (vai para a
 *    pessoa disponível da fila que recebeu há mais tempo). Quem marcou "fora" ou está de férias fica de fora do
 *    rodízio. Sem ninguém disponível, o chamado fica na fila, como no manual (nada sem dono, regra 13).
 * 3. Categoria: uma árvore curta (no máximo dois níveis, ex.: Financeiro > Segunda via), cada uma com a fila e a
 *    prioridade padrão.
 * 4. Prazos: da primeira resposta e da solução, em minutos de horário de atendimento, por prioridade e, se quiser, por
 *    categoria ou contrato (o mais específico vale: contrato, depois categoria, depois o geral; sem regra, os padrões).
 * 5. O relógio conta só no horário de atendimento da empresa (dias, horas e feriados) e para em "esperando o
 *    cliente", "esperando terceiros" e "resolvido". O aviso de "perto de estourar" sai a 80% do prazo (a empresa
 *    escolhe) ao responsável; o estouro, ao responsável e ao gestor da área atendimento.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Dia, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { PrioridadeDoChamado } from "./chamados.ts";

const Nome = Texto(80, "Nome.");
const Referencia = Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false });

export const DISTRIBUICOES_DA_FILA = ["manual", "rodizio"] as const;
export const DistribuicaoDaFila = Type.Enum(DISTRIBUICOES_DA_FILA, {
  description: "manual (quem pegar primeiro) ou rodizio (entre as pessoas disponíveis da fila).",
});
export type DistribuicaoDaFila = Static<typeof DistribuicaoDaFila>;

export const MAXIMO_DE_FILAS = 50;
export const MAXIMO_DE_MEMBROS_DA_FILA = 200;
export const MAXIMO_DE_CATEGORIAS = 200;
export const MAXIMO_DE_REGRAS_DE_PRAZO = 400;
export const MAXIMO_DE_FERIADOS = 200;

/** Uma pessoa ou um agente da fila. Só as pessoas entram no rodízio. */
export const MembroDaFila = Type.Object(
  {
    pessoa: OuNulo(Referencia),
    agente: OuNulo(Referencia),
    /** A pessoa marcou "fora" (fora do horário dela ou ocupada): não recebe pelo rodízio. */
    disponivel: Type.Boolean(),
    /** De férias até este dia (inclusive): não recebe pelo rodízio. */
    ausenteAte: OuNulo(Dia),
    /** Quando recebeu o último chamado pelo rodízio. */
    ultimoChamadoEm: OuNulo(DataHora),
  },
  { additionalProperties: false },
);
export type MembroDaFila = Static<typeof MembroDaFila>;

export const Fila = Type.Object(
  {
    id: Id,
    nome: Nome,
    gestor: OuNulo(Referencia),
    distribuicao: DistribuicaoDaFila,
    padrao: Type.Boolean(),
    membros: Type.Array(MembroDaFila, { maxItems: MAXIMO_DE_MEMBROS_DA_FILA }),
    criadaEm: DataHora,
  },
  { additionalProperties: false, description: "Uma fila do atendimento." },
);
export type Fila = Static<typeof Fila>;

/** Criar ou mudar uma fila: os membros vêm inteiros (a lista substitui a anterior). */
export const PedidoDeFila = Type.Object(
  {
    nome: Nome,
    gestorPessoaId: Type.Optional(OuNulo(Id)),
    distribuicao: Type.Optional(DistribuicaoDaFila),
    padrao: Type.Optional(Type.Literal(true, { description: "Passa a ser a fila padrão da empresa." })),
    pessoaIds: Type.Array(Id, { minItems: 1, maxItems: MAXIMO_DE_MEMBROS_DA_FILA, uniqueItems: true }),
    agenteIds: Type.Optional(Type.Array(Id, { maxItems: 50, uniqueItems: true })),
  },
  { additionalProperties: false },
);
export type PedidoDeFila = Static<typeof PedidoDeFila>;

export function conferirPedidoDeFila(valor: unknown) {
  return conferir(PedidoDeFila, valor);
}

/** A pessoa marca a própria disponibilidade nas filas (ou o gestor marca por ela). */
export const PedidoDeDisponibilidade = Type.Object(
  {
    disponivel: Type.Boolean(),
    ausenteAte: Type.Optional(OuNulo(Dia)),
  },
  { additionalProperties: false },
);
export type PedidoDeDisponibilidade = Static<typeof PedidoDeDisponibilidade>;

export const CategoriaDeChamado = Type.Object(
  {
    id: Id,
    nome: Nome,
    /** A categoria de cima (nula na de primeiro nível). */
    paiId: OuNulo(Id),
    /** "Financeiro > Segunda via". */
    caminho: Type.String(),
    fila: OuNulo(Referencia),
    prioridadePadrao: OuNulo(PrioridadeDoChamado),
    ativa: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type CategoriaDeChamado = Static<typeof CategoriaDeChamado>;

export const PedidoDeCategoriaDeChamado = Type.Object(
  {
    nome: Nome,
    paiId: Type.Optional(OuNulo(Id)),
    filaId: Type.Optional(OuNulo(Id)),
    prioridadePadrao: Type.Optional(OuNulo(PrioridadeDoChamado)),
    ativa: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type PedidoDeCategoriaDeChamado = Static<typeof PedidoDeCategoriaDeChamado>;

/** Até 30 dias úteis de 24 horas: um teto só para barrar erro de digitação. */
const MINUTOS_MAXIMOS = 30 * 24 * 60;
const Minutos = (descricao: string) =>
  OuNulo(Type.Integer({ minimum: 1, maximum: MINUTOS_MAXIMOS, description: descricao }));

export const RegraDePrazo = Type.Object(
  {
    id: Id,
    prioridade: PrioridadeDoChamado,
    categoria: OuNulo(Referencia),
    contrato: OuNulo(Referencia),
    minutosParaResponder: Minutos(
      "Prazo da primeira resposta, em minutos de horário de atendimento (nulo: sem prazo).",
    ),
    minutosParaResolver: Minutos("Prazo da solução, em minutos de horário de atendimento (nulo: sem prazo)."),
  },
  { additionalProperties: false },
);
export type RegraDePrazo = Static<typeof RegraDePrazo>;

export const PedidoDeRegraDePrazo = Type.Object(
  {
    prioridade: PrioridadeDoChamado,
    categoriaId: Type.Optional(OuNulo(Id)),
    contratoId: Type.Optional(OuNulo(Id)),
    minutosParaResponder: Minutos("Prazo da primeira resposta."),
    minutosParaResolver: Minutos("Prazo da solução."),
  },
  { additionalProperties: false },
);
export type PedidoDeRegraDePrazo = Static<typeof PedidoDeRegraDePrazo>;

export function conferirPedidoDeRegraDePrazo(valor: unknown) {
  return conferir(PedidoDeRegraDePrazo, valor, [
    (p): Problema[] =>
      p.categoriaId && p.contratoId
        ? [{ caminho: "/contratoId", mensagem: "escolha a categoria ou o contrato, não os dois" }]
        : [],
  ]);
}

/** Os prazos quando a empresa não tem regra para a prioridade (em minutos de horário de atendimento). */
export const PRAZOS_PADRAO: Record<
  Static<typeof PrioridadeDoChamado>,
  { minutosParaResponder: number; minutosParaResolver: number }
> = {
  urgente: { minutosParaResponder: 60, minutosParaResolver: 4 * 60 },
  alta: { minutosParaResponder: 2 * 60, minutosParaResolver: 8 * 60 },
  normal: { minutosParaResponder: 4 * 60, minutosParaResolver: 3 * 8 * 60 },
  baixa: { minutosParaResponder: 8 * 60, minutosParaResolver: 5 * 8 * 60 },
};

const Hora = Type.String({ pattern: "^([01]\\d|2[0-3]):[0-5]\\d$|^24:00$", description: "HH:MM." });
const Intervalo = Type.Tuple([Hora, Hora], { description: "Do início ao fim (HH:MM)." });

/**
 * O horário de atendimento: para cada dia da semana ("0" domingo a "6" sábado), os intervalos. Dia que não aparece (ou
 * com a lista vazia) não conta.
 */
export const HorarioDeAtendimento = Type.Record(
  Type.String({ pattern: "^[0-6]$" }),
  Type.Array(Intervalo, { maxItems: 4 }),
);
export type HorarioDeAtendimento = Static<typeof HorarioDeAtendimento>;

/** Segunda a sexta, das 8h às 18h. */
export const HORARIO_PADRAO: HorarioDeAtendimento = {
  "1": [["08:00", "18:00"]],
  "2": [["08:00", "18:00"]],
  "3": [["08:00", "18:00"]],
  "4": [["08:00", "18:00"]],
  "5": [["08:00", "18:00"]],
};

/** Confere o horário: intervalos com o fim depois do início, sem se cruzar, e ao menos um na semana. */
export function problemasDoHorario(h: HorarioDeAtendimento, caminho = "/horario"): Problema[] {
  const problemas: Problema[] = [];
  let algum = false;
  for (const [dia, intervalos] of Object.entries(h)) {
    const ordenados = [...intervalos].sort((a, b) => a[0].localeCompare(b[0]));
    let fimAnterior = "00:00";
    for (const [inicio, fim] of ordenados) {
      if (fim <= inicio)
        problemas.push({ caminho: `${caminho}/${dia}`, mensagem: "o fim precisa ser depois do início" });
      if (inicio < fimAnterior)
        problemas.push({ caminho: `${caminho}/${dia}`, mensagem: "os intervalos se cruzam" });
      fimAnterior = fim;
      algum = true;
    }
  }
  if (!algum) problemas.push({ caminho, mensagem: "marque ao menos um horário na semana" });
  return problemas;
}

export const Feriado = Type.Object({ id: Id, dia: Dia, nome: Nome }, { additionalProperties: false });
export type Feriado = Static<typeof Feriado>;

export const PedidoDeFeriado = Type.Object({ dia: Dia, nome: Nome }, { additionalProperties: false });
export type PedidoDeFeriado = Static<typeof PedidoDeFeriado>;

/** Trazer os feriados nacionais do Brasil de um ano (os que já estão cadastrados ficam como estão). */
export const PedidoDeFeriadosNacionais = Type.Object(
  { ano: Type.Integer({ minimum: 2020, maximum: 2100 }) },
  { additionalProperties: false },
);
export type PedidoDeFeriadosNacionais = Static<typeof PedidoDeFeriadosNacionais>;

/** A ferramenta ver_filas_do_atendimento (M11-02): sem entrada. */
export const EntradaDeVerFilasDoAtendimento = Type.Object({}, { additionalProperties: false });

export const FilasDoAtendimento = Type.Object(
  {
    filas: Type.Array(Fila, { maxItems: MAXIMO_DE_FILAS }),
    categorias: Type.Array(CategoriaDeChamado, { maxItems: MAXIMO_DE_CATEGORIAS }),
  },
  { additionalProperties: false },
);
export type FilasDoAtendimento = Static<typeof FilasDoAtendimento>;

/** O horário de atendimento e o aviso de "perto de estourar". */
export const HorarioDoAtendimento = Type.Object(
  {
    horario: HorarioDeAtendimento,
    percentualDoAviso: Type.Integer({
      minimum: 50,
      maximum: 95,
      description: "Com quanto do prazo já gasto sai o aviso de perto de estourar (padrão 80).",
    }),
  },
  { additionalProperties: false },
);
export type HorarioDoAtendimento = Static<typeof HorarioDoAtendimento>;

export const PERCENTUAL_DO_AVISO_PADRAO = 80;

export function conferirHorarioDoAtendimento(valor: unknown) {
  return conferir(HorarioDoAtendimento, valor, [(p) => problemasDoHorario(p.horario)]);
}

/** Os feriados nacionais do Brasil (lei 662/1949, 6.802/1980 e 14.759/2023, e a Sexta-feira Santa). */
export function feriadosNacionais(ano: number): { dia: string; nome: string }[] {
  // Páscoa pelo algoritmo de Meeus/Jones/Butcher.
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const diaDaPascoa = ((h + l - 7 * m + 114) % 31) + 1;
  const sexta = new Date(Date.UTC(ano, mes - 1, diaDaPascoa - 2)).toISOString().slice(0, 10);
  const fixo = (mm: number, dd: number) =>
    `${ano}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  return [
    { dia: fixo(1, 1), nome: "Confraternização Universal" },
    { dia: sexta, nome: "Sexta-feira Santa" },
    { dia: fixo(4, 21), nome: "Tiradentes" },
    { dia: fixo(5, 1), nome: "Dia do Trabalho" },
    { dia: fixo(9, 7), nome: "Independência do Brasil" },
    { dia: fixo(10, 12), nome: "Nossa Senhora Aparecida" },
    { dia: fixo(11, 2), nome: "Finados" },
    { dia: fixo(11, 15), nome: "Proclamação da República" },
    { dia: fixo(11, 20), nome: "Dia Nacional de Zumbi e da Consciência Negra" },
    { dia: fixo(12, 25), nome: "Natal" },
  ].sort((x, y) => x.dia.localeCompare(y.dia));
}
