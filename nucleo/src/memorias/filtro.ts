/**
 * O que se confere numa memória sem IA e sem custo (M12-01, decisão 0120):
 * 1. Dados sensíveis por padrão: CPF (com o dígito verificador), cartão (com o algoritmo de Luhn), senhas, tokens e
 *    chaves de API viram uma marca ("[CPF removido]"), e o resto da memória fica.
 * 2. "Dinheiro ou promessa" por palavras (pergunta B): preço, desconto, prazo, garantia, reembolso e parecidas. Erra
 *    para o lado de pedir aprovação, nunca para o de deixar passar.
 */

const soDigitos = (t: string) => t.replace(/\D/g, "");

/** O CPF é válido pelos dois dígitos verificadores (e não é uma sequência repetida, como 111.111.111-11). */
export function cpfValido(texto: string): boolean {
  const d = soDigitos(texto);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const digito = (ate: number) => {
    let soma = 0;
    for (let i = 0; i < ate; i++) soma += Number(d[i]) * (ate + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  return digito(9) === Number(d[9]) && digito(10) === Number(d[10]);
}

/** O número de cartão passa no algoritmo de Luhn (13 a 19 dígitos). */
export function cartaoValido(texto: string): boolean {
  const d = soDigitos(texto);
  if (d.length < 13 || d.length > 19 || /^(\d)\1+$/.test(d)) return false;
  let soma = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    soma += n;
  }
  return soma % 10 === 0;
}

const CPF = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const CARTAO = /\b(?:\d[ -]?){12,18}\d\b/g;
/**
 * "senha: x", "a senha do painel é x", "password = x", "token: x" (a palavra fica, o valor sai). Entre a palavra e o
 * valor cabem até 3 palavras ("do painel novo") antes do ":", "=", "é" ou "era".
 */
const SENHA =
  /\b(senha|password|passwd|pin|token|chave de acesso|c[oó]digo de acesso)((?:\s+[^\s:=]+){0,3}?\s*(?:[:=]|\s(?:é|e|eh|era)\s)\s*)(?!\[)(\S+)/gi;
/** Chaves de API conhecidas pelo formato (Anthropic, OpenAI, GitHub, Slack, Google, AWS e JWT). */
const CHAVES = [
  /\bsk-ant-[A-Za-z0-9_-]{10,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abpr]-[A-Za-z0-9-]{10,}/g,
  /\bAIza[A-Za-z0-9_-]{30,}/g,
  /\bAKIA[A-Z0-9]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
];

export interface TextoFiltrado {
  texto: string;
  /** O que foi mascarado (só os tipos, nunca o valor). */
  removidos: ("cpf" | "cartao" | "senha" | "chave")[];
}

/** Mascara CPF, cartão, senhas e chaves. Número parecido que não passa na conferência fica como está. */
export function filtrarSensiveis(texto: string): TextoFiltrado {
  const removidos = new Set<TextoFiltrado["removidos"][number]>();
  let t = texto;
  for (const chave of CHAVES)
    t = t.replace(chave, () => {
      removidos.add("chave");
      return "[chave removida]";
    });
  t = t.replace(SENHA, (_tudo, palavra: string, meio: string) => {
    removidos.add("senha");
    return `${palavra}${meio}[senha removida]`;
  });
  t = t.replace(CPF, (achado) => {
    if (!cpfValido(achado)) return achado;
    removidos.add("cpf");
    return "[CPF removido]";
  });
  t = t.replace(CARTAO, (achado) => {
    if (!cartaoValido(achado)) return achado;
    removidos.add("cartao");
    return "[cartão removido]";
  });
  return { texto: t, removidos: [...removidos] };
}

const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** As palavras de dinheiro ou promessa (sem acento; a raiz pega as variações). */
const DINHEIRO_OU_PROMESSA = [
  /r\$/,
  /\d+\s*%/,
  /\b(us\$|u\$|€|eur|usd|reais|real)\b/,
  /\bpreco/,
  /\bvalor/,
  /\bcusto/,
  /\bcobr[aeo]/,
  /\bdesconto/,
  /\bpromo(cao|coes)/,
  /\bparcel/,
  /\bpagamento/,
  /\bpagar\b/,
  /\bboleto/,
  /\bpix\b/,
  /\bjuros/,
  /\bmulta/,
  /\breembols/,
  /\bdevolu/,
  /\bestorn/,
  /\bgarant/,
  /\bprazo/,
  /\bentrega em\b/,
  /\bgratis\b/,
  /\bgratuit/,
  /\bbonus\b/,
  /\bbrinde/,
  /\bcortesia/,
  /\bcomiss/,
  /\bpromet/,
  /\bcompromet/,
  /\bsem custo/,
  /\bde graca\b/,
];

/** A memória fala de dinheiro ou de promessa ao cliente (pede aprovação quando quem disse não é gestor). */
export function falaDeDinheiroOuPromessa(texto: string): boolean {
  const t = semAcento(texto);
  return DINHEIRO_OU_PROMESSA.some((r) => r.test(t));
}
