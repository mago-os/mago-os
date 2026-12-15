/**
 * Os projetos do cliente no portal (M11-09, decisão 0112). A equipe marca o que o cliente vê, pede a aprovação de uma
 * entrega e conversa com o cliente na tarefa. O cliente vê só o que foi marcado, nos projetos em que é contato (ou a
 * organização dele, com "vê tudo da organização"), comenta, aprova com código ou pede ajuste. Todo aviso de entrega
 * termina numa pessoa (regra 13): o responsável pela tarefa, quem pediu a aprovação, o gerente e o diretor do projeto.
 */
import {
  type AnexoDaEntrega,
  COMENTARIOS_NO_PORTAL_POR_HORA,
  type ComentarioComOCliente,
  DIAS_PARA_APROVAR_PADRAO,
  type EntregaEsperandoNoPortal,
  type EntregaNoPortal,
  type EntregaParaAprovar,
  type PedidoDeEntregaParaAprovar,
  type PedidoDeVisibilidadeNoPortal,
  type ProjetoAbertoNoPortal,
  type ProjetoNoPortal,
  type SituacaoDaEntregaNoPortal,
  type TarefaAbertaNoPortal,
  type TarefaNoPortal,
  type TarefaNoPortalParaAEquipe,
  type TipoDeAviso,
  type VisibilidadeNoPortal,
} from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import { comEmpresa } from "../empresa.ts";
import {
  alcanceDoCliente,
  type ClienteDaSessao,
  configuracaoDoPortal,
  confirmarCodigoDeAcao,
  type EmailDoPortal,
  emailPrincipal,
  montarEmail,
  type OrigemNoPortal,
  pedirCodigoDeAcao,
  RecusaDoPortal,
} from "./acesso.ts";

const dia = (d: Date | string | null) =>
  d === null ? null : typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);

// --- A equipe --------------------------------------------------------------------------------------------------------

/** O que o cliente vê do projeto (quem chama já conferiu que a pessoa alcança o projeto). */
export async function visibilidadeNoPortal(
  c: pg.PoolClient,
  projetoId: string,
): Promise<VisibilidadeNoPortal | null> {
  const p = await c.query<{ id: string; nome: string; visivel_ao_cliente: boolean }>(
    "select id, nome, visivel_ao_cliente from projetos where empresa_id = empresa_ativa() and id = $1",
    [projetoId],
  );
  const projeto = p.rows[0];
  if (!projeto) return null;
  const listas = await c.query<{ id: string; nome: string; visivel_ao_cliente: boolean }>(
    `select id, nome, visivel_ao_cliente from listas where empresa_id = empresa_ativa() and projeto_id = $1
      order by ordem, criada_em`,
    [projetoId],
  );
  const tarefas = await c.query<{
    id: string;
    titulo: string;
    lista_id: string | null;
    visivel_ao_cliente: boolean;
  }>(
    `select id, titulo, lista_id, visivel_ao_cliente from tarefas
      where empresa_id = empresa_ativa() and projeto_id = $1 and tarefa_mae_id is null and status <> 'cancelada'
      order by criada_em limit 500`,
    [projetoId],
  );
  const contatos = await c.query<{
    id: string;
    nome: string;
    tipo: "pessoa" | "organizacao";
    tem_acesso: boolean;
  }>(
    `select k.id, k.nome, k.tipo,
            exists (select 1 from acessos_ao_portal a where a.empresa_id = k.empresa_id and a.situacao = 'ativo'
                       and (a.contato_id = k.id
                            or (a.ve_tudo_da_organizacao and exists (
                                  select 1 from contatos_em_organizacoes co
                                   where co.empresa_id = k.empresa_id and co.organizacao_id = k.id
                                     and co.pessoa_id = a.contato_id)))) as tem_acesso
       from contatos_de_projeto cp
       join contatos k on k.empresa_id = cp.empresa_id and k.id = cp.contato_id and k.situacao = 'ativo'
      where cp.empresa_id = empresa_ativa() and cp.projeto_id = $1
      order by cp.ordem, k.nome`,
    [projetoId],
  );
  return {
    portalLigado: (await configuracaoDoPortal(c)).ligado,
    projeto: { id: projeto.id, nome: projeto.nome, visivel: projeto.visivel_ao_cliente },
    listas: listas.rows.map((l) => ({ id: l.id, nome: l.nome, visivel: l.visivel_ao_cliente })),
    tarefas: tarefas.rows.map((t) => ({
      id: t.id,
      titulo: t.titulo,
      listaId: t.lista_id,
      visivel: t.visivel_ao_cliente,
    })),
    contatos: contatos.rows.map((k) => ({ id: k.id, nome: k.nome, tipo: k.tipo, temAcesso: k.tem_acesso })),
  };
}

/** Marca o que o cliente vê. Só mexe nas listas e tarefas do próprio projeto. */
export async function marcarVisibilidade(
  c: pg.PoolClient,
  projetoId: string,
  p: PedidoDeVisibilidadeNoPortal,
): Promise<void> {
  if (p.projeto !== undefined)
    await c.query(
      "update projetos set visivel_ao_cliente = $2, atualizado_em = now() where empresa_id = empresa_ativa() and id = $1",
      [projetoId, p.projeto],
    );
  for (const [tabela, marcas] of [
    ["listas", p.listas],
    ["tarefas", p.tarefas],
  ] as const) {
    if (!marcas?.length) continue;
    for (const valor of [true, false]) {
      const ids = marcas.filter((m) => m.visivel === valor).map((m) => m.id);
      if (ids.length)
        await c.query(
          `update ${tabela} set visivel_ao_cliente = $3
            where empresa_id = empresa_ativa() and projeto_id = $1 and id = any($2::uuid[])`,
          [projetoId, ids, valor],
        );
    }
  }
}

interface LinhaDaTarefaNoPortal {
  id: string;
  titulo: string;
  status: string;
  prazo_dia: Date | string | null;
  projeto_id: string | null;
  projeto_nome: string | null;
  projeto_visivel: boolean | null;
  projeto_situacao: string | null;
  lista_nome: string | null;
  lista_visivel: boolean | null;
  visivel_ao_cliente: boolean;
  tarefa_mae_id: string | null;
  responsavel_pessoa_id: string | null;
}

async function linhaDaTarefa(c: pg.PoolClient, tarefaId: string): Promise<LinhaDaTarefaNoPortal | null> {
  const r = await c.query<LinhaDaTarefaNoPortal>(
    `select t.id, t.titulo, t.status, t.prazo_dia, t.projeto_id, p.nome as projeto_nome,
            p.visivel_ao_cliente as projeto_visivel, p.situacao as projeto_situacao, l.nome as lista_nome,
            l.visivel_ao_cliente as lista_visivel, t.visivel_ao_cliente, t.tarefa_mae_id, t.responsavel_pessoa_id
       from tarefas t
       left join projetos p on p.empresa_id = t.empresa_id and p.id = t.projeto_id
       left join listas l on l.empresa_id = t.empresa_id and l.id = t.lista_id
      where t.empresa_id = empresa_ativa() and t.id = $1`,
    [tarefaId],
  );
  return r.rows[0] ?? null;
}

/** Por que o cliente não vê a tarefa (nulo: vê). */
function motivoDeNaoVer(t: LinhaDaTarefaNoPortal, portalLigado: boolean): string | null {
  if (!portalLigado) return "O portal do cliente está desligado.";
  if (!t.projeto_id) return "A tarefa não está num projeto.";
  if (t.tarefa_mae_id) return "Subtarefa não aparece no portal.";
  if (t.status === "cancelada") return "Tarefa cancelada não aparece no portal.";
  if (t.projeto_situacao !== "ativo") return "O projeto está arquivado.";
  if (!t.projeto_visivel) return "O projeto não está marcado como visível ao cliente.";
  if (!t.lista_visivel) return "A lista da tarefa não está marcada como visível ao cliente.";
  if (!t.visivel_ao_cliente) return "A tarefa não está marcada como visível ao cliente.";
  return null;
}

async function anexosDasEntregas(c: pg.PoolClient, ids: string[]): Promise<Map<string, AnexoDaEntrega>> {
  if (ids.length === 0) return new Map();
  const r = await c.query<{ id: string; nome: string; tipo: string; tamanho: string }>(
    `select id, nome, tipo, tamanho from anexos
      where empresa_id = empresa_ativa() and id = any($1::uuid[]) and situacao = 'disponivel'`,
    [ids],
  );
  return new Map(
    r.rows.map((a) => [a.id, { id: a.id, nome: a.nome, tipo: a.tipo, tamanho: Number(a.tamanho) }]),
  );
}

interface LinhaDaEntrega {
  id: string;
  tarefa_id: string;
  mensagem: string | null;
  anexo_ids: string[];
  situacao: SituacaoDaEntregaNoPortal;
  dias_para_responder: number;
  responder_ate: Date;
  pedida_por_pessoa_id: string;
  pedida_por_nome: string;
  pedida_em: Date;
  decidida_por_contato: string | null;
  decidida_por_pessoa: string | null;
  decidida_em: Date | null;
  comentario: string | null;
}

async function entregasDaTarefa(
  c: pg.PoolClient,
  tarefaId: string,
  entregaId?: string,
): Promise<LinhaDaEntrega[]> {
  const r = await c.query<LinhaDaEntrega>(
    `select e.id, e.tarefa_id, e.mensagem, e.anexo_ids, e.situacao, e.dias_para_responder, e.responder_ate,
            e.pedida_por_pessoa_id, p.nome as pedida_por_nome, e.pedida_em, k.nome as decidida_por_contato,
            pd.nome as decidida_por_pessoa, e.decidida_em, e.comentario
       from entregas_para_aprovar e
       join pessoas p on p.id = e.pedida_por_pessoa_id
       left join contatos k on k.empresa_id = e.empresa_id and k.id = e.decidida_por_contato_id
       left join pessoas pd on pd.id = e.decidida_por_pessoa_id
      where e.empresa_id = empresa_ativa() and e.tarefa_id = $1 and ($2::uuid is null or e.id = $2)
      order by e.pedida_em desc`,
    [tarefaId, entregaId ?? null],
  );
  return r.rows;
}

async function paraEntrega(c: pg.PoolClient, linhas: LinhaDaEntrega[]): Promise<EntregaParaAprovar[]> {
  const anexos = await anexosDasEntregas(c, [...new Set(linhas.flatMap((l) => l.anexo_ids))]);
  return linhas.map((l) => ({
    id: l.id,
    tarefaId: l.tarefa_id,
    mensagem: l.mensagem,
    anexos: l.anexo_ids.flatMap((id) => {
      const a = anexos.get(id);
      return a ? [a] : [];
    }),
    situacao: l.situacao,
    diasParaResponder: l.dias_para_responder,
    responderAte: l.responder_ate.toISOString(),
    pedidaPor: { id: l.pedida_por_pessoa_id, nome: l.pedida_por_nome },
    pedidaEm: l.pedida_em.toISOString(),
    decididaPor: l.decidida_por_contato
      ? { lado: "cliente", nome: l.decidida_por_contato }
      : l.decidida_por_pessoa
        ? { lado: "equipe", nome: l.decidida_por_pessoa }
        : null,
    decididaEm: l.decidida_em?.toISOString() ?? null,
    comentario: l.comentario,
  }));
}

async function comentariosDaTarefa(c: pg.PoolClient, tarefaId: string): Promise<ComentarioComOCliente[]> {
  const r = await c.query<{
    id: string;
    pessoa: string | null;
    contato: string | null;
    autor_pessoa_id: string | null;
    autor_contato_id: string | null;
    texto: string;
    criado_em: Date;
  }>(
    `select m.id, p.nome as pessoa, k.nome as contato, m.autor_pessoa_id, m.autor_contato_id, m.texto, m.criado_em
       from comentarios_com_o_cliente m
       left join pessoas p on p.id = m.autor_pessoa_id
       left join contatos k on k.empresa_id = m.empresa_id and k.id = m.autor_contato_id
      where m.empresa_id = empresa_ativa() and m.tarefa_id = $1
      order by m.criado_em, m.id limit 500`,
    [tarefaId],
  );
  return r.rows.map((m) => ({
    id: m.id,
    autor: m.autor_pessoa_id
      ? { lado: "equipe", nome: m.pessoa ?? "Equipe" }
      : m.autor_contato_id
        ? { lado: "cliente", nome: m.contato ?? "Cliente" }
        : { lado: "sistema", nome: "Mago OS" },
    texto: m.texto,
    criadoEm: m.criado_em.toISOString(),
  }));
}

/** A tarefa do lado do cliente, para a equipe (quem chama já conferiu que a pessoa vê a tarefa). */
export async function tarefaNoPortalParaAEquipe(
  c: pg.PoolClient,
  tarefaId: string,
): Promise<TarefaNoPortalParaAEquipe | null> {
  const t = await linhaDaTarefa(c, tarefaId);
  if (!t) return null;
  const motivo = motivoDeNaoVer(t, (await configuracaoDoPortal(c)).ligado);
  return {
    visivel: motivo === null,
    motivo,
    entregas: await paraEntrega(c, await entregasDaTarefa(c, tarefaId)),
    comentarios: await comentariosDaTarefa(c, tarefaId),
  };
}

/** Os contatos (pessoas) com acesso ativo que veem o projeto: o aviso da entrega vai para eles. */
async function clientesDoProjeto(c: pg.PoolClient, projetoId: string): Promise<string[]> {
  const r = await c.query<{ contato_id: string }>(
    `select distinct a.contato_id
       from acessos_ao_portal a
       join contatos k on k.empresa_id = a.empresa_id and k.id = a.contato_id and k.situacao = 'ativo'
      where a.empresa_id = empresa_ativa() and a.situacao = 'ativo'
        and exists (select 1 from contatos_de_projeto cp
                     where cp.empresa_id = a.empresa_id and cp.projeto_id = $1
                       and (cp.contato_id = a.contato_id
                            or (a.ve_tudo_da_organizacao and exists (
                                  select 1 from contatos_em_organizacoes co
                                   where co.empresa_id = a.empresa_id and co.organizacao_id = cp.contato_id
                                     and co.pessoa_id = a.contato_id))))`,
    [projetoId],
  );
  return r.rows.map((l) => l.contato_id);
}

async function enderecoDoPortal(c: pg.PoolClient): Promise<string | null> {
  const r = await c.query<{ endereco: string }>(
    "select endereco from centrais_de_ajuda where empresa_id = empresa_ativa()",
  );
  return r.rows[0]?.endereco ?? null;
}

/**
 * Pede a aprovação do cliente: a tarefa precisa estar visível no portal, sem outra entrega pendente, e os anexos
 * precisam ser da tarefa e estar liberados. Devolve a entrega e os e-mails aos clientes do projeto (saem depois da
 * transação).
 */
export async function pedirAprovacao(
  c: pg.PoolClient,
  pessoaId: string,
  tarefaId: string,
  p: PedidoDeEntregaParaAprovar,
  urlPublica: string,
): Promise<{ entrega: EntregaParaAprovar; emails: EmailDoPortal[] }> {
  const t = await linhaDaTarefa(c, tarefaId);
  if (!t) throw new RecusaDoPortal("Tarefa não encontrada.");
  const motivo = motivoDeNaoVer(t, (await configuracaoDoPortal(c)).ligado);
  if (motivo) throw new RecusaDoPortal(`${motivo} Marque antes de pedir a aprovação.`);
  const pendente = await c.query(
    "select 1 from entregas_para_aprovar where empresa_id = empresa_ativa() and tarefa_id = $1 and situacao = 'pendente'",
    [tarefaId],
  );
  if (pendente.rowCount)
    throw new RecusaDoPortal("Esta tarefa já tem uma entrega esperando o cliente. Cancele antes.");
  const anexoIds = [...new Set(p.anexoIds)];
  if (anexoIds.length) {
    const ok = await c.query<{ n: number }>(
      `select count(*)::int as n from anexos
        where empresa_id = empresa_ativa() and tarefa_id = $1 and id = any($2::uuid[]) and situacao = 'disponivel'`,
      [tarefaId, anexoIds],
    );
    if (ok.rows[0]?.n !== anexoIds.length)
      throw new RecusaDoPortal("Escolha anexos desta tarefa que já passaram pelo antivírus.");
  }
  const clientes = await clientesDoProjeto(c, t.projeto_id as string);
  if (clientes.length === 0)
    throw new RecusaDoPortal(
      "Nenhum contato do projeto entra no portal. Convide o cliente pela ficha do contato.",
    );
  const dias = p.diasParaResponder ?? DIAS_PARA_APROVAR_PADRAO;
  const r = await c.query<{ id: string }>(
    `insert into entregas_para_aprovar (empresa_id, tarefa_id, mensagem, anexo_ids, dias_para_responder, responder_ate,
                                        pedida_por_pessoa_id)
     values (empresa_ativa(), $1, $2, $3, $4::smallint, now() + make_interval(days => $4::int), $5) returning id`,
    [tarefaId, p.mensagem?.trim() || null, anexoIds, dias, pessoaId],
  );
  const id = r.rows[0]?.id as string;
  const [entrega] = await paraEntrega(c, await entregasDaTarefa(c, tarefaId, id));
  const endereco = await enderecoDoPortal(c);
  const link = `${urlPublica.replace(/\/$/, "")}/portal/${endereco}/tarefas/${tarefaId}`;
  const emails: EmailDoPortal[] = [];
  for (const contatoId of clientes) {
    const para = await emailPrincipal(c, contatoId);
    if (!para) continue;
    const montado = await montarEmail(c, {
      contatoId,
      assunto: `entrega para aprovar: ${t.titulo}`.slice(0, 150),
      titulo: "Uma entrega espera a sua aprovação",
      paragrafos: [
        `No projeto ${t.projeto_nome}, a tarefa "${t.titulo}" tem uma entrega para você ver.`,
        ...(p.mensagem?.trim() ? [p.mensagem.trim()] : []),
        `Aprove ou peça ajuste no portal em até ${dias} ${dias === 1 ? "dia" : "dias"}.`,
      ],
      botao: { texto: "Ver a entrega", link },
    });
    emails.push({ para, ...montado });
  }
  return { entrega: entrega as EntregaParaAprovar, emails };
}

/** A equipe cancela a entrega pendente (a tarefa segue como está). */
export async function cancelarEntrega(
  c: pg.PoolClient,
  pessoaId: string,
  tarefaId: string,
  entregaId: string,
): Promise<boolean> {
  const r = await c.query(
    `update entregas_para_aprovar set situacao = 'cancelada', decidida_em = now(), decidida_por_pessoa_id = $3
      where empresa_id = empresa_ativa() and tarefa_id = $1 and id = $2 and situacao = 'pendente'`,
    [tarefaId, entregaId, pessoaId],
  );
  return (r.rowCount ?? 0) > 0;
}

export async function comentarComOCliente(
  c: pg.PoolClient,
  autor: { pessoaId: string } | { contatoId: string },
  tarefaId: string,
  texto: string,
): Promise<void> {
  await c.query(
    `insert into comentarios_com_o_cliente (empresa_id, tarefa_id, autor_pessoa_id, autor_contato_id, texto)
     values (empresa_ativa(), $1, $2, $3, $4)`,
    [
      tarefaId,
      "pessoaId" in autor ? autor.pessoaId : null,
      "contatoId" in autor ? autor.contatoId : null,
      texto.trim(),
    ],
  );
}

/**
 * Quem cuida da tarefa para o aviso (regra 13): o responsável (pessoa ativa), quem pediu a aprovação, o gerente e o
 * diretor do projeto. O diretor é obrigatório no projeto, então sempre há alguém.
 */
async function quemCuidaDaTarefa(
  c: pg.PoolClient,
  tarefaId: string,
  pedidaPor: string | null,
): Promise<string | null> {
  const r = await c.query<{ pessoa_id: string }>(
    `select x.pessoa_id from (
       select t.responsavel_pessoa_id as pessoa_id, 1 as ordem from tarefas t where t.empresa_id = empresa_ativa() and t.id = $1
       union all select $2::uuid, 2
       union all select p.gerente_pessoa_id, 3 from tarefas t join projetos p on p.empresa_id = t.empresa_id and p.id = t.projeto_id
                  where t.empresa_id = empresa_ativa() and t.id = $1
       union all select p.diretor_id, 4 from tarefas t join projetos p on p.empresa_id = t.empresa_id and p.id = t.projeto_id
                  where t.empresa_id = empresa_ativa() and t.id = $1
     ) x
     join vinculos v on v.empresa_id = empresa_ativa() and v.pessoa_id = x.pessoa_id and v.situacao = 'ativo'
     order by x.ordem limit 1`,
    [tarefaId, pedidaPor],
  );
  return r.rows[0]?.pessoa_id ?? null;
}

async function avisarQuemCuida(
  c: pg.PoolClient,
  tarefaId: string,
  pedidaPor: string | null,
  tipo: TipoDeAviso,
  texto: string,
): Promise<void> {
  const pessoaId = await quemCuidaDaTarefa(c, tarefaId, pedidaPor);
  if (pessoaId) await criarAviso(c, { pessoaId, tipo, texto, link: `/tarefas/${tarefaId}` });
}

/** A rotina do sistema: avisa uma vez quem cuida da tarefa quando o cliente não respondeu no prazo. */
export async function avisarEntregasSemResposta(poolApp: pg.Pool, agora = new Date()): Promise<number> {
  const r = await poolApp.query<{ empresa_id: string; entrega_id: string }>(
    "select * from entregas_sem_resposta($1)",
    [agora],
  );
  let avisadas = 0;
  for (const l of r.rows)
    await comEmpresa(poolApp, l.empresa_id, async (c) => {
      const u = await c.query<{ tarefa_id: string; pedida_por_pessoa_id: string; titulo: string }>(
        `update entregas_para_aprovar e set avisou_sem_resposta_em = $2
           from tarefas t
          where e.empresa_id = empresa_ativa() and e.id = $1 and e.situacao = 'pendente'
            and e.avisou_sem_resposta_em is null and t.empresa_id = e.empresa_id and t.id = e.tarefa_id
          returning e.tarefa_id, e.pedida_por_pessoa_id, t.titulo`,
        [l.entrega_id, agora],
      );
      const e = u.rows[0];
      if (!e) return;
      avisadas += 1;
      await avisarQuemCuida(
        c,
        e.tarefa_id,
        e.pedida_por_pessoa_id,
        "entrega_sem_resposta",
        `O cliente ainda não respondeu à entrega da tarefa "${e.titulo}". Fale com ele.`,
      );
    });
  return avisadas;
}

// --- O cliente -------------------------------------------------------------------------------------------------------

/** Os projetos que o cliente vê: marcados, ativos, e em que ele (ou a organização dele, com "vê tudo") é contato. */
async function projetosDoCliente(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  id?: string,
): Promise<{ id: string; nome: string; cor: string; inicio: Date | null; fim: Date | null }[]> {
  const alcance = await alcanceDoCliente(c, cliente);
  const r = await c.query<{ id: string; nome: string; cor: string; inicio: Date | null; fim: Date | null }>(
    `select p.id, p.nome, p.cor, p.inicio, p.fim from projetos p
      where p.empresa_id = empresa_ativa() and p.visivel_ao_cliente and p.situacao = 'ativo'
        and ($3::uuid is null or p.id = $3)
        and exists (select 1 from contatos_de_projeto cp
                     where cp.empresa_id = p.empresa_id and cp.projeto_id = p.id
                       and (cp.contato_id = $1 or cp.contato_id = any($2::uuid[])))
      order by p.nome limit 100`,
    [alcance.contatoId, alcance.organizacoes, id ?? null],
  );
  return r.rows;
}

const VISIVEIS = `t.empresa_id = empresa_ativa() and t.visivel_ao_cliente and t.tarefa_mae_id is null
  and t.status <> 'cancelada'
  and exists (select 1 from listas l where l.empresa_id = t.empresa_id and l.id = t.lista_id and l.visivel_ao_cliente)`;

const situacaoNoPortal = (status: string): TarefaNoPortal["situacao"] =>
  status === "concluida" ? "concluida" : status === "a_fazer" ? "a_fazer" : "em_andamento";

export async function projetosNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
): Promise<ProjetoNoPortal[]> {
  const projetos = await projetosDoCliente(c, cliente);
  if (projetos.length === 0) return [];
  const contas = await c.query<{ projeto_id: string; tarefas: number; concluidas: number; entregas: number }>(
    `select t.projeto_id, count(*)::int as tarefas, count(*) filter (where t.status = 'concluida')::int as concluidas,
            count(*) filter (where exists (select 1 from entregas_para_aprovar e where e.empresa_id = t.empresa_id
                                             and e.tarefa_id = t.id and e.situacao = 'pendente'))::int as entregas
       from tarefas t where ${VISIVEIS} and t.projeto_id = any($1::uuid[]) group by t.projeto_id`,
    [projetos.map((p) => p.id)],
  );
  const por = new Map(contas.rows.map((x) => [x.projeto_id, x]));
  return projetos.map((p) => ({
    id: p.id,
    nome: p.nome,
    cor: p.cor,
    inicio: dia(p.inicio),
    fim: dia(p.fim),
    tarefas: por.get(p.id)?.tarefas ?? 0,
    concluidas: por.get(p.id)?.concluidas ?? 0,
    entregasParaAprovar: por.get(p.id)?.entregas ?? 0,
  }));
}

export async function projetoNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  id: string,
): Promise<ProjetoAbertoNoPortal | null> {
  const [p] = (await projetosNoPortal(c, cliente)).filter((x) => x.id === id);
  if (!p) return null;
  const listas = await c.query<{ id: string; nome: string }>(
    `select id, nome from listas where empresa_id = empresa_ativa() and projeto_id = $1 and visivel_ao_cliente
      order by ordem, criada_em`,
    [id],
  );
  const tarefas = await c.query<{
    id: string;
    titulo: string;
    status: string;
    prazo_dia: Date | null;
    lista_id: string;
    entrega: boolean;
  }>(
    `select t.id, t.titulo, t.status, t.prazo_dia, t.lista_id,
            exists (select 1 from entregas_para_aprovar e where e.empresa_id = t.empresa_id and e.tarefa_id = t.id
                      and e.situacao = 'pendente') as entrega
       from tarefas t where ${VISIVEIS} and t.projeto_id = $1
      order by t.prazo_dia nulls last, t.criada_em limit 500`,
    [id],
  );
  return {
    projeto: p,
    etapas: listas.rows.map((l) => ({
      id: l.id,
      nome: l.nome,
      tarefas: tarefas.rows
        .filter((t) => t.lista_id === l.id)
        .map((t) => ({
          id: t.id,
          titulo: t.titulo,
          situacao: situacaoNoPortal(t.status),
          prazo: dia(t.prazo_dia),
          entregaParaAprovar: t.entrega,
        })),
    })),
  };
}

/** A tarefa que o cliente vê (projeto, lista e tarefa marcados, no alcance dele), ou nulo. */
async function tarefaDoCliente(c: pg.PoolClient, cliente: ClienteDaSessao, tarefaId: string) {
  const t = await linhaDaTarefa(c, tarefaId);
  if (!t?.projeto_id) return null;
  if (motivoDeNaoVer(t, true)) return null;
  if ((await projetosDoCliente(c, cliente, t.projeto_id)).length === 0) return null;
  return t;
}

export async function tarefaNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  tarefaId: string,
): Promise<TarefaAbertaNoPortal | null> {
  const t = await tarefaDoCliente(c, cliente, tarefaId);
  if (!t) return null;
  const entregas = await paraEntrega(c, await entregasDaTarefa(c, tarefaId));
  const visiveis: EntregaNoPortal[] = entregas
    .filter((e) => e.situacao !== "cancelada")
    .map((e) => ({
      id: e.id,
      mensagem: e.mensagem,
      anexos: e.anexos,
      situacao: e.situacao,
      responderAte: e.responderAte,
      pedidaEm: e.pedidaEm,
      decididaEm: e.decididaEm,
      comentario: e.comentario,
    }));
  return {
    tarefa: {
      id: t.id,
      titulo: t.titulo,
      situacao: situacaoNoPortal(t.status),
      prazo: dia(t.prazo_dia),
      entregaParaAprovar: visiveis.some((e) => e.situacao === "pendente"),
    },
    projeto: { id: t.projeto_id as string, nome: t.projeto_nome ?? "" },
    etapa: t.lista_nome ?? "",
    entregas: visiveis,
    comentarios: await comentariosDaTarefa(c, tarefaId),
  };
}

async function nomeDoContato(c: pg.PoolClient, contatoId: string): Promise<string> {
  const r = await c.query<{ nome: string }>(
    "select nome from contatos where empresa_id = empresa_ativa() and id = $1",
    [contatoId],
  );
  return r.rows[0]?.nome ?? "O cliente";
}

/** O cliente comenta na tarefa: entra na conversa com o cliente e avisa quem cuida (no máximo um a cada 5 minutos). */
export async function comentarNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  tarefaId: string,
  texto: string,
): Promise<boolean> {
  const t = await tarefaDoCliente(c, cliente, tarefaId);
  if (!t) return false;
  const n = await c.query<{ n: number }>(
    `select count(*)::int as n from comentarios_com_o_cliente where empresa_id = empresa_ativa()
        and autor_contato_id = $1 and criado_em > now() - interval '1 hour'`,
    [cliente.contatoId],
  );
  if ((n.rows[0]?.n ?? 0) >= COMENTARIOS_NO_PORTAL_POR_HORA)
    throw new RecusaDoPortal("Você mandou muitos comentários na última hora. Tente de novo mais tarde.");
  await comentarComOCliente(c, { contatoId: cliente.contatoId }, tarefaId, texto);
  const pessoaId = await quemCuidaDaTarefa(c, tarefaId, null);
  if (!pessoaId) return true;
  const recente = await c.query(
    `select 1 from avisos where empresa_id = empresa_ativa() and pessoa_id = $1 and tipo = 'comentario_do_cliente'
        and link = $2 and criado_em > now() - interval '5 minutes' limit 1`,
    [pessoaId, `/tarefas/${tarefaId}`],
  );
  if (!recente.rowCount)
    await criarAviso(c, {
      pessoaId,
      tipo: "comentario_do_cliente",
      texto: `${await nomeDoContato(c, cliente.contatoId)} comentou pelo portal na tarefa "${t.titulo}".`,
      link: `/tarefas/${tarefaId}`,
    });
  return true;
}

/** A entrega pendente de uma tarefa que o cliente vê, travada para decidir. */
async function entregaPendenteDoCliente(c: pg.PoolClient, cliente: ClienteDaSessao, entregaId: string) {
  const r = await c.query<{ id: string; tarefa_id: string; pedida_por_pessoa_id: string }>(
    `select id, tarefa_id, pedida_por_pessoa_id from entregas_para_aprovar
      where empresa_id = empresa_ativa() and id = $1 and situacao = 'pendente' for update`,
    [entregaId],
  );
  const e = r.rows[0];
  if (!e) return null;
  const t = await tarefaDoCliente(c, cliente, e.tarefa_id);
  return t ? { ...e, titulo: t.titulo, status: t.status } : null;
}

export async function pedirCodigoDaEntrega(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  entregaId: string,
  origem: OrigemNoPortal,
): Promise<EmailDoPortal | null> {
  const e = await entregaPendenteDoCliente(c, cliente, entregaId);
  if (!e) return null;
  return pedirCodigoDeAcao(c, cliente, {
    finalidade: "aprovar_entrega",
    dado: entregaId,
    assunto: "código para aprovar a entrega",
    paragrafos: [`Digite este código no portal para aprovar a entrega da tarefa "${e.titulo}".`],
    origem,
  });
}

/** Aprova com o código: a entrega fica aprovada, a conversa registra e quem cuida da tarefa é avisado. */
export async function aprovarEntrega(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  entregaId: string,
  codigo: string,
  comentario?: string,
): Promise<"ok" | "nao" | "codigo"> {
  const e = await entregaPendenteDoCliente(c, cliente, entregaId);
  if (!e) return "nao";
  if (!(await confirmarCodigoDeAcao(c, cliente, { finalidade: "aprovar_entrega", dado: entregaId, codigo })))
    return "codigo";
  await c.query(
    `update entregas_para_aprovar set situacao = 'aprovada', decidida_em = now(), decidida_por_contato_id = $2,
            comentario = $3
      where empresa_id = empresa_ativa() and id = $1`,
    [entregaId, cliente.contatoId, comentario?.trim() || null],
  );
  const nome = await nomeDoContato(c, cliente.contatoId);
  await comentarComOCliente(
    c,
    { contatoId: cliente.contatoId },
    e.tarefa_id,
    comentario?.trim() ? `Aprovei a entrega. ${comentario.trim()}` : "Aprovei a entrega.",
  );
  await avisarQuemCuida(
    c,
    e.tarefa_id,
    e.pedida_por_pessoa_id,
    "entrega_aprovada",
    `${nome} aprovou a entrega da tarefa "${e.titulo}".`,
  );
  return "ok";
}

/**
 * Pede ajuste: a entrega fica com o comentário, a tarefa volta para "a fazer" (se estava concluída) e quem cuida da
 * tarefa é avisado.
 */
export async function pedirAjuste(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  entregaId: string,
  comentario: string,
): Promise<boolean> {
  const e = await entregaPendenteDoCliente(c, cliente, entregaId);
  if (!e) return false;
  await c.query(
    `update entregas_para_aprovar set situacao = 'ajuste', decidida_em = now(), decidida_por_contato_id = $2,
            comentario = $3
      where empresa_id = empresa_ativa() and id = $1`,
    [entregaId, cliente.contatoId, comentario.trim()],
  );
  if (e.status === "concluida")
    await c.query(
      `update tarefas set status = 'a_fazer', encerrada_em = null, resultado = null, resultado_por_pessoa_id = null,
              resultado_por_agente_id = null, status_do_projeto_id = null, atualizada_em = now()
        where empresa_id = empresa_ativa() and id = $1`,
      [e.tarefa_id],
    );
  const nome = await nomeDoContato(c, cliente.contatoId);
  await comentarComOCliente(
    c,
    { contatoId: cliente.contatoId },
    e.tarefa_id,
    `Pedi ajuste: ${comentario.trim()}`,
  );
  await avisarQuemCuida(
    c,
    e.tarefa_id,
    e.pedida_por_pessoa_id,
    "ajuste_pedido",
    `${nome} pediu ajuste na entrega da tarefa "${e.titulo}".`,
  );
  return true;
}

/** O anexo de uma entrega que o cliente vê (só os anexos que fazem parte de uma entrega não cancelada). */
export async function anexoDaEntregaNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  tarefaId: string,
  anexoId: string,
): Promise<{ caminho: string; nome: string; tipo: string } | null> {
  if (!(await tarefaDoCliente(c, cliente, tarefaId))) return null;
  const r = await c.query<{ caminho: string; nome: string; tipo: string }>(
    `select a.caminho, a.nome, a.tipo from anexos a
      where a.empresa_id = empresa_ativa() and a.tarefa_id = $1 and a.id = $2 and a.situacao = 'disponivel'
        and exists (select 1 from entregas_para_aprovar e where e.empresa_id = a.empresa_id and e.tarefa_id = a.tarefa_id
                      and e.situacao <> 'cancelada' and a.id = any(e.anexo_ids))`,
    [tarefaId, anexoId],
  );
  return r.rows[0] ?? null;
}

/** As entregas que esperam o cliente, para o início do portal. */
export async function entregasEsperando(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
): Promise<{ entregas: EntregaEsperandoNoPortal[]; temProjetos: boolean }> {
  const projetos = await projetosDoCliente(c, cliente);
  if (projetos.length === 0) return { entregas: [], temProjetos: false };
  const r = await c.query<{
    id: string;
    tarefa_id: string;
    titulo: string;
    projeto: string;
    responder_ate: Date;
  }>(
    `select e.id, e.tarefa_id, t.titulo, p.nome as projeto, e.responder_ate
       from entregas_para_aprovar e
       join tarefas t on t.empresa_id = e.empresa_id and t.id = e.tarefa_id
       join projetos p on p.empresa_id = t.empresa_id and p.id = t.projeto_id
      where e.empresa_id = empresa_ativa() and e.situacao = 'pendente' and ${VISIVEIS}
        and t.projeto_id = any($1::uuid[])
      order by e.responder_ate limit 50`,
    [projetos.map((p) => p.id)],
  );
  return {
    temProjetos: true,
    entregas: r.rows.map((e) => ({
      id: e.id,
      tarefaId: e.tarefa_id,
      tarefa: e.titulo,
      projeto: e.projeto,
      responderAte: e.responder_ate.toISOString(),
    })),
  };
}
