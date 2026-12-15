/**
 * Faturas, propostas e contratos do cliente no portal (M11-10, decisão 0113). Regras no contrato
 * (contratos/src/portal/financeiro.ts). Só leitura do financeiro e das vendas: o pedido de segunda via vira um chamado.
 */
import {
  type ContratoNoPortal,
  type FaturaNoPortal,
  type FinanceiroNoInicio,
  type PropostaNoPortal,
  type ReciboNoPortal,
  SITUACOES_DA_PROPOSTA_NO_PORTAL,
  type SituacaoDaFaturaNoPortal,
} from "@mago-os/contratos";
import type pg from "pg";
import { fusoDaEmpresa } from "../tarefas/planejamento.ts";
import {
  alcanceDoCliente,
  type ClienteDaSessao,
  configuracaoDoPortal,
  nomeDaEmpresa,
  RecusaDoPortal,
} from "./acesso.ts";
import { abrirChamadoNoPortal } from "./chamados.ts";

/** A aba desligada responde como se não existisse. */
export class AbaDesligada extends Error {}

async function exigirAba(c: pg.PoolClient, aba: "faturas" | "propostas" | "contratos"): Promise<void> {
  const cfg = await configuracaoDoPortal(c);
  const ligada = {
    faturas: cfg.mostraFaturas,
    propostas: cfg.mostraPropostas,
    contratos: cfg.mostraContratos,
  }[aba];
  if (!ligada) throw new AbaDesligada();
}

async function hoje(c: pg.PoolClient): Promise<string> {
  const r = await c.query<{ hoje: string }>(
    "select to_char((now() at time zone $1)::date, 'YYYY-MM-DD') as hoje",
    [await fusoDaEmpresa(c)],
  );
  return r.rows[0]?.hoje as string;
}

// --- Faturas ---------------------------------------------------------------------------------------------------------

interface LinhaDaFatura {
  id: string;
  descricao: string;
  valor_centavos: string;
  moeda: string;
  vencimento: string;
  situacao: "em_aberto" | "pago" | "cancelado";
  pago_em: string | null;
  contato: string;
  cobranca_situacao: string;
  cobranca_vencimento: string;
  link: string | null;
  boleto: string | null;
}

function paraFatura(l: LinhaDaFatura, hojeDia: string): FaturaNoPortal {
  const andamento = l.cobranca_situacao !== "cancelada";
  let situacao: SituacaoDaFaturaNoPortal;
  if (l.situacao === "pago" || l.cobranca_situacao === "paga") situacao = "paga";
  else if (l.cobranca_situacao === "estornada") situacao = "estornada";
  else if (l.cobranca_situacao === "em_analise" || l.cobranca_situacao === "confirmada")
    situacao = "em_analise";
  else {
    const vence = andamento ? l.cobranca_vencimento : l.vencimento;
    situacao = l.cobranca_situacao === "vencida" || vence < hojeDia ? "vencida" : "em_aberto";
  }
  const pagavel = situacao === "em_aberto" || situacao === "vencida";
  return {
    id: l.id,
    descricao: l.descricao,
    valorCentavos: Number(l.valor_centavos),
    moeda: l.moeda,
    // A segunda via muda o vencimento só na cobrança: vale o da cobrança em andamento.
    vencimento: andamento ? l.cobranca_vencimento : l.vencimento,
    situacao,
    pagaEm: situacao === "paga" ? l.pago_em : null,
    link: pagavel && andamento ? l.link : null,
    boleto: pagavel && andamento ? l.boleto : null,
    contato: l.contato,
  };
}

async function faturasDoCliente(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  filtro: { id?: string; emAberto?: boolean } = {},
): Promise<FaturaNoPortal[]> {
  const alcance = await alcanceDoCliente(c, cliente);
  // A cobrança mais nova de cada conta a receber (a em andamento, ou a última). Só entra quem tem alguma cobrança
  // que não foi cancelada, ou a conta paga.
  const r = await c.query<LinhaDaFatura>(
    `select l.id, l.descricao, l.valor_centavos, l.moeda, to_char(l.vencimento, 'YYYY-MM-DD') as vencimento,
            l.situacao, to_char(l.pago_em, 'YYYY-MM-DD') as pago_em, k.nome as contato,
            cb.situacao as cobranca_situacao, to_char(cb.vencimento, 'YYYY-MM-DD') as cobranca_vencimento,
            cb.link, cb.boleto
       from lancamentos_financeiros l
       join contatos k on k.empresa_id = l.empresa_id and k.id = l.contato_id
       join lateral (
         select situacao, vencimento, link, boleto from cobrancas cb
          where cb.empresa_id = l.empresa_id and cb.lancamento_id = l.id
          order by (cb.situacao = 'cancelada'), cb.criada_em desc limit 1
       ) cb on true
      where l.empresa_id = empresa_ativa() and l.tipo = 'receita' and l.situacao <> 'cancelado'
        and (l.contato_id = $1 or l.contato_id = any($2::uuid[]))
        and (cb.situacao <> 'cancelada' or l.situacao = 'pago')
        and ($3::uuid is null or l.id = $3)
        and (not $4 or l.situacao = 'em_aberto')
      order by l.vencimento desc, l.id desc
      limit 300`,
    [alcance.contatoId, alcance.organizacoes, filtro.id ?? null, filtro.emAberto ?? false],
  );
  const h = await hoje(c);
  return r.rows.map((l) => paraFatura(l, h));
}

export async function faturasNoPortal(c: pg.PoolClient, cliente: ClienteDaSessao): Promise<FaturaNoPortal[]> {
  await exigirAba(c, "faturas");
  return faturasDoCliente(c, cliente);
}

export async function faturaNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  id: string,
): Promise<FaturaNoPortal | null> {
  await exigirAba(c, "faturas");
  return (await faturasDoCliente(c, cliente, { id }))[0] ?? null;
}

export async function reciboNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  id: string,
): Promise<ReciboNoPortal | null> {
  const fatura = await faturaNoPortal(c, cliente, id);
  if (!fatura || fatura.situacao !== "paga") return null;
  return {
    fatura,
    empresa: (await nomeDaEmpresa(c)).nome,
    pagador: fatura.contato,
    emitidoEm: new Date().toISOString(),
  };
}

const reais = (centavos: number, moeda: string) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda }).format(centavos / 100);
const data = (d: string) => d.split("-").reverse().join("/");

/**
 * O cliente pede a segunda via de uma fatura em aberto ou vencida: vira um chamado (com dono e prazo, M11-02), e a
 * equipe gera a segunda via no financeiro. Com um chamado da mesma fatura ainda aberto, devolve esse.
 */
export async function pedirSegundaVia(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  id: string,
): Promise<{ chamadoId: string; novo: boolean }> {
  const fatura = await faturaNoPortal(c, cliente, id);
  if (!fatura) throw new RecusaDoPortal("Fatura não encontrada.");
  if (fatura.situacao !== "em_aberto" && fatura.situacao !== "vencida")
    throw new RecusaDoPortal("Só a fatura em aberto ou vencida tem segunda via.");
  const titulo = `Segunda via: ${fatura.descricao}`.slice(0, 200);
  const aberto = await c.query<{ id: string }>(
    `select id from chamados where empresa_id = empresa_ativa() and contato_id = $1 and origem = 'portal'
        and titulo = $2 and situacao not in ('resolvido', 'fechado') and juntado_em_id is null
      order by criado_em desc limit 1`,
    [cliente.contatoId, titulo],
  );
  if (aberto.rows[0]) return { chamadoId: aberto.rows[0].id, novo: false };
  const chamadoId = await abrirChamadoNoPortal(c, cliente, {
    titulo,
    texto: `Peço a segunda via da fatura "${fatura.descricao}", de ${reais(fatura.valorCentavos, fatura.moeda)}, com vencimento em ${data(fatura.vencimento)}.`,
  });
  return { chamadoId, novo: true };
}

// --- Propostas -------------------------------------------------------------------------------------------------------

export async function propostasNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  linkDaProposta: (id: string) => string,
): Promise<PropostaNoPortal[]> {
  await exigirAba(c, "propostas");
  const alcance = await alcanceDoCliente(c, cliente);
  const r = await c.query<{
    id: string;
    numero: number;
    versao: number;
    titulo: string;
    situacao: PropostaNoPortal["situacao"];
    valor_centavos: string;
    moeda: string;
    valida_ate: string;
    enviada_em: Date | null;
    contato: string;
  }>(
    `select p.id, p.numero, p.versao, p.titulo, p.situacao, p.valor_centavos, p.moeda,
            to_char(p.valida_ate, 'YYYY-MM-DD') as valida_ate, p.enviada_em, k.nome as contato
       from propostas p
       join negocios n on n.empresa_id = p.empresa_id and n.id = p.negocio_id
       join contatos k on k.empresa_id = n.empresa_id and k.id = n.contato_id
      where p.empresa_id = empresa_ativa() and p.situacao = any($3::text[]) and p.token_hash is not null
        and (n.contato_id = $1 or n.contato_id = any($2::uuid[]))
      order by p.enviada_em desc nulls last, p.id desc
      limit 200`,
    [alcance.contatoId, alcance.organizacoes, [...SITUACOES_DA_PROPOSTA_NO_PORTAL]],
  );
  return r.rows.map((l) => ({
    id: l.id,
    numero: l.numero,
    versao: l.versao,
    titulo: l.titulo,
    situacao: l.situacao,
    valorCentavos: Number(l.valor_centavos),
    moeda: l.moeda,
    validaAte: l.valida_ate,
    enviadaEm: l.enviada_em?.toISOString() ?? null,
    link: linkDaProposta(l.id),
    contato: l.contato,
  }));
}

// --- Contratos -------------------------------------------------------------------------------------------------------

export async function contratosNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
): Promise<ContratoNoPortal[]> {
  await exigirAba(c, "contratos");
  const alcance = await alcanceDoCliente(c, cliente);
  const r = await c.query<{
    id: string;
    titulo: string;
    valor_centavos: string;
    moeda: string;
    periodicidade: ContratoNoPortal["periodicidade"];
    inicio: string;
    fim_da_vigencia: string | null;
    renovacao_automatica: boolean;
    proximo_vencimento: string;
    situacao: ContratoNoPortal["situacao"];
    contato: string;
  }>(
    `select ct.id, ct.titulo, ct.valor_centavos, ct.moeda, ct.periodicidade,
            to_char(ct.inicio, 'YYYY-MM-DD') as inicio, to_char(ct.fim_da_vigencia, 'YYYY-MM-DD') as fim_da_vigencia,
            ct.renovacao_automatica, to_char(ct.proximo_vencimento, 'YYYY-MM-DD') as proximo_vencimento,
            ct.situacao, k.nome as contato
       from contratos_financeiros ct
       join contatos k on k.empresa_id = ct.empresa_id and k.id = ct.contato_id
      where ct.empresa_id = empresa_ativa() and (ct.contato_id = $1 or ct.contato_id = any($2::uuid[]))
      order by (ct.situacao = 'encerrado'), ct.inicio desc, ct.id desc
      limit 200`,
    [alcance.contatoId, alcance.organizacoes],
  );
  const itens = await c.query<{ contrato_id: string; nome: string; quantidade: string }>(
    `select contrato_id, nome, quantidade from itens_dos_contratos_financeiros
      where empresa_id = empresa_ativa() and contrato_id = any($1::uuid[]) order by contrato_id, posicao`,
    [r.rows.map((l) => l.id)],
  );
  return r.rows.map((l) => ({
    id: l.id,
    titulo: l.titulo,
    valorCentavos: Number(l.valor_centavos),
    moeda: l.moeda,
    periodicidade: l.periodicidade,
    inicio: l.inicio,
    fimDaVigencia: l.fim_da_vigencia,
    renovacaoAutomatica: l.renovacao_automatica,
    proximoVencimento: l.situacao === "encerrado" ? null : l.proximo_vencimento,
    situacao: l.situacao,
    itens: itens.rows
      .filter((i) => i.contrato_id === l.id)
      .map((i) => ({ nome: i.nome, quantidade: Number(i.quantidade) })),
    contato: l.contato,
  }));
}

// --- O início ----------------------------------------------------------------------------------------------------------

export async function financeiroNoInicio(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
): Promise<FinanceiroNoInicio> {
  const cfg = await configuracaoDoPortal(c);
  const faturasEmAberto = cfg.mostraFaturas
    ? (await faturasDoCliente(c, cliente, { emAberto: true }))
        .filter((f) => f.situacao === "em_aberto" || f.situacao === "vencida")
        .sort((a, b) =>
          a.situacao === b.situacao
            ? a.vencimento.localeCompare(b.vencimento)
            : a.situacao === "vencida"
              ? -1
              : 1,
        )
        .slice(0, 10)
    : [];
  let propostasEsperando = 0;
  if (cfg.mostraPropostas) {
    const alcance = await alcanceDoCliente(c, cliente);
    const r = await c.query<{ n: number }>(
      `select count(*)::int as n from propostas p
         join negocios n on n.empresa_id = p.empresa_id and n.id = p.negocio_id
        where p.empresa_id = empresa_ativa() and p.situacao in ('enviada', 'vista') and p.token_hash is not null
          and (n.contato_id = $1 or n.contato_id = any($2::uuid[]))`,
      [alcance.contatoId, alcance.organizacoes],
    );
    propostasEsperando = r.rows[0]?.n ?? 0;
  }
  return {
    faturas: cfg.mostraFaturas,
    propostas: cfg.mostraPropostas,
    contratos: cfg.mostraContratos,
    faturasEmAberto,
    propostasEsperando,
  };
}
