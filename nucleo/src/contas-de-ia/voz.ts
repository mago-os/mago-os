/**
 * A voz das respostas (M12-14, decisão 0132): o /audio/speech de uma conta "compatível com OpenAI" da empresa, com a
 * chave dela. Só sai o texto falado. Só há voz paga (ajuste de 19/12/2026): quando ela falha ou não existe, quem chama
 * manda a resposta por escrito.
 */
import { enderecoSeguro, type Resolver } from "./provedores.ts";

export interface PedidoDeVoz {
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
  falar(p: PedidoDeVoz): Promise<AudioFalado>;
}

export class ErroDaVoz extends Error {}

const TEMPO_DA_VOZ_MS = 30_000;

export function faladorDeVerdade(ambiente: "local" | "teste" | "producao", resolver?: Resolver): Falador {
  return {
    async falar(p) {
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
export function faladorFalso(roteiro: { falha?: boolean } = {}) {
  const pedidos: PedidoDeVoz[] = [];
  const falador: Falador = {
    async falar(p) {
      pedidos.push(p);
      if (roteiro.falha) throw new ErroDaVoz("O provedor de voz respondeu 401.");
      return { dados: Buffer.alloc(2048, 1), mime: "audio/ogg", nome: "resposta.ogg" };
    },
  };
  return { falador, pedidos };
}
