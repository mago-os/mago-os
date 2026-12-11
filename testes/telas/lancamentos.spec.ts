import { expect, type Page, test } from "@playwright/test";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * Financeiro > A pagar (M10-02): o administrador lança uma despesa em duas parcelas, paga a primeira, anexa o
 * comprovante, estorna o pagamento e vê a parcela voltar para em aberto. A receber (M10-05): gera a cobrança no
 * Asaas e a cancela (as respostas do Asaas, pela API, são simuladas no navegador; a API de verdade com o Asaas falso é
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
    await page.getByRole("button", { name: "Lançar", exact: true }).click();
    await expect(page.getByText("Lançado em 2 parcelas.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Aluguel do escritório \(1\/2\)/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Aluguel do escritório \(2\/2\)/ })).toBeVisible();
    await expect(page.getByText("Falta pagar:")).toBeVisible();

    await page.getByRole("button", { name: /Aluguel do escritório \(1\/2\)/ }).click();
    await expect(page.getByRole("heading", { name: "Parcelas" })).toBeVisible();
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

  test("gera a cobrança no Asaas de uma conta a receber e cancela", async ({ page }) => {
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
      if (rota.request().method() === "GET") return rota.fulfill({ json: { cobrancas } });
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
        criadaEm: "2026-12-11T10:00:00.000Z",
      };
      cobrancas = [cobranca];
      return rota.fulfill({ status: 201, json: { cobranca } });
    });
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

    page.once("dialog", (d) => void d.accept());
    await secao.getByRole("button", { name: "Cancelar cobrança" }).click();
    await expect(page.getByText("Cobrança cancelada.")).toBeVisible();
    await expect(secao.getByText(/Cancelada · Pix · vencia em 10\/01\/2099/)).toBeVisible();
    await expect(secao.getByRole("button", { name: "Gerar cobrança" })).toBeVisible();
  });
});
