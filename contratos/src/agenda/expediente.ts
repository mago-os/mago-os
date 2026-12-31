/**
 * Expediente, ausências, feriados e sugestão de horários (M13-03, decisão 0154).
 *
 * O expediente tem o mesmo formato do horário do atendimento: para cada dia da semana ("0" domingo a "6" sábado), até 4
 * intervalos HH:MM, no fuso da pessoa. Quem não preencheu segue o padrão da empresa. Fora do expediente, num feriado
 * que a pessoa segue ou numa ausência, a agenda só avisa, nunca bloqueia.
 */
import { type Static, Type } from "typebox";
import { Feriado, HorarioDeAtendimento, problemasDoHorario } from "../atendimento/filas.ts";
import { conferir, DataHora, Dia, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { FusoHorario } from "../identidade/pessoa.ts";
import { LembretesAoContato } from "./contatos-no-evento.ts";
import { MomentoDoEvento } from "./eventos.ts";

/** O expediente: o mesmo formato do horário do atendimento. */
export const Expediente = HorarioDeAtendimento;
export type Expediente = Static<typeof Expediente>;

/** Uma ausência dura no máximo um ano. */
export const DIAS_MAXIMOS_DA_AUSENCIA = 366;
/** A sugestão olha no máximo 31 dias de uma vez, e por padrão os próximos 7. */
export const DIAS_MAXIMOS_DA_SUGESTAO = 31;
export const DIAS_PADRAO_DA_SUGESTAO = 7;
/** Até 5 sugestões, no máximo 2 por dia, em passos de 30 minutos, a partir de 1 hora depois de agora (pergunta E). */
export const MAXIMO_DE_SUGESTOES = 5;
export const SUGESTOES_POR_DIA = 2;
export const PASSO_DA_SUGESTAO_EM_MINUTOS = 30;
export const ANTECEDENCIA_DA_SUGESTAO_EM_MINUTOS = 60;
/** Até 20 pessoas numa sugestão. */
export const MAXIMO_DE_PESSOAS_NA_SUGESTAO = 20;

export function problemasDoExpediente(e: Expediente, caminho = "/expediente"): Problema[] {
  return problemasDoHorario(e, caminho);
}

/** O expediente de uma pessoa, como a tela e a API mostram. */
export const ExpedienteDaPessoa = Type.Object(
  {
    pessoaId: Id,
    fuso: FusoHorario,
    /** O que vale agora: o dela, ou o padrão da empresa. */
    expediente: Expediente,
    /** Verdadeiro: ela não preencheu, e vale o padrão da empresa. */
    usaOPadrao: Type.Boolean(),
    segueFeriados: Type.Boolean(),
    /** Quem olha pode mudar (a própria pessoa, o gestor da área dela ou o administrador). */
    podeMudar: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type ExpedienteDaPessoa = Static<typeof ExpedienteDaPessoa>;

/** Mudar o expediente: nulo volta ao padrão da empresa. Só o que veio muda. */
export const PedidoDeExpediente = Type.Object(
  {
    expediente: Type.Optional(OuNulo(Expediente)),
    segueFeriados: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeExpediente = Static<typeof PedidoDeExpediente>;

export function conferirPedidoDeExpediente(valor: unknown) {
  return conferir(PedidoDeExpediente, valor, [
    (p) => (p.expediente ? problemasDoExpediente(p.expediente) : []),
  ]);
}

/** O expediente padrão da empresa e os feriados (Dados da empresa). */
export const AgendaDaEmpresa = Type.Object(
  {
    expedientePadrao: Expediente,
    /** Verdadeiro: a empresa não escolheu, e vale o horário do atendimento. */
    padraoDoAtendimento: Type.Boolean(),
    feriados: Type.Array(Feriado),
    /** M13-04: os lembretes aos contatos dos eventos (o escolhido ou o padrão: 1 dia e 1 hora antes, pelos dois). */
    lembretesAoContato: Type.Optional(LembretesAoContato),
    lembretesDoPadrao: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type AgendaDaEmpresa = Static<typeof AgendaDaEmpresa>;

export const PedidoDeExpedientePadrao = Type.Object(
  { expedientePadrao: OuNulo(Expediente) },
  { additionalProperties: false },
);
export type PedidoDeExpedientePadrao = Static<typeof PedidoDeExpedientePadrao>;

export function conferirPedidoDeExpedientePadrao(valor: unknown) {
  return conferir(PedidoDeExpedientePadrao, valor, [
    (p) => (p.expedientePadrao ? problemasDoExpediente(p.expedientePadrao, "/expedientePadrao") : []),
  ]);
}

const MotivoDaAusencia = Texto(200, "Por quê (ex.: férias). Os colegas veem só Ausente.");

/** Uma ausência. O motivo vem nulo para quem não pode vê-lo (pergunta B). */
export const Ausencia = Type.Object(
  {
    id: Id,
    pessoaId: Id,
    de: Dia,
    ate: Dia,
    motivo: OuNulo(MotivoDaAusencia),
    criadaEm: DataHora,
  },
  { additionalProperties: false },
);
export type Ausencia = Static<typeof Ausencia>;

export const PedidoDeAusencia = Type.Object(
  {
    /** De quem (sem: de quem pede). Para outra pessoa, só o gestor da área dela ou o administrador. */
    pessoaId: Type.Optional(Id),
    de: Dia,
    ate: Dia,
    motivo: Type.Optional(OuNulo(MotivoDaAusencia)),
  },
  { additionalProperties: false },
);
export type PedidoDeAusencia = Static<typeof PedidoDeAusencia>;

export function conferirPedidoDeAusencia(valor: unknown) {
  return conferir(PedidoDeAusencia, valor, [
    (p): Problema[] => {
      if (p.ate < p.de) return [{ caminho: "/ate", mensagem: "o último dia vem depois do primeiro" }];
      const dias = (Date.parse(p.ate) - Date.parse(p.de)) / 86_400_000;
      return dias > DIAS_MAXIMOS_DA_AUSENCIA
        ? [{ caminho: "/ate", mensagem: `uma ausência dura no máximo ${DIAS_MAXIMOS_DA_AUSENCIA} dias` }]
        : [];
    },
  ]);
}

export const MOTIVOS_DO_AVISO_DE_HORARIO = ["fora_do_expediente", "feriado", "ausente"] as const;
export const MotivoDoAvisoDeHorario = Type.Enum(MOTIVOS_DO_AVISO_DE_HORARIO);
export type MotivoDoAvisoDeHorario = Static<typeof MotivoDoAvisoDeHorario>;

/** O horário do evento para um participante, no fuso dele, e o aviso se não for um bom horário para ele. */
export const HorarioDoParticipante = Type.Object(
  {
    pessoaId: Id,
    nome: Texto(200, "Nome."),
    fuso: FusoHorario,
    /** O dia e a hora do começo no fuso da pessoa. */
    inicio: MomentoDoEvento,
    aviso: OuNulo(MotivoDoAvisoDeHorario),
    /** O aviso em texto, pronto para mostrar (ex.: "fora do expediente (9h às 18h)", "feriado: Natal"). */
    textoDoAviso: OuNulo(Texto(300, "O aviso em texto.")),
  },
  { additionalProperties: false },
);
export type HorarioDoParticipante = Static<typeof HorarioDoParticipante>;

/** Conferir o horário antes de salvar: o mesmo começo, fim e fuso do evento, e os participantes. */
export const PedidoDeConferirHorario = Type.Object(
  {
    inicio: MomentoDoEvento,
    fim: MomentoDoEvento,
    diaInteiro: Type.Optional(Type.Boolean()),
    fuso: Type.Optional(FusoHorario),
    participantes: Type.Array(Id, { maxItems: 50, uniqueItems: true }),
    /** M13-04: os contatos do evento (o horário comercial e o fuso de cada um). */
    contatos: Type.Optional(Type.Array(Id, { maxItems: 20, uniqueItems: true })),
  },
  { additionalProperties: false },
);
export type PedidoDeConferirHorario = Static<typeof PedidoDeConferirHorario>;

/** M13-04: o horário de um contato do evento, no fuso dele, e se cai fora do horário comercial dele. */
export const HorarioDoContato = Type.Object(
  {
    contatoId: Id,
    nome: Texto(200, "Nome."),
    fuso: FusoHorario,
    /** O fuso ou o horário comercial ainda são estimados (ninguém ajustou na ficha). */
    estimado: Type.Boolean(),
    inicio: MomentoDoEvento,
    foraDoHorario: Type.Boolean(),
    textoDoAviso: OuNulo(Texto(300, "O aviso em texto.")),
  },
  { additionalProperties: false },
);
export type HorarioDoContato = Static<typeof HorarioDoContato>;

export const HorarioConferido = Type.Object(
  {
    participantes: Type.Array(HorarioDoParticipante),
    contatos: Type.Optional(Type.Array(HorarioDoContato)),
    /** Algum participante (ou quem marca) ou contato tem aviso. */
    temAviso: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type HorarioConferido = Static<typeof HorarioConferido>;

/** Sugerir horários em que todos podem. Sem período, os próximos 7 dias; sem fuso, o de quem pede. */
export const PedidoDeSugestao = Type.Object(
  {
    participantes: Type.Array(Id, {
      minItems: 1,
      maxItems: MAXIMO_DE_PESSOAS_NA_SUGESTAO,
      uniqueItems: true,
      description: "As pessoas da empresa (quem pede entra sozinho).",
    }),
    duracaoEmMinutos: Type.Integer({ minimum: 15, maximum: 480, description: "Duração, em minutos." }),
    de: Type.Optional(Dia),
    ate: Type.Optional(Dia),
    fuso: Type.Optional(FusoHorario),
  },
  { additionalProperties: false },
);
export type PedidoDeSugestao = Static<typeof PedidoDeSugestao>;

export function conferirPedidoDeSugestao(valor: unknown) {
  return conferir(PedidoDeSugestao, valor, [
    (p): Problema[] => {
      if (p.de && p.ate && p.ate < p.de) return [{ caminho: "/ate", mensagem: "o fim vem depois do começo" }];
      if (p.de && p.ate && (Date.parse(p.ate) - Date.parse(p.de)) / 86_400_000 > DIAS_MAXIMOS_DA_SUGESTAO)
        return [{ caminho: "/ate", mensagem: `no máximo ${DIAS_MAXIMOS_DA_SUGESTAO} dias de uma vez` }];
      return [];
    },
  ]);
}

/** Um horário sugerido, no fuso de quem pediu. */
export const HorarioSugerido = Type.Object(
  {
    inicio: MomentoDoEvento,
    fim: MomentoDoEvento,
    inicioEm: DataHora,
    fimEm: DataHora,
  },
  { additionalProperties: false },
);
export type HorarioSugerido = Static<typeof HorarioSugerido>;

export const Sugestoes = Type.Object(
  {
    fuso: FusoHorario,
    sugestoes: Type.Array(HorarioSugerido, { maxItems: MAXIMO_DE_SUGESTOES }),
    /** Sem sugestão: por quê, em texto (ex.: "Ninguém está no expediente nesses dias."). */
    mensagem: Type.Optional(Texto(300, "Por que não há sugestão.")),
  },
  { additionalProperties: false },
);
export type Sugestoes = Static<typeof Sugestoes>;

/** Ações de auditoria do expediente (nos detalhes, só ids e datas; nunca o motivo da ausência). */
export const ACOES_EXPEDIENTE = [
  "expediente.mudou",
  "expediente.padrao_mudou",
  "ausencia.marcou",
  "ausencia.tirou",
  // M13-04: o padrão dos lembretes aos contatos dos eventos mudou.
  "lembretes_ao_contato.padrao_mudou",
] as const;
export type AcaoDoExpediente = (typeof ACOES_EXPEDIENTE)[number];
