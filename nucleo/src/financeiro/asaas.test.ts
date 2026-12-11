import { describe, expect, it } from "vitest";
import { criarConectorDoAsaas, ErroDoGateway, EVENTOS_DO_ASAAS, lerAvisoDoAsaas } from "./asaas.ts";

interface Pedido {
  url: string;
  metodo: string;
  cabecalhos: Record<string, string>;
  corpo: unknown;
}

function fetchFalso(respostas: { status: number; corpo: unknown }[]) {
  const pedidos: Pedido[] = [];
  const buscar = (async (url: string, init: RequestInit) => {
    pedidos.push({
      url,
      metodo: String(init.method),
      cabecalhos: init.headers as Record<string, string>,
      corpo: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    const r = respostas.shift() ?? { status: 200, corpo: {} };
    return new Response(JSON.stringify(r.corpo), { status: r.status });
  }) as unknown as typeof fetch;
  return { buscar, pedidos };
}

describe("conector do Asaas", () => {
  it("usa o endereço do ambiente, a chave no access_token e converte centavos", async () => {
    const f = fetchFalso([
      { status: 200, corpo: { balance: 5210.96 } },
      {
        status: 200,
        corpo: {
          id: "pay_1",
          status: "PENDING",
          value: 150.5,
          dueDate: "2026-12-20",
          billingType: "PIX",
          externalReference: "lanc-1",
          invoiceUrl: "https://x/i",
        },
      },
    ]);
    const a = criarConectorDoAsaas({
      ambiente: "testes",
      chave: "$aact_chave_de_teste_123",
      buscar: f.buscar,
    });
    expect(await a.conferirConexao()).toEqual({ saldoCentavos: 521_096 });
    const c = await a.criarCobranca({
      clienteNoGateway: "cus_1",
      forma: "pix",
      valorCentavos: 15_050,
      vencimento: "2026-12-20",
      referencia: "lanc-1",
      multa: 2,
    });
    expect(f.pedidos[0]?.url).toBe("https://api-sandbox.asaas.com/v3/finance/balance");
    expect(f.pedidos[0]?.cabecalhos.access_token).toBe("$aact_chave_de_teste_123");
    expect(f.pedidos[0]?.cabecalhos.authorization).toBeUndefined();
    expect(f.pedidos[1]?.corpo).toEqual({
      customer: "cus_1",
      billingType: "PIX",
      value: 150.5,
      dueDate: "2026-12-20",
      externalReference: "lanc-1",
      fine: { value: 2, type: "PERCENTAGE" },
    });
    expect(c).toMatchObject({
      id: "pay_1",
      situacao: "gerada",
      valorCentavos: 15_050,
      forma: "pix",
      link: "https://x/i",
    });
  });

  it("produção, cadastro dos avisos com o token e os eventos de cobrança", async () => {
    const f = fetchFalso([{ status: 200, corpo: { id: "wh_9" } }]);
    const a = criarConectorDoAsaas({ ambiente: "producao", chave: "k".repeat(30), buscar: f.buscar });
    expect(
      await a.cadastrarAvisos("https://site/api/publico/pagamentos/asaas/1", "t".repeat(43), "a@b.c"),
    ).toEqual({
      id: "wh_9",
    });
    expect(f.pedidos[0]?.url).toBe("https://api.asaas.com/v3/webhooks");
    expect(f.pedidos[0]?.corpo).toMatchObject({
      url: "https://site/api/publico/pagamentos/asaas/1",
      authToken: "t".repeat(43),
      email: "a@b.c",
      enabled: true,
      interrupted: false,
      sendType: "SEQUENTIALLY",
      events: [...EVENTOS_DO_ASAAS],
    });
  });

  it("chave recusada, erro do Asaas e cobrança que não existe viram mensagens simples", async () => {
    const f = fetchFalso([
      { status: 401, corpo: {} },
      {
        status: 400,
        corpo: { errors: [{ code: "invalid_cpfCnpj", description: "O CPF/CNPJ informado é inválido." }] },
      },
      { status: 404, corpo: {} },
    ]);
    const a = criarConectorDoAsaas({ ambiente: "testes", chave: "c".repeat(30), buscar: f.buscar });
    await expect(a.conferirConexao()).rejects.toThrow(/não aceitou a chave/);
    await expect(
      a.criarCliente({ nome: "X", documento: "1", referencia: "r", notificacoes: false }),
    ).rejects.toThrow("O CPF/CNPJ informado é inválido.");
    expect(f.pedidos[1]?.corpo).toMatchObject({ notificationDisabled: true, externalReference: "r" });
    expect(await a.consultarCobranca("pay_x")).toBeNull();
    const fora = criarConectorDoAsaas({
      ambiente: "testes",
      chave: "c".repeat(30),
      buscar: (async () => {
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch,
    });
    await expect(fora.conferirConexao()).rejects.toBeInstanceOf(ErroDoGateway);
  });

  it("lê os avisos: paga com o líquido e o dia do cliente, repetido tem o mesmo id, lixo é nulo", () => {
    const aviso = lerAvisoDoAsaas({
      id: "evt_05b708f961d739ea7eba7e4db318f621&368604920",
      event: "PAYMENT_RECEIVED",
      dateCreated: "2024-06-12 16:45:03",
      payment: {
        id: "pay_080225913252",
        value: 100,
        netValue: 98.01,
        billingType: "BOLETO",
        status: "RECEIVED",
        dueDate: "2024-06-12",
        paymentDate: "2024-06-13",
        clientPaymentDate: "2024-06-12",
        externalReference: "lanc-9",
        campoNovo: { qualquer: true },
      },
    });
    expect(aviso).toEqual({
      idDoEvento: "evt_05b708f961d739ea7eba7e4db318f621&368604920",
      evento: "PAYMENT_RECEIVED",
      tipo: "paga",
      cobranca: expect.objectContaining({
        id: "pay_080225913252",
        situacao: "paga",
        valorCentavos: 10_000,
        liquidoCentavos: 9_801,
        pagoEm: "2024-06-12",
        forma: "boleto",
        referencia: "lanc-9",
      }),
    });
    expect(lerAvisoDoAsaas({ id: "evt_1", event: "ACCOUNT_STATUS_UPDATED" })).toEqual({
      idDoEvento: "evt_1",
      evento: "ACCOUNT_STATUS_UPDATED",
      tipo: "outro",
      cobranca: null,
    });
    expect(lerAvisoDoAsaas({ event: "PAYMENT_RECEIVED" })).toBeNull();
    expect(lerAvisoDoAsaas({ id: "evt_2", event: "drop table" })).toBeNull();
    expect(lerAvisoDoAsaas([1])).toBeNull();
    expect(
      lerAvisoDoAsaas({
        id: "evt_3",
        event: "PAYMENT_DELETED",
        payment: { id: "pay_1", deleted: true, status: "PENDING" },
      })?.cobranca?.situacao,
    ).toBe("cancelada");
  });
});
