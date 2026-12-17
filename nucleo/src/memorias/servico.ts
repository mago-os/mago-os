/**
 * As memórias dos agentes (M12-01, decisão 0120): gravar pelo caminho certo (filtro, travas, parecida, aprovação),
 * achar, mudar, apagar e desfazer. Tudo dentro da empresa ativa (comEmpresa ou comPessoa).
 */
import {
  DIAS_PARA_DESFAZER_O_APAGAR,
  type EscopoDaMemoria,
  MESES_ATE_REVISAR,
  type Memoria,
  type MemoriaAchada,
  type MotivoDaAprovacao,
  type OrigemDaMemoria,
  type SituacaoDaMemoria,
} from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import { condicaoDosContatos, type QuemOlhaContatos } from "../contatos/servico.ts";
import { CANDIDATOS_POR_BUSCA, juntarPorRrf, vetorDaPergunta } from "../vetores/cliente.ts";
import { falaDeDinheiroOuPromessa, filtrarSensiveis } from "./filtro.ts";

/** Uma recusa que a pessoa ou o agente entende (vira 400 na rota e mensagem na ferramenta). */
export class RecusaDaMemoria extends Error {
  override name = "RecusaDaMemoria";
}

/** Quem grava ou muda: uma pessoa (na tela) ou um agente, com a pessoa que pediu. */
export interface QuemMexe {
  pessoaId: string | null;
  agenteId: string | null;
  /** A pessoa que pediu ao agente (nula: o sistema ou um cliente). */
  pedidaPor: string | null;
}

export interface DonoDoEscopo {
  area?: string;
  pessoaId?: string;
  agenteId?: string;
  contatoId?: string;
}

export interface NovaMemoria extends DonoDoEscopo {
  texto: string;
  escopo: EscopoDaMemoria;
  validaAte?: string | null;
  origem: OrigemDaMemoria;
  origemId?: string | null;
  /** Veio do cliente ou de um texto de fora: só no escopo contato, só dado. */
  naoVerificada: boolean;
}

export interface MemoriaGravada {
  memoria: Memoria;
  /** Quando já existe uma parecida, nada é gravado e ela volta aqui. */
  parecida: Memoria | null;
  /** O que foi mascarado (só os tipos). */
  removidos: string[];
}

const COLUNAS = `m.id, m.texto, m.escopo, m.area, m.pessoa_id, m.agente_id, m.contato_id, m.autor_pessoa_id,
  m.autor_agente_id, m.pedida_por, m.origem, m.origem_id, m.nao_verificada, m.nao_conferida, m.valida_ate::text,
  m.situacao, m.motivo_da_aprovacao, m.motivo_da_recusa, m.decidida_por, m.decidida_em, m.apagada_em, m.criada_em,
  m.atualizada_em,
  (m.situacao = 'ativa' and m.valida_ate is not null and m.valida_ate < current_date) as vencida,
  (m.situacao = 'ativa' and m.atualizada_em < now() - make_interval(months => ${MESES_ATE_REVISAR})) as revisar`;

interface Linha {
  id: string;
  texto: string;
  escopo: EscopoDaMemoria;
  area: string | null;
  pessoa_id: string | null;
  agente_id: string | null;
  contato_id: string | null;
  autor_pessoa_id: string | null;
  autor_agente_id: string | null;
  pedida_por: string | null;
  origem: OrigemDaMemoria;
  origem_id: string | null;
  nao_verificada: boolean;
  nao_conferida: boolean;
  valida_ate: string | null;
  situacao: SituacaoDaMemoria;
  motivo_da_aprovacao: MotivoDaAprovacao | null;
  motivo_da_recusa: string | null;
  decidida_por: string | null;
  decidida_em: Date | null;
  apagada_em: Date | null;
  criada_em: Date;
  atualizada_em: Date;
  vencida: boolean;
  revisar: boolean;
}

export function paraMemoria(l: Linha): Memoria {
  return {
    id: l.id,
    texto: l.texto,
    escopo: l.escopo,
    area: l.area,
    pessoaId: l.pessoa_id,
    agenteId: l.agente_id,
    contatoId: l.contato_id,
    autor: { pessoaId: l.autor_pessoa_id, agenteId: l.autor_agente_id, pedidaPor: l.pedida_por },
    origem: l.origem,
    origemId: l.origem_id,
    naoVerificada: l.nao_verificada,
    naoConferida: l.nao_conferida,
    validaAte: l.valida_ate,
    situacao: l.situacao,
    vencida: l.vencida,
    revisar: l.revisar,
    motivoDaAprovacao: l.motivo_da_aprovacao,
    motivoDaRecusa: l.motivo_da_recusa,
    decididaPor: l.decidida_por,
    decididaEm: l.decidida_em?.toISOString() ?? null,
    apagadaEm: l.apagada_em?.toISOString() ?? null,
    criadaEm: l.criada_em.toISOString(),
    atualizadaEm: l.atualizada_em.toISOString(),
  };
}

export const paraAchada = (m: Memoria): MemoriaAchada => ({
  id: m.id,
  texto: m.texto,
  escopo: m.escopo,
  naoVerificada: m.naoVerificada,
  validaAte: m.validaAte,
  gravadaEm: m.atualizadaEm,
});

export async function buscarMemoria(c: pg.PoolClient, id: string): Promise<Memoria | null> {
  const r = await c.query<Linha>(
    `select ${COLUNAS} from memorias m where m.id = $1 and m.empresa_id = empresa_ativa()`,
    [id],
  );
  return r.rows[0] ? paraMemoria(r.rows[0]) : null;
}

/** O filtro do dono do escopo em SQL (os parâmetros começam em `de`). */
function donoEmSql(
  escopo: EscopoDaMemoria,
  dono: DonoDoEscopo,
  de: number,
): { sql: string; valores: unknown[] } {
  switch (escopo) {
    case "empresa":
      return { sql: "true", valores: [] };
    case "area":
      return { sql: `m.area = $${de}`, valores: [dono.area] };
    case "pessoa":
      return { sql: `m.pessoa_id = $${de}`, valores: [dono.pessoaId] };
    case "agente":
      return { sql: `m.agente_id = $${de}`, valores: [dono.agenteId] };
    case "contato":
      return { sql: `m.contato_id = $${de}`, valores: [dono.contatoId] };
  }
}

/**
 * Uma memória muito parecida no mesmo escopo e dono (ativa, conferindo ou esperando aprovação): as palavras em comum
 * (pelos radicais, sem acento) são pelo menos 70% das palavras das duas juntas. Na M12-02, pelo significado.
 */
export async function acharParecida(
  c: pg.PoolClient,
  texto: string,
  escopo: EscopoDaMemoria,
  dono: DonoDoEscopo,
  menos: string | null = null,
): Promise<Memoria | null> {
  const d = donoEmSql(escopo, dono, 4);
  const r = await c.query<Linha>(
    `with nova as (select tsvector_to_array(to_tsvector('public.portugues_sem_acento'::regconfig, $1)) as p)
     select ${COLUNAS} from memorias m, nova
      where m.empresa_id = empresa_ativa() and m.escopo = $2
        and m.situacao in ('ativa', 'conferindo', 'aguardando_aprovacao')
        and ($3::uuid is null or m.id <> $3) and ${d.sql}
        and cardinality(nova.p) > 0
        and (select count(*) from (select unnest(tsvector_to_array(m.busca)) intersect select unnest(nova.p)) x)::float
            / (select count(*) from (select unnest(tsvector_to_array(m.busca)) union select unnest(nova.p)) y) >= 0.7
      order by m.atualizada_em desc limit 1`,
    [texto, escopo, menos, ...d.valores],
  );
  return r.rows[0] ? paraMemoria(r.rows[0]) : null;
}

/** A pessoa é administradora ou gestora da área (sem área: só administradora). */
export async function eAdministradorOuGestor(
  c: pg.PoolClient,
  pessoaId: string,
  area: string | null,
): Promise<boolean> {
  const r = await c.query(
    `select 1 from vinculos v where v.empresa_id = empresa_ativa() and v.pessoa_id = $1 and v.situacao = 'ativo'
        and (v.perfil = 'administrador' or ($2::text is not null and exists (
              select 1 from areas_do_vinculo av where av.vinculo_id = v.id and av.area = $2 and av.papel = 'gestor')))`,
    [pessoaId, area],
  );
  return r.rows.length > 0;
}

/** Quem aprova: os gestores ativos da área; sem área ou sem gestor, os administradores ativos (nada sem dono). */
export async function quemAprova(c: pg.PoolClient, area: string | null): Promise<string[]> {
  if (area) {
    const g = await c.query<{ pessoa_id: string }>(
      `select pessoa_id from vinculos v where v.empresa_id = empresa_ativa() and v.situacao = 'ativo'
          and exists (select 1 from areas_do_vinculo av where av.vinculo_id = v.id and av.area = $1 and av.papel = 'gestor')`,
      [area],
    );
    if (g.rows.length > 0) return g.rows.map((x) => x.pessoa_id);
  }
  const a = await c.query<{ pessoa_id: string }>(
    "select pessoa_id from vinculos where empresa_id = empresa_ativa() and situacao = 'ativo' and perfil = 'administrador'",
  );
  return a.rows.map((x) => x.pessoa_id);
}

const NOMES_DOS_MOTIVOS: Record<MotivoDaAprovacao, string> = {
  dinheiro_ou_promessa: "fala de dinheiro ou de promessa ao cliente",
  contradicao: "contradiz uma regra da empresa",
  aprendizado: "foi tirada dos negócios e fala de dinheiro ou promessa",
  importacao: "veio da importação de um agente",
};

/** Põe a memória para aprovar e avisa quem aprova (sem prazo: o resumo semanal lembra as pendentes). */
export async function pedirAprovacao(
  c: pg.PoolClient,
  memoriaId: string,
  motivo: MotivoDaAprovacao,
  area: string | null,
): Promise<string[]> {
  await c.query(
    `update memorias set situacao = 'aguardando_aprovacao', motivo_da_aprovacao = $2, aprovador_area = $3,
            atualizada_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [memoriaId, motivo, area],
  );
  const pessoas = await quemAprova(c, area);
  for (const pessoaId of pessoas)
    await criarAviso(c, {
      pessoaId,
      tipo: "memoria_para_aprovar",
      texto: `Uma memória dos agentes espera a sua aprovação: ela ${NOMES_DOS_MOTIVOS[motivo]}.`,
      link: `/agentes/memoria/${memoriaId}`,
    });
  return pessoas;
}

/**
 * Grava uma memória nova pelo caminho da decisão 0120: filtro por padrão, parecida em vez de duplicada e o caso
 * "dinheiro ou promessa". Sem aprovação, ela entra "conferindo" (a rotina confere pelo modelo da empresa). As travas
 * de escopo (quem pode gravar onde) são conferidas por quem chama.
 */
export async function gravarMemoria(
  c: pg.PoolClient,
  quem: QuemMexe,
  nova: NovaMemoria,
): Promise<MemoriaGravada> {
  if (nova.naoVerificada && nova.escopo !== "contato")
    throw new RecusaDaMemoria("O que veio de um cliente só vale para aquele contato.");
  const { texto, removidos } = filtrarSensiveis(nova.texto.trim());
  if (texto.replace(/\[[^\]]+ removid[oa]\]/g, "").trim().length < 3)
    throw new RecusaDaMemoria("Depois de tirar os dados sensíveis, não sobrou nada para lembrar.");
  const parecida = await acharParecida(c, texto, nova.escopo, nova);
  if (parecida) return { memoria: parecida, parecida, removidos };
  const r = await c.query<{ id: string }>(
    `insert into memorias (empresa_id, texto, escopo, area, pessoa_id, agente_id, contato_id, autor_pessoa_id,
                           autor_agente_id, pedida_por, origem, origem_id, nao_verificada, valida_ate)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
    [
      texto,
      nova.escopo,
      nova.escopo === "area" ? nova.area : null,
      nova.escopo === "pessoa" ? nova.pessoaId : null,
      nova.escopo === "agente" ? nova.agenteId : null,
      nova.escopo === "contato" ? nova.contatoId : null,
      quem.agenteId ? null : quem.pessoaId,
      quem.agenteId,
      quem.pedidaPor ?? (quem.agenteId ? null : quem.pessoaId),
      nova.origem,
      nova.origemId ?? null,
      nova.naoVerificada,
      nova.validaAte ?? null,
    ],
  );
  const id = r.rows[0]?.id as string;
  // Caso 2 da decisão C: regra de dinheiro ou promessa (empresa, área ou agente) dita por quem não é administrador
  // nem gestor da área. O que se sabe de um contato e a preferência de uma pessoa não são regra.
  const regra = nova.escopo === "empresa" || nova.escopo === "area" || nova.escopo === "agente";
  const area = nova.escopo === "area" ? (nova.area ?? null) : null;
  const quemDisse = quem.pedidaPor ?? (quem.agenteId ? null : quem.pessoaId);
  if (
    regra &&
    !nova.naoVerificada &&
    falaDeDinheiroOuPromessa(texto) &&
    !(quemDisse && (await eAdministradorOuGestor(c, quemDisse, area)))
  )
    await pedirAprovacao(c, id, "dinheiro_ou_promessa", area);
  return { memoria: (await buscarMemoria(c, id)) as Memoria, parecida: null, removidos };
}

/** Troca o texto e a validade, guardando a versão anterior. A memória volta para a conferência. */
export async function mudarMemoria(
  c: pg.PoolClient,
  quem: QuemMexe,
  id: string,
  mudanca: { texto?: string; validaAte?: string | null },
): Promise<{ memoria: Memoria; parecida: Memoria | null; removidos: string[] } | null> {
  const antes = await c.query<{ texto: string; valida_ate: string | null; situacao: SituacaoDaMemoria }>(
    "select texto, valida_ate::text, situacao from memorias where id = $1 and empresa_id = empresa_ativa() for update",
    [id],
  );
  const a = antes.rows[0];
  if (!a || a.situacao === "apagada" || a.situacao === "recusada") return null;
  const atual = (await buscarMemoria(c, id)) as Memoria;
  let texto = a.texto;
  let removidos: string[] = [];
  if (mudanca.texto !== undefined) {
    const f = filtrarSensiveis(mudanca.texto.trim());
    texto = f.texto;
    removidos = f.removidos;
    const dono: DonoDoEscopo = {
      ...(atual.area ? { area: atual.area } : {}),
      ...(atual.pessoaId ? { pessoaId: atual.pessoaId } : {}),
      ...(atual.agenteId ? { agenteId: atual.agenteId } : {}),
      ...(atual.contatoId ? { contatoId: atual.contatoId } : {}),
    };
    const parecida = await acharParecida(c, texto, atual.escopo, dono, id);
    if (parecida) return { memoria: atual, parecida, removidos };
  }
  const validaAte = mudanca.validaAte === undefined ? a.valida_ate : mudanca.validaAte;
  if (texto === a.texto && validaAte === a.valida_ate) return { memoria: atual, parecida: null, removidos };
  await c.query(
    `insert into versoes_da_memoria (empresa_id, memoria_id, texto, valida_ate, mudada_por, mudada_por_agente_id)
     values (empresa_ativa(), $1, $2, $3, $4, $5)`,
    [id, a.texto, a.valida_ate, quem.agenteId ? null : quem.pessoaId, quem.agenteId],
  );
  // Texto novo passa de novo pela conferência (a que esperava aprovação continua esperando).
  await c.query(
    `update memorias set texto = $2, valida_ate = $3, atualizada_em = now(), tentou_conferir_em = null,
            situacao = case when situacao = 'ativa' and $4 then 'conferindo' else situacao end,
            nao_conferida = case when $4 then false else nao_conferida end
      where id = $1 and empresa_id = empresa_ativa()`,
    [id, texto, validaAte, texto !== a.texto],
  );
  return { memoria: (await buscarMemoria(c, id)) as Memoria, parecida: null, removidos };
}

/** Apaga (sai do contexto na hora; some de vez em 30 dias). */
export async function apagarMemoria(c: pg.PoolClient, quem: QuemMexe, id: string): Promise<boolean> {
  const r = await c.query(
    `update memorias set situacao = 'apagada', apagada_em = now(), apagada_por = $2, atualizada_em = now()
      where id = $1 and empresa_id = empresa_ativa() and situacao <> 'apagada'`,
    [id, quem.pessoaId ?? quem.pedidaPor],
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * Desfaz: a apagada volta (dentro dos 30 dias) para a conferência; a mudada volta para a versão anterior.
 * Devolve a memória ou nulo quando não há o que desfazer.
 */
export async function desfazerMemoria(c: pg.PoolClient, id: string): Promise<Memoria | null> {
  const r = await c.query<{ situacao: SituacaoDaMemoria; apagada_em: Date | null }>(
    "select situacao, apagada_em from memorias where id = $1 and empresa_id = empresa_ativa() for update",
    [id],
  );
  const a = r.rows[0];
  if (!a) return null;
  if (a.situacao === "apagada") {
    if (!a.apagada_em || Date.now() - a.apagada_em.getTime() > DIAS_PARA_DESFAZER_O_APAGAR * 86_400_000)
      return null;
    await c.query(
      `update memorias set situacao = 'conferindo', apagada_em = null, apagada_por = null, atualizada_em = now(),
              tentou_conferir_em = null
        where id = $1 and empresa_id = empresa_ativa()`,
      [id],
    );
    return buscarMemoria(c, id);
  }
  const v = await c.query<{ id: string; texto: string; valida_ate: string | null }>(
    `select id, texto, valida_ate::text from versoes_da_memoria
      where memoria_id = $1 and empresa_id = empresa_ativa() order by criada_em desc limit 1`,
    [id],
  );
  const versao = v.rows[0];
  if (!versao) return null;
  await c.query(
    `update memorias set texto = $2, valida_ate = $3, atualizada_em = now(), tentou_conferir_em = null,
            situacao = case when situacao = 'ativa' then 'conferindo' else situacao end
      where id = $1 and empresa_id = empresa_ativa()`,
    [id, versao.texto, versao.valida_ate],
  );
  await c.query("delete from versoes_da_memoria where id = $1 and empresa_id = empresa_ativa()", [versao.id]);
  return buscarMemoria(c, id);
}

/** Aprova (com o texto corrigido, se veio) ou recusa uma memória que espera aprovação. */
export async function decidirMemoria(
  c: pg.PoolClient,
  pessoaId: string,
  id: string,
  decisao: "aprovar" | "recusar",
  texto?: string,
): Promise<Memoria | null> {
  const r = await c.query<{ texto: string; valida_ate: string | null }>(
    `select texto, valida_ate::text from memorias
      where id = $1 and empresa_id = empresa_ativa() and situacao = 'aguardando_aprovacao' for update`,
    [id],
  );
  const a = r.rows[0];
  if (!a) return null;
  let novo = a.texto;
  if (decisao === "aprovar" && texto !== undefined) {
    novo = filtrarSensiveis(texto.trim()).texto;
    if (novo !== a.texto)
      await c.query(
        `insert into versoes_da_memoria (empresa_id, memoria_id, texto, valida_ate, mudada_por)
         values (empresa_ativa(), $1, $2, $3, $4)`,
        [id, a.texto, a.valida_ate, pessoaId],
      );
  }
  await c.query(
    `update memorias set situacao = $2, texto = $3, decidida_por = $4, decidida_em = now(), atualizada_em = now(),
            nao_conferida = false, motivo_da_recusa = case when $2 = 'recusada' then 'recusada por quem aprova' end
      where id = $1 and empresa_id = empresa_ativa()`,
    [id, decisao === "aprovar" ? "ativa" : "recusada", novo, pessoaId],
  );
  return buscarMemoria(c, id);
}

/** O alcance de quem lê, montado por quem chama a partir das permissões (decisão 0120, item 6). */
export interface AlcanceDasMemorias {
  /** Vê todas (o administrador). */
  tudo: boolean;
  /** Vê as da empresa toda. */
  empresa: boolean;
  /** As áreas que a pessoa vê (o gestor; para os agentes, as áreas de quem pediu). */
  areas: string[];
  /** Os agentes cujas memórias vê (os de que a pessoa é responsável; para um agente, ele mesmo). */
  agentes: string[];
  /** A pessoa cujas memórias do escopo pessoa vê (sempre a própria). */
  pessoaId: string | null;
  /** As de contato: dos contatos que todos esses alcançam (a permissão de contatos), ou nenhuma. */
  contatos: QuemOlhaContatos[] | null;
  /** Só estes contatos (o atendimento: o cliente da conversa). */
  contatoIds?: string[];
}

/** O filtro do alcance em SQL, sobre o apelido "m"; acrescenta os valores. */
export function alcanceEmSql(a: AlcanceDasMemorias, valores: unknown[]): string {
  if (a.tudo) return "true";
  const v = (x: unknown) => {
    valores.push(x);
    return `$${valores.length}`;
  };
  const partes: string[] = [];
  if (a.empresa) partes.push("m.escopo = 'empresa'");
  if (a.areas.length > 0) partes.push(`(m.escopo = 'area' and m.area = any(${v(a.areas)}::text[]))`);
  if (a.agentes.length > 0)
    partes.push(`(m.escopo = 'agente' and m.agente_id = any(${v(a.agentes)}::uuid[]))`);
  if (a.pessoaId) partes.push(`(m.escopo = 'pessoa' and m.pessoa_id = ${v(a.pessoaId)}::uuid)`);
  if (a.contatos && a.contatos.length > 0)
    partes.push(`(m.escopo = 'contato' and exists (select 1 from contatos k
                   where k.id = m.contato_id and k.empresa_id = m.empresa_id and ${condicaoDosContatos(a.contatos, valores)}))`);
  if (a.contatoIds && a.contatoIds.length > 0)
    partes.push(`(m.escopo = 'contato' and m.contato_id = any(${v(a.contatoIds)}::uuid[]))`);
  return partes.length > 0 ? `(${partes.join(" or ")})` : "false";
}

export interface FiltroDaLista {
  id?: string;
  texto?: string;
  escopo?: EscopoDaMemoria;
  situacao?: SituacaoDaMemoria;
  contatoId?: string;
  agenteId?: string;
  pessoaId?: string;
  area?: string;
  naoVerificadas?: boolean;
  vencidas?: boolean;
  revisar?: boolean;
  /** M12-02: só as gravadas nesse período ("AAAA-MM-DD", inclusive), no fuso da empresa. */
  periodo?: { de: string; ate: string };
}

/** A lista da tela e da busca dos agentes, no alcance de quem lê. Com texto, a busca híbrida (M12-02). */
export async function listarMemorias(
  c: pg.PoolClient,
  alcance: AlcanceDasMemorias,
  f: FiltroDaLista,
  limite = 200,
): Promise<Memoria[]> {
  const valores: unknown[] = [];
  const onde: string[] = ["m.empresa_id = empresa_ativa()", alcanceEmSql(alcance, valores)];
  const p = (v: unknown) => {
    valores.push(v);
    return `$${valores.length}`;
  };
  if (f.id) onde.push(`m.id = ${p(f.id)}::uuid`);
  if (f.situacao) onde.push(`m.situacao = ${p(f.situacao)}`);
  else onde.push("m.situacao in ('ativa', 'aguardando_aprovacao', 'conferindo')");
  if (f.escopo) onde.push(`m.escopo = ${p(f.escopo)}`);
  if (f.contatoId) onde.push(`m.contato_id = ${p(f.contatoId)}::uuid`);
  if (f.agenteId) onde.push(`m.agente_id = ${p(f.agenteId)}::uuid`);
  if (f.pessoaId) onde.push(`m.pessoa_id = ${p(f.pessoaId)}::uuid`);
  if (f.area) onde.push(`m.area = ${p(f.area)}`);
  if (f.naoVerificadas) onde.push("m.nao_verificada");
  if (f.vencidas) onde.push("m.valida_ate < current_date");
  if (f.revisar) onde.push(`m.atualizada_em < now() - make_interval(months => ${MESES_ATE_REVISAR})`);
  if (f.periodo)
    onde.push(`(m.criada_em at time zone (select fuso_horario from empresas where id = empresa_ativa()))::date
               between ${p(f.periodo.de)}::date and ${p(f.periodo.ate)}::date`);
  const ordem = "m.situacao = 'aguardando_aprovacao' desc, m.atualizada_em desc";
  const texto = f.texto?.trim();
  if (!texto) {
    const r = await c.query<Linha>(
      `select ${COLUNAS} from memorias m where ${onde.join(" and ")} order by ${ordem} limit ${p(limite)}`,
      valores,
    );
    return r.rows.map(paraMemoria);
  }
  // Por palavras: qualquer palavra acha (com "ou"), e a que tem mais delas sobe.
  const filtro = onde.join(" and ");
  const quantos = Math.max(limite, CANDIDATOS_POR_BUSCA);
  const comTexto = [...valores, texto];
  const q = `cast(replace(plainto_tsquery('public.portugues_sem_acento'::regconfig, $${comTexto.length})::text, '&', '|') as tsquery)`;
  const palavras = await c.query<Linha>(
    `select ${COLUNAS} from memorias m where ${filtro} and numnode(${q}) > 0 and m.busca @@ ${q}
      order by ts_rank_cd(m.busca, ${q}, 32) desc, ${ordem} limit ${quantos}`,
    comTexto,
  );
  // M12-02 (decisão 0121): pelo significado, com os mesmos filtros, e as duas listas juntas por RRF.
  const vetor = await vetorDaPergunta(texto);
  const significado = vetor
    ? await c.query<Linha>(
        `select ${COLUNAS} from memorias m where ${filtro} and m.vetor is not null
          order by m.vetor <=> $${valores.length + 1}::vector limit ${CANDIDATOS_POR_BUSCA}`,
        [...valores, vetor],
      )
    : { rows: [] as Linha[] };
  return juntarPorRrf([palavras.rows, significado.rows], (l) => l.id)
    .slice(0, limite)
    .map(paraMemoria);
}
