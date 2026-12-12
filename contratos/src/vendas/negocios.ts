/**
 * Funis e negócios (M9-04, decisão 0072): o CRM. Cada empresa tem funis com etapas; cada negócio é uma oportunidade
 * de venda ligada a um contato, numa etapa do funil, com valor, itens do catálogo, responsável e, no fim, ganho ou
 * perdido com o motivo.
 *
 * Regras:
 * 1. Cada etapa tem um tipo fixo: aberta, ganho ou perdido (como os status de projeto da M3-02). Todo funil tem pelo
 *    menos uma etapa aberta, exatamente uma de ganho e uma de perdido.
 * 2. A situação do negócio vem do tipo da etapa: aberto, ganho ou perdido. Ir para perdido pede o motivo.
 * 3. Valor em centavos, numa moeda. Com itens do catálogo, o valor é a soma deles (preço do momento, com desconto),
 *    a não ser que se informe outro.
 * 4. Nada se apaga de vez: o negócio perdido fica no histórico do contato.
 */
import { type Static, Type } from "typebox";
import { Moeda, PrecoEmCentavos } from "../catalogo/catalogo.ts";
import { conferir, DataHora, Dia, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { CanaisDaCobranca } from "../financeiro/canais.ts";
import { Responsavel } from "../tarefas/tarefa.ts";

export const TIPOS_DE_ETAPA = ["aberta", "ganho", "perdido"] as const;
export const TipoDeEtapa = Type.Enum(TIPOS_DE_ETAPA, { description: "aberta, ganho ou perdido." });
export type TipoDeEtapa = Static<typeof TipoDeEtapa>;

export const SITUACOES_DE_NEGOCIO = ["aberto", "ganho", "perdido"] as const;
export const SituacaoDeNegocio = Type.Enum(SITUACOES_DE_NEGOCIO);
export type SituacaoDeNegocio = Static<typeof SituacaoDeNegocio>;

/** De onde veio o negócio. */
export const ORIGENS_DE_NEGOCIO = ["canal", "manual", "api", "agente"] as const;
export const OrigemDeNegocio = Type.Enum(ORIGENS_DE_NEGOCIO);
export type OrigemDeNegocio = Static<typeof OrigemDeNegocio>;

export const MAXIMO_DE_ETAPAS = 15;
export const MAXIMO_DE_FUNIS = 20;
export const MAXIMO_DE_ITENS_NO_NEGOCIO = 50;

/** O funil que nasce com cada empresa. */
export const FUNIL_PADRAO: { nome: string; etapas: { nome: string; tipo: TipoDeEtapa }[] } = {
  nome: "Vendas",
  etapas: [
    { nome: "Novo lead", tipo: "aberta" },
    { nome: "Qualificado", tipo: "aberta" },
    { nome: "Reunião", tipo: "aberta" },
    { nome: "Proposta", tipo: "aberta" },
    { nome: "Negociação", tipo: "aberta" },
    { nome: "Ganho", tipo: "ganho" },
    { nome: "Perdido", tipo: "perdido" },
  ],
};

/** Motivos de perda com que cada empresa começa (ela muda a lista). */
export const MOTIVOS_DE_PERDA_PADRAO = [
  "Preço",
  "Escolheu um concorrente",
  "Sem orçamento agora",
  "Parou de responder",
  "Não era o perfil",
  "Outro",
];

export const Etapa = Type.Object(
  {
    id: Id,
    nome: Texto(60, "Nome da etapa."),
    tipo: TipoDeEtapa,
    ordem: Type.Integer({ minimum: 0 }),
    /** M9-09: o negócio que chega a esta etapa entra nesta cadência de follow-up (nulo: a padrão do funil ou nenhuma). */
    cadenciaId: Type.Optional(OuNulo(Id)),
    /**
     * M9-15: sem cadência própria, a etapa usa a cadência padrão do funil (verdadeiro) ou nenhuma (falso). Não vale nas
     * etapas de ganho e de perdido.
     */
    usaCadenciaPadrao: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type Etapa = Static<typeof Etapa>;

export const Funil = Type.Object(
  {
    id: Id,
    nome: Texto(80, "Nome do funil."),
    padrao: Type.Boolean({ description: "É o funil usado quando ninguém escolhe outro." }),
    arquivado: Type.Boolean(),
    etapas: Type.Array(Etapa, { maxItems: MAXIMO_DE_ETAPAS }),
    /** M9-08: o espaço onde nasce o projeto quando uma proposta de um negócio deste funil é aceita (nulo: não cria). */
    espacoParaProjetoId: OuNulo(Id),
    /** M9-15: a cadência usada nas etapas abertas sem cadência própria (nulo: nenhuma). */
    cadenciaPadraoId: Type.Optional(OuNulo(Id)),
    /** M10-06: com o Asaas ligado, o aceite gera as cobranças e manda a primeira pela conversa. */
    gerarCobrancaAoAceitar: Type.Optional(Type.Boolean()),
    /** M10-06: a categoria de receita das contas a receber criadas pelo aceite (nula: sem categoria). */
    categoriaDaReceitaId: Type.Optional(OuNulo(Id)),
    /** M10-14: os canais da cobrança das vendas deste funil (nulo: os da empresa). */
    canaisDaCobranca: Type.Optional(OuNulo(CanaisDaCobranca)),
  },
  { additionalProperties: false },
);
export type Funil = Static<typeof Funil>;

/**
 * Criar ou mudar um funil (o administrador): a lista completa das etapas, em ordem. Etapa com id é a mesma (pode
 * mudar o nome e a ordem; o tipo não muda); sem id é nova. Etapa que sai da lista precisa estar vazia.
 */
export const PedidoDeFunil = Type.Object(
  {
    nome: Texto(80, "Nome do funil."),
    padrao: Type.Optional(Type.Boolean()),
    espacoParaProjetoId: Type.Optional(OuNulo(Id)),
    /** M9-15: precisa estar ligada quando é escolhida. */
    cadenciaPadraoId: Type.Optional(OuNulo(Id)),
    gerarCobrancaAoAceitar: Type.Optional(Type.Boolean()),
    /** Uma categoria de receita da empresa. */
    categoriaDaReceitaId: Type.Optional(OuNulo(Id)),
    /** M10-14: nulo volta aos canais da empresa. */
    canaisDaCobranca: Type.Optional(OuNulo(CanaisDaCobranca)),
    etapas: Type.Array(
      Type.Object(
        {
          id: Type.Optional(Id),
          nome: Texto(60, "Nome da etapa."),
          tipo: TipoDeEtapa,
          cadenciaId: Type.Optional(OuNulo(Id)),
          usaCadenciaPadrao: Type.Optional(Type.Boolean()),
        },
        { additionalProperties: false },
      ),
      { minItems: 3, maxItems: MAXIMO_DE_ETAPAS },
    ),
  },
  { additionalProperties: false },
);
export type PedidoDeFunil = Static<typeof PedidoDeFunil>;

export function conferirPedidoDeFunil(valor: unknown) {
  return conferir(PedidoDeFunil, valor, [
    (p): Problema[] => {
      const n = (t: TipoDeEtapa) => p.etapas.filter((e) => e.tipo === t).length;
      if (n("aberta") < 1)
        return [{ caminho: "/etapas", mensagem: "o funil precisa de pelo menos uma etapa aberta" }];
      if (n("ganho") !== 1 || n("perdido") !== 1)
        return [{ caminho: "/etapas", mensagem: "o funil tem uma etapa de ganho e uma de perdido" }];
      const nomes = p.etapas.map((e) => e.nome.trim().toLowerCase());
      if (new Set(nomes).size !== nomes.length)
        return [{ caminho: "/etapas", mensagem: "duas etapas com o mesmo nome" }];
      return [];
    },
  ]);
}

export const MotivoDePerda = Type.Object(
  { id: Id, nome: Texto(80, "Motivo."), arquivado: Type.Boolean() },
  { additionalProperties: false },
);
export type MotivoDePerda = Static<typeof MotivoDePerda>;

/** Um item do catálogo no negócio, com a quantidade e o preço do momento (desconto opcional, em %). */
export const ItemNoNegocio = Type.Object(
  {
    itemId: Id,
    nome: Type.String(),
    quantidade: Type.Number({ exclusiveMinimum: 0, maximum: 100_000, multipleOf: 0.01 }),
    precoCentavos: PrecoEmCentavos,
    descontoPorcento: Type.Number({ minimum: 0, maximum: 100, multipleOf: 0.01 }),
  },
  { additionalProperties: false },
);
export type ItemNoNegocio = Static<typeof ItemNoNegocio>;

const PedidoDeItemNoNegocio = Type.Object(
  {
    itemId: Id,
    quantidade: Type.Number({ exclusiveMinimum: 0, maximum: 100_000, multipleOf: 0.01 }),
    descontoPorcento: Type.Optional(Type.Number({ minimum: 0, maximum: 100, multipleOf: 0.01 })),
  },
  { additionalProperties: false },
);
const ItensDoPedido = Type.Array(PedidoDeItemNoNegocio, { maxItems: MAXIMO_DE_ITENS_NO_NEGOCIO });

export const Negocio = Type.Object(
  {
    id: Id,
    titulo: Texto(200, "O que se está vendendo, ex.: Site novo da Acme."),
    contato: Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false }),
    organizacao: OuNulo(Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false })),
    funilId: Id,
    etapaId: Id,
    situacao: SituacaoDeNegocio,
    valorCentavos: OuNulo(PrecoEmCentavos),
    moeda: Moeda,
    itens: Type.Array(ItemNoNegocio, { maxItems: MAXIMO_DE_ITENS_NO_NEGOCIO }),
    responsavel: OuNulo(Responsavel),
    origem: OrigemDeNegocio,
    canalId: OuNulo(Id),
    previsaoDeFechamento: OuNulo(Dia),
    motivoDaPerda: OuNulo(Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false })),
    observacaoDaPerda: OuNulo(Type.String({ maxLength: 1000 })),
    /** A nota do lead (M9-06): de 0 a 100, com o motivo e quando foi dada. */
    nota: OuNulo(
      Type.Object(
        { valor: Type.Integer({ minimum: 0, maximum: 100 }), motivo: Type.String(), em: DataHora },
        { additionalProperties: false },
      ),
    ),
    criadoEm: DataHora,
    atualizadoEm: DataHora,
    fechadoEm: OuNulo(DataHora),
  },
  { additionalProperties: false, description: "Uma oportunidade de venda ligada a um contato." },
);
export type Negocio = Static<typeof Negocio>;

/** Cadastrar um negócio. Sem funil e etapa: o funil padrão, na primeira etapa aberta. Sem moeda: BRL. */
export const PedidoDeNegocio = Type.Object(
  {
    titulo: Texto(200, "O que se está vendendo."),
    contatoId: Id,
    funilId: Type.Optional(Id),
    etapaId: Type.Optional(Id),
    valorCentavos: Type.Optional(OuNulo(PrecoEmCentavos)),
    moeda: Type.Optional(Moeda),
    itens: Type.Optional(ItensDoPedido),
    responsavel: Type.Optional(OuNulo(Responsavel)),
    previsaoDeFechamento: Type.Optional(OuNulo(Dia)),
  },
  { additionalProperties: false },
);
export type PedidoDeNegocio = Static<typeof PedidoDeNegocio>;

export function conferirPedidoDeNegocio(valor: unknown) {
  return conferir(PedidoDeNegocio, valor, [semTituloVazio, semItemRepetido]);
}

/** Mudar o negócio (fora a etapa): só o que vier muda; os itens vêm com a lista completa. */
export const PedidoDeMudarNegocio = Type.Partial(
  Type.Object(
    {
      titulo: Texto(200, "O que se está vendendo."),
      valorCentavos: OuNulo(PrecoEmCentavos),
      moeda: Moeda,
      itens: ItensDoPedido,
      responsavel: OuNulo(Responsavel),
      previsaoDeFechamento: OuNulo(Dia),
    },
    { additionalProperties: false },
  ),
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarNegocio = Static<typeof PedidoDeMudarNegocio>;

export function conferirPedidoDeMudarNegocio(valor: unknown) {
  return conferir(PedidoDeMudarNegocio, valor, [semTituloVazio, semItemRepetido]);
}

/** Mover para outra etapa do mesmo funil. Para a etapa de perdido, o motivo é obrigatório. */
export const PedidoDeMoverNegocio = Type.Object(
  {
    etapaId: Id,
    motivoDaPerdaId: Type.Optional(Id),
    observacao: Type.Optional(Type.String({ maxLength: 1000 })),
  },
  { additionalProperties: false },
);
export type PedidoDeMoverNegocio = Static<typeof PedidoDeMoverNegocio>;

function semTituloVazio(p: { titulo?: string }): Problema[] {
  return p.titulo !== undefined && p.titulo.trim() === ""
    ? [{ caminho: "/titulo", mensagem: "escreva o título" }]
    : [];
}

function semItemRepetido(p: { itens?: { itemId: string }[] }): Problema[] {
  const ids = (p.itens ?? []).map((i) => i.itemId);
  return new Set(ids).size === ids.length
    ? []
    : [{ caminho: "/itens", mensagem: "o mesmo item entrou duas vezes" }];
}

/** Filtro da lista e do Kanban. Sem situação, só os abertos. */
export const FiltroDeNegocios = Type.Object(
  {
    funilId: Type.Optional(Id),
    etapaId: Type.Optional(Id),
    situacao: Type.Optional(SituacaoDeNegocio),
    responsavelPessoaId: Type.Optional(Id),
    responsavelAgenteId: Type.Optional(Id),
    origem: Type.Optional(OrigemDeNegocio),
    contatoId: Type.Optional(Id),
    texto: Type.Optional(
      Type.String({ maxLength: 200, description: "Parte do título ou do nome do contato." }),
    ),
    previsaoAte: Type.Optional(Dia),
  },
  { additionalProperties: false },
);
export type FiltroDeNegocios = Static<typeof FiltroDeNegocios>;

export const ResumoDoNegocio = Type.Object(
  {
    id: Id,
    titulo: Type.String(),
    contato: Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false }),
    funilId: Id,
    etapaId: Id,
    situacao: SituacaoDeNegocio,
    valorCentavos: OuNulo(PrecoEmCentavos),
    moeda: Moeda,
    responsavel: OuNulo(Responsavel),
    previsaoDeFechamento: OuNulo(Dia),
    /** A nota do lead (M9-06), para ordenar e mostrar os quentes. */
    nota: OuNulo(Type.Integer({ minimum: 0, maximum: 100 })),
    atualizadoEm: DataHora,
  },
  { additionalProperties: false },
);
export type ResumoDoNegocio = Static<typeof ResumoDoNegocio>;

/**
 * A opção de cada canal (Configurações > Canais, decisão 2 da spec do M9): o primeiro contato de alguém novo naquele
 * canal já cria o negócio na primeira etapa aberta do funil escolhido. Desligada por padrão.
 */
export const NegocioNoCanal = Type.Object(
  {
    criarParaContatoNovo: Type.Boolean(),
    funilId: OuNulo(Id),
  },
  { additionalProperties: false },
);
export type NegocioNoCanal = Static<typeof NegocioNoCanal>;
