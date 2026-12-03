import { describe, expect, it } from "vitest";
import { conferir } from "../comum.ts";
import { conferirPedidoDeEnviarProposta, PedidoDeAceite, PedidoDeMudarProposta } from "./propostas.ts";

const C = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

describe("propostas", () => {
  it("enviar pela conversa pede a conversa; pelo link, não", () => {
    expect(conferirPedidoDeEnviarProposta({ meio: "link" }).ok).toBe(true);
    expect(conferirPedidoDeEnviarProposta({ meio: "conversa" }).ok).toBe(false);
    expect(conferirPedidoDeEnviarProposta({ meio: "conversa", conversaId: C }).ok).toBe(true);
  });

  it("o código do aceite tem 6 dígitos; mudar pede ao menos um campo", () => {
    expect(conferir(PedidoDeAceite, { nome: "Clara", codigo: "123456" }).ok).toBe(true);
    expect(conferir(PedidoDeAceite, { nome: "Clara", codigo: "12345" }).ok).toBe(false);
    expect(conferir(PedidoDeMudarProposta, {}).ok).toBe(false);
    expect(conferir(PedidoDeMudarProposta, { condicoes: "50% na entrada" }).ok).toBe(true);
  });
});
