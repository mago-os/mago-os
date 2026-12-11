/**
 * Transferências, saldos e fluxo de caixa (M10-03, decisão 0086; regras em contratos/src/financeiro/fluxo.ts).
 * Tudo roda numa conexão já aberta na empresa; quem chama confere que a pessoa pode ver os dados sensíveis do
 * financeiro (saldos e fluxo são sensíveis). Nada se apaga: a transferência errada é estornada com motivo.
 */
import {
  type AgrupamentoDoFluxo,
  contarPeriodosDoFluxo,
  type FiltroDeTransferencias,
  type FiltroDoFluxoDeCaixa,
  type FluxoDaMoeda,
  type FluxoDeCaixa,
  MAXIMO_DE_PERIODOS_DO_FLUXO,
  type PedidoDeTransferencia,
  type PeriodoDoFluxo,
  periodoPadraoDoFluxo,
  periodosDoFluxo,
  type SaldoConsolidado,
  type SaldoDaConta,
  somarDiasAoDia,
  type Transferencia,
} from "@mago-os/contratos";
import type pg from "pg";
import { RecusaDoFinanceiro } from "./servico.ts";

// ---------- Transferências ----------

interface LinhaDaTransferencia {
  id: string;
  conta_de_saida_id: string;
  conta_de_entrada_id: string;
  valor_centavos: string;
  moeda: Transferencia["moeda"];
  feita_em: string;
  descricao: string | null;
  feita_por: string;
  registrada_em: Date;
  estornada_em: Date | null;
  motivo_do_estorno: string | null;
}

const COLUNAS_DA_TRANSFERENCIA = `id, conta_de_saida_id, conta_de_entrada_id, valor_centavos, moeda,
  to_char(feita_em, 'YYYY-MM-DD') as feita_em, descricao, feita_por, registrada_em, estornada_em, motivo_do_estorno`;

function paraTransferencia(l: LinhaDaTransferencia): Transferencia {
  return {
    id: l.id,
    contaDeSaidaId: l.conta_de_saida_id,
    contaDeEntradaId: l.conta_de_entrada_id,
    valorCentavos: Number(l.valor_centavos),
    moeda: l.moeda,
    feitaEm: l.feita_em,
    descricao: l.descricao,
    feitaPor: l.feita_por,
    registradaEm: l.registrada_em.toISOString(),
    estornadaEm: l.estornada_em ? l.estornada_em.toISOString() : null,
    motivoDoEstorno: l.motivo_do_estorno,
  };
}

/** As transferências do período (as mais novas primeiro, até 500), com as estornadas marcadas. */
export async function listarTransferencias(
  c: pg.PoolClient,
  f: FiltroDeTransferencias,
): Promise<Transferencia[]> {
  const r = await c.query<LinhaDaTransferencia>(
    `select ${COLUNAS_DA_TRANSFERENCIA} from transferencias_financeiras
      where empresa_id = empresa_ativa()
        and ($1::date is null or feita_em >= $1) and ($2::date is null or feita_em <= $2)
        and ($3::uuid is null or conta_de_saida_id = $3 or conta_de_entrada_id = $3)
      order by feita_em desc, registrada_em desc limit 500`,
    [f.de ?? null, f.ate ?? null, f.contaId ?? null],
  );
  return r.rows.map(paraTransferencia);
}

export async function buscarTransferencia(c: pg.PoolClient, id: string): Promise<Transferencia | null> {
  const r = await c.query<LinhaDaTransferencia>(
    `select ${COLUNAS_DA_TRANSFERENCIA} from transferencias_financeiras where empresa_id = empresa_ativa() and id = $1`,
    [id],
  );
  return r.rows[0] ? paraTransferencia(r.rows[0]) : null;
}

/** Registra uma transferência entre duas contas ativas da mesma moeda. A data pode ir até amanhã (outro fuso). */
export async function registrarTransferencia(
  c: pg.PoolClient,
  pessoaId: string,
  p: PedidoDeTransferencia,
  hoje: string,
): Promise<Transferencia> {
  if (p.feitaEm > somarDiasAoDia(hoje, 1))
    throw new RecusaDoFinanceiro("A data da transferência não pode ser no futuro.");
  const contas = await c.query<{ id: string; moeda: string; situacao: string }>(
    `select id, moeda, situacao from contas_financeiras
      where empresa_id = empresa_ativa() and id = any($1::uuid[])`,
    [[p.contaDeSaidaId, p.contaDeEntradaId]],
  );
  const saida = contas.rows.find((x) => x.id === p.contaDeSaidaId);
  const entrada = contas.rows.find((x) => x.id === p.contaDeEntradaId);
  if (!saida || !entrada) throw new RecusaDoFinanceiro("Não encontrei uma das contas nesta empresa.");
  if (saida.situacao !== "ativa" || entrada.situacao !== "ativa")
    throw new RecusaDoFinanceiro("As duas contas precisam estar ativas.");
  if (saida.moeda !== entrada.moeda)
    throw new RecusaDoFinanceiro(
      "As duas contas precisam ser da mesma moeda (o sistema não converte moedas).",
    );
  const r = await c.query<LinhaDaTransferencia>(
    `insert into transferencias_financeiras
       (empresa_id, conta_de_saida_id, conta_de_entrada_id, valor_centavos, moeda, feita_em, descricao, feita_por)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7) returning ${COLUNAS_DA_TRANSFERENCIA}`,
    [
      p.contaDeSaidaId,
      p.contaDeEntradaId,
      p.valorCentavos,
      saida.moeda,
      p.feitaEm,
      p.descricao?.trim() || null,
      pessoaId,
    ],
  );
  return paraTransferencia(r.rows[0] as LinhaDaTransferencia);
}

/** Estorna uma transferência (com motivo). Nulo se não existe. */
export async function estornarTransferencia(
  c: pg.PoolClient,
  pessoaId: string,
  id: string,
  motivo: string,
): Promise<Transferencia | null> {
  const r = await c.query<{ estornada_em: Date | null }>(
    "select estornada_em from transferencias_financeiras where empresa_id = empresa_ativa() and id = $1 for update",
    [id],
  );
  const t = r.rows[0];
  if (!t) return null;
  if (t.estornada_em) throw new RecusaDoFinanceiro("Essa transferência já foi estornada.");
  await c.query(
    `update transferencias_financeiras set estornada_em = now(), estornada_por = $2, motivo_do_estorno = $3
      where empresa_id = empresa_ativa() and id = $1`,
    [id, pessoaId, motivo.trim()],
  );
  return buscarTransferencia(c, id);
}

// ---------- Saldos ----------

/** O saldo de cada conta no fim do dia pedido (hoje, sem baixas de amanhã) e o consolidado por moeda. */
export async function saldosDasContas(
  c: pg.PoolClient,
  dia: string,
  contaId: string | null = null,
): Promise<{ saldos: SaldoDaConta[]; consolidado: SaldoConsolidado[] }> {
  const r = await c.query<{
    id: string;
    nome: string;
    tipo: SaldoDaConta["tipo"];
    moeda: SaldoDaConta["moeda"];
    situacao: SaldoDaConta["situacao"];
    saldo: string;
  }>(
    `select cf.id, cf.nome, cf.tipo, cf.moeda, cf.situacao,
            cf.saldo_inicial_centavos
            + coalesce((select sum(case when l.tipo = 'receita' then b.valor_pago_centavos else -b.valor_pago_centavos end)
                          from baixas_financeiras b
                          join lancamentos_financeiros l on l.empresa_id = b.empresa_id and l.id = b.lancamento_id
                         where b.empresa_id = cf.empresa_id and b.conta_id = cf.id and b.estornada_em is null
                           and b.pago_em >= cf.saldo_inicial_em and b.pago_em <= $1), 0)
            + coalesce((select sum(case when t.conta_de_entrada_id = cf.id then t.valor_centavos else -t.valor_centavos end)
                          from transferencias_financeiras t
                         where t.empresa_id = cf.empresa_id and t.estornada_em is null
                           and (t.conta_de_entrada_id = cf.id or t.conta_de_saida_id = cf.id)
                           and t.feita_em >= cf.saldo_inicial_em and t.feita_em <= $1), 0) as saldo
       from contas_financeiras cf
      where cf.empresa_id = empresa_ativa() and ($2::uuid is null or cf.id = $2)
        and (cf.situacao = 'ativa' or $2::uuid is not null)
      order by cf.padrao_para_receber desc, lower(cf.nome)`,
    [dia, contaId],
  );
  const saldos = r.rows.map((l) => ({
    contaId: l.id,
    nome: l.nome,
    tipo: l.tipo,
    moeda: l.moeda,
    situacao: l.situacao,
    saldoCentavos: Number(l.saldo),
  }));
  const porMoeda = new Map<SaldoDaConta["moeda"], number>();
  for (const s of saldos) porMoeda.set(s.moeda, (porMoeda.get(s.moeda) ?? 0) + s.saldoCentavos);
  const consolidado = [...porMoeda.entries()]
    .map(([moeda, saldoCentavos]) => ({ moeda, saldoCentavos }))
    .sort((a, b) => ordemDaMoeda(a.moeda) - ordemDaMoeda(b.moeda));
  return { saldos, consolidado };
}

function ordemDaMoeda(moeda: string): number {
  return moeda === "BRL" ? 0 : moeda === "USD" ? 1 : moeda === "EUR" ? 2 : 3;
}

// ---------- Fluxo de caixa ----------

/** Um movimento de um dia, já somado. "abertura" é o saldo inicial de uma conta, no dia dele. */
export interface MovimentoDoFluxo {
  moeda: FluxoDaMoeda["moeda"];
  dia: string;
  tipo:
    | "entrada_realizada"
    | "saida_realizada"
    | "entrada_prevista"
    | "saida_prevista"
    | "transferencia"
    | "abertura";
  centavos: number;
}

/**
 * Monta o fluxo dos movimentos (cálculo puro, testado à parte). Com saldo, o que vem antes de "de" forma o saldo
 * inicial; sem saldo (por centro de custo), o resultado acumula a partir de zero no "de".
 */
export function montarFluxo(entrada: {
  de: string;
  ate: string;
  agrupar: AgrupamentoDoFluxo;
  comSaldo: boolean;
  movimentos: MovimentoDoFluxo[];
  moedas?: FluxoDaMoeda["moeda"][];
}): FluxoDaMoeda[] {
  const periodos = periodosDoFluxo(entrada.de, entrada.ate, entrada.agrupar);
  const moedas = new Set<FluxoDaMoeda["moeda"]>(entrada.moedas ?? []);
  for (const m of entrada.movimentos) moedas.add(m.moeda);
  const resultado: FluxoDaMoeda[] = [];
  for (const moeda of [...moedas].sort((a, b) => ordemDaMoeda(a) - ordemDaMoeda(b))) {
    const daMoeda = entrada.movimentos.filter((m) => m.moeda === moeda && m.dia <= entrada.ate);
    let saldo = 0;
    if (entrada.comSaldo) for (const m of daMoeda) if (m.dia < entrada.de) saldo += efeitoNoSaldo(m);
    const saldoInicialCentavos = saldo;
    const lista: PeriodoDoFluxo[] = [];
    let primeiroNegativo: string | null = null;
    for (const p of periodos) {
      const per: PeriodoDoFluxo = {
        inicio: p.inicio,
        fim: p.fim,
        entradasRealizadasCentavos: 0,
        saidasRealizadasCentavos: 0,
        entradasPrevistasCentavos: 0,
        saidasPrevistasCentavos: 0,
        transferenciasCentavos: 0,
        saldoFinalCentavos: 0,
        negativo: false,
      };
      for (const m of daMoeda) {
        if (m.dia < p.inicio || m.dia > p.fim) continue;
        if (m.tipo === "entrada_realizada") per.entradasRealizadasCentavos += m.centavos;
        else if (m.tipo === "saida_realizada") per.saidasRealizadasCentavos += m.centavos;
        else if (m.tipo === "entrada_prevista") per.entradasPrevistasCentavos += m.centavos;
        else if (m.tipo === "saida_prevista") per.saidasPrevistasCentavos += m.centavos;
        else if (m.tipo === "transferencia") per.transferenciasCentavos += m.centavos;
        saldo += efeitoNoSaldo(m);
      }
      per.saldoFinalCentavos = saldo;
      per.negativo = entrada.comSaldo && saldo < 0;
      if (per.negativo && !primeiroNegativo) primeiroNegativo = p.inicio;
      lista.push(per);
    }
    resultado.push({ moeda, saldoInicialCentavos, periodos: lista, primeiroNegativo });
  }
  return resultado;
}

function efeitoNoSaldo(m: MovimentoDoFluxo): number {
  return m.tipo === "saida_realizada" || m.tipo === "saida_prevista" ? -m.centavos : m.centavos;
}

/** Calcula o fluxo de caixa realizado e previsto (regras 3 e 4 do contrato). */
export async function calcularFluxoDeCaixa(
  c: pg.PoolClient,
  f: FiltroDoFluxoDeCaixa,
  hoje: string,
): Promise<FluxoDeCaixa> {
  const padrao = periodoPadraoDoFluxo(hoje);
  const de = f.de ?? padrao.de;
  const ate = f.ate ?? padrao.ate;
  const agrupar = f.agrupar ?? "semana";
  if (ate < de) throw new RecusaDoFinanceiro("O fim do período precisa ser depois do começo.");
  if (contarPeriodosDoFluxo(de, ate, agrupar) > MAXIMO_DE_PERIODOS_DO_FLUXO)
    throw new RecusaDoFinanceiro("Período longo demais para esse agrupamento: escolha semana ou mês.");
  const contaId = f.contaId ?? null;
  const centroId = f.centroDeCustoId ?? null;
  const comSaldo = centroId === null;
  if (contaId) {
    const existe = await c.query(
      "select 1 from contas_financeiras where empresa_id = empresa_ativa() and id = $1",
      [contaId],
    );
    if (!existe.rowCount) throw new RecusaDoFinanceiro("Conta não encontrada.");
  }

  const movimentos: MovimentoDoFluxo[] = [];
  const somar = (rows: { moeda: string; dia: string; tipo: string; centavos: string }[]) => {
    for (const x of rows)
      movimentos.push({
        moeda: x.moeda as MovimentoDoFluxo["moeda"],
        dia: x.dia,
        tipo: x.tipo as MovimentoDoFluxo["tipo"],
        centavos: Number(x.centavos),
      });
  };

  // Realizado: as baixas não estornadas, na conta delas.
  const baixas = await c.query<{ moeda: string; dia: string; tipo: string; centavos: string }>(
    `select cf.moeda, to_char(b.pago_em, 'YYYY-MM-DD') as dia,
            case when l.tipo = 'receita' then 'entrada_realizada' else 'saida_realizada' end as tipo,
            sum(b.valor_pago_centavos) as centavos
       from baixas_financeiras b
       join lancamentos_financeiros l on l.empresa_id = b.empresa_id and l.id = b.lancamento_id
       join contas_financeiras cf on cf.empresa_id = b.empresa_id and cf.id = b.conta_id
      where b.empresa_id = empresa_ativa() and b.estornada_em is null and b.pago_em <= $1
        and (case when $4 then b.pago_em >= cf.saldo_inicial_em else b.pago_em >= $5 end)
        and ($2::uuid is null or b.conta_id = $2) and ($3::uuid is null or l.centro_de_custo_id = $3)
      group by 1, 2, 3`,
    [ate, contaId, centroId, comSaldo, de],
  );
  somar(baixas.rows);

  // Previsto: o que falta pagar dos lançamentos em aberto, de hoje em diante (o atrasado entra hoje).
  const previstos = await c.query<{ moeda: string; dia: string; tipo: string; centavos: string }>(
    `select moeda, to_char(dia, 'YYYY-MM-DD') as dia, tipo, sum(falta) as centavos from (
       select l.moeda, greatest(l.vencimento, $1::date) as dia,
              case when l.tipo = 'receita' then 'entrada_prevista' else 'saida_prevista' end as tipo,
              l.valor_centavos - coalesce((select sum(b.valor_pago_centavos - b.juros_centavos - b.multa_centavos
                                                     + b.desconto_centavos)
                                             from baixas_financeiras b
                                            where b.empresa_id = l.empresa_id and b.lancamento_id = l.id
                                              and b.estornada_em is null), 0) as falta
         from lancamentos_financeiros l
        where l.empresa_id = empresa_ativa() and l.situacao = 'em_aberto'
          and greatest(l.vencimento, $1::date) <= $2
          and ($3::uuid is null or l.conta_id = $3) and ($4::uuid is null or l.centro_de_custo_id = $4)
          and ($5 or greatest(l.vencimento, $1::date) >= $6)
     ) x where falta > 0 group by 1, 2, 3`,
    [hoje, ate, contaId, centroId, comSaldo, de],
  );
  somar(previstos.rows);

  const contas = new Set<FluxoDaMoeda["moeda"]>();
  if (comSaldo) {
    // As transferências, um lado por conta (no consolidado, os dois lados se anulam).
    const transferencias = await c.query<{ moeda: string; dia: string; tipo: string; centavos: string }>(
      `select cf.moeda, to_char(t.feita_em, 'YYYY-MM-DD') as dia, 'transferencia' as tipo,
              sum(case when t.conta_de_entrada_id = cf.id then t.valor_centavos else -t.valor_centavos end) as centavos
         from transferencias_financeiras t
         join contas_financeiras cf on cf.empresa_id = t.empresa_id
                                   and cf.id in (t.conta_de_saida_id, t.conta_de_entrada_id)
        where t.empresa_id = empresa_ativa() and t.estornada_em is null and t.feita_em <= $1
          and t.feita_em >= cf.saldo_inicial_em and ($2::uuid is null or cf.id = $2)
        group by 1, 2`,
      [ate, contaId],
    );
    somar(transferencias.rows);
    // O saldo inicial de cada conta, no dia dele.
    const aberturas = await c.query<{ moeda: string; dia: string; tipo: string; centavos: string }>(
      `select moeda, to_char(saldo_inicial_em, 'YYYY-MM-DD') as dia, 'abertura' as tipo,
              sum(saldo_inicial_centavos) as centavos
         from contas_financeiras
        where empresa_id = empresa_ativa() and saldo_inicial_em <= $1 and ($2::uuid is null or id = $2)
        group by 1, 2`,
      [ate, contaId],
    );
    somar(aberturas.rows);
    const moedas = await c.query<{ moeda: string }>(
      `select distinct moeda from contas_financeiras
        where empresa_id = empresa_ativa() and ($1::uuid is null or id = $1)
          and (situacao = 'ativa' or $1::uuid is not null)`,
      [contaId],
    );
    for (const m of moedas.rows) contas.add(m.moeda as FluxoDaMoeda["moeda"]);
  }

  const { saldos, consolidado } = await saldosDasContas(c, hoje, contaId);
  return {
    de,
    ate,
    agrupar,
    hoje,
    comSaldo,
    moedas: montarFluxo({ de, ate, agrupar, comSaldo, movimentos, moedas: [...contas] }),
    saldos,
    consolidado,
  };
}
