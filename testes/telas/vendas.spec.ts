import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { BANCO_DONO } from "../../playwright.config.ts";
import { criarPessoaDeTeste, ipProprio, type PessoaDeTeste, SENHA, semPasskey } from "./ajuda.ts";

/** Vendas (M9-04): o funil padrão, criar um negócio, mover, perder com o motivo, a ficha e o contato. */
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

test.describe("vendas", () => {
  let admin: PessoaDeTeste;
  let contatoId = "";

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`vendas-${test.info().project.name}`, {
      nome: "Vera Vendas",
      perfil: "administrador",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const k = await c.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) select $1, 'pessoa', 'Lucas Lead', id from pessoas where email = $2 returning id",
      [admin.empresaId, admin.email],
    );
    contatoId = k.rows[0]?.id as string;
    await c.end();
  });

  // Os testes deste bloco entram com o mesmo administrador, cada um com um autenticador novo.
  test.beforeEach(async () => {
    await semPasskey(admin.email);
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("cria um negócio, move no funil e perde com o motivo", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Vera!$/ })).toBeVisible();

    await page.goto("/vendas");
    await expect(page.getByRole("heading", { name: "Vendas", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Novo lead" })).toBeVisible();
    await page.getByRole("button", { name: "Novo negócio" }).click();
    await page.getByLabel("O que está sendo vendido").fill("Site institucional");
    await page.getByLabel("Contato").fill("Lucas");
    await page.getByRole("button", { name: "Lucas Lead" }).click();
    await page.getByRole("button", { name: "Criar negócio" }).click();
    await expect(page.getByText("Negócio “Site institucional” criado.")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Novo lead" }).getByText("Site institucional"),
    ).toBeVisible();

    await page.getByLabel("Mover Site institucional").selectOption({ label: "Qualificado" });
    await expect(page.getByText("Site institucional: Qualificado.")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Qualificado" }).getByText("Site institucional"),
    ).toBeVisible();

    await page.getByLabel("Mover Site institucional").selectOption({ label: "Perdido" });
    await expect(page.getByRole("dialog", { name: "Motivo da perda" })).toBeVisible();
    await page.getByLabel("Motivo", { exact: true }).selectOption({ label: "Preço" });
    await page.getByRole("button", { name: "Marcar como perdido" }).click();
    await expect(page.getByRole("region", { name: "Perdido" }).getByText("Site institucional")).toBeVisible();

    await page.getByRole("link", { name: "Site institucional" }).click();
    await expect(page.getByRole("heading", { name: "Site institucional" })).toBeVisible();
    await expect(page.getByText("Motivo: Preço")).toBeVisible();
    await expect(page.getByText("Marcou como perdido")).toBeVisible();

    await page.goto(`/contatos/${contatoId}`);
    await expect(
      page.getByRole("region", { name: "Negócios do contato" }).getByText("Site institucional"),
    ).toBeVisible();
  });

  test("mídias (M9-05): o administrador guarda uma foto com a descrição, edita e arquiva", async ({
    page,
  }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Vera!$/ })).toBeVisible();
    await page.goto("/vendas");
    await page.getByRole("button", { name: "Mídias" }).click();
    await expect(page.getByRole("heading", { name: "Mídias" })).toBeVisible();
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );
    await page
      .getByLabel("Arquivo (até 25 MB)")
      .setInputFiles({ name: "peca-42.png", mimeType: "image/png", buffer: png });
    // M12-10: com uma imagem escolhida, aparece o "Sugerir descrição" (aqui sem modelo que lê, ele avisa).
    await page.getByRole("button", { name: "Sugerir descrição" }).click();
    await expect(page.getByText(/Libere um modelo que lê imagens/)).toBeVisible();
    await page
      .getByLabel("Para o agente: o que é e quando mandar")
      .fill("Foto da peça 42; mandar quando pedirem foto");
    await page.getByRole("button", { name: "Guardar mídia" }).click();
    await expect(page.getByText("Mídia guardada.")).toBeVisible();
    await expect(page.getByRole("link", { name: "peca-42.png" })).toBeVisible();
    await page.getByRole("button", { name: "Editar" }).click();
    await page.getByLabel("Descrição de peca-42.png").fill("Foto da peça 42 (azul)");
    await page.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByText("Foto da peça 42 (azul)")).toBeVisible();
    await page.getByRole("button", { name: "Arquivar" }).click();
    await expect(page.getByText("Mídia arquivada.")).toBeVisible();
    await expect(page.getByRole("link", { name: "peca-42.png" })).toHaveCount(0);
    await page.getByLabel("Mostrar também as arquivadas e as vencidas").check();
    await expect(page.getByText(/arquivada/).first()).toBeVisible();
  });

  test("agente SDR (M9-06, M9-12): o perfil, os critérios do funil, as marcas na ficha e o lead quente no funil", async ({
    page,
  }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Vera!$/ })).toBeVisible();

    await page.goto("/vendas");
    await page.getByRole("button", { name: "Configurações" }).click();
    await expect(page.getByRole("heading", { name: "Perfil de cliente ideal" })).toBeVisible();
    await page.getByLabel("Quem é o seu cliente ideal").fill("Clínicas pequenas que querem um site novo.");
    await page.getByLabel("Segmentos (separados por vírgula)").fill("clínicas, consultórios");
    await page.getByLabel("Pequena empresa").check();
    await page.getByLabel("Cidades ou estados (separados por vírgula)").fill("São Paulo");
    await page.getByLabel("Orçamento mínimo (BRL)").fill("3.000,00");
    await page.getByLabel("Vendedor padrão").selectOption({ label: "Vera Vendas" });
    await page.getByRole("button", { name: "Salvar o perfil" }).click();
    await expect(page.getByText("Perfil de cliente ideal salvo.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Segmentos (separados por vírgula)")).toHaveValue("clínicas, consultórios");

    // M9-12: o funil nasce com os critérios padrão; mudar os pontos mostra a soma, e só salva com 100.
    await page.getByRole("button", { name: "Editar" }).first().click();
    const qualificacao = page.getByRole("region", { name: "Qualificação do funil" });
    await expect(qualificacao.getByLabel("Nome do critério 1")).toHaveValue("Segmento");
    await expect(qualificacao.getByText("Soma: 100 de 100")).toBeVisible();
    await qualificacao.getByLabel("Pontos do critério 1").fill("30");
    await expect(qualificacao.getByText("Soma: 110 de 100")).toBeVisible();
    await qualificacao.getByLabel("Pontos do critério 6").fill("5");
    await expect(qualificacao.getByText("Soma: 100 de 100")).toBeVisible();
    await qualificacao.getByRole("button", { name: "Salvar a qualificação" }).click();
    await expect(page.getByText("Qualificação do funil salva.")).toBeVisible();

    await page.goto("/vendas");
    await page.getByRole("button", { name: "Novo negócio" }).click();
    await page.getByLabel("O que está sendo vendido").fill("Site da clínica");
    await page.getByLabel("Contato").fill("Lucas");
    await page.getByRole("button", { name: "Lucas Lead" }).click();
    await page.getByRole("button", { name: "Criar negócio" }).click();
    await page.getByRole("link", { name: "Site da clínica" }).click();
    // As marcas na ficha: Segmento 30 + Porte 15 + Região 10 + Orçamento 25 + Prazo 15 = 95.
    const ficha = page.getByRole("region", { name: "Qualificação do lead" });
    await expect(ficha.getByText("Nota 0 de 100")).toBeVisible();
    for (const nome of ["Segmento", "Porte", "Região", "Orçamento", "Prazo"])
      await ficha.getByLabel(`Marca de ${nome}`).selectOption({ label: "Sim" });
    await ficha.getByRole("button", { name: "Salvar as marcas" }).click();
    await expect(page.getByText("Marcas salvas.")).toBeVisible();
    await expect(ficha.getByText("Nota 95 de 100 · lead quente")).toBeVisible();
    await expect(ficha.getByText(/por Vera Vendas/).first()).toBeVisible();
    await expect(page.getByText("Deu a nota 95")).toBeVisible();

    await page.goto("/vendas");
    await expect(page.getByRole("region", { name: "Novo lead" }).getByTitle("Lead quente")).toHaveText(
      "Nota 95",
    );
  });

  test("agentes especialistas (M9-07): o agente Negociação no canal, com o desconto máximo", async ({
    page,
  }) => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query(
      `insert into canais_de_contato (empresa_id, nome, provedor, criado_por)
       select $1, 'Balão de vendas', 'site', id from pessoas where email = $2`,
      [admin.empresaId, admin.email],
    );
    await c.end();
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Vera!$/ })).toBeVisible();

    await page.goto("/canais");
    await page.getByRole("button", { name: "Usar o agente SDR" }).click();
    await expect(page.getByText("Agente SDR ligado ao canal.")).toBeVisible();
    await page.getByRole("button", { name: "Configurar o agente" }).click();
    const especialistas = page.getByRole("region", { name: "Agentes especialistas" });
    await expect(especialistas.getByText("Nenhum especialista neste canal.")).toBeVisible();
    await especialistas.getByRole("button", { name: "Adicionar o agente Negociação" }).click();
    await expect(page.getByText("Agente Negociação no canal.")).toBeVisible();
    await expect(especialistas.getByRole("group", { name: "Negociação" })).toBeVisible();
    await expect(especialistas.getByLabel("Proposta")).toBeChecked();
    await especialistas.getByLabel("Desconto máximo sem aprovação (%)").fill("10");
    await especialistas.getByRole("button", { name: "Salvar especialistas" }).click();
    await expect(page.getByText("Especialistas do canal salvos.")).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "Configurar o agente" }).click();
    await expect(
      page
        .getByRole("region", { name: "Agentes especialistas" })
        .getByLabel("Desconto máximo sem aprovação (%)"),
    ).toHaveValue("10");
  });

  test("propostas (M9-08): o rascunho do negócio, o link e o aceite com o código pela conversa", async ({
    page,
  }) => {
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    const item = (
      await c.query<{ id: string }>(
        "insert into itens_do_catalogo (empresa_id, tipo, nome, preco_centavos) values ($1, 'servico', 'Site institucional', 500000) returning id",
        [admin.empresaId],
      )
    ).rows[0]?.id;
    const canal = (
      await c.query<{ id: string }>(
        `insert into canais_de_contato (empresa_id, nome, provedor, situacao, criado_por)
         select $1, 'WhatsApp da loja', 'evolution', 'conectado', id from pessoas where email = $2 returning id`,
        [admin.empresaId, admin.email],
      )
    ).rows[0]?.id;
    const telefone = test.info().project.name === "celular" ? "+5511955551111" : "+5511955552222";
    await c.query(
      `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, situacao)
       values ($1, $2, $3, $4, 'aberta')`,
      [admin.empresaId, canal, contatoId, telefone],
    );
    // A conversa de outro contato não aparece entre as opções de envio da proposta.
    const outro = (
      await c.query<{ id: string }>(
        "insert into contatos (empresa_id, tipo, nome, criado_por) select $1, 'pessoa', 'Outra Pessoa', id from pessoas where email = $2 returning id",
        [admin.empresaId, admin.email],
      )
    ).rows[0]?.id;
    const telefoneDoOutro = test.info().project.name === "celular" ? "+5511944441111" : "+5511944442222";
    await c.query(
      `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, situacao)
       values ($1, $2, $3, $4, 'aberta')`,
      [admin.empresaId, canal, outro, telefoneDoOutro],
    );
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Vera!$/ })).toBeVisible();
    const negocioId = await page.evaluate(
      async ([contato, itemId]) => {
        const r = await fetch("/api/vendas/negocios", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            titulo: "Site novo",
            contatoId: contato,
            itens: [{ itemId, quantidade: 1 }],
          }),
        });
        return (await r.json()).negocio.id as string;
      },
      [contatoId, item],
    );

    await page.goto(`/vendas/${negocioId}`);
    const propostas = page.getByRole("region", { name: "Propostas" });
    // Ajuste da M9-08: o clique duplo em "Nova proposta" cria um só rascunho, e o rascunho a mais sai pelo "Apagar".
    await propostas.getByRole("button", { name: "Nova proposta" }).dblclick();
    await expect(page.getByText(/Rascunho da proposta Nº \d+ criado\./)).toBeVisible();
    await expect(propostas.getByText(/^Proposta Nº \d+$/)).toHaveCount(1);
    await propostas.getByRole("button", { name: "Nova proposta" }).click();
    await expect(propostas.getByText(/^Proposta Nº \d+$/)).toHaveCount(2);
    const aMais = (await propostas
      .getByText(/^Proposta Nº \d+$/)
      .first()
      .textContent()) as string;
    page.once("dialog", (d) => void d.accept());
    await propostas.getByRole("button", { name: `Apagar o rascunho da ${aMais.toLowerCase()}` }).click();
    await expect(page.getByText(`Rascunho da ${aMais.toLowerCase()} apagado.`)).toBeVisible();
    await expect(propostas.getByText(/^Proposta Nº \d+$/)).toHaveCount(1);
    const opcoes = await propostas.locator("select option").allTextContents();
    expect(opcoes.some((o) => o.includes(telefone))).toBe(true);
    expect(opcoes.some((o) => o.includes(telefoneDoOutro))).toBe(false);
    // M10-06: as condições de pagamento do rascunho (2 parcelas por Pix, 1º vencimento 5 dias depois do aceite).
    await propostas.getByRole("button", { name: "Editar" }).click();
    await propostas.getByLabel("Parcelas").selectOption({ label: "2 parcelas mensais" });
    await propostas.getByLabel("Forma").selectOption({ label: "Pix" });
    await propostas.getByLabel("Dias até o 1º vencimento").fill("5");
    await propostas.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByText("Proposta salva.")).toBeVisible();
    await expect(propostas.getByText(/Em 2 parcelas mensais de R\$ 2\.500,00/)).toBeVisible();
    await propostas.getByRole("button", { name: "Gerar o link para copiar" }).click();
    await expect(page.getByText("Link da proposta pronto para copiar.")).toBeVisible();
    await expect(propostas.getByRole("link", { name: "Baixar o PDF" })).toBeVisible();
    await expect(propostas.getByRole("button", { name: "Copiar o link" })).toBeVisible();
    const link = await page.evaluate(async (id) => {
      const r = await fetch(`/api/vendas/negocios/${id}/propostas`);
      return (await r.json()).propostas[0].link as string;
    }, negocioId);

    // O contato abre o link (sem login) e aceita com o código que chega pela conversa.
    await page.goto(new URL(link).pathname);
    await expect(page.getByRole("heading", { name: /^Proposta Nº \d+$/ })).toBeVisible();
    await expect(page.getByText("Total: R$ 5.000,00")).toBeVisible();
    await expect(page.getByText(/Em 2 parcelas mensais de R\$ 2\.500,00/)).toBeVisible();
    await page.getByLabel("Seu nome completo").fill("Lucas Lead");
    await page.getByRole("button", { name: "Receber o código" }).click();
    await expect(
      page.getByText(`Mandamos o código para o WhatsApp terminado em ${telefone.slice(-4)}.`),
    ).toBeVisible();
    const c2 = new pg.Client({ connectionString: BANCO_DONO });
    await c2.connect();
    const texto = (
      await c2.query<{ texto: string }>(
        `select m.texto_para_o_contato as texto from mensagens_com_contatos m join conversas_com_contatos cv on cv.id = m.conversa_id
          where cv.identificador = $1 and m.autor = 'sistema' order by m.enviada_em desc limit 1`,
        [telefone],
      )
    ).rows[0]?.texto;
    await c2.end();
    const codigo = texto?.match(/: (\d{6})\./)?.[1] as string;
    await page.getByLabel("Código que chegou na conversa").fill(codigo);
    await page.getByRole("button", { name: "Aceitar a proposta" }).click();
    await expect(page.getByText("Proposta aceita. Obrigado! A empresa já foi avisada.")).toBeVisible();

    await page.goto(`/vendas/${negocioId}`);
    await expect(
      page.getByRole("region", { name: "Propostas" }).getByText(/Aceita por Lucas Lead/),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Baixar o comprovante" })).toBeVisible();
    // Sem o Asaas, o aceite lançou a conta a receber (as duas parcelas) e a proposta leva até ela.
    await expect(page.getByRole("link", { name: "Ver a conta a receber" })).toBeVisible();
    await c.end();
  });
  test("cadências (M9-09): cria a cadência, as regras, liga numa etapa e põe o negócio na ficha", async ({
    page,
  }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Vera!$/ })).toBeVisible();

    await page.goto("/vendas");
    await page.getByRole("button", { name: "Cadências" }).click();
    await expect(page.getByRole("heading", { name: "Cadências de follow-up" })).toBeVisible();
    await expect(page.getByText("Nenhuma cadência ainda")).toBeVisible();
    await page.getByRole("button", { name: "Nova cadência" }).click();
    await page.getByLabel("Nome da cadência").fill("Lead que sumiu");
    await page.getByLabel("Texto do passo 1").fill("Oi! Ficou alguma dúvida sobre o site?");
    await page.getByLabel("Texto do passo 2").fill("Posso te mandar alguns exemplos de sites que fizemos?");
    await page
      .getByLabel("Texto do passo 3")
      .fill("Lembre da proposta com educação e ofereça uma conversa rápida.");
    await page.getByRole("button", { name: "Salvar cadência" }).click();
    await expect(page.getByText("Cadência criada.")).toBeVisible();
    const cartao = page.getByRole("region", { name: "Lead que sumiu" });
    await expect(cartao.getByText("1 dia depois de entrar · Texto pronto:")).toBeVisible();
    await expect(cartao.getByText("4 dias depois · O agente escreve:")).toBeVisible();
    await expect(cartao.getByText("Entraram")).toBeVisible();

    await page.goto("/vendas/configuracoes");
    const regras = page.getByRole("region", { name: "Regras das cadências" });
    await regras.getByLabel("Mensagens por contato por semana").fill("2");
    await regras.getByRole("button", { name: "Salvar as regras" }).click();
    await expect(page.getByText("Regras das cadências salvas.")).toBeVisible();
    await page.getByRole("button", { name: "Editar" }).first().click();
    await page.getByLabel("Cadência da etapa 4").selectOption({ label: "Lead que sumiu" });
    await page.getByRole("button", { name: "Salvar funil" }).click();
    await expect(page.getByText("Funil salvo.")).toBeVisible();

    // O negócio que chega à etapa Proposta entra na cadência; na ficha, para e entra de novo à mão.
    await page.goto("/vendas");
    await page.getByRole("button", { name: "Novo negócio" }).click();
    await page.getByLabel("O que está sendo vendido").fill("Site com cadência");
    await page.getByLabel("Contato").fill("Lucas");
    await page.getByRole("button", { name: "Lucas Lead" }).click();
    await page.getByRole("button", { name: "Criar negócio" }).click();
    await page.getByLabel("Mover Site com cadência").selectOption({ label: "Proposta" });
    await expect(page.getByText("Site com cadência: Proposta.")).toBeVisible();
    await page.getByRole("link", { name: "Site com cadência" }).click();
    const naFicha = page.getByRole("region", { name: "Cadência de follow-up" });
    await expect(naFicha.getByText("Lead que sumiu")).toBeVisible();
    await expect(naFicha.getByText(/passo 1 de 3 · entrou pela etapa do funil/)).toBeVisible();
    await expect(naFicha.getByText(/^O próximo passo sai em /)).toBeVisible();
    await naFicha.getByRole("button", { name: "Parar a cadência" }).click();
    await expect(page.getByText("Cadência parada.")).toBeVisible();
    await expect(naFicha.getByText("O negócio não está em nenhuma cadência.")).toBeVisible();
    await naFicha.getByRole("button", { name: "Colocar na cadência" }).click();
    await expect(page.getByText("O negócio entrou na cadência.")).toBeVisible();
    await expect(naFicha.getByText(/entrou por uma pessoa/)).toBeVisible();
  });
});

/** Times de vendas por funil (M9-13): o time no editor do funil, o canal atendido por ele e o SDR personalizável. */
test.describe("times de vendas", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`times-${test.info().project.name}`, {
      nome: "Tina Times",
      perfil: "administrador",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query(
      `insert into canais_de_contato (empresa_id, nome, provedor, criado_por)
       select $1, 'Balão do tráfego', 'site', id from pessoas where email = $2`,
      [admin.empresaId, admin.email],
    );
    await c.end();
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("monta o time do funil, o canal passa a ser atendido por ele e o SDR ganha uma cópia", async ({
    page,
  }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Tina!$/ })).toBeVisible();

    // O canal sem funil: o SDR e o Negociação no próprio canal, como antes.
    await page.goto("/canais");
    await page.getByRole("button", { name: "Usar o agente SDR" }).click();
    await expect(page.getByText("Agente SDR ligado ao canal.")).toBeVisible();
    await page.getByRole("button", { name: "Configurar o agente" }).click();
    await page
      .getByRole("region", { name: "Agentes especialistas" })
      .getByRole("button", { name: "Adicionar o agente Negociação" })
      .click();
    await expect(page.getByText("Agente Negociação no canal.")).toBeVisible();

    // O time do funil Vendas: o SDR como agente geral e o Negociação na etapa Proposta.
    await page.goto("/vendas");
    await page.getByRole("button", { name: "Configurações" }).click();
    await page.getByRole("button", { name: "Editar" }).first().click();
    const time = page.getByRole("region", { name: "Time de vendas do funil" });
    await expect(time.getByText(/Nenhum canal vende por este funil ainda/)).toBeVisible();
    await time.getByLabel("Agente geral do time").selectOption({ label: "SDR" });
    await time.getByLabel("Adicionar especialista ao time").selectOption({ label: "Negociação" });
    await time.getByRole("group", { name: "Negociação" }).getByLabel("Proposta").check();
    await time.getByLabel("Desconto máximo sem aprovação (%)").fill("8");
    await time.getByRole("button", { name: "Salvar time" }).click();
    await expect(page.getByText("Time do funil salvo.")).toBeVisible();

    // O canal passa a vender pelo funil Vendas: quem atende é o time.
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query(
      `update canais_de_contato set funil_para_contato_novo = (select id from funis where empresa_id = $1 and padrao)
        where empresa_id = $1`,
      [admin.empresaId],
    );
    await c.end();
    await page.goto("/canais");
    await page.getByRole("button", { name: "Configurar o agente" }).click();
    const doCanal = page.getByRole("region", { name: "Time de vendas do canal" });
    await expect(doCanal.getByRole("heading", { name: "Atendido pelo time do funil Vendas" })).toBeVisible();
    await expect(doCanal.getByText(/SDR atende as conversas e passa ao especialista do time/)).toBeVisible();
    await expect(page.getByRole("region", { name: "Agentes especialistas" })).toHaveCount(0);

    // Criar outro SDR, voltar ao original e duplicar uma skill pronta.
    await page.goto("/agentes");
    await page.getByRole("link", { name: /^SDR Pausado/ }).click();
    await page.getByRole("tab", { name: "Configuração" }).click();
    const personalizar = page.getByLabel("Personalizar o agente");
    await personalizar.getByLabel("Nome do novo agente").fill("SDR Indicação");
    await personalizar.getByRole("button", { name: "Criar outro SDR" }).click();
    await expect(page.getByText(/Cópia criada, pausada/)).toBeVisible();
    page.once("dialog", (d) => void d.accept());
    await personalizar.getByRole("button", { name: "Voltar ao original" }).click();
    await expect(page.getByText("Instruções de volta ao original (versão 2).")).toBeVisible();
    await personalizar.getByLabel("Nome da cópia de qualificar-lead").fill("qualificar-lead-tina");
    await personalizar.getByRole("button", { name: "Duplicar e editar qualificar-lead" }).click();
    await expect(page.getByText("Skill copiada para a empresa e trocada só neste agente.")).toBeVisible();
    await expect(personalizar.getByLabel("Nome da cópia de qualificar-lead")).toHaveCount(0);
  });
});

/**
 * Cadências mais flexíveis (M9-15): "Criar cadência com IA" (a resposta da IA vem de uma rota falsa: a sugestão de
 * verdade está nos testes do núcleo), a espera em dias, horas e minutos com o mínimo de 15 minutos, a cadência padrão
 * do funil e onde cada cadência é usada.
 */
test.describe("cadências flexíveis", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`cadencias-${test.info().project.name}`, {
      nome: "Cida Cadências",
      perfil: "administrador",
    });
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("cria a cadência com a IA, ajusta as esperas e a liga como padrão do funil", async ({ page }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Cida!$/ })).toBeVisible();

    let pedido: { objetivo?: string; funilId?: string } = {};
    await page.route("**/vendas/cadencias/sugerir", async (rota) => {
      pedido = rota.request().postDataJSON();
      await rota.fulfill({
        json: {
          sugestao: {
            nome: "Orçamento sem resposta",
            passos: [
              { esperaEmMinutos: 120, modo: "texto", texto: "Oi! Conseguiu ver o orçamento do site?" },
              {
                esperaEmMinutos: 1620,
                modo: "agente",
                texto: "Ofereça uma conversa rápida sobre o orçamento.",
              },
            ],
          },
        },
      });
    });
    await page.goto("/vendas/cadencias");
    await page.getByRole("button", { name: "Criar cadência com IA" }).click();
    const comIa = page.getByRole("region", { name: "Criar cadência com IA" });
    await expect(comIa.getByRole("button", { name: "Pedir sugestão" })).toBeDisabled();
    await comIa.getByLabel("Objetivo da cadência").fill("Lead que pediu orçamento de site e sumiu");
    await comIa.getByLabel("Funil (opcional)").selectOption({ label: "Vendas" });
    await comIa.getByRole("button", { name: "Pedir sugestão" }).click();
    await expect(page.getByText(/Sugestão da IA no editor/)).toBeVisible();
    expect(pedido.objetivo).toBe("Lead que pediu orçamento de site e sumiu");
    expect(pedido.funilId).toBeTruthy();
    await expect(page.getByLabel("Nome da cadência")).toHaveValue("Orçamento sem resposta");
    await expect(page.getByLabel("Horas do passo 1")).toHaveValue("2");
    await expect(page.getByLabel("Dias do passo 2")).toHaveValue("1");
    await expect(page.getByLabel("Horas do passo 2")).toHaveValue("3");

    // Menos de 15 minutos depois do anterior: a tela avisa e o sistema recusa.
    await page.getByLabel("Dias do passo 2").fill("0");
    await page.getByLabel("Horas do passo 2").fill("0");
    await page.getByLabel("Minutos do passo 2").fill("10");
    await expect(page.getByText("Pelo menos 15 minutos depois do anterior.")).toBeVisible();
    await page.getByRole("button", { name: "Salvar cadência" }).click();
    await expect(page.getByText(/espere pelo menos 15 minutos/)).toBeVisible();
    await page.getByLabel("Minutos do passo 2").fill("30");
    await expect(page.getByText("Pelo menos 15 minutos depois do anterior.")).toBeHidden();
    await page.getByRole("button", { name: "Salvar cadência" }).click();
    await expect(page.getByText("Cadência criada.")).toBeVisible();
    const cartao = page.getByRole("region", { name: "Orçamento sem resposta" });
    await expect(cartao.getByText("2 horas depois de entrar · Texto pronto:")).toBeVisible();
    await expect(cartao.getByText("30 minutos depois · O agente escreve:")).toBeVisible();
    await expect(cartao.getByText(/Não está em nenhum funil/)).toBeVisible();

    // A cadência padrão do funil: vale nas etapas abertas, menos na primeira.
    await page.goto("/vendas/configuracoes");
    await page.getByRole("button", { name: "Editar" }).first().click();
    await page.getByLabel("Cadência padrão do funil").selectOption({ label: "Orçamento sem resposta" });
    await expect(page.getByLabel("Cadência da etapa 1")).toHaveValue("");
    await expect(page.getByLabel("Cadência da etapa 2").locator("option:checked")).toHaveText(
      "Padrão do funil (Orçamento sem resposta)",
    );
    await page.getByRole("button", { name: "Salvar funil" }).click();
    await expect(page.getByText("Funil salvo.")).toBeVisible();

    await page.goto("/vendas/cadencias");
    await expect(
      page
        .getByRole("region", { name: "Orçamento sem resposta" })
        .getByText("Usada em: Padrão do funil Vendas"),
    ).toBeVisible();
    await page.getByLabel("Funil", { exact: true }).selectOption({ label: "Vendas" });
    await expect(page.getByRole("region", { name: "Orçamento sem resposta" })).toBeVisible();
  });
});

/**
 * Venda sem humano (M9-11): a seção no canal só liga com o agente respondendo sozinho, guarda o valor máximo, as
 * condições e quem recebe o resumo, e desliga. A venda em si (proposta, desconto, perdido) está nos testes do núcleo.
 */
test.describe("venda sem humano", () => {
  let admin: PessoaDeTeste;

  test.beforeAll(async () => {
    admin = await criarPessoaDeTeste(`sem-humano-${test.info().project.name}`, {
      nome: "Vera Vendas",
      perfil: "administrador",
    });
    const c = new pg.Client({ connectionString: BANCO_DONO });
    await c.connect();
    await c.query(
      `insert into canais_de_contato (empresa_id, nome, provedor, criado_por)
       select $1, 'Balão das vendas', 'site', id from pessoas where email = $2`,
      [admin.empresaId, admin.email],
    );
    await c.end();
  });

  test.afterAll(async () => {
    await admin.limpar();
  });

  test("liga a venda sem humano no canal com o valor máximo, as condições e quem recebe o resumo", async ({
    page,
  }) => {
    await autenticadorVirtual(page);
    await ipProprio(page);
    await page.goto("/entrar");
    await page.getByLabel("E-mail").fill(admin.email);
    await page.getByLabel("Senha").fill(SENHA);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("button", { name: "Usar passkey (recomendado)" }).click();
    await expect(page.getByRole("heading", { name: /, Vera!$/ })).toBeVisible();

    await page.goto("/canais");
    await page.getByRole("button", { name: "Usar o agente SDR" }).click();
    await expect(page.getByText("Agente SDR ligado ao canal.")).toBeVisible();
    await expect(page.getByText("Venda sem humano · desligada")).toBeVisible();
    await page.getByRole("button", { name: "Configurar a venda sem humano" }).click();
    const secao = page.getByRole("form", { name: "Venda sem humano" });
    // O agente ainda sugere: não dá para ligar.
    await expect(secao.getByText(/precisa estar respondendo sozinho/)).toBeVisible();
    await expect(secao.getByLabel("Ligar a venda sem humano neste canal")).toBeDisabled();

    await page.getByRole("button", { name: "Configurar o agente" }).click();
    await page.getByLabel("Modo").selectOption({ label: "O agente responde sozinho" });
    await page.getByRole("button", { name: "Salvar o agente do canal" }).click();
    await expect(page.getByText("Agente do canal salvo.")).toBeVisible();

    await secao.getByLabel("Ligar a venda sem humano neste canal").check();
    await secao.getByLabel("Valor máximo por negócio (R$)").fill("6000");
    await secao
      .getByLabel("Condições que vão em toda proposta do agente (opcional)")
      .fill("Pagamento por Pix em até 3 dias após o aceite.");
    await secao
      .getByRole("group", { name: /Quem recebe o resumo diário/ })
      .getByLabel("Vera Vendas")
      .check();
    await secao.getByRole("button", { name: "Salvar a venda sem humano" }).click();
    await expect(page.getByText("Venda sem humano ligada.")).toBeVisible();
    await expect(page.getByText(/Venda sem humano · ligada, até R\$\s6\.000,00 por negócio/)).toBeVisible();

    await page.getByRole("button", { name: "Configurar a venda sem humano" }).click();
    await secao.getByLabel("Ligar a venda sem humano neste canal").uncheck();
    await secao.getByRole("button", { name: "Salvar a venda sem humano" }).click();
    await expect(page.getByText("Venda sem humano desligada.")).toBeVisible();
    await expect(page.getByText("Venda sem humano · desligada")).toBeVisible();
  });
});
