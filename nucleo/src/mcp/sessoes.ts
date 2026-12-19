/**
 * A sessão que continua (M12-12, decisão 0130): o identificador da sessão do agente externo (como o do Claude Code),
 * um por agente e por tarefa ou conversa. Volta só para o próprio agente em ver_tarefa e ver_conversa; cada uso renova
 * os 30 dias. Quem chama já conferiu que o agente alcança a tarefa ou a conversa.
 */
import type pg from "pg";

export type OndeDaSessao = { tarefaId: string } | { conversaId: string };

export async function guardarSessao(
  c: pg.PoolClient,
  agenteId: string,
  onde: OndeDaSessao,
  sessao: string,
): Promise<void> {
  if ("tarefaId" in onde) {
    await c.query(
      `insert into sessoes_de_agente (empresa_id, agente_id, tarefa_id, sessao) values (empresa_ativa(), $1, $2, $3)
       on conflict (agente_id, tarefa_id) where tarefa_id is not null
       do update set sessao = excluded.sessao, usada_em = now()`,
      [agenteId, onde.tarefaId, sessao],
    );
    return;
  }
  await c.query(
    `insert into sessoes_de_agente (empresa_id, agente_id, conversa_id, sessao) values (empresa_ativa(), $1, $2, $3)
     on conflict (agente_id, conversa_id) where conversa_id is not null
     do update set sessao = excluded.sessao, usada_em = now()`,
    [agenteId, onde.conversaId, sessao],
  );
}

/** A sessão do agente na tarefa ou conversa (e renova o uso). Nula: ele não guardou. */
export async function sessaoDoAgente(
  c: pg.PoolClient,
  agenteId: string,
  onde: OndeDaSessao,
): Promise<string | null> {
  const coluna = "tarefaId" in onde ? "tarefa_id" : "conversa_id";
  const id = "tarefaId" in onde ? onde.tarefaId : onde.conversaId;
  const r = await c.query<{ sessao: string }>(
    `update sessoes_de_agente set usada_em = now()
      where empresa_id = empresa_ativa() and agente_id = $1 and ${coluna} = $2 returning sessao`,
    [agenteId, id],
  );
  return r.rows[0]?.sessao ?? null;
}
