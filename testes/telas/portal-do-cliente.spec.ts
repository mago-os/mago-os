import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * O portal do cliente (M11-07): o administrador liga o portal em Atendimento › Configurações e convida a contato pela
 * ficha. A cliente entra pelo link do e-mail (o código some do endereço), vê os dados dela e sai; pede um link novo
 * (a resposta não diz se ela tem acesso). De volta à ficha, a equipe vê o último acesso e tira o acesso.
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

test.describe("atendimento: portal do cliente", () => {
  let admin: PessoaDeTeste;
  let contatoId: string;
  const endereco = `portal-${randomUUID().slice(0, 8)}`;
  const emailDaCliente = `clara-${randomUUID().slice(0, 8)}@teste.invalid`;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`portal-${test.info().project.name}`, {
      nome: "Lia Loja",
      perfil: "administrador",
    });
    contatoId = await noBanco(async (c) => {
      const pessoa = await c.query<{ id: string }>("select id from pessoas where email = $1", [admin.email]);
      await c.query(
        "insert into centrais_de_ajuda (empresa_id, endereco, atualizada_por) values ($1, $2, $3)",
        [admin.empresaId, endereco, pessoa.rows[0]?.id],
      );
      const k = await c.query<{ id: string }>(
        "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Clara Moura', $2) returning id",
        [admin.empresaId, pessoa.rows[0]?.id],
      );
      const id = k.rows[0]?.id as string;
      await c.query(
        `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
         values ($1, $2, 'email', $3, true)`,
        [admin.empresaId, id, emailDaCliente],
      );
      return id;
    });
  });

  test.afterAll(async () => {
    await noBanco(async (c) => {
      await c.query("delete from contatos where empresa_id = $1", [admin.empresaId]);
      await c.query("delete from portais_do_cliente where empresa_id = $1", [admin.empresaId]);
    });
    await admin.limpar();
  });

  test("ligar o portal, convidar e a cliente entrar pelo link", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Lia!$/ })).toBeVisible();

    // Na ficha, com o portal desligado, a equipe vê onde ligar.
    await page.goto(`/contatos/${contatoId}`);
    await expect(page.getByText("Este contato ainda não tem acesso ao portal.")).toBeVisible();
    await page.getByRole("link", { name: "Ligue em Atendimento › Configurações" }).click();

    await expect(page.getByRole("heading", { name: "Configurar o atendimento" })).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(`/portal/${endereco}$`) })).toBeVisible();
    await page.getByRole("checkbox", { name: /^Portal no ar/ }).click();
    await expect(page.getByText("Portal salvo.")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /^Portal no ar/ })).toBeChecked();
    expect(await semPassarDaTela(page)).toBe(true);

    // O convite pela ficha.
    await page.goto(`/contatos/${contatoId}`);
    await page.getByRole("button", { name: "Convidar para o portal" }).click();
    await expect(page.getByText(`Convite mandado para ${emailDaCliente}.`)).toBeVisible();
    await expect(page.getByText(/ativo desde .*, convidado pela equipe/)).toBeVisible();
    await expect(page.getByText("ainda não entrou")).toBeVisible();
    await expect(page.getByRole("button", { name: "Mandar o convite de novo" })).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);

    // O link do e-mail (no teste, o e-mail vai para o registro: o link entra direto no banco, só o resumo).
    const token = randomBytes(32).toString("base64url");
    await noBanco((c) =>
      c.query(
        `insert into codigos_do_portal (empresa_id, acesso_id, finalidade, meio, destino, segredo_hash, vale_ate)
         select empresa_id, id, 'entrar', 'email', $2, $3, now() + interval '15 minutes'
           from acessos_ao_portal where contato_id = $1`,
        [contatoId, emailDaCliente, createHash("sha256").update(token).digest("hex")],
      ),
    );

    // A cliente, sem login da equipe.
    const cliente = await page.context().browser()?.newPage();
    if (!cliente) throw new Error("sem navegador");
    await ipProprio(cliente);
    await cliente.goto(`/portal/${endereco}/entrar#${token}`);
    await expect(cliente.getByRole("heading", { name: "Olá, Clara!" })).toBeVisible();
    await expect(cliente).toHaveURL(new RegExp(`/portal/${endereco}$`));
    await expect(cliente.getByText(emailDaCliente)).toBeVisible();
    expect(await semPassarDaTela(cliente)).toBe(true);
    // De volta mais tarde, a sessão continua.
    await cliente.goto(`/portal/${endereco}`);
    await expect(cliente.getByRole("heading", { name: "Olá, Clara!" })).toBeVisible();
    await cliente.getByRole("button", { name: "Sair", exact: true }).click();
    await expect(cliente.getByText("Você saiu do portal.")).toBeVisible();
    await expect(cliente.getByRole("heading", { name: "Entrar no portal" })).toBeVisible();
    // O mesmo link não entra de novo.
    await cliente.goto(`/portal/${endereco}/entrar#${token}`);
    await expect(cliente.getByText(/já foi usado.*Peça um link novo abaixo\./)).toBeVisible();
    // Pedir um link novo: a resposta não diz se o e-mail tem acesso.
    await cliente.getByLabel("Seu e-mail").fill("ninguem@teste.invalid");
    await cliente.getByRole("button", { name: "Receber o link" }).click();
    await expect(
      cliente.getByText(/Se este e-mail tiver acesso ao portal, o link chega em instantes\./),
    ).toBeVisible();
    expect(await semPassarDaTela(cliente)).toBe(true);
    await cliente.close();

    // A equipe vê o último acesso e tira o acesso.
    await page.reload();
    await expect(page.getByText("ainda não entrou")).toHaveCount(0);
    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "Tirar o acesso" }).click();
    await expect(page.getByText("Acesso tirado. O contato saiu do portal.")).toBeVisible();
    await expect(page.getByText(/tirado em /)).toBeVisible();
    await expect(page.getByRole("button", { name: "Convidar para o portal" })).toBeVisible();
  });

  test("endereço que não existe", async ({ page }) => {
    await page.goto("/portal/nao-existe-este");
    await expect(page.getByRole("heading", { name: "Portal não encontrado" })).toBeVisible();
  });
});
