import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * "Falar com o suporte" (M11-13): o Dono escolhe a empresa que atende, a pessoa pede ajuda pelo botão do topo e pelo
 * aviso de erro (com o número de rastreio), o suporte responde pela tela de chamados e a pessoa vê a resposta em
 * "Meus pedidos ao suporte". A empresa do suporte vale para a plataforma inteira: roda só no computador (o tamanho
 * do celular é conferido na mesma página), e no fim a escolha volta ao que era.
 */
const semPassarDaTela = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function noBanco<T>(trabalho: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: BANCO_DONO });
  await c.connect();
  try {
    return await trabalho(c);
  } finally {
    await c.end();
  }
}

async function entrarComPasskey(page: Page, email: string) {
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
  await expect(page.getByRole("heading", { name: /, Lia!$/ })).toBeVisible();
}

test.describe("atendimento: falar com o suporte", () => {
  let lia: PessoaDeTeste;
  let antes: string | null = null;

  test.beforeAll(async () => {
    test.skip(test.info().project.name !== "computador", "a empresa do suporte é uma só na plataforma");
    lia = await criarPessoaDeTeste("suporte", { nome: "Lia Loja", perfil: "administrador" });
    await noBanco(async (c) => {
      antes =
        (
          await c.query<{ id: string | null }>(
            "select empresa_do_suporte_id as id from acesso.regras_da_plataforma",
          )
        ).rows[0]?.id ?? null;
      await c.query(
        "insert into papeis_plataforma (pessoa_id, papel) select id, 'dono' from pessoas where email = $1",
        [lia.email],
      );
    });
  });

  test.afterAll(async () => {
    if (!lia) return;
    await noBanco(async (c) => {
      await c.query("update acesso.regras_da_plataforma set empresa_do_suporte_id = $1", [antes]);
      await c.query(
        "delete from papeis_plataforma where pessoa_id = (select id from pessoas where email = $1)",
        [lia.email],
      );
      for (const tabela of ["chamados", "contatos"])
        await c.query(`delete from ${tabela} where empresa_id = $1`, [lia.empresaId]).catch(() => {});
    });
    await lia.limpar();
  });

  test("o Dono liga o suporte, a pessoa pede ajuda e acompanha a resposta", async ({ page }) => {
    await entrarComPasskey(page, lia.email);
    await page.goto("/plataforma/regras");
    await page.getByLabel("Empresa que atende").selectOption(lia.empresaId);
    await expect(page.getByText("Pronto: os pedidos de ajuda viram chamados nessa empresa.")).toBeVisible();

    // Pelo aviso de erro: o pedido já leva o número de rastreio.
    const numero = "0123456789abcdef0123456789abcdef";
    await page.route("**/api/tarefas?**", (rota) =>
      rota.fulfill({
        status: 500,
        headers: { "x-rastreio": numero, "content-type": "application/json" },
        body: JSON.stringify({ code: "ERRO_INTERNO", message: "Erro interno." }),
      }),
    );
    await page.goto("/tarefas");
    const aviso = page.getByRole("alert").filter({ hasText: "Algo deu errado do nosso lado." });
    await aviso.getByRole("button", { name: "Falar com o suporte" }).click();
    const janela = page.getByRole("dialog", { name: "Falar com o suporte" });
    await expect(janela.getByLabel("Do que se trata")).toHaveValue("Deu erro numa tela");
    await expect(janela.getByText("o número de rastreio do erro")).toBeVisible();
    await page.setViewportSize({ width: 375, height: 760 });
    expect(await semPassarDaTela(page)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 800 });
    await janela.getByLabel("O que aconteceu").fill("A lista de tarefas não abre.");
    await janela.getByRole("button", { name: "Enviar ao suporte" }).click();
    await expect(janela.getByText(/Pedido #\d+ enviado/)).toBeVisible();
    await janela.getByRole("link", { name: "Acompanhar o pedido" }).click();
    await expect(page.getByRole("heading", { name: /Deu erro numa tela/ })).toBeVisible();
    await expect(page.getByText(`Número de rastreio: ${numero}`)).toBeVisible();
    await expect(page.getByText("Tela: /tarefas")).toBeVisible();
    const pedido = page.url();

    // O suporte (aqui, a própria empresa da Lia) responde pela tela de chamados.
    await page.unroute("**/api/tarefas?**");
    await page.goto("/atendimento/chamados");
    await page
      .getByRole("link", { name: /Deu erro numa tela/ })
      .first()
      .click();
    await expect(
      page.getByText("Quem pediu vê a resposta no Mago OS e recebe um e-mail com o link."),
    ).toBeVisible();
    await page.getByLabel("Resposta para o cliente").fill("Já corrigimos. Tente de novo.");
    await page.getByRole("button", { name: "Enviar resposta" }).click();
    await expect(
      page.getByText("Resposta salva: quem pediu vê no Mago OS e recebe por e-mail."),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Linha do tempo" }).getByText("Já corrigimos. Tente de novo."),
    ).toBeVisible();

    await page.goto(pedido);
    await expect(page.getByText("Já corrigimos. Tente de novo.")).toBeVisible();
    await page.getByLabel("Responder").fill("Funcionou, obrigada.");
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect(page.getByText("Funcionou, obrigada.")).toBeVisible();

    // O botão do topo e a lista dos pedidos.
    await page.goto("/suporte");
    await expect(page.getByRole("link", { name: /Deu erro numa tela/ })).toBeVisible();
    await page.getByRole("banner").getByRole("button", { name: "Falar com o suporte" }).click();
    await expect(page.getByRole("dialog", { name: "Falar com o suporte" })).toBeVisible();
  });
});
