import { describe, expect, it } from "vitest";
import {
  conferirBotaoDoMago,
  conferirPedidoDeDadosDaEmpresa,
  TAMANHO_MAXIMO_DO_LOGO,
  TIPOS_DE_LOGO,
} from "./empresa.ts";

describe("dados da empresa (M3-11)", () => {
  it("seguem as regras do cadastro: tipo e documento juntos, conferidos pelos dígitos", () => {
    const base = {
      nome: "Nolask",
      tipo: null,
      documento: null,
      nomeLegal: null,
      fusoHorario: "Europe/Lisbon",
      idioma: "pt-BR",
      telefone: null,
    };
    expect(conferirPedidoDeDadosDaEmpresa(base).ok).toBe(true);
    expect(conferirPedidoDeDadosDaEmpresa({ ...base, tipo: "pf" }).ok).toBe(false);
    expect(conferirPedidoDeDadosDaEmpresa({ ...base, tipo: "pf", documento: "12345678900" }).ok).toBe(false);
  });
});

describe("botão do mago (M9-02)", () => {
  it("aceita o padrão (texto nulo) e um texto curto", () => {
    expect(conferirBotaoDoMago({ texto: null, icone: "mago" }).ok).toBe(true);
    expect(conferirBotaoDoMago({ texto: "Falar com a Ana", icone: "fone" }).ok).toBe(true);
  });
  it("recusa texto longo, só espaços e ícone fora da lista", () => {
    expect(conferirBotaoDoMago({ texto: "x".repeat(31), icone: "mago" }).ok).toBe(false);
    expect(conferirBotaoDoMago({ texto: "   ", icone: "mago" }).ok).toBe(false);
    expect(conferirBotaoDoMago({ texto: null, icone: "estrela" }).ok).toBe(false);
  });
  it("logo só em PNG, JPG ou WebP, até 1 MB", () => {
    expect(TIPOS_DE_LOGO).not.toContain("image/svg+xml");
    expect(TAMANHO_MAXIMO_DO_LOGO).toBe(1_048_576);
  });
});
