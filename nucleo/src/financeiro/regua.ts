/**
 * Régua de cobrança (M10-08, decisão 0091). As réguas da empresa (uma é a padrão; o contrato pode ter a própria) e a
 * verificação a cada minuto: para a régua de quem respondeu ou pediu para sair, respeita as regras da cobrança (M10-14:
 * silêncio, dias da semana, limite por semana contado à parte de vendas e um lembrete por cobrança por dia) e manda o
 * lembrete da vez pelos canais da cobrança, com o link: na conversa do contato (o texto pronto sai na hora; a
 * orientação vira uma execução do agente do canal, que escreve e manda) e por e-mail (o assunto fixo e o texto do
 * passo). Se um canal não serve, sai pelos outros e o envio guarda o motivo; se nenhum serve, a régua para. Contrato em
 * contratos/src/financeiro/regua.ts.
 */
import {
  assuntoDoLembrete,
  type CanalDaCobranca,
  dinheiroParaMostrar,
  MAXIMO_DE_REGUAS,
  type Moeda,
  type PedidoDeRegua,
  type Regua,
  type ReguaDoLancamento,
  textoDoLembretePorEmail,
  textoDoPasso,
} from "@mago-os/contratos";
import type pg from "pg";
import { haParadaAtiva } from "../agentes/parada.ts";
import { criarAviso } from "../avisos/index.ts";
import { comEmpresa } from "../empresa.ts";
import { diaNoFuso, momentoNoFuso } from "../rotinas/horarios.ts";
import { fusoDaEmpresa } from "../tarefas/planejamento.ts";
import { pediuParaSair } from "../vendas/cadencias.ts";
import { agendarLembreteDaRegua, emailDoContato } from "./emails.ts";
import { quemCuidaDoFinanceiro } from "./reembolsos.ts";
import {
  buscarRegrasDaCobranca,
  canaisDaConta,
  canaisEmOrdem,
  lembretesDaReguaNaSemana,
  reguaPodeMandar,
} from "./regras-da-cobranca.ts";
import { RecusaDoFinanceiro } from "./servico.ts";

// ---------------------------------------------------------------------------------------------------------------
// As réguas

export async function listarReguas(c: pg.PoolClient): Promise<Regua[]> {
  const r = await c.query<{
    id: string;
    nome: string;
    ativa: boolean;
    padrao: boolean;
    hora: string;
    passos: Regua["passos"];
    contratos: number;
    criada_em: Date;
  }>(
    `select r.id, r.nome, r.ativa, r.padrao, to_char(r.hora_do_envio, 'HH24:MI') as hora, r.criada_em,
            coalesce((select json_agg(json_build_object('dias', p.dias, 'modo', p.modo, 'texto', p.texto, 'canais', p.canais) order by p.ordem)
                        from passos_de_regua p where p.regua_id = r.id and p.empresa_id = r.empresa_id), '[]') as passos,
            (select count(*)::int from contratos_financeiros k
              where k.regua_id = r.id and k.empresa_id = r.empresa_id and k.situacao <> 'encerrado') as contratos
       from reguas_de_cobranca r where r.empresa_id = empresa_ativa()
      order by r.padrao desc, lower(r.nome)`,
  );
  return r.rows.map((x) => ({
    id: x.id,
    nome: x.nome,
    ativa: x.ativa,
    padrao: x.padrao,
    horaDoEnvio: x.hora,
    passos: x.passos,
    contratos: x.contratos,
    criadaEm: x.criada_em.toISOString(),
  }));
}

/** Cria (sem id) ou muda uma régua, trocando a lista inteira dos passos. A padrão é uma só por empresa. */
export async function salvarRegua(
  c: pg.PoolClient,
  pedido: PedidoDeRegua,
  pessoaId: string,
  id: string | null = null,
): Promise<Regua | null> {
  if (!id) {
    const n = await c.query<{ n: number }>(
      "select count(*)::int as n from reguas_de_cobranca where empresa_id = empresa_ativa()",
    );
    if ((n.rows[0]?.n ?? 0) >= MAXIMO_DE_REGUAS)
      throw new RecusaDoFinanceiro(`A empresa já tem ${MAXIMO_DE_REGUAS} réguas de cobrança.`);
  } else {
    const existe = await c.query(
      "select 1 from reguas_de_cobranca where id = $1 and empresa_id = empresa_ativa() for update",
      [id],
    );
    if (!existe.rowCount) return null;
  }
  const nomeEmUso = await c.query(
    `select 1 from reguas_de_cobranca where empresa_id = empresa_ativa() and lower(nome) = lower($1)
        and ($2::uuid is null or id <> $2)`,
    [pedido.nome.trim(), id],
  );
  if (nomeEmUso.rowCount) throw new RecusaDoFinanceiro("Já existe uma régua com esse nome.");
  // A primeira régua da empresa é a padrão.
  const primeira = await c.query(
    "select 1 from reguas_de_cobranca where empresa_id = empresa_ativa() limit 1",
  );
  const padrao = pedido.padrao ?? (!id && !primeira.rowCount);
  if (padrao)
    await c.query(
      `update reguas_de_cobranca set padrao = false, atualizada_em = now()
        where empresa_id = empresa_ativa() and padrao and ($1::uuid is null or id <> $1)`,
      [id],
    );
  let reguaId = id;
  if (!id) {
    const r = await c.query<{ id: string }>(
      `insert into reguas_de_cobranca (empresa_id, nome, ativa, padrao, hora_do_envio, criada_por)
       values (empresa_ativa(), $1, $2, $3, $4, $5) returning id`,
      [pedido.nome.trim(), pedido.ativa ?? false, padrao, pedido.horaDoEnvio ?? "09:00", pessoaId],
    );
    reguaId = r.rows[0]?.id as string;
  } else {
    await c.query(
      `update reguas_de_cobranca set nome = $2, ativa = coalesce($3, ativa), padrao = coalesce($4, padrao),
              hora_do_envio = coalesce($5::time, hora_do_envio), atualizada_em = now()
        where id = $1 and empresa_id = empresa_ativa()`,
      [id, pedido.nome.trim(), pedido.ativa ?? null, pedido.padrao ?? null, pedido.horaDoEnvio ?? null],
    );
  }
  await c.query("delete from passos_de_regua where regua_id = $1 and empresa_id = empresa_ativa()", [
    reguaId,
  ]);
  for (const [ordem, p] of pedido.passos.entries())
    await c.query(
      `insert into passos_de_regua (empresa_id, regua_id, ordem, dias, modo, texto, canais)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6)`,
      [reguaId, ordem, p.dias, p.modo, p.texto.trim(), p.canais?.length ? canaisEmOrdem(p.canais) : null],
    );
  return (await listarReguas(c)).find((r) => r.id === reguaId) ?? null;
}

// ---------------------------------------------------------------------------------------------------------------
// A régua de um lançamento

interface DaRegua {
  id: string;
  nome: string;
  hora: string;
  ativa: boolean;
  passos: { dias: number; modo: "texto" | "agente"; texto: string; canais: CanalDaCobranca[] | null }[];
}

/** A régua que vale para o lançamento: a própria do contrato, ou a padrão da empresa. */
async function reguaDoLancamento(c: pg.PoolClient, lancamentoId: string): Promise<DaRegua | null> {
  const r = await c.query<DaRegua>(
    `select r.id, r.nome, to_char(r.hora_do_envio, 'HH24:MI') as hora, r.ativa,
            coalesce((select json_agg(json_build_object('dias', p.dias, 'modo', p.modo, 'texto', p.texto, 'canais', p.canais) order by p.ordem)
                        from passos_de_regua p where p.regua_id = r.id and p.empresa_id = r.empresa_id), '[]') as passos
       from lancamentos_financeiros l
       left join contratos_financeiros k on k.id = l.contrato_id and k.empresa_id = l.empresa_id
       join reguas_de_cobranca r on r.empresa_id = l.empresa_id
        and r.id = coalesce(k.regua_id, (select id from reguas_de_cobranca where empresa_id = l.empresa_id and padrao))
      where l.id = $1 and l.empresa_id = empresa_ativa()`,
    [lancamentoId],
  );
  return r.rows[0] ?? null;
}

const quandoSai = (vencimento: string, dias: number, hora: string, fuso: string) => {
  const [a, m, d] = vencimento.split("-").map(Number) as [number, number, number];
  const dia = new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
  return momentoNoFuso(dia, hora, fuso);
};

/** Na ficha do lançamento: a régua que vale, em que passo está e o que foi enviado. */
export async function verReguaDoLancamento(
  c: pg.PoolClient,
  lancamentoId: string,
): Promise<ReguaDoLancamento> {
  const l = await c.query<{
    situacao: string;
    tipo: string;
    contato_id: string | null;
    parada_em: Date | null;
    motivo: string | null;
    cobranca_id: string | null;
    vencimento: string | null;
    criada_em: Date | null;
  }>(
    `select l.situacao, l.tipo, l.contato_id, l.regua_parada_em as parada_em, l.regua_parada_motivo as motivo,
            cb.id as cobranca_id, to_char(cb.vencimento, 'YYYY-MM-DD') as vencimento, cb.criada_em
       from lancamentos_financeiros l
       left join lateral (select id, vencimento, criada_em from cobrancas cb
                           where cb.lancamento_id = l.id and cb.empresa_id = l.empresa_id
                             and cb.situacao in ('gerada', 'vista', 'vencida') and cb.link is not null
                           order by cb.criada_em desc limit 1) cb on true
      where l.id = $1 and l.empresa_id = empresa_ativa()`,
    [lancamentoId],
  );
  const x = l.rows[0];
  const vazio = (motivo: string | null): ReguaDoLancamento => ({
    situacao: "sem_regua",
    motivo,
    regua: null,
    passos: [],
    paradaEm: null,
  });
  if (!x || x.tipo !== "receita") return vazio(null);
  const regua = await reguaDoLancamento(c, lancamentoId);
  if (!regua) return vazio("a empresa não tem régua de cobrança");
  const fuso = await fusoDaEmpresa(c);
  const envios = await c.query<{
    dias: number;
    pulado: boolean;
    mensagem_id: string | null;
    email_id: string | null;
    de_fora: string | null;
    enviado_em: Date;
  }>(
    `select dias, pulado, mensagem_id, email_id, de_fora, enviado_em from envios_de_regua
      where empresa_id = empresa_ativa() and lancamento_id = $1 and ($2::uuid is null or cobranca_id = $2)
        and regua_id = $3`,
    [lancamentoId, x.cobranca_id, regua.id],
  );
  const daConta = await canaisDaConta(c, lancamentoId);
  const passos = x.vencimento
    ? regua.passos.map((p) => {
        const em = quandoSai(x.vencimento as string, p.dias, regua.hora, fuso);
        const e = envios.rows.find((v) => v.dias === p.dias);
        return {
          dias: p.dias,
          modo: p.modo,
          em: em.toISOString(),
          enviadoEm: e && !e.pulado ? e.enviado_em.toISOString() : null,
          mensagemId: e && !e.pulado ? e.mensagem_id : null,
          pulado: e?.pulado === true || (!e && x.criada_em !== null && em < x.criada_em),
          canais: p.canais?.length ? canaisEmOrdem(p.canais) : daConta,
          emailId: e && !e.pulado ? e.email_id : null,
          deFora: e && !e.pulado ? e.de_fora : null,
        };
      })
    : [];
  const base = {
    regua: { id: regua.id, nome: regua.nome },
    passos,
    paradaEm: x.parada_em?.toISOString() ?? null,
  };
  if (x.parada_em) return { ...base, situacao: "parada", motivo: x.motivo };
  if (x.situacao !== "em_aberto")
    return { ...base, situacao: "sem_regua", motivo: "a conta não está em aberto" };
  if (!x.contato_id) return { ...base, situacao: "sem_regua", motivo: "a conta não tem contato" };
  if (!x.cobranca_id) return { ...base, situacao: "sem_regua", motivo: "a conta não tem cobrança no Asaas" };
  if (!regua.ativa) return { ...base, situacao: "sem_regua", motivo: "a régua está desligada" };
  const terminou = passos.every((p) => p.enviadoEm || p.pulado);
  return { ...base, situacao: terminou ? "terminou" : "na_regua", motivo: null };
}

/** Para ou retoma a régua de um lançamento (retomar faz as respostas anteriores não contarem). */
export async function pararOuRetomarRegua(
  c: pg.PoolClient,
  lancamentoId: string,
  acao: "parar" | "retomar",
  agora = new Date(),
): Promise<void> {
  if (acao === "parar")
    await c.query(
      `update lancamentos_financeiros set regua_parada_em = $2, regua_parada_motivo = 'uma pessoa parou'
        where id = $1 and empresa_id = empresa_ativa() and regua_parada_em is null`,
      [lancamentoId, agora],
    );
  else
    await c.query(
      `update lancamentos_financeiros set regua_parada_em = null, regua_parada_motivo = null, regua_retomada_em = $2
        where id = $1 and empresa_id = empresa_ativa()`,
      [lancamentoId, agora],
    );
}

// ---------------------------------------------------------------------------------------------------------------
// A verificação a cada minuto

export interface OpcoesDaRegua {
  poolApp: pg.Pool;
  /** Leva a mensagem à fila de envio (o ritmo do número vale lá). */
  enviar(empresaId: string, mensagemId: string): Promise<void>;
  /** Acorda a execução do agente que escreve o lembrete. */
  acordar(empresaId: string, execucaoId: string): void;
  log: { error(obj: unknown, msg?: string): void };
}

export interface ResultadoDaRegua {
  enviados: number;
  pararam: number;
}

/** A verificação a cada minuto, nas empresas com régua ligada. Uma empresa com erro não para as outras. */
export async function cuidarDaReguaDeCobranca(
  o: OpcoesDaRegua,
  agora = new Date(),
): Promise<ResultadoDaRegua> {
  const total: ResultadoDaRegua = { enviados: 0, pararam: 0 };
  const empresas = await o.poolApp.query<{ empresa_id: string }>(
    "select empresa_id from empresas_com_regua()",
  );
  for (const { empresa_id } of empresas.rows) {
    try {
      const feito = await comEmpresa(o.poolApp, empresa_id, (c) => cuidarDaEmpresa(c, agora));
      for (const m of feito.mensagens)
        await o
          .enviar(empresa_id, m)
          .catch((erro) =>
            o.log.error(
              { erro, empresaId: empresa_id, mensagemId: m },
              "Régua: a mensagem não entrou na fila",
            ),
          );
      for (const e of feito.execucoes)
        try {
          o.acordar(empresa_id, e);
        } catch (erro) {
          o.log.error({ erro, empresaId: empresa_id, execucaoId: e }, "Régua: o agente não foi acordado");
        }
      // Um lembrete conta uma vez, mesmo saindo por mais de um canal.
      total.enviados += feito.lembretes;
      total.pararam += feito.pararam;
    } catch (erro) {
      o.log.error({ erro, empresaId: empresa_id }, "Régua: a verificação da empresa falhou");
    }
  }
  return total;
}

/** Quem recebe o aviso da régua parada: o responsável do lançamento, o do contrato ou quem cuida do financeiro. */
async function quemCuidaDaConta(c: pg.PoolClient, lancamentoId: string): Promise<string[]> {
  const r = await c.query<{ pessoa_id: string }>(
    `select v.pessoa_id from lancamentos_financeiros l
       left join contratos_financeiros k on k.id = l.contrato_id and k.empresa_id = l.empresa_id
       join vinculos v on v.empresa_id = l.empresa_id and v.situacao = 'ativo'
        and v.pessoa_id in (l.responsavel_id, k.responsavel_id)
      where l.id = $1 and l.empresa_id = empresa_ativa()
      order by (v.pessoa_id = l.responsavel_id) desc limit 1`,
    [lancamentoId],
  );
  return r.rows[0] ? [r.rows[0].pessoa_id] : await quemCuidaDoFinanceiro(c);
}

interface ConversaDoLembrete {
  id: string;
  canal_id: string;
  agente_id: string | null;
  agente_situacao: string | null;
  responsavel_id: string | null;
}

async function cuidarDaEmpresa(c: pg.PoolClient, agora: Date) {
  const mensagens: string[] = [];
  const execucoes: string[] = [];
  const emails: string[] = [];
  let lembretes = 0;
  let pararam = 0;
  const parar = async (lancamentoId: string, descricao: string, motivo: string, aviso: string | null) => {
    const r = await c.query(
      `update lancamentos_financeiros set regua_parada_em = $2, regua_parada_motivo = $3
        where id = $1 and empresa_id = empresa_ativa() and regua_parada_em is null`,
      [lancamentoId, agora, motivo],
    );
    if (!r.rowCount) return;
    pararam += 1;
    // Nada sem dono: o aviso chega sempre a alguém.
    if (aviso)
      for (const pessoaId of await quemCuidaDaConta(c, lancamentoId))
        await criarAviso(c, {
          pessoaId,
          tipo: "regua_parada",
          texto: `${aviso} A régua de cobrança de "${descricao}" parou; retome pela ficha da conta, se fizer sentido.`,
          link: `/financeiro/a-receber/${lancamentoId}`,
        });
  };

  // 1. O contato respondeu por qualquer canal depois do primeiro lembrete (e da retomada): para e avisa; se pediu para
  //    sair, não recebe mais nada.
  const respostas = await c.query<{
    id: string;
    descricao: string;
    contato_id: string;
    contato: string;
    textos: string[];
  }>(
    `select l.id, l.descricao, l.contato_id, k.nome as contato,
            array(select coalesce(m.texto, '') from mensagens_com_contatos m
                    join conversas_com_contatos cv on cv.id = m.conversa_id and cv.empresa_id = m.empresa_id
                   where cv.contato_id = l.contato_id and cv.empresa_id = l.empresa_id and m.direcao = 'chegou'
                     and m.recebida_em > greatest(e.desde, l.regua_retomada_em)
                   order by m.recebida_em desc limit 20) as textos
       from lancamentos_financeiros l
       join contatos k on k.id = l.contato_id and k.empresa_id = l.empresa_id
       join lateral (select min(e.enviado_em) as desde from envios_de_regua e
                      where e.lancamento_id = l.id and e.empresa_id = l.empresa_id and not e.pulado) e on e.desde is not null
      where l.empresa_id = empresa_ativa() and l.tipo = 'receita' and l.situacao = 'em_aberto'
        and l.regua_parada_em is null
        and exists (select 1 from mensagens_com_contatos m
                      join conversas_com_contatos cv on cv.id = m.conversa_id and cv.empresa_id = m.empresa_id
                     where cv.contato_id = l.contato_id and cv.empresa_id = l.empresa_id and m.direcao = 'chegou'
                       and m.recebida_em > greatest(e.desde, l.regua_retomada_em))
      for update of l skip locked`,
  );
  for (const r of respostas.rows) {
    if (r.textos.some(pediuParaSair)) {
      await c.query(
        "update contatos set sem_mensagens_automaticas_em = $2 where id = $1 and empresa_id = empresa_ativa()",
        [r.contato_id, agora],
      );
      await parar(
        r.id,
        r.descricao,
        "o contato pediu para não receber mais mensagens",
        `${r.contato} pediu para não receber mais mensagens automáticas.`,
      );
      continue;
    }
    await parar(
      r.id,
      r.descricao,
      "o contato respondeu",
      `${r.contato} respondeu a um lembrete da cobrança.`,
    );
  }

  // 2. As contas com lembrete na hora: em aberto, com contato, com a cobrança em andamento no Asaas e a régua ligada.
  const fuso = await fusoDaEmpresa(c);
  const hoje = diaNoFuso(agora, fuso);
  const contas = await c.query<{
    id: string;
    descricao: string;
    moeda: Moeda;
    contato_id: string;
    contato: string;
    sem: Date | null;
    cobranca_id: string;
    link: string;
    valor: string;
    vencimento: string;
    criada_em: Date;
    regua_id: string;
  }>(
    `select l.id, l.descricao, cb.moeda, l.contato_id, k.nome as contato, k.sem_mensagens_automaticas_em as sem,
            cb.id as cobranca_id, cb.link, cb.valor_centavos as valor, to_char(cb.vencimento, 'YYYY-MM-DD') as vencimento,
            cb.criada_em, r.id as regua_id
       from lancamentos_financeiros l
       join contatos k on k.id = l.contato_id and k.empresa_id = l.empresa_id
       join cobrancas cb on cb.lancamento_id = l.id and cb.empresa_id = l.empresa_id
        and cb.situacao in ('gerada', 'vista', 'vencida') and cb.link is not null
       left join contratos_financeiros kt on kt.id = l.contrato_id and kt.empresa_id = l.empresa_id
       join reguas_de_cobranca r on r.empresa_id = l.empresa_id and r.ativa
        and r.id = coalesce(kt.regua_id, (select id from reguas_de_cobranca where empresa_id = l.empresa_id and padrao))
      where l.empresa_id = empresa_ativa() and l.tipo = 'receita' and l.situacao = 'em_aberto'
        and l.regua_parada_em is null
        and cb.vencimento between $1::date - 61 and $1::date + 31
      order by cb.vencimento limit 500
      for update of l skip locked`,
    [hoje],
  );
  if (contas.rows.length === 0) return { mensagens, execucoes, emails, lembretes, pararam };
  // M10-14: as regras da cobrança (silêncio, dias da semana e limite), separadas das de vendas.
  const regras = await buscarRegrasDaCobranca(c);
  const podeMandar = reguaPodeMandar(regras, fuso, agora);
  const parada = await haParadaAtiva(c);
  const reguas = new Map<string, DaRegua>();
  for (const x of contas.rows) {
    let regua = reguas.get(x.regua_id);
    if (!regua) {
      regua = (await reguaDoLancamento(c, x.id)) ?? undefined;
      if (!regua || regua.id !== x.regua_id) continue;
      reguas.set(x.regua_id, regua);
    }
    const ja = await c.query<{ dias: number; pulado: boolean; enviado_em: Date }>(
      `select dias, pulado, enviado_em from envios_de_regua
        where empresa_id = empresa_ativa() and cobranca_id = $1 and regua_id = $2`,
      [x.cobranca_id, regua.id],
    );
    const feitos = new Set(ja.rows.map((e) => e.dias));
    const ultimoFeito = Math.max(-Infinity, ...feitos);
    // Os passos na hora: depois da cobrança gerada (ela já foi ao cliente), depois do último que saiu, e ainda não
    // feitos. Se a régua ficou para trás, sai só o mais recente; os outros ficam de fora.
    const devidos = regua.passos.filter((p) => {
      const em = quandoSai(x.vencimento, p.dias, regua.hora, fuso);
      return em <= agora && em >= x.criada_em && p.dias > ultimoFeito && !feitos.has(p.dias);
    });
    const passo = devidos.at(-1);
    if (!passo) continue;
    if (x.sem) {
      await parar(x.id, x.descricao, "o contato pediu para não receber mensagens automáticas", null);
      continue;
    }
    if (!podeMandar) continue;
    // A trava: no máximo um lembrete por cobrança por dia (no fuso da empresa).
    if (ja.rows.some((e) => !e.pulado && diaNoFuso(e.enviado_em, fuso) === hoje)) continue;
    if ((await lembretesDaReguaNaSemana(c, x.contato_id, agora)) >= regras.limitePorSemana) continue;
    // Os canais do passo, ou os da cobrança (contrato, funil do negócio ou empresa).
    const canais = passo.canais?.length ? canaisEmOrdem(passo.canais) : await canaisDaConta(c, x.id);
    const deFora: string[] = [];
    // WhatsApp: a conversa mais recente do contato num canal ligado (WhatsApp conectado) ou no chat do site, e o
    // agente que escreve: o especialista que atende a conversa, se ligado; senão, o agente do canal.
    let conversa: ConversaDoLembrete | null = null;
    if (canais.includes("whatsapp")) {
      const cv = await c.query<ConversaDoLembrete>(
        `select cv.id, cn.id as canal_id, a.id as agente_id, a.situacao as agente_situacao, a.responsavel_id
           from conversas_com_contatos cv
           join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
           left join agentes ea on ea.id = cv.agente_atual_id and ea.empresa_id = cv.empresa_id
           left join agentes a on a.id = case when ea.situacao = 'ativo' then cv.agente_atual_id else agente_geral_do_canal(cn.id) end
                              and a.empresa_id = cn.empresa_id
          where cv.empresa_id = empresa_ativa() and cv.contato_id = $1 and (cn.provedor = 'site' or cn.situacao = 'conectado')
          order by coalesce(cv.ultima_mensagem_em, cv.aberta_em) desc limit 1`,
        [x.contato_id],
      );
      conversa = cv.rows[0] ?? null;
      if (!conversa)
        deFora.push("WhatsApp: o contato não tem conversa num canal ligado (WhatsApp ou chat do site)");
      else if (
        passo.modo === "agente" &&
        (!conversa.agente_id || conversa.agente_situacao !== "ativo" || !conversa.responsavel_id)
      ) {
        deFora.push("WhatsApp: o canal da conversa não tem um agente ligado para escrever o lembrete");
        conversa = null;
      }
    }
    const comEmail = canais.includes("email") && (await emailDoContato(c, x.contato_id)) !== null;
    if (canais.includes("email") && !comEmail) deFora.push("E-mail: o contato não tem e-mail");
    // Nenhum canal serviu: a régua para e avisa quem cuida da conta.
    if (!conversa && !comEmail) {
      const unico = deFora.length === 1 ? (deFora[0] as string).replace(/^[^:]+: /, "") : null;
      await parar(
        x.id,
        x.descricao,
        unico ?? deFora.join("; ").slice(0, 300),
        `O lembrete para ${x.contato} não saiu: ${deFora.map((d) => d.replace(/^([^:]+): /, "$1, ")).join("; ")}.`,
      );
      continue;
    }
    const dados = {
      nome: x.contato.trim().split(/\s+/)[0] ?? "",
      valor: dinheiroParaMostrar(Number(x.valor), x.moeda),
      vencimento: x.vencimento.split("-").reverse().join("/"),
      link: x.link,
    };
    let mensagemId: string | null = null;
    let execucaoId: string | null = null;
    if (conversa && passo.modo === "agente") {
      // O agente do canal escreve pela orientação (com os agentes parados, o lembrete espera a próxima volta).
      if (parada) continue;
      const orientacao = `${passo.texto}

Dados da cobrança: cliente ${dados.nome}; valor ${dados.valor}; vencimento ${dados.vencimento}; link para pagar ${dados.link}`;
      const e = await c.query<{ id: string }>(
        `insert into execucoes_de_agente (empresa_id, agente_id, pedido_por, origem, conversa_com_contato_id,
           leu_texto_de_outros, tipo_de_atendimento, instrucoes)
         values (empresa_ativa(), $1, $2, 'atendimento', $3, true, 'regua', $4)
         on conflict (conversa_com_contato_id) where situacao = 'na_fila' do nothing
         returning id`,
        [conversa.agente_id, conversa.responsavel_id, conversa.id, orientacao],
      );
      // Já há uma execução esperando (o contato escreveu): a resposta dele para a régua na próxima volta.
      execucaoId = e.rows[0]?.id ?? null;
      if (!execucaoId) continue;
      execucoes.push(execucaoId);
    } else if (conversa) {
      const m = await c.query<{ id: string }>(
        `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, entrega)
         values (empresa_ativa(), $1, $2, 'saiu', 'sistema', 'texto', $3, 'pendente') returning id`,
        [conversa.id, conversa.canal_id, textoDoPasso(passo.texto, dados)],
      );
      mensagemId = m.rows[0]?.id as string;
      // Como um envio da empresa: a conversa espera o cliente.
      await c.query(
        `update conversas_com_contatos set ultimo_a_responder = 'agente', ultima_mensagem_em = $2,
                situacao = 'esperando_cliente'
          where id = $1 and empresa_id = empresa_ativa()`,
        [conversa.id, agora],
      );
      mensagens.push(mensagemId);
    }
    // E-mail: o assunto fixo e o texto do passo (no passo do agente, o texto sugerido para o mesmo momento).
    const emailId = comEmail
      ? await agendarLembreteDaRegua(c, {
          contatoId: x.contato_id,
          lancamentoId: x.id,
          assunto: assuntoDoLembrete(dados, passo.dias),
          texto: textoDoPasso(
            passo.modo === "texto" ? passo.texto : textoDoLembretePorEmail(passo.dias),
            dados,
          ),
        })
      : null;
    if (emailId) emails.push(emailId);
    for (const p of devidos.slice(0, -1))
      await c.query(
        `insert into envios_de_regua (empresa_id, regua_id, lancamento_id, cobranca_id, contato_id, dias, pulado, enviado_em)
         values (empresa_ativa(), $1, $2, $3, $4, $5, true, $6) on conflict do nothing`,
        [regua.id, x.id, x.cobranca_id, x.contato_id, p.dias, agora],
      );
    await c.query(
      `insert into envios_de_regua (empresa_id, regua_id, lancamento_id, cobranca_id, contato_id, dias, mensagem_id,
         execucao_id, email_id, de_fora, enviado_em)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        regua.id,
        x.id,
        x.cobranca_id,
        x.contato_id,
        passo.dias,
        mensagemId,
        execucaoId,
        emailId,
        deFora.length ? deFora.join("; ").slice(0, 300) : null,
        agora,
      ],
    );
    lembretes += 1;
  }
  return { mensagens, execucoes, emails, lembretes, pararam };
}
