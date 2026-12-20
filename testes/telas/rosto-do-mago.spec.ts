/**
 * O rosto animado da conversa (M12-18, decisão 0136), com o reconhecimento e a fala do navegador simulados: a pessoa
 * escolhe o personagem no Perfil, o rosto grande aparece na conversa falada e muda de estado, para de desenhar com a
 * tela escondida e com "reduzir movimento", some quando a pessoa desliga, o administrador escolhe o padrão da
 * empresa, e o rosto nunca aparece nas telas de trabalho.
 */
import { expect, type Page, type Route, test } from "@playwright/test";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA, semPasskey } from "./ajuda.ts";

const COORDENADOR = "00000000-0000-7000-8000-00000000fb1b";
const CONVERSA = "00000000-0000-7000-8000-00000000fb1a";
const AGORA = "2026-12-20T00:30:00.000Z";

/** O reconhecimento e a fala do navegador, controlados pelo teste. */
const FALA_SIMULADA = () => {
  const w = window as unknown as Record<string, unknown>;
  const estado = {
    reconhecedor: null as null | Record<string, unknown>,
    falado: [] as string[],
    cancelou: 0,
  };
  let atual: { onend?: () => void } | null = null;
  class Reconhecedor {
    lang = "";
    continuous = false;
    interimResults = false;
    onresult: ((e: unknown) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    onend: (() => void) | null = null;
    start() {
      estado.reconhecedor = this as unknown as Record<string, unknown>;
    }
    stop() {}
    abort() {}
  }
  w.SpeechRecognition = Reconhecedor;
  w.webkitSpeechRecognition = Reconhecedor;
  w.__fala = {
    estado,
    dizer(texto: string, final = true) {
      const r = estado.reconhecedor as unknown as Reconhecedor;
      const resultado = Object.assign([{ transcript: texto }], { isFinal: final });
      r.onresult?.({ resultIndex: 0, results: [resultado] });
    },
    terminarFala() {
      const a = atual;
      atual = null;
      a?.onend?.();
    },
  };
  Object.defineProperty(window, "speechSynthesis", {
    value: {
      getVoices: () => [],
      speak(u: { text: string; onend?: () => void }) {
        estado.falado.push(u.text);
        atual = u;
      },
      cancel() {
        estado.cancelou += 1;
        const a = atual;
        atual = null;
        a?.onend?.();
      },
    },
  });
  w.SpeechSynthesisUtterance = class {
    text: string;
    lang = "";
    voice = null;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(t: string) {
      this.text = t;
    }
  };
};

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

const dizer = (page: Page, texto: string) =>
  page.evaluate((t) => (window as unknown as { __fala: { dizer(t: string): void } }).__fala.dizer(t), texto);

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
  const comecar = page.getByRole("button", { name: "Começar a falar" });
  if (await comecar.isVisible().catch(() => false)) await comecar.click();
  else {
    await page.waitForTimeout(300);
    if (await comecar.isVisible()) await comecar.click();
  }
  await expect(page.getByText("Ouvindo... pode falar.")).toBeVisible();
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
    await page.addInitScript(FALA_SIMULADA);
    await simularConversa(page, admin.empresaId as string);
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

  test("com reduzir movimento, o rosto fica parado; desligado, fica só o ícone", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(FALA_SIMULADA);
    await simularConversa(page, admin.empresaId as string);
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
