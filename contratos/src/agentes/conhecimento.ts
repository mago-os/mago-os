/**
 * Base de conhecimento dos agentes (M9-14, decisão 0081). Uma biblioteca única da empresa, com textos escritos na tela
 * e arquivos (PDF, texto e Markdown), organizada pelas etiquetas da empresa. Em cada agente interno, as etiquetas que
 * ele consulta: o agente só lê o documento que tem pelo menos uma etiqueta marcada para ele.
 *
 * Regras:
 * 1. Só o administrador e quem ele liberar ("criar" e "editar" da base) mudam a biblioteca. Nada se apaga de vez:
 *    arquivar tira o documento do alcance dos agentes na hora.
 * 2. Documento sem etiqueta não chega a agente nenhum; agente sem etiqueta não consulta nada.
 * 3. O arquivo passa pelo antivírus e fica no depósito, separado por empresa. O texto é extraído no envio; o PDF sem
 *    texto (só imagem) é recusado.
 * 4. O agente busca o trecho certo quando precisa (até 5 trechos, com a fonte) e diz de onde tirou. O texto da base é
 *    da empresa e vale como instrução; o do cliente continua como dado.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Id, OuNulo, type Problema, Texto } from "../comum.ts";

/** Os formatos de arquivo aceitos (o núcleo confere também pelo conteúdo). */
export const TIPOS_DE_ARQUIVO_DA_BASE = ["application/pdf", "text/plain", "text/markdown"] as const;
export const TipoDeArquivoDaBase = Type.Enum(TIPOS_DE_ARQUIVO_DA_BASE, {
  description: "PDF, texto (.txt) ou Markdown (.md).",
});
export type TipoDeArquivoDaBase = Static<typeof TipoDeArquivoDaBase>;

/** O mesmo limite dos anexos e das mídias (25 MB). */
export const TAMANHO_MAXIMO_DO_ARQUIVO_DA_BASE = 26_214_400;
/** O texto de um documento (escrito ou extraído do arquivo): cerca de 150 páginas. */
export const CARACTERES_MAXIMOS_DO_DOCUMENTO = 300_000;
export const MAXIMO_DE_ETIQUETAS_NO_DOCUMENTO = 20;
export const MAXIMO_DE_ETIQUETAS_DO_AGENTE = 50;
/** Quantos trechos a consulta devolve (no máximo 2 do mesmo documento). */
export const TRECHOS_NA_CONSULTA = 5;

const Titulo = Texto(200, "Título do documento (é o nome que o agente cita).");
const EtiquetasDoDocumento = Type.Array(Id, {
  maxItems: MAXIMO_DE_ETIQUETAS_NO_DOCUMENTO,
  uniqueItems: true,
});
const TextoDoDocumento = Type.String({
  minLength: 1,
  maxLength: CARACTERES_MAXIMOS_DO_DOCUMENTO,
  description:
    "O texto do documento (títulos de seção em linhas começadas por #, como no Markdown, ajudam a busca).",
});

/** O arquivo de um documento enviado (sem o conteúdo). */
export const ArquivoDaBase = Type.Object(
  {
    nome: Texto(200, "Nome do arquivo."),
    tipo: TipoDeArquivoDaBase,
    tamanho: Type.Integer({ minimum: 1, maximum: TAMANHO_MAXIMO_DO_ARQUIVO_DA_BASE }),
    paginas: OuNulo(Type.Integer({ minimum: 1, description: "Páginas do PDF." })),
  },
  { additionalProperties: false },
);
export type ArquivoDaBase = Static<typeof ArquivoDaBase>;

/** Um documento na lista da biblioteca (sem o texto inteiro). */
export const DocumentoDaBase = Type.Object(
  {
    id: Id,
    titulo: Titulo,
    origem: Type.Enum(["texto", "arquivo"], { description: "Escrito na tela ou enviado como arquivo." }),
    arquivo: OuNulo(ArquivoDaBase),
    etiquetas: EtiquetasDoDocumento,
    arquivado: Type.Boolean({ description: "Arquivado: nenhum agente lê." }),
    caracteres: Type.Integer({ minimum: 1, maximum: CARACTERES_MAXIMOS_DO_DOCUMENTO }),
    inicio: Type.String({ maxLength: 300, description: "O começo do texto, para reconhecer o documento." }),
    criadoPor: OuNulo(Id),
    criadoEm: DataHora,
    atualizadoEm: DataHora,
  },
  { additionalProperties: false, description: "Um documento da base de conhecimento." },
);
export type DocumentoDaBase = Static<typeof DocumentoDaBase>;

/** O documento aberto, com o texto (o escrito ou o extraído do arquivo). */
export const DocumentoDaBaseInteiro = Type.Object(
  { ...DocumentoDaBase.properties, texto: TextoDoDocumento },
  { additionalProperties: false },
);
export type DocumentoDaBaseInteiro = Static<typeof DocumentoDaBaseInteiro>;

/** O arquivo enviado na criação ou na troca: o conteúdo em base64. */
export const ArquivoEnviadoDaBase = Type.Object(
  {
    nome: Texto(200, "Nome do arquivo."),
    tipo: TipoDeArquivoDaBase,
    base64: Type.String({ minLength: 4, description: "O arquivo em base64 (até 25 MB)." }),
  },
  { additionalProperties: false },
);
export type ArquivoEnviadoDaBase = Static<typeof ArquivoEnviadoDaBase>;

/** Criar um documento: o texto escrito na tela ou um arquivo (um dos dois). */
export const PedidoDeDocumentoDaBase = Type.Object(
  {
    titulo: Titulo,
    etiquetas: EtiquetasDoDocumento,
    texto: Type.Optional(TextoDoDocumento),
    arquivo: Type.Optional(ArquivoEnviadoDaBase),
  },
  { additionalProperties: false },
);
export type PedidoDeDocumentoDaBase = Static<typeof PedidoDeDocumentoDaBase>;

export function conferirPedidoDeDocumentoDaBase(valor: unknown) {
  return conferir(PedidoDeDocumentoDaBase, valor, [
    (p): Problema[] =>
      (p.texto === undefined) === (p.arquivo === undefined)
        ? [{ caminho: "/", mensagem: "mande o texto ou o arquivo (um dos dois)" }]
        : [],
    semTextoVazio,
  ]);
}

/**
 * Mudar um documento: só o que vier muda. O texto só nos documentos escritos na tela; o arquivo só nos enviados
 * (o núcleo confere). Trocar o texto ou o arquivo vale na hora para todos os agentes que leem o documento.
 */
export const PedidoDeMudarDocumentoDaBase = Type.Partial(
  Type.Object(
    {
      titulo: Titulo,
      etiquetas: EtiquetasDoDocumento,
      texto: TextoDoDocumento,
      arquivo: ArquivoEnviadoDaBase,
      arquivado: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarDocumentoDaBase = Static<typeof PedidoDeMudarDocumentoDaBase>;

export function conferirPedidoDeMudarDocumentoDaBase(valor: unknown) {
  return conferir(PedidoDeMudarDocumentoDaBase, valor, [
    (p): Problema[] =>
      p.texto !== undefined && p.arquivo !== undefined
        ? [{ caminho: "/", mensagem: "mude o texto ou o arquivo, não os dois" }]
        : [],
    semTextoVazio,
  ]);
}

function semTextoVazio(p: { texto?: string }): Problema[] {
  return p.texto !== undefined && p.texto.trim() === ""
    ? [{ caminho: "/texto", mensagem: "escreva o texto do documento" }]
    : [];
}

/** Filtro da biblioteca. Sem "todos", só os não arquivados. */
export const FiltroDaBase = Type.Object(
  {
    texto: Type.Optional(Type.String({ maxLength: 200, description: "Parte do título ou do texto." })),
    etiqueta: Type.Optional(Id),
    todos: Type.Optional(Type.Boolean({ description: "Também os arquivados (só a tela)." })),
  },
  { additionalProperties: false },
);
export type FiltroDaBase = Static<typeof FiltroDaBase>;

/** O que um agente consulta (na página do agente). */
export const ConhecimentoDoAgente = Type.Object(
  {
    etiquetas: Type.Array(Id, { maxItems: MAXIMO_DE_ETIQUETAS_DO_AGENTE, uniqueItems: true }),
    documentos: Type.Integer({ minimum: 0, description: "Quantos documentos (não arquivados) ele alcança." }),
  },
  { additionalProperties: false },
);
export type ConhecimentoDoAgente = Static<typeof ConhecimentoDoAgente>;

/** Trocar as etiquetas que o agente consulta (a lista completa; vazia: não consulta nada). */
export const PedidoDeConhecimentoDoAgente = Type.Object(
  { etiquetas: Type.Array(Id, { maxItems: MAXIMO_DE_ETIQUETAS_DO_AGENTE, uniqueItems: true }) },
  { additionalProperties: false },
);
export type PedidoDeConhecimentoDoAgente = Static<typeof PedidoDeConhecimentoDoAgente>;

// Ferramentas dos agentes (regra 12) ------------------------------------------------------------------------------

/** consultar_base_de_conhecimento: a pergunta ou o assunto, em palavras. */
export const EntradaDeConsultarBase = Type.Object(
  {
    pergunta: Type.String({
      minLength: 2,
      maxLength: 300,
      description:
        "O que procurar, em poucas palavras (ex.: prazo de entrega de site, política de reembolso).",
    }),
  },
  { additionalProperties: false },
);
export type EntradaDeConsultarBase = Static<typeof EntradaDeConsultarBase>;

/** Um trecho achado na base, com a fonte para citar. */
export const TrechoDaBase = Type.Object(
  {
    documentoId: Id,
    documento: Type.String({ description: "O título do documento." }),
    fonte: Type.String({ description: 'De onde veio, para citar (ex.: "Política de trocas, página 3").' }),
    texto: Type.String({ maxLength: 4000 }),
  },
  { additionalProperties: false },
);
export type TrechoDaBase = Static<typeof TrechoDaBase>;

/** listar_documentos_da_base: os documentos que o agente alcança, por parte do título ou por etiqueta. */
export const EntradaDeListarDocumentosDaBase = Type.Object(
  {
    texto: Type.Optional(Type.String({ maxLength: 200, description: "Parte do título." })),
    etiqueta: Type.Optional(Id),
  },
  { additionalProperties: false },
);
export type EntradaDeListarDocumentosDaBase = Static<typeof EntradaDeListarDocumentosDaBase>;

/** ver_documento_da_base: o texto do documento, em partes de até 8 mil caracteres. */
export const CARACTERES_POR_PARTE = 8000;
export const EntradaDeVerDocumentoDaBase = Type.Object(
  {
    documentoId: Id,
    parte: Type.Optional(
      Type.Integer({ minimum: 1, maximum: 100, description: "Qual parte do texto (1 é o começo)." }),
    ),
  },
  { additionalProperties: false },
);
export type EntradaDeVerDocumentoDaBase = Static<typeof EntradaDeVerDocumentoDaBase>;

/**
 * escrever_na_base: cria um documento de texto ou troca o texto de um que já existe (só os escritos na tela). As
 * etiquetas precisam estar entre as que o agente consulta. Pede aprovação por padrão: o texto da base vale como
 * instrução para outros agentes.
 */
export const EntradaDeEscreverNaBase = Type.Object(
  {
    documentoId: Type.Optional(Id),
    titulo: Titulo,
    texto: TextoDoDocumento,
    etiquetas: Type.Array(Id, { minItems: 1, maxItems: MAXIMO_DE_ETIQUETAS_NO_DOCUMENTO, uniqueItems: true }),
  },
  { additionalProperties: false },
);
export type EntradaDeEscreverNaBase = Static<typeof EntradaDeEscreverNaBase>;
