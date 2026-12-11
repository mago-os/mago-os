/**
 * O carteiro da Meta baixando a foto ou o documento que chegou (M10-10), com o fetch falso: o endereço pedido pelo id
 * (conferindo o número), o token só para https, o limite antes e durante a leitura e o erro sem o token.
 */
import { describe, expect, it } from "vitest";
import { carteiroDaMeta, ErroDaMeta, lerAteOLimite } from "./carteiro.ts";

const TOKEN = "token-de-teste-da-meta";

function fetchFalso(respostas: (url: string, init?: RequestInit) => Response) {
  const pedidos: { url: string; autorizacao: string | null }[] = [];
  const buscar = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = String(entrada);
    pedidos.push({ url, autorizacao: new Headers(init?.headers).get("authorization") });
    return respostas(url, init);
  }) as typeof fetch;
  return { buscar, pedidos };
}

describe("carteiro da Meta: baixar a mídia", () => {
  it("pede o endereço pelo id (com o número), baixa com o token e fica com o tipo da Meta", async () => {
    const { buscar, pedidos } = fetchFalso((url) =>
      url.startsWith("https://graph.facebook.com/")
        ? Response.json({
            url: "https://lookaside.fbsbx.com/m?mid=1",
            mime_type: "application/pdf",
            file_size: 9,
          })
        : new Response("%PDF-1.4!", { headers: { "content-type": "application/octet-stream" } }),
    );
    const carteiro = carteiroDaMeta({ token: TOKEN, numeroId: "155", buscar });
    const m = await carteiro.baixarMidia("midia/1", 100);
    expect(m).toEqual({ dados: Buffer.from("%PDF-1.4!"), tipo: "application/pdf" });
    expect(pedidos.map((p) => p.url)).toEqual([
      "https://graph.facebook.com/v21.0/midia%2F1?phone_number_id=155",
      "https://lookaside.fbsbx.com/m?mid=1",
    ]);
    expect(pedidos.every((p) => p.autorizacao === `Bearer ${TOKEN}`)).toBe(true);
  });

  it("o token nunca vai para um endereço que não é https", async () => {
    const { buscar, pedidos } = fetchFalso(() => Response.json({ url: "http://lookaside.fbsbx.com/m" }));
    const carteiro = carteiroDaMeta({ token: TOKEN, numeroId: "155", buscar });
    await expect(carteiro.baixarMidia("1", 100)).rejects.toBeInstanceOf(ErroDaMeta);
    expect(pedidos).toHaveLength(1);
  });

  it("acima do limite: pelo tamanho que a Meta informa, nem baixa; durante a leitura, para", async () => {
    const informado = fetchFalso(() => Response.json({ url: "https://x.fbsbx.com/m", file_size: 101 }));
    expect(
      await carteiroDaMeta({ token: TOKEN, numeroId: "1", buscar: informado.buscar }).baixarMidia("1", 100),
    ).toBe("grande");
    expect(informado.pedidos).toHaveLength(1);
    const lido = fetchFalso((url) =>
      url.includes("graph") ? Response.json({ url: "https://x.fbsbx.com/m" }) : new Response("x".repeat(101)),
    );
    expect(
      await carteiroDaMeta({ token: TOKEN, numeroId: "1", buscar: lido.buscar }).baixarMidia("1", 100),
    ).toBe("grande");
  });

  it("o erro leva o código, nunca o token", async () => {
    const { buscar } = fetchFalso(() => Response.json({ error: { code: 100 } }, { status: 400 }));
    const erro = await carteiroDaMeta({ token: TOKEN, numeroId: "1", buscar })
      .baixarMidia("1", 100)
      .catch((e: unknown) => e as Error);
    expect(erro).toBeInstanceOf(ErroDaMeta);
    expect((erro as Error).message).toBe("Meta mídia: 400");
    expect((erro as Error).message).not.toContain(TOKEN);
  });

  it("lerAteOLimite: o tamanho declarado acima do limite nem é lido", async () => {
    const r = new Response("abc", { headers: { "content-length": "500" } });
    expect(await lerAteOLimite(r, 100)).toBe("grande");
    expect(await lerAteOLimite(new Response("abc"), 3)).toEqual({
      dados: Buffer.from("abc"),
      tipo: "text/plain;charset=UTF-8",
    });
  });
});
