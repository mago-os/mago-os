/**
 * Etiquetas da empresa (M3-03, decisão 0137). Cada função roda dentro da transação da empresa ativa (o RLS isola as
 * empresas). As ligações ficam em seis tabelas; as visões salvas e as rotinas guardam o id dentro do filtro.
 */
import type { Etiqueta, UsoDaEtiqueta } from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import { FORMATO_UUID } from "../comum.ts";

/** As seis tabelas de ligação: nome e a coluna do que leva a etiqueta (a chave é essa coluna mais a etiqueta). */
export const LIGACOES_DE_ETIQUETA = [
  { tabela: "etiquetas_de_tarefa", coluna: "tarefa_id", uso: "tarefas" },
  { tabela: "etiquetas_de_contato", coluna: "contato_id", uso: "contatos" },
  { tabela: "etiquetas_de_item_do_catalogo", coluna: "item_id", uso: "itensDoCatalogo" },
  { tabela: "etiquetas_da_midia", coluna: "midia_id", uso: "midias" },
  { tabela: "etiquetas_do_documento", coluna: "documento_id", uso: "documentos" },
  { tabela: "etiquetas_de_conhecimento_do_agente", coluna: "agente_id", uso: "agentes" },
] as const satisfies readonly { tabela: string; coluna: string; uso: keyof UsoDaEtiqueta }[];

/** As visões salvas que guardam etiquetas no filtro (lista `filtro.etiquetas`). */
const VISOES_COM_ETIQUETAS = ["visoes_salvas", "visoes_de_contatos"] as const;

const paraEtiqueta = (l: {
  id: string;
  empresa_id: string;
  nome: string;
  cor: string;
  criada_em: Date;
}): Etiqueta => ({
  id: l.id,
  empresaId: l.empresa_id,
  nome: l.nome,
  cor: l.cor,
  criadaEm: l.criada_em.toISOString(),
});

const COLUNAS = "id, empresa_id, nome, cor, criada_em";

export async function listarEtiquetas(c: pg.PoolClient): Promise<Etiqueta[]> {
  const r = await c.query(
    `select ${COLUNAS} from etiquetas where empresa_id = empresa_ativa() order by lower(nome)`,
  );
  return r.rows.map(paraEtiqueta);
}

export async function buscarEtiqueta(c: pg.PoolClient, id: string): Promise<Etiqueta | null> {
  if (!FORMATO_UUID.test(id)) return null;
  const r = await c.query(`select ${COLUNAS} from etiquetas where id = $1 and empresa_id = empresa_ativa()`, [
    id,
  ]);
  return r.rows[0] ? paraEtiqueta(r.rows[0]) : null;
}

/** Cria a etiqueta; nome repetido (sem diferença de maiúsculas) devolve nulo. */
export async function criarEtiqueta(c: pg.PoolClient, nome: string, cor: string): Promise<Etiqueta | null> {
  const r = await c.query(
    `insert into etiquetas (empresa_id, nome, cor) values (empresa_ativa(), $1, $2)
     on conflict (empresa_id, lower(nome)) do nothing returning ${COLUNAS}`,
    [nome.trim(), cor.toLowerCase()],
  );
  return r.rows[0] ? paraEtiqueta(r.rows[0]) : null;
}

export type ResultadoDeMudar =
  | { tipo: "ok"; antes: Etiqueta; depois: Etiqueta }
  | { tipo: "nao_existe" | "repetida" };

/** Renomeia ou troca a cor. Nome que já existe em outra etiqueta da empresa devolve "repetida". */
export async function mudarEtiqueta(
  c: pg.PoolClient,
  id: string,
  mudanca: { nome?: string; cor?: string },
): Promise<ResultadoDeMudar> {
  const antes = await buscarEtiqueta(c, id);
  if (!antes) return { tipo: "nao_existe" };
  const nome = mudanca.nome?.trim() ?? antes.nome;
  const cor = mudanca.cor?.toLowerCase() ?? antes.cor;
  const repetida = await c.query(
    "select 1 from etiquetas where empresa_id = empresa_ativa() and lower(nome) = lower($1) and id <> $2",
    [nome, id],
  );
  if (repetida.rowCount) return { tipo: "repetida" };
  const r = await c.query(
    `update etiquetas set nome = $2, cor = $3 where id = $1 and empresa_id = empresa_ativa() returning ${COLUNAS}`,
    [id, nome, cor],
  );
  return { tipo: "ok", antes, depois: paraEtiqueta(r.rows[0]) };
}

/** Onde cada etiqueta da empresa é usada (uma consulta por tabela de ligação). */
export async function usoDasEtiquetas(c: pg.PoolClient): Promise<Map<string, UsoDaEtiqueta>> {
  const usos = new Map<string, UsoDaEtiqueta>();
  const vazio = (): UsoDaEtiqueta => ({
    tarefas: 0,
    contatos: 0,
    itensDoCatalogo: 0,
    midias: 0,
    documentos: 0,
    agentes: 0,
    rotinas: 0,
  });
  for (const e of await listarEtiquetas(c)) usos.set(e.id, vazio());
  for (const l of LIGACOES_DE_ETIQUETA) {
    const r = await c.query<{ etiqueta_id: string; n: number }>(
      `select etiqueta_id, count(*)::int as n from ${l.tabela} where empresa_id = empresa_ativa() group by etiqueta_id`,
    );
    for (const linha of r.rows) {
      const u = usos.get(linha.etiqueta_id);
      if (u) u[l.uso] = linha.n;
    }
  }
  const rotinas = await c.query<{ etiqueta_id: string; n: number }>(
    `select gatilho -> 'filtros' ->> 'etiquetaId' as etiqueta_id, count(*)::int as n from rotinas
      where empresa_id = empresa_ativa() and gatilho -> 'filtros' ? 'etiquetaId' group by 1`,
  );
  for (const linha of rotinas.rows) {
    const u = usos.get(linha.etiqueta_id);
    if (u) u.rotinas = linha.n;
  }
  return usos;
}

/**
 * Junta: tudo o que tinha `de` passa para `para` (sem repetir onde as duas já estavam), as visões salvas e as rotinas
 * que filtravam por `de` passam a filtrar por `para`, e `de` é apagada. Roda na transação do chamador: tudo ou nada.
 */
export async function juntarEtiquetas(
  c: pg.PoolClient,
  de: string,
  para: string,
): Promise<{ tipo: "ok"; de: Etiqueta; para: Etiqueta } | { tipo: "nao_existe" | "mesma" }> {
  if (de === para) return { tipo: "mesma" };
  const [origem, destino] = [await buscarEtiqueta(c, de), await buscarEtiqueta(c, para)];
  if (!origem || !destino) return { tipo: "nao_existe" };
  for (const l of LIGACOES_DE_ETIQUETA) {
    await c.query(
      `insert into ${l.tabela} (empresa_id, ${l.coluna}, etiqueta_id)
       select empresa_id, ${l.coluna}, $2 from ${l.tabela} where empresa_id = empresa_ativa() and etiqueta_id = $1
       on conflict do nothing`,
      [de, para],
    );
  }
  for (const tabela of VISOES_COM_ETIQUETAS) {
    await c.query(
      `update ${tabela} v set filtro = jsonb_set(v.filtro, '{etiquetas}', (
          select jsonb_agg(distinct case when x = $1 then $2 else x end)
            from jsonb_array_elements_text(v.filtro -> 'etiquetas') as x))
        where v.empresa_id = empresa_ativa() and v.filtro -> 'etiquetas' ? $1`,
      [de, para],
    );
  }
  await c.query(
    `update rotinas set gatilho = jsonb_set(gatilho, '{filtros,etiquetaId}', to_jsonb($2::text))
      where empresa_id = empresa_ativa() and gatilho -> 'filtros' ->> 'etiquetaId' = $1`,
    [de, para],
  );
  await c.query("delete from etiquetas where id = $1 and empresa_id = empresa_ativa()", [de]);
  return { tipo: "ok", de: origem, para: destino };
}

/**
 * Apaga a etiqueta: as ligações somem junto (chave estrangeira), as visões salvas deixam de filtrar por ela e a
 * rotina que filtrava fica sem o filtro, com um aviso para o dono (regra 13). Devolve o uso de antes, ou nulo.
 */
export async function excluirEtiqueta(
  c: pg.PoolClient,
  id: string,
  /** Quem apagou: recebe o aviso no lugar do dono que não está mais ativo na empresa. */
  quemApagou: string,
): Promise<{ etiqueta: Etiqueta; uso: UsoDaEtiqueta } | null> {
  const etiqueta = await buscarEtiqueta(c, id);
  if (!etiqueta) return null;
  const uso = (await usoDasEtiquetas(c)).get(id) as UsoDaEtiqueta;
  for (const tabela of VISOES_COM_ETIQUETAS) {
    await c.query(
      `update ${tabela} v set filtro = case
          when jsonb_array_length(v.filtro -> 'etiquetas') = 1 then v.filtro - 'etiquetas'
          else jsonb_set(v.filtro, '{etiquetas}', (v.filtro -> 'etiquetas') - $1::text) end
        where v.empresa_id = empresa_ativa() and v.filtro -> 'etiquetas' ? $1`,
      [id],
    );
  }
  const rotinas = await c.query<{ id: string; nome: string; dono_pessoa_id: string; dono_ativo: boolean }>(
    `update rotinas r set gatilho = jsonb_set(r.gatilho, '{filtros}', (r.gatilho -> 'filtros') - 'etiquetaId')
      where r.empresa_id = empresa_ativa() and r.gatilho -> 'filtros' ->> 'etiquetaId' = $1
      returning r.id, r.nome, r.dono_pessoa_id, exists (select 1 from vinculos v
        where v.empresa_id = r.empresa_id and v.pessoa_id = r.dono_pessoa_id and v.situacao = 'ativo') as dono_ativo`,
    [id],
  );
  for (const r of rotinas.rows) {
    await criarAviso(c, {
      pessoaId: r.dono_ativo ? r.dono_pessoa_id : quemApagou,
      tipo: "rotina_sem_etiqueta",
      texto: `A etiqueta "${etiqueta.nome}" foi apagada, e a rotina "${r.nome}" deixou de filtrar por ela. Confira se ela ainda deve rodar assim.`,
      link: `/rotinas/${r.id}`,
    });
  }
  await c.query("delete from etiquetas where id = $1 and empresa_id = empresa_ativa()", [id]);
  return { etiqueta, uso };
}
