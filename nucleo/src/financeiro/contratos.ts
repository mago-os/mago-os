/**
 * Contratos recorrentes com os clientes (M10-07, decisão 0090), numa conexão já aberta na empresa (comEmpresa ou
 * comPessoa). Quem chama confere a ação no financeiro e passa o alcance: "meus" são os contratos de que a pessoa é
 * responsável ou que criou; "equipe" e "tudo", todos os da empresa. O dia de hoje vem de quem chama (o relógio falso
 * nos testes).
 *
 * Cada período vira uma conta a receber `diasDeAntecedencia` dias antes do vencimento, uma vez só (um lançamento por
 * competência, garantido pelo banco). A rotina do sistema gera os períodos de todas as empresas a cada minuto.
 */
import {
  type Contrato,
  type FiltroDeContratos,
  type Lancamento,
  MESES_DE_VIGENCIA_PADRAO,
  MESES_DO_PERIODO,
  type PedidoDeContrato,
  type PedidoDeItemDoContrato,
  type PedidoDeMudarContrato,
  type Periodicidade,
  somarMeses,
  vencimentoNoMes,
} from "@mago-os/contratos";
import type pg from "pg";
import type { Filtro } from "../permissoes/calcular.ts";
import { buscarLancamento, conferirLigados, type QuemLanca } from "./lancamentos.ts";
import { RecusaDoFinanceiro } from "./servico.ts";

interface LinhaDoContrato {
  id: string;
  titulo: string;
  contato_id: string;
  contato_nome: string;
  negocio_id: string | null;
  proposta_id: string | null;
  valor_centavos: string;
  moeda: string;
  periodicidade: Periodicidade;
  dia_do_vencimento: number;
  inicio: string;
  fim_da_vigencia: string | null;
  meses_de_vigencia: number | null;
  renovacao_automatica: boolean;
  reajuste: Contrato["reajuste"];
  reajuste_percentual: string | null;
  indice_do_reajuste: string | null;
  mes_do_reajuste: number | null;
  dias_de_antecedencia: number;
  mandar_cobranca: boolean;
  categoria_id: string | null;
  centro_de_custo_id: string | null;
  conta_id: string | null;
  responsavel_id: string;
  responsavel_nome: string | null;
  proximo_vencimento: string;
  situacao: Contrato["situacao"];
  encerrado_em: Date | null;
  motivo_do_encerramento: string | null;
  observacoes: string | null;
  criado_em: Date;
  atualizado_em: Date;
  itens: { itemId: string | null; nome: string; quantidade: string; precoCentavos: string }[];
}

const dia = (coluna: string) => `to_char(k.${coluna}, 'YYYY-MM-DD') as ${coluna}`;

const SELECT = `
  select k.id, k.titulo, k.contato_id, ct.nome as contato_nome, k.negocio_id, k.proposta_id, k.valor_centavos, k.moeda,
         k.periodicidade, k.dia_do_vencimento, ${dia("inicio")}, ${dia("fim_da_vigencia")}, k.meses_de_vigencia,
         k.renovacao_automatica, k.reajuste, k.reajuste_percentual, k.indice_do_reajuste, k.mes_do_reajuste,
         k.dias_de_antecedencia, k.mandar_cobranca, k.categoria_id, k.centro_de_custo_id, k.conta_id, k.responsavel_id,
         p.nome as responsavel_nome, ${dia("proximo_vencimento")}, k.situacao, k.encerrado_em,
         k.motivo_do_encerramento, k.observacoes, k.criado_em, k.atualizado_em,
         coalesce((select json_agg(json_build_object('itemId', i.item_do_catalogo_id, 'nome', i.nome,
                                                     'quantidade', i.quantidade, 'precoCentavos', i.preco_centavos)
                                   order by i.posicao)
                     from itens_dos_contratos_financeiros i
                    where i.empresa_id = k.empresa_id and i.contrato_id = k.id), '[]') as itens
    from contratos_financeiros k
    join contatos ct on ct.empresa_id = k.empresa_id and ct.id = k.contato_id
    left join pessoas p on p.id = k.responsavel_id
   where k.empresa_id = empresa_ativa()`;

function paraContrato(k: LinhaDoContrato): Contrato {
  return {
    id: k.id,
    titulo: k.titulo,
    contatoId: k.contato_id,
    contatoNome: k.contato_nome,
    negocioId: k.negocio_id,
    propostaId: k.proposta_id,
    itens: k.itens.map((i) => ({
      itemId: i.itemId,
      nome: i.nome,
      quantidade: Number(i.quantidade),
      precoCentavos: Number(i.precoCentavos),
    })),
    valorCentavos: Number(k.valor_centavos),
    moeda: k.moeda as Contrato["moeda"],
    periodicidade: k.periodicidade,
    diaDoVencimento: k.dia_do_vencimento,
    inicio: k.inicio,
    fimDaVigencia: k.fim_da_vigencia,
    mesesDeVigencia: k.meses_de_vigencia,
    renovacaoAutomatica: k.renovacao_automatica,
    reajuste: k.reajuste,
    reajustePercentual: k.reajuste_percentual === null ? null : Number(k.reajuste_percentual),
    indiceDoReajuste: k.indice_do_reajuste,
    mesDoReajuste: k.mes_do_reajuste,
    diasDeAntecedencia: k.dias_de_antecedencia,
    mandarCobranca: k.mandar_cobranca,
    categoriaId: k.categoria_id,
    centroDeCustoId: k.centro_de_custo_id,
    contaId: k.conta_id,
    responsavelId: k.responsavel_id,
    responsavelNome: k.responsavel_nome,
    proximoVencimento: k.proximo_vencimento,
    situacao: k.situacao,
    encerradoEm: k.encerrado_em?.toISOString() ?? null,
    motivoDoEncerramento: k.motivo_do_encerramento,
    observacoes: k.observacoes,
    criadoEm: k.criado_em.toISOString(),
    atualizadoEm: k.atualizado_em.toISOString(),
  };
}

/** A condição do alcance: $n é a pessoa. Em "equipe" e "tudo", todos os contratos. */
function condicaoDoAlcance(filtro: Filtro, params: unknown[]): string {
  if (filtro.tipo !== "meus") return "";
  params.push(filtro.pessoaId);
  const n = params.length;
  return ` and (k.criado_por_pessoa_id = $${n} or k.responsavel_id = $${n})`;
}

export async function listarContratos(
  c: pg.PoolClient,
  filtro: FiltroDeContratos,
  alcance: Filtro,
): Promise<Contrato[]> {
  const params: unknown[] = [];
  let onde = condicaoDoAlcance(alcance, params);
  if (filtro.situacao) {
    params.push(filtro.situacao);
    onde += ` and k.situacao = $${params.length}`;
  }
  if (filtro.contatoId) {
    params.push(filtro.contatoId);
    onde += ` and k.contato_id = $${params.length}`;
  }
  const r = await c.query<LinhaDoContrato>(
    `${SELECT}${onde} order by (k.situacao = 'encerrado'), k.proximo_vencimento, k.criado_em limit 500`,
    params,
  );
  return r.rows.map(paraContrato);
}

/** O contrato, se existir e estiver no alcance; senão nulo. */
export async function buscarContrato(
  c: pg.PoolClient,
  id: string,
  alcance: Filtro,
): Promise<Contrato | null> {
  const params: unknown[] = [id];
  const r = await c.query<LinhaDoContrato>(
    `${SELECT} and k.id = $1${condicaoDoAlcance(alcance, params)}`,
    params,
  );
  return r.rows[0] ? paraContrato(r.rows[0]) : null;
}

/** O contrato com os períodos já lançados (os mais novos primeiro). */
export async function verContrato(
  c: pg.PoolClient,
  id: string,
  alcance: Filtro,
  hoje: string,
): Promise<{ contrato: Contrato; lancamentos: Lancamento[] } | null> {
  const contrato = await buscarContrato(c, id, alcance);
  if (!contrato) return null;
  const ids = await c.query<{ id: string }>(
    `select id from lancamentos_financeiros where empresa_id = empresa_ativa() and contrato_id = $1
      order by vencimento desc limit 60`,
    [id],
  );
  const lancamentos: Lancamento[] = [];
  for (const x of ids.rows) {
    const l = await buscarLancamento(c, x.id, { tipo: "tudo" } as Filtro, hoje);
    if (l) lancamentos.push(l);
  }
  return {
    contrato,
    lancamentos,
  };
}

/** O dia anterior (AAAA-MM-DD). */
function diaAnterior(d: string): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() - 1);
  return x.toISOString().slice(0, 10);
}

function menosDias(d: string, dias: number): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() - dias);
  return x.toISOString().slice(0, 10);
}

/** O vencimento do período seguinte, no mesmo dia (ou no último dia do mês menor). */
export function vencimentoSeguinte(
  vencimento: string,
  periodicidade: Periodicidade,
  diaDoVencimento: number,
): string {
  const mes = somarMeses(`${vencimento.slice(0, 7)}-01`, MESES_DO_PERIODO[periodicidade]).slice(0, 7);
  return vencimentoNoMes(mes, diaDoVencimento);
}

/** O primeiro vencimento a partir de um dia: o dia do vencimento neste mês, ou no seguinte se já passou. */
export function primeiroVencimentoDesde(desde: string, diaDoVencimento: number): string {
  const neste = vencimentoNoMes(desde.slice(0, 7), diaDoVencimento);
  return neste >= desde
    ? neste
    : vencimentoNoMes(somarMeses(`${desde.slice(0, 7)}-01`, 1).slice(0, 7), diaDoVencimento);
}

/** O fim da vigência: `meses` depois do início, menos um dia. */
export function fimDepoisDe(inicio: string, meses: number): string {
  return diaAnterior(somarMeses(inicio, meses));
}

/** Os itens com o nome e o preço (do catálogo, se não disser outro). Devolve também o valor de cada período. */
async function resolverItens(
  c: pg.PoolClient,
  itens: PedidoDeItemDoContrato[],
  moeda: string,
): Promise<{
  itens: { itemId: string | null; nome: string; quantidade: number; preco: number }[];
  valor: number;
}> {
  const prontos: { itemId: string | null; nome: string; quantidade: number; preco: number }[] = [];
  for (const i of itens) {
    if (!i.itemId) {
      prontos.push({
        itemId: null,
        nome: (i.nome as string).trim(),
        quantidade: i.quantidade,
        preco: i.precoCentavos ?? 0,
      });
      continue;
    }
    const r = await c.query<{ nome: string; preco_centavos: string; moeda: string; situacao: string }>(
      "select nome, preco_centavos, moeda, situacao from itens_do_catalogo where empresa_id = empresa_ativa() and id = $1",
      [i.itemId],
    );
    const item = r.rows[0];
    if (!item) throw new RecusaDoFinanceiro("Item do catálogo não encontrado.");
    if (item.situacao !== "ativo") throw new RecusaDoFinanceiro(`O item "${item.nome}" está arquivado.`);
    if (item.moeda !== moeda) throw new RecusaDoFinanceiro(`O item "${item.nome}" não está em ${moeda}.`);
    prontos.push({
      itemId: i.itemId,
      nome: i.nome?.trim() || item.nome,
      quantidade: i.quantidade,
      preco: i.precoCentavos ?? Number(item.preco_centavos),
    });
  }
  const valor = Math.round(prontos.reduce((t, i) => t + i.quantidade * i.preco, 0));
  if (valor < 1) throw new RecusaDoFinanceiro("O valor de cada período precisa ser maior que zero.");
  return { itens: prontos, valor };
}

async function gravarItens(
  c: pg.PoolClient,
  contratoId: string,
  itens: { itemId: string | null; nome: string; quantidade: number; preco: number }[],
): Promise<void> {
  await c.query(
    "delete from itens_dos_contratos_financeiros where empresa_id = empresa_ativa() and contrato_id = $1",
    [contratoId],
  );
  for (const [n, i] of itens.entries())
    await c.query(
      `insert into itens_dos_contratos_financeiros
         (empresa_id, contrato_id, posicao, item_do_catalogo_id, nome, quantidade, preco_centavos)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6)`,
      [contratoId, n + 1, i.itemId, i.nome, i.quantidade, i.preco],
    );
}

/** O reajuste completo (o banco recusa as combinações sem sentido). */
function reajusteDo(p: {
  reajuste?: Contrato["reajuste"];
  reajustePercentual?: number | null;
  indiceDoReajuste?: string | null;
  mesDoReajuste?: number | null;
}) {
  const tipo = p.reajuste ?? "nenhum";
  return {
    tipo,
    percentual: tipo === "percentual" ? (p.reajustePercentual ?? null) : null,
    indice: tipo === "indice" ? (p.indiceDoReajuste?.trim() ?? null) : null,
    mes: tipo === "nenhum" ? null : (p.mesDoReajuste ?? null),
  };
}

/** Cria o contrato e lança os períodos que já estão na antecedência. Devolve o id. */
export async function criarContrato(
  c: pg.PoolClient,
  quem: QuemLanca,
  p: PedidoDeContrato,
  hoje: string,
  origem: { propostaId?: string | null } = {},
): Promise<string> {
  const moeda = p.moeda ?? "BRL";
  await conferirLigados(c, "receita", moeda, { ...p, contatoId: p.contatoId });
  const { itens, valor } = await resolverItens(c, p.itens, moeda);
  const meses = p.mesesDeVigencia ?? (p.fimDaVigencia === null ? null : MESES_DE_VIGENCIA_PADRAO);
  const fim =
    p.fimDaVigencia === undefined
      ? fimDepoisDe(p.inicio, meses ?? MESES_DE_VIGENCIA_PADRAO)
      : p.fimDaVigencia;
  const primeiro = p.primeiroVencimento ?? primeiroVencimentoDesde(p.inicio, p.diaDoVencimento);
  if (fim && primeiro > fim)
    throw new RecusaDoFinanceiro("O primeiro vencimento fica depois do fim da vigência.");
  const reajuste = reajusteDo(p);
  const r = await c.query<{ id: string }>(
    `insert into contratos_financeiros
       (empresa_id, titulo, contato_id, negocio_id, proposta_id, valor_centavos, moeda, periodicidade, dia_do_vencimento,
        inicio, fim_da_vigencia, meses_de_vigencia, renovacao_automatica, reajuste, reajuste_percentual,
        indice_do_reajuste, mes_do_reajuste, dias_de_antecedencia, mandar_cobranca, categoria_id, centro_de_custo_id,
        conta_id, responsavel_id, proximo_vencimento, criado_por_pessoa_id, criado_por_agente_id, observacoes)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19,
             $20, $21, $22, $23, $24, $25, $26)
     returning id`,
    [
      p.titulo.trim(),
      p.contatoId,
      p.negocioId ?? null,
      origem.propostaId ?? null,
      valor,
      moeda,
      p.periodicidade,
      p.diaDoVencimento,
      p.inicio,
      fim,
      meses,
      p.renovacaoAutomatica ?? true,
      reajuste.tipo,
      reajuste.percentual,
      reajuste.indice,
      reajuste.mes,
      p.diasDeAntecedencia ?? 10,
      p.mandarCobranca ?? true,
      p.categoriaId ?? null,
      p.centroDeCustoId ?? null,
      p.contaId ?? null,
      p.responsavelId ?? quem.pessoaId,
      primeiro,
      quem.agenteId ? null : quem.pessoaId,
      quem.agenteId ?? null,
      p.observacoes?.trim() || null,
    ],
  );
  const id = r.rows[0]?.id as string;
  await gravarItens(c, id, itens);
  await gerarPeriodos(c, id, hoje);
  return id;
}

/** Muda o contrato ativo ou pausado. Vale para os próximos períodos. */
export async function mudarContrato(
  c: pg.PoolClient,
  contrato: Contrato,
  p: PedidoDeMudarContrato,
  hoje: string,
): Promise<void> {
  if (contrato.situacao === "encerrado") throw new RecusaDoFinanceiro("Esse contrato já foi encerrado.");
  await conferirLigados(c, "receita", contrato.moeda, {
    ...(p.categoriaId ? { categoriaId: p.categoriaId } : {}),
    ...(p.centroDeCustoId ? { centroDeCustoId: p.centroDeCustoId } : {}),
    ...(p.contaId ? { contaId: p.contaId } : {}),
    ...(p.responsavelId ? { responsavelId: p.responsavelId } : {}),
  });
  const sets: string[] = [];
  const params: unknown[] = [contrato.id];
  const por = (coluna: string, valor: unknown) => {
    params.push(valor);
    sets.push(`${coluna} = $${params.length}`);
  };
  if (p.titulo !== undefined) por("titulo", p.titulo.trim());
  if (p.itens) {
    const { itens, valor } = await resolverItens(c, p.itens, contrato.moeda);
    await gravarItens(c, contrato.id, itens);
    por("valor_centavos", valor);
  }
  if (p.diaDoVencimento !== undefined) {
    por("dia_do_vencimento", p.diaDoVencimento);
    por("proximo_vencimento", vencimentoNoMes(contrato.proximoVencimento.slice(0, 7), p.diaDoVencimento));
  }
  const fim = p.fimDaVigencia === undefined ? contrato.fimDaVigencia : p.fimDaVigencia;
  if (p.fimDaVigencia !== undefined) {
    if (fim && fim < contrato.inicio)
      throw new RecusaDoFinanceiro("O fim da vigência precisa ser depois do início.");
    por("fim_da_vigencia", fim);
  }
  if (p.mesesDeVigencia !== undefined) por("meses_de_vigencia", p.mesesDeVigencia);
  if (p.renovacaoAutomatica !== undefined) por("renovacao_automatica", p.renovacaoAutomatica);
  if (p.reajuste !== undefined) {
    const r = reajusteDo(p);
    por("reajuste", r.tipo);
    por("reajuste_percentual", r.percentual);
    por("indice_do_reajuste", r.indice);
    por("mes_do_reajuste", r.mes);
  }
  if (p.diasDeAntecedencia !== undefined) por("dias_de_antecedencia", p.diasDeAntecedencia);
  if (p.mandarCobranca !== undefined) por("mandar_cobranca", p.mandarCobranca);
  if (p.categoriaId !== undefined) por("categoria_id", p.categoriaId);
  if (p.centroDeCustoId !== undefined) por("centro_de_custo_id", p.centroDeCustoId);
  if (p.contaId !== undefined) por("conta_id", p.contaId);
  if (p.responsavelId !== undefined) por("responsavel_id", p.responsavelId);
  if (p.observacoes !== undefined) por("observacoes", p.observacoes?.trim() || null);
  if (sets.length)
    await c
      .query(
        `update contratos_financeiros set ${sets.join(", ")}, atualizado_em = now()
        where empresa_id = empresa_ativa() and id = $1`,
        params,
      )
      .catch((erro: { constraint?: string }) => {
        if (erro.constraint === "contratos_financeiros_renova_com_meses")
          throw new RecusaDoFinanceiro("Para renovar sozinho, diga quantos meses cada renovação acrescenta.");
        if (erro.constraint === "contratos_financeiros_reajuste_completo")
          throw new RecusaDoFinanceiro("Complete o reajuste: o percentual ou o índice, e o mês.");
        throw erro;
      });
  await gerarPeriodos(c, contrato.id, hoje);
}

/** Pausa (não lança mais) ou retoma (segue do próximo vencimento que ainda não passou). */
export async function pausarOuRetomar(
  c: pg.PoolClient,
  contrato: Contrato,
  pausar: boolean,
  hoje: string,
): Promise<void> {
  if (contrato.situacao === "encerrado") throw new RecusaDoFinanceiro("Esse contrato já foi encerrado.");
  if (pausar && contrato.situacao === "pausado")
    throw new RecusaDoFinanceiro("Esse contrato já está pausado.");
  if (!pausar && contrato.situacao === "ativo") throw new RecusaDoFinanceiro("Esse contrato já está ativo.");
  let proximo = contrato.proximoVencimento;
  if (!pausar)
    for (let i = 0; i < 240 && proximo < hoje; i++)
      proximo = vencimentoSeguinte(proximo, contrato.periodicidade, contrato.diaDoVencimento);
  await c.query(
    `update contratos_financeiros set situacao = $2, proximo_vencimento = $3, atualizado_em = now()
      where empresa_id = empresa_ativa() and id = $1`,
    [contrato.id, pausar ? "pausado" : "ativo", proximo],
  );
  if (!pausar) await gerarPeriodos(c, contrato.id, hoje);
}

/** Encerra com o motivo. Com cancelarEmAberto, cancela os períodos lançados e sem pagamento. Devolve os cancelados. */
export async function encerrarContrato(
  c: pg.PoolClient,
  contrato: Contrato,
  motivo: string,
  cancelarEmAberto: boolean,
): Promise<string[]> {
  if (contrato.situacao === "encerrado") throw new RecusaDoFinanceiro("Esse contrato já foi encerrado.");
  await c.query(
    `update contratos_financeiros set situacao = 'encerrado', encerrado_em = now(), motivo_do_encerramento = $2,
            atualizado_em = now()
      where empresa_id = empresa_ativa() and id = $1`,
    [contrato.id, motivo.trim()],
  );
  if (!cancelarEmAberto) return [];
  const r = await c.query<{ id: string }>(
    `update lancamentos_financeiros x set situacao = 'cancelado', cancelado_em = now(),
            motivo_do_cancelamento = 'O contrato foi encerrado.', atualizado_em = now()
      where x.empresa_id = empresa_ativa() and x.contrato_id = $1 and x.situacao = 'em_aberto'
        and not exists (select 1 from baixas_financeiras b
                         where b.empresa_id = x.empresa_id and b.lancamento_id = x.id and b.estornada_em is null)
      returning x.id`,
    [contrato.id],
  );
  return r.rows.map((x) => x.id);
}

const mesAno = (d: string) => `${d.slice(5, 7)}/${d.slice(0, 4)}`;

/**
 * Lança os períodos que já chegaram à antecedência (no máximo 36 de uma vez), renovando a vigência quando um período
 * passa do fim e a renovação é automática, ou encerrando o contrato depois do último período. Devolve os ids novos.
 */
export async function gerarPeriodos(
  c: pg.PoolClient,
  contratoId: string,
  hoje: string,
): Promise<{ ids: string[]; renovou: boolean; encerrou: boolean }> {
  const r = await c.query<{
    situacao: string;
    titulo: string;
    periodicidade: Periodicidade;
    dia_do_vencimento: number;
    proximo: string;
    fim: string | null;
    meses: number | null;
    renova: boolean;
    antecedencia: number;
  }>(
    `select situacao, titulo, periodicidade, dia_do_vencimento, to_char(proximo_vencimento, 'YYYY-MM-DD') as proximo,
            to_char(fim_da_vigencia, 'YYYY-MM-DD') as fim, meses_de_vigencia as meses, renovacao_automatica as renova,
            dias_de_antecedencia as antecedencia
       from contratos_financeiros where empresa_id = empresa_ativa() and id = $1 for update`,
    [contratoId],
  );
  const k = r.rows[0];
  const feito = { ids: [] as string[], renovou: false, encerrou: false };
  if (k?.situacao !== "ativo") return feito;
  let proximo = k.proximo;
  let fim = k.fim;
  for (let i = 0; i < 36; i++) {
    if (fim && proximo > fim) {
      if (k.renova && k.meses) {
        fim = fimDepoisDe(diaSeguinte(fim), k.meses);
        feito.renovou = true;
        continue;
      }
      if (hoje > fim) {
        await c.query(
          `update contratos_financeiros set situacao = 'encerrado', encerrado_em = now(),
                  motivo_do_encerramento = 'Fim da vigência, sem renovação automática.', atualizado_em = now()
            where empresa_id = empresa_ativa() and id = $1`,
          [contratoId],
        );
        feito.encerrou = true;
      }
      break;
    }
    if (menosDias(proximo, k.antecedencia) > hoje) break;
    const novo = await c.query<{ id: string }>(
      `insert into lancamentos_financeiros
         (empresa_id, tipo, descricao, valor_centavos, moeda, vencimento, competencia, categoria_id, centro_de_custo_id,
          conta_id, contato_id, negocio_id, responsavel_id, lancado_por_pessoa_id, lancado_por_agente_id, contrato_id)
       select empresa_id, 'receita', $2, valor_centavos, moeda, $3, $4, categoria_id, centro_de_custo_id, conta_id,
              contato_id, negocio_id, responsavel_id, criado_por_pessoa_id, criado_por_agente_id, id
         from contratos_financeiros where empresa_id = empresa_ativa() and id = $1
       on conflict (empresa_id, contrato_id, competencia) where contrato_id is not null do nothing
       returning id`,
      [contratoId, `${k.titulo}, ${mesAno(proximo)}`.slice(0, 300), proximo, `${proximo.slice(0, 7)}-01`],
    );
    if (novo.rows[0]) feito.ids.push(novo.rows[0].id);
    proximo = vencimentoSeguinte(proximo, k.periodicidade, k.dia_do_vencimento);
  }
  if (proximo !== k.proximo || fim !== k.fim)
    await c.query(
      `update contratos_financeiros set proximo_vencimento = $2, fim_da_vigencia = $3, atualizado_em = now()
        where empresa_id = empresa_ativa() and id = $1`,
      [contratoId, proximo, fim],
    );
  return feito;
}

function diaSeguinte(d: string): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
}
