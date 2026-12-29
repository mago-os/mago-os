import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/** Autenticador virtual do Chromium, no lugar do Touch ID (o administrador precisa do 2FA). */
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

test.describe("central de agentes", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`agentes-${test.info().project.name}`, {
      nome: "Alice Admin",
      perfil: "administrador",
    });
  });

  test.afterAll(async () => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from tarefas where empresa_id = $1", [admin.empresaId]);
    await c.query("delete from avisos where empresa_id = $1", [admin.empresaId]);
    await c.query("delete from contadores_de_agente where empresa_id = $1", [admin.empresaId]);
    await c.query("delete from chaves_de_agente where empresa_id = $1", [admin.empresaId]);
    await c.query("delete from agentes where empresa_id = $1 and papel = 'especialista'", [admin.empresaId]);
    await c.query("delete from agentes where empresa_id = $1", [admin.empresaId]);
    await c.end();
    await admin.limpar();
  });

  test("cadastra o agente, dá uma tarefa a ele, pausa e desliga", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Alice!$/ })).toBeVisible();

    await page.goto("/agentes");
    // A empresa já nasce com o Coordenador e o Gerente de projetos, pausados (M4-02).
    await expect(page.getByRole("link", { name: /^Coordenador/ })).toBeVisible();
    // Cada quadro diz o tipo do agente.
    await expect(
      page
        .getByRole("link", { name: /Gerente de projetos/ })
        .getByText("Especialista · Gerente de projetos · responde a Coordenador"),
    ).toBeVisible();
    await page.getByRole("button", { name: "Cadastrar" }).click();
    await page.getByLabel("Nome").fill("Claude no Mac");
    await page.getByLabel("Onde roda (opcional)").fill("Mac da Alice");
    await page.getByRole("button", { name: "Cadastrar agente" }).click();
    await expect(page.getByRole("heading", { name: "Claude no Mac" })).toBeVisible();
    await expect(page.getByText("Nunca deu sinal")).toBeVisible();

    await page.goto("/tarefas");
    await page.getByRole("button", { name: "Nova tarefa" }).click();
    await page.getByLabel("O que precisa ser feito").fill("Organizar os arquivos");
    await page.getByLabel("Responsável").selectOption({ label: "Claude no Mac" });
    await page.getByRole("button", { name: "Criar tarefa" }).click();
    await expect(page.getByRole("heading", { name: "Organizar os arquivos" })).toBeVisible();
    await expect(page.getByLabel("Responsável")).toHaveValue(/^agente:/);

    await page.goto("/agentes");
    await expect(
      page.getByRole("link", { name: /Claude no Mac/ }).getByText("Externo", { exact: true }),
    ).toBeVisible();
    // O coordenador fica sempre em primeiro, mesmo com um nome que viria antes na ordem alfabética.
    await expect(page.getByRole("listitem").first()).toContainText("Coordenador");
    // A busca olha o nome, o tipo e o responsável, sem diferença de acento.
    const busca = page.getByLabel("Buscar agente");
    await busca.fill("claude");
    await expect(page.getByRole("listitem")).toHaveCount(1);
    await busca.fill("ESPECIALISTA");
    await expect(page.getByRole("listitem")).toHaveCount(1);
    await expect(page.getByRole("listitem")).toContainText("Gerente de projetos");
    await busca.fill("alíce");
    await expect(page.getByRole("listitem")).toHaveCount(3);
    await busca.fill("ninguém");
    await expect(page.getByText('Nenhum agente encontrado com "ninguém" e esses filtros.')).toBeVisible();
    await busca.fill("");
    // Os botões de filtro: o tipo (com quantos há), a situação e "Sou o responsável", e limpar tudo.
    await page.getByRole("button", { name: "Externos (1)" }).click();
    await expect(page.getByRole("listitem")).toHaveCount(1);
    await expect(page.getByRole("listitem")).toContainText("Claude no Mac");
    await page.getByRole("button", { name: "Pausados" }).click();
    await expect(page.getByText("Nenhum agente com esses filtros.")).toBeVisible();
    await page.getByRole("button", { name: "Todos os tipos" }).click();
    await expect(page.getByRole("listitem")).toHaveCount(2);
    await page.getByRole("button", { name: "Sou o responsável" }).click();
    await expect(page.getByRole("listitem")).toHaveCount(2);
    await page.getByRole("button", { name: "Limpar a busca e os filtros" }).click();
    await expect(page.getByRole("listitem")).toHaveCount(3);
    await expect(page.getByRole("button", { name: "Sou o responsável" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await page.getByRole("link", { name: /Claude no Mac/ }).click();
    await expect(page.getByText("Tarefas abertas")).toBeVisible();
    // A página do agente é dividida em abas: as chaves ficam em Acesso.
    await page.getByRole("tab", { name: "Acesso" }).click();
    // Chave: a inteira aparece uma vez; depois, só o começo na lista.
    await page.getByRole("button", { name: "Criar chave" }).click();
    await page.getByLabel("Nome da chave").fill("Mac da Alice");
    await page.getByRole("button", { name: "Criar", exact: true }).click();
    const chave = await page.locator("[data-chave-nova]").textContent();
    expect(chave).toMatch(/^mago_ag_[0-9a-z]{10}_[A-Za-z0-9_-]{43}$/);
    await page.getByRole("button", { name: "Já guardei" }).click();
    await expect(page.locator("[data-chave-nova]")).toHaveCount(0);
    await expect(page.getByText("Nunca usada")).toBeVisible();
    await expect(page.getByText(chave ?? "")).toHaveCount(0);
    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "Revogar" }).click();
    await expect(page.getByText("Chave revogada.")).toBeVisible();

    // M12-11: a forma de conexão e a lista de ferramentas na página, e desligar e ligar uma ação.
    await page.getByRole("tab", { name: "Visão geral" }).click();
    await expect(page.getByText("Forma de conexão")).toBeVisible();
    await expect(page.getByText("MCP e API pública", { exact: true })).toBeVisible();
    await expect(page.getByText("Só as essenciais", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Regras" }).click();
    await page.getByRole("button", { name: "Desligar Ver uma tarefa", exact: true }).click();
    await expect(page.getByLabel("Regra de Ver uma tarefa")).toHaveValue("bloqueado");
    await page.getByRole("button", { name: "Ligar Ver uma tarefa", exact: true }).click();
    await expect(page.getByLabel("Regra de Ver uma tarefa")).toHaveValue("executa");
    await page.getByRole("button", { name: "Editar", exact: true }).click();
    await page.getByLabel("Ferramentas na lista").selectOption("todas");
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText("Agente atualizado.")).toBeVisible();
    await page.getByRole("tab", { name: "Visão geral" }).click();
    await expect(page.getByText("Todas", { exact: true })).toBeVisible();

    // M12-12: o limite de leitura do agente, e o quadro da pausa por passar dele, com Liberar.
    await page.getByRole("tab", { name: "Acesso" }).click();
    await expect(page.getByText("Vale agora:")).toContainText("500 por hora");
    await page.getByLabel("Limite fixo (por hora)").fill("800");
    await page.getByRole("button", { name: "Salvar o limite" }).click();
    await expect(page.getByText("Limite salvo.")).toBeVisible();
    await expect(page.getByText("Vale agora:")).toContainText("800 por hora");
    const banco = new pg.Client({ connectionString: BANCO_DONO });
    await banco.connect();
    await banco.query(
      `update agentes set situacao = 'pausado', pausado_por_limite = 'leituras', pausado_por_limite_em = now(),
              pausado_pela_chave_id = (select id from chaves_de_agente c where c.agente_id = agentes.id limit 1)
        where empresa_id = $1 and nome = 'Claude no Mac'`,
      [admin.empresaId],
    );
    await banco.end();
    await page.reload();
    const pausa = page.getByRole("region", { name: "Pausado por passar do limite" });
    await expect(pausa).toContainText("passou do limite de 800 leituras por hora");
    await expect(pausa).toContainText("Mac da Alice");
    // A chave já foi revogada acima: só sobra Liberar.
    await expect(pausa.getByRole("button", { name: "Revogar a chave" })).toHaveCount(0);
    await pausa.getByRole("button", { name: "Liberar" }).click();
    await expect(page.getByText("Agente liberado. A contagem da hora começou do zero.")).toBeVisible();
    await expect(pausa).toHaveCount(0);

    await page.getByRole("button", { name: "Pausar" }).click();
    await expect(page.getByText("Agente pausado.")).toBeVisible();
    await page.getByRole("button", { name: "Retomar" }).click();
    await expect(page.getByText("Agente retomado.")).toBeVisible();
    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "Desligar", exact: true }).click();
    await expect(page.getByText("Agente desligado.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Pausar" })).toHaveCount(0);

    // Na lista, o desligado fica escondido até a pessoa pedir.
    await page.goto("/agentes");
    await expect(page.getByRole("link", { name: /Gerente de projetos/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Claude no Mac/ })).toHaveCount(0);
    // O botão dos desligados fica à direita do "Parar todos os agentes" (no celular estreito, pode descer de linha).
    const parar = await page.getByRole("button", { name: "Parar todos os agentes" }).boundingBox();
    const mostrar = await page.getByRole("button", { name: "Mostrar 1 desligado" }).boundingBox();
    if (test.info().project.name === "computador") {
      expect(Math.abs((parar?.y ?? 0) - (mostrar?.y ?? 99))).toBeLessThan(4);
      expect((mostrar?.x ?? 0) > (parar?.x ?? 0)).toBe(true);
    } else {
      expect((mostrar?.y ?? 0) >= (parar?.y ?? 99) - 4).toBe(true);
    }
    await page.getByRole("button", { name: "Mostrar 1 desligado" }).click();
    await expect(page.getByRole("link", { name: /Claude no Mac/ })).toBeVisible();
    await page.getByRole("button", { name: "Esconder desligados" }).click();
    await expect(page.getByRole("link", { name: /Claude no Mac/ })).toHaveCount(0);

    // A responsável recebe o aviso no alto da tela.
    await page.goto("/");
    // Aparece no alto da tela e na central de prioridades do Início (M3-07); lido num lugar, some dos dois.
    await expect(page.getByText("O agente Claude no Mac foi desligado.").first()).toBeVisible();
    await page.getByRole("button", { name: "Marcar como lido" }).click();
    await expect(page.getByText("O agente Claude no Mac foi desligado.")).toHaveCount(0);

    // A tarefa que era do agente passou para a pessoa responsável por ele.
    await page.goto("/tarefas");
    await page.getByRole("link", { name: /Organizar os arquivos/ }).click();
    await expect(page.getByText(/passou para a pessoa responsável/)).toBeVisible();
  });
});

// Numa empresa própria: parar todos os agentes não pode cair no meio do outro teste.
test.describe("parar todos os agentes", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`parada-${test.info().project.name}`, {
      nome: "Alice Admin",
      perfil: "administrador",
    });
  });

  test.afterAll(async () => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from avisos where empresa_id = $1", [admin.empresaId]);
    await c.query("delete from paradas_de_agentes where empresa_id = $1", [admin.empresaId]);
    await c.query("delete from agentes where empresa_id = $1 and papel = 'especialista'", [admin.empresaId]);
    await c.query("delete from agentes where empresa_id = $1", [admin.empresaId]);
    await c.end();
    await admin.limpar();
  });

  test("para todos os agentes com o motivo e retoma pelo aviso no topo (M4-09)", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Alice!$/ })).toBeVisible();

    await page.goto("/agentes");
    await expect(page.getByRole("link", { name: /^Coordenador/ })).toBeVisible();
    await page.getByRole("button", { name: "Cadastrar" }).click();
    await expect(page.getByLabel("Pessoa responsável")).toHaveValue(/.+/);
    await page.getByLabel("Nome").fill("Hermes");
    await page.getByRole("button", { name: "Cadastrar agente" }).click();
    await expect(page.getByRole("heading", { name: "Hermes" })).toBeVisible();

    await page.goto("/agentes");
    await page.getByRole("button", { name: "Parar todos os agentes" }).click();
    await page.getByLabel("Motivo").fill("Teste do freio de emergência");
    await page.getByRole("button", { name: "Parar agora" }).click();
    const aviso = page.getByRole("alert").filter({ hasText: "Os agentes estão parados" });
    await expect(aviso).toBeVisible();
    await expect(aviso.getByText("Motivo: Teste do freio de emergência")).toBeVisible();
    await expect(aviso.getByRole("button", { name: "Retomar Hermes" })).toBeVisible();
    await page.getByRole("link", { name: /Hermes/ }).click();
    await expect(page.getByText("Pausado").first()).toBeVisible();

    await aviso.getByRole("button", { name: "Retomar todos" }).click();
    await expect(aviso).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("button", { name: "Pausar" })).toBeVisible();
  });
});
