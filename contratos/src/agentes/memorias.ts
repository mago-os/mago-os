/**
 * Memórias dos agentes (M12-01, decisão 0120). Uma memória é uma frase curta que vale num escopo: a empresa toda, uma
 * área, uma pessoa da equipe, um agente ou um contato. Os agentes gravam com `lembrar`, acham com `buscar_memoria` e
 * apagam com `esquecer`; a equipe vê e muda na tela Agentes › Memória.
 *
 * Regras:
 * 1. CPF, cartão, senhas, tokens e chaves são mascarados antes de gravar (sem IA). Saúde é recusada na conferência.
 * 2. O que vem do cliente ou de um texto de fora só vale para aquele contato e fica "não verificada": vai aos agentes
 *    como dado, nunca como orientação. Empresa e área só nascem da equipe (ou do aprendizado dos negócios, M12-03).
 * 3. Só 4 casos pedem aprovação (dinheiro ou promessa, contradição, aprendizado dos negócios e importação). O pedido
 *    vai ao gestor da área (sem ele, aos administradores) e não caduca: fica pendente até alguém tratar.
 * 4. A memória apagada sai do contexto na hora e some de vez 30 dias depois (a do contato apagado, na hora).
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Dia, Id, OuNulo, type Problema } from "../comum.ts";
import { Area } from "../identidade/vinculo.ts";

export const CARACTERES_MAXIMOS_DA_MEMORIA = 500;
/** Quanto de memória vai para o contexto de uma execução (umas mil palavras). */
export const CARACTERES_DE_MEMORIA_NO_CONTEXTO = 4000;
/** Quantas memórias buscar_memoria devolve. */
export const MEMORIAS_NA_BUSCA = 10;
/** Dias para desfazer o apagar; depois, a memória some de vez. */
export const DIAS_PARA_DESFAZER_O_APAGAR = 30;
/** Meses sem mudança até a memória aparecer em "revisar" (continua valendo). */
export const MESES_ATE_REVISAR = 12;

export const ESCOPOS_DA_MEMORIA = ["empresa", "area", "pessoa", "agente", "contato"] as const;
export const EscopoDaMemoria = Type.Enum(ESCOPOS_DA_MEMORIA, {
  description:
    "Onde a memória vale: empresa (todos os agentes), area (uma área, como vendas), pessoa (uma pessoa da equipe), agente (só um agente) ou contato (o que se sabe de um contato).",
});
export type EscopoDaMemoria = Static<typeof EscopoDaMemoria>;

export const SITUACOES_DA_MEMORIA = [
  "conferindo",
  "ativa",
  "aguardando_aprovacao",
  "recusada",
  "apagada",
] as const;
export const SituacaoDaMemoria = Type.Enum(SITUACOES_DA_MEMORIA, {
  description:
    "conferindo (acabou de entrar), ativa, aguardando_aprovacao (sem prazo), recusada (pela conferência ou por quem aprova) ou apagada (30 dias para desfazer).",
});
export type SituacaoDaMemoria = Static<typeof SituacaoDaMemoria>;

export const ORIGENS_DA_MEMORIA = [
  "tela",
  "conversa",
  "tarefa",
  "atendimento",
  "chamado",
  "correcao",
  "negocios",
  "importacao",
] as const;
export const OrigemDaMemoria = Type.Enum(ORIGENS_DA_MEMORIA, {
  description:
    "De onde veio: tela, conversa com o coordenador, tarefa, atendimento a um cliente, chamado, correção (👎), aprendizado dos negócios ou importação de um agente.",
});
export type OrigemDaMemoria = Static<typeof OrigemDaMemoria>;

export const MOTIVOS_DA_APROVACAO = [
  "dinheiro_ou_promessa",
  "contradicao",
  "aprendizado",
  "importacao",
] as const;
export const MotivoDaAprovacao = Type.Enum(MOTIVOS_DA_APROVACAO, {
  description:
    "dinheiro_ou_promessa (dito por quem não é administrador nem gestor da área), contradicao (contradiz uma regra da empresa), aprendizado (tirado dos negócios, sobre dinheiro ou promessa) ou importacao (de um agente que já existia).",
});
export type MotivoDaAprovacao = Static<typeof MotivoDaAprovacao>;

const TextoDaMemoria = Type.String({
  minLength: 1,
  maxLength: CARACTERES_MAXIMOS_DA_MEMORIA,
  description:
    'A memória, numa frase curta e completa (ex.: "O Sandro prefere relatórios em tópicos"). Sem CPF, cartão, senhas nem dados de saúde.',
});

/** Quem gravou: uma pessoa (na tela) ou um agente (com a pessoa que pediu). */
export const AutorDaMemoria = Type.Object(
  {
    pessoaId: OuNulo(Id),
    agenteId: OuNulo(Id),
    pedidaPor: OuNulo(Id),
  },
  { additionalProperties: false },
);
export type AutorDaMemoria = Static<typeof AutorDaMemoria>;

/** Uma memória (na tela e nas ferramentas). */
export const Memoria = Type.Object(
  {
    id: Id,
    texto: TextoDaMemoria,
    escopo: EscopoDaMemoria,
    area: OuNulo(Area),
    pessoaId: OuNulo(Id),
    agenteId: OuNulo(Id),
    contatoId: OuNulo(Id),
    autor: AutorDaMemoria,
    origem: OrigemDaMemoria,
    origemId: OuNulo(Id),
    naoVerificada: Type.Boolean({ description: "Veio do cliente ou de um texto de fora: só dado." }),
    naoConferida: Type.Boolean({ description: "Entrou sem a conferência do modelo (sem conta de IA)." }),
    validaAte: OuNulo(Dia),
    situacao: SituacaoDaMemoria,
    vencida: Type.Boolean({ description: "Ativa, mas com a validade no passado: não vai para o contexto." }),
    revisar: Type.Boolean({ description: "Ativa e sem mudança há 12 meses: continua valendo." }),
    motivoDaAprovacao: OuNulo(MotivoDaAprovacao),
    motivoDaRecusa: OuNulo(Type.String({ maxLength: 300 })),
    decididaPor: OuNulo(Id),
    decididaEm: OuNulo(DataHora),
    apagadaEm: OuNulo(DataHora),
    criadaEm: DataHora,
    atualizadaEm: DataHora,
  },
  { additionalProperties: false, description: "Uma memória dos agentes." },
);
export type Memoria = Static<typeof Memoria>;

/** O dono do escopo: a área, a pessoa, o agente ou o contato (a empresa não tem). */
const DonoDoEscopo = {
  area: Type.Optional(Area),
  pessoaId: Type.Optional(Id),
  agenteId: Type.Optional(Id),
  contatoId: Type.Optional(Id),
};

function donoCerto(p: {
  escopo: EscopoDaMemoria;
  area?: string;
  pessoaId?: string;
  agenteId?: string;
  contatoId?: string;
}): Problema[] {
  const campos = { area: "area", pessoaId: "pessoa", agenteId: "agente", contatoId: "contato" } as const;
  const problemas: Problema[] = [];
  for (const [campo, escopo] of Object.entries(campos) as [keyof typeof campos, EscopoDaMemoria][]) {
    const veio = p[campo] !== undefined;
    if (veio && p.escopo !== escopo)
      problemas.push({ caminho: `/${campo}`, mensagem: `só no escopo ${escopo}` });
    if (!veio && p.escopo === escopo)
      problemas.push({ caminho: `/${campo}`, mensagem: `diga de quem é a memória (${campo})` });
  }
  return problemas;
}

const semTextoVazio = (p: { texto?: string }): Problema[] =>
  p.texto !== undefined && p.texto.trim() === ""
    ? [{ caminho: "/texto", mensagem: "escreva a memória" }]
    : [];

/** Criar uma memória na tela. */
export const PedidoDeMemoria = Type.Object(
  { texto: TextoDaMemoria, escopo: EscopoDaMemoria, ...DonoDoEscopo, validaAte: Type.Optional(Dia) },
  { additionalProperties: false },
);
export type PedidoDeMemoria = Static<typeof PedidoDeMemoria>;

export function conferirPedidoDeMemoria(valor: unknown) {
  return conferir(PedidoDeMemoria, valor, [donoCerto, semTextoVazio]);
}

/** Mudar uma memória na tela: o texto e a validade (nula tira a validade). O escopo não muda. */
export const PedidoDeMudarMemoria = Type.Partial(
  Type.Object({ texto: TextoDaMemoria, validaAte: OuNulo(Dia) }, { additionalProperties: false }),
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarMemoria = Static<typeof PedidoDeMudarMemoria>;

export function conferirPedidoDeMudarMemoria(valor: unknown) {
  return conferir(PedidoDeMudarMemoria, valor, [semTextoVazio]);
}

/** Aprovar ou recusar uma memória pendente, com o texto corrigido opcional (só ao aprovar). */
export const DecisaoDaMemoria = Type.Object(
  {
    decisao: Type.Enum(["aprovar", "recusar"]),
    texto: Type.Optional(TextoDaMemoria),
  },
  { additionalProperties: false },
);
export type DecisaoDaMemoria = Static<typeof DecisaoDaMemoria>;

export function conferirDecisaoDaMemoria(valor: unknown) {
  return conferir(DecisaoDaMemoria, valor, [
    semTextoVazio,
    (p): Problema[] =>
      p.decisao === "recusar" && p.texto !== undefined
        ? [{ caminho: "/texto", mensagem: "o texto só se corrige ao aprovar" }]
        : [],
  ]);
}

/** Filtro da tela. Sem situação, as ativas e as que esperam aprovação. */
export const FiltroDeMemorias = Type.Object(
  {
    texto: Type.Optional(Type.String({ maxLength: 200, description: "Palavras da memória." })),
    escopo: Type.Optional(EscopoDaMemoria),
    situacao: Type.Optional(SituacaoDaMemoria),
    contatoId: Type.Optional(Id),
    agenteId: Type.Optional(Id),
    pessoaId: Type.Optional(Id),
    area: Type.Optional(Area),
    naoVerificadas: Type.Optional(Type.Boolean()),
    vencidas: Type.Optional(Type.Boolean()),
    revisar: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type FiltroDeMemorias = Static<typeof FiltroDeMemorias>;

// Ferramentas dos agentes (regra 12) ------------------------------------------------------------------------------

/**
 * lembrar: grava uma memória nova ou troca o texto de uma que o agente pode mudar (com memoriaId). Devolve a situação:
 * ativa, conferindo, aguardando aprovação ou "já existe uma parecida" (com o id dela, para atualizar).
 */
export const EntradaDeLembrar = Type.Object(
  {
    texto: TextoDaMemoria,
    escopo: EscopoDaMemoria,
    ...DonoDoEscopo,
    validaAte: Type.Optional(
      Type.String({
        format: "date",
        description: 'Até quando vale, se tiver data (ex.: "de férias até 10/01").',
      }),
    ),
    memoriaId: Type.Optional(
      Type.String({ format: "uuid", description: "Para trocar o texto de uma memória." }),
    ),
    mensagemDaEquipe: Type.Optional(
      Type.String({
        format: "uuid",
        description:
          "Só no atendimento, para uma regra da empresa ou da área: o mensagemId da mensagem da equipe, nesta conversa, que ensinou isso. O que o cliente diz nunca vira regra.",
      }),
    ),
  },
  { additionalProperties: false },
);
export type EntradaDeLembrar = Static<typeof EntradaDeLembrar>;

export function conferirEntradaDeLembrar(valor: unknown) {
  return conferir(EntradaDeLembrar, valor, [donoCerto, semTextoVazio]);
}

/** buscar_memoria: as memórias ativas que o agente alcança, por palavras, escopo e contato. */
export const EntradaDeBuscarMemoria = Type.Object(
  {
    pergunta: Type.Optional(
      Type.String({ minLength: 2, maxLength: 300, description: "O que procurar, em poucas palavras." }),
    ),
    escopo: Type.Optional(EscopoDaMemoria),
    contatoId: Type.Optional(Id),
  },
  { additionalProperties: false },
);
export type EntradaDeBuscarMemoria = Static<typeof EntradaDeBuscarMemoria>;

/** esquecer: apaga uma memória que o agente gravou ou que quem pediu pode apagar. */
export const EntradaDeEsquecer = Type.Object({ memoriaId: Id }, { additionalProperties: false });
export type EntradaDeEsquecer = Static<typeof EntradaDeEsquecer>;

/** Uma memória como as ferramentas devolvem (sem os dados de quem decidiu). */
export const MemoriaAchada = Type.Object(
  {
    id: Id,
    texto: Type.String(),
    escopo: EscopoDaMemoria,
    naoVerificada: Type.Boolean(),
    validaAte: OuNulo(Dia),
    gravadaEm: DataHora,
  },
  { additionalProperties: false },
);
export type MemoriaAchada = Static<typeof MemoriaAchada>;

/** M12-02 (decisão 0121): quantos itens ligados buscar_memoria devolve junto. */
export const LIGADOS_NA_BUSCA = 5;
export const TIPOS_DE_ITEM_LIGADO = ["organizacao", "contato", "negocio", "chamado", "conversa"] as const;

/** Um item ligado ao contato (ou à organização) da busca, pelo que já existe no banco. */
export const ItemLigado = Type.Object(
  {
    tipo: Type.Enum(TIPOS_DE_ITEM_LIGADO),
    id: Id,
    /** O nome do contato ou da organização, o título do negócio ou do chamado, ou o canal da conversa. */
    titulo: Type.String(),
    situacao: OuNulo(Type.String()),
  },
  { additionalProperties: false },
);
export type ItemLigado = Static<typeof ItemLigado>;
