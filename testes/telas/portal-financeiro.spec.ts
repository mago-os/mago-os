import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * Faturas, propostas e contratos no portal do cliente (M11-10): a equipe liga as três abas na configuração do portal;
 * a cliente vê as faturas em aberto no início, paga pelo link, pede a segunda via da vencida (vira um chamado), abre o
 * recibo da paga, vê a proposta com o link do aceite e o contrato com os itens. Celular primeiro: nada passa da largura.
 */
const semPassarDaTela = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function noBanco<T>(trabalho: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: BANCO_DONO });
  await c.connect();
  try {
    return await trabalho(c);
  } finally {
    await c.end();
  }
}

async function entrarComPasskey(page: Page, email: string) {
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
  await expect(page.getByRole("heading", { name: /, Lia!$/ })).toBeVisible();
}

test.describe("atendimento: financeiro no portal do cliente", () => {
  let admin: PessoaDeTeste;
  let pessoaId: string;
  let contatoId: string;
  const I: Record<string, string> = {};
  const endereco = `financeiro-${randomUUID().slice(0, 8)}`;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`portal-financeiro-${test.info().project.name}`, {
      nome: "Lia Loja",
      perfil: "administrador",
    });
    await noBanco(async (c) => {
      const E = admin.empresaId;
      pessoaId = (await c.query<{ id: string }>("select id from pessoas where email = $1", [admin.email]))
        .rows[0]?.id as string;
      await c.query(
        "insert into centrais_de_ajuda (empresa_id, endereco, atualizada_por) values ($1, $2, $3)",
        [E, endereco, pessoaId],
      );
      await c.query(
        "insert into portais_do_cliente (empresa_id, ligado, atualizado_por) values ($1, true, $2)",
        [E, pessoaId],
      );
      contatoId = (
        await c.query<{ id: string }>(
          "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Clara Moura', $2) returning id",
          [E, pessoaId],
        )
      ).rows[0]?.id as string;
      await c.query(
        `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
         values ($1, $2, 'email', 'clara@teste.invalid', true)`,
        [E, contatoId],
      );
      await c.query(
        "insert into acessos_ao_portal (empresa_id, contato_id, origem, criado_por) values ($1, $2, 'convite', $3)",
        [E, contatoId, pessoaId],
      );
      const contaFin = (
        await c.query<{ id: string }>(
          "insert into contas_financeiras (empresa_id, nome, tipo) values ($1, 'Asaas', 'carteira_de_pagamento') returning id",
          [E],
        )
      ).rows[0]?.id;
      const pagamentos = (
        await c.query<{ id: string }>(
          `insert into contas_de_pagamentos (empresa_id, gateway, ambiente, chave_cifrada, final_da_chave,
                                             resumo_do_token, conta_financeira_id, ligada_por)
           values ($1, 'asaas', 'testes', '\\x00', 'abcd', encode(sha256(convert_to($4::text, 'UTF8')), 'hex'),
                   $2, $3) returning id`,
          [E, contaFin, pessoaId, `pagamentos-${E}`],
        )
      ).rows[0]?.id;
      for (const [k, descricao, vencimento, situacao, cobranca] of [
        ["aberta", "Site: parcela 2", "2030-06-10", "em_aberto", "gerada"],
        ["vencida", "Site: parcela 1", "2020-05-10", "em_aberto", "gerada"],
        ["paga", "Entrada do site", "2020-04-10", "pago", "paga"],
      ] as const) {
        I[k] = (
          await c.query<{ id: string }>(
            `insert into lancamentos_financeiros (empresa_id, tipo, descricao, valor_centavos, vencimento, competencia,
                                                  contato_id, situacao, pago_em)
             values ($1, 'receita', $2, 150000, $3, date_trunc('month', $3::date), $4, $5,
                     case when $5 = 'pago' then $3::date end) returning id`,
            [E, descricao, vencimento, contatoId, situacao],
          )
        ).rows[0]?.id as string;
        await c.query(
          `insert into cobrancas (empresa_id, conta_de_pagamentos_id, lancamento_id, contato_id, cobranca_no_gateway,
                                  forma, valor_centavos, vencimento, situacao, link, boleto, paga_em)
           values ($1, $2, $3, $4, $5, 'o_cliente_escolhe', 150000, $6, $7::text, $8, $9,
                   case when $7::text = 'paga' then $6::date end)`,
          [
            E,
            pagamentos,
            I[k],
            contatoId,
            `pay_${k}_${randomUUID().slice(0, 8)}`,
            vencimento,
            cobranca,
            `https://sandbox.asaas.com/i/${k}`,
            `https://sandbox.asaas.com/b/${k}`,
          ],
        );
      }
      const funil = (
        await c.query<{ id: string }>(
          "insert into funis (empresa_id, nome, padrao) values ($1, 'Vendas do portal', false) returning id",
          [E],
        )
      ).rows[0]?.id;
      const etapa = (
        await c.query<{ id: string }>(
          "insert into etapas_de_funil (empresa_id, funil_id, nome, tipo, ordem) values ($1, $2, 'Proposta', 'aberta', 1) returning id",
          [E, funil],
        )
      ).rows[0]?.id;
      const negocio = (
        await c.query<{ id: string }>(
          `insert into negocios (empresa_id, titulo, contato_id, funil_id, etapa_id, origem)
           values ($1, 'Site da Clara', $2, $3, $4, 'manual') returning id`,
          [E, contatoId, funil, etapa],
        )
      ).rows[0]?.id;
      await c.query(
        `insert into propostas (empresa_id, negocio_id, numero, titulo, situacao, valor_centavos, valida_ate, token_hash,
                                enviada_em, pdf_caminho, pdf_sha256)
         values ($1, $2, 901, 'Site institucional', 'enviada', 900000, '2031-01-31',
                 encode(sha256(convert_to($3::text, 'UTF8')), 'hex'), now(), 'propostas/teste.pdf', repeat('c', 64))`,
        [E, negocio, `proposta-${negocio}`],
      );
      const contrato = (
        await c.query<{ id: string }>(
          `insert into contratos_financeiros (empresa_id, titulo, contato_id, valor_centavos, periodicidade,
                                              dia_do_vencimento, inicio, responsavel_id, proximo_vencimento)
           values ($1, 'Manutenção do site', $2, 49900, 'mensal', 10, '2030-01-10', $3, '2030-07-10') returning id`,
          [E, contatoId, pessoaId],
        )
      ).rows[0]?.id;
      await c.query(
        `insert into itens_dos_contratos_financeiros (empresa_id, contrato_id, posicao, nome, quantidade, preco_centavos)
         values ($1, $2, 1, 'Hospedagem', 1, 49900)`,
        [E, contrato],
      );
    });
  });

  test.afterAll(async () => {
    await noBanco(async (c) => {
      const E = admin.empresaId;
      for (const tabela of [
        "itens_dos_contratos_financeiros",
        "contratos_financeiros",
        "propostas",
        "negocios",
        "etapas_de_funil",
        "funis",
        "cobrancas",
        "lancamentos_financeiros",
        "contas_de_pagamentos",
        "contas_financeiras",
        "chamados",
        "contatos",
        "portais_do_cliente",
      ])
        await c.query(`delete from ${tabela} where empresa_id = $1`, [E]).catch(() => {});
    });
    await admin.limpar();
  });

  test("a equipe liga as abas do financeiro no portal", async ({ page }) => {
    await entrarComPasskey(page, admin.email);
    await page.goto("/atendimento/configuracoes");
    await expect(page.getByRole("heading", { name: "Configurar o atendimento" })).toBeVisible();
    for (const nome of ["Mostrar as faturas", "Mostrar as propostas", "Mostrar os contratos"]) {
      const caixa = page.getByRole("checkbox", { name: new RegExp(`^${nome}`) });
      await expect(caixa).not.toBeChecked();
      await caixa.click();
      await expect(caixa).toBeChecked();
    }
    await expect(page.getByText("Portal salvo.")).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);
  });

  test("a cliente vê as faturas, pede a segunda via, abre o recibo, a proposta e o contrato", async ({
    page,
  }) => {
    // O que a tela do outro teste faz, para este não depender da ordem.
    await noBanco((c) =>
      c.query(
        `update portais_do_cliente set mostra_faturas = true, mostra_propostas = true, mostra_contratos = true
          where empresa_id = $1`,
        [admin.empresaId],
      ),
    );
    await ipProprio(page);
    const token = randomBytes(32).toString("base64url");
    await noBanco((c) =>
      c.query(
        `insert into codigos_do_portal (empresa_id, acesso_id, finalidade, meio, destino, segredo_hash, vale_ate)
         select empresa_id, id, 'entrar', 'email', 'clara@teste.invalid', $2, now() + interval '15 minutes'
           from acessos_ao_portal where contato_id = $1`,
        [contatoId, createHash("sha256").update(token).digest("hex")],
      ),
    );
    await page.goto(`/portal/${endereco}/entrar#${token}`);
    await expect(page.getByRole("heading", { name: "Olá, Clara!" })).toBeVisible();
    const emAberto = page.getByRole("list", { name: "Faturas em aberto" });
    await expect(emAberto.getByRole("listitem")).toHaveCount(2);
    await expect(emAberto.getByRole("listitem").first()).toContainText("Site: parcela 1");
    await expect(emAberto.getByRole("listitem").first()).toContainText("Vencida");
    await expect(page.getByText("1 proposta esperando a sua resposta")).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);

    await page.getByRole("link", { name: "Ver faturas" }).click();
    await expect(page.getByRole("heading", { name: "Faturas" })).toBeVisible();
    const faturas = page.getByRole("list", { name: "Faturas" });
    await expect(faturas.getByRole("listitem")).toHaveCount(3);
    const aberta = faturas.getByRole("listitem").filter({ hasText: "Site: parcela 2" });
    await expect(aberta.getByRole("link", { name: "Pagar" })).toHaveAttribute(
      "href",
      "https://sandbox.asaas.com/i/aberta",
    );
    await expect(aberta.getByRole("link", { name: "Boleto" })).toBeVisible();
    const paga = faturas.getByRole("listitem").filter({ hasText: "Entrada do site" });
    await expect(paga).toContainText("Paga");
    await expect(paga.getByRole("link", { name: "Pagar" })).toHaveCount(0);
    expect(await semPassarDaTela(page)).toBe(true);

    // A segunda via vira um chamado e leva até ele.
    await faturas
      .getByRole("listitem")
      .filter({ hasText: "Site: parcela 1" })
      .getByRole("button", { name: "Pedir segunda via" })
      .click();
    await expect(page.getByRole("heading", { name: /Segunda via: Site: parcela 1/ })).toBeVisible();

    // O recibo da paga.
    await page.goto(`/portal/${endereco}/faturas`);
    await page
      .getByRole("list", { name: "Faturas" })
      .getByRole("listitem")
      .filter({ hasText: "Entrada do site" })
      .getByRole("link", { name: "Recibo" })
      .click();
    const recibo = page.getByRole("article", { name: "Recibo" });
    await expect(recibo).toContainText("recebeu de Clara Moura");
    await expect(recibo).toContainText("Este recibo não substitui a nota fiscal.");
    await expect(page.getByRole("button", { name: "Imprimir ou salvar em PDF" })).toBeVisible();
    expect(await semPassarDaTela(page)).toBe(true);

    await page.goto(`/portal/${endereco}/propostas`);
    const proposta = page.getByRole("list", { name: "Propostas" }).getByRole("listitem");
    await expect(proposta).toContainText("Nº 901 · Site institucional");
    await expect(proposta).toContainText("Esperando sua resposta");
    await expect(proposta.getByRole("link", { name: "Abrir e responder" })).toHaveAttribute(
      "href",
      /\/p\/[A-Za-z0-9_-]{43}$/,
    );
    expect(await semPassarDaTela(page)).toBe(true);

    await page.goto(`/portal/${endereco}/contratos`);
    const contrato = page.getByRole("list", { name: "Contratos" }).getByRole("listitem").first();
    await expect(contrato).toContainText("Manutenção do site");
    await expect(contrato).toContainText("Mensal");
    await expect(contrato).toContainText("Próximo vencimento:");
    await expect(page.getByRole("list", { name: "Itens de Manutenção do site" })).toContainText("Hospedagem");
    expect(await semPassarDaTela(page)).toBe(true);
  });
});
