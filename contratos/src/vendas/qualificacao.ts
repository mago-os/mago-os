/**
 * Qualificação por critérios com pontos (M9-12, decisão 0079). Cada funil tem a lista de critérios (nome, a pergunta
 * que o agente precisa responder e os pontos, somando 100); o SDR (ou uma pessoa, na ficha) marca sim, não ou "ainda
 * não sei" em cada um, com o trecho da conversa que justifica, e a nota do lead é a soma dos pontos dos "sim". A nota
 * para lead quente é da empresa (50 a 95, padrão 70), e o lead que fica abaixo dela depois de responder tudo segue a
 * regra do funil: nutrir (padrão), fechar como perdido ou deixar para uma pessoa.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Id, OuNulo, type Problema, Texto } from "../comum.ts";

export const MAXIMO_DE_CRITERIOS = 12;
export const PONTOS_DOS_CRITERIOS = 100;
export const NOTA_DE_LEAD_QUENTE_PADRAO = 70;
export const NotaDeLeadQuente = Type.Integer({
  minimum: 50,
  maximum: 95,
  description: "Nota a partir da qual o lead é quente (avisa quem cuida e segue para o vendedor).",
});

/** Os critérios que todo funil novo recebe (e os funis que já existem, na migração): a pessoa ajusta depois. */
export const CRITERIOS_PADRAO: { nome: string; pergunta: string; pontos: number }[] = [
  { nome: "Segmento", pergunta: "O cliente é de um segmento que a empresa atende?", pontos: 20 },
  { nome: "Porte", pergunta: "O porte do cliente combina com o perfil de cliente ideal?", pontos: 15 },
  { nome: "Região", pergunta: "O cliente está numa cidade ou estado que a empresa atende?", pontos: 10 },
  { nome: "Orçamento", pergunta: "O orçamento do cliente chega ao mínimo da empresa?", pontos: 25 },
  { nome: "Prazo", pergunta: "O cliente quer começar em até 60 dias?", pontos: 15 },
  { nome: "Quem decide", pergunta: "Quem está conversando é quem decide a compra?", pontos: 15 },
];

export const CriterioDeQualificacao = Type.Object(
  {
    id: Id,
    nome: Texto(80, "Nome curto do critério, ex.: Orçamento."),
    pergunta: Texto(300, "O que o agente precisa descobrir, ex.: o orçamento chega a R$ 3.000?"),
    pontos: Type.Integer({ minimum: 1, maximum: PONTOS_DOS_CRITERIOS }),
  },
  { additionalProperties: false },
);
export type CriterioDeQualificacao = Static<typeof CriterioDeQualificacao>;

export const REGRAS_DO_LEAD_FRIO = ["nutrir", "perder", "deixar"] as const;
export const RegraDoLeadFrio = Type.Enum(REGRAS_DO_LEAD_FRIO, {
  description:
    "nutrir: etapa de nutrição e a cadência escolhida; perder: perdido com o motivo 'fora do perfil'; deixar: uma pessoa decide.",
});
export type RegraDoLeadFrio = Static<typeof RegraDoLeadFrio>;

/** O que o funil faz com o lead que fica abaixo da nota depois de responder todos os critérios. */
export const LeadFrioDoFunil = Type.Object(
  {
    regra: RegraDoLeadFrio,
    /** Nutrir: a etapa aberta para onde o negócio vai (por exemplo "Nutrição") e a cadência em que entra. */
    etapaDeNutricaoId: OuNulo(Id),
    cadenciaDeNutricaoId: OuNulo(Id),
    /** Nutrir: sem resposta até o fim da cadência, o negócio vira perdido com o motivo "sem resposta". */
    perderSemResposta: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type LeadFrioDoFunil = Static<typeof LeadFrioDoFunil>;

/** A qualificação de um funil (Vendas › Configurações, no editor do funil). */
export const QualificacaoDoFunil = Type.Object(
  {
    funilId: Id,
    criterios: Type.Array(CriterioDeQualificacao, { minItems: 1, maxItems: MAXIMO_DE_CRITERIOS }),
    leadFrio: LeadFrioDoFunil,
  },
  { additionalProperties: false },
);
export type QualificacaoDoFunil = Static<typeof QualificacaoDoFunil>;

/** Salvar a qualificação do funil (só quem configura vendas): a lista inteira dos critérios e a regra do lead frio. */
export const PedidoDeQualificacaoDoFunil = Type.Object(
  {
    criterios: Type.Array(
      Type.Object(
        {
          id: Type.Optional(Id),
          nome: Texto(80, "Nome curto do critério."),
          pergunta: Texto(300, "O que o agente precisa descobrir."),
          pontos: Type.Integer({ minimum: 1, maximum: PONTOS_DOS_CRITERIOS }),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: MAXIMO_DE_CRITERIOS },
    ),
    leadFrio: LeadFrioDoFunil,
  },
  { additionalProperties: false },
);
export type PedidoDeQualificacaoDoFunil = Static<typeof PedidoDeQualificacaoDoFunil>;

export function conferirPedidoDeQualificacaoDoFunil(valor: unknown) {
  return conferir(PedidoDeQualificacaoDoFunil, valor, [
    (p): Problema[] => {
      const soma = p.criterios.reduce((s, c) => s + c.pontos, 0);
      if (soma !== PONTOS_DOS_CRITERIOS)
        return [
          {
            caminho: "/criterios",
            mensagem: `os pontos somam ${soma}; precisam somar ${PONTOS_DOS_CRITERIOS}`,
          },
        ];
      const nomes = p.criterios.map((c) => c.nome.trim().toLowerCase());
      if (new Set(nomes).size !== nomes.length)
        return [{ caminho: "/criterios", mensagem: "dois critérios com o mesmo nome" }];
      if (
        p.leadFrio.regra === "nutrir" &&
        (!p.leadFrio.etapaDeNutricaoId || !p.leadFrio.cadenciaDeNutricaoId)
      )
        return [{ caminho: "/leadFrio", mensagem: "para nutrir, escolha a etapa de nutrição e a cadência" }];
      return [];
    },
  ]);
}

/** "Sugerir critérios": o objetivo opcional que a pessoa escreve; a resposta é uma lista para revisar, não salva. */
export const PedidoDeSugestaoDeCriterios = Type.Object(
  { objetivo: Type.Optional(Texto(500, "O que este funil vende ou o que importa na qualificação.")) },
  { additionalProperties: false },
);

export const MARCAS_DO_CRITERIO = ["sim", "nao", "nao_sei"] as const;
export const MarcaDoCriterio = Type.Enum(MARCAS_DO_CRITERIO, { description: "sim, não ou ainda não sei." });
export type MarcaDoCriterio = Static<typeof MarcaDoCriterio>;

/** A marca de um critério no negócio (o agente ou uma pessoa), com o trecho da conversa que justifica. */
export const MarcaNoNegocio = Type.Object(
  {
    criterioId: Id,
    marca: MarcaDoCriterio,
    trecho: Type.Optional(Texto(500, "O que o cliente disse que justifica a marca.")),
  },
  { additionalProperties: false },
);

/** Marcar critérios do negócio (na ficha, por uma pessoa). */
export const PedidoDeMarcarCriterios = Type.Object(
  { marcas: Type.Array(MarcaNoNegocio, { minItems: 1, maxItems: MAXIMO_DE_CRITERIOS }) },
  { additionalProperties: false },
);
export type PedidoDeMarcarCriterios = Static<typeof PedidoDeMarcarCriterios>;

/** A conta da nota na ficha: cada critério do funil, a marca, os pontos que somou e quem marcou. */
export const QualificacaoDoNegocio = Type.Object(
  {
    nota: Type.Integer({ minimum: 0, maximum: PONTOS_DOS_CRITERIOS }),
    quente: Type.Boolean(),
    /** Todos os critérios têm sim ou não (nenhum "ainda não sei"). */
    completa: Type.Boolean(),
    criterios: Type.Array(
      Type.Object(
        {
          criterioId: Id,
          nome: Type.String(),
          pergunta: Type.String(),
          pontos: Type.Integer({ minimum: 1 }),
          marca: MarcaDoCriterio,
          trecho: OuNulo(Type.String()),
          por: OuNulo(
            Type.Object(
              { tipo: Type.Enum(["pessoa", "agente"] as const), id: Id, nome: Type.String() },
              { additionalProperties: false },
            ),
          ),
          em: OuNulo(DataHora),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type QualificacaoDoNegocio = Static<typeof QualificacaoDoNegocio>;

// Entrada da ferramenta do atendimento ------------------------------------------------------------------------------

/** avaliar_lead (M9-12): o agente marca os critérios que aprendeu na conversa; o sistema soma a nota. */
export const EntradaDeAvaliarLead = Type.Object(
  {
    marcas: Type.Array(MarcaNoNegocio, { minItems: 1, maxItems: MAXIMO_DE_CRITERIOS }),
    resumo: Texto(500, "O que você aprendeu sobre o cliente, em uma ou duas frases."),
  },
  { additionalProperties: false },
);
export type EntradaDeAvaliarLead = Static<typeof EntradaDeAvaliarLead>;
