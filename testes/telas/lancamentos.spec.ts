import { type Dialog, expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA, semPasskey } from "./ajuda.ts";

/**
 * Financeiro > A pagar (M10-02): o administrador lança uma despesa em duas parcelas, paga a primeira, anexa o
 * comprovante, estorna o pagamento e vê a parcela voltar para em aberto. A receber (M10-05): gera a cobrança no
 * Asaas, manda ao contato pela conversa e a cancela; cria e desativa um link de pagamento avulso (as respostas do Asaas, pela API, são simuladas no navegador; a API de verdade com o Asaas falso é
 * testada em testes/src/financeiro-pagamentos.test.ts).
 */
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

test.describe("financeiro: contas a pagar", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`lancamentos-adm-${test.info().project.name}`, {
      nome: "Lia Lançamentos",
      perfil: "administrador",
    });
  });

  // Três testes deste bloco entram com o mesmo administrador, cada um com um autenticador novo.
  test.beforeEach(async () => {
    await semPasskey(admin.email);
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("lança parcelado, paga, anexa o comprovante e estorna", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Lia!$/ })).toBeVisible();

    // O plano de contas e uma conta, para lançar.
    await page.goto("/financeiro/configuracoes");
    await page.getByRole("button", { name: "Usar um modelo" }).click();
    await page.getByRole("button", { name: "Usar este modelo" }).click();
    await expect(page.getByText(/categorias criadas\./)).toBeVisible();
    await page.getByRole("tab", { name: "Contas", exact: true }).click();
    await page.getByRole("button", { name: "Nova conta" }).click();
    await page.getByLabel("Nome", { exact: true }).fill("Banco PJ");
    await page.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByText("Conta criada.")).toBeVisible();

    await page.getByRole("button", { name: "A pagar", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Contas a pagar" })).toBeVisible();
    await expect(page.getByText("Nenhum lançamento por aqui.")).toBeVisible();

    await page.getByRole("button", { name: "Nova conta a pagar" }).click();
    await page.getByLabel("Descrição", { exact: true }).fill("Aluguel do escritório");
    await page.getByLabel("Valor total").fill("3.000,00");
    await page.getByLabel("Parcelas (mensais)").fill("2");
    await page.getByLabel("Categoria").selectOption({ index: 1 });
    await page.getByLabel("Conta", { exact: true }).selectOption({ label: "Banco PJ" });
    // O fornecedor, escolhido entre os contatos (o cliente, na conta a receber).
    const banco = new pg.Client({ connectionString: BANCO_DONO });
    await banco.connect();
    await banco.query(
      `insert into contatos (empresa_id, tipo, nome, criado_por)
       select $1, 'organizacao', 'Imobiliária Centro', id from pessoas where email = $2`,
      [admin.empresaId, admin.email],
    );
    await banco.end();
    await page.getByLabel("Fornecedor (opcional)").fill("Imobil");
    await page.getByRole("button", { name: /Imobiliária Centro/ }).click();
    await expect(page.getByLabel("Fornecedor (opcional)")).toHaveCount(0);
    await page.getByRole("button", { name: "Lançar", exact: true }).click();
    await expect(page.getByText("Lançado em 2 parcelas.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Aluguel do escritório \(1\/2\)/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Aluguel do escritório \(2\/2\)/ })).toBeVisible();
    await expect(page.getByText("Falta pagar:")).toBeVisible();

    await page.getByRole("button", { name: /Aluguel do escritório \(1\/2\)/ }).click();
    await expect(page.getByRole("heading", { name: "Parcelas" })).toBeVisible();
    await expect(page.getByText("Fornecedor:")).toBeVisible();
    await expect(page.getByText("Imobiliária Centro", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Registrar pagamento" }).click();
    await page.getByRole("button", { name: "Registrar pagamento" }).last().click();
    await expect(page.getByText("Pago.", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pagamentos" })).toBeVisible();

    await page.getByLabel("Anexar comprovante").setInputFiles({
      name: "recibo.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n%%EOF"),
    });
    await expect(page.getByText("Comprovante anexado.")).toBeVisible();
    await expect(page.getByRole("link", { name: "recibo.pdf" })).toBeVisible();

    page.once("dialog", (d) => void d.accept("Pagamento devolvido pelo banco"));
    await page.getByRole("button", { name: "Estornar" }).click();
    await expect(page.getByText("Pagamento estornado.")).toBeVisible();
    await expect(page.getByText("Estornada: Pagamento devolvido pelo banco")).toBeVisible();
    await expect(page.getByRole("button", { name: "Registrar pagamento" })).toBeVisible();
  });

  test("gera a cobrança no Asaas de uma conta a receber, manda ao contato e cancela", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Lia!$/ })).toBeVisible();

    let cobrancas: Record<string, unknown>[] = [];
    await page.route("**/api/financeiro/lancamentos/*/cobrancas", async (rota) => {
      const lancamentoId = rota.request().url().split("/").at(-2) as string;
      // Os canais da cobrança da conta e o contato com e-mail: o envio já vem com os dois marcados.
      if (rota.request().method() === "GET")
        return rota.fulfill({ json: { cobrancas, canais: ["whatsapp", "email"], contatoTemEmail: true } });
      const corpo = rota.request().postDataJSON() as { forma: string };
      expect(corpo.forma).toBe("pix");
      const cobranca = {
        id: "0190f3c1-0000-7000-8000-0000000000c1",
        lancamentoId,
        contatoId: null,
        forma: "pix",
        valorCentavos: 45000,
        moeda: "BRL",
        vencimento: "2099-01-10",
        situacao: "gerada",
        link: "https://sandbox.asaas.com/i/abc123",
        boleto: null,
        substituiId: null,
        criadaPorPessoaId: null,
        criadaPorAgenteId: null,
        vistaEm: null,
        pagaEm: null,
        canceladaEm: null,
        linkDePagamentoId: null,
        enviadaEm: null,
        criadaEm: "2026-12-11T10:00:00.000Z",
      };
      cobrancas = [cobranca];
      return rota.fulfill({ status: 201, json: { cobranca } });
    });
    // O lançamento ligado a um contato, com uma conversa aberta no WhatsApp.
    const CONTATO = "0190f3c1-0000-7000-8000-0000000000d1";
    const CONVERSA = "0190f3c1-0000-7000-8000-0000000000e1";
    await page.route("**/api/financeiro/lancamentos/*", async (rota) => {
      if (rota.request().method() !== "GET") return rota.fallback();
      const r = await rota.fetch();
      const corpo = (await r.json()) as { lancamento: Record<string, unknown> };
      corpo.lancamento.contatoId = CONTATO;
      corpo.lancamento.contatoNome = "Bia Cliente";
      return rota.fulfill({ response: r, json: corpo });
    });
    await page.route(`**/api/contatos/${CONTATO}/conversas`, (rota) =>
      rota.fulfill({
        json: {
          identificado: true,
          conversas: [
            {
              conversa: {
                id: CONVERSA,
                canal: {
                  id: CONVERSA,
                  nome: "WhatsApp da loja",
                  provedor: "evolution",
                  situacao: "conectado",
                },
                contatoId: CONTATO,
                contatoNome: "Bia Cliente",
                contatoIdentificado: true,
                identificador: "+5511987654321",
                situacao: "aberta",
              },
              ultimaMensagem: null,
            },
          ],
        },
      }),
    );
    let mandada = "";
    await page.route(`**/api/conversas-com-contatos/${CONVERSA}/mensagens`, async (rota) => {
      mandada = (rota.request().postDataJSON() as { texto: string }).texto;
      return rota.fulfill({ status: 201, json: { mensagemId: "0190f3c1-0000-7000-8000-0000000000f1" } });
    });
    await page.route("**/api/financeiro/cobrancas/*/enviada", async (rota) => {
      expect(rota.request().postDataJSON()).toEqual({
        conversaId: CONVERSA,
        mensagemId: "0190f3c1-0000-7000-8000-0000000000f1",
      });
      cobrancas = cobrancas.map((c) => ({ ...c, enviadaEm: "2026-12-11T10:30:00.000Z" }));
      return rota.fulfill({ json: { cobranca: cobrancas[0] } });
    });
    let porEmail = "";
    await page.route("**/api/financeiro/cobrancas/*/email", async (rota) => {
      porEmail = (rota.request().postDataJSON() as { texto: string }).texto;
      return rota.fulfill({ json: { cobranca: cobrancas[0] } });
    });
    // A ficha carrega de novo os e-mails ao cliente depois do envio.
    await page.route("**/api/financeiro/lancamentos/*/emails", (rota) =>
      rota.fulfill({
        json: {
          emails: porEmail
            ? [
                {
                  id: "0190f3c1-0000-7000-8000-0000000000a9",
                  tipo: "envio_da_cobranca",
                  para: "bia@cliente.invalid",
                  situacao: "pendente",
                  motivo: null,
                  criadoEm: "2026-12-11T10:30:00.000Z",
                  enviadoEm: null,
                },
              ]
            : [],
        },
      }),
    );
    await page.route("**/api/financeiro/cobrancas/*/cancelar", async (rota) => {
      cobrancas = cobrancas.map((c) => ({
        ...c,
        situacao: "cancelada",
        canceladaEm: "2026-12-11T11:00:00.000Z",
      }));
      return rota.fulfill({ json: { cobranca: cobrancas[0] } });
    });

    await page.goto("/financeiro/a-receber");
    await page.getByRole("button", { name: "Nova conta a receber" }).click();
    await page.getByLabel("Descrição", { exact: true }).fill("Consultoria de dezembro");
    await page.getByLabel("Valor total").fill("450,00");
    await page.getByRole("button", { name: "Lançar", exact: true }).click();
    await expect(page.getByText("Lançado.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Consultoria de dezembro/ }).click();

    await page.getByRole("button", { name: "Gerar cobrança" }).click();
    await page.getByLabel("Forma de pagamento").selectOption({ label: "Pix" });
    await page.getByRole("button", { name: "Gerar", exact: true }).click();
    await expect(page.getByText("Cobrança gerada no Asaas.")).toBeVisible();
    const secao = page.getByRole("region", { name: "Cobrança" });
    await expect(secao.getByText(/Gerada · Pix · R\$\s?450,00 · vence em 10\/01\/2099/)).toBeVisible();
    await expect(secao.getByRole("link", { name: "Abrir no Asaas" })).toHaveAttribute(
      "href",
      "https://sandbox.asaas.com/i/abc123",
    );

    await secao.getByRole("button", { name: "Enviar ao contato" }).click();
    await expect(secao.getByLabel("WhatsApp ou chat do site")).toBeChecked();
    await expect(secao.getByLabel("E-mail")).toBeChecked();
    await expect(secao.getByLabel("Conversa")).toHaveValue(CONVERSA);
    await expect(secao.getByLabel("Mensagem")).toHaveValue(
      /^Olá, Bia! Segue o link para pagar Consultoria de dezembro, .*: https:\/\/sandbox\.asaas\.com\/i\/abc123$/,
    );
    // Sem nenhum canal marcado, não manda.
    await secao.getByLabel("WhatsApp ou chat do site").uncheck();
    await expect(secao.getByLabel("Conversa")).toBeHidden();
    await secao.getByLabel("E-mail").uncheck();
    await secao.getByRole("button", { name: "Enviar", exact: true }).click();
    await expect(page.getByText("Escolha por onde mandar.")).toBeVisible();
    await secao.getByLabel("WhatsApp ou chat do site").check();
    await secao.getByLabel("E-mail").check();
    await secao.getByRole("button", { name: "Enviar", exact: true }).click();
    await expect(
      page.getByText("Cobrança enviada ao contato pela conversa e por e-mail (sai em até um minuto)."),
    ).toBeVisible();
    expect(mandada).toContain("https://sandbox.asaas.com/i/abc123");
    expect(porEmail).toBe(mandada);
    await expect(secao.getByText(/enviada ao contato em 11\/12\/2026/)).toBeVisible();
    const emails = page.getByRole("region", { name: "E-mails ao cliente" });
    await expect(emails.getByText("Cobrança enviada por uma pessoa")).toBeVisible();
    await expect(emails.getByText(/para bia@cliente\.invalid/)).toBeVisible();

    page.once("dialog", (d) => void d.accept());
    await secao.getByRole("button", { name: "Cancelar cobrança" }).click();
    await expect(page.getByText("Cobrança cancelada.")).toBeVisible();
    await expect(secao.getByText(/Cancelada · Pix · vencia em 10\/01\/2099/)).toBeVisible();
    await expect(secao.getByRole("button", { name: "Gerar cobrança" })).toBeVisible();
  });

  test("cria um link de pagamento avulso e desativa", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Lia!$/ })).toBeVisible();

    let links: Record<string, unknown>[] = [];
    await page.route("**/api/financeiro/links-de-pagamento", async (rota) => {
      if (rota.request().method() === "GET") return rota.fulfill({ json: { links } });
      const corpo = rota.request().postDataJSON() as Record<string, unknown>;
      expect(corpo).toMatchObject({ nome: "Aula avulsa", forma: "pix", valorCentavos: 8000 });
      const link = {
        id: "0190f3c1-0000-7000-8000-0000000000a1",
        nome: "Aula avulsa",
        descricao: null,
        valorCentavos: 8000,
        forma: "pix",
        itemDoCatalogoId: null,
        categoriaId: null,
        responsavelId: "0190f3c1-0000-7000-8000-0000000000b1",
        url: "https://sandbox.asaas.com/c/123",
        situacao: "ativo",
        pagamentos: 0,
        criadoEm: "2026-12-11T10:00:00.000Z",
      };
      links = [link];
      return rota.fulfill({ status: 201, json: { link } });
    });
    await page.route("**/api/financeiro/links-de-pagamento/*/desativar", async (rota) => {
      links = links.map((k) => ({ ...k, situacao: "desativado" }));
      return rota.fulfill({ json: { link: links[0] } });
    });

    await page.goto("/financeiro/a-receber");
    await page.getByRole("button", { name: "Links de pagamento" }).click();
    await expect(page.getByRole("heading", { name: "Links de pagamento" })).toBeVisible();
    await expect(page.getByText("Nenhum link criado ainda.")).toBeVisible();
    await page.getByRole("button", { name: "Criar link de pagamento" }).click();
    await page.getByLabel("Nome").fill("Aula avulsa");
    await page.getByLabel("Forma de pagamento").selectOption({ label: "Pix" });
    await page.getByLabel("Valor (R$)").fill("80,00");
    await page.getByRole("button", { name: "Criar", exact: true }).click();
    await expect(page.getByText("Link criado no Asaas.")).toBeVisible();
    const lista = page.getByRole("list", { name: "Links de pagamento" });
    await expect(lista.getByText(/Aula avulsa · Pix · R\$\s?80,00 · 0 pagamentos/)).toBeVisible();
    await expect(lista.getByRole("link", { name: "Abrir no Asaas" })).toHaveAttribute(
      "href",
      "https://sandbox.asaas.com/c/123",
    );
    page.once("dialog", (d) => void d.accept());
    await lista.getByRole("button", { name: "Desativar" }).click();
    await expect(page.getByText("Link desativado.")).toBeVisible();
    await expect(lista.getByText(/desativado$/)).toBeVisible();
  });
});

// Os contratos (M10-07) com uma pessoa própria: cada conta tem um limite de entradas seguidas.
test.describe("financeiro: régua de cobrança", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`regua-adm-${test.info().project.name}`, {
      nome: "Teo Régua",
      perfil: "administrador",
    });
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("cria a régua padrão desligada, liga, e a ficha da conta mostra por que ela está fora da régua", async ({
    page,
  }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Teo!$/ })).toBeVisible();

    await page.goto("/financeiro/configuracoes");
    await page.getByRole("tab", { name: "Régua de cobrança" }).click();
    await expect(page.getByText("A empresa ainda não tem régua de cobrança.")).toBeVisible();
    await page.getByRole("button", { name: "Criar a régua padrão" }).click();
    await expect(
      page.getByText("Régua criada desligada. Confira os textos e ligue quando quiser."),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Desligada, às 09:00 (horário de Brasília): 3 dias antes, no dia do vencimento, 3 dias depois, 7 dias depois.",
      ),
    ).toBeVisible();
    // A régua padrão desligada: o aviso diz que nenhum lembrete sai (ajuste de 13/12/2026).
    await expect(page.getByRole("alert")).toHaveText(/^A régua padrão "Régua padrão" está desligada/);
    await page.getByRole("button", { name: "Editar" }).click();
    await expect(page.getByLabel("Hora do envio (horário de Brasília)")).toHaveValue("09:00");
    await expect(page.getByLabel("Texto do passo 1")).toHaveValue(/vence em \{vencimento\}/);
    await page.getByLabel("Ligada (manda os lembretes sem uma pessoa a cada vez)").check();
    // M10-14: o primeiro passo só por e-mail.
    await page.getByLabel("Canais", { exact: true }).first().selectOption({ label: "Só e-mail" });
    await page.getByRole("button", { name: "Salvar régua" }).click();
    await expect(page.getByText('Régua "Régua padrão" salva.')).toBeVisible();
    await expect(page.getByText(/^Ligada, às 09:00 \(horário de Brasília\):/)).toBeVisible();
    await expect(page.getByText(/está desligada: as contas sem contrato/)).toBeHidden();
    await page.getByRole("button", { name: "Editar" }).click();
    await expect(page.getByLabel("Canais", { exact: true }).first()).toHaveValue("email");
    await expect(page.getByLabel("Canais", { exact: true }).nth(1)).toHaveValue("");
    await page.getByRole("button", { name: "Cancelar" }).click();

    // As regras da cobrança (M10-14): os canais, os dias e o limite, separados de vendas.
    await expect(page.getByLabel("WhatsApp ou chat do site")).toBeChecked();
    await expect(page.getByLabel("E-mail", { exact: true })).toBeChecked();
    await expect(page.getByLabel("Domingo")).not.toBeChecked();
    await expect(page.getByLabel("Silêncio a partir de")).toHaveValue("20:00");
    await page.getByLabel("Sábado").uncheck();
    await page.getByLabel("Lembretes por cliente por semana").fill("4");
    await page.getByRole("button", { name: "Salvar regras" }).click();
    await expect(page.getByText("Regras da cobrança salvas.")).toBeVisible();
    await page.reload();
    await page.getByRole("tab", { name: "Régua de cobrança" }).click();
    await expect(page.getByLabel("Sábado")).not.toBeChecked();
    await expect(page.getByLabel("Lembretes por cliente por semana")).toHaveValue("4");

    // Uma conta a receber sem cobrança no Asaas: fora da régua, e a ficha diz por quê.
    const contato = await page.request.post("/api/contatos", {
      data: { tipo: "pessoa", nome: "Rosa Régua" },
    });
    expect(contato.ok(), await contato.text()).toBe(true);
    const conta = await page.request.post("/api/financeiro/lancamentos", {
      data: {
        tipo: "receita",
        descricao: "Mensalidade da Rosa",
        valorCentavos: 9900,
        vencimento: "2099-03-10",
        contatoId: (await contato.json()).contato.id,
      },
    });
    expect(conta.ok(), await conta.text()).toBe(true);
    await page.goto(`/financeiro/a-receber/${(await conta.json()).lancamento.id}`);
    const regua = page.getByRole("region", { name: "Régua de cobrança" });
    await expect(regua.getByText("Régua de cobrança: Régua padrão (Fora da régua)")).toBeVisible();
    await expect(regua.getByText("Motivo: a conta não tem cobrança no Asaas.")).toBeVisible();

    // Sem régua padrão: o aviso diz que as contas sem contrato ficam sem lembrete.
    await page.goto("/financeiro/configuracoes");
    await page.getByRole("tab", { name: "Régua de cobrança" }).click();
    await page.getByRole("button", { name: "Editar" }).click();
    await page.getByLabel(/^Régua padrão/).uncheck();
    await page.getByRole("button", { name: "Salvar régua" }).click();
    await expect(page.getByRole("alert")).toHaveText(/^Nenhuma régua é a padrão: as contas sem contrato/);
  });
});

test.describe("financeiro: contratos", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`contratos-adm-${test.info().project.name}`, {
      nome: "Lia Contratos",
      perfil: "administrador",
    });
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("cria um contrato mensal, vê na ficha do contato, pausa e encerra", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Lia!$/ })).toBeVisible();
    const org = await page.request.post("/api/contatos", {
      data: { tipo: "organizacao", nome: "Clínica Contrato" },
    });
    expect(org.ok(), await org.text()).toBe(true);
    const contatoId = (await org.json()).contato.id as string;

    await page.goto("/financeiro/a-receber");
    await page.getByRole("button", { name: "Contratos", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Contratos" })).toBeVisible();
    await page.getByRole("button", { name: "Novo contrato" }).click();
    await page.getByLabel("Título").fill("Suporte mensal");
    await page.getByLabel("Procurar o cliente").fill("Clínica Contrato");
    await expect(page.getByLabel("Cliente", { exact: true })).toHaveValue(contatoId);
    await page.getByLabel("Nome", { exact: true }).fill("Suporte");
    await page.getByLabel("Preço (R$)").fill("300,00");
    await page.getByLabel("Início").fill("2099-01-01");
    await page.getByLabel("Forma da cobrança").selectOption({ label: "Pix" });
    await page.getByRole("button", { name: "Criar contrato" }).click();
    await expect(page.getByText("Contrato criado.")).toBeVisible();
    const lista = page.getByRole("list", { name: "Contratos" });
    await expect(lista.getByText("Suporte mensal · Clínica Contrato")).toBeVisible();
    await expect(lista.getByText(/Até 31\/12\/2099, renova sozinho por 12 meses/)).toBeVisible();

    // O reajuste pelo índice espera a confirmação (como a rotina deixa uma semana antes do mês do reajuste).
    const banco = new pg.Client({ connectionString: BANCO_DONO });
    await banco.connect();
    await banco.query(
      `update contratos_financeiros set reajuste = 'indice', indice_do_reajuste = 'IPCA', mes_do_reajuste = 1,
              reajuste_pendente = true where contato_id = $1`,
      [contatoId],
    );
    await banco.end();
    await page.reload();
    await lista.getByRole("button", { name: /Suporte mensal/ }).click();
    const reajuste = page.getByRole("region", { name: "Reajuste para confirmar" });
    await expect(reajuste.getByText(/Informe o percentual do IPCA/)).toBeVisible();
    await reajuste.getByLabel("Percentual (%)").fill("10");
    await expect(reajuste.getByText(/R\$\s?300,00 passa a R\$\s?330,00/)).toBeVisible();
    await reajuste.getByRole("button", { name: "Aplicar reajuste" }).click();
    await expect(page.getByText("Reajuste aplicado.")).toBeVisible();
    await expect(lista.getByText(/R\$\s?330,00/).first()).toBeVisible();

    await page.goto(`/contatos/${contatoId}`);
    await expect(page.getByRole("link", { name: /^Suporte mensal/ })).toBeVisible();
    await page.getByRole("link", { name: /^Suporte mensal/ }).click();
    await expect(page.getByRole("heading", { name: "Contratos" })).toBeVisible();
    await page.getByRole("button", { name: "Pausar" }).click();
    await expect(page.getByText("Contrato pausado.")).toBeVisible();
    await page.getByLabel("Situação").selectOption({ label: "Todos" });
    // Primeiro o motivo; depois, manter os períodos já lançados.
    const respostas = [(d: Dialog) => d.accept("O cliente desistiu."), (d: Dialog) => d.dismiss()];
    page.on("dialog", (d) => void respostas.shift()?.(d));
    await page.getByRole("button", { name: "Encerrar" }).click();
    await expect(page.getByText("Contrato encerrado.")).toBeVisible();
    await expect(page.getByText("Encerrado: O cliente desistiu.")).toBeVisible();
  });
});
