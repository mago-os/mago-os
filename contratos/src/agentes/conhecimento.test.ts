import { describe, expect, it } from "vitest";
import { conferir } from "../comum.ts";
import {
  CARACTERES_MAXIMOS_DO_DOCUMENTO,
  conferirPedidoDeDocumentoDaBase,
  conferirPedidoDeMudarDocumentoDaBase,
  EntradaDeConsultarBase,
  EntradaDeEscreverNaBase,
  PedidoDeConhecimentoDoAgente,
} from "./conhecimento.ts";

const A = "01a25770-0000-7000-8000-000000000001";
const B = "01a25770-0000-7000-8000-000000000002";
const arquivo = { nome: "politica.pdf", tipo: "application/pdf", base64: "JVBERi0x" };

describe("base de conhecimento", () => {
  it("o documento novo vem com o texto ou com o arquivo, nunca os dois nem nenhum", () => {
    expect(
      conferirPedidoDeDocumentoDaBase({ titulo: "FAQ", etiquetas: [A], texto: "Pergunta e resposta" }).ok,
    ).toBe(true);
    expect(conferirPedidoDeDocumentoDaBase({ titulo: "Política", etiquetas: [], arquivo }).ok).toBe(true);
    expect(conferirPedidoDeDocumentoDaBase({ titulo: "X", etiquetas: [A] }).ok).toBe(false);
    expect(conferirPedidoDeDocumentoDaBase({ titulo: "X", etiquetas: [A], texto: "t", arquivo }).ok).toBe(
      false,
    );
    expect(conferirPedidoDeDocumentoDaBase({ titulo: "X", etiquetas: [A], texto: "   " }).ok).toBe(false);
    expect(
      conferirPedidoDeDocumentoDaBase({
        titulo: "X",
        etiquetas: [A],
        arquivo: { ...arquivo, tipo: "image/png" },
      }).ok,
    ).toBe(false);
    expect(
      conferirPedidoDeDocumentoDaBase({
        titulo: "X",
        etiquetas: [A],
        texto: "a".repeat(CARACTERES_MAXIMOS_DO_DOCUMENTO + 1),
      }).ok,
    ).toBe(false);
  });

  it("mudar pede ao menos um campo e não troca texto e arquivo juntos", () => {
    expect(conferirPedidoDeMudarDocumentoDaBase({ arquivado: true }).ok).toBe(true);
    expect(conferirPedidoDeMudarDocumentoDaBase({ etiquetas: [A, B] }).ok).toBe(true);
    expect(conferirPedidoDeMudarDocumentoDaBase({}).ok).toBe(false);
    expect(conferirPedidoDeMudarDocumentoDaBase({ texto: "novo", arquivo }).ok).toBe(false);
    expect(conferirPedidoDeMudarDocumentoDaBase({ etiquetas: [A, A] }).ok).toBe(false);
  });

  it("as etiquetas do agente podem ficar vazias (não consulta nada)", () => {
    expect(conferir(PedidoDeConhecimentoDoAgente, { etiquetas: [] }).ok).toBe(true);
    expect(conferir(PedidoDeConhecimentoDoAgente, { etiquetas: [A, A] }).ok).toBe(false);
  });

  it("as ferramentas: a pergunta curta e o documento escrito pelo agente sempre com etiqueta", () => {
    expect(conferir(EntradaDeConsultarBase, { pergunta: "prazo de entrega" }).ok).toBe(true);
    expect(conferir(EntradaDeConsultarBase, { pergunta: "a" }).ok).toBe(false);
    expect(conferir(EntradaDeEscreverNaBase, { titulo: "FAQ", texto: "t", etiquetas: [A] }).ok).toBe(true);
    expect(conferir(EntradaDeEscreverNaBase, { titulo: "FAQ", texto: "t", etiquetas: [] }).ok).toBe(false);
  });
});
