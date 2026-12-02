/**
 * Agentes especialistas do canal (M9-07, decisão 0075): além do agente geral (Atendimento ou SDR), o canal tem até
 * cinco especialistas, cada um com os assuntos que atende e as etapas do funil em que entra. O agente geral passa a
 * conversa ao especialista com um resumo; o especialista devolve ao geral ou passa para uma pessoa. No máximo três
 * passagens seguidas entre agentes: na quarta, a conversa vai para uma pessoa.
 *
 * O agente de negociação (modelo pronto "Negociação") tem limites: desconto máximo e valor mínimo por negócio. Acima
 * deles, o desconto vira pedido de aprovação a uma pessoa, e o agente responde ao cliente que vai confirmar com a equipe.
 */
import { type Static, Type } from "typebox";
import { PrecoEmCentavos } from "../catalogo/catalogo.ts";
import { conferir, Id, OuNulo, type Problema, Texto } from "../comum.ts";

export const MAXIMO_DE_ESPECIALISTAS = 5;
export const MAXIMO_DE_ASSUNTOS_DO_ESPECIALISTA = 20;
export const MAXIMO_DE_ETAPAS_DO_ESPECIALISTA = 15;
/** Passagens seguidas entre agentes (sem uma resposta ao cliente no meio). Na seguinte, vai para uma pessoa. */
export const MAXIMO_DE_PASSAGENS_ENTRE_AGENTES = 3;

const Porcento = Type.Number({ minimum: 0, maximum: 100, multipleOf: 0.01 });

/** Um especialista no canal: o agente (de atendimento), os assuntos, as etapas do funil e os limites de negociação. */
export const EspecialistaDoCanal = Type.Object(
  {
    agenteId: Id,
    assuntos: Type.Array(Texto(60, "Assunto, ex.: desconto, prazo de pagamento."), {
      maxItems: MAXIMO_DE_ASSUNTOS_DO_ESPECIALISTA,
      uniqueItems: true,
    }),
    etapas: Type.Array(Id, { maxItems: MAXIMO_DE_ETAPAS_DO_ESPECIALISTA, uniqueItems: true }),
    descontoMaximoPorcento: OuNulo(Porcento),
    valorMinimoCentavos: OuNulo(PrecoEmCentavos),
  },
  {
    additionalProperties: false,
    description: "Sem desconto máximo, todo desconto pede aprovação; sem valor mínimo, não há piso.",
  },
);
export type EspecialistaDoCanal = Static<typeof EspecialistaDoCanal>;

/** Os especialistas do canal (troca a lista toda; só o administrador). */
export const PedidoDeEspecialistas = Type.Object(
  { especialistas: Type.Array(EspecialistaDoCanal, { maxItems: MAXIMO_DE_ESPECIALISTAS }) },
  { additionalProperties: false },
);
export type PedidoDeEspecialistas = Static<typeof PedidoDeEspecialistas>;

export function conferirPedidoDeEspecialistas(valor: unknown) {
  return conferir(PedidoDeEspecialistas, valor, [
    (p): Problema[] =>
      new Set(p.especialistas.map((e) => e.agenteId)).size === p.especialistas.length
        ? []
        : [{ caminho: "/especialistas", mensagem: "o mesmo agente aparece duas vezes" }],
  ]);
}

/** Criar um agente especialista para o canal: o modelo pronto "Negociação" ou um em branco, com o nome. */
export const MODELOS_DE_ESPECIALISTA = ["negociacao", "em_branco"] as const;
export const PedidoDeNovoEspecialista = Type.Object(
  {
    modelo: Type.Enum(MODELOS_DE_ESPECIALISTA),
    nome: Type.Optional(Texto(80, "Nome do agente (no em branco), ex.: Suporte técnico.")),
  },
  { additionalProperties: false },
);
export type PedidoDeNovoEspecialista = Static<typeof PedidoDeNovoEspecialista>;

export function conferirPedidoDeNovoEspecialista(valor: unknown) {
  return conferir(PedidoDeNovoEspecialista, valor, [
    (p): Problema[] =>
      p.modelo === "em_branco" && !p.nome?.trim()
        ? [{ caminho: "/nome", mensagem: "diga o nome do agente" }]
        : [],
  ]);
}

/** Quem atende a conversa agora (a caixa mostra): o agente geral do canal ou um especialista. */
export const AgenteAtual = Type.Object(
  { id: Id, nome: Type.String(), especialista: Type.Boolean() },
  { additionalProperties: false },
);
export type AgenteAtual = Static<typeof AgenteAtual>;

// Entradas das ferramentas novas do atendimento -------------------------------------------------------------------

const Resumo = Texto(
  2000,
  "Para quem vai atender: o que o cliente quer e o que já foi dito, em poucas frases.",
);

export const EntradaDePassarParaEspecialista = Type.Object(
  { agenteId: Id, resumo: Resumo },
  { additionalProperties: false },
);

export const EntradaDeDevolverAoAgenteGeral = Type.Object(
  { resumo: Resumo },
  { additionalProperties: false },
);

export const EntradaDeItensDoNegocioDoCliente = Type.Object(
  {
    itens: Type.Array(
      Type.Object(
        { itemId: Id, quantidade: Type.Number({ exclusiveMinimum: 0, maximum: 100000, multipleOf: 0.01 }) },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 50 },
    ),
  },
  { additionalProperties: false },
);

export const EntradaDeOferecerDesconto = Type.Object(
  {
    descontoPorcento: Type.Number({ exclusiveMinimum: 0, maximum: 100, multipleOf: 0.01 }),
    motivo: Texto(500, "Por que o desconto, em uma frase (ex.: fecha hoje se tiver 10%)."),
  },
  { additionalProperties: false },
);
export type EntradaDeOferecerDesconto = Static<typeof EntradaDeOferecerDesconto>;
