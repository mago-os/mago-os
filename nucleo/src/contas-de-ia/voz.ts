/**
 * A voz das respostas (M12-14, decisão 0132), pela conta da empresa que fala, com a chave dela. Só sai o texto falado.
 * - compatível com OpenAI: o /audio/speech do endereço da conta;
 * - ElevenLabs (só voz): o /v1/text-to-speech/{voz}, e as vozes da biblioteca da conta pelo /v2/voices.
 * Só há voz paga: quando ela falha ou não existe, quem chama manda a resposta por escrito.
 */
import { VELOCIDADE_MAXIMA_DA_ELEVENLABS, VOZES_PAGAS } from "@mago-os/contratos";
import { ENDERECO_DA_ELEVENLABS, enderecoSeguro, pedirJson, type Resolver } from "./provedores.ts";

export type ProvedorQueFala = "compativel_openai" | "elevenlabs";

export interface ContaQueFala {
  provedor: ProvedorQueFala;
  /** Só na compatível com OpenAI. */
  endereco: string | null;
  chave: string;
  modelo: string;
}

export interface PedidoDeVoz extends ContaQueFala {
  voz: string;
  velocidade: number;
  texto: string;
  /** "ogg" (padrão): Ogg Opus, o áudio de voz do WhatsApp. "mp3": a amostra da tela (o Safari não toca Ogg Opus). */
  formato?: "ogg" | "mp3";
}

export interface AudioFalado {
  dados: Buffer;
  mime: string;
  nome: string;
}

export interface VozDaConta {
  id: string;
  nome: string;
}

export interface Falador {
  falar(p: PedidoDeVoz): Promise<AudioFalado>;
  /** As vozes que a conta oferece (na compatível com OpenAI, a lista fixa; na ElevenLabs, as da conta). */
  vozes(conta: ContaQueFala): Promise<VozDaConta[]>;
}

export class ErroDaVoz extends Error {}

const TEMPO_DA_VOZ_MS = 30_000;
const VOZES_FIXAS: VozDaConta[] = VOZES_PAGAS.map((v) => ({ id: v, nome: v }));
const ID_DA_VOZ = /^[A-Za-z0-9_-]{1,60}$/;

/** O motivo que o provedor deu, em português quando é um caso conhecido (ex.: a voz de plano pago da ElevenLabs). */
export async function motivoDoProvedorDeVoz(r: Response, origem: string): Promise<string> {
  const corpo = (await r.json().catch(() => null)) as {
    detail?: { code?: unknown; message?: unknown } | unknown;
    error?: { message?: unknown };
  } | null;
  const detalhe = (corpo?.detail ?? {}) as { code?: unknown; message?: unknown };
  if (detalhe.code === "paid_plan_required")
    return "A voz escolhida só funciona num plano pago da ElevenLabs. Escolha uma voz pronta (como Will ou Sarah) ou mude de plano.";
  if (r.status === 401) return `${origem} recusou a chave. Confira a chave e as permissões dela.`;
  const texto = [detalhe.message, corpo?.error?.message].find((m) => typeof m === "string" && m.length > 0);
  return typeof texto === "string"
    ? `${origem} respondeu ${r.status}: ${texto.slice(0, 200)}`
    : `${origem} respondeu ${r.status}.`;
}

async function audioDe(r: Response, origem: string): Promise<Buffer> {
  if (!r.ok) throw new ErroDaVoz(await motivoDoProvedorDeVoz(r, origem));
  const dados = Buffer.from(await r.arrayBuffer());
  if (dados.length < 100) throw new ErroDaVoz(`${origem} devolveu um áudio vazio.`);
  return dados;
}

export function faladorDeVerdade(ambiente: "local" | "teste" | "producao", resolver?: Resolver): Falador {
  return {
    async falar(p) {
      let r: Response;
      const mp3 = p.formato === "mp3";
      const tipo = mp3
        ? { mime: "audio/mpeg", nome: "amostra.mp3" }
        : { mime: "audio/ogg", nome: "resposta.ogg" };
      if (p.provedor === "elevenlabs") {
        if (!ID_DA_VOZ.test(p.voz)) throw new ErroDaVoz("A voz escolhida não existe na ElevenLabs.");
        try {
          r = await fetch(
            `${ENDERECO_DA_ELEVENLABS}/v1/text-to-speech/${encodeURIComponent(p.voz)}?output_format=${mp3 ? "mp3_44100_128" : "opus_48000_64"}`,
            {
              method: "POST",
              headers: { "xi-api-key": p.chave, "content-type": "application/json" },
              body: JSON.stringify({
                text: p.texto,
                model_id: p.modelo,
                voice_settings: {
                  speed: Math.min(Math.max(p.velocidade, 0.7), VELOCIDADE_MAXIMA_DA_ELEVENLABS),
                },
              }),
              signal: AbortSignal.timeout(TEMPO_DA_VOZ_MS),
              redirect: "error",
            },
          );
        } catch {
          throw new ErroDaVoz("A ElevenLabs não respondeu.");
        }
        return { dados: await audioDe(r, "A ElevenLabs"), ...tipo };
      }
      if (!(await enderecoSeguro(p.endereco ?? "", ambiente, resolver)))
        throw new ErroDaVoz("O endereço aponta para uma rede interna ou não existe.");
      try {
        r = await fetch(`${(p.endereco ?? "").replace(/\/+$/, "")}/audio/speech`, {
          method: "POST",
          headers: { authorization: `Bearer ${p.chave}`, "content-type": "application/json" },
          body: JSON.stringify({
            model: p.modelo,
            voice: p.voz,
            input: p.texto,
            speed: p.velocidade,
            response_format: mp3 ? "mp3" : "opus",
          }),
          signal: AbortSignal.timeout(TEMPO_DA_VOZ_MS),
          redirect: "error",
        });
      } catch {
        throw new ErroDaVoz("O provedor de voz não respondeu.");
      }
      return { dados: await audioDe(r, "O provedor de voz"), ...tipo };
    },
    async vozes(conta) {
      if (conta.provedor !== "elevenlabs") return VOZES_FIXAS;
      const r = await pedirJson(`${ENDERECO_DA_ELEVENLABS}/v2/voices?page_size=100&sort=name`, {
        "xi-api-key": conta.chave,
      });
      if (!r.ok) throw new ErroDaVoz(`A ElevenLabs não listou as vozes: ${r.erro}`);
      const lista = (r.corpo as { voices?: unknown })?.voices;
      if (!Array.isArray(lista)) return [];
      return lista
        .map((v) => v as { voice_id?: unknown; name?: unknown })
        .filter(
          (v): v is { voice_id: string; name?: unknown } =>
            typeof v.voice_id === "string" && ID_DA_VOZ.test(v.voice_id),
        )
        .map((v) => ({
          id: v.voice_id,
          nome: typeof v.name === "string" ? v.name.slice(0, 80) : v.voice_id,
        }));
    },
  };
}

/** Falador falso para os testes (sem custo, sem rede): grava os pedidos e falha quando o roteiro manda. */
export function faladorFalso(
  roteiro: {
    falha?: boolean;
    /** Falha só a conta com esta chave (a principal, para testar a reserva). */
    falhaNaChave?: string;
    vozesDaElevenLabs?: VozDaConta[];
  } = {},
) {
  const pedidos: PedidoDeVoz[] = [];
  const falador: Falador = {
    async falar(p) {
      pedidos.push(p);
      if (roteiro.falha || roteiro.falhaNaChave === p.chave)
        throw new ErroDaVoz("O provedor de voz respondeu 401.");
      return p.formato === "mp3"
        ? { dados: Buffer.alloc(2048, 1), mime: "audio/mpeg", nome: "amostra.mp3" }
        : { dados: Buffer.alloc(2048, 1), mime: "audio/ogg", nome: "resposta.ogg" };
    },
    async vozes(conta) {
      if (conta.provedor !== "elevenlabs") return VOZES_FIXAS;
      return roteiro.vozesDaElevenLabs ?? [{ id: "vozDaBia01", nome: "Bia" }];
    },
  };
  return { falador, pedidos };
}
