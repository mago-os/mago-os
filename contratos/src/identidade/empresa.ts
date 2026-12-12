/** Empresa: cada empresa só enxerga os próprios dados (Row Level Security, docs/banco/decisoes.md). */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Email, Id, OuNulo, type Problema, Texto } from "../comum.ts";
import { Documento, documentoValido, TipoDeConta } from "./documento.ts";
import { FusoHorario, Idioma } from "./pessoa.ts";

export const SITUACOES_EMPRESA = ["ativa", "suspensa"] as const;

/** ativa: funciona normalmente. suspensa: ninguém da empresa entra (planos e cobrança ficam para a Fase 2). */
export const SituacaoEmpresa = Type.Enum(SITUACOES_EMPRESA, {
  description: "ativa: funciona normalmente. suspensa: ninguém da empresa entra.",
});

/** Telefone de contato, com DDI opcional (ex.: +55 11 91234-5678). */
function Telefone() {
  return Type.String({ pattern: "^\\+?[0-9 ()-]{8,25}$", description: "Telefone de contato." });
}

/** O e-mail da empresa para os clientes (M10-13): a resposta dos e-mails ao cliente vai para ele. */
function EmailDaEmpresa() {
  return Type.String({
    ...Email,
    description:
      "E-mail da empresa para os clientes: as respostas aos e-mails de venda e de cobrança chegam nele.",
  });
}

export const Empresa = Type.Object(
  {
    id: Id,
    nome: Texto(200, "Nome da empresa como aparece no sistema."),
    tipo: OuNulo(TipoDeConta),
    documento: OuNulo(Documento),
    nomeLegal: OuNulo(Texto(200, "Razão social (CNPJ) ou nome completo (CPF).")),
    fusoHorario: FusoHorario,
    idioma: Idioma,
    telefone: OuNulo(Telefone()),
    situacao: SituacaoEmpresa,
    criadaEm: DataHora,
    atualizadaEm: DataHora,
  },
  {
    additionalProperties: false,
    description:
      "Conta que usa o Mago OS: uma empresa (CNPJ) ou uma pessoa física (CPF). As contas criadas antes da M1-11 podem estar sem documento.",
  },
);
export type Empresa = Static<typeof Empresa>;

export function conferirEmpresa(valor: unknown) {
  return conferir(Empresa, valor);
}

/** O que o Dono informa para convidar uma conta nova (M1-11): o nome e o e-mail de quem vai criá-la. */
export const PedidoDeConviteDeEmpresa = Type.Object(
  {
    nome: Texto(200, "Nome do responsável pela conta nova."),
    email: Email,
  },
  { additionalProperties: false },
);
export type PedidoDeConviteDeEmpresa = Static<typeof PedidoDeConviteDeEmpresa>;

export function conferirPedidoDeConviteDeEmpresa(valor: unknown) {
  return conferir(PedidoDeConviteDeEmpresa, valor);
}

/**
 * O que o responsável preenche ao abrir o link. Obrigatórios só o nome de exibição e o fuso (ajuste do Sandro em
 * 17/11/2026): tipo, documento, nome legal e telefone podem ficar para depois. Tipo e documento andam juntos, e o
 * documento entra normalizado (normalizarDocumento) e conferido pelos dígitos.
 */
export const PedidoDeNovaEmpresa = Type.Object(
  {
    tipo: OuNulo(TipoDeConta),
    documento: OuNulo(Documento),
    nomeLegal: OuNulo(Texto(200, "Razão social (CNPJ) ou nome completo (CPF).")),
    nome: Texto(200, "Nome de exibição no Mago OS."),
    fusoHorario: FusoHorario,
    idioma: Idioma,
    telefone: OuNulo(Telefone()),
  },
  { additionalProperties: false },
);
export type PedidoDeNovaEmpresa = Static<typeof PedidoDeNovaEmpresa>;

/** Tipo e documento andam juntos, e o documento é conferido pelos dígitos. */
function regraDoDocumento(p: Pick<PedidoDeNovaEmpresa, "tipo" | "documento">): Problema[] {
  if (p.documento === null)
    return p.tipo === null
      ? []
      : [{ caminho: "/documento", mensagem: "informe o documento do tipo escolhido" }];
  if (p.tipo === null) return [{ caminho: "/tipo", mensagem: "diga se o documento é CNPJ ou CPF" }];
  if (p.tipo === "pf" && p.documento.length !== 11)
    return [{ caminho: "/documento", mensagem: "pessoa física usa CPF (11 dígitos)" }];
  if (p.tipo === "pj" && p.documento.length !== 14)
    return [{ caminho: "/documento", mensagem: "empresa usa CNPJ (14 caracteres)" }];
  if (!documentoValido(p.tipo, p.documento))
    return [{ caminho: "/documento", mensagem: p.tipo === "pf" ? "CPF inválido" : "CNPJ inválido" }];
  return [];
}

export function conferirPedidoDeNovaEmpresa(valor: unknown) {
  return conferir(PedidoDeNovaEmpresa, valor, [regraDoDocumento]);
}

/**
 * Dados da empresa (M3-11): o administrador vê e muda os dados da conta pela tela "Dados da empresa". São os mesmos
 * campos e as mesmas regras do cadastro da conta nova (tipo e documento juntos, documento conferido pelos dígitos).
 * Mudar o documento pede o segundo fator de novo, como as outras ações perigosas. O fuso passa a valer para a
 * recorrência e os prazos. O e-mail da empresa (M10-13) recebe as respostas dos e-mails ao cliente; sem ele no pedido
 * (tela de uma versão anterior), fica o que já estava.
 */
export const PedidoDeDadosDaEmpresa = Type.Object(
  {
    ...PedidoDeNovaEmpresa.properties,
    email: Type.Optional(OuNulo(EmailDaEmpresa())),
  },
  { additionalProperties: false },
);
export type PedidoDeDadosDaEmpresa = Static<typeof PedidoDeDadosDaEmpresa>;

export function conferirPedidoDeDadosDaEmpresa(valor: unknown) {
  return conferir(PedidoDeDadosDaEmpresa, valor, [regraDoDocumento]);
}

/**
 * O que a tela mostra. Quem não é administrador vê o CPF mascarado (o CNPJ é público e aparece inteiro); só o
 * administrador pode mudar.
 */
export const DadosDaEmpresa = Type.Object(
  {
    nome: Texto(200, "Nome de exibição no Mago OS."),
    tipo: OuNulo(TipoDeConta),
    documento: OuNulo(
      Type.String({ maxLength: 20, description: "CNPJ, ou CPF (mascarado para quem não administra)." }),
    ),
    nomeLegal: OuNulo(Texto(200, "Razão social (CNPJ) ou nome completo (CPF).")),
    fusoHorario: FusoHorario,
    idioma: Idioma,
    telefone: OuNulo(Telefone()),
    email: OuNulo(EmailDaEmpresa()),
    podeEditar: Type.Boolean({ description: "Quem pede pode mudar os dados." }),
  },
  { additionalProperties: false },
);
export type DadosDaEmpresa = Static<typeof DadosDaEmpresa>;

/**
 * Marca da empresa no canto do menu (M9-02, decisão 0070). O logo é uma imagem quadrada em PNG, JPG ou WebP, de até
 * 1 MB, conferida pelo antivírus antes de ser guardada. SVG fica de fora: pode carregar código. Sem logo, a tela
 * mostra as iniciais do nome.
 */
export const TIPOS_DE_LOGO = ["image/png", "image/jpeg", "image/webp"] as const;
export const TipoDeLogo = Type.Enum(TIPOS_DE_LOGO, { description: "Formato da imagem do logo." });
export type TipoDeLogo = Static<typeof TipoDeLogo>;
/** Tamanho máximo do arquivo do logo, em bytes (1 MB). */
export const TAMANHO_MAXIMO_DO_LOGO = 1_048_576;

/** Os ícones que o administrador pode escolher para o botão "Falar com o mago" (o padrão é o próprio Mago). */
export const ICONES_DO_BOTAO_DO_MAGO = [
  "mago",
  "brilho",
  "conversa",
  "robo",
  "varinha",
  "fone",
  "lampada",
] as const;
export const IconeDoBotaoDoMago = Type.Enum(ICONES_DO_BOTAO_DO_MAGO, {
  description: "Ícone do botão de falar com o coordenador.",
});
export type IconeDoBotaoDoMago = Static<typeof IconeDoBotaoDoMago>;

/** Texto padrão do botão, quando a empresa não escolheu outro. */
export const TEXTO_PADRAO_DO_BOTAO_DO_MAGO = "Falar com o mago";

/**
 * O botão "Falar com o mago" da empresa: o texto (até 30 caracteres; nulo = o padrão) e o ícone. Só o administrador
 * muda, nos Dados da empresa.
 */
export const BotaoDoMago = Type.Object(
  {
    texto: OuNulo(
      Type.String({ minLength: 1, maxLength: 30, description: "Texto do botão; nulo usa o padrão." }),
    ),
    icone: IconeDoBotaoDoMago,
  },
  { additionalProperties: false },
);
export type BotaoDoMago = Static<typeof BotaoDoMago>;

export function conferirBotaoDoMago(valor: unknown) {
  return conferir(BotaoDoMago, valor, [
    (b): Problema[] =>
      b.texto !== null && b.texto.trim() === ""
        ? [{ caminho: "/texto", mensagem: "escreva o texto do botão ou deixe o padrão" }]
        : [],
  ]);
}

/**
 * Uma empresa na lista do canto do menu (M9-02): o que a pessoa vê de cada empresa onde tem vínculo, com o número do
 * que espera nela (M7-05), a versão do logo (para o navegador guardar a imagem; nulo = sem logo) e o botão do mago.
 */
export const EmpresaDaPessoa = Type.Object(
  {
    id: Id,
    nome: Texto(200, "Nome da empresa como aparece no sistema."),
    perfil: Type.String({ description: "Perfil da pessoa nesta empresa." }),
    area: OuNulo(Type.String()),
    ativa: Type.Boolean({ description: "É a empresa aberta nesta sessão." }),
    avisos: Type.Integer({ minimum: 0 }),
    aprovacoes: Type.Integer({ minimum: 0 }),
    logo: OuNulo(
      Type.String({
        maxLength: 64,
        description: "Versão do logo (impressão digital curta); nulo = sem logo.",
      }),
    ),
    botaoDoMago: BotaoDoMago,
  },
  { additionalProperties: false },
);
export type EmpresaDaPessoa = Static<typeof EmpresaDaPessoa>;
