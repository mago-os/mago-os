/**
 * Quem da equipe escreveu na conversa (pedido do Sandro em 01/12/2026, decisão 0066): o primeiro nome, com "(você)"
 * quando é a própria pessoa, e uma cor fixa para cada pessoa. A cor segue a ordem em que as pessoas entraram na
 * empresa (o vínculo, que nasce em ordem de tempo, inclusive os desligados): as 8 primeiras nunca repetem cor e a cor
 * de ninguém muda quando alguém entra ou sai. Sem a lista das pessoas (quem não pode ver a equipe), a cor sai do id.
 * A paleta deixa de fora o âmbar (agentes), o amarelo (notas internas) e as cores de situação e de erro (laranja,
 * verde, vermelho) e a secundária (verde-azulado). Os tons ficam em `estilo.css` (`--pessoa-1` a `--pessoa-8`), com
 * contraste AA nos dois temas (conferido em `pessoas-na-conversa.test.ts`).
 */

/** As classes de cada cor: o nome em cima da mensagem, a borda do quadro e o ponto. */
export const CORES_DAS_PESSOAS = [
  { texto: "text-pessoa-1", borda: "border-pessoa-1/60" },
  { texto: "text-pessoa-2", borda: "border-pessoa-2/60" },
  { texto: "text-pessoa-3", borda: "border-pessoa-3/60" },
  { texto: "text-pessoa-4", borda: "border-pessoa-4/60" },
  { texto: "text-pessoa-5", borda: "border-pessoa-5/60" },
  { texto: "text-pessoa-6", borda: "border-pessoa-6/60" },
  { texto: "text-pessoa-7", borda: "border-pessoa-7/60" },
  { texto: "text-pessoa-8", borda: "border-pessoa-8/60" },
] as const;

export type CorDaPessoa = (typeof CORES_DAS_PESSOAS)[number];

/**
 * A cor fixa da pessoa: a posição dela na ordem de entrada na empresa (`ordem`, os ids das pessoas pelo vínculo) ou,
 * quando ela não está na lista, uma conta sobre o id (o mesmo id dá sempre a mesma cor).
 */
export function corDaPessoa(pessoaId: string, ordem: readonly string[] = []): CorDaPessoa {
  const posicao = ordem.indexOf(pessoaId);
  if (posicao >= 0) return CORES_DAS_PESSOAS[posicao % CORES_DAS_PESSOAS.length] as CorDaPessoa;
  let soma = 0;
  for (const letra of pessoaId) soma = (soma * 31 + letra.charCodeAt(0)) >>> 0;
  return CORES_DAS_PESSOAS[soma % CORES_DAS_PESSOAS.length] as CorDaPessoa;
}

export const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0] || nome;

/** O nome da pessoa como a conversa mostra: o primeiro nome, e "(você)" quando é quem está olhando. */
export function nomeNaConversa(pessoaId: string, euId: string, nomes: Record<string, string>): string {
  const nome = nomes[pessoaId];
  if (pessoaId === euId) return nome ? `${primeiroNome(nome)} (você)` : "Você";
  return nome ? primeiroNome(nome) : "Alguém da equipe";
}

/** Os ids das pessoas na ordem em que entraram na empresa (o id do vínculo nasce em ordem de tempo). */
export const ordemDasPessoas = (pessoas: readonly { id: string; vinculoId: string }[]) =>
  [...pessoas]
    .sort((a, b) => (a.vinculoId < b.vinculoId ? -1 : a.vinculoId > b.vinculoId ? 1 : 0))
    .map((p) => p.id);
