import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * A pesquisa de satisfação (M11-11): a equipe liga a pesquisa em Atendimento › Configurações; o cliente dá a nota pelo
 * link público e pelo portal; a nota aparece na ficha do chamado e no resumo dos últimos 30 dias. Celular primeiro:
 * nada passa da largura.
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

test.describe("atendimento: a pesquisa de satisfação", () => {
  let admin: PessoaDeTeste;
  let pessoaId: string;
  let contatoId: string;
  const endereco = `pesquisa-${randomUUID().slice(0, 8)}`;

  /** Um chamado resolvido com a pesquisa já enviada; devolve o chamado e o código do link. */
  async function chamadoComPesquisa(canal: "email" | "portal"): Promise<{ chamado: string; codigo: string }> {
    const codigo = randomBytes(32).toString("base64url");
    return noBanco(async (c) => {
      const E = admin.empresaId;
      const numero = (
        await c.query<{ n: number }>(
          "select coalesce(max(numero), 0) + 1 as n from chamados where empresa_id = $1",
          [E],
        )
      ).rows[0]?.n;
      const chamado = (
        await c.query<{ id: string }>(
          `insert into chamados (empresa_id, numero, titulo, contato_id, responsavel_pessoa_id, origem, situacao,
                                 resolvido_em)
           values ($1, $2, $3, $4, $5, 'equipe', 'resolvido', now()) returning id`,
          [E, numero, `Problema no site ${numero}`, contatoId, pessoaId],
        )
      ).rows[0]?.id as string;
      await c.query(
        `insert into pesquisas_de_satisfacao (empresa_id, origem, chamado_id, contato_id, pessoa_id, situacao, canal,
                                              token_hash, enviar_em, enviada_em)
         values ($1, 'chamado', $2, $3, $4, 'enviada', $5, $6, now(), now())`,
        [E, chamado, contatoId, pessoaId, canal, createHash("sha256").update(codigo).digest("hex")],
      );
      return { chamado, codigo };
    });
  }

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`satisfacao-${test.info().project.name}`, {
      nome: "Lia Loja",
      perfil: "administrador",
    });
    await noBanco(async (c) => {
      const E = admin.empresaId;
      pessoaId = (await c.query<{ id: string }>("select id from pessoas where email = $1", [admin.email]))
        .rows[0]?.id as string;
      await c.query(
        "insert into centrais_de_ajuda (empresa_id, endereco, atualizada_por) values ($1, $2, $3)",
        [E, endereco, pessoaId],
      );
      await c.query(
        "insert into portais_do_cliente (empresa_id, ligado, atualizado_por) values ($1, true, $2)",
        [E, pessoaId],
      );
      contatoId = (
        await c.query<{ id: string }>(
          "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Clara Moura', $2) returning id",
          [E, pessoaId],
        )
      ).rows[0]?.id as string;
      await c.query(
        "insert into acessos_ao_portal (empresa_id, contato_id, origem, criado_por) values ($1, $2, 'convite', $3)",
        [E, contatoId, pessoaId],
      );
    });
  });

  test.afterAll(async () => {
    await noBanco(async (c) => {
      const E = admin.empresaId;
      for (const tabela of [
        "avisos",
        "pesquisas_de_satisfacao",
        "chamados",
        "contatos",
        "portais_do_cliente",
        "configuracoes_do_atendimento",
      ])
        await c.query(`delete from ${tabela} where empresa_id = $1`, [E]).catch(() => {});
    });
    await admin.limpar();
  });

  test("a equipe liga a pesquisa e muda a espera", async ({ page }) => {
    await entrarComPasskey(page, admin.email);
    await page.goto("/atendimento/configuracoes");
    await expect(page.getByRole("heading", { name: "Pesquisa de satisfação" })).toBeVisible();
    const caixa = page.getByRole("checkbox", { name: /^Depois do chamado resolvido/ });
    await expect(caixa).not.toBeChecked();
    await caixa.click();
    await expect(caixa).toBeChecked();
    await expect(page.getByText("Pesquisa salva.")).toBeVisible();
    await page.getByLabel("Esperar (minutos)").fill("30");
    await page.getByRole("button", { name: "Salvar a espera" }).click();
    await expect(page.getByLabel("Esperar (minutos)")).toHaveValue("30");
    expect(await semPassarDaTela(page)).toBe(true);
  });

  test("o cliente dá a nota pelo link e a equipe vê na ficha e no resumo", async ({ page }) => {
    const { chamado, codigo } = await chamadoComPesquisa("email");
    await ipProprio(page);
    await page.goto(`/s/${codigo}`);
    await expect(page.getByRole("heading", { name: "Como foi o atendimento?" })).toBeVisible();
    await expect(page.getByText(/Sua opinião sobre o chamado Nº \d+: Problema no site/)).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);
    await page.getByRole("button", { name: "Nota 2: Ruim" }).click();
    await page.getByLabel("Quer contar mais? (opcional)").fill("Demorou para responder.");
    await page.getByRole("button", { name: "Enviar a nota" }).click();
    await expect(page.getByText("Obrigado! Recebemos a sua nota 2 de 5.")).toBeVisible();
    // Abrir de novo: já respondida.
    await page.reload();
    await expect(page.getByText("Obrigado! Recebemos a sua nota 2 de 5.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar a nota" })).toHaveCount(0);

    await entrarComPasskey(page, admin.email);
    await page.goto(`/atendimento/chamados/${chamado}`);
    await expect(page.getByRole("heading", { name: "Pesquisa de satisfação" })).toBeVisible();
    await expect(page.getByText("2 de 5")).toBeVisible();
    await expect(page.getByText("Demorou para responder.")).toBeVisible();
    await page.goto("/atendimento/configuracoes");
    const baixas = page.getByRole("list", { name: "Notas baixas" });
    await expect(baixas.getByRole("listitem").first()).toContainText("Clara Moura");
  });

  test("a cliente do portal avalia no início", async ({ page }) => {
    await chamadoComPesquisa("portal");
    await ipProprio(page);
    const token = randomBytes(32).toString("base64url");
    await noBanco((c) =>
      c.query(
        `insert into codigos_do_portal (empresa_id, acesso_id, finalidade, meio, destino, segredo_hash, vale_ate)
         select empresa_id, id, 'entrar', 'email', 'clara@teste.invalid', $2, now() + interval '15 minutes'
           from acessos_ao_portal where contato_id = $1`,
        [contatoId, createHash("sha256").update(token).digest("hex")],
      ),
    );
    await page.goto(`/portal/${endereco}/entrar#${token}`);
    await expect(page.getByRole("heading", { name: "Olá, Clara!" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Avalie o atendimento" })).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);
    await page.getByRole("button", { name: "Nota 5: Ótimo" }).click();
    await page.getByRole("button", { name: "Enviar a nota" }).click();
    await expect(page.getByText("Obrigado! Recebemos a sua nota.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar a nota" })).toHaveCount(0);
  });
});
