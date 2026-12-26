import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { PAGINAS_LIDAS_DO_PDF, PdfIlegivel, primeirasPaginas, textoDoPdf } from "./pdf.ts";

async function pdf(paginas: number, texto: string | null): Promise<Buffer> {
  const d = await PDFDocument.create();
  const fonte = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < paginas; i++) {
    const p = d.addPage();
    if (texto) p.drawText(`${texto} (pagina ${i + 1})`, { x: 40, y: 700, size: 12, font: fonte });
  }
  return Buffer.from(await d.save());
}

const BOLETO =
  "Boleto Empresa Teste Ltda valor R$ 1.234,56 vencimento 10/01/2027 linha digitavel 12345.67890";

describe("PDF para os agentes (decisão 0140)", () => {
  it("tira o texto do PDF com texto", async () => {
    const r = await textoDoPdf(await pdf(1, BOLETO));
    expect(r.temTexto).toBe(true);
    expect(r.totalDePaginas).toBe(1);
    expect(r.texto).toContain("R$ 1.234,56");
    expect(r.texto).toContain("10/01/2027");
  });

  it("o PDF sem texto (digitalizado) fica marcado para o modelo que lê", async () => {
    const r = await textoDoPdf(await pdf(2, null));
    expect(r.temTexto).toBe(false);
    expect(r.totalDePaginas).toBe(2);
  });

  it("lê só as primeiras páginas e corta o digitalizado nelas", async () => {
    const r = await textoDoPdf(await pdf(14, "Boleto da Empresa Teste com o valor de R$ 1.234,56"));
    expect(r.totalDePaginas).toBe(14);
    expect(r.texto).toContain(`(pagina ${PAGINAS_LIDAS_DO_PDF})`);
    expect(r.texto).not.toContain(`(pagina ${PAGINAS_LIDAS_DO_PDF + 1})`);
    const cortado = await primeirasPaginas(await pdf(14, null), 14);
    expect((await PDFDocument.load(cortado)).getPageCount()).toBe(PAGINAS_LIDAS_DO_PDF);
    const curto = await pdf(3, null);
    expect(await primeirasPaginas(curto, 3)).toBe(curto);
  });

  it("o arquivo que não é PDF ou está quebrado é recusado sem derrubar ninguém", async () => {
    await expect(textoDoPdf(Buffer.from("não sou um pdf"))).rejects.toBeInstanceOf(PdfIlegivel);
    await expect(textoDoPdf(Buffer.from("%PDF-1.7\nlixo quebrado"))).rejects.toBeInstanceOf(PdfIlegivel);
  });
});
