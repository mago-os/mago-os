/**
 * Baixa automática pelos avisos do gateway (M10-04, decisão 0087, respostas A e B do Sandro em 11/12/2026).
 *
 * 1. A cobrança leva o id do lançamento como referência (M10-05). Quando o gateway avisa que ela foi confirmada
 *    (cartão: na confirmação, sem esperar o dinheiro ficar disponível, resposta A) ou paga, o lançamento a receber
 *    ganha a baixa na carteira do gateway, no dia em que o cliente pagou, sem pessoa (a baixa guarda o aviso). O
 *    valor acima do que faltava entra como juros; abaixo, como desconto (a cobrança era do que faltava).
 * 2. A tarifa do gateway (o valor menos o líquido) vira sozinha uma despesa paga na carteira, na categoria de
 *    tarifas quando houver (resposta B): o saldo da carteira no Mago OS bate com o do gateway.
 * 3. O aviso confirmado e depois pago (cartão) dá uma baixa só: o segundo acha o lançamento pago e é ignorado.
 * 4. Estorno ou chargeback no gateway não estorna sozinho: avisa quem cuida, para decidir (o estorno pede motivo).
 * 5. Nada sem dono (regra 13): o pagamento avisa o responsável pelo lançamento (sem ele ativo, quem cuida do
 *    financeiro); o que não dá para processar (lançamento cancelado, moeda diferente, erro) avisa quem cuida do
 *    financeiro e os administradores.
 */
import type { AvisoDePagamento, ConectorDePagamentos } from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import { comEmpresa } from "../empresa.ts";
import { ErroDoGateway } from "./asaas.ts";
import {
  atualizarCobrancaPeloAviso,
  consultaDeClientes,
  lancamentoDoLink,
  type ServicosDeCobranca,
} from "./cobrancas.ts";
import { hojeNaEmpresa, recalcular } from "./lancamentos.ts";
import { abrirChave, buscarContaDePagamentos, type FabricaDeConectores, marcarFalha } from "./pagamentos.ts";
import { quemCuidaDoFinanceiro } from "./reembolsos.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dataBr = (d: string) => d.split("-").reverse().join("/");

/** Quem cuida do financeiro e os administradores (sem repetir). */
export async function quemCuidaDosPagamentos(c: pg.PoolClient): Promise<string[]> {
  const admins = await c.query<{ pessoa_id: string }>(
    `select pessoa_id from vinculos
      where empresa_id = empresa_ativa() and situacao = 'ativo' and perfil = 'administrador'`,
  );
  return [...new Set([...(await quemCuidaDoFinanceiro(c)), ...admins.rows.map((x) => x.pessoa_id)])];
}

async function responsavelOuQuemCuida(c: pg.PoolClient, responsavelId: string | null): Promise<string[]> {
  if (responsavelId) {
    const ativo = await c.query(
      "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
      [responsavelId],
    );
    if (ativo.rowCount) return [responsavelId];
  }
  return quemCuidaDoFinanceiro(c);
}

/** Recusa que vira "falhou" no aviso e avisa quem cuida (precisa de uma pessoa). */
class NaoDaParaBaixar extends Error {}

export type ResultadoDoProcesso = "processado" | "ignorado" | "falhou";

interface LinhaDoAviso {
  situacao: string;
  corpo: unknown;
  conta_de_pagamentos_id: string;
  conta_financeira_id: string;
  gateway: string;
}

/** Processa um aviso guardado (uma vez: só o que está "recebido"). Roda na transação da empresa. */
async function processarNaEmpresa(
  c: pg.PoolClient,
  avisoId: string,
  ler: (corpo: unknown) => AvisoDePagamento | null,
  servicos: ServicosDeCobranca | null,
  empresaId: string,
): Promise<{ resultado: ResultadoDoProcesso; motivo: string | null; lancamentoId: string | null }> {
  const r = await c.query<LinhaDoAviso>(
    `select a.situacao, a.corpo, a.conta_de_pagamentos_id, p.conta_financeira_id, p.gateway
       from avisos_de_pagamento a join contas_de_pagamentos p on p.empresa_id = a.empresa_id and p.id = a.conta_de_pagamentos_id
      where a.empresa_id = empresa_ativa() and a.id = $1 for update of a`,
    [avisoId],
  );
  const linha = r.rows[0];
  if (!linha || linha.situacao !== "recebido")
    return { resultado: "ignorado", motivo: null, lancamentoId: null };
  const aviso = ler(linha.corpo);
  // A situação da cobrança gerada pelo Mago OS (M10-05): vista, vencida, paga, cancelada...
  const daCobranca = aviso ? await atualizarCobrancaPeloAviso(c, linha.conta_de_pagamentos_id, aviso) : false;
  const cobranca = aviso?.cobranca ?? null;
  let ref = cobranca?.referencia ?? null;
  // O pagamento por um link avulso (M10-05): vira um lançamento a receber, e a baixa segue como a de uma cobrança.
  if (aviso && cobranca?.linkDePagamento && (aviso.tipo === "confirmada" || aviso.tipo === "paga")) {
    const novo = await lancamentoDoLink(
      c,
      linha.conta_de_pagamentos_id,
      linha.conta_financeira_id,
      cobranca,
      await hojeNaEmpresa(c),
      servicos ? consultaDeClientes(c, servicos, empresaId) : null,
    );
    if (novo) {
      ref = novo;
      await atualizarCobrancaPeloAviso(c, linha.conta_de_pagamentos_id, aviso);
    } else {
      const ja = await c.query<{ lancamento_id: string }>(
        "select lancamento_id from cobrancas where conta_de_pagamentos_id = $1 and cobranca_no_gateway = $2",
        [linha.conta_de_pagamentos_id, cobranca.id],
      );
      ref = ja.rows[0]?.lancamento_id ?? ref;
    }
  }
  if (!aviso || !cobranca || !ref || !UUID.test(ref))
    return { resultado: "ignorado", motivo: "O aviso não é de uma cobrança do Mago OS.", lancamentoId: null };
  const l = await c.query<{
    id: string;
    tipo: string;
    descricao: string;
    moeda: string;
    situacao: string;
    valor_centavos: string;
    quitado: string;
    responsavel_id: string | null;
  }>(
    `select l.id, l.tipo, l.descricao, l.moeda, l.situacao, l.valor_centavos, l.responsavel_id,
            coalesce((select sum(b.valor_pago_centavos - b.juros_centavos - b.multa_centavos + b.desconto_centavos)
                        from baixas_financeiras b
                       where b.empresa_id = l.empresa_id and b.lancamento_id = l.id and b.estornada_em is null), 0)
              as quitado
       from lancamentos_financeiros l where l.empresa_id = empresa_ativa() and l.id = $1 for update`,
    [ref],
  );
  const lanc = l.rows[0];
  if (!lanc)
    return {
      resultado: "ignorado",
      motivo: "A cobrança não é de um lançamento desta empresa.",
      lancamentoId: null,
    };
  await c.query("update avisos_de_pagamento set lancamento_id = $2 where id = $1", [avisoId, lanc.id]);
  const link = "/financeiro/a-receber";

  if (aviso.tipo === "estornada") {
    const temBaixa = await c.query(
      `select 1 from baixas_financeiras b join avisos_de_pagamento a on a.empresa_id = b.empresa_id
                                                                   and a.id = b.aviso_de_pagamento_id
        where b.empresa_id = empresa_ativa() and b.lancamento_id = $1 and b.estornada_em is null
          and a.cobranca_no_gateway = $2`,
      [lanc.id, cobranca.id],
    );
    if (!temBaixa.rowCount)
      return { resultado: "ignorado", motivo: "Não havia baixa desta cobrança.", lancamentoId: lanc.id };
    for (const pessoaId of await quemCuidaDosPagamentos(c))
      await criarAviso(c, {
        pessoaId,
        tipo: "pagamento_estornado",
        texto: `O pagamento de "${lanc.descricao}" foi estornado no Asaas. Confira e estorne a baixa no Mago OS se for o caso.`,
        link,
      });
    return { resultado: "processado", motivo: null, lancamentoId: lanc.id };
  }

  if (aviso.tipo !== "confirmada" && aviso.tipo !== "paga")
    return { resultado: daCobranca ? "processado" : "ignorado", motivo: null, lancamentoId: lanc.id };
  if (lanc.situacao === "pago")
    return { resultado: "ignorado", motivo: "O lançamento já estava pago.", lancamentoId: lanc.id };
  if (lanc.situacao === "cancelado")
    throw new NaoDaParaBaixar(`A cobrança de "${lanc.descricao}" foi paga, mas o lançamento está cancelado.`);
  if (lanc.tipo !== "receita")
    throw new NaoDaParaBaixar(
      `A cobrança paga aponta para "${lanc.descricao}", que não é uma conta a receber.`,
    );
  if (lanc.moeda !== "BRL")
    throw new NaoDaParaBaixar(
      `A cobrança de "${lanc.descricao}" foi paga em reais, mas o lançamento é em ${lanc.moeda}.`,
    );

  const hoje = await hojeNaEmpresa(c);
  const falta = Number(lanc.valor_centavos) - Number(lanc.quitado);
  const valor = cobranca.valorCentavos;
  if (valor < 1 || falta < 1) throw new NaoDaParaBaixar(`O valor pago de "${lanc.descricao}" não confere.`);
  const juros = Math.max(0, valor - falta);
  const desconto = Math.max(0, falta - valor);
  const pagoEm = cobranca.pagoEm && cobranca.pagoEm <= hoje ? cobranca.pagoEm : hoje;
  const carteira = linha.conta_financeira_id;
  await c.query(
    `insert into baixas_financeiras (empresa_id, lancamento_id, pago_em, conta_id, valor_pago_centavos, juros_centavos,
       desconto_centavos, aviso_de_pagamento_id)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7)`,
    [lanc.id, pagoEm, carteira, valor, juros, desconto, avisoId],
  );
  await recalcular(c, lanc.id);

  // A tarifa: o que o gateway ficou (valor menos o líquido), como despesa paga na carteira.
  const tarifa = cobranca.liquidoCentavos === null ? 0 : valor - cobranca.liquidoCentavos;
  if (tarifa > 0) {
    const cat = await c.query<{ id: string }>(
      `select id from categorias_financeiras
        where empresa_id = empresa_ativa() and tipo = 'despesa' and situacao = 'ativa'
          and lower(nome) like 'tarifa%'
          and not exists (select 1 from categorias_financeiras f
                           where f.empresa_id = categorias_financeiras.empresa_id and f.categoria_pai_id = categorias_financeiras.id)
        order by lower(nome) limit 1`,
    );
    const t = await c.query<{ id: string }>(
      `insert into lancamentos_financeiros (empresa_id, tipo, descricao, valor_centavos, moeda, vencimento, competencia,
         categoria_id, conta_id, aviso_de_pagamento_id)
       values (empresa_ativa(), 'despesa', $1, $2, 'BRL', $3, date_trunc('month', $3::date)::date, $4, $5, $6)
       returning id`,
      [
        `Tarifa do Asaas: ${lanc.descricao}`.slice(0, 300),
        tarifa,
        pagoEm,
        cat.rows[0]?.id ?? null,
        carteira,
        avisoId,
      ],
    );
    const tarifaId = (t.rows[0] as { id: string }).id;
    await c.query(
      `insert into baixas_financeiras (empresa_id, lancamento_id, pago_em, conta_id, valor_pago_centavos,
         aviso_de_pagamento_id)
       values (empresa_ativa(), $1, $2, $3, $4, $5)`,
      [tarifaId, pagoEm, carteira, tarifa, avisoId],
    );
    await recalcular(c, tarifaId);
  }
  for (const pessoaId of await responsavelOuQuemCuida(c, lanc.responsavel_id))
    await criarAviso(c, {
      pessoaId,
      tipo: "pagamento_recebido",
      texto:
        aviso.tipo === "confirmada"
          ? `A cobrança de "${lanc.descricao}" foi confirmada no Asaas em ${dataBr(pagoEm)} e já tem baixa.`
          : `A cobrança de "${lanc.descricao}" foi paga em ${dataBr(pagoEm)} e já tem baixa.`,
      link,
    });
  return { resultado: "processado", motivo: null, lancamentoId: lanc.id };
}

/**
 * Processa um aviso recém-guardado. O que não dá para baixar sozinho fica "falhou", com o motivo, e avisa quem cuida
 * dos pagamentos; nunca devolve erro ao gateway (o aviso já foi guardado).
 */
export async function processarAvisoDePagamento(
  poolApp: pg.Pool,
  empresaId: string,
  avisoId: string,
  ler: (corpo: unknown) => AvisoDePagamento | null,
  log?: { error: (o: unknown, m: string) => void },
  /** Para achar o contato de quem pagou um link avulso (sem ele, o lançamento fica sem contato). */
  servicos: ServicosDeCobranca | null = null,
): Promise<ResultadoDoProcesso> {
  try {
    return await comEmpresa(poolApp, empresaId, async (c) => {
      const r = await processarNaEmpresa(c, avisoId, ler, servicos, empresaId);
      await c.query(
        `update avisos_de_pagamento set situacao = $2, erro = $3, processado_em = now()
          where id = $1 and situacao = 'recebido'`,
        [avisoId, r.resultado, r.motivo],
      );
      return r.resultado;
    });
  } catch (erro) {
    const motivo =
      erro instanceof NaoDaParaBaixar
        ? erro.message
        : "Não foi possível dar a baixa automática deste pagamento.";
    if (!(erro instanceof NaoDaParaBaixar))
      log?.error({ erro, avisoId }, "Pagamentos: falha ao processar o aviso");
    await comEmpresa(poolApp, empresaId, async (c) => {
      await c.query(
        `update avisos_de_pagamento set situacao = 'falhou', erro = $2, processado_em = now()
          where id = $1 and situacao = 'recebido'`,
        [avisoId, motivo.slice(0, 500)],
      );
      for (const pessoaId of await quemCuidaDosPagamentos(c))
        await criarAviso(c, {
          pessoaId,
          tipo: "pagamentos_com_falha",
          texto: `${motivo} Dê a baixa à mão em Financeiro > A receber.`,
          link: "/financeiro/configuracoes",
        });
    });
    return "falhou";
  }
}

/**
 * A conferência de 6 em 6 horas: a chave ainda funciona e o endereço dos avisos continua ligado no gateway. Na
 * primeira falha (a conta passa a "com falha"), avisa quem cuida dos pagamentos; quando volta, limpa a falha.
 */
export async function conferirContasDePagamentos(
  poolApp: pg.Pool,
  cofre: Cofre,
  conectores: FabricaDeConectores,
  urlPublica: string,
  agora = new Date(),
): Promise<number> {
  const r = await poolApp.query<{ empresa_id: string; conta_id: string }>(
    "select * from contas_de_pagamentos_para_conferir($1)",
    [agora],
  );
  for (const x of r.rows) {
    const achada = await comEmpresa(poolApp, x.empresa_id, async (c) => {
      const conta = await buscarContaDePagamentos(c, urlPublica, { id: x.conta_id });
      return conta ? { conta, chave: await abrirChave(c, cofre, x.empresa_id, conta) } : null;
    });
    if (!achada) continue;
    let falha: string | null = null;
    const conector: ConectorDePagamentos = conectores(
      achada.conta.conta.gateway,
      achada.conta.conta.ambiente,
      achada.chave,
    );
    try {
      await conector.conferirConexao();
      if (achada.conta.avisosNoGatewayId) {
        const s = await conector.situacaoDosAvisos(achada.conta.avisosNoGatewayId);
        if (!s) falha = "O endereço dos avisos sumiu do Asaas. Troque a chave para cadastrar de novo.";
        else if (s.interrompido)
          falha = "O Asaas parou de mandar os avisos de pagamento (a fila está interrompida no Asaas).";
        else if (!s.ligado) falha = "Os avisos de pagamento estão desligados no Asaas.";
      }
    } catch (erro) {
      if (!(erro instanceof ErroDoGateway)) throw erro;
      falha = erro.message;
    }
    await comEmpresa(poolApp, x.empresa_id, async (c) => {
      const passouAFalhar = await marcarFalha(c, x.conta_id, falha);
      if (passouAFalhar)
        for (const pessoaId of await quemCuidaDosPagamentos(c))
          await criarAviso(c, {
            pessoaId,
            tipo: "pagamentos_com_falha",
            texto: `A conta do Asaas está com falha: ${falha}`,
            link: "/financeiro/configuracoes",
          });
    });
  }
  return r.rows.length;
}
