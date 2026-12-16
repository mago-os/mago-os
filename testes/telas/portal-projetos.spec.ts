import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { contrasteDoTexto, criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * Os projetos do cliente no portal (M11-09): a equipe marca no projeto o que o cliente vê e pede a aprovação na tarefa;
 * a cliente vê a entrega no início, abre o projeto e a tarefa (sem o que não foi marcado), aprova com o código do
 * e-mail, pede ajuste em outra entrega e escreve para a equipe. Celular primeiro: nada passa da largura da tela.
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

test.describe("atendimento: projetos no portal do cliente", () => {
  let admin: PessoaDeTeste;
  let pessoaId: string;
  let contatoId: string;
  const I: Record<string, string> = {};
  const endereco = `projetos-${randomUUID().slice(0, 8)}`;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`portal-projetos-${test.info().project.name}`, {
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
        `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
         values ($1, $2, 'email', 'clara@teste.invalid', true)`,
        [E, contatoId],
      );
      await c.query(
        "insert into acessos_ao_portal (empresa_id, contato_id, origem, criado_por) values ($1, $2, 'convite', $3)",
        [E, contatoId, pessoaId],
      );
      const espaco = (
        await c.query<{ id: string }>(
          "insert into espacos (empresa_id, nome) values ($1, 'Clientes') returning id",
          [E],
        )
      ).rows[0]?.id;
      I.projeto = (
        await c.query<{ id: string }>(
          "insert into projetos (empresa_id, espaco_id, nome, diretor_id) values ($1, $2, 'Site novo', $3) returning id",
          [E, espaco, pessoaId],
        )
      ).rows[0]?.id as string;
      await c.query(
        "insert into contatos_de_projeto (empresa_id, projeto_id, contato_id) values ($1, $2, $3)",
        [E, I.projeto, contatoId],
      );
      I.lista = (
        await c.query<{ id: string }>(
          "insert into listas (empresa_id, projeto_id, nome, ordem) values ($1, $2, 'Criação', 0) returning id",
          [E, I.projeto],
        )
      ).rows[0]?.id as string;
      const status = (
        await c.query<{ id: string }>(
          `insert into status_de_projeto (empresa_id, projeto_id, nome, cor, tipo, ordem)
           values ($1, $2, 'A fazer', '#888888', 'a_fazer', 0), ($1, $2, 'Feito', '#22aa55', 'concluida', 1)
           returning id`,
          [E, I.projeto],
        )
      ).rows[0]?.id;
      for (const [k, titulo] of [
        ["home", "Layout da home"],
        ["logo", "Logo novo"],
        ["interna", "Orçamento interno"],
      ] as const)
        I[k] = (
          await c.query<{ id: string }>(
            `insert into tarefas (empresa_id, titulo, descricao, projeto_id, lista_id, status_do_projeto_id,
                                  criada_por_pessoa_id, responsavel_pessoa_id)
             values ($1, $2, 'SEGREDO da equipe', $3, $4, $5, $6, $6) returning id`,
            [E, titulo, I.projeto, I.lista, status, pessoaId],
          )
        ).rows[0]?.id as string;
    });
  });

  test.afterAll(async () => {
    await noBanco(async (c) => {
      await c.query("delete from tarefas where empresa_id = $1", [admin.empresaId]);
      await c.query("delete from projetos where empresa_id = $1", [admin.empresaId]);
      await c.query("delete from espacos where empresa_id = $1", [admin.empresaId]);
      await c.query("delete from contatos where empresa_id = $1", [admin.empresaId]);
      await c.query("delete from portais_do_cliente where empresa_id = $1", [admin.empresaId]);
    });
    await admin.limpar();
  });

  test("a equipe marca o que o cliente vê e pede a aprovação", async ({ page }) => {
    await entrarComPasskey(page, admin.email);
    await page.goto(`/projetos/${I.projeto}`);
    await page.getByText("Portal do cliente (oculto)").click();
    await expect(page.getByText("Entram no portal: Clara Moura.")).toBeVisible();
    await page.getByLabel("Mostrar este projeto no portal").check();
    await page.getByLabel("Etapa: Criação").check();
    await page.getByRole("checkbox", { name: "Layout da home", exact: true }).check();
    await page.getByRole("checkbox", { name: "Logo novo", exact: true }).check();
    await expect(page.getByText("Portal do cliente (visível)")).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);

    await page.goto(`/tarefas/${I.home}`);
    const cartao = page.locator('[aria-label="Portal do cliente"]');
    await expect(cartao.getByText("O cliente vê esta tarefa")).toBeVisible();
    await cartao.getByRole("button", { name: "Pedir aprovação do cliente" }).click();
    await cartao.getByLabel("Recado ao cliente (opcional)").fill("Segue a primeira versão.");
    await cartao.getByRole("button", { name: "Mandar para o cliente" }).click();
    await expect(cartao.getByText(/Pedido feito/)).toBeVisible();
    await expect(cartao.getByText("Esperando aprovação")).toBeVisible();
    await page.goto(`/tarefas/${I.interna}`);
    await expect(page.getByText("O cliente não vê esta tarefa")).toHaveCount(0);
  });

  test("a cliente vê, aprova com o código, pede ajuste e escreve para a equipe", async ({ page }) => {
    // Os pedidos da equipe (o que a tela do outro teste faz), para este teste não depender da ordem.
    await noBanco(async (c) => {
      await c.query("update projetos set visivel_ao_cliente = true where id = $1", [I.projeto]);
      await c.query("update listas set visivel_ao_cliente = true where id = $1", [I.lista]);
      await c.query("update tarefas set visivel_ao_cliente = true where id = any($1::uuid[])", [
        [I.home, I.logo],
      ]);
      await c.query("delete from entregas_para_aprovar where empresa_id = $1", [admin.empresaId]);
      await c.query(
        `insert into entregas_para_aprovar (empresa_id, tarefa_id, mensagem, dias_para_responder, responder_ate,
                                            pedida_por_pessoa_id)
         values ($1, $2, 'Segue a primeira versão.', 5, now() + interval '5 days', $4),
                ($1, $3, 'Duas opções de logo.', 5, now() + interval '5 days', $4)`,
        [admin.empresaId, I.home, I.logo, pessoaId],
      );
    });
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
    const esperando = page.getByRole("list", { name: "Entregas esperando você" });
    await expect(esperando).toContainText("Layout da home");
    await expect(esperando).toContainText("Logo novo");

    await page.getByRole("link", { name: "Ver projetos" }).click();
    await expect(page.getByRole("heading", { name: "Meus projetos" })).toBeVisible();
    await page.getByRole("link", { name: /Site novo/ }).click();
    await expect(page.getByRole("heading", { name: "Criação" })).toBeVisible();
    await expect(page.getByText("Orçamento interno")).toHaveCount(0);
    // O aviso laranja da entrega continua legível com o aparelho no escuro.
    await page.emulateMedia({ colorScheme: "dark" });
    expect(
      await contrasteDoTexto(page.getByText("entrega esperando a sua aprovação").first()),
    ).toBeGreaterThan(4.5);
    await page.emulateMedia({ colorScheme: "light" });
    expect(
      await contrasteDoTexto(page.getByText("entrega esperando a sua aprovação").first()),
    ).toBeGreaterThan(4.5);
    expect(await semPassarDaTela(page)).toBe(true);

    await page.getByRole("link", { name: /Layout da home/ }).click();
    await expect(page.getByRole("heading", { name: "Layout da home" })).toBeVisible();
    await expect(page.getByText("SEGREDO")).toHaveCount(0);
    await expect(page.getByText("Segue a primeira versão.")).toBeVisible();
    await page.getByRole("button", { name: "Aprovar" }).click();
    await expect(page.getByLabel("Código que chegou no seu e-mail")).toBeVisible();
    // O código do e-mail (no teste, o e-mail vai para o registro): o banco guarda só o resumo, então o teste troca.
    await noBanco((c) =>
      c.query(
        `update codigos_do_portal set segredo_hash = encode(sha256(convert_to(id::text || ':123456', 'UTF8')), 'hex')
          where finalidade = 'aprovar_entrega' and empresa_id = $1`,
        [admin.empresaId],
      ),
    );
    await page.getByLabel("Código que chegou no seu e-mail").fill("123456");
    await page.getByRole("button", { name: "Confirmar a aprovação" }).click();
    await expect(page.getByText("Entrega aprovada. Obrigado!")).toBeVisible();
    await expect(page.getByText("Aprovei a entrega.")).toBeVisible();

    await page.getByLabel("Escrever para a equipe").fill("Ficou lindo, obrigada!");
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect(page.getByRole("region", { name: "Conversa com a equipe" })).toContainText(
      "Ficou lindo, obrigada!",
    );

    await page.goto(`/portal/${endereco}/tarefas/${I.logo}`);
    await page.getByRole("button", { name: "Pedir ajuste" }).click();
    await page.getByLabel("O que precisa mudar?").fill("Prefiro a opção azul, mais clara.");
    await page.getByRole("button", { name: "Mandar o pedido de ajuste" }).click();
    await expect(page.getByText("Pedido de ajuste enviado à equipe.")).toBeVisible();
    await expect(page.getByText("Ajuste pedido: Prefiro a opção azul, mais clara.")).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);
  });
});
