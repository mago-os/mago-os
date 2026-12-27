/**
 * A conta da empresa que fala as respostas em áudio (M12-14, decisão 0132): uma principal e uma reserva (decisão 0141),
 * compatível com OpenAI ou ElevenLabs, sempre por chave de API. A chave só sai do cofre aqui, logo antes de falar.
 */
import { VOZ_PADRAO } from "@mago-os/contratos";
import type pg from "pg";
import type { Cofre } from "./cofre.ts";
import { chaveCifradaDaConta } from "./servico.ts";
import type { ContaQueFala, Falador, ProvedorQueFala } from "./voz.ts";

export interface ContaQueFalaNoBanco {
  id: string;
  nome: string;
  provedor: ProvedorQueFala;
  endereco: string | null;
  modelo: string;
}

/** A conta que fala (a principal, ou a reserva com reserva = true), sem a chave (nula: nenhuma). */
export async function contaQueFala(c: pg.PoolClient, reserva = false): Promise<ContaQueFalaNoBanco | null> {
  const l = (
    await c.query<ContaQueFalaNoBanco>(
      `select id, nome, provedor, endereco, modelo_de_voz as modelo from contas_de_ia
        where empresa_id = empresa_ativa() and modelo_de_voz is not null and voz_reserva = $1
          and provedor in ('compativel_openai', 'elevenlabs') and credencial = 'chave_de_api'`,
      [reserva],
    )
  ).rows[0];
  if (!l || (l.provedor === "compativel_openai" && !l.endereco)) return null;
  return l;
}

/** A conta que fala, com a chave aberta do cofre (nula: sem conta ou sem chave). */
export async function abrirContaQueFala(
  c: pg.PoolClient,
  empresaId: string,
  cofre: Cofre,
  conta: ContaQueFalaNoBanco,
): Promise<ContaQueFala | null> {
  const cifrada = await chaveCifradaDaConta(c, conta.id);
  if (!cifrada) return null;
  return {
    provedor: conta.provedor,
    endereco: conta.endereco,
    modelo: conta.modelo,
    chave: await cofre.abrirChaveDeIa(c, empresaId, conta.id, cifrada),
  };
}

/** A voz de quem não escolheu outra: a coral, na compatível com OpenAI; na ElevenLabs, a primeira voz da conta. */
export async function vozPadrao(falador: Falador, conta: ContaQueFala): Promise<string | null> {
  if (conta.provedor !== "elevenlabs") return VOZ_PADRAO;
  return (await falador.vozes(conta))[0]?.id ?? null;
}
