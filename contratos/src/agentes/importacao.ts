/**
 * Importar um agente que já existe (M12-13, decisão 0131): os arquivos de uma pasta ou de um ZIP (lidos no navegador)
 * e o texto colado de ferramentas que não exportam viram peças, cada uma com o seu destino (instruções, skill,
 * documento da base, memória ou exemplo). A análise só propõe; a pessoa revisa na tela e a importação salva tudo numa
 * transação só. Nada fica guardado no servidor entre as duas.
 */
import { type Static, Type } from "typebox";
import { conferir, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { CARACTERES_MAXIMOS_DA_RESPOSTA, CARACTERES_MAXIMOS_DO_PEDIDO } from "./avaliacoes.ts";
import { CARACTERES_MAXIMOS_DO_DOCUMENTO, TAMANHO_MAXIMO_DO_ARQUIVO_DA_BASE } from "./conhecimento.ts";
import { CARACTERES_DA_SKILL, CARACTERES_POR_CAMADA, NomeDeSkill } from "./instrucoes.ts";
import { CARACTERES_MAXIMOS_DA_MEMORIA } from "./memorias.ts";

/** Quantos arquivos e quanto no total uma importação traz (o navegador filtra antes de mandar). */
export const MAXIMO_DE_ARQUIVOS_NA_IMPORTACAO = 200;
export const TAMANHO_MAXIMO_DA_IMPORTACAO = TAMANHO_MAXIMO_DO_ARQUIVO_DA_BASE;
/** Os tipos de arquivo que entram: os outros aparecem na tela como "não importado". */
export const EXTENSOES_DA_IMPORTACAO = [
  ".md",
  ".markdown",
  ".txt",
  ".json",
  ".pdf",
  ".mdc",
  ".cursorrules",
] as const;
/** O texto colado (as instruções de um GPT, de uma Gem ou de um Projeto do Claude). */
export const CARACTERES_DO_TEXTO_COLADO = 60_000;
/** Os parágrafos das instruções que a IA lê de uma vez (o resto vai para a camada do agente, sem conferência). */
export const PARAGRAFOS_CONFERIDOS_PELA_IA = 200;

export const ORIGENS_DA_IMPORTACAO = ["pasta", "zip", "texto"] as const;
export const OrigemDaImportacao = Type.Enum(ORIGENS_DA_IMPORTACAO, {
  description: "pasta (escolhida no navegador), zip ou texto (colado de uma ferramenta que não exporta).",
});
export type OrigemDaImportacao = Static<typeof OrigemDaImportacao>;

export const DESTINOS_DA_PECA = ["instrucoes", "skill", "documento", "memoria", "exemplo", "fora"] as const;
export const DestinoDaPeca = Type.Enum(DESTINOS_DA_PECA, {
  description:
    "Onde a peça cai: instruções, skill, documento da base, memória, exemplo, ou fora (não importa).",
});
export type DestinoDaPeca = Static<typeof DestinoDaPeca>;

export const CAMADAS_DA_IMPORTACAO = ["agente", "empresa"] as const;
export const CamadaDaImportacao = Type.Enum(CAMADAS_DA_IMPORTACAO);
export type CamadaDaImportacao = Static<typeof CamadaDaImportacao>;

const Caminho = Type.String({
  minLength: 1,
  maxLength: 500,
  description: "O caminho do arquivo dentro da pasta.",
});

/** Um arquivo de texto da pasta ou do ZIP (o PDF só vai na importação, com o conteúdo). */
export const ArquivoParaAnalisar = Type.Object(
  {
    caminho: Caminho,
    /** O texto (nos de texto); no PDF, vazio. */
    texto: Type.String({ maxLength: CARACTERES_MAXIMOS_DO_DOCUMENTO }),
    pdf: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type ArquivoParaAnalisar = Static<typeof ArquivoParaAnalisar>;

export const PedidoDeAnaliseDaImportacao = Type.Object(
  {
    origem: OrigemDaImportacao,
    /** O nome da origem (a pasta, o ZIP ou o GPT), usado na etiqueta dos documentos. */
    nome: Texto(80, "O nome da origem."),
    textoColado: Type.Optional(Type.String({ maxLength: CARACTERES_DO_TEXTO_COLADO })),
    arquivos: Type.Array(ArquivoParaAnalisar, { maxItems: MAXIMO_DE_ARQUIVOS_NA_IMPORTACAO }),
  },
  { additionalProperties: false },
);
export type PedidoDeAnaliseDaImportacao = Static<typeof PedidoDeAnaliseDaImportacao>;

export function conferirPedidoDeAnaliseDaImportacao(valor: unknown) {
  return conferir(PedidoDeAnaliseDaImportacao, valor, [
    (p): Problema[] =>
      !p.textoColado?.trim() && p.arquivos.length === 0
        ? [{ caminho: "/", mensagem: "mande os arquivos ou cole o texto" }]
        : [],
  ]);
}

/** Uma peça: o que veio de um arquivo (ou do texto colado) e para onde vai. */
export const PecaDaImportacao = Type.Object(
  {
    id: Type.String({ minLength: 1, maxLength: 40 }),
    /** O arquivo de onde veio; nulo: o texto colado. */
    caminho: OuNulo(Caminho),
    destino: DestinoDaPeca,
    /** Por que está fora (tipo de arquivo, vazio, grande demais) ou o que a pessoa precisa saber. */
    aviso: OuNulo(Texto(300, "Aviso sobre a peça.")),
    /** Instruções: o parágrafo; skill: o texto; documento: o texto (vazio no PDF); memória: a frase. */
    texto: Type.String({ maxLength: CARACTERES_MAXIMOS_DO_DOCUMENTO }),
    /** Instruções: a camada sugerida. */
    camada: Type.Optional(CamadaDaImportacao),
    /** Instruções: o que o trecho contraria (marcado pela IA). O marcado vem desligado. */
    conflito: Type.Optional(OuNulo(Texto(300, "O que o trecho contraria."))),
    /** Skill: o nome e a descrição; documento: o título. */
    nome: Type.Optional(Texto(200, "Nome da skill ou título do documento.")),
    descricao: Type.Optional(Texto(1024, "Descrição da skill.")),
    /** Exemplo: o pedido e a resposta. */
    pedido: Type.Optional(Type.String({ maxLength: CARACTERES_MAXIMOS_DO_PEDIDO })),
    resposta: Type.Optional(Type.String({ maxLength: CARACTERES_MAXIMOS_DA_RESPOSTA })),
    /** Documento que veio de um PDF (o conteúdo vai na importação). */
    pdf: Type.Optional(Type.Boolean()),
    /** Entra na importação. */
    ligada: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type PecaDaImportacao = Static<typeof PecaDaImportacao>;

/** Onde estava um segredo tirado (sem o valor). */
export const SegredoTirado = Type.Object(
  {
    caminho: OuNulo(Caminho),
    linha: Type.Integer({ minimum: 1 }),
    tipo: Texto(60, "Que tipo de segredo parecia (chave de API, senha, chave privada, CPF, cartão)."),
  },
  { additionalProperties: false },
);
export type SegredoTirado = Static<typeof SegredoTirado>;

export const PropostaDeImportacao = Type.Object(
  {
    pecas: Type.Array(PecaDaImportacao),
    segredos: Type.Array(SegredoTirado),
    /** A IA leu as instruções (camada e conflitos). Sem ela, tudo vai para a camada do agente. */
    conferidaPelaIa: Type.Boolean(),
    /** Por que a IA não leu (sem coordenador, sem modelo, teto). */
    semIaPorque: OuNulo(Texto(300, "Por que a IA não conferiu.")),
    /** O texto atual da camada da empresa (para a tela mostrar o antes e o depois). */
    camadaDaEmpresa: Type.String({ maxLength: CARACTERES_POR_CAMADA }),
  },
  { additionalProperties: false },
);
export type PropostaDeImportacao = Static<typeof PropostaDeImportacao>;

/** Para onde o agente vem: um agente de atendimento novo ou um agente interno que já existe. */
export const DestinoDaImportacao = Type.Union([
  Type.Object(
    { tipo: Type.Literal("novo"), nome: Texto(80, "O nome do agente novo.") },
    { additionalProperties: false },
  ),
  Type.Object({ tipo: Type.Literal("existente"), agenteId: Id }, { additionalProperties: false }),
]);
export type DestinoDaImportacao = Static<typeof DestinoDaImportacao>;

/** Uma peça revisada, do jeito que vai ser salva (só as ligadas e fora de "fora"). */
export const PecaParaImportar = Type.Union([
  Type.Object(
    {
      destino: Type.Literal("instrucoes"),
      camada: CamadaDaImportacao,
      texto: Type.String({ minLength: 1, maxLength: CARACTERES_POR_CAMADA }),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      destino: Type.Literal("skill"),
      nome: NomeDeSkill,
      descricao: Type.String({ minLength: 1, maxLength: 1024 }),
      texto: Type.String({ minLength: 1, maxLength: CARACTERES_DA_SKILL }),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      destino: Type.Literal("documento"),
      nome: Texto(200, "O título do documento."),
      /** No PDF, o caminho do arquivo em `pdfs`; nos outros, o texto. */
      texto: Type.Optional(Type.String({ minLength: 1, maxLength: CARACTERES_MAXIMOS_DO_DOCUMENTO })),
      pdf: Type.Optional(Caminho),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      destino: Type.Literal("memoria"),
      texto: Type.String({ minLength: 3, maxLength: CARACTERES_MAXIMOS_DA_MEMORIA }),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      destino: Type.Literal("exemplo"),
      pedido: Type.String({ minLength: 1, maxLength: CARACTERES_MAXIMOS_DO_PEDIDO }),
      resposta: Type.String({ minLength: 1, maxLength: CARACTERES_MAXIMOS_DA_RESPOSTA }),
    },
    { additionalProperties: false },
  ),
]);
export type PecaParaImportar = Static<typeof PecaParaImportar>;

export const PdfParaImportar = Type.Object(
  {
    caminho: Caminho,
    base64: Type.String({ minLength: 4, description: "O PDF em base64 (até 25 MB no total)." }),
  },
  { additionalProperties: false },
);
export type PdfParaImportar = Static<typeof PdfParaImportar>;

export const PedidoDeImportacao = Type.Object(
  {
    origem: OrigemDaImportacao,
    nome: Texto(80, "O nome da origem."),
    destino: DestinoDaImportacao,
    pecas: Type.Array(PecaParaImportar, { minItems: 1, maxItems: 1000 }),
    pdfs: Type.Array(PdfParaImportar, { maxItems: MAXIMO_DE_ARQUIVOS_NA_IMPORTACAO }),
  },
  { additionalProperties: false },
);
export type PedidoDeImportacao = Static<typeof PedidoDeImportacao>;

export function conferirPedidoDeImportacao(valor: unknown) {
  return conferir(PedidoDeImportacao, valor, [
    (p): Problema[] => {
      const problemas: Problema[] = [];
      const pdfs = new Set(p.pdfs.map((a) => a.caminho));
      p.pecas.forEach((peca, i) => {
        if (peca.destino !== "documento") return;
        if ((peca.texto === undefined) === (peca.pdf === undefined))
          problemas.push({
            caminho: `/pecas/${i}`,
            mensagem: "o documento leva o texto ou o PDF (um dos dois)",
          });
        else if (peca.pdf !== undefined && !pdfs.has(peca.pdf))
          problemas.push({ caminho: `/pecas/${i}/pdf`, mensagem: "o PDF não veio no pedido" });
      });
      const nomes = p.pecas.flatMap((x) => (x.destino === "skill" ? [x.nome] : []));
      if (new Set(nomes).size !== nomes.length)
        problemas.push({ caminho: "/pecas", mensagem: "duas skills com o mesmo nome" });
      return problemas;
    },
  ]);
}

/** O resultado: o agente e quantas peças de cada tipo entraram (e se as instruções esperam a prova). */
export const ResultadoDaImportacao = Type.Object(
  {
    agenteId: Id,
    criouAgente: Type.Boolean(),
    instrucoes: Type.Integer({ minimum: 0 }),
    instrucoesEmProva: Type.Boolean(),
    camadaDaEmpresa: Type.Boolean(),
    skills: Type.Integer({ minimum: 0 }),
    documentos: Type.Integer({ minimum: 0 }),
    memorias: Type.Integer({ minimum: 0 }),
    exemplos: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);
export type ResultadoDaImportacao = Static<typeof ResultadoDaImportacao>;
