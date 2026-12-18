/**
 * O MCP completo (M12-11, decisão 0129): o que o agente externo pode usar ("descobrir ações"), a lista de
 * ferramentas que o servidor mostra a ele e os pedidos de aprovação dele.
 *
 * "Pode usar" é: a regra da ação para o agente não está em "Bloqueado" e a pessoa responsável pelo agente tem a
 * permissão do módulo que a ação pede (declarada no contrato, em PERMISSAO_DAS_FERRAMENTAS). A conferência que cada
 * ferramenta faz por dentro continua igual: isto serve para o agente ver só o que vai dar certo.
 */
import {
  AREAS_DAS_ACOES,
  type AreaDaAcao,
  FERRAMENTAS_MCP,
  FERRAMENTAS_QUE_NAO_SE_EXECUTAM,
  type ListaDeFerramentas,
  type ModoDeAcao,
  NOMES_DAS_AREAS_DAS_ACOES,
  PERMISSAO_DAS_FERRAMENTAS,
  type SituacaoDaAprovacao,
} from "@mago-os/contratos";
import type pg from "pg";
import { listarRegras } from "../agentes/regras.ts";
import { comEmpresa } from "../empresa.ts";
import { catalogoDeModulos } from "../permissoes/modulos.ts";
import { permissoesNaEmpresa } from "../permissoes/verificar.ts";

export interface AcaoLiberada {
  nome: string;
  descricao: string;
  area: AreaDaAcao;
  modo: ModoDeAcao;
  entrada: Record<string, unknown>;
}

/** As ações que o agente externo pode usar agora, na ordem do contrato (sem descobrir e executar). */
export async function acoesLiberadas(
  poolApp: pg.Pool,
  agente: { empresaId: string; agenteId: string },
): Promise<AcaoLiberada[]> {
  const { regras, responsavelId } = await comEmpresa(poolApp, agente.empresaId, async (c) => {
    const r = await c.query<{ responsavel_id: string }>(
      "select responsavel_id from agentes where id = $1 and empresa_id = empresa_ativa()",
      [agente.agenteId],
    );
    return {
      regras: await listarRegras(c, { id: agente.agenteId, tipo: "externo" }),
      responsavelId: r.rows[0]?.responsavel_id ?? null,
    };
  });
  // Sem responsável ativo, só as que não pedem permissão de módulo (as tarefas, as instruções e a memória dele).
  const permissoes = responsavelId
    ? await permissoesNaEmpresa(poolApp, responsavelId, agente.empresaId, catalogoDeModulos())
    : null;
  const porAcao = new Map(regras.map((r) => [r.acao, r]));
  const fora = FERRAMENTAS_QUE_NAO_SE_EXECUTAM as readonly string[];
  return FERRAMENTAS_MCP.flatMap((f) => {
    if (fora.includes(f.nome)) return [];
    const regra = porAcao.get(f.nome);
    if (!regra || regra.modo === "bloqueado") return [];
    const precisa = PERMISSAO_DAS_FERRAMENTAS[f.nome];
    if (precisa) {
      const alcance = permissoes?.modulos.get(precisa.modulo)?.acoes[precisa.acao] ?? "nada";
      if (alcance === "nada") return [];
    }
    return [
      {
        nome: f.nome,
        descricao: f.descricao,
        area: regra.area,
        modo: regra.modo,
        entrada: f.entrada as unknown as Record<string, unknown>,
      },
    ];
  });
}

/** A resposta de descobrir_acoes: sem área, as áreas com quantas ações; com área, as ações dela. */
export async function descobrirAcoes(
  poolApp: pg.Pool,
  agente: { empresaId: string; agenteId: string },
  area: AreaDaAcao | undefined,
): Promise<Record<string, unknown>> {
  const liberadas = await acoesLiberadas(poolApp, agente);
  if (area) return { acoes: liberadas.filter((a) => a.area === area) };
  return {
    areas: AREAS_DAS_ACOES.map((a) => ({
      area: a,
      nome: NOMES_DAS_AREAS_DAS_ACOES[a],
      acoes: liberadas.filter((x) => x.area === a).length,
    })).filter((a) => a.acoes > 0),
  };
}

/** O que o servidor MCP lista para o agente (M12-11). Agente sem a linha (não deveria acontecer): só as essenciais. */
export async function listaDoAgente(
  poolApp: pg.Pool,
  agente: { empresaId: string; agenteId: string },
): Promise<ListaDeFerramentas> {
  const r = await comEmpresa(poolApp, agente.empresaId, (c) =>
    c.query<{ lista_de_ferramentas: ListaDeFerramentas }>(
      "select lista_de_ferramentas from agentes where id = $1 and empresa_id = empresa_ativa()",
      [agente.agenteId],
    ),
  );
  return r.rows[0]?.lista_de_ferramentas ?? "essenciais";
}

/** Os pedidos de aprovação do próprio agente nos últimos 7 dias, do mais novo para o mais antigo (até 50). */
export async function minhasAprovacoes(
  c: pg.PoolClient,
  agenteId: string,
  situacao: SituacaoDaAprovacao | null,
): Promise<Record<string, unknown>[]> {
  const r = await c.query<{
    id: string;
    acao: string;
    resumo: string;
    situacao: SituacaoDaAprovacao;
    tarefa_id: string | null;
    observacao: string | null;
    resultado: unknown;
    criada_em: Date;
    decidida_em: Date | null;
  }>(
    `select id, acao, resumo, situacao, tarefa_id, observacao, resultado, criada_em, decidida_em
       from aprovacoes
      where empresa_id = empresa_ativa() and agente_id = $1 and criada_em > now() - interval '7 days'
        and ($2::text is null or situacao = $2)
      order by criada_em desc limit 50`,
    [agenteId, situacao],
  );
  return r.rows.map((l) => ({
    id: l.id,
    acao: l.acao,
    resumo: l.resumo,
    situacao: l.situacao,
    tarefaId: l.tarefa_id,
    observacao: l.observacao,
    // O resultado só quando a ação aprovada rodou (aprovada); nas outras, nulo.
    resultado: l.situacao === "aprovada" ? (l.resultado ?? null) : null,
    criadaEm: l.criada_em.toISOString(),
    decididaEm: l.decidida_em ? l.decidida_em.toISOString() : null,
  }));
}
