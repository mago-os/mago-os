import { registrarEvento } from "@mago-os/nucleo/auditoria";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, entrar, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/** Autenticador virtual do Chromium, no lugar do Touch ID. */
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

test.describe("telas do administrador", () => {
  test.describe.configure({ mode: "serial" });
  let admin: PessoaDeTeste;
  let func: PessoaDeTeste;

  test.beforeAll(async () => {
    const projeto = test.info().project.name;
    admin = await criarPessoaDeTeste(`admin-${projeto}`, { nome: "Alice Admin", perfil: "administrador" });
    func = await criarPessoaDeTeste(`func-${projeto}`, {
      nome: "Felipe Func",
      perfil: "funcionario",
      area: "comercial",
      ...(admin.empresaId ? { empresaId: admin.empresaId } : {}),
    });
  });

  test.afterAll(async () => {
    await func.limpar();
    await admin.limpar();
  });

  test("administradora ajusta uma permissão, aperta a segurança e vê tudo na auditoria", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    // Administrador precisa do 2FA: cadastra a passkey (autenticador virtual) e segue.
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Alice!$/ })).toBeVisible();

    await page.goto("/pessoas");
    await expect(page.getByRole("heading", { name: "Pessoas" })).toBeVisible();
    await page.getByRole("button", { name: /Felipe Func/ }).click();
    // Pesquisa pelo que a ação faz e ajusta pelos botões de alcance.
    await page.getByRole("searchbox", { name: "Pesquisar módulo ou ação" }).fill("convidar");
    const convidar = page.getByRole("group", { name: "Pessoas da empresa: Criar" });
    await expect(convidar.getByRole("radio", { name: "Não pode" })).toBeChecked();
    await expect(page.getByText("Convidar pessoas e cuidar dos convites")).toBeVisible();
    await page.getByRole("searchbox", { name: "Pesquisar módulo ou ação" }).fill("");
    await page.getByRole("button", { name: /^Pessoas da empresa/ }).click();
    const ver = page.getByRole("group", { name: "Pessoas da empresa: Ver" });
    await expect(ver.getByRole("radio", { name: "Só os meus" })).toBeChecked();
    await expect(page.getByText('"Só os meus": só ela mesma')).toBeVisible();
    await ver.getByText("Da equipe").click();
    await expect(page.getByText("Permissão ajustada.")).toBeVisible();
    await expect(ver.getByRole("radio", { name: "Da equipe" })).toBeChecked();
    await page.getByRole("button", { name: /Só ajustados \(1\)/ }).click();
    await expect(page.getByRole("button", { name: /^Pessoas da empresa/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Tarefas/ })).toHaveCount(0);

    // Põe a pessoa numa segunda área, como gestora dela, sem desligar e convidar de novo (decisões 0067 e 0068).
    await page.getByRole("button", { name: "Trocar perfil ou áreas" }).click();
    await page.getByLabel("Adicionar área").selectOption("__nova__");
    await page.getByLabel("Nome da nova área").fill("atendimento");
    await page.getByRole("button", { name: "Adicionar", exact: true }).click();
    await page.getByRole("group", { name: "Papel em atendimento" }).getByText("Gestor").click();
    await page.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByText("Perfil e áreas salvos.")).toBeVisible();
    await expect(
      page.getByText("Por área: gestor de atendimento, membro de comercial").first(),
    ).toBeVisible();
    // Tira de novo, para o funcionário seguir sem perfil de gestor no teste seguinte.
    await page.getByRole("button", { name: "Trocar perfil ou áreas" }).click();
    await page.getByRole("button", { name: "Tirar da área atendimento" }).click();
    await page.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByText("Por área: membro de comercial").first()).toBeVisible();

    await page.goto("/seguranca");
    const exigir = page.getByRole("switch", { name: /Exigir 2FA de todas as pessoas/ });
    await expect(exigir).not.toBeChecked();
    await exigir.check();
    await expect(page.getByText("Regras da empresa salvas.")).toBeVisible();
    await expect(page.getByRole("switch", { name: /Exigir 2FA de todas as pessoas/ })).toBeChecked();
    // Volta como estava, para o funcionário entrar sem 2FA no teste seguinte.
    await page.getByRole("switch", { name: /Exigir 2FA de todas as pessoas/ }).uncheck();
    await expect(page.getByText("Regras da empresa salvas.")).toBeVisible();

    // M1-09 (cartão #365): a ação feita por um agente mostra o nome dele.
    const banco = new pg.Pool({ connectionString: BANCO_DONO });
    try {
      const agente = await banco.query<{ id: string }>(
        `insert into agentes (empresa_id, nome, tipo, papel, situacao, responsavel_id)
         values ($1, 'Assistente Financeiro', 'interno', 'atendimento', 'pausado',
                 (select pessoa_id from vinculos where empresa_id = $1 and perfil = 'administrador' limit 1))
         returning id`,
        [admin.empresaId],
      );
      await registrarEvento(banco, {
        empresaId: admin.empresaId,
        ator: { tipo: "agente", agenteId: agente.rows[0]?.id as string },
        acao: "financeiro.lancou",
        alvo: { tipo: "lancamento_financeiro", id: agente.rows[0]?.id as string },
        origem: { canal: "api", ip: null, aparelho: null },
        rastreio: null,
        detalhes: {},
      });
    } finally {
      await banco.end();
    }

    await page.goto("/auditoria");
    await expect(page.getByText("Mudou uma permissão").first()).toBeVisible();
    await expect(page.getByText("Trocou o perfil ou as áreas de uma pessoa").first()).toBeVisible();
    await expect(page.getByText("Mudou os dados ou a segurança da empresa").first()).toBeVisible();
    await expect(page.getByText(/Alice Admin/).first()).toBeVisible();
    await expect(page.getByText(/Assistente Financeiro \(agente\)/)).toBeVisible();
  });

  test("funcionário não vê as telas do administrador", async ({ page }) => {
    await entrar(page, func.email);
    await expect(page.getByRole("link", { name: "Pessoas" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Auditoria" })).toHaveCount(0);
    await page.goto("/auditoria");
    await expect(page.getByRole("heading", { name: "Auditoria" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /, Felipe!$/ })).toBeVisible();
    // M9-01: a Mago Plataforma é só do Dono; o endereço dela não abre nada para os outros.
    await page.goto("/plataforma/empresas");
    await expect(page.getByRole("heading", { name: /, Felipe!$/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Empresas" })).toHaveCount(0);
    // Uma empresa só e sem ser o Dono: o canto não abre a lista.
    await expect(page.getByRole("button", { name: /Trocar de empresa/ })).toHaveCount(0);
  });
});
