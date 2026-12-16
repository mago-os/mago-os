import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA } from "./ajuda.ts";

/**
 * "Falar com o suporte" (M11-13): o Dono escolhe a empresa que atende, a pessoa pede ajuda pelo botão do topo e pelo
 * aviso de erro (com o número de rastreio), o suporte responde pela tela de chamados e a pessoa vê a resposta em
 * "Meus pedidos ao suporte". A empresa do suporte vale para a plataforma inteira: roda só no computador (o tamanho
 * do celular é conferido na mesma página), e no fim a escolha volta ao que era.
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

test.describe("atendimento: falar com o suporte", () => {
  let lia: PessoaDeTeste;
  let antes: string | null = null;

  test.beforeAll(async () => {
    test.skip(test.info().project.name !== "computador", "a empresa do suporte é uma só na plataforma");
    lia = await criarPessoaDeTeste("suporte", { nome: "Lia Loja", perfil: "administrador" });
    await noBanco(async (c) => {
      antes =
        (
          await c.query<{ id: string | null }>(
            "select empresa_do_suporte_id as id from acesso.regras_da_plataforma",
          )
        ).rows[0]?.id ?? null;
      await c.query(
        "insert into papeis_plataforma (pessoa_id, papel) select id, 'dono' from pessoas where email = $1",
        [lia.email],
      );
    });
  });

  test.afterAll(async () => {
    if (!lia) return;
    await noBanco(async (c) => {
      await c.query("update acesso.regras_da_plataforma set empresa_do_suporte_id = $1", [antes]);
      await c.query(
        "delete from papeis_plataforma where pessoa_id = (select id from pessoas where email = $1)",
        [lia.email],
      );
      for (const tabela of ["chamados", "contatos"])
        await c.query(`delete from ${tabela} where empresa_id = $1`, [lia.empresaId]).catch(() => {});
    });
    await lia.limpar();
  });

  test("o Dono liga o suporte, a pessoa pede ajuda, manda o print e acompanha a resposta", async ({
    page,
  }) => {
    // A captura do navegador pede licença à pessoa; aqui ela devolve um quadro desenhado.
    await page.addInitScript(() => {
      navigator.mediaDevices.getDisplayMedia = async () => {
        const tela = document.createElement("canvas");
        tela.width = 320;
        tela.height = 200;
        const ctx = tela.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#c00";
          ctx.fillRect(0, 0, 320, 200);
        }
        const fluxo = tela.captureStream(5);
        setInterval(() => ctx?.fillRect(0, 0, 1, 1), 100);
        return fluxo;
      };
    });
    await entrarComPasskey(page, lia.email);
    await page.goto("/plataforma/regras");
    await page.getByLabel("Empresa que atende").selectOption(lia.empresaId);
    await expect(page.getByText("Pronto: os pedidos de ajuda viram chamados nessa empresa.")).toBeVisible();

    // Pelo aviso de erro: o pedido já leva o número de rastreio.
    const numero = "0123456789abcdef0123456789abcdef";
    await page.route("**/api/tarefas?**", (rota) =>
      rota.fulfill({
        status: 500,
        headers: { "x-rastreio": numero, "content-type": "application/json" },
        body: JSON.stringify({ code: "ERRO_INTERNO", message: "Erro interno." }),
      }),
    );
    await page.goto("/tarefas");
    const aviso = page.getByRole("alert").filter({ hasText: "Algo deu errado do nosso lado." });
    await aviso.getByRole("button", { name: "Falar com o suporte" }).click();
    const janela = page.getByRole("dialog", { name: "Falar com o suporte" });
    await expect(janela.getByLabel("Do que se trata")).toHaveValue("Deu erro numa tela");
    await expect(janela.getByText("o número de rastreio do erro")).toBeVisible();
    await page.setViewportSize({ width: 375, height: 760 });
    expect(await semPassarDaTela(page)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 800 });
    await janela.getByLabel("O que aconteceu").fill("A lista de tarefas não abre.");
    await janela.getByRole("button", { name: "Enviar ao suporte" }).click();
    await expect(janela.getByText(/Pedido #\d+ enviado/)).toBeVisible();
    await janela.getByRole("link", { name: "Acompanhar o pedido" }).click();
    await expect(page.getByRole("heading", { name: /Deu erro numa tela/ })).toBeVisible();
    await expect(page.getByText(`Número de rastreio: ${numero}`)).toBeVisible();
    await expect(page.getByText("Tela: /tarefas")).toBeVisible();
    const pedido = page.url();

    // O suporte (aqui, a própria empresa da Lia) responde pela tela de chamados.
    await page.unroute("**/api/tarefas?**");
    await page.goto("/atendimento/chamados");
    await page
      .getByRole("link", { name: /Deu erro numa tela/ })
      .first()
      .click();
    await expect(
      page.getByText("Quem pediu vê a resposta no Mago OS e recebe um e-mail com o link."),
    ).toBeVisible();
    await page.getByLabel("Resposta para o cliente").fill("Já corrigimos. Tente de novo.");
    await page.getByRole("button", { name: "Enviar resposta" }).click();
    await expect(
      page.getByText("Resposta salva: quem pediu vê no Mago OS e recebe por e-mail."),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Linha do tempo" }).getByText("Já corrigimos. Tente de novo."),
    ).toBeVisible();

    await page.goto(pedido);
    await expect(page.getByText("Já corrigimos. Tente de novo.")).toBeVisible();
    await page.getByLabel("Responder").fill("Funcionou, obrigada.");
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect(page.getByText("Funcionou, obrigada.")).toBeVisible();

    // O menu leva aos pedidos; o botão do topo abre a janela.
    await page.goto("/tarefas");
    await page.getByRole("link", { name: "Meus pedidos ao suporte" }).first().click();
    await expect(page).toHaveURL(/\/suporte$/);
    await expect(page.getByRole("link", { name: /Deu erro numa tela/ })).toBeVisible();
    await page.getByRole("banner").getByRole("button", { name: "Falar com o suporte" }).click();
    await expect(page.getByRole("dialog", { name: "Falar com o suporte" })).toBeVisible();

    // O pedido leva o print: colado, tirado desta tela ou anexado, conferido antes de mandar.
    await page.goto("/tarefas");
    await page.getByRole("banner").getByRole("button", { name: "Falar com o suporte" }).click();
    const janelaDoPrint = page.getByRole("dialog", { name: "Falar com o suporte" });
    await janelaDoPrint.getByLabel("Do que se trata").fill("A tela das tarefas está cortada");
    await janelaDoPrint.getByLabel("O que aconteceu").fill("Veja o print.");
    const imagens = janelaDoPrint.getByRole("list", { name: "Imagens que vão junto" });

    // Colar (Cmd + V) um print copiado.
    await janelaDoPrint.getByLabel("O que aconteceu").evaluate(async (campo) => {
      const tela = document.createElement("canvas");
      tela.width = 4;
      tela.height = 4;
      const blob = await new Promise<Blob | null>((r) => tela.toBlob(r, "image/png"));
      const dados = new DataTransfer();
      if (blob) dados.items.add(new File([blob], "image.png", { type: "image/png" }));
      campo.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: dados, bubbles: true, cancelable: true }),
      );
    });
    await expect(imagens.getByRole("img", { name: /^print-colado-/ })).toBeVisible();

    // Tirar o print desta tela: o formulário some durante a captura.
    await janelaDoPrint.getByRole("button", { name: "Tirar print desta tela" }).click();
    await expect(imagens.getByRole("img", { name: /^print-da-tela-/ })).toBeVisible();

    // Anexar uma imagem e tirar uma que não devia ir; o que não é imagem é recusado.
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      "base64",
    );
    await janelaDoPrint.locator('input[type="file"]').setInputFiles([
      { name: "tela.png", mimeType: "image/png", buffer: png },
      { name: "notas.txt", mimeType: "text/plain", buffer: Buffer.from("oi") },
    ]);
    await expect(janelaDoPrint.getByText("Só dá para mandar imagens PNG, JPG ou WebP.")).toBeVisible();
    await expect(imagens.getByRole("listitem")).toHaveCount(3);
    await imagens.getByRole("button", { name: /^Tirar print-colado-/ }).click();
    await expect(imagens.getByRole("listitem")).toHaveCount(2);

    await janelaDoPrint.getByRole("button", { name: "Enviar ao suporte" }).click();
    await expect(janelaDoPrint.getByText(/Pedido #\d+ enviado/)).toBeVisible();
    await expect(janelaDoPrint.getByRole("alert")).toHaveCount(0);
    await janelaDoPrint.getByRole("link", { name: "Acompanhar o pedido" }).click();
    const historico = page.getByRole("list", { name: "Histórico do pedido" });
    // Todas as imagens do pedido ficam num quadro só, numa faixa que rola na horizontal, do mesmo tamanho e com
    // quem anexou; o histórico só diz quando chegaram.
    const galeria = page.getByRole("list", { name: "Imagens do pedido" });
    await expect(galeria.getByRole("img", { name: "tela.png" })).toBeVisible();
    await expect(galeria.getByRole("img", { name: /^print-da-tela-/ })).toBeVisible();
    await expect(galeria.getByText(/^Você · /).first()).toBeVisible();
    expect(await galeria.evaluate((el) => getComputedStyle(el).overflowX)).toBe("auto");
    const tamanhos = await galeria
      .getByRole("img")
      .evaluateAll((imgs) => imgs.map((i) => `${i.clientWidth}x${i.clientHeight}`));
    expect(new Set(tamanhos).size).toBe(1);
    await expect(historico.getByText(/^Você anexou 2 imagens · /)).toBeVisible();
    await expect(historico.getByRole("img")).toHaveCount(0);

    // A imagem abre grande na própria tela, com as setas e o fechar.
    await galeria.getByRole("button", { name: "Ver tela.png" }).click();
    const visor = page.getByRole("dialog", { name: /^Imagem \d de 2$/ });
    await expect(visor.getByRole("img", { name: "tela.png" })).toBeVisible();
    const lado =
      (await visor.getByRole("button", { name: "Próxima imagem" }).count()) > 0
        ? "Próxima imagem"
        : "Imagem anterior";
    await visor.getByRole("button", { name: lado }).click();
    await expect(visor.getByRole("img", { name: /^print-da-tela-/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(visor).toHaveCount(0);

    // Responder só com uma imagem, sem texto: ela entra no mesmo quadro.
    await page
      .locator('input[type="file"]')
      .setInputFiles([{ name: "outra.png", mimeType: "image/png", buffer: png }]);
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect(galeria.getByRole("img", { name: "outra.png" })).toBeVisible();
    await expect(galeria.getByRole("img")).toHaveCount(3);

    // Quem anexou apaga a própria imagem, depois de confirmar: ela sai do quadro e o histórico registra.
    page.once("dialog", (d) => void d.accept());
    await galeria.getByRole("button", { name: "Apagar outra.png" }).click();
    await expect(galeria.getByRole("img")).toHaveCount(2);
    await expect(historico.getByText(/^Você apagou um arquivo · /)).toBeVisible();

    // A equipe do suporte vê a lista dos arquivos, com quem anexou; a imagem só abre no clique.
    await page.goto("/atendimento/chamados");
    await page
      .getByRole("link", { name: /A tela das tarefas está cortada/ })
      .first()
      .click();
    const anexos = page.getByRole("list", { name: "Arquivos anexados" });
    await expect(page.getByText("Anexos (2)")).toBeVisible();
    await expect(anexos.getByRole("link", { name: "tela.png" })).toHaveAttribute("target", "_blank");
    await expect(anexos.getByRole("link", { name: "outra.png" })).toHaveCount(0);
    await expect(anexos.getByText(/Lia Loja \(cliente\)/).first()).toBeVisible();
    await expect(anexos.getByRole("img", { name: "tela.png" })).toHaveCount(0);
    // A administradora do suporte apaga qualquer anexo (por exemplo, um print com dado de cliente).
    page.once("dialog", (d) => void d.accept());
    await anexos.getByRole("button", { name: "Apagar tela.png" }).click();
    await expect(page.getByText("Anexos (1)")).toBeVisible();
  });
});
