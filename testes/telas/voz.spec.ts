/**
 * A voz em tempo real (M12-16) nas telas: Agentes › Voz salva quem pode usar e o limite, sem conta mostra o caminho
 * para Contas de IA, e o cartão "Voz na conversa" do Perfil mostra por que a voz em tempo real não está liberada e,
 * liberada (rota simulada), pede o aviso da primeira vez antes de escolher.
 */
import { expect, type Page, test } from "@playwright/test";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

async function entrar(page: Page, email: string) {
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
  await ipProprio(page);
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
  await expect(page.getByRole("heading", { name: /, Vera!$/ })).toBeVisible();
}

test.describe("voz em tempo real", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`voz-${test.info().project.name}`, {
      nome: "Vera Voz",
      perfil: "administrador",
    });
  });
  test.afterAll(async () => {
    await admin.limpar();
  });

  test("Agentes › Voz salva quem pode usar e o limite do mês", async ({ page }) => {
    await entrar(page, admin.email);
    await page.goto("/agentes");
    await page.getByRole("link", { name: "Voz", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Voz", exact: true })).toBeVisible();
    await expect(page.getByText("Nenhuma conta faz a voz em tempo real.")).toBeVisible();
    await expect(page.getByLabel("Ninguém (só texto)")).toBeChecked();

    await page.getByLabel("Alguns perfis e pessoas").check();
    await page.getByLabel("Funcionários").check();
    await page.getByLabel("Limite do mês em US$ (vazio: sem limite próprio)").fill("12,50");
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText("Configuração da voz salva.")).toBeVisible();

    await page.reload();
    await expect(page.getByLabel("Alguns perfis e pessoas")).toBeChecked();
    await expect(page.getByLabel("Funcionários")).toBeChecked();
    await expect(page.getByLabel("Limite do mês em US$ (vazio: sem limite próprio)")).toHaveValue("12,5");
    await expect(page.getByText(/Neste mês: US\$\s?0,00 em 0 min de US\$\s?12,50/)).toBeVisible();
  });

  test("o Perfil mostra por que a voz em tempo real não está liberada", async ({ page }) => {
    await entrar(page, admin.email);
    await page.goto("/perfil");
    const cartao = page
      .locator("div")
      .filter({ has: page.getByText("Voz na conversa", { exact: true }) })
      .last();
    await expect(page.getByLabel("Só texto")).toBeChecked();
    await expect(page.getByLabel("Voz em tempo real (paga pela empresa)")).toBeDisabled();
    await expect(cartao.getByText("A empresa ainda não tem uma conta de voz em tempo real.")).toBeVisible();
  });

  test("decisão 0147: o administrador deixa cada pessoa escolher o nome do coordenador, e a conversa usa o nome", async ({
    page,
  }) => {
    await entrar(page, admin.email);
    // Desligada (o padrão), o Perfil não mostra o campo.
    await page.goto("/perfil");
    await expect(page.getByLabel("Só texto")).toBeVisible();
    await expect(page.getByLabel("Como você quer chamar o coordenador")).toHaveCount(0);
    await page.goto("/agentes/voz");
    const chave = page.getByLabel("Cada pessoa pode escolher como chamar o coordenador no Perfil");
    await expect(chave).not.toBeChecked();
    await chave.check();
    await page.getByRole("button", { name: "Salvar o rosto" }).click();
    await expect(page.getByText("Configuração da voz salva.")).toBeVisible();

    await page.goto("/perfil");
    const campo = page.getByLabel("Como você quer chamar o coordenador");
    await expect(campo).toHaveAttribute("placeholder", "Coordenador");
    await campo.fill("Merlin");
    await page.getByRole("button", { name: "Salvar o nome" }).click();
    await expect(page.getByText("Nome do coordenador salvo.")).toBeVisible();
    await page.goto("/conversa");
    await expect(page.getByText("Fale com o Merlin")).toBeVisible();

    // Voltar ao da empresa.
    await page.goto("/perfil");
    await page.getByRole("button", { name: "Voltar ao da empresa" }).click();
    await expect(page.getByLabel("Como você quer chamar o coordenador")).toHaveValue("");
    await page.goto("/conversa");
    await expect(page.getByText("Fale com o Coordenador")).toBeVisible();
  });

  test("liberada, a primeira escolha pede o aviso do provedor", async ({ page }) => {
    const minha = {
      preferencia: "texto",
      avisoAceito: false,
      tempoReal: { liberada: true, motivo: null, provedor: "google" },
    };
    const enviados: unknown[] = [];
    await page.route("**/api/voz/minha", async (rota) => {
      if (rota.request().method() === "POST") {
        enviados.push(rota.request().postDataJSON());
        minha.preferencia = "tempo_real";
        minha.avisoAceito = true;
      }
      await rota.fulfill({ json: minha });
    });
    await entrar(page, admin.email);
    await page.goto("/perfil");
    await page.getByLabel("Voz em tempo real (paga pela empresa)").click();
    const aviso = page.getByRole("region", { name: "Aviso da voz em tempo real" });
    await expect(aviso).toContainText("o áudio vai direto do seu aparelho para o provedor de voz (Google)");
    expect(enviados).toHaveLength(0);
    await aviso.getByRole("button", { name: "Entendi, usar" }).click();
    await expect(page.getByLabel("Voz em tempo real (paga pela empresa)")).toBeChecked();
    expect(enviados).toEqual([{ voz: "tempo_real", aceitoOAviso: true }]);
  });
});
