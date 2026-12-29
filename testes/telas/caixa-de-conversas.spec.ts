import { expect, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, entrar, type PessoaDeTeste } from "./ajuda.ts";

/**
 * Caixa única (M8-04): a conversa esperando a equipe aparece com o número no menu; a pessoa abre, assume, deixa uma
 * nota interna (amarela, "Só a equipe vê"), usa uma resposta pronta com "/", responde (fica "Enviando..." sem o
 * WhatsApp ligado no teste de tela) e resolve. A conversa que o agente passou para a equipe (M8-06) mostra no alto o
 * motivo e o resumo. A sugestão do agente recém-chegada espera um instante antes de aceitar o clique, e a que tem um trecho
 * entre colchetes pergunta antes de enviar.
 *
 * O jeito da tela (decisão 0066): a página não rola, só as mensagens; o cabeçalho com Assumir e Resolver fica à vista
 * em conversa longa; cada lado tem o seu tom (contato, equipe, agente) e a mensagem que chega enquanto a pessoa lê mais
 * acima não a tira do lugar e mostra o aviso "Nova mensagem". O primeiro nome e a cor de quem escreveu vêm com a
 * conversa: o gestor, que só vê a própria área na lista de pessoas, vê o nome e a cor do administrador.
 */
test.describe("caixa de conversas", () => {
  let pessoa: PessoaDeTeste;
  let conversaId: string;
  let outraId: string;
  let comAdminId: string;
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    pessoa = await criarPessoaDeTeste(`caixa-${test.info().project.name}`, {
      nome: "Gil Caixa",
      // O gestor vê todas as conversas e cuida das respostas prontas (o administrador precisaria do 2FA no teste).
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
    const canal = await c.query<{ id: string }>(
      `insert into canais_de_contato (empresa_id, nome, provedor, situacao, criado_por)
       values ($1, 'WhatsApp da loja', 'evolution', 'conectado', $2) returning id`,
      [pessoa.empresaId, quem],
    );
    const contato = await c.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Carla Cliente', $2) returning id",
      [pessoa.empresaId, quem],
    );
    const conversa = await c.query<{ id: string }>(
      `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, situacao, ultimo_a_responder, ultima_mensagem_em,
                                           passada_em, motivo_da_passagem, resumo_da_passagem)
       values ($1, $2, $3, '+5511955554444', 'esperando_equipe', 'contato', now(), now(), 'pediu_pessoa',
               'A Carla quer saber se tem a peça 42.') returning id`,
      [pessoa.empresaId, canal.rows[0]?.id, contato.rows[0]?.id],
    );
    conversaId = conversa.rows[0]?.id as string;
    await c.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto)
       values ($1, $2, $3, 'chegou', 'contato', 'texto', 'Vocês têm a peça 42?')`,
      [pessoa.empresaId, conversaId, canal.rows[0]?.id],
    );
    // Um áudio do cliente já transcrito (M8-08).
    await c.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, transcricao,
                                           transcricao_situacao, transcrita_em)
       values ($1, $2, $3, 'chegou', 'contato', 'audio', 'É para a moto de 2019.', 'pronta', now())`,
      [pessoa.empresaId, conversaId, canal.rows[0]?.id],
    );
    // Outra conversa, para a sugestão que chega em tempo real com a conversa aberta.
    const outro = await c.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Davi Cliente', $2) returning id",
      [pessoa.empresaId, quem],
    );
    outraId = (
      await c.query<{ id: string }>(
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, situacao, ultimo_a_responder,
                                             ultima_mensagem_em)
         values ($1, $2, $3, '+5511955553333', 'esperando_equipe', 'contato', now() - interval '1 minute') returning id`,
        [pessoa.empresaId, canal.rows[0]?.id, outro.rows[0]?.id],
      )
    ).rows[0]?.id as string;
    for (let i = 1; i <= 40; i++) {
      await c.query(
        `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto)
         values ($1, $2, $3, 'chegou', 'contato', 'texto', $4)`,
        [pessoa.empresaId, outraId, canal.rows[0]?.id, `Mensagem ${i} do Davi`],
      );
    }
    // Uma sugestão do agente com um trecho para a equipe completar (M8-05, ajuste do teste do marco).
    await c.query(
      `insert into sugestoes_de_resposta (empresa_id, conversa_id, texto)
       values ($1, $2, 'Temos sim! A peça 42 custa [confirmar o preço].')`,
      [pessoa.empresaId, conversaId],
    );
    await c.query(
      "insert into respostas_prontas (empresa_id, nome, texto, criada_por) values ($1, 'horario', 'Atendemos das 9h às 18h.', $2)",
      [pessoa.empresaId, quem],
    );
    // O administrador, sem área (fora da lista de pessoas do gestor), respondeu numa terceira conversa. Ele entrou
    // depois do gestor: é a segunda pessoa da empresa (posição 1, a segunda cor).
    admin = await criarPessoaDeTeste(`caixa-admin-${test.info().project.name}`, {
      nome: "Sandro Nolasco",
      perfil: "administrador",
      empresaId: pessoa.empresaId as string,
    });
    const adminId = (await c.query<{ id: string }>("select id from pessoas where email = $1", [admin.email]))
      .rows[0]?.id;
    const terceiro = await c.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Elisa Cliente', $2) returning id",
      [pessoa.empresaId, quem],
    );
    comAdminId = (
      await c.query<{ id: string }>(
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, situacao, ultimo_a_responder,
                                             ultima_mensagem_em, dono_id)
         values ($1, $2, $3, '+5511955552222', 'esperando_cliente', 'pessoa', now() - interval '2 minutes', $4)
         returning id`,
        [pessoa.empresaId, canal.rows[0]?.id, terceiro.rows[0]?.id, adminId],
      )
    ).rows[0]?.id as string;
    await c.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, autor_pessoa_id, tipo, texto, entrega)
       values ($1, $2, $3, 'saiu', 'pessoa', $4, 'texto', 'Oi Elisa, já separei o seu pedido.', 'enviada')`,
      [pessoa.empresaId, comAdminId, canal.rows[0]?.id, adminId],
    );
    // Uma conversa resolvida em que o cliente escreveu de novo na folga de 1 hora (regra 13).
    const quarto = await c.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Fabio Cliente', $2) returning id",
      [pessoa.empresaId, quem],
    );
    await c.query(
      `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, situacao, ultimo_a_responder,
                                           ultima_mensagem_em, resolvida_em)
       values ($1, $2, $3, '+5511955551111', 'resolvida', 'contato', now(), now() - interval '10 minutes')`,
      [pessoa.empresaId, canal.rows[0]?.id, quarto.rows[0]?.id],
    );
    await c.end();
  });

  test.afterAll(async () => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("delete from contatos where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from canais_de_contato where empresa_id = $1", [pessoa.empresaId]);
    await c.query("delete from respostas_prontas where empresa_id = $1", [pessoa.empresaId]);
    await c.end();
    await admin?.limpar();
    await pessoa.limpar();
  });

  test("abre, assume, anota, responde com a resposta pronta e resolve", async ({ page }) => {
    await entrar(page, pessoa.email);
    await page.goto("/conversas");
    await expect(page.getByRole("heading", { name: "Conversas", exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Carla Cliente/ }).click();
    await expect(page).toHaveURL(new RegExp(`/conversas/${conversaId}$`));
    const aberta = page.getByRole("region", { name: "Conversa aberta" });
    await expect(aberta.getByText("Vocês têm a peça 42?")).toBeVisible();
    await expect(aberta.getByText("Transcrição automática")).toBeVisible();
    await expect(aberta.getByText("É para a moto de 2019.")).toBeVisible();
    // A passagem para uma pessoa (M8-06): o motivo e o resumo do agente no alto.
    await expect(aberta.getByText(/O agente passou para a equipe: o cliente pediu uma pessoa/)).toBeVisible();
    await expect(aberta.getByText("A Carla quer saber se tem a peça 42.")).toBeVisible();

    // A sugestão com trecho entre colchetes: a tela pergunta antes de enviar; cancelar não envia.
    const sugestao = aberta.getByRole("region", { name: "Sugestão do agente" });
    await expect(sugestao.getByLabel("Texto da sugestão")).toHaveValue(/\[confirmar o preço\]/);
    // Recém-chegada, a sugestão ainda não aceita o clique (ela empurra a tela); logo depois, aceita.
    await expect(sugestao.getByRole("button", { name: "Enviar", exact: true })).toBeDisabled();
    await expect(sugestao.getByRole("button", { name: "Enviar", exact: true })).toBeEnabled();
    let pergunta = "";
    page.once("dialog", (d) => {
      pergunta = d.message();
      void d.dismiss();
    });
    await sugestao.getByRole("button", { name: "Enviar", exact: true }).click();
    await expect
      .poll(() => pergunta)
      .toBe("Esta resposta ainda tem um trecho para completar. Enviar mesmo assim?");
    await expect(sugestao).toBeVisible();
    // Completado o trecho, envia sem perguntar.
    await sugestao.getByLabel("Texto da sugestão").fill("Temos sim! A peça 42 custa R$ 80.");
    page.once("dialog", () => {
      throw new Error("Não devia perguntar sem colchetes.");
    });
    await sugestao.getByRole("button", { name: "Enviar editada" }).click();
    await expect(sugestao).toBeHidden();
    await expect(aberta.getByText("Temos sim! A peça 42 custa R$ 80.", { exact: true })).toBeVisible();
    page.removeAllListeners("dialog");

    await aberta.getByRole("button", { name: "Assumir" }).click();
    await expect(aberta.getByText("Conversa com você.")).toBeVisible();

    await aberta.getByRole("tab", { name: /Nota interna/ }).click();
    await aberta.getByLabel("Nota interna (só a equipe vê)").fill("Cliente pediu a peça na semana passada");
    await aberta.getByRole("button", { name: "Salvar nota" }).click();
    await expect(aberta.getByText("Cliente pediu a peça na semana passada")).toBeVisible();
    await expect(aberta.getByText(/Só a equipe vê/).first()).toBeVisible();

    await aberta.getByRole("tab", { name: "Responder" }).click();
    await aberta.getByLabel("Mensagem para o contato").fill("/hor");
    await aberta.getByRole("button", { name: /\/horario/ }).click();
    await expect(aberta.getByLabel("Mensagem para o contato")).toHaveValue("Atendemos das 9h às 18h.");
    await aberta.getByRole("button", { name: "Enviar" }).click();
    await expect(aberta.getByText("Atendemos das 9h às 18h.", { exact: true })).toBeVisible();
    // Quem falou: a resposta da equipe fica do lado da equipe, e a pergunta do cliente do lado do contato.
    await expect(
      aberta.locator('[data-lado="equipe"]').filter({ hasText: "Atendemos das 9h às 18h." }),
    ).toBeVisible();
    await expect(
      aberta.locator('[data-lado="contato"]').filter({ hasText: "Vocês têm a peça 42?" }),
    ).toBeVisible();
    await expect(aberta.getByText(/Enviando|Não enviada/).first()).toBeVisible();

    await aberta.getByRole("button", { name: "Resolver" }).click();
    await expect(aberta.getByText(/Conversa resolvida. Reabra para responder./)).toBeVisible();
  });

  test("a conversa resolvida em que o cliente escreveu de novo mostra a marca", async ({ page }) => {
    await entrar(page, pessoa.email);
    await page.goto("/conversas");
    await page.getByRole("tab", { name: "Resolvidas" }).click();
    const item = page.getByRole("button", { name: /Fabio Cliente/ });
    await expect(item.getByText("Mensagem depois de resolver")).toBeVisible();
  });

  test("decisão 0143: cliente em inglês mostra a língua, a tradução da sugestão e o Ver em português", async ({
    page,
  }) => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const canalId = (
      await c.query<{ id: string }>("select id from canais_de_contato where empresa_id = $1 limit 1", [
        pessoa.empresaId,
      ])
    ).rows[0]?.id;
    const quem = (
      await c.query<{ pessoa_id: string }>("select pessoa_id from vinculos where empresa_id = $1 limit 1", [
        pessoa.empresaId,
      ])
    ).rows[0]?.pessoa_id;
    const contato = await c.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'John Cliente', $2) returning id",
      [pessoa.empresaId, quem],
    );
    const conversa = (
      await c.query<{ id: string }>(
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, situacao, ultimo_a_responder,
                                             ultima_mensagem_em, idioma_do_cliente)
         values ($1, $2, $3, '+5511955550000', 'esperando_equipe', 'contato', now() - interval '3 minutes', 'en')
         returning id`,
        [pessoa.empresaId, canalId, contato.rows[0]?.id],
      )
    ).rows[0]?.id as string;
    await c.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto)
       values ($1, $2, $3, 'chegou', 'contato', 'texto', 'Do you ship to Lisbon?')`,
      [pessoa.empresaId, conversa, canalId],
    );
    await c.query(
      `insert into sugestoes_de_resposta (empresa_id, conversa_id, texto, traducao)
       values ($1, $2, 'Yes, we do! Want a quote?', 'Sim, enviamos! Quer um orçamento?')`,
      [pessoa.empresaId, conversa],
    );
    await c.end();
    // A tradução sob demanda usa a IA: aqui a rota responde pronta.
    await page.route(`**/api/conversas-com-contatos/${conversa}/mensagens/*/traducao`, (rota) =>
      rota.fulfill({ json: { mensagemId: "x", traducao: "Vocês enviam para Lisboa?" } }),
    );

    await entrar(page, pessoa.email);
    await page.goto(`/conversas/${conversa}`);
    const aberta = page.getByRole("region", { name: "Conversa aberta" });
    await expect(aberta.getByRole("definition").filter({ hasText: "Inglês" })).toBeVisible();
    const sugestao = aberta.getByRole("region", { name: "Sugestão do agente" });
    await expect(sugestao.getByText("Sim, enviamos! Quer um orçamento?")).toBeVisible();
    await expect(sugestao.getByLabel("Texto da sugestão")).toHaveValue("Yes, we do! Want a quote?");
    await aberta.getByRole("button", { name: "Ver em português" }).click();
    await expect(aberta.getByText("Vocês enviam para Lisboa?")).toBeVisible();
    await expect(aberta.getByRole("button", { name: "Ver em português" })).toHaveCount(0);

    // A resposta do agente com tradução: quando a resposta inteira vai por escrito depois, a tradução sai da primeira e
    // fica só na escrita, também na tela que já estava aberta.
    const d = new pg.Client({ connectionString: BANCO_DONO });
    await d.connect();
    const primeira = (
      await d.query<{ id: string }>(
        `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, entrega, traducao)
         values ($1, $2, $3, 'saiu', 'agente', 'texto', 'It costs R$ 97.', 'enviada', 'Custa R$ 97.') returning id`,
        [pessoa.empresaId, conversa, canalId],
      )
    ).rows[0]?.id;
    await d.query("update conversas_com_contatos set ultima_mensagem_em = now() where id = $1", [conversa]);
    await expect(aberta.getByText("Custa R$ 97.")).toHaveCount(1);
    await d.query("update mensagens_com_contatos set traducao = null where id = $1", [primeira]);
    await d.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, entrega, traducao)
       values ($1, $2, $3, 'saiu', 'agente', 'texto', 'It costs R$ 97. Link: https://x.invalid', 'enviada',
               'Custa R$ 97. Link: https://x.invalid')`,
      [pessoa.empresaId, conversa, canalId],
    );
    await d.query("update conversas_com_contatos set ultima_mensagem_em = now() where id = $1", [conversa]);
    await d.end();
    await expect(aberta.getByText("Custa R$ 97. Link: https://x.invalid")).toBeVisible();
    await expect(aberta.getByText("Custa R$ 97.", { exact: true })).toHaveCount(0);
  });

  test("a sugestão que chega em tempo real não empurra o campo de resposta", async ({ page }) => {
    await entrar(page, pessoa.email);
    await page.goto(`/conversas/${outraId}`);
    const aberta = page.getByRole("region", { name: "Conversa aberta" });
    await expect(aberta.getByText("Mensagem 40 do Davi")).toBeVisible();
    const campo = aberta.getByLabel("Mensagem para o contato");
    await campo.scrollIntoViewIfNeeded();
    const antes = await campo.boundingBox();

    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query("insert into sugestoes_de_resposta (empresa_id, conversa_id, texto) values ($1, $2, $3)", [
      pessoa.empresaId,
      outraId,
      "Oi Davi! Já vejo isso para você.\nUm instante, por favor.\nObrigado pela paciência.",
    ]);
    // A mudança na conversa avisa a tela em tempo real, como quando o agente sugere.
    await c.query("update conversas_com_contatos set ultima_mensagem_em = now() where id = $1", [outraId]);
    await c.end();

    await expect(aberta.getByRole("region", { name: "Sugestão do agente" })).toBeVisible();
    const depois = await campo.boundingBox();
    expect(Math.abs((depois?.y ?? 0) - (antes?.y ?? 0))).toBeLessThan(2);
  });

  test("em conversa longa, só as mensagens rolam: Assumir fica à vista e a mensagem nova não tira do lugar", async ({
    page,
  }) => {
    await entrar(page, pessoa.email);
    await page.goto(`/conversas/${outraId}`);
    const aberta = page.getByRole("region", { name: "Conversa aberta" });
    // Abre no fim da conversa.
    await expect(aberta.getByText("Mensagem 40 do Davi")).toBeInViewport();
    // A página não rola, nem para baixo nem para o lado.
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollHeight <= window.innerHeight + 1 &&
          document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const rolagem = page.locator("[data-rolagem-da-conversa]");
    await rolagem.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect(aberta.getByText("Mensagem 1 do Davi", { exact: true })).toBeInViewport();
    await expect(aberta.getByRole("button", { name: "Assumir" })).toBeInViewport();
    await expect(aberta.getByRole("button", { name: "Resolver" })).toBeInViewport();
    await expect(aberta.getByLabel("Mensagem para o contato")).toBeInViewport();

    // Chega uma mensagem com a pessoa lendo lá em cima: a tela fica onde está e avisa.
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto)
       select empresa_id, id, canal_id, 'chegou', 'contato', 'texto', 'Mensagem 41 do Davi'
         from conversas_com_contatos where id = $1`,
      [outraId],
    );
    await c.query("update conversas_com_contatos set ultima_mensagem_em = now() where id = $1", [outraId]);
    await c.end();
    const aviso = aberta.getByRole("button", { name: "Nova mensagem" });
    await expect(aviso).toBeVisible();
    await expect(aberta.getByText("Mensagem 1 do Davi", { exact: true })).toBeInViewport();
    await aviso.click();
    await expect(aberta.getByText("Mensagem 41 do Davi")).toBeInViewport();
    await expect(aviso).toBeHidden();
  });

  test("a ficha do contato abre e fecha ao lado da conversa (no celular, numa tela própria)", async ({
    page,
  }) => {
    await entrar(page, pessoa.email);
    await page.goto(`/conversas/${outraId}`);
    const aberta = page.getByRole("region", { name: "Conversa aberta" });
    await expect(aberta.getByText("Mensagem 40 do Davi")).toBeVisible();
    const ficha = page.getByRole("complementary", { name: "Ficha do contato" });
    await aberta.getByRole("button", { name: "Ver a ficha do contato" }).click();
    await expect(ficha.getByRole("link", { name: "Davi Cliente" })).toBeVisible();
    await ficha.getByRole("button", { name: /Voltar à conversa|Fechar a ficha/ }).click();
    await expect(ficha).toBeHidden();
  });

  test("quem só vê a própria área vê o primeiro nome e a cor do administrador que escreveu", async ({
    page,
  }) => {
    await entrar(page, pessoa.email);
    await page.goto(`/conversas/${comAdminId}`);
    const aberta = page.getByRole("region", { name: "Conversa aberta" });
    const daEquipe = aberta
      .locator('[data-lado="equipe"]')
      .filter({ hasText: "Oi Elisa, já separei o seu pedido." });
    await expect(daEquipe).toBeVisible();
    // Antes vinha "Alguém da equipe", com uma cor que mudava de um perfil para outro.
    await expect(aberta.getByText("Alguém da equipe")).toHaveCount(0);
    const nome = aberta.locator(".text-pessoa-2", { hasText: /^Sandro$/ });
    await expect(nome).toBeVisible();
    await expect(aberta.getByText("Com quem").locator("..")).toContainText("Sandro");
    // O e-mail do administrador não chega à tela.
    expect(await page.content()).not.toContain(admin.email);
  });

  test("decisão 0149: reagir com emoji a uma mensagem do cliente; o quadro da passagem sai depois da resposta", async ({
    page,
  }) => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const um = async (sql: string, valores: unknown[]) =>
      Object.values((await c.query<Record<string, string>>(sql, valores)).rows[0] ?? {})[0] as string;
    const canalId = await um("select id from canais_de_contato where empresa_id = $1 limit 1", [
      pessoa.empresaId,
    ]);
    const gil = await um("select id from pessoas where email = $1", [pessoa.email]);
    const contato = await um(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Amélia Cliente', $2) returning id",
      [pessoa.empresaId, gil],
    );
    const conversa = await um(
      `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, situacao, ultimo_a_responder,
                                           ultima_mensagem_em, passada_em, motivo_da_passagem, resumo_da_passagem)
       values ($1, $2, $3, '+5511955551111', 'esperando_equipe', 'contato', now(), now() - interval '5 minutes',
               'pediu_pessoa', 'A Amélia quer falar com o Gil.') returning id`,
      [pessoa.empresaId, canalId, contato],
    );
    await c.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, autor_pessoa_id, tipo, texto,
                                           entrega, id_no_provedor, enviada_em, reacao_do_contato)
       values ($1, $2, $3, 'chegou', 'contato', null, 'texto', 'Quero falar com o Gil', null, $4, now() - interval '5 minutes', null)`,
      [pessoa.empresaId, conversa, canalId, `${conversa}-1`],
    );
    await entrar(page, pessoa.email);
    await page.goto(`/conversas/${conversa}`);
    const aberta = page.getByRole("region", { name: "Conversa aberta" });
    // Ninguém da equipe escreveu ainda: o quadro da passagem está na tela. Depois da resposta, ele sai.
    const quadro = aberta.getByText(/O agente passou para a equipe/);
    await expect(quadro).toBeVisible();
    await c.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, autor_pessoa_id, tipo, texto,
                                           entrega, id_no_provedor, enviada_em, reacao_do_contato)
       values ($1, $2, $3, 'saiu', 'pessoa', $5, 'texto', 'Me chama no meu número novo', 'lida', $4, now() - interval '2 minutes', '😂')`,
      [pessoa.empresaId, conversa, canalId, `${conversa}-2`, gil],
    );
    const ultima = await um(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, id_no_provedor)
       values ($1, $2, $3, 'chegou', 'contato', 'texto', 'Beleza Gil, vou te mandar um oi por lá', $4) returning id`,
      [pessoa.empresaId, conversa, canalId, `${conversa}-3`],
    );
    await expect(aberta.getByText("Beleza Gil, vou te mandar um oi por lá")).toBeVisible();
    await expect(quadro).toHaveCount(0);
    // A reação do cliente aparece na nossa mensagem, que não tem o botão de reagir.
    const nossa = aberta.locator('[data-lado="equipe"]').filter({ hasText: "número novo" });
    await expect(nossa.locator('[data-reacao="contato"]')).toContainText("😂 Amélia Cliente");
    await expect(nossa.getByRole("button", { name: "Reagir com emoji" })).toHaveCount(0);

    // Sem o WhatsApp ligado (como aqui), a reação não sai e a tela diz o porquê.
    const bolha = aberta.locator('[data-lado="contato"]').filter({ hasText: "Beleza Gil" });
    const reagir = bolha.getByRole("button", { name: "Reagir com emoji" });
    await reagir.click();
    const lista = bolha.getByRole("group", { name: "Escolha a reação" });
    await expect(lista.getByRole("button", { name: "Reagir com 👍" })).toBeFocused();
    await expect(lista).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press("Escape");
    await expect(lista).toHaveCount(0);
    await expect(reagir).toBeFocused();
    await reagir.click();
    await lista.getByRole("button", { name: "Reagir com 👍" }).click();
    await expect(
      aberta.getByText("A conexão de WhatsApp ainda não está ligada neste ambiente."),
    ).toBeVisible();
    await expect(lista).toHaveCount(0);
    await expect(bolha.locator("[data-reacao]")).toHaveCount(0);

    // Com o WhatsApp respondendo: a reação aparece com quem reagiu, e tocar de novo no mesmo emoji tira.
    const pedidos: unknown[] = [];
    await page.route(`**/api/conversas-com-contatos/${conversa}/mensagens/${ultima}/reacao`, async (rota) => {
      const { emoji } = rota.request().postDataJSON() as { emoji: string | null };
      pedidos.push(emoji);
      await c.query(
        "update mensagens_com_contatos set reacao_da_equipe = $2, reacao_da_equipe_por = $3 where id = $1",
        [ultima, emoji, emoji ? gil : null],
      );
      await rota.fulfill({ json: { ok: true } });
    });
    await reagir.click();
    await lista.getByRole("button", { name: "Reagir com 👍" }).click();
    await expect(bolha.locator('[data-reacao="equipe"]')).toContainText("👍");
    await expect(lista).toHaveCount(0);
    await reagir.click();
    await lista.getByRole("button", { name: "Tirar a reação 👍" }).click();
    await expect(bolha.locator("[data-reacao]")).toHaveCount(0);
    expect(pedidos).toEqual(["👍", null]);
    await c.end();
  });

  test("decisão 0150: com a sugestão automática desligada, o botão pede uma sugestão ao agente", async ({
    page,
  }) => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const um = async (sql: string, valores: unknown[]) =>
      Object.values((await c.query<Record<string, string>>(sql, valores)).rows[0] ?? {})[0] as string;
    const gil = await um("select id from pessoas where email = $1", [pessoa.email]);
    const agente = await um(
      `insert into agentes (empresa_id, nome, tipo, papel, responsavel_id, situacao)
       values ($1, 'Atendimento da caixa', 'interno', 'atendimento', $2, 'ativo') returning id`,
      [pessoa.empresaId, gil],
    );
    const canal = await um(
      `insert into canais_de_contato (empresa_id, nome, provedor, situacao, criado_por, agente_id, modo, sugerir_com_pessoa)
       values ($1, 'WhatsApp do botão', 'evolution', 'conectado', $2, $3, 'sozinho', true) returning id`,
      [pessoa.empresaId, gil, agente],
    );
    const contato = await um(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Hugo Cliente', $2) returning id",
      [pessoa.empresaId, gil],
    );
    const conversa = await um(
      `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, situacao, ultimo_a_responder,
                                           ultima_mensagem_em, com_agente)
       values ($1, $2, $3, '+5511955550150', 'esperando_equipe', 'contato', now(), false) returning id`,
      [pessoa.empresaId, canal, contato],
    );
    await c.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto)
       values ($1, $2, $3, 'chegou', 'contato', 'texto', 'Vocês entregam em Lisboa?')`,
      [pessoa.empresaId, conversa, canal],
    );
    try {
      await entrar(page, pessoa.email);
      await page.goto(`/conversas/${conversa}`);
      const aberta = page.getByRole("region", { name: "Conversa aberta" });
      const botao = aberta.getByRole("button", { name: "Sugerir resposta" });
      // O canal sugere sozinho: sem botão.
      await expect(aberta.getByText("Vocês entregam em Lisboa?")).toBeVisible();
      await expect(botao).toHaveCount(0);

      await c.query("update canais_de_contato set sugerir_com_pessoa = false where id = $1", [canal]);
      await page.reload();
      await expect(botao).toBeVisible();
      await expect(botao).toBeInViewport({ ratio: 0.99 });

      // O agente do teste não tem modelo de IA: o pedido de verdade termina sem sugestão, e a tela diz o porquê.
      await botao.click();
      await expect(aberta.getByText(/O agente não conseguiu sugerir uma resposta: /)).toBeVisible();
      await expect(botao).toBeEnabled();

      // Com o agente respondendo: o aviso enquanto ele escreve, e depois a sugestão no quadro de sempre.
      let execucao = "";
      await page.route(`**/api/conversas-com-contatos/${conversa}/sugestoes`, async (rota) => {
        execucao = await um(
          `insert into execucoes_de_agente (empresa_id, agente_id, pedido_por, origem, conversa_com_contato_id,
                                            leu_texto_de_outros, tipo_de_atendimento, situacao, iniciada_em)
           values ($1, $2, $3, 'atendimento', $4, true, 'sugerir', 'rodando', now()) returning id`,
          [pessoa.empresaId, agente, gil, conversa],
        );
        await rota.fulfill({ status: 202, json: { ok: true } });
      });
      await botao.click();
      const escrevendo = aberta.getByText("O agente está escrevendo uma sugestão. O cliente não vê.");
      await expect(escrevendo).toBeVisible();
      await expect(escrevendo).toBeInViewport({ ratio: 0.99 });
      await expect(aberta.getByText(/O agente não conseguiu sugerir/)).toHaveCount(0);
      await expect(botao).toBeDisabled();
      await c.query(
        `insert into sugestoes_de_resposta (empresa_id, conversa_id, agente_id, execucao_id, texto, com_pessoa)
         values ($1, $2, $3, $4, 'Entregamos sim, em até 3 dias.', true)`,
        [pessoa.empresaId, conversa, agente, execucao],
      );
      await expect(
        aberta.getByRole("region", { name: "Sugestão do agente" }).getByLabel("Texto da sugestão"),
      ).toHaveValue("Entregamos sim, em até 3 dias.");
      await expect(escrevendo).toHaveCount(0);
      await expect(aberta.getByRole("button", { name: "Sugerir outra resposta" })).toBeEnabled();
      // Na nota interna, o botão não aparece.
      await aberta.getByRole("tab", { name: "Nota interna" }).click();
      await expect(aberta.getByRole("button", { name: "Sugerir outra resposta" })).toHaveCount(0);
      // A tela não passa da largura.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally {
      await c.query("delete from contatos where id = $1", [contato]);
      await c.query("delete from canais_de_contato where id = $1", [canal]);
      await c.query("delete from execucoes_de_agente where agente_id = $1", [agente]);
      await c.query("delete from agentes where id = $1", [agente]);
      await c.end();
    }
  });
});
