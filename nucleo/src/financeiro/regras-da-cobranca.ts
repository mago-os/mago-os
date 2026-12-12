/**
 * As regras da cobrança (M10-14, decisão 0097): os canais em que a cobrança vai ao cliente e os limites da régua, sem
 * ligação com as regras das cadências de vendas.
 * 1. Uma linha por empresa; sem ela, os valores iniciais (todos os canais, silêncio das 20h às 8h, sem domingo, 7 por
 *    semana).
 * 2. Os canais de uma conta: os do contrato, senão os do funil do negócio, senão os da empresa. O passo da régua pode
 *    trocar só para ele.
 * 3. O limite da régua conta só os lembretes da régua (as cadências contam à parte), e no máximo um lembrete por
 *    cobrança por dia.
 */
import {
  CANAIS_DA_COBRANCA,
  type CanalDaCobranca,
  REGRAS_DA_COBRANCA_PADRAO,
  type RegrasDaCobranca,
} from "@mago-os/contratos";
import type pg from "pg";
import { diaNoFuso } from "../rotinas/horarios.ts";
import { fusoDaEmpresa } from "../tarefas/planejamento.ts";
import { fimDoSilencio } from "../vendas/cadencias.ts";

/** Os canais na ordem do contrato, sem repetir e só os conhecidos (o banco guarda texto). */
export const canaisEmOrdem = (canais: readonly string[]): CanalDaCobranca[] =>
  CANAIS_DA_COBRANCA.filter((c) => canais.includes(c));

export async function buscarRegrasDaCobranca(c: pg.PoolClient): Promise<RegrasDaCobranca> {
  const r = await c.query<{ canais: string[]; inicio: string; fim: string; dias: number[]; limite: number }>(
    `select canais, to_char(silencio_inicio, 'HH24:MI') as inicio, to_char(silencio_fim, 'HH24:MI') as fim,
            dias_da_semana as dias, limite_por_semana as limite
       from regras_da_cobranca where empresa_id = empresa_ativa()`,
  );
  const l = r.rows[0];
  if (!l) return { ...REGRAS_DA_COBRANCA_PADRAO, canais: [...REGRAS_DA_COBRANCA_PADRAO.canais] };
  return {
    canais: canaisEmOrdem(l.canais),
    silencioInicio: l.inicio,
    silencioFim: l.fim,
    diasDaSemana: [...l.dias].map(Number).sort((a, b) => a - b),
    limitePorSemana: l.limite,
  };
}

export async function salvarRegrasDaCobranca(
  c: pg.PoolClient,
  r: RegrasDaCobranca,
): Promise<RegrasDaCobranca> {
  await c.query(
    `insert into regras_da_cobranca (empresa_id, canais, silencio_inicio, silencio_fim, dias_da_semana, limite_por_semana)
     values (empresa_ativa(), $1, $2, $3, $4, $5)
     on conflict (empresa_id) do update set canais = excluded.canais, silencio_inicio = excluded.silencio_inicio,
       silencio_fim = excluded.silencio_fim, dias_da_semana = excluded.dias_da_semana,
       limite_por_semana = excluded.limite_por_semana, atualizado_em = now()`,
    [
      canaisEmOrdem(r.canais),
      r.silencioInicio,
      r.silencioFim,
      [...new Set(r.diasDaSemana)],
      r.limitePorSemana,
    ],
  );
  return buscarRegrasDaCobranca(c);
}

/** Os canais da cobrança de uma conta a receber: os do contrato, os do funil do negócio ou os da empresa. */
export async function canaisDaConta(c: pg.PoolClient, lancamentoId: string): Promise<CanalDaCobranca[]> {
  const r = await c.query<{ canais: string[] | null }>(
    `select coalesce(k.canais_da_cobranca, f.canais_da_cobranca) as canais
       from lancamentos_financeiros l
       left join contratos_financeiros k on k.id = l.contrato_id and k.empresa_id = l.empresa_id
       left join negocios n on n.id = coalesce(l.negocio_id, k.negocio_id) and n.empresa_id = l.empresa_id
       left join funis f on f.id = n.funil_id and f.empresa_id = n.empresa_id
      where l.id = $1 and l.empresa_id = empresa_ativa()`,
    [lancamentoId],
  );
  const proprios = r.rows[0]?.canais;
  return proprios?.length ? canaisEmOrdem(proprios) : (await buscarRegrasDaCobranca(c)).canais;
}

/** Os canais da cobrança do aceite de uma proposta: os do funil, ou os da empresa. */
export async function canaisDoFunil(c: pg.PoolClient, funilId: string): Promise<CanalDaCobranca[]> {
  const r = await c.query<{ canais: string[] | null }>(
    "select canais_da_cobranca as canais from funis where id = $1 and empresa_id = empresa_ativa()",
    [funilId],
  );
  const proprios = r.rows[0]?.canais;
  return proprios?.length ? canaisEmOrdem(proprios) : (await buscarRegrasDaCobranca(c)).canais;
}

/** O dia da semana no fuso (0 domingo a 6 sábado). */
export function diaDaSemanaNoFuso(agora: Date, fuso: string): number {
  return new Date(`${diaNoFuso(agora, fuso)}T12:00:00Z`).getUTCDay();
}

const comoRegrasDeSilencio = (r: RegrasDaCobranca) => ({
  silencioInicio: r.silencioInicio,
  silencioFim: r.silencioFim,
  limitePorSemana: r.limitePorSemana,
});

/** A régua pode mandar agora: fora do silêncio e num dia da lista. */
export function reguaPodeMandar(r: RegrasDaCobranca, fuso: string, agora: Date): boolean {
  if (!r.diasDaSemana.includes(diaDaSemanaNoFuso(agora, fuso))) return false;
  return fimDoSilencio(comoRegrasDeSilencio(r), fuso, agora) === null;
}

/** Quantos segundos até o fim do silêncio da cobrança (0 fora dele): a mensagem da fatura espera no WhatsApp. */
export function segundosAteOFimDoSilencio(r: RegrasDaCobranca, fuso: string, agora: Date): number {
  const fim = fimDoSilencio(comoRegrasDeSilencio(r), fuso, agora);
  return fim ? Math.max(0, Math.ceil((fim.getTime() - agora.getTime()) / 1000)) : 0;
}

/** Quantos segundos a mensagem da fatura espera no WhatsApp nesta empresa (0 fora do silêncio da cobrança). */
export async function esperaDoSilencio(c: pg.PoolClient, agora = new Date()): Promise<number> {
  return segundosAteOFimDoSilencio(await buscarRegrasDaCobranca(c), await fusoDaEmpresa(c), agora);
}

/**
 * Os lembretes da régua que o contato recebeu nos últimos 7 dias (o limite da cobrança; as cadências contam à parte).
 * Conta o que saiu de verdade e o que o agente ainda está escrevendo (o que falhou não conta).
 */
export async function lembretesDaReguaNaSemana(
  c: pg.PoolClient,
  contatoId: string,
  agora: Date,
): Promise<number> {
  const r = await c.query<{ n: number }>(
    `select count(*)::int as n from envios_de_regua e
       left join execucoes_de_agente x on x.id = e.execucao_id and x.empresa_id = e.empresa_id
       left join emails_aos_contatos m on m.id = e.email_id and m.empresa_id = e.empresa_id
      where e.empresa_id = empresa_ativa() and e.contato_id = $1 and not e.pulado
        and e.enviado_em > $2::timestamptz - interval '7 days'
        and (e.mensagem_id is not null or x.situacao in ('na_fila', 'rodando') or m.situacao in ('pendente', 'enviado'))`,
    [contatoId, agora],
  );
  return Number(r.rows[0]?.n ?? 0);
}
