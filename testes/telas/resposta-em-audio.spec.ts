/**
 * A resposta em áudio (M12-14) na tela: o administrador escolhe no canal "sempre por escrito" e o idioma padrão, e na
 * página do agente a voz e a velocidade (sem o serviço voz no teste de tela, a amostra avisa). As regras do envio
 * estão em testes/src/resposta-em-audio.test.ts.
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

  test("o canal escolhe como o agente responde; o agente escolhe a voz", async ({ page }) => {
    await entrarComoAdministrador(page, admin.email);

    await page.goto("/canais");
    await page.getByLabel("Quando responder em áudio").selectOption("sempre_texto");
    await page.getByLabel("Idioma padrão").selectOption("en");
    await page.getByRole("button", { name: "Salvar as respostas" }).click();
    await expect(page.getByText("Respostas do agente salvas.")).toBeVisible();
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const canal = await c.query(
      "select respostas_do_agente, idioma_padrao from canais_de_contato where id = $1",
      [canalId],
    );
    expect(canal.rows[0]).toEqual({ respostas_do_agente: "sempre_texto", idioma_padrao: "en" });

    await page.goto(`/agentes/${agenteId}`);
    await expect(page.getByText("Voz nas respostas em áudio")).toBeVisible();
    await expect(page.getByText(/Para vozes pagas, escolha em Agentes › Contas de IA/)).toBeVisible();
    await page.getByLabel("Velocidade").selectOption("1.25");
    await page.getByRole("button", { name: "Salvar voz" }).click();
    await expect(page.getByText("Voz salva.")).toBeVisible();
    const agente = await c.query("select voz from agentes where id = $1", [agenteId]);
    expect(agente.rows[0]?.voz).toEqual({ paga: false, nome: null, velocidade: 1.25 });
    await c.end();
    // Sem o serviço voz no teste de tela, a amostra grátis avisa (sem quebrar a página).
    await page.getByRole("button", { name: "Ouvir amostra" }).click();
    await expect(
      page.getByText("A voz grátis não está ligada neste servidor.", { exact: true }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
