/**
 * Contas a pagar e a receber (M10-02, decisão 0085): lançamentos de receita e despesa, parcelas, baixas (com baixa
 * parcial e estorno) e comprovantes.
 *
 * Regras:
 * 1. "Atrasado" não é gravado: é um lançamento em aberto com o vencimento antes de hoje no fuso da empresa.
 * 2. Parcelas: N lançamentos ligados por um grupo, cada um com a própria baixa. "Esta e as seguintes" muda ou cancela
 *    a parcela e as de número maior ainda em aberto.
 * 3. Baixa: várias por lançamento. O lançamento fica pago quando o que foi pago (sem juros e multa, com o desconto)
 *    cobre o valor. O estorno, com motivo, marca a baixa e o lançamento volta a ficar em aberto.
 * 4. Nada é apagado de vez: o lançamento é cancelado com o motivo.
 * 6. Repetir todo mês (pergunta B do Sandro): o lançamento vira o primeiro de uma repetição, e a rotina gera os meses
 *    seguintes, até dois à frente, no mesmo dia (ou no último dia do mês menor). "Esta e as seguintes" num mês
 *    repetido muda também a repetição; parar de repetir encerra e pode cancelar os meses em aberto.
 * 5. Valores nunca vão à auditoria nem aos registros.
 */
import { type Static, Type } from "typebox";
import { Moeda } from "../catalogo/catalogo.ts";
import { conferir, DataHora, Dia, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { TipoDeCategoria } from "./financeiro.ts";

/** Situação gravada no banco. */
export const SITUACOES_GRAVADAS_DO_LANCAMENTO = ["em_aberto", "pago", "cancelado"] as const;
/** Situação mostrada: a gravada mais "atrasado" (em aberto e vencido). */
export const SITUACOES_DO_LANCAMENTO = ["em_aberto", "atrasado", "pago", "cancelado"] as const;
export const SituacaoDoLancamento = Type.Enum(SITUACOES_DO_LANCAMENTO, {
  description: "em_aberto, atrasado (em aberto e vencido), pago ou cancelado.",
});
export type SituacaoDoLancamento = Static<typeof SituacaoDoLancamento>;

export const NOMES_DAS_SITUACOES_DO_LANCAMENTO: Record<SituacaoDoLancamento, string> = {
  em_aberto: "Em aberto",
  atrasado: "Atrasado",
  pago: "Pago",
  cancelado: "Cancelado",
};

/** Máximo de parcelas de um lançamento. */
export const MAXIMO_DE_PARCELAS = 360;
/** Máximo de comprovantes por lançamento. */
export const MAXIMO_DE_COMPROVANTES = 10;
export const TAMANHO_MAXIMO_DO_COMPROVANTE = 26_214_400;
export const TIPOS_DE_COMPROVANTE = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const TipoDeComprovante = Type.Enum(TIPOS_DE_COMPROVANTE);
export type TipoDeComprovante = Static<typeof TipoDeComprovante>;

const Centavos = Type.Integer({ minimum: 1, maximum: 1_000_000_000_000, description: "Valor em centavos." });
const CentavosOuZero = Type.Integer({ minimum: 0, maximum: 1_000_000_000_000 });
/** Mês de competência no formato AAAA-MM. */
export const Competencia = Type.String({
  pattern: "^[0-9]{4}-(0[1-9]|1[0-2])$",
  description: "Mês, AAAA-MM.",
});
const Descricao = Texto(300, "O que é (ex.: Hospedagem de dezembro).");
const Observacoes = Type.String({ maxLength: 2000 });

export const Lancamento = Type.Object(
  {
    id: Id,
    tipo: TipoDeCategoria,
    descricao: Descricao,
    valorCentavos: Centavos,
    moeda: Moeda,
    vencimento: Dia,
    competencia: Competencia,
    categoriaId: OuNulo(Id),
    categoriaNome: OuNulo(Type.String()),
    centroDeCustoId: OuNulo(Id),
    contaId: OuNulo(Id),
    contatoId: OuNulo(Id),
    contatoNome: OuNulo(Type.String()),
    negocioId: OuNulo(Id),
    projetoId: OuNulo(Id),
    responsavelId: OuNulo(Id),
    responsavelNome: OuNulo(Type.String()),
    lancadoPorPessoaId: OuNulo(Id),
    lancadoPorAgenteId: OuNulo(Id),
    grupoDeParcelasId: OuNulo(Id),
    /** A repetição mensal que gerou o lançamento (repetir todo mês). */
    repeticaoId: OuNulo(Id),
    /** O contrato recorrente que lançou este período (M10-07). */
    contratoId: OuNulo(Id),
    parcela: OuNulo(Type.Integer()),
    deParcelas: OuNulo(Type.Integer()),
    observacoes: OuNulo(Observacoes),
    situacao: SituacaoDoLancamento,
    motivoDoCancelamento: OuNulo(Type.String()),
    pagoEm: OuNulo(Dia),
    /** Quanto do valor já foi pago (sem juros e multa, com o desconto), pelas baixas não estornadas. */
    quitadoCentavos: CentavosOuZero,
    criadoEm: DataHora,
    atualizadoEm: DataHora,
  },
  { additionalProperties: false, description: "Uma conta a pagar (despesa) ou a receber (receita)." },
);
export type Lancamento = Static<typeof Lancamento>;

export const Baixa = Type.Object(
  {
    id: Id,
    pagoEm: Dia,
    contaId: Id,
    valorPagoCentavos: Centavos,
    jurosCentavos: CentavosOuZero,
    multaCentavos: CentavosOuZero,
    descontoCentavos: CentavosOuZero,
    /** Quem deu a baixa; vazio na baixa automática (M10-04). */
    feitaPor: OuNulo(Id),
    /** O agente que deu a baixa, a pedido de feitaPor (M10-12). */
    feitaPorAgenteId: OuNulo(Id),
    /** A baixa veio sozinha, do aviso de pagamento do gateway (M10-04). */
    automatica: Type.Boolean(),
    feitaEm: DataHora,
    estornadaEm: OuNulo(DataHora),
    motivoDoEstorno: OuNulo(Type.String()),
  },
  { additionalProperties: false, description: "Um pagamento do lançamento." },
);
export type Baixa = Static<typeof Baixa>;

export const Comprovante = Type.Object(
  {
    id: Id,
    nome: Type.String(),
    tipo: TipoDeComprovante,
    tamanho: Type.Integer(),
    enviadoEm: DataHora,
  },
  { additionalProperties: false },
);
export type Comprovante = Static<typeof Comprovante>;

/** O lançamento com as baixas, os comprovantes e as outras parcelas do grupo. */
export const LancamentoCompleto = Type.Object(
  {
    lancamento: Lancamento,
    baixas: Type.Array(Baixa),
    comprovantes: Type.Array(Comprovante),
    parcelas: Type.Array(Lancamento),
  },
  { additionalProperties: false },
);
export type LancamentoCompleto = Static<typeof LancamentoCompleto>;

const ParcelaPropria = Type.Object(
  { valorCentavos: Centavos, vencimento: Dia },
  { additionalProperties: false },
);

/**
 * Lançar. Sem moeda, BRL; sem competência, o mês do vencimento; sem responsável, quem lançou. Com `parcelas` como
 * número, o valor é dividido em parcelas iguais (o resto dos centavos na primeira), uma por mês a partir do
 * vencimento; como lista, cada parcela tem o valor e o vencimento dela, e o valor é a soma.
 */
export const PedidoDeLancamento = Type.Object(
  {
    tipo: TipoDeCategoria,
    descricao: Descricao,
    valorCentavos: Centavos,
    moeda: Type.Optional(Moeda),
    vencimento: Dia,
    competencia: Type.Optional(Competencia),
    categoriaId: Type.Optional(OuNulo(Id)),
    centroDeCustoId: Type.Optional(OuNulo(Id)),
    contaId: Type.Optional(OuNulo(Id)),
    contatoId: Type.Optional(OuNulo(Id)),
    negocioId: Type.Optional(OuNulo(Id)),
    projetoId: Type.Optional(OuNulo(Id)),
    responsavelId: Type.Optional(OuNulo(Id)),
    observacoes: Type.Optional(OuNulo(Observacoes)),
    parcelas: Type.Optional(
      Type.Union([
        Type.Integer({ minimum: 2, maximum: MAXIMO_DE_PARCELAS }),
        Type.Array(ParcelaPropria, { minItems: 2, maxItems: MAXIMO_DE_PARCELAS }),
      ]),
    ),
    repetirTodoMes: Type.Optional(
      Type.Boolean({
        description:
          "Despesa ou receita fixa (aluguel, internet, assinatura): lança este mês e gera os seguintes sozinho, até parar de repetir. Não junta com parcelas.",
      }),
    ),
  },
  { additionalProperties: false },
);
export type PedidoDeLancamento = Static<typeof PedidoDeLancamento>;

/** O mesmo pedido, sem o tipo: lancar_despesa e lancar_receita já dizem qual é. */
export const PedidoDeLancamentoDoAgente = Type.Omit(PedidoDeLancamento, ["tipo"]);
export type PedidoDeLancamentoDoAgente = Static<typeof PedidoDeLancamentoDoAgente>;

function semDescricaoVazia(p: { descricao?: string }): Problema[] {
  return p.descricao !== undefined && p.descricao.trim() === ""
    ? [{ caminho: "/descricao", mensagem: "escreva a descrição" }]
    : [];
}

function parcelasSomamOValor(p: PedidoDeLancamento): Problema[] {
  if (!Array.isArray(p.parcelas)) return [];
  const soma = p.parcelas.reduce((t, x) => t + x.valorCentavos, 0);
  return soma === p.valorCentavos
    ? []
    : [{ caminho: "/parcelas", mensagem: "a soma das parcelas precisa ser igual ao valor" }];
}

function repetirSemParcelas(p: PedidoDeLancamento): Problema[] {
  return p.repetirTodoMes && p.parcelas !== undefined
    ? [{ caminho: "/repetirTodoMes", mensagem: "escolha parcelar ou repetir todo mês, não os dois" }]
    : [];
}

export function conferirPedidoDeLancamento(valor: unknown) {
  return conferir(PedidoDeLancamento, valor, [semDescricaoVazia, parcelasSomamOValor, repetirSemParcelas]);
}

export const APLICAR_EM = ["esta", "esta_e_as_seguintes"] as const;
export const AplicarEm = Type.Enum(APLICAR_EM, {
  description:
    "Numa parcela ou num mês repetido: só esta (padrão) ou esta e as seguintes ainda em aberto (no repetido, muda também os meses que ainda vão ser gerados).",
});

/** Mudar um lançamento em aberto. O vencimento só muda com "esta". */
export const PedidoDeMudarLancamento = Type.Object(
  {
    aplicarEm: Type.Optional(AplicarEm),
    descricao: Type.Optional(Descricao),
    valorCentavos: Type.Optional(Centavos),
    vencimento: Type.Optional(Dia),
    competencia: Type.Optional(Competencia),
    categoriaId: Type.Optional(OuNulo(Id)),
    centroDeCustoId: Type.Optional(OuNulo(Id)),
    contaId: Type.Optional(OuNulo(Id)),
    contatoId: Type.Optional(OuNulo(Id)),
    negocioId: Type.Optional(OuNulo(Id)),
    projetoId: Type.Optional(OuNulo(Id)),
    responsavelId: Type.Optional(OuNulo(Id)),
    observacoes: Type.Optional(OuNulo(Observacoes)),
  },
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarLancamento = Static<typeof PedidoDeMudarLancamento>;

function vencimentoSoNestaParcela(p: PedidoDeMudarLancamento): Problema[] {
  return p.aplicarEm === "esta_e_as_seguintes" && p.vencimento !== undefined
    ? [{ caminho: "/vencimento", mensagem: "o vencimento muda uma parcela por vez" }]
    : [];
}

function algumaMudanca(p: PedidoDeMudarLancamento): Problema[] {
  const { aplicarEm: _a, ...resto } = p;
  return Object.keys(resto).length === 0 ? [{ caminho: "", mensagem: "diga o que muda" }] : [];
}

export function conferirPedidoDeMudarLancamento(valor: unknown) {
  return conferir(PedidoDeMudarLancamento, valor, [
    semDescricaoVazia,
    vencimentoSoNestaParcela,
    algumaMudanca,
  ]);
}

export const PedidoDeCancelarLancamento = Type.Object(
  { motivo: Texto(500, "Por que está sendo cancelado."), aplicarEm: Type.Optional(AplicarEm) },
  { additionalProperties: false },
);
export type PedidoDeCancelarLancamento = Static<typeof PedidoDeCancelarLancamento>;

/**
 * Dar baixa. Sem valor pago, vale o que falta, mais juros e multa, menos o desconto. A conta é da moeda do
 * lançamento; sem conta, a prevista no lançamento.
 */
export const PedidoDeBaixa = Type.Object(
  {
    pagoEm: Dia,
    contaId: Type.Optional(Id),
    valorPagoCentavos: Type.Optional(Centavos),
    jurosCentavos: Type.Optional(CentavosOuZero),
    multaCentavos: Type.Optional(CentavosOuZero),
    descontoCentavos: Type.Optional(CentavosOuZero),
  },
  { additionalProperties: false },
);
export type PedidoDeBaixa = Static<typeof PedidoDeBaixa>;

export const PedidoDeEstorno = Type.Object(
  { motivo: Texto(500, "Por que a baixa está sendo estornada.") },
  { additionalProperties: false },
);
export type PedidoDeEstorno = Static<typeof PedidoDeEstorno>;

export const PedidoDeComprovante = Type.Object(
  {
    nome: Texto(200, "Nome do arquivo."),
    tipo: TipoDeComprovante,
    arquivo: Type.String({ minLength: 4, description: "O arquivo em base64 (até 25 MB)." }),
  },
  { additionalProperties: false },
);
export type PedidoDeComprovante = Static<typeof PedidoDeComprovante>;

export const FiltroDeLancamentos = Type.Object(
  {
    tipo: Type.Optional(TipoDeCategoria),
    situacoes: Type.Optional(Type.Array(SituacaoDoLancamento, { maxItems: 4 })),
    de: Type.Optional(Dia),
    ate: Type.Optional(Dia),
    categoriaId: Type.Optional(Id),
    centroDeCustoId: Type.Optional(Id),
    contatoId: Type.Optional(Id),
    negocioId: Type.Optional(Id),
    projetoId: Type.Optional(Id),
    responsavelId: Type.Optional(Id),
    texto: Type.Optional(Type.String({ maxLength: 200, description: "Parte da descrição." })),
  },
  { additionalProperties: false },
);
export type FiltroDeLancamentos = Static<typeof FiltroDeLancamentos>;

/** Os totais de uma lista, por moeda (nunca convertidos). */
export const TotalDaMoeda = Type.Object(
  {
    moeda: Moeda,
    totalCentavos: CentavosOuZero,
    quitadoCentavos: CentavosOuZero,
    emAbertoCentavos: CentavosOuZero,
    atrasadoCentavos: CentavosOuZero,
  },
  { additionalProperties: false },
);
export type TotalDaMoeda = Static<typeof TotalDaMoeda>;

/** Divide o total em N parcelas iguais; o resto dos centavos vai na primeira. */
export function dividirEmParcelas(totalCentavos: number, quantas: number): number[] {
  const base = Math.floor(totalCentavos / quantas);
  const resto = totalCentavos - base * quantas;
  return Array.from({ length: quantas }, (_, i) => (i === 0 ? base + resto : base));
}

/** O mesmo dia, N meses depois; no mês sem esse dia, o último dia do mês (31/01 + 1 mês = 28 ou 29/02). */
export function somarMeses(dia: string, meses: number): string {
  const [a, m, d] = dia.split("-").map(Number) as [number, number, number];
  const alvo = new Date(Date.UTC(a, m - 1 + meses, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return alvo.toISOString().slice(0, 10);
}

/** Parar de repetir todo mês. Com cancelarEmAberto, os meses já gerados e ainda em aberto (sem pagamento) são cancelados. */
export const PedidoDePararDeRepetir = Type.Object(
  { cancelarEmAberto: Type.Optional(Type.Boolean()) },
  { additionalProperties: false },
);
export type PedidoDePararDeRepetir = Static<typeof PedidoDePararDeRepetir>;

/** Quantos meses à frente a repetição mantém lançados. */
export const MESES_A_FRENTE_DA_REPETICAO = 2;

/** O dia do vencimento no mês da competência ("AAAA-MM"): o dia pedido, ou o último dia do mês menor. */
export function vencimentoNoMes(competencia: string, dia: number): string {
  const [a, m] = competencia.split("-").map(Number) as [number, number];
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${competencia}-${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
}
