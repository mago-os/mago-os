/**
 * Do Google para o Mago OS (M13-02, decisão 0153, itens 4, 7 e 8).
 *
 * - Agenda completa: lê só o que mudou desde a última leitura (syncToken). Cada evento vira (ou muda) um evento do
 *   Mago OS em que a dona da agenda é participante. A série que cabe na regra do Mago OS vira série; a exceção do
 *   Google vira a ocorrência mudada ou cancelada; a repetição que não cabe entra ocorrência por ocorrência.
 * - Sem eco: a mesma versão (etag) que o Mago OS já tem é ignorada. Sem repetição: o mesmo convite (iCalUID) em duas
 *   agendas é um evento só, com as duas pessoas.
 * - Mudou dos dois lados: vale a última mudança, e a dona da agenda é avisada.
 * - Agenda "só ocupado": relida inteira na janela, só o começo e o fim.
 */
import {
  DIAS_PARA_FRENTE_DAS_OCORRENCIAS,
  DIAS_PARA_FRENTE_DO_OCUPADO,
  DIAS_PARA_TRAS,
  MINUTOS_ENTRE_LEITURAS_DO_OCUPADO,
  MINUTOS_ENTRE_SINCRONIZACOES,
  type RegraDeRecorrencia,
} from "@mago-os/contratos";
import type pg from "pg";
import { feriadosEntre } from "../../agenda/expediente.ts";
import { auditar } from "../../auditoria/registrar.ts";
import { criarAviso } from "../../avisos/index.ts";
import { comEmpresa } from "../../empresa.ts";
import type { CamadaDaAgenda } from "../provedores/google.ts";
import { textoDoErro } from "../provedores.ts";
import { ConexaoIndisponivel, type OpcoesDasIntegracoes, usarConexao } from "../servico.ts";
import { type EventoNoGoogle, PontoDaLeituraVencido, RecusaDoGoogle } from "./api.ts";
import {
  type DadosDaAgenda,
  diaDaOcorrencia,
  doGoogle,
  ehCompromisso,
  fusoDoEvento,
  respostaNoGoogle,
  resumoDe,
} from "./converter.ts";
import { type RepeticaoDoGoogle, rruleParaRegra } from "./repeticao.ts";

export interface LinhaDaAgenda {
  id: string;
  empresa_id: string;
  conexao_id: string;
  pessoa_id: string;
  id_no_google: string;
  nome: string;
  fuso: string;
  modo: "completa" | "so_ocupado";
  ponto_da_leitura: string | null;
}

export interface LinhaDaLigacao {
  agenda_id: string;
  id_no_google: string;
  evento_id: string;
  ical_uid: string;
  versao: string | null;
  resumo: string | null;
  organiza: boolean;
  so_muda_no_google: boolean;
}

/** Os dados do evento do Mago OS que andam para o Google, lidos do banco. */
export async function dadosDoEvento(c: pg.PoolClient, eventoId: string): Promise<DadosDaAgenda | null> {
  const r = await c.query<{
    titulo: string;
    descricao: string | null;
    inicio_dia: string;
    inicio_hora: string | null;
    fim_dia: string;
    fim_hora: string | null;
    dia_inteiro: boolean;
    fuso: string;
    local: string | null;
    link: string | null;
    regra: RegraDeRecorrencia | null;
    situacao: "marcado" | "cancelado";
    pular_feriados: boolean;
  }>(
    `select titulo, descricao, inicio_dia::text, to_char(inicio_hora, 'HH24:MI') as inicio_hora, fim_dia::text,
            to_char(fim_hora, 'HH24:MI') as fim_hora, dia_inteiro, fuso, local, link, regra, situacao, pular_feriados
       from eventos where id = $1 and empresa_id = empresa_ativa()`,
    [eventoId],
  );
  const l = r.rows[0];
  if (!l) return null;
  return {
    titulo: l.titulo,
    descricao: l.descricao,
    inicio: { dia: l.inicio_dia, hora: l.inicio_hora },
    fim: { dia: l.fim_dia, hora: l.fim_hora },
    diaInteiro: l.dia_inteiro,
    fuso: l.fuso,
    local: l.local,
    link: l.link,
    regra: l.regra,
    situacao: l.situacao,
    ...(l.regra && l.pular_feriados ? { diasPulados: await feriadosDaSerie(c, l.inicio_dia, l.regra) } : {}),
  };
}

/** M13-03: os feriados da empresa que a série pula, do começo até o fim dela (no máximo dois anos). */
async function feriadosDaSerie(
  c: pg.PoolClient,
  inicio: string,
  regra: RegraDeRecorrencia,
): Promise<string[]> {
  const doisAnos = `${Number(inicio.slice(0, 4)) + 2}${inicio.slice(4)}`;
  const ate = regra.ate && regra.ate < doisAnos ? regra.ate : doisAnos;
  return [...(await feriadosEntre(c, inicio, ate)).keys()].sort();
}

/**
 * As ocorrências de uma repetição que só muda no Google não voltam para ele: o gatilho não as marca para envio. Os
 * outros eventos que vêm do Google são marcados (podem ter participantes do Mago OS com cópia em outra agenda); o
 * envio pula a cópia que já está igual (o mesmo resumo), então nada volta para a agenda de onde veio.
 */
async function vindoDoGoogle(c: pg.PoolClient, sim: boolean): Promise<void> {
  await c.query("select set_config('mago.vindo_do_google', $1, true)", [sim ? "sim" : "nao"]);
}

const COLUNAS_DA_LIGACAO =
  "agenda_id, id_no_google, evento_id, ical_uid, versao, resumo, organiza, so_muda_no_google";

async function ligacao(
  c: pg.PoolClient,
  agendaId: string,
  idNoGoogle: string,
): Promise<LinhaDaLigacao | null> {
  const r = await c.query<LinhaDaLigacao>(
    `select ${COLUNAS_DA_LIGACAO} from eventos_no_google where agenda_id = $1 and id_no_google = $2`,
    [agendaId, idNoGoogle],
  );
  return r.rows[0] ?? null;
}

/** Grava (ou atualiza) a ligação, com os dois lados iguais a partir de agora. */
export async function gravarLigacao(
  c: pg.PoolClient,
  l: {
    agendaId: string;
    idNoGoogle: string;
    eventoId: string;
    icalUid: string;
    versao: string;
    mudouEm: string | null;
    resumo: string;
    organiza: boolean;
    soMudaNoGoogle?: boolean;
    serieNoGoogle?: string | null;
  },
): Promise<void> {
  await c.query(
    `insert into eventos_no_google (empresa_id, agenda_id, id_no_google, evento_id, ical_uid, versao, mudou_no_google_em,
                                    resumo, igual_desde, organiza, so_muda_no_google, serie_no_google)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, now(), $8, $9, $10)
     on conflict (agenda_id, id_no_google) do update
       set evento_id = excluded.evento_id, versao = excluded.versao, mudou_no_google_em = excluded.mudou_no_google_em,
           resumo = excluded.resumo, igual_desde = now(), organiza = excluded.organiza`,
    [
      l.agendaId,
      l.idNoGoogle,
      l.eventoId,
      l.icalUid,
      l.versao,
      l.mudouEm,
      l.resumo,
      l.organiza,
      l.soMudaNoGoogle ?? false,
      l.serieNoGoogle ?? null,
    ],
  );
}

/** Insere o evento que veio do Google (a dona da agenda cria e participa). */
async function inserirEvento(
  c: pg.PoolClient,
  agenda: LinhaDaAgenda,
  d: DadosDaAgenda,
  extras: { serieId?: string; ocorrencia?: string; criadoPor?: string; daAgenda: boolean },
): Promise<string> {
  const r = await c.query<{ id: string }>(
    `insert into eventos (empresa_id, titulo, descricao, inicio_dia, inicio_hora, fim_dia, fim_hora, dia_inteiro, fuso,
                          inicio_em, fim_em, local, link, criado_por, regra, serie_id, ocorrencia_original, situacao,
                          agenda_de_origem_id)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, now(), now() + interval '1 second', $9, $10, $11, $12, $13,
             $14, $15, $16)
     returning id`,
    [
      d.titulo,
      d.descricao,
      d.inicio.dia,
      d.diaInteiro ? null : d.inicio.hora,
      d.fim.dia,
      d.diaInteiro ? null : d.fim.hora,
      d.diaInteiro,
      d.fuso,
      d.local,
      d.link,
      extras.criadoPor ?? agenda.pessoa_id,
      d.regra ? JSON.stringify(d.regra) : null,
      extras.serieId ?? null,
      extras.ocorrencia ?? null,
      d.situacao,
      extras.daAgenda ? agenda.id : null,
    ],
  );
  return (r.rows[0] as { id: string }).id;
}

async function atualizarEvento(c: pg.PoolClient, eventoId: string, d: DadosDaAgenda): Promise<void> {
  await c.query(
    `update eventos set titulo = $2, descricao = $3, inicio_dia = $4, inicio_hora = $5, fim_dia = $6, fim_hora = $7,
            dia_inteiro = $8, fuso = $9, local = $10, link = $11, regra = $12, situacao = $13, atualizado_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [
      eventoId,
      d.titulo,
      d.descricao,
      d.inicio.dia,
      d.diaInteiro ? null : d.inicio.hora,
      d.fim.dia,
      d.diaInteiro ? null : d.fim.hora,
      d.diaInteiro,
      d.fuso,
      d.local,
      d.link,
      d.regra ? JSON.stringify(d.regra) : null,
      d.situacao,
    ],
  );
}

/** A dona da agenda participa do evento, com a resposta que deu no Google. */
async function participar(
  c: pg.PoolClient,
  eventoId: string,
  pessoaId: string,
  resposta: string,
): Promise<void> {
  await c.query(
    `insert into participantes_de_evento (empresa_id, evento_id, pessoa_id, resposta, respondeu_em)
     values (empresa_ativa(), $1, $2, $3, case when $3 = 'pendente' then null else now() end)
     on conflict (evento_id, pessoa_id) do update
       set resposta = excluded.resposta, respondeu_em = excluded.respondeu_em
       where participantes_de_evento.resposta is distinct from excluded.resposta`,
    [eventoId, pessoaId, resposta],
  );
}

/** Marca as vezes canceladas (EXDATE) da série que veio do Google. */
async function cancelarVezes(
  c: pg.PoolClient,
  agenda: LinhaDaAgenda,
  serieId: string,
  d: DadosDaAgenda,
  dias: string[],
) {
  const duracao = Math.round((Date.parse(d.fim.dia) - Date.parse(d.inicio.dia)) / 86_400_000);
  for (const dia of dias) {
    const existe = await c.query(
      "update eventos set situacao = 'cancelado', atualizado_em = now() where empresa_id = empresa_ativa() and serie_id = $1 and ocorrencia_original = $2",
      [serieId, dia],
    );
    if (existe.rowCount) continue;
    const somar = (x: string, n: number) =>
      new Date(Date.parse(x) + n * 86_400_000).toISOString().slice(0, 10);
    await inserirEvento(
      c,
      agenda,
      {
        ...d,
        regra: null,
        situacao: "cancelado",
        inicio: { ...d.inicio, dia },
        fim: { ...d.fim, dia: somar(dia, duracao) },
      },
      { serieId, ocorrencia: dia, daAgenda: true },
    );
  }
}

/** O evento do Mago OS que o iCalUID aponta: o que o próprio Mago OS mandou, ou o mesmo convite em outra agenda. */
async function mesmoEvento(c: pg.PoolClient, ev: EventoNoGoogle): Promise<string | null> {
  const doMago =
    ev.extendedProperties?.private?.magoEventoId ??
    /^([0-9a-f-]{36})@osmago\.com$/.exec(ev.iCalUID)?.[1] ??
    null;
  if (doMago) {
    const r = await c.query("select 1 from eventos where id = $1 and empresa_id = empresa_ativa()", [doMago]);
    if (r.rowCount) return doMago;
  }
  const r = await c.query<{ evento_id: string }>(
    `select l.evento_id from eventos_no_google l join eventos e on e.id = l.evento_id
      where l.empresa_id = empresa_ativa() and l.ical_uid = $1 and e.serie_id is null and not l.so_muda_no_google
      order by l.igual_desde limit 1`,
    [ev.iCalUID],
  );
  return r.rows[0]?.evento_id ?? null;
}

export interface Contexto {
  o: OpcoesDasIntegracoes;
  empresaId: string;
  agenda: LinhaDaAgenda;
  /** Busca as ocorrências de uma série que não cabe (fora da transação). */
  ocorrencias(idDaSerie: string): Promise<EventoNoGoogle[]>;
  conflitos: number;
}

async function avisarConflito(
  c: pg.PoolClient,
  ctx: Contexto,
  eventoId: string,
  titulo: string,
  venceu: string,
) {
  ctx.conflitos += 1;
  await criarAviso(c, {
    pessoaId: ctx.agenda.pessoa_id,
    tipo: "agenda_mudou_nos_dois_lados",
    texto: `O evento ${titulo} mudou no Mago OS e no Google ao mesmo tempo. Ficou a mudança mais recente, feita ${venceu}.`,
    link: `/agenda/${eventoId}`,
  });
}

/** A repetição que não cabe na regra do Mago OS: apaga as ocorrências que estavam aqui e põe as de agora. */
export async function trocarOcorrencias(
  c: pg.PoolClient,
  ctx: Contexto,
  idDaSerie: string,
  ocorrencias: EventoNoGoogle[] | null,
): Promise<void> {
  const { agenda } = ctx;
  await vindoDoGoogle(c, true);
  await c.query(
    `delete from eventos where empresa_id = empresa_ativa() and id in (
       select evento_id from eventos_no_google where agenda_id = $1 and serie_no_google = $2)
       and agenda_de_origem_id = $1`,
    [agenda.id, idDaSerie],
  );
  for (const o of ocorrencias ?? []) {
    if (o.status === "cancelled" || !ehCompromisso(o)) continue;
    const d = doGoogle(o, agenda.fuso);
    if (d === "longo") continue;
    const id = await inserirEvento(c, agenda, { ...d, regra: null }, { daAgenda: true });
    await participar(c, id, agenda.pessoa_id, respostaNoGoogle(o));
    await gravarLigacao(c, {
      agendaId: agenda.id,
      idNoGoogle: o.id,
      eventoId: id,
      icalUid: o.iCalUID,
      versao: o.etag,
      mudouEm: o.updated,
      resumo: resumoDe({ ...d, regra: null }),
      organiza: false,
      soMudaNoGoogle: true,
      serieNoGoogle: idDaSerie,
    });
  }
}

/** O evento longo (mais de 14 dias) entra só como horário ocupado. */
async function ocuparLongo(c: pg.PoolClient, agenda: LinhaDaAgenda, ev: EventoNoGoogle) {
  await c.query("delete from horarios_ocupados where agenda_id = $1 and id_no_google = $2", [
    agenda.id,
    ev.id,
  ]);
  if (ev.status === "cancelled" || ev.transparency === "transparent") return;
  const ini = ev.start?.dateTime ?? `${ev.start?.date}T00:00:00Z`;
  const fim = ev.end?.dateTime ?? `${ev.end?.date}T00:00:00Z`;
  await c.query(
    `insert into horarios_ocupados (empresa_id, agenda_id, pessoa_id, id_no_google, inicio_em, fim_em, dia_inteiro)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6)`,
    [agenda.id, agenda.pessoa_id, ev.id, ini, fim, Boolean(ev.start?.date)],
  );
}

/** Uma ocorrência mudada ou cancelada de uma série (o Google manda com recurringEventId). */
async function aplicarOcorrencia(
  c: pg.PoolClient,
  ctx: Contexto,
  ev: EventoNoGoogle,
  l: LinhaDaLigacao | null,
) {
  const { agenda } = ctx;
  const serieLig = await ligacao(c, agenda.id, ev.recurringEventId as string);
  if (!serieLig) return; // série ainda não lida (ou que não cabe): a troca das ocorrências cuida
  const serie = await c.query<{ fuso: string; criado_por: string; agenda_de_origem_id: string | null }>(
    "select fuso, criado_por, agenda_de_origem_id from eventos where id = $1 and empresa_id = empresa_ativa()",
    [serieLig.evento_id],
  );
  const s = serie.rows[0];
  if (!s) return;
  const dia = diaDaOcorrencia(ev.originalStartTime ?? ev.start ?? {}, s.fuso);
  const existente =
    l?.evento_id ??
    (
      await c.query<{ id: string }>(
        "select id from eventos where empresa_id = empresa_ativa() and serie_id = $1 and ocorrencia_original = $2",
        [serieLig.evento_id, dia],
      )
    ).rows[0]?.id ??
    null;
  let d: DadosDaAgenda;
  const conv = doGoogle(ev, agenda.fuso);
  if (conv === "longo") return;
  d = { ...conv, regra: null };
  if (ev.status === "cancelled") {
    const base = existente ? await dadosDoEvento(c, existente) : await dadosDoEvento(c, serieLig.evento_id);
    if (!base) return;
    d = { ...base, regra: null, situacao: "cancelado" };
    if (!existente) {
      const somar = (x: string, n: number) =>
        new Date(Date.parse(x) + n * 86_400_000).toISOString().slice(0, 10);
      const duracao = Math.round((Date.parse(base.fim.dia) - Date.parse(base.inicio.dia)) / 86_400_000);
      d = { ...d, inicio: { ...d.inicio, dia }, fim: { ...d.fim, dia: somar(dia, duracao) } };
    }
  }
  let eventoId = existente;
  if (eventoId) {
    if (l && l.versao !== ev.etag) {
      const agora = await dadosDoEvento(c, eventoId);
      if (agora && l.resumo && resumoDe(agora) !== l.resumo) {
        const noMago = await c.query<{ atualizado_em: Date; titulo: string }>(
          "select atualizado_em, titulo from eventos where id = $1",
          [eventoId],
        );
        const m = noMago.rows[0];
        if (m && m.atualizado_em.getTime() >= Date.parse(ev.updated)) {
          await avisarConflito(c, ctx, eventoId, m.titulo, "no Mago OS");
          return; // o Mago OS vence: o envio leva a versão dele ao Google
        }
        if (m) await avisarConflito(c, ctx, eventoId, m.titulo, "no Google");
      }
    }
    await atualizarEvento(c, eventoId, d);
  } else {
    eventoId = await inserirEvento(c, agenda, d, {
      serieId: serieLig.evento_id,
      ocorrencia: dia,
      criadoPor: s.criado_por,
      daAgenda: s.agenda_de_origem_id === agenda.id,
    });
    const p = await c.query<{ pessoa_id: string; resposta: string }>(
      "select pessoa_id, resposta from participantes_de_evento where empresa_id = empresa_ativa() and evento_id = $1",
      [serieLig.evento_id],
    );
    for (const x of p.rows) await participar(c, eventoId, x.pessoa_id, x.resposta);
  }
  if (ev.status !== "cancelled") await participar(c, eventoId, agenda.pessoa_id, respostaNoGoogle(ev));
  await gravarLigacao(c, {
    agendaId: agenda.id,
    idNoGoogle: ev.id,
    eventoId,
    icalUid: ev.iCalUID,
    versao: ev.etag,
    mudouEm: ev.updated,
    resumo: resumoDe((await dadosDoEvento(c, eventoId)) as DadosDaAgenda),
    organiza: serieLig.organiza,
  });
}

/** A série que não cabe na regra do Mago OS e precisa das ocorrências de novo (buscadas fora da transação). */
export interface SerieATrocar {
  id: string;
  cancelada: boolean;
}

async function ehSerieQueNaoCabe(c: pg.PoolClient, agendaId: string, id: string): Promise<boolean> {
  const r = await c.query(
    "select 1 from eventos_no_google where agenda_id = $1 and serie_no_google = $2 limit 1",
    [agendaId, id],
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * Aplica no Mago OS um evento que mudou no Google. Devolve a série que não cabe na regra do Mago OS, para buscar as
 * ocorrências dela fora da transação e passar a `trocarOcorrencias`.
 */
export async function aplicarDoGoogle(
  c: pg.PoolClient,
  ctx: Contexto,
  ev: EventoNoGoogle,
): Promise<SerieATrocar | null> {
  const { agenda } = ctx;
  if (!ehCompromisso(ev)) return null;
  const l = await ligacao(c, agenda.id, ev.id);
  if (l && l.versao === ev.etag) return null; // eco: o Mago OS já tem esta versão

  if (ev.recurringEventId) {
    if (await ehSerieQueNaoCabe(c, agenda.id, ev.recurringEventId))
      return { id: ev.recurringEventId, cancelada: false };
    await aplicarOcorrencia(c, ctx, ev, l);
    return null;
  }

  const conv = doGoogle(ev, agenda.fuso);
  if (conv === "longo") {
    await ocuparLongo(c, agenda, ev);
    return null;
  }
  const fuso = fusoDoEvento(ev, agenda.fuso);
  let repeticao: RepeticaoDoGoogle | null = null;
  if (ev.recurrence && ev.recurrence.length > 0 && ev.status !== "cancelled") {
    repeticao = rruleParaRegra(ev.recurrence, conv.inicio.dia, fuso);
    if (!repeticao) {
      // Não cabe: se estava aqui como série, sai; e as ocorrências entram uma a uma.
      if (l)
        await c.query(
          "delete from eventos where id = $1 and empresa_id = empresa_ativa() and agenda_de_origem_id = $2",
          [l.evento_id, agenda.id],
        );
      return { id: ev.id, cancelada: false };
    }
  }
  const d: DadosDaAgenda = { ...conv, regra: repeticao?.regra ?? null };

  if (ev.status === "cancelled") {
    if (!l) return (await ehSerieQueNaoCabe(c, agenda.id, ev.id)) ? { id: ev.id, cancelada: true } : null;
    const e = await c.query<{ criado_por: string; agenda_de_origem_id: string | null }>(
      "select criado_por, agenda_de_origem_id from eventos where id = $1 and empresa_id = empresa_ativa()",
      [l.evento_id],
    );
    const ev0 = e.rows[0];
    if (!ev0) return null;
    if (ev0.agenda_de_origem_id === agenda.id || ev0.criado_por === agenda.pessoa_id) {
      // Apagado no Google por quem o tem como seu: cancelado também no Mago OS (o envio tira as outras cópias).
      await c.query(
        "update eventos set situacao = 'cancelado', atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()",
        [l.evento_id],
      );
    } else {
      // Convidada no Mago OS que apagou a cópia: é um "não vou".
      await participar(c, l.evento_id, agenda.pessoa_id, "nao_vou");
    }
    await c.query("delete from eventos_no_google where agenda_id = $1 and id_no_google = $2", [
      agenda.id,
      ev.id,
    ]);
    return null;
  }

  let eventoId: string;
  let organiza = ev.organizer?.self !== false;
  if (l) {
    eventoId = l.evento_id;
    organiza = l.organiza && organiza;
    const agora = await dadosDoEvento(c, eventoId);
    if (agora && l.resumo && resumoDe(agora) !== l.resumo && resumoDe(agora) !== resumoDe(d)) {
      // Mudou dos dois lados desde que ficaram iguais: vale a última mudança.
      const m = (
        await c.query<{ atualizado_em: Date; titulo: string }>(
          "select atualizado_em, titulo from eventos where id = $1",
          [eventoId],
        )
      ).rows[0];
      if (m && m.atualizado_em.getTime() >= Date.parse(ev.updated)) {
        await avisarConflito(c, ctx, eventoId, m.titulo, "no Mago OS");
        await registrarConflito(ctx, eventoId, "mago");
        return null; // o Mago OS vence: o envio leva a versão dele ao Google
      }
      if (m) {
        await avisarConflito(c, ctx, eventoId, d.titulo, "no Google");
        await registrarConflito(ctx, eventoId, "google");
      }
    }
    await atualizarEvento(c, eventoId, d);
  } else {
    const mesmo = await mesmoEvento(c, ev);
    if (mesmo) {
      eventoId = mesmo;
      organiza = false;
    } else eventoId = await inserirEvento(c, agenda, d, { daAgenda: true });
  }
  await participar(c, eventoId, agenda.pessoa_id, respostaNoGoogle(ev));
  if (repeticao && repeticao.canceladas.length > 0)
    await cancelarVezes(c, agenda, eventoId, d, repeticao.canceladas);
  await gravarLigacao(c, {
    agendaId: agenda.id,
    idNoGoogle: ev.id,
    eventoId,
    icalUid: ev.iCalUID,
    versao: ev.etag,
    mudouEm: ev.updated,
    resumo: resumoDe((await dadosDoEvento(c, eventoId)) as DadosDaAgenda),
    organiza,
  });
  return null;
}

async function registrarConflito(ctx: Contexto, eventoId: string, venceu: "mago" | "google") {
  await auditar(
    ctx.o.poolApp,
    {
      empresaId: ctx.empresaId,
      ator: { tipo: "sistema", servico: "agenda_google" },
      acao: "agenda.conflito",
      alvo: { tipo: "evento", id: eventoId },
      origem: { canal: "sistema", ip: null, aparelho: null },
      rastreio: null,
      detalhes: { agendaId: ctx.agenda.id, venceu },
    },
    ctx.o.log,
  );
}

const momento = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString();

/** Lê uma agenda completa: só o que mudou (ou tudo, quando não há ponto ou ele venceu). */
async function lerCompleta(
  o: OpcoesDasIntegracoes,
  agenda: LinhaDaAgenda,
): Promise<{ eventos: number; conflitos: number }> {
  return usarConexao(o, agenda.empresa_id, agenda.conexao_id, async (cred, camada) => {
    const api = (camada as CamadaDaAgenda).agenda;
    const ctx: Contexto = {
      o,
      empresaId: agenda.empresa_id,
      agenda,
      ocorrencias: (id) =>
        api.ocorrencias(
          cred,
          agenda.id_no_google,
          id,
          momento(-DIAS_PARA_TRAS),
          momento(DIAS_PARA_FRENTE_DAS_OCORRENCIAS),
        ),
      conflitos: 0,
    };
    let ponto = agenda.ponto_da_leitura;
    let pagina: string | null = null;
    let novoPonto: string | null = null;
    let eventos = 0;
    for (let voltas = 0; voltas < 200; voltas++) {
      let p: Awaited<ReturnType<typeof api.listarEventos>>;
      try {
        p = await api.listarEventos(
          cred,
          agenda.id_no_google,
          ponto
            ? { ponto, ...(pagina ? { pagina } : {}) }
            : { de: momento(-DIAS_PARA_TRAS), ...(pagina ? { pagina } : {}) },
        );
      } catch (erro) {
        if (erro instanceof PontoDaLeituraVencido && ponto) {
          ponto = null;
          pagina = null;
          continue;
        }
        throw erro;
      }
      // As séries antes das ocorrências mudadas delas.
      const itens = [...p.itens].sort(
        (a, b) => Number(Boolean(a.recurringEventId)) - Number(Boolean(b.recurringEventId)),
      );
      const series = new Map<string, boolean>();
      for (const ev of itens) {
        const serie = await comEmpresa(o.poolApp, agenda.empresa_id, (c) => aplicarDoGoogle(c, ctx, ev));
        if (serie) series.set(serie.id, (series.get(serie.id) ?? false) || serie.cancelada);
        eventos += 1;
      }
      for (const [id, cancelada] of series) {
        const ocorrencias = cancelada ? [] : await ctx.ocorrencias(id);
        await comEmpresa(o.poolApp, agenda.empresa_id, (c) => trocarOcorrencias(c, ctx, id, ocorrencias));
      }
      pagina = p.proximaPagina;
      if (!pagina) {
        novoPonto = p.pontoDaLeitura;
        break;
      }
    }
    await comEmpresa(o.poolApp, agenda.empresa_id, (c) =>
      c.query(
        `update agendas_ligadas set ponto_da_leitura = coalesce($2, ponto_da_leitura), sincronizada_em = now(), erro = null,
                proxima_em = now() + make_interval(mins => $3) where id = $1`,
        [agenda.id, novoPonto, MINUTOS_ENTRE_SINCRONIZACOES],
      ),
    );
    return { eventos, conflitos: ctx.conflitos };
  });
}

/** Relê uma agenda "só ocupado" na janela: só o começo e o fim de cada compromisso. */
async function lerOcupado(
  o: OpcoesDasIntegracoes,
  agenda: LinhaDaAgenda,
): Promise<{ eventos: number; conflitos: number }> {
  return usarConexao(o, agenda.empresa_id, agenda.conexao_id, async (cred, camada) => {
    const api = (camada as CamadaDaAgenda).agenda;
    const horarios: { ini: string; fim: string; diaInteiro: boolean }[] = [];
    let pagina: string | null = null;
    for (let voltas = 0; voltas < 50; voltas++) {
      const p = await api.listarEventos(cred, agenda.id_no_google, {
        de: momento(-DIAS_PARA_TRAS),
        ate: momento(DIAS_PARA_FRENTE_DO_OCUPADO),
        ocorrencias: true,
        ...(pagina ? { pagina } : {}),
      });
      for (const ev of p.itens) {
        if (ev.status === "cancelled" || ev.transparency === "transparent" || !ehCompromisso(ev)) continue;
        if (respostaNoGoogle(ev) === "nao_vou") continue;
        const ini = ev.start?.dateTime ?? (ev.start?.date ? `${ev.start.date}T00:00:00Z` : null);
        const fim = ev.end?.dateTime ?? (ev.end?.date ? `${ev.end.date}T00:00:00Z` : null);
        if (!ini || !fim || Date.parse(fim) <= Date.parse(ini)) continue;
        horarios.push({ ini, fim, diaInteiro: Boolean(ev.start?.date) });
      }
      pagina = p.proximaPagina;
      if (!pagina) break;
    }
    await comEmpresa(o.poolApp, agenda.empresa_id, async (c) => {
      await c.query("delete from horarios_ocupados where agenda_id = $1", [agenda.id]);
      for (const h of horarios)
        await c.query(
          `insert into horarios_ocupados (empresa_id, agenda_id, pessoa_id, inicio_em, fim_em, dia_inteiro)
           values (empresa_ativa(), $1, $2, $3, $4, $5)`,
          [agenda.id, agenda.pessoa_id, h.ini, h.fim, h.diaInteiro],
        );
      await c.query(
        `update agendas_ligadas set sincronizada_em = now(), erro = null, proxima_em = now() + make_interval(mins => $2)
          where id = $1`,
        [agenda.id, MINUTOS_ENTRE_LEITURAS_DO_OCUPADO],
      );
    });
    return { eventos: horarios.length, conflitos: 0 };
  });
}

/**
 * Lê uma agenda ligada. A conexão caída não é erro da agenda (a M13-01 avisa e testa): ela só espera. A recusa do
 * Google fica no erro da agenda, para a tela mostrar.
 */
export async function lerAgenda(
  o: OpcoesDasIntegracoes,
  empresaId: string,
  agendaId: string,
): Promise<{ eventos: number; conflitos: number } | null> {
  const agenda = await comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<LinhaDaAgenda>(
      `select id, empresa_id, conexao_id, pessoa_id, id_no_google, nome, fuso, modo, ponto_da_leitura
         from agendas_ligadas where id = $1 and empresa_id = empresa_ativa()`,
      [agendaId],
    );
    return r.rows[0] ?? null;
  });
  if (!agenda) return null;
  try {
    return agenda.modo === "completa" ? await lerCompleta(o, agenda) : await lerOcupado(o, agenda);
  } catch (erro) {
    const texto =
      erro instanceof ConexaoIndisponivel
        ? null
        : erro instanceof RecusaDoGoogle
          ? erro.message
          : textoDoErro(erro);
    if (!(erro instanceof ConexaoIndisponivel) && !(erro instanceof RecusaDoGoogle))
      o.log.error({ evento: "agenda_google.leitura_falhou", agendaId, erro: texto }, "Agenda do Google");
    await comEmpresa(o.poolApp, empresaId, (c) =>
      c.query(
        `update agendas_ligadas set erro = coalesce($2, erro), proxima_em = now() + make_interval(mins => $3)
          where id = $1`,
        [agendaId, texto, MINUTOS_ENTRE_SINCRONIZACOES],
      ),
    );
    return null;
  }
}
