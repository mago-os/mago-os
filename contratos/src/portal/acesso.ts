/**
 * O acesso do cliente ao portal (M11-07, decisão 0110): o perfil Cliente, separado da equipe. O contato (pessoa) entra
 * sem senha, por um link de uso único mandado por e-mail ou, se a empresa ligar, por um código pelo WhatsApp. A sessão
 * do portal é própria (outro cookie, outra tabela) e não vale nas rotas da equipe.
 *
 * Regras:
 * 1. Cliente do portal não é usuário do plano: não tem vínculo com a empresa, não tem perfil de equipe, não fala com o
 *    coordenador.
 * 2. O endereço é o da central de ajuda (um endereço público por empresa, decisão C da spec), e a cor também. Enquanto
 *    não houver o DNS do portal.osmago.com, a página mora em /portal/<endereço>.
 * 3. O cliente vê o que é dele. Com "vê tudo da organização" (desligado por padrão, decisão D), vê também o das
 *    organizações em que está na ficha.
 * 4. Ação sensível no portal (trocar o e-mail, e depois aprovar entrega e aceitar proposta) pede um código na hora.
 * 5. Dar ou tirar o acesso é de pessoa da equipe, pela ficha do contato: nunca vira ferramenta de agente (alto risco).
 * 6. As respostas públicas não dizem se um e-mail ou um telefone tem acesso (ninguém descobre quem é cliente).
 */
import { type Static, Type } from "typebox";
import { DataHora, Email, Id, OuNulo } from "../comum.ts";
import { Telefone } from "../contatos/contatos.ts";

/** Quanto vale o link de entrar (minutos), o código pelo WhatsApp e o de ação sensível. */
export const MINUTOS_DO_LINK_DO_PORTAL = 15;
export const MINUTOS_DO_CODIGO_DO_PORTAL = 10;
/** Quanto vale o link do convite (horas): o cliente pode demorar para abrir o e-mail. */
export const HORAS_DO_CONVITE_DO_PORTAL = 72;
/** A sessão do cliente: cai depois de 7 dias sem uso e, mesmo em uso, depois de 30. */
export const DIAS_SEM_USO_DA_SESSAO_DO_PORTAL = 7;
export const DIAS_MAXIMOS_DA_SESSAO_DO_PORTAL = 30;
/** No máximo 3 links ou códigos por cliente a cada 15 minutos; 5 tentativas erradas matam o código. */
export const CODIGOS_DO_PORTAL_A_CADA_15_MINUTOS = 3;
export const TENTATIVAS_DO_CODIGO_DO_PORTAL = 5;

export const ORIGENS_DO_ACESSO = ["convite", "chamado", "projeto"] as const;
export const OrigemDoAcesso = Type.Enum(ORIGENS_DO_ACESSO, {
  description: "convite (pela ficha), chamado ou projeto (acesso automático).",
});

/** A configuração do portal (Atendimento > Configurações > Portal do cliente). */
export const ConfiguracaoDoPortal = Type.Object(
  {
    ligado: Type.Boolean({ description: "Se o portal está no ar." }),
    entradaPorWhatsapp: Type.Boolean({
      description: "Se o cliente pode entrar com um código pelo WhatsApp.",
    }),
    acessoAutomatico: Type.Boolean({
      description: "Se o contato que abre um chamado ou entra num projeto ganha o acesso sozinho.",
    }),
    /** As abas do financeiro no portal (M11-10): cada uma nasce desligada. */
    mostraFaturas: Type.Boolean({
      description: "Se o cliente vê as faturas dele (contas a receber com cobrança).",
    }),
    mostraPropostas: Type.Boolean({
      description: "Se o cliente vê as propostas enviadas a ele, com o aceite.",
    }),
    mostraContratos: Type.Boolean({ description: "Se o cliente vê os contratos recorrentes dele." }),
    /** O endereço da central de ajuda (nulo: ainda sem endereço, e o portal não pode ser ligado). */
    endereco: OuNulo(Type.String()),
  },
  { additionalProperties: false },
);
export type ConfiguracaoDoPortal = Static<typeof ConfiguracaoDoPortal>;

/** Mudar a configuração: só o que vier muda. Ligar pede o endereço da central. */
export const PedidoDeConfiguracaoDoPortal = Type.Partial(
  Type.Object(
    {
      ligado: Type.Boolean(),
      entradaPorWhatsapp: Type.Boolean(),
      acessoAutomatico: Type.Boolean(),
      mostraFaturas: Type.Boolean(),
      mostraPropostas: Type.Boolean(),
      mostraContratos: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  { additionalProperties: false },
);
export type PedidoDeConfiguracaoDoPortal = Static<typeof PedidoDeConfiguracaoDoPortal>;

/** O acesso de um contato ao portal, como a ficha mostra. */
export const AcessoAoPortal = Type.Object(
  {
    situacao: Type.Enum(["ativo", "tirado"] as const),
    veTudoDaOrganizacao: Type.Boolean(),
    origem: OrigemDoAcesso,
    criadoEm: DataHora,
    convidadoEm: OuNulo(DataHora),
    ultimoAcessoEm: OuNulo(DataHora),
    tiradoEm: OuNulo(DataHora),
  },
  { additionalProperties: false },
);
export type AcessoAoPortal = Static<typeof AcessoAoPortal>;

/** O que a ficha mostra: o acesso (nulo: nunca teve) e se o portal está no ar. */
export const AcessoDoContatoAoPortal = Type.Object(
  {
    acesso: OuNulo(AcessoAoPortal),
    portalLigado: Type.Boolean(),
    /** O e-mail principal do contato, para onde vai o convite (nulo: sem e-mail, não dá para convidar). */
    email: OuNulo(Email),
  },
  { additionalProperties: false },
);
export type AcessoDoContatoAoPortal = Static<typeof AcessoDoContatoAoPortal>;

/** Convidar (ou mandar o convite de novo): dá o acesso, se ainda não tem, e manda o link por e-mail. */
export const PedidoDeConviteAoPortal = Type.Object(
  { veTudoDaOrganizacao: Type.Optional(Type.Boolean()) },
  { additionalProperties: false },
);
export type PedidoDeConviteAoPortal = Static<typeof PedidoDeConviteAoPortal>;

export const PedidoDeMudarAcessoAoPortal = Type.Object(
  { veTudoDaOrganizacao: Type.Boolean() },
  { additionalProperties: false },
);
export type PedidoDeMudarAcessoAoPortal = Static<typeof PedidoDeMudarAcessoAoPortal>;

// --- A página pública -----------------------------------------------------------------------------------------

/** O que a página de entrada mostra: a marca da empresa e os jeitos de entrar. */
export const PortalPublico = Type.Object(
  {
    empresa: Type.String(),
    cor: Type.String(),
    temLogo: Type.Boolean(),
    entradaPorWhatsapp: Type.Boolean(),
    /** Se a central de ajuda está no ar (o portal mostra o link para ela). */
    centralNoAr: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type PortalPublico = Static<typeof PortalPublico>;

/** Pedir o link de entrar por e-mail. A resposta é sempre a mesma, tenha o e-mail acesso ou não. */
export const PedidoDeLinkDoPortal = Type.Object({ email: Email }, { additionalProperties: false });
export type PedidoDeLinkDoPortal = Static<typeof PedidoDeLinkDoPortal>;

/** Pedir o código de entrar pelo WhatsApp. A resposta é sempre a mesma, tenha o telefone acesso ou não. */
export const PedidoDeCodigoDoPortal = Type.Object({ telefone: Telefone }, { additionalProperties: false });
export type PedidoDeCodigoDoPortal = Static<typeof PedidoDeCodigoDoPortal>;

/** O link do e-mail (o que vem depois do # no endereço). */
export const TokenDoPortal = Type.String({ pattern: "^[A-Za-z0-9_-]{43}$" });

/** Entrar: com o link do e-mail, ou com o telefone e o código do WhatsApp. */
export const PedidoDeEntrarNoPortal = Type.Union([
  Type.Object({ token: TokenDoPortal }, { additionalProperties: false }),
  Type.Object(
    { telefone: Telefone, codigo: Type.String({ pattern: "^[0-9]{6}$" }) },
    { additionalProperties: false },
  ),
]);
export type PedidoDeEntrarNoPortal = Static<typeof PedidoDeEntrarNoPortal>;

/** Quem está no portal (a página mostra o nome e as organizações). */
export const ClienteNoPortal = Type.Object(
  {
    nome: Type.String(),
    email: OuNulo(Email),
    empresa: Type.String(),
    veTudoDaOrganizacao: Type.Boolean(),
    organizacoes: Type.Array(Type.Object({ id: Id, nome: Type.String() }, { additionalProperties: false })),
  },
  { additionalProperties: false },
);
export type ClienteNoPortal = Static<typeof ClienteNoPortal>;

/** Trocar o e-mail: o código vai para o e-mail novo, e só com ele a troca vale. */
export const PedidoDeTrocarEmailNoPortal = Type.Object({ email: Email }, { additionalProperties: false });
export type PedidoDeTrocarEmailNoPortal = Static<typeof PedidoDeTrocarEmailNoPortal>;

export const PedidoDeConfirmarCodigoDoPortal = Type.Object(
  { codigo: Type.String({ pattern: "^[0-9]{6}$" }) },
  { additionalProperties: false },
);
export type PedidoDeConfirmarCodigoDoPortal = Static<typeof PedidoDeConfirmarCodigoDoPortal>;
