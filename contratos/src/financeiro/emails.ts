/**
 * E-mails ao cliente (M10-13, decisão 0096).
 *
 * 1. Venda fechada: quando a proposta é aceita, o contato recebe o e-mail com os itens, o total, as condições, o link
 *    da proposta, o PDF anexado e o link de pagamento (ou a lista das parcelas, cada uma com o link dela).
 * 2. Fatura do período: quando o contrato lança um período com a cobrança, o contato recebe o e-mail com o link.
 * 3. Lembrete da régua (M10-14): o passo da régua com o canal e-mail, com o assunto fixo e o texto do passo.
 * 3b. Envio da cobrança (M10-05, ajuste de 12/12/2026): uma pessoa manda o link da cobrança por e-mail pela ficha da
 *    conta ("Enviar ao contato"), com o texto dela e o assunto fixo.
 * 4. Sai pelo Mago OS com o nome e o logo da empresa, e a resposta do cliente vai para o e-mail da pessoa responsável
 *    pela conta. Fica registrado na ficha da conta a receber; sem e-mail no contato, o registro diz o motivo.
 */
import { type Static, Type } from "typebox";
import { DataHora, Id, OuNulo } from "../comum.ts";

export const TIPOS_DE_EMAIL_AO_CONTATO = [
  "venda_fechada",
  "fatura_do_periodo",
  "lembrete_da_regua",
  "envio_da_cobranca",
  "resposta_do_chamado",
  "pesquisa_de_satisfacao",
  "confirmacao_do_chamado",
  // M13-04: o convite para um evento (com o arquivo de agenda) e o lembrete antes dele.
  "convite_de_evento",
  "lembrete_de_evento",
] as const;
export const TipoDeEmailAoContato = Type.Enum(TIPOS_DE_EMAIL_AO_CONTATO, {
  description:
    "venda_fechada (no aceite da proposta), fatura_do_periodo (no período do contrato), lembrete_da_regua (M10-14) " +
    "envio_da_cobranca (uma pessoa mandou o link pela ficha da conta) resposta_do_chamado (M11-03), pesquisa_de_satisfacao (M11-11) " +
    'confirmacao_do_chamado (o pedido do "não achei" da central de ajuda chegou), convite_de_evento ou ' +
    "lembrete_de_evento (M13-04).",
});
export type TipoDeEmailAoContato = (typeof TIPOS_DE_EMAIL_AO_CONTATO)[number];

export const SITUACOES_DO_EMAIL_AO_CONTATO = ["pendente", "enviado", "falhou", "sem_email"] as const;
export const SituacaoDoEmailAoContato = Type.Enum(SITUACOES_DO_EMAIL_AO_CONTATO, {
  description:
    "pendente (na fila), enviado, falhou (depois das tentativas) ou sem_email (o contato não tem e-mail).",
});
export type SituacaoDoEmailAoContato = (typeof SITUACOES_DO_EMAIL_AO_CONTATO)[number];

export const NOMES_DOS_EMAILS_AO_CONTATO: Record<TipoDeEmailAoContato, string> = {
  venda_fechada: "Venda fechada",
  fatura_do_periodo: "Fatura do período",
  lembrete_da_regua: "Lembrete da régua",
  envio_da_cobranca: "Cobrança enviada por uma pessoa",
  resposta_do_chamado: "Resposta de um chamado",
  pesquisa_de_satisfacao: "Pesquisa de satisfação",
  confirmacao_do_chamado: "Confirmação do pedido pela central de ajuda",
  convite_de_evento: "Convite para uma reunião",
  lembrete_de_evento: "Lembrete de uma reunião",
};

/** Um e-mail ao contato, como a ficha da conta a receber mostra. */
export const EmailAoContato = Type.Object(
  {
    id: Id,
    tipo: TipoDeEmailAoContato,
    para: OuNulo(Type.String({ description: "O e-mail do contato (nulo: o contato não tinha e-mail)." })),
    situacao: SituacaoDoEmailAoContato,
    motivo: OuNulo(Type.String({ description: "Por que não saiu." })),
    criadoEm: DataHora,
    enviadoEm: OuNulo(DataHora),
  },
  { additionalProperties: false },
);
export type EmailAoContato = Static<typeof EmailAoContato>;
