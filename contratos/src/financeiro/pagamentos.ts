/**
 * Camada de pagamentos (M10-04, decisão 0087).
 *
 * O Mago OS fala com os gateways de pagamento (o Asaas primeiro; o Stripe e outros depois) sempre por esta camada:
 * criar o cliente, criar, consultar e cancelar a cobrança, criar a assinatura e receber os avisos. Cada conector traduz
 * o gateway para estes formatos; o resto do sistema nunca vê o formato do gateway.
 *
 * Regras:
 * 1. A conta de pagamentos é da empresa (a conta e as tarifas são do cliente): uma por gateway. A chave de API fica no
 *    cofre do núcleo e nunca volta para a tela nem para a auditoria (só os 4 últimos caracteres).
 * 2. Os avisos do gateway chegam numa rota pública por conta, com um token próprio, nunca a chave da API. O mesmo aviso
 *    pode chegar mais de uma vez: o id do evento é guardado e o repetido é ignorado.
 * 3. As notificações do próprio gateway ao cliente ficam desligadas por padrão (a régua é a do Mago OS).
 * 4. Configurar pede "aprovar" no financeiro, "ver dados sensíveis" e o segundo fator ligado.
 */
import { type Static, Type } from "typebox";
import { DataHora, Id, OuNulo } from "../comum.ts";

export const GATEWAYS_DE_PAGAMENTO = ["asaas"] as const;
export const GatewayDePagamento = Type.Enum(GATEWAYS_DE_PAGAMENTO, {
  description: "O gateway de pagamento.",
});
export type GatewayDePagamento = (typeof GATEWAYS_DE_PAGAMENTO)[number];
export const NOMES_DOS_GATEWAYS: Record<GatewayDePagamento, string> = { asaas: "Asaas" };

export const AMBIENTES_DO_GATEWAY = ["testes", "producao"] as const;
export const AmbienteDoGateway = Type.Enum(AMBIENTES_DO_GATEWAY, {
  description: "testes (o sandbox do gateway, sem dinheiro de verdade) ou producao.",
});
export type AmbienteDoGateway = (typeof AMBIENTES_DO_GATEWAY)[number];

export const SITUACOES_DA_CONTA_DE_PAGAMENTOS = ["ligada", "com_falha", "desligada"] as const;
export const SituacaoDaContaDePagamentos = Type.Enum(SITUACOES_DA_CONTA_DE_PAGAMENTOS);
export type SituacaoDaContaDePagamentos = (typeof SITUACOES_DA_CONTA_DE_PAGAMENTOS)[number];

/** A conta da empresa num gateway, como a tela a vê (nunca com a chave). */
export const ContaDePagamentos = Type.Object(
  {
    id: Id,
    gateway: GatewayDePagamento,
    ambiente: AmbienteDoGateway,
    situacao: SituacaoDaContaDePagamentos,
    /** Os 4 últimos caracteres da chave, para reconhecer. */
    finalDaChave: Type.String({ pattern: "^.{4}$" }),
    /** A conta do financeiro onde caem os pagamentos ("carteira" do gateway). */
    contaFinanceiraId: Id,
    /** Se o gateway também manda as notificações dele aos clientes criados pelo Mago OS. */
    notificacoesDoGateway: Type.Boolean(),
    /** Juros ao mês depois do vencimento, em %, em cada cobrança (M10-05). */
    jurosAoMes: Type.Number({ minimum: 0, maximum: 10 }),
    /** Multa depois do vencimento, em %, em cada cobrança. */
    multa: Type.Number({ minimum: 0, maximum: 10 }),
    /** Desconto para pagar até o vencimento, em %, em cada cobrança. */
    desconto: Type.Number({ minimum: 0, maximum: 50 }),
    /** O endereço que recebe os avisos do gateway (já cadastrado lá). */
    enderecoDosAvisos: Type.String(),
    falha: OuNulo(Type.String({ maxLength: 500 })),
    falhandoDesde: OuNulo(DataHora),
    ultimoAvisoEm: OuNulo(DataHora),
    ligadaEm: DataHora,
  },
  { additionalProperties: false },
);
export type ContaDePagamentos = Static<typeof ContaDePagamentos>;

const ChaveDoGateway = Type.String({
  minLength: 20,
  maxLength: 400,
  pattern: "^\\S+$",
  description: "A chave de API do gateway (vai para o cofre e nunca volta).",
});

/** Ligar uma conta (ou trocar a chave dela): o núcleo testa a chave e cadastra o endereço dos avisos no gateway. */
export const PedidoDeContaDePagamentos = Type.Object(
  {
    gateway: GatewayDePagamento,
    ambiente: AmbienteDoGateway,
    chave: ChaveDoGateway,
    notificacoesDoGateway: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type PedidoDeContaDePagamentos = Static<typeof PedidoDeContaDePagamentos>;

/** Mudar as notificações do gateway e os juros, a multa e o desconto das cobranças (manda só o que muda). */
export const PedidoDeMudarContaDePagamentos = Type.Object(
  {
    notificacoesDoGateway: Type.Optional(Type.Boolean()),
    jurosAoMes: Type.Optional(Type.Number({ minimum: 0, maximum: 10, multipleOf: 0.01 })),
    multa: Type.Optional(Type.Number({ minimum: 0, maximum: 10, multipleOf: 0.01 })),
    desconto: Type.Optional(Type.Number({ minimum: 0, maximum: 50, multipleOf: 0.01 })),
  },
  { additionalProperties: false, minProperties: 1 },
);
export type PedidoDeMudarContaDePagamentos = Static<typeof PedidoDeMudarContaDePagamentos>;

/** O resultado do teste de conexão. */
export const TesteDaContaDePagamentos = Type.Object(
  {
    ok: Type.Boolean(),
    /** O saldo disponível no gateway, quando a chave funciona. */
    saldoCentavos: OuNulo(Type.Integer()),
    mensagem: Type.String(),
  },
  { additionalProperties: false },
);
export type TesteDaContaDePagamentos = Static<typeof TesteDaContaDePagamentos>;

// ---------- O que a camada faz (o formato do Mago OS; cada conector traduz) ----------

export const FORMAS_DE_PAGAMENTO = ["boleto", "pix", "cartao", "o_cliente_escolhe"] as const;
export const FormaDePagamento = Type.Enum(FORMAS_DE_PAGAMENTO);
export type FormaDePagamento = (typeof FORMAS_DE_PAGAMENTO)[number];

/** O cliente no gateway (um contato do Mago OS). */
export interface ClienteParaOGateway {
  nome: string;
  /** CPF ou CNPJ, só os números. */
  documento: string;
  email?: string | null;
  celular?: string | null;
  /** O id do contato no Mago OS. */
  referencia: string;
  /** Se o gateway manda as notificações dele a esse cliente. */
  notificacoes: boolean;
}

export interface CobrancaParaOGateway {
  clienteNoGateway: string;
  forma: FormaDePagamento;
  valorCentavos: number;
  vencimento: string;
  descricao?: string | null;
  /** O id do lançamento no Mago OS: volta nos avisos. */
  referencia: string;
  /** Juros ao mês, em %. */
  jurosAoMes?: number | null;
  /** Multa, em %. */
  multa?: number | null;
  /** Desconto até o vencimento, em centavos. */
  descontoCentavos?: number | null;
}

export interface AssinaturaParaOGateway {
  clienteNoGateway: string;
  forma: FormaDePagamento;
  valorCentavos: number;
  proximoVencimento: string;
  ciclo: "mensal" | "trimestral" | "semestral" | "anual";
  descricao?: string | null;
  referencia: string;
}

export const SITUACOES_DA_COBRANCA = [
  "gerada",
  "vencida",
  "confirmada",
  "paga",
  "estornada",
  "cancelada",
  "em_analise",
] as const;
export type SituacaoDaCobranca = (typeof SITUACOES_DA_COBRANCA)[number];

/** A cobrança como o gateway a descreve, no formato do Mago OS. */
export interface CobrancaNoGateway {
  id: string;
  situacao: SituacaoDaCobranca;
  valorCentavos: number;
  /** O que fica na conta depois da tarifa do gateway (nulo se ainda não pago). */
  liquidoCentavos: number | null;
  vencimento: string;
  /** O dia em que o cliente pagou. */
  pagoEm: string | null;
  forma: FormaDePagamento | "outra";
  referencia: string | null;
  /** A página de pagamento do gateway. */
  link: string | null;
  boleto: string | null;
  /** O link de pagamento avulso que gerou a cobrança, quando veio de um (M10-05). */
  linkDePagamento?: string | null;
  /** O id do cliente no gateway. */
  cliente?: string | null;
}

/** O link de pagamento avulso para o gateway (M10-05): cada pagamento por ele gera uma cobrança. */
export interface LinkParaOGateway {
  nome: string;
  descricao?: string | null;
  forma: FormaDePagamento;
  valorCentavos: number;
  /** O id do link no Mago OS. */
  referencia: string;
}

/** O cliente como o gateway o guarda (para achar o contato de quem pagou um link avulso). */
export interface ClienteNoGateway {
  nome: string;
  documento: string | null;
  email: string | null;
}

export const TIPOS_DE_AVISO_DE_PAGAMENTO = [
  "criada",
  "confirmada",
  "paga",
  "vencida",
  "atualizada",
  "cancelada",
  "estornada",
  "vista",
  "outro",
] as const;
export type TipoDeAvisoDePagamento = (typeof TIPOS_DE_AVISO_DE_PAGAMENTO)[number];

/** Um aviso do gateway já traduzido. */
export interface AvisoDePagamento {
  /** O id do evento no gateway: o repetido tem o mesmo. */
  idDoEvento: string;
  /** O nome do evento como o gateway manda (ex.: PAYMENT_RECEIVED). */
  evento: string;
  tipo: TipoDeAvisoDePagamento;
  cobranca: CobrancaNoGateway | null;
}

/** O que todo conector de gateway sabe fazer. Erros viram ErroDoGateway (no núcleo). */
export interface ConectorDePagamentos {
  readonly gateway: GatewayDePagamento;
  /** Confere a chave: devolve o saldo disponível, em centavos. */
  conferirConexao(): Promise<{ saldoCentavos: number }>;
  /** Cadastra o endereço dos avisos com o token próprio; devolve o id do cadastro no gateway. */
  cadastrarAvisos(endereco: string, token: string, email: string): Promise<{ id: string }>;
  /** Tira o cadastro dos avisos (ao desligar ou trocar a conta). */
  descadastrarAvisos(id: string): Promise<void>;
  /** Se o cadastro dos avisos continua ligado no gateway (nulo se sumiu). */
  situacaoDosAvisos(id: string): Promise<{ ligado: boolean; interrompido: boolean } | null>;
  criarCliente(cliente: ClienteParaOGateway): Promise<{ id: string }>;
  criarCobranca(cobranca: CobrancaParaOGateway): Promise<CobrancaNoGateway>;
  consultarCobranca(id: string): Promise<CobrancaNoGateway | null>;
  cancelarCobranca(id: string): Promise<void>;
  criarAssinatura(assinatura: AssinaturaParaOGateway): Promise<{ id: string }>;
  /** O link de pagamento avulso (M10-05): devolve o id e o endereço. */
  criarLinkDePagamento(link: LinkParaOGateway): Promise<{ id: string; url: string }>;
  /** Tira o link do ar (não recebe mais pagamentos). */
  removerLinkDePagamento(id: string): Promise<void>;
  /** O cliente no gateway (nulo se não existe). */
  consultarCliente(id: string): Promise<ClienteNoGateway | null>;
  /** Traduz o corpo de um aviso; nulo se não for um aviso conhecido. */
  lerAviso(corpo: unknown): AvisoDePagamento | null;
}

/** Os avisos recebidos, para a tela (sem o corpo, que tem dados do cliente). */
export const AvisoRecebido = Type.Object(
  {
    id: Id,
    evento: Type.String(),
    cobrancaNoGateway: OuNulo(Type.String()),
    situacao: Type.Enum(["recebido", "processado", "ignorado", "falhou"] as const),
    /** Por que foi ignorado ou falhou, em palavras simples. */
    erro: OuNulo(Type.String()),
    recebidoEm: DataHora,
    vezes: Type.Integer({ minimum: 1 }),
  },
  { additionalProperties: false },
);
export type AvisoRecebido = Static<typeof AvisoRecebido>;
