/**
 * O cliente no evento (M13-04, decisão 0155): os contatos de cada evento, o convite por e-mail com o arquivo de
 * agenda, o link da página de resposta e os avisos ao responsável.
 *
 * O link: cada contato de cada evento tem uma chave aleatória (guardada) e o link leva a chave e a assinatura dela com o
 * segredo do servidor (não guardada). Quem tem só o banco não monta um link; o link abre só aquele convite, deixa de
 * valer quando o contato sai do evento e vence 24 horas depois do fim da reunião.
 *
 * O convite vai pela fila dos e-mails ao contato (financeiro/emails.ts), que monta o e-mail e o arquivo na hora de
 * mandar, com o evento como está: se ele foi cancelado ou o contato saiu, o mesmo e-mail vira o cancelamento.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  type ContatoNoEvento,
  FORMATO_DO_CODIGO_DO_CONVITE,
  HORAS_DO_LINK_DEPOIS_DO_FIM,
  type RespostaDoContato,
  type SituacaoDoConviteAoContato,
} from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";

// --- O link ------------------------------------------------------------------------------------------------------

const assinatura = (segredo: string, chave: string) =>
  createHmac("sha256", segredo).update(`convite-ao-contato:${chave}`).digest("base64url");

/** O código do link de uma chave (uuid): a chave sem os hífens, um ponto e a assinatura. */
export function codigoDoConvite(segredo: string, chave: string): string {
  const semHifens = chave.replace(/-/g, "").toLowerCase();
  return `${semHifens}.${assinatura(segredo, semHifens)}`;
}

/** A chave (uuid) do código, se a assinatura confere; nula se não. */
export function chaveDoCodigo(segredo: string, codigo: string): string | null {
  if (!FORMATO_DO_CODIGO_DO_CONVITE.test(codigo)) return null;
  const [chave, assinado] = codigo.split(".") as [string, string];
  const esperado = Buffer.from(assinatura(segredo, chave));
  const recebido = Buffer.from(assinado);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) return null;
  return `${chave.slice(0, 8)}-${chave.slice(8, 12)}-${chave.slice(12, 16)}-${chave.slice(16, 20)}-${chave.slice(20)}`;
}

export interface OpcoesDoLink {
  urlPublica: string;
  segredo: string;
}

export const linkDoConvite = (o: OpcoesDoLink, chave: string, resposta?: "vou" | "nao_vou" | "remarcar") =>
  `${o.urlPublica}/convite/${codigoDoConvite(o.segredo, chave)}${resposta ? `?r=${resposta}` : ""}`;

/** A empresa, o evento e o contato do código (nulo se o código não confere ou o contato saiu do evento). */
export async function conviteDoCodigo(
  poolApp: pg.Pool,
  segredo: string,
  codigo: string,
): Promise<{ empresaId: string; eventoId: string; contatoId: string } | null> {
  const chave = chaveDoCodigo(segredo, codigo);
  if (!chave) return null;
  const r = await poolApp.query<{ empresa_id: string; evento_id: string; contato_id: string }>(
    "select empresa_id, evento_id, contato_id from convite_do_link($1)",
    [chave],
  );
  const l = r.rows[0];
  return l ? { empresaId: l.empresa_id, eventoId: l.evento_id, contatoId: l.contato_id } : null;
}

// --- Ler ---------------------------------------------------------------------------------------------------------

/** Os contatos de cada evento, com o nome, a resposta e como saiu o último convite. */
export async function contatosDosEventos(
  c: pg.PoolClient,
  ids: string[],
): Promise<Map<string, ContatoNoEvento[]>> {
  const mapa = new Map<string, ContatoNoEvento[]>();
  if (ids.length === 0) return mapa;
  const r = await c.query<{
    evento_id: string;
    contato_id: string;
    nome: string;
    resposta: RespostaDoContato;
    respondeu_em: Date | null;
    recado: string | null;
    convite: string | null;
  }>(
    `select x.evento_id, x.contato_id, k.nome, x.resposta, x.respondeu_em, x.recado,
            (select e.situacao from emails_aos_contatos e
              where e.empresa_id = x.empresa_id and e.evento_id = x.evento_id and e.contato_id = x.contato_id
                and e.tipo = 'convite_de_evento'
              order by e.criado_em desc, e.id desc limit 1) as convite
       from contatos_de_evento x join contatos k on k.id = x.contato_id and k.empresa_id = x.empresa_id
      where x.empresa_id = empresa_ativa() and x.evento_id = any($1::uuid[])
      order by x.convidado_em, k.nome`,
    [ids],
  );
  const situacao: Record<string, SituacaoDoConviteAoContato> = {
    pendente: "na_fila",
    enviado: "enviado",
    sem_email: "sem_email",
    falhou: "falhou",
  };
  for (const l of r.rows) {
    const lista = mapa.get(l.evento_id) ?? [];
    lista.push({
      contatoId: l.contato_id,
      nome: l.nome,
      resposta: l.resposta,
      respondeuEm: l.respondeu_em?.toISOString() ?? null,
      recado: l.recado,
      convite: l.convite ? (situacao[l.convite] ?? null) : null,
    });
    mapa.set(l.evento_id, lista);
  }
  return mapa;
}

/** Os contatos ativos da empresa entre os pedidos (para conferir antes de gravar). */
export async function contatosQueExistem(c: pg.PoolClient, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const r = await c.query<{ n: number }>(
    `select count(*)::int as n from contatos where empresa_id = empresa_ativa() and id = any($1::uuid[])
        and situacao = 'ativo'`,
    [ids],
  );
  return r.rows[0]?.n ?? 0;
}

// --- Gravar e convidar -------------------------------------------------------------------------------------------

/** Põe na fila o convite (ou o cancelamento, que o e-mail decide ao ser montado) ao contato. */
export async function enfileirarConvite(
  c: pg.PoolClient,
  d: { eventoId: string; contatoId: string; titulo: string },
): Promise<void> {
  const para = await emailPrincipal(c, d.contatoId);
  await c.query(
    `insert into emails_aos_contatos (empresa_id, tipo, contato_id, para, lancamento_ids, evento_id, assunto, texto,
                                      situacao, motivo)
     values (empresa_ativa(), 'convite_de_evento', $1, $2, '{}', $3, $4, $5, $6, $7)`,
    [
      d.contatoId,
      para,
      d.eventoId,
      `Convite: ${d.titulo}`.slice(0, 200),
      "O convite é montado na hora de sair, com o evento como estiver.",
      para ? "pendente" : "sem_email",
      para ? null : "O contato não tem e-mail cadastrado.",
    ],
  );
}

async function emailPrincipal(c: pg.PoolClient, contatoId: string): Promise<string | null> {
  const r = await c.query<{ valor: string }>(
    `select lower(trim(i.valor)) as valor from identificadores_de_contato i
      where i.empresa_id = empresa_ativa() and i.contato_id = $1 and i.tipo = 'email'
      order by i.principal desc, i.ordem limit 1`,
    [contatoId],
  );
  const v = r.rows[0]?.valor;
  return v && v.length >= 3 && v.length <= 254 ? v : null;
}

export interface MudancaDosContatos {
  /** Os contatos que o evento deve ter agora. */
  contatos: string[];
  /** As respostas antigas, para quem continua (sem elas, todo mundo começa sem resposta). */
  respostas?: Map<string, { resposta: RespostaDoContato; respondeuEm: string | null; recado: string | null }>;
  /** O horário mudou: as respostas voltam para "sem resposta" e todo mundo recebe o convite de novo. */
  mudouOHorario: boolean;
  /** O título, o local, o link ou a descrição mudaram: quem continua recebe o convite atualizado. */
  mudouOResto: boolean;
}

/**
 * Grava os contatos do evento: quem entrou recebe o convite, quem saiu recebe o cancelamento, e quem continua recebe o
 * convite atualizado se algo mudou. Devolve os ids de quem entrou.
 */
export async function gravarContatos(
  c: pg.PoolClient,
  evento: { id: string; titulo: string },
  m: MudancaDosContatos,
): Promise<string[]> {
  const antes = await c.query<{ contato_id: string }>(
    "select contato_id from contatos_de_evento where empresa_id = empresa_ativa() and evento_id = $1",
    [evento.id],
  );
  const tinha = new Set(antes.rows.map((x) => x.contato_id));
  const quer = new Set(m.contatos);
  const sairam = [...tinha].filter((x) => !quer.has(x));
  const entraram = m.contatos.filter((x) => !tinha.has(x));
  const ficaram = m.contatos.filter((x) => tinha.has(x));
  if (sairam.length > 0)
    await c.query(
      "delete from contatos_de_evento where empresa_id = empresa_ativa() and evento_id = $1 and contato_id = any($2::uuid[])",
      [evento.id, sairam],
    );
  for (const contatoId of entraram) {
    const antiga = m.mudouOHorario ? undefined : m.respostas?.get(contatoId);
    await c.query(
      `insert into contatos_de_evento (empresa_id, evento_id, contato_id, resposta, respondeu_em, recado)
       values (empresa_ativa(), $1, $2, $3, $4, $5)`,
      [
        evento.id,
        contatoId,
        antiga?.resposta ?? "pendente",
        antiga && antiga.resposta !== "pendente" ? (antiga.respondeuEm ?? new Date().toISOString()) : null,
        antiga?.recado ?? null,
      ],
    );
  }
  if (m.mudouOHorario && ficaram.length > 0)
    await c.query(
      `update contatos_de_evento set resposta = 'pendente', respondeu_em = null, recado = null
        where empresa_id = empresa_ativa() and evento_id = $1 and contato_id = any($2::uuid[])`,
      [evento.id, ficaram],
    );
  const aConvidar = [...entraram, ...sairam, ...(m.mudouOHorario || m.mudouOResto ? ficaram : [])];
  for (const contatoId of aConvidar)
    await enfileirarConvite(c, { eventoId: evento.id, contatoId, titulo: evento.titulo });
  return entraram;
}

/** Os contatos (e as respostas) de um evento, para copiar numa vez mudada ou numa série nova. */
export async function respostasDosContatos(
  c: pg.PoolClient,
  eventoId: string,
): Promise<Map<string, { resposta: RespostaDoContato; respondeuEm: string | null; recado: string | null }>> {
  const r = await c.query<{
    contato_id: string;
    resposta: RespostaDoContato;
    respondeu_em: Date | null;
    recado: string | null;
  }>(
    `select contato_id, resposta, respondeu_em, recado from contatos_de_evento
      where empresa_id = empresa_ativa() and evento_id = $1`,
    [eventoId],
  );
  return new Map(
    r.rows.map((l) => [
      l.contato_id,
      { resposta: l.resposta, respondeuEm: l.respondeu_em?.toISOString() ?? null, recado: l.recado },
    ]),
  );
}

// --- O responsável -----------------------------------------------------------------------------------------------

/**
 * Quem cuida do evento com o cliente (regra 13): quem marcou, se ativo; senão, quem cuida do contato; senão, o
 * administrador mais antigo. Nulo só se a empresa não tem ninguém ativo.
 */
export async function responsavelDoEvento(
  c: pg.PoolClient,
  eventoId: string,
  contatoId: string | null,
): Promise<string | null> {
  const r = await c.query<{ pessoa: string | null }>(
    `select coalesce(
       (select v.pessoa_id from eventos e join vinculos v on v.empresa_id = e.empresa_id and v.pessoa_id = e.criado_por
         where e.empresa_id = empresa_ativa() and e.id = $1 and v.situacao = 'ativo'),
       (select v.pessoa_id from contatos k join vinculos v on v.empresa_id = k.empresa_id and v.pessoa_id = k.responsavel_id
         where k.empresa_id = empresa_ativa() and k.id = $2 and v.situacao = 'ativo'),
       (select v.pessoa_id from vinculos v where v.empresa_id = empresa_ativa() and v.situacao = 'ativo'
           and v.perfil = 'administrador' order by v.entrou_em limit 1)) as pessoa`,
    [eventoId, contatoId],
  );
  return r.rows[0]?.pessoa ?? null;
}

/** Avisa o responsável do evento (sempre na tela; o push e o Telegram seguem a pessoa). */
export async function avisarResponsavel(
  c: pg.PoolClient,
  d: {
    eventoId: string;
    contatoId: string | null;
    tipo: "cliente_respondeu_ao_evento" | "cliente_sem_resposta_ao_evento" | "lembrete_ao_cliente_falhou";
    texto: string;
  },
): Promise<string | null> {
  const pessoaId = await responsavelDoEvento(c, d.eventoId, d.contatoId);
  if (pessoaId)
    await criarAviso(c, { pessoaId, tipo: d.tipo, texto: d.texto, link: `/agenda/${d.eventoId}` });
  return pessoaId;
}

// --- O fim do link -----------------------------------------------------------------------------------------------

/** O link venceu: 24 horas depois do fim da reunião (na série, do fim da última vez). */
export function linkVenceu(fimEm: Date, agora: Date, ultimaVez: Date | null = null): boolean {
  const fim = ultimaVez ?? fimEm;
  return agora.getTime() > fim.getTime() + HORAS_DO_LINK_DEPOIS_DO_FIM * 3_600_000;
}
