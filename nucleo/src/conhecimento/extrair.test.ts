import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { RecusaDoArquivo, textoDoArquivo } from "./extrair.ts";

async function pdfCom(paginas: string[]): Promise<Buffer> {
  const d = await PDFDocument.create();
  const fonte = await d.embedFont(StandardFonts.Helvetica);
  for (const t of paginas) d.addPage().drawText(t, { x: 50, y: 700, font: fonte, size: 12 });
  return Buffer.from(await d.save());
}

describe("texto dos arquivos da base", () => {
  it("lê cada página do PDF", async () => {
    const r = await textoDoArquivo(
      "application/pdf",
      await pdfCom(["Politica de trocas: 7 dias corridos.", "Garantia de 90 dias para sites."]),
    );
    expect(r.totalDePaginas).toBe(2);
    expect(r.paginas.map((p) => p.pagina)).toEqual([1, 2]);
    expect(r.texto).toContain("Garantia de 90 dias");
  });

  it("recusa o PDF sem texto, o que não é PDF e o danificado", async () => {
    await expect(textoDoArquivo("application/pdf", await pdfCom([""]))).rejects.toThrow(/não tem texto/);
    await expect(textoDoArquivo("application/pdf", Buffer.from("olá"))).rejects.toThrow(RecusaDoArquivo);
    await expect(textoDoArquivo("application/pdf", Buffer.from("%PDF-1.7 lixo"))).rejects.toThrow(
      RecusaDoArquivo,
    );
  });

  it("lê texto e Markdown em UTF-8 e recusa binário", async () => {
    const r = await textoDoArquivo("text/markdown", Buffer.from("﻿# Prazos\n\nEntrega em 30 dias."));
    expect(r.texto).toBe("# Prazos\n\nEntrega em 30 dias.");
    expect(r.totalDePaginas).toBeNull();
    await expect(textoDoArquivo("text/plain", Buffer.from([0xff, 0xfe, 0x00, 0x01]))).rejects.toThrow(
      /não é texto/,
    );
    await expect(textoDoArquivo("text/plain", Buffer.from("   "))).rejects.toThrow(/não tem texto/);
  });
});
