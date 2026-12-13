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
  type PedidoDeReajuste,
  type Periodicidade,
  somarMeses,
  vencimentoNoMes,
} from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import type { Filtro } from "../permissoes/calcular.ts";
import { asaasLigado, gerarCobranca, type ServicosDeCobranca } from "./cobrancas.ts";
import { agendarEmailDaFatura, emailDoContato } from "./emails.ts";
import { buscarLancamento, conferirLigados, type QuemLanca } from "./lancamentos.ts";
import { quemCuidaDoFinanceiro } from "./reembolsos.ts";
import { canaisDaConta, canaisEmOrdem } from "./regras-da-cobranca.ts";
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
  forma_de_pagamento: Contrato["formaDePagamento"];
  regua_id: string | null;
  canais_da_cobranca: string[] | null;
  reajuste_pendente: boolean;
  reajuste_pendente_percentual: string | null;
  ultimo_reajuste_em: string | null;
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
         k.dias_de_antecedencia, k.mandar_cobranca, k.forma_de_pagamento, k.regua_id, k.canais_da_cobranca, k.reajuste_pendente,
         k.reajuste_pendente_percentual, ${dia("ultimo_reajuste_em")}, k.categoria_id, k.centro_de_custo_id, k.conta_id, k.responsavel_id,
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
    formaDePagamento: k.forma_de_pagamento,
    reguaId: k.regua_id,
    canaisDaCobranca: k.canais_da_cobranca?.length ? canaisEmOrdem(k.canais_da_cobranca) : null,
    reajustePendente: k.reajuste_pendente,
    reajustePendentePercentual:
      k.reajuste_pendente_percentual === null ? null : Number(k.reajuste_pendente_percentual),
    ultimoReajusteEm: k.ultimo_reajuste_em,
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
export function condicaoDosContratos(filtro: Filtro, params: unknown[]): string {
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
  let onde = condicaoDosContratos(alcance, params);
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
    `${SELECT} and k.id = $1${condicaoDosContratos(alcance, params)}`,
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
  cobrar: CobrarPeriodos | null = null,
): Promise<{ id: string; mensagens: string[] }> {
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
        conta_id, responsavel_id, proximo_vencimento, criado_por_pessoa_id, criado_por_agente_id, observacoes,
        forma_de_pagamento, regua_id, canais_da_cobranca)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19,
             $20, $21, $22, $23, $24, $25, $26, $27, $28, $29)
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
      p.formaDePagamento ?? "o_cliente_escolhe",
      p.reguaId ?? null,
      p.canaisDaCobranca?.length ? canaisEmOrdem(p.canaisDaCobranca) : null,
    ],
  );
  const id = r.rows[0]?.id as string;
  await gravarItens(c, id, itens);
  const feito = await gerarPeriodos(c, id, hoje, cobrar);
  return { id, mensagens: feito.mensagens };
}

/** Muda o contrato ativo ou pausado. Vale para os próximos períodos. */
export async function mudarContrato(
  c: pg.PoolClient,
  contrato: Contrato,
  p: PedidoDeMudarContrato,
  hoje: string,
  cobrar: CobrarPeriodos | null = null,
): Promise<string[]> {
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
    if (r.tipo === "nenhum") {
      por("reajuste_pendente", false);
      por("reajuste_pendente_percentual", null);
    }
  }
  if (p.diasDeAntecedencia !== undefined) por("dias_de_antecedencia", p.diasDeAntecedencia);
  if (p.mandarCobranca !== undefined) por("mandar_cobranca", p.mandarCobranca);
  if (p.formaDePagamento !== undefined) por("forma_de_pagamento", p.formaDePagamento);
  if (p.reguaId !== undefined) por("regua_id", p.reguaId);
  if (p.canaisDaCobranca !== undefined)
    por("canais_da_cobranca", p.canaisDaCobranca?.length ? canaisEmOrdem(p.canaisDaCobranca) : null);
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
  return (await gerarPeriodos(c, contrato.id, hoje, cobrar)).mensagens;
}

/** Pausa (não lança mais) ou retoma (segue do próximo vencimento que ainda não passou). */
export async function pausarOuRetomar(
  c: pg.PoolClient,
  contrato: Contrato,
  pausar: boolean,
  hoje: string,
  cobrar: CobrarPeriodos | null = null,
): Promise<string[]> {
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
  return pausar ? [] : (await gerarPeriodos(c, contrato.id, hoje, cobrar)).mensagens;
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
const diaBr = (d: string) => d.split("-").reverse().join("/");
const NOMES_DOS_MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

/** Para gerar a cobrança de cada período no Asaas (sem isso, só os lançamentos). */
export interface CobrarPeriodos {
  servicos: ServicosDeCobranca;
  empresaId: string;
}

/** Quem recebe os avisos do contrato: o responsável ativo; sem ele, quem cuida do financeiro (regra 13). */
async function quemCuidaDoContrato(c: pg.PoolClient, responsavelId: string): Promise<string[]> {
  const ativo = await c.query(
    "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
    [responsavelId],
  );
  return ativo.rowCount ? [responsavelId] : await quemCuidaDoFinanceiro(c);
}

async function avisarSobreOContrato(
  c: pg.PoolClient,
  contratoId: string,
  responsavelId: string,
  tipo: "contrato_reajuste" | "contrato_terminando" | "contrato_renovado" | "contrato_sem_cobranca",
  texto: string,
): Promise<void> {
  for (const pessoaId of await quemCuidaDoContrato(c, responsavelId))
    await criarAviso(c, { pessoaId, tipo, texto, link: `/financeiro/contratos/${contratoId}` });
}

/**
 * Gera a cobrança do período no Asaas e, com o WhatsApp nos canais da cobrança (M10-14), manda pela conversa aberta do
 * contato, como mensagem da empresa (o e-mail da fatura sai à parte, quando o e-mail está nos canais). Se o Asaas
 * recusar, ou a cobrança não tiver por onde ir ao cliente, o lançamento fica e o aviso diz o que fazer. Devolve a
 * mensagem a mandar.
 */
async function cobrarPeriodo(
  c: pg.PoolClient,
  cobrar: CobrarPeriodos,
  k: { titulo: string; forma: Contrato["formaDePagamento"]; responsavel: string; contratoId: string },
  lancamentoId: string,
  hoje: string,
  canais: { whatsapp: boolean; email: boolean; temEmail: boolean },
): Promise<string | null> {
  const l = (await buscarLancamento(c, lancamentoId, { tipo: "tudo" } as Filtro, hoje)) as Lancamento;
  let cobranca: { id: string; link: string | null };
  try {
    await c.query("savepoint cobranca_do_periodo");
    cobranca = await gerarCobranca(
      c,
      cobrar.servicos,
      cobrar.empresaId,
      { pessoaId: null, agenteId: null },
      l,
      { forma: k.forma },
      hoje,
    );
    await c.query("release savepoint cobranca_do_periodo");
  } catch (erro) {
    await c.query("rollback to savepoint cobranca_do_periodo");
    const motivo = erro instanceof RecusaDoFinanceiro ? ` (${erro.message})` : "";
    await avisarSobreOContrato(
      c,
      k.contratoId,
      k.responsavel,
      "contrato_sem_cobranca",
      `O período "${l.descricao}" foi lançado, mas a cobrança não foi gerada no Asaas${motivo}: gere pela ficha do lançamento.`,
    );
    return null;
  }
  const conversa = canais.whatsapp
    ? (
        await c.query<{ id: string; canal_id: string; nome: string }>(
          `select cv.id, cv.canal_id, ct.nome from conversas_com_contatos cv
             join contatos ct on ct.empresa_id = cv.empresa_id and ct.id = cv.contato_id
            where cv.empresa_id = empresa_ativa() and cv.contato_id = $1 and cv.situacao <> 'resolvida'
            order by cv.ultima_mensagem_em desc nulls last, cv.aberta_em desc limit 1`,
          [l.contatoId],
        )
      ).rows[0]
    : undefined;
  if (!cobranca.link || !conversa) {
    // Sem a conversa, o e-mail da fatura leva o link; sem os dois, o aviso chega a quem cuida do contrato.
    if (cobranca.link && canais.temEmail) return null;
    const porque = !cobranca.link
      ? "veio sem o link para pagar"
      : !canais.whatsapp
        ? "o cliente não tem e-mail e o WhatsApp está fora dos canais da cobrança"
        : canais.email
          ? "o cliente não tem conversa aberta nem e-mail"
          : "o cliente não tem conversa aberta";
    await avisarSobreOContrato(
      c,
      k.contratoId,
      k.responsavel,
      "contrato_sem_cobranca",
      `A cobrança do período "${l.descricao}" foi gerada no Asaas, mas ${porque}: mande pela ficha do lançamento.`,
    );
    return null;
  }
  const nome = conversa.nome.trim().split(/\s+/)[0] ?? "";
  const texto = `Olá, ${nome}! Segue o link para pagar ${k.titulo} (${mesAno(l.vencimento)}), com vencimento em ${diaBr(l.vencimento)}: ${cobranca.link}`;
  const m = await c.query<{ id: string }>(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, entrega)
     values (empresa_ativa(), $1, $2, 'saiu', 'sistema', 'texto', $3, 'pendente') returning id`,
    [conversa.id, conversa.canal_id, texto],
  );
  await c.query(
    "update cobrancas set enviada_em = now(), atualizada_em = now() where id = $1 and empresa_id = empresa_ativa()",
    [cobranca.id],
  );
  return m.rows[0]?.id ?? null;
}

/**
 * Lança os períodos que já chegaram à antecedência (no máximo 36 de uma vez), renovando a vigência quando um período
 * passa do fim e a renovação é automática, ou encerrando o contrato depois do último período. Uma semana antes de
 * lançar o período do mês do reajuste, avisa o responsável para confirmar; o reajuste não confirmado até o período ser
 * lançado deixa de valer. Com `cobrar`, gera a cobrança de cada período novo. Devolve os ids novos e as mensagens a
 * mandar depois do commit.
 */
export async function gerarPeriodos(
  c: pg.PoolClient,
  contratoId: string,
  hoje: string,
  cobrar: CobrarPeriodos | null = null,
): Promise<{ ids: string[]; renovou: boolean; encerrou: boolean; mensagens: string[] }> {
  const r = await c.query<{
    situacao: string;
    titulo: string;
    contato: string;
    periodicidade: Periodicidade;
    dia_do_vencimento: number;
    inicio: string;
    proximo: string;
    fim: string | null;
    meses: number | null;
    renova: boolean;
    antecedencia: number;
    reajuste: Contrato["reajuste"];
    percentual: string | null;
    mes: number | null;
    conferido: string | null;
    pendente: boolean;
    mandar: boolean;
    forma: Contrato["formaDePagamento"];
    moeda: string;
    responsavel: string;
    contato_id: string;
  }>(
    `select k.situacao, k.titulo, ct.nome as contato, k.contato_id, k.periodicidade, k.dia_do_vencimento,
            to_char(k.inicio, 'YYYY-MM-DD') as inicio, to_char(k.proximo_vencimento, 'YYYY-MM-DD') as proximo,
            to_char(k.fim_da_vigencia, 'YYYY-MM-DD') as fim, k.meses_de_vigencia as meses,
            k.renovacao_automatica as renova, k.dias_de_antecedencia as antecedencia, k.reajuste,
            k.reajuste_percentual as percentual, k.mes_do_reajuste as mes,
            to_char(k.reajuste_conferido_em, 'YYYY-MM-DD') as conferido, k.reajuste_pendente as pendente,
            k.mandar_cobranca as mandar, k.forma_de_pagamento as forma, k.moeda, k.responsavel_id as responsavel
       from contratos_financeiros k
       join contatos ct on ct.empresa_id = k.empresa_id and ct.id = k.contato_id
      where k.empresa_id = empresa_ativa() and k.id = $1 for update of k`,
    [contratoId],
  );
  const k = r.rows[0];
  const feito = { ids: [] as string[], renovou: false, encerrou: false, mensagens: [] as string[] };
  if (k?.situacao !== "ativo") return feito;
  let proximo = k.proximo;
  let fim = k.fim;
  let pendente = k.pendente;
  const cobrarAqui = cobrar && k.mandar && k.moeda === "BRL" && (await asaasLigado(c)) ? cobrar : null;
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
    // O reajuste do ano: uma semana antes de lançar o período do mês do reajuste, a partir de um ano de contrato.
    const mesDoPeriodo = `${proximo.slice(0, 7)}-01`;
    if (
      k.reajuste !== "nenhum" &&
      Number(proximo.slice(5, 7)) === k.mes &&
      (!k.conferido || k.conferido < mesDoPeriodo)
    ) {
      if (menosDias(proximo, k.antecedencia + 7) > hoje) break;
      const umAno = mesDoPeriodo >= somarMeses(`${k.inicio.slice(0, 7)}-01`, 12);
      // Se o período já vai ser lançado agora, é tarde para confirmar: só marca o ano como conferido.
      const aTempo = menosDias(proximo, k.antecedencia) > hoje;
      pendente = umAno && aTempo;
      await c.query(
        `update contratos_financeiros set reajuste_conferido_em = $2, reajuste_pendente = $3,
                reajuste_pendente_percentual = case when $3 then reajuste_percentual end, atualizado_em = now()
          where empresa_id = empresa_ativa() and id = $1`,
        [contratoId, mesDoPeriodo, pendente],
      );
      k.conferido = mesDoPeriodo;
      if (pendente) {
        const quanto =
          k.reajuste === "percentual"
            ? `de ${Number(k.percentual).toLocaleString("pt-BR")}%`
            : `pelo índice (informe o percentual)`;
        await avisarSobreOContrato(
          c,
          contratoId,
          k.responsavel,
          "contrato_reajuste",
          `O contrato "${k.titulo}" com ${k.contato} tem o reajuste ${quanto} em ${NOMES_DOS_MESES[(k.mes ?? 1) - 1]}. Confira o valor novo e confirme até ${diaBr(menosDias(proximo, k.antecedencia + 1))}; sem confirmação, segue o valor atual.`,
        );
      }
    }
    if (menosDias(proximo, k.antecedencia) > hoje) break;
    if (pendente && Number(proximo.slice(5, 7)) === k.mes) {
      // Não confirmado a tempo: segue o valor anterior.
      await c.query(
        `update contratos_financeiros set reajuste_pendente = false, reajuste_pendente_percentual = null
          where empresa_id = empresa_ativa() and id = $1`,
        [contratoId],
      );
      pendente = false;
    }
    const novo = await c.query<{ id: string }>(
      `insert into lancamentos_financeiros
         (empresa_id, tipo, descricao, valor_centavos, moeda, vencimento, competencia, categoria_id, centro_de_custo_id,
          conta_id, contato_id, negocio_id, responsavel_id, lancado_por_pessoa_id, lancado_por_agente_id, contrato_id)
       select empresa_id, 'receita', $2, valor_centavos, moeda, $3, $4, categoria_id, centro_de_custo_id, conta_id,
              contato_id, negocio_id, responsavel_id, criado_por_pessoa_id, criado_por_agente_id, id
         from contratos_financeiros where empresa_id = empresa_ativa() and id = $1
       on conflict (empresa_id, contrato_id, competencia) where contrato_id is not null do nothing
       returning id`,
      [contratoId, `${k.titulo}, ${mesAno(proximo)}`.slice(0, 300), proximo, mesDoPeriodo],
    );
    const id = novo.rows[0]?.id;
    if (id) {
      feito.ids.push(id);
      if (cobrarAqui) {
        // Os canais da cobrança (M10-14): os do contrato, os do funil do negócio ou os da empresa.
        const canais = await canaisDaConta(c, id);
        const email = canais.includes("email");
        const mensagem = await cobrarPeriodo(
          c,
          cobrarAqui,
          { titulo: k.titulo, forma: k.forma, responsavel: k.responsavel, contratoId },
          id,
          hoje,
          {
            whatsapp: canais.includes("whatsapp"),
            email,
            temEmail: email && (await emailDoContato(c, k.contato_id)) !== null,
          },
        );
        if (mensagem) feito.mensagens.push(mensagem);
        // O e-mail da fatura do período (M10-13), quando a cobrança nasceu e o e-mail está nos canais: sai pela
        // rotina, com o link.
        const cobrado = await c.query(
          "select 1 from cobrancas where empresa_id = empresa_ativa() and lancamento_id = $1 and link is not null",
          [id],
        );
        if (cobrado.rowCount && email)
          await agendarEmailDaFatura(c, { contratoId, contatoId: k.contato_id, lancamentoId: id });
      }
    }
    proximo = vencimentoSeguinte(proximo, k.periodicidade, k.dia_do_vencimento);
  }
  if (proximo !== k.proximo || fim !== k.fim)
    await c.query(
      `update contratos_financeiros set proximo_vencimento = $2, fim_da_vigencia = $3, atualizado_em = now()
        where empresa_id = empresa_ativa() and id = $1`,
      [contratoId, proximo, fim],
    );
  if (feito.renovou && fim)
    await avisarSobreOContrato(
      c,
      contratoId,
      k.responsavel,
      "contrato_renovado",
      `O contrato "${k.titulo}" com ${k.contato} foi renovado sozinho até ${diaBr(fim)}.`,
    );
  return feito;
}

/**
 * Confirma o reajuste avisado (aplica o percentual a cada item, arredondando o centavo) ou mantém o valor. Vale para os
 * próximos períodos lançados, a começar pelo do mês do reajuste.
 */
export async function decidirReajuste(
  c: pg.PoolClient,
  contrato: Contrato,
  p: PedidoDeReajuste,
  hoje: string,
): Promise<void> {
  if (!contrato.reajustePendente)
    throw new RecusaDoFinanceiro("Não há reajuste esperando confirmação neste contrato.");
  if (contrato.situacao === "encerrado") throw new RecusaDoFinanceiro("Esse contrato já foi encerrado.");
  if (!p.aplicar) {
    await c.query(
      `update contratos_financeiros set reajuste_pendente = false, reajuste_pendente_percentual = null,
              atualizado_em = now()
        where empresa_id = empresa_ativa() and id = $1`,
      [contrato.id],
    );
    return;
  }
  const percentual = p.percentual ?? contrato.reajustePendentePercentual;
  if (!percentual) throw new RecusaDoFinanceiro("Informe o percentual do reajuste.");
  const fator = 1 + percentual / 100;
  const itens = contrato.itens.map((i) => ({
    itemId: i.itemId,
    nome: i.nome,
    quantidade: i.quantidade,
    preco: Math.round(i.precoCentavos * fator),
  }));
  const valor = Math.round(itens.reduce((t, i) => t + i.quantidade * i.preco, 0));
  await gravarItens(c, contrato.id, itens);
  await c.query(
    `update contratos_financeiros set valor_centavos = $2, reajuste_pendente = false,
            reajuste_pendente_percentual = null, ultimo_reajuste_em = $3, atualizado_em = now()
      where empresa_id = empresa_ativa() and id = $1`,
    [contrato.id, valor, hoje],
  );
}

/** O aviso de 30 dias antes do fim da vigência (renova sozinho ou termina), uma vez por fim. */
export async function avisarFimDoContrato(c: pg.PoolClient, contratoId: string): Promise<boolean> {
  const r = await c.query<{
    titulo: string;
    contato: string;
    fim: string;
    renova: boolean;
    meses: number | null;
    responsavel: string;
  }>(
    `update contratos_financeiros k set avisou_fim_em = k.fim_da_vigencia
       from contatos ct
      where k.empresa_id = empresa_ativa() and k.id = $1 and k.situacao = 'ativo' and k.fim_da_vigencia is not null
        and k.avisou_fim_em is distinct from k.fim_da_vigencia
        and ct.empresa_id = k.empresa_id and ct.id = k.contato_id
      returning k.titulo, ct.nome as contato, to_char(k.fim_da_vigencia, 'YYYY-MM-DD') as fim,
                k.renovacao_automatica as renova, k.meses_de_vigencia as meses, k.responsavel_id as responsavel`,
    [contratoId],
  );
  const k = r.rows[0];
  if (!k) return false;
  const texto =
    k.renova && k.meses
      ? `O contrato "${k.titulo}" com ${k.contato} termina em ${diaBr(k.fim)} e renova sozinho por mais ${k.meses} meses. Se não for renovar, encerre antes.`
      : `O contrato "${k.titulo}" com ${k.contato} termina em ${diaBr(k.fim)}, sem renovação automática. Combine a renovação com o cliente, se for o caso.`;
  await avisarSobreOContrato(c, contratoId, k.responsavel, "contrato_terminando", texto);
  return true;
}

function diaSeguinte(d: string): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
}
