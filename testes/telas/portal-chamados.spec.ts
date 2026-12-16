import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste } from "./ajuda.ts";

/**
 * Os chamados do cliente no portal (M11-08): a cliente entra, abre um chamado pelo início, vê na lista e na página;
 * a equipe responde (pelo banco, como a tela da equipe faz) e escreve uma nota que a cliente não vê; a cliente
 * responde, a equipe marca como resolvido e a cliente confirma. Celular primeiro: nada passa da largura da tela.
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

test.describe("atendimento: chamados no portal do cliente", () => {
  let admin: PessoaDeTeste;
  let pessoaId: string;
  let contatoId: string;
  const endereco = `chamados-${randomUUID().slice(0, 8)}`;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`portal-chamados-${test.info().project.name}`, {
      nome: "Lia Loja",
      perfil: "administrador",
    });
    await noBanco(async (c) => {
      pessoaId = (await c.query<{ id: string }>("select id from pessoas where email = $1", [admin.email]))
        .rows[0]?.id as string;
      await c.query(
        "insert into centrais_de_ajuda (empresa_id, endereco, atualizada_por) values ($1, $2, $3)",
        [admin.empresaId, endereco, pessoaId],
      );
      await c.query(
        "insert into portais_do_cliente (empresa_id, ligado, atualizado_por) values ($1, true, $2)",
        [admin.empresaId, pessoaId],
      );
      contatoId = (
        await c.query<{ id: string }>(
          "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Clara Moura', $2) returning id",
          [admin.empresaId, pessoaId],
        )
      ).rows[0]?.id as string;
      await c.query(
        `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
         values ($1, $2, 'email', $3, true)`,
        [admin.empresaId, contatoId, `clara-${randomUUID().slice(0, 8)}@teste.invalid`],
      );
      await c.query(
        "insert into acessos_ao_portal (empresa_id, contato_id, origem, criado_por) values ($1, $2, 'convite', $3)",
        [admin.empresaId, contatoId, pessoaId],
      );
    });
  });

  test.afterAll(async () => {
    await noBanco(async (c) => {
      await c.query("delete from chamados where empresa_id = $1", [admin.empresaId]);
      await c.query("delete from contatos where empresa_id = $1", [admin.empresaId]);
      await c.query("delete from portais_do_cliente where empresa_id = $1", [admin.empresaId]);
    });
    await admin.limpar();
  });

  test("abrir, acompanhar, responder e confirmar que resolveu", async ({ page }) => {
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
    await expect(page.getByText("Nenhum chamado em andamento.")).toBeVisible();

    // Abrir pelo início.
    await page.getByRole("link", { name: "Abrir chamado" }).click();
    await expect(page.getByRole("heading", { name: "Abrir chamado" })).toBeVisible();
    await page.getByLabel("Do que se trata").fill("Meu pedido não chegou");
    await page.getByLabel("Conte o que aconteceu").fill("Comprei na semana passada e ainda não chegou.");
    expect(await semPassarDaTela(page)).toBe(true);
    await page.getByRole("button", { name: "Abrir chamado" }).click();
    await expect(page.getByRole("heading", { name: /Meu pedido não chegou/ })).toBeVisible();
    await expect(page.getByText("Recebido", { exact: true })).toBeVisible();
    await expect(page.getByText("Comprei na semana passada e ainda não chegou.")).toBeVisible();
    const chamadoId = page.url().split("/").at(-1) as string;

    // A equipe responde e escreve uma nota (o que a tela da equipe grava).
    await noBanco(async (c) => {
      await c.query(
        `insert into acontecimentos_de_chamado (empresa_id, chamado_id, tipo, pessoa_id, texto, detalhes)
         values ($1, $2, 'nota', $3, 'Nota interna: cliente difícil', '{}'),
                ($1, $2, 'resposta', $3, 'Oi Clara, já estamos vendo com a transportadora.', '{"canal":"portal"}')`,
        [admin.empresaId, chamadoId, pessoaId],
      );
      await c.query("update chamados set situacao = 'esperando_cliente' where id = $1", [chamadoId]);
    });
    await page.reload();
    await expect(page.getByText("Oi Clara, já estamos vendo com a transportadora.")).toBeVisible();
    await expect(page.getByText("Nota interna")).toHaveCount(0);
    await expect(page.getByText("Esperando você", { exact: true })).toBeVisible();
    // Com o aparelho no escuro (o tema automático), o texto da resposta continua legível no balão.
    await page.emulateMedia({ colorScheme: "dark" });
    const contraste = await page
      .getByText("Oi Clara, já estamos vendo com a transportadora.")
      .evaluate((p) => {
        // As cores vêm em oklch/oklab e com transparência: o canvas converte e soma as camadas até o balão.
        const tela = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
        const pintar = (cores: string[]) => {
          tela.clearRect(0, 0, 1, 1);
          for (const cor of cores) {
            tela.fillStyle = cor;
            tela.fillRect(0, 0, 1, 1);
          }
          return [...tela.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const luz = (rgb: number[]) => {
          const [r = 0, g = 0, b = 0] = rgb.map((v) => {
            const x = v / 255;
            return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const camadas: string[] = [];
        for (let e: Element | null = p.closest("li"); e; e = e.parentElement)
          camadas.unshift(getComputedStyle(e).backgroundColor);
        const fundo = pintar(camadas);
        const a = luz(pintar([...camadas, getComputedStyle(p).color]));
        const b = luz(fundo);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
    expect(contraste).toBeGreaterThan(4.5);
    await page.emulateMedia({ colorScheme: "light" });

    // No início e na lista, o chamado pede a resposta dela.
    await page.goto(`/portal/${endereco}`);
    await expect(page.getByRole("list", { name: "Chamados esperando você" })).toContainText(
      "Meu pedido não chegou",
    );
    await page.getByRole("link", { name: "Ver todos" }).click();
    await expect(page.getByRole("heading", { name: "Meus chamados" })).toBeVisible();
    await page.getByRole("link", { name: /Meu pedido não chegou/ }).click();

    await page.getByLabel("Responder").fill("Obrigada, aguardo.");
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect(page.getByRole("list", { name: "Histórico do chamado" })).toContainText(
      "Obrigada, aguardo.",
    );
    expect(await semPassarDaTela(page)).toBe(true);

    // A equipe marca como resolvido; a cliente confirma.
    await noBanco((c) =>
      c.query("update chamados set situacao = 'resolvido', resolvido_em = now() where id = $1", [chamadoId]),
    );
    await page.reload();
    await expect(page.getByText("A equipe marcou como resolvido")).toBeVisible();
    await page.getByRole("button", { name: "Sim, resolveu" }).click();
    await expect(page.getByText("Obrigado! O chamado foi encerrado.")).toBeVisible();
    await expect(page.getByText("Encerrado", { exact: true }).first()).toBeVisible();
    await expect(page.getByLabel("Escrever de novo")).toBeVisible();
  });

  test("sem sessão, o link do chamado pede a entrada", async ({ page }) => {
    await page.goto(`/portal/${endereco}/chamados/${randomUUID()}`);
    await expect(page.getByRole("heading", { name: "Entrar no portal" })).toBeVisible();
  });
});
