/**
 * Filas, categorias, prazos (SLA) e horário do atendimento (M11-02, decisão 0103). Tudo roda numa conexão já aberta na
 * empresa. A distribuição e o relógio do prazo ficam aqui; os chamados (servico.ts) chamam nos pontos certos.
 *
 * Nada sem dono (regra 13): a distribuição sempre termina numa pessoa ativa. No rodízio, a pessoa disponível da fila
 * que recebeu há mais tempo; no manual (ou sem ninguém disponível), o chamado fica "na fila" com quem cuida dela (o
 * gestor da fila, se ativo, ou quem cuida do atendimento) e as pessoas da fila são avisadas. Os avisos de prazo seguem
 * a ordem: o responsável (se ainda ativo), o gestor da fila, o gestor da área atendimento e os administradores.
 */
import {
  type CategoriaDeChamado,
  type DistribuicaoDaFila,
  type Feriado,
  type Fila,
  feriadosNacionais,
  HORARIO_PADRAO,
  type HorarioDeAtendimento,
  type HorarioDoAtendimento,
  MAXIMO_DE_CATEGORIAS,
  MAXIMO_DE_FERIADOS,
  MAXIMO_DE_FILAS,
  MAXIMO_DE_REGRAS_DE_PRAZO,
  type MembroDaFila,
  PERCENTUAL_DO_AVISO_PADRAO,
  type PedidoDeCategoriaDeChamado,
  type PedidoDeDisponibilidade,
  type PedidoDeFeriado,
  type PedidoDeFila,
  type PedidoDeRegraDePrazo,
  PRAZOS_PADRAO,
  type PrioridadeDoChamado,
  type RegraDePrazo,
  type SituacaoDoChamado,
  type TipoDeAviso,
} from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import { comEmpresa } from "../empresa.ts";
import { type Calendario, minutosUteis, somarMinutosUteis } from "./relogio.ts";
import { pessoaQueCuidaDoAtendimento, RecusaDoAtendimento } from "./servico.ts";

/** As situações em que o relógio do prazo conta. */
const SITUACOES_QUE_CONTAM: readonly SituacaoDoChamado[] = ["novo", "aberto"];

// ------------------------------------------------------------------------------------------------ horário e feriados

export async function horarioDoAtendimento(c: pg.PoolClient): Promise<HorarioDoAtendimento> {
  const r = await c.query<{ horario: HorarioDeAtendimento | null; percentual_do_aviso: number }>(
    "select horario, percentual_do_aviso from configuracoes_do_atendimento where empresa_id = empresa_ativa()",
  );
  return {
    horario: r.rows[0]?.horario ?? HORARIO_PADRAO,
    percentualDoAviso: r.rows[0]?.percentual_do_aviso ?? PERCENTUAL_DO_AVISO_PADRAO,
  };
}

export async function salvarHorarioDoAtendimento(
  c: pg.PoolClient,
  p: HorarioDoAtendimento,
): Promise<HorarioDoAtendimento> {
  await c.query(
    `insert into configuracoes_do_atendimento (empresa_id, horario, percentual_do_aviso) values (empresa_ativa(), $1, $2)
     on conflict (empresa_id) do update set horario = excluded.horario,
       percentual_do_aviso = excluded.percentual_do_aviso, atualizado_em = now()`,
    [JSON.stringify(p.horario), p.percentualDoAviso],
  );
  return horarioDoAtendimento(c);
}

export async function listarFeriados(c: pg.PoolClient): Promise<Feriado[]> {
  const r = await c.query<{ id: string; dia: string; nome: string }>(
    `select id, to_char(dia, 'YYYY-MM-DD') as dia, nome from feriados_do_atendimento
      where empresa_id = empresa_ativa() order by dia`,
  );
  return r.rows;
}

async function contarFeriados(c: pg.PoolClient): Promise<number> {
  const r = await c.query<{ n: string }>(
    "select count(*) as n from feriados_do_atendimento where empresa_id = empresa_ativa()",
  );
  return Number(r.rows[0]?.n ?? 0);
}

export async function criarFeriado(c: pg.PoolClient, p: PedidoDeFeriado): Promise<Feriado> {
  if ((await contarFeriados(c)) >= MAXIMO_DE_FERIADOS)
    throw new RecusaDoAtendimento(`A empresa tem até ${MAXIMO_DE_FERIADOS} feriados cadastrados.`);
  const r = await c.query<{ id: string }>(
    `insert into feriados_do_atendimento (empresa_id, dia, nome) values (empresa_ativa(), $1, $2)
     on conflict (empresa_id, dia) do nothing returning id`,
    [p.dia, p.nome.trim()],
  );
  if (!r.rows[0]) throw new RecusaDoAtendimento("Esse dia já é feriado.");
  return { id: r.rows[0].id, dia: p.dia, nome: p.nome.trim() };
}

export async function apagarFeriado(c: pg.PoolClient, id: string): Promise<boolean> {
  const r = await c.query(
    "delete from feriados_do_atendimento where id = $1 and empresa_id = empresa_ativa()",
    [id],
  );
  return (r.rowCount ?? 0) > 0;
}

/** Os feriados nacionais do ano; os dias já cadastrados ficam como estão. Devolve quantos entraram. */
export async function trazerFeriadosNacionais(c: pg.PoolClient, ano: number): Promise<number> {
  const novos = feriadosNacionais(ano);
  if ((await contarFeriados(c)) + novos.length > MAXIMO_DE_FERIADOS)
    throw new RecusaDoAtendimento(`A empresa tem até ${MAXIMO_DE_FERIADOS} feriados cadastrados.`);
  let entraram = 0;
  for (const f of novos) {
    const r = await c.query(
      `insert into feriados_do_atendimento (empresa_id, dia, nome) values (empresa_ativa(), $1, $2)
       on conflict (empresa_id, dia) do nothing`,
      [f.dia, f.nome],
    );
    entraram += r.rowCount ?? 0;
  }
  return entraram;
}

/** O calendário da empresa: o fuso dela, o horário e os feriados de perto (dois anos para trás e para a frente). */
export async function calendarioDaEmpresa(c: pg.PoolClient): Promise<Calendario> {
  const { horario } = await horarioDoAtendimento(c);
  const fuso = await c.query<{ fuso: string }>(
    "select coalesce(fuso_horario, 'America/Sao_Paulo') as fuso from empresas where id = empresa_ativa()",
  );
  const feriados = await c.query<{ dia: string }>(
    `select to_char(dia, 'YYYY-MM-DD') as dia from feriados_do_atendimento
      where empresa_id = empresa_ativa() and dia between current_date - 730 and current_date + 730`,
  );
  return {
    fuso: fuso.rows[0]?.fuso ?? "America/Sao_Paulo",
    horario,
    feriados: new Set(feriados.rows.map((f) => f.dia)),
  };
}

// ------------------------------------------------------------------------------------------------------------ filas

interface LinhaDaFila {
  id: string;
  nome: string;
  gestor_pessoa_id: string | null;
  gestor_nome: string | null;
  distribuicao: DistribuicaoDaFila;
  padrao: boolean;
  criada_em: Date;
}

async function membrosDasFilas(c: pg.PoolClient, ids: string[]): Promise<Map<string, MembroDaFila[]>> {
  const r = await c.query<{
    fila_id: string;
    pessoa_id: string | null;
    pessoa_nome: string | null;
    agente_id: string | null;
    agente_nome: string | null;
    disponivel: boolean;
    ausente_ate: string | null;
    ultimo_chamado_em: Date | null;
  }>(
    `select m.fila_id, m.pessoa_id, p.nome as pessoa_nome, m.agente_id, a.nome as agente_nome, m.disponivel,
            to_char(m.ausente_ate, 'YYYY-MM-DD') as ausente_ate, m.ultimo_chamado_em
       from membros_da_fila m
       left join pessoas p on p.id = m.pessoa_id
       left join agentes a on a.id = m.agente_id and a.empresa_id = m.empresa_id
      where m.empresa_id = empresa_ativa() and m.fila_id = any($1::uuid[])
      order by coalesce(p.nome, a.nome)`,
    [ids],
  );
  const mapa = new Map<string, MembroDaFila[]>();
  for (const m of r.rows) {
    const lista = mapa.get(m.fila_id) ?? [];
    lista.push({
      pessoa: m.pessoa_id ? { id: m.pessoa_id, nome: m.pessoa_nome ?? "" } : null,
      agente: m.agente_id ? { id: m.agente_id, nome: m.agente_nome ?? "" } : null,
      disponivel: m.disponivel,
      ausenteAte: m.ausente_ate,
      ultimoChamadoEm: m.ultimo_chamado_em ? m.ultimo_chamado_em.toISOString() : null,
    });
    mapa.set(m.fila_id, lista);
  }
  return mapa;
}

export async function listarFilas(c: pg.PoolClient): Promise<Fila[]> {
  const r = await c.query<LinhaDaFila>(
    `select f.id, f.nome, f.gestor_pessoa_id, p.nome as gestor_nome, f.distribuicao, f.padrao, f.criada_em
       from filas_de_atendimento f left join pessoas p on p.id = f.gestor_pessoa_id
      where f.empresa_id = empresa_ativa() order by f.padrao desc, f.nome`,
  );
  const membros = await membrosDasFilas(
    c,
    r.rows.map((f) => f.id),
  );
  return r.rows.map((f) => ({
    id: f.id,
    nome: f.nome,
    gestor: f.gestor_pessoa_id ? { id: f.gestor_pessoa_id, nome: f.gestor_nome ?? "" } : null,
    distribuicao: f.distribuicao,
    padrao: f.padrao,
    membros: membros.get(f.id) ?? [],
    criadaEm: f.criada_em.toISOString(),
  }));
}

export async function buscarFila(c: pg.PoolClient, id: string): Promise<Fila | null> {
  return (await listarFilas(c)).find((f) => f.id === id) ?? null;
}

/**
 * A fila padrão da empresa. Quando a empresa ainda não tem nenhuma, nasce "Atendimento", com quem cuida do
 * atendimento como gestor e única pessoa (o administrador acerta depois).
 */
export async function garantirFilaPadrao(c: pg.PoolClient): Promise<string> {
  await c.query("select pg_advisory_xact_lock(hashtextextended(empresa_ativa()::text || ':fila-padrao', 0))");
  const r = await c.query<{ id: string }>(
    "select id from filas_de_atendimento where empresa_id = empresa_ativa() and padrao",
  );
  if (r.rows[0]) return r.rows[0].id;
  const pessoa = await pessoaQueCuidaDoAtendimento(c, null);
  const nome = await c.query<{ n: string }>(
    "select count(*) as n from filas_de_atendimento where empresa_id = empresa_ativa() and lower(nome) = 'atendimento'",
  );
  const f = await c.query<{ id: string }>(
    `insert into filas_de_atendimento (empresa_id, nome, gestor_pessoa_id, padrao) values (empresa_ativa(), $1, $2, true)
     returning id`,
    [Number(nome.rows[0]?.n ?? 0) > 0 ? "Atendimento (padrão)" : "Atendimento", pessoa],
  );
  const id = f.rows[0]?.id as string;
  await c.query(
    "insert into membros_da_fila (empresa_id, fila_id, pessoa_id) values (empresa_ativa(), $1, $2)",
    [id, pessoa],
  );
  return id;
}

async function conferirPessoasAtivas(c: pg.PoolClient, todas: string[]) {
  const ids = [...new Set(todas)];
  if (ids.length === 0) return;
  const r = await c.query<{ n: string }>(
    `select count(*) as n from vinculos where empresa_id = empresa_ativa() and situacao = 'ativo'
        and pessoa_id = any($1::uuid[])`,
    [ids],
  );
  if (Number(r.rows[0]?.n ?? 0) !== ids.length)
    throw new RecusaDoAtendimento("Toda pessoa da fila precisa estar ativa na empresa.");
}

async function conferirAgentes(c: pg.PoolClient, ids: string[]) {
  if (ids.length === 0) return;
  const r = await c.query<{ n: string }>(
    `select count(*) as n from agentes where empresa_id = empresa_ativa() and situacao <> 'desligado'
        and id = any($1::uuid[])`,
    [ids],
  );
  if (Number(r.rows[0]?.n ?? 0) !== ids.length) throw new RecusaDoAtendimento("Algum agente não está ativo.");
}

async function nomeLivre(c: pg.PoolClient, nome: string, menosId: string | null) {
  const r = await c.query(
    `select 1 from filas_de_atendimento where empresa_id = empresa_ativa() and lower(trim(nome)) = lower(trim($1))
        and id is distinct from $2`,
    [nome, menosId],
  );
  if (r.rowCount) throw new RecusaDoAtendimento("Já existe uma fila com esse nome.");
}

/** Grava os membros: quem já estava guarda a disponibilidade e a vez do rodízio. */
async function gravarMembros(c: pg.PoolClient, filaId: string, pessoaIds: string[], agenteIds: string[]) {
  await c.query(
    `delete from membros_da_fila where empresa_id = empresa_ativa() and fila_id = $1
        and ((pessoa_id is not null and not (pessoa_id = any($2::uuid[])))
          or (agente_id is not null and not (agente_id = any($3::uuid[]))))`,
    [filaId, pessoaIds, agenteIds],
  );
  for (const p of pessoaIds)
    await c.query(
      `insert into membros_da_fila (empresa_id, fila_id, pessoa_id)
       select empresa_ativa(), $1, $2
        where not exists (select 1 from membros_da_fila where fila_id = $1 and pessoa_id = $2)`,
      [filaId, p],
    );
  for (const a of agenteIds)
    await c.query(
      `insert into membros_da_fila (empresa_id, fila_id, agente_id)
       select empresa_ativa(), $1, $2
        where not exists (select 1 from membros_da_fila where fila_id = $1 and agente_id = $2)`,
      [filaId, a],
    );
}

export async function criarFila(c: pg.PoolClient, p: PedidoDeFila): Promise<Fila> {
  const n = await c.query<{ n: string }>(
    "select count(*) as n from filas_de_atendimento where empresa_id = empresa_ativa()",
  );
  if (Number(n.rows[0]?.n ?? 0) >= MAXIMO_DE_FILAS)
    throw new RecusaDoAtendimento(`A empresa tem até ${MAXIMO_DE_FILAS} filas.`);
  await nomeLivre(c, p.nome, null);
  await conferirPessoasAtivas(c, [...p.pessoaIds, ...(p.gestorPessoaId ? [p.gestorPessoaId] : [])]);
  await conferirAgentes(c, p.agenteIds ?? []);
  // A primeira fila da empresa já nasce padrão.
  const tem = await c.query(
    "select 1 from filas_de_atendimento where empresa_id = empresa_ativa() and padrao",
  );
  const padrao = p.padrao === true || !tem.rowCount;
  if (padrao)
    await c.query(
      "update filas_de_atendimento set padrao = false where empresa_id = empresa_ativa() and padrao",
    );
  const r = await c.query<{ id: string }>(
    `insert into filas_de_atendimento (empresa_id, nome, gestor_pessoa_id, distribuicao, padrao)
     values (empresa_ativa(), $1, $2, $3, $4) returning id`,
    [p.nome.trim(), p.gestorPessoaId ?? null, p.distribuicao ?? "manual", padrao],
  );
  const id = r.rows[0]?.id as string;
  await gravarMembros(c, id, p.pessoaIds, p.agenteIds ?? []);
  return (await buscarFila(c, id)) as Fila;
}

export async function mudarFila(c: pg.PoolClient, id: string, p: PedidoDeFila): Promise<Fila | null> {
  const antes = await c.query<{ padrao: boolean }>(
    "select padrao from filas_de_atendimento where id = $1 and empresa_id = empresa_ativa() for update",
    [id],
  );
  if (!antes.rows[0]) return null;
  await nomeLivre(c, p.nome, id);
  await conferirPessoasAtivas(c, [...p.pessoaIds, ...(p.gestorPessoaId ? [p.gestorPessoaId] : [])]);
  await conferirAgentes(c, p.agenteIds ?? []);
  if (p.padrao === true && !antes.rows[0].padrao)
    await c.query(
      "update filas_de_atendimento set padrao = false where empresa_id = empresa_ativa() and padrao",
    );
  await c.query(
    `update filas_de_atendimento set nome = $2, gestor_pessoa_id = $3, distribuicao = $4, padrao = $5
      where id = $1 and empresa_id = empresa_ativa()`,
    [
      id,
      p.nome.trim(),
      p.gestorPessoaId ?? null,
      p.distribuicao ?? "manual",
      antes.rows[0].padrao || p.padrao === true,
    ],
  );
  await gravarMembros(c, id, p.pessoaIds, p.agenteIds ?? []);
  return buscarFila(c, id);
}

/** Apaga uma fila que não é a padrão: os chamados dela vão para a padrão, as categorias ficam sem fila. */
export async function apagarFila(c: pg.PoolClient, id: string): Promise<boolean> {
  const r = await c.query<{ padrao: boolean }>(
    "select padrao from filas_de_atendimento where id = $1 and empresa_id = empresa_ativa() for update",
    [id],
  );
  if (!r.rows[0]) return false;
  if (r.rows[0].padrao)
    throw new RecusaDoAtendimento("A fila padrão não se apaga. Escolha outra como padrão antes.");
  const padrao = await garantirFilaPadrao(c);
  await c.query("update chamados set fila_id = $2 where fila_id = $1 and empresa_id = empresa_ativa()", [
    id,
    padrao,
  ]);
  await c.query("delete from filas_de_atendimento where id = $1 and empresa_id = empresa_ativa()", [id]);
  return true;
}

/** A disponibilidade da pessoa em todas as filas em que está. */
export async function mudarDisponibilidade(
  c: pg.PoolClient,
  pessoaId: string,
  p: PedidoDeDisponibilidade,
): Promise<number> {
  const r = await c.query(
    `update membros_da_fila set disponivel = $2, ausente_ate = $3
      where empresa_id = empresa_ativa() and pessoa_id = $1`,
    [pessoaId, p.disponivel, p.ausenteAte ?? null],
  );
  return r.rowCount ?? 0;
}

/** As filas em que a pessoa está (para o alcance "meus" dos chamados). */
export async function filasDaPessoa(c: pg.PoolClient, pessoaId: string): Promise<string[]> {
  const r = await c.query<{ fila_id: string }>(
    "select fila_id from membros_da_fila where empresa_id = empresa_ativa() and pessoa_id = $1",
    [pessoaId],
  );
  return r.rows.map((x) => x.fila_id);
}

// ------------------------------------------------------------------------------------------------------- categorias

export async function listarCategorias(c: pg.PoolClient, soAtivas = false): Promise<CategoriaDeChamado[]> {
  const r = await c.query<{
    id: string;
    nome: string;
    pai_id: string | null;
    pai_nome: string | null;
    fila_id: string | null;
    fila_nome: string | null;
    prioridade_padrao: PrioridadeDoChamado | null;
    ativa: boolean;
  }>(
    `select g.id, g.nome, g.pai_id, pai.nome as pai_nome, g.fila_id, f.nome as fila_nome, g.prioridade_padrao, g.ativa
       from categorias_de_chamado g
       left join categorias_de_chamado pai on pai.id = g.pai_id and pai.empresa_id = g.empresa_id
       left join filas_de_atendimento f on f.id = g.fila_id and f.empresa_id = g.empresa_id
      where g.empresa_id = empresa_ativa() ${soAtivas ? "and g.ativa and (pai.id is null or pai.ativa)" : ""}
      order by coalesce(pai.nome, g.nome), g.pai_id nulls first, g.nome`,
  );
  return r.rows.map((g) => ({
    id: g.id,
    nome: g.nome,
    paiId: g.pai_id,
    caminho: g.pai_nome ? `${g.pai_nome} > ${g.nome}` : g.nome,
    fila: g.fila_id ? { id: g.fila_id, nome: g.fila_nome ?? "" } : null,
    prioridadePadrao: g.prioridade_padrao,
    ativa: g.ativa,
  }));
}

async function conferirCategoria(
  c: pg.PoolClient,
  id: string | null,
  menosId: string | null,
  p: PedidoDeCategoriaDeChamado,
) {
  if (p.paiId) {
    const pai = await c.query<{ pai_id: string | null }>(
      "select pai_id from categorias_de_chamado where id = $1 and empresa_id = empresa_ativa()",
      [p.paiId],
    );
    if (!pai.rows[0]) throw new RecusaDoAtendimento("Categoria de cima não encontrada.");
    if (pai.rows[0].pai_id || p.paiId === id)
      throw new RecusaDoAtendimento("A categoria tem no máximo dois níveis (ex.: Financeiro > Segunda via).");
  }
  if (p.filaId) {
    const f = await c.query(
      "select 1 from filas_de_atendimento where id = $1 and empresa_id = empresa_ativa()",
      [p.filaId],
    );
    if (!f.rowCount) throw new RecusaDoAtendimento("Fila não encontrada.");
  }
  const repetida = await c.query(
    `select 1 from categorias_de_chamado where empresa_id = empresa_ativa() and pai_id is not distinct from $1
        and lower(trim(nome)) = lower(trim($2)) and id is distinct from $3`,
    [p.paiId ?? null, p.nome, menosId],
  );
  if (repetida.rowCount) throw new RecusaDoAtendimento("Já existe uma categoria com esse nome aqui.");
}

export async function criarCategoria(
  c: pg.PoolClient,
  p: PedidoDeCategoriaDeChamado,
): Promise<CategoriaDeChamado> {
  const n = await c.query<{ n: string }>(
    "select count(*) as n from categorias_de_chamado where empresa_id = empresa_ativa()",
  );
  if (Number(n.rows[0]?.n ?? 0) >= MAXIMO_DE_CATEGORIAS)
    throw new RecusaDoAtendimento(`A empresa tem até ${MAXIMO_DE_CATEGORIAS} categorias.`);
  await conferirCategoria(c, null, null, p);
  const r = await c.query<{ id: string }>(
    `insert into categorias_de_chamado (empresa_id, nome, pai_id, fila_id, prioridade_padrao, ativa)
     values (empresa_ativa(), $1, $2, $3, $4, $5) returning id`,
    [p.nome.trim(), p.paiId ?? null, p.filaId ?? null, p.prioridadePadrao ?? null, p.ativa ?? true],
  );
  return (await listarCategorias(c)).find((g) => g.id === r.rows[0]?.id) as CategoriaDeChamado;
}

export async function mudarCategoria(
  c: pg.PoolClient,
  id: string,
  p: PedidoDeCategoriaDeChamado,
): Promise<CategoriaDeChamado | null> {
  const antes = await c.query(
    "select 1 from categorias_de_chamado where id = $1 and empresa_id = empresa_ativa()",
    [id],
  );
  if (!antes.rowCount) return null;
  if (p.paiId) {
    const filhas = await c.query(
      "select 1 from categorias_de_chamado where pai_id = $1 and empresa_id = empresa_ativa()",
      [id],
    );
    if (filhas.rowCount)
      throw new RecusaDoAtendimento(
        "Esta categoria tem categorias embaixo e não pode ficar embaixo de outra.",
      );
  }
  await conferirCategoria(c, id, id, p);
  await c.query(
    `update categorias_de_chamado set nome = $2, pai_id = $3, fila_id = $4, prioridade_padrao = $5, ativa = $6
      where id = $1 and empresa_id = empresa_ativa()`,
    [id, p.nome.trim(), p.paiId ?? null, p.filaId ?? null, p.prioridadePadrao ?? null, p.ativa ?? true],
  );
  return (await listarCategorias(c)).find((g) => g.id === id) ?? null;
}

/** A categoria ativa (e a de cima, para herdar a fila e a prioridade). */
export async function categoriaParaChamado(
  c: pg.PoolClient,
  id: string,
): Promise<{ filaId: string | null; prioridade: PrioridadeDoChamado | null }> {
  const r = await c.query<{
    fila_id: string | null;
    prioridade_padrao: PrioridadeDoChamado | null;
    ativa: boolean;
  }>(
    `select coalesce(g.fila_id, pai.fila_id) as fila_id, coalesce(g.prioridade_padrao, pai.prioridade_padrao)
            as prioridade_padrao, g.ativa and coalesce(pai.ativa, true) as ativa
       from categorias_de_chamado g
       left join categorias_de_chamado pai on pai.id = g.pai_id and pai.empresa_id = g.empresa_id
      where g.id = $1 and g.empresa_id = empresa_ativa()`,
    [id],
  );
  const g = r.rows[0];
  if (!g || !g.ativa) throw new RecusaDoAtendimento("Categoria não encontrada.");
  return { filaId: g.fila_id, prioridade: g.prioridade_padrao };
}

// -------------------------------------------------------------------------------------------------- regras de prazo

export async function listarRegrasDePrazo(c: pg.PoolClient): Promise<RegraDePrazo[]> {
  const r = await c.query<{
    id: string;
    prioridade: PrioridadeDoChamado;
    categoria_id: string | null;
    categoria_nome: string | null;
    contrato_id: string | null;
    contrato_nome: string | null;
    minutos_para_responder: number | null;
    minutos_para_resolver: number | null;
  }>(
    `select r.id, r.prioridade, r.categoria_id, g.nome as categoria_nome, r.contrato_id, ct.titulo as contrato_nome,
            r.minutos_para_responder, r.minutos_para_resolver
       from regras_de_prazo r
       left join categorias_de_chamado g on g.id = r.categoria_id and g.empresa_id = r.empresa_id
       left join contratos_financeiros ct on ct.id = r.contrato_id and ct.empresa_id = r.empresa_id
      where r.empresa_id = empresa_ativa()
      order by r.contrato_id nulls first, r.categoria_id nulls first,
               array_position(array['urgente','alta','normal','baixa'], r.prioridade)`,
  );
  return r.rows.map((x) => ({
    id: x.id,
    prioridade: x.prioridade,
    categoria: x.categoria_id ? { id: x.categoria_id, nome: x.categoria_nome ?? "" } : null,
    contrato: x.contrato_id ? { id: x.contrato_id, nome: x.contrato_nome ?? "" } : null,
    minutosParaResponder: x.minutos_para_responder,
    minutosParaResolver: x.minutos_para_resolver,
  }));
}

/** Grava a regra (a mesma prioridade, categoria e contrato substitui a anterior). */
export async function salvarRegraDePrazo(c: pg.PoolClient, p: PedidoDeRegraDePrazo): Promise<RegraDePrazo> {
  const n = await c.query<{ n: string }>(
    "select count(*) as n from regras_de_prazo where empresa_id = empresa_ativa()",
  );
  if (Number(n.rows[0]?.n ?? 0) >= MAXIMO_DE_REGRAS_DE_PRAZO)
    throw new RecusaDoAtendimento(`A empresa tem até ${MAXIMO_DE_REGRAS_DE_PRAZO} regras de prazo.`);
  if (p.categoriaId) {
    const g = await c.query(
      "select 1 from categorias_de_chamado where id = $1 and empresa_id = empresa_ativa()",
      [p.categoriaId],
    );
    if (!g.rowCount) throw new RecusaDoAtendimento("Categoria não encontrada.");
  }
  if (p.contratoId) {
    const ct = await c.query(
      "select 1 from contratos_financeiros where id = $1 and empresa_id = empresa_ativa()",
      [p.contratoId],
    );
    if (!ct.rowCount) throw new RecusaDoAtendimento("Contrato não encontrado.");
  }
  const r = await c.query<{ id: string }>(
    `insert into regras_de_prazo (empresa_id, prioridade, categoria_id, contrato_id, minutos_para_responder,
                                  minutos_para_resolver)
     values (empresa_ativa(), $1, $2, $3, $4, $5)
     on conflict (empresa_id, prioridade, categoria_id, contrato_id) do update
       set minutos_para_responder = excluded.minutos_para_responder,
           minutos_para_resolver = excluded.minutos_para_resolver
     returning id`,
    [
      p.prioridade,
      p.categoriaId ?? null,
      p.contratoId ?? null,
      p.minutosParaResponder,
      p.minutosParaResolver,
    ],
  );
  return (await listarRegrasDePrazo(c)).find((x) => x.id === r.rows[0]?.id) as RegraDePrazo;
}

export async function apagarRegraDePrazo(c: pg.PoolClient, id: string): Promise<boolean> {
  const r = await c.query("delete from regras_de_prazo where id = $1 and empresa_id = empresa_ativa()", [id]);
  return (r.rowCount ?? 0) > 0;
}

/**
 * O prazo que vale para o chamado: a regra do contrato, a da categoria (ou da categoria de cima), a geral da
 * prioridade e, sem nenhuma, o padrão.
 */
export async function prazoQueVale(
  c: pg.PoolClient,
  prioridade: PrioridadeDoChamado,
  categoriaId: string | null,
  contratoId: string | null,
): Promise<{ responder: number | null; resolver: number | null }> {
  const r = await c.query<{ minutos_para_responder: number | null; minutos_para_resolver: number | null }>(
    `select r.minutos_para_responder, r.minutos_para_resolver
       from regras_de_prazo r
      where r.empresa_id = empresa_ativa() and r.prioridade = $1
        and (r.contrato_id = $3
             or (r.contrato_id is null and r.categoria_id is not null and r.categoria_id in
                  (select g.id from categorias_de_chamado g where g.empresa_id = empresa_ativa() and g.id = $2
                   union select g.pai_id from categorias_de_chamado g
                    where g.empresa_id = empresa_ativa() and g.id = $2 and g.pai_id is not null))
             or (r.contrato_id is null and r.categoria_id is null))
      order by (r.contrato_id is not null) desc, (r.categoria_id = $2) desc nulls last,
               (r.categoria_id is not null) desc
      limit 1`,
    [prioridade, categoriaId, contratoId],
  );
  const regra = r.rows[0];
  if (regra) return { responder: regra.minutos_para_responder, resolver: regra.minutos_para_resolver };
  const padrao = PRAZOS_PADRAO[prioridade];
  return { responder: padrao.minutosParaResponder, resolver: padrao.minutosParaResolver };
}

// --------------------------------------------------------------------------------------------------------- distribuir

export interface Distribuido {
  filaId: string;
  responsavel: string;
  /** Ninguém pegou ainda: o responsável é quem cuida da fila. */
  naFila: boolean;
}

/**
 * Quem cuida da fila enquanto ninguém pega: o responsável pelo contato, se está na fila e ativo; o gestor da fila, se
 * ativo; ou quem cuida do atendimento do contato (o gestor da área atendimento e os administradores).
 */
async function quemCuidaDaFila(c: pg.PoolClient, filaId: string, contatoId: string | null): Promise<string> {
  const r = await c.query<{ pessoa_id: string | null }>(
    `select coalesce(
       (select k.responsavel_id from contatos k
          join membros_da_fila m on m.empresa_id = k.empresa_id and m.fila_id = $1 and m.pessoa_id = k.responsavel_id
          join vinculos v on v.empresa_id = k.empresa_id and v.pessoa_id = k.responsavel_id and v.situacao = 'ativo'
         where k.id = $2 and k.empresa_id = empresa_ativa()),
       (select f.gestor_pessoa_id from filas_de_atendimento f
          join vinculos v on v.empresa_id = f.empresa_id and v.pessoa_id = f.gestor_pessoa_id and v.situacao = 'ativo'
         where f.id = $1 and f.empresa_id = empresa_ativa())) as pessoa_id`,
    [filaId, contatoId],
  );
  return r.rows[0]?.pessoa_id ?? pessoaQueCuidaDoAtendimento(c, contatoId);
}

/**
 * Distribui um chamado na fila (sem fila, a padrão). No rodízio, a pessoa ativa e disponível (não marcou "fora" e não
 * está de férias hoje, no fuso da empresa) que recebeu há mais tempo; ela vira o responsável. No manual, ou sem ninguém
 * disponível, o chamado fica na fila com quem cuida dela.
 */
export async function distribuir(
  c: pg.PoolClient,
  filaId: string | null,
  contatoId: string | null,
  agora = new Date(),
): Promise<Distribuido> {
  const fila = filaId ?? (await garantirFilaPadrao(c));
  const f = await c.query<{ distribuicao: DistribuicaoDaFila }>(
    "select distribuicao from filas_de_atendimento where id = $1 and empresa_id = empresa_ativa() for update",
    [fila],
  );
  if (!f.rows[0]) throw new RecusaDoAtendimento("Fila não encontrada.");
  if (f.rows[0].distribuicao === "rodizio") {
    const r = await c.query<{ id: string; pessoa_id: string }>(
      `select m.id, m.pessoa_id from membros_da_fila m
         join vinculos v on v.empresa_id = m.empresa_id and v.pessoa_id = m.pessoa_id and v.situacao = 'ativo'
        where m.empresa_id = empresa_ativa() and m.fila_id = $1 and m.pessoa_id is not null and m.disponivel
          and (m.ausente_ate is null or m.ausente_ate < ($2::timestamptz at time zone
                 (select coalesce(e.fuso_horario, 'America/Sao_Paulo') from empresas e where e.id = empresa_ativa())
               )::date)
        order by m.ultimo_chamado_em nulls first, m.id
        limit 1`,
      [fila, agora.toISOString()],
    );
    const escolhido = r.rows[0];
    if (escolhido) {
      await c.query("update membros_da_fila set ultimo_chamado_em = $2 where id = $1", [escolhido.id, agora]);
      return { filaId: fila, responsavel: escolhido.pessoa_id, naFila: false };
    }
  }
  return { filaId: fila, responsavel: await quemCuidaDaFila(c, fila, contatoId), naFila: true };
}

/** As pessoas ativas e disponíveis da fila (para o aviso de chamado novo na fila). */
export async function pessoasDaFila(c: pg.PoolClient, filaId: string): Promise<string[]> {
  const r = await c.query<{ pessoa_id: string }>(
    `select m.pessoa_id from membros_da_fila m
       join vinculos v on v.empresa_id = m.empresa_id and v.pessoa_id = m.pessoa_id and v.situacao = 'ativo'
      where m.empresa_id = empresa_ativa() and m.fila_id = $1 and m.pessoa_id is not null
        and m.disponivel and (m.ausente_ate is null or m.ausente_ate < current_date)`,
    [filaId],
  );
  return r.rows.map((x) => x.pessoa_id);
}

// ------------------------------------------------------------------------------------------------------------ relógio

interface LinhaDoRelogio {
  situacao: SituacaoDoChamado;
  prioridade: PrioridadeDoChamado;
  categoria_id: string | null;
  contrato_id: string | null;
  primeira_resposta_em: Date | null;
  minutos_para_responder: number | null;
  minutos_para_resolver: number | null;
  minutos_contados: number;
  contando_desde: Date | null;
  responder_ate: Date | null;
  resolver_ate: Date | null;
}

/**
 * Acerta o relógio do prazo depois de qualquer mudança no chamado: copia o prazo da regra (no começo, ou quando a
 * prioridade, a categoria ou o contrato mudam), para ou volta a contar conforme a situação e calcula os momentos do
 * aviso e do prazo. O prazo que passou antes de o relógio parar (ou da resposta) fica marcado como estourado.
 */
export async function acertarRelogio(
  c: pg.PoolClient,
  chamadoId: string,
  opcoes: { recalcularPrazo?: boolean; agora?: Date; calendario?: Calendario } = {},
): Promise<void> {
  const agora = opcoes.agora ?? new Date();
  const r = await c.query<LinhaDoRelogio>(
    `select situacao, prioridade, categoria_id, contrato_id, primeira_resposta_em, minutos_para_responder,
            minutos_para_resolver, minutos_contados, contando_desde, responder_ate, resolver_ate
       from chamados where id = $1 and empresa_id = empresa_ativa() for update`,
    [chamadoId],
  );
  const ch = r.rows[0];
  if (!ch) return;
  const cal = opcoes.calendario ?? (await calendarioDaEmpresa(c));
  let paraResponder = ch.minutos_para_responder;
  let paraResolver = ch.minutos_para_resolver;
  if (opcoes.recalcularPrazo) {
    const p = await prazoQueVale(c, ch.prioridade, ch.categoria_id, ch.contrato_id);
    paraResponder = p.responder;
    paraResolver = p.resolver;
  }
  // O que já estourou antes desta mudança fica marcado.
  const estourouResposta =
    ch.responder_ate !== null && ch.responder_ate <= (ch.primeira_resposta_em ?? agora);
  const estourouSolucao = ch.resolver_ate !== null && ch.resolver_ate <= agora;

  let contados = ch.minutos_contados;
  let desde = ch.contando_desde;
  const conta = SITUACOES_QUE_CONTAM.includes(ch.situacao);
  if (desde && !conta) {
    contados += Math.round(minutosUteis(desde, agora, cal));
    desde = null;
  } else if (!desde && conta) desde = agora;

  const percentual = (await horarioDoAtendimento(c)).percentualDoAviso / 100;
  const momento = (total: number | null, ativo: boolean) => {
    if (!desde || total === null || !ativo) return { ate: null, avisar: null };
    return {
      ate: somarMinutosUteis(desde, Math.max(0, total - contados), cal),
      avisar: somarMinutosUteis(desde, Math.max(0, Math.round(total * percentual) - contados), cal),
    };
  };
  const resposta = momento(paraResponder, ch.primeira_resposta_em === null);
  const solucao = momento(paraResolver, true);
  await c.query(
    `update chamados set minutos_para_responder = $2, minutos_para_resolver = $3, minutos_contados = $4,
            contando_desde = $5, responder_ate = $6, avisar_resposta_em = $7, resolver_ate = $8, avisar_solucao_em = $9,
            estourou_resposta = estourou_resposta or $10, estourou_solucao = estourou_solucao or $11,
            avisou_resposta_perto = avisou_resposta_perto and not $12,
            avisou_resposta_estourada = avisou_resposta_estourada and not $12,
            avisou_solucao_perto = avisou_solucao_perto and not $12,
            avisou_solucao_estourada = avisou_solucao_estourada and not $12
      where id = $1 and empresa_id = empresa_ativa()`,
    [
      chamadoId,
      paraResponder,
      paraResolver,
      contados,
      desde,
      resposta.ate,
      resposta.avisar,
      solucao.ate,
      solucao.avisar,
      estourouResposta,
      estourouSolucao,
      // Prazo novo (outra prioridade, categoria ou contrato): os avisos valem de novo para ele.
      opcoes.recalcularPrazo === true,
    ],
  );
}

// -------------------------------------------------------------------------------------------------------------- avisos

/**
 * Quem recebe os avisos de um chamado (regra 13): o responsável se ainda ativo; no estouro, também o gestor da fila e o
 * gestor da área atendimento. Sem ninguém disso ativo, os administradores. Nunca vazio.
 */
export async function destinatariosDoChamado(
  c: pg.PoolClient,
  chamadoId: string,
  estouro: boolean,
): Promise<string[]> {
  const r = await c.query<{ pessoa_id: string }>(
    `with ch as (select * from chamados where id = $1 and empresa_id = empresa_ativa())
     select v.pessoa_id from vinculos v, ch
      where v.empresa_id = empresa_ativa() and v.situacao = 'ativo' and (
        v.pessoa_id = ch.responsavel_pessoa_id
        or ($2 and v.pessoa_id = (select f.gestor_pessoa_id from filas_de_atendimento f
                                   where f.id = ch.fila_id and f.empresa_id = empresa_ativa()))
        or ($2 and exists (select 1 from areas_do_vinculo av
                            where av.vinculo_id = v.id and av.area = 'atendimento' and av.papel = 'gestor')))`,
    [chamadoId, estouro],
  );
  const pessoas = [...new Set(r.rows.map((x) => x.pessoa_id))];
  if (pessoas.length > 0) return pessoas;
  const admins = await c.query<{ pessoa_id: string }>(
    `select pessoa_id from vinculos where empresa_id = empresa_ativa() and situacao = 'ativo'
        and perfil = 'administrador'`,
  );
  return admins.rows.map((x) => x.pessoa_id);
}

async function avisar(
  c: pg.PoolClient,
  pessoas: string[],
  tipo: TipoDeAviso,
  texto: string,
  chamadoId: string,
) {
  for (const pessoaId of pessoas)
    await criarAviso(c, { pessoaId, tipo, texto, link: `/atendimento/chamados/${chamadoId}` });
}

/** O chamado novo ficou na fila: as pessoas disponíveis dela (e quem cuida dela, que já é o responsável). */
export async function avisarChamadoNaFila(
  c: pg.PoolClient,
  chamado: { id: string; numero: number; titulo: string; responsavel: { id: string } },
  filaId: string,
) {
  const nome = await c.query<{ nome: string }>(
    "select nome from filas_de_atendimento where id = $1 and empresa_id = empresa_ativa()",
    [filaId],
  );
  const pessoas = new Set([...(await pessoasDaFila(c, filaId)), chamado.responsavel.id]);
  await avisar(
    c,
    [...pessoas],
    "chamado_na_fila",
    `Chamado #${chamado.numero} na fila ${nome.rows[0]?.nome ?? ""}: ${chamado.titulo}`,
    chamado.id,
  );
}

/**
 * A rotina do sistema (a cada minuto): os chamados com o relógio contando que chegaram ao momento do aviso (perto de
 * estourar, ao responsável) ou do prazo (estourado, ao responsável e aos gestores). Cada aviso sai uma vez. Devolve
 * quantos avisos saíram.
 */
export async function avisarPrazosDosChamados(poolApp: pg.Pool, agora = new Date()): Promise<number> {
  const r = await poolApp.query<{ empresa_id: string; chamado_id: string }>(
    "select * from chamados_com_prazo_para_avisar($1)",
    [agora],
  );
  let avisos = 0;
  for (const l of r.rows)
    await comEmpresa(poolApp, l.empresa_id, async (c) => {
      const ch = await c.query<{
        numero: number;
        titulo: string;
        contando_desde: Date | null;
        avisar_resposta_em: Date | null;
        responder_ate: Date | null;
        avisar_solucao_em: Date | null;
        resolver_ate: Date | null;
        avisou_resposta_perto: boolean;
        avisou_resposta_estourada: boolean;
        avisou_solucao_perto: boolean;
        avisou_solucao_estourada: boolean;
      }>(
        `select numero, titulo, contando_desde, avisar_resposta_em, responder_ate, avisar_solucao_em, resolver_ate,
                avisou_resposta_perto, avisou_resposta_estourada, avisou_solucao_perto, avisou_solucao_estourada
           from chamados where id = $1 and empresa_id = empresa_ativa() for update`,
        [l.chamado_id],
      );
      const x = ch.rows[0];
      if (!x?.contando_desde) return;
      const passou = (m: Date | null) => m !== null && m <= agora;
      const marcas: string[] = [];
      const texto = (o: string) => `Chamado #${x.numero} ${o}: ${x.titulo}`;
      // O estouro já cobre o "perto": quem não recebeu o perto (o relógio pulou) recebe só o estouro.
      if (passou(x.responder_ate) && !x.avisou_resposta_estourada) {
        await avisar(
          c,
          await destinatariosDoChamado(c, l.chamado_id, true),
          "prazo_do_chamado_estourado",
          texto("passou do prazo da primeira resposta"),
          l.chamado_id,
        );
        marcas.push(
          "avisou_resposta_estourada = true",
          "avisou_resposta_perto = true",
          "estourou_resposta = true",
        );
        avisos += 1;
      } else if (passou(x.avisar_resposta_em) && !x.avisou_resposta_perto) {
        await avisar(
          c,
          await destinatariosDoChamado(c, l.chamado_id, false),
          "prazo_do_chamado_perto",
          texto("está perto do prazo da primeira resposta"),
          l.chamado_id,
        );
        marcas.push("avisou_resposta_perto = true");
        avisos += 1;
      }
      if (passou(x.resolver_ate) && !x.avisou_solucao_estourada) {
        await avisar(
          c,
          await destinatariosDoChamado(c, l.chamado_id, true),
          "prazo_do_chamado_estourado",
          texto("passou do prazo da solução"),
          l.chamado_id,
        );
        marcas.push(
          "avisou_solucao_estourada = true",
          "avisou_solucao_perto = true",
          "estourou_solucao = true",
        );
        avisos += 1;
      } else if (passou(x.avisar_solucao_em) && !x.avisou_solucao_perto) {
        await avisar(
          c,
          await destinatariosDoChamado(c, l.chamado_id, false),
          "prazo_do_chamado_perto",
          texto("está perto do prazo da solução"),
          l.chamado_id,
        );
        marcas.push("avisou_solucao_perto = true");
        avisos += 1;
      }
      if (marcas.length > 0)
        await c.query(
          `update chamados set ${marcas.join(", ")} where id = $1 and empresa_id = empresa_ativa()`,
          [l.chamado_id],
        );
    });
  return avisos;
}
