/**
 * O PDF da proposta e o comprovante do aceite (M9-08, decisão 0076), com a pdf-lib: o logo da empresa (PNG ou JPG; o
 * WebP fica de fora, só o nome), um tom neutro, os itens, o total, as condições e a validade. O texto passa pela
 * codificação das fontes padrão do PDF (WinAnsi): acentos do português entram; o que não couber vira "?".
 */
import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";

export interface DadosDoPdfDaProposta {
  empresa: string;
  logo: { imagem: Buffer; tipo: string } | null;
  numero: number;
  versao: number;
  titulo: string;
  contato: string;
  feitaEm: string;
  validaAte: string;
  moeda: string;
  itens: {
    nome: string;
    descricao: string | null;
    quantidade: number;
    precoCentavos: number;
    descontoPorcento: number;
  }[];
  valorCentavos: number;
  condicoes: string;
  /** As condições de pagamento em uma frase (M10-06). */
  pagamento: string;
}

export interface DadosDoComprovante {
  empresa: string;
  logo: { imagem: Buffer; tipo: string } | null;
  numero: number;
  versao: number;
  titulo: string;
  contato: string;
  valor: string;
  nome: string;
  meio: string;
  destino: string;
  aceitoEm: string;
  ip: string | null;
  aparelho: string | null;
  pdfSha256: string;
  confirmacaoId: string;
}

const A4: [number, number] = [595.28, 841.89];
const MARGEM = 50;
const TINTA = rgb(0.13, 0.13, 0.15);
const CINZA = rgb(0.42, 0.42, 0.46);
const LINHA = rgb(0.85, 0.85, 0.87);
const DESTAQUE = rgb(0.2, 0.22, 0.28);

/** Só o que as fontes padrão (WinAnsi) desenham; o resto vira "?" (aspas e travessões viram os simples). */
export function textoSeguro(t: string): string {
  return t
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[  ]/g, " ")
    .replace(/\t/g, " ")
    .replace(/[^\n\x20-\x7E¡-ÿ]/g, "?");
}

const dinheiro = (centavos: number, moeda: string) =>
  textoSeguro((centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: moeda }));

/** Quebra o texto em linhas que cabem na largura. */
function quebrar(texto: string, fonte: PDFFont, tamanho: number, largura: number): string[] {
  const linhas: string[] = [];
  for (const paragrafo of textoSeguro(texto).split("\n")) {
    let atual = "";
    for (const palavra of paragrafo.split(/ +/)) {
      const tentativa = atual ? `${atual} ${palavra}` : palavra;
      if (fonte.widthOfTextAtSize(tentativa, tamanho) <= largura) atual = tentativa;
      else {
        if (atual) linhas.push(atual);
        // Palavra maior que a linha: corta.
        let resto = palavra;
        while (fonte.widthOfTextAtSize(resto, tamanho) > largura && resto.length > 1) {
          let n = resto.length;
          while (n > 1 && fonte.widthOfTextAtSize(resto.slice(0, n), tamanho) > largura) n -= 1;
          linhas.push(resto.slice(0, n));
          resto = resto.slice(n);
        }
        atual = resto;
      }
    }
    linhas.push(atual);
  }
  return linhas;
}

/** O documento com o cursor que pula de página. */
class Folha {
  pagina: PDFPage;
  y: number;
  readonly doc: PDFDocument;
  readonly fonte: PDFFont;
  readonly negrito: PDFFont;
  constructor(doc: PDFDocument, fonte: PDFFont, negrito: PDFFont) {
    this.doc = doc;
    this.fonte = fonte;
    this.negrito = negrito;
    this.pagina = doc.addPage(A4);
    this.y = A4[1] - MARGEM;
  }
  get largura() {
    return A4[0] - 2 * MARGEM;
  }
  espaco(altura: number) {
    if (this.y - altura < MARGEM + 30) {
      this.pagina = this.doc.addPage(A4);
      this.y = A4[1] - MARGEM;
    }
  }
  texto(
    t: string,
    o: { tamanho?: number; negrito?: boolean; cor?: ReturnType<typeof rgb>; x?: number } = {},
  ) {
    const tamanho = o.tamanho ?? 10;
    const fonte = o.negrito ? this.negrito : this.fonte;
    for (const linha of quebrar(t, fonte, tamanho, this.largura - (o.x ?? 0))) {
      this.espaco(tamanho + 4);
      this.pagina.drawText(linha, {
        x: MARGEM + (o.x ?? 0),
        y: this.y - tamanho,
        size: tamanho,
        font: fonte,
        color: o.cor ?? TINTA,
      });
      this.y -= tamanho + 4;
    }
  }
  linha() {
    this.espaco(10);
    this.y -= 4;
    this.pagina.drawLine({
      start: { x: MARGEM, y: this.y },
      end: { x: A4[0] - MARGEM, y: this.y },
      thickness: 0.6,
      color: LINHA,
    });
    this.y -= 8;
  }
  pular(n = 8) {
    this.y -= n;
  }
}

async function abrir(): Promise<{ doc: PDFDocument; fonte: PDFFont; negrito: PDFFont }> {
  const doc = await PDFDocument.create();
  doc.setProducer("Mago OS");
  doc.setCreator("Mago OS");
  return {
    doc,
    fonte: await doc.embedFont(StandardFonts.Helvetica),
    negrito: await doc.embedFont(StandardFonts.HelveticaBold),
  };
}

/** O cabeçalho: o logo (se PNG ou JPG) e o nome da empresa. */
async function cabecalho(f: Folha, empresa: string, logo: DadosDoPdfDaProposta["logo"]) {
  let alturaDoLogo = 0;
  if (logo && (logo.tipo === "image/png" || logo.tipo === "image/jpeg")) {
    try {
      const img =
        logo.tipo === "image/png" ? await f.doc.embedPng(logo.imagem) : await f.doc.embedJpg(logo.imagem);
      const escala = Math.min(140 / img.width, 48 / img.height, 1);
      alturaDoLogo = img.height * escala;
      f.pagina.drawImage(img, {
        x: MARGEM,
        y: f.y - alturaDoLogo,
        width: img.width * escala,
        height: alturaDoLogo,
      });
    } catch {
      alturaDoLogo = 0;
    }
  }
  const nome = textoSeguro(empresa);
  const largura = f.negrito.widthOfTextAtSize(nome, 13);
  f.pagina.drawText(nome, {
    x: A4[0] - MARGEM - Math.min(largura, f.largura),
    y: f.y - 14,
    size: 13,
    font: f.negrito,
    color: DESTAQUE,
  });
  f.y -= Math.max(alturaDoLogo, 20) + 14;
  f.linha();
}

/** Numera as páginas e põe o pé. */
function rodape(doc: PDFDocument, fonte: PDFFont, texto: string) {
  const paginas = doc.getPages();
  paginas.forEach((p, i) => {
    p.drawText(textoSeguro(`${texto} · página ${i + 1} de ${paginas.length}`), {
      x: MARGEM,
      y: MARGEM - 10,
      size: 8,
      font: fonte,
      color: CINZA,
    });
  });
}

export async function pdfDaProposta(d: DadosDoPdfDaProposta): Promise<Buffer> {
  const { doc, fonte, negrito } = await abrir();
  doc.setTitle(textoSeguro(`Proposta ${d.numero} - ${d.titulo}`));
  const f = new Folha(doc, fonte, negrito);
  await cabecalho(f, d.empresa, d.logo);
  f.texto(`Proposta Nº ${d.numero}${d.versao > 1 ? ` (versão ${d.versao})` : ""}`, {
    tamanho: 18,
    negrito: true,
  });
  f.pular(2);
  f.texto(d.titulo, { tamanho: 12 });
  f.pular(6);
  f.texto(`Para: ${d.contato}`, { cor: CINZA });
  f.texto(`Feita em ${d.feitaEm} · Válida até ${d.validaAte}`, { cor: CINZA });
  f.pular(10);

  // A tabela dos itens.
  // O total fica alinhado à direita, na margem.
  const colunas = { qtd: 270, preco: 315, desconto: 395, total: 0 };
  const aDireita = (t: string, tamanho: number, fonte: PDFFont) =>
    f.largura - fonte.widthOfTextAtSize(t, tamanho);
  f.espaco(20);
  for (const [t, x] of [
    ["Item", 0],
    ["Qtd.", colunas.qtd],
    ["Preço", colunas.preco],
    ["Desc.", colunas.desconto],
    ["Total", aDireita("Total", 9, negrito)],
  ] as const)
    f.pagina.drawText(textoSeguro(t), { x: MARGEM + x, y: f.y - 9, size: 9, font: negrito, color: CINZA });
  f.y -= 14;
  f.linha();
  for (const i of d.itens) {
    const total = Math.round(i.precoCentavos * i.quantidade * (1 - i.descontoPorcento / 100));
    const linhas = quebrar(i.nome, negrito, 10, colunas.qtd - 10);
    f.espaco(14 * linhas.length + 6);
    const topo = f.y;
    linhas.forEach((l, k) => {
      f.pagina.drawText(l, { x: MARGEM, y: topo - 10 - k * 14, size: 10, font: negrito, color: TINTA });
    });
    const numeros: [string, number][] = [
      [i.quantidade.toLocaleString("pt-BR"), colunas.qtd],
      [dinheiro(i.precoCentavos, d.moeda), colunas.preco],
      [i.descontoPorcento ? `${i.descontoPorcento.toLocaleString("pt-BR")}%` : "-", colunas.desconto],
      [dinheiro(total, d.moeda), aDireita(dinheiro(total, d.moeda), 9, fonte)],
    ];
    for (const [t, x] of numeros)
      f.pagina.drawText(textoSeguro(t), { x: MARGEM + x, y: topo - 10, size: 9, font: fonte, color: TINTA });
    f.y = topo - 14 * linhas.length;
    if (i.descricao?.trim()) f.texto(i.descricao.trim().slice(0, 400), { tamanho: 8, cor: CINZA });
    f.linha();
  }
  f.espaco(24);
  const total = `Total: ${dinheiro(d.valorCentavos, d.moeda)}`;
  f.pagina.drawText(total, {
    x: A4[0] - MARGEM - negrito.widthOfTextAtSize(total, 13),
    y: f.y - 13,
    size: 13,
    font: negrito,
    color: TINTA,
  });
  f.y -= 26;
  f.pular(6);
  f.texto("Pagamento", { tamanho: 11, negrito: true });
  f.texto(d.pagamento, { tamanho: 10 });
  if (d.condicoes.trim()) {
    f.pular(6);
    f.texto("Condições", { tamanho: 11, negrito: true });
    f.texto(d.condicoes.trim(), { tamanho: 10 });
  }
  rodape(doc, fonte, `${d.empresa} · Proposta Nº ${d.numero}, versão ${d.versao}`);
  return Buffer.from(await doc.save());
}

export async function pdfDoComprovante(d: DadosDoComprovante): Promise<Buffer> {
  const { doc, fonte, negrito } = await abrir();
  doc.setTitle(textoSeguro(`Comprovante de aceite - Proposta ${d.numero}`));
  const f = new Folha(doc, fonte, negrito);
  await cabecalho(f, d.empresa, d.logo);
  f.texto("Comprovante de aceite", { tamanho: 18, negrito: true });
  f.pular(4);
  f.texto(
    `${d.nome} aceitou a Proposta Nº ${d.numero} (versão ${d.versao}), "${d.titulo}", de ${d.empresa}, no valor de ${d.valor}.`,
    { tamanho: 11 },
  );
  f.pular(10);
  const linha = (rotulo: string, valor: string) => {
    f.texto(rotulo, { tamanho: 9, negrito: true, cor: CINZA });
    f.texto(valor, { tamanho: 10 });
    f.pular(4);
  };
  linha("Contato da proposta", d.contato);
  linha("Nome confirmado por quem aceitou", d.nome);
  linha("Identidade confirmada por", `Código de uso único enviado por ${d.meio} para ${d.destino}`);
  linha("Data e hora do aceite", d.aceitoEm);
  linha("IP", d.ip ?? "não informado");
  linha("Aparelho", d.aparelho ?? "não informado");
  linha("Impressão digital (SHA-256) do PDF da proposta aceita", d.pdfSha256);
  linha("Registro da confirmação", d.confirmacaoId);
  f.pular(8);
  f.texto(
    "Aceite simples registrado pelo Mago OS: quem aceitou confirmou o nome e digitou o código de uso único recebido pela conversa com a empresa. A impressão digital identifica exatamente o documento aceito: qualquer mudança no PDF muda esse número.",
    { tamanho: 9, cor: CINZA },
  );
  rodape(doc, fonte, `${d.empresa} · Comprovante de aceite da Proposta Nº ${d.numero}`);
  return Buffer.from(await doc.save());
}
