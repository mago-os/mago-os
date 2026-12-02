/**
 * Ferramentas dos negócios para os agentes (M9-04, regra 12, decisão 0072): listar, ver, cadastrar, mudar e mover
 * entre etapas abertas executam; fechar (ganho ou perdido) pede aprovação por padrão (a regra é conferida antes de
 * chegar aqui). As mesmas para os internos e para o MCP, com o alcance de todos que limitam o agente.
 */
import {
  conferir,
  conferirPedidoDeMudarNegocio,
  conferirPedidoDeNegocio,
  type FiltroDeNegocios,
  PedidoDeMoverNegocio,
} from "@mago-os/contratos";
import type pg from "pg";
import { auditar, type DadosDoEvento } from "../auditoria/registrar.ts";
import type { QuemOlhaContatos } from "../contatos/servico.ts";
import { comEmpresa } from "../empresa.ts";
import {
  type AcaoEmVendas,
  type AutorDoNegocio,
  buscarNegocio,
  criarNegocio,
  etapaDeFechamento,
  listarNegocios,
  type Movimento,
  moverNegocio,
  mudarNegocio,
  naoAlcanca,
  type QuemOlhaNegocios,
  RecusaDeVendas,
} from "./servico.ts";

export const FERRAMENTAS_DE_VENDAS = [
  "listar_negocios",
  "ver_negocio",
  "criar_negocio",
  "atualizar_negocio",
  "mover_negocio",
  "fechar_negocio",
] as const;
export type FerramentaDeVendas = (typeof FERRAMENTAS_DE_VENDAS)[number];

export const eFerramentaDeVendas = (nome: string): nome is FerramentaDeVendas =>
  (FERRAMENTAS_DE_VENDAS as readonly string[]).includes(nome);

export interface ContextoDeVendas {
  poolApp: pg.Pool;
  empresaId: string;
  agenteId: string;
  /** Em nome de quem o agente age (quem pediu; no MCP, o responsável pelo agente). */
  autorId: string | null;
  olham: (acao: AcaoEmVendas) => QuemOlhaNegocios[];
  /** Quem olha os contatos (o negócio só nasce para um contato que todos veem). */
  olhamContatos?: QuemOlhaContatos[];
  limiteDaLista: number;
  origem: DadosDoEvento["origem"];
  rastreio: string | null;
  detalhes: Record<string, unknown>;
  log: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
}

/** Os eventos de auditoria de um movimento de etapa. */
export function acaoDoMovimento(m: Movimento): string {
  return m.tipo === "ganhou"
    ? "negocio.ganhou"
    : m.tipo === "perdeu"
      ? "negocio.perdeu"
      : m.tipo === "reabriu"
        ? "negocio.reabriu"
        : "negocio.moveu";
}

export async function executarFerramentaDeVendas(
  ctx: ContextoDeVendas,
  nome: FerramentaDeVendas,
  entrada: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const naEmpresa = <T>(trabalho: (c: pg.PoolClient) => Promise<T>) =>
    comEmpresa(ctx.poolApp, ctx.empresaId, trabalho);
  const ver = ctx.olham("ver");
  if (naoAlcanca(ver)) throw new RecusaDeVendas("Quem você atende não pode ver os negócios.");
  const autor: AutorDoNegocio = { pessoaId: ctx.autorId, agenteId: ctx.agenteId };
  const registrar = (acao: string, id: string, detalhes: Record<string, unknown>) =>
    auditar(
      ctx.poolApp,
      {
        empresaId: ctx.empresaId,
        ator: { tipo: "agente", agenteId: ctx.agenteId },
        acao,
        alvo: { tipo: "negocio", id },
        origem: ctx.origem,
        rastreio: ctx.rastreio,
        detalhes: { ...ctx.detalhes, ...detalhes },
      },
      ctx.log,
    );
  const editar = () => {
    const olham = ctx.olham("editar");
    if (naoAlcanca(olham)) throw new RecusaDeVendas("Quem você atende não pode mudar negócios.");
    return [...olham, ...ver];
  };

  switch (nome) {
    case "listar_negocios":
      return {
        negocios: await naEmpresa((c) =>
          listarNegocios(c, ver, entrada as FiltroDeNegocios, ctx.limiteDaLista),
        ),
      };
    case "ver_negocio": {
      const negocio = await naEmpresa((c) => buscarNegocio(c, ver, entrada.negocioId as string));
      if (!negocio) throw new RecusaDeVendas("Negócio não encontrado entre os que você alcança.");
      return { negocio };
    }
    case "criar_negocio": {
      const criar = ctx.olham("criar");
      if (naoAlcanca(criar)) throw new RecusaDeVendas("Quem você atende não pode cadastrar negócios.");
      const r = conferirPedidoDeNegocio(entrada);
      if (!r.ok) throw new RecusaDeVendas(`Confira: ${r.problemas[0]?.mensagem ?? "os campos"}.`);
      const negocio = await naEmpresa((c) =>
        criarNegocio(c, criar, autor, r.valor, "agente", null, ctx.olhamContatos ?? null),
      );
      await registrar("negocio.criou", negocio.id, { origem: "agente" });
      return { negocio };
    }
    case "atualizar_negocio": {
      const olham = editar();
      const r = conferirPedidoDeMudarNegocio(entrada.mudancas);
      if (!r.ok) throw new RecusaDeVendas(`Confira: ${r.problemas[0]?.mensagem ?? "os campos"}.`);
      const feito = await naEmpresa((c) =>
        mudarNegocio(c, olham, autor, entrada.negocioId as string, r.valor),
      );
      if (!feito) throw new RecusaDeVendas("Negócio não encontrado entre os que você pode mudar.");
      if (feito.campos.length > 0)
        await registrar("negocio.mudou", feito.negocio.id, { campos: feito.campos });
      return { negocio: feito.negocio };
    }
    case "mover_negocio":
    case "fechar_negocio": {
      const olham = editar();
      const id = entrada.negocioId as string;
      const feito = await naEmpresa(async (c) => {
        const atual = await buscarNegocio(c, olham, id);
        if (!atual) return null;
        const pedido =
          nome === "mover_negocio"
            ? { etapaId: entrada.etapaId }
            : {
                etapaId: await etapaDeFechamento(c, atual.funilId, entrada.resultado as "ganho" | "perdido"),
                ...(entrada.motivoDaPerdaId ? { motivoDaPerdaId: entrada.motivoDaPerdaId } : {}),
                ...(entrada.observacao ? { observacao: entrada.observacao } : {}),
              };
        const r = conferir(PedidoDeMoverNegocio, pedido);
        if (!r.ok) throw new RecusaDeVendas(`Confira: ${r.problemas[0]?.mensagem ?? "os campos"}.`);
        return moverNegocio(c, olham, autor, id, r.valor, nome === "mover_negocio");
      });
      if (!feito) throw new RecusaDeVendas("Negócio não encontrado entre os que você pode mudar.");
      if (feito.deEtapaId !== feito.paraEtapaId)
        await registrar(acaoDoMovimento(feito), id, {
          deEtapaId: feito.deEtapaId,
          paraEtapaId: feito.paraEtapaId,
          ...(feito.negocio.motivoDaPerda ? { motivoDaPerdaId: feito.negocio.motivoDaPerda.id } : {}),
        });
      return { negocio: feito.negocio };
    }
  }
}
