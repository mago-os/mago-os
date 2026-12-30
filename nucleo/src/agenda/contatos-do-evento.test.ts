/** O link do convite ao contato (M13-04, decisão 0155, pergunta D). */
import { describe, expect, it } from "vitest";
import { chaveDoCodigo, codigoDoConvite, linkVenceu } from "./contatos-do-evento.ts";

const chave = "0192f0e2-1c2d-7a3b-8c4d-5e6f7a8b9c0d";

describe("link do convite", () => {
  it("o código volta para a chave só com o mesmo segredo", () => {
    const codigo = codigoDoConvite("segredo-de-teste", chave);
    expect(codigo).toMatch(/^[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/);
    expect(chaveDoCodigo("segredo-de-teste", codigo)).toBe(chave);
    expect(chaveDoCodigo("outro-segredo", codigo)).toBeNull();
  });

  it("recusa a chave trocada, a assinatura mexida e o formato errado", () => {
    const codigo = codigoDoConvite("s", chave);
    const [k, a] = codigo.split(".") as [string, string];
    const outraChave = `${k.slice(0, -1)}${k.endsWith("0") ? "1" : "0"}`;
    expect(chaveDoCodigo("s", `${outraChave}.${a}`)).toBeNull();
    expect(chaveDoCodigo("s", `${k}.${a.slice(0, -1)}${a.endsWith("A") ? "B" : "A"}`)).toBeNull();
    expect(chaveDoCodigo("s", "nada")).toBeNull();
    expect(chaveDoCodigo("s", `${k}.${a}x`)).toBeNull();
  });

  it("vence 24 horas depois do fim", () => {
    const fim = new Date("2027-01-07T16:00:00Z");
    expect(linkVenceu(fim, new Date("2027-01-08T15:59:00Z"))).toBe(false);
    expect(linkVenceu(fim, new Date("2027-01-08T16:01:00Z"))).toBe(true);
  });
});
