/**
 * Memória de relacionamento (M12-03, decisão 0122). A conversa resolvida ou parada, o chamado resolvido e o negócio
 * fechado viram um episódio, guardado como aconteceu. A fila tira dele os fatos do contato, cada um com a frase exata
 * de onde saiu (as provas), quem disse e desde quando vale. A promessa do nosso lado vira compromisso; com prazo, vira
 * tarefa com responsável.
 *
 * Regras:
 * 1. A frase citada precisa estar no episódio; sem isso, o fato é descartado (o modelo não inventa).
 * 2. CPF, cartão e senhas são mascarados; saúde é descartada.
 * 3. Fato dito pelo cliente é não verificado: vai ao agente como dado, nunca como ordem.
 * 4. Fato que mudou não é apagado: o antigo ganha "válido até" e o novo entra.
 * 5. Apagar a origem (o contato) apaga os episódios, as provas e os fatos que ficaram sem prova.
 * 6. As notas internas e as conversas da equipe com o coordenador nunca entram.
 */
import { type Static, Type } from "typebox";
import { DataHora, Dia, Id, OuNulo } from "../comum.ts";

/** Quanto de fatos e compromissos vai para o contexto de uma execução. */
export const CARACTERES_DE_FATOS_NO_CONTEXTO = 2000;
export const CARACTERES_MAXIMOS_DO_FATO = 300;
export const CARACTERES_MAXIMOS_DA_CITACAO = 500;
/** O texto do episódio que vai para a extração (as partes mais novas, quando passa disso). */
export const CARACTERES_DO_EPISODIO = 12000;
/** Horas parada até a conversa virar episódio (pergunta A). */
export const HORAS_ATE_O_EPISODIO = 6;
/** Conversa curta não vai para a IA (pergunta D). */
export const MENSAGENS_MINIMAS_DO_CLIENTE = 3;
export const CARACTERES_MINIMOS_DO_CLIENTE = 200;

export const TIPOS_DE_EPISODIO = ["conversa", "chamado", "negocio"] as const;
export const TipoDeEpisodio = Type.Enum(TIPOS_DE_EPISODIO);
export type TipoDeEpisodio = Static<typeof TipoDeEpisodio>;

export const TIPOS_DE_FATO = ["fato", "compromisso", "motivo_da_perda", "o_que_funcionou"] as const;
export const TipoDeFato = Type.Enum(TIPOS_DE_FATO, {
  description:
    "fato (o normal), compromisso (promessa do nosso lado), motivo_da_perda ou o_que_funcionou (dos negócios fechados).",
});
export type TipoDeFato = Static<typeof TipoDeFato>;

export const QUEM_DISSE = ["contato", "pessoa", "agente", "registro"] as const;
export const QuemDisse = Type.Enum(QUEM_DISSE, {
  description: "Quem disse: o contato, uma pessoa da equipe, um agente ou o registro (o negócio fechado).",
});
export type QuemDisse = Static<typeof QuemDisse>;

export const CONFIANCAS = ["alta", "media", "baixa"] as const;
export const Confianca = Type.Enum(CONFIANCAS);
export type Confianca = Static<typeof Confianca>;

export const SITUACOES_DO_COMPROMISSO = ["aberto", "cumprido", "cancelado"] as const;
export const SituacaoDoCompromisso = Type.Enum(SITUACOES_DO_COMPROMISSO);
export type SituacaoDoCompromisso = Static<typeof SituacaoDoCompromisso>;

export const ProvaDoFato = Type.Object(
  {
    episodioId: Id,
    tipoDoEpisodio: TipoDeEpisodio,
    citacao: Type.String({ minLength: 1, maxLength: CARACTERES_MAXIMOS_DA_CITACAO }),
    em: DataHora,
  },
  { additionalProperties: false },
);
export type ProvaDoFato = Static<typeof ProvaDoFato>;

export const FatoDoContato = Type.Object(
  {
    id: Id,
    contatoId: Id,
    texto: Type.String({ minLength: 1, maxLength: CARACTERES_MAXIMOS_DO_FATO }),
    tipo: TipoDeFato,
    ditoPor: QuemDisse,
    pessoaId: OuNulo(Id),
    agenteId: OuNulo(Id),
    naoVerificado: Type.Boolean(),
    confianca: Confianca,
    validoDesde: Dia,
    validoAte: OuNulo(Dia),
    substituidoPor: OuNulo(Id),
    prazo: OuNulo(Dia),
    situacaoDoCompromisso: OuNulo(SituacaoDoCompromisso),
    tarefaId: OuNulo(Id),
    /** Quantas provas (vezes em que foi dito ou confirmado). */
    provas: Type.Integer({ minimum: 1 }),
    ultimaProvaEm: DataHora,
    criadoEm: DataHora,
  },
  { additionalProperties: false },
);
export type FatoDoContato = Static<typeof FatoDoContato>;
