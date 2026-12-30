/**
 * O cliente no evento (M13-04, decisão 0155): contatos como participantes, convite por e-mail com o arquivo de agenda,
 * resposta pela página do link (Confirmar, Remarcar, Cancelar), lembretes por WhatsApp e e-mail e avisos ao
 * responsável.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { FusoHorario } from "../identidade/pessoa.ts";

/** Até 20 contatos num evento. */
export const MAXIMO_DE_CONTATOS_NO_EVENTO = 20;

export const RESPOSTAS_DO_CONTATO = ["pendente", "vou", "nao_vou", "remarcar"] as const;
export const RespostaDoContato = Type.Enum(RESPOSTAS_DO_CONTATO, {
  description:
    "pendente (sem resposta), vou (confirmou), nao_vou (cancelou) ou remarcar (pediu outro horário).",
});
export type RespostaDoContato = Static<typeof RespostaDoContato>;

export const NOMES_DAS_RESPOSTAS_DO_CONTATO: Record<RespostaDoContato, string> = {
  pendente: "Sem resposta",
  vou: "Confirmou",
  nao_vou: "Cancelou",
  remarcar: "Pediu para remarcar",
};

/** Como saiu o último convite ao contato: na fila, enviado, sem e-mail no contato ou falhou. */
export const SITUACOES_DO_CONVITE_AO_CONTATO = ["na_fila", "enviado", "sem_email", "falhou"] as const;
export const SituacaoDoConviteAoContato = Type.Enum(SITUACOES_DO_CONVITE_AO_CONTATO);
export type SituacaoDoConviteAoContato = Static<typeof SituacaoDoConviteAoContato>;

/** Um contato no evento, como a tela mostra. */
export const ContatoNoEvento = Type.Object(
  {
    contatoId: Id,
    nome: Texto(200, "Nome do contato."),
    resposta: RespostaDoContato,
    respondeuEm: OuNulo(DataHora),
    /** O que o contato escreveu ao pedir para remarcar ou ao cancelar. */
    recado: OuNulo(Texto(1000, "O recado do contato.")),
    /** O último convite por e-mail (nulo: ainda nenhum). */
    convite: OuNulo(SituacaoDoConviteAoContato),
  },
  { additionalProperties: false },
);
export type ContatoNoEvento = Static<typeof ContatoNoEvento>;

export const CANAIS_DO_LEMBRETE = ["whatsapp", "email"] as const;
export const CanalDoLembrete = Type.Enum(CANAIS_DO_LEMBRETE);
export type CanalDoLembrete = Static<typeof CanalDoLembrete>;

/** Até 3 lembretes, de 15 minutos a 7 dias antes. */
export const MAXIMO_DE_LEMBRETES_AO_CONTATO = 3;
export const MINUTOS_MINIMOS_DO_LEMBRETE = 15;
export const MINUTOS_MAXIMOS_DO_LEMBRETE = 7 * 24 * 60;

/** Os lembretes aos contatos de um evento: quantos minutos antes e por onde. */
export const LembretesAoContato = Type.Object(
  {
    minutos: Type.Array(
      Type.Integer({ minimum: MINUTOS_MINIMOS_DO_LEMBRETE, maximum: MINUTOS_MAXIMOS_DO_LEMBRETE }),
      {
        maxItems: MAXIMO_DE_LEMBRETES_AO_CONTATO,
        uniqueItems: true,
        description: "Minutos antes do começo.",
      },
    ),
    canais: Type.Array(CanalDoLembrete, { minItems: 1, maxItems: 2, uniqueItems: true }),
  },
  { additionalProperties: false },
);
export type LembretesAoContato = Static<typeof LembretesAoContato>;

/** O padrão de quem não escolheu: 1 dia e 1 hora antes, pelos dois canais (pergunta E). */
export const LEMBRETES_PADRAO_AO_CONTATO: LembretesAoContato = {
  minutos: [1440, 60],
  canais: ["whatsapp", "email"],
};

/** O responsável é avisado 2 horas antes se o contato ainda não confirmou (pergunta F). */
export const MINUTOS_DO_AVISO_SEM_RESPOSTA = 120;
/** O link vale até 24 horas depois do fim da reunião. */
export const HORAS_DO_LINK_DEPOIS_DO_FIM = 24;

/** O padrão da empresa para os lembretes aos contatos. */
export const PedidoDeLembretesPadrao = Type.Object(
  { lembretesAoContato: OuNulo(LembretesAoContato) },
  { additionalProperties: false },
);
export type PedidoDeLembretesPadrao = Static<typeof PedidoDeLembretesPadrao>;

// A página pública do convite --------------------------------------------------------------------------------------

export const SITUACOES_DO_CONVITE_PUBLICO = ["marcado", "cancelado", "vencido"] as const;

/** O que a página do link mostra ao contato, no fuso dele. */
export const ConviteAoContato = Type.Object(
  {
    empresa: Texto(200, "Nome da empresa."),
    temLogo: Type.Boolean(),
    nome: Texto(200, "O primeiro nome do contato."),
    titulo: Texto(200, "O que é o evento."),
    /** O dia e a hora no fuso do contato, prontos para mostrar (ex.: "quinta-feira, 7 de janeiro, das 15:00 às 16:00"). */
    quando: Texto(300, "Quando, por extenso."),
    fuso: FusoHorario,
    inicioEm: DataHora,
    fimEm: DataHora,
    local: OuNulo(Texto(300, "Onde.")),
    link: OuNulo(Texto(500, "Link da reunião.")),
    resposta: RespostaDoContato,
    recado: OuNulo(Texto(1000, "O recado.")),
    /** marcado (pode responder), cancelado pela empresa, ou vencido (a reunião já passou). */
    situacao: Type.Enum(SITUACOES_DO_CONVITE_PUBLICO),
  },
  { additionalProperties: false },
);
export type ConviteAoContato = Static<typeof ConviteAoContato>;

/** A resposta do contato pela página. Remarcar e cancelar aceitam um recado. */
export const PedidoDeRespostaAoConvite = Type.Object(
  {
    resposta: Type.Enum(["vou", "nao_vou", "remarcar"] as const),
    recado: Type.Optional(OuNulo(Texto(1000, "Quando pode, ou por que não vai."))),
  },
  { additionalProperties: false },
);
export type PedidoDeRespostaAoConvite = Static<typeof PedidoDeRespostaAoConvite>;

export function conferirPedidoDeRespostaAoConvite(valor: unknown) {
  return conferir(PedidoDeRespostaAoConvite, valor, [
    (p): Problema[] =>
      p.resposta === "vou" && p.recado
        ? [{ caminho: "/recado", mensagem: "o recado é para remarcar ou cancelar" }]
        : [],
  ]);
}

/** O código do link: a chave (32 letras e números) e a assinatura do servidor, separadas por ponto. */
export const FORMATO_DO_CODIGO_DO_CONVITE = /^[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/;
