/**
 * Etiquetas da empresa (decisão 0137) na tela: criar uma etiqueta direto na base de conhecimento, sem passar pelas
 * tarefas, e a página Etiquetas do administrador (renomear, juntar e apagar com a confirmação). As regras de quem
 * pode e o que juntar e apagar levam estão em testes/src/etiquetas.test.ts.
 */
import { expect, type Page, test } from "@playwright/test";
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

test.describe("etiquetas da empresa", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`etiquetas-${test.info().project.name}`, {
      nome: "Eva Etiqueta",
      perfil: "administrador",
    });
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("cria a etiqueta na base de conhecimento e cuida dela na página Etiquetas", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Eva!$/ })).toBeVisible();

    // Na base de conhecimento, sem nenhuma etiqueta na empresa: cria ali mesmo e ela já vem marcada.
    await page.goto("/agentes/conhecimento");
    await page.getByRole("button", { name: "Escrever documento" }).click();
    await expect(page.getByText("A empresa ainda não tem etiquetas. Crie a primeira aqui.")).toBeVisible();
    await page.getByLabel("Título (é o nome que o agente cita)").fill("Política de troca");
    await page
      .getByLabel("Texto (use # para os títulos das seções)")
      .fill("O cliente pode trocar em até 7 dias.");
    await page.getByRole("button", { name: "Nova etiqueta" }).click();
    await page.getByLabel("Nome da etiqueta").fill("politicas");
    await page.getByRole("button", { name: "Criar etiqueta" }).click();
    await expect(page.getByRole("checkbox", { name: "politicas" })).toBeChecked();
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText(/Documento guardado/)).toBeVisible();

    // Uma segunda etiqueta, repetida de propósito, para juntar.
    await page.getByRole("button", { name: "Escrever documento" }).click();
    await page.getByRole("button", { name: "Nova etiqueta" }).click();
    await page.getByLabel("Nome da etiqueta").fill("Políticas internas");
    await page.getByRole("button", { name: "Criar etiqueta" }).click();
    await expect(page.getByRole("checkbox", { name: "Políticas internas" })).toBeChecked();

    // A página Etiquetas, no menu do administrador.
    await page.goto("/etiquetas");
    await expect(page.getByRole("heading", { name: "Etiquetas" })).toBeVisible();
    await expect(page.getByText("1 documento")).toBeVisible();

    const politicas = page.getByRole("listitem").filter({ hasText: "politicas" });
    await politicas.getByRole("button", { name: "Renomear" }).click();
    await politicas.getByLabel("Novo nome").fill("Políticas");
    await politicas.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByText("Etiqueta renomeada.")).toBeVisible();

    page.once("dialog", (d) => void d.accept());
    const internas = page.getByRole("listitem").filter({ hasText: "Políticas internas" });
    await internas.getByRole("button", { name: "Juntar com outra" }).click();
    await internas.getByLabel("Juntar com").selectOption({ label: "Políticas" });
    await internas.getByRole("button", { name: "Juntar", exact: true }).click();
    await expect(page.getByText('"Políticas internas" foi juntada com "Políticas".')).toBeVisible();
    await expect(page.getByRole("listitem")).toHaveCount(1);

    page.once("dialog", (d) => {
      expect(d.message()).toContain("Ela está em uso (1 documento)");
      void d.accept();
    });
    await page.getByRole("button", { name: "Apagar" }).click();
    await expect(page.getByText('"Políticas" foi apagada.')).toBeVisible();
    await expect(page.getByText("A empresa ainda não tem etiquetas.")).toBeVisible();
  });
});
