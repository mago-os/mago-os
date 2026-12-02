/**
 * Ferramentas do catálogo para os agentes (M9-03, regra 12, decisão 0071): procurar e ver executam; cadastrar e mudar
 * item pedem aprovação por padrão (a regra é conferida antes de chegar aqui). As mesmas para os internos (com a
 * permissão de quem pediu e a do responsável pelo agente) e para o MCP (com a do responsável pelo agente externo).
 */
import {
  conferirPedidoDeItemDoCatalogo,
  conferirPedidoDeMudarItemDoCatalogo,
  type FiltroDoCatalogo,
} from "@mago-os/contratos";
import type pg from "pg";
import { auditar, type DadosDoEvento } from "../auditoria/registrar.ts";
import { comEmpresa } from "../empresa.ts";
import type { PermissoesNaEmpresa } from "../permissoes/verificar.ts";
import {
  buscarItem,
  buscarPacote,
  criarItem,
  listarCatalogo,
  mudarItem,
  RecusaDoCatalogo,
} from "./servico.ts";

export const FERRAMENTAS_DO_CATALOGO = [
  "procurar_no_catalogo",
  "ver_item_do_catalogo",
  "criar_item_do_catalogo",
  "atualizar_item_do_catalogo",
] as const;
export type FerramentaDoCatalogo = (typeof FERRAMENTAS_DO_CATALOGO)[number];

export const eFerramentaDoCatalogo = (nome: string): nome is FerramentaDoCatalogo =>
  (FERRAMENTAS_DO_CATALOGO as readonly string[]).includes(nome);

/** A pessoa pode fazer a ação no catálogo (o alcance é tudo ou nada). */
export const podeNoCatalogo = (p: PermissoesNaEmpresa, acao: "ver" | "criar" | "editar") =>
  (p.modulos.get("catalogo")?.acoes[acao] ?? "nada") !== "nada";

export interface ContextoDoCatalogo {
  poolApp: pg.Pool;
  empresaId: string;
  agenteId: string;
  /** Em nome de quem o agente cadastra (quem pediu; no MCP, o responsável pelo agente). */
  autorId: string | null;
  /** As permissões de todos que limitam o agente (vale o menor). */
  permissoes: PermissoesNaEmpresa[];
  limiteDaLista: number;
  origem: DadosDoEvento["origem"];
  rastreio: string | null;
  detalhes: Record<string, unknown>;
  log: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
}

export async function executarFerramentaDoCatalogo(
  ctx: ContextoDoCatalogo,
  nome: FerramentaDoCatalogo,
  entrada: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const naEmpresa = <T>(trabalho: (c: pg.PoolClient) => Promise<T>) =>
    comEmpresa(ctx.poolApp, ctx.empresaId, trabalho);
  const pode = (acao: "ver" | "criar" | "editar") => ctx.permissoes.every((p) => podeNoCatalogo(p, acao));
  if (!pode("ver")) throw new RecusaDoCatalogo("Quem você atende não pode ver o catálogo.");
  const registrar = (acao: string, id: string, detalhes: Record<string, unknown>) =>
    auditar(
      ctx.poolApp,
      {
        empresaId: ctx.empresaId,
        ator: { tipo: "agente", agenteId: ctx.agenteId },
        acao,
        alvo: { tipo: "item_do_catalogo", id },
        origem: ctx.origem,
        rastreio: ctx.rastreio,
        detalhes: { ...ctx.detalhes, ...detalhes },
      },
      ctx.log,
    );

  switch (nome) {
    case "procurar_no_catalogo":
      return {
        itens: await naEmpresa((c) => listarCatalogo(c, entrada as FiltroDoCatalogo, ctx.limiteDaLista)),
      };
    case "ver_item_do_catalogo": {
      const id = entrada.id as string;
      const feito = await naEmpresa(async (c) => {
        const item = await buscarItem(c, id);
        if (item) return { item };
        const pacote = await buscarPacote(c, id);
        return pacote ? { pacote } : null;
      });
      if (!feito) throw new RecusaDoCatalogo("Item não encontrado no catálogo.");
      return feito;
    }
    case "criar_item_do_catalogo": {
      if (!pode("criar")) throw new RecusaDoCatalogo("Quem você atende não pode cadastrar no catálogo.");
      const r = conferirPedidoDeItemDoCatalogo(entrada);
      if (!r.ok) throw new RecusaDoCatalogo(`Confira: ${r.problemas[0]?.mensagem ?? "os campos"}.`);
      const item = await naEmpresa((c) =>
        criarItem(c, { pessoaId: ctx.autorId, agenteId: ctx.agenteId }, r.valor),
      );
      await registrar("catalogo.criou", item.id, { tipo: item.tipo });
      return { item };
    }
    case "atualizar_item_do_catalogo": {
      if (!pode("editar")) throw new RecusaDoCatalogo("Quem você atende não pode mudar o catálogo.");
      const id = entrada.id as string;
      const r = conferirPedidoDeMudarItemDoCatalogo(entrada.mudancas);
      if (!r.ok) throw new RecusaDoCatalogo(`Confira: ${r.problemas[0]?.mensagem ?? "os campos"}.`);
      const feito = await naEmpresa((c) => mudarItem(c, id, r.valor));
      if (!feito) throw new RecusaDoCatalogo("Item não encontrado no catálogo.");
      await registrarMudanca(registrar, id, feito);
      return { item: feito.item };
    }
  }
}

/** Os eventos de uma mudança: arquivar à parte, e o preço com o antes e o depois. */
export async function registrarMudanca(
  registrar: (acao: string, id: string, detalhes: Record<string, unknown>) => Promise<unknown>,
  id: string,
  feito: { item: { situacao: string; precoCentavos: number }; campos: string[]; precoAntes: number },
) {
  if (feito.campos.includes("situacao"))
    await registrar(
      feito.item.situacao === "arquivado" ? "catalogo.arquivou" : "catalogo.desarquivou",
      id,
      {},
    );
  const outros = feito.campos.filter((x) => x !== "situacao");
  if (outros.length > 0)
    await registrar("catalogo.mudou", id, {
      campos: outros,
      ...(outros.includes("precoCentavos")
        ? { precoAntes: feito.precoAntes, precoDepois: feito.item.precoCentavos }
        : {}),
    });
}
