import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA, semPasskey } from "./ajuda.ts";

/**
 * O chamado a partir das conversas (M11-04): o botão "Abrir chamado" na caixa leva as últimas mensagens e vira o
 * link para o chamado, a ficha do chamado mostra que veio da conversa, e o canal de suporte se liga em Canais.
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
  await expect(page.getByRole("heading", { name: /, Beto!$/ })).toBeVisible();
}

const semPassarDaTela = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("atendimento: o chamado a partir das conversas", () => {
  let admin: PessoaDeTeste;
  let conversaId = "";

  test.beforeAll(async () => {
    const projeto = test.info().project.name;
    admin = await criarPessoaDeTeste(`chamado-conversa-${projeto}`, {
      nome: "Beto Suporte",
      perfil: "administrador",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const quem = (await c.query<{ id: string }>("select id from pessoas where email = $1", [admin.email]))
      .rows[0]?.id;
    // Com agente no canal, o cartão mostra também a venda sem humano (M9), que tinha a mesma chave do suporte.
    const agente = await c.query<{ id: string }>(
      "insert into agentes (empresa_id, nome, responsavel_id) values ($1, 'Agente do canal', $2) returning id",
      [admin.empresaId, quem],
    );
    const canal = await c.query<{ id: string }>(
      `insert into canais_de_contato (empresa_id, nome, provedor, situacao, criado_por, finalidade, agente_id)
       values ($1, 'WhatsApp do suporte', 'evolution', 'conectado', $2, 'clientes', $3) returning id`,
      [admin.empresaId, quem, agente.rows[0]?.id],
    );
    const contato = await c.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Rita Cliente', $2) returning id",
      [admin.empresaId, quem],
    );
    conversaId = (
      await c.query<{ id: string }>(
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, situacao,
                                             ultimo_a_responder, ultima_mensagem_em)
         values ($1, $2, $3, '+5511944443333', 'esperando_equipe', 'contato', now()) returning id`,
        [admin.empresaId, canal.rows[0]?.id, contato.rows[0]?.id],
      )
    ).rows[0]?.id as string;
    for (const [texto, atras] of [
      ["Meu pedido chegou sem a tampa", "3 minutes"],
      ["Consigo trocar só a peça?", "1 minute"],
    ])
      await c.query(
        `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, enviada_em)
         values ($1, $2, $3, 'chegou', 'contato', 'texto', $4, now() - $5::interval)`,
        [admin.empresaId, conversaId, canal.rows[0]?.id, texto, atras],
      );
    await c.end();
  });

  test.beforeEach(async () => {
    await semPasskey(admin.email);
  });

  test.afterAll(async () => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from chamados where empresa_id = $1", [admin.empresaId]);
    await c.query("update canais_de_contato set agente_id = null where empresa_id = $1", [admin.empresaId]);
    await c.query("delete from agentes where empresa_id = $1", [admin.empresaId]);
    await c.end();
    await admin.limpar();
  });

  test("abre o chamado pela conversa, uma vez só, e liga o canal de suporte", async ({ page }) => {
    await entrarComoAdministrador(page, admin.email);

    await page.goto(`/conversas/${conversaId}`);
    const conversa = page.getByRole("region", { name: "Conversa aberta" });
    await conversa.getByRole("button", { name: "Abrir chamado" }).click();
    await expect(page.getByText("Chamado #1 aberto com as últimas mensagens.")).toBeVisible();
    const link = conversa.getByRole("link", { name: "Chamado #1" });
    await expect(link).toBeVisible();
    await expect(conversa.getByRole("button", { name: "Abrir chamado" })).toHaveCount(0);
    expect(await semPassarDaTela(page)).toBe(true);

    // A ficha do chamado traz o título da última mensagem e as mensagens na descrição.
    await link.click();
    await expect(page.getByRole("heading", { name: /Consigo trocar só a peça\?/ })).toBeVisible();
    await expect(page.getByText(/Cliente \(.+\): Meu pedido chegou sem a tampa/)).toBeVisible();
    await expect(page.getByText("abriu o chamado a partir da conversa")).toBeVisible();

    // De volta à conversa, continua o link (a conversa tem um chamado em andamento por vez).
    await page.goto(`/conversas/${conversaId}`);
    await expect(conversa.getByRole("link", { name: "Chamado #1" })).toBeVisible();

    // O canal de suporte em Canais.
    await page.goto("/canais");
    // Cada vez que a tela recarrega os canais, o bloco do suporte continua um só (a chave repetida o multiplicava).
    await page.getByRole("button", { name: "Configurar a assinatura" }).click();
    for (let i = 0; i < 2; i++) {
      await page.getByRole("button", { name: "Salvar a assinatura" }).click();
      await expect(page.getByText("Assinatura salva.")).toBeVisible();
    }
    await expect(page.getByRole("button", { name: "Configurar a venda sem humano" })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Configurar o suporte" })).toHaveCount(1);
    await page.getByRole("button", { name: "Configurar o suporte" }).click();
    await page.getByLabel(/Toda conversa nova vira chamado/).check();
    await expect(page.getByLabel("Categoria dos chamados")).toBeVisible();
    await page.getByLabel("Fila dos chamados").selectOption({ label: "A da categoria (ou a padrão)" });
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText("Canal de suporte salvo.")).toBeVisible();
    await expect(page.getByText("· toda conversa vira chamado")).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);
  });
});
