/**
 * Cobranças (M10-05, decisão 0088): gerar no gateway a partir de um lançamento a receber, a segunda via, cancelar e a
 * situação pelos avisos do gateway. As regras estão no contrato (contratos/src/financeiro/cobrancas.ts).
 */
import {
  type AvisoDePagamento,
  type ClienteNoGateway,
  COBRANCA_EM_ANDAMENTO,
  type Cobranca,
  type CobrancaNoGateway,
  dinheiroParaMostrar,
  type FormaDePagamento,
  type Lancamento,
  type LinkDePagamento,
  type Moeda,
  type PedidoDeLinkDePagamento,
  type SituacaoDeCobranca,
} from "@mago-os/contratos";
import type pg from "pg";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import { ErroDoGateway } from "./asaas.ts";
import { agendarEnvioDaCobranca } from "./emails.ts";
import { abrirChave, buscarContaDePagamentos, type FabricaDeConectores } from "./pagamentos.ts";
import { RecusaDoFinanceiro } from "./servico.ts";

/** O que gerar e cancelar cobranças precisa: o cofre (a chave) e os conectores. */
export interface ServicosDeCobranca {
  cofre: Cofre;
  conectores: FabricaDeConectores;
}

export interface AutorDaCobranca {
  /** Nula: o sistema (a cobrança gerada pelo aceite da proposta, M10-06). */
  pessoaId: string | null;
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
  link_de_pagamento_id: string | null;
  enviada_em: Date | null;
  criada_em: Date;
}

const COLUNAS = `id, lancamento_id, contato_id, forma, valor_centavos, moeda, vencimento::text, situacao, link, boleto,
  substitui_id, criada_por_pessoa_id, criada_por_agente_id, vista_em, paga_em::text, cancelada_em, link_de_pagamento_id,
  enviada_em, criada_em`;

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
  linkDePagamentoId: l.link_de_pagamento_id,
  enviadaEm: l.enviada_em?.toISOString() ?? null,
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

/** A empresa tem a conta do Asaas ligada (M10-06 e M10-07). */
export async function asaasLigado(c: pg.PoolClient): Promise<boolean> {
  const r = await c.query(
    "select 1 from contas_de_pagamentos where empresa_id = empresa_ativa() and gateway = 'asaas' and situacao <> 'desligada'",
  );
  return (r.rowCount ?? 0) > 0;
}

// ---------- Enviar ao contato (M10-05, segunda parte) ----------

/**
 * Marca a cobrança como mandada ao contato: a mensagem precisa ter saído da conversa do mesmo contato, por uma pessoa,
 * com o link da cobrança no texto (a mensagem em si saiu pela rota das conversas, com as regras delas).
 */
export async function registrarEnvio(
  c: pg.PoolClient,
  pessoaId: string,
  cobrancaId: string,
  conversaId: string,
  mensagemId: string,
): Promise<Cobranca> {
  const r = await c.query<{ link: string | null; contato_id: string | null; situacao: SituacaoDeCobranca }>(
    "select link, contato_id, situacao from cobrancas where empresa_id = empresa_ativa() and id = $1 for update",
    [cobrancaId],
  );
  const cb = r.rows[0];
  if (!cb) throw new RecusaDoFinanceiro("Cobrança não encontrada.");
  if (!cb.link || !cb.contato_id) throw new RecusaDoFinanceiro("Esta cobrança não tem link para mandar.");
  const m = await c.query(
    `select 1 from mensagens_com_contatos m
       join conversas_com_contatos cv on cv.empresa_id = m.empresa_id and cv.id = m.conversa_id
      where m.empresa_id = empresa_ativa() and m.id = $1 and m.conversa_id = $2 and cv.contato_id = $3
        and m.direcao = 'saiu' and strpos(coalesce(m.texto, ''), $4) > 0`,
    [mensagemId, conversaId, cb.contato_id, cb.link],
  );
  if (!m.rowCount) throw new RecusaDoFinanceiro("A mensagem com o link não saiu na conversa deste contato.");
  await c.query(
    "update cobrancas set enviada_em = now(), enviada_por = $2, atualizada_em = now() where id = $1",
    [cobrancaId, pessoaId],
  );
  return (await buscarCobranca(c, cobrancaId)) as Cobranca;
}

/**
 * Manda a cobrança ao contato por e-mail (M10-05, ajuste de 12/12/2026): o texto de quem manda, com o link, e o assunto
 * fixo, pela fila dos e-mails ao cliente (sai em até um minuto e fica na ficha da conta). Só a cobrança em andamento,
 * com o link no texto e o contato com e-mail. Marca a cobrança como mandada, como o envio pela conversa.
 */
export async function enviarCobrancaPorEmail(
  c: pg.PoolClient,
  pessoaId: string,
  cobrancaId: string,
  texto: string,
): Promise<{ cobranca: Cobranca; emailId: string }> {
  const r = await c.query<{
    link: string | null;
    contato_id: string | null;
    lancamento_id: string;
    situacao: SituacaoDeCobranca;
    valor: string;
    moeda: Moeda;
    vencimento: string;
  }>(
    `select link, contato_id, lancamento_id, situacao, valor_centavos as valor, moeda,
            to_char(vencimento, 'DD/MM/YYYY') as vencimento
       from cobrancas where empresa_id = empresa_ativa() and id = $1 for update`,
    [cobrancaId],
  );
  const cb = r.rows[0];
  if (!cb) throw new RecusaDoFinanceiro("Cobrança não encontrada.");
  if (!COBRANCA_EM_ANDAMENTO.includes(cb.situacao))
    throw new RecusaDoFinanceiro("Esta cobrança não está mais em andamento.");
  if (!cb.link || !cb.contato_id) throw new RecusaDoFinanceiro("Esta cobrança não tem link para mandar.");
  if (!texto.includes(cb.link)) throw new RecusaDoFinanceiro("Deixe o link de pagamento no texto.");
  const emailId = await agendarEnvioDaCobranca(c, {
    contatoId: cb.contato_id,
    lancamentoId: cb.lancamento_id,
    assunto: `Cobrança de ${dinheiroParaMostrar(Number(cb.valor), cb.moeda)}, vence em ${cb.vencimento}`,
    texto: texto.trim(),
  });
  if (!emailId)
    throw new RecusaDoFinanceiro(
      "O contato não tem e-mail. Ponha o e-mail na ficha do contato ou mande pela conversa.",
    );
  await c.query(
    "update cobrancas set enviada_em = now(), enviada_por = $2, atualizada_em = now() where id = $1",
    [cobrancaId, pessoaId],
  );
  return { cobranca: (await buscarCobranca(c, cobrancaId)) as Cobranca, emailId };
}

// ---------- Link de pagamento avulso (M10-05, segunda parte) ----------

interface LinhaDoLink {
  id: string;
  nome: string;
  descricao: string | null;
  valor_centavos: string;
  forma: FormaDePagamento;
  item_do_catalogo_id: string | null;
  categoria_id: string | null;
  responsavel_id: string;
  url: string;
  situacao: "ativo" | "desativado";
  pagamentos: number;
  criado_em: Date;
}

const paraLink = (l: LinhaDoLink): LinkDePagamento => ({
  id: l.id,
  nome: l.nome,
  descricao: l.descricao,
  valorCentavos: Number(l.valor_centavos),
  forma: l.forma,
  itemDoCatalogoId: l.item_do_catalogo_id,
  categoriaId: l.categoria_id,
  responsavelId: l.responsavel_id,
  url: l.url,
  situacao: l.situacao,
  pagamentos: Number(l.pagamentos),
  criadoEm: l.criado_em.toISOString(),
});

const SELECT_DO_LINK = `select k.id, k.nome, k.descricao, k.valor_centavos, k.forma, k.item_do_catalogo_id, k.categoria_id,
    k.responsavel_id, k.url, k.situacao, k.criado_em,
    (select count(*)::int from cobrancas cb where cb.empresa_id = k.empresa_id and cb.link_de_pagamento_id = k.id)
      as pagamentos
  from links_de_pagamento k where k.empresa_id = empresa_ativa()`;

export async function listarLinksDePagamento(c: pg.PoolClient): Promise<LinkDePagamento[]> {
  const r = await c.query<LinhaDoLink>(`${SELECT_DO_LINK} order by k.situacao, k.criado_em desc limit 200`);
  return r.rows.map(paraLink);
}

async function buscarLink(c: pg.PoolClient, id: string): Promise<LinkDePagamento | null> {
  const r = await c.query<LinhaDoLink>(`${SELECT_DO_LINK} and k.id = $1`, [id]);
  return r.rows[0] ? paraLink(r.rows[0]) : null;
}

/** Cria o link no gateway: o valor fixo ou o preço do item do catálogo (em real). */
export async function criarLinkDePagamento(
  c: pg.PoolClient,
  s: ServicosDeCobranca,
  empresaId: string,
  pessoaId: string,
  p: PedidoDeLinkDePagamento,
): Promise<LinkDePagamento> {
  if ((p.valorCentavos === undefined) === (p.itemDoCatalogoId === undefined))
    throw new RecusaDoFinanceiro("Diga o valor ou escolha um item do catálogo.");
  let valor = p.valorCentavos ?? 0;
  if (p.itemDoCatalogoId) {
    const item = (
      await c.query<{ preco_centavos: string; moeda: string }>(
        "select preco_centavos, moeda from itens_do_catalogo where empresa_id = empresa_ativa() and id = $1 and situacao = 'ativo'",
        [p.itemDoCatalogoId],
      )
    ).rows[0];
    if (!item) throw new RecusaDoFinanceiro("Item do catálogo não encontrado.");
    if (item.moeda !== "BRL")
      throw new RecusaDoFinanceiro("O Asaas só cobra em real, e este item tem outro preço.");
    valor = Number(item.preco_centavos);
    if (valor < 500) throw new RecusaDoFinanceiro("O Asaas só aceita link de R$ 5,00 para cima.");
  }
  if (p.categoriaId) {
    const cat = await c.query(
      "select 1 from categorias_financeiras where empresa_id = empresa_ativa() and id = $1 and tipo = 'receita'",
      [p.categoriaId],
    );
    if (!cat.rowCount) throw new RecusaDoFinanceiro("Escolha uma categoria de receita.");
  }
  const responsavel = p.responsavelId ?? pessoaId;
  const ativo = await c.query(
    "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
    [responsavel],
  );
  if (!ativo.rowCount) throw new RecusaDoFinanceiro("O responsável precisa ser uma pessoa ativa da empresa.");
  const { conta, conector } = await conectorDaEmpresa(c, s, empresaId);
  const id = (await c.query<{ id: string }>("select uuidv7() as id")).rows[0]?.id as string;
  const criado = await doGateway(() =>
    conector.criarLinkDePagamento({
      nome: p.nome,
      descricao: p.descricao ?? null,
      forma: p.forma,
      valorCentavos: valor,
      referencia: id,
    }),
  );
  try {
    await c.query("savepoint criar_link");
    await c.query(
      `insert into links_de_pagamento (id, empresa_id, conta_de_pagamentos_id, link_no_gateway, url, nome, descricao,
         valor_centavos, forma, item_do_catalogo_id, categoria_id, responsavel_id, criado_por)
       values ($1, empresa_ativa(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        id,
        conta.id,
        criado.id,
        criado.url.slice(0, 500),
        p.nome.trim(),
        p.descricao?.trim() || null,
        valor,
        p.forma,
        p.itemDoCatalogoId ?? null,
        p.categoriaId ?? null,
        responsavel,
        pessoaId,
      ],
    );
    await c.query("release savepoint criar_link");
  } catch (erro) {
    await c.query("rollback to savepoint criar_link");
    await conector.removerLinkDePagamento(criado.id).catch(() => undefined);
    throw erro;
  }
  return (await buscarLink(c, id)) as LinkDePagamento;
}

/** Tira o link do gateway e o marca desativado (os pagamentos que já vieram ficam). */
export async function desativarLinkDePagamento(
  c: pg.PoolClient,
  s: ServicosDeCobranca,
  empresaId: string,
  id: string,
): Promise<LinkDePagamento | null> {
  const r = await c.query<{ link_no_gateway: string; situacao: string }>(
    "select link_no_gateway, situacao from links_de_pagamento where empresa_id = empresa_ativa() and id = $1 for update",
    [id],
  );
  const k = r.rows[0];
  if (!k) return null;
  if (k.situacao === "ativo") {
    const { conector } = await conectorDaEmpresa(c, s, empresaId);
    await doGateway(() => conector.removerLinkDePagamento(k.link_no_gateway));
    await c.query(
      "update links_de_pagamento set situacao = 'desativado', desativado_em = now() where id = $1",
      [id],
    );
  }
  return buscarLink(c, id);
}

/**
 * O pagamento que chegou por um link avulso (confirmado ou pago) vira um lançamento a receber em aberto, com a cobrança
 * dele: a baixa automática faz o resto. Ligado ao contato quando o CPF ou o e-mail de quem pagou já está cadastrado.
 * Devolve nulo se o pagamento não veio de um link do Mago OS ou se a cobrança já existe.
 */
export async function lancamentoDoLink(
  c: pg.PoolClient,
  contaDePagamentosId: string,
  carteiraId: string,
  g: CobrancaNoGateway,
  hoje: string,
  consultarCliente: ((id: string) => Promise<ClienteNoGateway | null>) | null,
): Promise<string | null> {
  if (!g.linkDePagamento) return null;
  const ja = await c.query(
    "select 1 from cobrancas where conta_de_pagamentos_id = $1 and cobranca_no_gateway = $2",
    [contaDePagamentosId, g.id],
  );
  if (ja.rowCount) return null;
  const k = (
    await c.query<{
      id: string;
      nome: string;
      forma: FormaDePagamento;
      categoria_id: string | null;
      responsavel_id: string;
    }>(
      `select id, nome, forma, categoria_id, responsavel_id from links_de_pagamento
        where empresa_id = empresa_ativa() and conta_de_pagamentos_id = $1 and link_no_gateway = $2`,
      [contaDePagamentosId, g.linkDePagamento],
    )
  ).rows[0];
  if (!k) return null;
  let contatoId: string | null = null;
  if (g.cliente) {
    const conhecido = await c.query<{ contato_id: string }>(
      "select contato_id from clientes_no_gateway where conta_de_pagamentos_id = $1 and cliente_no_gateway = $2",
      [contaDePagamentosId, g.cliente],
    );
    contatoId = conhecido.rows[0]?.contato_id ?? null;
    if (!contatoId && consultarCliente) {
      const cli = await consultarCliente(g.cliente).catch(() => null);
      if (cli?.documento || cli?.email) {
        const achado = await c.query<{ id: string }>(
          `select ct.id from contatos ct
            where ct.empresa_id = empresa_ativa() and ct.situacao = 'ativo'
              and (ct.documento = $1 or exists (select 1 from identificadores_de_contato i
                     where i.empresa_id = ct.empresa_id and i.contato_id = ct.id and i.tipo = 'email' and lower(i.valor) = $2))
            order by (ct.documento = $1) desc nulls last, ct.criado_em limit 1`,
          [cli.documento, cli.email],
        );
        contatoId = achado.rows[0]?.id ?? null;
        if (contatoId)
          await c.query(
            `insert into clientes_no_gateway (empresa_id, conta_de_pagamentos_id, contato_id, cliente_no_gateway)
             values (empresa_ativa(), $1, $2, $3) on conflict do nothing`,
            [contaDePagamentosId, contatoId, g.cliente],
          );
      }
    }
  }
  const dia = g.pagoEm && g.pagoEm <= hoje ? g.pagoEm : hoje;
  const l = await c.query<{ id: string }>(
    `insert into lancamentos_financeiros (empresa_id, tipo, descricao, valor_centavos, moeda, vencimento, competencia,
       categoria_id, conta_id, contato_id, responsavel_id)
     values (empresa_ativa(), 'receita', $1, $2, 'BRL', $3, date_trunc('month', $3::date)::date, $4, $5, $6, $7)
     returning id`,
    [k.nome.slice(0, 300), g.valorCentavos, dia, k.categoria_id, carteiraId, contatoId, k.responsavel_id],
  );
  const lancamentoId = (l.rows[0] as { id: string }).id;
  await c.query(
    `insert into cobrancas (empresa_id, conta_de_pagamentos_id, lancamento_id, contato_id, cobranca_no_gateway, forma,
       valor_centavos, moeda, vencimento, link, boleto, link_de_pagamento_id)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, 'BRL', $7, $8, $9, $10)`,
    [
      contaDePagamentosId,
      lancamentoId,
      contatoId,
      g.id,
      g.forma === "outra" ? k.forma : g.forma,
      g.valorCentavos,
      g.vencimento || dia,
      g.link?.startsWith("https://") ? g.link.slice(0, 500) : null,
      g.boleto?.startsWith("https://") ? g.boleto.slice(0, 500) : null,
      k.id,
    ],
  );
  return lancamentoId;
}

/** Consulta o cliente no gateway da empresa (abre a chave só quando precisa). */
export function consultaDeClientes(
  c: pg.PoolClient,
  s: ServicosDeCobranca,
  empresaId: string,
): (id: string) => Promise<ClienteNoGateway | null> {
  return async (id) => {
    const { conector } = await conectorDaEmpresa(c, s, empresaId);
    return conector.consultarCliente(id);
  };
}
