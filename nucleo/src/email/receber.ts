/**
 * O e-mail lido da caixa entra em Conversas (M13-06, decisão 0157), dentro da transação da empresa:
 *
 * - Cada troca é uma conversa (pergunta B): a resposta se junta à troca pelo cabeçalho (In-Reply-To e References) e,
 *   sem ele, pelo assunto sem "Re:" com o mesmo contato nos últimos 30 dias.
 * - O remetente vira contato, sem duplicar (procura pelo e-mail). Quem está em cópia também vira contato, menos as
 *   pessoas da própria empresa e os endereços dos canais.
 * - Resolvida não reabre sozinha: na folga de 1 hora a resposta cai na conversa resolvida; depois, abre outra.
 * - O e-mail mandado pela própria caixa fora do Mago OS (pelo Gmail ou Outlook) entra como "saiu", na troca dele.
 */
import {
  type CabecalhoDoEmail,
  DIAS_PARA_JUNTAR_PELO_ASSUNTO,
  type EnderecoDeEmail,
  MINUTOS_DE_FOLGA_DEPOIS_DE_RESOLVER,
  type MotivoDoFiltro,
} from "@mago-os/contratos";
import type pg from "pg";
import { mensagemDoClienteNaConversa } from "../atendimento/conversas.ts";
import { avisarDaMensagemNova } from "../conversas/servico.ts";
import { negocioParaContatoNovo } from "../vendas/servico.ts";

/** Um anexo do e-mail, já aberto. */
export interface AnexoDoEmail {
  nome: string;
  tipo: string;
  dados: Buffer;
}

/** O e-mail aberto, sem depender da biblioteca que o abriu. */
export interface EmailLido {
  /** O Message-ID (ou um resumo do e-mail, quando ele não tem). No banco, é o id_no_provedor. */
  messageId: string;
  emResposta: string | null;
  referencias: string[];
  de: EnderecoDeEmail;
  para: EnderecoDeEmail[];
  cc: EnderecoDeEmail[];
  /** Os endereços do envelope (Delivered-To e X-Original-To): dizem a qual apelido o cliente escreveu. */
  entregueA: string[];
  assunto: string | null;
  /** O texto sem as citações das mensagens anteriores, até 20 mil letras. */
  texto: string | null;
  html: string | null;
  data: Date | null;
  anexos: AnexoDoEmail[];
  motivoDoFiltro: MotivoDoFiltro | null;
}

/** O assunto sem "Re:", "Fwd:", "Enc:", "Res:" e parecidos, em minúsculas, para juntar a troca. */
export function assuntoDaTroca(assunto: string | null): string {
  let a = (assunto ?? "").trim();
  for (let i = 0; i < 10; i++) {
    const sem = a.replace(/^(re|res|fw|fwd|enc|tr|aw|wg|rv|sv|antw)\s*(\[\d+\])?\s*:\s*/i, "");
    if (sem === a) break;
    a = sem;
  }
  return a.replace(/\s+/g, " ").toLowerCase().slice(0, 300);
}

export function cabecalhoDe(e: EmailLido): CabecalhoDoEmail {
  return {
    de: e.de,
    para: e.para.slice(0, 100),
    cc: e.cc.slice(0, 100),
    assunto: e.assunto?.slice(0, 300) ?? null,
  };
}

export interface CanalDaCaixa {
  id: string;
  identificador: string;
  principal: boolean;
  criadoPor: string;
}

/** Os canais de e-mail de uma caixa (os apelidos). */
export async function canaisDaCaixa(c: pg.PoolClient, conexaoId: string): Promise<CanalDaCaixa[]> {
  const r = await c.query<{
    id: string;
    identificador: string;
    principal_da_caixa: boolean;
    criado_por: string;
  }>(
    `select id, identificador, principal_da_caixa, criado_por from canais_de_contato
      where empresa_id = empresa_ativa() and conexao_id = $1 and provedor = 'email' and situacao <> 'pausado'
      order by principal_da_caixa desc, criado_em`,
    [conexaoId],
  );
  return r.rows.map((l) => ({
    id: l.id,
    identificador: l.identificador,
    principal: l.principal_da_caixa,
    criadoPor: l.criado_por,
  }));
}

/**
 * O canal do e-mail que chegou (pergunta D): o do endereço a que o cliente escreveu (Para, Cópia e o envelope). Sem
 * canal para o endereço, o principal da caixa. Sem nenhum canal, nulo (a caixa ainda não tem canal).
 */
export function canalDoEmail(canais: CanalDaCaixa[], e: EmailLido): CanalDaCaixa | null {
  const destinos = [...e.entregueA, ...e.para.map((p) => p.endereco), ...e.cc.map((p) => p.endereco)].map(
    (x) => x.toLowerCase(),
  );
  for (const d of destinos) {
    const canal = canais.find((k) => k.identificador === d);
    if (canal) return canal;
  }
  return canais.find((k) => k.principal) ?? canais[0] ?? null;
}

/** O contato pelo e-mail (o principal primeiro, depois o mais antigo); juntados não contam. */
export async function acharContatoPeloEmail(c: pg.PoolClient, email: string): Promise<string | null> {
  const r = await c.query<{ contato_id: string }>(
    `select i.contato_id from identificadores_de_contato i
       join contatos k on k.id = i.contato_id and k.empresa_id = i.empresa_id and k.situacao <> 'juntado'
      where i.empresa_id = empresa_ativa() and i.tipo = 'email' and lower(i.valor) = lower($1)
      group by i.contato_id, k.criado_em
      order by bool_or(i.principal) desc, k.criado_em, i.contato_id limit 1`,
    [email],
  );
  return r.rows[0]?.contato_id ?? null;
}

/** O contato "não identificado" de quem escreveu (como no WhatsApp, decisão 0051): o nome do e-mail e o endereço. */
export async function criarContatoDoEmail(
  c: pg.PoolClient,
  canal: CanalDaCaixa,
  quem: EnderecoDeEmail,
  negocio: boolean,
): Promise<string> {
  const nome = quem.nome?.replace(/\s+/g, " ").trim().slice(0, 200) || quem.endereco;
  const r = await c.query<{ id: string }>(
    `insert into contatos (empresa_id, tipo, nome, responsavel_id, criado_por, identificado, origem_canal_id)
     values (empresa_ativa(), 'pessoa', $1, null, $2, false, $3) returning id`,
    [nome, canal.criadoPor, canal.id],
  );
  const id = r.rows[0]?.id as string;
  await c.query(
    `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
     values (empresa_ativa(), $1, 'email', $2, true)`,
    [id, quem.endereco.toLowerCase().slice(0, 300)],
  );
  // M9-04: o canal com "criar negócio para contato novo" já põe o contato no funil (só quem escreveu, não a cópia).
  if (negocio) await negocioParaContatoNovo(c, canal.id, id);
  return id;
}

/** Os endereços que nunca viram contato: os dos canais da empresa e os das pessoas da empresa. */
export async function enderecosDaEmpresa(c: pg.PoolClient): Promise<Set<string>> {
  const r = await c.query<{ e: string }>(
    `select lower(identificador) as e from canais_de_contato
      where empresa_id = empresa_ativa() and provedor = 'email' and identificador is not null
     union
     select lower(p.email) from vinculos v join pessoas p on p.id = v.pessoa_id
      where v.empresa_id = empresa_ativa() and p.email is not null`,
  );
  return new Set(r.rows.map((l) => l.e));
}

/** A troca de uma resposta, pelo cabeçalho: uma conversa da mesma caixa que tem um dos e-mails citados. */
async function trocaPeloCabecalho(c: pg.PoolClient, conexaoId: string, e: EmailLido): Promise<string | null> {
  const ids = [e.emResposta, ...e.referencias].filter((x): x is string => !!x).slice(0, 100);
  if (ids.length === 0) return null;
  const r = await c.query<{ conversa_id: string }>(
    `select m.conversa_id from mensagens_com_contatos m
       join canais_de_contato cn on cn.id = m.canal_id and cn.empresa_id = m.empresa_id
      where m.empresa_id = empresa_ativa() and cn.conexao_id = $1 and m.id_no_provedor = any($2::text[])
      order by m.enviada_em desc limit 1`,
    [conexaoId, ids],
  );
  return r.rows[0]?.conversa_id ?? null;
}

/** Sem cabeçalho: a troca pelo assunto, com o mesmo contato no mesmo canal, nos últimos 30 dias. */
async function trocaPeloAssunto(
  c: pg.PoolClient,
  canalId: string,
  contatoId: string,
  assunto: string,
): Promise<string | null> {
  if (!assunto) return null;
  const r = await c.query<{ id: string }>(
    `select id from conversas_com_contatos
      where empresa_id = empresa_ativa() and canal_id = $1 and contato_id = $2 and por_email
        and lower(regexp_replace(coalesce(assunto, ''), '\\s+', ' ', 'g')) = $3
        and coalesce(ultima_mensagem_em, aberta_em) > now() - make_interval(days => $4)
      order by (situacao <> 'resolvida') desc, aberta_em desc limit 1`,
    [canalId, contatoId, assunto, DIAS_PARA_JUNTAR_PELO_ASSUNTO],
  );
  return r.rows[0]?.id ?? null;
}

interface Troca {
  id: string;
  contato_id: string;
  situacao: string;
  na_folga: boolean;
}

async function lerTroca(c: pg.PoolClient, id: string): Promise<Troca | null> {
  const r = await c.query<Troca>(
    `select id, contato_id, situacao,
            (situacao = 'resolvida' and resolvida_em >= now() - make_interval(mins => $2)) as na_folga
       from conversas_com_contatos where id = $1 and empresa_id = empresa_ativa()`,
    [id, MINUTOS_DE_FOLGA_DEPOIS_DE_RESOLVER],
  );
  return r.rows[0] ?? null;
}

export interface EmailRecebido {
  conversaId: string;
  contatoId: string;
  /** Nula quando o e-mail já tinha entrado. */
  mensagemId: string | null;
  conversaNova: boolean;
  naFolga: boolean;
}

/** Grava o e-mail que chegou de um cliente na troca certa, como mensagem "chegou". Avisa a equipe. */
export async function receberEmail(
  c: pg.PoolClient,
  conexaoId: string,
  canal: CanalDaCaixa,
  e: EmailLido,
): Promise<EmailRecebido> {
  const de = e.de.endereco.toLowerCase();
  // Duas leituras ao mesmo tempo não criam dois contatos nem duas conversas do mesmo remetente.
  await c.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`email:${canal.id}:${de}`]);
  const ja = await c.query<{ conversa_id: string; contato_id: string }>(
    `select m.conversa_id, cv.contato_id from mensagens_com_contatos m
       join conversas_com_contatos cv on cv.id = m.conversa_id and cv.empresa_id = m.empresa_id
      where m.empresa_id = empresa_ativa() and m.canal_id = $1 and m.id_no_provedor = $2`,
    [canal.id, e.messageId],
  );
  if (ja.rows[0])
    return {
      conversaId: ja.rows[0].conversa_id,
      contatoId: ja.rows[0].contato_id,
      mensagemId: null,
      conversaNova: false,
      naFolga: false,
    };

  const assunto = assuntoDaTroca(e.assunto);
  let contatoNovo = false;
  let contatoId = await acharContatoPeloEmail(c, de);
  let troca: Troca | null = null;
  const peloCabecalho = await trocaPeloCabecalho(c, conexaoId, e);
  if (peloCabecalho) troca = await lerTroca(c, peloCabecalho);
  if (!troca && contatoId) {
    const peloAssunto = await trocaPeloAssunto(c, canal.id, contatoId, assunto);
    if (peloAssunto) troca = await lerTroca(c, peloAssunto);
  }
  // Resolvida e fora da folga: a resposta abre outra conversa (a resolvida não reabre sozinha).
  if (troca && troca.situacao === "resolvida" && !troca.na_folga) troca = null;

  let conversaId: string;
  let conversaNova = false;
  const naFolga = troca?.situacao === "resolvida";
  if (troca) {
    conversaId = troca.id;
    // Na troca, quem responde pode ser outro participante (a cópia): a conversa segue com o contato dela.
    contatoId = contatoId ?? troca.contato_id;
  } else {
    if (!contatoId) {
      contatoId = await criarContatoDoEmail(c, canal, e.de, true);
      contatoNovo = true;
    }
    const nova = await c.query<{ id: string }>(
      // A troca nova num canal com agente (e fora de "só pessoas") nasce com o agente (M8-05).
      `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, com_agente, por_email, assunto)
       select empresa_ativa(), $1, $2, $3, (agente_geral_do_canal(cn.id) is not null and cn.modo <> 'so_pessoas'), true, $4
         from canais_de_contato cn where cn.id = $1 and cn.empresa_id = empresa_ativa()
       returning id`,
      [canal.id, contatoId, de.slice(0, 320), e.assunto?.replace(/\s+/g, " ").trim().slice(0, 300) || null],
    );
    conversaId = nova.rows[0]?.id as string;
    conversaNova = true;
  }

  const enviadaEm = (
    e.data && !Number.isNaN(e.data.getTime()) && e.data <= new Date() ? e.data : new Date()
  ).toISOString();
  const gravada = await c.query<{ id: string }>(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto,
                                         id_no_provedor, enviada_em, email, html)
     values (empresa_ativa(), $1, $2, 'chegou', 'contato', 'texto', $3, $4, $5, $6, $7)
     on conflict (canal_id, id_no_provedor) where id_no_provedor is not null do nothing
     returning id`,
    [
      conversaId,
      canal.id,
      e.texto?.trim() || (e.anexos.length > 0 ? null : "(e-mail sem texto)"),
      e.messageId,
      enviadaEm,
      JSON.stringify(cabecalhoDe(e)),
      e.html,
    ],
  );
  const mensagemId = gravada.rows[0]?.id ?? null;
  if (mensagemId) {
    await c.query(
      `update conversas_com_contatos set
          ultimo_a_responder = case when ultima_mensagem_em is null or ultima_mensagem_em <= $2
                                    then 'contato' else ultimo_a_responder end,
          ultima_mensagem_em = greatest(coalesce(ultima_mensagem_em, $2), $2),
          situacao = case when situacao = 'resolvida' then situacao else 'esperando_equipe' end
        where id = $1 and empresa_id = empresa_ativa()`,
      [conversaId, enviadaEm],
    );
    await mensagemDoClienteNaConversa(c, conversaId, { mensagemId, tipo: "texto", texto: e.texto });
    await avisarDaMensagemNova(c, conversaId, conversaNova, naFolga);
    // Quem está em cópia vira contato (sem duplicar), menos a empresa e quem escreveu.
    const daEmpresa = await enderecosDaEmpresa(c);
    const copias = [...e.para, ...e.cc].filter(
      (p, i, todos) =>
        p.endereco.toLowerCase() !== de &&
        !daEmpresa.has(p.endereco.toLowerCase()) &&
        todos.findIndex((x) => x.endereco.toLowerCase() === p.endereco.toLowerCase()) === i,
    );
    for (const p of copias.slice(0, 20))
      if (!(await acharContatoPeloEmail(c, p.endereco))) await criarContatoDoEmail(c, canal, p, false);
  }
  return { conversaId, contatoId, mensagemId, conversaNova: conversaNova || contatoNovo, naFolga };
}

/** Um anexo do e-mail vira uma mensagem logo depois do texto (cada mensagem leva um arquivo). */
export async function mensagemDoAnexo(
  c: pg.PoolClient,
  conversaId: string,
  canalId: string,
  messageId: string,
  n: number,
  anexo: AnexoDoEmail,
  direcao: "chegou" | "saiu",
  enviadaEm: string,
): Promise<string | null> {
  const tipo = /^image\/(jpeg|png|gif|webp)$/.test(anexo.tipo) ? "foto" : "documento";
  const r = await c.query<{ id: string }>(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, id_no_provedor,
                                         enviada_em, pelo_celular, entrega)
     values (empresa_ativa(), $1, $2, $3, case when $3 = 'chegou' then 'contato' else 'pessoa' end, $4, $5,
             $6::timestamptz + make_interval(secs => $7 / 1000.0), $3 = 'saiu', case when $3 = 'saiu' then 'enviada' end)
     on conflict (canal_id, id_no_provedor) where id_no_provedor is not null do nothing
     returning id`,
    [conversaId, canalId, direcao, tipo, `${messageId.slice(0, 180)}#anexo-${n}`, enviadaEm, n + 1],
  );
  return r.rows[0]?.id ?? null;
}

/**
 * O e-mail que a própria caixa mandou fora do Mago OS (achado nos Enviados): entra como "saiu", "pelo celular", na
 * troca a que responde. Sem troca conhecida, fica de fora (o Mago OS não abre conversa com o que a pessoa escreveu
 * direto no Gmail). Devolve a conversa, ou nulo.
 */
export async function receberEnviadoPorFora(
  c: pg.PoolClient,
  conexaoId: string,
  e: EmailLido,
): Promise<{ conversaId: string; canalId: string; mensagemId: string; enviadaEm: string } | null> {
  const ja = await c.query(
    `select 1 from mensagens_com_contatos m join canais_de_contato cn on cn.id = m.canal_id and cn.empresa_id = m.empresa_id
      where m.empresa_id = empresa_ativa() and cn.conexao_id = $1 and m.id_no_provedor = $2`,
    [conexaoId, e.messageId],
  );
  if ((ja.rowCount ?? 0) > 0) return null;
  const trocaId = await trocaPeloCabecalho(c, conexaoId, e);
  if (!trocaId) return null;
  const troca = await c.query<{ canal_id: string }>(
    "select canal_id from conversas_com_contatos where id = $1 and empresa_id = empresa_ativa()",
    [trocaId],
  );
  const canalId = troca.rows[0]?.canal_id;
  if (!canalId) return null;
  const enviadaEm = (e.data && !Number.isNaN(e.data.getTime()) ? e.data : new Date()).toISOString();
  const r = await c.query<{ id: string }>(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto,
                                         id_no_provedor, enviada_em, pelo_celular, entrega, enviada_ao_provedor_em, email, html)
     values (empresa_ativa(), $1, $2, 'saiu', 'pessoa', 'texto', $3, $4, $5, true, 'enviada', $5, $6, $7)
     on conflict (canal_id, id_no_provedor) where id_no_provedor is not null do nothing
     returning id`,
    [
      trocaId,
      canalId,
      e.texto?.trim() || "(e-mail sem texto)",
      e.messageId,
      enviadaEm,
      JSON.stringify(cabecalhoDe(e)),
      e.html,
    ],
  );
  const mensagemId = r.rows[0]?.id;
  if (!mensagemId) return null;
  await c.query(
    `update conversas_com_contatos set
        ultimo_a_responder = case when ultima_mensagem_em is null or ultima_mensagem_em <= $2
                                  then 'pessoa' else ultimo_a_responder end,
        ultima_mensagem_em = greatest(coalesce(ultima_mensagem_em, $2), $2),
        situacao = case when situacao = 'resolvida' then situacao else 'esperando_cliente' end
      where id = $1 and empresa_id = empresa_ativa()`,
    [trocaId, enviadaEm],
  );
  return { conversaId: trocaId, canalId, mensagemId, enviadaEm };
}
