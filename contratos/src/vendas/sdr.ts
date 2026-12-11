/**
 * Agente SDR (M9-06, decisão 0074): o agente que conversa com o lead no canal, dá a nota pelo perfil de cliente ideal,
 * move o negócio no funil, marca a reunião na agenda do vendedor e passa a conversa ao vendedor com um resumo.
 *
 * O SDR é um agente de atendimento (o mesmo motor, os mesmos modos do canal) com instruções e skills de vendas; as
 * ferramentas novas só alcançam o cliente da conversa e o negócio aberto dele.
 */
import { type Static, Type } from "typebox";
import { PrecoEmCentavos } from "../catalogo/catalogo.ts";
import { conferir, Dia, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { Hora } from "../tarefas/prazos.ts";

export const PORTES_DE_EMPRESA = ["pessoa_fisica", "mei", "pequena", "media", "grande"] as const;
export const PorteDeEmpresa = Type.Enum(PORTES_DE_EMPRESA);
export type PorteDeEmpresa = Static<typeof PorteDeEmpresa>;

export const NOMES_DOS_PORTES: Record<PorteDeEmpresa, string> = {
  pessoa_fisica: "Pessoa física",
  mei: "MEI",
  pequena: "Pequena empresa",
  media: "Média empresa",
  grande: "Grande empresa",
};

export const DURACOES_DE_REUNIAO = [30, 45, 60] as const;

/** Nota a partir da qual o lead é "quente" e sobe na central de prioridades do vendedor. */
export const NOTA_DE_LEAD_QUENTE = 70;

/**
 * O perfil de cliente ideal da empresa (Vendas > Configurações), um por empresa: o texto livre que o SDR lê e os
 * critérios simples; o vendedor que recebe as reuniões quando o negócio ainda não tem responsável; e a duração
 * padrão da reunião.
 */
export const PerfilDeClienteIdeal = Type.Object(
  {
    texto: Type.String({ maxLength: 4000, description: "Quem é o cliente ideal, em palavras (o SDR lê)." }),
    segmentos: Type.Array(Texto(60, "Segmento, ex.: clínicas."), { maxItems: 20, uniqueItems: true }),
    portes: Type.Array(PorteDeEmpresa, { uniqueItems: true }),
    regioes: Type.Array(Texto(60, "Cidade ou estado, ex.: São Paulo."), { maxItems: 30, uniqueItems: true }),
    orcamentoMinimoCentavos: OuNulo(PrecoEmCentavos),
    vendedorPadraoId: OuNulo(Id),
    duracaoDaReuniao: Type.Union([Type.Literal(30), Type.Literal(45), Type.Literal(60)], {
      description: "Duração da reunião, em minutos.",
    }),
    /** M9-12: a nota a partir da qual o lead é quente (50 a 95; sem ela, 70). */
    notaDeLeadQuente: Type.Optional(Type.Integer({ minimum: 50, maximum: 95 })),
  },
  { additionalProperties: false },
);
export type PerfilDeClienteIdeal = Static<typeof PerfilDeClienteIdeal>;

export function conferirPerfilDeClienteIdeal(valor: unknown) {
  return conferir(PerfilDeClienteIdeal, valor);
}

/** A nota do lead no negócio: de 0 a 100, com o motivo (o SDR escreve; uma pessoa também pode). */
export const NotaDoLead = Type.Object(
  {
    valor: Type.Integer({ minimum: 0, maximum: 100 }),
    motivo: Texto(500, "Por que essa nota, em uma ou duas frases."),
  },
  { additionalProperties: false },
);
export type NotaDoLead = Static<typeof NotaDoLead>;

/** Entradas das ferramentas novas do atendimento (só o cliente da conversa e o negócio aberto dele). */
export const EntradaDeAbrirNegocioDoCliente = Type.Object(
  { titulo: Texto(200, "O que o cliente quer comprar, ex.: Site novo.") },
  { additionalProperties: false },
);

export const EntradaDeAtualizarNegocioDoCliente = Type.Object(
  {
    valorCentavos: Type.Optional(OuNulo(PrecoEmCentavos)),
    previsaoDeFechamento: Type.Optional(OuNulo(Dia)),
  },
  { additionalProperties: false, minProperties: 1 },
);

export const EntradaDeMarcarReuniao = Type.Object(
  {
    dia: Dia,
    hora: Hora,
    titulo: Type.Optional(Texto(200, "Assunto da reunião.")),
  },
  { additionalProperties: false },
);
export type EntradaDeMarcarReuniao = Static<typeof EntradaDeMarcarReuniao>;

// Venda sem humano (M9-11, decisão 0083): só funcionam com a opção ligada no canal da conversa.

export const EntradaDeEnviarPropostaAoCliente = Type.Object(
  {
    mensagem: Type.Optional(
      Texto(500, "Uma frase curta que vai antes do link, ex.: Segue a proposta do site que combinamos."),
    ),
  },
  { additionalProperties: false },
);
export type EntradaDeEnviarPropostaAoCliente = Static<typeof EntradaDeEnviarPropostaAoCliente>;

export const EntradaDeMarcarPerdidoDoCliente = Type.Object(
  {
    /** Um dos motivos de perda da empresa (ver_negocio_do_cliente mostra a lista). */
    motivoDaPerdaId: Id,
    observacao: Texto(500, "O que o cliente disse, em uma frase, ex.: Fechou com outra agência."),
  },
  { additionalProperties: false },
);
export type EntradaDeMarcarPerdidoDoCliente = Static<typeof EntradaDeMarcarPerdidoDoCliente>;

/** O que os agentes fizeram num dia num canal com a venda sem humano (o resumo diário). */
export const ResumoDaVendaSemHumano = Type.Object(
  {
    canalId: Id,
    dia: Dia,
    ganhos: Type.Integer({ minimum: 0 }),
    valorGanhoCentavos: Type.Integer({ minimum: 0 }),
    perdidos: Type.Integer({ minimum: 0 }),
    propostasEnviadas: Type.Integer({ minimum: 0 }),
    descontosDados: Type.Integer({ minimum: 0 }),
    /** M10-06: as cobranças geradas pelo aceite das propostas do agente, e as pagas no dia. */
    cobrancasGeradas: Type.Integer({ minimum: 0 }),
    cobrancasPagas: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);
export type ResumoDaVendaSemHumano = Static<typeof ResumoDaVendaSemHumano>;

export function conferirNotaDoLead(valor: unknown) {
  return conferir(NotaDoLead, valor, [
    (n): Problema[] => (n.motivo.trim() ? [] : [{ caminho: "/motivo", mensagem: "diga o motivo da nota" }]),
  ]);
}
