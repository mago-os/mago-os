import { expect, type Page, test } from "@playwright/test";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * Financeiro > Fluxo de caixa (M10-03): o administrador cadastra duas contas, transfere de uma para a outra, vê os
 * saldos mudarem (e o negativo destacado), exporta o CSV e estorna a transferência.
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

test.describe("financeiro: fluxo de caixa", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`fluxo-adm-${test.info().project.name}`, {
      nome: "Flora Fluxo",
      perfil: "administrador",
    });
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("transfere entre contas, vê os saldos, exporta e estorna", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Flora!$/ })).toBeVisible();

    await page.goto("/financeiro/configuracoes");
    await page.getByRole("tab", { name: "Contas", exact: true }).click();
    for (const nome of ["Banco PJ", "Caixa da loja"]) {
      await page.getByRole("button", { name: "Nova conta" }).click();
      await page.getByLabel("Nome", { exact: true }).fill(nome);
      await page.getByRole("button", { name: "Salvar" }).click();
      await expect(page.getByText("Conta criada.")).toBeVisible();
    }

    await page.getByRole("button", { name: "Fluxo de caixa", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Fluxo de caixa" })).toBeVisible();
    await expect(page.getByText("Saldo de hoje")).toBeVisible();
    await expect(page.getByText("Nenhuma transferência no período.")).toBeVisible();

    await page.getByRole("button", { name: "Nova transferência" }).click();
    await page.getByLabel("Sai da conta").selectOption({ label: "Banco PJ (BRL)" });
    await page.getByLabel("Entra na conta").selectOption({ label: "Caixa da loja" });
    await page.getByLabel("Valor", { exact: true }).fill("100,00");
    await page.getByRole("button", { name: "Transferir", exact: true }).click();
    await expect(page.getByText("Transferência registrada.")).toBeVisible();
    await expect(page.getByText(/Banco PJ para Caixa da loja/)).toBeVisible();
    // O banco fica negativo (começou em zero) e a soma das duas continua zero.
    await expect(page.getByText("-R$ 100,00").first()).toBeVisible();
    await expect(page.getByRole("img", { name: /Gráfico do fluxo de caixa em BRL/ })).toBeVisible();

    const baixando = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exportar CSV" }).click();
    expect((await baixando).suggestedFilename()).toMatch(
      /^fluxo-de-caixa_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/,
    );

    page.once("dialog", (d) => void d.accept("Lançada na conta errada"));
    await page.getByRole("button", { name: "Estornar" }).click();
    await expect(page.getByText("Transferência estornada.")).toBeVisible();
    await expect(page.getByText(/estornada: Lançada na conta errada/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Estornar" })).toHaveCount(0);
  });
});
