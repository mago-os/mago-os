/**
 * A central de ajuda pública (M11-06, decisão 0109): os artigos e as perguntas frequentes de cada empresa, numa página
 * sem login com a marca dela (o logo e a cor), a busca, o "isto ajudou?" e o "não achei, falar com a equipe" (abre um
 * chamado com a busca que a pessoa fez).
 *
 * Regras:
 * 1. Só o artigo publicado aparece na página pública e na busca (dos visitantes e dos agentes). O rascunho é só da
 *    equipe.
 * 2. O endereço público (ajuda.osmago.com/<endereco>, decisão C da spec) é único entre todas as empresas.
 * 3. Um agente sugere artigo a partir de um chamado (sugerir_artigo): fica em rascunho, e quem cuida do chamado recebe
 *    o aviso para revisar e publicar (nada sem dono).
 * 4. O que o visitante escreve no "não achei" é dado pessoal: vai só para o chamado, nunca para a auditoria.
 */
import { type Static, Type } from "typebox";
import { Cor, conferir, DataHora, Email, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { Telefone } from "../contatos/contatos.ts";

export const TIPOS_DE_ARTIGO = ["artigo", "pergunta"] as const;
export const TipoDeArtigo = Type.Enum(TIPOS_DE_ARTIGO, {
  description: "artigo (página própria) ou pergunta (pergunta frequente, abre na lista).",
});
export type TipoDeArtigo = Static<typeof TipoDeArtigo>;
export const NOMES_DOS_TIPOS_DE_ARTIGO: Record<TipoDeArtigo, string> = {
  artigo: "Artigo",
  pergunta: "Pergunta frequente",
};

export const SITUACOES_DO_ARTIGO = ["rascunho", "publicado"] as const;
export const SituacaoDoArtigo = Type.Enum(SITUACOES_DO_ARTIGO, { description: "rascunho ou publicado." });
export type SituacaoDoArtigo = Static<typeof SituacaoDoArtigo>;

/** O endereço público: letras minúsculas, números e hífen (3 a 40), sem hífen nas pontas nem dois seguidos. */
export const EnderecoDaCentral = Type.String({
  minLength: 3,
  maxLength: 40,
  pattern: "^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$",
  description: "O endereço público da central (ex.: minha-empresa): letras minúsculas, números e hífen.",
});

/** Os nomes que não viram endereço (partes do próprio sistema). */
export const ENDERECOS_RESERVADOS = [
  "admin",
  "api",
  "ajuda",
  "app",
  "mago",
  "osmago",
  "plataforma",
  "portal",
  "suporte",
];

export const TAMANHO_DO_ARTIGO = 100000;
export const TAMANHO_MAXIMO_DA_IMAGEM = 5 * 1024 * 1024;
export const TIPOS_DE_IMAGEM_DO_ARTIGO = ["image/jpeg", "image/png", "image/webp"] as const;

/** A configuração da central (Atendimento > Central de ajuda). */
export const ConfiguracaoDaCentral = Type.Object(
  {
    endereco: OuNulo(EnderecoDaCentral),
    ligada: Type.Boolean({ description: "Se a página pública está no ar." }),
    titulo: Texto(80, "O título da página pública."),
    boasVindas: OuNulo(Type.String({ maxLength: 300, description: "O texto de boas-vindas." })),
    cor: Cor,
    /** O "não achei" abre o chamado com esta categoria e fila (nulas: sem categoria, a fila padrão). */
    categoriaDoChamadoId: OuNulo(Id),
    filaDoChamadoId: OuNulo(Id),
  },
  { additionalProperties: false },
);
export type ConfiguracaoDaCentral = Static<typeof ConfiguracaoDaCentral>;

/** Mudar a configuração: só o que vier muda. Ligar pede o endereço. */
export const PedidoDeConfiguracaoDaCentral = Type.Partial(
  Type.Object(
    {
      endereco: EnderecoDaCentral,
      ligada: Type.Boolean(),
      titulo: Texto(80, "O título da página pública."),
      boasVindas: OuNulo(Type.String({ maxLength: 300 })),
      cor: Cor,
      categoriaDoChamadoId: OuNulo(Id),
      filaDoChamadoId: OuNulo(Id),
    },
    { additionalProperties: false },
  ),
  { additionalProperties: false },
);
export type PedidoDeConfiguracaoDaCentral = Static<typeof PedidoDeConfiguracaoDaCentral>;

export const CategoriaDaAjuda = Type.Object(
  {
    id: Id,
    nome: Type.String(),
    descricao: OuNulo(Type.String()),
    ordem: Type.Integer(),
  },
  { additionalProperties: false },
);
export type CategoriaDaAjuda = Static<typeof CategoriaDaAjuda>;

export const PedidoDeCategoriaDaAjuda = Type.Object(
  {
    nome: Texto(80, "Nome da categoria."),
    descricao: Type.Optional(OuNulo(Type.String({ maxLength: 200 }))),
    ordem: Type.Optional(Type.Integer({ minimum: 0, maximum: 9999 })),
  },
  { additionalProperties: false },
);
export type PedidoDeCategoriaDaAjuda = Static<typeof PedidoDeCategoriaDaAjuda>;

export const PedidoDeMudarCategoriaDaAjuda = Type.Partial(PedidoDeCategoriaDaAjuda, {
  additionalProperties: false,
});
export type PedidoDeMudarCategoriaDaAjuda = Static<typeof PedidoDeMudarCategoriaDaAjuda>;

/** Quem escreveu: a pessoa, ou o agente que sugeriu. */
const AutorDoArtigo = OuNulo(
  Type.Object(
    { tipo: Type.Enum(["pessoa", "agente"] as const), id: Id, nome: Type.String() },
    { additionalProperties: false },
  ),
);

/** O artigo na lista da equipe (sem o texto), com os números da página pública. */
export const ArtigoDeAjudaNaLista = Type.Object(
  {
    id: Id,
    tipo: TipoDeArtigo,
    titulo: Type.String(),
    categoria: OuNulo(Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false })),
    situacao: SituacaoDoArtigo,
    ordem: Type.Integer(),
    leituras: Type.Integer(),
    ajudou: Type.Integer(),
    naoAjudou: Type.Integer(),
    escritoPor: AutorDoArtigo,
    sugeridoDoChamado: OuNulo(
      Type.Object({ id: Id, numero: Type.Integer() }, { additionalProperties: false }),
    ),
    publicadoEm: OuNulo(DataHora),
    atualizadoEm: DataHora,
  },
  { additionalProperties: false },
);
export type ArtigoDeAjudaNaLista = Static<typeof ArtigoDeAjudaNaLista>;

export const ImagemDoArtigo = Type.Object(
  { id: Id, nome: Type.String(), tipo: Type.String(), tamanho: Type.Integer() },
  { additionalProperties: false },
);
export type ImagemDoArtigo = Static<typeof ImagemDoArtigo>;

/** A imagem que entra no artigo: PNG, JPG ou WebP até 5 MB (o formato vem dos primeiros bytes). */
export const PedidoDeImagemDoArtigo = Type.Object(
  {
    nome: Texto(200, "Nome do arquivo."),
    arquivo: Type.String({ minLength: 4, description: "A imagem em base64 (até 5 MB)." }),
  },
  { additionalProperties: false },
);
export type PedidoDeImagemDoArtigo = Static<typeof PedidoDeImagemDoArtigo>;

export const ArtigoDeAjuda = Type.Object(
  { ...ArtigoDeAjudaNaLista.properties, texto: Type.String(), imagens: Type.Array(ImagemDoArtigo) },
  { additionalProperties: false },
);
export type ArtigoDeAjuda = Static<typeof ArtigoDeAjuda>;

export const FiltroDeArtigos = Type.Object(
  {
    situacao: Type.Optional(SituacaoDoArtigo),
    categoriaId: Type.Optional(Id),
    texto: Type.Optional(Type.String({ maxLength: 200 })),
  },
  { additionalProperties: false },
);
export type FiltroDeArtigos = Static<typeof FiltroDeArtigos>;

export const PedidoDeArtigo = Type.Object(
  {
    tipo: Type.Optional(TipoDeArtigo),
    titulo: Texto(200, "Título (ou a pergunta)."),
    texto: Texto(TAMANHO_DO_ARTIGO, "O texto, em Markdown simples."),
    categoriaId: Type.Optional(OuNulo(Id)),
    ordem: Type.Optional(Type.Integer({ minimum: 0, maximum: 9999 })),
  },
  { additionalProperties: false },
);
export type PedidoDeArtigo = Static<typeof PedidoDeArtigo>;

export const PedidoDeMudarArtigo = Type.Partial(PedidoDeArtigo, { additionalProperties: false });
export type PedidoDeMudarArtigo = Static<typeof PedidoDeMudarArtigo>;

// --- A página pública ---

export const ArtigoNaCentralPublica = Type.Object(
  {
    id: Id,
    tipo: TipoDeArtigo,
    titulo: Type.String(),
    /** Só nas perguntas frequentes (a resposta abre na própria lista). */
    texto: OuNulo(Type.String()),
  },
  { additionalProperties: false },
);
export type ArtigoNaCentralPublica = Static<typeof ArtigoNaCentralPublica>;

export const CentralPublica = Type.Object(
  {
    endereco: Type.String(),
    empresa: Type.Object({ nome: Type.String(), temLogo: Type.Boolean() }, { additionalProperties: false }),
    titulo: Type.String(),
    boasVindas: OuNulo(Type.String()),
    cor: Type.String(),
    categorias: Type.Array(
      Type.Object(
        {
          id: OuNulo(Id),
          nome: Type.String(),
          descricao: OuNulo(Type.String()),
          artigos: Type.Array(ArtigoNaCentralPublica),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type CentralPublica = Static<typeof CentralPublica>;

export const ArtigoPublico = Type.Object(
  {
    id: Id,
    tipo: TipoDeArtigo,
    titulo: Type.String(),
    texto: Type.String(),
    categoria: OuNulo(Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false })),
    atualizadoEm: DataHora,
  },
  { additionalProperties: false },
);
export type ArtigoPublico = Static<typeof ArtigoPublico>;

export const AchadoNaCentral = Type.Object(
  {
    id: Id,
    tipo: TipoDeArtigo,
    titulo: Type.String(),
    /** O trecho que a busca achou (até 300 caracteres). */
    trecho: Type.String(),
  },
  { additionalProperties: false },
);
export type AchadoNaCentral = Static<typeof AchadoNaCentral>;

export const PedidoDeBuscaNaCentral = Type.Object(
  { q: Type.String({ minLength: 1, maxLength: 200 }) },
  { additionalProperties: false },
);

export const PedidoDeVotoNoArtigo = Type.Object(
  { ajudou: Type.Boolean({ description: "true: isto ajudou; false: não ajudou." }) },
  { additionalProperties: false },
);
export type PedidoDeVotoNoArtigo = Static<typeof PedidoDeVotoNoArtigo>;

/** "Não achei, falar com a equipe": o nome, um jeito de responder (e-mail ou WhatsApp) e o que a pessoa precisa. */
export const PedidoDeNaoAchei = Type.Object(
  {
    nome: Texto(120, "Seu nome."),
    email: Type.Optional(OuNulo(Email)),
    whatsapp: Type.Optional(OuNulo(Telefone)),
    mensagem: Texto(4000, "O que você precisa."),
    busca: Type.Optional(OuNulo(Type.String({ maxLength: 200 }))),
    /** O campo escondido (as pessoas não veem; robô preenche). */
    site: Type.Optional(Type.String({ maxLength: 200 })),
  },
  { additionalProperties: false },
);
export type PedidoDeNaoAchei = Static<typeof PedidoDeNaoAchei>;

export function conferirPedidoDeNaoAchei(
  valor: unknown,
): { ok: true; valor: PedidoDeNaoAchei } | { ok: false; problemas: Problema[] } {
  const r = conferir(PedidoDeNaoAchei, valor);
  if (!r.ok) return r;
  if (!r.valor.email && !r.valor.whatsapp)
    return {
      ok: false,
      problemas: [{ caminho: "/email", mensagem: "Deixe um e-mail ou um WhatsApp para a equipe responder" }],
    };
  return r;
}

// --- Ferramentas dos agentes ---

export const EntradaDeProcurarNaCentral = Type.Object(
  { pergunta: Texto(300, "O que procurar, em palavras do cliente.") },
  { additionalProperties: false },
);
export type EntradaDeProcurarNaCentral = Static<typeof EntradaDeProcurarNaCentral>;

export const SaidaDeProcurarNaCentral = Type.Object(
  {
    artigos: Type.Array(
      Type.Object(
        {
          id: Id,
          tipo: TipoDeArtigo,
          titulo: Type.String(),
          trecho: Type.String(),
          /** O caminho público do artigo (para mandar ao cliente), quando a central está no ar. */
          link: OuNulo(Type.String()),
        },
        { additionalProperties: false },
      ),
    ),
    mensagem: Type.Optional(Type.String()),
  },
  { additionalProperties: false },
);

export const EntradaDeSugerirArtigo = Type.Object(
  {
    chamadoId: Id,
    titulo: Texto(200, "O título do artigo (ou a pergunta frequente)."),
    texto: Texto(20000, "O texto do artigo, em Markdown simples, sem dados do cliente."),
    tipo: Type.Optional(TipoDeArtigo),
    categoriaId: Type.Optional(OuNulo(Id)),
  },
  { additionalProperties: false },
);
export type EntradaDeSugerirArtigo = Static<typeof EntradaDeSugerirArtigo>;

export const SaidaDeSugerirArtigo = Type.Object(
  { artigo: ArtigoDeAjudaNaLista, mensagem: Type.String() },
  { additionalProperties: false },
);
