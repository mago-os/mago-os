/**
 * E-mails ao cliente (M10-13, decisão 0096).
 *
 * 1. Venda fechada: quando a proposta é aceita, o contato recebe o e-mail com os itens, o total, as condições, o link
 *    da proposta, o PDF anexado e o link de pagamento (ou a lista das parcelas, cada uma com o link dela).
 * 2. Fatura do período: quando o contrato lança um período com a cobrança, o contato recebe o e-mail com o link.
 * 3. Lembrete da régua (M10-14): o passo da régua com o canal e-mail, com o assunto fixo e o texto do passo.
 * 4. Sai pelo Mago OS com o nome e o logo da empresa, e a resposta do cliente vai para o e-mail da pessoa responsável
 *    pela conta. Fica registrado na ficha da conta a receber; sem e-mail no contato, o registro diz o motivo.
 */
import { type Static, Type } from "typebox";
import { DataHora, Id, OuNulo } from "../comum.ts";

export const TIPOS_DE_EMAIL_AO_CONTATO = ["venda_fechada", "fatura_do_periodo", "lembrete_da_regua"] as const;
export const TipoDeEmailAoContato = Type.Enum(TIPOS_DE_EMAIL_AO_CONTATO, {
  description:
    "venda_fechada (no aceite da proposta), fatura_do_periodo (no período do contrato) ou lembrete_da_regua (M10-14).",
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
