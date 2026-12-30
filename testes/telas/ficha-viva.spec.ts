/**
 * A ficha viva do contato (M12-04) na tela: o administrador vê o cartão e o que está faltando, corrige um fato,
 * acrescenta outro e apaga. As regras (a correção vale mais, o que vai ao agente, o isolamento) estão em
 * testes/src/memoria-de-relacionamento.test.ts e testes/src/contatos.test.ts.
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

test.describe("ficha viva do contato", () => {
  let admin: PessoaDeTeste;
  let contatoId: string;
  let orcamentoId: string;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`ficha-viva-${test.info().project.name}`, {
      nome: "Fabi Ficha",
      perfil: "administrador",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const pessoa = (await c.query<{ id: string }>("select id from pessoas where email = $1", [admin.email]))
      .rows[0]?.id;
    contatoId = (
      await c.query<{ id: string }>(
        "insert into contatos (empresa_id, nome, tipo, responsavel_id, criado_por) values ($1, 'Clínica Sorriso', 'pessoa', $2, $2) returning id",
        [admin.empresaId, pessoa],
      )
    ).rows[0]?.id as string;
    const fatos = await c.query<{ id: string }>(
      `insert into fatos_de_contato (empresa_id, contato_id, texto, tipo, dito_por, nao_verificado, confianca, valido_desde)
       values ($1, $2, 'Orçamento de até R$ 12 mil', 'fato', 'contato', true, 'media', current_date - 3),
              ($1, $2, 'Quer loja virtual', 'fato', 'contato', true, 'baixa', current_date - 3)
       returning id`,
      [admin.empresaId, contatoId],
    );
    orcamentoId = fatos.rows[0]?.id as string;
    await c.query(
      `insert into fichas_de_contato (empresa_id, contato_id, cartao, ficha, atencao, fatos, ate, sem_ia)
       values ($1, $2, '- Clínica odontológica\n- Orçamento de até R$ 12 mil', '- Orçamento de até R$ 12 mil',
               '[{"texto": "A loja virtual não bate com o pedido de um site simples.", "fatoId": null}]', $3, now(), false)`,
      [admin.empresaId, contatoId, fatos.rows.map((l) => l.id)],
    );
    await c.end();
  });

  test.afterAll(async () => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from contatos where id = $1", [contatoId]);
    await c.end();
    await admin.limpar();
  });

  test("mostra o cartão e o que falta; corrige, acrescenta e apaga fatos", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Fabi!$/ })).toBeVisible();

    await page.goto(`/contatos/${contatoId}`);
    const secao = page.getByRole("region", { name: "O que sabemos" });
    await expect(secao.getByText("- Clínica odontológica", { exact: false })).toBeVisible();
    await expect(
      secao.getByRole("region", { name: "O que está faltando" }).getByText(/loja virtual não bate/),
    ).toBeVisible();

    // Corrigir: o fato passa a ser da equipe.
    await secao.getByRole("button", { name: "Corrigir: Orçamento de até R$ 12 mil" }).click();
    await secao.getByLabel("Corrigir o fato").fill("Orçamento de até R$ 15 mil, aprovado pelo sócio");
    await secao.getByRole("button", { name: "Salvar correção" }).click();
    const corrigido = secao
      .getByRole("listitem")
      .filter({ hasText: "Orçamento de até R$ 15 mil, aprovado pelo sócio" });
    await expect(corrigido.getByText(/^Da equipe, em/)).toBeVisible();

    // Acrescentar um compromisso nosso.
    await secao.getByLabel("Acrescentar um fato").fill("Mandar a proposta revisada");
    await secao.getByLabel("É um compromisso nosso").check();
    await secao.getByRole("button", { name: "Guardar fato" }).click();
    await expect(secao.getByRole("listitem").filter({ hasText: "Mandar a proposta revisada" })).toBeVisible();

    // Apagar.
    page.once("dialog", (d) => void d.accept());
    await secao.getByRole("button", { name: "Apagar: Quer loja virtual" }).click();
    await expect(secao.getByRole("listitem").filter({ hasText: "Quer loja virtual" })).toBeHidden();

    // Sugerir correção (decisão 0138): o coordenador (simulado aqui) sugere; nada muda até aceitar.
    await page.route(`**/api/contatos/${contatoId}/ficha/sugestao`, (rota) =>
      rota.fulfill({
        json: {
          itens: [
            {
              fatoId: orcamentoId,
              textoAtual: "Orçamento de até R$ 15 mil, aprovado pelo sócio",
              acao: "corrigir",
              textoNovo: "Orçamento de até R$ 16 mil",
              motivo: "A última conversa fala em 16 mil.",
            },
          ],
          perguntar: "Confirmar se a loja virtual ainda está nos planos.",
        },
      }),
    );
    const faltando = secao.getByRole("region", { name: "O que está faltando" });
    await faltando.getByRole("button", { name: "Sugerir correção" }).click();
    const sugestao = faltando.getByRole("region", { name: "Sugestão do coordenador" });
    await expect(sugestao.getByText("A última conversa fala em 16 mil.")).toBeVisible();
    await expect(sugestao.getByText(/loja virtual ainda está nos planos/)).toBeVisible();
    await expect(secao.getByRole("button", { name: /^Corrigir: .*R\$ 16 mil/ })).toHaveCount(0);
    await expect(sugestao.getByText(/Texto novo: "Orçamento de até R\$ 16 mil"/)).toBeVisible();
    await sugestao.getByRole("button", { name: "Editar" }).click();
    await sugestao.getByLabel(/Texto do fato/).fill("Orçamento de até R$ 17 mil");
    await sugestao.getByRole("button", { name: "Salvar" }).click();
    await expect(sugestao.getByText("Feito.")).toBeVisible();
    await expect(secao.getByRole("button", { name: "Corrigir: Orçamento de até R$ 17 mil" })).toBeVisible();

    // Escrever correção (decisão 0151): a pessoa escreve, vê como fica e confirma tudo de uma vez.
    await page.reload();
    await page.route(`**/api/contatos/${contatoId}/ficha/sugestao`, (rota) => {
      expect(rota.request().postDataJSON().instrucao).toBe(
        "O orçamento é de 20 mil e ela quer começar em maio",
      );
      return rota.fulfill({
        json: {
          itens: [
            {
              fatoId: orcamentoId,
              textoAtual: "Orçamento de até R$ 17 mil",
              acao: "corrigir",
              textoNovo: "Orçamento de até R$ 20 mil",
              motivo: "A equipe escreveu.",
            },
          ],
          perguntar: null,
          fatoNovo: "Quer começar em maio",
        },
      });
    });
    await faltando.getByRole("button", { name: "Escrever correção" }).click();
    await faltando.getByLabel("O que está certo?").fill("O orçamento é de 20 mil e ela quer começar em maio");
    await faltando.getByRole("button", { name: "Ver como fica" }).click();
    const comoFica = faltando.getByRole("region", { name: "Como vai ficar" });
    await expect(comoFica.getByText("Orçamento de até R$ 20 mil")).toBeVisible();
    await expect(comoFica.getByText("Quer começar em maio")).toBeVisible();
    // Nada mudou ainda.
    await expect(secao.getByRole("button", { name: "Corrigir: Orçamento de até R$ 17 mil" })).toBeVisible();
    await comoFica.getByRole("button", { name: "Confirmar" }).click();
    await expect(secao.getByRole("button", { name: "Corrigir: Orçamento de até R$ 20 mil" })).toBeVisible();
    await expect(secao.getByRole("button", { name: "Corrigir: Quer começar em maio" })).toBeVisible();
  });
});
