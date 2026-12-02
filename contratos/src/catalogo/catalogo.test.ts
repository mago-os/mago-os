import { describe, expect, it } from "vitest";
import {
  conferirPedidoDeItemDoCatalogo,
  conferirPedidoDeMudarItemDoCatalogo,
  conferirPedidoDePacote,
  precoParaMostrar,
} from "./catalogo.ts";

const ID = "00000000-0000-7000-8000-000000000001";
const ID2 = "00000000-0000-7000-8000-000000000002";

describe("catálogo (M9-03)", () => {
  it("aceita um item com o mínimo: tipo, nome e preço em centavos", () => {
    expect(
      conferirPedidoDeItemDoCatalogo({ tipo: "servico", nome: "Gestão de tráfego", precoCentavos: 150000 })
        .ok,
    ).toBe(true);
  });
  it("recusa preço com centavos quebrados, negativo, nome vazio e código com espaço", () => {
    expect(conferirPedidoDeItemDoCatalogo({ tipo: "produto", nome: "Vela", precoCentavos: 10.5 }).ok).toBe(
      false,
    );
    expect(conferirPedidoDeItemDoCatalogo({ tipo: "produto", nome: "Vela", precoCentavos: -1 }).ok).toBe(
      false,
    );
    expect(conferirPedidoDeItemDoCatalogo({ tipo: "produto", nome: "  ", precoCentavos: 1 }).ok).toBe(false);
    expect(
      conferirPedidoDeItemDoCatalogo({ tipo: "produto", nome: "Vela", precoCentavos: 1, codigo: "VELA 01" })
        .ok,
    ).toBe(false);
  });
  it("mudar pede pelo menos um campo e arquiva pela situação", () => {
    expect(conferirPedidoDeMudarItemDoCatalogo({}).ok).toBe(false);
    expect(conferirPedidoDeMudarItemDoCatalogo({ situacao: "arquivado" }).ok).toBe(true);
  });
  it("pacote tem pelo menos um item, sem repetir, com quantidade de até 2 casas", () => {
    const base = { nome: "Combo", precoCentavos: 200000 };
    expect(conferirPedidoDePacote({ ...base, itens: [] }).ok).toBe(false);
    expect(
      conferirPedidoDePacote({
        ...base,
        itens: [
          { itemId: ID, quantidade: 1.5 },
          { itemId: ID2, quantidade: 2 },
        ],
      }).ok,
    ).toBe(true);
    expect(
      conferirPedidoDePacote({
        ...base,
        itens: [
          { itemId: ID, quantidade: 1 },
          { itemId: ID, quantidade: 2 },
        ],
      }).ok,
    ).toBe(false);
    expect(conferirPedidoDePacote({ ...base, itens: [{ itemId: ID, quantidade: 0 }] }).ok).toBe(false);
  });
  it("mostra o preço no formato brasileiro, com unidade e recorrência", () => {
    expect(precoParaMostrar(150000, "BRL", "mensal")).toBe("R$ 1.500,00 por mês");
    expect(precoParaMostrar(25000, "BRL", "avulso", "hora")).toBe("R$ 250,00 por hora");
    expect(precoParaMostrar(9900, "USD", "avulso", "unidade")).toBe("US$ 99,00");
  });
});
