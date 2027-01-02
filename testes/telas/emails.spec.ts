import { expect, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, entrar, type PessoaDeTeste } from "./ajuda.ts";

/**
 * A visão "E-mails" em Conversas (M13-06, decisão 0157 item 10): aparece quando há uma caixa de e-mail; mostra a caixa
 * com quantas trocas esperam resposta; a troca com o assunto, os cabeçalhos e o e-mail formatado num quadro isolado, com
 * as imagens de fora escondidas até a pessoa pedir; responder a todos já traz os destinatários, guarda o rascunho
 * sozinho e envia; escrever um e-mail novo abre uma troca nova.
 */
test.describe("visão E-mails", () => {
  let pessoa: PessoaDeTeste;
  let canalId: string;

  test.beforeAll(async () => {
    const projeto = test.info().project.name;
    pessoa = await criarPessoaDeTeste(`emails-${projeto}`, {
      nome: "Gil Emails",
      perfil: "gestor_area",
      area: "comercial",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const quem = (
      await c.query<{ pessoa_id: string }>("select pessoa_id from vinculos where empresa_id = $1 limit 1", [
        pessoa.empresaId,
      ])
    ).rows[0]?.pessoa_id;
    const endereco = `suporte@loja-${projeto}.invalid`;
    const conexao = await c.query<{ id: string }>(
      `insert into conexoes (empresa_id, provedor, tipo, responsavel_id, conectada_por, forma, conta, segredo_cifrado)
       values ($1, 'email_outro', 'empresa', $2, $2, 'senha', $3, decode(repeat('00', 32), 'hex')) returning id`,
      [pessoa.empresaId, quem, endereco],
    );
    canalId = (
      await c.query<{ id: string }>(
        `insert into canais_de_contato (empresa_id, nome, provedor, situacao, criado_por, identificador, conexao_id,
                                        principal_da_caixa, assinatura_do_email)
         values ($1, 'Suporte', 'email', 'conectado', $2, $3, $4, true, 'Equipe da Loja') returning id`,
        [pessoa.empresaId, quem, endereco, conexao.rows[0]?.id],
      )
    ).rows[0]?.id as string;
    const contato = await c.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Carla Cliente', $2) returning id",
      [pessoa.empresaId, quem],
    );
    const conversa = await c.query<{ id: string }>(
      `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, situacao, ultimo_a_responder,
                                           ultima_mensagem_em, por_email, assunto)
       values ($1, $2, $3, 'carla@cliente.invalid', 'esperando_equipe', 'contato', now(), true, 'Orçamento do site')
       returning id`,
      [pessoa.empresaId, canalId, contato.rows[0]?.id],
    );
    await c.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, email, html)
       values ($1, $2, $3, 'chegou', 'contato', 'texto', 'Quanto custa um site com loja?', $4,
               '<p>Quanto custa um site <b>com loja</b>?</p><img src="https://rastreio.invalid/pixel.png"><script>alert(1)</script>')`,
      [
        pessoa.empresaId,
        conversa.rows[0]?.id,
        canalId,
        JSON.stringify({
          de: { endereco: "carla@cliente.invalid", nome: "Carla Cliente" },
          para: [{ endereco, nome: null }],
          cc: [{ endereco: "davi@cliente.invalid", nome: "Davi" }],
          assunto: "Orçamento do site",
        }),
      ],
    );
    await c.end();
  });

  test.afterAll(async () => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from rascunhos_de_email where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from contatos where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from canais_de_contato where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from conexoes where empresa_id = $1", [pessoa.empresaId]);
    await c.end();
    await pessoa.limpar();
  });

  test("abre a troca, mostra o e-mail isolado, responde a todos com rascunho e escreve um novo", async ({
    page,
  }) => {
    await entrar(page, pessoa.email);
    await page.goto("/conversas");
    await page.getByRole("tab", { name: "E-mails" }).click();
    await expect(page).toHaveURL(/\/conversas\/emails$/);

    const caixas = page.getByRole("navigation", { name: "Caixas de e-mail" });
    await caixas.getByRole("button", { name: /Suporte/ }).click();
    const lista = page.getByRole("region", { name: "Lista de e-mails" });
    await lista.getByRole("button", { name: /Orçamento do site/ }).click();

    const aberto = page.getByRole("region", { name: "E-mail aberto" });
    await expect(aberto.getByRole("heading", { name: "Orçamento do site" })).toBeVisible();
    await expect(aberto.getByText("Cópia: Davi <davi@cliente.invalid>")).toBeVisible();
    // O e-mail formatado: isolado, sem o script, e as imagens de fora só depois de pedir.
    const quadro = aberto.locator('iframe[title="E-mail formatado"]');
    await expect(quadro).toHaveAttribute("sandbox", "allow-popups allow-popups-to-escape-sandbox");
    await expect(page.frameLocator('iframe[title="E-mail formatado"]').getByText("com loja")).toBeVisible();
    expect(await quadro.getAttribute("srcdoc")).not.toContain("<script");
    await aberto.getByRole("button", { name: "Mostrar imagens" }).click();
    await expect(aberto.getByRole("button", { name: "Mostrar imagens" })).toHaveCount(0);

    // Responder a todos: quem escreveu em "Para", o outro em cópia, e a empresa fora.
    await aberto.getByRole("button", { name: "Responder a todos" }).click();
    const escrita = page.getByRole("region", { name: "Responder a todos" });
    await expect(escrita.getByLabel("Para")).toHaveValue("Carla Cliente <carla@cliente.invalid>");
    await expect(escrita.getByLabel("Cópia")).toHaveValue("Davi <davi@cliente.invalid>");
    await escrita.getByLabel("Texto do e-mail").fill("Olá, Carla. Segue o valor.");
    await expect(escrita.getByText(/Rascunho guardado às/)).toBeVisible({ timeout: 8000 });
    await escrita.getByRole("button", { name: "Enviar" }).click();
    await expect(aberto.getByText("Olá, Carla. Segue o valor.")).toBeVisible();

    // Escrever um e-mail novo abre uma troca nova, com o assunto escrito.
    await page.getByRole("tab", { name: "E-mails" }).click();
    // No celular, uma coluna de cada vez: volta da troca para a lista e da lista para as caixas.
    if (!(await caixas.isVisible())) {
      await page.getByRole("button", { name: "Voltar para a lista" }).click();
      await page.getByRole("button", { name: "Voltar para as caixas" }).click();
    }
    await caixas.getByRole("button", { name: "Escrever e-mail" }).click();
    const novo = page.getByRole("region", { name: "E-mail novo" });
    await novo.getByLabel("Para").fill("nora@nova.invalid");
    await novo.getByLabel("Assunto").fill("Proposta comercial");
    await novo.getByLabel("Texto do e-mail").fill("Segue a proposta.");
    await novo.getByRole("button", { name: "Enviar" }).click();
    await expect(aberto.getByRole("heading", { name: "Proposta comercial" })).toBeVisible();
    await expect(aberto.getByText("Para: nora@nova.invalid")).toBeVisible();
  });
});
