/**
 * A conversa falada com o coordenador (M12-15) na tela, com o reconhecimento e a fala do navegador simulados e as
 * rotas da conversa simuladas (o modelo não roda nos testes de tela; o núcleo, com um modelo falso, está em
 * testes/src/conversa-falada.test.ts): o aviso da primeira vez, o pedido falado vira mensagem com a marca, a resposta
 * é falada sem os detalhes, a ação guardada é lida e o "sim" falado confirma, a fala é interrompida pela voz, e o
 * navegador sem reconhecimento mostra o aviso.
 */
import { expect, type Page, type Route, test } from "@playwright/test";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

const CONVERSA = "00000000-0000-7000-8000-00000000fa1a";
const COORDENADOR = "00000000-0000-7000-8000-00000000fa1b";
const CONFIRMACAO = "00000000-0000-7000-8000-00000000fa1c";
const AGORA = "2026-12-19T21:00:00.000Z";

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

interface Mensagem {
  id: string;
  conversaId: string;
  autor: { tipo: string; pessoaId?: string; agenteId?: string };
  texto: string;
  execucaoId: string | null;
  tarefas: string[];
  canal: string;
  porVoz?: boolean;
  criadaEm: string;
}

let n = 0;
const mensagem = (autor: Mensagem["autor"], texto: string, extra: Partial<Mensagem> = {}): Mensagem => {
  n += 1;
  return {
    id: `00000000-0000-7000-8000-${String(n).padStart(12, "0")}`,
    conversaId: CONVERSA,
    autor,
    texto,
    execucaoId: null,
    tarefas: [],
    canal: "app",
    criadaEm: new Date(Date.parse(AGORA) + n * 1000).toISOString(),
    ...extra,
  };
};

async function entrar(page: Page, email: string) {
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
  await expect(page.getByRole("heading", { name: /, Fausto!$/ })).toBeVisible();
}

const falado = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __fala: { estado: { falado: string[] } } }).__fala.estado.falado,
  );
const dizer = (page: Page, texto: string) =>
  page.evaluate((t) => (window as unknown as { __fala: { dizer(t: string): void } }).__fala.dizer(t), texto);
const terminarFala = (page: Page) =>
  page.evaluate(() => (window as unknown as { __fala: { terminarFala(): void } }).__fala.terminarFala());

test.describe("conversa falada com o coordenador", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`falada-${test.info().project.name}`, {
      nome: "Fausto Fala",
      perfil: "administrador",
    });
  });
  test.afterAll(async () => {
    await admin.limpar();
  });

  test("o pedido falado vira mensagem, a resposta é falada curta e o sim falado confirma a ação guardada", async ({
    page,
  }) => {
    await page.addInitScript(FALA_SIMULADA);
    // As rotas da conversa, simuladas.
    const pessoa = { tipo: "pessoa", pessoaId: "00000000-0000-7000-8000-00000000fa1d" };
    const agente = { tipo: "agente", agenteId: COORDENADOR };
    const estado = {
      mensagens: [] as Mensagem[],
      confirmacoes: [] as Record<string, unknown>[],
      emAndamento: 0,
      enviados: [] as Record<string, unknown>[],
      decisoes: [] as Record<string, unknown>[],
    };
    const conversa = {
      id: CONVERSA,
      empresaId: admin.empresaId,
      pessoaId: pessoa.pessoaId,
      agenteId: COORDENADOR,
      titulo: "Despesa do almoço",
      canal: "app",
      criadaEm: AGORA,
      atualizadaEm: AGORA,
    };
    await page.route("**/api/conversas**", async (route: Route) => {
      const pedido = route.request();
      const url = new URL(pedido.url());
      if (pedido.method() === "GET" && url.pathname === "/api/conversas")
        return route.fulfill({
          json: {
            coordenador: { id: COORDENADOR, nome: "Coordenador", situacao: "ativo" },
            especialistas: [],
            conversas: estado.mensagens.length > 0 ? [conversa] : [],
          },
        });
      if (pedido.method() === "GET" && url.pathname === `/api/conversas/${CONVERSA}`)
        return route.fulfill({
          json: {
            conversa,
            mensagens: estado.mensagens,
            emAndamento: estado.emAndamento,
            confirmacoes: estado.confirmacoes,
          },
        });
      if (pedido.method() === "POST" && url.pathname === "/api/conversas/mensagens") {
        const corpo = pedido.postDataJSON() as Record<string, unknown>;
        estado.enviados.push(corpo);
        const m = mensagem(pessoa, String(corpo.texto), corpo.porVoz ? { porVoz: true } : {});
        estado.mensagens.push(m);
        estado.emAndamento = 1;
        return route.fulfill({ status: 201, json: { conversa, mensagem: m, execucaoId: CONVERSA } });
      }
      if (
        pedido.method() === "POST" &&
        url.pathname === `/api/conversas/${CONVERSA}/confirmacoes/${CONFIRMACAO}`
      ) {
        const corpo = pedido.postDataJSON() as Record<string, unknown>;
        estado.decisoes.push(corpo);
        const c = { ...estado.confirmacoes[0], situacao: "confirmada", observacao: "Feito." };
        estado.confirmacoes = [c];
        estado.mensagens.push(mensagem(pessoa, "Sim", { porVoz: true }));
        estado.mensagens.push(mensagem({ tipo: "sistema" }, "Feito: Lançar uma conta a pagar: Almoço."));
        return route.fulfill({ json: { confirmacao: c } });
      }
      return route.fallback();
    });

    await entrar(page, admin.email);
    await page.goto("/conversa");
    // A primeira vez, o aviso de que o reconhecimento é do navegador.
    await page.getByRole("button", { name: "Conversa falada", exact: true }).click();
    await expect(page.getByText(/O reconhecimento usa o serviço do seu navegador/)).toBeVisible();
    await page.getByRole("button", { name: "Começar a falar" }).click();
    await expect(page.getByText("Ouvindo... pode falar.")).toBeVisible();

    // O pedido falado vai como mensagem, com a marca.
    await dizer(page, "lança a despesa do almoço de cinquenta reais");
    await expect.poll(() => estado.enviados.length).toBe(1);
    expect(estado.enviados[0]).toMatchObject({
      texto: "lança a despesa do almoço de cinquenta reais",
      porVoz: true,
    });
    await expect(page.getByText("Esperando a resposta...")).toBeVisible();

    // A resposta chega com a ação guardada: o aparelho lê o resumo e pergunta; o cartão aparece.
    estado.confirmacoes = [
      {
        id: CONFIRMACAO,
        conversaId: CONVERSA,
        ferramenta: "lancar_despesa",
        resumo: "Lançar uma conta a pagar: Almoço",
        situacao: "pendente",
        observacao: null,
        criadaEm: AGORA,
        decididaEm: null,
      },
    ];
    estado.mensagens.push(mensagem(agente, "Estou esperando a sua confirmação.\n- Valor: R$ 50,00"));
    estado.emAndamento = 0;
    await expect
      .poll(() => falado(page), { timeout: 10_000 })
      .toContain("Lançar uma conta a pagar: Almoço. Confirma?");
    await expect(page.getByRole("region", { name: "Ação esperando a sua confirmação" })).toBeVisible();

    // O eco da própria fala não interrompe; o "sim" falado confirma a ação guardada.
    await dizer(page, "lançar uma conta a pagar");
    await expect(page.getByText(/^Falando\./)).toBeVisible();
    await terminarFala(page);
    await dizer(page, "Sim.");
    await expect.poll(() => estado.decisoes.length).toBe(1);
    expect(estado.decisoes[0]).toEqual({ decisao: "confirmar", porVoz: true });
    expect(estado.enviados).toHaveLength(1);
    await expect
      .poll(() => falado(page), { timeout: 10_000 })
      .toContain("Feito: Lançar uma conta a pagar: Almoço.");
    await expect(page.getByRole("region", { name: "Ação esperando a sua confirmação" })).toHaveCount(0);

    // A resposta com lista é falada sem os detalhes, e a voz da pessoa interrompe a fala.
    await terminarFala(page);
    estado.mensagens.push(
      mensagem(
        agente,
        "Você tem três contas vencendo esta semana.\n- Aluguel: R$ 2.000,00\n- Luz: R$ 300,00",
      ),
    );
    await expect
      .poll(() => falado(page), { timeout: 10_000 })
      .toContain("Você tem três contas vencendo esta semana. Os detalhes estão na tela.");
    await expect(page.getByText(/^Falando\./)).toBeVisible();
    await dizer(page, "espera quero outra coisa");
    await expect.poll(() => estado.enviados.length).toBe(2);
    expect(estado.enviados[1]).toMatchObject({ texto: "espera quero outra coisa", porVoz: true });

    // Encerrar desliga a conversa falada.
    await page.getByRole("button", { name: "Encerrar", exact: true }).click();
    await expect(page.getByRole("button", { name: "Conversa falada", exact: true })).toBeVisible();
  });

  test("o navegador sem reconhecimento de fala mostra o aviso", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>;
      delete w.SpeechRecognition;
      delete w.webkitSpeechRecognition;
    });
    await entrar(page, admin.email);
    await page.goto("/conversa");
    await page.getByRole("button", { name: "Conversa falada", exact: true }).click();
    await expect(
      page.getByText("Este navegador não reconhece fala. Use o Chrome, o Edge ou o Safari."),
    ).toBeVisible();
  });
});
