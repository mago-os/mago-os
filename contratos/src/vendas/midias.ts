/**
 * Biblioteca de mídias comercial (M9-05, decisão 0073): fotos de produtos, catálogos e apresentações em PDF, tabelas de
 * preço, vídeos curtos e áudios que o agente manda nas conversas. Cada mídia tem a descrição para o agente (quando
 * mandar), etiquetas, os itens do catálogo ligados e, se quiser, a validade.
 *
 * Regras:
 * 1. O arquivo passa pelo antivírus antes de ser guardado (no mesmo depósito dos anexos), até 25 MB.
 * 2. Mídia vencida ou arquivada não é oferecida ao agente, e mandar é recusado.
 * 3. Uma semana antes de vencer, os administradores recebem um aviso.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Dia, Id, OuNulo, type Problema, Texto } from "../comum.ts";

/** Os formatos aceitos (o núcleo confere também pelos primeiros bytes do arquivo). */
export const TIPOS_DE_MIDIA = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "video/mp4",
  "audio/mpeg",
  "audio/ogg",
] as const;
export const TipoDeMidia = Type.Enum(TIPOS_DE_MIDIA, { description: "Formato do arquivo." });
export type TipoDeMidia = Static<typeof TipoDeMidia>;

/** O mesmo limite dos anexos e das conversas (25 MB). */
export const TAMANHO_MAXIMO_DA_MIDIA = 26_214_400;
export const MAXIMO_DE_ITENS_NA_MIDIA = 20;
export const MAXIMO_DE_ETIQUETAS_NA_MIDIA = 20;

const Descricao = Type.String({
  minLength: 1,
  maxLength: 1000,
  description: "Para o agente: o que é e quando mandar (ex.: enviar quando perguntarem sobre garantia).",
});
const Itens = Type.Array(Id, { maxItems: MAXIMO_DE_ITENS_NA_MIDIA, uniqueItems: true });
const Etiquetas = Type.Array(Id, { maxItems: MAXIMO_DE_ETIQUETAS_NA_MIDIA, uniqueItems: true });

export const Midia = Type.Object(
  {
    id: Id,
    nome: Texto(200, "Nome do arquivo."),
    descricao: Descricao,
    tipo: TipoDeMidia,
    tamanho: Type.Integer({ minimum: 1, maximum: TAMANHO_MAXIMO_DA_MIDIA }),
    validaAte: OuNulo(Dia),
    vencida: Type.Boolean({ description: "Passou da validade (não vai para o agente)." }),
    arquivada: Type.Boolean(),
    itens: Itens,
    etiquetas: Etiquetas,
    criadaEm: DataHora,
  },
  { additionalProperties: false, description: "Uma mídia da biblioteca comercial." },
);
export type Midia = Static<typeof Midia>;

/** Enviar uma mídia: o arquivo em base64 e os dados para o agente. */
export const PedidoDeMidia = Type.Object(
  {
    nome: Texto(200, "Nome do arquivo."),
    tipo: TipoDeMidia,
    arquivo: Type.String({ minLength: 4, description: "O arquivo em base64 (até 25 MB)." }),
    descricao: Descricao,
    validaAte: Type.Optional(OuNulo(Dia)),
    itens: Type.Optional(Itens),
    etiquetas: Type.Optional(Etiquetas),
  },
  { additionalProperties: false },
);
export type PedidoDeMidia = Static<typeof PedidoDeMidia>;

export function conferirPedidoDeMidia(valor: unknown) {
  return conferir(PedidoDeMidia, valor, [semDescricaoVazia]);
}

/** Mudar uma mídia (sem trocar o arquivo): só o que vier muda; itens e etiquetas vêm com a lista completa. */
export const PedidoDeMudarMidia = Type.Partial(
  Type.Object(
    {
      nome: Texto(200, "Nome do arquivo."),
      descricao: Descricao,
      validaAte: OuNulo(Dia),
      arquivada: Type.Boolean(),
      itens: Itens,
      etiquetas: Etiquetas,
    },
    { additionalProperties: false },
  ),
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarMidia = Static<typeof PedidoDeMudarMidia>;

export function conferirPedidoDeMudarMidia(valor: unknown) {
  return conferir(PedidoDeMudarMidia, valor, [semDescricaoVazia]);
}

function semDescricaoVazia(p: { descricao?: string }): Problema[] {
  return p.descricao !== undefined && p.descricao.trim() === ""
    ? [{ caminho: "/descricao", mensagem: "escreva para o agente quando mandar" }]
    : [];
}

/** Filtro da biblioteca. Sem "todas", só as que o agente pode mandar (não arquivadas e no prazo). */
export const FiltroDeMidias = Type.Object(
  {
    texto: Type.Optional(Type.String({ maxLength: 200, description: "Parte do nome ou da descrição." })),
    itemId: Type.Optional(Id),
    etiqueta: Type.Optional(Id),
    todas: Type.Optional(Type.Boolean({ description: "Também as arquivadas e as vencidas (só a tela)." })),
  },
  { additionalProperties: false },
);
export type FiltroDeMidias = Static<typeof FiltroDeMidias>;

/** Mandar uma mídia numa conversa com um contato (agentes internos e MCP), com a legenda opcional. */
export const PedidoDeEnviarMidia = Type.Object(
  {
    conversaId: Id,
    midiaId: Id,
    legenda: Type.Optional(Type.String({ maxLength: 1000 })),
  },
  { additionalProperties: false },
);
export type PedidoDeEnviarMidia = Static<typeof PedidoDeEnviarMidia>;

/** "Sugerir descrição" (M12-10, decisão 0128): a imagem em base64 (até 5 MB) para o modelo que lê descrever. */
export const PedidoDeSugerirDescricao = Type.Object(
  {
    tipo: Type.Union([Type.Literal("image/jpeg"), Type.Literal("image/png"), Type.Literal("image/webp")]),
    nome: Type.Optional(Texto(200, "Nome do arquivo.")),
    arquivo: Type.String({
      minLength: 4,
      maxLength: 7_000_000,
      description: "A imagem em base64 (até 5 MB).",
    }),
  },
  { additionalProperties: false },
);
export type PedidoDeSugerirDescricao = Static<typeof PedidoDeSugerirDescricao>;
