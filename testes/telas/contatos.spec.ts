import { expect, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, entrar, type PessoaDeTeste } from "./ajuda.ts";

/**
 * Contatos (M7-01): cadastrar uma organização e uma pessoa dela pela tela (o telefone brasileiro ganha o +55), o aviso
 * de e-mail repetido com o botão Juntar, juntar os dois, e ligar o contato a uma tarefa.
 */
test.describe("contatos", () => {
  let pessoa: PessoaDeTeste;

  test.beforeAll(async () => {
    pessoa = await criarPessoaDeTeste(`contatos-${test.info().project.name}`, {
      nome: "Ana Contatos",
      // O gestor vê, cadastra e junta todos os contatos (o administrador precisaria do 2FA no teste).
      perfil: "gestor_area",
      area: "comercial",
    });
  });

  test.afterAll(async () => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from contatos where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from tarefas where empresa_id = $1", [pessoa.empresaId]);
    await c.end();
    await pessoa.limpar();
  });

  test("cadastra, avisa o repetido, junta e liga à tarefa", async ({ page }) => {
    await entrar(page, pessoa.email);
    const org = await page.request.post("/api/contatos", {
      data: { tipo: "organizacao", nome: "Acme Ltda" },
    });
    expect(org.ok(), await org.text()).toBe(true);

    await page.goto("/contatos");
    await page.getByRole("button", { name: "Novo contato" }).click();
    await page.getByLabel("Nome", { exact: true }).fill("Beatriz Lima");
    await page.getByRole("group", { name: "Papel" }).getByRole("button", { name: "Cliente" }).click();
    await page.getByLabel("E-mail, telefone ou endereço").fill("bia@acme.invalid");
    await page.getByRole("button", { name: "Acrescentar" }).click();
    await page.getByLabel("Tipo").selectOption("telefone");
    await page.getByLabel("E-mail, telefone ou endereço").fill("(11) 98765-4321");
    await page.getByRole("button", { name: "Acrescentar" }).click();
    await expect(page.getByText("+55 11 98765-4321")).toBeVisible();
    await page.getByLabel("Ligar a uma organização").fill("Acme");
    await page.getByRole("button", { name: /Acme Ltda/ }).click();
    await page.getByLabel("Cargo em Acme Ltda").fill("Diretora");
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Beatriz Lima" })).toBeVisible();
    const primeiraUrl = page.url();
    await expect(page.getByRole("link", { name: /Acme Ltda/ })).toBeVisible();

    // Outro cadastro com o mesmo e-mail: o aviso aparece, com o Juntar.
    const outro = await page.request.post("/api/contatos", {
      data: { tipo: "pessoa", nome: "Bia (recepção)" },
    });
    const outroId = (await outro.json()).contato.id as string;
    await page.goto(`/contatos/${outroId}`);
    await page.getByRole("button", { name: "Editar" }).click();
    await page.getByLabel("E-mail, telefone ou endereço").fill("bia@acme.invalid");
    await page.getByRole("button", { name: "Acrescentar" }).click();
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText(/já existe em outro contato/)).toBeVisible();

    // Cadastrar pela tela uma terceira pessoa com o mesmo e-mail: a ficha nova já mostra o aviso com o Juntar.
    await page.goto("/contatos");
    await page.getByRole("button", { name: "Novo contato" }).click();
    await page.getByLabel("Nome", { exact: true }).fill("Recepção Acme");
    await page.getByLabel("E-mail, telefone ou endereço").fill("bia@acme.invalid");
    await page.getByRole("button", { name: "Acrescentar" }).click();
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Recepção Acme" })).toBeVisible();
    await expect(page.getByText(/já existe em outro contato/).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Juntar" }).first()).toBeVisible();
    // Na lista, os repetidos ficam marcados, e o filtro mostra só eles.
    await page.goto("/contatos");
    await expect(page.getByText("Possível repetido").first()).toBeVisible();
    await page.getByRole("button", { name: "Possíveis repetidos" }).click();
    await expect(page.getByRole("link", { name: /^Acme Ltda/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Recepção Acme/ })).toBeVisible();

    // Juntar a recepção na Beatriz, a partir da ficha da Beatriz.
    page.on("dialog", (d) => void d.accept());
    await page.goto(`${primeiraUrl}?juntar=${outroId}`);
    await expect(page.getByText("Qual nome fica?")).toBeVisible();
    await page.getByRole("button", { name: "Juntar", exact: true }).click();
    await expect(page.getByText("Contatos juntados.")).toBeVisible();
    await page.goto(`/contatos/${outroId}`);
    await expect(page).toHaveURL(primeiraUrl);

    // Ligar à tarefa.
    const t = await page.request.post("/api/tarefas", { data: { titulo: "Proposta para a Beatriz" } });
    const tarefaId = (await t.json()).id as string;
    await page.goto(`/tarefas/${tarefaId}`);
    await page.getByLabel("Ligar um contato").fill("Beatriz");
    await page.getByRole("button", { name: /Beatriz Lima/ }).click();
    await expect(page.getByRole("link", { name: "Beatriz Lima" })).toBeVisible();
    await page.goto(primeiraUrl);
    await expect(page.getByRole("link", { name: /^Proposta para a Beatriz/ })).toBeVisible();
  });

  test("o contato ligado pelo sistema já vale e só tem o x para tirar", async ({ page }) => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const quem = (
      await c.query<{ pessoa_id: string }>("select pessoa_id from vinculos where empresa_id = $1 limit 1", [
        pessoa.empresaId,
      ])
    ).rows[0]?.pessoa_id;
    const k = await c.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Carla Indício', $2) returning id",
      [pessoa.empresaId, quem],
    );
    const t = await c.query<{ id: string }>(
      `insert into tarefas (empresa_id, titulo, criada_por_pessoa_id) values ($1, 'Ligar para Carla Indício', $2) returning id`,
      [pessoa.empresaId, quem],
    );
    await c.query(
      `insert into contatos_de_tarefa (empresa_id, tarefa_id, contato_id, ordem, origem)
       values ($1, $2, $3, 0, 'indicio')`,
      [pessoa.empresaId, t.rows[0]?.id, k.rows[0]?.id],
    );
    await c.end();

    await entrar(page, pessoa.email);
    await page.goto(`/tarefas/${t.rows[0]?.id}`);
    const secao = page.getByRole("region", { name: "Contatos" });
    await expect(secao.getByRole("link", { name: "Carla Indício" })).toBeVisible();
    await expect(secao.getByText("ligado pelo sistema")).toBeVisible();
    await expect(secao.getByRole("button", { name: /Confirmar/ })).toHaveCount(0);
    await secao.getByRole("button", { name: "Não é deste contato: Carla Indício" }).click();
    await expect(secao.getByRole("link", { name: "Carla Indício" })).toHaveCount(0);
  });
});
