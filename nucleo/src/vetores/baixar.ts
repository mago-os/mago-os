/**
 * Baixa o modelo da busca por significado (M12-02, decisão 0121) para a pasta MAGO_MODELOS (padrão: .modelos na raiz
 * do repositório). Roda na montagem da imagem e, no Mac, uma vez antes do teste do modelo (pnpm vetores:baixar).
 */
import { fileURLToPath } from "node:url";
import { carregarModelo, MODELO, vetorizarComModelo } from "./modelo.ts";

const pasta = process.env.MAGO_MODELOS ?? fileURLToPath(new URL("../../../.modelos", import.meta.url));
const modelo = await carregarModelo(pasta, true);
// Confere que o modelo roda antes de guardar a imagem.
const [v] = await vetorizarComModelo(modelo, ["prazo de entrega"], "trecho");
if (!v || v.length !== 384) throw new Error("O modelo baixado não deu um vetor de 384 números");
console.log(`${MODELO} pronto em ${pasta}`);
