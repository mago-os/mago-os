/**
 * Cobranças (M10-05, decisão 0088).
 *
 * A partir de um lançamento a receber em aberto, o Mago OS gera a cobrança no gateway (boleto, Pix, cartão ou o
 * cliente escolhe), com os juros, a multa e o desconto até o vencimento da empresa. Regras:
 * 1. Cobra o que falta pagar do lançamento, em real, do contato dele (que precisa do CPF ou CNPJ). O id do lançamento
 *    vai como referência: é ele que faz a baixa automática quando o cliente paga (M10-04).
 * 2. Uma cobrança em andamento por lançamento. A segunda via cancela a anterior no gateway e gera outra, com o
 *    vencimento novo; cancelar tira do gateway. As antigas ficam no histórico do lançamento.
 * 3. A situação (gerada, vista, vencida, confirmada, paga, em análise, estornada, cancelada) vem dos avisos do gateway.
 * 4. Agente: ver_cobranca lê; criar_cobranca pede a aprovação de uma pessoa (decisão D da spec do M10).
 * 5. Enviar ao contato: a pessoa manda o texto com o link pela conversa do contato (WhatsApp ou chat do site), com as
 *    regras das conversas; a cobrança guarda quando e quem mandou.
 * 6. Link de pagamento avulso: valor fixo ou do item do catálogo. Cada pagamento por ele vira um lançamento a receber
 *    já pago (com a baixa automática), ligado ao contato quando o CPF ou o e-mail de quem pagou já está cadastrado.
 */
import { type Static, Type } from "typebox";
import { Moeda } from "../catalogo/catalogo.ts";
import { DataHora, Dia, Id, OuNulo } from "../comum.ts";
import { FormaDePagamento } from "./pagamentos.ts";

export const SITUACOES_DE_COBRANCA = [
  "gerada",
  "vista",
  "vencida",
  "confirmada",
  "paga",
  "em_analise",
  "estornada",
  "cancelada",
] as const;
export const SituacaoDeCobranca = Type.Enum(SITUACOES_DE_COBRANCA, {
  description:
    "gerada, vista (o cliente abriu), vencida, confirmada (cartão aprovado), paga, em_analise, estornada ou cancelada.",
});
export type SituacaoDeCobranca = (typeof SITUACOES_DE_COBRANCA)[number];

/** As situações de uma cobrança que ainda está valendo (as outras ficam no histórico). */
export const COBRANCA_EM_ANDAMENTO: readonly SituacaoDeCobranca[] = [
  "gerada",
  "vista",
  "vencida",
  "confirmada",
  "paga",
  "em_analise",
];

export const Cobranca = Type.Object(
  {
    id: Id,
    lancamentoId: Id,
    contatoId: OuNulo(Id),
    forma: FormaDePagamento,
    valorCentavos: Type.Integer({ minimum: 1 }),
    moeda: Moeda,
    vencimento: Dia,
    situacao: SituacaoDeCobranca,
    /** A página de pagamento no gateway (para mandar ao cliente). */
    link: OuNulo(Type.String()),
    /** O PDF do boleto, quando houver. */
    boleto: OuNulo(Type.String()),
    /** A cobrança que esta segunda via substituiu. */
    substituiId: OuNulo(Id),
    criadaPorPessoaId: OuNulo(Id),
    criadaPorAgenteId: OuNulo(Id),
    vistaEm: OuNulo(DataHora),
    pagaEm: OuNulo(Dia),
    canceladaEm: OuNulo(DataHora),
    /** O link avulso que gerou a cobrança, quando veio de um. */
    linkDePagamentoId: OuNulo(Id),
    /** A última vez que foi mandada ao contato pela conversa. */
    enviadaEm: OuNulo(DataHora),
    criadaEm: DataHora,
  },
  { additionalProperties: false },
);
export type Cobranca = Static<typeof Cobranca>;

/** Gerar a cobrança de um lançamento a receber (sem vencimento, vale o do lançamento, ou hoje se já passou). */
export const PedidoDeCobranca = Type.Object(
  {
    forma: FormaDePagamento,
    vencimento: Type.Optional(Dia),
  },
  { additionalProperties: false },
);
export type PedidoDeCobranca = Static<typeof PedidoDeCobranca>;

/** A segunda via: o vencimento novo (e, se quiser, outra forma). */
export const PedidoDeSegundaVia = Type.Object(
  {
    vencimento: Dia,
    forma: Type.Optional(FormaDePagamento),
  },
  { additionalProperties: false },
);
export type PedidoDeSegundaVia = Static<typeof PedidoDeSegundaVia>;

/** O que o agente manda em criar_cobranca. */
export const PedidoDeCobrancaDoAgente = Type.Object(
  {
    lancamentoId: Id,
    forma: FormaDePagamento,
    vencimento: Type.Optional(Dia),
  },
  { additionalProperties: false },
);
export type PedidoDeCobrancaDoAgente = Static<typeof PedidoDeCobrancaDoAgente>;

/** Avisar que a cobrança foi mandada ao contato: a mensagem que saiu pela conversa, com o link. */
export const PedidoDeCobrancaEnviada = Type.Object(
  { conversaId: Id, mensagemId: Id },
  { additionalProperties: false },
);
export type PedidoDeCobrancaEnviada = Static<typeof PedidoDeCobrancaEnviada>;

/**
 * Mandar a cobrança ao contato por e-mail (M10-05, ajuste de 12/12/2026): o texto de quem manda, com o link de
 * pagamento; o assunto é fixo. Sai pela fila dos e-mails ao cliente (M10-13) e fica na ficha da conta.
 */
export const PedidoDeCobrancaPorEmail = Type.Object(
  { texto: Type.String({ minLength: 1, maxLength: 4000 }) },
  { additionalProperties: false },
);
export type PedidoDeCobrancaPorEmail = Static<typeof PedidoDeCobrancaPorEmail>;

export const SITUACOES_DO_LINK_DE_PAGAMENTO = ["ativo", "desativado"] as const;

export const LinkDePagamento = Type.Object(
  {
    id: Id,
    nome: Type.String(),
    descricao: OuNulo(Type.String()),
    valorCentavos: Type.Integer({ minimum: 1 }),
    forma: FormaDePagamento,
    itemDoCatalogoId: OuNulo(Id),
    categoriaId: OuNulo(Id),
    responsavelId: Id,
    /** O endereço para mandar ao cliente. */
    url: Type.String(),
    situacao: Type.Enum(SITUACOES_DO_LINK_DE_PAGAMENTO),
    /** Quantos pagamentos já chegaram por ele. */
    pagamentos: Type.Integer({ minimum: 0 }),
    criadoEm: DataHora,
  },
  { additionalProperties: false },
);
export type LinkDePagamento = Static<typeof LinkDePagamento>;

/** Criar um link avulso: o valor fixo ou o do item do catálogo (um dos dois). */
export const PedidoDeLinkDePagamento = Type.Object(
  {
    nome: Type.String({ minLength: 1, maxLength: 200 }),
    descricao: Type.Optional(Type.String({ maxLength: 500 })),
    forma: FormaDePagamento,
    valorCentavos: Type.Optional(Type.Integer({ minimum: 500, maximum: 1000000000000 })),
    itemDoCatalogoId: Type.Optional(Id),
    categoriaId: Type.Optional(Id),
    responsavelId: Type.Optional(Id),
  },
  { additionalProperties: false },
);
export type PedidoDeLinkDePagamento = Static<typeof PedidoDeLinkDePagamento>;
