/**
 * Etiquetas da empresa (M3-03, decisão 0137): uma lista só, usada em tarefas, contatos, catálogo, mídias e base de
 * conhecimento. Quem vê algum desses módulos vê a lista; quem edita algum cria; só o administrador renomeia, troca a
 * cor, junta e apaga.
 */
import { type Static, Type } from "typebox";
import { Cor, conferir, DataHora, Id, Texto } from "./comum.ts";

const NomeDaEtiqueta = Texto(40, "Nome da etiqueta (ex.: Cliente, Urgente do mês).");

export const Etiqueta = Type.Object(
  { id: Id, empresaId: Id, nome: NomeDaEtiqueta, cor: Cor, criadaEm: DataHora },
  {
    additionalProperties: false,
    description: "Etiqueta da empresa, usada em tarefas, contatos, catálogo, mídias e base de conhecimento.",
  },
);
export type Etiqueta = Static<typeof Etiqueta>;

export function conferirEtiqueta(valor: unknown) {
  return conferir(Etiqueta, valor);
}

/** As 8 cores que a tela oferece ao criar ou trocar a cor (a API aceita qualquer cor no formato #rrggbb). */
export const CORES_DE_ETIQUETA = [
  "#1aa39a",
  "#2f6fde",
  "#7c4ddb",
  "#d63f8c",
  "#e0532f",
  "#d89a12",
  "#3d9a3d",
  "#6b7280",
] as const;

/** Criar uma etiqueta (quem edita algum módulo que usa etiqueta). */
export const PedidoDeEtiqueta = Type.Object(
  { nome: NomeDaEtiqueta, cor: Cor },
  { additionalProperties: false },
);
export type PedidoDeEtiqueta = Static<typeof PedidoDeEtiqueta>;

/** Renomear ou trocar a cor (só o administrador). Só o que veio muda. */
export const PedidoDeMudarEtiqueta = Type.Object(
  { nome: Type.Optional(NomeDaEtiqueta), cor: Type.Optional(Cor) },
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarEtiqueta = Static<typeof PedidoDeMudarEtiqueta>;

/** Juntar: tudo o que tinha a etiqueta da rota passa para `ficaCom`, e a da rota é apagada (só o administrador). */
export const PedidoDeJuntarEtiquetas = Type.Object({ ficaCom: Id }, { additionalProperties: false });
export type PedidoDeJuntarEtiquetas = Static<typeof PedidoDeJuntarEtiquetas>;

/** Onde uma etiqueta é usada: quantas tarefas, contatos, itens, mídias, documentos, agentes e rotinas. */
export const UsoDaEtiqueta = Type.Object(
  {
    tarefas: Type.Integer({ minimum: 0 }),
    contatos: Type.Integer({ minimum: 0 }),
    itensDoCatalogo: Type.Integer({ minimum: 0 }),
    midias: Type.Integer({ minimum: 0 }),
    documentos: Type.Integer({ minimum: 0 }),
    agentes: Type.Integer({ minimum: 0 }),
    rotinas: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);
export type UsoDaEtiqueta = Static<typeof UsoDaEtiqueta>;

export const EtiquetaComUso = Type.Object(
  { etiqueta: Etiqueta, uso: UsoDaEtiqueta },
  { additionalProperties: false, description: "Etiqueta e onde ela é usada, para a página Etiquetas." },
);
export type EtiquetaComUso = Static<typeof EtiquetaComUso>;
