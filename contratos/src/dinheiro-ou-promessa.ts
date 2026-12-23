/**
 * Dinheiro ou promessa ao cliente (M12-01, M12-07 e decisão 0139): a lista de palavras, sem IA, que faz uma memória,
 * um exemplo de resposta ou uma mudança nas instruções de um agente esperar a aprovação de um administrador quando
 * quem escreveu não é administrador nem gestor. Fica nos contratos porque a tela também avisa ao salvar.
 */
const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** As palavras de dinheiro ou promessa (sem acento; a raiz pega as variações). */
export const DINHEIRO_OU_PROMESSA = [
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

/** As frases que a versão nova acrescenta ou muda em relação à anterior (o trecho que a regra olha). */
export function trechoNovo(antes: string, depois: string): string {
  const partes = (t: string) =>
    t
      .split(/\n|(?<=[.!?])\s+/)
      .map((l) => l.trim())
      .filter(Boolean);
  const velhas = new Set(partes(antes));
  return partes(depois)
    .filter((l) => !velhas.has(l))
    .join("\n");
}
