import { expect, type Page, test } from "@playwright/test";
import { criarPessoaDeTeste, entrar, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * Meu financeiro (M10-02): a funcionária pede o reembolso de um táxi com a foto do recibo e guarda a chave Pix; o
 * administrador vê o pedido em Financeiro > Reembolsos, com a chave, e aprova (vira conta a pagar). E lançar uma
 * despesa que se repete todo mês.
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

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);

test.describe
  .serial("meu financeiro: reembolsos e repetir todo mês", () => {
    let admin: PessoaDeTeste;
    let func: PessoaDeTeste;

    test.beforeAll(async () => {
      const projeto = test.info().project.name;
      admin = await criarPessoaDeTeste(`meu-fin-adm-${projeto}`, {
        nome: "Lia Lançamentos",
        perfil: "administrador",
      });
      func = await criarPessoaDeTeste(`meu-fin-func-${projeto}`, {
        nome: "Rafa Rua",
        perfil: "funcionario",
        area: "comercial",
        empresaId: admin.empresaId as string,
      });
    });

    test.afterAll(async () => {
      await func?.limpar();
      await admin?.limpar();
    });

    test("a funcionária pede reembolso com o recibo e guarda a chave Pix", async ({ page }) => {
      await entrar(page, func.email);
      await page.goto("/meu-financeiro");
      await expect(page.getByRole("heading", { name: "Meu financeiro" })).toBeVisible();
      await expect(page.getByText("Você ainda não pediu nenhum reembolso.")).toBeVisible();
      await page.getByRole("button", { name: "Pedir reembolso" }).first().click();
      await page.getByLabel("O que você pagou").fill("Táxi para o cliente");
      await page.getByLabel("Valor").fill("45,90");
      await page.getByLabel("Comprovante (foto ou PDF)").setInputFiles({
        name: "recibo.jpg",
        mimeType: "image/jpeg",
        buffer: JPG,
      });
      await page.getByRole("button", { name: "Pedir reembolso" }).last().click();
      await expect(page.getByText("Pedido enviado. O financeiro foi avisado.")).toBeVisible();
      await expect(page.getByText("Táxi para o cliente")).toBeVisible();
      await expect(page.getByText(/Esperando a decisão do financeiro\./)).toBeVisible();

      await page.getByLabel("Tipo da chave Pix").selectOption("email");
      await page.getByLabel("Chave Pix", { exact: true }).fill("rafa@pix.invalid");
      await page.getByRole("button", { name: "Salvar" }).click();
      await expect(page.getByText("Dados salvos.")).toBeVisible();
    });

    test("o administrador vê a chave, aprova e lança uma despesa que se repete todo mês", async ({
      page,
    }) => {
      await autenticadorVirtual(page);
      await ipProprio(page);
      await page.goto("/entrar");
      await page.getByLabel("E-mail").fill(admin.email);
      await page.getByLabel("Senha").fill(SENHA);
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
      await expect(page.getByRole("heading", { name: /, Lia!$/ })).toBeVisible();

      await page.goto("/financeiro/reembolsos");
      await expect(page.getByRole("heading", { name: "Reembolsos" })).toBeVisible();
      await page.getByRole("button", { name: /Táxi para o cliente/ }).click();
      await expect(page.getByText(/Pix \(E-mail\): rafa@pix\.invalid/)).toBeVisible();
      await expect(page.getByRole("link", { name: /Ver comprovante/ })).toBeVisible();
      await page.getByRole("button", { name: "Aprovar" }).click();
      await expect(
        page.getByText("Aprovado. A conta a pagar foi lançada com você como responsável."),
      ).toBeVisible();

      await page.getByRole("button", { name: "A pagar", exact: true }).click();
      await expect(page.getByRole("button", { name: /Reembolso: Táxi para o cliente/ })).toBeVisible();
      await page.getByRole("button", { name: "Nova conta a pagar" }).click();
      await page.getByLabel("Descrição", { exact: true }).fill("Internet do escritório");
      await page.getByLabel("Valor total").fill("199,90");
      await page.getByLabel(/Repetir todo mês/).check();
      await expect(page.getByLabel("Parcelas (mensais)")).toBeDisabled();
      await page.getByRole("button", { name: "Lançar", exact: true }).click();
      await expect(
        page.getByText(/Lançado e repetindo todo mês \(3 meses lançados por enquanto\)\./),
      ).toBeVisible();
      await page
        .getByRole("button", { name: /Internet do escritório/ })
        .first()
        .click();
      await expect(page.getByText("Repete todo mês")).toBeVisible();
      await expect(page.getByRole("button", { name: "Parar de repetir" })).toBeVisible();
    });
  });
