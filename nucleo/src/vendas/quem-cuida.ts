import type pg from "pg";

/**
 * Quem cuida de um negócio (regra "nada sem dono", 08/12/2026): a pessoa responsável, se ativa; senão o vendedor
 * padrão (escolhido em Vendas › Configurações); senão o administrador mais antigo, que sempre vê vendas. O gestor da
 * área do canal fica de fora de propósito: pode não ter acesso a vendas (um canal de suporte). Para tarefas de
 * atendimento, a ordem é outra (o gestor da área vem antes do vendedor: um pedido de suporte não vai ao vendedor).
 * Vale para o negócio novo do canal ou de um agente e para os avisos (lead quente, resposta à cadência).
 */
export async function pessoaQueCuida(
  c: pg.PoolClient,
  n: { responsavelPessoaId: string | null; canalId: string | null },
): Promise<string | null> {
  void n.canalId;
  const r = await c.query<{ pessoa: string | null }>(
    `select coalesce(
       (select v.pessoa_id from vinculos v where v.empresa_id = empresa_ativa() and v.situacao = 'ativo'
           and v.pessoa_id = $1),
       (select v.pessoa_id from vinculos v join perfis_de_cliente_ideal p on p.vendedor_padrao_id = v.pessoa_id
           and p.empresa_id = v.empresa_id where v.empresa_id = empresa_ativa() and v.situacao = 'ativo'),
       (select v.pessoa_id from vinculos v where v.empresa_id = empresa_ativa() and v.situacao = 'ativo'
           and v.perfil = 'administrador' order by v.entrou_em limit 1)) as pessoa`,
    [n.responsavelPessoaId],
  );
  return r.rows[0]?.pessoa ?? null;
}
