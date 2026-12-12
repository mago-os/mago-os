/**
 * Régua de cobrança (M10-08, decisão 0091): lembretes antes e depois do vencimento de cada conta a receber que tem a
 * cobrança gerada no Asaas, mandados pelos canais da cobrança (M10-14, decisão 0097): a conversa do cliente (WhatsApp
 * ou chat do site) e o e-mail.
 *
 * Regras:
 * 1. A empresa tem réguas com até 10 passos; cada passo é um dia em relação ao vencimento (negativo antes, 0 no dia,
 *    positivo depois), sai na hora do envio da régua (no fuso da empresa) e é um texto pronto ou uma orientação para o
 *    agente do canal escrever. O texto pronto aceita {nome}, {valor}, {vencimento} e {link}; o link da cobrança vai em
 *    todo passo (se o texto não tiver {link}, ele vai no fim).
 * 2. Uma régua é a padrão da empresa; o contrato pode ter a própria, que vale para todos os períodos dele. Nascem
 *    desligadas: mandam mensagem para fora sem uma pessoa a cada vez.
 * 3. Só entra a conta a receber em aberto, com contato e com a cobrança em andamento no Asaas. Os passos anteriores à
 *    cobrança não saem; se a régua ficou para trás (silêncio, limite), sai só o passo mais recente.
 * 4. Para sozinha quando o pagamento chega (a conta deixa de estar em aberto) e quando o contato responde depois do
 *    primeiro lembrete (o responsável recebe um aviso e pode retomar na ficha do lançamento). Quem pediu para sair não
 *    recebe mais nada.
 * 5. Tem regras próprias, separadas das de vendas (M10-14): o horário de silêncio, os dias da semana em que pode mandar
 *    e o limite de lembretes por contato por semana, contado à parte das cadências. No máximo um lembrete por cobrança
 *    por dia.
 * 6. Canais (M10-14): a empresa escolhe os canais da cobrança (todos ligados no começo); o funil, o contrato e cada passo
 *    podem trocar. Se um canal não serve (sem e-mail, sem conversa), o lembrete sai pelos outros e a ficha diz o motivo;
 *    só se nenhum serve a régua para.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { Hora } from "../tarefas/prazos.ts";
import { ModoDoPasso } from "../vendas/cadencias.ts";
import { CanaisDaCobranca } from "./canais.ts";

export const MAXIMO_DE_PASSOS_DA_REGUA = 10;

/** As regras da cobrança da empresa (M10-14): os canais e os limites da régua, sem ligação com os de vendas. */
export const RegrasDaCobranca = Type.Object(
  {
    canais: CanaisDaCobranca,
    silencioInicio: Hora,
    silencioFim: Hora,
    /** Os dias em que a régua pode mandar: 0 é domingo, 6 é sábado. */
    diasDaSemana: Type.Array(Type.Integer({ minimum: 0, maximum: 6 }), {
      minItems: 1,
      maxItems: 7,
      uniqueItems: true,
    }),
    limitePorSemana: Type.Integer({ minimum: 1, maximum: 30 }),
  },
  {
    additionalProperties: false,
    description:
      "No silêncio e nos dias fora da lista nada sai da régua; acima do limite, o lembrete espera. As mensagens da venda fechada e da fatura não contam no limite.",
  },
);
export type RegrasDaCobranca = Static<typeof RegrasDaCobranca>;

/** Os valores iniciais (Sandro, 12/12/2026): todos os canais, silêncio das 20h às 8h, sem domingo, 7 por semana. */
export const REGRAS_DA_COBRANCA_PADRAO: RegrasDaCobranca = {
  canais: ["whatsapp", "email"],
  silencioInicio: "20:00",
  silencioFim: "08:00",
  diasDaSemana: [1, 2, 3, 4, 5, 6],
  limitePorSemana: 7,
};

export const NOMES_DOS_DIAS_DA_SEMANA = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
] as const;
export const MAXIMO_DE_REGUAS = 20;
export const DIAS_DA_REGUA = { minimo: -30, maximo: 60 } as const;

export const PassoDaRegua = Type.Object(
  {
    /** Dias em relação ao vencimento: negativo antes, 0 no dia, positivo depois. */
    dias: Type.Integer({ minimum: DIAS_DA_REGUA.minimo, maximum: DIAS_DA_REGUA.maximo }),
    modo: ModoDoPasso,
    texto: Texto(
      2000,
      "O texto da mensagem ({nome}, {valor}, {vencimento} e {link}), ou a orientação para o agente.",
    ),
    /** M10-14: os canais deste passo (nulo ou ausente: os da cobrança). */
    canais: Type.Optional(OuNulo(CanaisDaCobranca)),
  },
  { additionalProperties: false },
);
export type PassoDaRegua = Static<typeof PassoDaRegua>;

export const Regua = Type.Object(
  {
    id: Id,
    nome: Texto(80, "Nome da régua."),
    ativa: Type.Boolean({ description: "Desligada, nenhum lembrete sai." }),
    padrao: Type.Boolean({
      description: "A régua das contas sem contrato e dos contratos sem régua própria.",
    }),
    horaDoEnvio: Hora,
    passos: Type.Array(PassoDaRegua, { minItems: 1, maxItems: MAXIMO_DE_PASSOS_DA_REGUA }),
    /** Quantos contratos usam esta régua como própria. */
    contratos: Type.Integer({ minimum: 0 }),
    criadaEm: DataHora,
  },
  { additionalProperties: false },
);
export type Regua = Static<typeof Regua>;

/** Criar ou mudar uma régua (com "aprovar" no financeiro): a lista completa dos passos. */
export const PedidoDeRegua = Type.Object(
  {
    nome: Texto(80, "Nome da régua."),
    ativa: Type.Optional(Type.Boolean()),
    padrao: Type.Optional(Type.Boolean()),
    horaDoEnvio: Type.Optional(Hora),
    passos: Type.Array(PassoDaRegua, { minItems: 1, maxItems: MAXIMO_DE_PASSOS_DA_REGUA }),
  },
  { additionalProperties: false },
);
export type PedidoDeRegua = Static<typeof PedidoDeRegua>;

export function conferirPedidoDeRegua(valor: unknown) {
  return conferir(PedidoDeRegua, valor, [
    (p): Problema[] =>
      p.passos.some((x) => !x.texto.trim())
        ? [{ caminho: "/passos", mensagem: "escreva o texto de cada passo" }]
        : [],
    (p): Problema[] =>
      p.passos.some((x, i) => i > 0 && x.dias <= (p.passos[i - 1] as PassoDaRegua).dias)
        ? [{ caminho: "/passos", mensagem: "ponha os passos em ordem, um por dia" }]
        : [],
  ]);
}

/** A régua que a empresa ganha ao começar (desligada): 3 dias antes, no dia, 3 e 7 dias depois. */
export const REGUA_SUGERIDA: PedidoDeRegua = {
  nome: "Régua padrão",
  ativa: false,
  padrao: true,
  horaDoEnvio: "09:00",
  passos: [
    {
      dias: -3,
      modo: "texto",
      texto:
        "Olá, {nome}! Passando para lembrar que a sua cobrança de {valor} vence em {vencimento}. Para pagar: {link}",
    },
    {
      dias: 0,
      modo: "texto",
      texto: "Olá, {nome}! A sua cobrança de {valor} vence hoje. Para pagar: {link}",
    },
    {
      dias: 3,
      modo: "texto",
      texto:
        "Olá, {nome}. Ainda não identificamos o pagamento de {valor}, que venceu em {vencimento}. Se já pagou, desconsidere. Para pagar: {link}",
    },
    {
      dias: 7,
      modo: "texto",
      texto:
        "Olá, {nome}. A cobrança de {valor}, vencida em {vencimento}, continua em aberto. Podemos ajudar em algo? Para pagar: {link}",
    },
  ],
};

/** O texto pronto de um passo, com os dados da cobrança (o link vai sempre). */
export function textoDoPasso(
  texto: string,
  dados: { nome: string; valor: string; vencimento: string; link: string },
): string {
  const pronto = texto
    .replaceAll("{nome}", dados.nome)
    .replaceAll("{valor}", dados.valor)
    .replaceAll("{vencimento}", dados.vencimento)
    .replaceAll("{link}", dados.link);
  return pronto.includes(dados.link) ? pronto : `${pronto.trimEnd()}\n${dados.link}`;
}

/** O assunto do lembrete por e-mail (fixo, decisão 0097). */
export function assuntoDoLembrete(dados: { valor: string; vencimento: string }, dias: number): string {
  return dias > 0
    ? `Lembrete: cobrança de ${dados.valor} venceu em ${dados.vencimento}`
    : `Lembrete: cobrança de ${dados.valor} vence em ${dados.vencimento}`;
}

/**
 * O texto do lembrete por e-mail no passo escrito pelo agente: o agente escreve só na conversa, e o e-mail leva o
 * texto da régua sugerida para o mesmo momento (antes, no dia ou depois do vencimento).
 */
export function textoDoLembretePorEmail(dias: number): string {
  const [antes, noDia, depois] = REGUA_SUGERIDA.passos.map((p) => p.texto) as [string, string, string];
  return dias < 0 ? antes : dias === 0 ? noDia : depois;
}

/** Como o dia do passo aparece: "3 dias antes", "No dia do vencimento", "1 dia depois". */
export function nomeDoDiaDoPasso(dias: number): string {
  if (dias === 0) return "No dia do vencimento";
  const n = Math.abs(dias);
  return `${n} ${n === 1 ? "dia" : "dias"} ${dias < 0 ? "antes" : "depois"}`;
}

export const SITUACOES_DA_REGUA_DO_LANCAMENTO = ["sem_regua", "na_regua", "parada", "terminou"] as const;

/** A régua na ficha do lançamento: em que passo está e o que foi enviado. */
export const ReguaDoLancamento = Type.Object(
  {
    situacao: Type.Enum(SITUACOES_DA_REGUA_DO_LANCAMENTO, {
      description:
        "sem_regua (sem régua ligada, sem cobrança em andamento ou já paga); na_regua; parada (o contato respondeu ou uma pessoa parou); terminou (todos os passos saíram).",
    }),
    /** Por que não está na régua, ou por que parou (sem texto do contato). */
    motivo: OuNulo(Type.String()),
    regua: OuNulo(Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false })),
    passos: Type.Array(
      Type.Object(
        {
          dias: Type.Integer(),
          modo: ModoDoPasso,
          /** Quando sai (ou saiu), no fuso da empresa. */
          em: DataHora,
          enviadoEm: OuNulo(DataHora),
          mensagemId: OuNulo(Id),
          /** Passo que ficou de fora: antes da cobrança, ou pulado porque a régua ficou para trás. */
          pulado: Type.Boolean(),
          /** M10-14: os canais deste passo (os dele ou os da cobrança). */
          canais: Type.Optional(CanaisDaCobranca),
          /** M10-14: o e-mail do lembrete, quando saiu por e-mail. */
          emailId: Type.Optional(OuNulo(Id)),
          /** M10-14: o canal que ficou de fora neste lembrete e o motivo. */
          deFora: Type.Optional(OuNulo(Type.String())),
        },
        { additionalProperties: false },
      ),
    ),
    paradaEm: OuNulo(DataHora),
  },
  { additionalProperties: false },
);
export type ReguaDoLancamento = Static<typeof ReguaDoLancamento>;

/** Parar ou retomar a régua de um lançamento (com "editar"). */
export const PedidoDaReguaDoLancamento = Type.Object(
  { acao: Type.Enum(["parar", "retomar"] as const) },
  { additionalProperties: false },
);
