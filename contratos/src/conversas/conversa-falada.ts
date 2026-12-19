/**
 * A conversa falada com o coordenador (M12-15, decisão 0133). O reconhecimento e a fala são do próprio aparelho
 * (navegador): ao núcleo chega só o texto reconhecido, com a marca `porVoz`. Por voz, o que mexe com dinheiro, manda
 * algo para fora ou apaga não roda na hora: o núcleo guarda a chamada exata e a pessoa confirma falando ("sim") ou no
 * cartão. Confirmada, roda exatamente a chamada guardada, sem a IA gerar de novo; as regras do agente continuam
 * valendo (o que pede aprovação vai para a aprovação).
 */
import { type Static, Type } from "typebox";
import { DataHora, Id, OuNulo, Texto } from "../comum.ts";

/**
 * As ferramentas que, numa mensagem falada, esperam a confirmação. Um teste barra ferramenta nova de dinheiro, de
 * envio para fora ou de apagar que fique fora desta lista.
 */
export const FERRAMENTAS_QUE_CONFIRMAM_NA_VOZ = [
  // Dinheiro.
  "lancar_despesa",
  "lancar_receita",
  "criar_cobranca",
  "dar_baixa",
  "decidir_reembolso",
  "pedir_reembolso",
  // Algo que sai da empresa (para um contato ou cliente).
  "mandar_mensagem_ao_contato",
  "enviar_midia",
  "enviar_proposta",
  "responder_chamado",
  // Apagar.
  "esquecer",
] as const;
export type FerramentaQueConfirmaNaVoz = (typeof FERRAMENTAS_QUE_CONFIRMAM_NA_VOZ)[number];

export function confirmaNaVoz(ferramenta: string): boolean {
  return (FERRAMENTAS_QUE_CONFIRMAM_NA_VOZ as readonly string[]).includes(ferramenta);
}

export const SITUACOES_DA_CONFIRMACAO = ["pendente", "confirmada", "cancelada", "falhou"] as const;
export const SituacaoDaConfirmacao = Type.Union(
  [Type.Literal("pendente"), Type.Literal("confirmada"), Type.Literal("cancelada"), Type.Literal("falhou")],
  { description: "pendente, confirmada, cancelada ou falhou." },
);
export type SituacaoDaConfirmacao = (typeof SITUACOES_DA_CONFIRMACAO)[number];

/** Uma ação guardada na conversa falada, esperando o "sim" da pessoa (o cartão Confirmar e Cancelar). */
export const ConfirmacaoDeVoz = Type.Object(
  {
    id: Id,
    conversaId: Id,
    ferramenta: Type.String({ pattern: "^[a-z_]{2,60}$" }),
    resumo: Texto(300, "O que vai ser feito, em uma frase."),
    situacao: SituacaoDaConfirmacao,
    /** O que aconteceu depois de confirmada (feito, foi para a aprovação ou o erro). */
    observacao: OuNulo(Texto(1000, "O que aconteceu.")),
    criadaEm: DataHora,
    decididaEm: OuNulo(DataHora),
  },
  { additionalProperties: false },
);
export type ConfirmacaoDeVoz = Static<typeof ConfirmacaoDeVoz>;

/** Quanto tempo a ação guardada espera o "sim". Depois disso, cancela sozinha. */
export const MINUTOS_PARA_CONFIRMAR = 10;

const SIM = new Set([
  "sim",
  "confirmo",
  "confirma",
  "confirmado",
  "pode",
  "pode fazer",
  "pode sim",
  "sim pode",
  "sim confirmo",
  "isso",
  "isso mesmo",
  "manda",
  "pode mandar",
  "faz",
  "faça",
  "ok",
  "tá bom",
  "ta bom",
  "beleza",
  "certo",
]);
const NAO = new Set([
  "não",
  "nao",
  "cancela",
  "cancelar",
  "cancele",
  "não faz",
  "nao faz",
  "não faça",
  "nao faca",
  "não manda",
  "nao manda",
  "não precisa",
  "nao precisa",
  "deixa",
  "deixa pra lá",
  "deixa pra la",
  "esquece",
  "para",
]);

/**
 * O "sim" ou o "não" falado (ou escrito) para a ação guardada. Só a resposta curta e clara conta: qualquer outra
 * frase é uma mensagem nova, e a ação guardada é cancelada.
 */
export function respostaDaConfirmacao(texto: string): "sim" | "nao" | null {
  const limpo = texto
    .toLowerCase()
    .normalize("NFC")
    .replace(/[.,!?;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (SIM.has(limpo)) return "sim";
  if (NAO.has(limpo)) return "nao";
  return null;
}

/** O que vai ao coordenador junto da mensagem falada: responder curto e pôr os detalhes num bloco para a tela. */
export const INSTRUCAO_DA_CONVERSA_FALADA = `# Conversa falada

A pessoa está falando com você pela voz do aparelho: a sua resposta é lida em voz alta.

- Responda curto, em até três frases faladas, em linguagem de conversa, sem markdown na parte falada.
- Listas, tabelas, links, valores, números longos e detalhes vão depois da parte falada, num bloco que a tela mostra.
  A tela não lê esse bloco em voz alta e avisa sozinha que os detalhes estão nela: não diga isso.
- Use as ferramentas como no chat escrito. Lançar ou pagar, mandar algo para um contato ou cliente e apagar não rodam
  na hora: a ferramenta devolve que a ação está guardada, e a tela lê o resumo dela e pergunta se a pessoa confirma.
  Então responda só com uma frase curta de que está esperando a confirmação. Não repita a ferramenta: o "sim" da
  pessoa roda exatamente o que foi guardado.
- Trabalho demorado vira tarefa, como no chat: diga que começou e que avisa quando terminar.`;

/** Aviso na primeira vez que a pessoa abre a conversa falada no aparelho. */
export const AVISO_DO_RECONHECIMENTO =
  "O reconhecimento usa o serviço do seu navegador (Google no Chrome, Apple no Safari). O áudio não passa pelo Mago OS: só o texto reconhecido.";

/** Ações de auditoria da conversa falada. */
export const ACOES_DA_CONVERSA_FALADA = ["conversa_falada.confirmou", "conversa_falada.cancelou"] as const;

/** O que a tela manda ao confirmar ou cancelar a ação guardada (o botão ou o "sim" e o "não" falados). */
export const PedidoDeConfirmacaoDeVoz = Type.Object(
  {
    decisao: Type.Union([Type.Literal("confirmar"), Type.Literal("cancelar")]),
    /** A pessoa respondeu falando (o "sim" ou o "não" entram na conversa como mensagem falada). */
    porVoz: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type PedidoDeConfirmacaoDeVoz = Static<typeof PedidoDeConfirmacaoDeVoz>;
