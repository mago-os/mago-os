/**
 * A pesquisa de satisfação (M11-11, decisão 0114). Contrato em contratos/src/atendimento/satisfacao.ts.
 *
 * A rotina do sistema (a cada minuto) cria a pesquisa do que terminou depois da espera da empresa (o chamado
 * resolvido, a entrega aprovada e a conversa encerrada pelo agente, cada um com a sua chave) e manda as que já podem
 * sair: fora do silêncio das mensagens automáticas (o de vendas), nunca para quem pediu para sair e no máximo uma por
 * contato a cada N dias. Sai pela conversa do cliente, senão por e-mail, senão só no portal. O cliente responde pelo
 * link (`/s/<código>`) ou no portal. A nota baixa avisa quem atendeu (regra 13).
 */
import { createHash, createHmac } from "node:crypto";
import {
  type CanalDaPesquisa,
  DIAS_PARA_RESPONDER_A_PESQUISA,
  type FiltroDaSatisfacao,
  NOTA_BAIXA_ATE,
  type OrigemDaPesquisa,
  type PesquisaDeSatisfacao,
  type PesquisaNoPortal,
  type PesquisaPublica,
  type SatisfacaoDoPeriodo,
  type SituacaoDaPesquisa,
} from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import { comEmpresa } from "../empresa.ts";
import { emailDoContato } from "../financeiro/emails.ts";
import { fusoDaEmpresa } from "../tarefas/planejamento.ts";
import { buscarRegras, fimDoSilencio } from "../vendas/cadencias.ts";
import { pessoaQueCuidaDoAtendimento, type QuemOlhaChamados, RecusaDoAtendimento } from "./servico.ts";

const DIA_MS = 24 * 60 * 60 * 1000;

export const codigoDaPesquisa = (segredo: string, pesquisaId: string) =>
  createHmac("sha256", segredo).update(`pesquisa:${pesquisaId}`).digest("base64url");
export const resumoDoCodigoDaPesquisa = (codigo: string) => createHash("sha256").update(codigo).digest("hex");

/** O link público (o endereço do Mago OS e o segredo do servidor); sem eles, a pesquisa só sai pelo portal. */
export interface LinkDaPesquisa {
  urlPublica: string;
  segredo: string;
}

// ---------------------------------------------------------------------------------------------------------------
// Ler

interface LinhaDaPesquisa {
  id: string;
  origem: OrigemDaPesquisa;
  chamado_id: string | null;
  entrega_id: string | null;
  conversa_id: string | null;
  tarefa_id: string | null;
  contato_id: string;
  contato_nome: string;
  pessoa_id: string | null;
  pessoa_nome: string | null;
  agente_id: string | null;
  agente_nome: string | null;
  situacao: SituacaoDaPesquisa;
  motivo: string | null;
  canal: CanalDaPesquisa | null;
  enviada_em: Date | null;
  respondida_em: Date | null;
  nota: number | null;
  comentario: string | null;
  para_melhoria: boolean;
  chamado_numero: number | null;
  chamado_titulo: string | null;
  tarefa_titulo: string | null;
  provedor: string | null;
}

const SELECT_DA_PESQUISA = `
  select p.id, p.origem, p.chamado_id, p.entrega_id, p.conversa_id, e.tarefa_id, p.contato_id, k.nome as contato_nome,
         p.pessoa_id, pe.nome as pessoa_nome, p.agente_id, a.nome as agente_nome, p.situacao, p.motivo, p.canal,
         p.enviada_em, p.respondida_em, p.nota, p.comentario, p.para_melhoria,
         ch.numero as chamado_numero, ch.titulo as chamado_titulo, t.titulo as tarefa_titulo, cn.provedor
    from pesquisas_de_satisfacao p
    join contatos k on k.id = p.contato_id and k.empresa_id = p.empresa_id
    left join pessoas pe on pe.id = p.pessoa_id
    left join agentes a on a.id = p.agente_id and a.empresa_id = p.empresa_id
    left join chamados ch on ch.id = p.chamado_id and ch.empresa_id = p.empresa_id
    left join entregas_para_aprovar e on e.id = p.entrega_id and e.empresa_id = p.empresa_id
    left join tarefas t on t.id = e.tarefa_id and t.empresa_id = e.empresa_id
    left join conversas_com_contatos cv on cv.id = p.conversa_id and cv.empresa_id = p.empresa_id
    left join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id`;

/** Do que se trata, numa frase (vai ao cliente e aparece na equipe). */
function sobre(
  l: Pick<LinhaDaPesquisa, "origem" | "chamado_numero" | "chamado_titulo" | "tarefa_titulo" | "provedor">,
) {
  if (l.origem === "chamado") return `o chamado Nº ${l.chamado_numero}: ${l.chamado_titulo}`;
  if (l.origem === "entrega") return `a entrega "${l.tarefa_titulo ?? "da tarefa"}"`;
  return l.provedor === "site" ? "o atendimento pelo chat do site" : "o atendimento pelo WhatsApp";
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

function paraPesquisa(l: LinhaDaPesquisa): PesquisaDeSatisfacao {
  return {
    id: l.id,
    origem: l.origem,
    sobre: sobre(l),
    chamadoId: l.chamado_id,
    tarefaId: l.tarefa_id,
    conversaId: l.conversa_id,
    contato: { id: l.contato_id, nome: l.contato_nome },
    pessoa: l.pessoa_id && l.pessoa_nome ? { id: l.pessoa_id, nome: l.pessoa_nome } : null,
    agente: l.agente_id && l.agente_nome ? { id: l.agente_id, nome: l.agente_nome } : null,
    situacao: l.situacao,
    motivo: l.motivo,
    canal: l.canal,
    enviadaEm: iso(l.enviada_em),
    respondidaEm: iso(l.respondida_em),
    nota: l.nota,
    comentario: l.comentario,
    paraMelhoria: l.para_melhoria,
  };
}

async function lerPesquisa(c: pg.PoolClient, id: string): Promise<LinhaDaPesquisa | null> {
  const r = await c.query<LinhaDaPesquisa>(
    `${SELECT_DA_PESQUISA} where p.empresa_id = empresa_ativa() and p.id = $1`,
    [id],
  );
  return r.rows[0] ?? null;
}

/** A pesquisa do chamado, para a ficha (M11-03). */
export async function pesquisaDoChamado(
  c: pg.PoolClient,
  chamadoId: string,
): Promise<PesquisaDeSatisfacao | null> {
  const r = await c.query<LinhaDaPesquisa>(
    `${SELECT_DA_PESQUISA} where p.empresa_id = empresa_ativa() and p.origem = 'chamado' and p.chamado_id = $1`,
    [chamadoId],
  );
  return r.rows[0] ? paraPesquisa(r.rows[0]) : null;
}

/**
 * As pesquisas do período, com a média e as notas baixas. Com alcance "meus", só as que a pessoa atendeu (ela é quem
 * atendeu, ou responde pelo agente que atendeu).
 */
export async function listarSatisfacao(
  c: pg.PoolClient,
  olham: QuemOlhaChamados[],
  f: FiltroDaSatisfacao,
  agora = new Date(),
): Promise<SatisfacaoDoPeriodo> {
  const valores: unknown[] = [];
  const v = (x: unknown) => {
    valores.push(x);
    return `$${valores.length}`;
  };
  const onde = [
    "p.empresa_id = empresa_ativa()",
    `p.criada_em >= ${v(new Date(agora.getTime() - (f.dias ?? 30) * DIA_MS))}`,
  ];
  for (const q of olham) {
    if (q.alcance === "nada") onde.push("false");
    else if (q.alcance !== "tudo" && q.alcance !== "equipe")
      onde.push(`(p.pessoa_id = ${v(q.pessoaId)} or a.responsavel_id = ${v(q.pessoaId)})`);
  }
  if (f.origem) onde.push(`p.origem = ${v(f.origem)}`);
  if (f.situacao) onde.push(`p.situacao = ${v(f.situacao)}`);
  if (f.notaAte) onde.push(`p.nota <= ${v(f.notaAte)}`);
  if (f.agenteId) onde.push(`p.agente_id = ${v(f.agenteId)}`);
  if (f.pessoaId) onde.push(`p.pessoa_id = ${v(f.pessoaId)}`);
  if (f.paraMelhoria !== undefined) onde.push(`p.para_melhoria = ${v(f.paraMelhoria)}`);
  const r = await c.query<LinhaDaPesquisa>(
    `${SELECT_DA_PESQUISA} where ${onde.join(" and ")} order by coalesce(p.respondida_em, p.enviada_em, p.criada_em) desc, p.id desc
     limit 500`,
    valores,
  );
  const pesquisas = r.rows.map(paraPesquisa);
  const notas = pesquisas.flatMap((p) => (p.nota === null ? [] : [p.nota]));
  return {
    pesquisas,
    enviadas: pesquisas.filter((p) => p.enviadaEm !== null).length,
    respondidas: notas.length,
    media: notas.length ? Math.round((notas.reduce((s, n) => s + n, 0) / notas.length) * 10) / 10 : null,
    notasBaixas: notas.filter((n) => n <= NOTA_BAIXA_ATE).length,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Criar e mandar (a rotina)

/** A pesquisa nasce agendada para agora (a espera já passou), com quem atendeu. Nada se o alvo sumiu. */
async function criarPesquisa(c: pg.PoolClient, origem: OrigemDaPesquisa, alvoId: string, agora: Date) {
  const sql =
    origem === "chamado"
      ? `select 'chamado' as origem, ch.id as chamado_id, null::uuid as entrega_id, null::uuid as conversa_id,
                ch.contato_id, ch.responsavel_pessoa_id as pessoa_id, ch.agente_id
           from chamados ch where ch.empresa_id = empresa_ativa() and ch.id = $1`
      : origem === "entrega"
        ? `select 'entrega' as origem, null::uuid as chamado_id, e.id as entrega_id, null::uuid as conversa_id,
                  e.decidida_por_contato_id as contato_id,
                  coalesce((select v.pessoa_id from vinculos v where v.empresa_id = t.empresa_id
                               and v.pessoa_id = t.responsavel_pessoa_id and v.situacao = 'ativo'),
                           e.pedida_por_pessoa_id) as pessoa_id,
                  t.responsavel_agente_id as agente_id
             from entregas_para_aprovar e join tarefas t on t.id = e.tarefa_id and t.empresa_id = e.empresa_id
            where e.empresa_id = empresa_ativa() and e.id = $1 and e.decidida_por_contato_id is not null`
        : `select 'conversa' as origem, null::uuid as chamado_id, null::uuid as entrega_id, cv.id as conversa_id,
                  cv.contato_id, a.responsavel_id as pessoa_id, a.id as agente_id
             from conversas_com_contatos cv
             left join lateral (
               select m.autor_agente_id from mensagens_com_contatos m
                where m.empresa_id = cv.empresa_id and m.conversa_id = cv.id and m.autor = 'agente'
                  and m.autor_agente_id is not null
                order by m.enviada_em desc limit 1
             ) ultimo on true
             left join agentes a on a.id = ultimo.autor_agente_id and a.empresa_id = cv.empresa_id
            where cv.empresa_id = empresa_ativa() and cv.id = $1`;
  await c.query(
    `insert into pesquisas_de_satisfacao (empresa_id, origem, chamado_id, entrega_id, conversa_id, contato_id, pessoa_id,
                                          agente_id, enviar_em)
     select empresa_ativa(), x.origem, x.chamado_id, x.entrega_id, x.conversa_id, x.contato_id,
            (select v.pessoa_id from vinculos v where v.empresa_id = empresa_ativa() and v.pessoa_id = x.pessoa_id),
            x.agente_id, $2
       from (${sql}) x
     on conflict do nothing`,
    [alvoId, agora],
  );
}

/** A conversa por onde a pesquisa sai: num canal ligado (WhatsApp conectado ou o chat do site). */
async function conversaDaPesquisa(c: pg.PoolClient, l: LinhaDaPesquisa) {
  const r = await c.query<{ id: string; canal_id: string }>(
    `select cv.id, cv.canal_id from conversas_com_contatos cv
       join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
      where cv.empresa_id = empresa_ativa() and (cn.provedor = 'site' or cn.situacao = 'conectado')
        and ${
          l.origem === "conversa"
            ? "cv.id = $1"
            : l.origem === "chamado"
              ? `exists (select 1 from conversas_de_chamado cc where cc.empresa_id = cv.empresa_id
                           and cc.conversa_id = cv.id and cc.chamado_id = $1)`
              : "cv.contato_id = $1"
        }
      order by coalesce(cv.ultima_mensagem_em, cv.aberta_em) desc limit 1`,
    [l.origem === "conversa" ? l.conversa_id : l.origem === "chamado" ? l.chamado_id : l.contato_id],
  );
  return r.rows[0] ?? null;
}

/** O contato tem acesso ativo ao portal ligado da empresa. */
async function temPortal(c: pg.PoolClient, contatoId: string): Promise<boolean> {
  const r = await c.query(
    `select 1 from portais_do_cliente pc
       join acessos_ao_portal a on a.empresa_id = pc.empresa_id and a.contato_id = $1 and a.situacao = 'ativo'
      where pc.empresa_id = empresa_ativa() and pc.ligado`,
    [contatoId],
  );
  return (r.rowCount ?? 0) > 0;
}

const pular = (c: pg.PoolClient, id: string, motivo: string) =>
  c.query(
    "update pesquisas_de_satisfacao set situacao = 'pulada', motivo = $2 where id = $1 and empresa_id = empresa_ativa()",
    [id, motivo],
  );

export interface PesquisaMandada {
  /** A mensagem na conversa, para a fila de envio depois do commit. */
  mensagemId: string | null;
  situacao: SituacaoDaPesquisa;
}

/** Manda a pesquisa agendada (ou adia para o fim do silêncio, ou pula com o motivo). Nulo se não está agendada. */
export async function mandarPesquisa(
  c: pg.PoolClient,
  id: string,
  link: LinkDaPesquisa | null,
  agora = new Date(),
): Promise<PesquisaMandada | null> {
  const trava = await c.query(
    "select 1 from pesquisas_de_satisfacao where id = $1 and empresa_id = empresa_ativa() and situacao = 'agendada' for update skip locked",
    [id],
  );
  if (!trava.rowCount) return null;
  const l = await lerPesquisa(c, id);
  if (!l) return null;
  const k = (
    await c.query<{ sem: Date | null; situacao: string }>(
      "select sem_mensagens_automaticas_em as sem, situacao from contatos where id = $1 and empresa_id = empresa_ativa()",
      [l.contato_id],
    )
  ).rows[0];
  if (!k || k.situacao !== "ativo") {
    await pular(c, id, "O contato não está ativo.");
    return { mensagemId: null, situacao: "pulada" };
  }
  if (k.sem) {
    await pular(c, id, "O contato pediu para não receber mensagens automáticas.");
    return { mensagemId: null, situacao: "pulada" };
  }
  const cfg = (
    await c.query<{ dias: number }>(
      "select dias_entre_pesquisas as dias from configuracoes_do_atendimento where empresa_id = empresa_ativa()",
    )
  ).rows[0];
  const dias = cfg?.dias ?? 7;
  const recente = await c.query(
    `select 1 from pesquisas_de_satisfacao where empresa_id = empresa_ativa() and contato_id = $1 and id <> $2
        and enviada_em > $3::timestamptz - make_interval(days => $4)`,
    [l.contato_id, id, agora, dias],
  );
  if (recente.rowCount) {
    await pular(c, id, `O contato já recebeu uma pesquisa nos últimos ${dias} dias.`);
    return { mensagemId: null, situacao: "pulada" };
  }
  const silencio = fimDoSilencio(await buscarRegras(c), await fusoDaEmpresa(c), agora);
  if (silencio) {
    await c.query(
      `update pesquisas_de_satisfacao set enviar_em = $2, motivo = 'Esperando o fim do horário de silêncio.'
        where id = $1 and empresa_id = empresa_ativa()`,
      [id, silencio],
    );
    return { mensagemId: null, situacao: "agendada" };
  }

  // Por onde: a conversa, senão o e-mail, senão só o portal (o link precisa do endereço público).
  const conversa = link ? await conversaDaPesquisa(c, l) : null;
  const email = link && !conversa ? await emailDoContato(c, l.contato_id) : null;
  const portal = !conversa && !email && (await temPortal(c, l.contato_id));
  if (!conversa && !email && !portal) {
    await pular(c, id, "O contato não tem conversa num canal ligado, e-mail nem acesso ao portal.");
    return { mensagemId: null, situacao: "pulada" };
  }
  const empresa =
    (await c.query<{ nome: string }>("select nome from empresas where id = empresa_ativa()")).rows[0]?.nome ??
    "";
  const primeiroNome = l.contato_nome.trim().split(/\s+/)[0] ?? "";
  const codigo = codigoDaPesquisa(link?.segredo ?? "sem-link", id);
  const url = link ? `${link.urlPublica.replace(/\/$/, "")}/s/${codigo}` : "";
  const pergunta = `Como foi ${sobre(l)}? Dê uma nota de 1 a 5 neste link: ${url}`;
  let mensagemId: string | null = null;
  let emailId: string | null = null;
  let canal: CanalDaPesquisa = "portal";
  if (conversa) {
    canal = "conversa";
    const m = await c.query<{ id: string }>(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, entrega)
       values (empresa_ativa(), $1, $2, 'saiu', 'sistema', 'texto', $3, 'pendente') returning id`,
      [conversa.id, conversa.canal_id, `Olá, ${primeiroNome}! ${pergunta}`],
    );
    mensagemId = m.rows[0]?.id ?? null;
  } else if (email) {
    canal = "email";
    const e = await c.query<{ id: string }>(
      `insert into emails_aos_contatos (empresa_id, tipo, contato_id, para, lancamento_ids, assunto, texto)
       values (empresa_ativa(), 'pesquisa_de_satisfacao', $1, $2, '{}', $3, $4) returning id`,
      [
        l.contato_id,
        email,
        "Como foi o atendimento?",
        `Queremos saber como foi ${sobre(l)}.\nDê uma nota de 1 a 5 neste link (leva menos de um minuto): ${url}\nObrigado, ${empresa}.`.slice(
          0,
          4000,
        ),
      ],
    );
    emailId = e.rows[0]?.id ?? null;
  }
  await c.query(
    `update pesquisas_de_satisfacao set situacao = 'enviada', motivo = null, canal = $2, enviada_em = $3, token_hash = $4,
            mensagem_id = $5, email_id = $6, conversa_id = coalesce(conversa_id, $7)
      where id = $1 and empresa_id = empresa_ativa()`,
    [id, canal, agora, resumoDoCodigoDaPesquisa(codigo), mensagemId, emailId, conversa?.id ?? null],
  );
  return { mensagemId, situacao: "enviada" };
}

export interface OpcoesDasPesquisas {
  poolApp: pg.Pool;
  link: LinkDaPesquisa | null;
  /** Leva a mensagem à fila de envio (o ritmo do número vale lá). */
  enviar(empresaId: string, mensagemId: string): Promise<void>;
  log: { error(obj: unknown, msg?: string): void };
}

/** A rotina do sistema (a cada minuto): cria as pesquisas e manda as devidas. Uma empresa com erro não para as outras. */
export async function cuidarDasPesquisas(
  o: OpcoesDasPesquisas,
  agora = new Date(),
): Promise<{ criadas: number; enviadas: number; puladas: number }> {
  const total = { criadas: 0, enviadas: 0, puladas: 0 };
  const novas = await o.poolApp.query<{ empresa_id: string; origem: OrigemDaPesquisa; alvo_id: string }>(
    "select * from pesquisas_a_criar($1)",
    [agora],
  );
  for (const n of novas.rows)
    try {
      await comEmpresa(o.poolApp, n.empresa_id, (c) => criarPesquisa(c, n.origem, n.alvo_id, agora));
      total.criadas++;
    } catch (erro) {
      o.log.error({ erro, empresaId: n.empresa_id }, "Pesquisa de satisfação: não foi criada");
    }
  const devidas = await o.poolApp.query<{ empresa_id: string; pesquisa_id: string }>(
    "select * from pesquisas_devidas($1)",
    [agora],
  );
  for (const d of devidas.rows)
    try {
      const feito = await comEmpresa(o.poolApp, d.empresa_id, (c) =>
        mandarPesquisa(c, d.pesquisa_id, o.link, agora),
      );
      if (feito?.situacao === "enviada") total.enviadas++;
      if (feito?.situacao === "pulada") total.puladas++;
      if (feito?.mensagemId)
        await o
          .enviar(d.empresa_id, feito.mensagemId)
          .catch((erro) =>
            o.log.error(
              { erro, empresaId: d.empresa_id },
              "Pesquisa de satisfação: a mensagem não entrou na fila",
            ),
          );
    } catch (erro) {
      o.log.error({ erro, empresaId: d.empresa_id }, "Pesquisa de satisfação: não foi mandada");
    }
  return total;
}

// ---------------------------------------------------------------------------------------------------------------
// Responder (o link público e o portal)

/** A pesquisa do link: a empresa e o id (nulo se o código não vale). */
export async function pesquisaDoLink(
  poolApp: pg.Pool,
  codigo: string,
): Promise<{ empresaId: string; pesquisaId: string } | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(codigo)) return null;
  const r = await poolApp.query<{ empresa_id: string; pesquisa_id: string }>(
    "select * from pesquisa_do_link($1)",
    [resumoDoCodigoDaPesquisa(codigo)],
  );
  const l = r.rows[0];
  return l ? { empresaId: l.empresa_id, pesquisaId: l.pesquisa_id } : null;
}

const vencida = (enviada: Date | null, agora: Date) =>
  !enviada || enviada.getTime() < agora.getTime() - DIAS_PARA_RESPONDER_A_PESQUISA * DIA_MS;

/** A página pública: só o nome da empresa, do que se trata e a situação. */
export async function pesquisaPublica(
  c: pg.PoolClient,
  id: string,
  agora = new Date(),
): Promise<PesquisaPublica | null> {
  const l = await lerPesquisa(c, id);
  if (!l || (l.situacao !== "enviada" && l.situacao !== "respondida")) return null;
  const empresa =
    (await c.query<{ nome: string }>("select nome from empresas where id = empresa_ativa()")).rows[0]?.nome ??
    "";
  return {
    empresa,
    sobre: sobre(l),
    situacao:
      l.situacao === "respondida" ? "respondida" : vencida(l.enviada_em, agora) ? "vencida" : "aberta",
    nota: l.nota,
  };
}

/** Quem recebe o aviso da nota baixa: quem atendeu, os gestores do atendimento e quem responde pelo agente. */
async function avisarNotaBaixa(c: pg.PoolClient, l: LinhaDaPesquisa, nota: number) {
  const r = await c.query<{ pessoa_id: string }>(
    `select distinct x.pessoa_id from (
       select $1::uuid as pessoa_id
       union all select v.pessoa_id from vinculos v where v.empresa_id = empresa_ativa() and v.situacao = 'ativo'
           and exists (select 1 from areas_do_vinculo av where av.vinculo_id = v.id and av.area = 'atendimento'
                         and av.papel = 'gestor')
       union all select a.responsavel_id from agentes a where a.empresa_id = empresa_ativa() and a.id = $2
     ) x
     join vinculos v on v.empresa_id = empresa_ativa() and v.pessoa_id = x.pessoa_id and v.situacao = 'ativo'`,
    [l.pessoa_id, l.agente_id],
  );
  const pessoas = r.rows.map((x) => x.pessoa_id);
  // Regra 13: sem ninguém, quem cuida do atendimento (o responsável pelo contato, um gestor ou um administrador).
  if (pessoas.length === 0) pessoas.push(await pessoaQueCuidaDoAtendimento(c, l.contato_id));
  const link =
    l.origem === "chamado"
      ? `/atendimento/chamados/${l.chamado_id}`
      : l.origem === "entrega"
        ? `/tarefas/${l.tarefa_id}`
        : `/conversas/${l.conversa_id}`;
  const quem = l.agente_nome ? ` (atendido pelo agente ${l.agente_nome})` : "";
  const reabrir = l.origem === "chamado" ? " Veja se é o caso de reabrir o chamado." : "";
  for (const pessoaId of pessoas)
    await criarAviso(c, {
      pessoaId,
      tipo: "nota_baixa",
      texto: `${l.contato_nome} deu nota ${nota} de 5 para ${sobre(l)}${quem}.${reabrir}`,
      link,
    });
}

export type RespostaDaPesquisa = "ok" | "nao" | "respondida" | "vencida";

/**
 * Grava a nota (uma vez só, até DIAS_PARA_RESPONDER_A_PESQUISA dias depois do envio). A nota baixa de agente fica
 * marcada para a melhoria, e a nota baixa avisa quem atendeu. `contatoId` (o portal) confere que a pesquisa é dele.
 */
export async function responderPesquisa(
  c: pg.PoolClient,
  id: string,
  nota: number,
  comentario: string | undefined,
  agora = new Date(),
  contatoId?: string,
): Promise<RespostaDaPesquisa> {
  if (!Number.isInteger(nota) || nota < 1 || nota > 5) throw new RecusaDoAtendimento("A nota vai de 1 a 5.");
  const trava = await c.query<{ situacao: string; enviada_em: Date | null; contato_id: string }>(
    "select situacao, enviada_em, contato_id from pesquisas_de_satisfacao where id = $1 and empresa_id = empresa_ativa() for update",
    [id],
  );
  const t = trava.rows[0];
  if (!t || (contatoId && t.contato_id !== contatoId)) return "nao";
  if (t.situacao === "respondida") return "respondida";
  if (t.situacao !== "enviada") return "nao";
  if (vencida(t.enviada_em, agora)) return "vencida";
  const baixa = nota <= NOTA_BAIXA_ATE;
  await c.query(
    `update pesquisas_de_satisfacao set situacao = 'respondida', respondida_em = $2, nota = $3, comentario = $4,
            para_melhoria = ($5 and agente_id is not null)
      where id = $1 and empresa_id = empresa_ativa()`,
    [id, agora, nota, comentario?.trim() || null, baixa],
  );
  if (baixa) {
    const l = await lerPesquisa(c, id);
    if (l) await avisarNotaBaixa(c, l, nota);
  }
  return "ok";
}

/** As pesquisas do contato esperando a nota, para o início do portal. */
export async function pesquisasNoPortal(
  c: pg.PoolClient,
  contatoId: string,
  agora = new Date(),
): Promise<PesquisaNoPortal[]> {
  const r = await c.query<LinhaDaPesquisa>(
    `${SELECT_DA_PESQUISA}
      where p.empresa_id = empresa_ativa() and p.contato_id = $1 and p.situacao = 'enviada'
        and p.enviada_em >= $2
      order by p.enviada_em desc limit 10`,
    [contatoId, new Date(agora.getTime() - DIAS_PARA_RESPONDER_A_PESQUISA * DIA_MS)],
  );
  return r.rows.map((l) => ({ id: l.id, sobre: sobre(l), enviadaEm: (l.enviada_em as Date).toISOString() }));
}
