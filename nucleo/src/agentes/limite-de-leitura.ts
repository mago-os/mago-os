/**
 * Limite de leitura por hora de cada agente externo e a pausa por passar do limite (M12-12, decisão 0130).
 *
 * - O limite: o fixo do agente (vazio vale o padrão, 500), e o por um tempo (até 7 dias), que volta sozinho ao fixo.
 * - A pausa: ao passar do limite (de leitura ou de pedidos), o núcleo pausa o agente e guarda o motivo e a chave que
 *   estava em uso. Liberar retoma e zera a contagem da hora (senão a leitura seguinte pausaria de novo); Revogar a chave
 *   revoga a chave em uso e o agente continua pausado.
 */
import {
  DIAS_DO_LIMITE_TEMPORARIO,
  LIMITES_DO_AGENTE,
  type LimiteDeLeitura,
  type PausaPorLimite,
  type PedidoDeLimiteDeLeitura,
} from "@mago-os/contratos";
import type pg from "pg";

/** O limite de leitura do agente externo, a contagem da hora e a pausa por limite. Nulo: não é agente externo. */
export async function lerLimiteDeLeitura(
  c: pg.PoolClient,
  agenteId: string,
  podeLiberar: boolean,
  padrao: number = LIMITES_DO_AGENTE.leiturasPorHora,
): Promise<LimiteDeLeitura | null> {
  const r = await c.query<{
    leituras_por_hora: number | null;
    leituras_por_hora_temporario: number | null;
    leituras_temporario_ate: Date | null;
    pausado_por_limite: PausaPorLimite["motivo"] | null;
    pausado_por_limite_em: Date | null;
    situacao: string;
    chave_id: string | null;
    chave_nome: string | null;
    chave_prefixo: string | null;
    chave_revogada: boolean | null;
    lidas: number;
  }>(
    `select a.leituras_por_hora, a.leituras_por_hora_temporario, a.leituras_temporario_ate, a.pausado_por_limite,
            a.pausado_por_limite_em, a.situacao, k.id as chave_id, k.nome as chave_nome, k.prefixo as chave_prefixo,
            k.revogada_em is not null as chave_revogada,
            coalesce((select sum(valor) from contadores_de_agente n
                       where n.empresa_id = a.empresa_id and n.agente_id = a.id and n.janela = 'leituras_hora'
                         and n.inicio = date_trunc('hour', now())), 0)::int as lidas
       from agentes a
       left join chaves_de_agente k on k.id = a.pausado_pela_chave_id and k.empresa_id = a.empresa_id
      where a.id = $1 and a.empresa_id = empresa_ativa() and a.tipo = 'externo'`,
    [agenteId],
  );
  const l = r.rows[0];
  if (!l) return null;
  const temporarioVale =
    l.leituras_temporario_ate !== null && l.leituras_temporario_ate.getTime() > Date.now();
  const temporario =
    temporarioVale && l.leituras_por_hora_temporario !== null && l.leituras_temporario_ate
      ? { valor: l.leituras_por_hora_temporario, ate: l.leituras_temporario_ate.toISOString() }
      : null;
  const pausado = l.situacao === "pausado" && l.pausado_por_limite !== null && l.pausado_por_limite_em;
  return {
    padrao,
    fixo: l.leituras_por_hora,
    temporario,
    valendo: temporario?.valor ?? l.leituras_por_hora ?? padrao,
    lidasNaHora: l.lidas,
    pausa:
      pausado && l.pausado_por_limite && l.pausado_por_limite_em
        ? {
            motivo: l.pausado_por_limite,
            em: l.pausado_por_limite_em.toISOString(),
            chave:
              l.chave_id && l.chave_nome && l.chave_prefixo
                ? {
                    id: l.chave_id,
                    nome: l.chave_nome,
                    prefixo: l.chave_prefixo,
                    revogada: l.chave_revogada ?? false,
                  }
                : null,
          }
        : null,
    podeLiberar,
  };
}

/** Confere o limite por um tempo: o fim no futuro e até 7 dias. Devolve a mensagem do problema ou null. */
export function problemaDoTemporario(pedido: PedidoDeLimiteDeLeitura, agora = new Date()): string | null {
  if (!pedido.temporario) return null;
  const ate = new Date(pedido.temporario.ate).getTime();
  if (Number.isNaN(ate) || ate <= agora.getTime())
    return "O fim do limite por um tempo precisa ser no futuro.";
  if (ate > agora.getTime() + DIAS_DO_LIMITE_TEMPORARIO * 24 * 60 * 60 * 1000)
    return `O limite por um tempo vale no máximo ${DIAS_DO_LIMITE_TEMPORARIO} dias.`;
  return null;
}

/** Muda o limite fixo e o por um tempo do agente externo. Falso: não é agente externo. */
export async function mudarLimiteDeLeitura(
  c: pg.PoolClient,
  agenteId: string,
  pedido: PedidoDeLimiteDeLeitura,
): Promise<boolean> {
  const r = await c.query(
    `update agentes set leituras_por_hora = $2, leituras_por_hora_temporario = $3, leituras_temporario_ate = $4,
            atualizado_em = now()
      where id = $1 and empresa_id = empresa_ativa() and tipo = 'externo'`,
    [agenteId, pedido.fixo, pedido.temporario?.valor ?? null, pedido.temporario?.ate ?? null],
  );
  return (r.rowCount ?? 0) > 0;
}

/** O agente está pausado por passar do limite (e a chave que estava em uso). */
export async function pausaPorLimite(
  c: pg.PoolClient,
  agenteId: string,
): Promise<{ motivo: string; chaveId: string | null } | null> {
  const r = await c.query<{ pausado_por_limite: string; pausado_pela_chave_id: string | null }>(
    `select pausado_por_limite, pausado_pela_chave_id from agentes
      where id = $1 and empresa_id = empresa_ativa() and tipo = 'externo' and situacao = 'pausado'
        and pausado_por_limite is not null
      for no key update`,
    [agenteId],
  );
  const l = r.rows[0];
  return l ? { motivo: l.pausado_por_limite, chaveId: l.pausado_pela_chave_id } : null;
}

/** Liberar: zera a contagem da hora (leitura e pedidos). A situação muda pelo mudarSituacao, que tira a pausa. */
export async function zerarContagem(c: pg.PoolClient, agenteId: string): Promise<void> {
  await c.query("delete from contadores_de_agente where empresa_id = empresa_ativa() and agente_id = $1", [
    agenteId,
  ]);
}
