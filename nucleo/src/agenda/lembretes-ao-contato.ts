/**
 * Os lembretes aos contatos dos eventos (M13-04, decisão 0155, perguntas E e F), na verificação a cada minuto.
 *
 * Cada contato de cada vez do evento recebe os lembretes do evento (ou o padrão da empresa: 1 dia e 1 hora antes, pelo
 * WhatsApp e pelo e-mail). O WhatsApp vai como texto na conversa mais recente do contato num canal ligado; sem ela, só
 * o e-mail. Não sai: no evento cancelado, para quem cancelou, para quem pediu para não receber mensagens automáticas, e
 * o lembrete perdido há mais de 30 minutos (servidor fora do ar). Cada um sai uma vez só por vez do evento.
 *
 * O responsável (regra 13) recebe o aviso 2 horas antes se o contato ainda não confirmou (só nos eventos marcados com
 * mais de 2 horas de antecedência) e quando nenhum canal serviu para o lembrete.
 *
 * Numa série, a resposta vale para a próxima vez: passada uma vez, quem tinha respondido volta para "sem resposta".
 */
import {
  type EventoDaAgenda,
  LEMBRETES_PADRAO_AO_CONTATO,
  type LembretesAoContato,
  MINUTOS_DO_AVISO_SEM_RESPOSTA,
} from "@mago-os/contratos";
import type pg from "pg";
import { comEmpresa } from "../empresa.ts";
import { avisarResponsavel, linkDoConvite, type OpcoesDoLink } from "./contatos-do-evento.ts";
import { quandoParaOContato } from "./email-do-evento.ts";
import { horariosDosContatos } from "./fuso-do-contato.ts";
import { ocorrenciasEntre } from "./ocorrencias.ts";
import { baseDo, eventoPorId } from "./servico.ts";

const MAXIMO_EM_MINUTOS = 7 * 24 * 60;
const ATRASO_TOLERADO = 30 * 60_000;

export interface OpcoesDosLembretesAoContato {
  poolApp: pg.Pool;
  link: OpcoesDoLink | null;
  /** Manda a mensagem do WhatsApp (a fila de envio das conversas), depois do commit. */
  enviar(empresaId: string, mensagemId: string): Promise<void>;
  log: { error(obj: unknown, msg?: string): void };
}

/** A verificação a cada minuto. Devolve quantos lembretes e avisos saíram. */
export async function cuidarDosLembretesAosContatos(
  o: OpcoesDosLembretesAoContato,
  agora = new Date(),
): Promise<number> {
  const r = await o.poolApp.query<{ empresa_id: string }>("select empresa_id from empresas_com_agenda()");
  let total = 0;
  for (const { empresa_id } of r.rows) {
    try {
      const feito = await comEmpresa(o.poolApp, empresa_id, (c) => lembretesDaEmpresa(c, o.link, agora));
      for (const m of feito.mensagens) await o.enviar(empresa_id, m);
      total += feito.n;
    } catch (erro) {
      o.log.error(
        { erro, empresaId: empresa_id },
        "Agenda: os lembretes aos contatos desta empresa falharam",
      );
    }
  }
  return total;
}

interface Conversa {
  id: string;
  canal_id: string;
}

async function conversaDoContato(c: pg.PoolClient, contatoId: string): Promise<Conversa | null> {
  const r = await c.query<Conversa>(
    `select cv.id, cn.id as canal_id from conversas_com_contatos cv
       join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
      where cv.empresa_id = empresa_ativa() and cv.contato_id = $1 and cn.provedor <> 'site' and cn.situacao = 'conectado'
      order by coalesce(cv.ultima_mensagem_em, cv.aberta_em) desc limit 1`,
    [contatoId],
  );
  return r.rows[0] ?? null;
}

async function temEmail(c: pg.PoolClient, contatoId: string): Promise<string | null> {
  const r = await c.query<{ valor: string }>(
    `select lower(trim(valor)) as valor from identificadores_de_contato
      where empresa_id = empresa_ativa() and contato_id = $1 and tipo = 'email'
      order by principal desc, ordem limit 1`,
    [contatoId],
  );
  return r.rows[0]?.valor ?? null;
}

export async function lembretesDaEmpresa(
  c: pg.PoolClient,
  link: OpcoesDoLink | null,
  agora: Date,
): Promise<{ n: number; mensagens: string[] }> {
  const feito = { n: 0, mensagens: [] as string[] };
  const livre = await c.query<{ ok: boolean }>(
    "select pg_try_advisory_xact_lock(hashtextextended('agenda-contatos:' || empresa_ativa()::text, 0)) as ok",
  );
  if (!livre.rows[0]?.ok) return feito;
  await c.query(
    "delete from lembretes_ao_contato where empresa_id = empresa_ativa() and enviado_em < now() - interval '30 days'",
  );
  const ate = new Date(agora.getTime() + (MAXIMO_EM_MINUTOS + 1) * 60_000);
  const ids = await c.query<{ id: string }>(
    `select distinct e.id from eventos e
       join contatos_de_evento x on x.evento_id = e.id and x.empresa_id = e.empresa_id
      where e.empresa_id = empresa_ativa() and e.situacao = 'marcado'
        and (e.regra is not null or (e.inicio_em > $1::timestamptz and e.inicio_em <= $2)) limit 2000`,
    [agora, ate],
  );
  if (ids.rows.length === 0) return feito;
  const padrao =
    (
      await c.query<{ l: LembretesAoContato | null }>(
        "select lembretes_ao_contato as l from agenda_da_empresa where empresa_id = empresa_ativa()",
      )
    ).rows[0]?.l ?? LEMBRETES_PADRAO_AO_CONTATO;
  const excecoes = new Set(
    (
      await c.query<{ chave: string }>(
        "select serie_id || ':' || ocorrencia_original as chave from eventos where empresa_id = empresa_ativa() and serie_id is not null",
      )
    ).rows.map((x) => x.chave),
  );
  const empresa =
    (await c.query<{ nome: string }>("select nome from empresas where id = empresa_ativa()")).rows[0]?.nome ??
    "a empresa";
  for (const { id } of ids.rows) {
    const e = (await eventoPorId(c, id)) as EventoDaAgenda;
    if (e.regra) await voltarRespostasDaVezPassada(c, e, agora);
    const contatos = new Map(
      (
        await c.query<{
          contato_id: string;
          resposta: string;
          convidado_em: Date;
          chave: string;
          sem: Date | null;
        }>(
          `select x.contato_id, x.resposta, x.convidado_em, x.chave, k.sem_mensagens_automaticas_em as sem
             from contatos_de_evento x join contatos k on k.id = x.contato_id and k.empresa_id = x.empresa_id
            where x.empresa_id = empresa_ativa() and x.evento_id = $1`,
          [e.id],
        )
      ).rows.map((x) => [x.contato_id, x]),
    );
    const lembretes = e.lembretesAoContato ?? padrao;
    const maior = Math.max(0, ...lembretes.minutos);
    for (const vez of ocorrenciasEntre(baseDo(e), agora, ate, 50)) {
      if (e.regra && excecoes.has(`${e.id}:${vez.dia}`)) continue;
      if (vez.inicioEm.getTime() <= agora.getTime()) continue;
      for (const x of contatos.values()) {
        if (x.resposta === "nao_vou") continue;
        // O aviso ao responsável: 2 horas antes, se o contato não confirmou (marcado com mais de 2 horas de antecedência).
        const horaDoAviso = vez.inicioEm.getTime() - MINUTOS_DO_AVISO_SEM_RESPOSTA * 60_000;
        if (
          x.resposta === "pendente" &&
          horaDoAviso <= agora.getTime() &&
          x.convidado_em.getTime() < horaDoAviso &&
          (await marcar(c, e.id, x.contato_id, vez.inicioEm, "sem_resposta", MINUTOS_DO_AVISO_SEM_RESPOSTA))
        ) {
          const nome = (await horariosDosContatos(c, [x.contato_id]))[0]?.nome ?? "O cliente";
          if (
            await avisarResponsavel(c, {
              eventoId: e.id,
              contatoId: x.contato_id,
              tipo: "cliente_sem_resposta_ao_evento",
              texto: `${nome} ainda não confirmou ${e.titulo}, que começa em 2 horas.`,
            })
          )
            feito.n++;
        }
        for (const m of lembretes.minutos) {
          const hora = vez.inicioEm.getTime() - m * 60_000;
          if (hora > agora.getTime()) continue;
          if (!(await marcar(c, e.id, x.contato_id, vez.inicioEm, "lembrete", m))) continue;
          if (agora.getTime() - hora > ATRASO_TOLERADO) {
            await anotar(c, e.id, x.contato_id, vez.inicioEm, m, {
              motivo: "Perdido (o sistema estava fora do ar).",
            });
            continue;
          }
          if (x.sem) {
            await anotar(c, e.id, x.contato_id, vez.inicioEm, m, {
              motivo: "O contato pediu para não receber mensagens automáticas.",
            });
            continue;
          }
          const [h] = await horariosDosContatos(c, [x.contato_id]);
          const primeiroNome = (h?.nome ?? "").trim().split(/\s+/)[0] ?? "";
          const quando = quandoParaOContato(
            { ...vez, diaInteiro: e.diaInteiro, inicioDia: vez.dia, fimDia: vez.dia },
            h?.fuso ?? e.fuso,
          );
          const conversa = lembretes.canais.includes("whatsapp")
            ? await conversaDoContato(c, x.contato_id)
            : null;
          const email = lembretes.canais.includes("email") ? await temEmail(c, x.contato_id) : null;
          if (conversa) {
            const texto = [
              `Olá, ${primeiroNome}! Lembrete da reunião com ${empresa}: ${e.titulo}, ${quando}.`,
              ...(e.local ? [`Onde: ${e.local}.`] : []),
              ...(e.link ? [`Link da reunião: ${e.link}`] : []),
              ...(link
                ? [
                    x.resposta === "vou"
                      ? `Se precisar remarcar ou cancelar: ${linkDoConvite(link, x.chave)}`
                      : `Para confirmar, remarcar ou cancelar: ${linkDoConvite(link, x.chave)}`,
                  ]
                : []),
            ].join("\n");
            const msg = await c.query<{ id: string }>(
              `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, entrega)
               values (empresa_ativa(), $1, $2, 'saiu', 'sistema', 'texto', $3, 'pendente') returning id`,
              [conversa.id, conversa.canal_id, texto],
            );
            await c.query(
              `update conversas_com_contatos set ultimo_a_responder = 'agente', ultima_mensagem_em = $2,
                      situacao = 'esperando_cliente'
                where id = $1 and empresa_id = empresa_ativa()`,
              [conversa.id, agora],
            );
            feito.mensagens.push(msg.rows[0]?.id as string);
          }
          if (email)
            await c.query(
              `insert into emails_aos_contatos (empresa_id, tipo, contato_id, para, lancamento_ids, evento_id, assunto, texto)
               values (empresa_ativa(), 'lembrete_de_evento', $1, $2, '{}', $3, $4, $5)`,
              [x.contato_id, email, e.id, `Lembrete: ${e.titulo}`.slice(0, 200), `Lembrete de ${quando}.`],
            );
          const motivo =
            conversa || email
              ? null
              : "Nenhum canal serviu: o contato não tem conversa num WhatsApp ligado nem e-mail.";
          await anotar(c, e.id, x.contato_id, vez.inicioEm, m, {
            whatsapp: !!conversa,
            email: !!email,
            motivo,
          });
          if (conversa || email) feito.n++;
          // Sem canal: o responsável fica sabendo uma vez (no primeiro lembrete da vez).
          else if (m === maior)
            await avisarResponsavel(c, {
              eventoId: e.id,
              contatoId: x.contato_id,
              tipo: "lembrete_ao_cliente_falhou",
              texto: `O lembrete de ${e.titulo} para ${h?.nome ?? "o cliente"} não saiu: o contato não tem conversa num WhatsApp ligado nem e-mail. Avise por outro meio.`,
            });
        }
      }
    }
  }
  return feito;
}

async function marcar(
  c: pg.PoolClient,
  eventoId: string,
  contatoId: string,
  inicio: Date,
  tipo: "lembrete" | "sem_resposta",
  minutos: number,
): Promise<boolean> {
  const r = await c.query(
    `insert into lembretes_ao_contato (empresa_id, evento_id, contato_id, inicio_da_ocorrencia, tipo, minutos)
     values (empresa_ativa(), $1, $2, $3, $4, $5) on conflict do nothing`,
    [eventoId, contatoId, inicio, tipo, minutos],
  );
  return (r.rowCount ?? 0) > 0;
}

async function anotar(
  c: pg.PoolClient,
  eventoId: string,
  contatoId: string,
  inicio: Date,
  minutos: number,
  d: { whatsapp?: boolean; email?: boolean; motivo: string | null },
): Promise<void> {
  await c.query(
    `update lembretes_ao_contato set whatsapp = $5, email = $6, motivo = $7
      where empresa_id = empresa_ativa() and evento_id = $1 and contato_id = $2 and inicio_da_ocorrencia = $3
        and tipo = 'lembrete' and minutos = $4`,
    [eventoId, contatoId, inicio, minutos, d.whatsapp ?? false, d.email ?? false, d.motivo],
  );
}

/** Numa série, quem respondeu antes do fim da última vez que passou volta para "sem resposta" (a próxima é outra). */
async function voltarRespostasDaVezPassada(c: pg.PoolClient, e: EventoDaAgenda, agora: Date): Promise<void> {
  const vezes = ocorrenciasEntre(baseDo(e), new Date(agora.getTime() - 60 * 86_400_000), agora, 500);
  const ultima = vezes.filter((v) => v.fimEm.getTime() <= agora.getTime()).at(-1);
  if (!ultima) return;
  await c.query(
    `update contatos_de_evento set resposta = 'pendente', respondeu_em = null, recado = null
      where empresa_id = empresa_ativa() and evento_id = $1 and resposta <> 'pendente' and respondeu_em < $2`,
    [e.id, ultima.fimEm],
  );
}
