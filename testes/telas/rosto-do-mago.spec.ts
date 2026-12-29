/**
 * O rosto animado da conversa (M12-18, decisão 0136), com a voz em tempo real pelo provedor falso (a voz do aparelho
 * saiu na decisão 0141) e as rotas da voz simuladas: a pessoa
 * escolhe o personagem no Perfil, o rosto grande aparece na conversa falada e muda de estado, para de desenhar com a
 * tela escondida e com "reduzir movimento", some quando a pessoa desliga, o administrador escolhe o padrão da
 * empresa, e o rosto nunca aparece nas telas de trabalho.
 */
import { expect, type Page, type Route, test } from "@playwright/test";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA, semPasskey } from "./ajuda.ts";

const COORDENADOR = "00000000-0000-7000-8000-00000000fb1b";
const CONVERSA = "00000000-0000-7000-8000-00000000fb1a";
const AGORA = "2026-12-20T00:30:00.000Z";

async function entrar(page: Page, email: string) {
  await semPasskey(email);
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
  await ipProprio(page);
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
  await expect(page.getByRole("heading", { name: /, Rui!$/ })).toBeVisible();
}

/** O pedido falado: o modelo de voz falso chama a ferramenta (sem esperar a resposta, que não chega aqui). */
const dizer = (page: Page, texto: string) =>
  page.evaluate((t) => {
    void (
      window as unknown as { __vozFalsa: { chamar(n: string, a: unknown): Promise<string> } }
    ).__vozFalsa.chamar("pedir_ao_coordenador", { texto: t });
  }, texto);

/** A voz em tempo real liberada, com o provedor falso: a escolha da pessoa (o rosto) continua a de verdade. */
async function simularVoz(page: Page) {
  await page.route("**/api/voz/**", async (route: Route) => {
    const pedido = route.request();
    const url = new URL(pedido.url());
    if (url.pathname === "/api/voz/minha") {
      const real = await route.fetch();
      const dados = (await real.json()) as Record<string, unknown>;
      return route.fulfill({
        response: real,
        json: {
          ...dados,
          preferencia: "tempo_real",
          avisoAceito: true,
          tempoReal: { liberada: true, motivo: null, provedor: "falso" },
        },
      });
    }
    if (pedido.method() === "POST" && url.pathname === "/api/voz/sessoes")
      return route.fulfill({
        status: 201,
        json: {
          id: "00000000-0000-7000-8000-00000000fb1f",
          provedor: "falso",
          modelo: "falso",
          conexao: { tipo: "falso" },
          iniciadaEm: AGORA,
          terminaEm: new Date(Date.now() + 15 * 60_000).toISOString(),
        },
      });
    if (/^\/api\/voz\/sessoes\/[^/]+\/encerrar$/.test(url.pathname))
      return route.fulfill({ status: 204, body: "" });
    if (/^\/api\/voz\/sessoes\/[^/]+\/minuto$/.test(url.pathname))
      return route.fulfill({ json: { continua: true, motivo: null } });
    return route.fallback();
  });
}

/** A conversa com o coordenador, simulada (o modelo não roda nos testes de tela). */
async function simularConversa(page: Page, empresaId: string) {
  const conversa = {
    id: CONVERSA,
    empresaId,
    pessoaId: "00000000-0000-7000-8000-00000000fb1d",
    agenteId: COORDENADOR,
    titulo: "Rosto",
    canal: "app",
    criadaEm: AGORA,
    atualizadaEm: AGORA,
  };
  let enviadas = 0;
  await page.route("**/api/conversas**", async (route: Route) => {
    const pedido = route.request();
    const url = new URL(pedido.url());
    if (pedido.method() === "GET" && url.pathname === "/api/conversas")
      return route.fulfill({
        json: {
          coordenador: { id: COORDENADOR, nome: "Coordenador", situacao: "ativo" },
          especialistas: [],
          conversas: enviadas > 0 ? [conversa] : [],
        },
      });
    if (pedido.method() === "GET" && url.pathname === `/api/conversas/${CONVERSA}`)
      return route.fulfill({ json: { conversa, mensagens: [], emAndamento: 1, confirmacoes: [] } });
    if (pedido.method() === "POST" && url.pathname === "/api/conversas/mensagens") {
      enviadas += 1;
      return route.fulfill({
        status: 201,
        json: {
          conversa,
          mensagem: {
            id: "00000000-0000-7000-8000-00000000fb1e",
            conversaId: CONVERSA,
            autor: { tipo: "pessoa", pessoaId: conversa.pessoaId },
            texto: "oi",
            execucaoId: null,
            tarefas: [],
            canal: "app",
            porVoz: true,
            criadaEm: AGORA,
          },
          execucaoId: CONVERSA,
        },
      });
    }
    return route.fallback();
  });
}

async function comecarAFalar(page: Page) {
  await page.goto("/conversa");
  await page.getByRole("button", { name: "Conversa falada", exact: true }).click();
  await expect(page.getByText("Voz em tempo real. Pode falar.")).toBeVisible();
}

const quadros = (page: Page, rotulo: RegExp) =>
  page
    .getByRole("img", { name: rotulo })
    .evaluate((c) => Number((c as HTMLCanvasElement).dataset.quadros ?? 0));

test.describe("rosto animado da conversa", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`rosto-${test.info().project.name}`, {
      nome: "Rui Rosto",
      perfil: "administrador",
    });
  });
  test.afterAll(async () => {
    await admin.limpar();
  });

  test.describe.configure({ mode: "serial" });

  test("a pessoa escolhe o personagem e ele aparece grande na conversa falada, mudando de estado", async ({
    page,
  }) => {
    await simularConversa(page, admin.empresaId as string);
    await simularVoz(page);
    await entrar(page, admin.email);
    await page.goto("/perfil");
    await page.getByRole("radio", { name: "Escolher o meu" }).click();
    await expect(page.getByRole("radio", { name: "Escolher o meu" })).toBeChecked();
    await page.getByRole("radio", { name: "Coruja" }).click({ force: true });
    await expect(page.getByRole("radio", { name: "Coruja" })).toBeChecked();

    await comecarAFalar(page);
    const rosto = page.getByRole("img", { name: "Rosto animado: Coruja" });
    await expect(rosto).toHaveAttribute("data-estado", "ouvindo");
    await expect(rosto).toHaveAttribute("data-personagem", "coruja");
    expect(Number(await rosto.getAttribute("data-pontos"))).toBeGreaterThan(500);
    await expect.poll(() => quadros(page, /Rosto animado/)).toBeGreaterThan(3);

    // A tela escondida: o desenho para.
    await page.evaluate(() =>
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true }),
    );
    await page.waitForTimeout(150);
    const antes = await quadros(page, /Rosto animado/);
    await page.waitForTimeout(600);
    expect(await quadros(page, /Rosto animado/)).toBe(antes);
    await page.evaluate(() =>
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false }),
    );

    // O pedido falado vai, e o rosto pensa enquanto o coordenador trabalha.
    await dizer(page, "quais são as minhas tarefas");
    await expect(page.getByRole("img", { name: "Rosto animado: Coruja" })).toHaveAttribute(
      "data-estado",
      "pensando",
    );
  });

  test("um rosto futurista se mexe na conversa falada e continua o mesmo desenho ao mudar de estado (decisão 0148)", async ({
    page,
  }) => {
    await simularConversa(page, admin.empresaId as string);
    await simularVoz(page);
    await entrar(page, admin.email);
    await page.goto("/perfil");
    await expect(page.getByText("Futuristas", { exact: true })).toBeVisible();
    await expect(page.getByText("De pontos", { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "Mago neon" }).click({ force: true });
    await expect(page.getByRole("radio", { name: "Mago neon" })).toBeChecked();

    await comecarAFalar(page);
    const rosto = page.getByRole("img", { name: "Rosto animado: Mago neon" });
    await expect(rosto).toHaveAttribute("data-personagem", "mago_neon");
    await expect.poll(() => quadros(page, /Rosto animado/)).toBeGreaterThan(3);
    // Há desenho de verdade no canvas, e ele muda de um momento para o outro.
    const foto = () => rosto.evaluate((c) => (c as HTMLCanvasElement).toDataURL());
    const antes = await foto();
    expect(antes.length).toBeGreaterThan(5000);
    await expect.poll(foto).not.toBe(antes);
    await dizer(page, "quais são as minhas tarefas");
    await expect(rosto).toHaveAttribute("data-estado", "pensando");

    // No tema claro, o rosto feito só de luz ganha um disco escuro atrás; no escuro, não.
    await page.goto("/perfil");
    const pertoDaBeirada = () =>
      page.locator('canvas[data-personagem="rede"]').evaluate((c) => {
        const { width, height } = c as HTMLCanvasElement;
        const ctx = (c as HTMLCanvasElement).getContext("2d") as CanvasRenderingContext2D;
        return ctx.getImageData(width / 2, Math.round(height * 0.03), 1, 1).data[3] ?? 0;
      });
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(pertoDaBeirada).toBeGreaterThan(200);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(pertoDaBeirada).toBeLessThan(60);
    await page.getByRole("radio", { name: "Coruja" }).click({ force: true });
    await expect(page.getByRole("radio", { name: "Coruja" })).toBeChecked();
  });

  test("com reduzir movimento, o rosto fica parado; desligado, fica só o ícone", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await simularConversa(page, admin.empresaId as string);
    await simularVoz(page);
    await entrar(page, admin.email);
    await comecarAFalar(page);
    await expect(page.getByRole("img", { name: "Rosto animado: Coruja" })).toBeVisible();
    await page.waitForTimeout(600);
    expect(await quadros(page, /Rosto animado/)).toBe(0);

    await page.goto("/perfil");
    await page.getByRole("radio", { name: "Desligado, só o ícone" }).click();
    await expect(page.getByRole("radio", { name: "Desligado, só o ícone" })).toBeChecked();
    await comecarAFalar(page);
    await expect(page.getByRole("img", { name: /Rosto animado/ })).toHaveCount(0);
  });

  test("o administrador escolhe o padrão da empresa, e o rosto não aparece nas telas de trabalho", async ({
    page,
  }) => {
    await entrar(page, admin.email);
    await page.goto("/agentes/voz");
    const rosto = page.getByRole("region", { name: "Rosto da conversa" }).or(page.locator("body"));
    await rosto.getByRole("radio", { name: "Robô" }).click({ force: true });
    await page.getByRole("button", { name: "Salvar" }).last().click();
    await expect(page.getByText("Configuração da voz salva.")).toBeVisible();

    await page.goto("/perfil");
    await page.getByRole("radio", { name: "O da empresa (Robô)" }).click();
    await expect(page.getByRole("radio", { name: "O da empresa (Robô)" })).toBeChecked();

    await page.goto("/tarefas");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole("img", { name: /Rosto animado/ })).toHaveCount(0);
  });
});
