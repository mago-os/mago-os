/**
 * Como a API fala com o serviço vetores (M12-02, decisão 0121). A camada é trocável: tudo passa pelo `Vetorizador`.
 * Sem serviço configurado (MAGO_VETORES_URL), ou se ele não responder a tempo, a busca usa só as palavras.
 */
import { MODELO, type TipoDeTexto } from "./nome.ts";

export interface Vetorizador {
  /** O nome do modelo, guardado junto de cada vetor (trocar de modelo é refazer os vetores). */
  modelo: string;
  vetorizar(textos: string[], tipo: TipoDeTexto, esperaMs: number): Promise<number[][]>;
}

/** Quanto a busca espera pelo vetor da pergunta antes de seguir só com as palavras. */
export const ESPERA_DA_PERGUNTA_MS = 2000;
/** Quanto a rotina de fundo espera por um lote. */
export const ESPERA_DO_LOTE_MS = 60_000;

let atual: Vetorizador | null = null;

/** Liga (ou desliga, com nulo) o vetorizador do processo. A API chama ao subir; os testes trocam pelo falso. */
export function definirVetorizador(v: Vetorizador | null): void {
  atual = v;
}

export const vetorizadorAtual = (): Vetorizador | null => atual;

/** O serviço vetores pela rede interna. */
export function vetorizadorPorHttp(url: string): Vetorizador {
  const base = url.replace(/\/+$/, "");
  return {
    modelo: MODELO,
    async vetorizar(textos, tipo, esperaMs) {
      const r = await fetch(`${base}/vetorizar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ textos, tipo }),
        signal: AbortSignal.timeout(esperaMs),
      });
      if (!r.ok) throw new Error(`vetores respondeu ${r.status}`);
      const corpo = (await r.json()) as { modelo: string; vetores: number[][] };
      if (corpo.modelo !== MODELO || corpo.vetores.length !== textos.length)
        throw new Error("vetores respondeu outro modelo ou outra quantidade");
      return corpo.vetores;
    },
  };
}

/** O vetor no formato que o pgvector lê ("[0.1,0.2,...]"). */
export const paraVetor = (v: number[]): string => `[${v.join(",")}]`;

interface Registro {
  warn(dados: object, msg: string): void;
}

/** O vetor da pergunta (no formato do pgvector), ou nulo: sem serviço, sem resposta a tempo ou com erro. */
export async function vetorDaPergunta(pergunta: string, log?: Registro): Promise<string | null> {
  const v = atual;
  const texto = pergunta.trim();
  if (!v || !texto) return null;
  try {
    const [vetor] = await v.vetorizar([texto], "pergunta", ESPERA_DA_PERGUNTA_MS);
    return vetor ? paraVetor(vetor) : null;
  } catch (erro) {
    log?.warn({ erro: String(erro) }, "Busca por significado fora do ar: seguindo só com as palavras");
    return null;
  }
}

/** RRF: cada resultado soma 1/(60 + posição) em cada lista em que aparece (posições a partir de 1). */
export const RRF_K = 60;
/** Quantos resultados cada busca (palavras e significado) entrega para a junção. */
export const CANDIDATOS_POR_BUSCA = 20;

export function juntarPorRrf<T>(listas: T[][], chave: (x: T) => string): T[] {
  const nota = new Map<string, { item: T; nota: number }>();
  for (const lista of listas)
    lista.forEach((item, i) => {
      const k = chave(item);
      const atual = nota.get(k);
      const soma = 1 / (RRF_K + i + 1);
      if (atual) atual.nota += soma;
      else nota.set(k, { item, nota: soma });
    });
  return [...nota.values()].sort((a, b) => b.nota - a.nota).map((x) => x.item);
}
