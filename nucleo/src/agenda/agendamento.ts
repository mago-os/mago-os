/**
 * O link de agendamento (M13-05, decisão 0156). O link da pessoa e o link de uma reunião mostram os horários livres
 * (expediente, feriados, ausências e compromissos de todos, com a antecedência, o intervalo e o limite por dia), e a
 * marcação cria o evento da M13-04 com o cliente dentro. A confirmação trava as agendas de quem atende, lê o Google na
 * hora e confere de novo, para dois clientes nunca pegarem o mesmo horário (item 7).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  DIAS_DO_LINK_DE_REUNIAO,
  DIAS_POR_PAGINA_DO_LINK,
  type HorariosLivres,
  type LinkDeReuniao,
  MARCACOES_FUTURAS_POR_EMAIL,
  MARCACOES_POR_ENDERECO_POR_HORA,
  type MarcacaoFeita,
  type MeuLinkDeAgendamento,
  PASSO_DO_LINK_EM_MINUTOS,
  type PaginaDoAgendamento,
  type PedidoDeLinkDeReuniao,
  type PedidoDeMarcacao,
  type PedidoDoMeuLink,
  REGRAS_PADRAO_DO_LINK,
  type RegrasDoLink,
} from "@mago-os/contratos";
import type pg from "pg";
import { diaNoFuso, momentoNoFuso } from "../rotinas/horarios.ts";
import { avisarResponsavel } from "./contatos-do-evento.ts";
import { quandoParaOContato } from "./email-do-evento.ts";
import {
  avisoDoHorario,
  type Disponibilidade,
  disponibilidades,
  feriadosEntre,
  horaNoFuso,
  type Ocupado,
} from "./expediente.ts";
import { somarDias } from "./ocorrencias.ts";
import {
  avisarPessoas,
  criarEvento,
  editarEvento,
  eventoPorId,
  fusoDaPessoa,
  listarAgenda,
  RecusaDaAgenda,
} from "./servico.ts";

// ------------------------------------------------------------------------------------------------ o código do link

const FORMATO_DO_CODIGO = /^[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/;
const assinatura = (segredo: string, chave: string) =>
  createHmac("sha256", segredo).update(`link-de-agendamento:${chave}`).digest("base64url");

/** O código do link de uma chave (uuid): a chave sem os hífens, um ponto e a assinatura do servidor. */
export function codigoDoLink(segredo: string, chave: string): string {
  const semHifens = chave.replace(/-/g, "").toLowerCase();
  return `${semHifens}.${assinatura(segredo, semHifens)}`;
}

/** A chave (uuid) do código, se a assinatura confere. */
export function chaveDoCodigoDoLink(segredo: string, codigo: string): string | null {
  if (!FORMATO_DO_CODIGO.test(codigo)) return null;
  const [chave, assinado] = codigo.split(".") as [string, string];
  const esperado = Buffer.from(assinatura(segredo, chave));
  const recebido = Buffer.from(assinado);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) return null;
  return `${chave.slice(0, 8)}-${chave.slice(8, 12)}-${chave.slice(12, 16)}-${chave.slice(16, 20)}-${chave.slice(20)}`;
}

export interface OpcoesDoAgendamento {
  urlPublica: string;
  segredo: string;
}

/** O endereço do link: /agendar/<empresa>/<apelido> (o da pessoa, quando a empresa tem endereço) ou com o código. */
export function urlDoLink(
  o: OpcoesDoAgendamento,
  l: { chave: string; tipo: "pessoa" | "reuniao"; apelido: string | null },
  enderecoDaEmpresa: string | null,
): string {
  return l.tipo === "pessoa" && l.apelido && enderecoDaEmpresa
    ? `${o.urlPublica}/agendar/${enderecoDaEmpresa}/${l.apelido}`
    : `${o.urlPublica}/agendar/${codigoDoLink(o.segredo, l.chave)}`;
}

// ------------------------------------------------------------------------------------------------ funções puras

/**
 * Os horários livres de um link, dia a dia no fuso de quem olha: passos de 30 minutos, depois da antecedência, até o
 * último dia do link, com todos no expediente (sem feriado nem ausência) e sem compromisso de ninguém (com o intervalo
 * antes e depois de cada um). O limite por dia conta, no dia de quem atende, as reuniões já marcadas pelo link.
 */
export function horariosDoLink(d: {
  pessoas: Disponibilidade[];
  feriados: Map<string, string>;
  ocupados: Ocupado[];
  regras: RegrasDoLink;
  fuso: string;
  /** O fuso de quem atende (o dia do limite). */
  fusoDoDono: string;
  /** Reuniões já marcadas pelo link, por dia de quem atende. */
  marcadasNoDia: Map<string, number>;
  de: string;
  ate: string;
  /** O último momento em que uma reunião pode começar. */
  ultimoInicio: Date;
  agora: Date;
}): { dia: string; horarios: { hora: string; inicio: Date; fim: Date }[] }[] {
  const cedo = d.agora.getTime() + d.regras.antecedenciaEmMinutos * 60_000;
  const folga = d.regras.intervaloEmMinutos * 60_000;
  const saida: { dia: string; horarios: { hora: string; inicio: Date; fim: Date }[] }[] = [];
  for (let dia = d.de; dia <= d.ate; dia = somarDias(dia, 1)) {
    const horarios: { hora: string; inicio: Date; fim: Date }[] = [];
    for (let m = 0; m + d.regras.duracaoEmMinutos <= 24 * 60; m += PASSO_DO_LINK_EM_MINUTOS) {
      const hora = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      const inicio = momentoNoFuso(dia, hora, d.fuso);
      if (diaNoFuso(inicio, d.fuso) !== dia || horaNoFuso(inicio, d.fuso) !== hora) continue;
      if (inicio.getTime() < cedo || inicio.getTime() > d.ultimoInicio.getTime()) continue;
      const fim = new Date(inicio.getTime() + d.regras.duracaoEmMinutos * 60_000);
      if (d.regras.limitePorDia !== null) {
        const diaDoDono = diaNoFuso(inicio, d.fusoDoDono);
        if ((d.marcadasNoDia.get(diaDoDono) ?? 0) >= d.regras.limitePorDia) continue;
      }
      const todos = d.pessoas.every(
        (p) =>
          avisoDoHorario(p, d.feriados, inicio, fim) === null &&
          !d.ocupados.some(
            (o) =>
              o.pessoaId === p.pessoaId && o.de - folga < fim.getTime() && o.ate + folga > inicio.getTime(),
          ),
      );
      if (todos) horarios.push({ hora, inicio, fim });
    }
    saida.push({ dia, horarios });
  }
  return saida;
}

/** O apelido a partir do nome: minúsculas sem acento, com hífen (ex.: "Ana Souza" vira "ana-souza"). */
export function apelidoDoNome(nome: string): string {
  const a = nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 34)
    .replace(/-+$/g, "");
  return a || "agenda";
}

// ------------------------------------------------------------------------------------------------ banco

interface LinhaDoLink {
  id: string;
  tipo: "pessoa" | "reuniao";
  pessoa_id: string;
  chave: string;
  apelido: string | null;
  ligado: boolean;
  titulo: string;
  boas_vindas: string | null;
  duracao_em_minutos: number;
  antecedencia_em_minutos: number;
  intervalo_em_minutos: number;
  limite_por_dia: number | null;
  dias_a_frente: number;
  participantes: string[];
  local: string | null;
  link: string | null;
  negocio_id: string | null;
  chamado_id: string | null;
  vence_em: Date | null;
  evento_id: string | null;
  criado_em: Date;
}

const COLUNAS_DO_LINK = `id, tipo, pessoa_id, chave, apelido, ligado, titulo, boas_vindas, duracao_em_minutos,
  antecedencia_em_minutos, intervalo_em_minutos, limite_por_dia, dias_a_frente, participantes, local, link, negocio_id,
  chamado_id, vence_em, evento_id, criado_em`;

const regrasDe = (l: LinhaDoLink): RegrasDoLink => ({
  duracaoEmMinutos: l.duracao_em_minutos,
  antecedenciaEmMinutos: l.antecedencia_em_minutos,
  intervaloEmMinutos: l.intervalo_em_minutos,
  limitePorDia: l.limite_por_dia,
  diasAFrente: l.dias_a_frente,
});

async function lerLink(c: pg.PoolClient, id: string): Promise<LinhaDoLink | null> {
  const r = await c.query<LinhaDoLink>(
    `select ${COLUNAS_DO_LINK} from links_de_agendamento where id = $1 and empresa_id = empresa_ativa()`,
    [id],
  );
  return r.rows[0] ?? null;
}

async function enderecoDaEmpresa(c: pg.PoolClient): Promise<string | null> {
  const r = await c.query<{ endereco: string | null }>(
    "select endereco from centrais_de_ajuda where empresa_id = empresa_ativa()",
  );
  return r.rows[0]?.endereco ?? null;
}

/** O link da pessoa; nasce desligado, com os valores padrão e o apelido do nome (com número, se já houver). */
async function garantirLinkDaPessoa(c: pg.PoolClient, pessoaId: string): Promise<LinhaDoLink> {
  const r = await c.query<{ id: string }>(
    "select id from links_de_agendamento where empresa_id = empresa_ativa() and pessoa_id = $1 and tipo = 'pessoa'",
    [pessoaId],
  );
  if (r.rows[0]) return (await lerLink(c, r.rows[0].id)) as LinhaDoLink;
  const nome =
    (await c.query<{ nome: string }>("select nome from pessoas where id = $1", [pessoaId])).rows[0]?.nome ??
    "";
  const base = apelidoDoNome(nome);
  for (let n = 1; n <= 50; n++) {
    const apelido = n === 1 ? base : `${base}-${n}`;
    const feito = await c.query<{ id: string }>(
      `insert into links_de_agendamento (empresa_id, tipo, pessoa_id, apelido, ligado, titulo, duracao_em_minutos,
                                         antecedencia_em_minutos, intervalo_em_minutos, limite_por_dia, dias_a_frente,
                                         criado_por)
       values (empresa_ativa(), 'pessoa', $1, $2, false, $3, $4, $5, $6, $7, $8, $1)
       on conflict do nothing returning id`,
      [
        pessoaId,
        apelido,
        `Reunião com ${nome.trim().split(/\s+/)[0] || "a equipe"}`.slice(0, 200),
        REGRAS_PADRAO_DO_LINK.duracaoEmMinutos,
        REGRAS_PADRAO_DO_LINK.antecedenciaEmMinutos,
        REGRAS_PADRAO_DO_LINK.intervaloEmMinutos,
        REGRAS_PADRAO_DO_LINK.limitePorDia,
        REGRAS_PADRAO_DO_LINK.diasAFrente,
      ],
    );
    if (feito.rows[0]) return (await lerLink(c, feito.rows[0].id)) as LinhaDoLink;
    // Outro pedido da mesma pessoa criou ao mesmo tempo: usa o dele.
    const dela = await c.query<{ id: string }>(
      "select id from links_de_agendamento where empresa_id = empresa_ativa() and pessoa_id = $1 and tipo = 'pessoa'",
      [pessoaId],
    );
    if (dela.rows[0]) return (await lerLink(c, dela.rows[0].id)) as LinhaDoLink;
  }
  throw new RecusaDaAgenda("Não deu para escolher um apelido para o link.");
}

function paraMeuLink(o: OpcoesDoAgendamento, l: LinhaDoLink, endereco: string | null): MeuLinkDeAgendamento {
  return {
    id: l.id,
    ligado: l.ligado,
    apelido: l.apelido as string,
    titulo: l.titulo,
    boasVindas: l.boas_vindas,
    local: l.local,
    link: l.link,
    regras: regrasDe(l),
    url: urlDoLink(o, l, endereco),
    enderecoDaEmpresa: endereco,
  };
}

/** O link da própria pessoa (criado na primeira vez, desligado). */
export async function meuLink(
  c: pg.PoolClient,
  o: OpcoesDoAgendamento,
  pessoaId: string,
): Promise<MeuLinkDeAgendamento> {
  return paraMeuLink(o, await garantirLinkDaPessoa(c, pessoaId), await enderecoDaEmpresa(c));
}

/** Muda o próprio link (só os campos que vierem). O apelido é único na empresa. */
export async function mudarMeuLink(
  c: pg.PoolClient,
  o: OpcoesDoAgendamento,
  pessoaId: string,
  p: PedidoDoMeuLink,
): Promise<MeuLinkDeAgendamento> {
  const l = await garantirLinkDaPessoa(c, pessoaId);
  if (p.apelido && p.apelido !== l.apelido) {
    const usado = await c.query(
      "select 1 from links_de_agendamento where empresa_id = empresa_ativa() and tipo = 'pessoa' and apelido = $1",
      [p.apelido],
    );
    if (usado.rowCount) throw new RecusaDaAgenda("Esse apelido já é de outra pessoa da empresa.");
  }
  const v = <T>(novo: T | undefined, antigo: T): T => (novo === undefined ? antigo : novo);
  await c.query(
    `update links_de_agendamento set ligado = $2, apelido = $3, titulo = $4, boas_vindas = $5, local = $6, link = $7,
            duracao_em_minutos = $8, antecedencia_em_minutos = $9, intervalo_em_minutos = $10, limite_por_dia = $11,
            dias_a_frente = $12, mudado_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [
      l.id,
      v(p.ligado, l.ligado),
      v(p.apelido, l.apelido),
      v(p.titulo?.trim(), l.titulo),
      v(p.boasVindas === undefined ? undefined : p.boasVindas?.trim() || null, l.boas_vindas),
      v(p.local === undefined ? undefined : p.local?.trim() || null, l.local),
      v(p.link === undefined ? undefined : p.link?.trim() || null, l.link),
      v(p.duracaoEmMinutos, l.duracao_em_minutos),
      v(p.antecedenciaEmMinutos, l.antecedencia_em_minutos),
      v(p.intervaloEmMinutos, l.intervalo_em_minutos),
      v(p.limitePorDia, l.limite_por_dia),
      v(p.diasAFrente, l.dias_a_frente),
    ],
  );
  return meuLink(c, o, pessoaId);
}

/** O link da pessoa, se está ligado (para os agentes mandarem): o endereço e a duração. */
export async function linkLigadoDaPessoa(
  c: pg.PoolClient,
  o: OpcoesDoAgendamento,
  pessoaId: string,
): Promise<{ url: string; titulo: string; duracaoEmMinutos: number } | null> {
  const r = await c.query<{ id: string }>(
    `select l.id from links_de_agendamento l
       join vinculos v on v.empresa_id = l.empresa_id and v.pessoa_id = l.pessoa_id and v.situacao = 'ativo'
      where l.empresa_id = empresa_ativa() and l.pessoa_id = $1 and l.tipo = 'pessoa' and l.ligado`,
    [pessoaId],
  );
  const l = r.rows[0] ? await lerLink(c, r.rows[0].id) : null;
  if (!l) return null;
  return {
    url: urlDoLink(o, l, await enderecoDaEmpresa(c)),
    titulo: l.titulo,
    duracaoEmMinutos: l.duracao_em_minutos,
  };
}

function paraLinkDeReuniao(o: OpcoesDoAgendamento, l: LinhaDoLink): LinkDeReuniao {
  return {
    id: l.id,
    titulo: l.titulo,
    duracaoEmMinutos: l.duracao_em_minutos,
    participantes: [l.pessoa_id, ...l.participantes.filter((x) => x !== l.pessoa_id)],
    url: urlDoLink(o, l, null),
    venceEm: (l.vence_em as Date).toISOString(),
    eventoId: l.evento_id,
  };
}

/**
 * O link de uma reunião: quem cria atende (e fica responsável pela reunião), as outras pessoas entram como
 * participantes. Vale para uma marcação só e vence em 14 dias. As regras de antecedência e intervalo são as do link
 * de quem cria (ou as padrão), sem limite por dia.
 */
export async function criarLinkDeReuniao(
  c: pg.PoolClient,
  o: OpcoesDoAgendamento,
  autor: { pessoaId: string; agenteId?: string | null },
  p: PedidoDeLinkDeReuniao,
  agora = new Date(),
): Promise<LinkDeReuniao> {
  const outros = (p.participantes ?? []).filter((x) => x !== autor.pessoaId);
  const hoje = diaNoFuso(agora, "UTC");
  const ativos = await disponibilidades(c, [autor.pessoaId, ...outros], hoje, hoje);
  if (ativos.size !== outros.length + 1)
    throw new RecusaDaAgenda("Os participantes são pessoas ativas da empresa.");
  if (p.negocioId) {
    const n = await c.query("select 1 from negocios where id = $1 and empresa_id = empresa_ativa()", [
      p.negocioId,
    ]);
    if (!n.rowCount) throw new RecusaDaAgenda("Esse negócio não existe.");
  }
  if (p.chamadoId) {
    const n = await c.query("select 1 from chamados where id = $1 and empresa_id = empresa_ativa()", [
      p.chamadoId,
    ]);
    if (!n.rowCount) throw new RecusaDaAgenda("Esse chamado não existe.");
  }
  const dele = await c.query<{ antecedencia_em_minutos: number; intervalo_em_minutos: number }>(
    `select antecedencia_em_minutos, intervalo_em_minutos from links_de_agendamento
      where empresa_id = empresa_ativa() and pessoa_id = $1 and tipo = 'pessoa'`,
    [autor.pessoaId],
  );
  const r = await c.query<{ id: string }>(
    `insert into links_de_agendamento (empresa_id, tipo, pessoa_id, titulo, duracao_em_minutos,
                                       antecedencia_em_minutos, intervalo_em_minutos, limite_por_dia, dias_a_frente,
                                       participantes, local, link, negocio_id, chamado_id, vence_em, criado_por,
                                       criado_por_agente_id)
     values (empresa_ativa(), 'reuniao', $1, $2, $3, $4, $5, null, $6, $7, $8, $9, $10, $11, $12, $1, $13)
     returning id`,
    [
      autor.pessoaId,
      p.titulo.trim(),
      p.duracaoEmMinutos,
      dele.rows[0]?.antecedencia_em_minutos ?? REGRAS_PADRAO_DO_LINK.antecedenciaEmMinutos,
      dele.rows[0]?.intervalo_em_minutos ?? REGRAS_PADRAO_DO_LINK.intervaloEmMinutos,
      DIAS_DO_LINK_DE_REUNIAO,
      outros,
      p.local?.trim() || null,
      p.link?.trim() || null,
      p.negocioId ?? null,
      p.chamadoId ?? null,
      new Date(agora.getTime() + DIAS_DO_LINK_DE_REUNIAO * 86_400_000),
      autor.agenteId ?? null,
    ],
  );
  return paraLinkDeReuniao(o, (await lerLink(c, (r.rows[0] as { id: string }).id)) as LinhaDoLink);
}

/** Os links de reunião ainda abertos de um negócio ou de um chamado (para a tela mostrar e copiar). */
export async function linksDeReuniaoDe(
  c: pg.PoolClient,
  o: OpcoesDoAgendamento,
  de: { negocioId?: string; chamadoId?: string },
): Promise<LinkDeReuniao[]> {
  const r = await c.query<LinhaDoLink>(
    `select ${COLUNAS_DO_LINK} from links_de_agendamento
      where empresa_id = empresa_ativa() and tipo = 'reuniao' and vence_em > now() and evento_id is null
        and (negocio_id = $1 or chamado_id = $2) order by criado_em desc limit 20`,
    [de.negocioId ?? null, de.chamadoId ?? null],
  );
  return r.rows.map((l) => paraLinkDeReuniao(o, l));
}

// ------------------------------------------------------------------------------------------------ a página pública

/** A empresa e o link de um código, ou do endereço da empresa e do apelido. */
export async function linkDoCodigo(
  poolApp: pg.Pool,
  segredo: string,
  codigo: string,
): Promise<{ empresaId: string; linkId: string } | null> {
  const chave = chaveDoCodigoDoLink(segredo, codigo);
  if (!chave) return null;
  const r = await poolApp.query<{ empresa_id: string; link_id: string }>(
    "select empresa_id, link_id from link_de_agendamento_da_chave($1)",
    [chave],
  );
  const l = r.rows[0];
  return l ? { empresaId: l.empresa_id, linkId: l.link_id } : null;
}

export async function linkDoEndereco(
  poolApp: pg.Pool,
  endereco: string,
  apelido: string,
): Promise<{ empresaId: string; linkId: string } | null> {
  const r = await poolApp.query<{ empresa_id: string; link_id: string }>(
    "select empresa_id, link_id from link_de_agendamento_do_endereco($1, $2)",
    [endereco, apelido],
  );
  const l = r.rows[0];
  return l ? { empresaId: l.empresa_id, linkId: l.link_id } : null;
}

function situacaoDo(l: LinhaDoLink, agora: Date): PaginaDoAgendamento["situacao"] {
  if (l.tipo === "reuniao") {
    if (l.evento_id) return "usado";
    if ((l.vence_em as Date).getTime() <= agora.getTime()) return "vencido";
    return "aberto";
  }
  return l.ligado ? "aberto" : "desligado";
}

/** As pessoas do link (quem atende primeiro), só as ativas. */
async function pessoasDoLink(c: pg.PoolClient, l: LinhaDoLink): Promise<{ id: string; nome: string }[]> {
  const ids = [l.pessoa_id, ...l.participantes.filter((x) => x !== l.pessoa_id)];
  const r = await c.query<{ id: string; nome: string }>(
    `select p.id, p.nome from pessoas p join vinculos v on v.pessoa_id = p.id and v.empresa_id = empresa_ativa()
      where p.id = any($1::uuid[]) and v.situacao = 'ativo'`,
    [ids],
  );
  return ids.flatMap((id) => r.rows.filter((x) => x.id === id));
}

export async function paginaDoLink(
  c: pg.PoolClient,
  o: OpcoesDoAgendamento,
  linkId: string,
  agora = new Date(),
): Promise<PaginaDoAgendamento | null> {
  const l = await lerLink(c, linkId);
  if (!l) return null;
  const pessoas = await pessoasDoLink(c, l);
  // Quem atende saiu da empresa: o link para.
  const atende = pessoas[0]?.id === l.pessoa_id;
  const e = await c.query<{ nome: string; tem_logo: boolean }>(
    `select m.nome, exists (select 1 from logos_de_empresa g where g.empresa_id = m.id) as tem_logo
       from empresas m where m.id = empresa_ativa()`,
  );
  return {
    codigo: codigoDoLink(o.segredo, l.chave),
    empresa: e.rows[0]?.nome ?? "",
    temLogo: e.rows[0]?.tem_logo ?? false,
    titulo: l.titulo,
    boasVindas: l.boas_vindas,
    comQuem: pessoas.map((p) => p.nome.trim().split(/\s+/)[0] ?? p.nome),
    duracaoEmMinutos: l.duracao_em_minutos,
    diasAFrente: l.dias_a_frente,
    situacao: atende ? situacaoDo(l, agora) : "desligado",
  };
}

interface Janela {
  regras: RegrasDoLink;
  pessoas: string[];
  dono: string;
  /** As reuniões a contar no limite por dia (as do link). */
  linkId: string | null;
  /** O evento que está sendo remarcado (não conta como compromisso). */
  semOEvento: string | null;
  /** O último momento em que uma reunião pode começar. */
  ultimoInicio: Date;
}

async function livresNaJanela(
  c: pg.PoolClient,
  j: Janela,
  pedido: { de?: string | undefined; fuso: string },
  agora: Date,
): Promise<HorariosLivres> {
  const hoje = diaNoFuso(agora, pedido.fuso);
  const ultimoDia = diaNoFuso(j.ultimoInicio, pedido.fuso);
  const de = pedido.de && pedido.de > hoje ? pedido.de : hoje;
  const ateDaPagina = somarDias(de, DIAS_POR_PAGINA_DO_LINK - 1);
  const ate = ateDaPagina < ultimoDia ? ateDaPagina : ultimoDia;
  if (ate < de) return { fuso: pedido.fuso, de, ate: de, dias: [], temMais: false, primeiroDia: null };
  // Lê até o fim do link, para saber se há mais dias livres e qual é o primeiro.
  const pessoas = await disponibilidades(c, j.pessoas, somarDias(hoje, -1), somarDias(ultimoDia, 1));
  if (pessoas.size !== j.pessoas.length)
    return { fuso: pedido.fuso, de, ate, dias: [], temMais: false, primeiroDia: null };
  const feriados = await feriadosEntre(c, somarDias(hoje, -1), somarDias(ultimoDia, 1));
  const ocorrencias = await listarAgenda(c, [{ pessoaId: j.dono, alcance: "tudo", areas: [] }], {
    de: somarDias(hoje, -1),
    ate: somarDias(ultimoDia, 1),
    pessoas: j.pessoas,
    fuso: pedido.fuso,
  });
  const ocupados: Ocupado[] = ocorrencias
    .filter((x) => x.eventoId !== j.semOEvento && !x.ausencia)
    .flatMap((x) =>
      x.pessoas.map((pessoaId) => ({ pessoaId, de: Date.parse(x.inicioEm), ate: Date.parse(x.fimEm) })),
    );
  const fusoDoDono = pessoas.get(j.dono)?.fuso ?? pedido.fuso;
  const marcadasNoDia = new Map<string, number>();
  if (j.linkId && j.regras.limitePorDia !== null) {
    const r = await c.query<{ inicio_em: Date }>(
      `select inicio_em from eventos where empresa_id = empresa_ativa() and link_de_agendamento_id = $1
          and situacao = 'marcado' and inicio_em >= $2 and id is distinct from $3`,
      [j.linkId, new Date(agora.getTime() - 86_400_000), j.semOEvento],
    );
    for (const x of r.rows) {
      const dia = diaNoFuso(x.inicio_em, fusoDoDono);
      marcadasNoDia.set(dia, (marcadasNoDia.get(dia) ?? 0) + 1);
    }
  }
  const todos = horariosDoLink({
    pessoas: [...pessoas.values()],
    feriados,
    ocupados,
    regras: j.regras,
    fuso: pedido.fuso,
    fusoDoDono,
    marcadasNoDia,
    de: hoje,
    ate: ultimoDia,
    ultimoInicio: j.ultimoInicio,
    agora,
  });
  const comHorario = todos.filter((x) => x.horarios.length > 0);
  return {
    fuso: pedido.fuso,
    de,
    ate,
    dias: todos
      .filter((x) => x.dia >= de && x.dia <= ate)
      .map((x) => ({
        dia: x.dia,
        horarios: x.horarios.map((h) => ({
          hora: h.hora,
          inicioEm: h.inicio.toISOString(),
          fimEm: h.fim.toISOString(),
        })),
      })),
    temMais: comHorario.some((x) => x.dia > ate),
    primeiroDia: comHorario[0]?.dia ?? null,
  };
}

function janelaDoLink(l: LinhaDoLink, agora: Date, semOEvento: string | null = null): Janela {
  const fimDoLink = agora.getTime() + l.dias_a_frente * 86_400_000;
  const vence = l.vence_em ? l.vence_em.getTime() : Number.POSITIVE_INFINITY;
  return {
    regras: regrasDe(l),
    pessoas: [l.pessoa_id, ...l.participantes.filter((x) => x !== l.pessoa_id)],
    dono: l.pessoa_id,
    linkId: l.id,
    semOEvento,
    ultimoInicio: new Date(Math.min(fimDoLink, vence)),
  };
}

/** Os horários livres de uma semana do link, no fuso de quem olha. */
export async function horariosDoLinkPublico(
  c: pg.PoolClient,
  linkId: string,
  pedido: { de?: string | undefined; fuso: string },
  agora = new Date(),
): Promise<HorariosLivres | null> {
  const l = await lerLink(c, linkId);
  if (!l) return null;
  if (situacaoDo(l, agora) !== "aberto")
    return {
      fuso: pedido.fuso,
      de: diaNoFuso(agora, pedido.fuso),
      ate: diaNoFuso(agora, pedido.fuso),
      dias: [],
      temMais: false,
      primeiroDia: null,
    };
  return livresNaJanela(c, janelaDoLink(l, agora), pedido, agora);
}

/** O horário pedido continua livre (conferido de novo, com as agendas já travadas). */
async function conferirLivre(c: pg.PoolClient, j: Janela, inicioEm: string, fuso: string, agora: Date) {
  const inicio = new Date(inicioEm);
  const dia = diaNoFuso(inicio, fuso);
  const livres = await livresNaJanela(c, j, { de: dia, fuso }, agora);
  const achado = livres.dias
    .find((x) => x.dia === dia)
    ?.horarios.find((h) => Date.parse(h.inicioEm) === inicio.getTime());
  if (!achado) throw new HorarioPego();
  return { inicio, fim: new Date(achado.fimEm) };
}

/** O horário acabou de ser pego (por outro cliente ou por um compromisso novo): a página mostra os livres de novo. */
export class HorarioPego extends Error {
  constructor() {
    super("Esse horário acabou de ser pego. Escolha outro.");
    this.name = "HorarioPego";
  }
}

/** Passou do limite de tentativas ou de reuniões futuras do mesmo e-mail. */
export class LimiteDoAgendamento extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "LimiteDoAgendamento";
  }
}

/** Trava as agendas das pessoas até o fim da transação (sempre na mesma ordem, para não travar em cruz). */
async function travarAgendas(c: pg.PoolClient, pessoas: string[]): Promise<void> {
  for (const p of [...new Set(pessoas)].sort())
    await c.query("select pg_advisory_xact_lock(hashtext('agenda-do-link:' || $1::text))", [p]);
}

/** Conta a tentativa do endereço de internet e recusa acima do limite (por hora, na empresa). */
export async function contarTentativa(c: pg.PoolClient, linkId: string, ipHash: string): Promise<void> {
  await c.query(
    "delete from marcacoes_pelo_link where empresa_id = empresa_ativa() and criado_em < now() - interval '1 day'",
  );
  const r = await c.query<{ n: number }>(
    `select count(*)::int as n from marcacoes_pelo_link
      where empresa_id = empresa_ativa() and ip_hash = $1 and criado_em > now() - interval '1 hour'`,
    [ipHash],
  );
  if ((r.rows[0]?.n ?? 0) >= MARCACOES_POR_ENDERECO_POR_HORA)
    throw new LimiteDoAgendamento("Muitas tentativas. Espere um pouco e tente de novo.");
  await c.query(
    "insert into marcacoes_pelo_link (empresa_id, link_id, ip_hash) values (empresa_ativa(), $1, $2)",
    [linkId, ipHash],
  );
}

/** O contato de quem marca: o que já tem o e-mail ou o telefone (sem mudar a ficha); senão, um lead novo. */
async function contatoDeQuemMarca(
  c: pg.PoolClient,
  p: { nome: string; email: string; whatsapp: string | null },
  responsavel: string,
): Promise<{ contatoId: string; novo: boolean }> {
  const email = p.email.trim().toLowerCase();
  const achado = await c.query<{ contato_id: string }>(
    `select i.contato_id from identificadores_de_contato i
       join contatos k on k.id = i.contato_id and k.empresa_id = i.empresa_id and k.situacao = 'ativo'
      where i.empresa_id = empresa_ativa()
        and ((i.tipo = 'email' and lower(i.valor) = $1) or (i.tipo = 'telefone' and i.valor = $2))
      order by (i.tipo = 'email') desc, k.criado_em limit 1`,
    [email, p.whatsapp],
  );
  if (achado.rows[0]) return { contatoId: achado.rows[0].contato_id, novo: false };
  const r = await c.query<{ id: string }>(
    `insert into contatos (empresa_id, tipo, nome, papeis, responsavel_id, criado_por, identificado)
     values (empresa_ativa(), 'pessoa', $1, '{lead}', $2, $2, true) returning id`,
    [p.nome.replace(/\s+/g, " ").trim().slice(0, 200), responsavel],
  );
  const id = (r.rows[0] as { id: string }).id;
  await c.query(
    `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
     values (empresa_ativa(), $1, 'email', $2, true)`,
    [id, email],
  );
  if (p.whatsapp)
    await c.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal, whatsapp)
       values (empresa_ativa(), $1, 'telefone', $2, true, true)`,
      [id, p.whatsapp],
    );
  return { contatoId: id, novo: true };
}

/** A chave do convite do contato no evento (para a página levar à mesma página da M13-04). */
async function chaveDoConvite(c: pg.PoolClient, eventoId: string, contatoId: string): Promise<string> {
  const r = await c.query<{ chave: string }>(
    "select chave from contatos_de_evento where empresa_id = empresa_ativa() and evento_id = $1 and contato_id = $2",
    [eventoId, contatoId],
  );
  return (r.rows[0] as { chave: string }).chave;
}

const momento = (d: Date, fuso: string) => ({ dia: diaNoFuso(d, fuso), hora: horaNoFuso(d, fuso) });

/**
 * Marca pelo link. Antes, quem chama lê o Google das pessoas na hora (`lerGoogle`); aqui as agendas ficam travadas e
 * o horário é conferido de novo. Devolve a chave do convite do contato (o código é montado por quem chama).
 */
export async function marcarPeloLink(
  c: pg.PoolClient,
  linkId: string,
  p: PedidoDeMarcacao,
  agora = new Date(),
): Promise<{ eventoId: string; contatoId: string; chave: string; quando: string; novo: boolean }> {
  const l = await lerLink(c, linkId);
  if (!l) throw new RecusaDaAgenda("Este link não existe.");
  const j = janelaDoLink(l, agora);
  await travarAgendas(c, j.pessoas);
  // Depois da trava, o link de novo (outro cliente pode ter acabado de usar o de uma reunião).
  const atual = (await lerLink(c, linkId)) as LinhaDoLink;
  if (situacaoDo(atual, agora) !== "aberto") throw new RecusaDaAgenda("Este link não aceita mais marcações.");
  const { inicio, fim } = await conferirLivre(c, j, p.inicioEm, p.fuso, agora);
  const email = p.email.trim().toLowerCase();
  const futuras = await c.query<{ n: number }>(
    `select count(*)::int as n from eventos e
       join contatos_de_evento x on x.evento_id = e.id and x.empresa_id = e.empresa_id
       join identificadores_de_contato i on i.contato_id = x.contato_id and i.empresa_id = x.empresa_id
                                          and i.tipo = 'email' and lower(i.valor) = $2
      where e.empresa_id = empresa_ativa() and e.link_de_agendamento_id = $1 and e.situacao = 'marcado'
        and e.fim_em > now()`,
    [linkId, email],
  );
  if ((futuras.rows[0]?.n ?? 0) >= MARCACOES_FUTURAS_POR_EMAIL)
    throw new LimiteDoAgendamento(
      `Você já tem ${MARCACOES_FUTURAS_POR_EMAIL} reuniões marcadas por este link. Para mudar uma, use o link do convite que chegou por e-mail.`,
    );
  const { contatoId, novo } = await contatoDeQuemMarca(
    c,
    { nome: p.nome, email, whatsapp: p.whatsapp ?? null },
    l.pessoa_id,
  );
  const fuso = await fusoDaPessoa(c, l.pessoa_id);
  const nome = p.nome.replace(/\s+/g, " ").trim();
  const titulo = `${l.titulo}: ${nome}`.slice(0, 200);
  const evento = await criarEvento(
    c,
    { pessoaId: l.pessoa_id },
    {
      titulo,
      descricao: p.assunto?.trim() ? `Assunto: ${p.assunto.trim()}` : null,
      inicio: momento(inicio, fuso),
      fim: momento(fim, fuso),
      fuso,
      local: l.local,
      link: l.link,
      participantes: j.pessoas,
      contatos: [contatoId],
      negocioId: l.negocio_id,
      chamadoId: l.chamado_id,
    },
  );
  await c.query(
    "update eventos set link_de_agendamento_id = $2 where id = $1 and empresa_id = empresa_ativa()",
    [evento.id, l.id],
  );
  if (l.tipo === "reuniao")
    await c.query(
      "update links_de_agendamento set evento_id = $2, mudado_em = now() where id = $1 and empresa_id = empresa_ativa()",
      [l.id, evento.id],
    );
  // Quem escolheu o horário já confirmou.
  await c.query(
    `update contatos_de_evento set resposta = 'vou', respondeu_em = now()
      where empresa_id = empresa_ativa() and evento_id = $1 and contato_id = $2`,
    [evento.id, contatoId],
  );
  const quando = quandoParaOContato(
    {
      inicioEm: inicio,
      fimEm: fim,
      diaInteiro: false,
      inicioDia: diaNoFuso(inicio, p.fuso),
      fimDia: diaNoFuso(fim, p.fuso),
    },
    p.fuso,
  );
  // Nada sem dono: quem atende é avisado (a pessoa do link é ativa, conferido pela página).
  await avisarPessoas(c, {
    tipo: "cliente_marcou_pelo_link",
    texto: `${nome} marcou ${l.titulo} para ${quandoParaOContato(
      {
        inicioEm: inicio,
        fimEm: fim,
        diaInteiro: false,
        inicioDia: diaNoFuso(inicio, fuso),
        fimDia: diaNoFuso(fim, fuso),
      },
      fuso,
    )}${novo ? " (contato novo)" : ""}.`,
    link: `/agenda/${evento.id}`,
    para: [l.pessoa_id],
  });
  return {
    eventoId: evento.id,
    contatoId,
    chave: await chaveDoConvite(c, evento.id, contatoId),
    quando,
    novo,
  };
}

export type { MarcacaoFeita };

// ------------------------------------------------------------------------------------------------ remarcar pelo convite

/**
 * A janela de um evento com cliente para remarcar (pergunta E): as regras do link de onde veio; sem link, as do link
 * de quem criou; sem nenhum, a duração do evento, a antecedência padrão, sem intervalo nem limite, por 14 dias.
 */
async function janelaDoEvento(
  c: pg.PoolClient,
  eventoId: string,
  agora: Date,
): Promise<{ janela: Janela; titulo: string } | null> {
  const e = await eventoPorId(c, eventoId);
  if (!e || e.situacao === "cancelado" || e.regra || e.diaInteiro) return null;
  const origem = await c.query<{ link_de_agendamento_id: string | null }>(
    "select link_de_agendamento_id from eventos where id = $1 and empresa_id = empresa_ativa()",
    [eventoId],
  );
  const linkId = origem.rows[0]?.link_de_agendamento_id ?? null;
  let l = linkId ? await lerLink(c, linkId) : null;
  if (!l) {
    const r = await c.query<{ id: string }>(
      "select id from links_de_agendamento where empresa_id = empresa_ativa() and pessoa_id = $1 and tipo = 'pessoa'",
      [e.criadoPor],
    );
    l = r.rows[0] ? await lerLink(c, r.rows[0].id) : null;
  }
  const duracao = Math.max(
    5,
    Math.min(480, Math.round((Date.parse(e.fimEm) - Date.parse(e.inicioEm)) / 60_000)),
  );
  const pessoas = [
    e.criadoPor,
    ...e.participantes
      .filter((p) => p.resposta !== "nao_vou" && p.pessoaId !== e.criadoPor)
      .map((p) => p.pessoaId),
  ];
  const regras: RegrasDoLink = l
    ? { ...regrasDe(l), duracaoEmMinutos: duracao, limitePorDia: l.id === linkId ? l.limite_por_dia : null }
    : {
        duracaoEmMinutos: duracao,
        antecedenciaEmMinutos: REGRAS_PADRAO_DO_LINK.antecedenciaEmMinutos,
        intervaloEmMinutos: 0,
        limitePorDia: null,
        diasAFrente: REGRAS_PADRAO_DO_LINK.diasAFrente,
      };
  return {
    titulo: e.titulo,
    janela: {
      regras,
      pessoas,
      dono: e.criadoPor,
      linkId: l && l.id === linkId ? l.id : null,
      semOEvento: eventoId,
      ultimoInicio: new Date(agora.getTime() + regras.diasAFrente * 86_400_000),
    },
  };
}

/** Os horários livres para remarcar pela página do convite (nulo: este evento não remarca por aqui). */
export async function horariosParaRemarcar(
  c: pg.PoolClient,
  eventoId: string,
  pedido: { de?: string | undefined; fuso: string },
  agora = new Date(),
): Promise<HorariosLivres | null> {
  const j = await janelaDoEvento(c, eventoId, agora);
  return j ? livresNaJanela(c, j.janela, pedido, agora) : null;
}

/** As pessoas cujas agendas a remarcação confere no Google antes (as do evento). */
export async function pessoasDoEvento(c: pg.PoolClient, eventoId: string): Promise<string[]> {
  const j = await janelaDoEvento(c, eventoId, new Date());
  return j?.janela.pessoas ?? [];
}

/** As pessoas de um link (para ler o Google antes de marcar). */
export async function pessoasDoLinkParaConferir(c: pg.PoolClient, linkId: string): Promise<string[]> {
  const l = await lerLink(c, linkId);
  return l ? [l.pessoa_id, ...l.participantes.filter((x) => x !== l.pessoa_id)] : [];
}

/**
 * Remarca pela página do convite: trava as agendas, confere o horário, muda o evento (o convite atualizado sai a todos
 * os contatos, e as pessoas são avisadas), deixa o contato como "vou" e avisa quem cuida do evento.
 */
export async function remarcarPeloLink(
  c: pg.PoolClient,
  alvo: { eventoId: string; contatoId: string },
  p: { inicioEm: string; fuso: string },
  agora = new Date(),
): Promise<{ quando: string }> {
  const j = await janelaDoEvento(c, alvo.eventoId, agora);
  if (!j)
    throw new RecusaDaAgenda("Esta reunião não remarca pela página. Peça um novo horário com um recado.");
  await travarAgendas(c, j.janela.pessoas);
  const { inicio, fim } = await conferirLivre(c, j.janela, p.inicioEm, p.fuso, agora);
  const e = (await eventoPorId(c, alvo.eventoId)) as NonNullable<Awaited<ReturnType<typeof eventoPorId>>>;
  await editarEvento(c, e, { inicio: momento(inicio, e.fuso), fim: momento(fim, e.fuso) });
  await c.query(
    `update contatos_de_evento set resposta = 'vou', respondeu_em = now(), recado = null
      where empresa_id = empresa_ativa() and evento_id = $1 and contato_id = $2`,
    [alvo.eventoId, alvo.contatoId],
  );
  const nome = (
    await c.query<{ nome: string }>(
      "select nome from contatos where empresa_id = empresa_ativa() and id = $1",
      [alvo.contatoId],
    )
  ).rows[0]?.nome;
  const quandoDoEvento = quandoParaOContato(
    {
      inicioEm: inicio,
      fimEm: fim,
      diaInteiro: false,
      inicioDia: diaNoFuso(inicio, e.fuso),
      fimDia: diaNoFuso(fim, e.fuso),
    },
    e.fuso,
  );
  await avisarResponsavel(c, {
    eventoId: alvo.eventoId,
    contatoId: alvo.contatoId,
    tipo: "cliente_respondeu_ao_evento",
    texto: `${nome ?? "O cliente"} remarcou ${j.titulo} para ${quandoDoEvento}.`,
  });
  return {
    quando: quandoParaOContato(
      {
        inicioEm: inicio,
        fimEm: fim,
        diaInteiro: false,
        inicioDia: diaNoFuso(inicio, p.fuso),
        fimDia: diaNoFuso(fim, p.fuso),
      },
      p.fuso,
    ),
  };
}
