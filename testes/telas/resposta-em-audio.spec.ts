/**
 * A resposta em áudio (M12-14) na tela: o administrador escolhe no canal "sempre por escrito" e o idioma padrão; na
 * página do agente, sem conta que fala, o cartão da voz avisa que as respostas saem por escrito. A escolha da voz e
 * a amostra, com a conta que fala, estão em testes/src/resposta-em-audio.test.ts.
 */
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA, semPasskey } from "./ajuda.ts";

async function entrarComoAdministrador(page: Page, email: string) {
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

test.describe("o agente responde em áudio", () => {
  let admin: PessoaDeTeste;
  let agenteId = "";
  let canalId = "";

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`voz-${test.info().project.name}`, {
      nome: "Vera Voz",
      perfil: "administrador",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const quem = (await c.query<{ id: string }>("select id from pessoas where email = $1", [admin.email]))
      .rows[0]?.id;
    agenteId = (
      await c.query<{ id: string }>(
        `insert into agentes (empresa_id, nome, tipo, papel, responsavel_id, situacao)
         values ($1, 'Atendente de voz', 'interno', 'atendimento', $2, 'pausado') returning id`,
        [admin.empresaId, quem],
      )
    ).rows[0]?.id as string;
    canalId = (
      await c.query<{ id: string }>(
        `insert into canais_de_contato (empresa_id, nome, provedor, situacao, criado_por, finalidade, agente_id)
         values ($1, 'WhatsApp da voz', 'evolution', 'conectado', $2, 'clientes', $3) returning id`,
        [admin.empresaId, quem, agenteId],
      )
    ).rows[0]?.id as string;
    await c.end();
  });

  test.beforeEach(async () => {
    await semPasskey(admin.email);
  });

  test.afterAll(async () => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from canais_de_contato where empresa_id = $1", [admin.empresaId]);
    await c.query("delete from agentes where empresa_id = $1", [admin.empresaId]);
    await c.end();
    await admin.limpar();
  });

  test("o canal escolhe como o agente responde; sem conta que fala, o agente avisa que responde por escrito", async ({
    page,
  }) => {
    await entrarComoAdministrador(page, admin.email);

    await page.goto("/canais");
    await page.getByLabel("Quando responder em áudio").selectOption("sempre_texto");
    await page.getByLabel("Idioma padrão").selectOption("en");
    // Decisão 0143: a empresa pode deixar as respostas sempre em português.
    await expect(page.getByLabel("Responder no idioma do cliente")).toBeChecked();
    await page.getByLabel("Responder no idioma do cliente").uncheck();
    await page.getByRole("button", { name: "Salvar as respostas" }).click();
    await expect(page.getByText("Respostas do agente salvas.")).toBeVisible();
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const canal = await c.query(
      "select respostas_do_agente, idioma_padrao, responder_no_idioma_do_cliente from canais_de_contato where id = $1",
      [canalId],
    );
    expect(canal.rows[0]).toEqual({
      respostas_do_agente: "sempre_texto",
      idioma_padrao: "en",
      responder_no_idioma_do_cliente: false,
    });

    await c.end();

    // Sem conta da empresa que fala, o cartão avisa que o agente responde por escrito.
    await page.goto(`/agentes/${agenteId}?aba=configuracao`);
    await expect(page.getByText("Voz nas respostas em áudio")).toBeVisible();
    await expect(
      page.getByText(/Nenhuma conta fala as respostas: o agente responde por escrito/),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Salvar voz" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("a amostra da voz toca pelo blob (a regra de segurança do site barra áudio de endereço data:)", async ({
    page,
  }) => {
    await page.route(`**/api/agentes/${agenteId}/voz`, (rota) =>
      rota.fulfill({
        json: {
          voz: null,
          conta: {
            provedor: "compativel_openai",
            modelo: "gpt-4o-mini-tts",
            vozes: [{ id: "coral", nome: "coral" }],
            padrao: "coral",
            erro: null,
          },
        },
      }),
    );
    await page.route(`**/api/agentes/${agenteId}/voz/amostra`, (rota) =>
      rota.fulfill({ json: { mime: "audio/mpeg", base64: Buffer.alloc(2048, 1).toString("base64") } }),
    );
    await entrarComoAdministrador(page, admin.email);
    await page.goto(`/agentes/${agenteId}?aba=configuracao`);
    await page.getByRole("button", { name: "Ouvir amostra" }).click();
    await expect(page.getByLabel("Amostra da voz")).toHaveAttribute("src", /^blob:/);
  });
});
