/**
 * Cadências de follow-up (M9-09, decisão 0077): sequências de mensagens com espera entre elas (por exemplo, dia 1, dia
 * 3 e dia 7), cada passo com um texto pronto ou uma orientação para o agente escrever, que saem pela conversa do
 * contato (WhatsApp ou chat do site; o e-mail fica para o M13). O negócio entra à mão, pelo agente ou ao chegar numa
 * etapa do funil. Regras automáticas: para quando o contato responde (e avisa o responsável), respeita o horário de
 * silêncio e o limite por contato por semana da empresa e o ritmo de envio do número, e quem pediu para sair não
 * recebe mais nada.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { Hora } from "../tarefas/prazos.ts";

export const MAXIMO_DE_PASSOS = 10;
export const MAXIMO_DE_CADENCIAS = 30;
/** O padrão das regras da empresa: silêncio das 21h às 8h e até 3 mensagens automáticas por contato por semana. */
export const REGRAS_DE_CADENCIA_PADRAO = {
  silencioInicio: "21:00",
  silencioFim: "08:00",
  limitePorSemana: 3,
} as const;

export const MODOS_DO_PASSO = ["texto", "agente"] as const;
export const ModoDoPasso = Type.Enum(MODOS_DO_PASSO, {
  description: "texto: sai o texto como está; agente: o agente do canal escreve a partir da orientação.",
});
export type ModoDoPasso = Static<typeof ModoDoPasso>;

/**
 * M9-15 (decisão 0082): a espera de cada passo em minutos (a tela mostra em dias, horas e minutos). Do segundo passo
 * em diante, pelo menos 15 minutos depois do anterior: mensagem automática seguida irrita o cliente e aumenta o risco
 * de bloqueio do número. O primeiro passo pode sair logo ao entrar (0). No máximo 60 dias.
 */
export const ESPERA_MINIMA_ENTRE_PASSOS = 15;
export const ESPERA_MAXIMA_DO_PASSO = 60 * 24 * 60;

/** A espera em dias, horas e minutos, para mostrar e editar. */
export function partesDaEspera(minutos: number): { dias: number; horas: number; minutos: number } {
  return {
    dias: Math.floor(minutos / 1440),
    horas: Math.floor((minutos % 1440) / 60),
    minutos: minutos % 60,
  };
}

export const PassoDaCadencia = Type.Object(
  {
    /** Minutos depois do passo anterior (no primeiro, depois de entrar). */
    esperaEmMinutos: Type.Integer({ minimum: 0, maximum: ESPERA_MAXIMA_DO_PASSO }),
    modo: ModoDoPasso,
    texto: Texto(2000, "O texto da mensagem, ou a orientação para o agente."),
  },
  { additionalProperties: false },
);
export type PassoDaCadencia = Static<typeof PassoDaCadencia>;

export const TIPOS_DE_USO_DA_CADENCIA = ["padrao", "etapa", "nutricao"] as const;
export const UsoDaCadencia = Type.Object(
  {
    funilId: Id,
    funil: Type.String(),
    tipo: Type.Enum(TIPOS_DE_USO_DA_CADENCIA, {
      description:
        "padrao: a cadência padrão do funil (vale nas etapas sem cadência própria); etapa: a cadência própria da etapa; nutricao: a nutrição do lead frio (M9-12).",
    }),
    /** A etapa (no uso "etapa"). */
    etapaId: OuNulo(Id),
    etapa: OuNulo(Type.String()),
  },
  { additionalProperties: false },
);
export type UsoDaCadencia = Static<typeof UsoDaCadencia>;

export const Cadencia = Type.Object(
  {
    id: Id,
    nome: Texto(80, "Nome da cadência."),
    ativa: Type.Boolean({ description: "Desligada, ninguém entra e as inscrições param." }),
    passos: Type.Array(PassoDaCadencia, { minItems: 1, maxItems: MAXIMO_DE_PASSOS }),
    /** Os números simples da cadência. */
    numeros: Type.Object(
      {
        entraram: Type.Integer({ minimum: 0 }),
        ativas: Type.Integer({ minimum: 0 }),
        responderam: Type.Integer({ minimum: 0 }),
        sairam: Type.Integer({ minimum: 0 }),
        concluidas: Type.Integer({ minimum: 0 }),
      },
      { additionalProperties: false },
    ),
    /** M9-15: onde a cadência é usada (padrão do funil, etapa ou nutrição do lead frio). */
    usos: Type.Array(UsoDaCadencia),
    criadaEm: DataHora,
  },
  { additionalProperties: false },
);
export type Cadencia = Static<typeof Cadencia>;

/** A lista das cadências: com o funil, só as usadas nele (padrão, etapa ou nutrição). */
export const FiltroDeCadencias = Type.Object({ funilId: Type.Optional(Id) }, { additionalProperties: false });

/** Criar ou mudar uma cadência (só o administrador): o nome, ligada ou não e a lista completa dos passos. */
export const PedidoDeCadencia = Type.Object(
  {
    nome: Texto(80, "Nome da cadência."),
    ativa: Type.Optional(Type.Boolean()),
    passos: Type.Array(PassoDaCadencia, { minItems: 1, maxItems: MAXIMO_DE_PASSOS }),
  },
  { additionalProperties: false },
);
export type PedidoDeCadencia = Static<typeof PedidoDeCadencia>;

/** As regras da empresa para todas as cadências (só o administrador). */
export const RegrasDeCadencia = Type.Object(
  {
    silencioInicio: Hora,
    silencioFim: Hora,
    limitePorSemana: Type.Integer({ minimum: 1, maximum: 14 }),
  },
  {
    additionalProperties: false,
    description: "No silêncio nada sai; acima do limite, o passo espera o dia seguinte.",
  },
);
export type RegrasDeCadencia = Static<typeof RegrasDeCadencia>;

export const SITUACOES_DA_INSCRICAO = ["ativa", "respondeu", "saiu", "concluida", "parada"] as const;
export const SituacaoDaInscricao = Type.Enum(SITUACOES_DA_INSCRICAO, {
  description:
    "ativa; respondeu (o contato respondeu por qualquer canal); saiu (pediu para não receber mais); concluida (todos os passos saíram); parada (uma pessoa parou, a cadência foi desligada ou o negócio fechou).",
});
export type SituacaoDaInscricao = Static<typeof SituacaoDaInscricao>;

export const ORIGENS_DA_INSCRICAO = ["manual", "agente", "etapa"] as const;

/** O negócio numa cadência: em que passo está, o que saiu e quando sai o próximo. */
export const InscricaoNaCadencia = Type.Object(
  {
    id: Id,
    cadencia: Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false }),
    negocioId: Id,
    situacao: SituacaoDaInscricao,
    origem: Type.Enum(ORIGENS_DA_INSCRICAO),
    /** O próximo passo (a partir de 1); nulo quando terminou. */
    proximoPasso: OuNulo(Type.Integer({ minimum: 1 })),
    proximoEm: OuNulo(DataHora),
    totalDePassos: Type.Integer({ minimum: 1 }),
    enviados: Type.Array(
      Type.Object(
        { passo: Type.Integer({ minimum: 1 }), em: DataHora, mensagemId: OuNulo(Id) },
        { additionalProperties: false },
      ),
    ),
    entrouEm: DataHora,
    terminouEm: OuNulo(DataHora),
  },
  { additionalProperties: false },
);
export type InscricaoNaCadencia = Static<typeof InscricaoNaCadencia>;

/** Pôr o negócio numa cadência (à mão, na ficha). */
export const PedidoDeEntrarNaCadencia = Type.Object({ cadenciaId: Id }, { additionalProperties: false });

export function conferirPedidoDeCadencia(valor: unknown) {
  return conferir(PedidoDeCadencia, valor, [
    (p): Problema[] =>
      p.passos.some((x) => !x.texto.trim())
        ? [{ caminho: "/passos", mensagem: "escreva o texto de cada passo" }]
        : [],
    (p): Problema[] =>
      p.passos.some((x, i) => i > 0 && x.esperaEmMinutos < ESPERA_MINIMA_ENTRE_PASSOS)
        ? [
            {
              caminho: "/passos",
              mensagem: `do segundo passo em diante, espere pelo menos ${ESPERA_MINIMA_ENTRE_PASSOS} minutos`,
            },
          ]
        : [],
  ]);
}

/**
 * "Criar cadência com IA" (M9-15): a pessoa escreve o objetivo e, se quiser, o funil; a IA do coordenador propõe a
 * cadência inteira a partir do funil, do perfil de cliente ideal e do catálogo. A resposta só aparece na tela para a
 * pessoa revisar; nada é salvo.
 */
export const PedidoDeSugestaoDeCadencia = Type.Object(
  {
    objetivo: Texto(500, 'O objetivo da cadência, ex.: "lead que pediu orçamento de site e sumiu".'),
    funilId: Type.Optional(Id),
  },
  { additionalProperties: false },
);
export type PedidoDeSugestaoDeCadencia = Static<typeof PedidoDeSugestaoDeCadencia>;

/** A cadência proposta pela IA (o nome e os passos), no formato do pedido de criar. */
export const SugestaoDeCadencia = Type.Object(
  {
    nome: Texto(80, "Nome da cadência."),
    passos: Type.Array(PassoDaCadencia, { minItems: 1, maxItems: MAXIMO_DE_PASSOS }),
  },
  { additionalProperties: false },
);
export type SugestaoDeCadencia = Static<typeof SugestaoDeCadencia>;

// Entradas das ferramentas dos agentes ---------------------------------------------------------------------------------

export const EntradaDeColocarNaCadencia = Type.Object(
  { negocioId: Id, cadenciaId: Id },
  { additionalProperties: false },
);
export const EntradaDeColocarClienteNaCadencia = Type.Object(
  { cadenciaId: Id },
  { additionalProperties: false },
);
