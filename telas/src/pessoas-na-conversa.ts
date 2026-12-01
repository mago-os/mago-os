/**
 * Quem da equipe escreveu na conversa (pedido do Sandro em 01/12/2026, decisão 0066): o primeiro nome, com "(você)"
 * quando é a própria pessoa, e uma cor fixa para cada pessoa. O nome e a posição da cor vêm com a conversa
 * (`PessoaNaConversa`), iguais para todos que a veem, mesmo quem não vê a lista de pessoas. A posição é a ordem em que
 * as pessoas entraram na empresa, calculada no servidor sobre todas elas, inclusive as desligadas: as 8 primeiras
 * nunca repetem cor e a cor de ninguém muda quando alguém entra ou sai. Sem a posição, a cor sai do id.
 * A paleta deixa de fora o âmbar (agentes), o amarelo (notas internas) e as cores de situação e de erro (laranja,
 * verde, vermelho) e a secundária (verde-azulado). Os tons ficam em `estilo.css` (`--pessoa-1` a `--pessoa-8`), com
 * contraste AA nos dois temas (conferido em `pessoas-na-conversa.test.ts`).
 */
import type { PessoaNaConversa } from "@mago-os/contratos";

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
 * A cor fixa da pessoa: a posição dela na ordem de entrada na empresa (`posicoes`, que vem com a conversa) ou, quando
 * ela não tem posição, uma conta sobre o id (o mesmo id dá sempre a mesma cor).
 */
export function corDaPessoa(pessoaId: string, posicoes: Readonly<Record<string, number>> = {}): CorDaPessoa {
  const posicao = posicoes[pessoaId];
  if (posicao !== undefined && posicao >= 0)
    return CORES_DAS_PESSOAS[posicao % CORES_DAS_PESSOAS.length] as CorDaPessoa;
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

/** Os nomes e as posições das pessoas que vieram com a conversa, para `nomeNaConversa` e `corDaPessoa`. */
export function dasPessoasDaConversa(pessoas: readonly PessoaNaConversa[] = []): {
  nomes: Record<string, string>;
  posicoes: Record<string, number>;
} {
  return {
    nomes: Object.fromEntries(pessoas.map((p) => [p.id, p.primeiroNome])),
    posicoes: Object.fromEntries(pessoas.map((p) => [p.id, p.posicao])),
  };
}
