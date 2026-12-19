/**
 * Importar um agente (M12-13) na tela: o administrador cola o texto de um GPT (com um segredo), vê o aviso de que a IA
 * não conferiu e o segredo tirado, e importa para um agente novo; depois escolhe um ZIP (lido no navegador) e vê as
 * peças separadas. As regras (peças, segredos, IA, transação, permissão) estão em testes/src/importar-agente.test.ts.
 */
import { deflateRawSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";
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

/** Um ZIP mínimo (um arquivo guardado e um comprimido), sem CRC: o leitor da tela não confere. */
function zip(arquivos: { nome: string; texto: string; comprimir: boolean }[]): Buffer {
  const locais: Buffer[] = [];
  const centrais: Buffer[] = [];
  let posicao = 0;
  for (const a of arquivos) {
    const nome = Buffer.from(a.nome, "utf8");
    const bruto = Buffer.from(a.texto, "utf8");
    const dados = a.comprimir ? deflateRawSync(bruto) : bruto;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(a.comprimir ? 8 : 0, 8);
    local.writeUInt32LE(dados.length, 18);
    local.writeUInt32LE(bruto.length, 22);
    local.writeUInt16LE(nome.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(a.comprimir ? 8 : 0, 10);
    central.writeUInt32LE(dados.length, 20);
    central.writeUInt32LE(bruto.length, 24);
    central.writeUInt16LE(nome.length, 28);
    central.writeUInt32LE(posicao, 42);
    locais.push(local, nome, dados);
    centrais.push(central, nome);
    posicao += 30 + nome.length + dados.length;
  }
  const diretorio = Buffer.concat(centrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(arquivos.length, 8);
  fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(diretorio.length, 12);
  fim.writeUInt32LE(posicao, 16);
  return Buffer.concat([...locais, diretorio, fim]);
}

test.describe("importar um agente", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`importar-${test.info().project.name}`, {
      nome: "Iris Importa",
      perfil: "administrador",
    });
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("texto colado vira um agente novo; o ZIP é lido no navegador", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Iris!$/ })).toBeVisible();

    await page.goto("/agentes");
    await page.getByRole("link", { name: "Importar agente" }).click();
    await expect(page.getByRole("heading", { name: "Importar um agente" })).toBeVisible();

    await page.getByRole("button", { name: "Texto colado" }).click();
    await page
      .getByLabel(/Cole as instruções/)
      .fill(
        "Você é o vendedor da loja.\n\nUse a chave sk-ant-api03-abcdefghijklmnopqrstuvwxyz para consultar.",
      );
    await page.getByLabel(/Nome da origem/).fill("GPT de vendas");
    await page.getByRole("button", { name: "Analisar" }).click();
    await expect(page.getByText(/Não conferido pela IA/)).toBeVisible();
    await expect(page.getByText("Segredos tirados (1)")).toBeVisible();
    await expect(page.getByText("chave de API em texto colado, linha 3")).toBeVisible();
    const pecas = page.getByRole("list", { name: "Peças da importação" });
    await expect(pecas.getByRole("listitem")).toHaveCount(2);
    // A peça já vem sem o segredo (o texto colado continua na caixa de cima, só no navegador).
    await expect(page.getByLabel("Texto de p2")).toHaveValue(
      "Use a chave [segredo removido] para consultar.",
    );

    await page.getByLabel("Nome do agente novo").fill("Vendedor importado");
    await page.getByRole("button", { name: "Importar", exact: true }).click();
    await expect(page.getByText("Agente importado")).toBeVisible();
    await expect(page.getByText(/começou pausado/)).toBeVisible();
    await expect(page.getByText("Parágrafos de instruções: 2")).toBeVisible();

    // O ZIP: a pasta de um agente do Claude Code (um arquivo guardado, um comprimido, um que não entra).
    await page.goto("/agentes/importar");
    await page.getByRole("button", { name: "Arquivo ZIP" }).click();
    await page.getByLabel("Arquivo ZIP").setInputFiles({
      name: "suporte.zip",
      mimeType: "application/zip",
      buffer: zip([
        { nome: "suporte/CLAUDE.md", texto: "Responda sempre em português.", comprimir: false },
        {
          nome: "suporte/.claude/skills/reembolso/SKILL.md",
          texto: "---\nname: reembolso\ndescription: Pedido de reembolso\n---\n\nConfira o prazo.",
          comprimir: true,
        },
        { nome: "suporte/logo.png", texto: "x", comprimir: false },
      ]),
    });
    await expect(page.getByText(/2 arquivo\(s\) lidos; 1 ficaram de fora/)).toBeVisible();
    await page.getByRole("button", { name: "Analisar" }).click();
    await expect(page.getByText(/Skill "reembolso": Pedido de reembolso/)).toBeVisible();
    await expect(page.getByLabel("Texto de p2")).toHaveValue("Responda sempre em português.");
  });
});
