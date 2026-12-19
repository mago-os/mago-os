/**
 * A voz das respostas (M12-14, decisão 0132).
 * - Grátis: o serviço `voz` do próprio servidor (Piper, num container à parte, só na rede interna), pelo /synthesize.
 * - Paga: o /audio/speech de uma conta "compatível com OpenAI" da empresa, com a chave dela. Só sai o texto falado.
 * Quem chama cuida da queda: paga falhou, usa a grátis; a grátis falhou, a resposta vai por escrito.
 */
import { enderecoSeguro, type Resolver } from "./provedores.ts";

export interface PedidoDeVozGratis {
  texto: string;
  voz: string;
  velocidade: number;
}

export interface PedidoDeVozPaga {
  endereco: string;
  chave: string;
  modelo: string;
  voz: string;
  velocidade: number;
  texto: string;
}

export interface AudioFalado {
  dados: Buffer;
  mime: string;
  nome: string;
}

export interface Falador {
  /** Nulo: o serviço de voz grátis não está ligado neste ambiente. */
  gratis: ((p: PedidoDeVozGratis) => Promise<AudioFalado>) | null;
  paga(p: PedidoDeVozPaga): Promise<AudioFalado>;
}

export class ErroDaVoz extends Error {}

const TEMPO_DA_VOZ_MS = 30_000;

export function faladorDeVerdade(
  urlDaVozGratis: string | null,
  ambiente: "local" | "teste" | "producao",
  resolver?: Resolver,
): Falador {
  return {
    gratis: urlDaVozGratis
      ? async (p) => {
          let r: Response;
          try {
            r = await fetch(`${urlDaVozGratis.replace(/\/+$/, "")}/synthesize`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              // O Piper fala mais devagar com o length_scale maior: a velocidade 1,5 é 1/1,5.
              body: JSON.stringify({ text: p.texto, voice: p.voz, length_scale: 1 / p.velocidade }),
              signal: AbortSignal.timeout(TEMPO_DA_VOZ_MS),
              redirect: "error",
            });
          } catch {
            throw new ErroDaVoz("O serviço de voz não respondeu.");
          }
          if (!r.ok) throw new ErroDaVoz(`O serviço de voz respondeu ${r.status}.`);
          const dados = Buffer.from(await r.arrayBuffer());
          if (dados.length < 100) throw new ErroDaVoz("O serviço de voz devolveu um áudio vazio.");
          return { dados, mime: "audio/wav", nome: "resposta.wav" };
        }
      : null,
    async paga(p) {
      if (!(await enderecoSeguro(p.endereco, ambiente, resolver)))
        throw new ErroDaVoz("O endereço aponta para uma rede interna ou não existe.");
      let r: Response;
      try {
        r = await fetch(`${p.endereco.replace(/\/+$/, "")}/audio/speech`, {
          method: "POST",
          headers: { authorization: `Bearer ${p.chave}`, "content-type": "application/json" },
          body: JSON.stringify({
            model: p.modelo,
            voice: p.voz,
            input: p.texto,
            speed: p.velocidade,
            response_format: "opus",
          }),
          signal: AbortSignal.timeout(TEMPO_DA_VOZ_MS),
          redirect: "error",
        });
      } catch {
        throw new ErroDaVoz("O provedor de voz não respondeu.");
      }
      if (!r.ok) throw new ErroDaVoz(`O provedor de voz respondeu ${r.status}.`);
      const dados = Buffer.from(await r.arrayBuffer());
      if (dados.length < 100) throw new ErroDaVoz("O provedor de voz devolveu um áudio vazio.");
      return { dados, mime: "audio/ogg", nome: "resposta.ogg" };
    },
  };
}

/** Falador falso para os testes (sem custo, sem rede): grava os pedidos e falha quando o roteiro manda. */
export function faladorFalso(
  roteiro: { gratisFalha?: boolean; semGratis?: boolean; pagaFalha?: boolean } = {},
) {
  const pedidos: { tipo: "gratis" | "paga"; pedido: PedidoDeVozGratis | PedidoDeVozPaga }[] = [];
  const audio = (nome: string, mime: string): AudioFalado => ({ dados: Buffer.alloc(2048, 1), mime, nome });
  const falador: Falador = {
    gratis: roteiro.semGratis
      ? null
      : async (p) => {
          pedidos.push({ tipo: "gratis", pedido: p });
          if (roteiro.gratisFalha) throw new ErroDaVoz("O serviço de voz não respondeu.");
          return audio("resposta.wav", "audio/wav");
        },
    async paga(p) {
      pedidos.push({ tipo: "paga", pedido: p });
      if (roteiro.pagaFalha) throw new ErroDaVoz("O provedor de voz respondeu 401.");
      return audio("resposta.ogg", "audio/ogg");
    },
  };
  return { falador, pedidos };
}
