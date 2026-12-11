/**
 * Meu financeiro (M10-02, decisão 0085): pedidos de reembolso e dados para receber, numa conexão já aberta na
 * empresa. A pessoa vê só os próprios; quem aprova no financeiro vê todos e decide. Aprovado, vira conta a pagar com
 * quem aprovou como responsável; quando essa conta é paga, o pedido fica pago (em lancamentos.ts, no recálculo).
 */
import {
  type DadosParaReceber,
  type DecisaoDoReembolso,
  DIAS_PADRAO_PARA_PAGAR_O_REEMBOLSO,
  type FiltroDeReembolsos,
  type Reembolso,
  type SituacaoDoReembolso,
  type TipoDeChavePix,
  type TipoDeComprovante,
} from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import { criarLancamento } from "./lancamentos.ts";
import { RecusaDoFinanceiro } from "./servico.ts";

interface LinhaDoReembolso {
  id: string;
  pessoa_id: string;
  pessoa_nome: string | null;
  descricao: string;
  valor_centavos: string;
  moeda: string;
  gasto_em: string;
  categoria_id: string | null;
  categoria_nome: string | null;
  comprovante_nome: string;
  comprovante_tipo: TipoDeComprovante;
  comprovante_tamanho: string;
  pedido_por_agente_id: string | null;
  situacao: SituacaoDoReembolso;
  motivo_da_recusa: string | null;
  decidido_por: string | null;
  decidido_por_agente_id: string | null;
  decidido_em: Date | null;
  lancamento_id: string | null;
  pagar_ate: string | null;
  pago_em: string | null;
  criado_em: Date;
}

const SELECT = `
  select r.id, r.pessoa_id, p.nome as pessoa_nome, r.descricao, r.valor_centavos, r.moeda,
         to_char(r.gasto_em, 'YYYY-MM-DD') as gasto_em, r.categoria_id, cat.nome as categoria_nome,
         r.comprovante_nome, r.comprovante_tipo, r.comprovante_tamanho, r.pedido_por_agente_id, r.situacao,
         r.motivo_da_recusa, r.decidido_por, r.decidido_por_agente_id, r.decidido_em, r.lancamento_id,
         to_char(l.vencimento, 'YYYY-MM-DD') as pagar_ate, to_char(r.pago_em, 'YYYY-MM-DD') as pago_em, r.criado_em
    from reembolsos r
    left join pessoas p on p.id = r.pessoa_id
    left join categorias_financeiras cat on cat.empresa_id = r.empresa_id and cat.id = r.categoria_id
    left join lancamentos_financeiros l on l.empresa_id = r.empresa_id and l.id = r.lancamento_id
   where r.empresa_id = empresa_ativa()`;

const paraReembolso = (r: LinhaDoReembolso): Reembolso => ({
  id: r.id,
  pessoaId: r.pessoa_id,
  pessoaNome: r.pessoa_nome,
  descricao: r.descricao,
  valorCentavos: Number(r.valor_centavos),
  moeda: r.moeda as Reembolso["moeda"],
  gastoEm: r.gasto_em,
  categoriaId: r.categoria_id,
  categoriaNome: r.categoria_nome,
  comprovante: { nome: r.comprovante_nome, tipo: r.comprovante_tipo, tamanho: Number(r.comprovante_tamanho) },
  pedidoPorAgenteId: r.pedido_por_agente_id,
  situacao: r.situacao,
  motivoDaRecusa: r.motivo_da_recusa,
  decididoPor: r.decidido_por,
  decididoPorAgenteId: r.decidido_por_agente_id,
  decididoEm: r.decidido_em?.toISOString() ?? null,
  lancamentoId: r.lancamento_id,
  pagarAte: r.pagar_ate,
  pagoEm: r.pago_em,
  criadoEm: r.criado_em.toISOString(),
});

/** Os pedidos: os da pessoa (pessoaId) ou todos (para quem aprova), mais novos primeiro. */
export async function listarReembolsos(
  c: pg.PoolClient,
  f: FiltroDeReembolsos & { daPessoa?: string },
  limite = 200,
): Promise<Reembolso[]> {
  const params: unknown[] = [];
  let onde = "";
  const pessoa = f.daPessoa ?? f.pessoaId;
  if (pessoa) {
    params.push(pessoa);
    onde += ` and r.pessoa_id = $${params.length}`;
  }
  if (f.situacoes?.length) {
    params.push(f.situacoes);
    onde += ` and r.situacao = any($${params.length}::text[])`;
  }
  params.push(limite);
  const r = await c.query<LinhaDoReembolso>(
    `${SELECT}${onde} order by r.criado_em desc limit $${params.length}`,
    params,
  );
  return r.rows.map(paraReembolso);
}

export async function buscarReembolso(c: pg.PoolClient, id: string): Promise<Reembolso | null> {
  const r = await c.query<LinhaDoReembolso>(`${SELECT} and r.id = $1`, [id]);
  return r.rows[0] ? paraReembolso(r.rows[0]) : null;
}

/** Quem cuida do financeiro: os gestores da área financeiro e, sem eles, os administradores (regra 13). */
export async function quemCuidaDoFinanceiro(c: pg.PoolClient): Promise<string[]> {
  const gestores = await c.query<{ pessoa_id: string }>(
    `select v.pessoa_id from vinculos v
      where v.empresa_id = empresa_ativa() and v.situacao = 'ativo'
        and exists (select 1 from areas_do_vinculo av
                     where av.vinculo_id = v.id and av.area = 'financeiro' and av.papel = 'gestor')`,
  );
  if (gestores.rowCount) return gestores.rows.map((x) => x.pessoa_id);
  const admins = await c.query<{ pessoa_id: string }>(
    `select pessoa_id from vinculos
      where empresa_id = empresa_ativa() and situacao = 'ativo' and perfil = 'administrador'`,
  );
  return admins.rows.map((x) => x.pessoa_id);
}

export interface NovoReembolso {
  pessoaId: string;
  agenteId?: string | null;
  /** O arquivo recebido (de qualquer canal, M10-09) usado como comprovante (pedido por um agente). */
  arquivoRecebidoId?: string | null;
  descricao: string;
  valorCentavos: number;
  moeda: string;
  gastoEm: string;
  categoriaId: string | null;
  comprovante: { nome: string; tipo: TipoDeComprovante; tamanho: number; caminho: string };
}

const somarDias = (dia: string, dias: number) => {
  const d = new Date(`${dia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

/** Grava o pedido e avisa quem cuida do financeiro. Devolve o id. */
export async function pedirReembolso(c: pg.PoolClient, p: NovoReembolso, hoje: string): Promise<string> {
  // Um dia de folga: quem está noutro fuso (ou perto da meia-noite) já pode estar no dia seguinte.
  if (p.gastoEm > somarDias(hoje, 1)) throw new RecusaDoFinanceiro("A data do gasto não pode ser no futuro.");
  if (p.categoriaId) {
    const cat = await c.query<{ tipo: string; situacao: string }>(
      "select tipo, situacao from categorias_financeiras where empresa_id = empresa_ativa() and id = $1",
      [p.categoriaId],
    );
    const x = cat.rows[0];
    if (!x) throw new RecusaDoFinanceiro("Categoria não encontrada.");
    if (x.tipo !== "despesa" || x.situacao !== "ativa")
      throw new RecusaDoFinanceiro("Escolha uma categoria de despesa ativa.");
  }
  const r = await c.query<{ id: string }>(
    `insert into reembolsos
       (empresa_id, pessoa_id, descricao, valor_centavos, moeda, gasto_em, categoria_id, comprovante_nome,
        comprovante_tipo, comprovante_tamanho, comprovante_caminho, pedido_por_agente_id, arquivo_do_telegram_id)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`,
    [
      p.pessoaId,
      p.descricao.trim(),
      p.valorCentavos,
      p.moeda,
      p.gastoEm,
      p.categoriaId,
      p.comprovante.nome.trim(),
      p.comprovante.tipo,
      p.comprovante.tamanho,
      p.comprovante.caminho,
      p.agenteId ?? null,
      p.arquivoRecebidoId ?? null,
    ],
  );
  const nome = await c.query<{ nome: string }>("select nome from pessoas where id = $1", [p.pessoaId]);
  for (const pessoaId of await quemCuidaDoFinanceiro(c))
    if (pessoaId !== p.pessoaId)
      await criarAviso(c, {
        pessoaId,
        tipo: "reembolso_pedido",
        texto: `${nome.rows[0]?.nome ?? "Uma pessoa"} pediu reembolso: "${p.descricao.trim()}".`,
        link: "/financeiro/reembolsos",
      });
  return r.rows[0]?.id as string;
}

/**
 * Aprova (cria a conta a pagar, com quem aprova como responsável e a data escolhida, ou daqui a 7 dias) ou recusa
 * (com motivo). Quem pediu é avisado. Ninguém decide o próprio pedido. Com agenteId, quem decide pediu ao agente (ou
 * aprovou o pedido dele, M10-12).
 */
export async function decidirReembolso(
  c: pg.PoolClient,
  quemDecide: string,
  id: string,
  d: DecisaoDoReembolso,
  hoje: string,
  agenteId: string | null = null,
): Promise<{ situacao: SituacaoDoReembolso; lancamentoId: string | null } | null> {
  const r = await c.query<{
    pessoa_id: string;
    situacao: string;
    descricao: string;
    valor_centavos: string;
    moeda: string;
    gasto_em: string;
    categoria_id: string | null;
  }>(
    `select pessoa_id, situacao, descricao, valor_centavos, moeda, to_char(gasto_em, 'YYYY-MM-DD') as gasto_em,
            categoria_id
       from reembolsos where empresa_id = empresa_ativa() and id = $1 for update`,
    [id],
  );
  const x = r.rows[0];
  if (!x) return null;
  if (x.situacao !== "enviado") throw new RecusaDoFinanceiro("Esse pedido já foi decidido.");
  if (x.pessoa_id === quemDecide)
    throw new RecusaDoFinanceiro("Outra pessoa precisa decidir o seu próprio pedido de reembolso.");
  if (d.decisao === "recusar") {
    await c.query(
      `update reembolsos set situacao = 'recusado', motivo_da_recusa = $2, decidido_por = $3, decidido_em = now(),
              decidido_por_agente_id = $4, atualizado_em = now()
        where empresa_id = empresa_ativa() and id = $1`,
      [id, d.motivo.trim(), quemDecide, agenteId],
    );
    await criarAviso(c, {
      pessoaId: x.pessoa_id,
      tipo: "reembolso_decidido",
      texto: `O seu reembolso "${x.descricao}" foi recusado: ${d.motivo.trim()}`,
      link: "/meu-financeiro",
    });
    return { situacao: "recusado", lancamentoId: null };
  }
  const pagarAte = d.pagarAte ?? somarDias(hoje, DIAS_PADRAO_PARA_PAGAR_O_REEMBOLSO);
  if (pagarAte < hoje) throw new RecusaDoFinanceiro("A data para pagar não pode ser no passado.");
  const nome = await c.query<{ nome: string }>("select nome from pessoas where id = $1", [x.pessoa_id]);
  const [lancamentoId] = await criarLancamento(
    c,
    { pessoaId: quemDecide },
    {
      tipo: "despesa",
      descricao: `Reembolso: ${x.descricao}`.slice(0, 300),
      valorCentavos: Number(x.valor_centavos),
      moeda: x.moeda as Reembolso["moeda"],
      vencimento: pagarAte,
      competencia: x.gasto_em.slice(0, 7),
      categoriaId: d.categoriaId !== undefined ? d.categoriaId : x.categoria_id,
      contaId: d.contaId ?? null,
      responsavelId: quemDecide,
      observacoes: `Pedido de reembolso de ${nome.rows[0]?.nome ?? "uma pessoa da empresa"}.`,
    },
    hoje,
  );
  await c.query(
    `update reembolsos set situacao = 'aprovado', decidido_por = $2, decidido_em = now(), lancamento_id = $3,
            decidido_por_agente_id = $4, atualizado_em = now()
      where empresa_id = empresa_ativa() and id = $1`,
    [id, quemDecide, lancamentoId, agenteId],
  );
  await criarAviso(c, {
    pessoaId: x.pessoa_id,
    tipo: "reembolso_decidido",
    texto: `O seu reembolso "${x.descricao}" foi aprovado. Pagamento previsto até ${pagarAte.split("-").reverse().join("/")}.`,
    link: "/meu-financeiro",
  });
  return { situacao: "aprovado", lancamentoId: lancamentoId ?? null };
}

/** O comprovante do pedido (caminho no depósito). Com daPessoa, só se o pedido for dela. */
export async function comprovanteDoReembolso(
  c: pg.PoolClient,
  id: string,
  daPessoa: string | null,
): Promise<{ caminho: string; nome: string; tipo: TipoDeComprovante } | null> {
  const r = await c.query<{
    comprovante_caminho: string;
    comprovante_nome: string;
    comprovante_tipo: TipoDeComprovante;
  }>(
    `select comprovante_caminho, comprovante_nome, comprovante_tipo from reembolsos
      where empresa_id = empresa_ativa() and id = $1 and ($2::uuid is null or pessoa_id = $2)`,
    [id, daPessoa],
  );
  const x = r.rows[0];
  return x ? { caminho: x.comprovante_caminho, nome: x.comprovante_nome, tipo: x.comprovante_tipo } : null;
}

interface LinhaDosDados {
  tipo_da_chave_pix: TipoDeChavePix | null;
  chave_pix: string | null;
  banco: string | null;
  agencia: string | null;
  conta: string | null;
  titular: string | null;
}

export async function lerDadosParaReceber(
  c: pg.PoolClient,
  pessoaId: string,
): Promise<DadosParaReceber | null> {
  const r = await c.query<LinhaDosDados>(
    `select tipo_da_chave_pix, chave_pix, banco, agencia, conta, titular from dados_para_receber
      where empresa_id = empresa_ativa() and pessoa_id = $1`,
    [pessoaId],
  );
  const x = r.rows[0];
  return x
    ? {
        tipoDaChavePix: x.tipo_da_chave_pix,
        chavePix: x.chave_pix,
        banco: x.banco,
        agencia: x.agencia,
        conta: x.conta,
        titular: x.titular,
      }
    : null;
}

export async function gravarDadosParaReceber(
  c: pg.PoolClient,
  pessoaId: string,
  d: DadosParaReceber,
): Promise<void> {
  const t = (v: string | null) => (v === null ? null : v.trim() || null);
  await c.query(
    `insert into dados_para_receber (empresa_id, pessoa_id, tipo_da_chave_pix, chave_pix, banco, agencia, conta, titular)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7)
     on conflict (empresa_id, pessoa_id) do update
       set tipo_da_chave_pix = excluded.tipo_da_chave_pix, chave_pix = excluded.chave_pix, banco = excluded.banco,
           agencia = excluded.agencia, conta = excluded.conta, titular = excluded.titular, atualizado_em = now()`,
    [pessoaId, d.tipoDaChavePix, t(d.chavePix), t(d.banco), t(d.agencia), t(d.conta), t(d.titular)],
  );
}

export async function apagarDadosParaReceber(c: pg.PoolClient, pessoaId: string): Promise<void> {
  await c.query("delete from dados_para_receber where empresa_id = empresa_ativa() and pessoa_id = $1", [
    pessoaId,
  ]);
}
