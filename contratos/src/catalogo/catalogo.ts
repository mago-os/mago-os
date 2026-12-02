/**
 * Catálogo de produtos e serviços (M9-03, decisão 0071): a base única de itens, preços e pacotes da empresa, usada
 * pelo SDR, pelas propostas (M9-08), pelo financeiro (M10) e pelos funis. Fica no núcleo, como os contatos.
 *
 * Regras:
 * 1. Preço em centavos (inteiro), com a moeda. Mudar o preço não muda proposta já enviada: ela guarda o preço do
 *    momento.
 * 2. Item e pacote nunca são apagados de vez: são arquivados (somem das escolhas, continuam nas propostas antigas).
 * 3. O pacote junta itens ativos da mesma moeda, com um preço próprio; a tela mostra também a soma dos itens.
 * 4. O código (SKU) é opcional e único na empresa, entre itens e pacotes.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Id, OuNulo, type Problema, Texto } from "../comum.ts";

export const TIPOS_DE_ITEM = ["produto", "servico"] as const;
export const TipoDeItem = Type.Enum(TIPOS_DE_ITEM, { description: "produto ou servico." });
export type TipoDeItem = Static<typeof TipoDeItem>;

export const UNIDADES_DO_CATALOGO = ["unidade", "hora", "dia", "mes", "ano", "projeto"] as const;
export const UnidadeDoCatalogo = Type.Enum(UNIDADES_DO_CATALOGO, {
  description: "Como o item é contado: unidade, hora, dia, mês, ano ou projeto.",
});
export type UnidadeDoCatalogo = Static<typeof UnidadeDoCatalogo>;

export const NOMES_DAS_UNIDADES: Record<UnidadeDoCatalogo, string> = {
  unidade: "unidade",
  hora: "hora",
  dia: "dia",
  mes: "mês",
  ano: "ano",
  projeto: "projeto",
};

/** avulso: cobrado uma vez; mensal e anual: cobrados todo mês ou todo ano (o financeiro do M10 usa). */
export const RECORRENCIAS_DO_CATALOGO = ["avulso", "mensal", "anual"] as const;
export const RecorrenciaDoCatalogo = Type.Enum(RECORRENCIAS_DO_CATALOGO);
export type RecorrenciaDoCatalogo = Static<typeof RecorrenciaDoCatalogo>;

export const MOEDAS = ["BRL", "USD", "EUR"] as const;
export const Moeda = Type.Enum(MOEDAS, { description: "Moeda do preço: BRL, USD ou EUR." });
export type Moeda = Static<typeof Moeda>;

export const SITUACOES_DO_CATALOGO = ["ativo", "arquivado"] as const;
export const SituacaoDoCatalogo = Type.Enum(SITUACOES_DO_CATALOGO, {
  description: "ativo: aparece nas escolhas; arquivado: escondido, mas continua nas propostas antigas.",
});
export type SituacaoDoCatalogo = Static<typeof SituacaoDoCatalogo>;

/** Preço em centavos: de 0 a 100 bilhões de centavos (R$ 1 bilhão). */
export const PrecoEmCentavos = Type.Integer({ minimum: 0, maximum: 100_000_000_000 });

export const MAXIMO_DE_ETIQUETAS_NO_ITEM = 20;
export const MAXIMO_DE_ITENS_NO_PACOTE = 50;

const Codigo = Type.String({
  minLength: 1,
  maxLength: 60,
  pattern: "^[A-Za-z0-9][A-Za-z0-9._/-]*$",
  description: "Código do item (SKU), único na empresa; letras, números, ponto, traço, barra e sublinhado.",
});
const Descricao = Type.String({
  maxLength: 5000,
  description: "Descrição do item, para a equipe e os agentes.",
});
/** As mesmas etiquetas da empresa que marcam as tarefas e os contatos (os ids). */
const Etiquetas = Type.Array(Id, { maxItems: MAXIMO_DE_ETIQUETAS_NO_ITEM, uniqueItems: true });

export const ItemDoCatalogo = Type.Object(
  {
    id: Id,
    tipo: TipoDeItem,
    nome: Texto(200, "Nome do produto ou serviço."),
    descricao: OuNulo(Descricao),
    codigo: OuNulo(Codigo),
    unidade: UnidadeDoCatalogo,
    precoCentavos: PrecoEmCentavos,
    moeda: Moeda,
    recorrencia: RecorrenciaDoCatalogo,
    situacao: SituacaoDoCatalogo,
    etiquetas: Etiquetas,
    criadoEm: DataHora,
    atualizadoEm: DataHora,
  },
  { additionalProperties: false, description: "Um produto ou serviço do catálogo da empresa." },
);
export type ItemDoCatalogo = Static<typeof ItemDoCatalogo>;

/** O que se informa para cadastrar um item. Sem unidade, moeda e recorrência, valem unidade, BRL e avulso. */
export const PedidoDeItemDoCatalogo = Type.Object(
  {
    tipo: TipoDeItem,
    nome: Texto(200, "Nome do produto ou serviço."),
    descricao: Type.Optional(OuNulo(Descricao)),
    codigo: Type.Optional(OuNulo(Codigo)),
    unidade: Type.Optional(UnidadeDoCatalogo),
    precoCentavos: PrecoEmCentavos,
    moeda: Type.Optional(Moeda),
    recorrencia: Type.Optional(RecorrenciaDoCatalogo),
    etiquetas: Type.Optional(Etiquetas),
  },
  { additionalProperties: false },
);
export type PedidoDeItemDoCatalogo = Static<typeof PedidoDeItemDoCatalogo>;

export function conferirPedidoDeItemDoCatalogo(valor: unknown) {
  return conferir(PedidoDeItemDoCatalogo, valor, [semNomeVazio]);
}

/** Mudar um item: só o que vier muda (etiquetas vêm com a lista completa). Arquivar e desarquivar pela situação. */
export const PedidoDeMudarItemDoCatalogo = Type.Partial(
  Type.Object(
    {
      tipo: TipoDeItem,
      nome: Texto(200, "Nome do produto ou serviço."),
      descricao: OuNulo(Descricao),
      codigo: OuNulo(Codigo),
      unidade: UnidadeDoCatalogo,
      precoCentavos: PrecoEmCentavos,
      moeda: Moeda,
      recorrencia: RecorrenciaDoCatalogo,
      situacao: SituacaoDoCatalogo,
      etiquetas: Etiquetas,
    },
    { additionalProperties: false },
  ),
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarItemDoCatalogo = Static<typeof PedidoDeMudarItemDoCatalogo>;

export function conferirPedidoDeMudarItemDoCatalogo(valor: unknown) {
  return conferir(PedidoDeMudarItemDoCatalogo, valor, [semNomeVazio]);
}

function semNomeVazio(p: { nome?: string }): Problema[] {
  return p.nome !== undefined && p.nome.trim() === ""
    ? [{ caminho: "/nome", mensagem: "escreva o nome" }]
    : [];
}

/** Um item dentro do pacote, com a quantidade (até 2 casas decimais, como 1,5 hora). */
export const ItemNoPacote = Type.Object(
  {
    itemId: Id,
    quantidade: Type.Number({ exclusiveMinimum: 0, maximum: 100_000, multipleOf: 0.01 }),
  },
  { additionalProperties: false },
);
export type ItemNoPacote = Static<typeof ItemNoPacote>;

const ItensDoPacote = Type.Array(ItemNoPacote, { minItems: 1, maxItems: MAXIMO_DE_ITENS_NO_PACOTE });

export const PacoteDoCatalogo = Type.Object(
  {
    id: Id,
    nome: Texto(200, "Nome do pacote."),
    descricao: OuNulo(Descricao),
    codigo: OuNulo(Codigo),
    precoCentavos: PrecoEmCentavos,
    moeda: Moeda,
    recorrencia: RecorrenciaDoCatalogo,
    situacao: SituacaoDoCatalogo,
    itens: Type.Array(
      Type.Object(
        { itemId: Id, nome: Type.String(), quantidade: Type.Number(), precoCentavos: PrecoEmCentavos },
        { additionalProperties: false },
      ),
      { maxItems: MAXIMO_DE_ITENS_NO_PACOTE },
    ),
    /** A soma dos itens pelo preço de cada um, para comparar com o preço do pacote. */
    somaDosItensCentavos: Type.Integer({ minimum: 0 }),
    criadoEm: DataHora,
    atualizadoEm: DataHora,
  },
  { additionalProperties: false, description: "Itens do catálogo vendidos juntos, com um preço próprio." },
);
export type PacoteDoCatalogo = Static<typeof PacoteDoCatalogo>;

export const PedidoDePacote = Type.Object(
  {
    nome: Texto(200, "Nome do pacote."),
    descricao: Type.Optional(OuNulo(Descricao)),
    codigo: Type.Optional(OuNulo(Codigo)),
    precoCentavos: PrecoEmCentavos,
    moeda: Type.Optional(Moeda),
    recorrencia: Type.Optional(RecorrenciaDoCatalogo),
    itens: ItensDoPacote,
  },
  { additionalProperties: false },
);
export type PedidoDePacote = Static<typeof PedidoDePacote>;

export function conferirPedidoDePacote(valor: unknown) {
  return conferir(PedidoDePacote, valor, [semNomeVazio, semItemRepetido]);
}

export const PedidoDeMudarPacote = Type.Partial(
  Type.Object(
    {
      nome: Texto(200, "Nome do pacote."),
      descricao: OuNulo(Descricao),
      codigo: OuNulo(Codigo),
      precoCentavos: PrecoEmCentavos,
      moeda: Moeda,
      recorrencia: RecorrenciaDoCatalogo,
      situacao: SituacaoDoCatalogo,
      itens: ItensDoPacote,
    },
    { additionalProperties: false },
  ),
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarPacote = Static<typeof PedidoDeMudarPacote>;

export function conferirPedidoDeMudarPacote(valor: unknown) {
  return conferir(PedidoDeMudarPacote, valor, [semNomeVazio, semItemRepetido]);
}

function semItemRepetido(p: { itens?: ItemNoPacote[] }): Problema[] {
  const ids = (p.itens ?? []).map((i) => i.itemId);
  return new Set(ids).size === ids.length
    ? []
    : [{ caminho: "/itens", mensagem: "o mesmo item entrou duas vezes" }];
}

/** Filtro da lista do catálogo (tela, API e agentes). Sem situação, só os ativos. */
export const FiltroDoCatalogo = Type.Object(
  {
    texto: Type.Optional(
      Type.String({ maxLength: 200, description: "Parte do nome, do código ou da descrição." }),
    ),
    tipo: Type.Optional(Type.Union([TipoDeItem, Type.Literal("pacote")])),
    situacao: Type.Optional(SituacaoDoCatalogo),
    etiqueta: Type.Optional(Id),
  },
  { additionalProperties: false },
);
export type FiltroDoCatalogo = Static<typeof FiltroDoCatalogo>;

/** Uma linha da lista: item ou pacote, com o preço formatável. */
export const ResumoDoCatalogo = Type.Object(
  {
    id: Id,
    tipo: Type.Union([TipoDeItem, Type.Literal("pacote")]),
    nome: Type.String(),
    codigo: OuNulo(Type.String()),
    unidade: OuNulo(UnidadeDoCatalogo),
    precoCentavos: PrecoEmCentavos,
    moeda: Moeda,
    recorrencia: RecorrenciaDoCatalogo,
    situacao: SituacaoDoCatalogo,
  },
  { additionalProperties: false },
);
export type ResumoDoCatalogo = Static<typeof ResumoDoCatalogo>;

/** O preço para mostrar, no formato brasileiro (ex.: "R$ 1.500,00 por mês"). */
export function precoParaMostrar(
  centavos: number,
  moeda: Moeda,
  recorrencia: RecorrenciaDoCatalogo,
  unidade: UnidadeDoCatalogo | null = null,
): string {
  const valor = new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda }).format(centavos / 100);
  const por =
    unidade && unidade !== "unidade" && unidade !== "projeto" ? ` por ${NOMES_DAS_UNIDADES[unidade]}` : "";
  const quando = recorrencia === "mensal" ? " por mês" : recorrencia === "anual" ? " por ano" : "";
  return `${valor}${por}${quando}`.replace(/ /g, " ");
}
