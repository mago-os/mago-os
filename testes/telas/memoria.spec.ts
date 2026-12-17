/**
 * Memória dos agentes (M12-01) na tela: o administrador aprova a memória que esperava aprovação, grava uma
 * preferência sua, corrige, apaga e desfaz. As regras (filtro, aprovação, alcance, conferência) estão em
 * testes/src/memorias.test.ts.
 */
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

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

test.describe("memória dos agentes", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`memoria-${test.info().project.name}`, {
      nome: "Mel Memória",
      perfil: "administrador",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query(
      `insert into memorias (empresa_id, texto, escopo, autor_pessoa_id, origem, situacao, motivo_da_aprovacao)
       select $1, 'Desconto de 10% para pagamento à vista', 'empresa', id, 'tela', 'aguardando_aprovacao',
              'dinheiro_ou_promessa' from pessoas where email = $2`,
      [admin.empresaId, admin.email],
    );
    await c.end();
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("aprova, grava, corrige, apaga e desfaz", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Mel!$/ })).toBeVisible();

    await page.goto("/agentes");
    await page.getByRole("link", { name: "Memória", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Memória dos agentes" })).toBeVisible();

    // A pendente aparece no alto, com o motivo; aprovar tira da espera.
    const espera = page.getByRole("region", { name: "Esperando aprovação" });
    await expect(espera.getByText("Desconto de 10% para pagamento à vista")).toBeVisible();
    await expect(espera.getByText(/fala de dinheiro ou de promessa/)).toBeVisible();
    await espera.getByRole("button", { name: "Aprovar", exact: true }).click();
    await expect(page.getByText("Memória aprovada.")).toBeVisible();
    await expect(espera).toBeHidden();

    // Uma preferência minha.
    await page.getByRole("button", { name: "Nova memória" }).click();
    await page.getByLabel("O que lembrar").fill("Prefiro receber os relatórios às sextas");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText(/Os agentes já usam/)).toBeVisible();
    const cartao = page.getByRole("listitem").filter({ hasText: "Prefiro receber os relatórios às sextas" });
    await expect(cartao).toBeVisible();

    // Corrigir.
    await cartao.getByRole("button", { name: "Corrigir" }).click();
    await cartao.getByLabel("Texto").fill("Prefiro receber os relatórios às segundas");
    await cartao.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText(/Memória corrigida/)).toBeVisible();
    const corrigida = page
      .getByRole("listitem")
      .filter({ hasText: "Prefiro receber os relatórios às segundas" });
    await expect(corrigida).toBeVisible();

    // Apagar e desfazer.
    await corrigida.getByRole("button", { name: "Apagar" }).click();
    await expect(page.getByText(/Memória apagada/)).toBeVisible();
    await expect(corrigida).toBeHidden();
    await page.getByLabel("Situação").selectOption("apagada");
    const apagada = page
      .getByRole("listitem")
      .filter({ hasText: "Prefiro receber os relatórios às segundas" });
    await apagada.getByRole("button", { name: "Desfazer o apagar" }).click();
    await expect(page.getByText(/Memória de volta/)).toBeVisible();
  });
});
