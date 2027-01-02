/**
 * Integrações (M13-01, decisão 0152): as conexões do Mago OS com o que a empresa usa fora dele (agendas, caixas de
 * e-mail). Cada provedor fica atrás de uma camada própria no núcleo; os agentes nunca falam com o provedor.
 *
 * - Conexão **da empresa** (o administrador conecta uma vez) ou **da pessoa** (só ela conecta, pelo Perfil).
 * - Conecta pelo login na página do provedor (OAuth) ou com a senha guardada no cofre.
 * - O token e a senha só entram: nenhuma resposta tem o campo. A tela mostra a conta, o que a conexão acessa e
 *   desde quando.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Id, OuNulo, type Resultado, Texto } from "./comum.ts";

export const TIPOS_DE_CONEXAO = ["empresa", "pessoa"] as const;
export const TipoDeConexao = Type.Enum(TIPOS_DE_CONEXAO, {
  description: "empresa: serve a empresa toda (o administrador conecta). pessoa: só a dona conecta e usa.",
});
export type TipoDeConexao = Static<typeof TipoDeConexao>;

export const FORMAS_DE_CONECTAR = ["login", "senha"] as const;
export const FormaDeConectar = Type.Enum(FORMAS_DE_CONECTAR, {
  description: "login: na página do provedor (OAuth). senha: guardada no cofre (senha de app ou IMAP).",
});
export type FormaDeConectar = Static<typeof FormaDeConectar>;

/**
 * Saúde da conexão. autorizacao_vencida só volta com a pessoa reconectando; provedor_fora volta sozinha; parada é
 * por regra (a pessoa saiu da empresa); desligada foi alguém que desligou.
 */
export const ESTADOS_DA_CONEXAO = [
  "funcionando",
  "autorizacao_vencida",
  "provedor_fora",
  "parada",
  "desligada",
] as const;
export const EstadoDaConexao = Type.Enum(ESTADOS_DA_CONEXAO);
export type EstadoDaConexao = Static<typeof EstadoDaConexao>;

/** Por onde a conexão fala com o provedor. Hoje sempre direto; um intermediário pode entrar depois (item 11). */
export const VIAS_DA_CONEXAO = ["direto"] as const;
export const ViaDaConexao = Type.Enum(VIAS_DA_CONEXAO);
export type ViaDaConexao = Static<typeof ViaDaConexao>;

const IdDoProvedor = Type.String({
  pattern: "^[a-z][a-z0-9_]{1,39}$",
  description: "Provedor no catálogo (ex.: google_agenda).",
});

/** Uma permissão que o provedor concede, com o que ela deixa fazer em português simples. */
export const PermissaoDoProvedor = Type.Object(
  {
    id: Texto(200, "Nome da permissão no provedor (ex.: o escopo do OAuth)."),
    texto: Texto(200, "O que ela deixa fazer (ex.: ver e mudar os eventos das agendas que você escolher)."),
  },
  { additionalProperties: false },
);
export type PermissaoDoProvedor = Static<typeof PermissaoDoProvedor>;

/** Um provedor que dá para ligar, como a tela mostra. */
export const ProvedorDeIntegracao = Type.Object(
  {
    id: IdDoProvedor,
    nome: Texto(80, "Nome na tela (ex.: Google Agenda)."),
    descricao: Texto(300, "Para que serve, numa frase."),
    tipos: Type.Array(TipoDeConexao, { minItems: 1, maxItems: 2, uniqueItems: true }),
    formas: Type.Array(FormaDeConectar, { minItems: 1, maxItems: 2, uniqueItems: true }),
    permissoes: Type.Array(PermissaoDoProvedor, { maxItems: 20 }),
    cancelaNoProvedor: Type.Boolean({ description: "Desligar cancela a autorização também no provedor." }),
    /** Onde a pessoa tira o acesso pela conta dela, quando o cancelamento automático não der certo. */
    linkParaTirarOAcesso: OuNulo(Type.String({ format: "uri", maxLength: 300 })),
    /** Falso quando o servidor não tem a configuração do provedor (ex.: falta o app do Google neste ambiente). */
    disponivel: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type ProvedorDeIntegracao = Static<typeof ProvedorDeIntegracao>;

const PessoaResumida = Type.Object(
  { id: Id, nome: Texto(120, "Nome da pessoa.") },
  { additionalProperties: false },
);

/** A conexão como sai da API. Nunca tem o token nem a senha. */
export const Conexao = Type.Object(
  {
    id: Id,
    provedor: IdDoProvedor,
    tipo: TipoDeConexao,
    forma: FormaDeConectar,
    via: ViaDaConexao,
    /** A conta no provedor (ex.: o e-mail), para a pessoa reconhecer. */
    conta: Texto(320, "A conta no provedor."),
    /** A dona, só nas conexões da pessoa. */
    dona: OuNulo(PessoaResumida),
    /** Quem recebe os avisos. Nulo numa conexão da empresa cujo responsável saiu: os administradores recebem. */
    responsavel: OuNulo(PessoaResumida),
    conectadaPor: OuNulo(PessoaResumida),
    permissoes: Type.Array(PermissaoDoProvedor, {
      maxItems: 20,
      description: "O que a conexão de fato acessa.",
    }),
    /** Permissões que o provedor não concedeu: o que depende delas não vai funcionar. */
    faltam: Type.Array(PermissaoDoProvedor, { maxItems: 20 }),
    estado: EstadoDaConexao,
    ultimoErro: OuNulo(Texto(300, "O que deu errado, sem segredo.")),
    conectadaEm: DataHora,
    testadaEm: OuNulo(DataHora),
    desligadaEm: OuNulo(DataHora),
    /** Trabalhos esperando a conexão voltar. */
    esperando: Type.Integer({ minimum: 0 }),
    /** Quem pede pode testar e reconectar (o administrador só vê a conexão de outra pessoa). */
    podeMexer: Type.Boolean(),
    /** Quem pede pode desligar (a dona, ou quem cuida das integrações da empresa). */
    podeDesligar: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type Conexao = Static<typeof Conexao>;

/** Pedido para conectar. A senha (forma senha) só entra; nunca volta. */
export const PedidoDeConexao = Type.Object(
  {
    provedor: IdDoProvedor,
    tipo: TipoDeConexao,
    forma: FormaDeConectar,
    /** Forma senha: a conta (ex.: o e-mail) e a senha de app. */
    conta: Type.Optional(Texto(320, "A conta no provedor.")),
    senha: Type.Optional(Type.String({ minLength: 1, maxLength: 500, writeOnly: true })),
    /** Forma senha, provedor sem dados conhecidos: o servidor (ex.: imap.provedor.com.br). */
    servidor: Type.Optional(Type.String({ pattern: "^[a-z0-9.-]{3,253}$", maxLength: 253 })),
    porta: Type.Optional(Type.Integer({ minimum: 1, maximum: 65535 })),
    /** M13-06, e-mail de provedor sem dados conhecidos: o servidor de envio (SMTP) e a porta. */
    servidorDeEnvio: Type.Optional(Type.String({ pattern: "^[a-z0-9.-]{3,253}$", maxLength: 253 })),
    portaDeEnvio: Type.Optional(Type.Integer({ minimum: 1, maximum: 65535 })),
  },
  { additionalProperties: false },
);
export type PedidoDeConexao = Static<typeof PedidoDeConexao>;

export function conferirPedidoDeConexao(valor: unknown): Resultado<PedidoDeConexao> {
  return conferir(PedidoDeConexao, valor, [
    (p) =>
      p.forma === "senha" && (!p.conta?.trim() || !p.senha)
        ? [{ caminho: "/senha", mensagem: "Informe a conta e a senha." }]
        : [],
    (p) =>
      p.forma === "login" && (p.senha !== undefined || p.conta !== undefined)
        ? [
            {
              caminho: "/senha",
              mensagem: "No login pela página do provedor, a senha não vem para o Mago OS.",
            },
          ]
        : [],
  ]);
}

/** Resposta de conectar ou reconectar: ou a página do provedor para abrir, ou a conexão pronta (forma senha). */
export const RespostaDeConectar = Type.Union([
  Type.Object(
    {
      irPara: Type.String({ format: "uri", maxLength: 2000, description: "A página de login do provedor." }),
    },
    { additionalProperties: false },
  ),
  Type.Object({ conexao: Conexao }, { additionalProperties: false }),
]);
export type RespostaDeConectar = Static<typeof RespostaDeConectar>;

export const PedidoDeResponsavel = Type.Object({ pessoaId: Id }, { additionalProperties: false });
export type PedidoDeResponsavel = Static<typeof PedidoDeResponsavel>;

/** Ações de auditoria das integrações. Levam o provedor e a conta, nunca o token nem a senha. */
export const ACOES_INTEGRACOES = [
  "integracao.conectou",
  "integracao.reconectou",
  "integracao.testou",
  "integracao.desligou",
  "integracao.trocou_responsavel",
  "integracao.caiu",
  "integracao.parou",
] as const;

/** Quanto tempo o login na página do provedor pode demorar (o pedido vence depois). */
export const MINUTOS_DO_LOGIN = 10;
/** De quanto em quanto tempo a fila testa cada conexão funcionando. */
export const MINUTOS_ENTRE_TESTES = 60;
/** Com o provedor fora do ar, o teste é refeito neste intervalo. */
export const MINUTOS_ENTRE_TESTES_COM_O_PROVEDOR_FORA = 15;
/** O provedor fora do ar só gera aviso depois deste tempo seguido (pergunta D). */
export const MINUTOS_FORA_ATE_AVISAR = 60;
/** Enquanto a conexão estiver caída, o aviso volta neste intervalo. */
export const DIAS_ENTRE_AVISOS_DA_CONEXAO_CAIDA = 3;
