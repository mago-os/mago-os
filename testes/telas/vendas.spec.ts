import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/** Vendas (M9-04): o funil padrão, criar um negócio, mover, perder com o motivo, a ficha e o contato. */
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

test.describe("vendas", () => {
  let admin: PessoaDeTeste;
  let contatoId = "";

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`vendas-${test.info().project.name}`, {
      nome: "Vera Vendas",
      perfil: "administrador",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const k = await c.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) select $1, 'pessoa', 'Lucas Lead', id from pessoas where email = $2 returning id",
      [admin.empresaId, admin.email],
    );
    contatoId = k.rows[0]?.id as string;
    await c.end();
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("cria um negócio, move no funil e perde com o motivo", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Vera!$/ })).toBeVisible();

    await page.goto("/vendas");
    await expect(page.getByRole("heading", { name: "Vendas", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Novo lead" })).toBeVisible();
    await page.getByRole("button", { name: "Novo negócio" }).click();
    await page.getByLabel("O que está sendo vendido").fill("Site institucional");
    await page.getByLabel("Contato").fill("Lucas");
    await page.getByRole("button", { name: "Lucas Lead" }).click();
    await page.getByRole("button", { name: "Criar negócio" }).click();
    await expect(page.getByText("Negócio “Site institucional” criado.")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Novo lead" }).getByText("Site institucional"),
    ).toBeVisible();

    await page.getByLabel("Mover Site institucional").selectOption({ label: "Qualificado" });
    await expect(page.getByText("Site institucional: Qualificado.")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Qualificado" }).getByText("Site institucional"),
    ).toBeVisible();

    await page.getByLabel("Mover Site institucional").selectOption({ label: "Perdido" });
    await expect(page.getByRole("dialog", { name: "Motivo da perda" })).toBeVisible();
    await page.getByLabel("Motivo", { exact: true }).selectOption({ label: "Preço" });
    await page.getByRole("button", { name: "Marcar como perdido" }).click();
    await expect(page.getByRole("region", { name: "Perdido" }).getByText("Site institucional")).toBeVisible();

    await page.getByRole("link", { name: "Site institucional" }).click();
    await expect(page.getByRole("heading", { name: "Site institucional" })).toBeVisible();
    await expect(page.getByText("Motivo: Preço")).toBeVisible();
    await expect(page.getByText("Marcou como perdido")).toBeVisible();

    await page.goto(`/contatos/${contatoId}`);
    await expect(
      page.getByRole("region", { name: "Negócios do contato" }).getByText("Site institucional"),
    ).toBeVisible();
  });
});
