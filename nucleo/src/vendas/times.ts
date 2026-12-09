/**
 * Times de vendas por funil e agentes personalizáveis (M9-13, decisão 0080). O time de cada funil (o agente geral e até
 * cinco especialistas, com as etapas daquele funil), o que o canal mostra sobre o time que o atende, "Criar outro SDR"
 * (duplicar um agente de atendimento), "Voltar ao original" nas instruções de quem nasceu de um modelo pronto e
 * "Duplicar e editar" uma skill pronta da plataforma num agente.
 *
 * Quem atende cada conversa é decidido no banco (time_do_canal, agente_geral_do_canal e a visão
 * especialistas_por_canal), para que o atendimento, a passagem e a caixa olhem o mesmo lugar.
 *
 * Tudo roda numa conexão já aberta na empresa.
 */

import {
  type EspecialistaDoCanal,
  MAXIMO_DE_ESPECIALISTAS,
  type PedidoDeDuplicarSkill,
  type PedidoDeTimeDeVendas,
  type TimeDeVendas,
} from "@mago-os/contratos";
import type pg from "pg";
import { avisarPessoas } from "../agenda/servico.ts";
import { copiarConhecimentoDoAgente } from "../conhecimento/servico.ts";
import { INSTRUCOES_DA_NEGOCIACAO } from "../conversas/especialistas.ts";
import {
  criarSkill,
  daPlataforma,
  definirSkillsDoAgente,
  idsDasSkillsDoAgente,
  publicarSkill,
  salvarInstrucoes,
  versaoDaCamada,
} from "../instrucoes/servico.ts";
import { RecusaDeVendas } from "./recusa.ts";
import { INSTRUCOES_DO_SDR } from "./sdr.ts";

// ---------------------------------------------------------------------------------------------------------------
// O time do funil

async function especialistasDoTime(c: pg.PoolClient, timeId: string): Promise<EspecialistaDoCanal[]> {
  const r = await c.query<{
    agente_id: string;
    assuntos: string[];
    desconto: string | null;
    minimo: string | null;
    etapas: string[];
  }>(
    `select e.agente_id, e.assuntos, e.desconto_maximo_porcento as desconto, e.valor_minimo_centavos as minimo,
            coalesce((select array_agg(t.etapa_id::text order by t.etapa_id) from etapas_do_especialista t
                       where t.especialista_id = e.id and t.empresa_id = e.empresa_id), '{}') as etapas
       from especialistas_do_canal e
       join agentes a on a.id = e.agente_id and a.empresa_id = e.empresa_id and a.situacao <> 'desligado'
      where e.time_id = $1 and e.empresa_id = empresa_ativa()
      order by e.ordem, e.criado_em`,
    [timeId],
  );
  return r.rows.map((l) => ({
    agenteId: l.agente_id,
    assuntos: l.assuntos,
    etapas: l.etapas,
    descontoMaximoPorcento: l.desconto === null ? null : Number(l.desconto),
    valorMinimoCentavos: l.minimo === null ? null : Number(l.minimo),
  }));
}

/** O time guardado de um funil (só se tem agente geral). */
async function timeGuardado(c: pg.PoolClient, funilId: string) {
  const r = await c.query<{ id: string; geral: string }>(
    `select t.id, t.agente_geral_id as geral from times_de_vendas t
       join agentes a on a.id = t.agente_geral_id and a.empresa_id = t.empresa_id and a.situacao <> 'desligado'
      where t.funil_id = $1 and t.empresa_id = empresa_ativa()`,
    [funilId],
  );
  return r.rows[0] ?? null;
}

/**
 * O time de um funil, como a tela mostra. O funil sem time próprio mostra o do funil padrão (usaOTimePadrao); o funil
 * padrão sem time vem vazio. Nulo se o funil não existe.
 */
export async function timeDoFunil(c: pg.PoolClient, funilId: string): Promise<TimeDeVendas | null> {
  const f = await c.query<{ padrao: boolean }>(
    "select padrao from funis where id = $1 and empresa_id = empresa_ativa()",
    [funilId],
  );
  if (!f.rows[0]) return null;
  let time = await timeGuardado(c, funilId);
  let usaOTimePadrao = false;
  if (!time && !f.rows[0].padrao) {
    const padrao = await c.query<{ id: string }>(
      "select id from funis where empresa_id = empresa_ativa() and padrao and not arquivado limit 1",
    );
    if (padrao.rows[0]) {
      time = await timeGuardado(c, padrao.rows[0].id);
      usaOTimePadrao = true;
    }
  }
  const canais = await c.query<{ id: string; nome: string }>(
    `select id, nome from canais_de_contato
      where empresa_id = empresa_ativa() and funil_para_contato_novo = $1 and not time_proprio
      order by lower(nome) limit 200`,
    [funilId],
  );
  return {
    funilId,
    usaOTimePadrao,
    agenteGeralId: time?.geral ?? null,
    especialistas: time ? await especialistasDoTime(c, time.id) : [],
    canais: canais.rows,
  };
}

/**
 * Volta ao agente geral as conversas cujo especialista não atende mais o canal delas (o time mudou, o canal trocou de
 * funil, o funil foi arquivado ou o funil padrão mudou).
 */
export async function devolverConversasAoGeral(c: pg.PoolClient): Promise<void> {
  await c.query(
    `update conversas_com_contatos cv set agente_atual_id = null, passagens_entre_agentes = 0
      where cv.empresa_id = empresa_ativa() and cv.agente_atual_id is not null
        and cv.canal_id in (select id from canais_de_contato
                             where empresa_id = empresa_ativa() and funil_para_contato_novo is not null)
        and not exists (select 1 from especialistas_por_canal p
                         where p.canal_id = cv.canal_id and p.agente_id = cv.agente_atual_id)`,
  );
}

/**
 * Troca o time inteiro do funil. Os agentes são de atendimento, desta empresa e não desligados; as etapas são deste
 * funil. Sem agente geral e sem especialistas, o time sai (o funil volta a usar o do funil padrão). As conversas com
 * um especialista que saiu voltam ao agente geral. Nulo se o funil não existe.
 */
export async function salvarTimeDoFunil(
  c: pg.PoolClient,
  funilId: string,
  p: PedidoDeTimeDeVendas,
): Promise<TimeDeVendas | null> {
  const f = await c.query<{ arquivado: boolean }>(
    "select arquivado from funis where id = $1 and empresa_id = empresa_ativa() for update",
    [funilId],
  );
  if (!f.rows[0]) return null;
  if (f.rows[0].arquivado) throw new RecusaDeVendas("Este funil está arquivado.");
  if (p.especialistas.length > MAXIMO_DE_ESPECIALISTAS)
    throw new RecusaDeVendas(`No máximo ${MAXIMO_DE_ESPECIALISTAS} especialistas por time.`);
  if (!p.agenteGeralId && p.especialistas.length > 0)
    throw new RecusaDeVendas("Escolha o agente geral antes dos especialistas.");
  const ids = [...(p.agenteGeralId ? [p.agenteGeralId] : []), ...p.especialistas.map((e) => e.agenteId)];
  if (new Set(ids).size !== ids.length)
    throw new RecusaDeVendas("O mesmo agente aparece duas vezes no time.");
  if (ids.length > 0) {
    const a = await c.query<{ n: number }>(
      `select count(*)::int as n from agentes where empresa_id = empresa_ativa() and id = any($1::uuid[])
          and papel = 'atendimento' and situacao <> 'desligado'`,
      [ids],
    );
    if ((a.rows[0]?.n ?? 0) !== ids.length)
      throw new RecusaDeVendas("Os agentes do time precisam ser agentes de atendimento desta empresa.");
  }
  const etapas = [...new Set(p.especialistas.flatMap((e) => e.etapas))];
  if (etapas.length > 0) {
    const e = await c.query<{ n: number }>(
      `select count(*)::int as n from etapas_de_funil
        where empresa_id = empresa_ativa() and funil_id = $1 and id = any($2::uuid[])`,
      [funilId, etapas],
    );
    if ((e.rows[0]?.n ?? 0) !== etapas.length)
      throw new RecusaDeVendas("As etapas dos especialistas precisam ser deste funil.");
  }
  if (!p.agenteGeralId) {
    await c.query("delete from times_de_vendas where funil_id = $1 and empresa_id = empresa_ativa()", [
      funilId,
    ]);
  } else {
    const t = await c.query<{ id: string }>(
      `insert into times_de_vendas (empresa_id, funil_id, agente_geral_id) values (empresa_ativa(), $1, $2)
       on conflict (funil_id) do update set agente_geral_id = excluded.agente_geral_id, atualizado_em = now()
       returning id`,
      [funilId, p.agenteGeralId],
    );
    const timeId = t.rows[0]?.id as string;
    await c.query("delete from especialistas_do_canal where time_id = $1 and empresa_id = empresa_ativa()", [
      timeId,
    ]);
    for (const [ordem, e] of p.especialistas.entries()) {
      const r = await c.query<{ id: string }>(
        `insert into especialistas_do_canal (empresa_id, time_id, agente_id, assuntos, desconto_maximo_porcento,
           valor_minimo_centavos, ordem)
         values (empresa_ativa(), $1, $2, $3, $4, $5, $6) returning id`,
        [
          timeId,
          e.agenteId,
          [...new Set(e.assuntos.map((x) => x.trim()).filter((x) => x.length > 0))],
          e.descontoMaximoPorcento,
          e.valorMinimoCentavos,
          ordem,
        ],
      );
      for (const etapaId of new Set(e.etapas))
        await c.query(
          "insert into etapas_do_especialista (empresa_id, especialista_id, etapa_id) values (empresa_ativa(), $1, $2)",
          [r.rows[0]?.id, etapaId],
        );
    }
  }
  await devolverConversasAoGeral(c);
  return timeDoFunil(c, funilId);
}

// ---------------------------------------------------------------------------------------------------------------
// O time visto do canal

export interface TimeDoCanal {
  /** O funil por que o canal vende (vazio: o canal não vende por funil e atende com o agente dele). */
  funilId: string | null;
  /** O canal é atendido por um time de funil (o do funil dele ou o do funil padrão). */
  atendidoPorTime: boolean;
  /** O funil cujo time atende (o do canal ou o padrão). */
  funilDoTimeId: string | null;
  /** O canal ficou com o time próprio na migração (outro canal do mesmo funil tinha outro time). */
  timeProprio: boolean;
  /** O agente geral que atende hoje (o do time ou o do canal). */
  agenteGeralId: string | null;
}

export async function timeDoCanal(c: pg.PoolClient, canalId: string): Promise<TimeDoCanal | null> {
  const r = await c.query<{
    funil: string | null;
    proprio: boolean;
    funil_do_time: string | null;
    geral: string | null;
  }>(
    `select cn.funil_para_contato_novo as funil, cn.time_proprio as proprio,
            (select t.funil_id from times_de_vendas t where t.id = time_do_canal(cn.id)) as funil_do_time,
            agente_geral_do_canal(cn.id) as geral
       from canais_de_contato cn where cn.id = $1 and cn.empresa_id = empresa_ativa()`,
    [canalId],
  );
  const l = r.rows[0];
  if (!l) return null;
  return {
    funilId: l.funil,
    atendidoPorTime: l.funil_do_time !== null,
    funilDoTimeId: l.funil_do_time,
    timeProprio: l.proprio,
    agenteGeralId: l.geral,
  };
}

/** O canal usa um time de funil? (a lista de especialistas do próprio canal não vale enquanto usar). */
export async function canalUsaTime(c: pg.PoolClient, canalId: string): Promise<boolean> {
  const r = await c.query<{ usa: boolean }>("select time_do_canal($1) is not null as usa", [canalId]);
  return r.rows[0]?.usa ?? false;
}

/**
 * "Usar o time do funil" no canal que a migração deixou com o time próprio: a lista do canal sai, e o time do funil
 * passa a atender. Nulo se o canal não existe.
 */
export async function usarOTimeDoFunil(c: pg.PoolClient, canalId: string): Promise<TimeDoCanal | null> {
  const u = await c.query(
    `update canais_de_contato set time_proprio = false, atualizado_em = now()
      where id = $1 and empresa_id = empresa_ativa() returning id`,
    [canalId],
  );
  if (!u.rowCount) return null;
  if (await canalUsaTime(c, canalId)) {
    await c.query("delete from especialistas_do_canal where canal_id = $1 and empresa_id = empresa_ativa()", [
      canalId,
    ]);
    await devolverConversasAoGeral(c);
  }
  return timeDoCanal(c, canalId);
}

/**
 * O agente foi desligado (regra 13, nada sem dono): sai dos times. O time que ficou sem agente geral deixa de atender
 * (os canais voltam ao time do funil padrão ou ao agente deles), e o administrador recebe um aviso para escolher outro.
 */
export async function tirarDosTimes(c: pg.PoolClient, agenteId: string, agenteNome: string): Promise<number> {
  await c.query(
    "delete from especialistas_do_canal where time_id is not null and agente_id = $1 and empresa_id = empresa_ativa()",
    [agenteId],
  );
  const sem = await c.query<{ funil: string; nome: string }>(
    `update times_de_vendas t set agente_geral_id = null, atualizado_em = now()
       from funis f
      where t.agente_geral_id = $1 and t.empresa_id = empresa_ativa() and f.id = t.funil_id and f.empresa_id = t.empresa_id
      returning t.funil_id as funil, f.nome`,
    [agenteId],
  );
  await devolverConversasAoGeral(c);
  if (sem.rows.length === 0) return 0;
  const admins = await c.query<{ pessoa_id: string }>(
    `select pessoa_id from vinculos where empresa_id = empresa_ativa() and situacao = 'ativo' and perfil = 'administrador'`,
  );
  let avisados = 0;
  for (const t of sem.rows) {
    const texto = `O agente ${agenteNome} foi desligado e o time do funil ${t.nome} ficou sem agente geral. Escolha outro em Vendas › Configurações.`;
    const n = await avisarPessoas(c, {
      tipo: "agente_desligado",
      texto,
      link: "/vendas/configuracoes",
      para: admins.rows.map((l) => l.pessoa_id),
    });
    // Nada sem dono: se todos desligaram este aviso, ele chega na tela do administrador mais antigo mesmo assim.
    if (n === 0)
      await c.query(
        `insert into avisos (empresa_id, pessoa_id, tipo, texto, link, push_pendente, lido_em, telegram_pendente)
         select empresa_ativa(), v.pessoa_id, 'agente_desligado', $1, '/vendas/configuracoes', false, null, false
           from vinculos v where v.empresa_id = empresa_ativa() and v.situacao = 'ativo' and v.perfil = 'administrador'
          order by v.entrou_em limit 1`,
        [texto.slice(0, 500)],
      );
    avisados += Math.max(n, 1);
  }
  return avisados;
}

// ---------------------------------------------------------------------------------------------------------------
// Agentes personalizáveis

/** O texto pronto do Negociação (mora com os especialistas), para quem testa ou mostra o original. */
export { INSTRUCOES_DA_NEGOCIACAO };

const TEXTO_DO_MODELO = { sdr: INSTRUCOES_DO_SDR, negociacao: INSTRUCOES_DA_NEGOCIACAO } as const;
type ModeloPronto = keyof typeof TEXTO_DO_MODELO;

/** O modelo pronto de que o agente nasceu (ele mesmo ou uma cópia dele). Nulo se o agente não existe. */
export async function modeloDeOrigem(
  c: pg.PoolClient,
  agenteId: string,
): Promise<{ modelo: ModeloPronto | null } | null> {
  const r = await c.query<{ modelo: ModeloPronto | null }>(
    "select coalesce(modelo_pronto, copia_do_modelo) as modelo from agentes where id = $1 and empresa_id = empresa_ativa()",
    [agenteId],
  );
  return r.rows[0] ? { modelo: r.rows[0].modelo } : null;
}

/**
 * "Criar outro SDR" (duplicar um agente de atendimento): a cópia leva as instruções atuais, as skills, o modelo de IA,
 * os limites, as regras e o teto de gasto, nasce pausada e guarda de que modelo pronto veio. O responsável é o do
 * original, se ainda estiver ativo; senão, quem pediu (nada sem dono).
 */
export async function duplicarAgente(
  c: pg.PoolClient,
  pessoaId: string,
  agenteId: string,
  nome: string,
): Promise<{ agenteId: string } | "nome_em_uso" | null> {
  const o = await c.query<{ tipo: string; papel: string | null; situacao: string }>(
    "select tipo, papel, situacao from agentes where id = $1 and empresa_id = empresa_ativa()",
    [agenteId],
  );
  const original = o.rows[0];
  if (!original || original.situacao === "desligado") return null;
  if (original.tipo !== "interno" || original.papel !== "atendimento")
    throw new RecusaDeVendas(
      "Só os agentes de atendimento (Atendimento, SDR e especialistas) podem ser duplicados.",
    );
  const limpo = nome.trim();
  await c.query(
    "select pg_advisory_xact_lock(hashtextextended(empresa_ativa()::text || ':duplicar-agente', 0))",
  );
  const usado = await c.query(
    "select 1 from agentes where empresa_id = empresa_ativa() and situacao <> 'desligado' and lower(nome) = lower($1)",
    [limpo],
  );
  if (usado.rowCount) return "nome_em_uso";
  const novo = await c.query<{ id: string }>(
    `insert into agentes (empresa_id, nome, descricao, tipo, onde_roda, responsavel_id, situacao, minutos_sem_sinal,
       modelo_principal_conta_id, modelo_principal, modelo_reserva_conta_id, modelo_reserva, papel, limite_de_rodadas,
       limite_de_minutos, canais, copia_do_modelo)
     select a.empresa_id, $2, a.descricao, a.tipo, a.onde_roda,
            coalesce((select v.pessoa_id from vinculos v where v.empresa_id = a.empresa_id and v.pessoa_id = a.responsavel_id
                         and v.situacao = 'ativo'), $3),
            'pausado', a.minutos_sem_sinal, a.modelo_principal_conta_id, a.modelo_principal, a.modelo_reserva_conta_id,
            a.modelo_reserva, a.papel, a.limite_de_rodadas, a.limite_de_minutos, a.canais,
            coalesce(a.modelo_pronto, a.copia_do_modelo)
       from agentes a where a.id = $1 and a.empresa_id = empresa_ativa()
     returning id`,
    [agenteId, limpo, pessoaId],
  );
  const id = novo.rows[0]?.id as string;
  const instrucoes = await versaoDaCamada(c, "agente", agenteId);
  if (instrucoes) await salvarInstrucoes(c, "agente", id, instrucoes.texto, pessoaId);
  await definirSkillsDoAgente(c, id, await idsDasSkillsDoAgente(c, agenteId), pessoaId);
  await c.query(
    `insert into regras_de_agente (empresa_id, agente_id, acao, modo, mudada_por, mudada_em)
     select empresa_id, $2, acao, modo, $3, now() from regras_de_agente
      where agente_id = $1 and empresa_id = empresa_ativa()`,
    [agenteId, id, pessoaId],
  );
  await c.query(
    `insert into tetos_de_gasto (empresa_id, agente_id, teto, mudado_por)
     select empresa_id, $2, teto, $3 from tetos_de_gasto where agente_id = $1 and empresa_id = empresa_ativa()`,
    [agenteId, id, pessoaId],
  );
  // M9-14: as etiquetas da base de conhecimento que o original consulta.
  await copiarConhecimentoDoAgente(c, agenteId, id);
  return { agenteId: id };
}

/**
 * "Voltar ao original": grava uma versão nova das instruções do agente com o texto atual do modelo pronto de que ele
 * nasceu (SDR ou Negociação). O histórico fica. "sem_modelo" se o agente não nasceu de um modelo; nulo se não existe.
 */
export async function voltarAoOriginal(
  c: pg.PoolClient,
  pessoaId: string,
  agenteId: string,
): Promise<{ versao: number; modelo: ModeloPronto } | "sem_modelo" | null> {
  const r = await c.query<{ modelo: ModeloPronto | null }>(
    `select coalesce(modelo_pronto, copia_do_modelo) as modelo from agentes
      where id = $1 and empresa_id = empresa_ativa() and situacao <> 'desligado'`,
    [agenteId],
  );
  if (!r.rows[0]) return null;
  const modelo = r.rows[0].modelo;
  if (!modelo) return "sem_modelo";
  const v = await salvarInstrucoes(c, "agente", agenteId, TEXTO_DO_MODELO[modelo], pessoaId);
  return { versao: v.versao, modelo };
}

/**
 * "Duplicar e editar" uma skill pronta no agente: cria a skill da empresa com o texto da pronta e o nome escolhido,
 * publicada, e troca a pronta pela cópia só neste agente. "nome_em_uso" se o nome já existe; nulo se o agente não existe.
 */
export async function duplicarSkill(
  c: pg.PoolClient,
  pessoaId: string,
  agenteId: string,
  p: PedidoDeDuplicarSkill,
): Promise<{ skillId: string } | "nome_em_uso" | null> {
  const a = await c.query(
    "select 1 from agentes where id = $1 and empresa_id = empresa_ativa() and situacao <> 'desligado' for update",
    [agenteId],
  );
  if (!a.rowCount) return null;
  const pronta = daPlataforma(p.skillDaPlataforma);
  if (!pronta) throw new RecusaDeVendas("Esta skill pronta não existe.");
  const atuais = await idsDasSkillsDoAgente(c, agenteId);
  const daPronta = `plataforma:${pronta.nome}`;
  if (!atuais.includes(daPronta)) throw new RecusaDeVendas("Este agente não usa esta skill pronta.");
  const skillId = await criarSkill(
    c,
    { nome: p.nome, descricao: pronta.descricao, texto: pronta.texto },
    pessoaId,
  );
  if (!skillId) return "nome_em_uso";
  await publicarSkill(c, skillId);
  await definirSkillsDoAgente(
    c,
    agenteId,
    atuais.map((id) => (id === daPronta ? skillId : id)),
    pessoaId,
  );
  return { skillId };
}
