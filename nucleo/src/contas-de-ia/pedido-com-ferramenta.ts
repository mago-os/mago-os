/**
 * Um pedido curto ao modelo, que responde chamando uma ferramenta só (a triagem do chamado, as sugestões de vendas).
 * Funciona com qualquer conta que o administrador cadastrou (decisão 0117): pela chave de API ou pelo plano de
 * assinatura. O plano da Anthropic roda pelo Claude Code oficial, como os agentes internos (decisão 0024); os outros
 * provedores, pela conversa direta. Como no motor dos agentes, o login renovado do ChatGPT volta ao cofre e o limite
 * do plano marca a conta.
 */
import type pg from "pg";
import { comEmpresa } from "../empresa.ts";
import type { RodarClaudeCode } from "./claude-code.ts";
import type { Cofre } from "./cofre.ts";
import { ErroDoModelo, type FerramentaParaModelo, type ImagemParaOModelo, type Modelos } from "./conversa.ts";
import { type AcessoAoProvedor, finalDaCredencial } from "./provedores.ts";
import { guardarCredencialRenovada, marcarLimiteDoPlano } from "./servico.ts";

export interface MeiosDoModelo {
  modelos: Modelos;
  /** Sem ele (neste servidor ou no teste), o plano da Anthropic não roda. */
  claudeCode?: RodarClaudeCode | null;
}

export interface PedidoComFerramenta {
  modelo: string;
  sistema: string;
  texto: string;
  /** As imagens que vão junto (M12-10): a descrição de uma foto e o "Sugerir descrição" das mídias. */
  imagens?: ImagemParaOModelo[];
  ferramenta: FerramentaParaModelo;
  maximoDeTokens: number;
}

export interface RespostaComFerramenta {
  /** A entrada da ferramenta que o modelo chamou, ou nada. */
  entrada: unknown;
  tokens: { entrada: number; saida: number; cache: number };
}

/** A conta usada, para guardar o login renovado e marcar o limite do plano. */
export interface ContaDoPedido {
  poolApp: pg.Pool;
  empresaId: string;
  cofre: Cofre;
  contaId: string;
  /** A chave cifrada lida antes do pedido (só troca se ainda for ela). */
  cifrada: Buffer;
}

/** O tempo de um pedido curto pelo Claude Code (sobe o processo, uma ou duas rodadas). */
const TEMPO_PELO_CLAUDE_CODE_MS = 120_000;

/** O plano da Anthropic só roda pelo Claude Code; o resto vai direto ao provedor. */
export function rodaPeloClaudeCode(acesso: Pick<AcessoAoProvedor, "provedor" | "credencial">): boolean {
  return acesso.provedor === "anthropic" && acesso.credencial === "assinatura";
}

async function guardarRenovada(conta: ContaDoPedido, acesso: AcessoAoProvedor, nova: string): Promise<void> {
  await comEmpresa(conta.poolApp, conta.empresaId, async (c) =>
    guardarCredencialRenovada(
      c,
      conta.contaId,
      conta.cifrada,
      await conta.cofre.guardarChaveDeIa(c, conta.empresaId, conta.contaId, nova),
      finalDaCredencial(acesso.provedor, nova),
    ),
  );
}

async function pedir(
  meios: MeiosDoModelo,
  acesso: AcessoAoProvedor,
  p: PedidoComFerramenta,
): Promise<RespostaComFerramenta & { credencialNova?: string }> {
  if (rodaPeloClaudeCode(acesso)) {
    if (!meios.claudeCode)
      throw new ErroDoModelo(
        "O Claude Code não está disponível neste servidor para usar o plano de assinatura.",
      );
    let entrada: unknown;
    const r = await meios.claudeCode({
      token: acesso.chave,
      modelo: p.modelo,
      sistema: `${p.sistema} Responda só chamando a ferramenta ${p.ferramenta.nome}, uma vez.`,
      prompt: p.texto,
      ...(p.imagens?.length ? { imagens: p.imagens } : {}),
      ferramentas: [p.ferramenta],
      executar: async (nome, e) => {
        if (nome !== p.ferramenta.nome) return { texto: "Ferramenta desconhecida.", erro: true };
        if (entrada === undefined) entrada = e;
        return { texto: "Registrado. Pode terminar.", erro: false };
      },
      maximoDeRodadas: 3,
      tempoMaximoMs: TEMPO_PELO_CLAUDE_CODE_MS,
    });
    return { entrada, tokens: r.tokens };
  }
  const r = await meios.modelos.conversar(acesso, {
    modelo: p.modelo,
    sistema: p.sistema,
    partes: [{ papel: "usuario", texto: p.texto, ...(p.imagens?.length ? { imagens: p.imagens } : {}) }],
    ferramentas: [p.ferramenta],
    maximoDeTokens: p.maximoDeTokens,
  });
  return {
    entrada: r.chamadas.find((x) => x.nome === p.ferramenta.nome)?.entrada,
    tokens: r.tokens,
    ...(r.credencialNova ? { credencialNova: r.credencialNova } : {}),
  };
}

/** Pede ao modelo da conta, cuidando do login renovado e do limite do plano. As falhas voltam como ErroDoModelo. */
export async function pedirComFerramenta(
  meios: MeiosDoModelo,
  acesso: AcessoAoProvedor,
  conta: ContaDoPedido,
  p: PedidoComFerramenta,
): Promise<RespostaComFerramenta> {
  try {
    const r = await pedir(meios, acesso, p);
    if (r.credencialNova) await guardarRenovada(conta, acesso, r.credencialNova);
    return { entrada: r.entrada, tokens: r.tokens };
  } catch (erro) {
    if (erro instanceof ErroDoModelo) {
      if (erro.credencialNova) await guardarRenovada(conta, acesso, erro.credencialNova);
      if (erro.limiteAte) {
        const ate = erro.limiteAte;
        await comEmpresa(conta.poolApp, conta.empresaId, (c) => marcarLimiteDoPlano(c, conta.contaId, ate));
      }
    }
    throw erro;
  }
}
