import { expect, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, entrar, type PessoaDeTeste } from "./ajuda.ts";

/** O link de agendamento (M13-05, decisão 0156): ligar no Perfil e o cliente marcar pela página, sem login. */
test.describe("link de agendamento", () => {
  let pessoa: PessoaDeTeste;

  test.beforeAll(async () => {
    pessoa = await criarPessoaDeTeste(`agendamento-${test.info().project.name}`, {
      nome: "Ana Agenda",
      perfil: "funcionario",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const p = await c.query<{ id: string }>("select id from pessoas where email = $1", [pessoa.email]);
    // Todo dia, o dia inteiro, para ter horário a qualquer hora em que o teste rodar.
    const semana = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [String(i), [["00:00", "24:00"]]]));
    await c.query(
      "insert into expedientes (empresa_id, pessoa_id, expediente, segue_feriados) values ($1, $2, $3, false)",
      [pessoa.empresaId, p.rows[0]?.id, JSON.stringify(semana)],
    );
    await c.end();
  });

  test.afterAll(async () => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from emails_aos_contatos where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from eventos where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from links_de_agendamento where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from contatos where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from expedientes where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from avisos where empresa_id = $1", [pessoa.empresaId]);
    await c.end();
    await pessoa.limpar();
  });

  test("a pessoa liga o link no Perfil e o cliente marca pela página, no fuso dele", async ({
    page,
    browser,
  }) => {
    await entrar(page, pessoa.email);
    await page.goto("/perfil");
    const ligar = page.getByLabel("Receber marcações pelo link");
    await expect(ligar).not.toBeChecked();
    await ligar.check();
    await expect(page.getByText("Link ligado.")).toBeVisible();
    const url = (await page.locator("code", { hasText: "/agendar/" }).textContent()) ?? "";
    const caminho = new URL(url).pathname;

    // O cliente, sem login.
    const cliente = await browser.newPage();
    await cliente.goto(caminho);
    await expect(cliente.getByRole("heading", { name: "Reunião com Ana" })).toBeVisible();
    await cliente
      .getByText(/^\d\d:\d\d$/)
      .first()
      .click();
    await cliente.getByLabel("Seu nome").fill("Lia Cliente");
    await cliente.getByLabel("Seu e-mail").fill(`lia-${test.info().project.name}@cliente.invalid`);
    await cliente.getByRole("button", { name: "Marcar reunião" }).click();
    await expect(cliente.getByText(/Reunião marcada/)).toBeVisible({ timeout: 30_000 });
    await expect(cliente.getByText("Sua resposta:")).toBeVisible();
    await cliente.close();
  });
});
