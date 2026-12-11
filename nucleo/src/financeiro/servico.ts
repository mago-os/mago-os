/**
 * Financeiro, base (M10-01, decisão 0084): plano de contas, centros de custo e contas da empresa ativa. Tudo roda numa
 * conexão já aberta na empresa (comEmpresa ou comPessoa); a permissão é conferida por quem chama (ver para listar,
 * aprovar para configurar) e "verSensiveis" diz se os dados sensíveis das contas vão na resposta. Nada se apaga de
 * vez: arquivar é mudar a situação.
 */
import {
  CATEGORIAS_DOS_MODELOS,
  type CategoriaDoModelo,
  type CategoriaFinanceira,
  type CentroDeCusto,
  type ContaFinanceira,
  type FiltroDoFinanceiro,
  type ModeloDoPlanoDeContas,
  type PedidoDeCategoria,
  type PedidoDeCentroDeCusto,
  type PedidoDeContaFinanceira,
  type PedidoDeMudarCategoria,
  type PedidoDeMudarCentroDeCusto,
  type PedidoDeMudarContaFinanceira,
  type TipoDeCategoria,
} from "@mago-os/contratos";
import type pg from "pg";

/** Recusa com uma mensagem que a tela e o agente mostram. */
export class RecusaDoFinanceiro extends Error {}

/** Quem fez a mudança. */
export interface AutorNoFinanceiro {
  pessoaId: string | null;
}

/** Traduz as recusas do banco (código repetido, árvore, vínculo de outra empresa) numa mensagem. */
async function comRecusasDoBanco<T>(trabalho: () => Promise<T>): Promise<T> {
  try {
    return await trabalho();
  } catch (erro) {
    const e = erro as { code?: string; message?: string; constraint?: string };
    if (e.code === "23505") {
      if (e.constraint === "contas_financeiras_padrao_por_moeda")
        throw new RecusaDoFinanceiro("Já existe uma conta padrão para receber nessa moeda.");
      throw new RecusaDoFinanceiro("Esse código já está em uso.");
    }
    if (e.code === "23514" && e.message && /níveis|tipo|dela mesma/.test(e.message))
      throw new RecusaDoFinanceiro(`${primeiraMaiuscula(e.message)}.`);
    if (e.code === "23503") throw new RecusaDoFinanceiro("Não encontrei o que foi indicado nesta empresa.");
    throw erro;
  }
}

const primeiraMaiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function textoDeBusca(texto: string | undefined): string | null {
  return texto?.trim() ? `%${texto.trim().replace(/[\\%_]/g, (x) => `\\${x}`)}%` : null;
}

function situacoes(filtro: FiltroDoFinanceiro, ativa: string, arquivada: string): string[] {
  if (filtro.situacao === "todas") return [ativa, arquivada];
  return [filtro.situacao === "arquivadas" ? arquivada : ativa];
}

// ---------- Plano de contas ----------

interface LinhaDaCategoria {
  id: string;
  tipo: TipoDeCategoria;
  nome: string;
  codigo: string | null;
  categoria_pai_id: string | null;
  nivel: number;
  ordem: number;
  situacao: CategoriaFinanceira["situacao"];
  criado_em: Date;
  atualizado_em: Date;
}

const COLUNAS_DA_CATEGORIA =
  "id, tipo, nome, codigo, categoria_pai_id, nivel, ordem, situacao, criado_em, atualizado_em";

function paraCategoria(l: LinhaDaCategoria): CategoriaFinanceira {
  return {
    id: l.id,
    tipo: l.tipo,
    nome: l.nome,
    codigo: l.codigo,
    categoriaPaiId: l.categoria_pai_id,
    nivel: l.nivel,
    ordem: l.ordem,
    situacao: l.situacao,
    criadoEm: l.criado_em.toISOString(),
    atualizadoEm: l.atualizado_em.toISOString(),
  };
}

/** O plano de contas em ordem de árvore (receitas antes das despesas; cada mãe antes das filhas). */
export async function listarCategorias(
  c: pg.PoolClient,
  filtro: FiltroDoFinanceiro = {},
): Promise<CategoriaFinanceira[]> {
  const r = await c.query<LinhaDaCategoria>(
    `select ${COLUNAS_DA_CATEGORIA} from categorias_financeiras
      where empresa_id = empresa_ativa() and situacao = any($1::text[])
        and ($2::text is null or tipo = $2)
        and ($3::text is null or nome ilike $3 or codigo ilike $3)
      order by ordem, lower(nome)`,
    [situacoes(filtro, "ativa", "arquivada"), filtro.tipo ?? null, textoDeBusca(filtro.texto)],
  );
  return emOrdemDeArvore(r.rows.map(paraCategoria));
}

/** Põe cada categoria logo depois da mãe, irmãs pela ordem e pelo nome (as órfãs do filtro sobem ao 1º nível). */
export function emOrdemDeArvore(categorias: CategoriaFinanceira[]): CategoriaFinanceira[] {
  const ids = new Set(categorias.map((c) => c.id));
  const filhas = new Map<string | null, CategoriaFinanceira[]>();
  const emOrdem = [...categorias].sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, "pt-BR"));
  for (const cat of emOrdem) {
    const pai = cat.categoriaPaiId && ids.has(cat.categoriaPaiId) ? cat.categoriaPaiId : null;
    filhas.set(pai, [...(filhas.get(pai) ?? []), cat]);
  }
  const saida: CategoriaFinanceira[] = [];
  const descer = (pai: string | null) => {
    for (const cat of filhas.get(pai) ?? []) {
      saida.push(cat);
      descer(cat.id);
    }
  };
  for (const tipo of ["receita", "despesa"] as const) {
    for (const cat of filhas.get(null) ?? []) {
      if (cat.tipo !== tipo) continue;
      saida.push(cat);
      descer(cat.id);
    }
  }
  return saida;
}

export async function buscarCategoria(c: pg.PoolClient, id: string): Promise<CategoriaFinanceira | null> {
  const r = await c.query<LinhaDaCategoria>(
    `select ${COLUNAS_DA_CATEGORIA} from categorias_financeiras where empresa_id = empresa_ativa() and id = $1`,
    [id],
  );
  return r.rows[0] ? paraCategoria(r.rows[0]) : null;
}

async function maeAtiva(c: pg.PoolClient, id: string): Promise<CategoriaFinanceira> {
  const mae = await buscarCategoria(c, id);
  if (!mae) throw new RecusaDoFinanceiro("Não encontrei a categoria de cima.");
  if (mae.situacao !== "ativa") throw new RecusaDoFinanceiro("A categoria de cima está arquivada.");
  return mae;
}

export async function criarCategoria(
  c: pg.PoolClient,
  autor: AutorNoFinanceiro,
  pedido: PedidoDeCategoria,
): Promise<CategoriaFinanceira> {
  if (pedido.categoriaPaiId) {
    const mae = await maeAtiva(c, pedido.categoriaPaiId);
    if (mae.tipo !== pedido.tipo)
      throw new RecusaDoFinanceiro(`A categoria de cima é de ${mae.tipo}; a nova precisa ser do mesmo tipo.`);
  }
  return comRecusasDoBanco(async () => {
    const r = await c.query<LinhaDaCategoria>(
      `insert into categorias_financeiras (empresa_id, tipo, nome, codigo, categoria_pai_id, ordem, criado_por)
       values (empresa_ativa(), $1, $2, $3, $4, coalesce($5,
         (select coalesce(max(ordem), -1) + 1 from categorias_financeiras
           where empresa_id = empresa_ativa() and categoria_pai_id is not distinct from $4::uuid and tipo = $1)), $6)
       returning ${COLUNAS_DA_CATEGORIA}`,
      [
        pedido.tipo,
        pedido.nome.trim(),
        pedido.codigo ?? null,
        pedido.categoriaPaiId ?? null,
        pedido.ordem ?? null,
        autor.pessoaId,
      ],
    );
    return paraCategoria(r.rows[0] as LinhaDaCategoria);
  });
}

/**
 * Mudar uma categoria. Arquivar a de cima arquiva as de baixo; desarquivar uma filha pede a mãe ativa. Mudar de lugar
 * leva as filhas junto (o banco recusa se passar de 3 níveis).
 */
export async function mudarCategoria(
  c: pg.PoolClient,
  id: string,
  pedido: PedidoDeMudarCategoria,
): Promise<{ antes: CategoriaFinanceira; depois: CategoriaFinanceira } | null> {
  const antes = await buscarCategoria(c, id);
  if (!antes) return null;
  const paiNovo = pedido.categoriaPaiId === undefined ? antes.categoriaPaiId : pedido.categoriaPaiId;
  if (
    pedido.categoriaPaiId !== undefined &&
    pedido.categoriaPaiId !== null &&
    pedido.categoriaPaiId !== antes.categoriaPaiId
  ) {
    const mae = await maeAtiva(c, pedido.categoriaPaiId);
    if (mae.tipo !== antes.tipo)
      throw new RecusaDoFinanceiro("A categoria só pode ficar abaixo de uma do mesmo tipo.");
  }
  if (pedido.situacao === "ativa" && antes.situacao === "arquivada" && paiNovo) {
    const mae = await buscarCategoria(c, paiNovo);
    if (mae?.situacao !== "ativa") throw new RecusaDoFinanceiro("Desarquive primeiro a categoria de cima.");
  }
  await comRecusasDoBanco(() =>
    c.query(
      `update categorias_financeiras set
         nome = coalesce($2, nome),
         codigo = case when $3::boolean then $4 else codigo end,
         categoria_pai_id = case when $5::boolean then $6::uuid else categoria_pai_id end,
         ordem = coalesce($7, ordem),
         situacao = coalesce($8, situacao),
         atualizado_em = now()
       where empresa_id = empresa_ativa() and id = $1`,
      [
        id,
        pedido.nome?.trim() ?? null,
        pedido.codigo !== undefined,
        pedido.codigo ?? null,
        pedido.categoriaPaiId !== undefined,
        pedido.categoriaPaiId ?? null,
        pedido.ordem ?? null,
        pedido.situacao ?? null,
      ],
    ),
  );
  if (pedido.situacao === "arquivada" && antes.situacao === "ativa") {
    // As de baixo (até 2 níveis) vão junto.
    await c.query(
      `update categorias_financeiras set situacao = 'arquivada', atualizado_em = now()
        where empresa_id = empresa_ativa() and situacao = 'ativa'
          and (categoria_pai_id = $1 or categoria_pai_id in
               (select id from categorias_financeiras where empresa_id = empresa_ativa() and categoria_pai_id = $1))`,
      [id],
    );
  }
  const depois = await buscarCategoria(c, id);
  return depois ? { antes, depois } : null;
}

/** Se a empresa já tem lançamentos (mesmo cancelados): com eles, o plano de contas não troca de modelo. */
export async function temLancamentos(c: pg.PoolClient): Promise<boolean> {
  const r = await c.query("select 1 from lancamentos_financeiros where empresa_id = empresa_ativa() limit 1");
  return (r.rowCount ?? 0) > 0;
}

/**
 * Usar um modelo do plano de contas (decisão 0084, item 3).
 * - trocar: recusado se já há lançamentos; arquiva as categorias ativas e cria as do modelo.
 * - acrescentar: cria só as que faltam, pelo nome (sem maiúsculas e acentos de diferença) e pelo tipo, no mesmo lugar
 *   da árvore; uma categoria de cima que já existe recebe as filhas que faltam.
 * Devolve quantas criou e quantas arquivou.
 */
export async function usarModelo(
  c: pg.PoolClient,
  autor: AutorNoFinanceiro,
  modelo: ModeloDoPlanoDeContas,
  modo: "trocar" | "acrescentar",
): Promise<{ criadas: number; arquivadas: number }> {
  // Dois pedidos ao mesmo tempo na mesma empresa esperam um pelo outro.
  await c.query("select pg_advisory_xact_lock(hashtext('plano_de_contas:' || empresa_ativa()::text))");
  let arquivadas = 0;
  if (modo === "trocar") {
    if (await temLancamentos(c))
      throw new RecusaDoFinanceiro(
        'A empresa já tem lançamentos. Use "Trazer categorias de outro modelo" e arquive as que não quiser.',
      );
    const r = await c.query(
      `update categorias_financeiras set situacao = 'arquivada', atualizado_em = now()
        where empresa_id = empresa_ativa() and situacao = 'ativa'`,
    );
    arquivadas = r.rowCount ?? 0;
  }
  const existentes = await c.query<{
    id: string;
    tipo: TipoDeCategoria;
    nome: string;
    categoria_pai_id: string | null;
  }>(
    `select id, tipo, nome, categoria_pai_id from categorias_financeiras
      where empresa_id = empresa_ativa() and situacao = 'ativa'`,
  );
  const chave = (tipo: string, pai: string | null, nome: string) =>
    `${tipo}|${pai ?? ""}|${nome.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim()}`;
  const ja = new Map(existentes.rows.map((l) => [chave(l.tipo, l.categoria_pai_id, l.nome), l.id]));
  let criadas = 0;
  const criar = async (tipo: TipoDeCategoria, nome: string, pai: string | null, ordem: number) => {
    const existente = ja.get(chave(tipo, pai, nome));
    if (existente) return existente;
    const r = await c.query<{ id: string }>(
      `insert into categorias_financeiras (empresa_id, tipo, nome, categoria_pai_id, ordem, criado_por)
       values (empresa_ativa(), $1, $2, $3, $4, $5) returning id`,
      [tipo, nome, pai, ordem, autor.pessoaId],
    );
    criadas++;
    const id = (r.rows[0] as { id: string }).id;
    ja.set(chave(tipo, pai, nome), id);
    return id;
  };
  const conteudo = CATEGORIAS_DOS_MODELOS[modelo];
  for (const tipo of ["receita", "despesa"] as const) {
    const lista: readonly CategoriaDoModelo[] = conteudo[tipo];
    for (const [i, cat] of lista.entries()) {
      const id = await criar(tipo, cat.nome, null, 100 + i);
      for (const [j, filha] of (cat.filhas ?? []).entries()) await criar(tipo, filha, id, j);
    }
  }
  return { criadas, arquivadas };
}

// ---------- Centros de custo ----------

interface LinhaDoCentro {
  id: string;
  nome: string;
  codigo: string | null;
  projeto_id: string | null;
  contato_id: string | null;
  situacao: CentroDeCusto["situacao"];
  criado_em: Date;
  atualizado_em: Date;
}

const COLUNAS_DO_CENTRO = "id, nome, codigo, projeto_id, contato_id, situacao, criado_em, atualizado_em";

function paraCentro(l: LinhaDoCentro): CentroDeCusto {
  return {
    id: l.id,
    nome: l.nome,
    codigo: l.codigo,
    projetoId: l.projeto_id,
    contatoId: l.contato_id,
    situacao: l.situacao,
    criadoEm: l.criado_em.toISOString(),
    atualizadoEm: l.atualizado_em.toISOString(),
  };
}

export async function listarCentrosDeCusto(
  c: pg.PoolClient,
  filtro: FiltroDoFinanceiro = {},
): Promise<CentroDeCusto[]> {
  const r = await c.query<LinhaDoCentro>(
    `select ${COLUNAS_DO_CENTRO} from centros_de_custo
      where empresa_id = empresa_ativa() and situacao = any($1::text[])
        and ($2::text is null or nome ilike $2 or codigo ilike $2)
      order by lower(nome) limit 500`,
    [situacoes(filtro, "ativo", "arquivado"), textoDeBusca(filtro.texto)],
  );
  return r.rows.map(paraCentro);
}

export async function buscarCentroDeCusto(c: pg.PoolClient, id: string): Promise<CentroDeCusto | null> {
  const r = await c.query<LinhaDoCentro>(
    `select ${COLUNAS_DO_CENTRO} from centros_de_custo where empresa_id = empresa_ativa() and id = $1`,
    [id],
  );
  return r.rows[0] ? paraCentro(r.rows[0]) : null;
}

export async function criarCentroDeCusto(
  c: pg.PoolClient,
  autor: AutorNoFinanceiro,
  pedido: PedidoDeCentroDeCusto,
): Promise<CentroDeCusto> {
  return comRecusasDoBanco(async () => {
    const r = await c.query<LinhaDoCentro>(
      `insert into centros_de_custo (empresa_id, nome, codigo, projeto_id, contato_id, criado_por)
       values (empresa_ativa(), $1, $2, $3, $4, $5) returning ${COLUNAS_DO_CENTRO}`,
      [
        pedido.nome.trim(),
        pedido.codigo ?? null,
        pedido.projetoId ?? null,
        pedido.contatoId ?? null,
        autor.pessoaId,
      ],
    );
    return paraCentro(r.rows[0] as LinhaDoCentro);
  });
}

export async function mudarCentroDeCusto(
  c: pg.PoolClient,
  id: string,
  pedido: PedidoDeMudarCentroDeCusto,
): Promise<{ antes: CentroDeCusto; depois: CentroDeCusto } | null> {
  const antes = await buscarCentroDeCusto(c, id);
  if (!antes) return null;
  // Ligar a um projeto desliga do contato, e vice-versa.
  const projetoId =
    pedido.projetoId !== undefined ? pedido.projetoId : pedido.contatoId ? null : antes.projetoId;
  const contatoId =
    pedido.contatoId !== undefined ? pedido.contatoId : pedido.projetoId ? null : antes.contatoId;
  if (projetoId && contatoId)
    throw new RecusaDoFinanceiro("Ligue o centro de custo a um projeto ou a um contato, não aos dois.");
  await comRecusasDoBanco(() =>
    c.query(
      `update centros_de_custo set
         nome = coalesce($2, nome),
         codigo = case when $3::boolean then $4 else codigo end,
         projeto_id = $5, contato_id = $6,
         situacao = coalesce($7, situacao),
         atualizado_em = now()
       where empresa_id = empresa_ativa() and id = $1`,
      [
        id,
        pedido.nome?.trim() ?? null,
        pedido.codigo !== undefined,
        pedido.codigo ?? null,
        projetoId,
        contatoId,
        pedido.situacao ?? null,
      ],
    ),
  );
  const depois = await buscarCentroDeCusto(c, id);
  return depois ? { antes, depois } : null;
}

// ---------- Contas ----------

interface LinhaDaConta {
  id: string;
  nome: string;
  tipo: ContaFinanceira["tipo"];
  banco: string | null;
  codigo_do_banco: string | null;
  agencia: string | null;
  numero: string | null;
  moeda: ContaFinanceira["moeda"];
  saldo_inicial_centavos: string;
  saldo_inicial_em: string;
  padrao_para_receber: boolean;
  situacao: ContaFinanceira["situacao"];
  criado_em: Date;
  atualizado_em: Date;
}

const COLUNAS_DA_CONTA = `id, nome, tipo, banco, codigo_do_banco, agencia, numero, moeda, saldo_inicial_centavos,
  to_char(saldo_inicial_em, 'YYYY-MM-DD') as saldo_inicial_em, padrao_para_receber, situacao, criado_em, atualizado_em`;

/** A conta como sai para quem pediu: sem os dados sensíveis para quem não os vê. */
export function paraConta(l: LinhaDaConta, verSensiveis: boolean): ContaFinanceira {
  const conta: ContaFinanceira = {
    id: l.id,
    nome: l.nome,
    tipo: l.tipo,
    banco: l.banco,
    codigoDoBanco: l.codigo_do_banco,
    moeda: l.moeda,
    padraoParaReceber: l.padrao_para_receber,
    situacao: l.situacao,
    sensiveis: verSensiveis,
    criadoEm: l.criado_em.toISOString(),
    atualizadoEm: l.atualizado_em.toISOString(),
  };
  if (verSensiveis) {
    conta.agencia = l.agencia;
    conta.numero = l.numero;
    conta.saldoInicialCentavos = Number(l.saldo_inicial_centavos);
    conta.saldoInicialEm = l.saldo_inicial_em;
  }
  return conta;
}

export async function listarContas(
  c: pg.PoolClient,
  verSensiveis: boolean,
  filtro: FiltroDoFinanceiro = {},
): Promise<ContaFinanceira[]> {
  const r = await c.query<LinhaDaConta>(
    `select ${COLUNAS_DA_CONTA} from contas_financeiras
      where empresa_id = empresa_ativa() and situacao = any($1::text[])
        and ($2::text is null or nome ilike $2 or banco ilike $2)
      order by padrao_para_receber desc, lower(nome) limit 200`,
    [situacoes(filtro, "ativa", "arquivada"), textoDeBusca(filtro.texto)],
  );
  return r.rows.map((l) => paraConta(l, verSensiveis));
}

export async function buscarConta(
  c: pg.PoolClient,
  id: string,
  verSensiveis: boolean,
): Promise<ContaFinanceira | null> {
  const r = await c.query<LinhaDaConta>(
    `select ${COLUNAS_DA_CONTA} from contas_financeiras where empresa_id = empresa_ativa() and id = $1`,
    [id],
  );
  return r.rows[0] ? paraConta(r.rows[0], verSensiveis) : null;
}

/** Quem não vê os dados sensíveis não pode gravá-los (nem às cegas). */
function semSensiveisSemPermissao(pedido: Partial<Record<string, unknown>>, verSensiveis: boolean): void {
  if (verSensiveis) return;
  const campos = ["agencia", "numero", "saldoInicialCentavos", "saldoInicialEm"].filter(
    (k) => pedido[k] !== undefined,
  );
  if (campos.length > 0)
    throw new RecusaDoFinanceiro(
      "Saldo inicial, agência e número da conta só podem ser informados por quem vê os dados sensíveis do financeiro.",
    );
}

export async function criarConta(
  c: pg.PoolClient,
  autor: AutorNoFinanceiro,
  pedido: PedidoDeContaFinanceira,
  verSensiveis: boolean,
): Promise<ContaFinanceira> {
  semSensiveisSemPermissao(pedido as Record<string, unknown>, verSensiveis);
  return comRecusasDoBanco(async () => {
    const r = await c.query<LinhaDaConta>(
      `insert into contas_financeiras (empresa_id, nome, tipo, banco, codigo_do_banco, agencia, numero, moeda,
         saldo_inicial_centavos, saldo_inicial_em, padrao_para_receber, criado_por)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8,
         -- Sem dia, hoje no fuso da empresa (o saldo conta as baixas e transferências desse dia em diante).
         coalesce($9::date, (select (now() at time zone coalesce(fuso_horario, 'UTC'))::date
                               from empresas where id = empresa_ativa())), $10, $11)
       returning ${COLUNAS_DA_CONTA}`,
      [
        pedido.nome.trim(),
        pedido.tipo,
        pedido.banco?.trim() || null,
        pedido.codigoDoBanco ?? null,
        pedido.agencia ?? null,
        pedido.numero ?? null,
        pedido.moeda ?? "BRL",
        pedido.saldoInicialCentavos ?? 0,
        pedido.saldoInicialEm ?? null,
        pedido.padraoParaReceber ?? false,
        autor.pessoaId,
      ],
    );
    return paraConta(r.rows[0] as LinhaDaConta, verSensiveis);
  });
}

export async function mudarConta(
  c: pg.PoolClient,
  id: string,
  pedido: PedidoDeMudarContaFinanceira,
  verSensiveis: boolean,
): Promise<{ antes: ContaFinanceira; depois: ContaFinanceira } | null> {
  semSensiveisSemPermissao(pedido as Record<string, unknown>, verSensiveis);
  const antes = await buscarConta(c, id, verSensiveis);
  if (!antes) return null;
  const arquivando = pedido.situacao === "arquivada";
  await comRecusasDoBanco(() =>
    c.query(
      `update contas_financeiras set
         nome = coalesce($2, nome),
         tipo = coalesce($3, tipo),
         banco = case when $4::boolean then $5 else banco end,
         codigo_do_banco = case when $6::boolean then $7 else codigo_do_banco end,
         agencia = case when $8::boolean then $9 else agencia end,
         numero = case when $10::boolean then $11 else numero end,
         saldo_inicial_centavos = coalesce($12, saldo_inicial_centavos),
         saldo_inicial_em = coalesce($13::date, saldo_inicial_em),
         padrao_para_receber = case when $15::boolean then false else coalesce($14, padrao_para_receber) end,
         situacao = coalesce($16, situacao),
         atualizado_em = now()
       where empresa_id = empresa_ativa() and id = $1`,
      [
        id,
        pedido.nome?.trim() ?? null,
        pedido.tipo ?? null,
        pedido.banco !== undefined,
        pedido.banco?.trim() || null,
        pedido.codigoDoBanco !== undefined,
        pedido.codigoDoBanco ?? null,
        pedido.agencia !== undefined,
        pedido.agencia ?? null,
        pedido.numero !== undefined,
        pedido.numero ?? null,
        pedido.saldoInicialCentavos ?? null,
        pedido.saldoInicialEm ?? null,
        pedido.padraoParaReceber ?? null,
        arquivando,
        pedido.situacao ?? null,
      ],
    ),
  );
  const depois = await buscarConta(c, id, verSensiveis);
  return depois ? { antes, depois } : null;
}

/** Os campos que mudaram entre duas versões (para a auditoria, sem os valores). */
export function camposQueMudaram<T extends Record<string, unknown>>(antes: T, depois: T): string[] {
  return Object.keys(depois).filter(
    (k) => k !== "atualizadoEm" && JSON.stringify(antes[k]) !== JSON.stringify(depois[k]),
  );
}
