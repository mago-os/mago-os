/**
 * O link de agendamento (M13-05, decisão 0156): o link de cada pessoa, que ela liga e configura, e o link de uma
 * reunião, com as pessoas da equipe que vão participar. O cliente escolhe o horário numa página sem cadastro, vira
 * contato (sem duplicar) e recebe o convite da M13-04. Dois clientes nunca pegam o mesmo horário.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Dia, Email, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { Telefone } from "../contatos/contatos.ts";
import { FusoHorario } from "../identidade/pessoa.ts";

/** Os valores com que o link de uma pessoa nasce (pergunta G). */
export const REGRAS_PADRAO_DO_LINK = {
  duracaoEmMinutos: 30,
  antecedenciaEmMinutos: 4 * 60,
  intervaloEmMinutos: 15,
  limitePorDia: 6,
  diasAFrente: 14,
} as const;

/** O link de uma reunião vale para uma marcação só e vence em 14 dias (pergunta B). */
export const DIAS_DO_LINK_DE_REUNIAO = 14;
/** No máximo 2 reuniões futuras por e-mail em cada link (pergunta F). */
export const MARCACOES_FUTURAS_POR_EMAIL = 2;
/** Tentativas de marcar por endereço de internet, por hora, em cada empresa. */
export const MARCACOES_POR_ENDERECO_POR_HORA = 10;
/** Os horários vêm de 30 em 30 minutos, de 7 em 7 dias. */
export const PASSO_DO_LINK_EM_MINUTOS = 30;
export const DIAS_POR_PAGINA_DO_LINK = 7;
/** A dificuldade da prova de trabalho da página (a mesma do balão do site). */
export const DIFICULDADE_DO_AGENDAMENTO = 14;

export const Apelido = Type.String({
  minLength: 1,
  maxLength: 40,
  pattern: "^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$",
  description: "O apelido no endereço do link (ex.: ana-souza): letras minúsculas, números e hífen.",
});

const Duracao = Type.Integer({ minimum: 5, maximum: 480, description: "Duração da reunião, em minutos." });
const Antecedencia = Type.Integer({
  minimum: 0,
  maximum: 43200,
  description: "Com quanto tempo de antecedência, no mínimo, dá para marcar (minutos).",
});
const Intervalo = Type.Integer({
  minimum: 0,
  maximum: 240,
  description: "O intervalo livre antes e depois de cada compromisso (minutos).",
});
const LimitePorDia = Type.Integer({ minimum: 1, maximum: 48, description: "Reuniões por dia, no máximo." });
const DiasAFrente = Type.Integer({ minimum: 1, maximum: 90, description: "Até quantos dias à frente." });

/** As regras de um link. */
export const RegrasDoLink = Type.Object(
  {
    duracaoEmMinutos: Duracao,
    antecedenciaEmMinutos: Antecedencia,
    intervaloEmMinutos: Intervalo,
    limitePorDia: OuNulo(LimitePorDia),
    diasAFrente: DiasAFrente,
  },
  { additionalProperties: false },
);
export type RegrasDoLink = Static<typeof RegrasDoLink>;

/** O link da própria pessoa, como o Perfil mostra. */
export const MeuLinkDeAgendamento = Type.Object(
  {
    id: Id,
    ligado: Type.Boolean(),
    apelido: Apelido,
    titulo: Texto(200, "O título da reunião."),
    boasVindas: OuNulo(Texto(1000, "O texto da página.")),
    local: OuNulo(Texto(500, "Onde.")),
    link: OuNulo(Texto(2000, "Link da chamada de vídeo.")),
    regras: RegrasDoLink,
    /** O endereço para mandar ao cliente (legível quando a empresa tem endereço, senão com o código). */
    url: Texto(400, "O endereço do link."),
    /** O endereço da empresa (o da central de ajuda); nulo: o link sai com o código. */
    enderecoDaEmpresa: OuNulo(Texto(40, "O endereço da empresa.")),
  },
  { additionalProperties: false },
);
export type MeuLinkDeAgendamento = Static<typeof MeuLinkDeAgendamento>;

/** Mudar o próprio link: só os campos que vierem. */
export const PedidoDoMeuLink = Type.Object(
  {
    ligado: Type.Optional(Type.Boolean()),
    apelido: Type.Optional(Apelido),
    titulo: Type.Optional(Texto(200, "O título da reunião.")),
    boasVindas: Type.Optional(OuNulo(Texto(1000, "O texto da página."))),
    local: Type.Optional(OuNulo(Texto(500, "Onde."))),
    link: Type.Optional(OuNulo(Texto(2000, "Link da chamada de vídeo."))),
    duracaoEmMinutos: Type.Optional(Duracao),
    antecedenciaEmMinutos: Type.Optional(Antecedencia),
    intervaloEmMinutos: Type.Optional(Intervalo),
    limitePorDia: Type.Optional(OuNulo(LimitePorDia)),
    diasAFrente: Type.Optional(DiasAFrente),
  },
  { additionalProperties: false },
);
export type PedidoDoMeuLink = Static<typeof PedidoDoMeuLink>;

export function conferirPedidoDoMeuLink(valor: unknown) {
  return conferir(PedidoDoMeuLink, valor, [
    (p): Problema[] =>
      p.link && !/^https:\/\//.test(p.link)
        ? [{ caminho: "/link", mensagem: "o link começa com https://" }]
        : [],
  ]);
}

/** Criar o link de uma reunião: quem cria atende; as outras pessoas da equipe entram como participantes. */
export const PedidoDeLinkDeReuniao = Type.Object(
  {
    titulo: Texto(200, "O título da reunião."),
    duracaoEmMinutos: Duracao,
    participantes: Type.Optional(
      Type.Array(Id, {
        maxItems: 20,
        uniqueItems: true,
        description: "As outras pessoas da equipe que vão participar (quem cria entra sozinho).",
      }),
    ),
    local: Type.Optional(OuNulo(Texto(500, "Onde."))),
    link: Type.Optional(OuNulo(Texto(2000, "Link da chamada de vídeo."))),
    negocioId: Type.Optional(OuNulo(Id)),
    chamadoId: Type.Optional(OuNulo(Id)),
  },
  { additionalProperties: false },
);
export type PedidoDeLinkDeReuniao = Static<typeof PedidoDeLinkDeReuniao>;

export function conferirPedidoDeLinkDeReuniao(valor: unknown) {
  return conferir(PedidoDeLinkDeReuniao, valor, [
    (p): Problema[] =>
      p.link && !/^https:\/\//.test(p.link)
        ? [{ caminho: "/link", mensagem: "o link começa com https://" }]
        : [],
    (p): Problema[] =>
      p.negocioId && p.chamadoId
        ? [{ caminho: "/chamadoId", mensagem: "o link é de um negócio ou de um chamado, não dos dois" }]
        : [],
  ]);
}

/** O link de uma reunião, como a tela e o agente recebem. */
export const LinkDeReuniao = Type.Object(
  {
    id: Id,
    titulo: Texto(200, "O título da reunião."),
    duracaoEmMinutos: Duracao,
    participantes: Type.Array(Id, { maxItems: 21 }),
    url: Texto(400, "O endereço para mandar ao cliente."),
    venceEm: DataHora,
    /** O evento marcado pelo link (nulo: ainda não usado). */
    eventoId: OuNulo(Id),
  },
  { additionalProperties: false },
);
export type LinkDeReuniao = Static<typeof LinkDeReuniao>;

// A página pública ---------------------------------------------------------------------------------------------------

export const SITUACOES_DO_LINK_PUBLICO = ["aberto", "desligado", "usado", "vencido"] as const;

/** O que a página do link mostra ao cliente. */
export const PaginaDoAgendamento = Type.Object(
  {
    /** O código que a página usa nos outros pedidos (horários, desafio e marcação). */
    codigo: Texto(100, "O código do link."),
    empresa: Texto(200, "Nome da empresa."),
    temLogo: Type.Boolean(),
    titulo: Texto(200, "O título da reunião."),
    boasVindas: OuNulo(Texto(1000, "O texto da página.")),
    /** Quem atende (o primeiro nome de cada pessoa). */
    comQuem: Type.Array(Texto(200, "Primeiro nome."), { maxItems: 21 }),
    duracaoEmMinutos: Duracao,
    diasAFrente: DiasAFrente,
    /** aberto, desligado (a pessoa desligou o link), usado (o de uma reunião, já marcado) ou vencido. */
    situacao: Type.Enum(SITUACOES_DO_LINK_PUBLICO),
  },
  { additionalProperties: false },
);
export type PaginaDoAgendamento = Static<typeof PaginaDoAgendamento>;

/** Um horário livre, no fuso de quem olha. */
export const HorarioLivre = Type.Object(
  { hora: Texto(5, "HH:MM no fuso pedido."), inicioEm: DataHora, fimEm: DataHora },
  { additionalProperties: false },
);
export type HorarioLivre = Static<typeof HorarioLivre>;

/** Os horários livres de uma semana, dia a dia, no fuso de quem olha. */
export const HorariosLivres = Type.Object(
  {
    fuso: FusoHorario,
    de: Dia,
    ate: Dia,
    dias: Type.Array(
      Type.Object(
        { dia: Dia, horarios: Type.Array(HorarioLivre, { maxItems: 48 }) },
        { additionalProperties: false },
      ),
      { maxItems: DIAS_POR_PAGINA_DO_LINK },
    ),
    /** Tem dias livres depois da semana mostrada. */
    temMais: Type.Boolean(),
    /** O primeiro dia em que dá para marcar (para a página pular semanas vazias). */
    primeiroDia: OuNulo(Dia),
  },
  { additionalProperties: false },
);
export type HorariosLivres = Static<typeof HorariosLivres>;

/** O desafio da prova de trabalho (contra robôs): o navegador acha a resposta antes de marcar. */
export const DesafioDoAgendamento = Type.Object(
  { desafio: Texto(500, "O desafio assinado."), dificuldade: Type.Integer({ minimum: 1, maximum: 32 }) },
  { additionalProperties: false },
);
export type DesafioDoAgendamento = Static<typeof DesafioDoAgendamento>;

/** Marcar um horário pela página (pergunta C). */
export const PedidoDeMarcacao = Type.Object(
  {
    inicioEm: DataHora,
    fuso: FusoHorario,
    nome: Texto(200, "Seu nome."),
    email: Email,
    whatsapp: Type.Optional(OuNulo(Telefone)),
    assunto: Type.Optional(OuNulo(Texto(1000, "O assunto da reunião."))),
    desafio: Texto(500, "O desafio recebido."),
    resposta: Texto(40, "A resposta do desafio."),
  },
  { additionalProperties: false },
);
export type PedidoDeMarcacao = Static<typeof PedidoDeMarcacao>;

export function conferirPedidoDeMarcacao(valor: unknown) {
  return conferir(PedidoDeMarcacao, valor);
}

/** Feito: o código do convite (a mesma página da M13-04, para confirmar, remarcar ou cancelar) e o quando. */
export const MarcacaoFeita = Type.Object(
  { convite: Texto(100, "O código do convite."), quando: Texto(300, "Quando, por extenso.") },
  { additionalProperties: false },
);
export type MarcacaoFeita = Static<typeof MarcacaoFeita>;

/** Remarcar pela página do convite: o novo horário escolhido entre os livres. */
export const PedidoDeRemarcarPeloLink = Type.Object(
  { inicioEm: DataHora, fuso: FusoHorario },
  { additionalProperties: false },
);
export type PedidoDeRemarcarPeloLink = Static<typeof PedidoDeRemarcarPeloLink>;

/** Ações de auditoria do link (nos detalhes, só ids; nunca o nome ou o e-mail de quem marcou). */
export const ACOES_DO_AGENDAMENTO = [
  "link_de_agendamento.mudou",
  "link_de_agendamento.criou_de_reuniao",
  "evento.cliente_marcou",
  "evento.cliente_remarcou",
] as const;
export type AcaoDoAgendamento = (typeof ACOES_DO_AGENDAMENTO)[number];
