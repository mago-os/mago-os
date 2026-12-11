/**
 * Gateway de pagamento falso (M10-04), para os testes: imita o Asaas sem rede. A chave que começa com "errada" é
 * recusada; com "foraDoAr" ligado, tudo falha como se o gateway não respondesse. Guarda o que foi pedido (endereços
 * dos avisos com o token, clientes, cobranças, assinaturas) para o teste conferir e mandar avisos à rota pública.
 */
import type {
  ClienteNoGateway,
  CobrancaNoGateway,
  CobrancaParaOGateway,
  ConectorDePagamentos,
  GatewayDePagamento,
  LinkParaOGateway,
} from "@mago-os/contratos";
import { ErroDoGateway, lerAvisoDoAsaas } from "./asaas.ts";
import type { FabricaDeConectores } from "./pagamentos.ts";

export interface GatewayFalso {
  conectores: FabricaDeConectores;
  /** Os cadastros de avisos ativos, por id (com a chave que cadastrou). */
  avisos: Map<string, { endereco: string; token: string; email: string; chave: string; ambiente: string }>;
  clientes: { id: string; nome: string; notificacoes: boolean; chave: string }[];
  cobrancas: Map<string, CobrancaNoGateway>;
  assinaturas: string[];
  /** Saldo que o gateway responde, em centavos. */
  saldoCentavos: number;
  foraDoAr: boolean;
  /** Os links de pagamento avulsos, por id. */
  links: Map<string, LinkParaOGateway & { ativo: boolean }>;
  /** Clientes que o gateway criou sozinho (quem pagou um link), por id. */
  clientesDeFora: Map<string, ClienteNoGateway>;
  /** O que o Mago OS mandou em cada cobrança (juros, multa, desconto, referência). */
  cobrancasPedidas: CobrancaParaOGateway[];
  /** A fila dos avisos parou no gateway (muitas falhas na entrega). */
  avisosInterrompidos: boolean;
  /** Os pedidos, na ordem (método e caminho, como no Asaas). */
  pedidos: string[];
}

export function gatewayFalso(): GatewayFalso {
  let n = 0;
  const g: GatewayFalso = {
    avisos: new Map(),
    clientes: [],
    cobrancas: new Map(),
    assinaturas: [],
    saldoCentavos: 123_456,
    foraDoAr: false,
    links: new Map(),
    clientesDeFora: new Map(),
    cobrancasPedidas: [],
    avisosInterrompidos: false,
    pedidos: [],
    conectores: (gateway: GatewayDePagamento, ambiente, chave): ConectorDePagamentos => {
      const conferir = (pedido: string) => {
        g.pedidos.push(pedido);
        if (g.foraDoAr) throw new ErroDoGateway("O Asaas não respondeu. Tente de novo em alguns minutos.");
        if (chave.startsWith("errada"))
          throw new ErroDoGateway(
            "O Asaas não aceitou a chave. Confira se ela é do ambiente escolhido (a chave de testes não vale em produção).",
          );
      };
      return {
        gateway,
        async conferirConexao() {
          conferir("GET /finance/balance");
          return { saldoCentavos: g.saldoCentavos };
        },
        async cadastrarAvisos(endereco, token, email) {
          conferir("POST /webhooks");
          const id = `wh_${++n}`;
          g.avisos.set(id, { endereco, token, email, chave, ambiente });
          return { id };
        },
        async descadastrarAvisos(id) {
          conferir(`DELETE /webhooks/${id}`);
          const a = g.avisos.get(id);
          if (!a || a.chave !== chave) throw new ErroDoGateway("O Asaas não achou o que foi pedido.");
          g.avisos.delete(id);
        },
        async situacaoDosAvisos(id) {
          conferir(`GET /webhooks/${id}`);
          const a = g.avisos.get(id);
          return a ? { ligado: true, interrompido: g.avisosInterrompidos } : null;
        },
        async criarCliente(c) {
          conferir("POST /customers");
          const id = `cus_${++n}`;
          g.clientes.push({ id, nome: c.nome, notificacoes: c.notificacoes, chave });
          return { id };
        },
        async criarCobranca(c) {
          conferir("POST /payments");
          const cobranca: CobrancaNoGateway = {
            id: `pay_${++n}`,
            situacao: "gerada",
            valorCentavos: c.valorCentavos,
            liquidoCentavos: null,
            vencimento: c.vencimento,
            pagoEm: null,
            forma: c.forma,
            referencia: c.referencia,
            link: `https://sandbox.asaas.invalid/i/${n}`,
            boleto: null,
          };
          g.cobrancas.set(cobranca.id, cobranca);
          g.cobrancasPedidas.push(c);
          return cobranca;
        },
        async consultarCobranca(id) {
          conferir(`GET /payments/${id}`);
          return g.cobrancas.get(id) ?? null;
        },
        async cancelarCobranca(id) {
          conferir(`DELETE /payments/${id}`);
          const c = g.cobrancas.get(id);
          if (c) c.situacao = "cancelada";
        },
        async criarAssinatura() {
          conferir("POST /subscriptions");
          const id = `sub_${++n}`;
          g.assinaturas.push(id);
          return { id };
        },
        async criarLinkDePagamento(l) {
          conferir("POST /paymentLinks");
          const id = `lnk_${++n}`;
          g.links.set(id, { ...l, ativo: true });
          return { id, url: `https://sandbox.asaas.invalid/c/${id}` };
        },
        async removerLinkDePagamento(id) {
          conferir(`DELETE /paymentLinks/${id}`);
          const l = g.links.get(id);
          if (l) l.ativo = false;
        },
        async consultarCliente(id) {
          conferir(`GET /customers/${id}`);
          return g.clientesDeFora.get(id) ?? null;
        },
        lerAviso: lerAvisoDoAsaas,
      };
    },
  };
  return g;
}
