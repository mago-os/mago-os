/**
 * Financeiro (M10, decisão 0084): a base do módulo, com o plano de contas, os centros de custo e as contas
 * bancárias e caixas da empresa. Os lançamentos (M10-02), o fluxo de caixa (M10-03) e as cobranças (M10-04 em
 * diante) se apoiam nestes cadastros.
 *
 * Regras:
 * 1. Plano de contas em árvore de até 3 níveis; a filha tem o tipo (receita ou despesa) da mãe. Começa vazio, com
 *    modelos para escolher (serviços, comércio e produtos, autônomo e MEI).
 * 2. Nada é apagado de vez: categoria, centro de custo e conta são arquivados.
 * 3. Dinheiro em centavos, com a moeda; uma conta tem uma moeda só.
 * 4. Saldo inicial e dados bancários (agência e número) são dados sensíveis: só vão para quem tem "ver dados
 *    sensíveis" no financeiro (o administrador e o gestor da área financeiro, de saída).
 */
import { type Static, Type } from "typebox";
import { Moeda } from "../catalogo/catalogo.ts";
import { conferir, DataHora, Dia, Id, OuNulo, type Problema, Texto } from "../comum.ts";

export const TIPOS_DE_CATEGORIA = ["receita", "despesa"] as const;
export const TipoDeCategoria = Type.Enum(TIPOS_DE_CATEGORIA, { description: "receita ou despesa." });
export type TipoDeCategoria = Static<typeof TipoDeCategoria>;

export const SITUACOES_DA_CATEGORIA = ["ativa", "arquivada"] as const;
export const SituacaoDaCategoria = Type.Enum(SITUACOES_DA_CATEGORIA, {
  description: "ativa: aparece nas escolhas; arquivada: escondida, mas continua nos lançamentos antigos.",
});
export type SituacaoDaCategoria = Static<typeof SituacaoDaCategoria>;

export const SITUACOES_DO_CENTRO_DE_CUSTO = ["ativo", "arquivado"] as const;
export const SituacaoDoCentroDeCusto = Type.Enum(SITUACOES_DO_CENTRO_DE_CUSTO);
export type SituacaoDoCentroDeCusto = Static<typeof SituacaoDoCentroDeCusto>;

export const MAXIMO_DE_NIVEIS_DO_PLANO = 3;

const CodigoFinanceiro = Type.String({
  minLength: 1,
  maxLength: 30,
  pattern: "^[A-Za-z0-9][A-Za-z0-9._-]*$",
  description: "Código opcional (por exemplo, o do contador), único na empresa.",
});

export const CategoriaFinanceira = Type.Object(
  {
    id: Id,
    tipo: TipoDeCategoria,
    nome: Texto(120, "Nome da categoria."),
    codigo: OuNulo(CodigoFinanceiro),
    categoriaPaiId: OuNulo(Id),
    nivel: Type.Integer({ minimum: 1, maximum: MAXIMO_DE_NIVEIS_DO_PLANO }),
    ordem: Type.Integer(),
    situacao: SituacaoDaCategoria,
    criadoEm: DataHora,
    atualizadoEm: DataHora,
  },
  { additionalProperties: false, description: "Uma categoria do plano de contas da empresa." },
);
export type CategoriaFinanceira = Static<typeof CategoriaFinanceira>;

/** Criar uma categoria. Com a categoria de cima, o tipo é o dela (se vier diferente, é recusado). */
export const PedidoDeCategoria = Type.Object(
  {
    tipo: TipoDeCategoria,
    nome: Texto(120, "Nome da categoria."),
    codigo: Type.Optional(OuNulo(CodigoFinanceiro)),
    categoriaPaiId: Type.Optional(OuNulo(Id)),
    ordem: Type.Optional(Type.Integer({ minimum: 0, maximum: 100000 })),
  },
  { additionalProperties: false },
);
export type PedidoDeCategoria = Static<typeof PedidoDeCategoria>;

export function conferirPedidoDeCategoria(valor: unknown) {
  return conferir(PedidoDeCategoria, valor, [semNomeVazio]);
}

/** Mudar uma categoria: só o que vier muda. Arquivar a de cima arquiva as de baixo. */
export const PedidoDeMudarCategoria = Type.Partial(
  Type.Object(
    {
      nome: Texto(120, "Nome da categoria."),
      codigo: OuNulo(CodigoFinanceiro),
      categoriaPaiId: OuNulo(Id),
      ordem: Type.Integer({ minimum: 0, maximum: 100000 }),
      situacao: SituacaoDaCategoria,
    },
    { additionalProperties: false },
  ),
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarCategoria = Static<typeof PedidoDeMudarCategoria>;

export function conferirPedidoDeMudarCategoria(valor: unknown) {
  return conferir(PedidoDeMudarCategoria, valor, [semNomeVazio]);
}

/** Os modelos do plano de contas (decisão 0084, item 3). */
export const MODELOS_DO_PLANO_DE_CONTAS = ["servicos", "comercio", "autonomo"] as const;
export const ModeloDoPlanoDeContas = Type.Enum(MODELOS_DO_PLANO_DE_CONTAS, {
  description:
    "servicos (agência, consultoria), comercio (loja física ou on-line) ou autonomo (autônomo e MEI).",
});
export type ModeloDoPlanoDeContas = Static<typeof ModeloDoPlanoDeContas>;

export const NOMES_DOS_MODELOS: Record<ModeloDoPlanoDeContas, string> = {
  servicos: "Serviços",
  comercio: "Comércio e produtos",
  autonomo: "Autônomo e MEI",
};

/**
 * Usar um modelo:
 * - trocar: só sem nenhum lançamento; arquiva as categorias atuais e cria as do modelo (num plano vazio, só cria);
 * - acrescentar: traz as categorias do modelo que faltam (pelo nome e pelo tipo, no mesmo lugar), sem repetir.
 */
export const PedidoDeModeloDoPlano = Type.Object(
  {
    modelo: ModeloDoPlanoDeContas,
    modo: Type.Enum(["trocar", "acrescentar"] as const),
  },
  { additionalProperties: false },
);
export type PedidoDeModeloDoPlano = Static<typeof PedidoDeModeloDoPlano>;

/** Uma categoria de um modelo, com as filhas. */
export interface CategoriaDoModelo {
  nome: string;
  filhas?: readonly string[];
}

/** O conteúdo de cada modelo. Mudar um modelo não muda o plano das empresas que já o usaram. */
export const CATEGORIAS_DOS_MODELOS: Record<
  ModeloDoPlanoDeContas,
  { receita: readonly CategoriaDoModelo[]; despesa: readonly CategoriaDoModelo[] }
> = {
  servicos: {
    receita: [
      { nome: "Vendas de serviços" },
      { nome: "Mensalidades e contratos" },
      { nome: "Rendimentos" },
      { nome: "Outras receitas" },
    ],
    despesa: [
      { nome: "Pessoal", filhas: ["Salários", "Pró-labore", "Benefícios"] },
      { nome: "Impostos e taxas" },
      { nome: "Ferramentas e software", filhas: ["Inteligência artificial", "Outros softwares"] },
      { nome: "Marketing e anúncios" },
      { nome: "Infraestrutura", filhas: ["Hospedagem", "Internet e telefone"] },
      { nome: "Escritório" },
      { nome: "Serviços de terceiros" },
      { nome: "Tarifas bancárias e de pagamento" },
      { nome: "Outras despesas" },
    ],
  },
  comercio: {
    receita: [
      { nome: "Vendas de produtos" },
      { nome: "Fretes cobrados" },
      { nome: "Rendimentos" },
      { nome: "Outras receitas" },
    ],
    despesa: [
      { nome: "Compra de mercadorias" },
      { nome: "Fretes e entregas" },
      { nome: "Embalagens" },
      { nome: "Pessoal", filhas: ["Salários", "Pró-labore", "Benefícios"] },
      { nome: "Impostos e taxas" },
      { nome: "Marketing e anúncios" },
      { nome: "Plataformas e marketplaces" },
      { nome: "Aluguel e contas" },
      { nome: "Tarifas bancárias e de pagamento" },
      { nome: "Outras despesas" },
    ],
  },
  autonomo: {
    receita: [{ nome: "Serviços prestados" }, { nome: "Vendas" }, { nome: "Outras receitas" }],
    despesa: [
      { nome: "DAS do MEI e impostos" },
      { nome: "Ferramentas e software" },
      { nome: "Material de trabalho" },
      { nome: "Transporte" },
      { nome: "Telefone e internet" },
      { nome: "Cursos" },
      { nome: "Tarifas bancárias e de pagamento" },
      { nome: "Outras despesas" },
    ],
  },
};

export const CentroDeCusto = Type.Object(
  {
    id: Id,
    nome: Texto(120, "Nome do centro de custo."),
    codigo: OuNulo(CodigoFinanceiro),
    projetoId: OuNulo(Id),
    contatoId: OuNulo(Id),
    situacao: SituacaoDoCentroDeCusto,
    criadoEm: DataHora,
    atualizadoEm: DataHora,
  },
  {
    additionalProperties: false,
    description: "Um centro de custo, ligado a um projeto ou a um contato, se houver.",
  },
);
export type CentroDeCusto = Static<typeof CentroDeCusto>;

export const PedidoDeCentroDeCusto = Type.Object(
  {
    nome: Texto(120, "Nome do centro de custo."),
    codigo: Type.Optional(OuNulo(CodigoFinanceiro)),
    projetoId: Type.Optional(OuNulo(Id)),
    contatoId: Type.Optional(OuNulo(Id)),
  },
  { additionalProperties: false },
);
export type PedidoDeCentroDeCusto = Static<typeof PedidoDeCentroDeCusto>;

export function conferirPedidoDeCentroDeCusto(valor: unknown) {
  return conferir(PedidoDeCentroDeCusto, valor, [semNomeVazio, umVinculoSo]);
}

export const PedidoDeMudarCentroDeCusto = Type.Partial(
  Type.Object(
    {
      nome: Texto(120, "Nome do centro de custo."),
      codigo: OuNulo(CodigoFinanceiro),
      projetoId: OuNulo(Id),
      contatoId: OuNulo(Id),
      situacao: SituacaoDoCentroDeCusto,
    },
    { additionalProperties: false },
  ),
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarCentroDeCusto = Static<typeof PedidoDeMudarCentroDeCusto>;

export function conferirPedidoDeMudarCentroDeCusto(valor: unknown) {
  return conferir(PedidoDeMudarCentroDeCusto, valor, [semNomeVazio, umVinculoSo]);
}

export const TIPOS_DE_CONTA_FINANCEIRA = [
  "conta_corrente",
  "poupanca",
  "caixa",
  "cartao_de_credito",
  "carteira_de_pagamento",
] as const;
export const TipoDeContaFinanceira = Type.Enum(TIPOS_DE_CONTA_FINANCEIRA, {
  description:
    "conta_corrente, poupanca, caixa, cartao_de_credito ou carteira_de_pagamento (como a do Asaas).",
});
export type TipoDeContaFinanceira = Static<typeof TipoDeContaFinanceira>;

export const NOMES_DOS_TIPOS_DE_CONTA: Record<TipoDeContaFinanceira, string> = {
  conta_corrente: "Conta corrente",
  poupanca: "Poupança",
  caixa: "Caixa",
  cartao_de_credito: "Cartão de crédito",
  carteira_de_pagamento: "Carteira de pagamento",
};

export const SITUACOES_DA_CONTA = ["ativa", "arquivada"] as const;
export const SituacaoDaConta = Type.Enum(SITUACOES_DA_CONTA);
export type SituacaoDaConta = Static<typeof SituacaoDaConta>;

/** Saldo em centavos: pode ser negativo (cartão, cheque especial), até 10 bilhões na moeda. */
export const SaldoEmCentavos = Type.Integer({ minimum: -1_000_000_000_000, maximum: 1_000_000_000_000 });

const Agencia = Type.String({ pattern: "^[0-9A-Za-z-]{1,10}$", description: "Agência." });
const NumeroDaConta = Type.String({ pattern: "^[0-9A-Za-z-]{1,20}$", description: "Número da conta." });
const CodigoDoBanco = Type.String({ pattern: "^[0-9]{3}$", description: "Código do banco, com 3 dígitos." });
const Banco = Type.String({ maxLength: 120, description: "Nome do banco ou da instituição." });

/**
 * Uma conta. Os campos sensíveis (agência, número, saldo inicial e a data dele) só vêm para quem pode ver os dados
 * sensíveis do financeiro; para os outros, `sensiveis` é falso e eles não vêm.
 */
export const ContaFinanceira = Type.Object(
  {
    id: Id,
    nome: Texto(120, "Nome da conta."),
    tipo: TipoDeContaFinanceira,
    banco: OuNulo(Banco),
    codigoDoBanco: OuNulo(CodigoDoBanco),
    moeda: Moeda,
    padraoParaReceber: Type.Boolean(),
    situacao: SituacaoDaConta,
    sensiveis: Type.Boolean({ description: "Se os dados sensíveis vieram nesta resposta." }),
    agencia: Type.Optional(OuNulo(Agencia)),
    numero: Type.Optional(OuNulo(NumeroDaConta)),
    saldoInicialCentavos: Type.Optional(SaldoEmCentavos),
    saldoInicialEm: Type.Optional(Dia),
    criadoEm: DataHora,
    atualizadoEm: DataHora,
  },
  { additionalProperties: false, description: "Uma conta bancária, caixa, cartão ou carteira de pagamento." },
);
export type ContaFinanceira = Static<typeof ContaFinanceira>;

/** Criar uma conta. Sem moeda, BRL; sem saldo inicial, zero no dia de hoje. */
export const PedidoDeContaFinanceira = Type.Object(
  {
    nome: Texto(120, "Nome da conta."),
    tipo: TipoDeContaFinanceira,
    banco: Type.Optional(OuNulo(Banco)),
    codigoDoBanco: Type.Optional(OuNulo(CodigoDoBanco)),
    agencia: Type.Optional(OuNulo(Agencia)),
    numero: Type.Optional(OuNulo(NumeroDaConta)),
    moeda: Type.Optional(Moeda),
    saldoInicialCentavos: Type.Optional(SaldoEmCentavos),
    saldoInicialEm: Type.Optional(Dia),
    padraoParaReceber: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type PedidoDeContaFinanceira = Static<typeof PedidoDeContaFinanceira>;

export function conferirPedidoDeContaFinanceira(valor: unknown) {
  return conferir(PedidoDeContaFinanceira, valor, [semNomeVazio]);
}

/** Mudar uma conta. A moeda não muda depois de criada (os lançamentos ficam na moeda dela). */
export const PedidoDeMudarContaFinanceira = Type.Partial(
  Type.Object(
    {
      nome: Texto(120, "Nome da conta."),
      tipo: TipoDeContaFinanceira,
      banco: OuNulo(Banco),
      codigoDoBanco: OuNulo(CodigoDoBanco),
      agencia: OuNulo(Agencia),
      numero: OuNulo(NumeroDaConta),
      saldoInicialCentavos: SaldoEmCentavos,
      saldoInicialEm: Dia,
      padraoParaReceber: Type.Boolean(),
      situacao: SituacaoDaConta,
    },
    { additionalProperties: false },
  ),
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarContaFinanceira = Static<typeof PedidoDeMudarContaFinanceira>;

export function conferirPedidoDeMudarContaFinanceira(valor: unknown) {
  return conferir(PedidoDeMudarContaFinanceira, valor, [semNomeVazio, padraoSoNaAtiva]);
}

/** Os campos de uma conta que só vão para quem vê os dados sensíveis (e que só eles podem mudar). */
export const CAMPOS_SENSIVEIS_DA_CONTA = [
  "agencia",
  "numero",
  "saldoInicialCentavos",
  "saldoInicialEm",
] as const;

/** Filtro das listas do financeiro. Sem situação, só as ativas. */
export const FiltroDoFinanceiro = Type.Object(
  {
    texto: Type.Optional(Type.String({ maxLength: 200, description: "Parte do nome ou do código." })),
    situacao: Type.Optional(Type.Enum(["ativas", "arquivadas", "todas"] as const)),
    tipo: Type.Optional(TipoDeCategoria),
  },
  { additionalProperties: false },
);
export type FiltroDoFinanceiro = Static<typeof FiltroDoFinanceiro>;

function semNomeVazio(p: { nome?: string }): Problema[] {
  return p.nome !== undefined && p.nome.trim() === ""
    ? [{ caminho: "/nome", mensagem: "escreva o nome" }]
    : [];
}

function umVinculoSo(p: { projetoId?: string | null; contatoId?: string | null }): Problema[] {
  return p.projetoId && p.contatoId
    ? [
        {
          caminho: "/contatoId",
          mensagem: "ligue o centro de custo a um projeto ou a um contato, não aos dois",
        },
      ]
    : [];
}

function padraoSoNaAtiva(p: { padraoParaReceber?: boolean; situacao?: string }): Problema[] {
  return p.padraoParaReceber === true && p.situacao === "arquivada"
    ? [{ caminho: "/padraoParaReceber", mensagem: "uma conta arquivada não pode ser a padrão para receber" }]
    : [];
}

/** O valor para mostrar, no formato brasileiro (ex.: "R$ 1.500,00"). */
export function dinheiroParaMostrar(centavos: number, moeda: Moeda): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda })
    .format(centavos / 100)
    .replace(/ /g, " ");
}
