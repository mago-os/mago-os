import type pg from "pg";

/**
 * Quem cuida de um negócio (regra "nada sem dono", 08/12/2026): a pessoa responsável, se ativa; senão o vendedor
 * padrão; senão o gestor da área do canal; senão o administrador mais antigo. Nulo só numa empresa sem nenhuma pessoa
 * ativa nesses papéis. Vale para o negócio novo do canal ou de um agente e para os avisos (lead quente, resposta à
 * cadência).
 */
export async function pessoaQueCuida(
  c: pg.PoolClient,
  n: { responsavelPessoaId: string | null; canalId: string | null },
): Promise<string | null> {
  const r = await c.query<{ pessoa: string | null }>(
    `select coalesce(
       (select v.pessoa_id from vinculos v where v.empresa_id = empresa_ativa() and v.situacao = 'ativo'
           and v.pessoa_id = $1),
       (select v.pessoa_id from vinculos v join perfis_de_cliente_ideal p on p.vendedor_padrao_id = v.pessoa_id
           and p.empresa_id = v.empresa_id where v.empresa_id = empresa_ativa() and v.situacao = 'ativo'),
       (select v.pessoa_id from vinculos v join canais_de_contato cn on cn.id = $2 and cn.empresa_id = v.empresa_id
           where v.empresa_id = empresa_ativa() and v.situacao = 'ativo' and v.perfil = 'gestor_area'
             and exists (select 1 from areas_do_vinculo av where av.vinculo_id = v.id and av.area = cn.area
                           and av.papel = 'gestor')
           order by v.entrou_em limit 1),
       (select v.pessoa_id from vinculos v where v.empresa_id = empresa_ativa() and v.situacao = 'ativo'
           and v.perfil = 'administrador' order by v.entrou_em limit 1)) as pessoa`,
    [n.responsavelPessoaId, n.canalId],
  );
  return r.rows[0]?.pessoa ?? null;
}
