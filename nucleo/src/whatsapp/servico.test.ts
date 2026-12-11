/**
 * O nome e o tipo com que a foto ou o documento do WhatsApp entra na caixa (M10-10).
 */
import { describe, expect, it } from "vitest";
import { nomeETipoDoArquivo } from "./servico.ts";

const AGORA = new Date("2026-12-11T21:05:09Z");

describe("nome e tipo do arquivo que chega pelo WhatsApp", () => {
  it("a foto ganha o nome com a data e a extensão do tipo", () => {
    expect(
      nomeETipoDoArquivo({ tipoDaMensagem: "foto", nome: null, tipo: "image/png" }, null, AGORA),
    ).toEqual({
      nome: "foto-20261211-210509.png",
      tipo: "image/png",
    });
    expect(nomeETipoDoArquivo({ tipoDaMensagem: "foto", nome: null, tipo: null }, null, AGORA)).toEqual({
      nome: "foto-20261211-210509.jpg",
      tipo: "image/jpeg",
    });
  });

  it("o documento fica com o nome que veio, sem caminho; o tipo vem da mensagem, depois do provedor", () => {
    expect(
      nomeETipoDoArquivo(
        { tipoDaMensagem: "documento", nome: "../../Recibo do táxi.PDF", tipo: "Application/PDF; x=1" },
        "application/octet-stream",
        AGORA,
      ),
    ).toEqual({ nome: "Recibo do táxi.PDF", tipo: "application/pdf" });
    expect(
      nomeETipoDoArquivo({ tipoDaMensagem: "documento", nome: null, tipo: "não é tipo" }, "text/csv", AGORA),
    ).toEqual({ nome: "documento-20261211-210509", tipo: "text/csv" });
    expect(nomeETipoDoArquivo({ tipoDaMensagem: "documento", nome: "", tipo: null }, null, AGORA)).toEqual({
      nome: "documento-20261211-210509",
      tipo: "application/octet-stream",
    });
  });
});
