/**
 * Google Agenda nos dois sentidos (M13-02, decisão 0153). A pessoa liga uma ou mais contas do Google (conexões da
 * pessoa, M13-01) e escolhe quais agendas de cada uma entram, e como:
 *
 * - **completa:** os eventos aparecem no Mago OS com título e detalhes, e as mudanças valem nos dois lados;
 * - **só ocupado:** o Mago OS guarda só o começo e o fim de cada compromisso; ninguém vê o que é.
 *
 * Uma das agendas completas da pessoa é a principal: é nela que os eventos novos do Mago OS são criados.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Id, OuNulo, type Problema, Texto } from "../comum.ts";

export const MODOS_DA_AGENDA = ["completa", "so_ocupado"] as const;
export const ModoDaAgenda = Type.Enum(MODOS_DA_AGENDA, {
  description: "completa: título, detalhes e mudanças nos dois lados. so_ocupado: só o começo e o fim.",
});
export type ModoDaAgenda = Static<typeof ModoDaAgenda>;

export const NOMES_DOS_MODOS: Record<ModoDaAgenda, string> = {
  completa: "Completa",
  so_ocupado: "Só ocupado",
};

/** O provedor do Google Agenda no catálogo das integrações. */
export const PROVEDOR_GOOGLE_AGENDA = "google_agenda";

/** De quanto em quanto tempo o Mago OS lê o que mudou numa agenda completa, e relê uma agenda "só ocupado". */
export const MINUTOS_ENTRE_SINCRONIZACOES = 5;
export const MINUTOS_ENTRE_LEITURAS_DO_OCUPADO = 15;
/** A janela lida das agendas "só ocupado" e das repetições que entram ocorrência por ocorrência. */
export const DIAS_PARA_TRAS = 30;
export const DIAS_PARA_FRENTE_DO_OCUPADO = 180;
export const DIAS_PARA_FRENTE_DAS_OCORRENCIAS = 365;

/** Uma agenda ligada ao Mago OS. */
export const AgendaLigada = Type.Object(
  {
    id: Id,
    conexaoId: Id,
    /** A conta do Google (o e-mail), para a pessoa reconhecer. */
    conta: Texto(320, "A conta do Google."),
    nome: Texto(300, "O nome da agenda no Google."),
    cor: OuNulo(Type.String({ pattern: "^#[0-9a-fA-F]{6}$" })),
    modo: ModoDaAgenda,
    principal: Type.Boolean(),
    /** A última leitura que deu certo. */
    sincronizadaEm: OuNulo(DataHora),
    /** O que deu errado na última leitura, em texto curto. */
    erro: OuNulo(Texto(300, "O que deu errado.")),
  },
  { additionalProperties: false },
);
export type AgendaLigada = Static<typeof AgendaLigada>;

/** Uma agenda da conta do Google, ligada ou não, para a pessoa escolher. */
export const AgendaDaConta = Type.Object(
  {
    idNoGoogle: Texto(300, "O id da agenda no Google."),
    nome: Texto(300, "O nome da agenda no Google."),
    cor: OuNulo(Type.String({ pattern: "^#[0-9a-fA-F]{6}$" })),
    /** A agenda principal da conta no Google (a do e-mail). */
    daConta: Type.Boolean(),
    /** A pessoa pode criar e mudar eventos nela (senão, entra só para ler). */
    podeEscrever: Type.Boolean(),
    ligada: OuNulo(AgendaLigada),
  },
  { additionalProperties: false },
);
export type AgendaDaConta = Static<typeof AgendaDaConta>;

/** Ligar uma agenda da conta. A principal precisa ser completa e a pessoa precisa poder escrever nela. */
export const PedidoDeAgenda = Type.Object(
  {
    idNoGoogle: Texto(300, "O id da agenda no Google."),
    modo: ModoDaAgenda,
    principal: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type PedidoDeAgenda = Static<typeof PedidoDeAgenda>;

/** Mudar o modo ou tornar principal uma agenda ligada. */
export const PedidoDeMudancaDaAgenda = Type.Object(
  { modo: Type.Optional(ModoDaAgenda), principal: Type.Optional(Type.Literal(true)) },
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudancaDaAgenda = Static<typeof PedidoDeMudancaDaAgenda>;

const principalSoCompleta = (p: { modo?: ModoDaAgenda; principal?: boolean }): Problema[] =>
  p.principal && p.modo === "so_ocupado"
    ? [{ caminho: "/principal", mensagem: "a agenda principal precisa ser completa" }]
    : [];

export function conferirPedidoDeAgenda(valor: unknown) {
  return conferir(PedidoDeAgenda, valor, [principalSoCompleta]);
}

export function conferirPedidoDeMudancaDaAgenda(valor: unknown) {
  return conferir(PedidoDeMudancaDaAgenda, valor, [principalSoCompleta]);
}

/** O evento que veio de uma agenda do Google, como a tela do evento mostra. */
export const OrigemNoGoogle = Type.Object(
  {
    agendaId: Id,
    /** Nulo para quem não é a dona da agenda. */
    nomeDaAgenda: OuNulo(Texto(300, "O nome da agenda no Google.")),
    /** Falso quando a pessoa não organiza o evento no Google, ou a repetição só muda lá: o Mago OS só responde. */
    mudaNoMago: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type OrigemNoGoogle = Static<typeof OrigemNoGoogle>;

/** Quem manda o alerta dos eventos, para não chegar em dobro (decisão 0153, item 12). */
export const QUEM_MANDA_O_ALERTA = ["mago", "google"] as const;
export const QuemMandaOAlerta = Type.Enum(QUEM_MANDA_O_ALERTA, {
  description:
    "mago: o Mago OS manda (padrão). google: o Google manda os dos eventos que estão nas agendas ligadas.",
});
export type QuemMandaOAlerta = Static<typeof QuemMandaOAlerta>;

/** Ações de auditoria. Nos detalhes vão ids, o modo e números, nunca títulos de eventos. */
export const ACOES_AGENDA_GOOGLE = [
  "agenda.ligou",
  "agenda.mudou",
  "agenda.tirou",
  "agenda.conflito",
] as const;
export type AcaoDaAgendaGoogle = (typeof ACOES_AGENDA_GOOGLE)[number];
