/**
 * Abre o e-mail cru (M13-06, decisão 0157): cabeçalhos, texto, HTML e anexos, pelo mailparser. Aqui também fica o
 * filtro (pergunta E): propaganda, resposta automática e aviso de sistema não abrem conversa nem chamam a IA.
 */
import { createHash } from "node:crypto";
import type { EnderecoDeEmail, MotivoDoFiltro } from "@mago-os/contratos";
import { type AddressObject, type HeaderValue, simpleParser } from "mailparser";
import type { EmailLido } from "./receber.ts";

const TEXTO_MAXIMO = 20_000;
const HTML_MAXIMO = 500_000;
const ANEXOS_MAXIMOS = 10;

function enderecos(v: AddressObject | AddressObject[] | undefined): EnderecoDeEmail[] {
  const lista = Array.isArray(v) ? v : v ? [v] : [];
  const saida: EnderecoDeEmail[] = [];
  const andar = (itens: AddressObject["value"]) => {
    for (const i of itens) {
      if (i.group) andar(i.group);
      else if (i.address && /^[^@\s]{1,64}@[^@\s]{3,253}$/.test(i.address))
        saida.push({ endereco: i.address.toLowerCase(), nome: i.name?.trim().slice(0, 200) || null });
    }
  };
  for (const a of lista) andar(a.value);
  return saida;
}

function textoDoCabecalho(v: HeaderValue | undefined): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ");
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object" && "value" in v) return String((v as { value: unknown }).value ?? "");
  return String(v);
}

const idsDe = (v: string | string[] | undefined): string[] =>
  (Array.isArray(v) ? v : v ? v.split(/\s+/) : [])
    .map((x) => x.trim())
    .filter((x) => x.length > 2 && x.length <= 300);

/** Tira do texto as citações da mensagem anterior ("Em ... escreveu:" e as linhas com ">"). */
export function semCitacoes(texto: string): string {
  const linhas = texto.replace(/\r\n/g, "\n").split("\n");
  const fim = linhas.findIndex(
    (l, i) =>
      /^(em|on|le|am|el)\s.{4,200}(escreveu|wrote|a écrit|schrieb|escribió)\s*:?\s*$/i.test(l.trim()) ||
      /^-{2,}\s*(mensagem original|original message|forwarded message|mensagem encaminhada)\s*-{2,}/i.test(
        l.trim(),
      ) ||
      (/^(de|from):\s/i.test(l.trim()) &&
        i > 0 &&
        linhas[i - 1]?.trim() === "" &&
        /^(enviado|sent|date|data):\s/i.test(linhas[i + 1]?.trim() ?? "")),
  );
  const corte = fim >= 0 ? linhas.slice(0, fim) : linhas;
  return corte
    .filter((l) => !l.startsWith(">"))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * O motivo para filtrar (pergunta E), ou nulo. Resposta automática e aviso de sistema pelos cabeçalhos da RFC 3834 e
 * pelo remetente; propaganda pelo cabeçalho de lista (List-Unsubscribe, Precedence: bulk).
 */
export function motivoDoFiltro(
  h: Map<string, HeaderValue>,
  de: string | null,
  assunto: string,
): MotivoDoFiltro | null {
  const cab = (n: string) => textoDoCabecalho(h.get(n)).toLowerCase();
  const local = (de ?? "").split("@")[0] ?? "";
  if (
    /^(mailer-daemon|postmaster)$/.test(local) ||
    cab("content-type").includes("report-type=delivery-status")
  )
    return "aviso_de_sistema";
  const auto = cab("auto-submitted");
  if (
    (auto && auto !== "no") ||
    cab("x-autoreply") ||
    cab("x-autorespond") ||
    /^(auto|autoreply)$/.test(cab("x-auto-response-suppress").split(",")[0] ?? "") ||
    /^(resposta automática|automatic reply|auto[- ]?reply|out of office|fora do escritório|ausência)\b/i.test(
      assunto,
    )
  )
    return "resposta_automatica";
  const precedencia = cab("precedence");
  if (
    precedencia === "bulk" ||
    precedencia === "list" ||
    precedencia === "junk" ||
    h.has("list") ||
    h.has("list-unsubscribe") ||
    h.has("list-id")
  )
    return "propaganda";
  if (
    /^(no-?reply|do-?not-?reply|nao-?responda|naoresponda|noreply-.+|notifications?|notificacoes?)$/.test(
      local,
    )
  )
    return "aviso_de_sistema";
  return null;
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/**
 * O texto de um e-mail só em HTML, como a pessoa vê: sem script, estilo e cabeçalho, sem o que está escondido
 * (display:none, visibility:hidden, tamanho ou opacidade zero, o atributo hidden) e sem as imagens. É este texto que a
 * IA lê (pergunta F): uma instrução escondida no HTML não chega a ela.
 */
export function textoDoHtml(html: string): string {
  let h = html.slice(0, 2_000_000).replace(/<!--[\s\S]*?-->/g, "");
  h = h.replace(/<(script|style|head|title|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, "");
  // As citações das mensagens anteriores (o Gmail e o Outlook citam em blockquote).
  h = h.replace(/<blockquote\b[\s\S]*?<\/blockquote\s*>/gi, "");
  const escondido =
    /<(\w+)\b[^>]*(?:\bhidden\b|style\s*=\s*["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d])|opacity\s*:\s*0(?![.\d])|max-height\s*:\s*0(?![.\d]))[^"']*["'])[^>]*>[\s\S]*?<\/\1\s*>/gi;
  for (let i = 0; i < 5 && escondido.test(h); i++) h = h.replace(escondido, "");
  h = h
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (t, e: string) => {
      if (e[0] === "#") {
        const n = e[1]?.toLowerCase() === "x" ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
      }
      return ENTIDADES[e.toLowerCase()] ?? t;
    });
  return h
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Abre o e-mail. Sem Message-ID, usa um resumo do conteúdo (o mesmo e-mail lido duas vezes não entra duas vezes). */
export async function abrirEmail(fonte: Buffer): Promise<EmailLido> {
  const m = await simpleParser(fonte, {
    skipImageLinks: true,
    skipTextToHtml: true,
    skipTextLinks: true,
    maxHtmlLengthToParse: HTML_MAXIMO * 4,
  });
  const de = enderecos(m.from)[0] ?? { endereco: "desconhecido@desconhecido.invalid", nome: null };
  const assunto = m.subject?.replace(/\s+/g, " ").trim().slice(0, 300) || null;
  const messageId =
    m.messageId?.trim().slice(0, 300) ||
    `<sem-id-${createHash("sha256").update(fonte).digest("hex").slice(0, 40)}@mago-os>`;
  const entregueA = ["delivered-to", "x-original-to", "envelope-to"]
    .flatMap((n) => {
      const v = m.headers.get(n);
      return Array.isArray(v) ? v.map(String) : v ? [textoDoCabecalho(v)] : [];
    })
    .map((x) => x.replace(/[<>]/g, "").trim().toLowerCase())
    .filter((x) => x.includes("@"));
  // Com HTML, o texto sai dele, como a pessoa vê: sem o que está escondido (instrução para a IA) e sem as imagens.
  const textoCru = typeof m.html === "string" ? textoDoHtml(m.html) || m.text || "" : (m.text ?? "");
  const texto = semCitacoes(textoCru).slice(0, TEXTO_MAXIMO) || null;
  const html = typeof m.html === "string" && m.html.length <= HTML_MAXIMO ? m.html : null;
  const anexos = m.attachments
    .filter((a) => a.contentDisposition !== "inline" || !a.cid || !html?.includes(`cid:${a.cid}`))
    .filter((a) => !a.related)
    .slice(0, ANEXOS_MAXIMOS)
    .map((a) => ({
      nome: a.filename?.slice(0, 200) || "anexo",
      tipo: a.contentType || "application/octet-stream",
      dados: a.content,
    }));
  return {
    messageId,
    emResposta: m.inReplyTo?.trim().slice(0, 300) || null,
    referencias: idsDe(m.references).slice(-50),
    de,
    para: enderecos(m.to),
    cc: enderecos(m.cc),
    entregueA,
    assunto,
    texto,
    html,
    data: m.date ?? null,
    anexos,
    motivoDoFiltro: motivoDoFiltro(m.headers, de.endereco, assunto ?? ""),
  };
}
