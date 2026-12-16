/**
 * A central de ajuda pública (M11-06, decisão 0109): o endereço (reservado, em uso, ligar sem endereço), só o publicado
 * na página pública, na busca e para os agentes, o isolamento pelo endereço, o "isto ajudou?" (um voto por endereço de
 * internet), o "não achei" (o chamado com dono, o contato achado pelo e-mail, o campo escondido e o limite) e o agente
 * que sugere artigo a partir de um chamado resolvido (rascunho e aviso a quem cuida, regra 13).
 */
import { type EmailDaEmpresaAoContato, embaralharSenha } from "@mago-os/nucleo/acesso";
import { executarFerramentaDoAtendimento, quemOlhaChamados } from "@mago-os/nucleo/atendimento";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { consultarBase, parteDoDocumento } from "@mago-os/nucleo/conhecimento";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { quemOlhaContatos } from "@mago-os/nucleo/contatos";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { enviarEmailsAosContatos } from "@mago-os/nucleo/financeiro";
import { catalogoDeModulos, permissoesNaEmpresa } from "@mago-os/nucleo/permissoes";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

describe.skipIf(!bancoDisponivel)("central de ajuda pública", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let app: pg.Pool;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  const C: Record<string, string> = {};
  const K: Record<string, string> = {};
  let ip = 0;

  async function entrar(email: string): Promise<string> {
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.96.${ip}` },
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

  const pedir = (metodo: "GET" | "POST" | "DELETE", url: string, cookie: string, corpo?: unknown) =>
    api.app.inject({
      method: metodo,
      url,
      headers: { cookie, origin: SITE, ...(corpo ? { "content-type": "application/json" } : {}) },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });

  /** O pedido da página pública: sem login, de um endereço de internet. */
  const publico = (metodo: "GET" | "POST", url: string, de: string, corpo?: unknown) =>
    api.app.inject({
      method: metodo,
      url,
      headers: { "x-forwarded-for": de, ...(corpo ? { "content-type": "application/json" } : {}) },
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

  async function contexto() {
    const permissoes = await permissoesNaEmpresa(app, P.gil as string, E.Um as string, catalogoDeModulos());
    if (!permissoes) throw new Error("sem permissões");
    return {
      poolApp: app,
      empresaId: E.Um as string,
      agenteId: K.agente as string,
      autorId: P.gil as string,
      olham: (acao: "ver" | "criar" | "editar" | "aprovar") => [
        quemOlhaChamados(permissoes, P.gil as string, acao),
      ],
      olhamContatos: [quemOlhaContatos(permissoes, P.gil as string, "ver")],
      origem: { canal: "painel" as const, ip: null, aparelho: null },
      rastreio: null,
      detalhes: {},
      log: { error() {}, warn() {} },
      externo: false,
      urlPublica: SITE,
    };
  }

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
    P.mia = await pessoa("Mia Membro", "mia@teste.invalid", "Um", "funcionario", "atendimento");
    P.vic = await pessoa("Vic Vendas", "vic@teste.invalid", "Um", "funcionario", "comercial");
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador", null);
    for (const k of ["ana", "gil", "mia", "vic", "otto"]) C[k] = await entrar(`${k}@teste.invalid`);
    K.clara = (
      await dono.query<{ id: string }>(
        "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Clara Moura', $2) returning id",
        [E.Um, P.ana],
      )
    ).rows[0]?.id as string;
    await dono.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
       values ($1, $2, 'email', 'clara@teste.invalid', true)`,
      [E.Um, K.clara],
    );
    K.agente = (
      await dono.query<{ id: string }>(
        `insert into agentes (empresa_id, nome, responsavel_id, tipo, papel)
         values ($1, 'Suporte', $2, 'interno', 'atendimento') returning id`,
        [E.Um, P.gil],
      )
    ).rows[0]?.id as string;
  });

  afterAll(async () => {
    await api?.fechar();
    await app?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("configura o endereço: só quem configura, sem reservado, sem repetido e sem ligar sem endereço", async () => {
    expect(
      (await pedir("POST", "/atendimento/central", C.mia as string, { endereco: "loja-um" })).statusCode,
    ).toBe(403);
    expect((await pedir("GET", "/atendimento/central", C.vic as string)).statusCode).toBe(403);
    const semEndereco = await pedir("POST", "/atendimento/central", C.ana as string, { ligada: true });
    expect(semEndereco.statusCode, semEndereco.body).toBe(400);
    expect(
      (await pedir("POST", "/atendimento/central", C.ana as string, { endereco: "ajuda" })).statusCode,
    ).toBe(400);
    expect(
      (await pedir("POST", "/atendimento/central", C.ana as string, { endereco: "loja--um" })).statusCode,
    ).toBe(400);
    const salva = await pedir("POST", "/atendimento/central", C.ana as string, {
      endereco: "loja-um",
      titulo: "Ajuda da Um",
    });
    expect(salva.statusCode, salva.body).toBe(200);
    expect((salva.json() as { configuracao: { ligada: boolean } }).configuracao.ligada).toBe(false);
    const repetido = await pedir("POST", "/atendimento/central", C.otto as string, { endereco: "loja-um" });
    expect(repetido.statusCode, repetido.body).toBe(400);
    expect(repetido.body).toContain("já está em uso");
    // Desligada, a página pública não existe.
    expect((await publico("GET", "/publico/ajuda/loja-um", "203.0.113.1")).statusCode).toBe(404);
    expect(
      (await pedir("POST", "/atendimento/central", C.ana as string, { ligada: true, cor: "#112233" }))
        .statusCode,
    ).toBe(200);
    expect(
      (await pedir("POST", "/atendimento/central", C.otto as string, { endereco: "loja-dois", ligada: true }))
        .statusCode,
    ).toBe(200);
    const pagina = await publico("GET", "/publico/ajuda/loja-um", "203.0.113.1");
    expect(pagina.statusCode, pagina.body).toBe(200);
    expect(pagina.json()).toMatchObject({
      central: { endereco: "loja-um", titulo: "Ajuda da Um", cor: "#112233", categorias: [] },
    });
  });

  it("só o publicado aparece na página pública, na busca e para os agentes", async () => {
    const assunto = await pedir("POST", "/atendimento/central/categorias", C.gil as string, {
      nome: "Conta",
    });
    expect(assunto.statusCode, assunto.body).toBe(201);
    K.categoria = (assunto.json() as { categoria: { id: string } }).categoria.id;
    // Quem é do atendimento escreve o rascunho; publicar é de quem configura.
    const criado = await pedir("POST", "/atendimento/central/artigos", C.mia as string, {
      titulo: "Como trocar a senha",
      // O texto começa por um subtítulo e não repete o título: a busca por "trocar senha" acha o artigo pelo título.
      texto: "## No aplicativo\n\nAbra o perfil e toque em **Segurança**.",
      categoriaId: K.categoria,
    });
    expect(criado.statusCode, criado.body).toBe(201);
    const artigo = (criado.json() as { artigo: { id: string; situacao: string; escritoPor: { id: string } } })
      .artigo;
    expect(artigo.situacao).toBe("rascunho");
    expect(artigo.escritoPor.id).toBe(P.mia);
    K.artigo = artigo.id;
    const imagem = await pedir("POST", `/atendimento/central/artigos/${K.artigo}/imagens`, C.mia as string, {
      nome: "tela.png",
      arquivo: PNG,
    });
    expect(imagem.statusCode, imagem.body).toBe(201);
    K.imagem = (imagem.json() as { imagem: { id: string } }).imagem.id;
    expect(
      (
        await pedir("POST", `/atendimento/central/artigos/${K.artigo}/imagens`, C.mia as string, {
          nome: "falso.png",
          arquivo: Buffer.from("não é imagem").toString("base64"),
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await pedir("POST", `/atendimento/central/artigos/${K.artigo}/publicar`, C.mia as string)).statusCode,
    ).toBe(403);

    // Em rascunho: nada na página, na busca, no artigo, na imagem nem para os agentes.
    const pagina = await publico("GET", "/publico/ajuda/loja-um", "203.0.113.2");
    expect((pagina.json() as { central: { categorias: unknown[] } }).central.categorias).toEqual([]);
    const busca = await publico("GET", "/publico/ajuda/loja-um/busca?q=trocar%20senha", "203.0.113.2");
    expect(busca.json()).toEqual({ artigos: [] });
    expect(
      (await publico("GET", `/publico/ajuda/loja-um/artigos/${K.artigo}`, "203.0.113.2")).statusCode,
    ).toBe(404);
    expect(
      (await publico("GET", `/publico/ajuda/loja-um/imagens/${K.imagem}`, "203.0.113.2")).statusCode,
    ).toBe(404);
    const antes = await comEmpresa(app, E.Um as string, (c) =>
      consultarBase(c, K.agente as string, "trocar senha"),
    );
    expect(antes).toEqual([]);

    const publicado = await pedir(
      "POST",
      `/atendimento/central/artigos/${K.artigo}/publicar`,
      C.gil as string,
    );
    expect(publicado.statusCode, publicado.body).toBe(200);
    expect((publicado.json() as { artigo: { situacao: string } }).artigo.situacao).toBe("publicado");
    // No ar, só quem publica muda o texto ou põe imagem.
    const mudou = await pedir("POST", `/atendimento/central/artigos/${K.artigo}`, C.mia as string, {
      texto: "Outro texto",
    });
    expect(mudou.statusCode, mudou.body).toBe(400);
    expect(mudou.body).toContain("só quem publica");
    expect(
      (
        await pedir("POST", `/atendimento/central/artigos/${K.artigo}/imagens`, C.mia as string, {
          nome: "outra.png",
          arquivo: PNG,
        })
      ).statusCode,
    ).toBe(400);
    const pergunta = await pedir("POST", "/atendimento/central/artigos", C.gil as string, {
      titulo: "Vocês emitem nota fiscal?",
      texto: "Sim, a nota sai no e-mail em até 24 horas.",
      tipo: "pergunta",
    });
    K.pergunta = (pergunta.json() as { artigo: { id: string } }).artigo.id;
    await pedir("POST", `/atendimento/central/artigos/${K.pergunta}/publicar`, C.gil as string);

    const depois = (await publico("GET", "/publico/ajuda/loja-um", "203.0.113.2")).json() as {
      central: { categorias: { id: string | null; artigos: { id: string; texto: string | null }[] }[] };
    };
    expect(depois.central.categorias.map((g) => g.id)).toEqual([K.categoria, null]);
    expect(depois.central.categorias[0]?.artigos).toEqual([
      expect.objectContaining({ id: K.artigo, texto: null }),
    ]);
    // A pergunta frequente vem com a resposta na própria página.
    expect(depois.central.categorias[1]?.artigos[0]?.texto).toContain("nota sai no e-mail");
    const achou = await publico("GET", "/publico/ajuda/loja-um/busca?q=trocar%20senha", "203.0.113.2");
    expect((achou.json() as { artigos: { id: string; trecho: string }[] }).artigos[0]).toMatchObject({
      id: K.artigo,
    });
    const lido = await publico("GET", `/publico/ajuda/loja-um/artigos/${K.artigo}`, "203.0.113.2");
    expect(lido.statusCode, lido.body).toBe(200);
    expect(lido.json()).toMatchObject({
      artigo: { titulo: "Como trocar a senha", categoria: { nome: "Conta" } },
    });
    expect(
      (await publico("GET", `/publico/ajuda/loja-um/imagens/${K.imagem}`, "203.0.113.2")).statusCode,
    ).toBe(302);
    const leituras = await dono.query<{ leituras: number }>(
      "select leituras from artigos_de_ajuda where id = $1",
      [K.artigo],
    );
    expect(leituras.rows[0]?.leituras).toBe(1);

    // Os agentes acham pela mesma busca da base de conhecimento e leem o artigo inteiro.
    const base = await comEmpresa(app, E.Um as string, (c) =>
      consultarBase(c, K.agente as string, "trocar senha"),
    );
    expect(base[0]).toMatchObject({
      documentoId: K.artigo,
      documento: "Central de ajuda: Como trocar a senha",
    });
    const inteiro = await comEmpresa(app, E.Um as string, (c) =>
      parteDoDocumento(c, K.agente as string, K.artigo as string),
    );
    expect(inteiro?.texto).toContain("toque em **Segurança**");
    const procura = await executarFerramentaDoAtendimento(await contexto(), "procurar_na_central", {
      pergunta: "trocar senha",
    });
    expect(procura.artigos).toEqual([
      expect.objectContaining({ id: K.artigo, link: `${SITE}/ajuda/loja-um/${K.artigo}` }),
    ]);

    // Volta para rascunho: some de tudo de novo.
    expect(
      (await pedir("POST", `/atendimento/central/artigos/${K.artigo}/despublicar`, C.gil as string))
        .statusCode,
    ).toBe(200);
    expect(
      (await publico("GET", "/publico/ajuda/loja-um/busca?q=trocar%20senha", "203.0.113.2")).json(),
    ).toEqual({ artigos: [] });
    expect(
      await comEmpresa(app, E.Um as string, (c) => consultarBase(c, K.agente as string, "trocar senha")),
    ).toEqual([]);
    await pedir("POST", `/atendimento/central/artigos/${K.artigo}/publicar`, C.gil as string);
  });

  it("isolamento: a outra empresa não acha nada da primeira, nem pelo endereço dela", async () => {
    expect(
      (await publico("GET", `/publico/ajuda/loja-dois/artigos/${K.artigo}`, "203.0.113.3")).statusCode,
    ).toBe(404);
    expect(
      (await publico("GET", `/publico/ajuda/loja-dois/imagens/${K.imagem}`, "203.0.113.3")).statusCode,
    ).toBe(404);
    expect(
      (await publico("GET", "/publico/ajuda/loja-dois/busca?q=trocar%20senha", "203.0.113.3")).json(),
    ).toEqual({ artigos: [] });
    expect(
      (await publico("GET", "/publico/ajuda/loja-dois", "203.0.113.3")).json() as {
        central: { categorias: [] };
      },
    ).toMatchObject({ central: { categorias: [] } });
    expect((await publico("GET", "/publico/ajuda/nao-existe", "203.0.113.3")).statusCode).toBe(404);
    expect(
      (await pedir("GET", `/atendimento/central/artigos/${K.artigo}`, C.otto as string)).statusCode,
    ).toBe(404);
    expect(
      (await pedir("POST", `/atendimento/central/artigos/${K.artigo}/despublicar`, C.otto as string))
        .statusCode,
    ).toBe(404);
    expect(
      (await pedir("DELETE", `/atendimento/central/artigos/${K.artigo}`, C.otto as string)).statusCode,
    ).toBe(404);
    expect(
      (await pedir("GET", `/atendimento/central/imagens/${K.imagem}`, C.otto as string)).statusCode,
    ).toBe(404);
    expect((await pedir("GET", `/atendimento/central/imagens/${K.imagem}`, C.mia as string)).statusCode).toBe(
      302,
    );
    const lista = await pedir("GET", "/atendimento/central/artigos", C.otto as string);
    expect((lista.json() as { artigos: unknown[] }).artigos).toEqual([]);
  });

  it("isto ajudou: um voto por endereço de internet e artigo", async () => {
    const votar = (de: string, ajudou: boolean, id = K.artigo) =>
      publico("POST", `/publico/ajuda/loja-um/artigos/${id}/voto`, de, { ajudou });
    expect((await votar("203.0.113.10", true)).json()).toEqual({ contou: true });
    expect((await votar("203.0.113.10", false)).json()).toEqual({ contou: false });
    expect((await votar("203.0.113.11", false)).json()).toEqual({ contou: true });
    // O artigo em rascunho ou de outra empresa não recebe voto.
    expect(
      (
        await publico("POST", `/publico/ajuda/loja-dois/artigos/${K.artigo}/voto`, "203.0.113.10", {
          ajudou: true,
        })
      ).statusCode,
    ).toBe(404);
    const r = await dono.query<{ ajudou: number; nao_ajudou: number }>(
      "select ajudou, nao_ajudou from artigos_de_ajuda where id = $1",
      [K.artigo],
    );
    expect(r.rows[0]).toEqual({ ajudou: 1, nao_ajudou: 1 });
    // O endereço de internet não fica guardado, só o resumo.
    const pedidos = await dono.query<{ ip_hash: string }>("select ip_hash from pedidos_da_central");
    expect(pedidos.rows.every((p) => /^[0-9a-f]{64}$/.test(p.ip_hash))).toBe(true);
  });

  it("não achei: abre o chamado com dono para o contato certo, com limite", async () => {
    const pedirAjuda = (de: string, corpo: Record<string, unknown>) =>
      publico("POST", "/publico/ajuda/loja-um/nao-achei", de, corpo);
    const semContato = await pedirAjuda("203.0.113.20", { nome: "Zé", mensagem: "Preciso de ajuda" });
    expect(semContato.statusCode, semContato.body).toBe(400);
    // O campo escondido preenchido (robô): parece que deu certo, mas nada abre.
    const robo = await pedirAjuda("203.0.113.20", {
      nome: "Robô",
      email: "robo@teste.invalid",
      mensagem: "Compre já",
      site: "http://spam.invalid",
    });
    expect(robo.statusCode).toBe(201);
    expect(robo.json()).toEqual({ numero: null });

    const daClara = await pedirAjuda("203.0.113.21", {
      nome: "Clara",
      email: "Clara@Teste.invalid",
      mensagem: "Não consigo trocar a senha\nO botão não aparece.",
      busca: "trocar senha",
    });
    expect(daClara.statusCode, daClara.body).toBe(201);
    const numero = (daClara.json() as { numero: number }).numero;
    const chamado = await dono.query<{
      contato_id: string;
      origem: string;
      titulo: string;
      descricao: string;
      responsavel_pessoa_id: string | null;
    }>(
      "select contato_id, origem, titulo, descricao, responsavel_pessoa_id from chamados where empresa_id = $1 and numero = $2",
      [E.Um, numero],
    );
    expect(chamado.rows[0]).toMatchObject({
      contato_id: K.clara,
      origem: "central",
      titulo: "Não consigo trocar a senha",
    });
    expect(chamado.rows[0]?.descricao).toContain('Busca na central de ajuda: "trocar senha"');
    // Nada sem dono: o chamado nasce com uma pessoa ativa da empresa.
    const dono13 = await dono.query(
      "select 1 from vinculos where empresa_id = $1 and pessoa_id = $2 and situacao = 'ativo'",
      [E.Um, chamado.rows[0]?.responsavel_pessoa_id],
    );
    expect(dono13.rowCount).toBe(1);
    // A confirmação por e-mail (decisão 0118): uma, ligada ao chamado, para o e-mail do contato, com o número e sem
    // nada do que o visitante escreveu.
    const confirmacao = await dono.query<{ para: string; assunto: string; texto: string }>(
      `select e.para, e.assunto, e.texto from emails_aos_contatos e join chamados ch on ch.id = e.chamado_id
        where e.empresa_id = $1 and e.tipo = 'confirmacao_do_chamado' and ch.numero = $2`,
      [E.Um, numero],
    );
    expect(confirmacao.rows).toHaveLength(1);
    expect(confirmacao.rows[0]).toMatchObject({
      para: "clara@teste.invalid",
      assunto: `Recebemos seu pedido (número ${numero})`,
    });
    expect(confirmacao.rows[0]?.texto).toContain(`O número dele é ${numero}.`);
    expect(confirmacao.rows[0]?.texto).not.toContain("trocar a senha");
    expect(confirmacao.rows[0]?.texto).not.toContain("botão");
    // A fila monta e manda o e-mail com a marca da empresa.
    const enviados: EmailDaEmpresaAoContato[] = [];
    await enviarEmailsAosContatos({
      poolApp: app,
      carteiro: {
        async enviarAoContato(e: EmailDaEmpresaAoContato) {
          enviados.push(e);
        },
      },
      deposito: null,
      linkDaProposta: (id) => `${SITE}/p/${id}`,
    });
    const mandado = enviados.find((e) => e.para === "clara@teste.invalid");
    expect(mandado?.assunto).toMatch(new RegExp(`: Recebemos seu pedido \\(número ${numero}\\)$`));
    expect(mandado?.text).toContain("Nossa equipe vai responder por este e-mail.");

    // Quem não é contato ainda vira contato, com o WhatsApp.
    const novo = await pedirAjuda("203.0.113.22", {
      nome: "Duda Nova",
      whatsapp: "+5511944443333",
      mensagem: "Quero saber do prazo de entrega",
    });
    expect(novo.statusCode, novo.body).toBe(201);
    const contato = await dono.query<{ nome: string; criado_por: string }>(
      `select k.nome, k.criado_por from contatos k join identificadores_de_contato i on i.contato_id = k.id
        where k.empresa_id = $1 and i.valor = '+5511944443333'`,
      [E.Um],
    );
    expect(contato.rows[0]).toEqual({ nome: "Duda Nova", criado_por: P.ana });
    // Só com WhatsApp, não há e-mail para confirmar.
    const semEmail = await dono.query(
      `select 1 from emails_aos_contatos e join chamados ch on ch.id = e.chamado_id
        where e.empresa_id = $1 and e.tipo = 'confirmacao_do_chamado' and ch.numero = $2`,
      [E.Um, (novo.json() as { numero: number }).numero],
    );
    expect(semEmail.rowCount).toBe(0);

    // O limite: 3 por endereço de internet numa hora.
    for (let i = 0; i < 2; i += 1)
      expect(
        (
          await pedirAjuda("203.0.113.21", {
            nome: "Clara",
            email: "clara@teste.invalid",
            mensagem: `De novo ${i}`,
          })
        ).statusCode,
      ).toBe(201);
    const demais = await pedirAjuda("203.0.113.21", {
      nome: "Clara",
      email: "clara@teste.invalid",
      mensagem: "Mais uma",
    });
    expect(demais.statusCode, demais.body).toBe(429);
    // A outra empresa não recebe nada.
    const naDois = await dono.query("select 1 from chamados where empresa_id = $1", [E.Dois]);
    expect(naDois.rowCount).toBe(0);
  });

  it("o agente sugere artigo de chamado resolvido: rascunho e aviso a quem cuida", async () => {
    const aberto = await pedir("POST", "/atendimento/chamados", C.gil as string, {
      titulo: "Erro ao trocar senha",
      contatoId: K.clara,
      responsavelPessoaId: P.mia,
    });
    expect(aberto.statusCode, aberto.body).toBe(201);
    K.chamado = (aberto.json() as { chamado: { id: string } }).chamado.id;
    const sugerir = async () =>
      executarFerramentaDoAtendimento(await contexto(), "sugerir_artigo", {
        chamadoId: K.chamado,
        titulo: "O botão de trocar senha não aparece",
        texto: "Atualize o aplicativo e abra Segurança de novo.",
      });
    await expect(sugerir()).rejects.toThrow("depois que o chamado estiver resolvido");
    expect(
      (await pedir("POST", `/atendimento/chamados/${K.chamado}`, C.gil as string, { situacao: "resolvido" }))
        .statusCode,
    ).toBe(200);
    const feito = await sugerir();
    const artigo = feito.artigo as {
      id: string;
      situacao: string;
      escritoPor: { tipo: string; id: string };
      sugeridoDoChamado: { id: string };
    };
    expect(artigo).toMatchObject({
      situacao: "rascunho",
      escritoPor: { tipo: "agente", id: K.agente },
      sugeridoDoChamado: { id: K.chamado },
    });
    const aviso = await dono.query<{ pessoa_id: string; link: string }>(
      "select pessoa_id, link from avisos where empresa_id = $1 and tipo = 'artigo_sugerido'",
      [E.Um],
    );
    expect(aviso.rows).toEqual([{ pessoa_id: P.mia, link: `/atendimento/central/artigos/${artigo.id}` }]);
    // O rascunho sugerido não aparece em lugar nenhum até uma pessoa publicar.
    expect(
      (await publico("GET", `/publico/ajuda/loja-um/artigos/${artigo.id}`, "203.0.113.30")).statusCode,
    ).toBe(404);
  });

  it("o balão do site mostra a busca da central só com a opção do canal e a central no ar", async () => {
    const loja = "https://www.loja-um.com.br";
    const criado = await pedir("POST", "/canais/site", C.ana as string, {
      nome: "Chat do site",
      dominios: [loja],
      politicaUrl: `${loja}/privacidade`,
    });
    expect(criado.statusCode, criado.body).toBe(201);
    const canal = (criado.json() as { canal: { id: string; chavePublica: string; mostrarCentral: boolean } })
      .canal;
    expect(canal.mostrarCentral).toBe(false);
    const balao = (url: string) =>
      api.app.inject({ method: "GET", url: `/balao/${canal.chavePublica}${url}` });
    // Sem a opção: o balão não mostra a busca e a rota da busca não existe para ele.
    expect((await balao("/configuracao")).json()).toMatchObject({ central: null });
    expect((await balao("/central?q=trocar%20senha")).statusCode).toBe(404);
    // A opção é só do balão do site.
    const zap = await dono.query<{ id: string }>(
      `insert into canais_de_contato (empresa_id, nome, provedor, situacao, identificador, criado_por)
       values ($1, 'Zap', 'evolution', 'conectado', '+5511990000001', $2) returning id`,
      [E.Um, P.ana],
    );
    expect(
      (await pedir("POST", `/canais/${zap.rows[0]?.id}`, C.ana as string, { mostrarCentral: true }))
        .statusCode,
    ).toBe(400);
    expect(
      (await pedir("POST", `/canais/${canal.id}`, C.ana as string, { mostrarCentral: true })).statusCode,
    ).toBe(200);
    expect((await balao("/configuracao")).json()).toMatchObject({
      central: { endereco: "loja-um", titulo: "Ajuda da Um" },
    });
    // Só o publicado, e nada de outra empresa nem de outro site.
    const achou = await balao("/central?q=trocar%20senha");
    expect(achou.statusCode, achou.body).toBe(200);
    expect((achou.json() as { artigos: { id: string }[] }).artigos.map((a) => a.id)).toEqual([K.artigo]);
    expect((await balao("/central?q=")).statusCode).toBe(400);
    expect(
      (
        await api.app.inject({
          method: "GET",
          url: `/balao/${canal.chavePublica}/central?q=senha`,
          headers: { origin: "https://outro-site.com.br" },
        })
      ).statusCode,
    ).toBe(404);
    // Com a central fora do ar, a busca some do balão.
    expect((await pedir("POST", "/atendimento/central", C.ana as string, { ligada: false })).statusCode).toBe(
      200,
    );
    expect((await balao("/configuracao")).json()).toMatchObject({ central: null });
    expect((await balao("/central?q=trocar%20senha")).statusCode).toBe(404);
    await pedir("POST", "/atendimento/central", C.ana as string, { ligada: true });
  });
});
