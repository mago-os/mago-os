import { expect, type Page, test } from "@playwright/test";
import { criarPessoaDeTeste, entrar, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * Financeiro > Configurações > Agentes (M10-12): o administrador define e tira o teto de valor dos agentes; o membro
 * da área financeiro vê o teto, sem o campo para mudar. As travas e os modos estão em
 * testes/src/financeiro-agentes.test.ts.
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

test.describe("financeiro: o teto dos agentes", () => {
  let admin: PessoaDeTeste;
  let membro: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`teto-adm-${test.info().project.name}`, {
      nome: "Tina Teto",
      perfil: "administrador",
    });
    membro = await criarPessoaDeTeste(`teto-membro-${test.info().project.name}`, {
      nome: "Moe Membro",
      perfil: "funcionario",
      area: "financeiro",
      ...(admin.empresaId ? { empresaId: admin.empresaId } : {}),
    });
  });

  test.afterAll(async () => {
    await membro?.limpar();
    await admin?.limpar();
  });

  test("o administrador define o teto e tira; o membro vê sem poder mudar", async ({ page, browser }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Tina!$/ })).toBeVisible();

    await page.goto("/financeiro/configuracoes");
    await page.getByRole("tab", { name: "Agentes", exact: true }).click();
    await expect(page.getByText("Sem teto: tudo vai para uma pessoa aprovar.")).toBeVisible();
    const campo = page.getByLabel("Teto por decisão ou baixa (R$)");
    await campo.fill("abc");
    await page.getByRole("button", { name: "Salvar o teto" }).click();
    await expect(page.getByText("Escreva o teto em reais, como 150,00, ou deixe em branco.")).toBeVisible();
    await campo.fill("150,00");
    await page.getByRole("button", { name: "Salvar o teto" }).click();
    await expect(
      page.getByText("Teto salvo: até R$ 150,00, os agentes liberados agem sozinhos."),
    ).toBeVisible();
    await expect(page.getByText("Teto atual: R$ 150,00 por decisão ou baixa.")).toBeVisible();
    await expect(page.getByText(/Mudado por Tina Teto em/)).toBeVisible();

    const outro = await browser.newContext();
    const moe = await outro.newPage();
    await entrar(moe, membro.email);
    await moe.goto("/financeiro/configuracoes");
    await moe.getByRole("tab", { name: "Agentes", exact: true }).click();
    await expect(moe.getByText("Teto atual: R$ 150,00 por decisão ou baixa.")).toBeVisible();
    await expect(moe.getByText("Só o administrador muda o teto.")).toBeVisible();
    await expect(moe.getByLabel("Teto por decisão ou baixa (R$)")).toHaveCount(0);
    await outro.close();

    await campo.fill("");
    await page.getByRole("button", { name: "Salvar o teto" }).click();
    await expect(
      page.getByText("Sem teto: tudo o que os agentes decidirem ou registrarem vai para uma pessoa aprovar."),
    ).toBeVisible();
    await expect(page.getByText("Sem teto: tudo vai para uma pessoa aprovar.")).toBeVisible();
  });
});
