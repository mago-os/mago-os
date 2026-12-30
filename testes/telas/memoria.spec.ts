/**
 * Memória da empresa (M12-01, decisão 0151) na tela: o administrador aprova a memória que esperava aprovação, grava uma
 * preferência sua, corrige, apaga e desfaz. As regras (filtro, aprovação, alcance, conferência) estão em
 * testes/src/memorias.test.ts.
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

test.describe("memória da empresa", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`memoria-${test.info().project.name}`, {
      nome: "Mel Memória",
      perfil: "administrador",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query(
      `insert into memorias (empresa_id, texto, escopo, autor_pessoa_id, origem, situacao, motivo_da_aprovacao)
       select $1, 'Desconto de 10% para pagamento à vista', 'empresa', id, 'tela', 'aguardando_aprovacao',
              'dinheiro_ou_promessa' from pessoas where email = $2`,
      [admin.empresaId, admin.email],
    );
    await c.end();
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("aprova, grava, corrige, apaga e desfaz", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Mel!$/ })).toBeVisible();

    await page.getByRole("link", { name: "Memória", exact: true }).filter({ visible: true }).first().click();
    await expect(page.getByRole("heading", { name: "Memória da empresa" })).toBeVisible();
    await expect(page.getByRole("tab")).toHaveText([
      "Para revisar",
      "Empresa",
      "Áreas",
      "Contatos",
      "Pessoas",
      "Agentes",
    ]);

    // A pendente aparece no alto, com o motivo; aprovar tira da espera.
    const espera = page.getByRole("region", { name: "Esperando aprovação" });
    await expect(espera.getByText("Desconto de 10% para pagamento à vista")).toBeVisible();
    await expect(espera.getByText(/fala de dinheiro ou de promessa/)).toBeVisible();
    await espera.getByRole("button", { name: "Aprovar", exact: true }).click();
    await expect(page.getByText("Memória aprovada.")).toBeVisible();
    await expect(espera).toBeHidden();

    // A aprovada está na aba da empresa.
    await page.getByRole("tab", { name: "Empresa" }).click();
    await expect(page.getByText("Desconto de 10% para pagamento à vista")).toBeVisible();

    // Uma preferência minha.
    await page.getByRole("tab", { name: "Pessoas" }).click();
    await page.getByRole("button", { name: "Nova memória" }).click();
    await page.getByLabel("O que lembrar").fill("Prefiro receber os relatórios às sextas");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText(/Os agentes já usam/)).toBeVisible();
    const cartao = page.getByRole("listitem").filter({ hasText: "Prefiro receber os relatórios às sextas" });
    await expect(cartao).toBeVisible();

    // Corrigir.
    await cartao.getByRole("button", { name: "Corrigir" }).click();
    await cartao.getByLabel("Texto").fill("Prefiro receber os relatórios às segundas");
    await cartao.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText(/Memória corrigida/)).toBeVisible();
    const corrigida = page
      .getByRole("listitem")
      .filter({ hasText: "Prefiro receber os relatórios às segundas" });
    await expect(corrigida).toBeVisible();

    // Apagar e desfazer.
    await corrigida.getByRole("button", { name: "Apagar" }).click();
    await expect(page.getByText(/Memória apagada/)).toBeVisible();
    await expect(corrigida).toBeHidden();
    await page.getByLabel("Situação").selectOption("apagada");
    const apagada = page
      .getByRole("listitem")
      .filter({ hasText: "Prefiro receber os relatórios às segundas" });
    await apagada.getByRole("button", { name: "Desfazer o apagar" }).click();
    await expect(page.getByText(/Memória de volta/)).toBeVisible();
  });

  test("os achados da madrugada: descartar o par que não é o mesmo", async ({ page }) => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const novo = async (nome: string) =>
      (
        await c.query<{ id: string }>(
          `insert into contatos (empresa_id, nome, tipo, responsavel_id, criado_por)
           select $1, $2, 'pessoa', id, id from pessoas where email = $3 returning id`,
          [admin.empresaId, nome, admin.email],
        )
      ).rows[0]?.id as string;
    const a = await novo("Teodoro Achado");
    const b = await novo("Teodoro Achado");
    await c.query(
      `insert into sugestoes_de_juntar (empresa_id, contato_a, contato_b, motivo)
       values ($1, least($2::uuid, $3::uuid), greatest($2::uuid, $3::uuid), 'identificador')`,
      [admin.empresaId, a, b],
    );
    await c.end();

    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Mel!$/ })).toBeVisible();
    // O endereço antigo (o dos avisos já enviados) leva ao novo.
    await page.goto("/agentes/memoria");
    await expect(page).toHaveURL(/\/memoria$/);
    await expect(page).not.toHaveURL(/agentes/);

    const achados = page.getByRole("region", { name: "Achados da madrugada" });
    await expect(achados.getByText("Contatos que parecem o mesmo (1)")).toBeVisible();
    await expect(achados.getByRole("link", { name: "Juntar" })).toHaveAttribute("href", /\?juntar=/);
    await achados.getByRole("button", { name: "Não são o mesmo" }).click();
    await expect(page.getByText("Sugestão descartada. Não volta.")).toBeVisible();
    await expect(achados.getByText("Nada para decidir agora.")).toBeVisible();
    await expect(achados.getByLabel("Responsável pela memória (recebe o aviso)")).toHaveValue("");

    // Aba Contatos (decisão 0151): grava, acha pelo nome, corrige e apaga sem abrir a ficha.
    await page.getByRole("tab", { name: "Contatos" }).click();
    await page.getByRole("button", { name: "Nova informação" }).click();
    await page.getByLabel("Contato", { exact: true }).fill("Teodoro");
    await page
      .getByRole("button", { name: /Teodoro Achado/ })
      .first()
      .click();
    await page.getByLabel("O que se sabe").fill("Prefere falar por e-mail");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText("Informação guardada na ficha de Teodoro Achado.")).toBeVisible();
    await page.getByLabel("Procurar").fill("teodoro e-mail");
    const fato = page.getByRole("listitem").filter({ hasText: "Prefere falar por e-mail" });
    await expect(fato.getByRole("link", { name: "Teodoro Achado" })).toHaveAttribute("href", /^\/contatos\//);
    await fato.getByRole("button", { name: /^Corrigir/ }).click();
    await page.getByLabel("Corrigir o fato").fill("Prefere falar por e-mail, de manhã");
    await page.getByRole("button", { name: "Salvar correção" }).click();
    await expect(page.getByText("Informação corrigida.")).toBeVisible();
    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "Apagar: Prefere falar por e-mail, de manhã" }).click();
    await expect(page.getByText("Nada encontrado com essa busca.")).toBeVisible();
    // Recarregar mantém a aba.
    await page.reload();
    await expect(page.getByRole("tab", { name: "Contatos" })).toHaveAttribute("aria-selected", "true");
  });
});
