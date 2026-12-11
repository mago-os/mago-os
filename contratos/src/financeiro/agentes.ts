/**
 * O agente aprova reembolsos e dá baixa (M10-12, decisão 0095, mudança de escopo aprovada pelo Sandro em 11/12/2026):
 * opcional e bloqueado por padrão nas regras do agente; cada empresa muda para "pede aprovação" ou "executa". Dar baixa
 * é registrar o pagamento; enviar dinheiro de verdade (Pix ou banco) fica fora. Só os agentes internos.
 *
 * Travas, em qualquer modo:
 * 1. O agente nunca passa da permissão de quem o comanda (quem pediu e o responsável por ele): decidir reembolso pede
 *    "aprovar" no financeiro; dar baixa pede "editar" no lançamento e a verificação em duas etapas, como na tela.
 * 2. Ninguém decide o próprio reembolso nem dá baixa no pagamento dele, nem por meio de um agente: quem pede ao agente
 *    nunca é o dono; se o responsável pelo agente for o dono, vai para outra pessoa; e o dono nunca aprova o pedido.
 * 3. O teto de valor da empresa, em reais: acima dele (ou sem teto, ou em outra moeda) vai sempre para uma pessoa,
 *    mesmo no modo "executa".
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Dia, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import type { DecisaoDoReembolso } from "./reembolsos.ts";

/** O teto vale em reais; valor em outra moeda sempre vai para uma pessoa. */
export const MOEDA_DO_TETO_DOS_AGENTES = "BRL";

const Centavos = Type.Integer({ minimum: 1, maximum: 1_000_000_000_000, description: "Valor em centavos." });

/** O teto da empresa, como a tela mostra. Nulo: nada passa sozinho, tudo vai para uma pessoa. */
export const TetoDosAgentes = Type.Object(
  {
    tetoCentavos: OuNulo(Centavos),
    moeda: Type.Literal(MOEDA_DO_TETO_DOS_AGENTES),
    /** O nome do administrador que mudou por último. */
    mudadaPorNome: OuNulo(Type.String()),
    mudadaEm: OuNulo(DataHora),
  },
  { additionalProperties: false },
);
export type TetoDosAgentes = Static<typeof TetoDosAgentes>;

/** Mudar o teto (só o administrador). Nulo tira o teto: tudo volta a ir para uma pessoa. */
export const PedidoDeTetoDosAgentes = Type.Object(
  { tetoCentavos: OuNulo(Centavos) },
  { additionalProperties: false },
);
export type PedidoDeTetoDosAgentes = Static<typeof PedidoDeTetoDosAgentes>;

/** O que o agente manda em decidir_reembolso. Recusar pede o motivo. */
export const EntradaDeDecidirReembolso = Type.Object(
  {
    reembolsoId: Id,
    decisao: Type.Enum(["aprovar", "recusar"] as const),
    motivo: Type.Optional(Texto(500, "Por que foi recusado (só para recusar).")),
    pagarAte: Type.Optional(Dia),
    contaId: Type.Optional(Id),
    categoriaId: Type.Optional(Id),
  },
  { additionalProperties: false },
);
export type EntradaDeDecidirReembolso = Static<typeof EntradaDeDecidirReembolso>;

const motivoSoParaRecusar = (e: EntradaDeDecidirReembolso): Problema[] => {
  if (e.decisao === "recusar" && !e.motivo)
    return [{ caminho: "/motivo", mensagem: "Para recusar, diga o motivo." }];
  if (e.decisao === "recusar" && (e.pagarAte || e.contaId || e.categoriaId))
    return [{ caminho: "/decisao", mensagem: "Data, conta e categoria são só para aprovar." }];
  if (e.decisao === "aprovar" && e.motivo)
    return [{ caminho: "/motivo", mensagem: "O motivo é só para recusar." }];
  return [];
};

export function conferirDecisaoDoAgente(valor: unknown) {
  return conferir(EntradaDeDecidirReembolso, valor, [motivoSoParaRecusar]);
}

/** A decisão do agente no formato da decisão da tela. */
export function decisaoDoAgente(e: EntradaDeDecidirReembolso): DecisaoDoReembolso {
  if (e.decisao === "recusar") return { decisao: "recusar", motivo: e.motivo ?? "" };
  return {
    decisao: "aprovar",
    ...(e.pagarAte ? { pagarAte: e.pagarAte } : {}),
    ...(e.contaId ? { contaId: e.contaId } : {}),
    ...(e.categoriaId ? { categoriaId: e.categoriaId } : {}),
  };
}

/** O que o agente manda em dar_baixa: o lançamento e o pagamento, como na tela. */
export const EntradaDeDarBaixa = Type.Object(
  {
    lancamentoId: Id,
    pagoEm: Dia,
    contaId: Type.Optional(Id),
    valorPagoCentavos: Type.Optional(Centavos),
    jurosCentavos: Type.Optional(Type.Integer({ minimum: 0, maximum: 1_000_000_000_000 })),
    multaCentavos: Type.Optional(Type.Integer({ minimum: 0, maximum: 1_000_000_000_000 })),
    descontoCentavos: Type.Optional(Type.Integer({ minimum: 0, maximum: 1_000_000_000_000 })),
  },
  { additionalProperties: false },
);
export type EntradaDeDarBaixa = Static<typeof EntradaDeDarBaixa>;
