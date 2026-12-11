/**
 * Conector do Asaas (M10-04, decisão 0087), API v3. Traduz o Asaas para a camada de pagamentos do Mago OS
 * (ConectorDePagamentos, em @mago-os/contratos); o resto do sistema nunca vê o formato do Asaas.
 *
 * - A chave vai no cabeçalho access_token (não é Bearer), com um User-Agent próprio.
 * - Testes: https://api-sandbox.asaas.com/v3; produção: https://api.asaas.com/v3. A chave de um não vale no outro.
 * - Os avisos (webhook) chegam com o token próprio no cabeçalho asaas-access-token, nunca a chave da API.
 * - Valores: o Asaas usa reais com centavos (number); o Mago OS, centavos inteiros.
 */
import type {
  AmbienteDoGateway,
  AssinaturaParaOGateway,
  AvisoDePagamento,
  CobrancaNoGateway,
  ConectorDePagamentos,
  FormaDePagamento,
  SituacaoDaCobranca,
  TipoDeAvisoDePagamento,
} from "@mago-os/contratos";

/** Erro do gateway: chave recusada, fora do ar ou pedido recusado. A mensagem é simples e vai para a tela. */
export class ErroDoGateway extends Error {}
/** O gateway não achou o que foi pedido (404). */
class NaoAchouNoGateway extends ErroDoGateway {}

export const ENDERECOS_DO_ASAAS: Record<AmbienteDoGateway, string> = {
  testes: "https://api-sandbox.asaas.com/v3",
  producao: "https://api.asaas.com/v3",
};

/** O cabeçalho em que o Asaas manda o token dos avisos. */
export const CABECALHO_DO_TOKEN_DO_ASAAS = "asaas-access-token";

/** Os eventos de cobrança que o Mago OS pede ao Asaas. */
export const EVENTOS_DO_ASAAS = [
  "PAYMENT_CREATED",
  "PAYMENT_UPDATED",
  "PAYMENT_CONFIRMED",
  "PAYMENT_RECEIVED",
  "PAYMENT_OVERDUE",
  "PAYMENT_DELETED",
  "PAYMENT_RESTORED",
  "PAYMENT_REFUNDED",
  "PAYMENT_RECEIVED_IN_CASH_UNDONE",
  "PAYMENT_CHARGEBACK_REQUESTED",
  // M10-05: o cliente abriu a cobrança ou o boleto.
  "PAYMENT_CHECKOUT_VIEWED",
  "PAYMENT_BANK_SLIP_VIEWED",
] as const;

const PARA_O_ASAAS: Record<FormaDePagamento, string> = {
  boleto: "BOLETO",
  pix: "PIX",
  cartao: "CREDIT_CARD",
  o_cliente_escolhe: "UNDEFINED",
};

const CICLOS = {
  mensal: "MONTHLY",
  trimestral: "QUARTERLY",
  semestral: "SEMIANNUALLY",
  anual: "YEARLY",
} as const;

const SITUACOES: Record<string, SituacaoDaCobranca> = {
  PENDING: "gerada",
  OVERDUE: "vencida",
  CONFIRMED: "confirmada",
  RECEIVED: "paga",
  RECEIVED_IN_CASH: "paga",
  DUNNING_RECEIVED: "paga",
  REFUNDED: "estornada",
  CHARGEBACK_REQUESTED: "estornada",
  CHARGEBACK_DISPUTE: "estornada",
  AWAITING_CHARGEBACK_REVERSAL: "estornada",
  AWAITING_RISK_ANALYSIS: "em_analise",
};

const TIPOS_DO_EVENTO: Record<string, TipoDeAvisoDePagamento> = {
  PAYMENT_CREATED: "criada",
  PAYMENT_CONFIRMED: "confirmada",
  PAYMENT_RECEIVED: "paga",
  PAYMENT_OVERDUE: "vencida",
  PAYMENT_UPDATED: "atualizada",
  PAYMENT_RESTORED: "atualizada",
  PAYMENT_RECEIVED_IN_CASH_UNDONE: "atualizada",
  PAYMENT_DELETED: "cancelada",
  PAYMENT_BANK_SLIP_CANCELLED: "cancelada",
  PAYMENT_REFUNDED: "estornada",
  PAYMENT_CHARGEBACK_REQUESTED: "estornada",
  PAYMENT_CHECKOUT_VIEWED: "vista",
  PAYMENT_BANK_SLIP_VIEWED: "vista",
};

const emReais = (centavos: number) => Math.round(centavos) / 100;
const emCentavos = (reais: unknown) => (typeof reais === "number" ? Math.round(reais * 100) : null);
const texto = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
const dia = (v: unknown) => {
  const t = texto(v);
  return t && /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : null;
};

/** A cobrança do Asaas no formato do Mago OS. */
export function cobrancaDoAsaas(p: Record<string, unknown>): CobrancaNoGateway {
  const tipo = String(p.billingType ?? "");
  const forma = (Object.entries(PARA_O_ASAAS).find(([, v]) => v === tipo)?.[0] ?? "outra") as
    | FormaDePagamento
    | "outra";
  const situacao: SituacaoDaCobranca =
    p.deleted === true ? "cancelada" : (SITUACOES[String(p.status ?? "")] ?? "gerada");
  const pagoEm = dia(p.clientPaymentDate) ?? dia(p.paymentDate) ?? dia(p.confirmedDate);
  return {
    id: String(p.id),
    situacao,
    valorCentavos: emCentavos(p.value) ?? 0,
    liquidoCentavos: situacao === "paga" || situacao === "confirmada" ? emCentavos(p.netValue) : null,
    vencimento: dia(p.dueDate) ?? "",
    pagoEm: situacao === "paga" || situacao === "confirmada" ? pagoEm : null,
    forma,
    referencia: texto(p.externalReference),
    link: texto(p.invoiceUrl),
    boleto: texto(p.bankSlipUrl),
    linkDePagamento: texto(p.paymentLink),
    cliente: texto(p.customer),
  };
}

/** Traduz o corpo de um aviso do Asaas; nulo se não for um aviso (sem id ou sem evento). */
export function lerAvisoDoAsaas(corpo: unknown): AvisoDePagamento | null {
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return null;
  const c = corpo as Record<string, unknown>;
  const idDoEvento = texto(c.id);
  const evento = texto(c.event);
  if (!idDoEvento || idDoEvento.length > 100 || !evento || !/^[A-Z0-9_]{1,80}$/.test(evento)) return null;
  const p = c.payment;
  const cobranca =
    p && typeof p === "object" && typeof (p as { id?: unknown }).id === "string"
      ? cobrancaDoAsaas(p as Record<string, unknown>)
      : null;
  return { idDoEvento, evento, tipo: TIPOS_DO_EVENTO[evento] ?? "outro", cobranca };
}

export interface OpcoesDoAsaas {
  ambiente: AmbienteDoGateway;
  chave: string;
  /** Nos testes: o fetch falso. */
  buscar?: typeof fetch;
}

/** A primeira descrição de erro do Asaas ({ errors: [{ code, description }] }). */
function descricaoDoErro(corpo: unknown): string | null {
  const erros = (corpo as { errors?: { description?: unknown }[] } | null)?.errors;
  const d = Array.isArray(erros) ? erros[0]?.description : null;
  return typeof d === "string" && d.trim() !== "" ? d.trim().slice(0, 300) : null;
}

export function criarConectorDoAsaas(o: OpcoesDoAsaas): ConectorDePagamentos {
  const buscar = o.buscar ?? fetch;
  const base = ENDERECOS_DO_ASAAS[o.ambiente];

  async function pedir<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
    let r: Response;
    try {
      r = await buscar(`${base}${caminho}`, {
        method: metodo,
        headers: {
          access_token: o.chave,
          "user-agent": "MagoOS",
          accept: "application/json",
          ...(corpo === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new ErroDoGateway("O Asaas não respondeu. Tente de novo em alguns minutos.");
    }
    const lido: unknown = await r.json().catch(() => null);
    if (r.status === 401)
      throw new ErroDoGateway(
        "O Asaas não aceitou a chave. Confira se ela é do ambiente escolhido (a chave de testes não vale em produção).",
      );
    if (r.status === 404) throw new NaoAchouNoGateway("O Asaas não achou o que foi pedido.");
    if (!r.ok)
      throw new ErroDoGateway(
        descricaoDoErro(lido) ??
          `O Asaas recusou o pedido (erro ${r.status}). Tente de novo em alguns minutos.`,
      );
    return lido as T;
  }

  return {
    gateway: "asaas",
    async conferirConexao() {
      const r = await pedir<{ balance?: unknown }>("GET", "/finance/balance");
      return { saldoCentavos: emCentavos(r?.balance) ?? 0 };
    },
    async cadastrarAvisos(endereco, token, email) {
      const r = await pedir<{ id?: unknown }>("POST", "/webhooks", {
        name: "Mago OS",
        url: endereco,
        email,
        enabled: true,
        interrupted: false,
        apiVersion: 3,
        authToken: token,
        sendType: "SEQUENTIALLY",
        events: EVENTOS_DO_ASAAS,
      });
      if (typeof r?.id !== "string") throw new ErroDoGateway("O Asaas não confirmou o endereço dos avisos.");
      return { id: r.id };
    },
    async descadastrarAvisos(id) {
      await pedir("DELETE", `/webhooks/${encodeURIComponent(id)}`);
    },
    async situacaoDosAvisos(id) {
      try {
        const r = await pedir<{ enabled?: unknown; interrupted?: unknown }>(
          "GET",
          `/webhooks/${encodeURIComponent(id)}`,
        );
        return { ligado: r?.enabled !== false, interrompido: r?.interrupted === true };
      } catch (erro) {
        if (erro instanceof NaoAchouNoGateway) return null;
        throw erro;
      }
    },
    async criarCliente(cliente) {
      const r = await pedir<{ id?: unknown }>("POST", "/customers", {
        name: cliente.nome,
        cpfCnpj: cliente.documento,
        ...(cliente.email ? { email: cliente.email } : {}),
        ...(cliente.celular ? { mobilePhone: cliente.celular } : {}),
        externalReference: cliente.referencia,
        notificationDisabled: !cliente.notificacoes,
      });
      if (typeof r?.id !== "string") throw new ErroDoGateway("O Asaas não devolveu o cliente criado.");
      return { id: r.id };
    },
    async criarCobranca(c) {
      const r = await pedir<Record<string, unknown>>("POST", "/payments", {
        customer: c.clienteNoGateway,
        billingType: PARA_O_ASAAS[c.forma],
        value: emReais(c.valorCentavos),
        dueDate: c.vencimento,
        ...(c.descricao ? { description: c.descricao.slice(0, 500) } : {}),
        externalReference: c.referencia,
        // Sem juros, multa ou desconto, valem os da conta no Asaas (mandar vazio apagaria).
        ...(c.jurosAoMes ? { interest: { value: c.jurosAoMes } } : {}),
        ...(c.multa ? { fine: { value: c.multa, type: "PERCENTAGE" } } : {}),
        ...(c.descontoCentavos
          ? { discount: { value: emReais(c.descontoCentavos), dueDateLimitDays: 0, type: "FIXED" } }
          : {}),
      });
      return cobrancaDoAsaas(r);
    },
    async consultarCobranca(id) {
      try {
        return cobrancaDoAsaas(
          await pedir<Record<string, unknown>>("GET", `/payments/${encodeURIComponent(id)}`),
        );
      } catch (erro) {
        if (erro instanceof NaoAchouNoGateway) return null;
        throw erro;
      }
    },
    async cancelarCobranca(id) {
      await pedir("DELETE", `/payments/${encodeURIComponent(id)}`);
    },
    async criarAssinatura(a: AssinaturaParaOGateway) {
      const r = await pedir<{ id?: unknown }>("POST", "/subscriptions", {
        customer: a.clienteNoGateway,
        billingType: PARA_O_ASAAS[a.forma],
        value: emReais(a.valorCentavos),
        nextDueDate: a.proximoVencimento,
        cycle: CICLOS[a.ciclo],
        ...(a.descricao ? { description: a.descricao.slice(0, 500) } : {}),
        externalReference: a.referencia,
      });
      if (typeof r?.id !== "string") throw new ErroDoGateway("O Asaas não devolveu a assinatura criada.");
      return { id: r.id };
    },
    async criarLinkDePagamento(l) {
      const r = await pedir<{ id?: unknown; url?: unknown }>("POST", "/paymentLinks", {
        name: l.nome.slice(0, 200),
        ...(l.descricao ? { description: l.descricao.slice(0, 500) } : {}),
        billingType: PARA_O_ASAAS[l.forma],
        chargeType: "DETACHED",
        value: emReais(l.valorCentavos),
        // O boleto pode ser pago até 5 dias úteis depois de gerado.
        ...(l.forma === "boleto" || l.forma === "o_cliente_escolhe" ? { dueDateLimitDays: 5 } : {}),
        externalReference: l.referencia,
        notificationEnabled: false,
      });
      if (typeof r?.id !== "string" || typeof r.url !== "string" || !r.url.startsWith("https://"))
        throw new ErroDoGateway("O Asaas não devolveu o link criado.");
      return { id: r.id, url: r.url };
    },
    async removerLinkDePagamento(id) {
      try {
        await pedir("DELETE", `/paymentLinks/${encodeURIComponent(id)}`);
      } catch (erro) {
        if (!(erro instanceof NaoAchouNoGateway)) throw erro;
      }
    },
    async consultarCliente(id) {
      try {
        const r = await pedir<Record<string, unknown>>("GET", `/customers/${encodeURIComponent(id)}`);
        const documento = texto(r?.cpfCnpj)?.replace(/\D/g, "") ?? null;
        return {
          nome: texto(r?.name) ?? "",
          documento: documento && /^([0-9]{11}|[0-9]{14})$/.test(documento) ? documento : null,
          email: texto(r?.email)?.toLowerCase() ?? null,
        };
      } catch (erro) {
        if (erro instanceof NaoAchouNoGateway) return null;
        throw erro;
      }
    },
    lerAviso: lerAvisoDoAsaas,
  };
}
