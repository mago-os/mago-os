/**
 * Os canais da cobrança (M10-14, decisão 0097): por onde a cobrança vai ao cliente, no aceite, no período do contrato e
 * em cada passo da régua. A empresa escolhe (todos ligados no começo); o funil, o contrato e o passo podem trocar.
 */
import { type Static, Type } from "typebox";

/** Os canais da cobrança: a conversa (WhatsApp ou chat do site) e o e-mail. Um canal novo entra aqui. */
export const CANAIS_DA_COBRANCA = ["whatsapp", "email"] as const;
export const CanalDaCobranca = Type.Enum(CANAIS_DA_COBRANCA, {
  description: "whatsapp (a conversa do cliente: WhatsApp ou chat do site) ou email.",
});
export type CanalDaCobranca = (typeof CANAIS_DA_COBRANCA)[number];
export const CanaisDaCobranca = Type.Array(CanalDaCobranca, {
  minItems: 1,
  maxItems: CANAIS_DA_COBRANCA.length,
  uniqueItems: true,
  description: "Os canais em que a cobrança vai ao cliente (um ou mais).",
});
export type CanaisDaCobranca = Static<typeof CanaisDaCobranca>;
export const NOMES_DOS_CANAIS_DA_COBRANCA: Record<CanalDaCobranca, string> = {
  whatsapp: "WhatsApp ou chat do site",
  email: "E-mail",
};
