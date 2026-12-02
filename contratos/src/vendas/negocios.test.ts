import { describe, expect, it } from "vitest";
import {
  conferirPedidoDeFunil,
  conferirPedidoDeMudarNegocio,
  conferirPedidoDeNegocio,
  FUNIL_PADRAO,
} from "./negocios.ts";

const ID = "00000000-0000-7000-8000-000000000001";

describe("funis e negócios (M9-04)", () => {
  it("o funil padrão segue as regras (aberta, um ganho, um perdido)", () => {
    expect(conferirPedidoDeFunil(FUNIL_PADRAO).ok).toBe(true);
  });
  it("funil sem ganho, com dois perdidos ou sem etapa aberta é recusado", () => {
    const base = (tipos: string[]) => ({
      nome: "F",
      etapas: tipos.map((tipo, i) => ({ nome: `E${i}`, tipo })),
    });
    expect(conferirPedidoDeFunil(base(["aberta", "perdido", "perdido"])).ok).toBe(false);
    expect(conferirPedidoDeFunil(base(["ganho", "perdido", "ganho"])).ok).toBe(false);
    expect(conferirPedidoDeFunil(base(["ganho", "perdido", "aberta"])).ok).toBe(true);
    expect(
      conferirPedidoDeFunil({
        nome: "F",
        etapas: [
          { nome: "A", tipo: "aberta" },
          { nome: "a", tipo: "aberta" },
          { nome: "G", tipo: "ganho" },
          { nome: "P", tipo: "perdido" },
        ],
      }).ok,
    ).toBe(false);
  });
  it("negócio precisa de título e contato; itens sem repetir", () => {
    expect(conferirPedidoDeNegocio({ titulo: "Site novo", contatoId: ID }).ok).toBe(true);
    expect(conferirPedidoDeNegocio({ titulo: " ", contatoId: ID }).ok).toBe(false);
    expect(
      conferirPedidoDeNegocio({
        titulo: "Site",
        contatoId: ID,
        itens: [
          { itemId: ID, quantidade: 1 },
          { itemId: ID, quantidade: 2 },
        ],
      }).ok,
    ).toBe(false);
  });
  it("mudar pede pelo menos um campo", () => {
    expect(conferirPedidoDeMudarNegocio({}).ok).toBe(false);
    expect(conferirPedidoDeMudarNegocio({ valorCentavos: 100 }).ok).toBe(true);
  });
});
