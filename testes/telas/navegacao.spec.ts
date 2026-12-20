/**
 * A navegação pelo coordenador (M12-17, decisão 0135), com as respostas do coordenador simuladas: a resposta do pedido
 * do momento que leva um lugar muda a tela sozinha, já com os filtros; numa conversa antiga, só aparece o botão
 * "Abrir"; o formulário preenchido abre com os campos e nada é salvo sem o toque; a tela sem permissão não abre.
 */
import { expect, type Page, type Route, test } from "@playwright/test";
import {
  criarPessoaDeTeste,
  entrar as entrarSemPasskey,
  ipProprio,
  type PessoaDeTeste,
  SENHA,
} from "./ajuda.ts";

const CONVERSA = "00000000-0000-7000-8000-00000000fc1a";
const COORDENADOR = "00000000-0000-7000-8000-00000000fc1b";
const RASCUNHO = "00000000-0000-7000-8000-00000000fc1c";
const AGORA = "2026-12-19T23:50:00.000Z";

interface Mensagem {
  id: string;
  conversaId: string;
  autor: { tipo: string; pessoaId?: string; agenteId?: string };
  texto: string;
  execucaoId: string | null;
  tarefas: string[];
  canal: string;
  destino?: { caminho: string; rotulo: string };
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
  await expect(page.getByRole("heading", { name: /, Nina!$/ })).toBeVisible();
}

const pessoa = { tipo: "pessoa", pessoaId: "00000000-0000-7000-8000-00000000fc1d" };
const agente = { tipo: "agente", agenteId: COORDENADOR };

/** As rotas da conversa simuladas; a resposta do coordenador entra em estado.responder. */
async function simularConversa(page: Page, empresaId: string, mensagensIniciais: Mensagem[]) {
  const estado = {
    mensagens: [...mensagensIniciais],
    emAndamento: 0,
    responder: (_texto: string) => {},
  };
  const conversa = {
    id: CONVERSA,
    empresaId,
    pessoaId: pessoa.pessoaId,
    agenteId: COORDENADOR,
    titulo: "Navegar",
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
          conversas: [conversa],
        },
      });
    if (pedido.method() === "GET" && url.pathname === `/api/conversas/${CONVERSA}`)
      return route.fulfill({
        json: { conversa, mensagens: estado.mensagens, emAndamento: estado.emAndamento, confirmacoes: [] },
      });
    if (pedido.method() === "POST" && url.pathname === "/api/conversas/mensagens") {
      const corpo = pedido.postDataJSON() as Record<string, unknown>;
      const m = mensagem(pessoa, String(corpo.texto));
      estado.mensagens.push(m);
      estado.emAndamento = 1;
      return route.fulfill({ status: 201, json: { conversa, mensagem: m, execucaoId: CONVERSA } });
    }
    return route.fallback();
  });
  return estado;
}

test.describe("navegação pelo coordenador", () => {
  let admin: PessoaDeTeste;
  let funcionario: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`navega-${test.info().project.name}`, {
      nome: "Nina Navega",
      perfil: "administrador",
    });
    funcionario = await criarPessoaDeTeste(`navega-func-${test.info().project.name}`, {
      nome: "Nina Funcionaria",
      perfil: "funcionario",
      empresaId: admin.empresaId as string,
    });
  });
  test.afterAll(async () => {
    await funcionario.limpar();
    await admin.limpar();
  });

  test("a resposta do pedido do momento muda a tela sozinha, já com os filtros", async ({ page }) => {
    const estado = await simularConversa(page, admin.empresaId as string, []);
    await entrar(page, admin.email);
    await page.goto(`/conversa?c=${CONVERSA}`);
    await page.locator("#mensagem").fill("mostra o kanban das atrasadas");
    await page.getByRole("button", { name: "Enviar" }).click();
    estado.mensagens.push(
      mensagem(agente, "Abri as tarefas atrasadas no Kanban.", {
        destino: { caminho: "/tarefas?visao=kanban&prazo=atrasadas", rotulo: "Tarefas" },
      }),
    );
    estado.emAndamento = 0;
    await page.waitForURL(/\/tarefas\?visao=kanban&prazo=atrasadas$/, { timeout: 15_000 });
    await expect(page.getByRole("tab", { name: "Kanban" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByLabel("Prazo")).toHaveValue("atrasadas");
  });

  test("numa conversa antiga, a resposta com lugar só mostra o botão Abrir", async ({ page }) => {
    await simularConversa(page, admin.empresaId as string, [
      mensagem(pessoa, "abre a agenda de segunda"),
      mensagem(agente, "Abri a agenda.", {
        destino: { caminho: "/agenda?dia=2026-12-21", rotulo: "Agenda" },
      }),
    ]);
    await entrar(page, admin.email);
    await page.goto(`/conversa?c=${CONVERSA}`);
    const abrir = page.getByRole("link", { name: "Abrir: Agenda" });
    await expect(abrir).toBeVisible();
    await page.waitForTimeout(3000);
    expect(new URL(page.url()).pathname).toBe("/conversa");
    await expect(abrir).toHaveAttribute("href", "/agenda?dia=2026-12-21");
  });

  test("o formulário preenchido abre com os campos e nada é salvo sem o toque", async ({ page }) => {
    const criadas: string[] = [];
    await page.route("**/api/tarefas", async (route) => {
      if (route.request().method() === "POST") criadas.push(route.request().postData() ?? "");
      return route.fallback();
    });
    await page.route(`**/api/conversas/rascunhos/${RASCUNHO}`, (route) =>
      route.fulfill({
        json: {
          rascunho: {
            id: RASCUNHO,
            formulario: "tarefa",
            campos: { titulo: "Revisar o contrato", descricao: "Ver a cláusula 4", prazo: "2026-12-26" },
            venceEm: "2026-12-20T00:50:00.000Z",
          },
        },
      }),
    );
    await entrar(page, admin.email);
    await page.goto(`/tarefas?rascunho=${RASCUNHO}`);
    await expect(
      page.getByText("Preenchido pelo coordenador. Confira e toque em salvar: nada foi salvo ainda."),
    ).toBeVisible();
    await expect(page.getByLabel("O que precisa ser feito")).toHaveValue("Revisar o contrato");
    await expect(page.getByLabel("Detalhes (opcional)")).toHaveValue("Ver a cláusula 4");
    await expect(page.getByLabel("Prazo", { exact: true }).first()).toBeVisible();
    expect(new URL(page.url()).search).toBe("");
    await page.waitForTimeout(1000);
    expect(criadas).toEqual([]);
  });

  test("o rascunho vencido avisa e não abre o formulário", async ({ page }) => {
    await page.route(`**/api/conversas/rascunhos/${RASCUNHO}`, (route) =>
      route.fulfill({ json: { rascunho: null } }),
    );
    await entrar(page, admin.email);
    await page.goto(`/tarefas?rascunho=${RASCUNHO}`);
    await expect(page.getByText(/não vale mais \(ele dura 1 hora\)/)).toBeVisible();
    await expect(page.getByLabel("O que precisa ser feito")).toHaveCount(0);
  });

  test("a tela sem permissão não abre pelo link", async ({ page }) => {
    await entrarSemPasskey(page, funcionario.email);
    await page.goto("/financeiro/a-pagar?visao=atrasados");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Contas a pagar" })).toHaveCount(0);
  });
});
