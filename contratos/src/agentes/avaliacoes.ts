/**
 * 👍 e 👎 nas respostas dos agentes (M12-07, decisão 0125). Quem vê uma resposta de agente pode avaliar; no 👎, a
 * correção (a resposta certa) vira um exemplo de boa resposta do agente ou uma memória dele, a pessoa escolhe. O 👍
 * pode guardar a resposta como bom exemplo. Os exemplos mais parecidos com o pedido entram no contexto do agente,
 * como modelo e nunca como ordem.
 *
 * Travas (decisão C): CPF, cartão e senha saem do pedido e da resposta; o exemplo que fala de dinheiro ou de promessa e
 * veio de quem não é administrador espera aprovação, sem vencer.
 */
import { type Static, Type } from "typebox";
import { DataHora, Id, OuNulo } from "../comum.ts";

/** Quantos exemplos vão para o contexto de uma execução, e até quantos caracteres no total. */
export const EXEMPLOS_NO_CONTEXTO = 3;
export const CARACTERES_DE_EXEMPLOS_NO_CONTEXTO = 3000;
export const CARACTERES_MAXIMOS_DO_PEDIDO = 2000;
export const CARACTERES_MAXIMOS_DA_RESPOSTA = 4000;

export const TIPOS_DE_RESPOSTA = [
  "mensagem_do_coordenador",
  "sugestao_de_resposta",
  "sugestao_do_chamado",
  "entrega_de_tarefa",
  "mensagem_ao_contato",
] as const;
export const TipoDeResposta = Type.Enum(TIPOS_DE_RESPOSTA);
export type TipoDeResposta = Static<typeof TipoDeResposta>;

export const NotaDaResposta = Type.Union([Type.Literal("boa"), Type.Literal("ruim")]);
export type NotaDaResposta = Static<typeof NotaDaResposta>;

export const OQueAprende = Type.Union([Type.Literal("exemplo"), Type.Literal("memoria")]);
export type OQueAprende = Static<typeof OQueAprende>;

/** Avaliar uma resposta (troca a avaliação anterior da mesma pessoa). */
export const PedidoDeAvaliacao = Type.Object(
  {
    tipo: TipoDeResposta,
    id: Id,
    nota: NotaDaResposta,
    /** No 👎: a correção ou a resposta certa. */
    correcao: Type.Optional(Type.String({ minLength: 1, maxLength: CARACTERES_MAXIMOS_DA_RESPOSTA })),
    /** No 👎 com correção: vira exemplo (o padrão) ou memória do agente. No 👍: "exemplo" guarda como bom exemplo. */
    aprender: Type.Optional(OQueAprende),
  },
  { additionalProperties: false },
);
export type PedidoDeAvaliacao = Static<typeof PedidoDeAvaliacao>;

export const AvaliacaoDeResposta = Type.Object(
  {
    id: Id,
    agenteId: Id,
    tipo: TipoDeResposta,
    respostaId: Id,
    nota: NotaDaResposta,
    correcao: OuNulo(Type.String()),
    virou: OuNulo(OQueAprende),
    exemploId: OuNulo(Id),
    memoriaId: OuNulo(Id),
    avaliadaPor: Id,
    criadaEm: DataHora,
    /** O exemplo que nasceu dela espera aprovação (fala de dinheiro ou promessa). */
    esperaAprovacao: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type AvaliacaoDeResposta = Static<typeof AvaliacaoDeResposta>;

export const SituacaoDoExemplo = Type.Union([
  Type.Literal("ativo"),
  Type.Literal("aguardando_aprovacao"),
  Type.Literal("apagado"),
]);
export type SituacaoDoExemplo = Static<typeof SituacaoDoExemplo>;

export const ExemploDeResposta = Type.Object(
  {
    id: Id,
    agenteId: Id,
    pedido: Type.String(),
    resposta: Type.String(),
    origem: Type.Union([
      Type.Literal("bom_exemplo"),
      Type.Literal("correcao"),
      Type.Literal("tela"),
      // M12-13: veio de um agente importado.
      Type.Literal("importacao"),
    ]),
    situacao: SituacaoDoExemplo,
    criadoPor: OuNulo(Id),
    criadoEm: DataHora,
    atualizadoEm: DataHora,
  },
  { additionalProperties: false },
);
export type ExemploDeResposta = Static<typeof ExemploDeResposta>;

/** Criar (na tela) ou mudar um exemplo. */
export const PedidoDeExemplo = Type.Object(
  {
    pedido: Type.String({ minLength: 1, maxLength: CARACTERES_MAXIMOS_DO_PEDIDO }),
    resposta: Type.String({ minLength: 1, maxLength: CARACTERES_MAXIMOS_DA_RESPOSTA }),
  },
  { additionalProperties: false },
);
export type PedidoDeExemplo = Static<typeof PedidoDeExemplo>;

/** Os números do mês de um agente (no fuso da empresa). */
export const NumerosDasAvaliacoes = Type.Object(
  {
    boas: Type.Integer({ minimum: 0 }),
    ruins: Type.Integer({ minimum: 0 }),
    correcoes: Type.Integer({ minimum: 0 }),
    exemplosAtivos: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);
export type NumerosDasAvaliacoes = Static<typeof NumerosDasAvaliacoes>;

/** Uma avaliação na tela de exemplos e correções, com o que foi avaliado. */
export const CorrecaoNaLista = Type.Object(
  {
    avaliacao: AvaliacaoDeResposta,
    resposta: Type.String(),
  },
  { additionalProperties: false },
);
export type CorrecaoNaLista = Static<typeof CorrecaoNaLista>;
