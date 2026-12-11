/**
 * Cadências de follow-up (M9-09, decisão 0077). As cadências da empresa e as regras; o negócio entra à mão, pelo
 * agente ou pela etapa do funil (uma cadência ativa por vez); a verificação a cada minuto para quem respondeu ou pediu
 * para sair, respeita o silêncio e o limite por semana e manda o passo da vez pela conversa do contato (o texto pronto
 * sai na hora; a orientação vira uma execução do agente do canal, que escreve e manda). M9-15 (decisão 0082): a espera
 * de cada passo em minutos e a cadência padrão do funil, usada nas etapas abertas sem cadência própria.
 */
import {
  type Cadencia,
  type InscricaoNaCadencia,
  MAXIMO_DE_CADENCIAS,
  type PedidoDeCadencia,
  REGRAS_DE_CADENCIA_PADRAO,
  type RegrasDeCadencia,
} from "@mago-os/contratos";
import type pg from "pg";
import { avisarPessoas } from "../agenda/servico.ts";
import { haParadaAtiva } from "../agentes/parada.ts";
import { normalizar } from "../conversas/passagem.ts";
import { comEmpresa } from "../empresa.ts";
import { diaNoFuso, momentoNoFuso } from "../rotinas/horarios.ts";
import { fusoDaEmpresa } from "../tarefas/planejamento.ts";
import { pessoaQueCuida } from "./quem-cuida.ts";
import { RecusaDeVendas } from "./recusa.ts";

const DIA_MS = 86_400_000;
const MINUTO_MS = 60_000;

// ---------------------------------------------------------------------------------------------------------------
// As cadências e as regras

export async function listarCadencias(c: pg.PoolClient, soAtivas = false): Promise<Cadencia[]> {
  const r = await c.query<{
    id: string;
    nome: string;
    ativa: boolean;
    criada_em: Date;
    passos: Cadencia["passos"];
    usos: Cadencia["usos"];
    entraram: number;
    ativas: number;
    responderam: number;
    sairam: number;
    concluidas: number;
  }>(
    `select k.id, k.nome, k.ativa, k.criada_em,
            coalesce((select json_agg(json_build_object('esperaEmMinutos', p.espera_em_minutos, 'modo', p.modo, 'texto', p.texto)
                                 order by p.ordem)
                        from passos_de_cadencia p where p.cadencia_id = k.id and p.empresa_id = k.empresa_id), '[]') as passos,
            -- M9-15: onde é usada, nos funis não arquivados (a nutrição só quando a regra do lead frio é nutrir).
            coalesce((select json_agg(json_build_object('funilId', u.funil_id, 'funil', u.funil, 'tipo', u.tipo,
                                                        'etapaId', u.etapa_id, 'etapa', u.etapa)
                                      order by lower(u.funil), u.funil_id, u.ordem)
                        from (select f.id as funil_id, f.nome as funil, 'padrao' as tipo, null::uuid as etapa_id,
                                     null::text as etapa, -1 as ordem
                                from funis f where f.empresa_id = k.empresa_id and f.cadencia_padrao_id = k.id and not f.arquivado
                              union all
                              select f.id, f.nome, 'etapa', e.id, e.nome, e.ordem
                                from etapas_de_funil e join funis f on f.id = e.funil_id and f.empresa_id = e.empresa_id
                               where e.empresa_id = k.empresa_id and e.cadencia_id = k.id and e.tipo = 'aberta'
                                 and not f.arquivado
                              union all
                              select f.id, f.nome, 'nutricao', null, null, 1000
                                from funis f where f.empresa_id = k.empresa_id and f.cadencia_de_nutricao_id = k.id
                                 and f.lead_frio = 'nutrir' and not f.arquivado) u), '[]') as usos,
            (select count(*)::int from inscricoes_em_cadencia i where i.cadencia_id = k.id and i.empresa_id = k.empresa_id) as entraram,
            (select count(*)::int from inscricoes_em_cadencia i where i.cadencia_id = k.id and i.empresa_id = k.empresa_id
               and i.situacao = 'ativa') as ativas,
            (select count(*)::int from inscricoes_em_cadencia i where i.cadencia_id = k.id and i.empresa_id = k.empresa_id
               and i.situacao = 'respondeu') as responderam,
            (select count(*)::int from inscricoes_em_cadencia i where i.cadencia_id = k.id and i.empresa_id = k.empresa_id
               and i.situacao = 'saiu') as sairam,
            (select count(*)::int from inscricoes_em_cadencia i where i.cadencia_id = k.id and i.empresa_id = k.empresa_id
               and i.situacao = 'concluida') as concluidas
       from cadencias k where k.empresa_id = empresa_ativa() ${soAtivas ? "and k.ativa" : ""}
      order by k.ativa desc, lower(k.nome)`,
  );
  return r.rows.map((l) => ({
    id: l.id,
    nome: l.nome,
    ativa: l.ativa,
    passos: l.passos,
    usos: l.usos,
    numeros: {
      entraram: l.entraram,
      ativas: l.ativas,
      responderam: l.responderam,
      sairam: l.sairam,
      concluidas: l.concluidas,
    },
    criadaEm: l.criada_em.toISOString(),
  }));
}

/** Para as inscrições ativas que a condição escolhe (sem tocar no que já terminou). */
async function pararInscricoes(c: pg.PoolClient, condicao: string, valores: unknown[], motivo: string) {
  await c.query(
    `update inscricoes_em_cadencia set situacao = 'parada', motivo = $${valores.length + 1}, terminou_em = now(),
            proximo_em = null, proximo_passo = null
      where empresa_id = empresa_ativa() and situacao = 'ativa' and ${condicao}`,
    [...valores, motivo],
  );
}

/** Cria (id nulo) ou muda uma cadência com a lista completa dos passos. Desligar para as inscrições dela. */
export async function salvarCadencia(
  c: pg.PoolClient,
  pessoaId: string,
  id: string | null,
  p: PedidoDeCadencia,
): Promise<Cadencia | null> {
  let cadenciaId = id;
  try {
    if (!cadenciaId) {
      const n = await c.query<{ n: number }>(
        "select count(*)::int as n from cadencias where empresa_id = empresa_ativa()",
      );
      if ((n.rows[0]?.n ?? 0) >= MAXIMO_DE_CADENCIAS)
        throw new RecusaDeVendas(`A empresa já tem ${MAXIMO_DE_CADENCIAS} cadências.`);
      const r = await c.query<{ id: string }>(
        "insert into cadencias (empresa_id, nome, ativa, criada_por) values (empresa_ativa(), $1, $2, $3) returning id",
        [p.nome.trim(), p.ativa ?? true, pessoaId],
      );
      cadenciaId = r.rows[0]?.id as string;
    } else {
      const r = await c.query(
        `update cadencias set nome = $2, ativa = coalesce($3, ativa), atualizada_em = now()
          where id = $1 and empresa_id = empresa_ativa()`,
        [cadenciaId, p.nome.trim(), p.ativa ?? null],
      );
      if (!r.rowCount) return null;
    }
  } catch (erro) {
    if ((erro as { code?: string }).code === "23505")
      throw new RecusaDeVendas("Já há uma cadência com esse nome.");
    throw erro;
  }
  await c.query("delete from passos_de_cadencia where cadencia_id = $1 and empresa_id = empresa_ativa()", [
    cadenciaId,
  ]);
  for (const [ordem, passo] of p.passos.entries())
    await c.query(
      `insert into passos_de_cadencia (empresa_id, cadencia_id, ordem, espera_em_minutos, modo, texto)
       values (empresa_ativa(), $1, $2, $3, $4, $5)`,
      [cadenciaId, ordem, passo.esperaEmMinutos, passo.modo, passo.texto.trim()],
    );
  if (p.ativa === false)
    await pararInscricoes(c, "cadencia_id = $1", [cadenciaId], "a cadência foi desligada");
  // Quem já passou do último passo da lista nova terminou.
  await c.query(
    `update inscricoes_em_cadencia set situacao = 'concluida', terminou_em = now(), proximo_em = null, proximo_passo = null
      where empresa_id = empresa_ativa() and situacao = 'ativa' and cadencia_id = $1 and proximo_passo >= $2`,
    [cadenciaId, p.passos.length],
  );
  return (await listarCadencias(c)).find((k) => k.id === cadenciaId) ?? null;
}

export async function buscarRegras(c: pg.PoolClient): Promise<RegrasDeCadencia> {
  const r = await c.query<{ inicio: string; fim: string; limite: number }>(
    `select to_char(silencio_inicio, 'HH24:MI') as inicio, to_char(silencio_fim, 'HH24:MI') as fim,
            limite_por_semana as limite
       from regras_de_cadencia where empresa_id = empresa_ativa()`,
  );
  const l = r.rows[0];
  return l
    ? { silencioInicio: l.inicio, silencioFim: l.fim, limitePorSemana: l.limite }
    : { ...REGRAS_DE_CADENCIA_PADRAO };
}

export async function salvarRegras(c: pg.PoolClient, r: RegrasDeCadencia): Promise<RegrasDeCadencia> {
  await c.query(
    `insert into regras_de_cadencia (empresa_id, silencio_inicio, silencio_fim, limite_por_semana)
     values (empresa_ativa(), $1, $2, $3)
     on conflict (empresa_id) do update set silencio_inicio = excluded.silencio_inicio,
       silencio_fim = excluded.silencio_fim, limite_por_semana = excluded.limite_por_semana, atualizado_em = now()`,
    [r.silencioInicio, r.silencioFim, r.limitePorSemana],
  );
  return buscarRegras(c);
}

// ---------------------------------------------------------------------------------------------------------------
// Entrar, ver e parar

/**
 * Põe o negócio aberto na cadência ligada: a inscrição ativa que ele tiver em outra para, e o primeiro passo sai
 * depois da espera dele. Recusa quem pediu para não receber mensagens automáticas.
 */
export async function entrarNaCadencia(
  c: pg.PoolClient,
  negocioId: string,
  cadenciaId: string,
  origem: "manual" | "agente" | "etapa",
  autor: { pessoaId: string | null; agenteId: string | null },
): Promise<InscricaoNaCadencia> {
  const n = await c.query<{ contato_id: string; situacao: string; sem: Date | null }>(
    `select n.contato_id, n.situacao, k.sem_mensagens_automaticas_em as sem from negocios n
       join contatos k on k.id = n.contato_id and k.empresa_id = n.empresa_id
      where n.id = $1 and n.empresa_id = empresa_ativa() for update of n`,
    [negocioId],
  );
  const negocio = n.rows[0];
  if (!negocio) throw new RecusaDeVendas("Negócio não encontrado.");
  if (negocio.situacao !== "aberto") throw new RecusaDeVendas("O negócio já foi fechado.");
  if (negocio.sem) throw new RecusaDeVendas("O contato pediu para não receber mensagens automáticas.");
  const k = await c.query<{ espera: number }>(
    `select p.espera_em_minutos as espera from cadencias k
       join passos_de_cadencia p on p.cadencia_id = k.id and p.empresa_id = k.empresa_id and p.ordem = 0
      where k.id = $1 and k.empresa_id = empresa_ativa() and k.ativa`,
    [cadenciaId],
  );
  const primeiro = k.rows[0];
  if (!primeiro) throw new RecusaDeVendas("Cadência não encontrada ou desligada.");
  await pararInscricoes(c, "negocio_id = $1", [negocioId], "entrou em outra cadência");
  const r = await c.query<{ id: string }>(
    `insert into inscricoes_em_cadencia (empresa_id, cadencia_id, negocio_id, contato_id, origem, proximo_passo,
       proximo_em, entrou_por, entrou_por_agente_id, entrou_em)
     values (empresa_ativa(), $1, $2, $3, $4, 0, now() + make_interval(mins => $5), $6, $7, now()) returning id`,
    // A hora de entrar é a do banco, a mesma da chegada das mensagens (quem responde depois de entrar).
    [cadenciaId, negocioId, negocio.contato_id, origem, primeiro.espera, autor.pessoaId, autor.agenteId],
  );
  return (await inscricoesDoNegocio(c, negocioId)).find((i) => i.id === r.rows[0]?.id) as InscricaoNaCadencia;
}

/**
 * O negócio chegou a uma etapa com cadência: entra nela (se já não estiver nela). Nunca recusa o movimento. Sem
 * cadência própria, a etapa aberta que usa a padrão do funil põe na padrão (M9-15), menos a etapa de nutrição do lead
 * frio, onde a regra do lead frio já põe na cadência de nutrição. Pela padrão, o negócio não recomeça a cadência por
 * que já passou (o cliente respondeu ou ela terminou) nem troca a que uma pessoa ou um agente escolheu.
 */
export async function cadenciaDaEtapa(
  c: pg.PoolClient,
  negocioId: string,
  etapaId: string,
  autor: { pessoaId: string | null; agenteId: string | null },
): Promise<void> {
  const r = await c.query<{ propria: string | null; padrao: string | null }>(
    `select e.cadencia_id as propria,
            case when e.tipo = 'aberta' and e.usa_cadencia_padrao
                      and not (f.lead_frio = 'nutrir' and e.id = f.etapa_de_nutricao_id)
                 then f.cadencia_padrao_id end as padrao
       from etapas_de_funil e join funis f on f.id = e.funil_id and f.empresa_id = e.empresa_id
      where e.id = $1 and e.empresa_id = empresa_ativa()`,
    [etapaId],
  );
  const propria = r.rows[0]?.propria ?? null;
  const cadenciaId = propria ?? r.rows[0]?.padrao ?? null;
  if (!cadenciaId) return;
  const ja = await c.query(
    propria
      ? `select 1 from inscricoes_em_cadencia where empresa_id = empresa_ativa() and negocio_id = $1
            and cadencia_id = $2 and situacao = 'ativa'`
      : `select 1 from inscricoes_em_cadencia where empresa_id = empresa_ativa() and negocio_id = $1
            and (cadencia_id = $2 or (situacao = 'ativa' and origem in ('manual', 'agente'))) limit 1`,
    [negocioId, cadenciaId],
  );
  if (ja.rowCount) return;
  await c.query("savepoint cadencia_da_etapa");
  try {
    await entrarNaCadencia(c, negocioId, cadenciaId, "etapa", autor);
    await c.query("release savepoint cadencia_da_etapa");
  } catch (erro) {
    await c.query("rollback to savepoint cadencia_da_etapa");
    if (!(erro instanceof RecusaDeVendas)) throw erro;
  }
}

export async function inscricoesDoNegocio(
  c: pg.PoolClient,
  negocioId: string,
): Promise<InscricaoNaCadencia[]> {
  const r = await c.query<{
    id: string;
    cadencia_id: string;
    cadencia: string;
    negocio_id: string;
    situacao: InscricaoNaCadencia["situacao"];
    origem: InscricaoNaCadencia["origem"];
    proximo_passo: number | null;
    proximo_em: Date | null;
    total: number;
    entrou_em: Date;
    terminou_em: Date | null;
    enviados: { passo: number; em: string; mensagemId: string | null }[];
  }>(
    `select i.id, i.cadencia_id, k.nome as cadencia, i.negocio_id, i.situacao, i.origem, i.proximo_passo, i.proximo_em,
            i.entrou_em, i.terminou_em,
            (select count(*)::int from passos_de_cadencia p where p.cadencia_id = k.id and p.empresa_id = k.empresa_id) as total,
            coalesce((select json_agg(json_build_object('passo', e.passo + 1, 'em', e.enviado_em, 'mensagemId', e.mensagem_id)
                                 order by e.enviado_em)
                        from envios_de_cadencia e where e.inscricao_id = i.id and e.empresa_id = i.empresa_id), '[]') as enviados
       from inscricoes_em_cadencia i join cadencias k on k.id = i.cadencia_id and k.empresa_id = i.empresa_id
      where i.negocio_id = $1 and i.empresa_id = empresa_ativa()
      order by i.entrou_em desc limit 20`,
    [negocioId],
  );
  return r.rows.map((l) => ({
    id: l.id,
    cadencia: { id: l.cadencia_id, nome: l.cadencia },
    negocioId: l.negocio_id,
    situacao: l.situacao,
    origem: l.origem,
    proximoPasso: l.proximo_passo === null ? null : l.proximo_passo + 1,
    proximoEm: l.proximo_em?.toISOString() ?? null,
    totalDePassos: Math.max(1, l.total),
    enviados: l.enviados.map((e) => ({ ...e, em: new Date(e.em).toISOString() })),
    entrouEm: l.entrou_em.toISOString(),
    terminouEm: l.terminou_em?.toISOString() ?? null,
  }));
}

/** Para a inscrição ativa do negócio (uma pessoa na ficha, ou o negócio fechou). Falso se não havia. */
export async function pararCadenciaDoNegocio(
  c: pg.PoolClient,
  negocioId: string,
  motivo = "uma pessoa parou",
): Promise<boolean> {
  const r = await c.query(
    `update inscricoes_em_cadencia set situacao = 'parada', motivo = $2, terminou_em = now(),
            proximo_em = null, proximo_passo = null
      where empresa_id = empresa_ativa() and negocio_id = $1 and situacao = 'ativa'`,
    [negocioId, motivo],
  );
  return (r.rowCount ?? 0) > 0;
}

// ---------------------------------------------------------------------------------------------------------------
// A verificação a cada minuto

/** "Sair", "parar", "não quero mais mensagens" e parecidos (a mensagem inteira, ou a frase clara). */
const PEDIU_PARA_SAIR = /^(sair|parar|pare|stop|cancelar|descadastrar|remover)$/;
const FRASE_DE_SAIR =
  /(nao quero mais (receber|mensagens?)|pare(m)? de (me )?mandar|nao me mande mais|me tire da lista)/;

export function pediuParaSair(texto: string): boolean {
  const t = normalizar(texto);
  return PEDIU_PARA_SAIR.test(t) || FRASE_DE_SAIR.test(t);
}

/** No horário de silêncio (no fuso da empresa)? Devolve quando ele acaba, ou nulo fora dele. */
export function fimDoSilencio(r: RegrasDeCadencia, fuso: string, agora: Date): Date | null {
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: fuso,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(agora)
    .slice(0, 5);
  const { silencioInicio: inicio, silencioFim: fim } = r;
  if (inicio === fim) return null;
  const vira = inicio > fim; // o silêncio passa da meia-noite
  const dentro = vira ? partes >= inicio || partes < fim : partes >= inicio && partes < fim;
  if (!dentro) return null;
  const hoje = diaNoFuso(agora, fuso);
  const [a, m, d] = hoje.split("-").map(Number) as [number, number, number];
  const amanha = new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10);
  return momentoNoFuso(vira && partes >= inicio ? amanha : hoje, fim, fuso);
}

/**
 * As mensagens automáticas que o contato recebeu nos últimos 7 dias: os passos das cadências e os lembretes da régua de
 * cobrança (M10-08), que somam no mesmo limite. Conta o que saiu de verdade e o que o agente ainda está escrevendo (o
 * que falhou não conta).
 */
export async function mensagensAutomaticasNaSemana(
  c: pg.PoolClient,
  contatoId: string,
  agora: Date,
): Promise<number> {
  const r = await c.query<{ n: number }>(
    `select (select count(*) from envios_de_cadencia e
               left join execucoes_de_agente x on x.id = e.execucao_id and x.empresa_id = e.empresa_id
              where e.empresa_id = empresa_ativa() and e.contato_id = $1
                and e.enviado_em > $2::timestamptz - interval '7 days'
                and (e.mensagem_id is not null or x.situacao in ('na_fila', 'rodando')))
          + (select count(*) from envios_de_regua e
               left join execucoes_de_agente x on x.id = e.execucao_id and x.empresa_id = e.empresa_id
              where e.empresa_id = empresa_ativa() and e.contato_id = $1 and not e.pulado
                and e.enviado_em > $2::timestamptz - interval '7 days'
                and (e.mensagem_id is not null or x.situacao in ('na_fila', 'rodando')))::int as n`,
    [contatoId, agora],
  );
  return Number(r.rows[0]?.n ?? 0);
}

export interface OpcoesDasCadencias {
  poolApp: pg.Pool;
  /** Leva a mensagem à fila de envio (o ritmo do número vale lá). */
  enviar(empresaId: string, mensagemId: string): Promise<void>;
  /** Acorda a execução do agente que escreve o passo. */
  acordar(empresaId: string, execucaoId: string): void;
  log: { error(obj: unknown, msg?: string): void };
}

export interface ResultadoDasCadencias {
  enviados: number;
  responderam: number;
  sairam: number;
  adiados: number;
}

/** A verificação a cada minuto, em todas as empresas com inscrição ativa. Uma empresa com erro não para as outras. */
export async function cuidarDasCadencias(
  o: OpcoesDasCadencias,
  agora = new Date(),
): Promise<ResultadoDasCadencias> {
  const total: ResultadoDasCadencias = { enviados: 0, responderam: 0, sairam: 0, adiados: 0 };
  const empresas = await o.poolApp.query<{ empresa_id: string }>(
    "select empresa_id from empresas_com_cadencias()",
  );
  for (const { empresa_id } of empresas.rows) {
    try {
      const feito = await comEmpresa(o.poolApp, empresa_id, (c) => cuidarDaEmpresa(c, agora));
      // Uma mensagem que não entrou na fila não segura as outras (a verificação dos envios e a das execuções
      // esquecidas pegam o que ficou).
      for (const m of feito.mensagens)
        await o
          .enviar(empresa_id, m)
          .catch((erro) =>
            o.log.error(
              { erro, empresaId: empresa_id, mensagemId: m },
              "Cadências: a mensagem não entrou na fila",
            ),
          );
      for (const e of feito.execucoes)
        try {
          o.acordar(empresa_id, e);
        } catch (erro) {
          o.log.error({ erro, empresaId: empresa_id, execucaoId: e }, "Cadências: o agente não foi acordado");
        }
      total.enviados += feito.mensagens.length + feito.execucoes.length;
      total.responderam += feito.responderam;
      total.sairam += feito.sairam;
      total.adiados += feito.adiados;
    } catch (erro) {
      o.log.error({ erro, empresaId: empresa_id }, "Cadências: a verificação da empresa falhou");
    }
  }
  return total;
}

async function cuidarDaEmpresa(c: pg.PoolClient, agora: Date) {
  const mensagens: string[] = [];
  const execucoes: string[] = [];
  let responderam = 0;
  let sairam = 0;
  let adiados = 0;
  const terminar = (
    id: string,
    situacao: "respondeu" | "saiu" | "concluida" | "parada",
    motivo: string | null,
  ) =>
    c.query(
      `update inscricoes_em_cadencia set situacao = $2, motivo = $3, terminou_em = $4, proximo_em = null, proximo_passo = null
        where id = $1 and empresa_id = empresa_ativa() and situacao = 'ativa'`,
      [id, situacao, motivo, agora],
    );

  // O contato pediu para sair: nenhuma mensagem automática mais, e as respostas dos últimos 30 dias viram "saiu".
  const marcarSaida = async (contatoId: string) => {
    await c.query(
      "update contatos set sem_mensagens_automaticas_em = $2 where id = $1 and empresa_id = empresa_ativa()",
      [contatoId, agora],
    );
    await c.query(
      `update inscricoes_em_cadencia set situacao = 'saiu', motivo = 'o contato pediu para não receber mais mensagens'
        where empresa_id = empresa_ativa() and contato_id = $1 and situacao = 'respondeu'
          and terminou_em > $2::timestamptz - interval '30 days'`,
      [contatoId, agora],
    );
  };

  // 1. O negócio fechou: para.
  await c.query(
    `update inscricoes_em_cadencia i set situacao = 'parada', motivo = 'o negócio foi fechado', terminou_em = $1,
            proximo_em = null, proximo_passo = null
      where i.empresa_id = empresa_ativa() and i.situacao = 'ativa'
        and exists (select 1 from negocios n where n.id = i.negocio_id and n.empresa_id = i.empresa_id and n.situacao <> 'aberto')`,
    [agora],
  );

  // 2. O contato respondeu por qualquer canal depois de entrar: para (e avisa); se pediu para sair, não recebe mais nada.
  const respostas = await c.query<{
    id: string;
    contato_id: string;
    negocio_id: string;
    contato: string;
    titulo: string;
    cadencia: string;
    responsavel: string | null;
    canal_id: string | null;
    textos: string[];
  }>(
    `select i.id, i.contato_id, i.negocio_id, k.nome as contato, n.titulo, cd.nome as cadencia,
            n.responsavel_pessoa_id as responsavel, n.canal_id,
            array(select coalesce(m.texto, '') from mensagens_com_contatos m
                    join conversas_com_contatos cv on cv.id = m.conversa_id and cv.empresa_id = m.empresa_id
                   where cv.contato_id = i.contato_id and cv.empresa_id = i.empresa_id and m.direcao = 'chegou'
                     and m.recebida_em > i.entrou_em order by m.recebida_em desc limit 20) as textos
       from inscricoes_em_cadencia i
       join contatos k on k.id = i.contato_id and k.empresa_id = i.empresa_id
       join negocios n on n.id = i.negocio_id and n.empresa_id = i.empresa_id
       join cadencias cd on cd.id = i.cadencia_id and cd.empresa_id = i.empresa_id
      where i.empresa_id = empresa_ativa() and i.situacao = 'ativa'
        and exists (select 1 from mensagens_com_contatos m
                      join conversas_com_contatos cv on cv.id = m.conversa_id and cv.empresa_id = m.empresa_id
                     where cv.contato_id = i.contato_id and cv.empresa_id = i.empresa_id and m.direcao = 'chegou'
                       and m.recebida_em > i.entrou_em)
      for update of i skip locked`,
  );
  for (const r of respostas.rows) {
    if (r.textos.some(pediuParaSair)) {
      await marcarSaida(r.contato_id);
      await terminar(r.id, "saiu", "o contato pediu para não receber mais mensagens");
      sairam += 1;
      continue;
    }
    await terminar(r.id, "respondeu", null);
    responderam += 1;
    // Nada sem dono: o responsável, o vendedor padrão, o gestor da área do canal ou o administrador.
    const para = await pessoaQueCuida(c, { responsavelPessoaId: r.responsavel, canalId: r.canal_id });
    if (para)
      await avisarPessoas(c, {
        tipo: "cadencia_respondida",
        texto: `${r.contato} respondeu ao follow-up "${r.cadencia}" do negócio "${r.titulo}".`,
        link: `/vendas/${r.negocio_id}`,
        para: [para],
      });
  }

  // 2b. Quem respondeu nos últimos 30 dias e depois pediu para sair também não recebe mais nada.
  const depois = await c.query<{ contato_id: string; textos: string[] }>(
    `select r.contato_id,
            array(select coalesce(m.texto, '') from mensagens_com_contatos m
                    join conversas_com_contatos cv on cv.id = m.conversa_id and cv.empresa_id = m.empresa_id
                   where cv.contato_id = r.contato_id and cv.empresa_id = empresa_ativa() and m.direcao = 'chegou'
                     and m.recebida_em > r.desde order by m.recebida_em desc limit 20) as textos
       from (select i.contato_id, min(i.entrou_em) as desde from inscricoes_em_cadencia i
               join contatos k on k.id = i.contato_id and k.empresa_id = i.empresa_id
              where i.empresa_id = empresa_ativa() and i.situacao = 'respondeu'
                and i.terminou_em > $1::timestamptz - interval '30 days' and k.sem_mensagens_automaticas_em is null
              group by i.contato_id) r`,
    [agora],
  );
  for (const r of depois.rows) {
    if (!r.textos.some(pediuParaSair)) continue;
    await marcarSaida(r.contato_id);
    sairam += 1;
  }

  // 3. Os passos na hora.
  const devidos = await c.query<{
    id: string;
    cadencia_id: string;
    contato_id: string;
    negocio_id: string;
    proximo_passo: number;
    sem: Date | null;
    de_nutricao: boolean;
  }>(
    `select i.id, i.cadencia_id, i.contato_id, i.negocio_id, i.proximo_passo, k.sem_mensagens_automaticas_em as sem,
            i.de_nutricao
       from inscricoes_em_cadencia i join contatos k on k.id = i.contato_id and k.empresa_id = i.empresa_id
      where i.empresa_id = empresa_ativa() and i.situacao = 'ativa' and i.proximo_em <= $1
      order by i.proximo_em limit 200
      for update of i skip locked`,
    [agora],
  );
  if (devidos.rows.length === 0) return { mensagens, execucoes, responderam, sairam, adiados };
  const regras = await buscarRegras(c);
  const fuso = await fusoDaEmpresa(c);
  const silencio = fimDoSilencio(regras, fuso, agora);
  const parada = await haParadaAtiva(c);
  const adiar = (id: string, para: Date) =>
    c.query(
      "update inscricoes_em_cadencia set proximo_em = $2 where id = $1 and empresa_id = empresa_ativa()",
      [id, para],
    );
  for (const i of devidos.rows) {
    if (i.sem) {
      await terminar(i.id, "saiu", "o contato pediu para não receber mais mensagens");
      sairam += 1;
      continue;
    }
    if (silencio) {
      await adiar(i.id, silencio);
      adiados += 1;
      continue;
    }
    if ((await mensagensAutomaticasNaSemana(c, i.contato_id, agora)) >= regras.limitePorSemana) {
      await adiar(i.id, new Date(agora.getTime() + DIA_MS));
      adiados += 1;
      continue;
    }
    const passos = await c.query<{ ordem: number; espera: number; modo: "texto" | "agente"; texto: string }>(
      `select ordem, espera_em_minutos as espera, modo, texto from passos_de_cadencia
        where cadencia_id = $1 and empresa_id = empresa_ativa() order by ordem`,
      [i.cadencia_id],
    );
    const passo = passos.rows.find((p) => p.ordem === i.proximo_passo);
    if (!passo) {
      await terminar(i.id, "concluida", null);
      // M9-12: a nutrição terminou sem resposta; se o funil pede, o negócio vira perdido ("Parou de responder").
      if (i.de_nutricao) {
        const f = await c.query<{ perder: boolean }>(
          `select f.perder_sem_resposta and f.lead_frio = 'nutrir' as perder from negocios n join funis f
              on f.id = n.funil_id and f.empresa_id = n.empresa_id where n.id = $1 and n.empresa_id = empresa_ativa()`,
          [i.negocio_id],
        );
        if (f.rows[0]?.perder) {
          // Uma recusa ao fechar não segura as cadências das outras inscrições da empresa.
          const { perderPelaRegra } = await import("./qualificacao.ts");
          await c.query("savepoint perder_sem_resposta");
          try {
            await perderPelaRegra(c, i.negocio_id, "sem_resposta", { pessoaId: null, agenteId: null });
            await c.query("release savepoint perder_sem_resposta");
          } catch (erro) {
            await c.query("rollback to savepoint perder_sem_resposta");
            if (!(erro instanceof RecusaDeVendas)) throw erro;
          }
        }
      } else {
        // M9-11: na venda sem humano, a cadência que terminou sem resposta fecha o negócio ("Parou de responder").
        const { vendaSemHumanoDoNegocio } = await import("./venda-sem-humano.ts");
        if (await vendaSemHumanoDoNegocio(c, i.negocio_id)) {
          const { perderPelaRegra } = await import("./qualificacao.ts");
          await c.query("savepoint perder_sem_humano");
          try {
            await perderPelaRegra(c, i.negocio_id, "sem_resposta_sem_humano", {
              pessoaId: null,
              agenteId: null,
            });
            await c.query("release savepoint perder_sem_humano");
          } catch (erro) {
            await c.query("rollback to savepoint perder_sem_humano");
            if (!(erro instanceof RecusaDeVendas)) throw erro;
          }
        }
      }
      continue;
    }
    // A conversa mais recente do contato num canal ligado (WhatsApp conectado) ou no chat do site.
    // O agente que escreve é o especialista que atende a conversa (M9-07), se ligado; senão, o agente do canal.
    const cv = await c.query<{
      id: string;
      canal_id: string;
      agente_id: string | null;
      agente_situacao: string | null;
      responsavel_id: string | null;
    }>(
      `select cv.id, cn.id as canal_id, a.id as agente_id, a.situacao as agente_situacao, a.responsavel_id
         from conversas_com_contatos cv
         join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
         left join agentes ea on ea.id = cv.agente_atual_id and ea.empresa_id = cv.empresa_id
         left join agentes a on a.id = case when ea.situacao = 'ativo' then cv.agente_atual_id else agente_geral_do_canal(cn.id) end
                            and a.empresa_id = cn.empresa_id
        where cv.empresa_id = empresa_ativa() and cv.contato_id = $1 and (cn.provedor = 'site' or cn.situacao = 'conectado')
        order by coalesce(cv.ultima_mensagem_em, cv.aberta_em) desc limit 1`,
      [i.contato_id],
    );
    const conversa = cv.rows[0];
    if (!conversa) {
      await terminar(i.id, "parada", "o contato não tem conversa num canal ligado");
      continue;
    }
    if (passo.modo === "texto") {
      const m = await c.query<{ id: string }>(
        `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, entrega)
         values (empresa_ativa(), $1, $2, 'saiu', 'sistema', 'texto', $3, 'pendente') returning id`,
        [conversa.id, conversa.canal_id, passo.texto],
      );
      const mensagemId = m.rows[0]?.id as string;
      await c.query(
        // Como um envio da empresa: a conversa espera o cliente (ninguém da equipe deve resposta).
        `update conversas_com_contatos set ultimo_a_responder = 'agente', ultima_mensagem_em = $2,
                situacao = 'esperando_cliente'
          where id = $1 and empresa_id = empresa_ativa()`,
        [conversa.id, agora],
      );
      await c.query(
        `insert into envios_de_cadencia (empresa_id, inscricao_id, contato_id, passo, mensagem_id, enviado_em)
         values (empresa_ativa(), $1, $2, $3, $4, $5)`,
        [i.id, i.contato_id, passo.ordem, mensagemId, agora],
      );
      mensagens.push(mensagemId);
    } else {
      // O agente do canal escreve pela orientação (com os agentes parados, o passo espera uma hora).
      if (!conversa.agente_id || conversa.agente_situacao !== "ativo" || !conversa.responsavel_id) {
        await terminar(i.id, "parada", "o canal não tem um agente ligado para escrever o passo");
        continue;
      }
      if (parada) {
        await adiar(i.id, new Date(agora.getTime() + 3_600_000));
        adiados += 1;
        continue;
      }
      const e = await c.query<{ id: string }>(
        `insert into execucoes_de_agente (empresa_id, agente_id, pedido_por, origem, conversa_com_contato_id,
           leu_texto_de_outros, tipo_de_atendimento, instrucoes)
         values (empresa_ativa(), $1, $2, 'atendimento', $3, true, 'cadencia', $4)
         on conflict (conversa_com_contato_id) where situacao = 'na_fila' do nothing
         returning id`,
        [conversa.agente_id, conversa.responsavel_id, conversa.id, passo.texto],
      );
      const execucaoId = e.rows[0]?.id;
      // Já há uma execução esperando (o contato escreveu): a resposta dele para a cadência na próxima volta.
      if (!execucaoId) {
        await adiar(i.id, new Date(agora.getTime() + 3_600_000));
        adiados += 1;
        continue;
      }
      await c.query(
        `insert into envios_de_cadencia (empresa_id, inscricao_id, contato_id, passo, execucao_id, enviado_em)
         values (empresa_ativa(), $1, $2, $3, $4, $5)`,
        [i.id, i.contato_id, passo.ordem, execucaoId, agora],
      );
      execucoes.push(execucaoId);
    }
    const seguinte = passos.rows.find((p) => p.ordem === passo.ordem + 1);
    if (seguinte)
      await c.query(
        `update inscricoes_em_cadencia set proximo_passo = $2, proximo_em = $3 where id = $1 and empresa_id = empresa_ativa()`,
        [i.id, seguinte.ordem, new Date(agora.getTime() + seguinte.espera * MINUTO_MS)],
      );
    // Na nutrição (M9-12) e na venda sem humano (M9-11), depois do último passo a inscrição ainda espera uma semana pela
    // resposta antes de concluir (e de o negócio virar perdido).
    else if (
      i.de_nutricao ||
      (await (await import("./venda-sem-humano.ts")).vendaSemHumanoDoNegocio(c, i.negocio_id))
    )
      await c.query(
        `update inscricoes_em_cadencia set proximo_passo = $2, proximo_em = $3 where id = $1 and empresa_id = empresa_ativa()`,
        [i.id, passo.ordem + 1, new Date(agora.getTime() + 7 * DIA_MS)],
      );
    else await terminar(i.id, "concluida", null);
  }
  return { mensagens, execucoes, responderam, sairam, adiados };
}
