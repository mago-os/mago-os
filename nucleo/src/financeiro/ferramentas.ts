/**
 * Ferramentas do financeiro para os agentes (regra 12):
 * - M10-01 (decisão 0084): listar o plano de contas e as contas, só leitura;
 * - M10-02 (decisão 0085): listar e ver lançamentos, e lançar despesa e receita (criam em aberto). Dar baixa,
 *   estornar e cancelar ficam com as pessoas;
 * - M10-03 (decisão 0086): ver o fluxo de caixa e os saldos, só se todos que limitam o agente veem os dados
 *   sensíveis. Transferir fica com as pessoas;
 * - M10-05 (decisão 0088): ver as cobranças de um lançamento e gerar a cobrança no gateway (com o alcance de "editar",
 *   e a regra pede a aprovação de uma pessoa antes, decisão D);
 * - M10-07 (decisão 0090): listar e ver os contratos recorrentes, só leitura;
 * - M10-12 (decisão 0095): listar e decidir reembolsos e dar baixa ficam em agentes.ts, só para os internos, com as
 *   travas e o teto da empresa.
 * As mesmas para os internos (com a permissão de quem pediu e a do responsável pelo agente) e para o MCP (com a do
 * responsável pelo agente externo): vale o menor alcance. Os dados sensíveis das contas só vão se todos que limitam o
 * agente podem vê-los.
 */
import {
  type Alcance,
  conferir,
  conferirPedidoDeLancamento,
  EntradaDeListarContratos,
  FiltroDeLancamentos,
  FiltroDoFinanceiro,
  FiltroDoFluxoDeCaixa,
  Id,
  PedidoDeCobrancaDoAgente,
} from "@mago-os/contratos";
import type pg from "pg";
import { auditar, type DadosDoEvento } from "../auditoria/registrar.ts";
import { comEmpresa } from "../empresa.ts";
import { filtroDoAlcance } from "../permissoes/calcular.ts";
import type { PermissoesNaEmpresa } from "../permissoes/verificar.ts";
import { gerarCobranca, listarCobrancas, type ServicosDeCobranca } from "./cobrancas.ts";
import { listarContratos, verContrato } from "./contratos.ts";
import { calcularFluxoDeCaixa } from "./fluxo.ts";
import {
  buscarLancamento,
  criarLancamento,
  hojeNaEmpresa,
  listarLancamentos,
  verLancamento,
} from "./lancamentos.ts";
import { listarCategorias, listarCentrosDeCusto, listarContas, RecusaDoFinanceiro } from "./servico.ts";

export const FERRAMENTAS_DO_FINANCEIRO = [
  "listar_categorias_financeiras",
  "listar_contas_financeiras",
  "ver_fluxo_de_caixa",
  "listar_lancamentos",
  "ver_lancamento",
  "lancar_despesa",
  "lancar_receita",
  "ver_cobranca",
  "criar_cobranca",
  "listar_contratos",
  "ver_contrato",
] as const;
export type FerramentaDoFinanceiro = (typeof FERRAMENTAS_DO_FINANCEIRO)[number];

export const eFerramentaDoFinanceiro = (nome: string): nome is FerramentaDoFinanceiro =>
  (FERRAMENTAS_DO_FINANCEIRO as readonly string[]).includes(nome);

/** A pessoa pode ver o financeiro (qualquer alcance de "ver"). */
export const podeVerOFinanceiro = (p: PermissoesNaEmpresa) =>
  (p.modulos.get("financeiro")?.acoes.ver ?? "nada") !== "nada";

const ORDEM: Record<Alcance, number> = { nada: 0, meus: 1, equipe: 2, tudo: 3 };

/** O menor alcance da ação entre todos que limitam o agente. */
export function menorAlcance(permissoes: PermissoesNaEmpresa[], acao: "ver" | "criar" | "editar"): Alcance {
  let menor: Alcance = "tudo";
  for (const p of permissoes) {
    const a = p.modulos.get("financeiro")?.acoes[acao] ?? "nada";
    if (ORDEM[a] < ORDEM[menor]) menor = a;
  }
  return permissoes.length ? menor : "nada";
}

export interface ContextoDoFinanceiro {
  poolApp: pg.Pool;
  empresaId: string;
  /** As permissões de todos que limitam o agente (vale o menor). */
  permissoes: PermissoesNaEmpresa[];
  /** Quem pediu (no MCP, o responsável pelo agente): o "meus" dos lançamentos e quem lança. */
  pessoaId?: string | null;
  agenteId?: string | null;
  origem?: DadosDoEvento["origem"];
  rastreio?: string | null;
  detalhes?: Record<string, unknown>;
  log?: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
  /** Cobranças (M10-05): o cofre e os conectores do gateway (sem eles, criar_cobranca recusa). */
  pagamentos?: ServicosDeCobranca | null;
}

const problema = (r: { problemas: { caminho: string; mensagem: string }[] }) =>
  new RecusaDoFinanceiro(`Confira ${r.problemas[0]?.caminho || "o pedido"}: ${r.problemas[0]?.mensagem}.`);

export async function executarFerramentaDoFinanceiro(
  ctx: ContextoDoFinanceiro,
  nome: FerramentaDoFinanceiro,
  entrada: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (ctx.permissoes.length === 0 || !ctx.permissoes.every(podeVerOFinanceiro))
    throw new RecusaDoFinanceiro("Quem você atende não pode ver o financeiro.");
  if (nome === "listar_categorias_financeiras" || nome === "listar_contas_financeiras")
    return listarCadastros(ctx, nome, entrada);
  if (nome === "ver_fluxo_de_caixa") {
    if (!ctx.permissoes.every((p) => p.modulos.get("financeiro")?.verSensiveis === true))
      throw new RecusaDoFinanceiro("Quem você atende não pode ver saldos nem o fluxo de caixa.");
    const r = conferir(FiltroDoFluxoDeCaixa, entrada);
    if (!r.ok) throw problema(r);
    return comEmpresa(ctx.poolApp, ctx.empresaId, async (c) => ({
      ...(await calcularFluxoDeCaixa(c, r.valor, await hojeNaEmpresa(c))),
    }));
  }
  const pessoaId = ctx.pessoaId;
  if (!pessoaId) throw new RecusaDoFinanceiro("Não sei em nome de quem você está agindo.");

  if (nome === "listar_lancamentos" || nome === "ver_lancamento") {
    const alcance = filtroDoAlcance(menorAlcance(ctx.permissoes, "ver"), pessoaId, ["financeiro"]);
    if (!alcance) throw new RecusaDoFinanceiro("Quem você atende não pode ver os lançamentos.");
    if (nome === "listar_lancamentos") {
      const r = conferir(FiltroDeLancamentos, entrada);
      if (!r.ok) throw problema(r);
      return comEmpresa(ctx.poolApp, ctx.empresaId, async (c) => {
        const { lancamentos, totais } = await listarLancamentos(
          c,
          r.valor,
          alcance,
          await hojeNaEmpresa(c),
          100,
        );
        return { lancamentos, totais };
      });
    }
    const id = entrada.id;
    if (!conferir(Id, id).ok) throw new RecusaDoFinanceiro("Diga o id do lançamento.");
    const completo = await comEmpresa(ctx.poolApp, ctx.empresaId, async (c) =>
      verLancamento(c, id as string, alcance, await hojeNaEmpresa(c)),
    );
    if (!completo) throw new RecusaDoFinanceiro("Lançamento não encontrado entre os que você pode ver.");
    return completo;
  }

  if (nome === "ver_cobranca" || nome === "criar_cobranca") return cobrancas(ctx, pessoaId, nome, entrada);

  if (nome === "listar_contratos" || nome === "ver_contrato") {
    const alcance = filtroDoAlcance(menorAlcance(ctx.permissoes, "ver"), pessoaId, ["financeiro"]);
    if (!alcance) throw new RecusaDoFinanceiro("Quem você atende não pode ver os contratos.");
    if (nome === "listar_contratos") {
      const r = conferir(EntradaDeListarContratos, entrada);
      if (!r.ok) throw problema(r);
      return comEmpresa(ctx.poolApp, ctx.empresaId, async (c) => ({
        contratos: (await listarContratos(c, r.valor, alcance)).slice(0, 100),
      }));
    }
    if (!conferir(Id, entrada.contratoId).ok) throw new RecusaDoFinanceiro("Diga o id do contrato.");
    const visto = await comEmpresa(ctx.poolApp, ctx.empresaId, async (c) =>
      verContrato(c, entrada.contratoId as string, alcance, await hojeNaEmpresa(c)),
    );
    if (!visto) throw new RecusaDoFinanceiro("Contrato não encontrado entre os que você pode ver.");
    return visto;
  }

  // lancar_despesa e lancar_receita: criam em aberto, com a permissão de criar de todos que limitam o agente.
  if (menorAlcance(ctx.permissoes, "criar") === "nada")
    throw new RecusaDoFinanceiro("Quem você atende não pode lançar no financeiro.");
  const tipo = nome === "lancar_despesa" ? "despesa" : "receita";
  const r = conferirPedidoDeLancamento({ ...entrada, tipo });
  if (!r.ok) throw problema(r);
  const feito = await comEmpresa(ctx.poolApp, ctx.empresaId, async (c) => {
    const ids = await criarLancamento(
      c,
      { pessoaId, agenteId: ctx.agenteId ?? null },
      r.valor,
      await hojeNaEmpresa(c),
    );
    return {
      ids,
      lancamento: await buscarLancamento(c, ids[0] as string, { tipo: "tudo" }, await hojeNaEmpresa(c)),
    };
  });
  if (ctx.agenteId && ctx.origem && ctx.log)
    await auditar(
      ctx.poolApp,
      {
        empresaId: ctx.empresaId,
        ator: { tipo: "agente", agenteId: ctx.agenteId },
        acao: "financeiro.lancou",
        alvo: { tipo: "lancamento_financeiro", id: feito.ids[0] as string },
        origem: ctx.origem,
        rastreio: ctx.rastreio ?? null,
        detalhes: { ...ctx.detalhes, tipo, parcelas: feito.ids.length },
      },
      ctx.log,
    );
  return { lancamento: feito.lancamento, parcelas: feito.ids.length };
}

async function cobrancas(
  ctx: ContextoDoFinanceiro,
  pessoaId: string,
  nome: "ver_cobranca" | "criar_cobranca",
  entrada: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (nome === "ver_cobranca") {
    const alcance = filtroDoAlcance(menorAlcance(ctx.permissoes, "ver"), pessoaId, ["financeiro"]);
    if (!alcance) throw new RecusaDoFinanceiro("Quem você atende não pode ver os lançamentos.");
    if (!conferir(Id, entrada.lancamentoId).ok) throw new RecusaDoFinanceiro("Diga o id do lançamento.");
    const lista = await comEmpresa(ctx.poolApp, ctx.empresaId, async (c) =>
      (await buscarLancamento(c, entrada.lancamentoId as string, alcance, await hojeNaEmpresa(c)))
        ? listarCobrancas(c, entrada.lancamentoId as string)
        : null,
    );
    if (!lista) throw new RecusaDoFinanceiro("Lançamento não encontrado entre os que você pode ver.");
    return { cobrancas: lista };
  }
  const alcance = filtroDoAlcance(menorAlcance(ctx.permissoes, "editar"), pessoaId, ["financeiro"]);
  if (!alcance) throw new RecusaDoFinanceiro("Quem você atende não pode mexer nos lançamentos.");
  const r = conferir(PedidoDeCobrancaDoAgente, entrada);
  if (!r.ok) throw problema(r);
  const pagamentos = ctx.pagamentos;
  if (!pagamentos) throw new RecusaDoFinanceiro("As cobranças estão desligadas neste ambiente.");
  const cobranca = await comEmpresa(ctx.poolApp, ctx.empresaId, async (c) => {
    const hoje = await hojeNaEmpresa(c);
    const l = await buscarLancamento(c, r.valor.lancamentoId, alcance, hoje);
    if (!l) throw new RecusaDoFinanceiro("Lançamento não encontrado entre os que você pode mexer.");
    return gerarCobranca(
      c,
      pagamentos,
      ctx.empresaId,
      { pessoaId, agenteId: ctx.agenteId ?? null },
      l,
      { forma: r.valor.forma, vencimento: r.valor.vencimento },
      hoje,
    );
  });
  if (ctx.agenteId && ctx.origem && ctx.log)
    await auditar(
      ctx.poolApp,
      {
        empresaId: ctx.empresaId,
        ator: { tipo: "agente", agenteId: ctx.agenteId },
        acao: "financeiro.gerou_cobranca",
        alvo: { tipo: "lancamento_financeiro", id: r.valor.lancamentoId },
        origem: ctx.origem,
        rastreio: ctx.rastreio ?? null,
        detalhes: { ...ctx.detalhes, cobrancaId: cobranca.id, forma: cobranca.forma },
      },
      ctx.log,
    );
  return { cobranca };
}

async function listarCadastros(
  ctx: ContextoDoFinanceiro,
  nome: "listar_categorias_financeiras" | "listar_contas_financeiras",
  entrada: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const verSensiveis = ctx.permissoes.every((p) => p.modulos.get("financeiro")?.verSensiveis === true);
  const r = conferir(FiltroDoFinanceiro, entrada);
  if (!r.ok) throw problema(r);
  const { tipo: _tipo, ...semTipo } = r.valor;
  return comEmpresa(ctx.poolApp, ctx.empresaId, async (c) => {
    if (nome === "listar_categorias_financeiras")
      return {
        categorias: await listarCategorias(c, r.valor),
        centrosDeCusto: await listarCentrosDeCusto(c, semTipo),
      };
    return { contas: await listarContas(c, verSensiveis, semTipo) };
  });
}
