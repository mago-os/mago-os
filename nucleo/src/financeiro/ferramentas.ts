/**
 * Ferramentas da base do financeiro para os agentes (M10-01, regra 12, decisão 0084): listar o plano de contas e as
 * contas, só leitura, executam. As de ação (lançar despesa e receita) chegam com os lançamentos, na M10-02;
 * configurar o financeiro não vira ferramenta. As mesmas para os internos (com a permissão de quem pediu e a do
 * responsável pelo agente) e para o MCP (com a do responsável pelo agente externo). Os dados sensíveis das contas só
 * vão se todos que limitam o agente podem vê-los.
 */
import { conferir, FiltroDoFinanceiro } from "@mago-os/contratos";
import type pg from "pg";
import { comEmpresa } from "../empresa.ts";
import type { PermissoesNaEmpresa } from "../permissoes/verificar.ts";
import { listarCategorias, listarCentrosDeCusto, listarContas, RecusaDoFinanceiro } from "./servico.ts";

export const FERRAMENTAS_DO_FINANCEIRO = [
  "listar_categorias_financeiras",
  "listar_contas_financeiras",
] as const;
export type FerramentaDoFinanceiro = (typeof FERRAMENTAS_DO_FINANCEIRO)[number];

export const eFerramentaDoFinanceiro = (nome: string): nome is FerramentaDoFinanceiro =>
  (FERRAMENTAS_DO_FINANCEIRO as readonly string[]).includes(nome);

/** A pessoa pode ver o financeiro (qualquer alcance de "ver"). */
export const podeVerOFinanceiro = (p: PermissoesNaEmpresa) =>
  (p.modulos.get("financeiro")?.acoes.ver ?? "nada") !== "nada";

export interface ContextoDoFinanceiro {
  poolApp: pg.Pool;
  empresaId: string;
  /** As permissões de todos que limitam o agente (vale o menor). */
  permissoes: PermissoesNaEmpresa[];
}

export async function executarFerramentaDoFinanceiro(
  ctx: ContextoDoFinanceiro,
  nome: FerramentaDoFinanceiro,
  entrada: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (ctx.permissoes.length === 0 || !ctx.permissoes.every(podeVerOFinanceiro))
    throw new RecusaDoFinanceiro("Quem você atende não pode ver o financeiro.");
  const verSensiveis = ctx.permissoes.every((p) => p.modulos.get("financeiro")?.verSensiveis === true);
  const r = conferir(FiltroDoFinanceiro, entrada);
  if (!r.ok)
    throw new RecusaDoFinanceiro(
      `Confira ${r.problemas[0]?.caminho || "o pedido"}: ${r.problemas[0]?.mensagem}.`,
    );
  const { tipo: _tipo, ...semTipo } = r.valor;
  return comEmpresa(ctx.poolApp, ctx.empresaId, async (c) => {
    switch (nome) {
      case "listar_categorias_financeiras":
        return {
          categorias: await listarCategorias(c, r.valor),
          centrosDeCusto: await listarCentrosDeCusto(c, semTipo),
        };
      case "listar_contas_financeiras":
        return { contas: await listarContas(c, verSensiveis, semTipo) };
    }
  });
}
