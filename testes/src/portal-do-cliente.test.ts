/**
 * O acesso do cliente ao portal (M11-07, decisão 0110): a configuração (ligar pede o endereço da central), o convite
 * pela ficha (só pessoa, com e-mail, no alcance de quem pede), a entrada pelo link (uso único, vencido recusado), a
 * resposta igual para quem não tem acesso, o limite de links, o código pelo WhatsApp (5 erros matam o código), a
 * sessão própria do portal (a de uma empresa não vale na outra, sair e sair de todos), tirar o acesso (a sessão cai na
 * hora), o "vê tudo da organização" (o cliente não alcança outra organização), a troca de e-mail com código, o acesso
 * automático pelo chamado e a auditoria sem e-mail nem link.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { alcanceDoCliente, clienteDaSessao } from "@mago-os/nucleo/portal";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";

describe.skipIf(!bancoDisponivel)("acesso do cliente ao portal", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let app: pg.Pool;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  const C: Record<string, string> = {};
  const K: Record<string, string> = {};
  let ip = 0;
  const novoIp = () => {
    ip += 1;
    return `198.18.97.${ip}`;
  };

  async function entrar(email: string): Promise<string> {
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": novoIp() },
      payload: JSON.stringify({ email, password: SENHA }),
    });
    expect(r.statusCode, r.body).toBe(200);
    await dono.query(
      "update acesso.sessoes set dois_fatores_em = now(), dois_fatores_metodo = 'passkey' where pessoa_id = (select id from pessoas where email = $1)",
      [email],
    );
    await dono.query(
      "insert into acesso.passkeys (pessoa_id, chave_publica, credencial_id, tipo_aparelho) select id, 'c', $1, 'multiDevice' from pessoas where email = $1 on conflict do nothing",
      [email],
    );
    return ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .join("; ");
  }

  const pedir = (metodo: "GET" | "POST", url: string, cookie: string, corpo?: unknown) =>
    api.app.inject({
      method: metodo,
      url,
      headers: { cookie, origin: SITE, ...(corpo ? { "content-type": "application/json" } : {}) },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });

  /** O pedido do cliente no portal: sem login da equipe, com o cookie do portal quando houver. */
  const doCliente = (
    metodo: "GET" | "POST",
    url: string,
    corpo?: unknown,
    o: { cookie?: string; origem?: string; de?: string } = {},
  ) =>
    api.app.inject({
      method: metodo,
      url,
      headers: {
        "x-forwarded-for": o.de ?? "203.0.113.7",
        origin: o.origem ?? SITE,
        ...(o.cookie ? { cookie: o.cookie } : {}),
        ...(corpo ? { "content-type": "application/json" } : {}),
      },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });

  async function pessoa(
    nome: string,
    email: string,
    empresa: string,
    perfil: "administrador" | "gestor_area" | "funcionario",
    area: string | null,
  ) {
    const p = await dono.query<{ id: string }>(
      "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
      [nome, email],
    );
    const id = p.rows[0]?.id as string;
    await dono.query(
      "insert into acesso.credenciais (pessoa_id, provedor, conta_no_provedor, senha) values ($1, 'credential', $2, $3)",
      [id, id, await embaralharSenha(SENHA)],
    );
    await dono.query(
      `insert into vinculos (empresa_id, pessoa_id, perfil, area, situacao, convidado_em, entrou_em)
         values ($1, $2, $3, $4, 'ativo', now(), now())`,
      [E[empresa], id, perfil, area],
    );
    return id;
  }

  async function contato(
    empresa: string,
    nome: string,
    o: { email?: string; telefone?: string; tipo?: "pessoa" | "organizacao" } = {},
  ) {
    const id = (
      await dono.query<{ id: string }>(
        "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, $2, $3, $4) returning id",
        [E[empresa], o.tipo ?? "pessoa", nome, empresa === "Um" ? P.ana : P.otto],
      )
    ).rows[0]?.id as string;
    if (o.email)
      await dono.query(
        `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
         values ($1, $2, 'email', $3, true)`,
        [E[empresa], id, o.email],
      );
    if (o.telefone)
      await dono.query(
        `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal, whatsapp)
         values ($1, $2, 'telefone', $3, true, true)`,
        [E[empresa], id, o.telefone],
      );
    return id;
  }

  /** Os e-mails mandados a um endereço, do mais novo ao mais antigo. */
  const emailsPara = (para: string) =>
    api.emails
      .filter((e) => e.tipo === "enviarAoContato")
      .map((e) => e.argumentos[0] as { para: string; assunto: string; html: string; text: string })
      .filter((e) => e.para === para)
      .reverse();
  const tokenDo = (e: { text: string } | undefined) => {
    const m = /\/portal\/[a-z0-9-]+\/entrar#([A-Za-z0-9_-]{43})/.exec(e?.text ?? "");
    if (!m?.[1]) throw new Error("sem link no e-mail");
    return m[1];
  };
  const cookieDe = (r: { headers: Record<string, unknown> }) => {
    const c = ([] as string[]).concat((r.headers["set-cookie"] as string | string[] | undefined) ?? []);
    const portal = c.find((x) => x.startsWith("mago_portal="));
    if (!portal) throw new Error("sem cookie do portal");
    return { bruto: portal, cookie: portal.split(";")[0] as string };
  };

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    app = new pg.Pool({ connectionString: banco.urlApp });
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const nome of ["Um", "Dois"]) {
      const e = await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [
        nome,
      ]);
      E[nome] = e.rows[0]?.id as string;
    }
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", "Um", "administrador", null);
    P.gil = await pessoa("Gil Gestor", "gil@teste.invalid", "Um", "gestor_area", "atendimento");
    P.vic = await pessoa("Vic Vendas", "vic@teste.invalid", "Um", "funcionario", "comercial");
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador", null);
    for (const k of ["ana", "gil", "vic", "otto"]) C[k] = await entrar(`${k}@teste.invalid`);
    K.clara = await contato("Um", "Clara Moura", { email: "clara@teste.invalid" });
    K.bruno = await contato("Um", "Bruno Lima", { email: "bruno@teste.invalid", telefone: "+5511990000002" });
    K.semEmail = await contato("Um", "Sem Email");
    K.acme = await contato("Um", "Acme", { tipo: "organizacao" });
    K.beta = await contato("Um", "Beta", { tipo: "organizacao" });
    K.davi = await contato("Um", "Davi Souza", { email: "davi@teste.invalid" });
    K.dora = await contato("Dois", "Dora Dois", { email: "dora@teste.invalid" });
    await dono.query(
      "insert into contatos_em_organizacoes (empresa_id, pessoa_id, organizacao_id) values ($1, $2, $3)",
      [E.Um, K.clara, K.acme],
    );
    await dono.query(
      "insert into contatos_em_organizacoes (empresa_id, pessoa_id, organizacao_id) values ($1, $2, $3)",
      [E.Um, K.davi, K.beta],
    );
  });

  afterAll(async () => {
    await api?.fechar();
    await app?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("configura: só quem configura o atendimento, e ligar pede o endereço da central", async () => {
    expect((await pedir("GET", "/atendimento/portal", C.vic as string)).statusCode).toBe(403);
    expect((await pedir("POST", "/atendimento/portal", C.vic as string, { ligado: true })).statusCode).toBe(
      403,
    );
    const semEndereco = await pedir("POST", "/atendimento/portal", C.ana as string, { ligado: true });
    expect(semEndereco.statusCode, semEndereco.body).toBe(400);
    expect(semEndereco.body).toContain("Central de ajuda");
    // A central desligada basta: o portal usa o endereço dela.
    expect(
      (await pedir("POST", "/atendimento/central", C.ana as string, { endereco: "loja-um" })).statusCode,
    ).toBe(200);
    expect((await doCliente("GET", "/publico/portal/loja-um")).statusCode).toBe(404);
    const ligado = await pedir("POST", "/atendimento/portal", C.ana as string, { ligado: true });
    expect(ligado.statusCode, ligado.body).toBe(200);
    expect(ligado.json()).toEqual({
      portal: {
        ligado: true,
        entradaPorWhatsapp: false,
        acessoAutomatico: false,
        mostraFaturas: false,
        mostraPropostas: false,
        mostraContratos: false,
        endereco: "loja-um",
      },
    });
    expect((await pedir("GET", "/atendimento/portal", C.gil as string)).json()).toMatchObject({
      portal: { ligado: true },
    });
    const pagina = await doCliente("GET", "/publico/portal/loja-um");
    expect(pagina.statusCode, pagina.body).toBe(200);
    expect(pagina.json()).toEqual({
      portal: {
        empresa: "Um",
        cor: "#4f46e5",
        temLogo: false,
        entradaPorWhatsapp: false,
        centralNoAr: false,
      },
    });
    // A outra empresa, com o portal dela.
    await pedir("POST", "/atendimento/central", C.otto as string, { endereco: "loja-dois" });
    expect((await pedir("POST", "/atendimento/portal", C.otto as string, { ligado: true })).statusCode).toBe(
      200,
    );
    expect((await doCliente("GET", "/publico/portal/nao-existe")).statusCode).toBe(404);
  });

  it("convida pela ficha: só pessoa com e-mail, no alcance de quem pede; o link entra uma vez só", async () => {
    const antes = await pedir("GET", `/contatos/${K.clara}/portal`, C.ana as string);
    expect(antes.json()).toEqual({ acesso: null, portalLigado: true, email: "clara@teste.invalid" });
    // Vic (vendas) não alcança a Clara: o contato não existe para ele.
    expect(
      (await pedir("POST", `/contatos/${K.clara}/portal/convidar`, C.vic as string, {})).statusCode,
    ).toBe(404);
    expect(
      (await pedir("POST", `/contatos/${K.clara}/portal/convidar`, C.otto as string, {})).statusCode,
    ).toBe(404);
    const org = await pedir("POST", `/contatos/${K.acme}/portal/convidar`, C.ana as string, {});
    expect(org.statusCode).toBe(400);
    expect(org.body).toContain("tipo pessoa");
    const sem = await pedir("POST", `/contatos/${K.semEmail}/portal/convidar`, C.ana as string, {});
    expect(sem.statusCode).toBe(400);
    expect(sem.body).toContain("não tem e-mail");

    const convite = await pedir("POST", `/contatos/${K.clara}/portal/convidar`, C.ana as string, {});
    expect(convite.statusCode, convite.body).toBe(200);
    expect(convite.json()).toMatchObject({
      acesso: { situacao: "ativo", origem: "convite", veTudoDaOrganizacao: false, ultimoAcessoEm: null },
    });
    const email = emailsPara("clara@teste.invalid")[0];
    expect(email?.assunto).toBe("Um: seu acesso ao portal");
    expect(email?.text).toContain("72 horas");
    expect(email?.text).not.toContain("—");
    const token = tokenDo(email);
    expect(email?.text).toContain(`${SITE}/portal/loja-um/entrar#${token}`);
    // O banco guarda só o resumo do link.
    const guardado = await dono.query(
      "select 1 from codigos_do_portal where segredo_hash = $1 or destino = $2",
      [token, token],
    );
    expect(guardado.rowCount).toBe(0);

    // O link de uma empresa não entra na outra.
    expect((await doCliente("POST", "/publico/portal/loja-dois/entrar", { token })).statusCode).toBe(400);
    // De fora do Mago OS, o POST nem acha o portal.
    expect(
      (
        await doCliente(
          "POST",
          "/publico/portal/loja-um/entrar",
          { token },
          { origem: "https://mal.invalid" },
        )
      ).statusCode,
    ).toBe(404);
    const entrou = await doCliente("POST", "/publico/portal/loja-um/entrar", { token });
    expect(entrou.statusCode, entrou.body).toBe(200);
    expect(entrou.json()).toEqual({
      cliente: {
        nome: "Clara Moura",
        email: "clara@teste.invalid",
        empresa: "Um",
        veTudoDaOrganizacao: false,
        organizacoes: [{ id: K.acme, nome: "Acme" }],
      },
    });
    const { bruto, cookie } = cookieDe(entrou);
    expect(bruto).toContain("Path=/api/publico/portal/loja-um");
    expect(bruto).toContain("HttpOnly");
    expect(bruto).toContain("SameSite=Strict");
    K.cookieClara = cookie;
    // O mesmo link não entra de novo.
    const deNovo = await doCliente("POST", "/publico/portal/loja-um/entrar", { token });
    expect(deNovo.statusCode).toBe(400);
    expect(deNovo.body).toContain("já foi usado");

    const eu = await doCliente("GET", "/publico/portal/loja-um/eu", undefined, { cookie });
    expect(eu.statusCode, eu.body).toBe(200);
    expect((await doCliente("GET", "/publico/portal/loja-um/eu")).statusCode).toBe(401);
    // A sessão de uma empresa não vale na outra, e a sessão do portal não é sessão da equipe.
    expect((await doCliente("GET", "/publico/portal/loja-dois/eu", undefined, { cookie })).statusCode).toBe(
      401,
    );
    expect((await pedir("GET", "/contatos", cookie)).statusCode).toBe(401);
    // Cliente do portal não é pessoa do sistema (não conta no plano).
    expect((await dono.query("select 1 from pessoas where email = 'clara@teste.invalid'")).rowCount).toBe(0);
    expect(
      (await pedir("GET", `/contatos/${K.clara}/portal`, C.ana as string)).json().acesso.ultimoAcessoEm,
    ).not.toBeNull();
  });

  it("pede o link por e-mail: resposta igual sem acesso, link vencido recusado e no máximo 3 a cada 15 minutos", async () => {
    const nada = await doCliente("POST", "/publico/portal/loja-um/link", { email: "ninguem@teste.invalid" });
    expect(nada.statusCode).toBe(200);
    const comAcesso = await doCliente("POST", "/publico/portal/loja-um/link", {
      email: " Clara@Teste.invalid ",
    });
    expect(comAcesso.statusCode).toBe(200);
    expect(comAcesso.json()).toEqual(nada.json());
    expect(emailsPara("ninguem@teste.invalid")).toHaveLength(0);
    // Na outra empresa, a Clara não tem acesso.
    await doCliente("POST", "/publico/portal/loja-dois/link", { email: "clara@teste.invalid" });
    const mandados = emailsPara("clara@teste.invalid");
    expect(mandados).toHaveLength(2);
    expect(mandados[0]?.text).toContain("15 minutos");
    // Vencido: não entra.
    const vencido = tokenDo(mandados[0]);
    await dono.query(
      "update codigos_do_portal set vale_ate = now() - interval '1 minute' where finalidade = 'entrar'",
    );
    expect((await doCliente("POST", "/publico/portal/loja-um/entrar", { token: vencido })).statusCode).toBe(
      400,
    );
    // O convite e um link nos últimos 15 minutos: mais um e chega ao limite, e o seguinte não sai.
    await doCliente("POST", "/publico/portal/loja-um/link", { email: "clara@teste.invalid" });
    await doCliente("POST", "/publico/portal/loja-um/link", { email: "clara@teste.invalid" });
    expect(emailsPara("clara@teste.invalid")).toHaveLength(3);
    await dono.query("update codigos_do_portal set criado_em = now() - interval '20 minutes'");
  });

  it("vê tudo da organização: desligado por padrão, e o cliente nunca alcança outra organização", async () => {
    const token = (K.cookieClara as string).split("=")[1] as string;
    const alcance = () =>
      comEmpresa(app, E.Um as string, async (c) => {
        const cliente = await clienteDaSessao(c, token);
        if (!cliente) throw new Error("sem sessão");
        return alcanceDoCliente(c, cliente);
      });
    expect(await alcance()).toEqual({ contatoId: K.clara, organizacoes: [] });
    const mudou = await pedir("POST", `/contatos/${K.clara}/portal`, C.ana as string, {
      veTudoDaOrganizacao: true,
    });
    expect(mudou.statusCode, mudou.body).toBe(200);
    expect(mudou.json().acesso.veTudoDaOrganizacao).toBe(true);
    // A Clara está só na Acme: a Beta (do Davi) não entra.
    expect(await alcance()).toEqual({ contatoId: K.clara, organizacoes: [K.acme] });
    expect(
      (await pedir("POST", `/contatos/${K.davi}/portal`, C.ana as string, { veTudoDaOrganizacao: true }))
        .statusCode,
    ).toBe(404);
  });

  it("troca o e-mail com o código mandado para o e-mail novo", async () => {
    const cookie = K.cookieClara as string;
    expect(
      (await doCliente("POST", "/publico/portal/loja-um/email", { email: "clara@teste.invalid" }, { cookie }))
        .statusCode,
    ).toBe(400);
    const pediu = await doCliente(
      "POST",
      "/publico/portal/loja-um/email",
      { email: "clara.nova@teste.invalid" },
      { cookie },
    );
    expect(pediu.statusCode, pediu.body).toBe(200);
    const email = emailsPara("clara.nova@teste.invalid")[0];
    const codigo = /Seu código: ([0-9]{6})/.exec(email?.text ?? "")?.[1] as string;
    expect(codigo).toMatch(/^[0-9]{6}$/);
    const errado = codigo === "000000" ? "111111" : "000000";
    expect(
      (await doCliente("POST", "/publico/portal/loja-um/email/confirmar", { codigo: errado }, { cookie }))
        .statusCode,
    ).toBe(400);
    const certo = await doCliente("POST", "/publico/portal/loja-um/email/confirmar", { codigo }, { cookie });
    expect(certo.statusCode, certo.body).toBe(200);
    expect(certo.json().cliente.email).toBe("clara.nova@teste.invalid");
    const emails = await dono.query<{ valor: string }>(
      "select valor from identificadores_de_contato where contato_id = $1 and tipo = 'email'",
      [K.clara],
    );
    expect(emails.rows.map((l) => l.valor)).toEqual(["clara.nova@teste.invalid"]);
    // O código não vale duas vezes, e o e-mail antigo não entra mais.
    expect(
      (await doCliente("POST", "/publico/portal/loja-um/email/confirmar", { codigo }, { cookie })).statusCode,
    ).toBe(400);
    const antes = emailsPara("clara@teste.invalid").length;
    await doCliente("POST", "/publico/portal/loja-um/link", { email: "clara@teste.invalid" });
    expect(emailsPara("clara@teste.invalid")).toHaveLength(antes);
  });

  it("sai deste aparelho ou de todos", async () => {
    const entrarPeloLink = async () => {
      await dono.query("update codigos_do_portal set criado_em = now() - interval '20 minutes'");
      await doCliente("POST", "/publico/portal/loja-um/link", { email: "clara.nova@teste.invalid" });
      const token = tokenDo(emailsPara("clara.nova@teste.invalid")[0]);
      return cookieDe(await doCliente("POST", "/publico/portal/loja-um/entrar", { token })).cookie;
    };
    const um = await entrarPeloLink();
    const dois = await entrarPeloLink();
    const saiu = await doCliente("POST", "/publico/portal/loja-um/sair", undefined, { cookie: um });
    expect(saiu.statusCode).toBe(200);
    expect(String(saiu.headers["set-cookie"])).toContain("Max-Age=0");
    expect((await doCliente("GET", "/publico/portal/loja-um/eu", undefined, { cookie: um })).statusCode).toBe(
      401,
    );
    expect(
      (await doCliente("GET", "/publico/portal/loja-um/eu", undefined, { cookie: dois })).statusCode,
    ).toBe(200);
    expect(
      (await doCliente("POST", "/publico/portal/loja-um/sair-de-todos", undefined, { cookie: dois }))
        .statusCode,
    ).toBe(200);
    for (const c of [dois, K.cookieClara as string])
      expect(
        (await doCliente("GET", "/publico/portal/loja-um/eu", undefined, { cookie: c })).statusCode,
      ).toBe(401);
    K.cookieClara = await entrarPeloLink();
  });

  it("entra pelo WhatsApp com o código: só com a opção ligada, e 5 erros matam o código", async () => {
    expect(
      (await doCliente("POST", "/publico/portal/loja-um/codigo", { telefone: "+5511990000002" })).statusCode,
    ).toBe(400);
    await pedir("POST", "/atendimento/portal", C.ana as string, { entradaPorWhatsapp: true });
    const canal = (
      await dono.query<{ id: string }>(
        `insert into canais_de_contato (empresa_id, provedor, nome, identificador, situacao, criado_por)
         values ($1, 'evolution', 'WhatsApp da loja', '+5511990000009', 'conectado', $2) returning id`,
        [E.Um, P.ana],
      )
    ).rows[0]?.id as string;
    await dono.query(
      `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador)
       values ($1, $2, $3, '+5511990000002')`,
      [E.Um, canal, K.bruno],
    );
    // Sem acesso, a resposta é a mesma e nada sai.
    const sem = await doCliente("POST", "/publico/portal/loja-um/codigo", { telefone: "+5511990000002" });
    expect(sem.statusCode).toBe(200);
    expect((await dono.query("select 1 from mensagens_com_contatos where autor = 'sistema'")).rowCount).toBe(
      0,
    );
    expect(
      (await pedir("POST", `/contatos/${K.bruno}/portal/convidar`, C.ana as string, {})).statusCode,
    ).toBe(200);
    const pedirCodigo = async () => {
      expect(
        (await doCliente("POST", "/publico/portal/loja-um/codigo", { telefone: "+5511990000002" }))
          .statusCode,
      ).toBe(200);
      const m = await dono.query<{ texto: string; texto_para_o_contato: string }>(
        "select texto, texto_para_o_contato from mensagens_com_contatos where autor = 'sistema' order by id desc limit 1",
      );
      // A equipe vê o código escondido; só o contato recebe o código.
      expect(m.rows[0]?.texto).toContain("******");
      return /([0-9]{6})/.exec(m.rows[0]?.texto_para_o_contato ?? "")?.[1] as string;
    };
    const primeiro = await pedirCodigo();
    const errado = primeiro === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i += 1)
      expect(
        (
          await doCliente("POST", "/publico/portal/loja-um/entrar", {
            telefone: "+5511990000002",
            codigo: errado,
          })
        ).statusCode,
      ).toBe(400);
    expect(
      (
        await doCliente("POST", "/publico/portal/loja-um/entrar", {
          telefone: "+5511990000002",
          codigo: primeiro,
        })
      ).statusCode,
    ).toBe(400);
    const segundo = await pedirCodigo();
    const entrou = await doCliente("POST", "/publico/portal/loja-um/entrar", {
      telefone: "+5511990000002",
      codigo: segundo,
    });
    expect(entrou.statusCode, entrou.body).toBe(200);
    expect(entrou.json().cliente.nome).toBe("Bruno Lima");
  });

  it("tirar o acesso derruba a sessão na hora; convidar de novo devolve o acesso", async () => {
    const cookie = K.cookieClara as string;
    expect((await doCliente("GET", "/publico/portal/loja-um/eu", undefined, { cookie })).statusCode).toBe(
      200,
    );
    expect((await pedir("POST", `/contatos/${K.clara}/portal/tirar`, C.vic as string)).statusCode).toBe(404);
    const tirou = await pedir("POST", `/contatos/${K.clara}/portal/tirar`, C.ana as string);
    expect(tirou.statusCode, tirou.body).toBe(200);
    expect(tirou.json().acesso).toMatchObject({ situacao: "tirado" });
    expect((await doCliente("GET", "/publico/portal/loja-um/eu", undefined, { cookie })).statusCode).toBe(
      401,
    );
    const antes = emailsPara("clara.nova@teste.invalid").length;
    await doCliente("POST", "/publico/portal/loja-um/link", { email: "clara.nova@teste.invalid" });
    expect(emailsPara("clara.nova@teste.invalid")).toHaveLength(antes);
    const deNovo = await pedir("POST", `/contatos/${K.clara}/portal/convidar`, C.ana as string, {});
    expect(deNovo.statusCode, deNovo.body).toBe(200);
    expect(deNovo.json().acesso).toMatchObject({ situacao: "ativo", tiradoEm: null });
    const token = tokenDo(emailsPara("clara.nova@teste.invalid")[0]);
    expect((await doCliente("POST", "/publico/portal/loja-um/entrar", { token })).statusCode).toBe(200);
  });

  it("acesso automático: o contato (pessoa) do chamado novo ganha o acesso; o tirado não volta sozinho", async () => {
    const chamado = (contatoId: string) =>
      pedir("POST", "/atendimento/chamados", C.ana as string, {
        titulo: "Preciso de ajuda",
        contatoId,
        responsavelPessoaId: P.ana,
      });
    expect((await chamado(K.davi as string)).statusCode).toBe(201);
    // Desligado: nada.
    expect((await pedir("GET", `/contatos/${K.davi}/portal`, C.ana as string)).json().acesso).toBeNull();
    await pedir("POST", "/atendimento/portal", C.ana as string, { acessoAutomatico: true });
    expect((await chamado(K.davi as string)).statusCode).toBe(201);
    expect((await pedir("GET", `/contatos/${K.davi}/portal`, C.ana as string)).json().acesso).toMatchObject({
      situacao: "ativo",
      origem: "chamado",
    });
    // Organização não ganha; o acesso tirado continua tirado.
    expect((await chamado(K.acme as string)).statusCode).toBe(201);
    expect(
      (await dono.query("select 1 from acessos_ao_portal where contato_id = $1", [K.acme])).rowCount,
    ).toBe(0);
    await pedir("POST", `/contatos/${K.davi}/portal/tirar`, C.ana as string);
    expect((await chamado(K.davi as string)).statusCode).toBe(201);
    expect((await pedir("GET", `/contatos/${K.davi}/portal`, C.ana as string)).json().acesso.situacao).toBe(
      "tirado",
    );
    // Nenhum e-mail sai pelo acesso automático.
    expect(emailsPara("davi@teste.invalid")).toHaveLength(0);
    // A outra empresa: sem acesso automático, o contato dela não ganha nada.
    expect(
      (
        await pedir("POST", "/atendimento/chamados", C.otto as string, {
          titulo: "Ajuda",
          contatoId: K.dora,
          responsavelPessoaId: P.otto,
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (await dono.query("select 1 from acessos_ao_portal where contato_id = $1", [K.dora])).rowCount,
    ).toBe(0);
  });

  it("audita sem e-mail, link nem código", async () => {
    const r = await dono.query<{ acao: string; detalhes: unknown }>(
      "select acao, detalhes from auditoria.eventos where acao like 'portal.%' order by sequencia",
    );
    const acoes = new Set(r.rows.map((l) => l.acao));
    for (const a of [
      "portal.configurou",
      "portal.convidou",
      "portal.entrou",
      "portal.mudou_acesso",
      "portal.trocou_email",
      "portal.saiu",
      "portal.tirou_acesso",
    ])
      expect(acoes.has(a), a).toBe(true);
    const texto = JSON.stringify(r.rows.map((l) => l.detalhes));
    expect(texto).not.toContain("@teste.invalid");
    expect(texto).not.toMatch(/[A-Za-z0-9_-]{43}/);
  });
});
