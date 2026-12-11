/**
 * Meu financeiro (M10-02, decisão 0085, pedido do Sandro em 10/12/2026): toda pessoa ativa da empresa, mesmo sem
 * acesso ao módulo financeiro, pede reembolso das próprias despesas com o comprovante, acompanha cada pedido e guarda
 * os próprios dados para receber.
 *
 * Regras:
 * 1. A pessoa vê só os próprios pedidos e os próprios dados para receber.
 * 2. Quem tem "aprovar" no financeiro aprova ou recusa (com motivo). O aviso do pedido vai ao gestor da área
 *    financeiro e, sem ele, aos administradores (regra 13).
 * 3. Aprovado, vira uma conta a pagar com a data que quem aprova escolhe (sugestão: daqui a 7 dias) e quem aprova
 *    como responsável (pergunta A do Sandro). Quando essa conta é paga, o pedido fica pago e a pessoa é avisada.
 * 4. Os dados para receber são sensíveis: só a pessoa e quem vê os dados sensíveis do financeiro.
 */
import { type Static, Type } from "typebox";
import { Moeda } from "../catalogo/catalogo.ts";
import { conferir, DataHora, Dia, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { TipoDeComprovante } from "./lancamentos.ts";

export const SITUACOES_DO_REEMBOLSO = ["enviado", "aprovado", "recusado", "pago"] as const;
export const SituacaoDoReembolso = Type.Enum(SITUACOES_DO_REEMBOLSO);
export type SituacaoDoReembolso = Static<typeof SituacaoDoReembolso>;

export const NOMES_DAS_SITUACOES_DO_REEMBOLSO: Record<SituacaoDoReembolso, string> = {
  enviado: "Enviado",
  aprovado: "Aprovado",
  recusado: "Recusado",
  pago: "Pago",
};

/** Daqui a quantos dias quem aprova paga, se não escolher outra data. */
export const DIAS_PADRAO_PARA_PAGAR_O_REEMBOLSO = 7;

const Centavos = Type.Integer({ minimum: 1, maximum: 100_000_000_000, description: "Valor em centavos." });

export const Reembolso = Type.Object(
  {
    id: Id,
    pessoaId: Id,
    pessoaNome: OuNulo(Type.String()),
    descricao: Texto(300, "O que foi pago."),
    valorCentavos: Centavos,
    moeda: Moeda,
    gastoEm: Dia,
    categoriaId: OuNulo(Id),
    categoriaNome: OuNulo(Type.String()),
    comprovante: Type.Object(
      { nome: Type.String(), tipo: TipoDeComprovante, tamanho: Type.Integer() },
      { additionalProperties: false },
    ),
    pedidoPorAgenteId: OuNulo(Id),
    situacao: SituacaoDoReembolso,
    motivoDaRecusa: OuNulo(Type.String()),
    decididoPor: OuNulo(Id),
    /** O agente que decidiu, a pedido de decididoPor (M10-12). */
    decididoPorAgenteId: OuNulo(Id),
    decididoEm: OuNulo(DataHora),
    lancamentoId: OuNulo(Id),
    /** O vencimento da conta a pagar, quando aprovado. */
    pagarAte: OuNulo(Dia),
    pagoEm: OuNulo(Dia),
    criadoEm: DataHora,
  },
  { additionalProperties: false, description: "Um pedido de reembolso do Meu financeiro." },
);
export type Reembolso = Static<typeof Reembolso>;

/** Pedir reembolso: o comprovante vai junto, em base64 (até 25 MB). */
export const PedidoDeReembolso = Type.Object(
  {
    descricao: Texto(300, "O que foi pago (ex.: Uber para a reunião com o cliente X)."),
    valorCentavos: Centavos,
    moeda: Type.Optional(Moeda),
    gastoEm: Dia,
    categoriaId: Type.Optional(OuNulo(Id)),
    comprovante: Type.Object(
      {
        nome: Texto(200, "Nome do arquivo."),
        tipo: TipoDeComprovante,
        arquivo: Type.String({ minLength: 4, maxLength: 36_000_000, description: "O arquivo em base64." }),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);
export type PedidoDeReembolso = Static<typeof PedidoDeReembolso>;

/**
 * Pedir reembolso por um agente interno: o comprovante é um arquivo que a própria pessoa mandou por um canal
 * (Telegram, WhatsApp ou chat do app, de arquivos_recebidos; M10-09). O pedido é sempre de quem pediu ao agente.
 */
export const PedidoDeReembolsoDoAgente = Type.Object(
  {
    descricao: Texto(300, "O que foi pago (ex.: Uber para a reunião com o cliente X)."),
    valorCentavos: Centavos,
    moeda: Type.Optional(Moeda),
    gastoEm: Dia,
    categoriaId: Type.Optional(OuNulo(Id)),
    arquivoId: Id,
  },
  { additionalProperties: false },
);
export type PedidoDeReembolsoDoAgente = Static<typeof PedidoDeReembolsoDoAgente>;

function semDescricaoVazia(p: { descricao?: string }): Problema[] {
  return p.descricao !== undefined && p.descricao.trim() === ""
    ? [{ caminho: "/descricao", mensagem: "escreva o que foi pago" }]
    : [];
}

export function conferirPedidoDeReembolso(valor: unknown) {
  return conferir(PedidoDeReembolso, valor, [semDescricaoVazia]);
}

/** Aprovar (com a data para pagar e, se quiser, a conta e a categoria) ou recusar (com motivo). */
export const DecisaoDoReembolso = Type.Union([
  Type.Object(
    {
      decisao: Type.Literal("aprovar"),
      pagarAte: Type.Optional(Dia),
      contaId: Type.Optional(OuNulo(Id)),
      categoriaId: Type.Optional(OuNulo(Id)),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    { decisao: Type.Literal("recusar"), motivo: Texto(500, "Por que foi recusado.") },
    { additionalProperties: false },
  ),
]);
export type DecisaoDoReembolso = Static<typeof DecisaoDoReembolso>;

export const TIPOS_DE_CHAVE_PIX = ["cpf", "cnpj", "email", "telefone", "aleatoria"] as const;
export const TipoDeChavePix = Type.Enum(TIPOS_DE_CHAVE_PIX);
export type TipoDeChavePix = Static<typeof TipoDeChavePix>;

export const NOMES_DOS_TIPOS_DE_CHAVE_PIX: Record<TipoDeChavePix, string> = {
  cpf: "CPF",
  cnpj: "CNPJ",
  email: "E-mail",
  telefone: "Telefone",
  aleatoria: "Chave aleatória",
};

/** Os dados para receber (sensíveis). Chave Pix, ou banco, agência e conta; o titular, se não for a pessoa. */
export const DadosParaReceber = Type.Object(
  {
    tipoDaChavePix: OuNulo(TipoDeChavePix),
    chavePix: OuNulo(Texto(140, "Chave Pix.")),
    banco: OuNulo(Texto(100, "Banco.")),
    agencia: OuNulo(Texto(20, "Agência.")),
    conta: OuNulo(Texto(30, "Conta.")),
    titular: OuNulo(Texto(200, "Titular, se não for a própria pessoa.")),
  },
  { additionalProperties: false },
);
export type DadosParaReceber = Static<typeof DadosParaReceber>;

function pixCompleto(p: DadosParaReceber): Problema[] {
  const problemas: Problema[] = [];
  if ((p.tipoDaChavePix === null) !== (p.chavePix === null))
    problemas.push({ caminho: "/chavePix", mensagem: "diga a chave Pix e o tipo dela" });
  if (p.chavePix === null && p.conta === null)
    problemas.push({ caminho: "/chavePix", mensagem: "diga a chave Pix ou a conta" });
  return problemas;
}

export function conferirDadosParaReceber(valor: unknown) {
  return conferir(DadosParaReceber, valor, [pixCompleto]);
}

export const FiltroDeReembolsos = Type.Object(
  {
    situacoes: Type.Optional(Type.Array(SituacaoDoReembolso, { maxItems: 4 })),
    pessoaId: Type.Optional(Id),
  },
  { additionalProperties: false },
);
export type FiltroDeReembolsos = Static<typeof FiltroDeReembolsos>;
