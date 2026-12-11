import { expect, type Page, test } from "@playwright/test";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * Financeiro > Configurações > Pagamentos (M10-04): o passo a passo para ligar o Asaas, a chave recusada e a conta
 * ligada com os avisos. Os testes de tela não consultam a internet: as respostas do Asaas (pela API) são simuladas
 * no navegador; a API de verdade com o Asaas falso é testada em testes/src/financeiro-pagamentos.test.ts.
 */
async function autenticadorVirtual(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

const CONTA = {
  id: "0190f3c1-0000-7000-8000-000000000001",
  gateway: "asaas",
  ambiente: "testes",
  situacao: "ligada",
  finalDaChave: "K9z1",
  contaFinanceiraId: "0190f3c1-0000-7000-8000-000000000002",
  notificacoesDoGateway: false,
  jurosAoMes: 1,
  multa: 2,
  desconto: 0,
  enderecoDosAvisos:
    "https://teste.osmago.com/api/publico/pagamentos/asaas/0190f3c1-0000-7000-8000-000000000001",
  falha: null,
  falhandoDesde: null,
  ultimoAvisoEm: null,
  ligadaEm: "2026-12-11T10:00:00.000Z",
};

test.describe("financeiro: pagamentos", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`pag-adm-${test.info().project.name}`, {
      nome: "Paula Pagamentos",
      perfil: "administrador",
    });
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("mostra o passo a passo, a chave recusada e a conta ligada", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Paula!$/ })).toBeVisible();

    let ligada = false;
    await page.route("**/api/financeiro/pagamentos", async (rota) => {
      if (rota.request().method() === "GET")
        return rota.fulfill({
          json: ligada
            ? {
                contas: [CONTA],
                avisos: [
                  {
                    id: "0190f3c1-0000-7000-8000-000000000003",
                    evento: "PAYMENT_RECEIVED",
                    cobrancaNoGateway: "pay_1",
                    situacao: "processado",
                    erro: null,
                    recebidoEm: "2026-12-11T10:05:00.000Z",
                    vezes: 2,
                  },
                ],
              }
            : { contas: [], avisos: [] },
        });
      const corpo = rota.request().postDataJSON() as { chave: string; ambiente: string };
      if (corpo.chave.startsWith("errada"))
        return rota.fulfill({
          status: 400,
          json: {
            code: "GATEWAY",
            message: "O Asaas não aceitou a chave. Confira se ela é do ambiente escolhido.",
          },
        });
      expect(corpo.ambiente).toBe("testes");
      ligada = true;
      return rota.fulfill({
        status: 201,
        json: { conta: CONTA, teste: { ok: true, saldoCentavos: 123456, mensagem: "A chave funcionou." } },
      });
    });

    await page.goto("/financeiro/configuracoes");
    await page.getByRole("tab", { name: "Pagamentos", exact: true }).click();
    await expect(page.getByText("Abra Integrações e depois Chaves de API")).toBeVisible();
    await page.getByLabel("Chave de API do Asaas").fill("errada_chave_de_testes_123");
    await page.getByRole("button", { name: "Testar e ligar" }).click();
    await expect(page.getByRole("alert").getByText(/não aceitou a chave/)).toBeVisible();

    await page.getByLabel("Chave de API do Asaas").fill("$aact_hmlg_chave_de_testes_K9z1");
    await page.getByRole("button", { name: "Testar e ligar" }).click();
    await expect(
      page.getByText(/Asaas ligado\. A chave funcionou\. Saldo disponível no Asaas: R\$\s?1\.234,56/),
    ).toBeVisible();
    await expect(page.getByText(/chave terminada em K9z1/)).toBeVisible();
    await expect(page.getByText(CONTA.enderecoDosAvisos)).toBeVisible();
    await expect(page.getByText(/PAYMENT_RECEIVED · pay_1 · chegou 2 vezes/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Ligar notificações do Asaas" })).toBeVisible();
    // Juros, multa e desconto das cobranças (M10-05).
    await expect(page.getByLabel("Juros ao mês (%)")).toHaveValue("1");
    await expect(page.getByLabel("Multa (%)")).toHaveValue("2");
    await page.route(`**/api/financeiro/pagamentos/${CONTA.id}`, async (rota) => {
      expect(rota.request().postDataJSON()).toEqual({ jurosAoMes: 1, multa: 2, desconto: 5.5 });
      return rota.fulfill({ json: { conta: { ...CONTA, desconto: 5.5 } } });
    });
    await page.getByLabel("Desconto até o vencimento (%)").fill("5,5");
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText("Juros, multa e desconto salvos.")).toBeVisible();
  });
});
