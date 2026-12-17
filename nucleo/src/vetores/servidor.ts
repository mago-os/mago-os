/**
 * O serviço vetores (M12-02, decisão 0121): um container pequeno, da mesma imagem do Mago OS, só na rede interna, que
 * transforma textos em vetores com o modelo local. A API fala com ele pelo cliente.ts; se ele cair, a busca volta para
 * a de palavras. Um pedido por vez (a VPS02 é dividida). Variáveis: VETORES_PORTA (padrão 3100) e MAGO_MODELOS (a pasta
 * do modelo, padrão /app/modelos; no Mac, MAGO_MODELOS_BAIXAR=1 baixa o que faltar).
 *
 *   POST /vetorizar { textos: string[] (1 a 64), tipo: "pergunta" | "trecho" } -> { modelo, vetores }
 *   GET /saude -> 200 com o modelo carregado
 */
import { createServer, type IncomingMessage } from "node:http";
import { carregarModelo, MODELO, type TipoDeTexto, vetorizarComModelo } from "./modelo.ts";

export const TEXTOS_POR_PEDIDO = 64;
const BYTES_POR_PEDIDO = 1_048_576;

const porta = Number(process.env.VETORES_PORTA ?? 3100);
const pasta = process.env.MAGO_MODELOS ?? "/app/modelos";
const baixar = process.env.MAGO_MODELOS_BAIXAR === "1";

function lerCorpo(pedido: IncomingMessage): Promise<string> {
  return new Promise((resolver, rejeitar) => {
    let tamanho = 0;
    const partes: Buffer[] = [];
    pedido.on("data", (p: Buffer) => {
      tamanho += p.length;
      if (tamanho > BYTES_POR_PEDIDO) {
        rejeitar(new Error("grande demais"));
        pedido.destroy();
      } else partes.push(p);
    });
    pedido.on("end", () => resolver(Buffer.concat(partes).toString("utf8")));
    pedido.on("error", rejeitar);
  });
}

/** Confere o pedido. Devolve o erro em texto, ou os textos e o tipo. */
export function conferirPedido(corpo: unknown): string | { textos: string[]; tipo: TipoDeTexto } {
  const c = corpo as { textos?: unknown; tipo?: unknown } | null;
  if (!c || !Array.isArray(c.textos) || c.textos.length < 1 || c.textos.length > TEXTOS_POR_PEDIDO)
    return `textos: de 1 a ${TEXTOS_POR_PEDIDO}`;
  if (!c.textos.every((t) => typeof t === "string")) return "textos: só texto";
  if (c.tipo !== "pergunta" && c.tipo !== "trecho") return 'tipo: "pergunta" ou "trecho"';
  return { textos: c.textos as string[], tipo: c.tipo };
}

let fila: Promise<unknown> = Promise.resolve();
const umPorVez = <T>(f: () => Promise<T>): Promise<T> => {
  const r = fila.then(f, f);
  fila = r.catch(() => undefined);
  return r;
};

if (import.meta.main) {
  let pronto = false;
  const modelo = carregarModelo(pasta, baixar);
  modelo.then(
    () => {
      pronto = true;
      console.log(JSON.stringify({ msg: "vetores: modelo carregado", modelo: MODELO }));
    },
    (erro: unknown) => {
      console.error(JSON.stringify({ msg: "vetores: o modelo não carregou", erro: String(erro) }));
      process.exit(1);
    },
  );
  const servidor = createServer(async (pedido, resposta) => {
    const responder = (status: number, corpo: unknown) => {
      resposta.writeHead(status, { "content-type": "application/json" });
      resposta.end(JSON.stringify(corpo));
    };
    try {
      if (pedido.method === "GET" && pedido.url === "/saude")
        return responder(pronto ? 200 : 503, { pronto, modelo: MODELO });
      if (pedido.method !== "POST" || pedido.url !== "/vetorizar")
        return responder(404, { erro: "não existe" });
      const conferido = conferirPedido(JSON.parse(await lerCorpo(pedido)));
      if (typeof conferido === "string") return responder(400, { erro: conferido });
      const m = await modelo;
      const vetores = await umPorVez(() => vetorizarComModelo(m, conferido.textos, conferido.tipo));
      responder(200, { modelo: MODELO, vetores });
    } catch (erro) {
      responder(400, { erro: erro instanceof SyntaxError ? "JSON inválido" : "não deu para vetorizar" });
    }
  });
  servidor.listen(porta, "0.0.0.0", () => console.log(JSON.stringify({ msg: "vetores: no ar", porta })));
  for (const sinal of ["SIGTERM", "SIGINT"] as const)
    process.on(sinal, () => servidor.close(() => process.exit(0)));
}
