/**
 * Catálogo de produtos e serviços (M9-03, decisão 0071): itens e pacotes da empresa ativa. Tudo roda numa conexão já
 * aberta na empresa (comEmpresa ou comPessoa); a permissão (ver para todos; criar e editar para o administrador e quem
 * ele liberar) é conferida por quem chama. Nada se apaga de vez: arquivar é mudar a situação.
 */
import type {
  FiltroDoCatalogo,
  ItemDoCatalogo,
  PacoteDoCatalogo,
  PedidoDeItemDoCatalogo,
  PedidoDeMudarItemDoCatalogo,
  PedidoDeMudarPacote,
  PedidoDePacote,
  ResumoDoCatalogo,
} from "@mago-os/contratos";
import type pg from "pg";

/** Recusa com uma mensagem que a tela e o agente mostram. */
export class RecusaDoCatalogo extends Error {}

interface LinhaDoItem {
  id: string;
  tipo: "produto" | "servico";
  nome: string;
  descricao: string | null;
  codigo: string | null;
  unidade: ItemDoCatalogo["unidade"];
  preco_centavos: string;
  moeda: ItemDoCatalogo["moeda"];
  recorrencia: ItemDoCatalogo["recorrencia"];
  situacao: ItemDoCatalogo["situacao"];
  etiquetas: string[];
  criado_em: Date;
  atualizado_em: Date;
}

const COLUNAS_DO_ITEM = `i.id, i.tipo, i.nome, i.descricao, i.codigo, i.unidade, i.preco_centavos, i.moeda, i.recorrencia,
  i.situacao, i.criado_em, i.atualizado_em,
  coalesce((select array_agg(e.etiqueta_id order by e.etiqueta_id) from etiquetas_de_item_do_catalogo e
            where e.item_id = i.id and e.empresa_id = i.empresa_id), '{}') as etiquetas`;

function paraItem(l: LinhaDoItem): ItemDoCatalogo {
  return {
    id: l.id,
    tipo: l.tipo,
    nome: l.nome,
    descricao: l.descricao,
    codigo: l.codigo,
    unidade: l.unidade,
    precoCentavos: Number(l.preco_centavos),
    moeda: l.moeda,
    recorrencia: l.recorrencia,
    situacao: l.situacao,
    etiquetas: l.etiquetas,
    criadoEm: l.criado_em.toISOString(),
    atualizadoEm: l.atualizado_em.toISOString(),
  };
}

/** Traduz o código repetido (índice único ou o gatilho entre itens e pacotes) numa recusa. */
async function semCodigoRepetido<T>(trabalho: () => Promise<T>): Promise<T> {
  try {
    return await trabalho();
  } catch (erro) {
    if ((erro as { code?: string }).code === "23505")
      throw new RecusaDoCatalogo("Esse código já está em uso no catálogo.");
    throw erro;
  }
}

/** A lista: itens e pacotes, ativos se a situação não vier, em ordem de nome. */
export async function listarCatalogo(
  c: pg.PoolClient,
  filtro: FiltroDoCatalogo,
  limite = 200,
): Promise<ResumoDoCatalogo[]> {
  const situacao = filtro.situacao ?? "ativo";
  const texto = filtro.texto?.trim() ? `%${filtro.texto.trim().replace(/[\\%_]/g, (x) => `\\${x}`)}%` : null;
  const querItens = filtro.tipo !== "pacote";
  const querPacotes = filtro.tipo === undefined || filtro.tipo === "pacote";
  const partes: string[] = [];
  const valores: unknown[] = [situacao, texto, limite];
  if (querItens) {
    valores.push(filtro.tipo && filtro.tipo !== "pacote" ? filtro.tipo : null, filtro.etiqueta ?? null);
    partes.push(`select i.id, i.tipo, i.nome, i.codigo, i.unidade, i.preco_centavos, i.moeda, i.recorrencia, i.situacao
        from itens_do_catalogo i
       where i.empresa_id = empresa_ativa() and i.situacao = $1
         and ($4::text is null or i.tipo = $4)
         and ($5::uuid is null or exists (select 1 from etiquetas_de_item_do_catalogo e
               where e.item_id = i.id and e.empresa_id = i.empresa_id and e.etiqueta_id = $5))
         and ($2::text is null or unaccent(i.nome) ilike unaccent($2) or i.codigo ilike $2
              or unaccent(coalesce(i.descricao, '')) ilike unaccent($2))`);
  }
  if (querPacotes && !filtro.etiqueta)
    partes.push(`select p.id, 'pacote' as tipo, p.nome, p.codigo, null as unidade, p.preco_centavos, p.moeda,
          p.recorrencia, p.situacao
        from pacotes_do_catalogo p
       where p.empresa_id = empresa_ativa() and p.situacao = $1
         and ($2::text is null or unaccent(p.nome) ilike unaccent($2) or p.codigo ilike $2
              or unaccent(coalesce(p.descricao, '')) ilike unaccent($2))`);
  if (partes.length === 0) return [];
  const r = await c.query<{
    id: string;
    tipo: ResumoDoCatalogo["tipo"];
    nome: string;
    codigo: string | null;
    unidade: ResumoDoCatalogo["unidade"];
    preco_centavos: string;
    moeda: ResumoDoCatalogo["moeda"];
    recorrencia: ResumoDoCatalogo["recorrencia"];
    situacao: ResumoDoCatalogo["situacao"];
  }>(
    `select * from (${partes.join(" union all ")}) t order by lower(t.nome), t.id limit $3`,
    querItens ? valores : valores.slice(0, 3),
  );
  return r.rows.map((l) => ({
    id: l.id,
    tipo: l.tipo,
    nome: l.nome,
    codigo: l.codigo,
    unidade: l.unidade,
    precoCentavos: Number(l.preco_centavos),
    moeda: l.moeda,
    recorrencia: l.recorrencia,
    situacao: l.situacao,
  }));
}

export async function buscarItem(
  c: pg.PoolClient,
  id: string,
  travar = false,
): Promise<ItemDoCatalogo | null> {
  const r = await c.query<LinhaDoItem>(
    `select ${COLUNAS_DO_ITEM} from itens_do_catalogo i where i.id = $1 and i.empresa_id = empresa_ativa()
     ${travar ? "for update of i" : ""}`,
    [id],
  );
  return r.rows[0] ? paraItem(r.rows[0]) : null;
}

export async function buscarPacote(c: pg.PoolClient, id: string): Promise<PacoteDoCatalogo | null> {
  const r = await c.query<{
    id: string;
    nome: string;
    descricao: string | null;
    codigo: string | null;
    preco_centavos: string;
    moeda: PacoteDoCatalogo["moeda"];
    recorrencia: PacoteDoCatalogo["recorrencia"];
    situacao: PacoteDoCatalogo["situacao"];
    criado_em: Date;
    atualizado_em: Date;
  }>("select * from pacotes_do_catalogo where id = $1 and empresa_id = empresa_ativa()", [id]);
  const p = r.rows[0];
  if (!p) return null;
  const itens = await c.query<{ item_id: string; nome: string; quantidade: string; preco_centavos: string }>(
    `select ip.item_id, i.nome, ip.quantidade, i.preco_centavos from itens_do_pacote ip
       join itens_do_catalogo i on i.id = ip.item_id and i.empresa_id = ip.empresa_id
      where ip.pacote_id = $1 and ip.empresa_id = empresa_ativa() order by ip.ordem, i.nome`,
    [id],
  );
  const lista = itens.rows.map((l) => ({
    itemId: l.item_id,
    nome: l.nome,
    quantidade: Number(l.quantidade),
    precoCentavos: Number(l.preco_centavos),
  }));
  return {
    id: p.id,
    nome: p.nome,
    descricao: p.descricao,
    codigo: p.codigo,
    precoCentavos: Number(p.preco_centavos),
    moeda: p.moeda,
    recorrencia: p.recorrencia,
    situacao: p.situacao,
    itens: lista,
    somaDosItensCentavos: Math.round(lista.reduce((s, i) => s + i.precoCentavos * i.quantidade, 0)),
    criadoEm: p.criado_em.toISOString(),
    atualizadoEm: p.atualizado_em.toISOString(),
  };
}

/** As etiquetas citadas existem na empresa. */
async function conferirEtiquetas(c: pg.PoolClient, etiquetas: string[]) {
  if (etiquetas.length === 0) return;
  const r = await c.query<{ n: number }>(
    "select count(*)::int as n from etiquetas where empresa_id = empresa_ativa() and id = any($1::uuid[])",
    [etiquetas],
  );
  if (r.rows[0]?.n !== etiquetas.length)
    throw new RecusaDoCatalogo("Alguma etiqueta citada não existe nesta empresa.");
}

async function gravarEtiquetas(c: pg.PoolClient, itemId: string, etiquetas: string[]) {
  await c.query(
    "delete from etiquetas_de_item_do_catalogo where item_id = $1 and empresa_id = empresa_ativa()",
    [itemId],
  );
  if (etiquetas.length > 0)
    await c.query(
      `insert into etiquetas_de_item_do_catalogo (empresa_id, item_id, etiqueta_id)
       select empresa_ativa(), $1, unnest($2::uuid[])`,
      [itemId, etiquetas],
    );
}

export async function criarItem(
  c: pg.PoolClient,
  autor: { pessoaId: string | null; agenteId: string | null },
  p: PedidoDeItemDoCatalogo,
): Promise<ItemDoCatalogo> {
  await conferirEtiquetas(c, p.etiquetas ?? []);
  const r = await semCodigoRepetido(() =>
    c.query<{ id: string }>(
      `insert into itens_do_catalogo (empresa_id, tipo, nome, descricao, codigo, unidade, preco_centavos, moeda,
         recorrencia, criado_por, criado_por_agente_id)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [
        p.tipo,
        p.nome.trim(),
        p.descricao?.trim() || null,
        p.codigo ?? null,
        p.unidade ?? "unidade",
        p.precoCentavos,
        p.moeda ?? "BRL",
        p.recorrencia ?? "avulso",
        autor.pessoaId,
        autor.agenteId,
      ],
    ),
  );
  const id = r.rows[0]?.id as string;
  await gravarEtiquetas(c, id, p.etiquetas ?? []);
  return (await buscarItem(c, id)) as ItemDoCatalogo;
}

/** Pacotes ativos que usam o item (para não arquivar um item em uso). */
async function pacotesAtivosComOItem(c: pg.PoolClient, itemId: string): Promise<string[]> {
  const r = await c.query<{ nome: string }>(
    `select p.nome from itens_do_pacote ip join pacotes_do_catalogo p on p.id = ip.pacote_id and p.empresa_id = ip.empresa_id
      where ip.item_id = $1 and ip.empresa_id = empresa_ativa() and p.situacao = 'ativo' order by p.nome`,
    [itemId],
  );
  return r.rows.map((l) => l.nome);
}

const COLUNA_DO_CAMPO: Record<string, string> = {
  tipo: "tipo",
  nome: "nome",
  descricao: "descricao",
  codigo: "codigo",
  unidade: "unidade",
  precoCentavos: "preco_centavos",
  moeda: "moeda",
  recorrencia: "recorrencia",
  situacao: "situacao",
};

/** Muda um item: só o que vier muda. Devolve os campos que mudaram e o preço de antes. */
export async function mudarItem(
  c: pg.PoolClient,
  id: string,
  m: PedidoDeMudarItemDoCatalogo,
): Promise<{ item: ItemDoCatalogo; campos: string[]; precoAntes: number } | null> {
  const antes = await buscarItem(c, id, true);
  if (!antes) return null;
  const campos: string[] = [];
  const sets: string[] = [];
  const valores: unknown[] = [id];
  for (const [campo, coluna] of Object.entries(COLUNA_DO_CAMPO)) {
    const novo = (m as Record<string, unknown>)[campo];
    if (novo === undefined) continue;
    const limpo = typeof novo === "string" && campo !== "codigo" ? novo.trim() || null : novo;
    if (limpo === (antes as Record<string, unknown>)[campo]) continue;
    campos.push(campo);
    valores.push(limpo);
    sets.push(`${coluna} = $${valores.length}`);
  }
  if (m.situacao === "arquivado" && antes.situacao === "ativo") {
    const pacotes = await pacotesAtivosComOItem(c, id);
    if (pacotes.length > 0)
      throw new RecusaDoCatalogo(
        `Esse item está no pacote ${pacotes.join(", ")}. Tire do pacote ou arquive o pacote antes.`,
      );
  }
  if (m.moeda !== undefined && m.moeda !== antes.moeda && (await pacotesAtivosComOItem(c, id)).length > 0)
    throw new RecusaDoCatalogo("Esse item está num pacote ativo: a moeda dele tem que ser a do pacote.");
  if (sets.length > 0)
    await semCodigoRepetido(() =>
      c.query(
        `update itens_do_catalogo set ${sets.join(", ")}, atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()`,
        valores,
      ),
    );
  if (m.etiquetas !== undefined && [...m.etiquetas].sort().join() !== [...antes.etiquetas].sort().join()) {
    await conferirEtiquetas(c, m.etiquetas);
    await gravarEtiquetas(c, id, m.etiquetas);
    campos.push("etiquetas");
  }
  return { item: (await buscarItem(c, id)) as ItemDoCatalogo, campos, precoAntes: antes.precoCentavos };
}

/** Os itens do pacote existem, estão ativos e são da moeda do pacote. */
async function conferirItensDoPacote(c: pg.PoolClient, itens: { itemId: string }[], moeda: string) {
  const r = await c.query<{ id: string; nome: string; moeda: string; situacao: string }>(
    // FOR SHARE: arquivar ou trocar a moeda de um destes itens ao mesmo tempo espera este pacote ser gravado (e aí vê
    // o pacote), ou este pacote espera a mudança e vê o item já arquivado.
    `select id, nome, moeda, situacao from itens_do_catalogo
      where empresa_id = empresa_ativa() and id = any($1::uuid[]) for share`,
    [itens.map((i) => i.itemId)],
  );
  if (r.rows.length !== itens.length)
    throw new RecusaDoCatalogo("Algum item do pacote não existe neste catálogo.");
  const arquivado = r.rows.find((l) => l.situacao !== "ativo");
  if (arquivado) throw new RecusaDoCatalogo(`O item ${arquivado.nome} está arquivado.`);
  const outraMoeda = r.rows.find((l) => l.moeda !== moeda);
  if (outraMoeda)
    throw new RecusaDoCatalogo(
      `O item ${outraMoeda.nome} tem outra moeda: o pacote junta itens da mesma moeda.`,
    );
}

async function gravarItensDoPacote(
  c: pg.PoolClient,
  pacoteId: string,
  itens: { itemId: string; quantidade: number }[],
) {
  await c.query("delete from itens_do_pacote where pacote_id = $1 and empresa_id = empresa_ativa()", [
    pacoteId,
  ]);
  await c.query(
    `insert into itens_do_pacote (empresa_id, pacote_id, item_id, quantidade, ordem)
     select empresa_ativa(), $1, x.item_id, x.quantidade, x.ordem
       from unnest($2::uuid[], $3::numeric[]) with ordinality as x(item_id, quantidade, ordem)`,
    [pacoteId, itens.map((i) => i.itemId), itens.map((i) => i.quantidade)],
  );
}

export async function criarPacote(
  c: pg.PoolClient,
  pessoaId: string,
  p: PedidoDePacote,
): Promise<PacoteDoCatalogo> {
  const moeda = p.moeda ?? "BRL";
  await conferirItensDoPacote(c, p.itens, moeda);
  const r = await semCodigoRepetido(() =>
    c.query<{ id: string }>(
      `insert into pacotes_do_catalogo (empresa_id, nome, descricao, codigo, preco_centavos, moeda, recorrencia, criado_por)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7) returning id`,
      [
        p.nome.trim(),
        p.descricao?.trim() || null,
        p.codigo ?? null,
        p.precoCentavos,
        moeda,
        p.recorrencia ?? "avulso",
        pessoaId,
      ],
    ),
  );
  const id = r.rows[0]?.id as string;
  await gravarItensDoPacote(c, id, p.itens);
  return (await buscarPacote(c, id)) as PacoteDoCatalogo;
}

export async function mudarPacote(
  c: pg.PoolClient,
  id: string,
  m: PedidoDeMudarPacote,
): Promise<{ pacote: PacoteDoCatalogo; campos: string[] } | null> {
  const travado = await c.query(
    "select 1 from pacotes_do_catalogo where id = $1 and empresa_id = empresa_ativa() for update",
    [id],
  );
  if (travado.rowCount === 0) return null;
  const antes = (await buscarPacote(c, id)) as PacoteDoCatalogo;
  const campos: string[] = [];
  const sets: string[] = [];
  const valores: unknown[] = [id];
  for (const campo of [
    "nome",
    "descricao",
    "codigo",
    "precoCentavos",
    "moeda",
    "recorrencia",
    "situacao",
  ] as const) {
    const novo = m[campo];
    if (novo === undefined) continue;
    const limpo = typeof novo === "string" && campo !== "codigo" ? novo.trim() || null : novo;
    if (limpo === antes[campo]) continue;
    campos.push(campo);
    valores.push(limpo);
    sets.push(`${COLUNA_DO_CAMPO[campo]} = $${valores.length}`);
  }
  const moeda = m.moeda ?? antes.moeda;
  const ativo = (m.situacao ?? antes.situacao) === "ativo";
  if (m.itens !== undefined || (ativo && (m.moeda !== undefined || m.situacao === "ativo")))
    await conferirItensDoPacote(c, m.itens ?? antes.itens, moeda);
  if (sets.length > 0)
    await semCodigoRepetido(() =>
      c.query(
        `update pacotes_do_catalogo set ${sets.join(", ")}, atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()`,
        valores,
      ),
    );
  if (m.itens !== undefined) {
    await gravarItensDoPacote(c, id, m.itens);
    campos.push("itens");
  }
  return { pacote: (await buscarPacote(c, id)) as PacoteDoCatalogo, campos };
}
