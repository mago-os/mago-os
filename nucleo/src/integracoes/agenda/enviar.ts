/**
 * Do Mago OS para o Google (M13-02, decisão 0153, itens 5, 6, 7, 9 e 12).
 *
 * Um gatilho no banco marca em `eventos_a_enviar` todo evento que mudou no Mago OS (criado, mudado, cancelado, com
 * participante novo ou resposta nova). A fila envia: cada participante que vai ao evento tem a cópia dele na agenda
 * principal (ou na escolhida por quem criou), sem convite do Google; quem não vai mais perde a cópia; a ocorrência
 * mudada de uma série muda só aquela vez no Google. A cópia que já está igual (o mesmo resumo) não é enviada de novo.
 *
 * A conexão caída deixa o evento marcado: ele vai quando ela voltar.
 */
import type pg from "pg";
import { vezNoDia } from "../../agenda/ocorrencias.ts";
import { preferenciasDe } from "../../avisos/notificacoes.ts";
import { comEmpresa } from "../../empresa.ts";
import type { CamadaDaAgenda } from "../provedores/google.ts";
import { ConexaoIndisponivel, type OpcoesDasIntegracoes, usarConexao } from "../servico.ts";
import { type EventoNoGoogle, RecusaDoGoogle } from "./api.ts";
import { type DadosDaAgenda, paraGoogle, RESPOSTA_PARA_O_GOOGLE, resumoDe } from "./converter.ts";
import { idDaOcorrencia } from "./repeticao.ts";
import { dadosDoEvento, gravarLigacao } from "./sincronizar.ts";

interface Agenda {
  id: string;
  conexao_id: string;
  pessoa_id: string;
  id_no_google: string;
}

interface Copia extends Agenda {
  agenda_id: string;
  id_do_evento: string;
  resumo: string | null;
  organiza: boolean;
}

type Acao =
  | { tipo: "criar"; agenda: Agenda; corpo: Partial<EventoNoGoogle>; organiza: true }
  | { tipo: "mudar"; agenda: Agenda; idNoGoogle: string; corpo: Partial<EventoNoGoogle>; organiza: boolean }
  | { tipo: "apagar"; agenda: Agenda; idNoGoogle: string }
  | { tipo: "responder"; agenda: Agenda; idNoGoogle: string; resposta: string };

interface Plano {
  eventoId: string;
  /** Quando o evento foi marcado, em texto (o Date do JavaScript perde os microssegundos do banco). */
  desde: string;
  resumo: string;
  icalUid: string;
  acoes: Acao[];
  /** As ocorrências mudadas da série que acabou de ir ao Google: vão logo depois dela. */
  excecoes: string[];
}

const alertas = (quem: string | undefined) =>
  quem === "google"
    ? { useDefault: true }
    : { useDefault: false, overrides: [] as { method: string; minutes: number }[] };

/** Lê o evento e decide o que vai ao Google (sem falar com ele). */
async function planejar(c: pg.PoolClient, eventoId: string): Promise<Plano | null> {
  const pend = await c.query<{ desde: string; agenda_id: string | null }>(
    "select desde::text as desde, agenda_id from eventos_a_enviar where evento_id = $1 and empresa_id = empresa_ativa()",
    [eventoId],
  );
  const pendente = pend.rows[0];
  if (!pendente) return null;
  const r = await c.query<{
    criado_por: string;
    serie_id: string | null;
    ocorrencia_original: string | null;
  }>(
    "select criado_por, serie_id, ocorrencia_original::text from eventos where id = $1 and empresa_id = empresa_ativa()",
    [eventoId],
  );
  const e = r.rows[0];
  const dados = e ? await dadosDoEvento(c, eventoId) : null;
  if (!e || !dados)
    return { eventoId, desde: pendente.desde, resumo: "", icalUid: "", acoes: [], excecoes: [] };
  const resumo = resumoDe(dados);
  const participantes = (
    await c.query<{ pessoa_id: string; resposta: string }>(
      "select pessoa_id, resposta from participantes_de_evento where empresa_id = empresa_ativa() and evento_id = $1",
      [eventoId],
    )
  ).rows;
  const vao = new Map(
    participantes
      .filter((p) => dados.situacao === "marcado" && p.resposta !== "nao_vou")
      .map((p) => [p.pessoa_id, p]),
  );
  const respostaDe = new Map(participantes.map((p) => [p.pessoa_id, p.resposta]));
  const copias = (
    await c.query<Copia>(
      `select l.agenda_id, l.id_no_google as id_do_evento, l.resumo, l.organiza,
              a.id, a.conexao_id, a.pessoa_id, a.id_no_google
         from eventos_no_google l join agendas_ligadas a on a.id = l.agenda_id
        where l.empresa_id = empresa_ativa() and l.evento_id = $1 and a.modo = 'completa'`,
      [eventoId],
    )
  ).rows;
  const icalUid = `${eventoId}@osmago.com`;
  const acoes: Acao[] = [];
  const excecoes: string[] = [];

  if (e.serie_id && e.ocorrencia_original) {
    // Uma vez de uma série: muda (ou cancela) só aquela vez, em cada cópia da série.
    const serie = (
      await c.query<{
        inicio_dia: string;
        inicio_hora: string | null;
        fim_dia: string;
        fim_hora: string | null;
        dia_inteiro: boolean;
        fuso: string;
      }>(
        `select inicio_dia::text, to_char(inicio_hora, 'HH24:MI') as inicio_hora, fim_dia::text,
                to_char(fim_hora, 'HH24:MI') as fim_hora, dia_inteiro, fuso from eventos where id = $1`,
        [e.serie_id],
      )
    ).rows[0];
    if (!serie) return { eventoId, desde: pendente.desde, resumo, icalUid, acoes, excecoes };
    const original = vezNoDia(
      {
        inicioDia: serie.inicio_dia,
        inicioHora: serie.inicio_hora,
        fimDia: serie.fim_dia,
        fimHora: serie.fim_hora,
        diaInteiro: serie.dia_inteiro,
        fuso: serie.fuso,
        regra: null,
      },
      e.ocorrencia_original,
    );
    const daSerie = (
      await c.query<Copia>(
        `select l.agenda_id, l.id_no_google as id_do_evento, l.resumo, l.organiza,
                a.id, a.conexao_id, a.pessoa_id, a.id_no_google
           from eventos_no_google l join agendas_ligadas a on a.id = l.agenda_id
          where l.empresa_id = empresa_ativa() and l.evento_id = $1 and a.modo = 'completa' and l.organiza`,
        [e.serie_id],
      )
    ).rows;
    for (const s of daSerie) {
      const propria = copias.find((x) => x.agenda_id === s.agenda_id);
      if (propria?.resumo === resumo) continue;
      const idNoGoogle =
        propria?.id_do_evento ??
        idDaOcorrencia(s.id_do_evento, {
          dia: e.ocorrencia_original,
          momento: original.inicioEm,
          diaInteiro: serie.dia_inteiro,
        });
      if (vao.has(s.pessoa_id))
        acoes.push({ tipo: "mudar", agenda: s, idNoGoogle, corpo: paraGoogle(dados, false), organiza: true });
      else acoes.push({ tipo: "apagar", agenda: s, idNoGoogle });
    }
    return { eventoId, desde: pendente.desde, resumo, icalUid, acoes, excecoes };
  }

  for (const k of copias) {
    if (vao.has(k.pessoa_id)) {
      if (k.organiza) {
        if (k.resumo !== resumo)
          acoes.push({
            tipo: "mudar",
            agenda: k,
            idNoGoogle: k.id_do_evento,
            corpo: paraGoogle(dados, true),
            organiza: true,
          });
      } else {
        acoes.push({
          tipo: "responder",
          agenda: k,
          idNoGoogle: k.id_do_evento,
          resposta: RESPOSTA_PARA_O_GOOGLE[respostaDe.get(k.pessoa_id) ?? "vou"] as string,
        });
      }
    } else if (k.organiza) {
      acoes.push({ tipo: "apagar", agenda: k, idNoGoogle: k.id_do_evento });
    } else if (respostaDe.get(k.pessoa_id) === "nao_vou") {
      acoes.push({ tipo: "responder", agenda: k, idNoGoogle: k.id_do_evento, resposta: "declined" });
    }
  }

  const semCopia = [...vao.keys()].filter((p) => !copias.some((k) => k.pessoa_id === p));
  if (semCopia.length > 0) {
    const agendas = (
      await c.query<Agenda & { principal: boolean }>(
        `select id, conexao_id, pessoa_id, id_no_google, principal from agendas_ligadas
          where empresa_id = empresa_ativa() and pessoa_id = any($1::uuid[]) and modo = 'completa' and pode_escrever
            and (principal or id = $2)`,
        [semCopia, pendente.agenda_id],
      )
    ).rows;
    for (const pessoaId of semCopia) {
      const escolhida =
        pessoaId === e.criado_por
          ? agendas.find((a) => a.id === pendente.agenda_id && a.pessoa_id === pessoaId)
          : undefined;
      const agenda = escolhida ?? agendas.find((a) => a.pessoa_id === pessoaId && a.principal);
      if (!agenda) continue;
      const prefs = await preferenciasDe(c, pessoaId);
      acoes.push({
        tipo: "criar",
        agenda,
        organiza: true,
        corpo: {
          ...paraGoogle(dados, true),
          iCalUID: icalUid,
          extendedProperties: { private: { magoEventoId: eventoId } },
          reminders: alertas(prefs.quemMandaOAlerta),
        },
      });
    }
    if (dados.regra) {
      const x = await c.query<{ id: string }>(
        "select id from eventos where empresa_id = empresa_ativa() and serie_id = $1",
        [eventoId],
      );
      excecoes.push(...x.rows.map((l) => l.id));
    }
  }
  return { eventoId, desde: pendente.desde, resumo, icalUid, acoes, excecoes };
}

async function executar(o: OpcoesDasIntegracoes, empresaId: string, plano: Plano, a: Acao): Promise<void> {
  await usarConexao(o, empresaId, a.agenda.conexao_id, async (cred, camada) => {
    const api = (camada as CamadaDaAgenda).agenda;
    const agenda = a.agenda.id_no_google;
    if (a.tipo === "apagar") {
      await api.apagar(cred, agenda, a.idNoGoogle);
      await comEmpresa(o.poolApp, empresaId, (c) =>
        c.query("delete from eventos_no_google where agenda_id = $1 and id_no_google = $2", [
          a.agenda.id,
          a.idNoGoogle,
        ]),
      );
      return;
    }
    let ev: EventoNoGoogle | null;
    if (a.tipo === "responder") {
      const atual = await api.buscar(cred, agenda, a.idNoGoogle);
      const eu = atual?.attendees?.find((x) => x.self);
      if (!atual || !eu || eu.responseStatus === a.resposta) return;
      ev = await api.mudar(cred, agenda, a.idNoGoogle, {
        attendees: (atual.attendees ?? []).map((x) => (x.self ? { ...x, responseStatus: a.resposta } : x)),
      });
    } else if (a.tipo === "criar") ev = await api.importar(cred, agenda, a.corpo);
    else ev = await api.mudar(cred, agenda, a.idNoGoogle, a.corpo);
    const final = ev;
    await comEmpresa(o.poolApp, empresaId, async (c) => {
      const d = (await dadosDoEvento(c, plano.eventoId)) as DadosDaAgenda | null;
      await gravarLigacao(c, {
        agendaId: a.agenda.id,
        idNoGoogle: final.id,
        eventoId: plano.eventoId,
        icalUid: final.iCalUID,
        versao: final.etag,
        mudouEm: final.updated,
        // A resposta não muda o resumo; o resumo é o que o Mago OS tinha quando enviou.
        resumo: a.tipo === "responder" && d ? resumoDe(d) : plano.resumo,
        organiza: a.tipo === "responder" ? false : true,
      });
    });
  });
}

/**
 * Envia ao Google um evento marcado. Devolve false quando alguma conexão estava caída (o evento fica marcado e vai
 * depois).
 */
export async function enviarEvento(
  o: OpcoesDasIntegracoes,
  empresaId: string,
  eventoId: string,
): Promise<boolean> {
  const plano = await comEmpresa(o.poolApp, empresaId, (c) => planejar(c, eventoId));
  if (!plano) return true;
  let tudo = true;
  for (const a of plano.acoes) {
    try {
      await executar(o, empresaId, plano, a);
    } catch (erro) {
      if (erro instanceof ConexaoIndisponivel) {
        tudo = false;
        continue;
      }
      if (erro instanceof RecusaDoGoogle) {
        // O Google não aceita esta mudança (ex.: o evento sumiu de lá): segue sem ela, sem travar o resto.
        o.log.info(
          { evento: "agenda_google.envio_recusado", eventoId, status: erro.status },
          "Agenda do Google",
        );
        if (erro.status === 404 && a.tipo !== "criar")
          await comEmpresa(o.poolApp, empresaId, (c) =>
            c.query("delete from eventos_no_google where agenda_id = $1 and id_no_google = $2", [
              a.agenda.id,
              a.idNoGoogle,
            ]),
          );
        continue;
      }
      throw erro;
    }
  }
  await comEmpresa(o.poolApp, empresaId, async (c) => {
    for (const id of plano.excecoes)
      await c.query(
        "insert into eventos_a_enviar (empresa_id, evento_id) values (empresa_ativa(), $1) on conflict do nothing",
        [id],
      );
    // Só tira a marca se o evento não mudou de novo enquanto ia ao Google.
    if (tudo)
      await c.query(
        "delete from eventos_a_enviar where evento_id = $1 and empresa_id = empresa_ativa() and desde::text = $2",
        [eventoId, plano.desde],
      );
  });
  return tudo;
}
