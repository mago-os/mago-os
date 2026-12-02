import { expect, type Page, test } from "@playwright/test";
import { criarPessoaDeTeste, entrar, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/** Catálogo (M9-03): o administrador cadastra item e pacote e arquiva; o funcionário só vê. */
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

test.describe("catálogo", () => {
  let admin: PessoaDeTeste;
  let func: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`catalogo-adm-${test.info().project.name}`, {
      nome: "Cora Catálogo",
      perfil: "administrador",
    });
    func = await criarPessoaDeTeste(`catalogo-func-${test.info().project.name}`, {
      nome: "Fred Func",
      perfil: "funcionario",
      ...(admin.empresaId ? { empresaId: admin.empresaId } : {}),
    });
  });

  test.afterAll(async () => {
    await func.limpar();
    await admin.limpar();
  });

  test("o administrador cadastra um serviço e um pacote, e arquiva; o funcionário só vê", async ({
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
    await expect(page.getByRole("heading", { name: /, Cora!$/ })).toBeVisible();

    await page.goto("/catalogo");
    await expect(page.getByRole("heading", { name: "Catálogo" })).toBeVisible();
    await expect(page.getByText("Nada no catálogo ainda.")).toBeVisible();
    await page.getByRole("button", { name: "Novo item" }).click();
    await page.getByLabel("Nome", { exact: true }).fill("Gestão de tráfego");
    await page.getByLabel("Preço").fill("1.500,00");
    await page.getByLabel("Cobrança").selectOption("mensal");
    await page.getByRole("button", { name: "Cadastrar", exact: true }).click();
    await expect(page.getByText("Item cadastrado.")).toBeVisible();
    await expect(page.getByText("R$ 1.500,00 por mês")).toBeVisible();

    await page.getByRole("button", { name: "Novo pacote" }).click();
    await page.getByLabel("Nome do pacote").fill("Tráfego trimestral");
    await page.getByLabel("Quantidade de Gestão de tráfego").fill("3");
    await expect(page.getByText("Soma dos itens: R$ 4.500,00")).toBeVisible();
    await page.getByLabel("Preço do pacote").fill("4.000,00");
    await page.getByRole("button", { name: "Cadastrar pacote" }).click();
    await expect(page.getByText("Pacote cadastrado.")).toBeVisible();
    await expect(page.getByText("Tráfego trimestral")).toBeVisible();

    // O item está no pacote: arquivar é recusado com o nome do pacote.
    await page.getByRole("button", { name: "Arquivar Gestão de tráfego" }).click();
    await expect(page.getByText(/Esse item está no pacote Tráfego trimestral/)).toBeVisible();
    await page.getByRole("button", { name: "Arquivar Tráfego trimestral" }).click();
    await expect(page.getByText("Tráfego trimestral arquivado.")).toBeVisible();
    await page.getByLabel("Arquivados").check();
    await expect(page.getByRole("button", { name: "Desarquivar Tráfego trimestral" })).toBeVisible();

    const outro = await browser.newContext();
    const fred = await outro.newPage();
    await entrar(fred, func.email);
    await fred.goto("/catalogo");
    await expect(fred.getByText("Gestão de tráfego")).toBeVisible();
    await expect(fred.getByRole("button", { name: "Novo item" })).toHaveCount(0);
    await expect(fred.getByRole("button", { name: /Arquivar/ })).toHaveCount(0);
    await outro.close();
  });
});
