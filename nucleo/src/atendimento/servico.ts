/**
 * Chamados do atendimento (M11-01, decisão 0102). Tudo roda numa conexão já aberta na empresa (comEmpresa ou
 * comPessoa). O alcance de cada ação (módulo de permissão "atendimento") vira o filtro: tudo (o administrador e o gestor
 * da área atendimento) ou meus (sou o responsável ou abri). O texto do chamado nunca vai à auditoria nem aos registros.
 *
 * Nada sem dono (regra 13): todo chamado tem uma pessoa responsável ativa (o banco recusa sem ela). Sem responsável
 * escolhido, fica com quem abriu; aberto por um agente, pela API ou pelo sistema, com quem cuida do atendimento (o
 * responsável pelo contato, o gestor da área atendimento e os administradores). Quem recebe um chamado que não escolheu
 * é avisado.
 */
import {
  type AcontecimentoDoChamado,
  type Alcance,
  type AnexoDoChamado,
  type AutorNoChamado,
  type Chamado,
  type ChamadoCompleto,
  type ConfiguracaoDoAtendimento,
  DIAS_ENTRE_PESQUISAS_PADRAO,
  DIAS_PARA_FECHAR_PADRAO,
  type FiltroDeChamados,
  MAXIMO_DE_ANEXOS_NO_CHAMADO,
  MAXIMO_DE_CONVERSAS_NO_CHAMADO,
  MINUTOS_ANTES_DA_PESQUISA_PADRAO,
  NOMES_DAS_SITUACOES_DO_CHAMADO,
  type OndeResponder,
  type OrigemDoChamado,
  type PedidoDeChamado,
  type PedidoDeConfiguracaoDoAtendimento,
  type PedidoDeMudarChamado,
  type PrioridadeDoChamado,
  type ResumoDoChamado,
  SITUACOES_EM_ANDAMENTO,
  type SituacaoDoChamado,
  TAMANHO_MAXIMO_DO_COMPROVANTE,
  type TarefaDoChamado,
  type TipoDeAcontecimentoDoChamado,
  type TipoDeAnexoDoChamado,
} from "@mago-os/contratos";
import type pg from "pg";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { criarAviso } from "../avisos/index.ts";
import { condicaoDosContatos, type QuemOlhaContatos } from "../contatos/servico.ts";
import { comEmpresa } from "../empresa.ts";
import { emailDoContato } from "../financeiro/emails.ts";
import { comprovanteConfere } from "../financeiro/lancamentos.ts";
import type { PermissoesNaEmpresa } from "../permissoes/verificar.ts";
import {
  acertarRelogio,
  avisarChamadoNaFila,
  categoriaParaChamado,
  distribuir,
  garantirFilaPadrao,
} from "./filas.ts";
import { pesquisaDoChamado } from "./satisfacao.ts";
import { sugestaoPendente } from "./sugestoes.ts";

/** Recusa que a rota devolve como 400, com a mensagem para a pessoa. */
export class RecusaDoAtendimento extends Error {}

export type AcaoNoAtendimento = "ver" | "criar" | "editar" | "aprovar";

export interface QuemOlhaChamados {
  pessoaId: string;
  alcance: Alcance;
}

export function quemOlhaChamados(
  p: PermissoesNaEmpresa,
  pessoaId: string,
  acao: AcaoNoAtendimento,
): QuemOlhaChamados {
  return { pessoaId, alcance: p.modulos.get("atendimento")?.acoes[acao] ?? "nada" };
}

export const naoAlcanca = (olham: QuemOlhaChamados[]) => olham.some((q) => q.alcance === "nada");

/**
 * A condição SQL (sobre o apelido "ch") dos chamados que todos os que olham alcançam. "Equipe" vale como "tudo": todo
 * chamado é da área atendimento. "Meus": sou o responsável, abri ou estou na fila do chamado (M11-02).
 */
export function condicaoDosChamados(olham: QuemOlhaChamados[], valores: unknown[], ch = "ch"): string {
  const partes = olham.map((q) => {
    if (q.alcance === "nada") return "false";
    if (q.alcance === "tudo" || q.alcance === "equipe") return "true";
    valores.push(q.pessoaId);
    const eu = `$${valores.length}`;
    return `(${ch}.responsavel_pessoa_id = ${eu} or ${ch}.criado_por = ${eu}
      or exists (select 1 from membros_da_fila mf where mf.fila_id = ${ch}.fila_id and mf.empresa_id = ${ch}.empresa_id
                   and mf.pessoa_id = ${eu}))`;
  });
  return partes.length === 0 ? "false" : `(${partes.join(" and ")})`;
}

/** Quem fez: uma pessoa (ou em nome de quem o agente agiu), um agente, ou o sistema (os dois nulos). */
export interface AutorDoChamado {
  pessoaId: string | null;
  agenteId: string | null;
}

interface LinhaDoChamado {
  id: string;
  numero: number;
  titulo: string;
  descricao: string;
  contato_id: string;
  contato_nome: string;
  organizacao_id: string | null;
  organizacao_nome: string | null;
  prioridade: PrioridadeDoChamado;
  situacao: SituacaoDoChamado;
  responsavel_pessoa_id: string;
  responsavel_nome: string;
  agente_id: string | null;
  agente_nome: string | null;
  origem: OrigemDoChamado;
  negocio_id: string | null;
  projeto_id: string | null;
  contrato_id: string | null;
  lancamento_id: string | null;
  anterior_id: string | null;
  anterior_numero: number | null;
  juntado_em_id: string | null;
  juntado_em_numero: number | null;
  dividido_de_id: string | null;
  dividido_de_numero: number | null;
  criado_em: Date;
  atualizado_em: Date;
  primeira_resposta_em: Date | null;
  resolvido_em: Date | null;
  fechado_em: Date | null;
  categoria_id: string | null;
  categoria_nome: string | null;
  fila_id: string | null;
  fila_nome: string | null;
  na_fila: boolean;
  tem_prazo: boolean;
  contando_desde: Date | null;
  responder_ate: Date | null;
  resolver_ate: Date | null;
  estourou_resposta: boolean;
  estourou_solucao: boolean;
  perto: boolean;
}

const COLUNAS = `ch.id, ch.numero, ch.titulo, ch.descricao, ch.contato_id, k.nome as contato_nome, ch.organizacao_id,
  o.nome as organizacao_nome, ch.prioridade, ch.situacao, ch.responsavel_pessoa_id, p.nome as responsavel_nome,
  ch.agente_id, a.nome as agente_nome, ch.origem, ch.negocio_id, ch.projeto_id, ch.contrato_id, ch.lancamento_id,
  ch.chamado_anterior_id as anterior_id, ant.numero as anterior_numero, ch.juntado_em_id, jun.numero as juntado_em_numero,
  ch.dividido_de_id, dvd.numero as dividido_de_numero, ch.criado_em, ch.atualizado_em,
  ch.primeira_resposta_em, ch.resolvido_em, ch.fechado_em, ch.categoria_id,
  case when cg.pai_id is null then cg.nome else cgp.nome || ' > ' || cg.nome end as categoria_nome, ch.fila_id,
  fl.nome as fila_nome, ch.na_fila,
  (ch.minutos_para_responder is not null or ch.minutos_para_resolver is not null) as tem_prazo, ch.contando_desde,
  ch.responder_ate, ch.resolver_ate, (ch.estourou_resposta or coalesce(ch.responder_ate <= now(), false)) as estourou_resposta,
  (ch.estourou_solucao or coalesce(ch.resolver_ate <= now(), false)) as estourou_solucao,
  (coalesce(ch.avisar_resposta_em <= now() and ch.responder_ate > now(), false)
    or coalesce(ch.avisar_solucao_em <= now() and ch.resolver_ate > now(), false)) as perto`;

const DE = `from chamados ch
  join contatos k on k.id = ch.contato_id and k.empresa_id = ch.empresa_id
  left join contatos o on o.id = ch.organizacao_id and o.empresa_id = ch.empresa_id
  join pessoas p on p.id = ch.responsavel_pessoa_id
  left join agentes a on a.id = ch.agente_id and a.empresa_id = ch.empresa_id
  left join chamados ant on ant.id = ch.chamado_anterior_id and ant.empresa_id = ch.empresa_id
  left join chamados jun on jun.id = ch.juntado_em_id and jun.empresa_id = ch.empresa_id
  left join chamados dvd on dvd.id = ch.dividido_de_id and dvd.empresa_id = ch.empresa_id
  left join categorias_de_chamado cg on cg.id = ch.categoria_id and cg.empresa_id = ch.empresa_id
  left join categorias_de_chamado cgp on cgp.id = cg.pai_id and cgp.empresa_id = ch.empresa_id
  left join filas_de_atendimento fl on fl.id = ch.fila_id and fl.empresa_id = ch.empresa_id`;

function paraResumo(l: LinhaDoChamado): ResumoDoChamado {
  return {
    id: l.id,
    numero: l.numero,
    titulo: l.titulo,
    contato: { id: l.contato_id, nome: l.contato_nome },
    organizacao: l.organizacao_id ? { id: l.organizacao_id, nome: l.organizacao_nome ?? "" } : null,
    prioridade: l.prioridade,
    situacao: l.situacao,
    responsavel: { id: l.responsavel_pessoa_id, nome: l.responsavel_nome },
    agente: l.agente_id ? { id: l.agente_id, nome: l.agente_nome ?? "" } : null,
    origem: l.origem,
    categoria: l.categoria_id ? { id: l.categoria_id, nome: l.categoria_nome ?? "" } : null,
    fila: l.fila_id ? { id: l.fila_id, nome: l.fila_nome ?? "" } : null,
    naFila: l.na_fila,
    prazo: l.tem_prazo
      ? {
          responderAte: l.responder_ate ? l.responder_ate.toISOString() : null,
          resolverAte: l.resolver_ate ? l.resolver_ate.toISOString() : null,
          parado: l.contando_desde === null,
          estourouResposta: l.estourou_resposta,
          estourouSolucao: l.estourou_solucao,
          perto: l.perto,
        }
      : null,
    criadoEm: l.criado_em.toISOString(),
    atualizadoEm: l.atualizado_em.toISOString(),
  };
}

async function paraChamado(c: pg.PoolClient, l: LinhaDoChamado): Promise<Chamado> {
  const conversas = await c.query<{ conversa_id: string }>(
    `select conversa_id from conversas_de_chamado where chamado_id = $1 and empresa_id = empresa_ativa()
      order by ligada_em`,
    [l.id],
  );
  return {
    ...paraResumo(l),
    descricao: l.descricao,
    vinculos: {
      negocioId: l.negocio_id,
      projetoId: l.projeto_id,
      contratoId: l.contrato_id,
      lancamentoId: l.lancamento_id,
    },
    conversaIds: conversas.rows.map((x) => x.conversa_id),
    chamadoAnterior:
      l.anterior_id && l.anterior_numero !== null ? { id: l.anterior_id, numero: l.anterior_numero } : null,
    juntadoEm:
      l.juntado_em_id && l.juntado_em_numero !== null
        ? { id: l.juntado_em_id, numero: l.juntado_em_numero }
        : null,
    divididoDe:
      l.dividido_de_id && l.dividido_de_numero !== null
        ? { id: l.dividido_de_id, numero: l.dividido_de_numero }
        : null,
    primeiraRespostaEm: l.primeira_resposta_em ? l.primeira_resposta_em.toISOString() : null,
    resolvidoEm: l.resolvido_em ? l.resolvido_em.toISOString() : null,
    fechadoEm: l.fechado_em ? l.fechado_em.toISOString() : null,
  };
}

const escaparLike = (t: string) => `%${t.trim().replace(/[\\%_]/g, (x) => `\\${x}`)}%`;

export async function listarChamados(
  c: pg.PoolClient,
  olham: QuemOlhaChamados[],
  f: FiltroDeChamados,
  limite = 500,
): Promise<ResumoDoChamado[]> {
  const valores: unknown[] = [];
  const v = (x: unknown) => {
    valores.push(x);
    return `$${valores.length}`;
  };
  const partes = ["ch.empresa_id = empresa_ativa()", condicaoDosChamados(olham, valores)];
  if (f.situacao === "em_andamento") partes.push(`ch.situacao = any(${v(SITUACOES_EM_ANDAMENTO)}::text[])`);
  else if (f.situacao) partes.push(`ch.situacao = ${v(f.situacao)}`);
  if (f.prioridade) partes.push(`ch.prioridade = ${v(f.prioridade)}`);
  if (f.categoriaId) {
    const g = v(f.categoriaId);
    partes.push(`(ch.categoria_id = ${g} or cg.pai_id = ${g})`);
  }
  if (f.filaId) partes.push(`ch.fila_id = ${v(f.filaId)}`);
  if (f.naFila !== undefined) partes.push(`ch.na_fila = ${v(f.naFila)}`);
  if (f.prazo === "estourado")
    partes.push(`(ch.responder_ate <= now() or ch.resolver_ate <= now()
                  or (ch.situacao in ('novo', 'aberto') and (ch.estourou_resposta or ch.estourou_solucao)))`);
  else if (f.prazo === "perto")
    partes.push(`((ch.avisar_resposta_em <= now() and ch.responder_ate > now())
                  or (ch.avisar_solucao_em <= now() and ch.resolver_ate > now()))`);
  else if (f.prazo === "hoje")
    // Vence hoje no fuso da empresa (e ainda não venceu).
    partes.push(`exists (select 1 from empresas e where e.id = ch.empresa_id
                   and ((ch.responder_ate > now() and (ch.responder_ate at time zone e.fuso_horario)::date
                          = (now() at time zone e.fuso_horario)::date)
                     or (ch.resolver_ate > now() and (ch.resolver_ate at time zone e.fuso_horario)::date
                          = (now() at time zone e.fuso_horario)::date)))`);
  if (f.minhasFilas) {
    const eu = olham[0]?.pessoaId ?? "";
    partes.push(`exists (select 1 from membros_da_fila mf where mf.empresa_id = ch.empresa_id and mf.fila_id = ch.fila_id
                   and mf.pessoa_id = ${v(/^[0-9a-f-]{36}$/i.test(eu) ? eu : null)})`);
  }
  if (f.criadoDe)
    partes.push(`(ch.criado_em at time zone (select fuso_horario from empresas where id = ch.empresa_id))::date
                   >= ${v(f.criadoDe)}::date`);
  if (f.criadoAte)
    partes.push(`(ch.criado_em at time zone (select fuso_horario from empresas where id = ch.empresa_id))::date
                   <= ${v(f.criadoAte)}::date`);
  if (f.responsavelPessoaId) partes.push(`ch.responsavel_pessoa_id = ${v(f.responsavelPessoaId)}`);
  if (f.agenteId) partes.push(`ch.agente_id = ${v(f.agenteId)}`);
  if (f.contatoId) partes.push(`ch.contato_id = ${v(f.contatoId)}`);
  if (f.organizacaoId) partes.push(`ch.organizacao_id = ${v(f.organizacaoId)}`);
  if (f.negocioId) partes.push(`ch.negocio_id = ${v(f.negocioId)}`);
  if (f.projetoId) partes.push(`ch.projeto_id = ${v(f.projetoId)}`);
  if (f.contratoId) partes.push(`ch.contrato_id = ${v(f.contratoId)}`);
  if (f.lancamentoId) partes.push(`ch.lancamento_id = ${v(f.lancamentoId)}`);
  if (f.conversaId)
    partes.push(`exists (select 1 from conversas_de_chamado cc where cc.chamado_id = ch.id
                   and cc.empresa_id = ch.empresa_id and cc.conversa_id = ${v(f.conversaId)})`);
  if (f.texto?.trim()) {
    const texto = f.texto.trim();
    const t = v(escaparLike(texto));
    const numero = /^#?\d{1,9}$/.test(texto) ? Number(texto.replace("#", "")) : null;
    partes.push(
      `(unaccent(ch.titulo) ilike unaccent(${t}) or unaccent(k.nome) ilike unaccent(${t})${
        numero !== null ? ` or ch.numero = ${v(numero)}` : ""
      })`,
    );
  }
  const r = await c.query<LinhaDoChamado>(
    `select ${COLUNAS} ${DE} where ${partes.join(" and ")} order by ch.atualizado_em desc limit ${v(limite)}`,
    valores,
  );
  return r.rows.map(paraResumo);
}

export async function buscarChamado(
  c: pg.PoolClient,
  olham: QuemOlhaChamados[],
  id: string,
  travar = false,
): Promise<Chamado | null> {
  const valores: unknown[] = [id];
  const r = await c.query<LinhaDoChamado>(
    `select ${COLUNAS} ${DE} where ch.id = $1 and ch.empresa_id = empresa_ativa()
        and ${condicaoDosChamados(olham, valores)} ${travar ? "for update of ch" : ""}`,
    valores,
  );
  return r.rows[0] ? paraChamado(c, r.rows[0]) : null;
}

export async function registrarNoChamado(
  c: pg.PoolClient,
  chamadoId: string,
  tipo: TipoDeAcontecimentoDoChamado,
  autor: AutorDoChamado | { contatoId: string },
  extra: { texto?: string; detalhes?: Record<string, unknown> } = {},
): Promise<void> {
  const contatoId = "contatoId" in autor ? autor.contatoId : null;
  const pessoaId = "contatoId" in autor ? null : autor.pessoaId;
  const agenteId = "contatoId" in autor ? null : autor.agenteId;
  await c.query(
    `insert into acontecimentos_de_chamado (empresa_id, chamado_id, tipo, contato_id, pessoa_id, agente_id, texto, detalhes)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7)`,
    [chamadoId, tipo, contatoId, pessoaId, agenteId, extra.texto ?? null, extra.detalhes ?? {}],
  );
}

/** A linha do tempo do chamado, da mais antiga para a mais nova. Sem as notas internas, para quem não é da equipe. */
export async function acontecimentosDoChamado(
  c: pg.PoolClient,
  chamadoId: string,
  opcoes: { semNotas?: boolean } = {},
): Promise<AcontecimentoDoChamado[]> {
  const r = await c.query<{
    id: string;
    tipo: TipoDeAcontecimentoDoChamado;
    contato_id: string | null;
    contato_nome: string | null;
    pessoa_id: string | null;
    pessoa_nome: string | null;
    agente_id: string | null;
    agente_nome: string | null;
    texto: string | null;
    detalhes: Record<string, unknown>;
    criado_em: Date;
  }>(
    `select e.id, e.tipo, e.contato_id, k.nome as contato_nome, e.pessoa_id, p.nome as pessoa_nome, e.agente_id,
            a.nome as agente_nome, e.texto, e.detalhes, e.criado_em
       from acontecimentos_de_chamado e
       left join contatos k on k.id = e.contato_id and k.empresa_id = e.empresa_id
       left join pessoas p on p.id = e.pessoa_id
       left join agentes a on a.id = e.agente_id and a.empresa_id = e.empresa_id
      where e.chamado_id = $1 and e.empresa_id = empresa_ativa() ${opcoes.semNotas ? "and e.tipo <> 'nota'" : ""}
      order by e.criado_em, e.id`,
    [chamadoId],
  );
  // Como a resposta saiu (M11-03): a entrega da mensagem pela conversa ou a situação do e-mail.
  const mensagemIds = r.rows
    .map((l) => l.detalhes.mensagemId)
    .filter((x): x is string => typeof x === "string");
  const emailIds = r.rows.map((l) => l.detalhes.emailId).filter((x): x is string => typeof x === "string");
  const entregas = new Map<string, { entrega: string; motivo: string | null }>();
  if (mensagemIds.length) {
    const m = await c.query<{ id: string; entrega: string | null; motivo: string | null }>(
      `select id, entrega, motivo_da_falha as motivo from mensagens_com_contatos
        where empresa_id = empresa_ativa() and id = any($1::uuid[])`,
      [mensagemIds],
    );
    for (const x of m.rows) entregas.set(x.id, { entrega: x.entrega ?? "pendente", motivo: x.motivo });
  }
  if (emailIds.length) {
    const m = await c.query<{ id: string; situacao: string; motivo: string | null }>(
      "select id, situacao, motivo from emails_aos_contatos where empresa_id = empresa_ativa() and id = any($1::uuid[])",
      [emailIds],
    );
    for (const x of m.rows) entregas.set(x.id, { entrega: x.situacao, motivo: x.motivo });
  }
  return r.rows.map((l) => {
    const saiu = entregas.get(String(l.detalhes.mensagemId ?? l.detalhes.emailId ?? ""));
    if (saiu) l.detalhes = { ...l.detalhes, ...saiu };
    const autor: AutorNoChamado = l.contato_id
      ? { tipo: "contato", id: l.contato_id, nome: l.contato_nome ?? "" }
      : l.agente_id
        ? { tipo: "agente", id: l.agente_id, nome: l.agente_nome ?? "" }
        : l.pessoa_id
          ? { tipo: "pessoa", id: l.pessoa_id, nome: l.pessoa_nome ?? "" }
          : { tipo: "sistema" };
    return {
      id: l.id,
      tipo: l.tipo,
      autor,
      texto: l.texto,
      detalhes: l.detalhes,
      em: l.criado_em.toISOString(),
    };
  });
}

export const pessoaAtiva = async (c: pg.PoolClient, pessoaId: string) =>
  (
    await c.query(
      "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
      [pessoaId],
    )
  ).rowCount === 1;

/**
 * Quem cuida do atendimento de um contato, quando ninguém escolheu (regra 13): o responsável pelo contato, se ativo; o
 * gestor da área atendimento (o que entrou primeiro); um administrador. Sempre termina numa pessoa ativa, porque toda
 * empresa tem um administrador.
 */
export async function pessoaQueCuidaDoAtendimento(
  c: pg.PoolClient,
  contatoId: string | null,
): Promise<string> {
  const r = await c.query<{ pessoa: string | null }>(
    `select coalesce(
       (select v.pessoa_id from contatos k join vinculos v on v.pessoa_id = k.responsavel_id
          and v.empresa_id = k.empresa_id and v.situacao = 'ativo'
         where k.id = $1 and k.empresa_id = empresa_ativa()),
       (select v.pessoa_id from vinculos v where v.empresa_id = empresa_ativa() and v.situacao = 'ativo'
           and exists (select 1 from areas_do_vinculo av
                        where av.vinculo_id = v.id and av.area = 'atendimento' and av.papel = 'gestor')
         order by v.entrou_em limit 1),
       (select v.pessoa_id from vinculos v where v.empresa_id = empresa_ativa() and v.situacao = 'ativo'
           and v.perfil = 'administrador' order by v.entrou_em limit 1)) as pessoa`,
    [contatoId],
  );
  const pessoa = r.rows[0]?.pessoa;
  if (!pessoa) throw new RecusaDoAtendimento("A empresa não tem ninguém ativo para cuidar do chamado.");
  return pessoa;
}

/** O agente existe na empresa e não está desligado; devolve a pessoa responsável por ele. */
async function agenteDaEmpresa(c: pg.PoolClient, agenteId: string): Promise<string> {
  const r = await c.query<{ responsavel_id: string }>(
    "select responsavel_id from agentes where id = $1 and empresa_id = empresa_ativa() and situacao <> 'desligado'",
    [agenteId],
  );
  const responsavel = r.rows[0]?.responsavel_id;
  if (!responsavel) throw new RecusaDoAtendimento("O agente não está ativo nesta empresa.");
  return responsavel;
}

/** O contato existe, está ativo e (num pedido de pessoa) quem pede o vê. */
async function conferirContato(
  c: pg.PoolClient,
  contatoId: string,
  olhamContatos: QuemOlhaContatos[] | null,
) {
  const valores: unknown[] = [contatoId];
  const r = await c.query(
    `select 1 from contatos k where k.id = $1 and k.empresa_id = empresa_ativa() and k.situacao = 'ativo'
        and ${olhamContatos ? condicaoDosContatos(olhamContatos, valores) : "true"}`,
    valores,
  );
  if (!r.rowCount) throw new RecusaDoAtendimento("Contato não encontrado.");
}

async function conferirOrganizacao(c: pg.PoolClient, organizacaoId: string) {
  const r = await c.query(
    `select 1 from contatos where id = $1 and empresa_id = empresa_ativa() and tipo = 'organizacao'
        and situacao = 'ativo'`,
    [organizacaoId],
  );
  if (!r.rowCount) throw new RecusaDoAtendimento("Organização não encontrada.");
}

/** Os itens ligados existem na empresa (o banco também confere). */
async function conferirVinculos(
  c: pg.PoolClient,
  p: {
    negocioId?: string | null;
    projetoId?: string | null;
    contratoId?: string | null;
    lancamentoId?: string | null;
  },
) {
  const itens: [string | null | undefined, string, string][] = [
    [p.negocioId, "negocios", "Negócio não encontrado."],
    [p.projetoId, "projetos", "Projeto não encontrado."],
    [p.contratoId, "contratos_financeiros", "Contrato não encontrado."],
    [p.lancamentoId, "lancamentos_financeiros", "Conta não encontrada."],
  ];
  for (const [id, tabela, mensagem] of itens) {
    if (!id) continue;
    const r = await c.query(`select 1 from ${tabela} where id = $1 and empresa_id = empresa_ativa()`, [id]);
    if (!r.rowCount) throw new RecusaDoAtendimento(mensagem);
  }
}

async function conferirFila(c: pg.PoolClient, filaId: string) {
  const r = await c.query(
    "select 1 from filas_de_atendimento where id = $1 and empresa_id = empresa_ativa()",
    [filaId],
  );
  if (!r.rowCount) throw new RecusaDoAtendimento("Fila não encontrada.");
}

async function conferirConversa(c: pg.PoolClient, conversaId: string) {
  const r = await c.query(
    "select 1 from conversas_com_contatos where id = $1 and empresa_id = empresa_ativa()",
    [conversaId],
  );
  if (!r.rowCount) throw new RecusaDoAtendimento("Conversa não encontrada.");
}

/** Uma conversa por vez vira chamado (o botão, a mensagem que chega e a passagem para uma pessoa). */
export async function travarConversa(c: pg.PoolClient, conversaId: string): Promise<void> {
  await c.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `chamado-da-conversa:${conversaId}`,
  ]);
}

/** O chamado ainda não fechado ligado à conversa (o mais recente), se houver. */
export async function chamadoEmAndamentoDaConversa(
  c: pg.PoolClient,
  conversaId: string,
): Promise<{ id: string; numero: number; responsavelId: string } | null> {
  const r = await c.query<{ id: string; numero: number; responsavel_pessoa_id: string }>(
    `select ch.id, ch.numero, ch.responsavel_pessoa_id from conversas_de_chamado cc
       join chamados ch on ch.id = cc.chamado_id and ch.empresa_id = cc.empresa_id
      where cc.empresa_id = empresa_ativa() and cc.conversa_id = $1 and ch.situacao <> 'fechado'
      order by ch.criado_em desc, ch.id desc limit 1`,
    [conversaId],
  );
  const l = r.rows[0];
  return l ? { id: l.id, numero: l.numero, responsavelId: l.responsavel_pessoa_id } : null;
}

async function avisarResponsavel(
  c: pg.PoolClient,
  chamado: { id: string; numero: number; titulo: string; responsavel: { id: string } },
  autor: AutorDoChamado,
  motivo: string,
) {
  // Quem escolheu ficar com o chamado não precisa de aviso; o agente agindo por uma pessoa avisa essa pessoa.
  if (autor.pessoaId === chamado.responsavel.id && !autor.agenteId) return;
  await criarAviso(c, {
    pessoaId: chamado.responsavel.id,
    tipo: "chamado_para_voce",
    texto: `Chamado #${chamado.numero} ${motivo}: ${chamado.titulo}`,
    link: `/atendimento/chamados/${chamado.id}`,
  });
}

/**
 * Abre um chamado. A origem diz de onde veio (equipe, conversa, portal, central, agente ou api). Quem abre precisa
 * poder criar chamados (a rota confere); o número vem da sequência da empresa, sob trava.
 */
export async function criarChamado(
  c: pg.PoolClient,
  autor: AutorDoChamado,
  p: PedidoDeChamado,
  origem: OrigemDoChamado,
  extra: { chamadoAnteriorId?: string | null; olhamContatos?: QuemOlhaContatos[] | null } = {},
): Promise<Chamado> {
  await conferirContato(c, p.contatoId, extra.olhamContatos ?? null);
  if (p.organizacaoId) await conferirOrganizacao(c, p.organizacaoId);
  await conferirVinculos(c, p);
  if (p.conversaId) {
    await conferirConversa(c, p.conversaId);
    // A conversa vira chamado uma vez só (M11-04): com um em andamento, a mensagem nova vai para ele.
    await travarConversa(c, p.conversaId);
    const ja = await chamadoEmAndamentoDaConversa(c, p.conversaId);
    if (ja) throw new RecusaDoAtendimento(`Essa conversa já tem o chamado #${ja.numero} em andamento.`);
  }

  // A categoria traz a fila e a prioridade padrão (M11-02).
  const categoria = p.categoriaId ? await categoriaParaChamado(c, p.categoriaId) : null;
  if (p.filaId) await conferirFila(c, p.filaId);
  const filaEscolhida = p.filaId ?? categoria?.filaId ?? null;
  const prioridade = p.prioridade ?? categoria?.prioridade ?? "normal";

  const responsavelDoAgente = p.agenteId ? await agenteDaEmpresa(c, p.agenteId) : null;
  let responsavel = p.responsavelPessoaId ?? null;
  if (responsavel && !(await pessoaAtiva(c, responsavel)))
    throw new RecusaDoAtendimento("O responsável não está ativo nesta empresa.");
  let filaId: string | null = filaEscolhida;
  let naFila = false;
  if (!responsavel) {
    if (responsavelDoAgente && (await pessoaAtiva(c, responsavelDoAgente))) responsavel = responsavelDoAgente;
    else if (!filaEscolhida && autor.pessoaId && !autor.agenteId && (await pessoaAtiva(c, autor.pessoaId)))
      responsavel = autor.pessoaId;
    else {
      // A fila distribui (sem fila escolhida, a padrão): rodízio ou "na fila" com quem cuida dela.
      const d = await distribuir(c, filaEscolhida, p.contatoId);
      responsavel = d.responsavel;
      filaId = d.filaId;
      naFila = d.naFila;
    }
  }
  if (!filaId) filaId = await garantirFilaPadrao(c);

  await c.query(
    "select pg_advisory_xact_lock(hashtextextended(empresa_ativa()::text || ':numero-do-chamado', 0))",
  );
  const n = await c.query<{ n: number }>(
    "select coalesce(max(numero), 0) + 1 as n from chamados where empresa_id = empresa_ativa()",
  );
  const r = await c.query<{ id: string }>(
    `insert into chamados (empresa_id, numero, titulo, descricao, contato_id, organizacao_id, prioridade,
                           responsavel_pessoa_id, agente_id, origem, negocio_id, projeto_id, contrato_id, lancamento_id,
                           chamado_anterior_id, criado_por, criado_por_agente_id)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     returning id`,
    [
      n.rows[0]?.n ?? 1,
      p.titulo.trim(),
      p.descricao ?? "",
      p.contatoId,
      p.organizacaoId ?? null,
      prioridade,
      responsavel,
      p.agenteId ?? null,
      origem,
      p.negocioId ?? null,
      p.projetoId ?? null,
      p.contratoId ?? null,
      p.lancamentoId ?? null,
      extra.chamadoAnteriorId ?? null,
      autor.pessoaId,
      autor.agenteId,
    ],
  );
  const id = r.rows[0]?.id as string;
  // Sem categoria e com o agente de suporte escolhido, o chamado espera a triagem (M11-05, decisão 0107).
  await c.query(
    `update chamados set categoria_id = $2, fila_id = $3, na_fila = $4,
            triagem = case when $2::uuid is null and exists (
              select 1 from configuracoes_do_atendimento ca
               where ca.empresa_id = empresa_ativa() and ca.agente_de_suporte_id is not null) then 'pendente' end
      where id = $1 and empresa_id = empresa_ativa()`,
    [id, p.categoriaId ?? null, filaId, naFila],
  );
  await acertarRelogio(c, id, { recalcularPrazo: true });
  if (p.conversaId)
    await c.query(
      "insert into conversas_de_chamado (empresa_id, chamado_id, conversa_id) values (empresa_ativa(), $1, $2)",
      [id, p.conversaId],
    );
  await registrarNoChamado(c, id, "criou", autor, {
    detalhes: { origem, ...(extra.chamadoAnteriorId ? { chamadoAnteriorId: extra.chamadoAnteriorId } : {}) },
  });
  const chamado = (await buscarChamado(c, [{ pessoaId: responsavel, alcance: "tudo" }], id)) as Chamado;
  if (naFila) await avisarChamadoNaFila(c, chamado, filaId);
  else await avisarResponsavel(c, chamado, autor, "aberto para você");
  return chamado;
}

/** A pessoa ou o agente da equipe agiu no chamado novo: ele passa a "aberto". */
async function abrirSeNovo(c: pg.PoolClient, chamadoId: string) {
  await c.query(
    "update chamados set situacao = 'aberto' where id = $1 and empresa_id = empresa_ativa() and situacao = 'novo'",
    [chamadoId],
  );
}

const CAMPOS_SIMPLES = {
  titulo: "titulo",
  descricao: "descricao",
  organizacaoId: "organizacao_id",
  prioridade: "prioridade",
  categoriaId: "categoria_id",
  negocioId: "negocio_id",
  projetoId: "projeto_id",
  contratoId: "contrato_id",
  lancamentoId: "lancamento_id",
} as const;

/** Campos cujo antes e depois vão à linha do tempo (o título e a descrição são texto livre: só o nome do campo). */
const CAMPOS_COM_VALOR = new Set([
  "naFila",
  "prioridade",
  "categoriaId",
  "filaId",
  "situacao",
  "responsavelPessoaId",
  "agenteId",
  "negocioId",
  "projetoId",
  "contratoId",
  "lancamentoId",
  "organizacaoId",
]);

export interface ChamadoMudado {
  chamado: Chamado;
  campos: string[];
  situacaoAntes: SituacaoDoChamado;
}

/**
 * Muda o chamado. Fechado não muda mais. Mudar a situação acerta as datas: resolvido guarda quando; sair de resolvido
 * reabre (e limpa a data); fechar guarda quando. Passar para outra pessoa avisa quem recebeu.
 */
export async function mudarChamado(
  c: pg.PoolClient,
  olham: QuemOlhaChamados[],
  autor: AutorDoChamado,
  id: string,
  p: PedidoDeMudarChamado,
): Promise<ChamadoMudado | null> {
  if (naoAlcanca(olham)) return null;
  const antes = await buscarChamado(c, olham, id, true);
  if (!antes) return null;
  if (antes.situacao === "fechado") throw new RecusaDoAtendimento("O chamado fechado não muda mais.");
  if (p.organizacaoId) await conferirOrganizacao(c, p.organizacaoId);
  await conferirVinculos(c, p);
  if (p.categoriaId) await categoriaParaChamado(c, p.categoriaId);

  const sets: string[] = [];
  const valores: unknown[] = [id];
  const v = (x: unknown) => {
    valores.push(x);
    return `$${valores.length}`;
  };
  const campos: string[] = [];
  const mudancas: Record<string, { de: unknown; para: unknown }> = {};
  const atual: Record<string, unknown> = {
    titulo: antes.titulo,
    descricao: antes.descricao,
    organizacaoId: antes.organizacao?.id ?? null,
    prioridade: antes.prioridade,
    categoriaId: antes.categoria?.id ?? null,
    ...antes.vinculos,
  };
  for (const [campo, coluna] of Object.entries(CAMPOS_SIMPLES) as [keyof typeof CAMPOS_SIMPLES, string][]) {
    const novo = p[campo];
    if (novo === undefined) continue;
    const valor = typeof novo === "string" && campo === "titulo" ? novo.trim() : novo;
    if (valor === atual[campo]) continue;
    sets.push(`${coluna} = ${v(valor)}`);
    campos.push(campo);
    if (CAMPOS_COM_VALOR.has(campo)) mudancas[campo] = { de: atual[campo], para: valor };
  }

  let agenteNovo = antes.agente?.id ?? null;
  if (p.agenteId !== undefined && p.agenteId !== agenteNovo) {
    const responsavelDoAgente = p.agenteId ? await agenteDaEmpresa(c, p.agenteId) : null;
    sets.push(`agente_id = ${v(p.agenteId)}`);
    campos.push("agenteId");
    mudancas.agenteId = { de: agenteNovo, para: p.agenteId };
    agenteNovo = p.agenteId;
    // Sem responsável escolhido junto, o chamado passa para quem responde pelo agente.
    if (
      p.responsavelPessoaId === undefined &&
      responsavelDoAgente &&
      responsavelDoAgente !== antes.responsavel.id
    )
      p = { ...p, responsavelPessoaId: responsavelDoAgente };
  }
  // Outra fila (M11-02): sem responsável escolhido junto, a fila nova distribui.
  let naFila: boolean | null = null;
  if (p.filaId !== undefined && p.filaId !== (antes.fila?.id ?? null)) {
    await conferirFila(c, p.filaId);
    sets.push(`fila_id = ${v(p.filaId)}`);
    campos.push("filaId");
    mudancas.filaId = { de: antes.fila?.id ?? null, para: p.filaId };
    if (p.responsavelPessoaId === undefined) {
      const d = await distribuir(c, p.filaId, antes.contato.id);
      p = { ...p, responsavelPessoaId: d.responsavel };
      naFila = d.naFila;
    }
  }
  // Escolher o responsável (ou pegar o chamado da fila) tira o chamado da fila, mesmo sendo a mesma pessoa.
  if (naFila === null && p.responsavelPessoaId !== undefined) naFila = false;
  if (naFila !== null && naFila !== antes.naFila) {
    sets.push(`na_fila = ${v(naFila)}`);
    campos.push("naFila");
    mudancas.naFila = { de: antes.naFila, para: naFila };
  }
  const passouPara =
    p.responsavelPessoaId !== undefined && p.responsavelPessoaId !== antes.responsavel.id
      ? p.responsavelPessoaId
      : null;
  if (passouPara) {
    if (!(await pessoaAtiva(c, passouPara)))
      throw new RecusaDoAtendimento("O responsável não está ativo nesta empresa.");
    sets.push(`responsavel_pessoa_id = ${v(passouPara)}`);
    campos.push("responsavelPessoaId");
    mudancas.responsavelPessoaId = { de: antes.responsavel.id, para: passouPara };
  }

  const situacao = p.situacao ?? (antes.situacao === "novo" ? "aberto" : antes.situacao);
  let reabriu = false;
  if (situacao !== antes.situacao) {
    sets.push(`situacao = ${v(situacao)}`);
    if (p.situacao) {
      campos.push("situacao");
      mudancas.situacao = { de: antes.situacao, para: situacao };
    }
    if (situacao === "resolvido") sets.push("resolvido_em = now()");
    else if (situacao === "fechado")
      sets.push("resolvido_em = coalesce(resolvido_em, now()), fechado_em = now()");
    else if (antes.situacao === "resolvido") {
      sets.push("resolvido_em = null");
      reabriu = true;
    }
  }
  if (sets.length === 0) return { chamado: antes, campos: [], situacaoAntes: antes.situacao };

  await c.query(
    `update chamados set ${sets.join(", ")}, atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()`,
    valores,
  );
  if (campos.length > 0)
    await registrarNoChamado(c, id, reabriu ? "reabriu" : "mudou", autor, { detalhes: { campos, mudancas } });
  await acertarRelogio(c, id, {
    recalcularPrazo: campos.some((x) => x === "prioridade" || x === "categoriaId" || x === "contratoId"),
  });
  const chamado = (await buscarChamado(
    c,
    [{ pessoaId: autor.pessoaId ?? "", alcance: "tudo" }],
    id,
  )) as Chamado;
  if (passouPara && naFila && chamado.fila) await avisarChamadoNaFila(c, chamado, chamado.fila.id);
  else if (passouPara) await avisarResponsavel(c, chamado, autor, "passado para você");
  return { chamado, campos, situacaoAntes: antes.situacao };
}

/**
 * Escreve no chamado: a resposta ao cliente (a primeira guarda o tempo da primeira resposta) ou a nota interna. A
 * resposta sai pelo canal escolhido em `mandar` (M11-03, em acoes.ts); sem ele, fica no chamado (o portal, M11-08). O
 * chamado fechado só aceita nota.
 */
export async function escreverNoChamado(
  c: pg.PoolClient,
  olham: QuemOlhaChamados[],
  autor: AutorDoChamado,
  id: string,
  p: { tipo: "resposta" | "nota"; texto: string },
  /**
   * A resposta pelo canal (M11-03): roda depois das conferências e antes de registrar, e devolve os detalhes que ficam
   * na linha do tempo (o canal e a mensagem ou o e-mail que sai).
   */
  mandar?: (chamado: Chamado) => Promise<Record<string, unknown>>,
): Promise<Chamado | null> {
  if (naoAlcanca(olham)) return null;
  const antes = await buscarChamado(c, olham, id, true);
  if (!antes) return null;
  if (antes.situacao === "fechado" && p.tipo === "resposta")
    throw new RecusaDoAtendimento(
      "O chamado fechado não recebe resposta. Escreva uma nota ou abra outro chamado.",
    );
  const detalhes = p.tipo === "resposta" && mandar ? await mandar(antes) : {};
  await registrarNoChamado(c, id, p.tipo, autor, { texto: p.texto.trim(), detalhes });
  await abrirSeNovo(c, id);
  await c.query(
    `update chamados set atualizado_em = now()${p.tipo === "resposta" ? ", primeira_resposta_em = coalesce(primeira_resposta_em, now())" : ""}
      where id = $1 and empresa_id = empresa_ativa()`,
    [id],
  );
  if (p.tipo === "resposta") await acertarRelogio(c, id);
  return buscarChamado(c, olham, id);
}

/** Liga ou desliga uma conversa do chamado. */
export async function conversaNoChamado(
  c: pg.PoolClient,
  olham: QuemOlhaChamados[],
  autor: AutorDoChamado,
  id: string,
  p: { conversaId: string; ligar: boolean },
): Promise<{ chamado: Chamado; mudou: boolean } | null> {
  if (naoAlcanca(olham)) return null;
  const antes = await buscarChamado(c, olham, id, true);
  if (!antes) return null;
  if (antes.situacao === "fechado") throw new RecusaDoAtendimento("O chamado fechado não muda mais.");
  let mudou = false;
  if (p.ligar) {
    await conferirConversa(c, p.conversaId);
    if (!antes.conversaIds.includes(p.conversaId)) {
      if (antes.conversaIds.length >= MAXIMO_DE_CONVERSAS_NO_CHAMADO)
        throw new RecusaDoAtendimento(
          `O chamado já tem ${MAXIMO_DE_CONVERSAS_NO_CHAMADO} conversas ligadas.`,
        );
      await c.query(
        "insert into conversas_de_chamado (empresa_id, chamado_id, conversa_id) values (empresa_ativa(), $1, $2)",
        [id, p.conversaId],
      );
      mudou = true;
    }
  } else {
    const r = await c.query(
      "delete from conversas_de_chamado where chamado_id = $1 and conversa_id = $2 and empresa_id = empresa_ativa()",
      [id, p.conversaId],
    );
    mudou = (r.rowCount ?? 0) > 0;
  }
  if (mudou) {
    await registrarNoChamado(c, id, p.ligar ? "ligou" : "desligou", autor, {
      detalhes: { conversaId: p.conversaId },
    });
    await abrirSeNovo(c, id);
    await c.query(
      "update chamados set atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()",
      [id],
    );
  }
  return { chamado: (await buscarChamado(c, olham, id)) as Chamado, mudou };
}

/**
 * A mensagem do cliente num chamado (os canais entram no M11-04 e o portal no M11-08). Em andamento, entra na linha do
 * tempo (e "esperando o cliente" volta a "aberto"); resolvido, reabre; fechado, abre outro chamado ligado ao anterior,
 * com o mesmo responsável se ele seguir ativo. Devolve o chamado onde a mensagem ficou e avisa o responsável quando o
 * chamado reabriu ou nasceu.
 */
export async function mensagemDoCliente(
  c: pg.PoolClient,
  chamadoId: string,
  texto: string,
  /** De onde veio a mensagem (M11-04: a conversa e a mensagem), na linha do tempo. */
  detalhes: Record<string, unknown> = {},
  /** Quem escreveu, quando não é o contato do chamado (M11-08: outra pessoa da organização, pelo portal). */
  autorContatoId?: string,
): Promise<{ chamadoId: string; reabriu: boolean; novo: boolean }> {
  const tudo = [{ pessoaId: "", alcance: "tudo" as const }];
  const antes = await buscarChamado(c, tudo, chamadoId, true);
  if (!antes) throw new RecusaDoAtendimento("Chamado não encontrado.");
  const contato = { contatoId: autorContatoId ?? antes.contato.id };
  if (antes.situacao === "fechado") {
    const responsavel = (await pessoaAtiva(c, antes.responsavel.id)) ? antes.responsavel.id : null;
    const novo = await criarChamado(
      c,
      { pessoaId: null, agenteId: null },
      {
        titulo: antes.titulo,
        descricao: texto,
        contatoId: antes.contato.id,
        organizacaoId: antes.organizacao?.id ?? null,
        prioridade: antes.prioridade,
        responsavelPessoaId: responsavel,
        ...antes.vinculos,
      },
      antes.origem === "portal" || antes.origem === "plataforma" ? antes.origem : "conversa",
      { chamadoAnteriorId: antes.id },
    );
    // No suporte da plataforma (M11-13), o chamado novo segue com quem pediu, para ele continuar acompanhando.
    await c.query(
      `update chamados n set pessoa_solicitante_id = a.pessoa_solicitante_id,
              empresa_de_origem_id = a.empresa_de_origem_id, contexto_do_pedido = a.contexto_do_pedido
         from chamados a
        where n.id = $1 and n.empresa_id = empresa_ativa() and a.id = $2 and a.empresa_id = empresa_ativa()`,
      [novo.id, antes.id],
    );
    await registrarNoChamado(c, novo.id, "mensagem_do_cliente", contato, { texto, detalhes });
    return { chamadoId: novo.id, reabriu: false, novo: true };
  }
  await registrarNoChamado(c, chamadoId, "mensagem_do_cliente", contato, { texto, detalhes });
  const reabriu = antes.situacao === "resolvido";
  const situacao: SituacaoDoChamado =
    antes.situacao === "resolvido" || antes.situacao === "esperando_cliente" ? "aberto" : antes.situacao;
  await c.query(
    `update chamados set situacao = $2, atualizado_em = now()${reabriu ? ", resolvido_em = null" : ""}
      where id = $1 and empresa_id = empresa_ativa()`,
    [chamadoId, situacao],
  );
  if (situacao !== antes.situacao) await acertarRelogio(c, chamadoId);
  if (reabriu) {
    await registrarNoChamado(
      c,
      chamadoId,
      "reabriu",
      { pessoaId: null, agenteId: null },
      {
        detalhes: { campos: ["situacao"], mudancas: { situacao: { de: "resolvido", para: "aberto" } } },
      },
    );
    await avisarResponsavel(c, antes, { pessoaId: null, agenteId: null }, "reaberto pelo cliente");
  }
  return { chamadoId, reabriu, novo: false };
}

export async function configuracaoDoAtendimento(c: pg.PoolClient): Promise<ConfiguracaoDoAtendimento> {
  const r = await c.query<{
    dias_para_fechar: number;
    agente_de_suporte_id: string | null;
    chamado: boolean;
    entrega: boolean;
    conversa: boolean;
    minutos: number;
    dias: number;
  }>(
    `select dias_para_fechar, agente_de_suporte_id, pesquisa_do_chamado_desde is not null as chamado,
            pesquisa_da_entrega_desde is not null as entrega, pesquisa_da_conversa_desde is not null as conversa,
            minutos_antes_da_pesquisa as minutos, dias_entre_pesquisas as dias
       from configuracoes_do_atendimento where empresa_id = empresa_ativa()`,
  );
  const l = r.rows[0];
  return {
    diasParaFechar: l?.dias_para_fechar ?? DIAS_PARA_FECHAR_PADRAO,
    agenteDeSuporteId: l?.agente_de_suporte_id ?? null,
    pesquisaDoChamado: l?.chamado ?? false,
    pesquisaDaEntrega: l?.entrega ?? false,
    pesquisaDaConversa: l?.conversa ?? false,
    minutosAntesDaPesquisa: l?.minutos ?? MINUTOS_ANTES_DA_PESQUISA_PADRAO,
    diasEntrePesquisas: l?.dias ?? DIAS_ENTRE_PESQUISAS_PADRAO,
  };
}

export async function salvarConfiguracaoDoAtendimento(
  c: pg.PoolClient,
  p: PedidoDeConfiguracaoDoAtendimento,
): Promise<ConfiguracaoDoAtendimento> {
  // O agente de suporte é um agente de atendimento ativo da empresa (M11-05).
  if (p.agenteDeSuporteId) {
    const a = await c.query(
      `select 1 from agentes where id = $1 and empresa_id = empresa_ativa() and papel = 'atendimento'
          and situacao = 'ativo'`,
      [p.agenteDeSuporteId],
    );
    if (!a.rowCount) throw new RecusaDoAtendimento("Escolha um agente de atendimento ativo para o suporte.");
  }
  const atual = await configuracaoDoAtendimento(c);
  // A pesquisa ligada vale só para o que terminar depois (M11-11): guarda desde quando está ligada.
  const desde = (coluna: string, ligar: boolean | undefined) =>
    ligar === undefined
      ? `configuracoes_do_atendimento.${coluna}`
      : ligar
        ? `coalesce(configuracoes_do_atendimento.${coluna}, now())`
        : "null";
  await c.query(
    `insert into configuracoes_do_atendimento (empresa_id, dias_para_fechar, agente_de_suporte_id,
       pesquisa_do_chamado_desde, pesquisa_da_entrega_desde, pesquisa_da_conversa_desde, minutos_antes_da_pesquisa,
       dias_entre_pesquisas)
     values (empresa_ativa(), $1, $2, case when $3::boolean then now() end, case when $4::boolean then now() end,
             case when $5::boolean then now() end, $6, $7)
     on conflict (empresa_id) do update set dias_para_fechar = excluded.dias_para_fechar,
       agente_de_suporte_id = excluded.agente_de_suporte_id,
       pesquisa_do_chamado_desde = ${desde("pesquisa_do_chamado_desde", p.pesquisaDoChamado)},
       pesquisa_da_entrega_desde = ${desde("pesquisa_da_entrega_desde", p.pesquisaDaEntrega)},
       pesquisa_da_conversa_desde = ${desde("pesquisa_da_conversa_desde", p.pesquisaDaConversa)},
       minutos_antes_da_pesquisa = excluded.minutos_antes_da_pesquisa,
       dias_entre_pesquisas = excluded.dias_entre_pesquisas, atualizado_em = now()`,
    [
      p.diasParaFechar ?? atual.diasParaFechar,
      p.agenteDeSuporteId === undefined ? (atual.agenteDeSuporteId ?? null) : p.agenteDeSuporteId,
      p.pesquisaDoChamado ?? false,
      p.pesquisaDaEntrega ?? false,
      p.pesquisaDaConversa ?? false,
      p.minutosAntesDaPesquisa ?? atual.minutosAntesDaPesquisa,
      p.diasEntrePesquisas ?? atual.diasEntrePesquisas,
    ],
  );
  return configuracaoDoAtendimento(c);
}

/**
 * A rotina do sistema: fecha os chamados resolvidos que passaram dos dias da empresa sem resposta do cliente. Devolve
 * quantos fechou.
 */
export async function fecharChamadosResolvidos(poolApp: pg.Pool, agora = new Date()): Promise<number> {
  const r = await poolApp.query<{ empresa_id: string; chamado_id: string }>(
    "select * from chamados_para_fechar($1)",
    [agora],
  );
  let fechados = 0;
  for (const l of r.rows)
    await comEmpresa(poolApp, l.empresa_id, async (c) => {
      const u = await c.query(
        `update chamados set situacao = 'fechado', fechado_em = $2, atualizado_em = $2
          where id = $1 and empresa_id = empresa_ativa() and situacao = 'resolvido'`,
        [l.chamado_id, agora],
      );
      if (u.rowCount) {
        fechados += 1;
        await registrarNoChamado(c, l.chamado_id, "fechou_sozinho", { pessoaId: null, agenteId: null });
      }
    });
  return fechados;
}

/** O nome da situação, para textos às pessoas. */
export const nomeDaSituacao = (s: SituacaoDoChamado) => NOMES_DAS_SITUACOES_DO_CHAMADO[s];

/** Os anexos do chamado, do mais antigo ao mais novo. */
export async function anexosDoChamado(c: pg.PoolClient, chamadoId: string): Promise<AnexoDoChamado[]> {
  const r = await c.query<{
    id: string;
    nome: string;
    tipo: TipoDeAnexoDoChamado;
    tamanho: string;
    enviado_em: Date;
    pessoa_nome: string | null;
    agente_nome: string | null;
    contato_nome: string | null;
    enviado_por_pessoa_id: string | null;
    enviado_por_agente_id: string | null;
    enviado_por_contato_id: string | null;
  }>(
    `select ax.id, ax.nome, ax.tipo, ax.tamanho, ax.enviado_em, ax.enviado_por_pessoa_id, ax.enviado_por_agente_id,
            ax.enviado_por_contato_id, p.nome as pessoa_nome, a.nome as agente_nome, k.nome as contato_nome
       from anexos_de_chamado ax
       left join pessoas p on p.id = ax.enviado_por_pessoa_id
       left join agentes a on a.id = ax.enviado_por_agente_id and a.empresa_id = ax.empresa_id
       left join contatos k on k.id = ax.enviado_por_contato_id and k.empresa_id = ax.empresa_id
      where ax.empresa_id = empresa_ativa() and ax.chamado_id = $1 order by ax.enviado_em, ax.id`,
    [chamadoId],
  );
  return r.rows.map((l) => ({
    id: l.id,
    nome: l.nome,
    tipo: l.tipo,
    tamanho: Number(l.tamanho),
    enviadoEm: l.enviado_em.toISOString(),
    enviadoPor:
      l.pessoa_nome && l.enviado_por_pessoa_id
        ? { id: l.enviado_por_pessoa_id, nome: l.pessoa_nome, lado: "equipe" as const }
        : l.agente_nome && l.enviado_por_agente_id
          ? { id: l.enviado_por_agente_id, nome: l.agente_nome, lado: "agente" as const }
          : l.contato_nome && l.enviado_por_contato_id
            ? { id: l.enviado_por_contato_id, nome: l.contato_nome, lado: "contato" as const }
            : null,
  }));
}

/** O chamado com a linha do tempo e os anexos (nulo: quem olha não o vê). */
export async function chamadoCompleto(
  c: pg.PoolClient,
  olham: QuemOlhaChamados[],
  id: string,
): Promise<ChamadoCompleto | null> {
  const chamado = await buscarChamado(c, olham, id);
  if (!chamado) return null;
  return {
    chamado,
    acontecimentos: await acontecimentosDoChamado(c, id),
    anexos: await anexosDoChamado(c, id),
    ondeResponder: await ondeResponder(c, chamado),
    tarefas: await tarefasDoChamado(c, id),
    sugestao: await sugestaoPendente(c, id),
    satisfacao: await pesquisaDoChamado(c, id),
  };
}

/** O e-mail mascarado (jo***@dominio.com): quem atende sabe para onde vai sem ver o endereço inteiro. */
export function mascararEmail(email: string): string {
  const [nome = "", dominio = ""] = email.split("@");
  return `${nome.slice(0, 2)}***@${dominio}`;
}

/** Por onde a resposta pode sair: as conversas ligadas (a aberta primeiro) e o e-mail do contato. */
export async function ondeResponder(c: pg.PoolClient, chamado: Chamado): Promise<OndeResponder> {
  const conversas = await c.query<{ id: string; canal: string; provedor: string; aberta: boolean }>(
    `select cv.id, cn.nome as canal, cn.provedor, cv.situacao <> 'resolvida' as aberta
       from conversas_de_chamado cc
       join conversas_com_contatos cv on cv.id = cc.conversa_id and cv.empresa_id = cc.empresa_id
       join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
      where cc.empresa_id = empresa_ativa() and cc.chamado_id = $1
      order by (cv.situacao <> 'resolvida') desc, cv.ultima_mensagem_em desc nulls last`,
    [chamado.id],
  );
  const email = await emailDoContato(c, chamado.contato.id);
  return { conversas: conversas.rows, email: email ? mascararEmail(email) : null };
}

/** As tarefas criadas a partir do chamado, da mais nova para a mais antiga. */
export async function tarefasDoChamado(c: pg.PoolClient, chamadoId: string): Promise<TarefaDoChamado[]> {
  const r = await c.query<{
    id: string;
    titulo: string;
    status: string;
    pessoa_id: string | null;
    nome: string | null;
  }>(
    `select t.id, t.titulo, t.status, t.responsavel_pessoa_id as pessoa_id, p.nome
       from tarefas_de_chamado tc
       join tarefas t on t.id = tc.tarefa_id and t.empresa_id = tc.empresa_id
       left join pessoas p on p.id = t.responsavel_pessoa_id
      where tc.empresa_id = empresa_ativa() and tc.chamado_id = $1
      order by tc.criada_em desc`,
    [chamadoId],
  );
  return r.rows.map((x) => ({
    id: x.id,
    titulo: x.titulo,
    status: x.status,
    responsavel: x.pessoa_id ? { id: x.pessoa_id, nome: x.nome ?? "" } : null,
  }));
}

/** Confere o formato e o antivírus e grava o anexo no depósito. Devolve o id, o caminho e o tamanho. */
export async function guardarAnexoDoChamado(
  arquivos: ServicosDosAnexos | null,
  empresaId: string,
  tipo: TipoDeAnexoDoChamado,
  base64: string,
): Promise<{ id: string; caminho: string; tamanho: number }> {
  if (!arquivos) throw new RecusaDoAtendimento("Os arquivos ainda não estão ligados neste ambiente.");
  const dados = Buffer.from(base64, "base64");
  if (dados.length === 0 || dados.length > TAMANHO_MAXIMO_DO_COMPROVANTE)
    throw new RecusaDoAtendimento("O anexo precisa ter até 25 MB.");
  if (!comprovanteConfere(tipo, dados))
    throw new RecusaDoAtendimento("O arquivo não é do formato informado.");
  let limpo: boolean;
  try {
    limpo = (await arquivos.antivirus.conferir(dados)).limpo;
  } catch {
    throw new RecusaDoAtendimento("O antivírus está fora do ar. Tente de novo em alguns minutos.");
  }
  if (!limpo) throw new RecusaDoAtendimento("O antivírus recusou esse arquivo.");
  const id = crypto.randomUUID();
  const caminho = `atendimento/${empresaId}/${id}`;
  await arquivos.deposito.gravar(caminho, dados, tipo);
  return { id, caminho, tamanho: dados.length };
}

/**
 * Grava o anexo já guardado no depósito, com o acontecimento "anexou" (só o id e o formato nos detalhes). Fechado não
 * recebe anexo; cada chamado tem até MAXIMO_DE_ANEXOS_NO_CHAMADO.
 */
export async function gravarAnexoDoChamado(
  c: pg.PoolClient,
  /** A equipe, ou o contato pelo portal (M11-08). */
  autor: AutorDoChamado | { contatoId: string },
  chamadoId: string,
  dados: { id: string; nome: string; tipo: TipoDeAnexoDoChamado; tamanho: number; caminho: string },
): Promise<void> {
  const ch = await c.query<{ situacao: SituacaoDoChamado }>(
    "select situacao from chamados where id = $1 and empresa_id = empresa_ativa() for update",
    [chamadoId],
  );
  const situacao = ch.rows[0]?.situacao;
  if (!situacao) throw new RecusaDoAtendimento("Chamado não encontrado.");
  if (situacao === "fechado") throw new RecusaDoAtendimento("O chamado fechado não recebe anexos.");
  const n = await c.query<{ n: string }>(
    "select count(*) as n from anexos_de_chamado where empresa_id = empresa_ativa() and chamado_id = $1",
    [chamadoId],
  );
  if (Number(n.rows[0]?.n ?? 0) >= MAXIMO_DE_ANEXOS_NO_CHAMADO)
    throw new RecusaDoAtendimento(`Cada chamado tem até ${MAXIMO_DE_ANEXOS_NO_CHAMADO} anexos.`);
  await c.query(
    `insert into anexos_de_chamado (id, empresa_id, chamado_id, nome, tipo, tamanho, caminho, enviado_por_pessoa_id,
                                    enviado_por_agente_id, enviado_por_contato_id)
     values ($1, empresa_ativa(), $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      dados.id,
      chamadoId,
      dados.nome.trim(),
      dados.tipo,
      dados.tamanho,
      dados.caminho,
      "contatoId" in autor || autor.agenteId ? null : autor.pessoaId,
      "contatoId" in autor ? null : autor.agenteId,
      "contatoId" in autor ? autor.contatoId : null,
    ],
  );
  await registrarNoChamado(c, chamadoId, "anexou", autor, {
    detalhes: { anexoId: dados.id, tipo: dados.tipo },
  });
  // O anexo do cliente não conta como a equipe agindo: o chamado novo continua novo.
  if (!("contatoId" in autor)) await abrirSeNovo(c, chamadoId);
  await c.query("update chamados set atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()", [
    chamadoId,
  ]);
}

/**
 * Apaga o anexo do chamado (decisão 0119): quem anexou apaga o próprio arquivo; o administrador e o gestor do
 * atendimento (`gestor`) apagam qualquer um. O registro sai, o arquivo entra na fila que apaga do depósito (gatilho no
 * banco) e a linha do tempo ganha "apagou_anexo". Devolve falso se o anexo não é deste chamado.
 */
export async function apagarAnexoDoChamado(
  c: pg.PoolClient,
  autor: AutorDoChamado | { contatoId: string },
  chamadoId: string,
  anexoId: string,
  opcoes: { gestor?: boolean } = {},
): Promise<boolean> {
  const r = await c.query<{
    tipo: TipoDeAnexoDoChamado;
    enviado_por_pessoa_id: string | null;
    enviado_por_contato_id: string | null;
  }>(
    `select tipo, enviado_por_pessoa_id, enviado_por_contato_id from anexos_de_chamado
      where empresa_id = empresa_ativa() and chamado_id = $1 and id = $2`,
    [chamadoId, anexoId],
  );
  const a = r.rows[0];
  if (!a) return false;
  const meu =
    "contatoId" in autor
      ? a.enviado_por_contato_id === autor.contatoId
      : autor.agenteId === null && a.enviado_por_pessoa_id === autor.pessoaId;
  if (!meu && !opcoes.gestor)
    throw new RecusaDoAtendimento(
      "contatoId" in autor
        ? "Só quem anexou apaga este arquivo."
        : "Só quem anexou, o administrador ou o gestor do atendimento apagam este arquivo.",
    );
  await c.query("delete from anexos_de_chamado where empresa_id = empresa_ativa() and id = $1", [anexoId]);
  await registrarNoChamado(c, chamadoId, "apagou_anexo", autor, { detalhes: { anexoId, tipo: a.tipo } });
  await c.query("update chamados set atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()", [
    chamadoId,
  ]);
  return true;
}

export async function caminhoDoAnexoDoChamado(
  c: pg.PoolClient,
  chamadoId: string,
  anexoId: string,
): Promise<{ caminho: string; nome: string; tipo: string } | null> {
  const r = await c.query<{ caminho: string; nome: string; tipo: string }>(
    `select caminho, nome, tipo from anexos_de_chamado
      where empresa_id = empresa_ativa() and chamado_id = $1 and id = $2`,
    [chamadoId, anexoId],
  );
  return r.rows[0] ?? null;
}
