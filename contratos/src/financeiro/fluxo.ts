/**
 * Transferências, saldos e fluxo de caixa (M10-03, decisão 0086).
 *
 * Regras:
 * 1. Transferência: sai de uma conta e entra em outra da mesma moeda. Não é receita nem despesa; muda o saldo das
 *    duas e some no saldo consolidado. A errada é estornada com motivo (fica, marcada).
 * 2. Saldo de uma conta: o saldo inicial (no começo do dia dele) mais as baixas e as transferências desse dia em
 *    diante, sem as estornadas. O consolidado soma as contas por moeda, sem converter.
 * 3. Fluxo de caixa: o realizado vem das baixas e das transferências até hoje; o previsto, do que falta pagar dos
 *    lançamentos em aberto, de hoje em diante (o atrasado conta como previsto para hoje). O saldo projetado de cada
 *    período é o do fim dele, e o período em que fica negativo é destacado.
 * 4. Filtrado por conta, o fluxo usa o saldo e as transferências daquela conta e os lançamentos previstos nela.
 *    Filtrado por centro de custo, mostra só as entradas e saídas do centro, sem saldo (as contas não são de um
 *    centro).
 * 5. Tudo aqui é dado sensível do financeiro: só para quem pode ver saldos. Valores nunca vão à auditoria.
 */
import { type Static, Type } from "typebox";
import { Moeda } from "../catalogo/catalogo.ts";
import { conferir, DataHora, Dia, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { SaldoEmCentavos, SituacaoDaConta, TipoDeContaFinanceira } from "./financeiro.ts";

const Centavos = Type.Integer({ minimum: 1, maximum: 1_000_000_000_000, description: "Valor em centavos." });
const CentavosOuZero = Type.Integer({ minimum: 0, description: "Valor em centavos." });

// ---------- Transferências ----------

export const Transferencia = Type.Object(
  {
    id: Id,
    contaDeSaidaId: Id,
    contaDeEntradaId: Id,
    valorCentavos: Centavos,
    moeda: Moeda,
    feitaEm: Dia,
    descricao: OuNulo(Type.String({ maxLength: 300 })),
    feitaPor: Id,
    registradaEm: DataHora,
    estornadaEm: OuNulo(DataHora),
    motivoDoEstorno: OuNulo(Type.String({ maxLength: 500 })),
  },
  { additionalProperties: false, description: "Uma transferência entre duas contas da mesma moeda." },
);
export type Transferencia = Static<typeof Transferencia>;

/** Registrar uma transferência. A moeda é a das contas (as duas precisam ter a mesma). */
export const PedidoDeTransferencia = Type.Object(
  {
    contaDeSaidaId: Id,
    contaDeEntradaId: Id,
    valorCentavos: Centavos,
    feitaEm: Dia,
    descricao: Type.Optional(OuNulo(Texto(300, "Para que foi (opcional)."))),
  },
  { additionalProperties: false },
);
export type PedidoDeTransferencia = Static<typeof PedidoDeTransferencia>;

function contasDiferentes(p: { contaDeSaidaId?: string; contaDeEntradaId?: string }): Problema[] {
  return p.contaDeSaidaId && p.contaDeSaidaId === p.contaDeEntradaId
    ? [{ caminho: "/contaDeEntradaId", mensagem: "escolha uma conta de entrada diferente da de saída" }]
    : [];
}

export function conferirPedidoDeTransferencia(valor: unknown) {
  return conferir(PedidoDeTransferencia, valor, [contasDiferentes]);
}

export const PedidoDeEstornoDaTransferencia = Type.Object(
  { motivo: Texto(500, "Por que a transferência está sendo estornada.") },
  { additionalProperties: false },
);
export type PedidoDeEstornoDaTransferencia = Static<typeof PedidoDeEstornoDaTransferencia>;

export const FiltroDeTransferencias = Type.Object(
  {
    de: Type.Optional(Dia),
    ate: Type.Optional(Dia),
    contaId: Type.Optional(Id),
  },
  { additionalProperties: false },
);
export type FiltroDeTransferencias = Static<typeof FiltroDeTransferencias>;

// ---------- Saldos ----------

/** O saldo de uma conta hoje (regra 2). */
export const SaldoDaConta = Type.Object(
  {
    contaId: Id,
    nome: Type.String(),
    tipo: TipoDeContaFinanceira,
    moeda: Moeda,
    situacao: SituacaoDaConta,
    saldoCentavos: SaldoEmCentavos,
  },
  { additionalProperties: false },
);
export type SaldoDaConta = Static<typeof SaldoDaConta>;

export const SaldoConsolidado = Type.Object(
  { moeda: Moeda, saldoCentavos: SaldoEmCentavos },
  { additionalProperties: false, description: "A soma das contas de uma moeda, sem converter." },
);
export type SaldoConsolidado = Static<typeof SaldoConsolidado>;

// ---------- Fluxo de caixa ----------

export const AGRUPAMENTOS_DO_FLUXO = ["dia", "semana", "mes"] as const;
export const AgrupamentoDoFluxo = Type.Enum(AGRUPAMENTOS_DO_FLUXO, {
  description: "dia, semana (de segunda a domingo) ou mes.",
});
export type AgrupamentoDoFluxo = Static<typeof AgrupamentoDoFluxo>;

export const NOMES_DOS_AGRUPAMENTOS: Record<AgrupamentoDoFluxo, string> = {
  dia: "Por dia",
  semana: "Por semana",
  mes: "Por mês",
};

/** Até quantos períodos um fluxo mostra (por dia, pouco mais de um ano). */
export const MAXIMO_DE_PERIODOS_DO_FLUXO = 400;

/** Sem período, o fluxo vai do começo do mês passado ao fim do mês que vem, por semana. */
export const FiltroDoFluxoDeCaixa = Type.Object(
  {
    de: Type.Optional(Dia),
    ate: Type.Optional(Dia),
    agrupar: Type.Optional(AgrupamentoDoFluxo),
    contaId: Type.Optional(Id),
    centroDeCustoId: Type.Optional(Id),
  },
  { additionalProperties: false },
);
export type FiltroDoFluxoDeCaixa = Static<typeof FiltroDoFluxoDeCaixa>;

export const PeriodoDoFluxo = Type.Object(
  {
    inicio: Dia,
    fim: Dia,
    entradasRealizadasCentavos: CentavosOuZero,
    saidasRealizadasCentavos: CentavosOuZero,
    entradasPrevistasCentavos: CentavosOuZero,
    saidasPrevistasCentavos: CentavosOuZero,
    transferenciasCentavos: Type.Integer({
      description: "Transferências do período (entrou menos saiu). No consolidado, quase sempre zero.",
    }),
    saldoFinalCentavos: Type.Integer({
      description: "Saldo no fim do período: realizado até hoje e previsto depois.",
    }),
    negativo: Type.Boolean({ description: "Se o saldo do fim do período fica negativo." }),
  },
  { additionalProperties: false },
);
export type PeriodoDoFluxo = Static<typeof PeriodoDoFluxo>;

export const FluxoDaMoeda = Type.Object(
  {
    moeda: Moeda,
    saldoInicialCentavos: Type.Integer({ description: "Saldo no começo do primeiro período." }),
    periodos: Type.Array(PeriodoDoFluxo),
    primeiroNegativo: OuNulo(Dia),
  },
  { additionalProperties: false },
);
export type FluxoDaMoeda = Static<typeof FluxoDaMoeda>;

export const FluxoDeCaixa = Type.Object(
  {
    de: Dia,
    ate: Dia,
    agrupar: AgrupamentoDoFluxo,
    hoje: Dia,
    comSaldo: Type.Boolean({
      description: "Falso quando filtrado por centro de custo (só entradas e saídas).",
    }),
    moedas: Type.Array(FluxoDaMoeda),
    saldos: Type.Array(SaldoDaConta),
    consolidado: Type.Array(SaldoConsolidado),
  },
  { additionalProperties: false, description: "O fluxo de caixa realizado e previsto, por moeda." },
);
export type FluxoDeCaixa = Static<typeof FluxoDeCaixa>;

// ---------- Cálculos de datas ----------

const MS_DO_DIA = 86_400_000;

function paraData(dia: string): Date {
  return new Date(`${dia}T00:00:00Z`);
}

function paraDia(data: Date): string {
  return data.toISOString().slice(0, 10);
}

/** Soma dias a um dia AAAA-MM-DD. */
export function somarDiasAoDia(dia: string, dias: number): string {
  return paraDia(new Date(paraData(dia).getTime() + dias * MS_DO_DIA));
}

/** O período padrão: do começo do mês passado ao fim do mês que vem. */
export function periodoPadraoDoFluxo(hoje: string): { de: string; ate: string } {
  const d = paraData(hoje);
  const de = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  const ate = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 0));
  return { de: paraDia(de), ate: paraDia(ate) };
}

/** Os períodos entre de e ate (inclusive), cortados nas pontas. A semana vai de segunda a domingo. */
export function periodosDoFluxo(
  de: string,
  ate: string,
  agrupar: AgrupamentoDoFluxo,
): { inicio: string; fim: string }[] {
  const periodos: { inicio: string; fim: string }[] = [];
  let inicio = paraData(de);
  const ultimo = paraData(ate);
  while (inicio <= ultimo && periodos.length <= MAXIMO_DE_PERIODOS_DO_FLUXO) {
    let fim: Date;
    if (agrupar === "dia") fim = inicio;
    else if (agrupar === "semana") {
      const diaDaSemana = (inicio.getUTCDay() + 6) % 7; // segunda = 0
      fim = new Date(inicio.getTime() + (6 - diaDaSemana) * MS_DO_DIA);
    } else fim = new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth() + 1, 0));
    if (fim > ultimo) fim = ultimo;
    periodos.push({ inicio: paraDia(inicio), fim: paraDia(fim) });
    inicio = new Date(fim.getTime() + MS_DO_DIA);
  }
  return periodos;
}

/** Quantos períodos o filtro daria (para recusar antes de calcular). */
export function contarPeriodosDoFluxo(de: string, ate: string, agrupar: AgrupamentoDoFluxo): number {
  return periodosDoFluxo(de, ate, agrupar).length;
}

// ---------- Exportação ----------

function centavosNoCsv(centavos: number): string {
  const sinal = centavos < 0 ? "-" : "";
  const abs = Math.abs(centavos);
  return `${sinal}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

/**
 * O fluxo em CSV para planilhas brasileiras: separado por ponto e vírgula, vírgula nos centavos, uma linha por
 * período e moeda.
 */
export function fluxoEmCsv(fluxo: FluxoDeCaixa): string {
  const cabecalho = [
    "Moeda",
    "Início",
    "Fim",
    "Entradas realizadas",
    "Saídas realizadas",
    "Entradas previstas",
    "Saídas previstas",
    "Transferências",
    fluxo.comSaldo ? "Saldo no fim" : "Resultado acumulado",
  ];
  const linhas = [cabecalho.join(";")];
  for (const m of fluxo.moedas)
    for (const p of m.periodos)
      linhas.push(
        [
          m.moeda,
          p.inicio,
          p.fim,
          centavosNoCsv(p.entradasRealizadasCentavos),
          centavosNoCsv(p.saidasRealizadasCentavos),
          centavosNoCsv(p.entradasPrevistasCentavos),
          centavosNoCsv(p.saidasPrevistasCentavos),
          centavosNoCsv(p.transferenciasCentavos),
          centavosNoCsv(p.saldoFinalCentavos),
        ].join(";"),
      );
  return `${linhas.join("\r\n")}\r\n`;
}
