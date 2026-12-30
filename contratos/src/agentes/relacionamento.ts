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

// A ficha viva do contato (M12-04, decisão 0123) -------------------------------------------------------------------

export const CARACTERES_DO_CARTAO = 600;
export const CARACTERES_DA_FICHA = 4000;
/** "Nada novo há 6 semanas" com algo ainda aberto. */
export const SEMANAS_SEM_NOVIDADE = 6;
/** Fato dito uma vez só, com confiança baixa, há mais disso: "pode estar velho". */
export const DIAS_ATE_O_FATO_VELHO = 90;

export const TIPOS_DE_PONTO_QUE_FALTA = [
  "sem_novidade",
  "compromisso_vencido",
  "fato_velho",
  "contradicao",
] as const;
export const TipoDePontoQueFalta = Type.Enum(TIPOS_DE_PONTO_QUE_FALTA);
export type TipoDePontoQueFalta = Static<typeof TipoDePontoQueFalta>;

export const PontoQueFalta = Type.Object(
  {
    tipo: TipoDePontoQueFalta,
    texto: Type.String({ minLength: 1, maxLength: 300 }),
    /** O fato de que o ponto trata, quando há um. */
    fatoId: OuNulo(Id),
  },
  { additionalProperties: false },
);
export type PontoQueFalta = Static<typeof PontoQueFalta>;

/** De onde veio uma prova: a conversa, o chamado ou o negócio (para o link da tela). */
export const OrigemDaProva = Type.Object(
  {
    tipo: TipoDeEpisodio,
    id: OuNulo(Id),
    citacao: Type.String({ minLength: 1, maxLength: CARACTERES_MAXIMOS_DA_CITACAO }),
    em: DataHora,
  },
  { additionalProperties: false },
);
export type OrigemDaProva = Static<typeof OrigemDaProva>;

export const FatoNaFicha = Type.Object(
  {
    id: Id,
    texto: Type.String({ minLength: 1, maxLength: CARACTERES_MAXIMOS_DO_FATO }),
    tipo: TipoDeFato,
    ditoPor: QuemDisse,
    naoVerificado: Type.Boolean(),
    confianca: Confianca,
    validoDesde: Dia,
    validoAte: OuNulo(Dia),
    prazo: OuNulo(Dia),
    situacaoDoCompromisso: OuNulo(SituacaoDoCompromisso),
    tarefaId: OuNulo(Id),
    /** A pessoa da equipe que corrigiu ou acrescentou (o fato é da equipe). */
    corrigidoPor: OuNulo(Id),
    corrigidoEm: OuNulo(DataHora),
    provas: Type.Array(OrigemDaProva, { maxItems: 20 }),
    /** Quantas vezes foi dito ou confirmado (as provas podem vir cortadas em 20). */
    vezes: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);
export type FatoNaFicha = Static<typeof FatoNaFicha>;

/** Memória › Contatos (decisão 0151): um fato que vale, com o contato de quem ele é. */
export const FatoComContato = Type.Object(
  {
    contato: Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false }),
    fato: FatoNaFicha,
    /** Quem pede pode corrigir e apagar (editar esse contato). */
    podeEditar: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type FatoComContato = Static<typeof FatoComContato>;

export const FATOS_POR_PAGINA = 50;
export const FiltroDosFatos = Type.Object(
  {
    /** No texto do fato ou no nome do contato. */
    texto: Type.Optional(Type.String({ maxLength: 120 })),
    pagina: Type.Optional(Type.Integer({ minimum: 1, maximum: 1000 })),
  },
  { additionalProperties: false },
);
export type FiltroDosFatos = Static<typeof FiltroDosFatos>;

export const FichaDoContato = Type.Object(
  {
    contatoId: Id,
    /** O cartão curto e a ficha (nulos enquanto a fila não fez a primeira). */
    cartao: OuNulo(Type.String({ maxLength: CARACTERES_DO_CARTAO })),
    ficha: OuNulo(Type.String({ maxLength: CARACTERES_DA_FICHA })),
    semIa: Type.Boolean(),
    feitaEm: OuNulo(DataHora),
    /** "O que está faltando": por regras e os pontos de atenção da ficha. */
    faltando: Type.Array(PontoQueFalta, { maxItems: 30 }),
    /** Os fatos que valem hoje (compromissos em aberto primeiro). */
    fatos: Type.Array(FatoNaFicha, { maxItems: 200 }),
    /** A linha do tempo: os fatos que mudaram ou os compromissos encerrados, os mais novos primeiro. */
    historico: Type.Array(FatoNaFicha, { maxItems: 100 }),
    /** Quem pede pode corrigir, acrescentar e apagar fatos (editar o contato). */
    podeEditar: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type FichaDoContato = Static<typeof FichaDoContato>;

/** A equipe acrescenta um fato à mão. */
export const PedidoDeFato = Type.Object(
  {
    texto: Type.String({ minLength: 3, maxLength: CARACTERES_MAXIMOS_DO_FATO }),
    tipo: Type.Enum(["fato", "compromisso"] as const),
    prazo: Type.Optional(OuNulo(Dia)),
  },
  { additionalProperties: false },
);
export type PedidoDeFato = Static<typeof PedidoDeFato>;

/** A equipe corrige o texto de um fato. */
export const CorrecaoDeFato = Type.Object(
  { texto: Type.String({ minLength: 3, maxLength: CARACTERES_MAXIMOS_DO_FATO }) },
  { additionalProperties: false },
);
export type CorrecaoDeFato = Static<typeof CorrecaoDeFato>;

/**
 * Sugestão do coordenador para uma contradição da ficha (decisão 0138): a pessoa pede, ele só sugere, e cada sugestão
 * vira mudança só quando a pessoa aceita (pelas rotas de corrigir e apagar fato).
 */
export const PedidoDeSugestaoDeCorrecao = Type.Object(
  {
    /** O texto do ponto de atenção (a contradição), como a tela mostra. */
    ponto: Type.String({ minLength: 3, maxLength: 300 }),
    /** O fato que o ponto aponta, quando houver. */
    fatoId: Type.Optional(OuNulo(Id)),
    /** "Escrever correção" (decisão 0151): o que a pessoa quer mudar, nas palavras dela. */
    instrucao: Type.Optional(Type.String({ minLength: 3, maxLength: 500 })),
  },
  { additionalProperties: false },
);
export type PedidoDeSugestaoDeCorrecao = Static<typeof PedidoDeSugestaoDeCorrecao>;

export const ACOES_DA_SUGESTAO = ["corrigir", "apagar", "manter"] as const;
export const SugestaoDeCorrecao = Type.Object(
  {
    itens: Type.Array(
      Type.Object(
        {
          fatoId: Id,
          textoAtual: Type.String(),
          acao: Type.Enum(ACOES_DA_SUGESTAO),
          /** O texto novo (só em corrigir). */
          textoNovo: OuNulo(Type.String({ maxLength: CARACTERES_MAXIMOS_DO_FATO })),
          motivo: Type.String({ maxLength: 300 }),
        },
        { additionalProperties: false },
      ),
      { maxItems: 10 },
    ),
    /** Quando os fatos não bastam: o que perguntar ao cliente (ou à equipe). */
    perguntar: OuNulo(Type.String({ maxLength: 300 })),
    /** "Escrever correção": o que a pessoa contou e nenhum fato diz ainda (vira um fato novo, se ela aceitar). */
    fatoNovo: OuNulo(Type.String({ maxLength: CARACTERES_MAXIMOS_DO_FATO })),
  },
  { additionalProperties: false },
);
export type SugestaoDeCorrecao = Static<typeof SugestaoDeCorrecao>;

// M12-05 (decisão 0124): a manutenção de madrugada da memória e as ligações por indício. --------------------------

/** Por que dois contatos parecem o mesmo: e-mail ou telefone igual, ou nome quase igual com mais uma pista. */
export const MotivoDoRepetido = Type.Union([Type.Literal("identificador"), Type.Literal("nome_e_pista")]);
export type MotivoDoRepetido = Static<typeof MotivoDoRepetido>;

/** Um par de contatos que parece o mesmo. Quem junta é sempre uma pessoa (com o juntar dos contatos). */
export const SugestaoDeJuntar = Type.Object(
  {
    id: Id,
    motivo: MotivoDoRepetido,
    contatos: Type.Array(Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false }), {
      minItems: 2,
      maxItems: 2,
    }),
    criadaEm: DataHora,
  },
  { additionalProperties: false },
);
export type SugestaoDeJuntar = Static<typeof SugestaoDeJuntar>;

/** Um ponto de um contato no relatório (uma contradição da ficha viva ou um compromisso vencido). */
export const PontoDoContato = Type.Object(
  { contatoId: Id, nome: Type.String(), texto: Type.String({ maxLength: 300 }) },
  { additionalProperties: false },
);
export type PontoDoContato = Static<typeof PontoDoContato>;

/** Os achados da manutenção de madrugada: nada muda sozinho, cada item tem o caminho para uma pessoa decidir. */
export const AchadosDaMemoria = Type.Object(
  {
    repetidos: Type.Array(SugestaoDeJuntar, { maxItems: 50 }),
    contradicoes: Type.Array(PontoDoContato, { maxItems: 50 }),
    compromissosVencidos: Type.Array(PontoDoContato, { maxItems: 50 }),
    /** Memórias dos agentes esperando aprovação por contradizer outra (M12-01). */
    memoriasEmContradicao: Type.Integer({ minimum: 0 }),
    /** Memórias que entraram na lista "revisar" (mais de 12 meses sem mudar). */
    memoriasParaRevisar: Type.Integer({ minimum: 0 }),
    memoriasVencidas: Type.Integer({ minimum: 0 }),
    /** Quem recebe o aviso; nulo: os administradores. */
    responsavelId: OuNulo(Id),
    /** O dia em que a manutenção rodou pela última vez (AAAA-MM-DD). */
    ultimaManutencao: OuNulo(Dia),
  },
  { additionalProperties: false },
);
export type AchadosDaMemoria = Static<typeof AchadosDaMemoria>;

/** Escolher o responsável pela memória (nulo volta para os administradores). */
export const PedidoDoResponsavelPelaMemoria = Type.Object(
  { pessoaId: OuNulo(Id) },
  { additionalProperties: false },
);
export type PedidoDoResponsavelPelaMemoria = Static<typeof PedidoDoResponsavelPelaMemoria>;
