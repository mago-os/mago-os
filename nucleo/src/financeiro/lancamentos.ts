/**
 * Contas a pagar e a receber (M10-02, decisão 0085): lançamentos, parcelas, baixas e estornos, numa conexão já aberta
 * na empresa (comEmpresa ou comPessoa). Quem chama confere a ação no financeiro e passa o alcance: "meus" são os
 * lançamentos que a pessoa lançou ou de que é responsável; "equipe" e "tudo" são todos os da empresa. "Atrasado" é
 * calculado com o dia de hoje no fuso da empresa, que vem de quem chama (o relógio falso nos testes).
 */
import {
  type Baixa,
  type Comprovante,
  dividirEmParcelas,
  type FiltroDeLancamentos,
  type Lancamento,
  type LancamentoCompleto,
  MESES_A_FRENTE_DA_REPETICAO,
  type PedidoDeBaixa,
  type PedidoDeLancamento,
  type PedidoDeMudarLancamento,
  type SituacaoDoLancamento,
  somarMeses,
  type TipoDeComprovante,
  type TotalDaMoeda,
  vencimentoNoMes,
} from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import type { Filtro } from "../permissoes/calcular.ts";
import { RecusaDoFinanceiro } from "./servico.ts";

/** Quem lançou: uma pessoa, ou um agente a pedido de uma pessoa. */
export interface QuemLanca {
  pessoaId: string;
  agenteId?: string | null;
}

interface LinhaDoLancamento {
  id: string;
  tipo: "receita" | "despesa";
  descricao: string;
  valor_centavos: string;
  moeda: string;
  vencimento: string;
  competencia: string;
  categoria_id: string | null;
  categoria_nome: string | null;
  centro_de_custo_id: string | null;
  conta_id: string | null;
  contato_id: string | null;
  contato_nome: string | null;
  negocio_id: string | null;
  projeto_id: string | null;
  responsavel_id: string | null;
  responsavel_nome: string | null;
  lancado_por_pessoa_id: string | null;
  lancado_por_agente_id: string | null;
  grupo_de_parcelas_id: string | null;
  repeticao_id: string | null;
  contrato_id: string | null;
  parcela: number | null;
  de_parcelas: number | null;
  observacoes: string | null;
  situacao: "em_aberto" | "pago" | "cancelado";
  motivo_do_cancelamento: string | null;
  pago_em: string | null;
  quitado: string;
  atrasado: boolean;
  criado_em: Date;
  atualizado_em: Date;
}

const SELECT = `
  select l.id, l.tipo, l.descricao, l.valor_centavos, l.moeda, to_char(l.vencimento, 'YYYY-MM-DD') as vencimento,
         to_char(l.competencia, 'YYYY-MM') as competencia, l.categoria_id, cat.nome as categoria_nome,
         l.centro_de_custo_id, l.conta_id, l.contato_id, ct.nome as contato_nome, l.negocio_id, l.projeto_id,
         l.responsavel_id, p.nome as responsavel_nome, l.lancado_por_pessoa_id, l.lancado_por_agente_id,
         l.grupo_de_parcelas_id, l.repeticao_id, l.contrato_id, l.parcela, l.de_parcelas, l.observacoes, l.situacao, l.motivo_do_cancelamento,
         to_char(l.pago_em, 'YYYY-MM-DD') as pago_em,
         coalesce((select sum(b.valor_pago_centavos - b.juros_centavos - b.multa_centavos + b.desconto_centavos)
                     from baixas_financeiras b
                    where b.empresa_id = l.empresa_id and b.lancamento_id = l.id and b.estornada_em is null), 0)
           as quitado,
         (l.situacao = 'em_aberto' and l.vencimento < $1::date) as atrasado,
         l.criado_em, l.atualizado_em
    from lancamentos_financeiros l
    left join categorias_financeiras cat on cat.empresa_id = l.empresa_id and cat.id = l.categoria_id
    left join contatos ct on ct.empresa_id = l.empresa_id and ct.id = l.contato_id
    left join pessoas p on p.id = l.responsavel_id
   where l.empresa_id = empresa_ativa()`;

function paraLancamento(l: LinhaDoLancamento): Lancamento {
  const situacao: SituacaoDoLancamento = l.atrasado ? "atrasado" : l.situacao;
  return {
    id: l.id,
    tipo: l.tipo,
    descricao: l.descricao,
    valorCentavos: Number(l.valor_centavos),
    moeda: l.moeda as Lancamento["moeda"],
    vencimento: l.vencimento,
    competencia: l.competencia,
    categoriaId: l.categoria_id,
    categoriaNome: l.categoria_nome,
    centroDeCustoId: l.centro_de_custo_id,
    contaId: l.conta_id,
    contatoId: l.contato_id,
    contatoNome: l.contato_nome,
    negocioId: l.negocio_id,
    projetoId: l.projeto_id,
    responsavelId: l.responsavel_id,
    responsavelNome: l.responsavel_nome,
    lancadoPorPessoaId: l.lancado_por_pessoa_id,
    lancadoPorAgenteId: l.lancado_por_agente_id,
    grupoDeParcelasId: l.grupo_de_parcelas_id,
    repeticaoId: l.repeticao_id,
    contratoId: l.contrato_id,
    parcela: l.parcela,
    deParcelas: l.de_parcelas,
    observacoes: l.observacoes,
    situacao,
    motivoDoCancelamento: l.motivo_do_cancelamento,
    pagoEm: l.pago_em,
    quitadoCentavos: Number(l.quitado),
    criadoEm: l.criado_em.toISOString(),
    atualizadoEm: l.atualizado_em.toISOString(),
  };
}

/** O dia de hoje no fuso da empresa ativa. */
export async function hojeNaEmpresa(c: pg.PoolClient, agora = new Date()): Promise<string> {
  const r = await c.query<{ hoje: string }>(
    `select to_char(($1::timestamptz at time zone coalesce(fuso_horario, 'UTC'))::date, 'YYYY-MM-DD') as hoje
       from empresas where id = empresa_ativa()`,
    [agora],
  );
  return r.rows[0]?.hoje ?? agora.toISOString().slice(0, 10);
}

/** A condição do alcance: $n é a pessoa. Em "equipe" e "tudo", todos os lançamentos. */
export function condicaoDosLancamentos(filtro: Filtro, params: unknown[]): string {
  if (filtro.tipo !== "meus") return "";
  params.push(filtro.pessoaId);
  const n = params.length;
  return ` and (l.lancado_por_pessoa_id = $${n} or l.responsavel_id = $${n})`;
}

function condicoesDoFiltro(f: FiltroDeLancamentos, params: unknown[]): string {
  const partes: string[] = [];
  const add = (sql: string, valor: unknown) => {
    params.push(valor);
    partes.push(sql.replace("?", `$${params.length}`));
  };
  if (f.tipo) add("l.tipo = ?", f.tipo);
  if (f.de) add("l.vencimento >= ?::date", f.de);
  if (f.ate) add("l.vencimento <= ?::date", f.ate);
  if (f.categoriaId) add("l.categoria_id = ?", f.categoriaId);
  if (f.centroDeCustoId) add("l.centro_de_custo_id = ?", f.centroDeCustoId);
  if (f.contatoId) add("l.contato_id = ?", f.contatoId);
  if (f.negocioId) add("l.negocio_id = ?", f.negocioId);
  if (f.projetoId) add("l.projeto_id = ?", f.projetoId);
  if (f.responsavelId) add("l.responsavel_id = ?", f.responsavelId);
  if (f.texto?.trim()) add("l.descricao ilike ?", `%${f.texto.trim().replace(/[\\%_]/g, (x) => `\\${x}`)}%`);
  // Sem situação pedida: tudo menos os cancelados. $1 é o dia de hoje.
  const situacoes: readonly SituacaoDoLancamento[] = f.situacoes?.length
    ? f.situacoes
    : ["em_aberto", "atrasado", "pago"];
  const s: string[] = [];
  if (situacoes.includes("em_aberto")) s.push("(l.situacao = 'em_aberto' and l.vencimento >= $1::date)");
  if (situacoes.includes("atrasado")) s.push("(l.situacao = 'em_aberto' and l.vencimento < $1::date)");
  if (situacoes.includes("pago")) s.push("l.situacao = 'pago'");
  if (situacoes.includes("cancelado")) s.push("l.situacao = 'cancelado'");
  partes.push(`(${s.join(" or ")})`);
  return partes.map((p) => ` and ${p}`).join("");
}

export async function listarLancamentos(
  c: pg.PoolClient,
  filtro: FiltroDeLancamentos,
  alcance: Filtro,
  hoje: string,
  limite = 500,
): Promise<{ lancamentos: Lancamento[]; totais: TotalDaMoeda[] }> {
  const params: unknown[] = [hoje];
  const onde = condicaoDosLancamentos(alcance, params) + condicoesDoFiltro(filtro, params);
  const r = await c.query<LinhaDoLancamento>(
    `${SELECT}${onde} order by l.vencimento, l.parcela nulls first, l.criado_em limit ${Math.max(1, Math.min(limite, 1000))}`,
    params,
  );
  const t = await c.query<{
    moeda: string;
    total: string;
    quitado: string;
    em_aberto: string;
    atrasado: string;
  }>(
    `with x as (${SELECT}${onde})
     select moeda, sum(valor_centavos) as total, sum(quitado) as quitado,
            sum(case when situacao = 'em_aberto' then valor_centavos - quitado else 0 end) as em_aberto,
            sum(case when atrasado then valor_centavos - quitado else 0 end) as atrasado
       from x where situacao <> 'cancelado' group by moeda order by moeda`,
    params,
  );
  return {
    lancamentos: r.rows.map(paraLancamento),
    totais: t.rows.map((x) => ({
      moeda: x.moeda as TotalDaMoeda["moeda"],
      totalCentavos: Number(x.total),
      quitadoCentavos: Number(x.quitado),
      emAbertoCentavos: Number(x.em_aberto),
      atrasadoCentavos: Number(x.atrasado),
    })),
  };
}

/** O lançamento, se existir e estiver no alcance; senão nulo. */
export async function buscarLancamento(
  c: pg.PoolClient,
  id: string,
  alcance: Filtro,
  hoje: string,
): Promise<Lancamento | null> {
  const params: unknown[] = [hoje, id];
  const r = await c.query<LinhaDoLancamento>(
    `${SELECT} and l.id = $2${condicaoDosLancamentos(alcance, params)}`,
    params,
  );
  return r.rows[0] ? paraLancamento(r.rows[0]) : null;
}

export async function verLancamento(
  c: pg.PoolClient,
  id: string,
  alcance: Filtro,
  hoje: string,
): Promise<LancamentoCompleto | null> {
  const lancamento = await buscarLancamento(c, id, alcance, hoje);
  if (!lancamento) return null;
  const b = await c.query<{
    id: string;
    pago_em: string;
    conta_id: string;
    valor_pago_centavos: string;
    juros_centavos: string;
    multa_centavos: string;
    desconto_centavos: string;
    feita_por: string | null;
    feita_por_agente_id: string | null;
    automatica: boolean;
    feita_em: Date;
    estornada_em: Date | null;
    motivo_do_estorno: string | null;
  }>(
    `select id, to_char(pago_em, 'YYYY-MM-DD') as pago_em, conta_id, valor_pago_centavos, juros_centavos,
            multa_centavos, desconto_centavos, feita_por, feita_por_agente_id,
            aviso_de_pagamento_id is not null as automatica, feita_em,
            estornada_em, motivo_do_estorno
       from baixas_financeiras where empresa_id = empresa_ativa() and lancamento_id = $1 order by feita_em`,
    [id],
  );
  const baixas: Baixa[] = b.rows.map((x) => ({
    id: x.id,
    pagoEm: x.pago_em,
    contaId: x.conta_id,
    valorPagoCentavos: Number(x.valor_pago_centavos),
    jurosCentavos: Number(x.juros_centavos),
    multaCentavos: Number(x.multa_centavos),
    descontoCentavos: Number(x.desconto_centavos),
    feitaPor: x.feita_por,
    feitaPorAgenteId: x.feita_por_agente_id,
    automatica: x.automatica,
    feitaEm: x.feita_em.toISOString(),
    estornadaEm: x.estornada_em?.toISOString() ?? null,
    motivoDoEstorno: x.motivo_do_estorno,
  }));
  const comprovantes = await listarComprovantes(c, id);
  let parcelas: Lancamento[] = [];
  if (lancamento.grupoDeParcelasId) {
    const p = await c.query<LinhaDoLancamento>(
      `${SELECT} and l.grupo_de_parcelas_id = $2 order by l.parcela`,
      [hoje, lancamento.grupoDeParcelasId],
    );
    parcelas = p.rows.map(paraLancamento);
  }
  return { lancamento, baixas, comprovantes, parcelas };
}

async function listarComprovantes(c: pg.PoolClient, lancamentoId: string): Promise<Comprovante[]> {
  const r = await c.query<{
    id: string;
    nome: string;
    tipo: TipoDeComprovante;
    tamanho: string;
    enviado_em: Date;
  }>(
    `select id, nome, tipo, tamanho, enviado_em from comprovantes_financeiros
      where empresa_id = empresa_ativa() and lancamento_id = $1 order by enviado_em`,
    [lancamentoId],
  );
  return r.rows.map((x) => ({
    id: x.id,
    nome: x.nome,
    tipo: x.tipo,
    tamanho: Number(x.tamanho),
    enviadoEm: x.enviado_em.toISOString(),
  }));
}

/** Confere categoria, centro, conta, responsável, contato, negócio e projeto do pedido nesta empresa. */
export async function conferirLigados(
  c: pg.PoolClient,
  tipo: "receita" | "despesa",
  moeda: string,
  p: Partial<PedidoDeLancamento>,
): Promise<void> {
  if (p.categoriaId) {
    const r = await c.query<{ tipo: string; situacao: string }>(
      "select tipo, situacao from categorias_financeiras where empresa_id = empresa_ativa() and id = $1",
      [p.categoriaId],
    );
    const cat = r.rows[0];
    if (!cat) throw new RecusaDoFinanceiro("Categoria não encontrada.");
    if (cat.situacao !== "ativa") throw new RecusaDoFinanceiro("Essa categoria está arquivada.");
    if (cat.tipo !== tipo)
      throw new RecusaDoFinanceiro(
        tipo === "receita" ? "Escolha uma categoria de receita." : "Escolha uma categoria de despesa.",
      );
  }
  if (p.centroDeCustoId) {
    const r = await c.query<{ situacao: string }>(
      "select situacao from centros_de_custo where empresa_id = empresa_ativa() and id = $1",
      [p.centroDeCustoId],
    );
    if (!r.rows[0]) throw new RecusaDoFinanceiro("Centro de custo não encontrado.");
    if (r.rows[0].situacao !== "ativo") throw new RecusaDoFinanceiro("Esse centro de custo está arquivado.");
  }
  if (p.contaId) await conferirConta(c, p.contaId, moeda);
  if (p.responsavelId) {
    const r = await c.query(
      "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
      [p.responsavelId],
    );
    if (r.rowCount === 0)
      throw new RecusaDoFinanceiro("O responsável precisa ser uma pessoa ativa da empresa.");
  }
  for (const [tabela, id, nome] of [
    ["contatos", p.contatoId, "Contato"],
    ["negocios", p.negocioId, "Negócio"],
    ["projetos", p.projetoId, "Projeto"],
  ] as const) {
    if (!id) continue;
    const r = await c.query(`select 1 from ${tabela} where empresa_id = empresa_ativa() and id = $1`, [id]);
    if (r.rowCount === 0) throw new RecusaDoFinanceiro(`${nome} não encontrado.`);
  }
}

async function conferirConta(c: pg.PoolClient, contaId: string, moeda: string): Promise<void> {
  const r = await c.query<{ moeda: string; situacao: string }>(
    "select moeda, situacao from contas_financeiras where empresa_id = empresa_ativa() and id = $1",
    [contaId],
  );
  const conta = r.rows[0];
  if (!conta) throw new RecusaDoFinanceiro("Conta não encontrada.");
  if (conta.situacao !== "ativa") throw new RecusaDoFinanceiro("Essa conta está arquivada.");
  if (conta.moeda !== moeda) throw new RecusaDoFinanceiro(`Escolha uma conta em ${moeda}.`);
}

const competenciaDo = (dia: string) => `${dia.slice(0, 7)}-01`;

/** Lança (uma vez ou parcelado). Devolve os ids, em ordem de parcela. */
export async function criarLancamento(
  c: pg.PoolClient,
  quem: QuemLanca,
  p: PedidoDeLancamento,
  hoje?: string,
): Promise<string[]> {
  const moeda = p.moeda ?? "BRL";
  await conferirLigados(c, p.tipo, moeda, p);
  if (p.repetirTodoMes) {
    if (p.parcelas !== undefined)
      throw new RecusaDoFinanceiro("Escolha parcelar ou repetir todo mês, não os dois.");
    return criarRepeticao(c, quem, p, hoje ?? (await hojeNaEmpresa(c)));
  }
  const parcelas: { valor: number; vencimento: string }[] =
    p.parcelas === undefined
      ? [{ valor: p.valorCentavos, vencimento: p.vencimento }]
      : Array.isArray(p.parcelas)
        ? p.parcelas.map((x) => ({ valor: x.valorCentavos, vencimento: x.vencimento }))
        : dividirEmParcelas(p.valorCentavos, p.parcelas).map((valor, i) => ({
            valor,
            vencimento: somarMeses(p.vencimento, i),
          }));
  const grupo = parcelas.length > 1 ? crypto.randomUUID() : null;
  const ids: string[] = [];
  for (const [i, parcela] of parcelas.entries()) {
    // A competência pedida vale para a primeira; as outras seguem o mês de cada vencimento.
    const competencia =
      i === 0 && p.competencia
        ? `${p.competencia}-01`
        : competenciaDo(i === 0 ? p.vencimento : parcela.vencimento);
    const r = await c.query<{ id: string }>(
      `insert into lancamentos_financeiros
         (empresa_id, tipo, descricao, valor_centavos, moeda, vencimento, competencia, categoria_id, centro_de_custo_id,
          conta_id, contato_id, negocio_id, projeto_id, responsavel_id, lancado_por_pessoa_id, lancado_por_agente_id,
          grupo_de_parcelas_id, parcela, de_parcelas, observacoes)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
       returning id`,
      [
        p.tipo,
        p.descricao.trim(),
        parcela.valor,
        moeda,
        parcela.vencimento,
        competencia,
        p.categoriaId ?? null,
        p.centroDeCustoId ?? null,
        p.contaId ?? null,
        p.contatoId ?? null,
        p.negocioId ?? null,
        p.projetoId ?? null,
        p.responsavelId ?? quem.pessoaId,
        quem.agenteId ? null : quem.pessoaId,
        quem.agenteId ?? null,
        grupo,
        grupo ? i + 1 : null,
        grupo ? parcelas.length : null,
        p.observacoes?.trim() || null,
      ],
    );
    ids.push(r.rows[0]?.id as string);
  }
  return ids;
}

/** Os lançamentos que o pedido alcança: só este, ou este e as parcelas (ou os meses) seguintes ainda em aberto. */
async function alvos(
  c: pg.PoolClient,
  l: Lancamento,
  aplicarEm: "esta" | "esta_e_as_seguintes" | undefined,
): Promise<string[]> {
  if (aplicarEm === "esta_e_as_seguintes" && l.repeticaoId) {
    const r = await c.query<{ id: string }>(
      `select id from lancamentos_financeiros
        where empresa_id = empresa_ativa() and repeticao_id = $1 and competencia >= $2 and situacao = 'em_aberto'
        order by competencia for update`,
      [l.repeticaoId, `${l.competencia}-01`],
    );
    return r.rows.map((x) => x.id);
  }
  if (aplicarEm !== "esta_e_as_seguintes" || !l.grupoDeParcelasId) return [l.id];
  const r = await c.query<{ id: string }>(
    `select id from lancamentos_financeiros
      where empresa_id = empresa_ativa() and grupo_de_parcelas_id = $1 and parcela >= $2 and situacao = 'em_aberto'
      order by parcela for update`,
    [l.grupoDeParcelasId, l.parcela],
  );
  return r.rows.map((x) => x.id);
}

const COLUNAS: Record<string, string> = {
  descricao: "descricao",
  valorCentavos: "valor_centavos",
  vencimento: "vencimento",
  competencia: "competencia",
  categoriaId: "categoria_id",
  centroDeCustoId: "centro_de_custo_id",
  contaId: "conta_id",
  contatoId: "contato_id",
  negocioId: "negocio_id",
  projetoId: "projeto_id",
  responsavelId: "responsavel_id",
  observacoes: "observacoes",
};

/** Muda um lançamento em aberto (e, se pedido, as parcelas seguintes). Devolve os campos mudados e os ids. */
export async function mudarLancamento(
  c: pg.PoolClient,
  l: Lancamento,
  p: PedidoDeMudarLancamento,
): Promise<{ campos: string[]; ids: string[] }> {
  if (l.situacao === "pago")
    throw new RecusaDoFinanceiro("Esse lançamento já foi pago. Estorne a baixa para mudar.");
  if (l.situacao === "cancelado") throw new RecusaDoFinanceiro("Esse lançamento foi cancelado.");
  const { aplicarEm, ...mudancas } = p;
  await conferirLigados(c, l.tipo, l.moeda, mudancas);
  const ids = await alvos(c, l, aplicarEm);
  if (mudancas.valorCentavos !== undefined && ids.length > 0) {
    const r = await c.query<{ id: string }>(
      `select l.id from lancamentos_financeiros l
        where l.empresa_id = empresa_ativa() and l.id = any($1::uuid[])
          and $2 <= coalesce((select sum(b.valor_pago_centavos - b.juros_centavos - b.multa_centavos + b.desconto_centavos)
                                from baixas_financeiras b
                               where b.empresa_id = l.empresa_id and b.lancamento_id = l.id and b.estornada_em is null), 0)`,
      [ids, mudancas.valorCentavos],
    );
    if (r.rowCount) throw new RecusaDoFinanceiro("O valor novo precisa ser maior do que o que já foi pago.");
  }
  const sets: string[] = [];
  const params: unknown[] = [ids];
  for (const [campo, valor] of Object.entries(mudancas)) {
    const coluna = COLUNAS[campo];
    if (!coluna) continue;
    let v: unknown = valor;
    if (campo === "competencia") v = `${valor}-01`;
    if (typeof v === "string" && (campo === "descricao" || campo === "observacoes")) v = v.trim() || null;
    params.push(v);
    sets.push(`${coluna} = $${params.length}`);
  }
  if (sets.length && ids.length)
    await c.query(
      `update lancamentos_financeiros set ${sets.join(", ")}, atualizado_em = now()
        where empresa_id = empresa_ativa() and id = any($1::uuid[])`,
      params,
    );
  // Num mês repetido, "esta e as seguintes" muda também os meses que ainda vão ser gerados.
  if (aplicarEm === "esta_e_as_seguintes" && l.repeticaoId) {
    const setsDoModelo: string[] = [];
    const paramsDoModelo: unknown[] = [l.repeticaoId];
    for (const [campo, valor] of Object.entries(mudancas)) {
      const coluna = COLUNAS[campo];
      if (!coluna || campo === "vencimento" || campo === "competencia") continue;
      paramsDoModelo.push(
        typeof valor === "string" && (campo === "descricao" || campo === "observacoes")
          ? valor.trim() || null
          : valor,
      );
      setsDoModelo.push(`${coluna} = $${paramsDoModelo.length}`);
    }
    if (setsDoModelo.length)
      await c.query(
        `update repeticoes_financeiras set ${setsDoModelo.join(", ")}, atualizada_em = now()
          where empresa_id = empresa_ativa() and id = $1`,
        paramsDoModelo,
      );
  }
  return { campos: Object.keys(mudancas).filter((k) => k in COLUNAS), ids };
}

/** Cancela (sem baixa ativa). Devolve os ids cancelados. */
export async function cancelarLancamento(
  c: pg.PoolClient,
  l: Lancamento,
  motivo: string,
  aplicarEm: "esta" | "esta_e_as_seguintes" | undefined,
): Promise<string[]> {
  if (l.situacao === "pago")
    throw new RecusaDoFinanceiro("Esse lançamento já foi pago. Estorne a baixa antes.");
  if (l.situacao === "cancelado") throw new RecusaDoFinanceiro("Esse lançamento já foi cancelado.");
  if (l.quitadoCentavos > 0)
    throw new RecusaDoFinanceiro(
      "Esse lançamento tem um pagamento parcial. Estorne a baixa antes de cancelar.",
    );
  const ids = await alvos(c, l, aplicarEm);
  const r = await c.query<{ id: string }>(
    `update lancamentos_financeiros l set situacao = 'cancelado', cancelado_em = now(), motivo_do_cancelamento = $2,
            atualizado_em = now()
      where l.empresa_id = empresa_ativa() and l.id = any($1::uuid[]) and l.situacao = 'em_aberto'
        and not exists (select 1 from baixas_financeiras b
                         where b.empresa_id = l.empresa_id and b.lancamento_id = l.id and b.estornada_em is null)
      returning l.id`,
    [ids, motivo.trim()],
  );
  // Cancelar este e os meses seguintes de uma repetição é parar de repetir.
  if (aplicarEm === "esta_e_as_seguintes" && l.repeticaoId) await encerrarRepeticao(c, l.repeticaoId);
  const cancelados = r.rows.map((x) => x.id);
  await reembolsosDosCancelados(c, cancelados, motivo.trim());
  return cancelados;
}

/** A conta de um reembolso aprovado foi cancelada: o pedido fica recusado com o motivo, e a pessoa é avisada. */
async function reembolsosDosCancelados(c: pg.PoolClient, ids: string[], motivo: string): Promise<void> {
  if (ids.length === 0) return;
  const r = await c.query<{ id: string; pessoa_id: string; descricao: string }>(
    `update reembolsos set situacao = 'recusado', motivo_da_recusa = $2, lancamento_id = null, atualizado_em = now()
      where empresa_id = empresa_ativa() and lancamento_id = any($1::uuid[]) and situacao = 'aprovado'
      returning id, pessoa_id, descricao`,
    [ids, `A conta a pagar foi cancelada: ${motivo}`.slice(0, 500)],
  );
  for (const x of r.rows)
    await criarAviso(c, {
      pessoaId: x.pessoa_id,
      tipo: "reembolso_decidido",
      texto: `O seu reembolso "${x.descricao}" foi recusado: a conta a pagar foi cancelada.`,
      link: "/meu-financeiro",
    });
}

/** Quando a conta de um reembolso fica paga, o pedido fica pago e a pessoa é avisada; com o estorno, volta. */
async function sincronizarReembolso(
  c: pg.PoolClient,
  lancamentoId: string,
  situacao: "em_aberto" | "pago",
): Promise<void> {
  if (situacao === "pago") {
    const r = await c.query<{ pessoa_id: string; descricao: string }>(
      `update reembolsos r set situacao = 'pago', pago_em = l.pago_em, atualizado_em = now()
         from lancamentos_financeiros l
        where r.empresa_id = empresa_ativa() and r.lancamento_id = $1 and r.situacao = 'aprovado'
          and l.empresa_id = r.empresa_id and l.id = r.lancamento_id
        returning r.pessoa_id, r.descricao`,
      [lancamentoId],
    );
    for (const x of r.rows)
      await criarAviso(c, {
        pessoaId: x.pessoa_id,
        tipo: "reembolso_pago",
        texto: `O seu reembolso "${x.descricao}" foi pago.`,
        link: "/meu-financeiro",
      });
  } else {
    await c.query(
      `update reembolsos set situacao = 'aprovado', pago_em = null, atualizado_em = now()
        where empresa_id = empresa_ativa() and lancamento_id = $1 and situacao = 'pago'`,
      [lancamentoId],
    );
  }
}

/** Recalcula a situação pelo que foi pago: pago quando o quitado cobre o valor, em aberto quando não. */
export async function recalcular(c: pg.PoolClient, lancamentoId: string): Promise<"em_aberto" | "pago"> {
  const r = await c.query<{ situacao: "em_aberto" | "pago" }>(
    `update lancamentos_financeiros l
        set situacao = x.situacao, pago_em = x.pago_em, atualizado_em = now()
       from (select case when coalesce(sum(b.valor_pago_centavos - b.juros_centavos - b.multa_centavos
                                           + b.desconto_centavos), 0) >= l2.valor_centavos
                         then 'pago' else 'em_aberto' end as situacao,
                    case when coalesce(sum(b.valor_pago_centavos - b.juros_centavos - b.multa_centavos
                                           + b.desconto_centavos), 0) >= l2.valor_centavos
                         then max(b.pago_em) end as pago_em
               from lancamentos_financeiros l2
               left join baixas_financeiras b
                 on b.empresa_id = l2.empresa_id and b.lancamento_id = l2.id and b.estornada_em is null
              where l2.empresa_id = empresa_ativa() and l2.id = $1
              group by l2.valor_centavos) x
      where l.empresa_id = empresa_ativa() and l.id = $1
      returning l.situacao`,
    [lancamentoId],
  );
  const situacao = r.rows[0]?.situacao ?? "em_aberto";
  await sincronizarReembolso(c, lancamentoId, situacao);
  return situacao;
}

/** O valor pago da baixa: o informado ou, sem ele, o que falta com juros e multa, menos o desconto. */
export function valorPagoDaBaixa(atual: Lancamento, p: PedidoDeBaixa): number {
  const falta = atual.valorCentavos - atual.quitadoCentavos;
  return (
    p.valorPagoCentavos ?? falta + (p.jurosCentavos ?? 0) + (p.multaCentavos ?? 0) - (p.descontoCentavos ?? 0)
  );
}

/**
 * Dá baixa (total ou parcial). Devolve a baixa e a situação nova do lançamento. Com agenteId, a baixa foi dada por
 * esse agente a pedido da pessoa (M10-12).
 */
export async function darBaixa(
  c: pg.PoolClient,
  pessoaId: string,
  l: Lancamento,
  p: PedidoDeBaixa,
  hoje: string,
  agenteId: string | null = null,
): Promise<{ baixaId: string; situacao: "em_aberto" | "pago" }> {
  // Trava o lançamento: duas baixas ao mesmo tempo não passam do valor.
  await c.query(
    "select 1 from lancamentos_financeiros where empresa_id = empresa_ativa() and id = $1 for update",
    [l.id],
  );
  const atual = await buscarLancamento(c, l.id, { tipo: "tudo" }, hoje);
  if (!atual) throw new RecusaDoFinanceiro("Lançamento não encontrado.");
  if (atual.situacao === "pago") throw new RecusaDoFinanceiro("Esse lançamento já está pago.");
  if (atual.situacao === "cancelado") throw new RecusaDoFinanceiro("Esse lançamento foi cancelado.");
  // Um dia de folga: quem está noutro fuso (ou perto da meia-noite) já pode estar no dia seguinte.
  const amanha = new Date(`${hoje}T00:00:00Z`);
  amanha.setUTCDate(amanha.getUTCDate() + 1);
  if (p.pagoEm > amanha.toISOString().slice(0, 10))
    throw new RecusaDoFinanceiro("A data do pagamento não pode ser no futuro.");
  const contaId = p.contaId ?? atual.contaId;
  if (!contaId) throw new RecusaDoFinanceiro("Escolha a conta onde o dinheiro entrou ou saiu.");
  await conferirConta(c, contaId, atual.moeda);
  const juros = p.jurosCentavos ?? 0;
  const multa = p.multaCentavos ?? 0;
  const desconto = p.descontoCentavos ?? 0;
  const falta = atual.valorCentavos - atual.quitadoCentavos;
  const valorPago = valorPagoDaBaixa(atual, p);
  const principal = valorPago - juros - multa + desconto;
  if (valorPago < 1) throw new RecusaDoFinanceiro("O desconto não pode ser maior que o valor.");
  if (principal < 1) throw new RecusaDoFinanceiro("O valor pago precisa cobrir os juros e a multa.");
  if (principal > falta) throw new RecusaDoFinanceiro("O valor pago passa do que falta pagar.");
  const r = await c.query<{ id: string }>(
    `insert into baixas_financeiras
       (empresa_id, lancamento_id, pago_em, conta_id, valor_pago_centavos, juros_centavos, multa_centavos,
        desconto_centavos, feita_por, feita_por_agente_id)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [l.id, p.pagoEm, contaId, valorPago, juros, multa, desconto, pessoaId, agenteId],
  );
  const situacao = await recalcular(c, l.id);
  return { baixaId: r.rows[0]?.id as string, situacao };
}

/** Estorna uma baixa (com motivo). Devolve o lançamento dela, ou nulo se a baixa não existe. */
export async function estornarBaixa(
  c: pg.PoolClient,
  pessoaId: string,
  baixaId: string,
  motivo: string,
): Promise<{ lancamentoId: string; situacao: "em_aberto" | "pago" } | null> {
  const r = await c.query<{ lancamento_id: string; estornada_em: Date | null }>(
    `select lancamento_id, estornada_em from baixas_financeiras
      where empresa_id = empresa_ativa() and id = $1 for update`,
    [baixaId],
  );
  const b = r.rows[0];
  if (!b) return null;
  if (b.estornada_em) throw new RecusaDoFinanceiro("Essa baixa já foi estornada.");
  await c.query(
    `update baixas_financeiras set estornada_em = now(), estornada_por = $2, motivo_do_estorno = $3
      where empresa_id = empresa_ativa() and id = $1`,
    [baixaId, pessoaId, motivo.trim()],
  );
  return { lancamentoId: b.lancamento_id, situacao: await recalcular(c, b.lancamento_id) };
}

/** O lançamento da baixa (para conferir o alcance antes do estorno). */
export async function lancamentoDaBaixa(c: pg.PoolClient, baixaId: string): Promise<string | null> {
  const r = await c.query<{ lancamento_id: string }>(
    "select lancamento_id from baixas_financeiras where empresa_id = empresa_ativa() and id = $1",
    [baixaId],
  );
  return r.rows[0]?.lancamento_id ?? null;
}

export async function contarComprovantes(c: pg.PoolClient, lancamentoId: string): Promise<number> {
  const r = await c.query<{ n: string }>(
    "select count(*) as n from comprovantes_financeiros where empresa_id = empresa_ativa() and lancamento_id = $1",
    [lancamentoId],
  );
  return Number(r.rows[0]?.n ?? 0);
}

export async function gravarComprovante(
  c: pg.PoolClient,
  dados: {
    id: string;
    lancamentoId: string;
    nome: string;
    tipo: TipoDeComprovante;
    tamanho: number;
    caminho: string;
    pessoaId: string | null;
    agenteId: string | null;
  },
): Promise<void> {
  await c.query(
    `insert into comprovantes_financeiros
       (id, empresa_id, lancamento_id, nome, tipo, tamanho, caminho, enviado_por_pessoa_id, enviado_por_agente_id)
     values ($1, empresa_ativa(), $2, $3, $4, $5, $6, $7, $8)`,
    [
      dados.id,
      dados.lancamentoId,
      dados.nome.trim(),
      dados.tipo,
      dados.tamanho,
      dados.caminho,
      dados.agenteId ? null : dados.pessoaId,
      dados.agenteId,
    ],
  );
}

export async function caminhoDoComprovante(
  c: pg.PoolClient,
  lancamentoId: string,
  comprovanteId: string,
): Promise<{ caminho: string; nome: string; tipo: string } | null> {
  const r = await c.query<{ caminho: string; nome: string; tipo: string }>(
    `select caminho, nome, tipo from comprovantes_financeiros
      where empresa_id = empresa_ativa() and lancamento_id = $1 and id = $2`,
    [lancamentoId, comprovanteId],
  );
  return r.rows[0] ?? null;
}

/** O arquivo é mesmo do formato dito (pelos primeiros bytes). */
export function comprovanteConfere(tipo: TipoDeComprovante, d: Buffer): boolean {
  switch (tipo) {
    case "image/jpeg":
      return d.length > 3 && d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff;
    case "image/png":
      return (
        d.length > 8 && d.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      );
    case "image/webp":
      return (
        d.length > 12 &&
        d.subarray(0, 4).toString("latin1") === "RIFF" &&
        d.subarray(8, 12).toString("latin1") === "WEBP"
      );
    case "application/pdf":
      return d.length > 5 && d.subarray(0, 5).toString("latin1") === "%PDF-";
  }
}

/** Repetir todo mês: cria a repetição, lança o primeiro mês e gera os seguintes até dois à frente. */
async function criarRepeticao(
  c: pg.PoolClient,
  quem: QuemLanca,
  p: PedidoDeLancamento,
  hoje: string,
): Promise<string[]> {
  const competencia = p.competencia ? `${p.competencia}-01` : competenciaDo(p.vencimento);
  const rep = await c.query<{ id: string }>(
    `insert into repeticoes_financeiras
       (empresa_id, tipo, descricao, valor_centavos, moeda, dia_do_vencimento, categoria_id, centro_de_custo_id, conta_id,
        contato_id, negocio_id, projeto_id, responsavel_id, criada_por_pessoa_id, criada_por_agente_id, observacoes,
        gerada_ate)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) returning id`,
    [
      p.tipo,
      p.descricao.trim(),
      p.valorCentavos,
      p.moeda ?? "BRL",
      Number(p.vencimento.slice(8, 10)),
      p.categoriaId ?? null,
      p.centroDeCustoId ?? null,
      p.contaId ?? null,
      p.contatoId ?? null,
      p.negocioId ?? null,
      p.projetoId ?? null,
      p.responsavelId ?? quem.pessoaId,
      quem.agenteId ? null : quem.pessoaId,
      quem.agenteId ?? null,
      p.observacoes?.trim() || null,
      competencia,
    ],
  );
  const repeticaoId = rep.rows[0]?.id as string;
  const primeiro = await inserirMesDaRepeticao(c, repeticaoId, competencia, p.vencimento);
  const seguintes = await gerarRepeticao(c, repeticaoId, hoje);
  return [primeiro, ...seguintes].filter((x): x is string => x !== null);
}

/** Lança um mês da repetição (com os dados atuais do modelo). Nulo se esse mês já existe. */
async function inserirMesDaRepeticao(
  c: pg.PoolClient,
  repeticaoId: string,
  competencia: string,
  vencimento: string,
): Promise<string | null> {
  const r = await c.query<{ id: string }>(
    `insert into lancamentos_financeiros
       (empresa_id, tipo, descricao, valor_centavos, moeda, vencimento, competencia, categoria_id, centro_de_custo_id,
        conta_id, contato_id, negocio_id, projeto_id, responsavel_id, lancado_por_pessoa_id, lancado_por_agente_id,
        observacoes, repeticao_id)
     select empresa_id, tipo, descricao, valor_centavos, moeda, $2, $3, categoria_id, centro_de_custo_id, conta_id,
            contato_id, negocio_id, projeto_id, responsavel_id, criada_por_pessoa_id, criada_por_agente_id, observacoes, id
       from repeticoes_financeiras where empresa_id = empresa_ativa() and id = $1
     on conflict (empresa_id, repeticao_id, competencia) where repeticao_id is not null do nothing
     returning id`,
    [repeticaoId, vencimento, competencia],
  );
  return r.rows[0]?.id ?? null;
}

/**
 * Gera os meses que faltam de uma repetição ativa, até dois meses à frente de hoje (no máximo 24 de uma vez).
 * Devolve os ids novos. Usado ao criar e pela rotina diária.
 */
export async function gerarRepeticao(c: pg.PoolClient, repeticaoId: string, hoje: string): Promise<string[]> {
  const r = await c.query<{ gerada_ate: string; dia_do_vencimento: number; situacao: string }>(
    `select to_char(gerada_ate, 'YYYY-MM-DD') as gerada_ate, dia_do_vencimento, situacao
       from repeticoes_financeiras where empresa_id = empresa_ativa() and id = $1 for update`,
    [repeticaoId],
  );
  const rep = r.rows[0];
  if (rep?.situacao !== "ativa") return [];
  const limite = somarMeses(`${hoje.slice(0, 7)}-01`, MESES_A_FRENTE_DA_REPETICAO);
  const ids: string[] = [];
  let mes = rep.gerada_ate;
  for (let i = 0; i < 24; i++) {
    const proximo = somarMeses(mes, 1);
    if (proximo > limite) break;
    const id = await inserirMesDaRepeticao(
      c,
      repeticaoId,
      proximo,
      vencimentoNoMes(proximo.slice(0, 7), rep.dia_do_vencimento),
    );
    if (id) ids.push(id);
    mes = proximo;
  }
  if (mes !== rep.gerada_ate)
    await c.query(
      "update repeticoes_financeiras set gerada_ate = $2, atualizada_em = now() where empresa_id = empresa_ativa() and id = $1",
      [repeticaoId, mes],
    );
  return ids;
}

async function encerrarRepeticao(c: pg.PoolClient, repeticaoId: string): Promise<boolean> {
  const r = await c.query(
    `update repeticoes_financeiras set situacao = 'encerrada', encerrada_em = now(), atualizada_em = now()
      where empresa_id = empresa_ativa() and id = $1 and situacao = 'ativa'`,
    [repeticaoId],
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * Parar de repetir: encerra a repetição do lançamento e, se pedido, cancela os meses depois dele ainda em aberto e
 * sem pagamento. Devolve os ids cancelados.
 */
export async function pararDeRepetir(
  c: pg.PoolClient,
  l: Lancamento,
  cancelarEmAberto: boolean,
): Promise<{ encerrou: boolean; cancelados: string[] }> {
  if (!l.repeticaoId) throw new RecusaDoFinanceiro("Esse lançamento não se repete.");
  const encerrou = await encerrarRepeticao(c, l.repeticaoId);
  if (!cancelarEmAberto) return { encerrou, cancelados: [] };
  const r = await c.query<{ id: string }>(
    `update lancamentos_financeiros x set situacao = 'cancelado', cancelado_em = now(),
            motivo_do_cancelamento = 'Parou de repetir todo mês.', atualizado_em = now()
      where x.empresa_id = empresa_ativa() and x.repeticao_id = $1 and x.competencia > $2 and x.situacao = 'em_aberto'
        and not exists (select 1 from baixas_financeiras b
                         where b.empresa_id = x.empresa_id and b.lancamento_id = x.id and b.estornada_em is null)
      returning x.id`,
    [l.repeticaoId, `${l.competencia}-01`],
  );
  return { encerrou, cancelados: r.rows.map((x) => x.id) };
}
