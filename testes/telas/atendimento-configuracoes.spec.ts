import { expect, type Page, test } from "@playwright/test";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * Atendimento > Configurações (M11-02): o administrador vê a fila padrão, cria uma fila com rodízio, uma categoria em
 * dois níveis, muda um prazo, salva o horário e traz os feriados nacionais.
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

test.describe("atendimento: configurações", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`atend-cfg-${test.info().project.name}`, {
      nome: "Alice Atende",
      perfil: "administrador",
    });
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("filas, categorias, prazos, horário e feriados", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Alice!$/ })).toBeVisible();

    await page.goto("/atendimento/configuracoes");
    await expect(page.getByRole("heading", { name: "Configurar o atendimento" })).toBeVisible();
    await expect(page.getByText("Atendimento (padrão)")).toBeVisible();
    // O agente de suporte (M11-05): sem agente de atendimento ativo, a triagem fica desligada e a tela diz o caminho.
    await expect(page.getByLabel("Agente que faz a triagem")).toHaveValue("");
    await expect(
      page.getByText("Nenhum agente de atendimento ativo. Crie um em Agentes para ligar a triagem."),
    ).toBeVisible();

    await page.getByRole("button", { name: "Nova fila" }).click();
    await page.locator("#fila-nome").fill("Suporte técnico");
    await page.getByLabel("Distribuição").selectOption("rodizio");
    await page.getByRole("checkbox", { name: "Alice Atende" }).check();
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText("Fila criada.")).toBeVisible();
    await expect(page.getByText("Suporte técnico", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Nova categoria" }).click();
    await page.locator("#categoria-nome").fill("Financeiro");
    await page.getByLabel("Prioridade de início").selectOption("alta");
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText("Categoria criada.")).toBeVisible();
    await page.getByRole("button", { name: "Nova categoria" }).click();
    await page.locator("#categoria-nome").fill("Segunda via");
    await page.getByLabel("Dentro de").selectOption({ label: "Financeiro" });
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText("Segunda via", { exact: true })).toBeVisible();

    await page.getByLabel("Horas para responder, prioridade Urgente").fill("0,5");
    await page.getByRole("button", { name: "Salvar prazos" }).click();
    await expect(page.getByText("Prazos salvos.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Horas para responder, prioridade Urgente")).toHaveValue("0,5");

    await page.getByRole("checkbox", { name: "Sábado" }).check();
    await page.getByLabel("Início, Sábado").fill("09:00");
    await page.getByLabel("Fim, Sábado").fill("13:00");
    await page.getByRole("button", { name: "Salvar horário" }).click();
    await expect(page.getByText("Horário salvo.")).toBeVisible();

    await page.getByLabel("Ano dos feriados nacionais").fill("2027");
    await page.getByRole("button", { name: "Trazer os feriados nacionais" }).click();
    await expect(page.getByText("10 feriados nacionais de 2027 acrescentados.")).toBeVisible();
    // Nada passa da largura da tela (no celular também).
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.getByText("25/12/2027 · Natal")).toBeVisible();
  });
});
