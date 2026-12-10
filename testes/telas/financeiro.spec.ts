import { expect, type Page, test } from "@playwright/test";
import { criarPessoaDeTeste, entrar, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * Financeiro > Configurações (M10-01): o administrador usa o modelo de serviços, cria uma conta com os dados
 * sensíveis; o membro da área financeiro vê a conta sem agência, número e saldo, e não configura.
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

test.describe("financeiro: configurações", () => {
  let admin: PessoaDeTeste;
  let membro: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`financeiro-adm-${test.info().project.name}`, {
      nome: "Fani Financeiro",
      perfil: "administrador",
    });
    membro = await criarPessoaDeTeste(`financeiro-membro-${test.info().project.name}`, {
      nome: "Moe Membro",
      perfil: "funcionario",
      area: "financeiro",
      ...(admin.empresaId ? { empresaId: admin.empresaId } : {}),
    });
  });

  test.afterAll(async () => {
    await membro.limpar();
    await admin.limpar();
  });

  test("o administrador monta o plano por um modelo e cria uma conta; o membro vê sem os dados sensíveis", async ({
    page,
    browser,
  }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Fani!$/ })).toBeVisible();

    await page.goto("/financeiro/configuracoes");
    await expect(page.getByRole("heading", { name: "Financeiro: configurações" })).toBeVisible();
    await expect(page.getByText("O plano de contas está vazio")).toBeVisible();
    await page.getByRole("button", { name: "Usar um modelo" }).click();
    await page.getByRole("button", { name: "Usar este modelo" }).click();
    await expect(page.getByText(/categorias criadas\./)).toBeVisible();
    await expect(page.getByRole("button", { name: "Salários", exact: true })).toBeVisible();

    await page.getByRole("tab", { name: "Contas", exact: true }).click();
    await page.getByRole("button", { name: "Nova conta" }).click();
    await page.getByLabel("Nome", { exact: true }).fill("Banco PJ");
    await page.getByLabel("Agência (opcional)").fill("1234");
    await page.getByLabel("Número da conta (opcional)").fill("56789-0");
    await page.getByLabel("Saldo inicial").fill("1.500,00");
    await page.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByText("Conta criada.")).toBeVisible();
    await expect(page.getByText("R$ 1.500,00")).toBeVisible();

    const outro = await browser.newContext();
    const moe = await outro.newPage();
    await entrar(moe, membro.email);
    await moe.goto("/financeiro/configuracoes");
    await moe.getByRole("tab", { name: "Contas", exact: true }).click();
    await expect(moe.getByText("Banco PJ")).toBeVisible();
    await expect(moe.getByText("R$ 1.500,00")).toHaveCount(0);
    await expect(moe.getByText(/56789/)).toHaveCount(0);
    await expect(moe.getByRole("button", { name: "Nova conta" })).toHaveCount(0);
    await outro.close();
  });
});
