import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * O painel do atendimento (M11-12): a partir dos chamados, os números de agora e do período, as barras por situação,
 * fila e categoria, a tabela por pessoa e a exportação em CSV. Celular primeiro: nada passa da largura.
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

test.describe("atendimento: o painel", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`painel-${test.info().project.name}`, {
      nome: "Lia Loja",
      perfil: "administrador",
    });
    await noBanco(async (c) => {
      const E = admin.empresaId;
      const pessoaId = (
        await c.query<{ id: string }>("select id from pessoas where email = $1", [admin.email])
      ).rows[0]?.id as string;
      const contato = (
        await c.query<{ id: string }>(
          "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Clara Moura', $2) returning id",
          [E, pessoaId],
        )
      ).rows[0]?.id;
      const categoria = (
        await c.query<{ id: string }>(
          "insert into categorias_de_chamado (empresa_id, nome) values ($1, $2) returning id",
          [E, `Cobrança ${randomUUID().slice(0, 4)}`],
        )
      ).rows[0]?.id;
      for (const [n, situacao, estourou, resolvido, minutos] of [
        [1, "aberto", true, null, 0],
        [2, "novo", false, null, 0],
        [3, "resolvido", false, new Date(Date.now() - 3600_000), 150],
      ] as const)
        await c.query(
          `insert into chamados (empresa_id, numero, titulo, contato_id, responsavel_pessoa_id, origem, situacao,
                                 estourou_resposta, resolvido_em, minutos_contados, categoria_id)
           values ($1, $2, 'Chamado do painel', $3, $4, 'equipe', $5, $6, $7, $8, $9)`,
          [E, n, contato, pessoaId, situacao, estourou, resolvido, minutos, categoria],
        );
    });
  });

  test.afterAll(async () => {
    await noBanco(async (c) => {
      for (const tabela of ["chamados", "categorias_de_chamado", "contatos"])
        await c.query(`delete from ${tabela} where empresa_id = $1`, [admin.empresaId]).catch(() => {});
    });
    await admin.limpar();
  });

  test("mostra os números, as barras e a tabela, e exporta o CSV", async ({ page }) => {
    await entrarComPasskey(page, admin.email);
    await page.goto("/atendimento/chamados");
    await expect(page.getByRole("heading", { name: "Chamados", exact: true })).toBeVisible();
    await page.getByRole("main").getByRole("link", { name: "Painel", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Painel do atendimento" })).toBeVisible();
    const agora = page.getByRole("region", { name: "Agora" });
    await expect(agora).toContainText("Em andamento2");
    await expect(agora).toContainText("Prazo estourado1");
    const periodo = page.getByRole("region", { name: "No período" });
    await expect(periodo).toContainText("Resolvidos no período1");
    await expect(periodo).toContainText("Solução2 h 30 min");
    await expect(page.getByRole("list", { name: "Abertos por categoria" })).toContainText("Cobrança");
    await expect(page.getByRole("row", { name: /Lia Loja/ })).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exportar CSV" }).click();
    const arquivo = await download;
    expect(arquivo.suggestedFilename()).toBe("painel-do-atendimento_30-dias.csv");
    const csv = await readFile((await arquivo.path()) as string, "utf8");
    expect(csv).toContain("Pessoa;Agente;Em andamento");
    expect(csv).toContain("Lia Loja;;2;1;");

    await page.locator("#painel-periodo").selectOption("7");
    await expect(periodo).toContainText("Abertos no período3");
  });
});
