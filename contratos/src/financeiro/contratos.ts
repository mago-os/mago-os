/**
 * Contratos recorrentes com os clientes (M10-07, decisão 0090): os itens com o preço do momento, a periodicidade, o
 * dia do vencimento, a vigência (com renovação automática ou não), o reajuste anual e a antecedência com que cada
 * período vira uma conta a receber.
 *
 * Regras:
 * 1. O valor de cada período é a soma dos itens (quantidade vezes o preço). Mudar os itens muda os próximos períodos;
 *    os já lançados ficam como estão.
 * 2. Cada período é lançado `diasDeAntecedencia` dias antes do vencimento, uma vez só (um por competência).
 * 3. Vigência: sem fim, o contrato segue até ser encerrado. Com fim e renovação automática, ao chegar ao fim ele
 *    ganha mais `mesesDeVigencia`; sem renovação, encerra sozinho depois do último período.
 * 4. Pausado não lança; ao retomar, segue do próximo vencimento que ainda não passou.
 * 5. Valores nunca vão à auditoria nem aos registros.
 * 6. Com o Asaas ligado e `mandarCobranca`, cada período lançado ganha a cobrança na forma do contrato, mandada pela
 *    conversa aberta do contato (segunda parte).
 * 7. Reajuste anual: uma semana antes de lançar o período do mês do reajuste (a partir de um ano de contrato), o
 *    responsável recebe o aviso com o valor novo para confirmar (no índice, ele informa o percentual). Sem confirmação
 *    até o período ser lançado, segue o valor anterior.
 * 8. M10-08: o contrato pode ter a régua de cobrança própria, que vale para todos os períodos dele.
 */
import { type Static, Type } from "typebox";
import { Moeda } from "../catalogo/catalogo.ts";
import { conferir, DataHora, Dia, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { CanaisDaCobranca } from "./canais.ts";
import { FormaDePagamento } from "./pagamentos.ts";

export const PERIODICIDADES = ["mensal", "trimestral", "anual"] as const;
export const Periodicidade = Type.Enum(PERIODICIDADES, { description: "mensal, trimestral ou anual." });
export type Periodicidade = Static<typeof Periodicidade>;
export const MESES_DO_PERIODO: Record<Periodicidade, number> = { mensal: 1, trimestral: 3, anual: 12 };
export const NOMES_DAS_PERIODICIDADES: Record<Periodicidade, string> = {
  mensal: "Mensal",
  trimestral: "Trimestral",
  anual: "Anual",
};

export const TIPOS_DE_REAJUSTE = ["nenhum", "percentual", "indice"] as const;
export const TipoDeReajuste = Type.Enum(TIPOS_DE_REAJUSTE, {
  description:
    "nenhum, percentual (fixo, todo ano) ou indice (como IPCA ou IGP-M, informado à mão no mês do reajuste).",
});
export type TipoDeReajuste = Static<typeof TipoDeReajuste>;

export const SITUACOES_DO_CONTRATO = ["ativo", "pausado", "encerrado"] as const;
export const SituacaoDoContrato = Type.Enum(SITUACOES_DO_CONTRATO);
export type SituacaoDoContrato = Static<typeof SituacaoDoContrato>;
export const NOMES_DAS_SITUACOES_DO_CONTRATO: Record<SituacaoDoContrato, string> = {
  ativo: "Ativo",
  pausado: "Pausado",
  encerrado: "Encerrado",
};

/** Antecedência padrão: cada período é lançado 10 dias antes do vencimento. */
export const ANTECEDENCIA_PADRAO = 10;
/** Vigência padrão: 12 meses, com renovação automática. */
export const MESES_DE_VIGENCIA_PADRAO = 12;
export const MAXIMO_DE_ITENS_DO_CONTRATO = 50;

const Centavos = Type.Integer({ minimum: 1, maximum: 1_000_000_000_000, description: "Valor em centavos." });
const Preco = Type.Integer({
  minimum: 0,
  maximum: 100_000_000_000,
  description: "Preço unitário em centavos.",
});
const Quantidade = Type.Number({ exclusiveMinimum: 0, maximum: 1_000_000 });
const Titulo = Texto(200, "O que é (ex.: Manutenção do site).");
const Observacoes = Type.String({ maxLength: 2000 });
const Percentual = Type.Number({ minimum: 0.01, maximum: 100, multipleOf: 0.01 });
const Indice = Texto(40, "O nome do índice (ex.: IPCA, IGP-M).");
const Mes = Type.Integer({ minimum: 1, maximum: 12, description: "Mês do ano (1 a 12)." });
const DiaDoMes = Type.Integer({
  minimum: 1,
  maximum: 31,
  description: "Dia do vencimento (no mês menor, o último dia).",
});

export const ItemDoContrato = Type.Object(
  {
    itemId: OuNulo(Id),
    nome: Type.String(),
    quantidade: Type.Number(),
    precoCentavos: Type.Integer(),
  },
  { additionalProperties: false },
);
export type ItemDoContrato = Static<typeof ItemDoContrato>;

export const Contrato = Type.Object(
  {
    id: Id,
    titulo: Type.String(),
    contatoId: Id,
    contatoNome: Type.String(),
    negocioId: OuNulo(Id),
    propostaId: OuNulo(Id),
    itens: Type.Array(ItemDoContrato),
    valorCentavos: Centavos,
    moeda: Moeda,
    periodicidade: Periodicidade,
    diaDoVencimento: Type.Integer(),
    inicio: Dia,
    fimDaVigencia: OuNulo(Dia),
    mesesDeVigencia: OuNulo(Type.Integer()),
    renovacaoAutomatica: Type.Boolean(),
    reajuste: TipoDeReajuste,
    reajustePercentual: OuNulo(Type.Number()),
    indiceDoReajuste: OuNulo(Type.String()),
    mesDoReajuste: OuNulo(Type.Integer()),
    diasDeAntecedencia: Type.Integer(),
    mandarCobranca: Type.Boolean(),
    formaDePagamento: FormaDePagamento,
    /** M10-08: a régua de cobrança própria do contrato (nula: a padrão da empresa). */
    reguaId: OuNulo(Id),
    /** M10-14: os canais da cobrança do contrato (nulo: os do funil do negócio, ou os da empresa). */
    canaisDaCobranca: OuNulo(CanaisDaCobranca),
    /** O aviso do reajuste foi ao responsável e espera a confirmação. */
    reajustePendente: Type.Boolean(),
    /** O percentual proposto (no índice, nulo até quem confirma informar). */
    reajustePendentePercentual: OuNulo(Type.Number()),
    ultimoReajusteEm: OuNulo(Dia),
    categoriaId: OuNulo(Id),
    centroDeCustoId: OuNulo(Id),
    contaId: OuNulo(Id),
    responsavelId: Id,
    responsavelNome: OuNulo(Type.String()),
    /** O vencimento do próximo período a lançar. */
    proximoVencimento: Dia,
    situacao: SituacaoDoContrato,
    encerradoEm: OuNulo(DataHora),
    motivoDoEncerramento: OuNulo(Type.String()),
    observacoes: OuNulo(Type.String()),
    criadoEm: DataHora,
    atualizadoEm: DataHora,
  },
  { additionalProperties: false, description: "Um contrato recorrente com um cliente." },
);
export type Contrato = Static<typeof Contrato>;

/** Um item: do catálogo (nome e preço de agora, se não disser outro) ou escrito à mão (com nome e preço). */
export const PedidoDeItemDoContrato = Type.Object(
  {
    itemId: Type.Optional(Id),
    nome: Type.Optional(Texto(200, "Nome do item.")),
    quantidade: Quantidade,
    precoCentavos: Type.Optional(Preco),
  },
  { additionalProperties: false },
);
export type PedidoDeItemDoContrato = Static<typeof PedidoDeItemDoContrato>;

const Itens = Type.Array(PedidoDeItemDoContrato, { minItems: 1, maxItems: MAXIMO_DE_ITENS_DO_CONTRATO });

const camposDoReajuste = {
  reajuste: Type.Optional(TipoDeReajuste),
  reajustePercentual: Type.Optional(OuNulo(Percentual)),
  indiceDoReajuste: Type.Optional(OuNulo(Indice)),
  mesDoReajuste: Type.Optional(OuNulo(Mes)),
};

/**
 * Criar. Sem moeda, BRL; sem responsável, quem criou; sem primeiro vencimento, o primeiro dia do vencimento a partir
 * do início. Sem fim da vigência, `mesesDeVigencia` (padrão 12) a partir do início; com `fimDaVigencia: null`, sem
 * prazo. Renovação automática e mandar a cobrança vêm ligados.
 */
export const PedidoDeContrato = Type.Object(
  {
    titulo: Titulo,
    contatoId: Id,
    negocioId: Type.Optional(OuNulo(Id)),
    itens: Itens,
    moeda: Type.Optional(Moeda),
    periodicidade: Periodicidade,
    diaDoVencimento: DiaDoMes,
    inicio: Dia,
    primeiroVencimento: Type.Optional(Dia),
    fimDaVigencia: Type.Optional(OuNulo(Dia)),
    mesesDeVigencia: Type.Optional(Type.Integer({ minimum: 1, maximum: 120 })),
    renovacaoAutomatica: Type.Optional(Type.Boolean()),
    ...camposDoReajuste,
    diasDeAntecedencia: Type.Optional(Type.Integer({ minimum: 0, maximum: 60 })),
    mandarCobranca: Type.Optional(Type.Boolean()),
    formaDePagamento: Type.Optional(FormaDePagamento),
    reguaId: Type.Optional(OuNulo(Id)),
    canaisDaCobranca: Type.Optional(OuNulo(CanaisDaCobranca)),
    categoriaId: Type.Optional(OuNulo(Id)),
    centroDeCustoId: Type.Optional(OuNulo(Id)),
    contaId: Type.Optional(OuNulo(Id)),
    responsavelId: Type.Optional(OuNulo(Id)),
    observacoes: Type.Optional(OuNulo(Observacoes)),
  },
  { additionalProperties: false },
);
export type PedidoDeContrato = Static<typeof PedidoDeContrato>;

/** Mudar um contrato ativo ou pausado. Vale para os próximos períodos; os já lançados ficam como estão. */
export const PedidoDeMudarContrato = Type.Object(
  {
    titulo: Type.Optional(Titulo),
    itens: Type.Optional(Itens),
    diaDoVencimento: Type.Optional(DiaDoMes),
    fimDaVigencia: Type.Optional(OuNulo(Dia)),
    mesesDeVigencia: Type.Optional(OuNulo(Type.Integer({ minimum: 1, maximum: 120 }))),
    renovacaoAutomatica: Type.Optional(Type.Boolean()),
    ...camposDoReajuste,
    diasDeAntecedencia: Type.Optional(Type.Integer({ minimum: 0, maximum: 60 })),
    mandarCobranca: Type.Optional(Type.Boolean()),
    formaDePagamento: Type.Optional(FormaDePagamento),
    reguaId: Type.Optional(OuNulo(Id)),
    canaisDaCobranca: Type.Optional(OuNulo(CanaisDaCobranca)),
    categoriaId: Type.Optional(OuNulo(Id)),
    centroDeCustoId: Type.Optional(OuNulo(Id)),
    contaId: Type.Optional(OuNulo(Id)),
    responsavelId: Type.Optional(Id),
    observacoes: Type.Optional(OuNulo(Observacoes)),
  },
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarContrato = Static<typeof PedidoDeMudarContrato>;

export const PedidoDeEncerrarContrato = Type.Object(
  {
    motivo: Texto(500, "Por que está sendo encerrado."),
    cancelarEmAberto: Type.Optional(
      Type.Boolean({ description: "Cancela também os períodos já lançados e ainda sem pagamento." }),
    ),
  },
  { additionalProperties: false },
);
export type PedidoDeEncerrarContrato = Static<typeof PedidoDeEncerrarContrato>;

/** Confirmar (aplicar) ou recusar (manter o valor) o reajuste avisado. No índice, aplicar pede o percentual. */
export const PedidoDeReajuste = Type.Object(
  {
    aplicar: Type.Boolean(),
    percentual: Type.Optional(Percentual),
  },
  { additionalProperties: false },
);
export type PedidoDeReajuste = Static<typeof PedidoDeReajuste>;

export const FiltroDeContratos = Type.Object(
  {
    situacao: Type.Optional(SituacaoDoContrato),
    contatoId: Type.Optional(Id),
  },
  { additionalProperties: false },
);
export type FiltroDeContratos = Static<typeof FiltroDeContratos>;

/** As ferramentas dos agentes (só leitura). */
export const EntradaDeListarContratos = FiltroDeContratos;
export const EntradaDeVerContrato = Type.Object({ contratoId: Id }, { additionalProperties: false });

function reajusteCompleto(p: {
  reajuste?: TipoDeReajuste;
  reajustePercentual?: number | null;
  indiceDoReajuste?: string | null;
  mesDoReajuste?: number | null;
}): Problema[] {
  if (p.reajuste === undefined) return [];
  if (p.reajuste === "percentual" && !p.reajustePercentual)
    return [{ caminho: "/reajustePercentual", mensagem: "diga o percentual do reajuste" }];
  if (p.reajuste === "indice" && !p.indiceDoReajuste?.trim())
    return [{ caminho: "/indiceDoReajuste", mensagem: "diga o índice do reajuste" }];
  if (p.reajuste !== "nenhum" && !p.mesDoReajuste)
    return [{ caminho: "/mesDoReajuste", mensagem: "diga o mês do reajuste" }];
  return [];
}

function itensCompletos(p: { itens?: PedidoDeItemDoContrato[] }): Problema[] {
  const i = (p.itens ?? []).findIndex((x) => !x.itemId && (!x.nome?.trim() || x.precoCentavos === undefined));
  return i < 0
    ? []
    : [{ caminho: `/itens/${i}`, mensagem: "o item fora do catálogo precisa de nome e preço" }];
}

function vigenciaDepoisDoInicio(p: PedidoDeContrato): Problema[] {
  const problemas: Problema[] = [];
  if (p.fimDaVigencia && p.fimDaVigencia < p.inicio)
    problemas.push({ caminho: "/fimDaVigencia", mensagem: "o fim da vigência precisa ser depois do início" });
  if (p.primeiroVencimento && p.primeiroVencimento < p.inicio)
    problemas.push({
      caminho: "/primeiroVencimento",
      mensagem: "o primeiro vencimento precisa ser depois do início",
    });
  return problemas;
}

export function conferirPedidoDeContrato(valor: unknown) {
  return conferir(PedidoDeContrato, valor, [reajusteCompleto, itensCompletos, vigenciaDepoisDoInicio]);
}

export function conferirPedidoDeMudarContrato(valor: unknown) {
  return conferir(PedidoDeMudarContrato, valor, [reajusteCompleto, itensCompletos]);
}

/** "Mensal, todo dia 10" / "Trimestral, dia 5" / "Anual, dia 31". */
export function textoDaRecorrencia(c: Pick<Contrato, "periodicidade" | "diaDoVencimento">): string {
  return c.periodicidade === "mensal"
    ? `Mensal, todo dia ${c.diaDoVencimento}`
    : `${NOMES_DAS_PERIODICIDADES[c.periodicidade]}, dia ${c.diaDoVencimento}`;
}
