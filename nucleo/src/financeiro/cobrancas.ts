/**
 * Cobranças (M10-05, decisão 0088): gerar no gateway a partir de um lançamento a receber, a segunda via, cancelar e a
 * situação pelos avisos do gateway. As regras estão no contrato (contratos/src/financeiro/cobrancas.ts).
 */
import {
  type AvisoDePagamento,
  COBRANCA_EM_ANDAMENTO,
  type Cobranca,
  type FormaDePagamento,
  type Lancamento,
  type SituacaoDeCobranca,
} from "@mago-os/contratos";
import type pg from "pg";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import { ErroDoGateway } from "./asaas.ts";
import { abrirChave, buscarContaDePagamentos, type FabricaDeConectores } from "./pagamentos.ts";
import { RecusaDoFinanceiro } from "./servico.ts";

/** O que gerar e cancelar cobranças precisa: o cofre (a chave) e os conectores. */
export interface ServicosDeCobranca {
  cofre: Cofre;
  conectores: FabricaDeConectores;
}

export interface AutorDaCobranca {
  pessoaId: string;
  agenteId: string | null;
}

interface LinhaDaCobranca {
  id: string;
  lancamento_id: string;
  contato_id: string | null;
  forma: FormaDePagamento;
  valor_centavos: string;
  moeda: string;
  vencimento: string;
  situacao: SituacaoDeCobranca;
  link: string | null;
  boleto: string | null;
  substitui_id: string | null;
  criada_por_pessoa_id: string | null;
  criada_por_agente_id: string | null;
  vista_em: Date | null;
  paga_em: string | null;
  cancelada_em: Date | null;
  criada_em: Date;
}

const COLUNAS = `id, lancamento_id, contato_id, forma, valor_centavos, moeda, vencimento::text, situacao, link, boleto,
  substitui_id, criada_por_pessoa_id, criada_por_agente_id, vista_em, paga_em::text, cancelada_em, criada_em`;

const paraCobranca = (l: LinhaDaCobranca): Cobranca => ({
  id: l.id,
  lancamentoId: l.lancamento_id,
  contatoId: l.contato_id,
  forma: l.forma,
  valorCentavos: Number(l.valor_centavos),
  moeda: l.moeda as Cobranca["moeda"],
  vencimento: l.vencimento,
  situacao: l.situacao,
  link: l.link,
  boleto: l.boleto,
  substituiId: l.substitui_id,
  criadaPorPessoaId: l.criada_por_pessoa_id,
  criadaPorAgenteId: l.criada_por_agente_id,
  vistaEm: l.vista_em?.toISOString() ?? null,
  pagaEm: l.paga_em,
  canceladaEm: l.cancelada_em?.toISOString() ?? null,
  criadaEm: l.criada_em.toISOString(),
});

/** As cobranças do lançamento, da mais nova para a mais antiga (o lançamento já foi conferido no alcance). */
export async function listarCobrancas(c: pg.PoolClient, lancamentoId: string): Promise<Cobranca[]> {
  const r = await c.query<LinhaDaCobranca>(
    `select ${COLUNAS} from cobrancas where empresa_id = empresa_ativa() and lancamento_id = $1
      order by criada_em desc, id desc`,
    [lancamentoId],
  );
  return r.rows.map(paraCobranca);
}

/** Uma cobrança pelo id (sem conferir o alcance: quem chama confere o do lançamento). */
export async function buscarCobranca(c: pg.PoolClient, id: string): Promise<Cobranca | null> {
  const r = await c.query<LinhaDaCobranca>(
    `select ${COLUNAS} from cobrancas where empresa_id = empresa_ativa() and id = $1`,
    [id],
  );
  return r.rows[0] ? paraCobranca(r.rows[0]) : null;
}

/** A conta do gateway ligada, com o conector aberto. */
async function conectorDaEmpresa(c: pg.PoolClient, s: ServicosDeCobranca, empresaId: string) {
  const conta = await buscarContaDePagamentos(c, "", { gateway: "asaas" });
  if (!conta || conta.conta.situacao === "desligada")
    throw new RecusaDoFinanceiro(
      "Ligue o Asaas em Financeiro, Configurações, Pagamentos, para gerar cobranças.",
    );
  const chave = await abrirChave(c, s.cofre, empresaId, conta);
  return { conta: conta.conta, conector: s.conectores(conta.conta.gateway, conta.conta.ambiente, chave) };
}

const doGateway = async <T>(trabalho: () => Promise<T>): Promise<T> => {
  try {
    return await trabalho();
  } catch (erro) {
    if (erro instanceof ErroDoGateway) throw new RecusaDoFinanceiro(erro.message);
    throw erro;
  }
};

/**
 * Gera a cobrança do que falta pagar do lançamento a receber. Roda na transação da empresa, com o lançamento travado
 * (duas pessoas ao mesmo tempo não geram duas). Se o banco falhar depois de o gateway criar, cancela lá.
 */
export async function gerarCobranca(
  c: pg.PoolClient,
  s: ServicosDeCobranca,
  empresaId: string,
  autor: AutorDaCobranca,
  lancamento: Lancamento,
  pedido: { forma: FormaDePagamento; vencimento?: string | undefined },
  hoje: string,
  substituiId: string | null = null,
): Promise<Cobranca> {
  const l = (
    await c.query<{ situacao: string; valor_centavos: string; quitado: string }>(
      `select l.situacao, l.valor_centavos,
              coalesce((select sum(b.valor_pago_centavos - b.juros_centavos - b.multa_centavos + b.desconto_centavos)
                          from baixas_financeiras b
                         where b.empresa_id = l.empresa_id and b.lancamento_id = l.id and b.estornada_em is null), 0)
                as quitado
         from lancamentos_financeiros l where l.empresa_id = empresa_ativa() and l.id = $1 for update`,
      [lancamento.id],
    )
  ).rows[0];
  if (!l) throw new RecusaDoFinanceiro("Lançamento não encontrado.");
  if (lancamento.tipo !== "receita") throw new RecusaDoFinanceiro("Só dá para cobrar uma conta a receber.");
  if (l.situacao !== "em_aberto") throw new RecusaDoFinanceiro("Só dá para cobrar um lançamento em aberto.");
  if (lancamento.moeda !== "BRL") throw new RecusaDoFinanceiro("O Asaas só cobra em real.");
  const andamento = await c.query(
    "select 1 from cobrancas where empresa_id = empresa_ativa() and lancamento_id = $1 and situacao = any($2)",
    [lancamento.id, COBRANCA_EM_ANDAMENTO],
  );
  if (andamento.rowCount)
    throw new RecusaDoFinanceiro(
      "Este lançamento já tem uma cobrança. Gere a segunda via ou cancele a atual.",
    );
  const falta = Number(l.valor_centavos) - Number(l.quitado);
  if (falta < 1) throw new RecusaDoFinanceiro("Não falta nada para pagar neste lançamento.");
  if (!lancamento.contatoId)
    throw new RecusaDoFinanceiro("Ligue o lançamento ao contato que vai pagar para gerar a cobrança.");
  const ct = (
    await c.query<{ nome: string; documento: string | null; email: string | null; celular: string | null }>(
      `select ct.nome, ct.documento,
              (select i.valor from identificadores_de_contato i where i.empresa_id = ct.empresa_id
                  and i.contato_id = ct.id and i.tipo = 'email' order by i.principal desc, i.ordem limit 1) as email,
              (select i.valor from identificadores_de_contato i where i.empresa_id = ct.empresa_id
                  and i.contato_id = ct.id and i.tipo = 'telefone' and i.valor like '+55%'
                order by i.whatsapp desc, i.principal desc, i.ordem limit 1) as celular
         from contatos ct where ct.empresa_id = empresa_ativa() and ct.id = $1`,
      [lancamento.contatoId],
    )
  ).rows[0];
  if (!ct) throw new RecusaDoFinanceiro("O contato do lançamento não existe mais.");
  if (!ct.documento)
    throw new RecusaDoFinanceiro(`Cadastre o CPF ou CNPJ de ${ct.nome} para gerar a cobrança.`);
  const vencimento = pedido.vencimento ?? (lancamento.vencimento < hoje ? hoje : lancamento.vencimento);
  if (vencimento < hoje) throw new RecusaDoFinanceiro("O vencimento da cobrança não pode ser antes de hoje.");

  const { conta, conector } = await conectorDaEmpresa(c, s, empresaId);
  let clienteNoGateway = (
    await c.query<{ cliente_no_gateway: string }>(
      "select cliente_no_gateway from clientes_no_gateway where conta_de_pagamentos_id = $1 and contato_id = $2",
      [conta.id, lancamento.contatoId],
    )
  ).rows[0]?.cliente_no_gateway;
  if (!clienteNoGateway) {
    const criado = await doGateway(() =>
      conector.criarCliente({
        nome: ct.nome,
        documento: ct.documento as string,
        email: ct.email,
        // O Asaas quer o celular sem o +55.
        celular: ct.celular ? ct.celular.slice(3) : null,
        referencia: lancamento.contatoId as string,
        notificacoes: conta.notificacoesDoGateway,
      }),
    );
    clienteNoGateway = criado.id;
    await c.query(
      `insert into clientes_no_gateway (empresa_id, conta_de_pagamentos_id, contato_id, cliente_no_gateway)
       values (empresa_ativa(), $1, $2, $3)`,
      [conta.id, lancamento.contatoId, clienteNoGateway],
    );
  }
  const gerada = await doGateway(() =>
    conector.criarCobranca({
      clienteNoGateway: clienteNoGateway as string,
      forma: pedido.forma,
      valorCentavos: falta,
      vencimento,
      descricao: lancamento.descricao,
      referencia: lancamento.id,
      jurosAoMes: conta.jurosAoMes || null,
      multa: conta.multa || null,
      descontoCentavos: conta.desconto ? Math.floor((falta * conta.desconto) / 100) || null : null,
    }),
  );
  try {
    await c.query("savepoint gerar_cobranca");
    const r = await c.query<LinhaDaCobranca>(
      `insert into cobrancas (empresa_id, conta_de_pagamentos_id, lancamento_id, contato_id, cobranca_no_gateway, forma,
         valor_centavos, moeda, vencimento, link, boleto, substitui_id, criada_por_pessoa_id, criada_por_agente_id)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6, 'BRL', $7, $8, $9, $10, $11, $12)
       returning ${COLUNAS}`,
      [
        conta.id,
        lancamento.id,
        lancamento.contatoId,
        gerada.id,
        pedido.forma,
        falta,
        gerada.vencimento || vencimento,
        gerada.link?.startsWith("https://") ? gerada.link.slice(0, 500) : null,
        gerada.boleto?.startsWith("https://") ? gerada.boleto.slice(0, 500) : null,
        substituiId,
        autor.pessoaId,
        autor.agenteId,
      ],
    );
    await c.query("release savepoint gerar_cobranca");
    return paraCobranca(r.rows[0] as LinhaDaCobranca);
  } catch (erro) {
    await c.query("rollback to savepoint gerar_cobranca");
    await conector.cancelarCobranca(gerada.id).catch(() => undefined);
    throw erro;
  }
}

/** Cancela no gateway e aqui. Só a que ainda não foi paga nem confirmada. */
export async function cancelarCobranca(
  c: pg.PoolClient,
  s: ServicosDeCobranca,
  empresaId: string,
  cobrancaId: string,
): Promise<void> {
  const r = await c.query<{ situacao: SituacaoDeCobranca; cobranca_no_gateway: string }>(
    "select situacao, cobranca_no_gateway from cobrancas where empresa_id = empresa_ativa() and id = $1 for update",
    [cobrancaId],
  );
  const cb = r.rows[0];
  if (!cb) throw new RecusaDoFinanceiro("Cobrança não encontrada.");
  if (cb.situacao === "cancelada") return;
  if (!["gerada", "vista", "vencida"].includes(cb.situacao))
    throw new RecusaDoFinanceiro(
      "Esta cobrança já foi paga ou está em análise no Asaas: não dá para cancelar.",
    );
  const { conector } = await conectorDaEmpresa(c, s, empresaId);
  await doGateway(() => conector.cancelarCobranca(cb.cobranca_no_gateway));
  await c.query(
    `update cobrancas set situacao = 'cancelada', cancelada_em = now(), atualizada_em = now()
      where empresa_id = empresa_ativa() and id = $1`,
    [cobrancaId],
  );
}

/**
 * Atualiza a situação da cobrança pelo aviso do gateway. Devolve verdadeiro se a cobrança é do Mago OS. Nunca volta
 * uma paga para trás (o aviso atrasado de "vencida" não desfaz o pagamento).
 */
export async function atualizarCobrancaPeloAviso(
  c: pg.PoolClient,
  contaDePagamentosId: string,
  aviso: AvisoDePagamento,
): Promise<boolean> {
  const g = aviso.cobranca;
  if (!g) return false;
  const r = await c.query<{ id: string; situacao: SituacaoDeCobranca }>(
    `select id, situacao from cobrancas
      where empresa_id = empresa_ativa() and conta_de_pagamentos_id = $1 and cobranca_no_gateway = $2 for update`,
    [contaDePagamentosId, g.id],
  );
  const cb = r.rows[0];
  if (!cb) return false;
  const mudar = (sql: string, params: unknown[] = []) =>
    c.query(`update cobrancas set ${sql}, atualizada_em = now() where id = $1`, [cb.id, ...params]);
  const antesDePagar = ["gerada", "vista", "vencida", "em_analise"].includes(cb.situacao);
  switch (aviso.tipo) {
    case "vista":
      await mudar(
        "vista_em = coalesce(vista_em, now()), situacao = case when situacao = 'gerada' then 'vista' else situacao end",
      );
      break;
    case "vencida":
      if (cb.situacao === "gerada" || cb.situacao === "vista") await mudar("situacao = 'vencida'");
      break;
    case "confirmada":
      if (antesDePagar) await mudar("situacao = 'confirmada', paga_em = $2", [g.pagoEm]);
      break;
    case "paga":
      if (cb.situacao !== "estornada" && cb.situacao !== "cancelada")
        await mudar("situacao = 'paga', paga_em = coalesce($2, paga_em)", [g.pagoEm]);
      break;
    case "cancelada":
      if (antesDePagar) await mudar("situacao = 'cancelada', cancelada_em = coalesce(cancelada_em, now())");
      break;
    case "estornada":
      if (cb.situacao !== "cancelada") await mudar("situacao = 'estornada'");
      break;
    default:
      if (g.situacao === "em_analise" && antesDePagar) await mudar("situacao = 'em_analise'");
  }
  return true;
}
