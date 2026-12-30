import { expect, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, entrar, type PessoaDeTeste } from "./ajuda.ts";

/** A agenda em calendário (M5-07, pedido do Sandro em 24/11/2026): Dia, Semana e Mês, e marcar tocando num horário. */
test.describe("agenda em calendário", () => {
  let pessoa: PessoaDeTeste;

  test.beforeAll(async () => {
    pessoa = await criarPessoaDeTeste(`agenda-${test.info().project.name}`, {
      nome: "Ana Agenda",
      perfil: "funcionario",
    });
  });

  test.afterAll(async () => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from eventos where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from avisos where empresa_id = $1", [pessoa.empresaId]);
    await c.end();
    await pessoa.limpar();
  });

  test("o evento aparece no dia, na semana e no mês; tocar num horário vazio abre o evento novo nele", async ({
    page,
  }) => {
    await entrar(page, pessoa.email);
    const hoje = new Date().toLocaleDateString("en-CA");
    const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const criado = await page.request.post("/api/agenda/eventos", {
      data: {
        titulo: "Reunião de planejamento",
        inicio: { dia: hoje, hora: "10:00" },
        fim: { dia: hoje, hora: "11:30" },
        fuso,
        participantes: [],
      },
    });
    expect(criado.ok(), await criado.text()).toBe(true);

    await page.goto("/agenda");
    const visao = page.getByRole("group", { name: "Visão" });
    for (const nome of ["Semana", "Dia", "Mês"]) {
      await visao.getByRole("button", { name: nome }).click();
      await expect(page.getByRole("link", { name: /Reunião de planejamento/ })).toBeVisible();
    }
    // No dia, tocar às 14h abre o evento novo com 14:00 a 15:00.
    await visao.getByRole("button", { name: "Dia" }).click();
    const coluna = page.getByRole("region", { name: `Dia ${hoje}` });
    await coluna.click({ position: { x: 20, y: 14 * 48 + 5 } });
    await expect(page.getByLabel("Começa às")).toHaveValue("14:00");
    await expect(page.getByLabel("Termina às")).toHaveValue("15:00");
  });
});

/** Expediente, ausências e sugestão de horários (M13-03, decisão 0154). */
test.describe("expediente e sugestão de horários", () => {
  let pessoa: PessoaDeTeste;

  test.beforeAll(async () => {
    pessoa = await criarPessoaDeTeste(`expediente-${test.info().project.name}`, {
      nome: "Bia Expediente",
      perfil: "funcionario",
    });
  });

  test.afterAll(async () => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from eventos where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from ausencias where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from expedientes where empresa_id = $1", [pessoa.empresaId]);
    await c.end();
    await pessoa.limpar();
  });

  test("a pessoa muda o expediente e marca uma ausência no perfil; a agenda sugere horários e preenche", async ({
    page,
  }) => {
    await entrar(page, pessoa.email);
    await page.goto("/perfil");
    await expect(page.getByText("Agora vale o expediente da empresa.", { exact: false })).toBeVisible();
    await page.getByLabel("Começo do almoço, Segunda").fill("12:00");
    await page.getByLabel("Fim do almoço, Segunda").fill("13:00");
    await page.getByRole("button", { name: "Salvar expediente" }).click();
    await expect(page.getByText("Expediente salvo.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Usar o da empresa" })).toBeVisible();

    await page.getByLabel("De", { exact: true }).fill("2031-03-03");
    await page.getByLabel("Até", { exact: true }).fill("2031-03-07");
    await page.getByLabel("Motivo (opcional)").fill("Férias");
    await page.getByRole("button", { name: "Marcar ausência" }).click();
    await expect(page.getByText("03/03/2031 a 07/03/2031 · Férias")).toBeVisible();

    await page.goto("/agenda");
    await page.getByRole("button", { name: "Novo evento" }).click();
    await page.getByLabel("Título").fill("Conversa de alinhamento");
    await page.getByRole("button", { name: "Sugerir horários" }).click();
    const primeira = page.getByRole("button", { name: /às \d\d:\d\d$/ }).first();
    await expect(primeira).toBeVisible();
    const texto = (await primeira.textContent()) ?? "";
    await primeira.click();
    await expect(page.getByLabel("Começa às")).toHaveValue(texto.slice(-5));
  });
});
