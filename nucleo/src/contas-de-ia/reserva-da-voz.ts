/**
 * A conta de reserva de cada voz (decisão 0141, item G) e da transcrição (decisão 0142): quando a principal falha ao abrir e a reserva entra, os
 * administradores ficam sabendo, no máximo uma vez por dia por conta, com o motivo.
 */
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";

export type QualVoz = "a voz em tempo real" | "a voz das respostas em áudio" | "a transcrição de áudio";

/** Avisa os administradores de que a principal falhou e a reserva entrou (uma vez por dia por conta principal). */
export async function avisarQueAReservaEntrou(
  c: pg.PoolClient,
  d: { contaPrincipalId: string; reservaNome: string; qual: QualVoz; motivo: string },
): Promise<void> {
  const principal = (
    await c.query<{ nome: string }>(
      `update contas_de_ia set falha_avisada_em = now()
        where id = $1 and empresa_id = empresa_ativa()
          and (falha_avisada_em is null or falha_avisada_em < now() - interval '24 hours')
        returning nome`,
      [d.contaPrincipalId],
    )
  ).rows[0];
  if (!principal) return;
  const admins = await c.query<{ pessoa_id: string }>(
    "select pessoa_id from vinculos where empresa_id = empresa_ativa() and perfil = 'administrador' and situacao = 'ativo'",
  );
  const motivo = d.motivo.replace(/\s+/g, " ").trim().slice(0, 200);
  for (const a of admins.rows)
    await criarAviso(c, {
      pessoaId: a.pessoa_id,
      tipo: "voz_reserva_entrou",
      texto: `A conta "${principal.nome}" falhou na${d.qual.slice(1)} e a reserva "${d.reservaNome}" entrou no lugar. Motivo: ${motivo}`,
      link: "/agentes/contas-de-ia",
    });
}
