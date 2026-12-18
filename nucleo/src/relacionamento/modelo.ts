/**
 * O modelo que faz o trabalho da memória de relacionamento (M12-03, decisão 0122, pergunta F): o do agente que atende o
 * canal (ou o pedido), com os tetos de gasto dele; sem agente, o coordenador da empresa. Vale qualquer conta de IA,
 * plano de assinatura ou chave de API (regra 14), sempre pelo pedirComFerramenta.
 */
import type pg from "pg";
import type { RodarClaudeCode } from "../contas-de-ia/claude-code.ts";
import type { Cofre } from "../contas-de-ia/cofre.ts";
import type { Modelos } from "../contas-de-ia/conversa.ts";
import { type PedidoComFerramenta, pedirComFerramenta } from "../contas-de-ia/pedido-com-ferramenta.ts";
import { buscarConta, chaveCifradaDaConta, modelosDoAgente } from "../contas-de-ia/servico.ts";
import { conferirTetos, registrarConsumo } from "../custos/servico.ts";

export interface OpcoesDoRelacionamento {
  poolApp: pg.Pool;
  cofre: Cofre | null;
  modelos: Modelos;
  claudeCode?: RodarClaudeCode | null;
  log: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
}

/** Sem modelo, sem conta ou com o teto batido: o trabalho espera e a fila tenta de novo de hora em hora. */
export class SemModelo extends Error {
  override name = "SemModelo";
}

export type Tokens = { entrada: number; saida: number; cache: number };

export interface ModeloPronto {
  agenteId: string;
  /** Pede ao modelo, fora de transação (a resposta pode demorar). */
  pedir(p: Omit<PedidoComFerramenta, "modelo">): Promise<{ entrada: unknown; tokens: Tokens }>;
  /** Registra o consumo no agente (na transação de quem grava o resultado). Devolve o id do consumo. */
  registrar(c: pg.PoolClient, tokens: Tokens): Promise<string>;
}

/** Prepara o modelo do agente preferido (ativo) ou, sem ele, do coordenador (dentro de uma transação da empresa). */
export async function prepararModelo(
  o: OpcoesDoRelacionamento,
  c: pg.PoolClient,
  empresaId: string,
  agentePreferido: string | null,
): Promise<ModeloPronto> {
  const cofre = o.cofre;
  if (!cofre) throw new SemModelo("as contas de IA não estão ligadas neste servidor.");
  const ag = await c.query<{ id: string; nome: string; responsavel_id: string }>(
    `select id, nome, responsavel_id from agentes
      where empresa_id = empresa_ativa() and situacao = 'ativo'
        and (id = $1::uuid or (tipo = 'interno' and papel = 'coordenador'))
      order by id = $1::uuid desc nulls last limit 1`,
    [agentePreferido],
  );
  const agente = ag.rows[0];
  if (!agente) throw new SemModelo("nenhum agente ativo.");
  const modelos = await modelosDoAgente(c, agente.id);
  if (!modelos) throw new SemModelo(`o agente ${agente.nome} não tem um modelo de IA escolhido.`);
  const tetos = await conferirTetos(
    c,
    { id: agente.id, nome: agente.nome, responsavelId: agente.responsavel_id },
    { principal: modelos.principal.contaId, reserva: modelos.reserva?.contaId ?? null },
  );
  if (tetos.parar !== null) throw new SemModelo(tetos.parar);
  const m = tetos.usarReserva && modelos.reserva ? modelos.reserva : modelos.principal;
  const conta = await buscarConta(c, m.contaId);
  const cifrada = await chaveCifradaDaConta(c, m.contaId);
  if (!conta || !cifrada) throw new SemModelo("a conta de IA do agente não existe mais.");
  const chave = await cofre.abrirChaveDeIa(c, empresaId, m.contaId, cifrada);
  return {
    agenteId: agente.id,
    async pedir(p) {
      const resposta = await pedirComFerramenta(
        { modelos: o.modelos, claudeCode: o.claudeCode ?? null },
        { provedor: conta.provedor, credencial: conta.credencial, endereco: conta.endereco, chave },
        { poolApp: o.poolApp, empresaId, cofre, contaId: m.contaId, cifrada },
        { ...p, modelo: m.modelo },
      );
      return { entrada: resposta.entrada, tokens: resposta.tokens };
    },
    async registrar(cx, tokens) {
      return registrarConsumo(cx, {
        execucaoId: null,
        agenteId: agente.id,
        contaId: m.contaId,
        modelo: m.modelo,
        tokens,
      });
    },
  };
}
