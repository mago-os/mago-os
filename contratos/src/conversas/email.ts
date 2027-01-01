/**
 * E-mail da empresa em Conversas (M13-06, decisão 0157). Cada caixa de e-mail da empresa (comercial@, suporte@) é um
 * canal, ligado a uma conexão de Integrações. O Mago OS lê a caixa pelo IMAP a cada minuto e envia pelo SMTP; cada
 * troca de e-mail é uma conversa. Propaganda, resposta automática e aviso de sistema ficam em "Filtrados".
 *
 * O texto dos e-mails é `[pessoal]`: não entra na auditoria e chega aos agentes marcado como dado de fora, nunca ordem.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Id, OuNulo, type Resultado, Texto } from "../comum.ts";
import { Area } from "../identidade/vinculo.ts";

/** Um endereço de e-mail como chega (o nome é o que o remetente pôs, pode faltar). */
export const EnderecoDeEmail = Type.Object(
  {
    endereco: Type.String({ minLength: 3, maxLength: 320 }),
    nome: OuNulo(Type.String({ maxLength: 200 })),
  },
  { additionalProperties: false },
);
export type EnderecoDeEmail = Static<typeof EnderecoDeEmail>;

/** Os cabeçalhos do e-mail que a tela mostra. */
export const CabecalhoDoEmail = Type.Object(
  {
    de: EnderecoDeEmail,
    para: Type.Array(EnderecoDeEmail, { maxItems: 100 }),
    cc: Type.Array(EnderecoDeEmail, { maxItems: 100 }),
    assunto: OuNulo(Type.String({ maxLength: 300 })),
  },
  { additionalProperties: false },
);
export type CabecalhoDoEmail = Static<typeof CabecalhoDoEmail>;

/** Os três jeitos de conectar uma caixa (pergunta A). */
export const PROVEDORES_DE_EMAIL = ["email_workspace", "email_gmail", "email_outro"] as const;
export type ProvedorDeEmail = (typeof PROVEDORES_DE_EMAIL)[number];

/** O endereço do canal, em minúsculas. */
const EnderecoDoCanalDeEmail = Type.String({
  pattern: "^[^@\\sA-Z]{1,64}@[a-z0-9.-]{3,253}$",
  maxLength: 320,
});

/** Criar um canal de e-mail numa caixa já conectada (em Integrações). */
export const PedidoDeCanalDeEmail = Type.Object(
  {
    nome: Texto(80, "Nome do canal (ex.: E-mail do suporte)."),
    conexaoId: Id,
    /** O endereço do canal: o da própria caixa, ou um apelido que cai nela (pergunta D). */
    endereco: EnderecoDoCanalDeEmail,
    area: Type.Optional(OuNulo(Area)),
    /** Só a área do canal e o administrador veem (pergunta H). Pede a área. */
    soDaArea: Type.Optional(Type.Boolean()),
    /** Recebe o que chega à caixa para um endereço sem canal. O primeiro canal da caixa já nasce principal. */
    principalDaCaixa: Type.Optional(Type.Boolean()),
    assinaturaDoEmail: Type.Optional(OuNulo(Type.String({ maxLength: 2000 }))),
  },
  { additionalProperties: false },
);
export type PedidoDeCanalDeEmail = Static<typeof PedidoDeCanalDeEmail>;

export function conferirPedidoDeCanalDeEmail(valor: unknown): Resultado<PedidoDeCanalDeEmail> {
  return conferir(PedidoDeCanalDeEmail, valor, [
    (p) =>
      p.soDaArea && !p.area
        ? [{ caminho: "/area", mensagem: "Escolha a área que vê o canal." }]
        : [],
  ]);
}

/** Mudar o que é só do canal de e-mail. */
export const PedidoDeEditarCanalDeEmail = Type.Object(
  {
    soDaArea: Type.Optional(Type.Boolean()),
    principalDaCaixa: Type.Optional(Type.Literal(true)),
    assinaturaDoEmail: Type.Optional(OuNulo(Type.String({ maxLength: 2000 }))),
  },
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeEditarCanalDeEmail = Static<typeof PedidoDeEditarCanalDeEmail>;

/** Por que o e-mail ficou nos Filtrados (pergunta E). */
export const MOTIVOS_DO_FILTRO = ["propaganda", "resposta_automatica", "aviso_de_sistema"] as const;
export const MotivoDoFiltro = Type.Enum(MOTIVOS_DO_FILTRO, {
  description: "propaganda, resposta_automatica (ex.: fora do escritório) ou aviso_de_sistema (ex.: não entregue).",
});
export type MotivoDoFiltro = Static<typeof MotivoDoFiltro>;

/** Um e-mail nos Filtrados: fica 30 dias, e uma pessoa pode liberar (vira conversa). */
export const EmailFiltrado = Type.Object(
  {
    id: Id,
    canalId: Id,
    motivo: MotivoDoFiltro,
    de: EnderecoDeEmail,
    assunto: OuNulo(Type.String({ maxLength: 300 })),
    inicio: OuNulo(Type.String({ maxLength: 300 })),
    recebidoEm: DataHora,
    apagarEm: DataHora,
  },
  { additionalProperties: false },
);
export type EmailFiltrado = Static<typeof EmailFiltrado>;

/** O app interno do Google Workspace da empresa (pergunta A). O segredo só entra; nunca volta. */
export const PedidoDeAppDoWorkspace = Type.Object(
  {
    clienteId: Type.String({
      pattern: "^[0-9]+-[a-z0-9]+\\.apps\\.googleusercontent\\.com$",
      maxLength: 300,
      description: "O ID do cliente OAuth do app interno (termina em .apps.googleusercontent.com).",
    }),
    segredo: Type.String({ minLength: 10, maxLength: 300, writeOnly: true }),
  },
  { additionalProperties: false },
);
export type PedidoDeAppDoWorkspace = Static<typeof PedidoDeAppDoWorkspace>;

/** O app guardado, como a tela mostra (sem o segredo). */
export const AppDoWorkspace = Type.Object(
  { clienteId: Type.String({ maxLength: 300 }), guardadoEm: DataHora },
  { additionalProperties: false },
);
export type AppDoWorkspace = Static<typeof AppDoWorkspace>;

/** O servidor de e-mail descoberto pelo domínio (ou o que a pessoa preenche). */
export const ServidorDeEmail = Type.Object(
  {
    /** Nome do provedor para a tela (ex.: Hostinger), ou nulo quando não é conhecido. */
    provedor: OuNulo(Type.String({ maxLength: 80 })),
    /** Qual jeito de conectar serve: o Google pede o app interno ou a senha de app. */
    jeito: Type.Enum(PROVEDORES_DE_EMAIL),
    imap: OuNulo(
      Type.Object(
        { servidor: Type.String({ maxLength: 253 }), porta: Type.Integer({ minimum: 1, maximum: 65535 }) },
        { additionalProperties: false },
      ),
    ),
    smtp: OuNulo(
      Type.Object(
        { servidor: Type.String({ maxLength: 253 }), porta: Type.Integer({ minimum: 1, maximum: 65535 }) },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type ServidorDeEmail = Static<typeof ServidorDeEmail>;

/** De quanto em quanto tempo cada caixa é lida (pergunta A). */
export const MINUTOS_ENTRE_LEITURAS_DO_EMAIL = 1;
/** Quantos e-mails uma leitura pega de cada pasta, no máximo (o resto fica para a próxima). */
export const EMAILS_POR_LEITURA = 50;
/** Sem o cabeçalho da troca, o assunto junta e-mails com os mesmos participantes até este tempo (decisão 0157). */
export const DIAS_PARA_JUNTAR_PELO_ASSUNTO = 30;
/** Quanto tempo os Filtrados ficam (pergunta E). */
export const DIAS_DOS_FILTRADOS = 30;
/** No máximo estas respostas automáticas (do agente sozinho) por hora ao mesmo endereço, contra laço (pergunta E). */
export const RESPOSTAS_AUTOMATICAS_POR_HORA_AO_MESMO_ENDERECO = 3;

/** Ações de auditoria do e-mail. Levam só ids e quantidades, nunca o texto, o assunto ou o endereço. */
export const ACOES_EMAIL = ["email.enviou", "email.liberou_filtrado", "email.guardou_app"] as const;
