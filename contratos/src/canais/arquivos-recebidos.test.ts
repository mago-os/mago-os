/**
 * O texto do arquivo para o agente e a leitura dele de volta, para a tela mostrar o arquivo à parte (M10-11).
 */
import { describe, expect, it } from "vitest";
import { arquivoNoTextoDaMensagem, textoDoArquivoParaOAgente } from "./arquivos-recebidos.ts";

const ID = "0193b2c4-1111-7aaa-8bbb-123456789abc";

describe("arquivo no texto da mensagem", () => {
  it("lê de volta o que textoDoArquivoParaOAgente escreveu, com a legenda e um nome com parênteses", () => {
    const dados = textoDoArquivoParaOAgente(
      { id: ID, nome: "recibo (1).pdf", tipo: "application/pdf", tamanho: 12_400 },
      "app",
    );
    expect(arquivoNoTextoDaMensagem(`reembolso do táxi\n\n${dados}`)).toEqual({
      legenda: "reembolso do táxi",
      pelo: "pelo chat do app",
      nome: "recibo (1).pdf",
      detalhes: "application/pdf, 12 KB",
    });
    expect(
      arquivoNoTextoDaMensagem(
        textoDoArquivoParaOAgente({ id: ID, nome: "foto.jpg", tipo: "image/jpeg", tamanho: null }),
      ),
    ).toEqual({ legenda: "", pelo: "pelo Telegram", nome: "foto.jpg", detalhes: "image/jpeg" });
  });

  it("texto comum não tem arquivo", () => {
    expect(arquivoNoTextoDaMensagem("planeja a migração do blog")).toBeNull();
    expect(arquivoNoTextoDaMensagem("[Arquivo recebido pelo app]")).toBeNull();
  });
});
