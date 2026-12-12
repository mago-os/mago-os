/**
 * Propostas com aceite simples (M9-08, decisão 0076). A proposta nasce do negócio; cada versão é uma linha (mudar a
 * enviada cria a seguinte e a anterior fica substituída). No envio, o PDF com a marca vai para o depósito com a
 * impressão digital; o link público é derivado da proposta com o segredo do servidor (o banco guarda só o resumo). O
 * aceite pede o nome e o código mandado pela conversa, guarda as provas (cada código é uma confirmação de identidade)
 * e o comprovante, marca o negócio como ganho e, se o funil tem espaço para projetos, cria o projeto.
 */
import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import {
  CODIGOS_A_CADA_15_MINUTOS,
  type CondicoesDePagamento,
  DIAS_DE_VALIDADE_DA_PROPOSTA,
  type FormaDePagamento,
  MINUTOS_DO_CODIGO,
  type PedidoDeEnviarProposta,
  type PedidoDeMudarProposta,
  type PedidoDeProposta,
  type Proposta,
  type PropostaPublica,
  type SituacaoDaProposta,
  TENTATIVAS_DO_CODIGO,
  textoDoPagamento,
} from "@mago-os/contratos";
import type pg from "pg";
import { avisarPessoas } from "../agenda/servico.ts";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { criarMensagemQueSai } from "../conversas/envio.ts";
import { buscarConversa, type QuemOlhaConversas, RecusaDasConversas } from "../conversas/servico.ts";
import { cobrarOAceite } from "../financeiro/aceite.ts";
import type { ServicosDeCobranca } from "../financeiro/cobrancas.ts";
import { esperaDoSilencio } from "../financeiro/regras-da-cobranca.ts";
import { criarProjeto } from "../projetos/servico.ts";
import { fusoDaEmpresa } from "../tarefas/planejamento.ts";
import { pdfDaProposta, pdfDoComprovante } from "./pdf-da-proposta.ts";
import {
  type AutorDoNegocio,
  buscarNegocio,
  etapaDeFechamento,
  moverNegocio,
  type QuemOlhaNegocios,
  RecusaDeVendas,
} from "./servico.ts";

const TODOS: QuemOlhaNegocios[] = [{ pessoaId: "", alcance: "tudo", areas: [] }];
/** Minutos que o aceite fica travado depois de 5 códigos errados. */
const MINUTOS_TRAVADO = 30;

export interface OpcoesDasPropostas {
  poolApp: pg.Pool;
  arquivos: ServicosDosAnexos | null;
  /** O segredo do servidor: o link público é derivado dele (o banco guarda só o resumo). */
  segredo: string;
  urlPublica: string;
  /** Leva a mensagem que sai (o link, o código) à fila de envio. */
  enviar(empresaId: string, mensagemId: string, segundos?: number): Promise<void>;
  /** O cofre e os conectores do gateway: o aceite gera a cobrança (M10-06). Sem eles, só a conta a receber. */
  pagamentos?: ServicosDeCobranca | null;
}

// ---------------------------------------------------------------------------------------------------------------
// O link

/** O código do link de uma versão (32 bytes do HMAC, em base64url). */
export const codigoDoLink = (segredo: string, propostaId: string) =>
  createHmac("sha256", segredo).update(`proposta:${propostaId}`).digest("base64url");
export const resumoDoLink = (codigo: string) => createHash("sha256").update(codigo).digest("hex");
const resumoDoCodigo = (propostaId: string, codigo: string) =>
  createHash("sha256").update(`${propostaId}:${codigo}`).digest("hex");
const sha256 = (dados: Buffer) => createHash("sha256").update(dados).digest("hex");

// ---------------------------------------------------------------------------------------------------------------
// Ler

interface LinhaDaProposta {
  id: string;
  negocio_id: string;
  contato_id: string;
  contato_nome: string;
  numero: number;
  versao: number;
  titulo: string;
  situacao: SituacaoDaProposta;
  valor_centavos: string;
  moeda: Proposta["moeda"];
  condicoes: string;
  parcelas: number;
  forma_de_pagamento: FormaDePagamento;
  dias_para_pagar: number;
  lancamento_id: string | null;
  valida_ate: string;
  token_hash: string | null;
  conversa_id: string | null;
  pdf_caminho: string | null;
  pdf_sha256: string | null;
  enviada_em: Date | null;
  enviada_por: string | null;
  vista_em: Date | null;
  recusada_em: Date | null;
  motivo_da_recusa: string | null;
  aceite_travado_ate: Date | null;
  projeto_id: string | null;
  criada_por: string | null;
  criada_em: Date;
  aceite_nome: string | null;
  aceite_em: Date | null;
  aceite_ip: string | null;
  aceite_aparelho: string | null;
  aceite_pdf: string | null;
  aceite_meio: "whatsapp" | "chat_do_site" | null;
  aceite_destino: string | null;
  comprovante_caminho: string | null;
}

const COLUNAS = `p.id, p.negocio_id, n.contato_id, k.nome as contato_nome, p.numero, p.versao, p.titulo, p.situacao,
  p.valor_centavos, p.moeda, p.condicoes, p.parcelas, p.forma_de_pagamento, p.dias_para_pagar, p.lancamento_id,
  to_char(p.valida_ate, 'YYYY-MM-DD') as valida_ate, p.token_hash,
  p.conversa_id, p.pdf_caminho, p.pdf_sha256, p.enviada_em, p.enviada_por, p.vista_em, p.recusada_em,
  p.motivo_da_recusa, p.aceite_travado_ate, p.projeto_id, p.criada_por, p.criada_em,
  a.nome as aceite_nome, a.aceito_em as aceite_em, a.ip as aceite_ip, a.aparelho as aceite_aparelho,
  a.pdf_sha256 as aceite_pdf, ci.meio as aceite_meio, ci.destino as aceite_destino, a.comprovante_caminho`;

const DE = `propostas p
  join negocios n on n.id = p.negocio_id and n.empresa_id = p.empresa_id
  join contatos k on k.id = n.contato_id and k.empresa_id = n.empresa_id
  left join aceites_de_proposta a on a.proposta_id = p.id and a.empresa_id = p.empresa_id
  left join confirmacoes_de_identidade ci on ci.id = a.confirmacao_id and ci.empresa_id = a.empresa_id`;

/**
 * As enviadas que passaram da validade (no fuso da empresa), ou cujo negócio já foi fechado (ganho por outra proposta,
 * ou perdido), viram vencidas e perdem o link.
 */
export async function vencerAsAntigas(c: pg.PoolClient): Promise<void> {
  await c.query(
    `update propostas p set situacao = 'vencida', token_hash = null, atualizada_em = now()
      where p.empresa_id = empresa_ativa() and p.situacao in ('enviada', 'vista')
        and (p.valida_ate < (now() at time zone (select fuso_horario from empresas where id = empresa_ativa()))::date
             or exists (select 1 from negocios n where n.id = p.negocio_id and n.empresa_id = p.empresa_id
                          and n.situacao <> 'aberto'))`,
  );
}

async function itensDa(c: pg.PoolClient, propostaId: string): Promise<Proposta["itens"]> {
  const r = await c.query<{
    item_id: string;
    nome: string;
    descricao: string | null;
    quantidade: string;
    preco_centavos: string;
    desconto: string;
  }>(
    `select item_id, nome, descricao, quantidade, preco_centavos, desconto_porcento as desconto from itens_da_proposta
      where proposta_id = $1 and empresa_id = empresa_ativa() order by ordem`,
    [propostaId],
  );
  return r.rows.map((l) => ({
    itemId: l.item_id,
    nome: l.nome,
    descricao: l.descricao,
    quantidade: Number(l.quantidade),
    precoCentavos: Number(l.preco_centavos),
    descontoPorcento: Number(l.desconto),
  }));
}

const pagamentoDa = (l: LinhaDaProposta): CondicoesDePagamento => ({
  parcelas: l.parcelas,
  forma: l.forma_de_pagamento,
  diasParaPagar: l.dias_para_pagar,
});

const temLink = (s: SituacaoDaProposta) =>
  s === "enviada" || s === "vista" || s === "aceita" || s === "recusada";

async function paraProposta(
  c: pg.PoolClient,
  o: { segredo: string; urlPublica: string } | null,
  l: LinhaDaProposta,
) {
  const proposta: Proposta = {
    id: l.id,
    negocioId: l.negocio_id,
    contato: { id: l.contato_id, nome: l.contato_nome },
    numero: l.numero,
    versao: l.versao,
    titulo: l.titulo,
    situacao: l.situacao,
    itens: await itensDa(c, l.id),
    valorCentavos: Number(l.valor_centavos),
    moeda: l.moeda,
    condicoes: l.condicoes,
    pagamento: pagamentoDa(l),
    validaAte: l.valida_ate,
    link:
      o && l.token_hash && temLink(l.situacao) ? `${o.urlPublica}/p/${codigoDoLink(o.segredo, l.id)}` : null,
    enviadaEm: l.enviada_em?.toISOString() ?? null,
    vistaEm: l.vista_em?.toISOString() ?? null,
    recusadaEm: l.recusada_em?.toISOString() ?? null,
    motivoDaRecusa: l.motivo_da_recusa,
    aceite:
      l.aceite_nome && l.aceite_em && l.aceite_pdf && l.aceite_meio && l.aceite_destino
        ? {
            nome: l.aceite_nome,
            meio: l.aceite_meio,
            destino: l.aceite_destino,
            em: l.aceite_em.toISOString(),
            ip: l.aceite_ip,
            aparelho: l.aceite_aparelho,
            pdfSha256: l.aceite_pdf,
          }
        : null,
    projetoId: l.projeto_id,
    lancamentoId: l.lancamento_id,
    pdfSha256: l.pdf_sha256,
    criadaEm: l.criada_em.toISOString(),
  };
  return proposta;
}

async function linhaDa(c: pg.PoolClient, id: string, travar = false): Promise<LinhaDaProposta | null> {
  const r = await c.query<LinhaDaProposta>(
    `select ${COLUNAS} from ${DE} where p.id = $1 and p.empresa_id = empresa_ativa() ${travar ? "for update of p" : ""}`,
    [id],
  );
  return r.rows[0] ?? null;
}

/** As propostas do negócio (todas as versões, a mais nova primeiro), se quem olha alcança o negócio. */
export async function listarPropostas(
  c: pg.PoolClient,
  o: { segredo: string; urlPublica: string } | null,
  olham: QuemOlhaNegocios[],
  negocioId: string,
): Promise<Proposta[] | null> {
  if (!(await buscarNegocio(c, olham, negocioId))) return null;
  await vencerAsAntigas(c);
  const r = await c.query<LinhaDaProposta>(
    `select ${COLUNAS} from ${DE} where p.negocio_id = $1 and p.empresa_id = empresa_ativa()
      order by p.numero desc, p.versao desc`,
    [negocioId],
  );
  const lista: Proposta[] = [];
  for (const l of r.rows) lista.push(await paraProposta(c, o, l));
  return lista;
}

/** Uma proposta, se quem olha alcança o negócio dela. */
export async function buscarProposta(
  c: pg.PoolClient,
  o: { segredo: string; urlPublica: string } | null,
  olham: QuemOlhaNegocios[],
  id: string,
): Promise<Proposta | null> {
  await vencerAsAntigas(c);
  const l = await linhaDa(c, id);
  if (!l || !(await buscarNegocio(c, olham, l.negocio_id))) return null;
  return paraProposta(c, o, l);
}

// ---------------------------------------------------------------------------------------------------------------
// Criar e mudar

type PedidoDeItens = { itemId: string; quantidade: number; descontoPorcento?: number }[];

/** Os itens com o nome, a descrição e o preço de agora no catálogo (ativos, na moeda do negócio). */
async function itensDoCatalogo(
  c: pg.PoolClient,
  itens: PedidoDeItens,
  moeda: string,
): Promise<Proposta["itens"]> {
  if (itens.length === 0) throw new RecusaDeVendas("Ponha os itens do catálogo no negócio ou na proposta.");
  const r = await c.query<{
    id: string;
    nome: string;
    descricao: string | null;
    preco_centavos: string;
    moeda: string;
    situacao: string;
  }>(
    `select id, nome, descricao, preco_centavos, moeda, situacao from itens_do_catalogo
      where empresa_id = empresa_ativa() and id = any($1::uuid[])`,
    [itens.map((i) => i.itemId)],
  );
  const porId = new Map(r.rows.map((l) => [l.id, l]));
  return itens.map((i) => {
    const l = porId.get(i.itemId);
    if (!l) throw new RecusaDeVendas("Algum item não existe no catálogo.");
    if (l.situacao !== "ativo") throw new RecusaDeVendas(`O item ${l.nome} está arquivado no catálogo.`);
    if (l.moeda !== moeda)
      throw new RecusaDeVendas(`O item ${l.nome} tem outra moeda: use a mesma do negócio.`);
    return {
      itemId: l.id,
      nome: l.nome,
      descricao: l.descricao?.slice(0, 2000) ?? null,
      quantidade: i.quantidade,
      precoCentavos: Number(l.preco_centavos),
      descontoPorcento: i.descontoPorcento ?? 0,
    };
  });
}

const somaDos = (itens: Proposta["itens"]) =>
  Math.round(itens.reduce((s, i) => s + i.precoCentavos * i.quantidade * (1 - i.descontoPorcento / 100), 0));

/** O total cabe no limite do banco (R$ 1 bilhão). */
function conferirTotal(itens: Proposta["itens"]) {
  if (somaDos(itens) > 100_000_000_000)
    throw new RecusaDeVendas("O total passa de R$ 1 bilhão: confira as quantidades.");
}

async function gravarItens(c: pg.PoolClient, propostaId: string, itens: Proposta["itens"]) {
  await c.query("delete from itens_da_proposta where proposta_id = $1 and empresa_id = empresa_ativa()", [
    propostaId,
  ]);
  for (const [ordem, i] of itens.entries())
    await c.query(
      `insert into itens_da_proposta (empresa_id, proposta_id, item_id, nome, descricao, quantidade, preco_centavos,
         desconto_porcento, ordem)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8)`,
      [propostaId, i.itemId, i.nome, i.descricao, i.quantidade, i.precoCentavos, i.descontoPorcento, ordem],
    );
}

export async function hoje(c: pg.PoolClient): Promise<string> {
  const r = await c.query<{ hoje: string }>(
    "select to_char((now() at time zone $1)::date, 'YYYY-MM-DD') as hoje",
    [await fusoDaEmpresa(c)],
  );
  return r.rows[0]?.hoje as string;
}

const somarDias = (dia: string, n: number) => {
  const [a, m, d] = dia.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
};

/** O rascunho, no negócio aberto que quem pede pode editar. Nulo se o negócio não está ao alcance. */
export async function criarProposta(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  p: PedidoDeProposta,
): Promise<Proposta | null> {
  const negocio = await buscarNegocio(c, olham, p.negocioId, true);
  if (!negocio) return null;
  if (negocio.situacao !== "aberto")
    throw new RecusaDeVendas("O negócio já foi fechado: a proposta é só dos abertos.");
  const pedidos: PedidoDeItens =
    p.itens ??
    negocio.itens.map((i) => ({
      itemId: i.itemId,
      quantidade: i.quantidade,
      descontoPorcento: i.descontoPorcento,
    }));
  const itens = await itensDoCatalogo(c, pedidos, negocio.moeda);
  conferirTotal(itens);
  const dia = await hoje(c);
  const validaAte = p.validaAte ?? somarDias(dia, DIAS_DE_VALIDADE_DA_PROPOSTA);
  if (validaAte < dia) throw new RecusaDeVendas("A validade precisa ser de hoje em diante.");
  await c.query(
    "select pg_advisory_xact_lock(hashtextextended(empresa_ativa()::text || ':numero-da-proposta', 0))",
  );
  const n = await c.query<{ n: number }>(
    "select coalesce(max(numero), 0) + 1 as n from propostas where empresa_id = empresa_ativa()",
  );
  const r = await c.query<{ id: string }>(
    `insert into propostas (empresa_id, negocio_id, numero, titulo, valor_centavos, moeda, condicoes, valida_ate,
       criada_por, criada_por_agente_id, parcelas, forma_de_pagamento, dias_para_pagar)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`,
    [
      negocio.id,
      n.rows[0]?.n ?? 1,
      (p.titulo ?? negocio.titulo).trim().slice(0, 200),
      somaDos(itens),
      negocio.moeda,
      p.condicoes?.trim() ?? "",
      validaAte,
      autor.pessoaId,
      autor.agenteId,
      p.pagamento?.parcelas ?? 1,
      p.pagamento?.forma ?? "o_cliente_escolhe",
      p.pagamento?.diasParaPagar ?? 3,
    ],
  );
  const id = r.rows[0]?.id as string;
  await gravarItens(c, id, itens);
  return paraProposta(c, null, (await linhaDa(c, id)) as LinhaDaProposta);
}

/** A versão mais nova do mesmo número. */
async function eAMaisNova(c: pg.PoolClient, l: LinhaDaProposta): Promise<boolean> {
  const r = await c.query<{ versao: number }>(
    "select max(versao) as versao from propostas where empresa_id = empresa_ativa() and numero = $1",
    [l.numero],
  );
  return (r.rows[0]?.versao ?? l.versao) === l.versao;
}

/**
 * Muda a proposta: o rascunho muda nele mesmo; a enviada ou vista ganha a versão seguinte (rascunho, a enviar de
 * novo) e a anterior fica substituída (o link dela para de valer). As outras situações não mudam.
 */
export async function mudarProposta(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  id: string,
  m: PedidoDeMudarProposta,
): Promise<Proposta | null> {
  await vencerAsAntigas(c);
  const l = await linhaDa(c, id, true);
  if (!l) return null;
  const negocio = await buscarNegocio(c, olham, l.negocio_id, true);
  if (!negocio) return null;
  if (!(await eAMaisNova(c, l)))
    throw new RecusaDeVendas("Há uma versão mais nova desta proposta: mude a mais nova.");
  if (m.validaAte && m.validaAte < (await hoje(c)))
    throw new RecusaDeVendas("A validade precisa ser de hoje em diante.");
  if (negocio.situacao !== "aberto") throw new RecusaDeVendas("O negócio já foi fechado.");
  const itens = m.itens ? await itensDoCatalogo(c, m.itens, l.moeda) : await itensDa(c, l.id);
  conferirTotal(itens);
  const pagamento = m.pagamento ?? pagamentoDa(l);
  if (l.situacao === "rascunho") {
    await c.query(
      `update propostas set titulo = $2, condicoes = $3, valida_ate = $4, valor_centavos = $5, parcelas = $6,
              forma_de_pagamento = $7, dias_para_pagar = $8, atualizada_em = now()
        where id = $1 and empresa_id = empresa_ativa()`,
      [
        l.id,
        (m.titulo ?? l.titulo).trim(),
        m.condicoes?.trim() ?? l.condicoes,
        m.validaAte ?? l.valida_ate,
        somaDos(itens),
        pagamento.parcelas,
        pagamento.forma,
        pagamento.diasParaPagar,
      ],
    );
    if (m.itens) await gravarItens(c, l.id, itens);
    return paraProposta(c, null, (await linhaDa(c, l.id)) as LinhaDaProposta);
  }
  if (l.situacao !== "enviada" && l.situacao !== "vista")
    throw new RecusaDeVendas("Esta proposta não muda mais: faça uma proposta nova.");
  await c.query(
    `update propostas set situacao = 'substituida', token_hash = null, atualizada_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [l.id],
  );
  const r = await c.query<{ id: string }>(
    `insert into propostas (empresa_id, negocio_id, numero, versao, titulo, valor_centavos, moeda, condicoes, valida_ate,
       criada_por, criada_por_agente_id, parcelas, forma_de_pagamento, dias_para_pagar)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
    [
      l.negocio_id,
      l.numero,
      l.versao + 1,
      (m.titulo ?? l.titulo).trim(),
      somaDos(itens),
      l.moeda,
      m.condicoes?.trim() ?? l.condicoes,
      m.validaAte ?? l.valida_ate,
      autor.pessoaId,
      autor.agenteId,
      pagamento.parcelas,
      pagamento.forma,
      pagamento.diasParaPagar,
    ],
  );
  const nova = r.rows[0]?.id as string;
  await gravarItens(c, nova, itens);
  return paraProposta(c, null, (await linhaDa(c, nova)) as LinhaDaProposta);
}

/**
 * Apaga o rascunho que nunca foi enviado (ajuste da M9-08, decisão 0098): só a primeira versão, no negócio que quem
 * pede pode editar, aberto ou já fechado. O rascunho de uma versão nova fica, porque a anterior já foi substituída, e
 * a proposta enviada fica guardada. Os itens saem junto. Nulo se a proposta ou o negócio não estão ao alcance.
 */
export async function apagarRascunho(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  id: string,
): Promise<{ numero: number; negocioId: string } | null> {
  const l = await linhaDa(c, id, true);
  if (!l) return null;
  if (!(await buscarNegocio(c, olham, l.negocio_id))) return null;
  if (l.situacao !== "rascunho")
    throw new RecusaDeVendas("Só o rascunho pode ser apagado: a proposta enviada fica guardada.");
  if (l.versao > 1)
    throw new RecusaDeVendas(
      "Este rascunho é a versão nova de uma proposta já enviada e não pode ser apagado: mude-o e envie de novo.",
    );
  const apagou = await c.query("delete from propostas where id = $1 and empresa_id = empresa_ativa()", [
    l.id,
  ]);
  // O banco só deixa apagar o rascunho da primeira versão (migração 0099): sem a linha apagada, não finge que apagou.
  if (apagou.rowCount !== 1) throw new Error("O banco não apagou o rascunho da proposta.");
  return { numero: l.numero, negocioId: l.negocio_id };
}

// ---------------------------------------------------------------------------------------------------------------
// Enviar

const formatarDia = (dia: string) => {
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a}`;
};

async function logoDaEmpresa(c: pg.PoolClient): Promise<{ imagem: Buffer; tipo: string } | null> {
  const r = await c.query<{ imagem: Buffer; tipo: string }>(
    "select imagem, tipo from logos_de_empresa where empresa_id = empresa_ativa()",
  );
  return r.rows[0] ?? null;
}

async function nomeDaEmpresa(c: pg.PoolClient): Promise<string> {
  const r = await c.query<{ nome: string }>("select nome from empresas where id = empresa_ativa()");
  return r.rows[0]?.nome ?? "Empresa";
}

/**
 * Envia o rascunho: gera o PDF com a marca e a impressão digital, guarda no depósito e marca enviada; pela conversa,
 * a mensagem com o link entra na fila (quem chama leva à fila depois da transação). Devolve o link e a mensagem.
 */
export async function enviarProposta(
  c: pg.PoolClient,
  o: OpcoesDasPropostas,
  empresaId: string,
  olham: QuemOlhaNegocios[],
  olhamConversas: QuemOlhaConversas[],
  autor: { pessoaId: string; agenteId: string | null },
  id: string,
  pedido: PedidoDeEnviarProposta,
): Promise<{ proposta: Proposta; link: string; mensagemId: string | null } | null> {
  const l = await linhaDa(c, id, true);
  if (!l) return null;
  const negocio = await buscarNegocio(c, olham, l.negocio_id);
  if (!negocio) return null;
  if (l.situacao !== "rascunho")
    throw new RecusaDeVendas("Só o rascunho é enviado: mude a proposta para uma versão nova.");
  if (!(await eAMaisNova(c, l))) throw new RecusaDeVendas("Há uma versão mais nova desta proposta.");
  if (negocio.situacao !== "aberto") throw new RecusaDeVendas("O negócio já foi fechado.");
  if (l.valida_ate < (await hoje(c)))
    throw new RecusaDeVendas("A validade já passou: mude a data antes de enviar.");
  if (!o.arquivos) throw new RecusaDeVendas("Os arquivos ainda não estão ligados neste ambiente.");
  let conversa = null;
  if (pedido.meio === "conversa") {
    conversa = await buscarConversa(c, olhamConversas, pedido.conversaId as string);
    if (!conversa || conversa.contatoId !== negocio.contato.id)
      throw new RecusaDeVendas("Escolha uma conversa com o contato do negócio.");
    if (conversa.situacao === "resolvida")
      throw new RecusaDeVendas("Reabra a conversa para mandar a proposta.");
  }
  const itens = await itensDa(c, l.id);
  const pdf = await pdfDaProposta({
    empresa: await nomeDaEmpresa(c),
    logo: await logoDaEmpresa(c),
    numero: l.numero,
    versao: l.versao,
    titulo: l.titulo,
    contato: l.contato_nome,
    feitaEm: formatarDia(await hoje(c)),
    validaAte: formatarDia(l.valida_ate),
    moeda: l.moeda,
    itens,
    valorCentavos: Number(l.valor_centavos),
    condicoes: l.condicoes,
    pagamento: textoDoPagamento(pagamentoDa(l), Number(l.valor_centavos), l.moeda),
  });
  const caminho = `propostas/${empresaId}/${l.id}.pdf`;
  await o.arquivos.deposito.gravar(caminho, pdf, "application/pdf");
  const codigo = codigoDoLink(o.segredo, l.id);
  const link = `${o.urlPublica}/p/${codigo}`;
  await c.query(
    `update propostas set situacao = 'enviada', token_hash = $2, pdf_caminho = $3, pdf_sha256 = $4, enviada_em = now(),
            enviada_por = $5, enviada_por_agente_id = $6, conversa_id = $7, atualizada_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [l.id, resumoDoLink(codigo), caminho, sha256(pdf), autor.pessoaId, autor.agenteId, conversa?.id ?? null],
  );
  let mensagemId: string | null = null;
  if (conversa) {
    const texto = `${pedido.mensagem?.trim() || `Olá, ${l.contato_nome}! Segue a proposta Nº ${l.numero} (${l.titulo}).`}\n${link}`;
    try {
      mensagemId = await criarMensagemQueSai(
        o,
        c,
        empresaId,
        conversa,
        autor.agenteId ? { agenteId: autor.agenteId } : { pessoaId: autor.pessoaId },
        { texto },
      );
    } catch (erro) {
      if (erro instanceof RecusaDasConversas) throw new RecusaDeVendas(erro.message);
      throw erro;
    }
  }
  return {
    proposta: await paraProposta(c, o, (await linhaDa(c, l.id)) as LinhaDaProposta),
    link,
    mensagemId,
  };
}

/** O PDF da proposta (ou o comprovante do aceite) para baixar, se quem olha alcança o negócio. */
export async function arquivoDaProposta(
  c: pg.PoolClient,
  o: Pick<OpcoesDasPropostas, "arquivos">,
  olham: QuemOlhaNegocios[],
  id: string,
  qual: "pdf" | "comprovante",
): Promise<{ dados: Buffer; nome: string } | null> {
  const l = await linhaDa(c, id);
  if (!l || !(await buscarNegocio(c, olham, l.negocio_id)) || !o.arquivos) return null;
  const caminho = qual === "pdf" ? l.pdf_caminho : l.comprovante_caminho;
  if (!caminho) return null;
  return {
    dados: await o.arquivos.deposito.ler(caminho),
    nome: `${qual === "pdf" ? "proposta" : "comprovante-da-proposta"}-${l.numero}-v${l.versao}.pdf`,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// A página pública

/** A empresa e a proposta pelo código do link (nulo se não existe ou não vale mais). */
export async function propostaDoLink(
  poolApp: pg.Pool,
  codigo: string,
): Promise<{ empresaId: string; propostaId: string } | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(codigo)) return null;
  const r = await poolApp.query<{ empresa_id: string; proposta_id: string }>(
    "select empresa_id, proposta_id from proposta_do_link($1)",
    [resumoDoLink(codigo)],
  );
  const l = r.rows[0];
  return l ? { empresaId: l.empresa_id, propostaId: l.proposta_id } : null;
}

/** A conversa por onde vai o código: a do envio, ou a mais recente do contato num canal da empresa. */
async function conversaDoCodigo(c: pg.PoolClient, l: LinhaDaProposta) {
  const r = await c.query<{ id: string; identificador: string; provedor: string; canal_id: string }>(
    `select cv.id, cv.identificador, cn.provedor, cn.id as canal_id from conversas_com_contatos cv
       join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
      where cv.empresa_id = empresa_ativa() and cv.contato_id = $1 and (cn.provedor = 'site' or cn.situacao = 'conectado')
      order by (cv.id = $2) desc, coalesce(cv.ultima_mensagem_em, cv.aberta_em) desc limit 1`,
    [l.contato_id, l.conversa_id],
  );
  return r.rows[0] ?? null;
}

const mascarar = (provedor: string, identificador: string) =>
  provedor === "site"
    ? "o chat do site"
    : `o WhatsApp terminado em ${identificador.replace(/[^0-9]/g, "").slice(-4)}`;

/** Abre a proposta pelo link: a primeira abertura marca "vista". Nulo se ela não vale mais (vencida ou substituída). */
export async function abrirPropostaPublica(
  c: pg.PoolClient,
  propostaId: string,
): Promise<PropostaPublica | null> {
  await vencerAsAntigas(c);
  const l = await linhaDa(c, propostaId, true);
  if (!l || !temLink(l.situacao) || !l.token_hash) return null;
  if (l.situacao === "enviada") {
    await c.query(
      `update propostas set situacao = 'vista', vista_em = now(), atualizada_em = now()
        where id = $1 and empresa_id = empresa_ativa()`,
      [l.id],
    );
    l.situacao = "vista";
  }
  const conversa = l.situacao === "vista" ? await conversaDoCodigo(c, l) : null;
  const logo = await c.query("select 1 from logos_de_empresa where empresa_id = empresa_ativa()");
  return {
    empresa: { nome: await nomeDaEmpresa(c), temLogo: (logo.rowCount ?? 0) > 0 },
    numero: l.numero,
    versao: l.versao,
    titulo: l.titulo,
    contatoNome: l.contato_nome,
    itens: await itensDa(c, l.id),
    valorCentavos: Number(l.valor_centavos),
    moeda: l.moeda,
    condicoes: l.condicoes,
    pagamento: pagamentoDa(l),
    validaAte: l.valida_ate,
    situacao: l.situacao,
    codigoPor: conversa ? mascarar(conversa.provedor, conversa.identificador) : null,
    aceitaEm: l.aceite_em?.toISOString() ?? null,
  };
}

export async function logoPublico(c: pg.PoolClient): Promise<{ imagem: Buffer; tipo: string } | null> {
  return logoDaEmpresa(c);
}

/** O PDF pelo link (o mesmo que a empresa baixa). */
export async function pdfPublico(
  c: pg.PoolClient,
  o: Pick<OpcoesDasPropostas, "arquivos">,
  propostaId: string,
): Promise<{ dados: Buffer; nome: string } | null> {
  return arquivoDaProposta(c, o, TODOS, propostaId, "pdf");
}

const normalizarNome = (nome: string) =>
  nome
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/**
 * Manda o código do aceite pela conversa do contato (no máximo 3 a cada 15 minutos; travado depois de 5 erros) e
 * guarda a confirmação de identidade. Devolve a mensagem a levar à fila e por onde ela vai.
 */
export async function pedirCodigoDoAceite(
  c: pg.PoolClient,
  propostaId: string,
  nome: string,
  origem: { ip: string | null; aparelho: string | null },
): Promise<{ mensagemId: string; por: string }> {
  await vencerAsAntigas(c);
  const l = await linhaDa(c, propostaId, true);
  if (!l || (l.situacao !== "enviada" && l.situacao !== "vista") || !l.pdf_sha256)
    throw new RecusaDeVendas("Esta proposta não pode mais ser aceita.");
  if (l.aceite_travado_ate && l.aceite_travado_ate > new Date())
    throw new RecusaDeVendas("Muitos códigos errados. Tente de novo daqui a meia hora.");
  const recentes = await c.query<{ n: number }>(
    `select count(*)::int as n from confirmacoes_de_identidade
      where proposta_id = $1 and empresa_id = empresa_ativa() and enviado_em > now() - interval '15 minutes'`,
    [l.id],
  );
  if ((recentes.rows[0]?.n ?? 0) >= CODIGOS_A_CADA_15_MINUTOS)
    throw new RecusaDeVendas("Já mandamos códigos demais. Espere alguns minutos e peça de novo.");
  const conversa = await conversaDoCodigo(c, l);
  if (!conversa)
    throw new RecusaDeVendas(
      "Não há conversa com você para mandar o código. Peça à empresa para mandar a proposta pela conversa.",
    );
  const codigo = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await c.query(
    `insert into confirmacoes_de_identidade (empresa_id, proposta_id, meio, destino, nome_informado, codigo_hash, vale_ate,
       ip, aparelho, pdf_sha256)
     values (empresa_ativa(), $1, $2, $3, $4, $5, now() + make_interval(mins => $6), $7, $8, $9)`,
    [
      l.id,
      conversa.provedor === "site" ? "chat_do_site" : "whatsapp",
      conversa.identificador.slice(0, 120),
      nome.trim().slice(0, 200),
      resumoDoCodigo(l.id, codigo),
      MINUTOS_DO_CODIGO,
      origem.ip?.slice(0, 100) ?? null,
      origem.aparelho?.slice(0, 500) ?? null,
      l.pdf_sha256,
    ],
  );
  // O contato recebe o código; a equipe vê a mensagem com o código escondido (ninguém aceita no lugar dele).
  const texto = (c6: string) =>
    `Código para aceitar a proposta Nº ${l.numero} de ${empresa}: ${c6}. Vale por ${MINUTOS_DO_CODIGO} minutos. Se não foi você que pediu, ignore esta mensagem.`;
  const empresa = await nomeDaEmpresa(c);
  const m = await c.query<{ id: string }>(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto,
       texto_para_o_contato, entrega)
     values (empresa_ativa(), $1, $2, 'saiu', 'sistema', 'texto', $3, $4, 'pendente') returning id`,
    [conversa.id, conversa.canal_id, texto("******"), texto(codigo)],
  );
  return { mensagemId: m.rows[0]?.id as string, por: mascarar(conversa.provedor, conversa.identificador) };
}

/** Quem cuida: a pessoa responsável pelo negócio, quem enviou e quem criou (as ativas). */
async function quemCuida(
  c: pg.PoolClient,
  l: LinhaDaProposta,
  responsavel: string | null,
): Promise<string[]> {
  const ids = [...new Set([responsavel, l.enviada_por, l.criada_por].filter((x): x is string => !!x))];
  if (ids.length === 0) return [];
  const r = await c.query<{ pessoa_id: string }>(
    `select pessoa_id from vinculos where empresa_id = empresa_ativa() and situacao = 'ativo' and pessoa_id = any($1::uuid[])`,
    [ids],
  );
  return ids.filter((id) => r.rows.some((x) => x.pessoa_id === id));
}

/**
 * O aceite: confere o nome e o código (5 erros travam por meia hora), guarda as provas e o comprovante, marca o
 * negócio como ganho, cria o projeto (se o funil tem espaço) e avisa quem cuida. Uma proposta aceita não aceita de novo.
 */
export async function aceitarProposta(
  c: pg.PoolClient,
  o: Pick<OpcoesDasPropostas, "arquivos" | "pagamentos">,
  empresaId: string,
  propostaId: string,
  pedido: { nome: string; codigo: string },
  origem: { ip: string | null; aparelho: string | null },
): Promise<(Proposta & { mensagemDaCobranca: string | null; esperaDaCobranca: number }) | { erro: string }> {
  await vencerAsAntigas(c);
  const l = await linhaDa(c, propostaId, true);
  if (!l) throw new RecusaDeVendas("Esta proposta não pode mais ser aceita.");
  if (l.situacao === "aceita") throw new RecusaDeVendas("Esta proposta já foi aceita.");
  if ((l.situacao !== "enviada" && l.situacao !== "vista") || !l.pdf_sha256)
    throw new RecusaDeVendas("Esta proposta não pode mais ser aceita.");
  if (l.aceite_travado_ate && l.aceite_travado_ate > new Date())
    throw new RecusaDeVendas("Muitos códigos errados. Tente de novo daqui a meia hora.");
  const negocio = await buscarNegocio(c, TODOS, l.negocio_id, true);
  if (!negocio || negocio.situacao !== "aberto")
    throw new RecusaDeVendas("Esta proposta não vale mais: o negócio já foi fechado.");
  const r = await c.query<{
    id: string;
    codigo_hash: string;
    nome_informado: string;
    destino: string;
    meio: string;
  }>(
    `select id, codigo_hash, nome_informado, destino, meio from confirmacoes_de_identidade
      where proposta_id = $1 and empresa_id = empresa_ativa() and confirmado_em is null and vale_ate > now()
      order by enviado_em desc limit 1 for update`,
    [l.id],
  );
  const confirmacao = r.rows[0];
  if (!confirmacao) throw new RecusaDeVendas("O código venceu ou ainda não foi pedido. Peça um código novo.");
  const esperado = Buffer.from(confirmacao.codigo_hash, "hex");
  const recebido = Buffer.from(resumoDoCodigo(l.id, pedido.codigo), "hex");
  if (!timingSafeEqual(esperado, recebido)) {
    await c.query(
      "update confirmacoes_de_identidade set tentativas = tentativas + 1 where id = $1 and empresa_id = empresa_ativa()",
      [confirmacao.id],
    );
    const erros = await c.query<{ n: number }>(
      `select coalesce(sum(tentativas), 0)::int as n from confirmacoes_de_identidade
        where proposta_id = $1 and empresa_id = empresa_ativa() and enviado_em > now() - make_interval(mins => $2)`,
      [l.id, MINUTOS_TRAVADO],
    );
    if ((erros.rows[0]?.n ?? 0) >= TENTATIVAS_DO_CODIGO) {
      await c.query(
        `update propostas set aceite_travado_ate = now() + make_interval(mins => $2) where id = $1 and empresa_id = empresa_ativa()`,
        [l.id, MINUTOS_TRAVADO],
      );
      return { erro: "Muitos códigos errados. Tente de novo daqui a meia hora." };
    }
    // O código errado é uma resposta (não um erro): a tentativa precisa ficar gravada.
    return { erro: "Código errado. Confira a mensagem e tente de novo." };
  }
  if (normalizarNome(pedido.nome) !== normalizarNome(confirmacao.nome_informado))
    throw new RecusaDeVendas("Use o mesmo nome de quando pediu o código.");
  await c.query(
    `update confirmacoes_de_identidade set confirmado_em = now(), ip = coalesce($2, ip), aparelho = coalesce($3, aparelho)
      where id = $1 and empresa_id = empresa_ativa()`,
    [confirmacao.id, origem.ip?.slice(0, 100) ?? null, origem.aparelho?.slice(0, 500) ?? null],
  );
  await c.query(
    `insert into aceites_de_proposta (proposta_id, empresa_id, confirmacao_id, nome, ip, aparelho, pdf_sha256)
     values ($1, empresa_ativa(), $2, $3, $4, $5, $6)`,
    [
      l.id,
      confirmacao.id,
      pedido.nome.trim().slice(0, 200),
      origem.ip?.slice(0, 100) ?? null,
      origem.aparelho?.slice(0, 500) ?? null,
      l.pdf_sha256,
    ],
  );
  await c.query(
    "update propostas set situacao = 'aceita', atualizada_em = now() where id = $1 and empresa_id = empresa_ativa()",
    [l.id],
  );
  // Os efeitos do aceite (o negócio ganho e o projeto) não travam o aceite: se falharem, ele fica registrado e quem
  // cuida é avisado para fazer pela tela.
  const quem: AutorDoNegocio = { pessoaId: null, agenteId: null };
  const faltou: string[] = [];
  const semTravar = async (nome: string, trabalho: () => Promise<void>) => {
    await c.query("savepoint efeito_do_aceite");
    try {
      await trabalho();
      await c.query("release savepoint efeito_do_aceite");
    } catch {
      await c.query("rollback to savepoint efeito_do_aceite");
      faltou.push(nome);
    }
  };
  await semTravar("marcar o negócio como ganho", async () => {
    const ganho = await etapaDeFechamento(c, negocio.funilId, "ganho");
    await moverNegocio(c, TODOS, quem, negocio.id, { etapaId: ganho });
  });
  // O projeto, se o funil tem um espaço para projetos (o diretor: a pessoa responsável, quem enviou ou quem criou).
  const responsavel = negocio.responsavel?.tipo === "pessoa" ? negocio.responsavel.pessoaId : null;
  const cuidam = await quemCuida(c, l, responsavel);
  await semTravar("criar o projeto", async () => {
    const f = await c.query<{ espaco: string | null }>(
      `select f.espaco_para_projeto_id as espaco from funis f
         join espacos e on e.id = f.espaco_para_projeto_id and e.empresa_id = f.empresa_id and e.situacao = 'ativo'
        where f.id = $1 and f.empresa_id = empresa_ativa()`,
      [negocio.funilId],
    );
    const espaco = f.rows[0]?.espaco ?? null;
    const diretor = cuidam[0];
    if (espaco && diretor) {
      const itens = await itensDa(c, l.id);
      const projeto = await criarProjeto(c, {
        espacoId: espaco,
        nome: `${negocio.titulo} (${l.contato_nome})`.slice(0, 120),
        descricao: `Proposta Nº ${l.numero} (versão ${l.versao}) aceita por ${pedido.nome.trim()}.\n\n${itens
          .map((i) => `- ${i.nome} (${i.quantidade.toLocaleString("pt-BR")})`)
          .join("\n")}`.slice(0, 5000),
        cor: "#1aa39a",
        diretorId: diretor,
        gerente: null,
        membros: [],
        gerenteRecebeSemResponsavel: false,
        inicio: await hoje(c),
        fim: null,
        situacao: "ativo",
      });
      await c.query("update propostas set projeto_id = $2 where id = $1 and empresa_id = empresa_ativa()", [
        l.id,
        projeto.id,
      ]);
    }
  });
  // A conta a receber e, com o Asaas e a opção do funil (ou na venda sem humano), a cobrança (M10-06).
  let nota = "";
  let mensagemDaCobranca: string | null = null;
  // M10-14: no silêncio da cobrança, a mensagem com o link espera o fim dele para sair pelo WhatsApp.
  let esperaDaCobranca = 0;
  let responsavelDaConta: string | null = null;
  await semTravar("lançar a conta a receber", async () => {
    const projeto = (
      await c.query<{ projeto_id: string | null; agente: string | null }>(
        "select projeto_id, enviada_por_agente_id as agente from propostas where id = $1 and empresa_id = empresa_ativa()",
        [l.id],
      )
    ).rows[0];
    const { vendaSemHumanoDaConversa } = await import("./venda-sem-humano.ts");
    const semHumano =
      !!projeto?.agente && !!l.conversa_id && !!(await vendaSemHumanoDaConversa(c, l.conversa_id));
    const feito = await cobrarOAceite(c, o.pagamentos ?? null, empresaId, {
      propostaId: l.id,
      numero: l.numero,
      titulo: l.titulo,
      valorCentavos: Number(l.valor_centavos),
      moeda: l.moeda,
      pagamento: pagamentoDa(l),
      contatoId: l.contato_id,
      contatoNome: l.contato_nome,
      negocioId: l.negocio_id,
      funilId: negocio.funilId,
      projetoId: projeto?.projeto_id ?? null,
      responsavelId: cuidam[0] ?? null,
      conversaId: l.conversa_id,
      semHumano,
      itens: await itensDa(c, l.id),
    });
    if (feito) {
      nota = ` ${feito.nota}`;
      mensagemDaCobranca = feito.mensagemId;
      if (feito.mensagemId) esperaDaCobranca = await esperaDoSilencio(c);
      responsavelDaConta = feito.responsavelId;
    }
  });
  // O comprovante (PDF), com as provas.
  if (o.arquivos) {
    const fuso = await fusoDaEmpresa(c);
    const quando = new Intl.DateTimeFormat("pt-BR", {
      timeZone: fuso,
      dateStyle: "short",
      timeStyle: "medium",
    }).format(new Date());
    const comprovante = await pdfDoComprovante({
      empresa: await nomeDaEmpresa(c),
      logo: await logoDaEmpresa(c),
      numero: l.numero,
      versao: l.versao,
      titulo: l.titulo,
      contato: l.contato_nome,
      valor: (Number(l.valor_centavos) / 100).toLocaleString("pt-BR", {
        style: "currency",
        currency: l.moeda,
      }),
      nome: pedido.nome.trim(),
      meio: confirmacao.meio === "whatsapp" ? "WhatsApp" : "chat do site",
      destino: confirmacao.destino,
      aceitoEm: `${quando} (${fuso})`,
      ip: origem.ip,
      aparelho: origem.aparelho,
      pdfSha256: l.pdf_sha256,
      confirmacaoId: confirmacao.id,
    });
    const caminho = `propostas/${empresaId}/${l.id}-comprovante.pdf`;
    await o.arquivos.deposito.gravar(caminho, comprovante, "application/pdf");
    await c.query(
      `update aceites_de_proposta set comprovante_caminho = $2, comprovante_sha256 = $3
        where proposta_id = $1 and empresa_id = empresa_ativa()`,
      [l.id, caminho, sha256(comprovante)],
    );
  }
  await avisarPessoas(c, {
    tipo: "proposta_aceita",
    texto: `${l.contato_nome} aceitou a proposta Nº ${l.numero} (“${l.titulo}”).${nota}${faltou.length ? ` Não deu para ${faltou.join(" nem ")}: faça pela tela.` : ""}`,
    link: `/vendas/${l.negocio_id}`,
    // Sem ninguém cuidando do negócio, o aviso vai a quem ficou responsável pela conta a receber (regra 13).
    para: cuidam.length ? cuidam : responsavelDaConta ? [responsavelDaConta] : [],
  });
  return {
    ...(await paraProposta(c, null, (await linhaDa(c, l.id)) as LinhaDaProposta)),
    mensagemDaCobranca,
    esperaDaCobranca,
  };
}

/** A recusa, com o motivo opcional; avisa quem cuida. */
export async function recusarProposta(
  c: pg.PoolClient,
  propostaId: string,
  motivo: string | null,
): Promise<void> {
  await vencerAsAntigas(c);
  const l = await linhaDa(c, propostaId, true);
  if (!l || (l.situacao !== "enviada" && l.situacao !== "vista"))
    throw new RecusaDeVendas("Esta proposta não pode mais ser recusada.");
  await c.query(
    `update propostas set situacao = 'recusada', recusada_em = now(), motivo_da_recusa = $2, atualizada_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [l.id, motivo?.trim().slice(0, 1000) || null],
  );
  const negocio = await buscarNegocio(c, TODOS, l.negocio_id);
  const responsavel = negocio?.responsavel?.tipo === "pessoa" ? negocio.responsavel.pessoaId : null;
  // M9-11: na venda sem humano, a recusa fecha o negócio como perdido, com o que o cliente escreveu.
  // Só a proposta que o agente mandou pela conversa de um canal com a opção (sem uma pessoa nela).
  const { vendaSemHumanoDaConversa } = await import("./venda-sem-humano.ts");
  const doAgente = (
    await c.query<{ agente: string | null }>(
      "select enviada_por_agente_id as agente from propostas where id = $1 and empresa_id = empresa_ativa()",
      [l.id],
    )
  ).rows[0]?.agente;
  if (
    negocio?.situacao === "aberto" &&
    doAgente &&
    l.conversa_id &&
    (await vendaSemHumanoDaConversa(c, l.conversa_id))
  ) {
    const { perderPelaRegra } = await import("./qualificacao.ts");
    await c.query("savepoint perder_pela_recusa");
    try {
      await perderPelaRegra(
        c,
        l.negocio_id,
        "recusou_a_proposta",
        { pessoaId: null, agenteId: null },
        motivo,
      );
      await c.query("release savepoint perder_pela_recusa");
    } catch (erro) {
      await c.query("rollback to savepoint perder_pela_recusa");
      if (!(erro instanceof RecusaDeVendas)) throw erro;
    }
  }
  await avisarPessoas(c, {
    tipo: "proposta_recusada",
    texto: `${l.contato_nome} recusou a proposta Nº ${l.numero} (“${l.titulo}”)${motivo?.trim() ? `: ${motivo.trim().slice(0, 200)}` : ""}.`,
    link: `/vendas/${l.negocio_id}`,
    para: await quemCuida(c, l, responsavel),
  });
}
