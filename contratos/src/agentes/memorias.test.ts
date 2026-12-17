import { describe, expect, it } from "vitest";
import {
  conferirDecisaoDaMemoria,
  conferirEntradaDeLembrar,
  conferirPedidoDeMemoria,
  conferirPedidoDeMudarMemoria,
} from "./memorias.ts";

const contato = "0195b2a4-1c2d-7e3f-8a9b-0c1d2e3f4a5b";

describe("memórias dos agentes", () => {
  it("cada escopo pede o dono dele e só ele", () => {
    expect(conferirPedidoDeMemoria({ texto: "Preferem e-mail", escopo: "empresa" }).ok).toBe(true);
    expect(
      conferirPedidoDeMemoria({ texto: "Gosta de café", escopo: "contato", contatoId: contato }).ok,
    ).toBe(true);
    expect(conferirPedidoDeMemoria({ texto: "Gosta de café", escopo: "contato" }).ok).toBe(false);
    expect(conferirPedidoDeMemoria({ texto: "Regra de vendas", escopo: "area", area: "vendas" }).ok).toBe(
      true,
    );
    expect(
      conferirPedidoDeMemoria({ texto: "Regra de vendas", escopo: "empresa", contatoId: contato }).ok,
    ).toBe(false);
    expect(conferirEntradaDeLembrar({ texto: "x", escopo: "pessoa" }).ok).toBe(false);
  });

  it("não aceita texto vazio nem maior que 500 caracteres", () => {
    expect(conferirPedidoDeMemoria({ texto: "   ", escopo: "empresa" }).ok).toBe(false);
    expect(conferirPedidoDeMemoria({ texto: "a".repeat(501), escopo: "empresa" }).ok).toBe(false);
    expect(conferirPedidoDeMudarMemoria({}).ok).toBe(false);
    expect(conferirPedidoDeMudarMemoria({ validaAte: null }).ok).toBe(true);
  });

  it("o texto só se corrige ao aprovar", () => {
    expect(conferirDecisaoDaMemoria({ decisao: "aprovar", texto: "Corrigido" }).ok).toBe(true);
    expect(conferirDecisaoDaMemoria({ decisao: "recusar", texto: "Corrigido" }).ok).toBe(false);
  });
});
