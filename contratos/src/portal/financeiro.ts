/**
 * Faturas, propostas e contratos do cliente no portal (M11-10, decisão 0113). Só leitura: o portal mostra o que o
 * financeiro (M10) e as vendas (M9) já têm, sem mudar nada neles.
 *
 * Regras:
 * 1. Cada aba aparece só quando a empresa a liga na configuração do portal (todas nascem desligadas).
 * 2. O cliente vê o que é do contato dele e, com "vê tudo da organização", das organizações dele (decisão D).
 * 3. Faturas: as contas a receber com cobrança, sem as canceladas. O link de pagamento e o boleto são os da cobrança
 *    em andamento. A segunda via com outra data não sai do portal (gera cobrança no gateway, com o segundo fator da
 *    equipe): o cliente a pede, e o pedido vira um chamado, que já tem dono e prazo (M11-02).
 * 4. O recibo é a página da fatura paga, para imprimir ou salvar em PDF. Não substitui a nota fiscal.
 * 5. Propostas: a versão mais nova de cada uma, já enviada (sem rascunho e sem as substituídas). O aceite continua na
 *    página pública da proposta (M9-08), com o código: o portal leva até ela.
 * 6. Contratos: os recorrentes (M10-07), com o valor do período, a vigência, o próximo vencimento e os itens.
 */
import { type Static, Type } from "typebox";
import { DataHora, Dia, Id, OuNulo } from "../comum.ts";
import { Periodicidade, SituacaoDoContrato } from "../financeiro/contratos.ts";

/** Quantos pedidos de segunda via o cliente faz por hora (todos viram chamados). */
export const SEGUNDAS_VIAS_POR_HORA = 5;

// --- Faturas ---------------------------------------------------------------------------------------------------------

export const SITUACOES_DA_FATURA_NO_PORTAL = [
  "em_aberto",
  "vencida",
  "em_analise",
  "paga",
  "estornada",
] as const;
export const SituacaoDaFaturaNoPortal = Type.Enum(SITUACOES_DA_FATURA_NO_PORTAL);
export type SituacaoDaFaturaNoPortal = Static<typeof SituacaoDaFaturaNoPortal>;
export const NOMES_DAS_SITUACOES_DA_FATURA: Record<SituacaoDaFaturaNoPortal, string> = {
  em_aberto: "Em aberto",
  vencida: "Vencida",
  em_analise: "Pagamento em análise",
  paga: "Paga",
  estornada: "Estornada",
};

export const FaturaNoPortal = Type.Object(
  {
    id: Id,
    descricao: Type.String(),
    valorCentavos: Type.Integer(),
    moeda: Type.String(),
    vencimento: Dia,
    situacao: SituacaoDaFaturaNoPortal,
    pagaEm: OuNulo(Dia),
    /** O link de pagamento e o boleto da cobrança em andamento (nulos na paga ou sem eles). */
    link: OuNulo(Type.String()),
    boleto: OuNulo(Type.String()),
    /** De quem é: o próprio cliente ou a organização dele. */
    contato: Type.String(),
  },
  { additionalProperties: false },
);
export type FaturaNoPortal = Static<typeof FaturaNoPortal>;

export const ReciboNoPortal = Type.Object(
  {
    fatura: FaturaNoPortal,
    empresa: Type.String(),
    /** Quem recebeu o recibo: o nome do contato da fatura. */
    pagador: Type.String(),
    emitidoEm: DataHora,
  },
  { additionalProperties: false },
);
export type ReciboNoPortal = Static<typeof ReciboNoPortal>;

// --- Propostas -------------------------------------------------------------------------------------------------------

export const SITUACOES_DA_PROPOSTA_NO_PORTAL = ["enviada", "vista", "aceita", "recusada", "vencida"] as const;
export const SituacaoDaPropostaNoPortal = Type.Enum(SITUACOES_DA_PROPOSTA_NO_PORTAL);
export type SituacaoDaPropostaNoPortal = Static<typeof SituacaoDaPropostaNoPortal>;
export const NOMES_DAS_SITUACOES_DA_PROPOSTA_NO_PORTAL: Record<SituacaoDaPropostaNoPortal, string> = {
  enviada: "Esperando sua resposta",
  vista: "Esperando sua resposta",
  aceita: "Aceita",
  recusada: "Recusada",
  vencida: "Vencida",
};

export const PropostaNoPortal = Type.Object(
  {
    id: Id,
    numero: Type.Integer(),
    versao: Type.Integer(),
    titulo: Type.String(),
    situacao: SituacaoDaPropostaNoPortal,
    valorCentavos: Type.Integer(),
    moeda: Type.String(),
    validaAte: Dia,
    enviadaEm: OuNulo(DataHora),
    /** A página pública da proposta (M9-08), onde o cliente lê, baixa o PDF e aceita. */
    link: Type.String(),
    contato: Type.String(),
  },
  { additionalProperties: false },
);
export type PropostaNoPortal = Static<typeof PropostaNoPortal>;

// --- Contratos -------------------------------------------------------------------------------------------------------

export const ContratoNoPortal = Type.Object(
  {
    id: Id,
    titulo: Type.String(),
    valorCentavos: Type.Integer({ description: "O valor de cada período." }),
    moeda: Type.String(),
    periodicidade: Periodicidade,
    inicio: Dia,
    fimDaVigencia: OuNulo(Dia),
    renovacaoAutomatica: Type.Boolean(),
    /** Nulo no encerrado. */
    proximoVencimento: OuNulo(Dia),
    situacao: SituacaoDoContrato,
    itens: Type.Array(
      Type.Object({ nome: Type.String(), quantidade: Type.Number() }, { additionalProperties: false }),
    ),
    contato: Type.String(),
  },
  { additionalProperties: false },
);
export type ContratoNoPortal = Static<typeof ContratoNoPortal>;

// --- O resumo para o início --------------------------------------------------------------------------------------------

/** As abas do financeiro que a empresa ligou, e as faturas em aberto (vencidas primeiro) para o início. */
export const FinanceiroNoInicio = Type.Object(
  {
    faturas: Type.Boolean(),
    propostas: Type.Boolean(),
    contratos: Type.Boolean(),
    faturasEmAberto: Type.Array(FaturaNoPortal),
    propostasEsperando: Type.Integer(),
  },
  { additionalProperties: false },
);
export type FinanceiroNoInicio = Static<typeof FinanceiroNoInicio>;
