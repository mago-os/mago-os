/**
 * O modelo da busca por significado (M12-02, decisão 0121): o multilingual-e5-small (licença MIT), em ONNX com pesos de
 * 8 bits, pela biblioteca @huggingface/transformers. Roda só no serviço vetores (servidor.ts), nunca na API. Vetores
 * de 384 números, já normalizados (o produto escalar é o cosseno). O e5 pede "query: " na pergunta e "passage: " no
 * texto guardado.
 */
import { env, type FeatureExtractionPipeline, pipeline } from "@huggingface/transformers";
import type { TipoDeTexto } from "./nome.ts";

export { DIMENSOES, MODELO, type TipoDeTexto } from "./nome.ts";

const REPOSITORIO = "Xenova/multilingual-e5-small";
/** Cada texto vai até aqui (o modelo lê até 512 pedaços de palavra; o resto é cortado de todo jeito). */
export const CARACTERES_POR_TEXTO = 2000;

let carregado: Promise<FeatureExtractionPipeline> | null = null;

/**
 * Carrega o modelo da pasta (uma vez). Com `baixar`, busca no Hugging Face o que faltar (só na montagem da imagem e
 * no Mac); sem, só lê do disco.
 */
export function carregarModelo(pasta: string, baixar = false): Promise<FeatureExtractionPipeline> {
  if (!carregado) {
    env.cacheDir = pasta;
    env.localModelPath = pasta;
    env.allowRemoteModels = baixar;
    env.allowLocalModels = true;
    carregado = pipeline("feature-extraction", REPOSITORIO, {
      dtype: "q8",
      // Uma linha de execução: a VPS02 tem 2 processadores e é dividida.
      session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
    }) as Promise<FeatureExtractionPipeline>;
    carregado.catch(() => {
      carregado = null;
    });
  }
  return carregado;
}

/** Os vetores dos textos, na mesma ordem. */
export async function vetorizarComModelo(
  modelo: FeatureExtractionPipeline,
  textos: string[],
  tipo: TipoDeTexto,
): Promise<number[][]> {
  if (textos.length === 0) return [];
  const prefixo = tipo === "pergunta" ? "query: " : "passage: ";
  const r = await modelo(
    textos.map((t) => prefixo + t.slice(0, CARACTERES_POR_TEXTO)),
    { pooling: "mean", normalize: true },
  );
  return r.tolist() as number[][];
}
