/**
 * Botão de anexar no chat do app (M10-11) na tela: escolher o arquivo mostra a prévia, o X tira antes de enviar, o
 * arquivo que roda programa é barrado na hora, e o enviado aparece na conversa sem os dados para o agente. No
 * celular há também o botão da câmera. O agente usando o arquivo (reembolso, anexo de tarefa), com o modelo falso,
 * está em testes/src/telegram-conversa.test.ts; aqui não há modelo (sem internet).
 */
import { expect, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, entrar, type PessoaDeTeste } from "./ajuda.ts";

// Uma imagem PNG de 1 pixel e um PDF mínimo.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const PDF = Buffer.from("%PDF-1.4\n% recibo\n%%EOF");

async function noBanco<T>(trabalho: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: BANCO_DONO });
  await c.connect();
  try {
    return await trabalho(c);
  } finally {
    await c.end();
  }
}

test.describe("anexar no chat do app", () => {
  let admin: PessoaDeTeste;
  let func: PessoaDeTeste;

  test.beforeAll(async () => {
    const projeto = test.info().project.name;
    admin = await criarPessoaDeTeste(`anexar-chat-admin-${projeto}`, {
      nome: "Alma Admin",
      perfil: "administrador",
    });
    func = await criarPessoaDeTeste(`anexar-chat-${projeto}`, {
      nome: "Rui Func",
      perfil: "funcionario",
      empresaId: admin.empresaId as string,
    });
  });

  test.afterAll(async () => {
    await noBanco(async (c) => {
      await c.query("delete from conversas where empresa_id = $1", [admin.empresaId]);
      await c.query("delete from agentes where empresa_id = $1 and papel = 'especialista'", [
        admin.empresaId,
      ]);
      await c.query("delete from agentes where empresa_id = $1", [admin.empresaId]);
    });
    await func?.limpar();
    await admin?.limpar();
  });

  test("escolhe o recibo, vê a prévia, tira, anexa de novo e envia", async ({ page }) => {
    await entrar(page, func.email);
    await page.goto("/conversa");
    // O coordenador nasce pausado; ligado aqui, a mensagem é aceita (a resposta precisaria de um modelo).
    await expect(page.getByText(/Coordenador ainda está pausado/)).toBeVisible();
    await noBanco((c) =>
      c.query("update agentes set situacao = 'ativo' where empresa_id = $1 and papel = 'coordenador'", [
        admin.empresaId,
      ]),
    );
    await page.reload();
    await expect(page.getByRole("heading", { name: "Fale com o Coordenador" })).toBeVisible();
    await expect(page.getByText(/Coordenador ainda está pausado/)).toHaveCount(0);

    // A câmera só no celular; anexar arquivo nos dois.
    await expect(page.getByRole("button", { name: "Anexar arquivo" })).toBeVisible();
    if (test.info().project.name === "celular")
      await expect(page.getByRole("button", { name: "Tirar foto" })).toBeVisible();
    else await expect(page.getByRole("button", { name: "Tirar foto" })).toBeHidden();

    // O arquivo que roda programa é barrado antes de enviar.
    const escolher = page.getByLabel("Escolher o arquivo");
    await escolher.setInputFiles({ name: "instalar.exe", mimeType: "application/octet-stream", buffer: PDF });
    await expect(page.getByText(/Esse tipo de arquivo não é aceito/)).toBeVisible();
    await expect(page.getByRole("button", { name: /^Tirar o arquivo/ })).toHaveCount(0);

    // A imagem mostra a prévia; o X tira.
    await escolher.setInputFiles({ name: "recibo.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByRole("img", { name: "Prévia de recibo.png" })).toBeVisible();
    await expect(page.getByText(/Esse tipo de arquivo não é aceito/)).toHaveCount(0);
    await page.getByRole("button", { name: "Tirar o arquivo recibo.png" }).click();
    await expect(page.getByRole("img", { name: "Prévia de recibo.png" })).toHaveCount(0);

    // Colar (Cmd+V) uma imagem da área de transferência na caixa de texto vira o anexo, com a prévia.
    await page.getByLabel(/Mensagem para o Coordenador/).evaluate((el, bytes) => {
      const dados = new DataTransfer();
      dados.items.add(new File([new Uint8Array(bytes)], "image.png", { type: "image/png" }));
      el.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: dados, bubbles: true, cancelable: true }),
      );
    }, Array.from(PNG));
    await expect(page.getByRole("img", { name: /^Prévia de imagem-colada-\d+\.png$/ })).toBeVisible();
    await page.getByRole("button", { name: /^Tirar o arquivo imagem-colada-/ }).click();
    await expect(page.getByRole("button", { name: "Enviar" })).toBeDisabled();

    // O PDF, com o que fazer, vai junto.
    await escolher.setInputFiles({ name: "recibo-taxi.pdf", mimeType: "application/pdf", buffer: PDF });
    await expect(page.getByRole("button", { name: "Tirar o arquivo recibo-taxi.pdf" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar" })).toBeEnabled();
    await page.getByLabel(/Mensagem para o Coordenador/).fill("pede o reembolso do táxi");
    await page.getByRole("button", { name: "Enviar" }).click();

    await expect(page.getByRole("heading", { name: "pede o reembolso do táxi" })).toBeVisible();
    await expect(page.getByText("recibo-taxi.pdf")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Tirar o arquivo/ })).toHaveCount(0);
    // Os dados para o agente (com o id do arquivo) não aparecem para a pessoa.
    await expect(page.getByText(/esperando uma tarefa/)).toHaveCount(0);
    const guardados = await noBanco((c) =>
      c.query(
        "select canal, situacao from arquivos_recebidos where empresa_id = $1 and nome = 'recibo-taxi.pdf'",
        [admin.empresaId],
      ),
    );
    expect(guardados.rows).toEqual([{ canal: "app", situacao: "esperando" }]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
