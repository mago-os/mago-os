/**
 * A voz em tempo real (M12-16) na conversa falada, com o provedor falso (sem áudio) e as rotas simuladas: quem escolheu
 * a voz em tempo real conversa por ela, o pedido do modelo de voz vai ao coordenador como mensagem falada e a resposta
 * volta para o modelo; a ação guardada é confirmada pela ferramenta; o minuto é avisado; sem voz em tempo real (o
 * limite ou falha), a conversa segue por escrito, com o motivo na tela (decisão 0141: a voz do aparelho saiu). Sem a voz
 * em tempo real liberada, o microfone não aparece; liberada e em "Só texto", o toque no microfone liga a voz.
 */
import { expect, type Page, type Route, test } from "@playwright/test";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA, semPasskey } from "./ajuda.ts";

const CONVERSA = "00000000-0000-7000-8000-00000000fb1a";
const COORDENADOR = "00000000-0000-7000-8000-00000000fb1b";
const CONFIRMACAO = "00000000-0000-7000-8000-00000000fb1c";
const SESSAO = "00000000-0000-7000-8000-00000000fb1e";
const AGORA = "2026-12-19T23:00:00.000Z";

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
  // Cada teste tem um autenticador virtual novo: a passkey do teste anterior faria a tela pedir outra coisa.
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
  await expect(page.getByRole("heading", { name: /, Tânia!$/ })).toBeVisible();
}

/** O modelo de voz falso chama uma ferramenta e devolve o que a tela respondeu. */
const chamar = (page: Page, nome: string, args: Record<string, unknown> = {}) =>
  page.evaluate(
    ([n, a]) =>
      (
        window as unknown as { __vozFalsa: { chamar(n: string, a: unknown): Promise<string> } }
      ).__vozFalsa.chamar(n as string, a),
    [nome, args] as const,
  );

test.describe("voz em tempo real na conversa falada", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`tempo-real-${test.info().project.name}`, {
      nome: "Tânia Tempo",
      perfil: "administrador",
    });
  });
  test.afterAll(async () => {
    await admin.limpar();
  });

  async function simular(
    page: Page,
    opcoes: {
      sessao: "ok" | "limite" | "provedor";
      minha?: Record<string, unknown>;
      /** Como a rota responde ao pedido da reserva: abre (ok) ou não há reserva. */
      reserva?: "ok" | "sem";
    },
  ) {
    const pessoa = { tipo: "pessoa", pessoaId: "00000000-0000-7000-8000-00000000fb1d" };
    const agente = { tipo: "agente", agenteId: COORDENADOR };
    const estado = {
      mensagens: [] as Mensagem[],
      confirmacoes: [] as Record<string, unknown>[],
      /** Decisão 0146: os pedidos que esperam a confirmação na conversa. */
      pedidos: [] as { id: string; resumo: string; conferencia: string; naConversaAte: string }[],
      decisoesDePedido: [] as Record<string, unknown>[],
      emAndamento: 0,
      enviados: [] as Record<string, unknown>[],
      decisoes: [] as Record<string, unknown>[],
      sessoes: 0,
      pedidosDeSessao: [] as unknown[],
      encerradas: [] as Record<string, unknown>[],
      preferencias: [] as Record<string, unknown>[],
      minha: {
        preferencia: "tempo_real",
        avisoAceito: true,
        tempoReal: { liberada: true, motivo: null, provedor: "google" },
        ...opcoes.minha,
      } as Record<string, unknown>,
      /** O que o coordenador responde ao próximo pedido. */
      responder: (_texto: string) => {},
    };
    const conversa = {
      id: CONVERSA,
      empresaId: admin.empresaId,
      pessoaId: pessoa.pessoaId,
      agenteId: COORDENADOR,
      titulo: "Voz",
      canal: "app",
      criadaEm: AGORA,
      atualizadaEm: AGORA,
    };
    await page.route("**/api/voz/**", async (route: Route) => {
      const pedido = route.request();
      const url = new URL(pedido.url());
      if (url.pathname === "/api/voz/minha") {
        if (pedido.method() === "POST") {
          estado.preferencias.push(pedido.postDataJSON() as Record<string, unknown>);
          estado.minha = { ...estado.minha, preferencia: "tempo_real", avisoAceito: true };
        }
        return route.fulfill({ json: estado.minha });
      }
      if (url.pathname === "/api/voz/sessoes") {
        estado.sessoes += 1;
        const corpo = pedido.postData() ? pedido.postDataJSON() : null;
        estado.pedidosDeSessao.push(corpo);
        if (corpo?.reserva && opcoes.reserva === "sem")
          return route.fulfill({
            status: 409,
            json: { code: "SEM_RESERVA", message: "Não há conta reserva para a voz em tempo real." },
          });
        if (opcoes.sessao === "provedor")
          return route.fulfill({
            status: 424,
            json: {
              code: "PROVEDOR_DE_VOZ_FALHOU",
              message: "A ElevenLabs recusou a conversa. O provedor recusou a chave.",
            },
          });
        if (opcoes.sessao === "limite")
          return route.fulfill({
            status: 409,
            json: {
              code: "SEM_VOZ_EM_TEMPO_REAL",
              message: "Sem voz em tempo real agora: o limite de voz em tempo real deste mês acabou.",
            },
          });
        return route.fulfill({
          status: 201,
          json: {
            id: SESSAO,
            provedor: "falso",
            modelo: "gemini-live-1",
            conexao: { tipo: "falso" },
            iniciadaEm: AGORA,
            terminaEm: new Date(Date.now() + 15 * 60_000).toISOString(),
          },
        });
      }
      if (url.pathname === `/api/voz/sessoes/${SESSAO}/encerrar`) {
        estado.encerradas.push(pedido.postDataJSON() as Record<string, unknown>);
        return route.fulfill({ status: 204, body: "" });
      }
      return route.fallback();
    });
    // A conversa já existe (a URL abre ela): as respostas do coordenador chegam pelas rotas simuladas.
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
          json: {
            conversa,
            mensagens: estado.mensagens,
            emAndamento: estado.emAndamento,
            confirmacoes: estado.confirmacoes,
            pedidos: estado.pedidos,
          },
        });
      if (pedido.method() === "POST" && url.pathname === "/api/conversas/mensagens") {
        const corpo = pedido.postDataJSON() as Record<string, unknown>;
        estado.enviados.push(corpo);
        const m = mensagem(pessoa, String(corpo.texto), corpo.porVoz ? { porVoz: true } : {});
        estado.mensagens.push(m);
        estado.responder(String(corpo.texto));
        return route.fulfill({ status: 201, json: { conversa, mensagem: m, execucaoId: CONVERSA } });
      }
      if (
        pedido.method() === "POST" &&
        url.pathname === `/api/conversas/${CONVERSA}/confirmacoes/${CONFIRMACAO}`
      ) {
        estado.decisoes.push(pedido.postDataJSON() as Record<string, unknown>);
        const c = { ...estado.confirmacoes[0], situacao: "confirmada", observacao: "Feito." };
        estado.confirmacoes = [c];
        estado.mensagens.push(mensagem({ tipo: "sistema" }, "Feito: Lançar uma conta a pagar: Almoço."));
        return route.fulfill({ json: { confirmacao: c } });
      }
      return route.fallback();
    });
    // Decisão 0146: Fazer e Não fazer decidem o pedido pela rota das aprovações, na sessão da própria pessoa.
    await page.route("**/api/aprovacoes/*/decidir", async (route: Route) => {
      const corpo = route.request().postDataJSON() as Record<string, unknown>;
      estado.decisoesDePedido.push(corpo);
      const p = estado.pedidos.shift();
      estado.mensagens.push(
        mensagem(
          { tipo: "sistema" },
          `${corpo.decisao === "aprovar" ? "Feito" : "Não feito"}: ${p?.resumo}.`,
        ),
      );
      return route.fulfill({
        json: { id: p?.id, situacao: corpo.decisao === "aprovar" ? "aprovada" : "recusada" },
      });
    });
    return { estado, agente };
  }

  test("o modelo de voz pede ao coordenador, a resposta volta curta e a confirmação passa pela ferramenta", async ({
    page,
  }) => {
    const { estado, agente } = await simular(page, { sessao: "ok" });
    estado.responder = () => {
      estado.confirmacoes = [
        {
          id: CONFIRMACAO,
          conversaId: CONVERSA,
          ferramenta: "lancar_despesa",
          resumo: "Lançar uma conta a pagar: Almoço",
          situacao: "pendente",
          observacao: null,
          criadaEm: new Date(Date.parse(AGORA) + 60_000).toISOString(),
          decididaEm: null,
        },
      ];
      estado.mensagens.push(
        mensagem(agente, "Estou esperando a sua confirmação.\n- Valor: R$ 50,00", {
          criadaEm: new Date(Date.parse(AGORA) + 61_000).toISOString(),
        }),
      );
    };
    await entrar(page, admin.email);
    await page.goto(`/conversa?c=${CONVERSA}`);
    await page.getByRole("button", { name: "Conversa falada", exact: true }).click();
    await expect(page.getByText("Voz em tempo real. Pode falar.")).toBeVisible();
    expect(estado.sessoes).toBe(1);

    // O silêncio que a ElevenLabs transcreve como "..." não vai ao coordenador.
    expect(await chamar(page, "pedir_ao_coordenador", { texto: "..." })).toBe(
      "A pessoa não disse nada. Fique em silêncio e espere ela falar.",
    );
    expect(estado.enviados).toEqual([]);

    const resposta = await chamar(page, "pedir_ao_coordenador", { texto: "lança a despesa do almoço" });
    expect(estado.enviados).toEqual([
      { conversaId: CONVERSA, texto: "lança a despesa do almoço", porVoz: true },
    ]);
    expect(resposta).toBe("Lançar uma conta a pagar: Almoço. Confirma?");
    await expect(page.getByRole("region", { name: "Ação esperando a sua confirmação" })).toBeVisible();

    const feito = await chamar(page, "confirmar_acao");
    expect(estado.decisoes).toEqual([{ decisao: "confirmar", porVoz: true }]);
    expect(feito).toContain("Feito: Lançar uma conta a pagar: Almoço.");

    await page.getByRole("main").getByRole("button", { name: "Encerrar a conversa falada" }).click();
    await expect.poll(() => estado.encerradas).toEqual([{ motivo: "pessoa_encerrou" }]);
  });

  test("um clique liga a conversa falada de qualquer tela, numa conversa nova (mini botão, segurar o mago e Ctrl+Shift+J)", async ({
    page,
  }) => {
    const { estado, agente } = await simular(page, { sessao: "ok" });
    estado.responder = () => {
      estado.mensagens.push(mensagem(agente, "Amanhã você tem uma reunião às 10h."));
    };
    await entrar(page, admin.email);
    await page.goto("/projetos");
    const caixa = page.getByRole("region", { name: "Conversa falada com o coordenador" });
    if (test.info().project.name === "celular") {
      // No celular: segurar o mago do menu de baixo liga a voz, e o toque não abre a conversa.
      const mago = page.getByRole("link", { name: /segure para a conversa falada/ });
      const b = (await mago.boundingBox()) as { x: number; y: number; width: number; height: number };
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(800);
      await page.mouse.up();
    } else {
      await page.getByRole("button", { name: "Começar a conversa falada" }).click();
    }
    await expect(caixa).toBeVisible();
    await expect(page).toHaveURL(/\/projetos$/);
    await expect.poll(() => estado.sessoes).toBe(1);
    // Conversa nova: o primeiro pedido vai sem conversa, e o coordenador cria uma.
    await chamar(page, "pedir_ao_coordenador", { texto: "tenho reunião amanhã?" });
    expect(estado.enviados.at(-1)).not.toHaveProperty("conversaId");
    // O atalho desliga (e liga de novo).
    await page.keyboard.press("Control+Shift+J");
    await expect.poll(() => estado.encerradas).toEqual([{ motivo: "pessoa_encerrou" }]);
  });

  test("quem ainda não aceitou o aviso da voz em tempo real vai para a Conversa, que mostra o aviso", async ({
    page,
  }) => {
    test.skip(test.info().project.name === "celular", "o mini botão fica no menu lateral do computador");
    await simular(page, { sessao: "ok", minha: { preferencia: "so_texto", avisoAceito: false } });
    await entrar(page, admin.email);
    await page.goto("/projetos");
    await page.getByRole("button", { name: "Começar a conversa falada" }).click();
    await expect(page).toHaveURL(/\/conversa$/);
    await expect(page.getByText(/o áudio vai direto do seu aparelho/)).toBeVisible();
  });

  test("decisão 0146: o pedido de quem está na conversa se confirma nela, pela voz ou pelos botões", async ({
    page,
  }) => {
    const { estado, agente } = await simular(page, { sessao: "ok" });
    const pedidoDe = (id: string, resumo: string) => ({
      id,
      resumo,
      conferencia: "a".repeat(64),
      naConversaAte: new Date(Date.now() + 15 * 60_000).toISOString(),
    });
    estado.responder = (texto) => {
      estado.pedidos = [
        texto.includes("prazo")
          ? pedidoDe("00000000-0000-7000-8000-0000000a0146", "Mudar “Definir tema”: prazo para 2027-01-10")
          : pedidoDe("00000000-0000-7000-8000-0000000b0146", "Mudar “Definir tema”: prioridade alta"),
      ];
      estado.mensagens.push(mensagem(agente, "Posso mudar o prazo de Definir tema para 10 de janeiro?"));
    };
    await entrar(page, admin.email);
    await page.goto(`/conversa?c=${CONVERSA}`);
    await page.getByRole("button", { name: "Conversa falada", exact: true }).click();
    await expect(page.getByText("Voz em tempo real. Pode falar.")).toBeVisible();

    // Pela voz: o agente pergunta, a pessoa diz "sim", e a tela decide pela sessão dela (o agente não decide).
    expect(
      await chamar(page, "pedir_ao_coordenador", { texto: "muda o prazo da tarefa Definir tema" }),
    ).toContain("Posso mudar o prazo");
    const cartao = page.getByRole("region", { name: "Pedido esperando a sua confirmação" });
    await expect(cartao).toContainText("prazo para 2027-01-10");
    // A voz fala curto (sem a data); a mensagem inteira fica na tela.
    expect(await chamar(page, "pedir_ao_coordenador", { texto: "sim" })).toContain(
      "Feito: Mudar “Definir tema”",
    );
    await expect(page.getByText("Feito: Mudar “Definir tema”: prazo para 2027-01-10.")).toBeVisible();
    expect(estado.decisoesDePedido).toEqual([{ decisao: "aprovar", conferencia: "a".repeat(64) }]);
    expect(estado.enviados).toHaveLength(1);
    await expect(cartao).toHaveCount(0);

    // Pelo botão: Não fazer recusa.
    await chamar(page, "pedir_ao_coordenador", { texto: "e a prioridade, põe alta" });
    await expect(cartao).toContainText("prioridade alta");
    await cartao.getByRole("button", { name: "Não fazer" }).click();
    await expect.poll(() => estado.decisoesDePedido.at(-1)).toMatchObject({ decisao: "recusar" });
    await expect(page.getByText("Não feito: Mudar “Definir tema”: prioridade alta.")).toBeVisible();
    await expect(cartao).toHaveCount(0);
  });

  test("decisão 0144: o coordenador abre outra tela sem recarregar, e a conversa falada continua na caixa flutuante", async ({
    page,
  }) => {
    const { estado, agente } = await simular(page, { sessao: "ok" });
    estado.responder = (texto) => {
      estado.mensagens.push(
        texto.includes("tarefas")
          ? mensagem(agente, "Abri as suas tarefas atrasadas.", {
              destino: { caminho: "/tarefas?prazo=atrasadas", rotulo: "Tarefas atrasadas" },
            } as Partial<Mensagem>)
          : mensagem(
              agente,
              "Você tem duas reuniões amanhã: às 9h com a equipe de vendas, para revisar o funil do mês, e às 15h com o cliente Silva, sobre a renovação do contrato anual.",
            ),
      );
    };
    await entrar(page, admin.email);
    await page.goto(`/conversa?c=${CONVERSA}`);
    // Um marcador na janela: some se a página recarregar.
    await page.evaluate(() => {
      (window as unknown as { __semRecarregar: boolean }).__semRecarregar = true;
    });
    await page.getByRole("button", { name: "Conversa falada", exact: true }).click();
    await expect(page.getByText("Voz em tempo real. Pode falar.")).toBeVisible();

    expect(
      await chamar(page, "pedir_ao_coordenador", { texto: "abre as minhas tarefas atrasadas" }),
    ).toContain("Abri as suas tarefas atrasadas.");
    await expect(page).toHaveURL(/\/tarefas\?prazo=atrasadas$/);
    expect(
      await page.evaluate(() => (window as unknown as { __semRecarregar?: boolean }).__semRecarregar),
    ).toBe(true);
    const caixa = page.getByRole("region", { name: "Conversa falada com o coordenador" });
    await expect(caixa).toBeVisible();
    await expect(caixa.getByText("Voz em tempo real. Pode falar.")).toBeVisible();
    await expect(caixa.getByText("Abri as suas tarefas atrasadas.")).toBeVisible();
    expect(estado.sessoes).toBe(1);
    expect(estado.encerradas).toEqual([]);

    // Escrever pela caixa: vai para a mesma conversa, por escrito, e a resposta aparece nela.
    await caixa.getByLabel("Escrever ao coordenador").fill("tenho reunião amanhã?");
    await caixa.getByRole("button", { name: "Enviar ao coordenador" }).click();
    // A resposta aparece inteira (sem cortar) e o rosto fica no alto da caixa.
    const resposta = caixa.getByText(/^Você tem duas reuniões amanhã: .* contrato anual\.$/);
    await expect(resposta).toBeVisible();
    expect(await resposta.evaluate((e) => e.scrollHeight <= e.clientHeight + 1)).toBe(true);
    const rosto = await caixa.getByRole("img", { name: /^Rosto animado/ }).boundingBox();
    const titulo = await caixa.getByText("Voz em tempo real. Pode falar.").boundingBox();
    expect(rosto && titulo && rosto.y < titulo.y).toBe(true);

    // A caixa pode ser arrastada pela barra de cima, e a posição fica guardada; Esc na alça volta ao canto.
    const antes = (await caixa.boundingBox()) as { x: number; y: number };
    const alca = caixa.getByRole("button", { name: /^Mover a caixa/ });
    const a = (await alca.boundingBox()) as { x: number; y: number; width: number; height: number };
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 - 40, a.y + a.height / 2 - 120, { steps: 5 });
    await page.mouse.up();
    const depois = (await caixa.boundingBox()) as { x: number; y: number };
    expect(depois.y).toBeLessThan(antes.y - 60);
    expect(await page.evaluate(() => localStorage.getItem("mago:caixa-da-conversa-falada"))).not.toBeNull();
    await alca.focus();
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await caixa.boundingBox())?.y).toBe(antes.y);
    expect(await page.evaluate(() => localStorage.getItem("mago:caixa-da-conversa-falada"))).toBeNull();
    // Minimizar: 1/4 do tamanho, no canto de baixo à esquerda, só com o rosto, a alça e três botões; maximizar volta.
    const cheia = (await caixa.boundingBox()) as { x: number; y: number; width: number; height: number };
    await caixa.getByRole("button", { name: "Minimizar a caixa" }).click();
    await expect(caixa.getByLabel("Escrever ao coordenador")).toHaveCount(0);
    await expect(caixa.getByRole("img", { name: /^Rosto animado/ })).toBeVisible();
    await expect(caixa.getByRole("button")).toHaveCount(4);
    await expect(caixa.getByRole("button", { name: "Voltar à conversa" })).toBeVisible();
    await expect(caixa.getByRole("button", { name: "Encerrar" })).toBeVisible();
    // Depois do voo: menor e embaixo à esquerda (no computador, logo depois do menu lateral, sem cobri-lo).
    const menu = await page.locator("[data-menu-lateral]").boundingBox();
    const fimDoMenu = menu && menu.width > 0 ? menu.x + menu.width : 0;
    await expect
      .poll(async () => {
        const b = await caixa.boundingBox();
        const tela = page.viewportSize();
        return (
          !!b &&
          !!tela &&
          b.x >= fimDoMenu &&
          b.x < fimDoMenu + 24 &&
          b.y + b.height > tela.height - 120 &&
          b.width * b.height <= (cheia.width * cheia.height) / 3
        );
      })
      .toBe(true);
    expect(await page.evaluate(() => localStorage.getItem("mago:caixa-da-conversa-falada-minimizada"))).toBe(
      "1",
    );
    // A minimizada também se arrasta (segurando no rosto), com a posição guardada à parte; dois toques voltam ao canto.
    const noCanto = (await caixa.boundingBox()) as { x: number; y: number; width: number; height: number };
    const r = (await caixa.getByRole("img", { name: /^Rosto animado/ }).boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width / 2 + 60, r.y + r.height / 2 - 150, { steps: 5 });
    await page.mouse.up();
    const movida = (await caixa.boundingBox()) as { x: number; y: number };
    expect(movida.y).toBeLessThan(noCanto.y - 100);
    expect(
      await page.evaluate(() => localStorage.getItem("mago:caixa-da-conversa-falada-minimizada-posicao")),
    ).not.toBeNull();
    expect(await page.evaluate(() => localStorage.getItem("mago:caixa-da-conversa-falada"))).toBeNull();
    await caixa.getByRole("img", { name: /^Rosto animado/ }).dblclick();
    // De volta ao canto: a posição guardada some e a caixa desce (o canto medido antes pode ter sido no meio do voo).
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem("mago:caixa-da-conversa-falada-minimizada-posicao")),
      )
      .toBeNull();
    await expect.poll(async () => ((await caixa.boundingBox())?.y ?? 0) > movida.y + 100).toBe(true);
    await caixa.getByRole("button", { name: "Maximizar a caixa" }).click();
    await expect(caixa.getByLabel("Escrever ao coordenador")).toBeVisible();
    expect(
      await page.evaluate(() => localStorage.getItem("mago:caixa-da-conversa-falada-minimizada")),
    ).toBeNull();
    expect(estado.enviados.at(-1)).toEqual({ conversaId: CONVERSA, texto: "tenho reunião amanhã?" });

    // O link do menu também troca de tela sem recarregar, e a voz continua.
    await page.getByRole("link", { name: "Projetos" }).first().click();
    await expect(page).toHaveURL(/\/projetos$/);
    await expect(caixa).toBeVisible();
    expect(
      await page.evaluate(() => (window as unknown as { __semRecarregar?: boolean }).__semRecarregar),
    ).toBe(true);

    // Voltar à conversa: a caixa some e a conversa falada segue na tela Conversa.
    await caixa.getByRole("button", { name: "Voltar à conversa" }).click();
    await expect(page).toHaveURL(new RegExp(`/conversa\\?c=${CONVERSA}$`));
    await expect(caixa).toHaveCount(0);
    await expect(page.getByText("Voz em tempo real. Pode falar.")).toBeVisible();
    await expect(page.getByText(/^Você tem duas reuniões amanhã: /)).toBeVisible();

    // O voltar do navegador também não recarrega; o Encerrar da caixa fecha a sessão.
    await page.goBack();
    await expect(page).toHaveURL(/\/projetos$/);
    await caixa.getByRole("button", { name: "Encerrar" }).click();
    await expect.poll(() => estado.encerradas).toEqual([{ motivo: "pessoa_encerrou" }]);
    await expect(caixa).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as { __semRecarregar?: boolean }).__semRecarregar),
    ).toBe(true);
  });

  test("decisão 0144: o clique com Ctrl/Cmd num link do menu continua abrindo outra aba", async ({
    page,
  }) => {
    await simular(page, { sessao: "ok" });
    await entrar(page, admin.email);
    const link = page.getByRole("link", { name: "Projetos" }).first();
    test.skip(!(await link.isVisible()), "o menu de baixo do celular não tem Projetos");
    const nova = page.context().waitForEvent("page");
    await link.click({ modifiers: ["ControlOrMeta"] });
    expect(new URL((await nova).url()).pathname).toBe("/projetos");
    await expect(page).not.toHaveURL(/\/projetos$/);
  });

  test("sem voz em tempo real (o limite), a conversa segue por escrito, sem a voz do aparelho", async ({
    page,
  }) => {
    const { estado } = await simular(page, { sessao: "limite" });
    await entrar(page, admin.email);
    await page.goto(`/conversa?c=${CONVERSA}`);
    await page.getByRole("button", { name: "Conversa falada", exact: true }).click();
    await expect(
      page.getByText("Sem voz em tempo real agora: o limite de voz em tempo real deste mês acabou."),
    ).toBeVisible();
    await expect(page.getByText("Ouvindo... pode falar.")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Conversa falada", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(page.getByPlaceholder("Escreva para o Coordenador")).toBeEditable();
    expect(estado.sessoes).toBe(1);
  });

  test("quando o provedor recusa, a tela mostra o motivo dele, e não um aviso genérico", async ({ page }) => {
    await simular(page, { sessao: "provedor" });
    await entrar(page, admin.email);
    await page.goto(`/conversa?c=${CONVERSA}`);
    await page.getByRole("button", { name: "Conversa falada", exact: true }).click();
    await expect(
      page.getByText("A ElevenLabs recusou a conversa. O provedor recusou a chave."),
    ).toBeVisible();
    await expect(page.getByText("Algo deu errado do nosso lado.")).toHaveCount(0);
  });

  for (const caso of [
    { reserva: "ok" as const, titulo: "abre a reserva e a conversa segue por voz" },
    { reserva: "sem" as const, titulo: "sem reserva, mostra o motivo do provedor e segue por escrito" },
  ])
    test(`quando o provedor fecha antes da primeira fala, ${caso.titulo}`, async ({ page }) => {
      const { estado } = await simular(page, { sessao: "ok", reserva: caso.reserva });
      await entrar(page, admin.email);
      await page.goto(`/conversa?c=${CONVERSA}`);
      await page.getByRole("button", { name: "Conversa falada", exact: true }).click();
      await expect(page.getByText("Voz em tempo real. Pode falar.")).toBeVisible();
      const motivo = "A ElevenLabs recusou a conversa: os créditos da conta podem ter acabado.";
      await page.evaluate(
        (m) => (window as unknown as { __vozFalsa: { fechar(m: string): void } }).__vozFalsa.fechar(m),
        motivo,
      );
      await expect.poll(() => estado.pedidosDeSessao).toEqual([null, { reserva: { motivo } }]);
      expect(estado.encerradas).toEqual([{ motivo: "falhou" }]);
      if (caso.reserva === "ok") {
        await expect(page.getByText("Voz em tempo real. Pode falar.")).toBeVisible();
        await expect(page.getByText(motivo)).toHaveCount(0);
        // Depois da primeira fala, outra queda não troca de conta: segue por escrito.
        await page.evaluate(() =>
          (window as unknown as { __vozFalsa: { ouvir(t: string): void } }).__vozFalsa.ouvir("oi"),
        );
        await page.evaluate(() =>
          (window as unknown as { __vozFalsa: { fechar(m: string): void } }).__vozFalsa.fechar("Caiu."),
        );
        await expect(page.getByText(/Caiu\./)).toBeVisible();
        expect(estado.sessoes).toBe(2);
      } else {
        await expect(page.getByText(motivo)).toBeVisible();
        await expect(page.getByPlaceholder("Escreva para o Coordenador")).toBeEditable();
      }
    });

  test("ao ligar, a frase mostra a ampulheta enquanto conecta e o ✓ verde quando está pronta", async ({
    page,
  }) => {
    await simular(page, { sessao: "ok" });
    await entrar(page, admin.email);
    // Segura a abertura da sessão para ver a ampulheta.
    let soltar = () => {};
    const segurar = new Promise<void>((r) => {
      soltar = r;
    });
    await page.route("**/api/voz/sessoes", async (rota) => {
      if (rota.request().method() === "POST") await segurar;
      await rota.fallback();
    });
    await page.goto(`/conversa?c=${CONVERSA}`);
    await page.getByRole("button", { name: "Conversa falada", exact: true }).click();
    await expect(page.getByText("Conectando a voz em tempo real...")).toBeVisible();
    await expect(page.getByRole("img", { name: "Conectando" })).toBeVisible();
    soltar();
    await expect(page.getByText("Voz em tempo real. Pode falar.")).toBeVisible();
    await expect(page.getByRole("img", { name: "Conectada" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Conectando" })).toHaveCount(0);
  });

  test("com 1 minuto sem a pessoa falar, a conversa falada fecha sozinha; a fala do agente não segura", async ({
    page,
  }) => {
    const { estado } = await simular(page, { sessao: "ok" });
    await entrar(page, admin.email);
    await page.clock.install();
    await page.goto(`/conversa?c=${CONVERSA}`);
    await page.getByRole("button", { name: "Conversa falada", exact: true }).click();
    await expect(page.getByText("Voz em tempo real. Pode falar.")).toBeVisible();
    await page.clock.runFor(40_000);
    // O silêncio transcrito ("...") não conta como fala.
    await page.evaluate(() =>
      (window as unknown as { __vozFalsa: { ouvir(t: string): void } }).__vozFalsa.ouvir("..."),
    );
    await page.clock.runFor(15_000);
    await expect(page.getByText("A conversa falada foi encerrada depois de 1 minuto sem fala.")).toHaveCount(
      0,
    );
    await page.clock.runFor(10_000);
    await expect(
      page.getByText("A conversa falada foi encerrada depois de 1 minuto sem fala."),
    ).toBeVisible();
    await expect.poll(() => estado.encerradas).toEqual([{ motivo: "sem_fala" }]);
  });

  test("sem a voz em tempo real liberada, o microfone não aparece e a conversa é por escrito", async ({
    page,
  }) => {
    const { estado } = await simular(page, {
      sessao: "ok",
      minha: {
        preferencia: "texto",
        tempoReal: {
          liberada: false,
          motivo: "A empresa ainda não tem uma conta de voz em tempo real.",
          provedor: null,
        },
      },
    });
    await entrar(page, admin.email);
    await page.goto(`/conversa?c=${CONVERSA}`);
    await expect(page.getByPlaceholder("Escreva para o Coordenador")).toBeEditable();
    await expect(page.getByRole("button", { name: "Conversa falada", exact: true })).toHaveCount(0);
    // Quem está em "Só texto" não precisa do aviso.
    await expect(page.getByRole("region", { name: "Voz em tempo real indisponível" })).toHaveCount(0);
    expect(estado.sessoes).toBe(0);
  });

  test("quem escolheu a voz e o limite do mês acabou vê o motivo em destaque, na Conversa e no Perfil", async ({
    page,
  }) => {
    const motivo = "Sem voz em tempo real agora: o limite de voz em tempo real deste mês acabou.";
    const { estado } = await simular(page, {
      sessao: "ok",
      minha: { preferencia: "tempo_real", tempoReal: { liberada: false, motivo, provedor: "elevenlabs" } },
    });
    await entrar(page, admin.email);
    await page.goto(`/conversa?c=${CONVERSA}`);
    const aviso = page.getByRole("region", { name: "Voz em tempo real indisponível" });
    await expect(aviso).toContainText(`${motivo} A conversa segue por escrito.`);
    // A administradora pode mudar o limite: o aviso leva a Agentes › Voz.
    await expect(aviso.getByRole("link", { name: "Mudar o limite em Agentes › Voz" })).toHaveAttribute(
      "href",
      "/agentes/voz",
    );
    await expect(page.getByRole("button", { name: "Conversa falada", exact: true })).toHaveCount(0);
    await expect(page.getByPlaceholder("Escreva para o Coordenador")).toBeEditable();

    await page.goto("/perfil");
    await expect(page.getByRole("region", { name: "Voz em tempo real indisponível" })).toContainText(motivo);
    expect(estado.sessoes).toBe(0);
  });

  test("em Só texto, com a voz liberada, o toque no microfone pede o aviso e liga a voz em tempo real", async ({
    page,
  }) => {
    const { estado } = await simular(page, {
      sessao: "ok",
      minha: { preferencia: "texto", avisoAceito: false },
    });
    await entrar(page, admin.email);
    await page.goto(`/conversa?c=${CONVERSA}`);
    await page.getByRole("button", { name: "Conversa falada", exact: true }).click();
    await page.getByRole("button", { name: "Entendi, usar" }).click();
    await expect(page.getByText("Voz em tempo real. Pode falar.")).toBeVisible();
    expect(estado.preferencias).toEqual([{ voz: "tempo_real", aceitoOAviso: true }]);
    expect(estado.sessoes).toBe(1);
  });
});
