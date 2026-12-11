/**
 * Propostas com aceite simples (M9-08, decisão 0076): a proposta nasce do negócio (itens do catálogo com o preço do
 * momento, condições e validade), vai ao contato por um link longo e com validade (pela conversa ou copiando), e o
 * contato aceita confirmando o nome e um código que chega pela conversa. O sistema guarda as provas (nome, telefone ou
 * visitante confirmado, data e hora, IP, aparelho e a impressão digital SHA-256 do PDF) num comprovante.
 *
 * Versões: mudar uma proposta enviada cria a versão seguinte (o mesmo número); a anterior fica guardada, substituída.
 * As provas ficam num formato que a assinatura avançada do M14 (decisão 5 da spec) vai reaproveitar.
 */
import { type Static, Type } from "typebox";
import { Moeda, PrecoEmCentavos } from "../catalogo/catalogo.ts";
import { conferir, DataHora, Dia, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { dinheiroParaMostrar } from "../financeiro/financeiro.ts";
import { dividirEmParcelas } from "../financeiro/lancamentos.ts";
import { FormaDePagamento } from "../financeiro/pagamentos.ts";

/**
 * As condições de pagamento (M10-06, decisão 0089): em quantas parcelas mensais (1: à vista), a forma e quantos dias
 * depois do aceite vence a primeira. O aceite cria a conta a receber nessas condições.
 */
export const CondicoesDePagamento = Type.Object(
  {
    parcelas: Type.Integer({ minimum: 1, maximum: 12 }),
    forma: FormaDePagamento,
    diasParaPagar: Type.Integer({ minimum: 0, maximum: 90 }),
  },
  { additionalProperties: false },
);
export type CondicoesDePagamento = Static<typeof CondicoesDePagamento>;

const FORMA_NO_TEXTO: Record<FormaDePagamento, string> = {
  boleto: "por boleto",
  pix: "por Pix",
  cartao: "no cartão de crédito",
  o_cliente_escolhe: "por boleto, Pix ou cartão",
};

/** As condições de pagamento em uma frase (no PDF, na página pública e na tela). */
export function textoDoPagamento(p: CondicoesDePagamento, valorCentavos: number, moeda: Moeda): string {
  const quando =
    p.diasParaPagar === 0
      ? "no dia do aceite"
      : `${p.diasParaPagar} ${p.diasParaPagar === 1 ? "dia" : "dias"} depois do aceite`;
  if (p.parcelas === 1) return `À vista, ${FORMA_NO_TEXTO[p.forma]}, com vencimento ${quando}.`;
  const [primeira = 0, outra = 0] = dividirEmParcelas(valorCentavos, p.parcelas);
  const valores =
    primeira === outra
      ? `de ${dinheiroParaMostrar(outra, moeda)}`
      : `(a primeira de ${dinheiroParaMostrar(primeira, moeda)} e as outras de ${dinheiroParaMostrar(outra, moeda)})`;
  return `Em ${p.parcelas} parcelas mensais ${valores}, ${FORMA_NO_TEXTO[p.forma]}, a primeira com vencimento ${quando}.`;
}

export const SITUACOES_DE_PROPOSTA = [
  "rascunho",
  "enviada",
  "vista",
  "aceita",
  "recusada",
  "vencida",
  "substituida",
] as const;
export const SituacaoDaProposta = Type.Enum(SITUACOES_DE_PROPOSTA, {
  description:
    "rascunho (só a empresa vê), enviada, vista (o contato abriu o link), aceita, recusada, vencida (passou da validade) ou substituida (há uma versão mais nova).",
});
export type SituacaoDaProposta = Static<typeof SituacaoDaProposta>;

/** Validade padrão da proposta e do link, em dias. */
export const DIAS_DE_VALIDADE_DA_PROPOSTA = 15;
/** O código do aceite: 6 dígitos, vale 10 minutos; 5 tentativas erradas travam o aceite por 30 minutos. */
export const MINUTOS_DO_CODIGO = 10;
export const TENTATIVAS_DO_CODIGO = 5;
/** No máximo 3 códigos a cada 15 minutos por proposta. */
export const CODIGOS_A_CADA_15_MINUTOS = 3;

const Quantidade = Type.Number({ exclusiveMinimum: 0, maximum: 100_000, multipleOf: 0.01 });
const Porcento = Type.Number({ minimum: 0, maximum: 100, multipleOf: 0.01 });
const Condicoes = Type.String({
  maxLength: 5000,
  description: "Prazo de entrega, forma de pagamento, garantia (texto livre da empresa).",
});

/** Um item da proposta: o nome e o preço guardados como estavam quando a proposta foi feita. */
export const ItemDaProposta = Type.Object(
  {
    itemId: Id,
    nome: Type.String(),
    descricao: OuNulo(Type.String({ maxLength: 2000 })),
    quantidade: Quantidade,
    precoCentavos: PrecoEmCentavos,
    descontoPorcento: Porcento,
  },
  { additionalProperties: false },
);
export type ItemDaProposta = Static<typeof ItemDaProposta>;

/** O aceite registrado: as provas e o comprovante. */
export const AceiteDaProposta = Type.Object(
  {
    nome: Type.String(),
    meio: Type.Enum(["whatsapp", "chat_do_site"] as const),
    /** O telefone (WhatsApp) ou o visitante do chat do site, como confirmado. */
    destino: Type.String(),
    em: DataHora,
    ip: OuNulo(Type.String()),
    aparelho: OuNulo(Type.String()),
    pdfSha256: Type.String({ pattern: "^[0-9a-f]{64}$" }),
  },
  { additionalProperties: false },
);
export type AceiteDaProposta = Static<typeof AceiteDaProposta>;

export const Proposta = Type.Object(
  {
    id: Id,
    negocioId: Id,
    contato: Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false }),
    /** O número da proposta na empresa (o mesmo em todas as versões). */
    numero: Type.Integer({ minimum: 1 }),
    versao: Type.Integer({ minimum: 1 }),
    titulo: Texto(200, "Título da proposta."),
    situacao: SituacaoDaProposta,
    itens: Type.Array(ItemDaProposta, { maxItems: 50 }),
    valorCentavos: PrecoEmCentavos,
    moeda: Moeda,
    condicoes: Condicoes,
    pagamento: CondicoesDePagamento,
    validaAte: Dia,
    /** O endereço público (só depois de enviada e enquanto vale). */
    link: OuNulo(Type.String()),
    enviadaEm: OuNulo(DataHora),
    vistaEm: OuNulo(DataHora),
    recusadaEm: OuNulo(DataHora),
    motivoDaRecusa: OuNulo(Type.String({ maxLength: 1000 })),
    aceite: OuNulo(AceiteDaProposta),
    /** O projeto criado pelo aceite, se o funil tem um espaço para projetos. */
    projetoId: OuNulo(Id),
    /** A conta a receber (a primeira parcela) criada pelo aceite (M10-06). */
    lancamentoId: OuNulo(Id),
    pdfSha256: OuNulo(Type.String({ pattern: "^[0-9a-f]{64}$" })),
    criadaEm: DataHora,
  },
  { additionalProperties: false, description: "Uma versão de uma proposta comercial." },
);
export type Proposta = Static<typeof Proposta>;

/** Criar o rascunho: sem itens, vêm os do negócio (com o preço de agora no catálogo). */
export const PedidoDeProposta = Type.Object(
  {
    negocioId: Id,
    titulo: Type.Optional(Texto(200, "Título (sem título: o do negócio).")),
    itens: Type.Optional(
      Type.Array(
        Type.Object(
          { itemId: Id, quantidade: Quantidade, descontoPorcento: Type.Optional(Porcento) },
          { additionalProperties: false },
        ),
        { minItems: 1, maxItems: 50 },
      ),
    ),
    condicoes: Type.Optional(Condicoes),
    pagamento: Type.Optional(CondicoesDePagamento),
    validaAte: Type.Optional(Dia),
  },
  { additionalProperties: false },
);
export type PedidoDeProposta = Static<typeof PedidoDeProposta>;

/** Mudar a proposta: no rascunho, muda nele; enviada ou vista, cria a versão seguinte (a anterior fica substituída). */
export const PedidoDeMudarProposta = Type.Partial(
  Type.Object(
    {
      titulo: Texto(200, "Título."),
      itens: Type.Array(
        Type.Object(
          { itemId: Id, quantidade: Quantidade, descontoPorcento: Type.Optional(Porcento) },
          { additionalProperties: false },
        ),
        { minItems: 1, maxItems: 50 },
      ),
      condicoes: Condicoes,
      pagamento: CondicoesDePagamento,
      validaAte: Dia,
    },
    { additionalProperties: false },
  ),
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarProposta = Static<typeof PedidoDeMudarProposta>;

/** Enviar: pela conversa do contato (WhatsApp ou chat do site) ou só gerar o link para copiar. */
export const PedidoDeEnviarProposta = Type.Object(
  {
    meio: Type.Enum(["conversa", "link"] as const),
    conversaId: Type.Optional(Id),
    mensagem: Type.Optional(Texto(1000, "O texto que acompanha o link na conversa.")),
  },
  { additionalProperties: false },
);
export type PedidoDeEnviarProposta = Static<typeof PedidoDeEnviarProposta>;

export function conferirPedidoDeEnviarProposta(valor: unknown) {
  return conferir(PedidoDeEnviarProposta, valor, [
    (p): Problema[] =>
      p.meio === "conversa" && !p.conversaId
        ? [{ caminho: "/conversaId", mensagem: "escolha a conversa por onde mandar" }]
        : [],
  ]);
}

// A página pública da proposta (sem login, pelo link) --------------------------------------------------------------

/** O que o contato vê pelo link: a empresa (nome e logo), a proposta e o que ele pode fazer. */
export const PropostaPublica = Type.Object(
  {
    empresa: Type.Object({ nome: Type.String(), temLogo: Type.Boolean() }, { additionalProperties: false }),
    numero: Type.Integer({ minimum: 1 }),
    versao: Type.Integer({ minimum: 1 }),
    titulo: Type.String(),
    contatoNome: Type.String(),
    itens: Type.Array(ItemDaProposta, { maxItems: 50 }),
    valorCentavos: PrecoEmCentavos,
    moeda: Moeda,
    condicoes: Type.String(),
    pagamento: CondicoesDePagamento,
    validaAte: Dia,
    situacao: SituacaoDaProposta,
    /** Por onde o código chega (o telefone ou o chat mascarado), ou nulo se não dá para aceitar por aqui. */
    codigoPor: OuNulo(Type.String()),
    aceitaEm: OuNulo(DataHora),
  },
  { additionalProperties: false },
);
export type PropostaPublica = Static<typeof PropostaPublica>;

export const PedidoDeCodigoDoAceite = Type.Object(
  { nome: Texto(200, "O nome de quem aceita.") },
  { additionalProperties: false },
);
export type PedidoDeCodigoDoAceite = Static<typeof PedidoDeCodigoDoAceite>;

export const PedidoDeAceite = Type.Object(
  {
    nome: Texto(200, "O nome de quem aceita."),
    codigo: Type.String({
      pattern: "^[0-9]{6}$",
      description: "O código de 6 dígitos que chegou pela conversa.",
    }),
  },
  { additionalProperties: false },
);
export type PedidoDeAceite = Static<typeof PedidoDeAceite>;

export const PedidoDeRecusa = Type.Object(
  { motivo: Type.Optional(Type.String({ maxLength: 1000 })) },
  { additionalProperties: false },
);
export type PedidoDeRecusa = Static<typeof PedidoDeRecusa>;

// Entradas das ferramentas dos agentes --------------------------------------------------------------------------------

export const EntradaDeCriarProposta = PedidoDeProposta;
export const EntradaDeVerProposta = Type.Object({ propostaId: Id }, { additionalProperties: false });
export const EntradaDeEnviarProposta = Type.Object(
  {
    propostaId: Id,
    conversaId: Id,
    mensagem: Type.Optional(Texto(1000, "O texto que acompanha o link.")),
  },
  { additionalProperties: false },
);
