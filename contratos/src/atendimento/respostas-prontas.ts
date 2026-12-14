/**
 * Respostas prontas no chamado (M11-03): as mesmas da caixa única (M8-04), uma lista só da empresa, que ganham a
 * categoria do chamado (nula: valem para todas) e os campos entre chaves, trocados pelos dados do chamado na hora de
 * escrever. A pessoa confere e muda antes de mandar.
 */
import { type Static, Type } from "typebox";
import { Id, OuNulo } from "../comum.ts";
import { PedidoDeRespostaPronta, RespostaPronta } from "../conversas/conversas.ts";

/** Os campos que a resposta pronta aceita, entre chaves: {primeiro_nome}, {numero} etc. */
export const CAMPOS_DA_RESPOSTA_PRONTA = [
  "nome",
  "primeiro_nome",
  "numero",
  "titulo",
  "empresa",
  "responsavel",
] as const;
export type CampoDaRespostaPronta = (typeof CAMPOS_DA_RESPOSTA_PRONTA)[number];
export const NOMES_DOS_CAMPOS_DA_RESPOSTA_PRONTA: Record<CampoDaRespostaPronta, string> = {
  nome: "Nome do contato",
  primeiro_nome: "Primeiro nome do contato",
  numero: "Número do chamado",
  titulo: "Título do chamado",
  empresa: "Nome da empresa",
  responsavel: "Quem responde",
};

const Referencia = Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false });

export const RespostaProntaDoChamado = Type.Object(
  {
    ...RespostaPronta.properties,
    /** Nula: aparece em todos os chamados (e na caixa). */
    categoria: OuNulo(Referencia),
  },
  { additionalProperties: false },
);
export type RespostaProntaDoChamado = Static<typeof RespostaProntaDoChamado>;

export const PedidoDeRespostaProntaDoChamado = Type.Object(
  { ...PedidoDeRespostaPronta.properties, categoriaId: Type.Optional(OuNulo(Id)) },
  { additionalProperties: false },
);
export type PedidoDeRespostaProntaDoChamado = Static<typeof PedidoDeRespostaProntaDoChamado>;

/** Troca os campos entre chaves pelos valores; campo desconhecido ou sem valor fica como está. */
export function preencherRespostaPronta(
  texto: string,
  valores: Partial<Record<CampoDaRespostaPronta, string>>,
): string {
  return texto.replace(/\{([a-z_]+)\}/g, (inteiro, campo: string) => {
    const v = valores[campo as CampoDaRespostaPronta];
    return v === undefined ? inteiro : v;
  });
}
