/**
 * O que o sistema cuida no financeiro todo dia (M10-02, decisão 0085), rodando a cada minuto e agindo só uma vez:
 * 1. Avisos de vencimento, a partir das 8h no fuso da empresa: na véspera (vence amanhã, ou hoje se lançado tarde) e
 *    no dia seguinte ao vencimento sem baixa. Vão ao responsável; sem responsável ativo, ao gestor da área
 *    financeiro e, sem ele, aos administradores (regra 13: nunca sem destinatário). Sem o valor no texto.
 * 2. Repetir todo mês: gera os meses que faltam de cada repetição ativa, até dois à frente.
 * 3. Contratos (M10-07): lança os períodos que chegaram à antecedência (com a cobrança, com o Asaas), confere o
 *    reajuste do ano, renova ou encerra no fim da vigência e avisa 30 dias antes do fim.
 */
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import { comEmpresa } from "../empresa.ts";
import type { ServicosDeCobranca } from "./cobrancas.ts";
import { avisarFimDoContrato, gerarPeriodos } from "./contratos.ts";
import { gerarRepeticao, hojeNaEmpresa } from "./lancamentos.ts";
import { quemCuidaDoFinanceiro } from "./reembolsos.ts";
import { esperaDoSilencio } from "./regras-da-cobranca.ts";

const dataBr = (d: string) => d.split("-").reverse().join("/");

/** Manda os avisos de vencimento que faltam. Devolve quantos lançamentos foram avisados. */
export async function avisarVencimentos(poolApp: pg.Pool, agora = new Date()): Promise<number> {
  const r = await poolApp.query<{ empresa_id: string; lancamento_id: string; aviso: "vencendo" | "vencido" }>(
    "select * from lancamentos_para_avisar($1)",
    [agora],
  );
  let avisados = 0;
  for (const l of r.rows) {
    await comEmpresa(poolApp, l.empresa_id, async (c) => {
      const vencido = l.aviso === "vencido";
      const m = await c.query<{
        descricao: string;
        tipo: string;
        vencimento: string;
        responsavel_id: string | null;
      }>(
        `update lancamentos_financeiros
            set avisou_vencido_em = case when $2 then now() else avisou_vencido_em end,
                avisou_vencendo_em = coalesce(avisou_vencendo_em, now())
          where empresa_id = empresa_ativa() and id = $1 and situacao = 'em_aberto'
            and (case when $2 then avisou_vencido_em is null else avisou_vencendo_em is null end)
          returning descricao, tipo, to_char(vencimento, 'YYYY-MM-DD') as vencimento, responsavel_id`,
        [l.lancamento_id, vencido],
      );
      const x = m.rows[0];
      if (!x) return;
      avisados++;
      const ativo = x.responsavel_id
        ? await c.query(
            "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
            [x.responsavel_id],
          )
        : null;
      const quem = ativo?.rowCount ? [x.responsavel_id as string] : await quemCuidaDoFinanceiro(c);
      const conta = x.tipo === "despesa" ? "A conta a pagar" : "A conta a receber";
      const texto = vencido
        ? `${conta} "${x.descricao}" venceu em ${dataBr(x.vencimento)} e ainda não tem baixa.`
        : `${conta} "${x.descricao}" vence em ${dataBr(x.vencimento)}.`;
      for (const pessoaId of quem)
        await criarAviso(c, {
          pessoaId,
          tipo: vencido ? "lancamento_vencido" : "lancamento_vencendo",
          texto,
          link: x.tipo === "despesa" ? "/financeiro/a-pagar" : "/financeiro/a-receber",
        });
    });
  }
  return avisados;
}

/** Gera os meses que faltam das repetições ativas. Devolve quantos lançamentos foram gerados. */
export async function gerarRepeticoes(poolApp: pg.Pool, agora = new Date()): Promise<number> {
  const r = await poolApp.query<{ empresa_id: string; repeticao_id: string }>(
    "select * from repeticoes_para_gerar($1)",
    [agora],
  );
  let gerados = 0;
  for (const l of r.rows)
    await comEmpresa(poolApp, l.empresa_id, async (c) => {
      gerados += (await gerarRepeticao(c, l.repeticao_id, await hojeNaEmpresa(c, agora))).length;
    });
  return gerados;
}

/** Para a rotina dos contratos: o Asaas (a cobrança de cada período) e a fila de envio das mensagens. */
export interface OpcoesDaRotinaDosContratos {
  pagamentos?: ServicosDeCobranca | null;
  /** `segundos`: quanto a mensagem espera antes de sair (o silêncio da cobrança). */
  enviar?: (empresaId: string, mensagemId: string, segundos?: number) => Promise<void>;
}

/**
 * Lança os períodos dos contratos ativos que chegaram à antecedência (com a cobrança, se o Asaas estiver ligado) e
 * confere o reajuste do ano. Devolve quantos lançamentos foram gerados.
 */
export async function gerarContratos(
  poolApp: pg.Pool,
  agora = new Date(),
  opcoes: OpcoesDaRotinaDosContratos = {},
): Promise<number> {
  const r = await poolApp.query<{ empresa_id: string; contrato_id: string }>(
    "select * from contratos_para_gerar($1)",
    [agora],
  );
  let gerados = 0;
  for (const l of r.rows) {
    const cobrar = opcoes.pagamentos ? { servicos: opcoes.pagamentos, empresaId: l.empresa_id } : null;
    const feito = await comEmpresa(poolApp, l.empresa_id, async (c) => {
      const f = await gerarPeriodos(c, l.contrato_id, await hojeNaEmpresa(c, agora), cobrar);
      // M10-14: no silêncio da cobrança, a mensagem da fatura espera o fim dele para sair pelo WhatsApp.
      return { ...f, espera: f.mensagens.length ? await esperaDoSilencio(c, agora) : 0 };
    });
    gerados += feito.ids.length;
    for (const m of feito.mensagens) await opcoes.enviar?.(l.empresa_id, m, feito.espera);
  }
  return gerados;
}

/** O aviso de 30 dias antes do fim da vigência de cada contrato. Devolve quantos foram avisados. */
export async function avisarFimDosContratos(poolApp: pg.Pool, agora = new Date()): Promise<number> {
  const r = await poolApp.query<{ empresa_id: string; contrato_id: string }>(
    "select * from contratos_para_avisar($1)",
    [agora],
  );
  let avisados = 0;
  for (const l of r.rows)
    if (await comEmpresa(poolApp, l.empresa_id, (c) => avisarFimDoContrato(c, l.contrato_id))) avisados++;
  return avisados;
}
