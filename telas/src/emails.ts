/**
 * As contas da visão "E-mails" (M13-06, decisão 0157 item 10), fora da tela para terem teste: ler e escrever listas de
 * endereços, quem recebe a resposta (só quem escreveu ou todos) e o assunto da resposta e do encaminhamento.
 */
import { type EnderecoDeEmail, FORMATO_DE_EMAIL, type MensagemDaConversa } from "@mago-os/contratos";

/** "Ana <ana@x.com>, bia@y.com" vira a lista de endereços; o que não parece endereço volta em "ruins". */
export function lerEnderecos(texto: string): { enderecos: EnderecoDeEmail[]; ruins: string[] } {
  const enderecos: EnderecoDeEmail[] = [];
  const ruins: string[] = [];
  const visto = new Set<string>();
  for (const parte of texto.split(/[,;\n]+/)) {
    const p = parte.trim();
    if (!p) continue;
    const comNome = /^"?([^"<]*?)"?\s*<([^<>]+)>$/.exec(p);
    const endereco = (comNome ? comNome[2] : p)?.trim().toLowerCase() ?? "";
    const nome = comNome?.[1]?.trim() || null;
    if (!FORMATO_DE_EMAIL.test(endereco)) {
      ruins.push(p);
      continue;
    }
    if (visto.has(endereco)) continue;
    visto.add(endereco);
    enderecos.push({ endereco, nome });
  }
  return { enderecos, ruins };
}

/** A lista como a pessoa lê e edita. */
export function escreverEnderecos(lista: readonly EnderecoDeEmail[]): string {
  return lista.map((p) => (p.nome ? `${p.nome} <${p.endereco}>` : p.endereco)).join(", ");
}

/**
 * Para quem vai a resposta: ao último e-mail que chegou (ou, sem ele, ao último que saiu). "Responder" vai só a quem
 * escreveu; "responder a todos" põe em cópia os outros da troca. Os endereços da empresa nunca entram.
 */
export function destinatariosDaResposta(
  mensagens: readonly MensagemDaConversa[],
  todos: boolean,
  daEmpresa: ReadonlySet<string>,
): { para: EnderecoDeEmail[]; cc: EnderecoDeEmail[] } {
  const comEmail = mensagens.filter((m) => m.email && m.direcao !== "interna");
  const chegou = [...comEmail].reverse().find((m) => m.direcao === "chegou");
  const base = chegou ?? comEmail.at(-1);
  if (!base?.email) return { para: [], cc: [] };
  const visto = new Set<string>();
  const limpar = (l: readonly EnderecoDeEmail[]) =>
    l.filter((p) => {
      const e = p.endereco.toLowerCase();
      if (daEmpresa.has(e) || visto.has(e)) return false;
      visto.add(e);
      return true;
    });
  // O último que chegou: responde a quem escreveu. O último que saiu: de novo a quem ele foi.
  const para = limpar(chegou ? [base.email.de] : base.email.para);
  if (!todos) return { para, cc: [] };
  const cc = limpar(chegou ? [...base.email.para, ...base.email.cc] : base.email.cc);
  return para.length > 0 ? { para, cc } : { para: cc.slice(0, 1), cc: cc.slice(1) };
}

/** O assunto com o prefixo (Re: ou Enc:), sem repetir quando já tem. */
export function assuntoCom(prefixo: "Re" | "Enc", assunto: string | null | undefined): string {
  const a = (assunto ?? "").trim() || "(sem assunto)";
  const ja = prefixo === "Re" ? /^(re|res)\s*:/i : /^(enc|fwd?|tr)\s*:/i;
  return ja.test(a) ? a : `${prefixo}: ${a}`;
}
