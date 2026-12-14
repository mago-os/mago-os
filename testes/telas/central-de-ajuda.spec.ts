import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * A central de ajuda (M11-06): o administrador põe a página no ar, cria a categoria e o artigo com imagem, vê a prévia
 * e publica. O visitante, sem login, acha o artigo na busca, responde "não ajudou" e fala com a equipe, que vira um
 * chamado. De volta à tela da equipe, o artigo aparece nos com mais "não ajudou".
 */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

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

const semPassarDaTela = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("atendimento: central de ajuda", () => {
  let admin: PessoaDeTeste;
  const endereco = `ajuda-${randomUUID().slice(0, 8)}`;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`central-${test.info().project.name}`, {
      nome: "Lia Loja",
      perfil: "administrador",
    });
  });

  test.afterAll(async () => {
    // O chamado do "não achei" prende o administrador (responsável): sai antes dele.
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from chamados where empresa_id = $1", [admin.empresaId]);
    await c.end();
    await admin.limpar();
  });

  test("publicar um artigo e o visitante falar com a equipe", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Lia!$/ })).toBeVisible();

    // Da lista de chamados para a central.
    await page.goto("/atendimento/chamados");
    await page.getByRole("link", { name: "Central de ajuda" }).click();
    await expect(page.getByRole("heading", { name: "Central de ajuda", exact: true })).toBeVisible();
    await expect(page.getByText("Nenhum artigo ainda.")).toBeVisible();

    await page.getByLabel("Endereço", { exact: true }).fill(endereco);
    await page.getByLabel("Título", { exact: true }).fill("Ajuda da Loja");
    await page.getByLabel("Boas-vindas").fill("Tire suas dúvidas sobre a sua conta.");
    await page.getByRole("checkbox", { name: "Página no ar" }).check();
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText("Central salva.")).toBeVisible();

    await page.getByRole("button", { name: "Nova categoria" }).click();
    await page.locator("#ajuda-categoria-nome").fill("Conta");
    await page.getByRole("button", { name: "Criar", exact: true }).click();
    await expect(page.getByText("Categoria criada.")).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);

    await page.getByRole("link", { name: "Novo artigo" }).click();
    await expect(page.getByRole("heading", { name: "Novo artigo" })).toBeVisible();
    await page.getByLabel("Título", { exact: true }).fill("Como trocar a senha");
    await page.getByLabel("Categoria").selectOption({ label: "Conta" });
    await page.locator("#artigo-texto").fill("## No aplicativo\n\nAbra o perfil e toque em **Segurança**.");
    await expect(page.getByRole("heading", { name: "No aplicativo" })).toBeVisible();
    await page.getByRole("button", { name: "Criar rascunho" }).click();
    await expect(page.getByRole("heading", { name: "Rascunho" })).toBeVisible();

    await page
      .locator("#artigo-imagem")
      .setInputFiles({ name: "tela.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByText("Imagem enviada. Salve o artigo para ela entrar no texto.")).toBeVisible();
    await expect(page.locator("#artigo-texto")).toHaveValue(/!\[tela\.png\]\(imagem:[0-9a-f-]{36}\)/);
    await expect(page.getByRole("img", { name: "tela.png" })).toHaveAttribute(
      "src",
      /^\/api\/atendimento\/central\/imagens\/[0-9a-f-]{36}$/,
    );
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText("Artigo salvo.")).toBeVisible();
    await page.getByRole("button", { name: "Publicar" }).click();
    await expect(page.getByText("Artigo publicado.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Artigo publicado" })).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);

    // O visitante, sem login: acha pela busca, lê e fala com a equipe.
    const visitante = await page.context().browser()?.newPage();
    if (!visitante) throw new Error("sem navegador");
    await ipProprio(visitante);
    await visitante.goto(`/ajuda/${endereco}`);
    await expect(visitante.getByRole("heading", { name: "Ajuda da Loja" })).toBeVisible();
    await expect(visitante.getByText("Tire suas dúvidas sobre a sua conta.")).toBeVisible();
    await expect(visitante.getByRole("link", { name: "Como trocar a senha" })).toBeVisible();
    await visitante.getByLabel("Procurar na central de ajuda").fill("senha");
    const achados = visitante.getByRole("list", { name: "Resultados da busca" });
    await achados.getByRole("link", { name: /Como trocar a senha/ }).click();
    await expect(visitante.getByRole("heading", { name: "Como trocar a senha" })).toBeVisible();
    await expect(visitante.getByRole("img", { name: "tela.png" })).toHaveAttribute(
      "src",
      new RegExp(`^/api/publico/ajuda/${endereco}/imagens/[0-9a-f-]{36}$`),
    );
    expect(await semPassarDaTela(visitante)).toBe(true);
    await visitante.getByRole("button", { name: "Não", exact: true }).click();
    await expect(
      visitante.getByText("Obrigado pela resposta. Conte para a equipe o que faltou."),
    ).toBeVisible();
    await visitante.getByLabel("Seu nome").fill("Rui Visitante");
    await visitante.getByLabel("E-mail").fill("rui@teste.invalid");
    await visitante.getByLabel("O que você precisa").fill("Não acho a opção Segurança no meu perfil.");
    await visitante.getByRole("button", { name: "Enviar" }).click();
    await expect(visitante.getByText(/Recebemos seu pedido \(número \d+\)\./)).toBeVisible();
    await visitante.close();

    // A equipe vê o voto e o chamado.
    await page.goto("/atendimento/central");
    await expect(page.getByText("Publicado", { exact: true })).toBeVisible();
    await expect(page.getByText("1 não · 0 sim")).toBeVisible();
    await page.goto("/atendimento/chamados");
    await expect(
      page
        .getByRole("list", { name: "Lista de chamados" })
        .getByText("Não acho a opção Segurança no meu perfil."),
    ).toBeVisible();
  });

  test("endereço que não existe", async ({ page }) => {
    await page.goto("/ajuda/nao-existe-esta");
    await expect(page.getByRole("heading", { name: "Central de ajuda não encontrada" })).toBeVisible();
  });
});
