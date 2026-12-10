import { expect, type Page, test } from "@playwright/test";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * Financeiro > A pagar (M10-02): o administrador lança uma despesa em duas parcelas, paga a primeira, anexa o
 * comprovante, estorna o pagamento e vê a parcela voltar para em aberto.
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

test.describe("financeiro: contas a pagar", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`lancamentos-adm-${test.info().project.name}`, {
      nome: "Lia Lançamentos",
      perfil: "administrador",
    });
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("lança parcelado, paga, anexa o comprovante e estorna", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Lia!$/ })).toBeVisible();

    // O plano de contas e uma conta, para lançar.
    await page.goto("/financeiro/configuracoes");
    await page.getByRole("button", { name: "Usar um modelo" }).click();
    await page.getByRole("button", { name: "Usar este modelo" }).click();
    await expect(page.getByText(/categorias criadas\./)).toBeVisible();
    await page.getByRole("tab", { name: "Contas", exact: true }).click();
    await page.getByRole("button", { name: "Nova conta" }).click();
    await page.getByLabel("Nome", { exact: true }).fill("Banco PJ");
    await page.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByText("Conta criada.")).toBeVisible();

    await page.getByRole("button", { name: "A pagar", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Contas a pagar" })).toBeVisible();
    await expect(page.getByText("Nenhum lançamento por aqui.")).toBeVisible();

    await page.getByRole("button", { name: "Nova conta a pagar" }).click();
    await page.getByLabel("Descrição", { exact: true }).fill("Aluguel do escritório");
    await page.getByLabel("Valor total").fill("3.000,00");
    await page.getByLabel("Parcelas (mensais)").fill("2");
    await page.getByLabel("Categoria").selectOption({ index: 1 });
    await page.getByLabel("Conta", { exact: true }).selectOption({ label: "Banco PJ" });
    await page.getByRole("button", { name: "Lançar", exact: true }).click();
    await expect(page.getByText("Lançado em 2 parcelas.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Aluguel do escritório \(1\/2\)/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Aluguel do escritório \(2\/2\)/ })).toBeVisible();
    await expect(page.getByText("Falta pagar:")).toBeVisible();

    await page.getByRole("button", { name: /Aluguel do escritório \(1\/2\)/ }).click();
    await expect(page.getByRole("heading", { name: "Parcelas" })).toBeVisible();
    await page.getByRole("button", { name: "Registrar pagamento" }).click();
    await page.getByRole("button", { name: "Registrar pagamento" }).last().click();
    await expect(page.getByText("Pago.", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pagamentos" })).toBeVisible();

    await page.getByLabel("Anexar comprovante").setInputFiles({
      name: "recibo.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n%%EOF"),
    });
    await expect(page.getByText("Comprovante anexado.")).toBeVisible();
    await expect(page.getByRole("link", { name: "recibo.pdf" })).toBeVisible();

    page.once("dialog", (d) => void d.accept("Pagamento devolvido pelo banco"));
    await page.getByRole("button", { name: "Estornar" }).click();
    await expect(page.getByText("Pagamento estornado.")).toBeVisible();
    await expect(page.getByText("Estornada: Pagamento devolvido pelo banco")).toBeVisible();
    await expect(page.getByRole("button", { name: "Registrar pagamento" })).toBeVisible();
  });
});
