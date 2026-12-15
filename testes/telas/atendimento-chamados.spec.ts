import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, entrar, ipProprio, type PessoaDeTeste, SENHA, semPasskey } from "./ajuda.ts";

/**
 * Atendimento > Chamados (M11-03): abrir um chamado, a nota interna, a resposta por e-mail, a resposta pronta com o
 * nome do contato, mudar a situação, criar a tarefa, dividir e juntar, a lista com as visões e o chamado na ficha do
 * contato. E quem não é do atendimento não vê nada disso.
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

async function entrarComoAdministrador(page: Page, email: string) {
  await autenticadorVirtual(page);
  await ipProprio(page);
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
  await expect(page.getByRole("heading", { name: /, Alba!$/ })).toBeVisible();
}

const semPassarDaTela = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("atendimento: chamados", () => {
  let admin: PessoaDeTeste;
  let vendedor: PessoaDeTeste;
  let contatoId = "";

  test.beforeAll(async () => {
    const projeto = test.info().project.name;
    admin = await criarPessoaDeTeste(`chamados-${projeto}`, { nome: "Alba Atende", perfil: "administrador" });
    vendedor = await criarPessoaDeTeste(`chamados-vendas-${projeto}`, {
      nome: "Vito Vendas",
      perfil: "funcionario",
      area: "vendas",
      empresaId: admin.empresaId as string,
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const k = await c.query<{ id: string }>(
      `insert into contatos (empresa_id, tipo, nome, criado_por)
         select $1, 'pessoa', 'Clara Cliente', id from pessoas where email = $2 returning id`,
      [admin.empresaId, admin.email],
    );
    contatoId = k.rows[0]?.id as string;
    await c.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
         values ($1, $2, 'email', 'clara@cliente.invalid', true)`,
      [admin.empresaId, contatoId],
    );
    await c.end();
  });

  test.beforeEach(async () => {
    await semPasskey(admin.email);
  });

  test.afterAll(async () => {
    // A tarefa e os chamados prendem o administrador (responsável): saem antes dele.
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from tarefas where empresa_id = $1", [admin.empresaId]);
    await c.query("delete from chamados where empresa_id = $1", [admin.empresaId]);
    await c.end();
    await vendedor.limpar();
    await admin.limpar();
  });

  test("abre, responde, anota, divide, junta e cria a tarefa", async ({ page }) => {
    await entrarComoAdministrador(page, admin.email);

    // A resposta pronta com o primeiro nome do contato, nas configurações.
    await page.goto("/atendimento/configuracoes");
    await page.getByRole("button", { name: "Nova resposta pronta" }).click();
    await page.locator("#pronta-nome").fill("boas-vindas");
    await page.locator("#pronta-texto").fill("Olá, {primeiro_nome}! Já estamos vendo o chamado {numero}.");
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText("Resposta pronta criada.")).toBeVisible();

    // O menu leva à lista; abrir um chamado novo leva à ficha.
    await page.goto("/atendimento");
    await expect(page.getByRole("heading", { name: "Chamados", exact: true })).toBeVisible();
    await expect(page.getByText("Nenhum chamado nesta visão.")).toBeVisible();
    await page.getByRole("button", { name: "Novo chamado" }).click();
    await page.getByLabel("Do que se trata").fill("Não consigo emitir a segunda via");
    await page.locator("#chamado-contato").fill("Clara");
    await page.getByRole("button", { name: "Clara Cliente" }).click();
    // Um link longo, como os das mensagens trazidas da conversa, quebra a linha e não sai do quadro dos dados.
    const link = `https://teste.osmago.com/p/${"x".repeat(80)}`;
    await page.locator("#chamado-descricao").fill(`O boleto está em ${link}`);
    await page.getByRole("button", { name: "Abrir chamado" }).click();
    await expect(page.getByRole("heading", { name: /Não consigo emitir a segunda via/ })).toBeVisible();
    const textoDaDescricao = page.getByText(link);
    await expect(textoDaDescricao).toBeVisible();
    const caixaDoTexto = await textoDaDescricao.boundingBox();
    const caixaDosDados = await page
      .getByRole("heading", { name: "Dados" })
      .locator("xpath=ancestor::*[@data-slot='card'][1]")
      .boundingBox();
    expect(
      caixaDoTexto &&
        caixaDosDados &&
        caixaDoTexto.x + caixaDoTexto.width <= caixaDosDados.x + caixaDosDados.width,
    ).toBe(true);
    const fichaUrl = page.url();

    // A nota interna fica só para a equipe.
    await page.getByRole("tab", { name: "Nota interna" }).click();
    await page.getByLabel("Nota interna (só a equipe vê)").fill("Conferir o boleto no banco.");
    await page.getByRole("button", { name: "Salvar nota" }).click();
    await expect(page.getByText("Nota salva.")).toBeVisible();
    const linha = page.getByRole("region", { name: "Linha do tempo" });
    await expect(linha.getByText("Conferir o boleto no banco.")).toBeVisible();
    await expect(linha.getByText("escreveu uma nota interna")).toBeVisible();

    // A resposta pronta já vem com o nome; vai por e-mail.
    await page.getByRole("tab", { name: "Responder ao cliente" }).click();
    await page.getByRole("button", { name: "Respostas prontas" }).click();
    await page.getByRole("button", { name: /\/boas-vindas/ }).click();
    const resposta = page.getByLabel("Resposta para o cliente");
    await expect(resposta).toHaveValue("Olá, Clara! Já estamos vendo o chamado 1.");
    await page.getByLabel("Por onde").selectOption("email");
    await page.getByRole("button", { name: "Enviar resposta" }).click();
    await expect(page.getByText("Resposta na fila do e-mail: sai em instantes.")).toBeVisible();
    await expect(linha.getByText("respondeu ao cliente por e-mail")).toBeVisible();

    // A situação muda pela ficha.
    await page.getByLabel("Situação").selectOption("esperando_cliente");
    await expect(page.getByText("Situação: Esperando o cliente.")).toBeVisible();

    // A tarefa fica ligada ao chamado.
    await page.getByRole("button", { name: "Criar tarefa" }).click();
    await page.getByLabel("O que fazer").fill("Ligar para o banco");
    await page
      .getByRole("group", { name: "Criar tarefa" })
      .getByRole("button", { name: "Criar tarefa" })
      .click();
    await expect(page.getByText("Tarefa criada e ligada ao chamado.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Ligar para o banco" })).toBeVisible();

    // Dividir em dois: nasce o Nº 2.
    await page.getByRole("button", { name: "Dividir em dois" }).click();
    await page.getByLabel("Do que trata o novo chamado").fill("Mudar o e-mail de cobrança");
    await page.getByRole("button", { name: "Criar o novo chamado" }).click();
    await expect(page.getByText("Chamado Nº 2 criado a partir deste.")).toBeVisible();

    // Juntar o Nº 2 de volta neste.
    await page.getByRole("button", { name: "Juntar chamados" }).click();
    await page.getByRole("checkbox", { name: /Nº 2 Mudar o e-mail de cobrança/ }).check();
    await page.getByRole("button", { name: "Juntar a este" }).click();
    await expect(page.getByText("Chamado juntado a este.")).toBeVisible();
    await expect(linha.getByText("juntou o chamado Nº 2 a este")).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);

    // A lista: nos meus está o Nº 1 (o 2 fechou ao juntar); em todos com qualquer situação, os dois.
    await page.goto("/atendimento/chamados");
    const lista = page.getByRole("list", { name: "Lista de chamados" });
    await expect(lista.getByText("Não consigo emitir a segunda via")).toBeVisible();
    await expect(lista.getByText("Mudar o e-mail de cobrança")).toHaveCount(0);
    await page.getByRole("button", { name: "Todos", exact: true }).click();
    await page.getByText(/^Filtros/).click();
    await page.getByLabel("Situação").selectOption("");
    await expect(lista.getByText("Mudar o e-mail de cobrança")).toBeVisible();
    await page.getByRole("button", { name: "Estourados" }).click();
    await expect(page.getByText("Nenhum chamado nesta visão.")).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);

    // O chamado aparece na ficha do contato e leva de volta à ficha do chamado.
    await page.goto(`/contatos/${contatoId}`);
    const ligados = page.getByRole("region", { name: "Chamados ligados" });
    await ligados.getByRole("link", { name: /Não consigo emitir a segunda via/ }).click();
    await expect(page).toHaveURL(fichaUrl);
  });

  test("quem não é do atendimento não vê os chamados", async ({ page }) => {
    await entrar(page, vendedor.email);
    await expect(page.getByRole("link", { name: "Atendimento", exact: true })).toHaveCount(0);
    await page.goto("/atendimento/chamados");
    await expect(page.getByRole("heading", { name: "Chamados", exact: true })).toHaveCount(0);
    await page.goto(`/contatos/${contatoId}`);
    await expect(page.getByRole("region", { name: "Chamados ligados" })).toHaveCount(0);
  });
});
