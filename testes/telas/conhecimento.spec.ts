/**
 * Base de conhecimento (M9-14) na tela: o administrador escreve um documento com etiqueta, envia um .md, abre,
 * edita e arquiva, e escolhe as etiquetas que o coordenador lê. A busca e o alcance de cada agente estão em
 * testes/src/conhecimento.test.ts.
 */
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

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

test.describe("base de conhecimento", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`base-${test.info().project.name}`, {
      nome: "Bia Base",
      perfil: "administrador",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("insert into etiquetas (empresa_id, nome, cor) values ($1, 'Atendimento', '#2563eb')", [
      admin.empresaId,
    ]);
    await c.end();
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("escreve, envia, edita e arquiva documentos, e escolhe as etiquetas do agente", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Bia!$/ })).toBeVisible();

    await page.goto("/agentes");
    await page.getByRole("link", { name: "Base de conhecimento" }).click();
    await expect(page.getByRole("heading", { name: "Base de conhecimento" })).toBeVisible();

    // Escrever na tela, com a etiqueta.
    await page.getByRole("button", { name: "Escrever documento" }).click();
    await page.getByLabel("Título (é o nome que o agente cita)").fill("Perguntas frequentes");
    await page
      .getByLabel("Texto (use # para os títulos das seções)")
      .fill("# Garantia\n\nOs sites têm garantia de 90 dias.");
    await page.getByRole("checkbox", { name: "Atendimento" }).check();
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText(/Documento guardado/)).toBeVisible();

    // Enviar um .md, sem etiqueta: o aviso de que nenhum agente lê.
    await page.getByRole("button", { name: "Enviar arquivo" }).click();
    await page.getByLabel("Título (é o nome que o agente cita)").fill("Política de trocas");
    await page.getByLabel("Arquivo").setInputFiles({
      name: "trocas.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# Trocas\n\nTrocamos em até 7 dias."),
    });
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText(/Documento guardado/)).toBeVisible();
    await expect(page.getByText("Sem etiqueta: nenhum agente lê")).toBeVisible();

    // Abrir, editar o texto e arquivar.
    await page.getByRole("button", { name: "Perguntas frequentes" }).click();
    await expect(page.getByText("Os sites têm garantia de 90 dias.")).toBeVisible();
    await page.getByRole("button", { name: "Editar" }).click();
    await page.getByLabel("Texto", { exact: true }).fill("# Garantia\n\nOs sites têm garantia de 180 dias.");
    await page.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByText("Documento salvo.")).toBeVisible();
    await expect(page.getByText("Os sites têm garantia de 180 dias.")).toBeVisible();
    await page.getByRole("button", { name: "Política de trocas" }).click();
    await page.getByRole("button", { name: "Arquivar" }).last().click();
    await expect(page.getByText("Documento arquivado: nenhum agente lê.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Política de trocas" })).toHaveCount(0);

    // As etiquetas do coordenador.
    await page.goto("/agentes");
    await page.getByRole("link", { name: /^Coordenador/ }).click();
    await page.getByRole("tab", { name: "Configuração" }).click();
    await expect(page.getByText(/ainda não consulta nenhum documento/)).toBeVisible();
    await page.getByRole("checkbox", { name: "Atendimento" }).check();
    await page.getByRole("button", { name: "Salvar etiquetas" }).click();
    await expect(page.getByText(/Etiquetas salvas/)).toBeVisible();
    await expect(page.getByText(/Consulta 1 documento da/)).toBeVisible();
  });
});
