/**
 * Ligações sem IA, marcadas como indício (M12-05, decisão 0124, item 7). A cada minuto, a fila lê o que entrou desde a
 * última procura: a tarefa (título e descrição) ou o comentário que cita o nome de um contato liga o contato à tarefa; a
 * mensagem de uma conversa que cita o nome de um projeto liga o contato da conversa ao projeto. O nome só conta
 * inteiro, sem acento e sem maiúsculas, e com pelo menos 2 palavras ou 6 letras. O que uma pessoa tirou não volta.
 */

import { MAXIMO_DE_CONTATOS_NA_TAREFA } from "@mago-os/contratos";
import type pg from "pg";
import { comEmpresa } from "../empresa.ts";

/** O texto sem acento, minúsculo, só letras e números separados por um espaço, com espaço nas pontas: assim um nome
 * normalizado do mesmo jeito só é achado como palavras inteiras. */
const NORMAL = (coluna: string) =>
  `(' ' || trim(regexp_replace(lower(unaccent(${coluna})), '[^a-z0-9]+', ' ', 'g')) || ' ')`;

/** O nome serve para indício: 2 palavras ou 6 letras. */
const NOME_QUE_SERVE = (coluna: string) =>
  `(array_length(regexp_split_to_array(trim(${coluna}), '\\s+'), 1) >= 2 or length(trim(${coluna})) >= 6)`;

/** Procura os indícios de uma empresa (na transação dela). Devolve quantas ligações criou. */
export async function ligarIndiciosDaEmpresa(c: pg.PoolClient): Promise<number> {
  const e = await c.query<{ desde: Date; ate: Date }>(
    "select indicios_ate as desde, now() as ate from empresas where id = empresa_ativa()",
  );
  const janela = e.rows[0];
  if (!janela) return 0;
  // As tarefas novas e as tarefas com comentário novo, com o texto em que procurar.
  const tarefas = await c.query(
    `with textos as (
       select t.id as tarefa_id, t.titulo || ' ' || coalesce(t.descricao, '') as texto
         from tarefas t where t.empresa_id = empresa_ativa() and t.criada_em > $1 and t.criada_em <= $2
       union all
       select m.tarefa_id, m.texto from comentarios_de_tarefa m
        where m.empresa_id = empresa_ativa() and m.criado_em > $1 and m.criado_em <= $2),
     citados as (
       select distinct x.tarefa_id, k.id as contato_id
         from textos x join contatos k on k.empresa_id = empresa_ativa() and k.situacao = 'ativo'
          and ${NOME_QUE_SERVE("k.nome")}
          and position(${NORMAL("k.nome")} in ${NORMAL("x.texto")}) > 0
        where not exists (select 1 from contatos_de_tarefa ct
                           where ct.empresa_id = empresa_ativa() and ct.tarefa_id = x.tarefa_id and ct.contato_id = k.id)
          and not exists (select 1 from indicios_tirados it
                           where it.empresa_id = empresa_ativa() and it.alvo_tipo = 'tarefa'
                             and it.alvo_id = x.tarefa_id and it.contato_id = k.id))
     insert into contatos_de_tarefa (empresa_id, tarefa_id, contato_id, ordem, origem)
     select empresa_ativa(), q.tarefa_id, q.contato_id,
            coalesce((select max(ordem) from contatos_de_tarefa ct where ct.tarefa_id = q.tarefa_id), -1) + q.n, 'indicio'
       from (select ci.*, row_number() over (partition by ci.tarefa_id order by ci.contato_id) as n from citados ci) q
      where (select count(*) from contatos_de_tarefa ct where ct.tarefa_id = q.tarefa_id) + q.n <= $3
     on conflict do nothing`,
    [janela.desde, janela.ate, MAXIMO_DE_CONTATOS_NA_TAREFA],
  );
  // As mensagens novas das conversas que citam um projeto ativo: liga o contato da conversa ao projeto.
  const projetos = await c.query(
    `with citados as (
       select distinct p.id as projeto_id, cv.contato_id
         from mensagens_com_contatos m
         join conversas_com_contatos cv on cv.id = m.conversa_id and cv.empresa_id = m.empresa_id
         join contatos k on k.id = cv.contato_id and k.empresa_id = cv.empresa_id and k.situacao = 'ativo'
         join projetos p on p.empresa_id = m.empresa_id and p.situacao = 'ativo' and ${NOME_QUE_SERVE("p.nome")}
          and position(${NORMAL("p.nome")} in ${NORMAL("coalesce(m.texto, '')")}) > 0
        where m.empresa_id = empresa_ativa() and m.direcao <> 'interna' and m.recebida_em > $1 and m.recebida_em <= $2
          and not exists (select 1 from contatos_de_projeto cp
                           where cp.empresa_id = empresa_ativa() and cp.projeto_id = p.id and cp.contato_id = cv.contato_id)
          and not exists (select 1 from indicios_tirados it
                           where it.empresa_id = empresa_ativa() and it.alvo_tipo = 'projeto'
                             and it.alvo_id = p.id and it.contato_id = cv.contato_id))
     insert into contatos_de_projeto (empresa_id, projeto_id, contato_id, ordem, origem)
     select empresa_ativa(), ci.projeto_id, ci.contato_id,
            coalesce((select max(ordem) from contatos_de_projeto cp where cp.projeto_id = ci.projeto_id), -1) + 1, 'indicio'
       from citados ci
     on conflict do nothing`,
    [janela.desde, janela.ate],
  );
  await c.query("update empresas set indicios_ate = $1 where id = empresa_ativa()", [janela.ate]);
  return (tarefas.rowCount ?? 0) + (projetos.rowCount ?? 0);
}

/** A rotina (a cada minuto): as empresas com algo novo. Devolve quantas ligações criou. */
export async function ligarIndicios(
  poolApp: pg.Pool,
  log: { error(obj: unknown, msg?: string): void },
  limite = 20,
): Promise<number> {
  const r = await poolApp.query<{ empresa_id: string }>("select * from empresas_com_indicios($1)", [limite]);
  let feitas = 0;
  for (const l of r.rows) {
    try {
      feitas += await comEmpresa(poolApp, l.empresa_id, ligarIndiciosDaEmpresa);
    } catch (erro) {
      log.error({ erro, empresaId: l.empresa_id }, "Ligações por indício falharam");
    }
  }
  return feitas;
}

/** Confirma um indício (a ligação passa a ser de pessoa). Devolve se havia o indício. */
export async function confirmarIndicio(
  c: pg.PoolClient,
  alvo: { tipo: "tarefa" | "projeto"; id: string },
  contatoId: string,
): Promise<boolean> {
  const tabela = alvo.tipo === "tarefa" ? "contatos_de_tarefa" : "contatos_de_projeto";
  const col = alvo.tipo === "tarefa" ? "tarefa_id" : "projeto_id";
  const r = await c.query(
    `update ${tabela} set origem = 'pessoa'
      where empresa_id = empresa_ativa() and ${col} = $1 and contato_id = $2 and origem = 'indicio'`,
    [alvo.id, contatoId],
  );
  return (r.rowCount ?? 0) > 0;
}

/** Tira um indício e guarda, para a rotina não o criar de novo. Devolve se havia o indício. */
export async function tirarIndicio(
  c: pg.PoolClient,
  alvo: { tipo: "tarefa" | "projeto"; id: string },
  contatoId: string,
): Promise<boolean> {
  const tabela = alvo.tipo === "tarefa" ? "contatos_de_tarefa" : "contatos_de_projeto";
  const col = alvo.tipo === "tarefa" ? "tarefa_id" : "projeto_id";
  const r = await c.query(
    `delete from ${tabela} where empresa_id = empresa_ativa() and ${col} = $1 and contato_id = $2 and origem = 'indicio'`,
    [alvo.id, contatoId],
  );
  if ((r.rowCount ?? 0) === 0) return false;
  await c.query(
    `insert into indicios_tirados (empresa_id, alvo_tipo, alvo_id, contato_id) values (empresa_ativa(), $1, $2, $3)
     on conflict do nothing`,
    [alvo.tipo, alvo.id, contatoId],
  );
  return true;
}

/** Os contatos de uma tarefa ou de um projeto que entraram por indício (para a marca na tela). */
export async function indiciosDe(
  c: pg.PoolClient,
  alvo: { tipo: "tarefa" | "projeto"; id: string },
): Promise<string[]> {
  const tabela = alvo.tipo === "tarefa" ? "contatos_de_tarefa" : "contatos_de_projeto";
  const col = alvo.tipo === "tarefa" ? "tarefa_id" : "projeto_id";
  const r = await c.query<{ contato_id: string }>(
    `select contato_id from ${tabela} where empresa_id = empresa_ativa() and ${col} = $1 and origem = 'indicio'`,
    [alvo.id],
  );
  return r.rows.map((l) => l.contato_id);
}
