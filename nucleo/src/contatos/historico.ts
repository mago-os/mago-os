/**
 * O histórico do contato (M8-01, ajuste de 13/12/2026, decisão 0101): tudo o que aconteceu com o contato numa linha
 * do tempo só. Só leitura, a partir do que já está guardado. Cada grupo segue a permissão de quem olha, com as mesmas
 * regras das listas de cada módulo (conversas, negócios, lançamentos, contratos e tarefas): primeiro saem os ids que
 * todos os que olham alcançam (a pessoa; no agente, quem pediu e o responsável), e só deles saem os acontecimentos.
 */
import {
  dinheiroParaMostrar,
  type GrupoDoHistorico,
  type HistoricoDoContato,
  type ItemDoHistorico,
  LIMITE_DO_HISTORICO,
  type Moeda,
  NOMES_DAS_RESPOSTAS_DO_CONTATO,
  NOMES_DAS_SITUACOES_DO_CHAMADO,
  NOMES_DOS_EMAILS_AO_CONTATO,
  NOMES_STATUS_TAREFA,
  nomeDoDiaDoPasso,
  type RespostaDoContato,
  type SituacaoDeConversa,
  type SituacaoDoChamado,
  type Tarefa,
  type TipoDeEmailAoContato,
  type TipoDoHistorico,
} from "@mago-os/contratos";
import type pg from "pg";
import { condicaoDosChamados, quemOlhaChamados } from "../atendimento/servico.ts";
import { condicaoDasConversas, quemOlhaConversas } from "../conversas/servico.ts";
import { condicaoDosContratos as alcanceDosContratos } from "../financeiro/contratos.ts";
import { condicaoDosLancamentos as alcanceDosLancamentos } from "../financeiro/lancamentos.ts";
import { filtroDaAcao, type PermissoesNaEmpresa } from "../permissoes/verificar.ts";
import { condicaoDosNegocios, quemOlhaNegocios } from "../vendas/servico.ts";

/** Quem olha: a pessoa (na tela) ou quem pediu e o responsável pelo agente (vale o menor). */
export interface OlharDoHistorico {
  pessoaId: string;
  permissoes: PermissoesNaEmpresa;
}

export interface OpcoesDoHistorico {
  grupo?: GrupoDoHistorico;
  /** Só o que aconteceu antes deste instante (a próxima página). */
  antes?: string;
  limite?: number;
  /** As tarefas ligadas ao contato que todos os que olham veem (nulo: não veem tarefas). */
  tarefas: (c: pg.PoolClient) => Promise<Tarefa[] | null>;
}

const NOMES_DAS_SITUACOES_DA_CONVERSA: Record<SituacaoDeConversa, string> = {
  aberta: "aberta",
  esperando_cliente: "esperando o cliente",
  esperando_equipe: "esperando a equipe",
  resolvida: "resolvida",
};

const NOMES_DAS_FORMAS: Record<string, string> = {
  boleto: "boleto",
  pix: "Pix",
  cartao: "cartão",
  o_cliente_escolhe: "o cliente escolhe",
};

const SITUACOES_DO_EMAIL: Record<string, string> = {
  pendente: "na fila para sair",
  enviado: "enviado",
  falhou: "não saiu",
  sem_email: "não saiu (o contato não tinha e-mail)",
};

interface Linha {
  tipo: TipoDoHistorico;
  quando: Date;
  ref: string;
  link_tipo: NonNullable<ItemDoHistorico["link"]>["tipo"] | null;
  link_id: string | null;
  quem_tipo: "contato" | "pessoa" | "agente" | "sistema" | null;
  quem_id: string | null;
  dados: Record<string, unknown>;
}

const GRUPO_DO_TIPO: Record<TipoDoHistorico, GrupoDoHistorico> = {
  conversa: "conversas",
  negocio_criado: "vendas",
  negocio_ganho: "vendas",
  negocio_perdido: "vendas",
  proposta_enviada: "vendas",
  proposta_vista: "vendas",
  proposta_aceita: "vendas",
  proposta_recusada: "vendas",
  conta_lancada: "financeiro",
  conta_paga: "financeiro",
  cobranca_gerada: "financeiro",
  cobranca_enviada: "financeiro",
  cobranca_vista: "financeiro",
  email_ao_cliente: "financeiro",
  lembrete_da_regua: "financeiro",
  contrato_criado: "financeiro",
  contrato_encerrado: "financeiro",
  tarefa_criada: "tarefas",
  tarefa_encerrada: "tarefas",
  chamado_aberto: "atendimento",
  chamado_resolvido: "atendimento",
  evento_marcado: "agenda",
  evento_respondido: "agenda",
};

/** Os acontecimentos de cada grupo (sobre os ids que quem olha alcança), num formato só. */
const ACONTECIMENTOS = `
  select 'conversa' as tipo, coalesce(cv.ultima_mensagem_em, cv.aberta_em) as quando, cv.id::text as ref,
         'conversa' as link_tipo, cv.id as link_id, null as quem_tipo, null::uuid as quem_id,
         jsonb_build_object('canal', cn.nome, 'situacao', cv.situacao, 'aberta_em', cv.aberta_em,
           'mensagens', (select count(*) from mensagens_com_contatos m
                          where m.empresa_id = cv.empresa_id and m.conversa_id = cv.id and m.tipo <> 'nota')) as dados
    from conversas_com_contatos cv
    join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
   where cv.empresa_id = empresa_ativa() and cv.id = any($2::uuid[])
  union all
  select 'negocio_criado', n.criado_em, n.id::text, 'negocio', n.id,
         case when n.criado_por_agente_id is not null then 'agente' when n.criado_por is not null then 'pessoa'
              else 'sistema' end,
         coalesce(n.criado_por_agente_id, n.criado_por),
         jsonb_build_object('titulo', n.titulo, 'valor', n.valor_centavos, 'moeda', n.moeda)
    from negocios n where n.empresa_id = empresa_ativa() and n.id = any($3::uuid[])
  union all
  select 'negocio_' || n.situacao, n.fechado_em, n.id::text, 'negocio', n.id, null, null,
         jsonb_build_object('titulo', n.titulo, 'valor', n.valor_centavos, 'moeda', n.moeda)
    from negocios n
   where n.empresa_id = empresa_ativa() and n.id = any($3::uuid[]) and n.situacao in ('ganho', 'perdido')
     and n.fechado_em is not null
  union all
  select 'proposta_enviada', p.enviada_em, p.id::text, 'negocio', p.negocio_id,
         case when p.enviada_por_agente_id is not null then 'agente' when p.enviada_por is not null then 'pessoa'
              else 'sistema' end,
         coalesce(p.enviada_por_agente_id, p.enviada_por),
         jsonb_build_object('numero', p.numero, 'versao', p.versao, 'valor', p.valor_centavos, 'moeda', p.moeda)
    from propostas p
   where p.empresa_id = empresa_ativa() and p.negocio_id = any($3::uuid[]) and p.enviada_em is not null
  union all
  select 'proposta_vista', p.vista_em, p.id::text, 'negocio', p.negocio_id, 'contato', null,
         jsonb_build_object('numero', p.numero, 'versao', p.versao)
    from propostas p
   where p.empresa_id = empresa_ativa() and p.negocio_id = any($3::uuid[]) and p.vista_em is not null
  union all
  select 'proposta_recusada', p.recusada_em, p.id::text, 'negocio', p.negocio_id, 'contato', null,
         jsonb_build_object('numero', p.numero, 'versao', p.versao)
    from propostas p
   where p.empresa_id = empresa_ativa() and p.negocio_id = any($3::uuid[]) and p.recusada_em is not null
  union all
  select 'proposta_aceita', a.aceito_em, p.id::text, 'negocio', p.negocio_id, 'contato', null,
         jsonb_build_object('numero', p.numero, 'versao', p.versao, 'valor', p.valor_centavos, 'moeda', p.moeda)
    from propostas p
    join aceites_de_proposta a on a.proposta_id = p.id and a.empresa_id = p.empresa_id
   where p.empresa_id = empresa_ativa() and p.negocio_id = any($3::uuid[])
  union all
  select 'conta_lancada', l.criado_em, l.id::text,
         case when l.tipo = 'despesa' then 'conta_a_pagar' else 'conta_a_receber' end, l.id,
         case when l.lancado_por_agente_id is not null then 'agente' when l.lancado_por_pessoa_id is not null
              then 'pessoa' else 'sistema' end,
         coalesce(l.lancado_por_agente_id, l.lancado_por_pessoa_id),
         jsonb_build_object('descricao', l.descricao, 'tipo', l.tipo, 'valor', l.valor_centavos, 'moeda', l.moeda,
           'vencimento', to_char(l.vencimento, 'DD/MM/YYYY'))
    from lancamentos_financeiros l where l.empresa_id = empresa_ativa() and l.id = any($4::uuid[])
  union all
  select 'conta_paga',
         coalesce((select max(cb.paga_em) from cobrancas cb
                    where cb.empresa_id = l.empresa_id and cb.lancamento_id = l.id and cb.paga_em is not null),
                  l.pago_em::timestamptz),
         l.id::text,
         case when l.tipo = 'despesa' then 'conta_a_pagar' else 'conta_a_receber' end, l.id, case when l.tipo = 'receita' then 'contato' else null end, null,
         jsonb_build_object('descricao', l.descricao, 'tipo', l.tipo, 'valor', l.valor_centavos, 'moeda', l.moeda)
    from lancamentos_financeiros l
   where l.empresa_id = empresa_ativa() and l.id = any($4::uuid[]) and l.situacao = 'pago' and l.pago_em is not null
  union all
  select 'cobranca_gerada', cb.criada_em, cb.id::text, 'conta_a_receber', cb.lancamento_id,
         case when cb.criada_por_agente_id is not null then 'agente' when cb.criada_por_pessoa_id is not null
              then 'pessoa' else 'sistema' end,
         coalesce(cb.criada_por_agente_id, cb.criada_por_pessoa_id),
         jsonb_build_object('valor', cb.valor_centavos, 'moeda', cb.moeda, 'forma', cb.forma,
           'vencimento', to_char(cb.vencimento, 'DD/MM/YYYY'))
    from cobrancas cb where cb.empresa_id = empresa_ativa() and cb.lancamento_id = any($4::uuid[])
  union all
  select 'cobranca_enviada', cb.enviada_em, cb.id::text, 'conta_a_receber', cb.lancamento_id,
         case when cb.enviada_por is not null then 'pessoa' else 'sistema' end, cb.enviada_por,
         jsonb_build_object('valor', cb.valor_centavos, 'moeda', cb.moeda)
    from cobrancas cb
   where cb.empresa_id = empresa_ativa() and cb.lancamento_id = any($4::uuid[]) and cb.enviada_em is not null
  union all
  select 'cobranca_vista', cb.vista_em, cb.id::text, 'conta_a_receber', cb.lancamento_id, 'contato', null,
         jsonb_build_object('valor', cb.valor_centavos, 'moeda', cb.moeda)
    from cobrancas cb
   where cb.empresa_id = empresa_ativa() and cb.lancamento_id = any($4::uuid[]) and cb.vista_em is not null
  union all
  select 'email_ao_cliente', coalesce(e.enviado_em, e.criado_em), e.id::text, 'conta_a_receber',
         (select x from unnest(e.lancamento_ids) x where x = any($4::uuid[]) limit 1), 'sistema', null,
         jsonb_build_object('tipo', e.tipo, 'situacao', e.situacao, 'para', e.para)
    from emails_aos_contatos e
   where e.empresa_id = empresa_ativa() and e.contato_id = $1 and e.tipo <> 'lembrete_da_regua'
     and (e.lancamento_ids && $4::uuid[]
          or e.contrato_id = any($5::uuid[])
          or e.proposta_id in (select p.id from propostas p
                                where p.empresa_id = empresa_ativa() and p.negocio_id = any($3::uuid[])))
  union all
  select 'lembrete_da_regua', r.enviado_em, r.id::text, 'conta_a_receber', r.lancamento_id, 'sistema', null,
         jsonb_build_object('dias', r.dias, 'conversa', r.mensagem_id is not null or r.execucao_id is not null,
           'email', r.email_id is not null)
    from envios_de_regua r
   where r.empresa_id = empresa_ativa() and r.lancamento_id = any($4::uuid[]) and not r.pulado
     and r.enviado_em is not null
  union all
  select 'contrato_criado', k.criado_em, k.id::text, 'contrato', k.id,
         case when k.criado_por_agente_id is not null then 'agente' when k.criado_por_pessoa_id is not null
              then 'pessoa' else 'sistema' end,
         coalesce(k.criado_por_agente_id, k.criado_por_pessoa_id),
         jsonb_build_object('titulo', k.titulo, 'valor', k.valor_centavos, 'moeda', k.moeda,
           'periodicidade', k.periodicidade)
    from contratos_financeiros k where k.empresa_id = empresa_ativa() and k.id = any($5::uuid[])
  union all
  select 'contrato_encerrado', k.encerrado_em, k.id::text, 'contrato', k.id, null, null,
         jsonb_build_object('titulo', k.titulo)
    from contratos_financeiros k
   where k.empresa_id = empresa_ativa() and k.id = any($5::uuid[]) and k.encerrado_em is not null
  union all
  select 'chamado_aberto', ch.criado_em, ch.id::text, 'chamado', ch.id,
         case when ch.criado_por_agente_id is not null then 'agente' when ch.criado_por is not null then 'pessoa'
              when ch.origem in ('portal', 'central', 'conversa') then 'contato' else 'sistema' end,
         coalesce(ch.criado_por_agente_id, ch.criado_por),
         jsonb_build_object('numero', ch.numero, 'titulo', ch.titulo, 'situacao', ch.situacao)
    from chamados ch where ch.empresa_id = empresa_ativa() and ch.id = any($9::uuid[])
  union all
  select 'chamado_resolvido', ch.resolvido_em, ch.id::text, 'chamado', ch.id, null, null,
         jsonb_build_object('numero', ch.numero, 'titulo', ch.titulo)
    from chamados ch
   where ch.empresa_id = empresa_ativa() and ch.id = any($9::uuid[]) and ch.resolvido_em is not null
  union all
  select 'evento_marcado', x.convidado_em, ev.id::text || ':' || x.contato_id::text, 'evento', ev.id,
         case when ev.criado_por_agente_id is not null then 'agente' else 'pessoa' end,
         coalesce(ev.criado_por_agente_id, ev.criado_por),
         jsonb_build_object('titulo', ev.titulo, 'inicio', ev.inicio_em, 'fuso', ev.fuso,
           'dia_inteiro', ev.dia_inteiro, 'situacao', ev.situacao)
    from contatos_de_evento x join eventos ev on ev.id = x.evento_id and ev.empresa_id = x.empresa_id
   where x.empresa_id = empresa_ativa() and x.contato_id = $1 and ev.id = any($10::uuid[])
  union all
  select 'evento_respondido', x.respondeu_em, ev.id::text || ':' || x.contato_id::text, 'evento', ev.id,
         'contato', null, jsonb_build_object('titulo', ev.titulo, 'resposta', x.resposta, 'recado', x.recado)
    from contatos_de_evento x join eventos ev on ev.id = x.evento_id and ev.empresa_id = x.empresa_id
   where x.empresa_id = empresa_ativa() and x.contato_id = $1 and ev.id = any($10::uuid[])
     and x.respondeu_em is not null`;

const dinheiro = (d: Record<string, unknown>) =>
  dinheiroParaMostrar(Number(d.valor ?? 0), (d.moeda as Moeda | undefined) ?? "BRL");
const proposta = (d: Record<string, unknown>) =>
  `Proposta Nº ${d.numero}${Number(d.versao) > 1 ? ` (versão ${d.versao})` : ""}`;

/** O título e o detalhe de cada acontecimento. */
function texto(l: Linha): { titulo: string; detalhe: string | null } {
  const d = l.dados;
  switch (l.tipo) {
    case "conversa": {
      const n = Number(d.mensagens ?? 0);
      return {
        titulo: `Conversa em ${d.canal}`,
        detalhe: `${n} ${n === 1 ? "mensagem" : "mensagens"}, ${NOMES_DAS_SITUACOES_DA_CONVERSA[d.situacao as SituacaoDeConversa] ?? d.situacao}`,
      };
    }
    case "negocio_criado":
      return { titulo: `Negócio criado: ${d.titulo}`, detalhe: dinheiro(d) };
    case "negocio_ganho":
      return { titulo: `Negócio ganho: ${d.titulo}`, detalhe: dinheiro(d) };
    case "negocio_perdido":
      return { titulo: `Negócio perdido: ${d.titulo}`, detalhe: null };
    case "proposta_enviada":
      return { titulo: `${proposta(d)} enviada`, detalhe: dinheiro(d) };
    case "proposta_vista":
      return { titulo: `${proposta(d)} aberta pelo contato`, detalhe: null };
    case "proposta_aceita":
      return { titulo: `${proposta(d)} aceita`, detalhe: dinheiro(d) };
    case "proposta_recusada":
      return { titulo: `${proposta(d)} recusada`, detalhe: null };
    case "conta_lancada":
      return {
        titulo: `${d.tipo === "despesa" ? "Conta a pagar" : "Conta a receber"} lançada: ${d.descricao}`,
        detalhe: `${dinheiro(d)}, vence em ${d.vencimento}`,
      };
    case "conta_paga":
      return {
        titulo: `${d.tipo === "despesa" ? "Conta paga" : "Pagamento recebido"}: ${d.descricao}`,
        detalhe: dinheiro(d),
      };
    case "cobranca_gerada":
      return {
        titulo: "Cobrança gerada",
        detalhe: `${dinheiro(d)} por ${NOMES_DAS_FORMAS[String(d.forma)] ?? d.forma}, vence em ${d.vencimento}`,
      };
    case "cobranca_enviada":
      return { titulo: "Cobrança enviada ao contato", detalhe: dinheiro(d) };
    case "cobranca_vista":
      return { titulo: "Cobrança aberta pelo contato", detalhe: dinheiro(d) };
    case "email_ao_cliente":
      return {
        titulo: `E-mail: ${NOMES_DOS_EMAILS_AO_CONTATO[d.tipo as TipoDeEmailAoContato] ?? d.tipo}`,
        detalhe: `${SITUACOES_DO_EMAIL[String(d.situacao)] ?? d.situacao}${d.para ? `, para ${d.para}` : ""}`,
      };
    case "lembrete_da_regua": {
      const canais = [d.conversa ? "WhatsApp" : null, d.email ? "e-mail" : null].filter(Boolean).join(" e ");
      return {
        titulo: `Lembrete da régua: ${nomeDoDiaDoPasso(Number(d.dias)).toLowerCase()}`,
        detalhe: canais ? `Por ${canais}` : null,
      };
    }
    case "contrato_criado":
      return { titulo: `Contrato criado: ${d.titulo}`, detalhe: `${dinheiro(d)}, ${d.periodicidade}` };
    case "contrato_encerrado":
      return { titulo: `Contrato encerrado: ${d.titulo}`, detalhe: null };
    case "chamado_aberto":
      return {
        titulo: `Chamado #${d.numero} aberto: ${d.titulo}`,
        detalhe: NOMES_DAS_SITUACOES_DO_CHAMADO[d.situacao as SituacaoDoChamado] ?? null,
      };
    case "chamado_resolvido":
      return { titulo: `Chamado #${d.numero} resolvido: ${d.titulo}`, detalhe: null };
    case "evento_marcado": {
      const inicio = new Date(String(d.inicio));
      const quando = inicio.toLocaleString("pt-BR", {
        timeZone: String(d.fuso ?? "America/Sao_Paulo"),
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        ...(d.dia_inteiro ? {} : { hour: "2-digit", minute: "2-digit" }),
      });
      return {
        titulo: `Reunião marcada: ${d.titulo}`,
        detalhe: `${quando}${d.situacao === "cancelado" ? ", cancelada" : ""}`,
      };
    }
    case "evento_respondido":
      return {
        titulo: `${NOMES_DAS_RESPOSTAS_DO_CONTATO[d.resposta as RespostaDoContato] ?? d.resposta}: ${d.titulo}`,
        detalhe: d.recado ? String(d.recado) : null,
      };
    default:
      return { titulo: String(l.tipo), detalhe: null };
  }
}

/** Os ids de cada grupo que todos os que olham alcançam (nulo: o grupo fica de fora). */
async function idsQueVeem(c: pg.PoolClient, olham: OlharDoHistorico[], contatoId: string) {
  const ids = async (sql: (valores: unknown[]) => string): Promise<string[]> => {
    const valores: unknown[] = [contatoId];
    const r = await c.query<{ id: string }>(sql(valores), valores);
    return r.rows.map((l) => l.id);
  };
  const conversas = olham.map((o) => quemOlhaConversas(o.permissoes, o.pessoaId, "ver"));
  const negocios = olham.map((o) => quemOlhaNegocios(o.permissoes, o.pessoaId, "ver"));
  const financeiro = olham.map((o) => filtroDaAcao(o.permissoes, o.pessoaId, "financeiro", "ver"));
  const veFinanceiro = financeiro.every((f) => f !== null);
  const chamados = olham.map((o) => quemOlhaChamados(o.permissoes, o.pessoaId, "ver"));
  // Os eventos com o contato: quem tem "agenda.ver" com alcance "tudo" vê todos; os outros, os que criaram ou em que
  // são participantes.
  const agenda = olham.map((o) => ({
    pessoaId: o.pessoaId,
    alcance: o.permissoes.modulos.get("agenda")?.acoes.ver,
  }));
  return {
    conversas: conversas.some((q) => q.alcance === "nada")
      ? null
      : await ids(
          (v) => `select cv.id from conversas_com_contatos cv
                    join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
                   where cv.empresa_id = empresa_ativa() and cv.contato_id = $1 and ${condicaoDasConversas(conversas, v)}`,
        ),
    negocios: negocios.some((q) => q.alcance === "nada")
      ? null
      : await ids(
          (v) => `select n.id from negocios n
                   where n.empresa_id = empresa_ativa() and n.contato_id = $1 and ${condicaoDosNegocios(negocios, v)}`,
        ),
    lancamentos: !veFinanceiro
      ? null
      : await ids(
          (v) => `select l.id from lancamentos_financeiros l
                   where l.empresa_id = empresa_ativa() and l.contato_id = $1${financeiro
                     .map((f) => alcanceDosLancamentos(f as NonNullable<typeof f>, v))
                     .join("")}`,
        ),
    contratos: !veFinanceiro
      ? null
      : await ids(
          (v) => `select k.id from contratos_financeiros k
                   where k.empresa_id = empresa_ativa() and k.contato_id = $1${financeiro
                     .map((f) => alcanceDosContratos(f as NonNullable<typeof f>, v))
                     .join("")}`,
        ),
    chamados: chamados.some((q) => q.alcance === "nada")
      ? null
      : await ids(
          (v) => `select ch.id from chamados ch
                   where ch.empresa_id = empresa_ativa() and ch.contato_id = $1 and ${condicaoDosChamados(chamados, v)}`,
        ),
    eventos: agenda.some((q) => !q.alcance || q.alcance === "nada")
      ? null
      : await ids(
          (
            v,
          ) => `select e.id from contatos_de_evento x join eventos e on e.id = x.evento_id and e.empresa_id = x.empresa_id
                   where x.empresa_id = empresa_ativa() and x.contato_id = $1${agenda
                     .filter((q) => q.alcance !== "tudo")
                     .map((q) => {
                       v.push(q.pessoaId);
                       const n = v.length;
                       return ` and (e.criado_por = $${n} or exists (select 1 from participantes_de_evento pe
                                 where pe.empresa_id = e.empresa_id and pe.evento_id = e.id and pe.pessoa_id = $${n}))`;
                     })
                     .join("")}`,
        ),
  };
}

/** Os nomes das pessoas e dos agentes que aparecem na página. */
async function nomesDe(c: pg.PoolClient, linhas: Linha[]) {
  const pessoas = [
    ...new Set(linhas.filter((l) => l.quem_tipo === "pessoa" && l.quem_id).map((l) => l.quem_id)),
  ];
  const agentes = [
    ...new Set(linhas.filter((l) => l.quem_tipo === "agente" && l.quem_id).map((l) => l.quem_id)),
  ];
  const nomes = new Map<string, string>();
  if (pessoas.length) {
    const r = await c.query<{ id: string; nome: string }>(
      `select p.id, p.nome from pessoas p
        where p.id = any($1::uuid[])
          and exists (select 1 from vinculos v where v.pessoa_id = p.id and v.empresa_id = empresa_ativa())`,
      [pessoas],
    );
    for (const l of r.rows) nomes.set(l.id, l.nome);
  }
  if (agentes.length) {
    const r = await c.query<{ id: string; nome: string }>(
      "select id, nome from agentes where empresa_id = empresa_ativa() and id = any($1::uuid[])",
      [agentes],
    );
    for (const l of r.rows) nomes.set(l.id, l.nome);
  }
  return nomes;
}

/** As tarefas do contato viram dois acontecimentos: criada e encerrada. */
function daTarefa(t: Tarefa): Linha[] {
  const autor = t.criadaPor;
  const criada: Linha = {
    tipo: "tarefa_criada",
    quando: new Date(t.criadaEm),
    ref: t.id,
    link_tipo: "tarefa",
    link_id: t.id,
    quem_tipo: autor.tipo,
    quem_id: autor.tipo === "pessoa" ? autor.pessoaId : autor.tipo === "agente" ? autor.agenteId : null,
    dados: { titulo: t.titulo },
  };
  if (!t.encerradaEm) return [criada];
  return [
    criada,
    {
      tipo: "tarefa_encerrada",
      quando: new Date(t.encerradaEm),
      ref: t.id,
      link_tipo: "tarefa",
      link_id: t.id,
      quem_tipo: null,
      quem_id: null,
      dados: { titulo: t.titulo, status: t.status },
    },
  ];
}

/**
 * Uma página do histórico do contato, do mais novo ao mais antigo. Quem chama já conferiu que todos os que olham veem
 * o contato. "antes" na resposta pede a próxima página.
 */
export async function historicoDoContato(
  c: pg.PoolClient,
  olham: OlharDoHistorico[],
  contato: { id: string; nome: string },
  o: OpcoesDoHistorico,
): Promise<HistoricoDoContato> {
  const limite = Math.max(1, Math.min(o.limite ?? LIMITE_DO_HISTORICO, 100));
  const antes = o.antes ? new Date(o.antes) : null;
  const quer = (g: GrupoDoHistorico) => !o.grupo || o.grupo === g;
  const ids = await idsQueVeem(c, olham, contato.id);
  const vazio: string[] = [];
  // Os tipos do grupo pedido; o e-mail ao cliente é do financeiro (sem ele, nem o da venda fechada aparece).
  const tipos = (Object.keys(GRUPO_DO_TIPO) as TipoDoHistorico[]).filter(
    (t) => quer(GRUPO_DO_TIPO[t]) && (t !== "email_ao_cliente" || ids.lancamentos !== null),
  );
  const r = await c.query<Linha>(
    `select * from (${ACONTECIMENTOS}) x
      where x.quando is not null and ($6::timestamptz is null or x.quando < $6::timestamptz)
        and x.tipo = any($8::text[])
      order by x.quando desc, x.ref desc limit $7`,
    [
      contato.id,
      quer("conversas") ? (ids.conversas ?? vazio) : vazio,
      // As propostas servem também para achar o e-mail da venda fechada (do financeiro).
      ids.negocios ?? vazio,
      quer("financeiro") ? (ids.lancamentos ?? vazio) : vazio,
      quer("financeiro") ? (ids.contratos ?? vazio) : vazio,
      antes,
      limite + 1,
      tipos,
      quer("atendimento") ? (ids.chamados ?? vazio) : vazio,
      quer("agenda") ? (ids.eventos ?? vazio) : vazio,
    ],
  );
  const linhas = r.rows.map((l) => ({ ...l, quando: new Date(l.quando) }));
  if (quer("tarefas")) {
    const tarefas = await o.tarefas(c);
    if (tarefas)
      linhas.push(...tarefas.flatMap(daTarefa).filter((l) => !antes || l.quando.getTime() < antes.getTime()));
  }
  linhas.sort((a, b) => b.quando.getTime() - a.quando.getTime() || (a.ref < b.ref ? 1 : -1));
  const mais = linhas.length > limite;
  const pagina = linhas.slice(0, limite);
  const nomes = await nomesDe(c, pagina);
  const itens: ItemDoHistorico[] = pagina.map((l) => {
    const t =
      l.tipo === "tarefa_criada"
        ? { titulo: `Tarefa criada: ${l.dados.titulo}`, detalhe: null }
        : l.tipo === "tarefa_encerrada"
          ? {
              titulo: `Tarefa encerrada: ${l.dados.titulo}`,
              detalhe: NOMES_STATUS_TAREFA[l.dados.status as Tarefa["status"]] ?? null,
            }
          : texto(l);
    const quem: ItemDoHistorico["quem"] =
      l.quem_tipo === "contato"
        ? { tipo: "contato", nome: contato.nome }
        : l.quem_tipo === "sistema"
          ? { tipo: "sistema", nome: "Mago OS" }
          : l.quem_tipo && l.quem_id && nomes.has(l.quem_id)
            ? { tipo: l.quem_tipo, nome: nomes.get(l.quem_id) as string }
            : null;
    return {
      id: `${l.tipo}:${l.ref}`,
      grupo: GRUPO_DO_TIPO[l.tipo],
      tipo: l.tipo,
      quando: l.quando.toISOString(),
      titulo: t.titulo,
      detalhe: t.detalhe,
      quem,
      link: l.link_tipo && l.link_id ? { tipo: l.link_tipo, id: l.link_id } : null,
    };
  });
  const ultimo = pagina.at(-1);
  return { itens, antes: mais && ultimo ? ultimo.quando.toISOString() : null };
}
