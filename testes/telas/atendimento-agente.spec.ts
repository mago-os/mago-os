import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA, semPasskey } from "./ajuda.ts";

/**
 * A resposta sugerida pelo agente no chamado (M11-05): a ficha mostra por onde ela sai, a pessoa muda o texto e envia
 * (a linha do tempo diz que foi com a sugestão do agente) ou descarta.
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
  await expect(page.getByRole("heading", { name: /, Lia!$/ })).toBeVisible();
}

const semPassarDaTela = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("atendimento: a resposta sugerida pelo agente", () => {
  let admin: PessoaDeTeste;
  let chamadoId = "";
  let agenteId = "";

  test.beforeAll(async () => {
    const projeto = test.info().project.name;
    admin = await criarPessoaDeTeste(`chamado-sugestao-${projeto}`, {
      nome: "Lia Suporte",
      perfil: "administrador",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const quem = (await c.query<{ id: string }>("select id from pessoas where email = $1", [admin.email]))
      .rows[0]?.id;
    const contato = await c.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Rui Cliente', $2) returning id",
      [admin.empresaId, quem],
    );
    agenteId = (
      await c.query<{ id: string }>(
        "insert into agentes (empresa_id, nome, responsavel_id) values ($1, 'Agente de suporte', $2) returning id",
        [admin.empresaId, quem],
      )
    ).rows[0]?.id as string;
    chamadoId = (
      await c.query<{ id: string }>(
        `insert into chamados (empresa_id, numero, titulo, contato_id, responsavel_pessoa_id, origem, situacao)
         values ($1, 1, 'Segunda via do boleto', $2, $3, 'equipe', 'aberto') returning id`,
        [admin.empresaId, contato.rows[0]?.id, quem],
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
    await c.query("delete from chamados where empresa_id = $1", [admin.empresaId]);
    await c.query("delete from agentes where empresa_id = $1", [admin.empresaId]);
    await c.end();
    await admin.limpar();
  });

  const sugerir = async (texto: string) => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query(
      `insert into sugestoes_do_chamado (empresa_id, chamado_id, agente_id, canal, texto)
       values ($1, $2, $3, 'portal', $4)`,
      [admin.empresaId, chamadoId, agenteId, texto],
    );
    await c.end();
  };

  test("a pessoa muda a sugestão e envia, ou descarta", async ({ page }) => {
    await sugerir("O link da segunda via está no portal.");
    await entrarComoAdministrador(page, admin.email);
    await page.goto(`/atendimento/chamados/${chamadoId}`);
    const sugestao = page.getByRole("region", { name: "Sugestão do agente" });
    await expect(sugestao.getByText("Resposta sugerida por Agente de suporte, só no portal.")).toBeVisible();
    // O contato sem e-mail: a tela diz por que o e-mail não aparece e leva à ficha.
    await expect(page.getByText(/O contato não tem e-mail\./)).toBeVisible();
    await expect(page.getByRole("link", { name: "Cadastre na ficha do contato" })).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);
    await sugestao.getByLabel("Texto da sugestão").fill("Oi, Rui! O link da segunda via está no portal.");
    await sugestao.getByRole("button", { name: "Enviar editada" }).click();
    await expect(page.getByText("Resposta salva no chamado: o cliente vê no portal.")).toBeVisible();
    await expect(sugestao).toHaveCount(0);
    await expect(page.getByText("respondeu ao cliente no portal, com a sugestão do agente")).toBeVisible();

    await sugerir("Posso ajudar em algo mais?");
    await page.reload();
    await page
      .getByRole("region", { name: "Sugestão do agente" })
      .getByRole("button", { name: "Descartar" })
      .click();
    await expect(page.getByText("Sugestão descartada.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Sugestão do agente" })).toHaveCount(0);
  });
});
