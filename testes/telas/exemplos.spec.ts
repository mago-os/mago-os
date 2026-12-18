/**
 * 👍 e 👎 na tela (M12-07): no resultado de uma tarefa entregue por agente, o 👎 com a resposta certa vira exemplo,
 * que aparece em Exemplos e correções e pode ser apagado. As regras estão em testes/src/avaliacao-das-respostas.test.ts.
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

test.describe("exemplos de resposta", () => {
  let admin: PessoaDeTeste;
  let agenteId: string;
  let tarefaId: string;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`exemplos-${test.info().project.name}`, {
      nome: "Eva Exemplo",
      perfil: "administrador",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    // O coordenador da empresa (uma por empresa): o que já existe ou um novo.
    agenteId = (
      await c.query<{ id: string }>(
        `select id from agentes where empresa_id = $1 and papel = 'coordenador' and situacao <> 'desligado'`,
        [admin.empresaId],
      )
    ).rows[0]?.id as string;
    agenteId ??= (
      await c.query<{ id: string }>(
        `insert into agentes (empresa_id, nome, descricao, tipo, responsavel_id, situacao, papel)
         select $1, 'Redator', 'Agente de teste.', 'interno', id, 'pausado', 'coordenador'
           from pessoas where email = $2 returning id`,
        [admin.empresaId, admin.email],
      )
    ).rows[0]?.id as string;
    tarefaId = (
      await c.query<{ id: string }>(
        `insert into tarefas (empresa_id, titulo, descricao, status, criada_por_pessoa_id, responsavel_pessoa_id,
                              resultado, resultado_por_agente_id, encerrada_em)
         select $1, 'Texto da página de preços', 'Escrever o texto.', 'concluida', id, id,
                'Nossos planos começam em R$ 99.', $3, now()
           from pessoas where email = $2 returning id`,
        [admin.empresaId, admin.email, agenteId],
      )
    ).rows[0]?.id as string;
    await c.end();
  });

  test.afterAll(async () => {
    // A tarefa entregue pelo agente segura o agente: sai antes da limpeza da pessoa.
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from tarefas where id = $1", [tarefaId]);
    await c.end();
    await admin.limpar();
  });

  test("o 👎 com correção vira exemplo, que aparece e pode ser apagado", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Eva!$/ })).toBeVisible();

    await page.goto(`/tarefas/${tarefaId}`);
    await page.getByRole("button", { name: "Resposta ruim" }).click();
    await page
      .getByLabel("Qual seria a resposta certa? (opcional)")
      .fill("Os planos começam em R$ 149 por mês.");
    await page.getByRole("button", { name: "Enviar a correção" }).click();
    await expect(page.getByText("Guardado como exemplo.")).toBeVisible();

    await page.goto(`/agentes/${agenteId}`);
    await expect(page.getByLabel("Avaliações das respostas")).toContainText("Com correção");
    await page.getByRole("link", { name: "Ver exemplos e correções" }).click();
    await expect(page.getByRole("heading", { name: "Exemplos e correções" })).toBeVisible();
    const exemplos = page.getByLabel("Exemplos de boas respostas");
    await expect(exemplos).toContainText("R$ 149 por mês");
    await expect(page.getByLabel("Correções")).toContainText("Nossos planos começam em R$ 99.");

    page.once("dialog", (d) => void d.accept());
    await exemplos.getByRole("button", { name: "Apagar" }).click();
    await expect(page.getByText("Exemplo apagado.")).toBeVisible();
    await expect(exemplos).not.toContainText("R$ 149 por mês");
  });
});
