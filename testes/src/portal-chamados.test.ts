/**
 * Os chamados do cliente no portal (M11-08, decisão 0111): abrir (com a organização e o limite por hora), ver só o
 * que é público (sem notas, sem prioridade, sem detalhes de envio), o alcance (o dele; com "vê tudo da organização",
 * o da organização; nunca o de outro cliente nem o de outra empresa), responder (o responsável é avisado), confirmar
 * que resolveu, a mensagem num chamado encerrado abre outro, o anexo do cliente e o aviso ao cliente quando a equipe
 * responde pelo portal (e-mail com o link e, com WhatsApp, uma mensagem a cada 30 minutos; nada pela conversa ou
 * pelo e-mail, que já levam a resposta).
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

describe.skipIf(!bancoDisponivel)("chamados do cliente no portal", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  const C: Record<string, string> = {};
  const K: Record<string, string> = {};
  /** O cookie do portal de cada cliente. */
  const S: Record<string, string> = {};
  let ip = 0;
  const novoIp = () => {
    ip += 1;
    return `198.18.98.${ip}`;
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

  const pedir = (metodo: "GET" | "POST" | "DELETE", url: string, cookie: string, corpo?: unknown) =>
    api.app.inject({
      method: metodo,
      url,
      headers: { cookie, origin: SITE, ...(corpo ? { "content-type": "application/json" } : {}) },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });

  const doCliente = (
    metodo: "GET" | "POST" | "DELETE",
    url: string,
    cookie: string | undefined,
    corpo?: unknown,
    origem = SITE,
  ) =>
    api.app.inject({
      method: metodo,
      url,
      headers: {
        "x-forwarded-for": novoIp(),
        origin: origem,
        ...(cookie ? { cookie } : {}),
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
    const id = (
      await dono.query<{ id: string }>(
        "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
        [nome, email],
      )
    ).rows[0]?.id as string;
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

  /** Convida pela ficha e entra pelo link do e-mail; devolve o cookie do portal. */
  async function noPortal(admin: string, contatoId: string, email: string, endereco: string, veTudo = false) {
    const convite = await pedir("POST", `/contatos/${contatoId}/portal/convidar`, admin, {
      veTudoDaOrganizacao: veTudo,
    });
    expect(convite.statusCode, convite.body).toBe(200);
    const e = api.emails
      .filter((x) => x.tipo === "enviarAoContato")
      .map((x) => x.argumentos[0] as { para: string; text: string })
      .filter((x) => x.para === email)
      .at(-1);
    const token = /\/entrar#([A-Za-z0-9_-]{43})/.exec(e?.text ?? "")?.[1];
    const r = await doCliente("POST", `/publico/portal/${endereco}/entrar`, undefined, { token });
    expect(r.statusCode, r.body).toBe(200);
    const c = ([] as string[])
      .concat((r.headers["set-cookie"] as string | string[] | undefined) ?? [])
      .find((x) => x.startsWith("mago_portal="));
    return (c ?? "").split(";")[0] as string;
  }

  const abrir = (cookie: string, corpo: Record<string, unknown>, endereco = "loja-um") =>
    doCliente("POST", `/publico/portal/${endereco}/chamados`, cookie, corpo);
  const ver = (cookie: string, id: string, endereco = "loja-um") =>
    doCliente("GET", `/publico/portal/${endereco}/chamados/${id}`, cookie);

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const nome of ["Um", "Dois"]) {
      E[nome] = (
        await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [nome])
      ).rows[0]?.id as string;
    }
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", "Um", "administrador", null);
    P.gil = await pessoa("Gil Gestor", "gil@teste.invalid", "Um", "gestor_area", "atendimento");
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador", null);
    for (const k of ["ana", "gil", "otto"]) C[k] = await entrar(`${k}@teste.invalid`);
    K.clara = await contato("Um", "Clara Moura", { email: "clara@teste.invalid" });
    K.davi = await contato("Um", "Davi Souza", { email: "davi@teste.invalid" });
    K.bruno = await contato("Um", "Bruno Lima", { email: "bruno@teste.invalid", telefone: "+5511990000002" });
    K.acme = await contato("Um", "Acme", { tipo: "organizacao" });
    K.dora = await contato("Dois", "Dora Dois", { email: "dora@teste.invalid" });
    for (const k of ["clara", "davi"])
      await dono.query(
        "insert into contatos_em_organizacoes (empresa_id, pessoa_id, organizacao_id) values ($1, $2, $3)",
        [E.Um, K[k], K.acme],
      );
    // O WhatsApp do Bruno: uma conversa num canal conectado.
    const canal = (
      await dono.query<{ id: string }>(
        `insert into canais_de_contato (empresa_id, nome, provedor, situacao, identificador, criado_por, finalidade)
         values ($1, 'WhatsApp', 'evolution', 'conectado', '+5511900004444', $2, 'clientes') returning id`,
        [E.Um, P.ana],
      )
    ).rows[0]?.id as string;
    await dono.query(
      `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador)
       values ($1, $2, $3, '+5511990000002')`,
      [E.Um, canal, K.bruno],
    );
    const categoria = await pedir("POST", "/atendimento/categorias", C.ana as string, { nome: "Pedidos" });
    expect(categoria.statusCode, categoria.body).toBeLessThan(300);
    K.categoria =
      (categoria.json() as { categoria?: { id: string }; id?: string }).categoria?.id ??
      ((categoria.json() as { id: string }).id as string);

    for (const [admin, endereco] of [
      [C.ana, "loja-um"],
      [C.otto, "loja-dois"],
    ] as const) {
      expect((await pedir("POST", "/atendimento/central", admin as string, { endereco })).statusCode).toBe(
        200,
      );
      expect((await pedir("POST", "/atendimento/portal", admin as string, { ligado: true })).statusCode).toBe(
        200,
      );
    }
    S.clara = await noPortal(C.ana as string, K.clara as string, "clara@teste.invalid", "loja-um");
    S.davi = await noPortal(C.ana as string, K.davi as string, "davi@teste.invalid", "loja-um", true);
    S.bruno = await noPortal(C.ana as string, K.bruno as string, "bruno@teste.invalid", "loja-um");
    S.dora = await noPortal(C.otto as string, K.dora as string, "dora@teste.invalid", "loja-dois");
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("abre o chamado: com o assunto, na organização dele, e a equipe vê que veio do portal", async () => {
    const cats = await doCliente("GET", "/publico/portal/loja-um/categorias", S.clara);
    expect(cats.statusCode, cats.body).toBe(200);
    expect(cats.json()).toEqual({ categorias: [{ id: K.categoria, nome: "Pedidos", paiId: null }] });
    // Sem sessão, nada.
    expect((await doCliente("GET", "/publico/portal/loja-um/chamados", undefined)).statusCode).toBe(401);
    // De fora do Mago OS, o POST nem acha o portal.
    expect(
      (
        await doCliente(
          "POST",
          "/publico/portal/loja-um/chamados",
          S.clara,
          { titulo: "x", texto: "y" },
          "https://mal.invalid",
        )
      ).statusCode,
    ).toBe(404);
    const outra = await abrir(S.clara as string, { titulo: "Pedido", texto: "Oi", categoriaId: K.acme });
    expect(outra.statusCode).toBe(400);

    const r = await abrir(S.clara as string, {
      titulo: "Meu pedido não chegou",
      texto: "Comprei na semana passada e não chegou.",
      categoriaId: K.categoria,
    });
    expect(r.statusCode, r.body).toBe(201);
    const aberto = r.json() as {
      chamado: { id: string; situacao: string; contato: string; precisaDeVoce: boolean };
    };
    expect(aberto).toMatchObject({
      chamado: {
        titulo: "Meu pedido não chegou",
        situacao: "novo",
        contato: "Clara Moura",
        categoria: "Pedidos",
      },
      descricao: "Comprei na semana passada e não chegou.",
      acontecimentos: [{ tipo: "abriu", autor: { lado: "cliente", nome: "Clara Moura" } }],
      anexos: [],
    });
    K.chamado = aberto.chamado.id;
    const naEquipe = await pedir("GET", `/atendimento/chamados/${K.chamado}`, C.ana as string);
    expect(naEquipe.json()).toMatchObject({
      chamado: { origem: "portal", organizacao: { id: K.acme }, contato: { id: K.clara } },
    });
    // Na lista dela.
    const lista = await doCliente("GET", "/publico/portal/loja-um/chamados", S.clara);
    expect((lista.json() as { chamados: { id: string }[] }).chamados.map((x) => x.id)).toEqual([K.chamado]);
  });

  it("mostra só o que é público: nada de nota, prioridade ou detalhe de envio", async () => {
    const id = K.chamado as string;
    expect(
      (
        await pedir("POST", `/atendimento/chamados/${id}/escrever`, C.ana as string, {
          tipo: "nota",
          texto: "Segredo interno da equipe",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await pedir("POST", `/atendimento/chamados/${id}`, C.ana as string, { prioridade: "urgente" }))
        .statusCode,
    ).toBe(200);
    const resp = await pedir("POST", `/atendimento/chamados/${id}/escrever`, C.ana as string, {
      tipo: "resposta",
      texto: "Oi Clara, já estamos vendo com a transportadora.",
    });
    expect(resp.statusCode, resp.body).toBe(200);
    const visto = await ver(S.clara as string, id);
    expect(visto.statusCode, visto.body).toBe(200);
    expect(visto.body).not.toContain("Segredo interno");
    expect(visto.body).not.toContain("urgente");
    expect(visto.body).not.toContain("emailId");
    expect(visto.body).not.toContain(P.ana as string);
    const tipos = (
      visto.json() as { acontecimentos: { tipo: string; texto: string | null; autor: { lado: string } }[] }
    ).acontecimentos;
    expect(tipos.map((x) => x.tipo)).toEqual(["abriu", "resposta"]);
    expect(tipos[1]).toMatchObject({ autor: { lado: "equipe", nome: "Ana Admin" } });

    // O aviso por e-mail, com o link do chamado no portal; a Clara não tem WhatsApp.
    const emails = await dono.query<{ texto: string }>(
      "select texto from emails_aos_contatos where chamado_id = $1 and tipo = 'resposta_do_chamado'",
      [id],
    );
    expect(emails.rows).toHaveLength(1);
    expect(emails.rows[0]?.texto).toContain("já estamos vendo");
    expect(emails.rows[0]?.texto).toContain(`${SITE}/portal/loja-um/chamados/${id}`);
    expect(emails.rows[0]?.texto).not.toContain("—");
  });

  it("alcance: o de outro cliente e o de outra empresa não existem; com 'vê tudo', o da organização aparece", async () => {
    const id = K.chamado as string;
    expect((await ver(S.bruno as string, id)).statusCode).toBe(404);
    expect(
      (await doCliente("POST", `/publico/portal/loja-um/chamados/${id}/responder`, S.bruno, { texto: "Oi" }))
        .statusCode,
    ).toBe(404);
    expect(
      (await doCliente("POST", `/publico/portal/loja-um/chamados/${id}/encerrar`, S.bruno)).statusCode,
    ).toBe(404);
    expect(
      (
        await doCliente("POST", `/publico/portal/loja-um/chamados/${id}/anexos`, S.bruno, {
          nome: "a.png",
          tipo: "image/png",
          arquivo: PNG,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      ((await doCliente("GET", "/publico/portal/loja-um/chamados", S.bruno)).json() as { chamados: [] })
        .chamados,
    ).toEqual([]);
    // A sessão de uma empresa não vale na outra, e o chamado de uma não aparece na outra.
    expect((await ver(S.clara as string, id, "loja-dois")).statusCode).toBe(401);
    expect((await ver(S.dora as string, id, "loja-dois")).statusCode).toBe(404);
    // O Davi vê tudo da Acme: vê o chamado da Clara, que é da organização.
    const davi = await ver(S.davi as string, id);
    expect(davi.statusCode, davi.body).toBe(200);
    expect(davi.json()).toMatchObject({ chamado: { contato: "Clara Moura" } });
    // E responde com o nome dele.
    const r = await doCliente("POST", `/publico/portal/loja-um/chamados/${id}/responder`, S.davi, {
      texto: "Sou da Acme também, aguardo.",
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(
      (r.json() as { acontecimentos: { tipo: string; autor: { nome: string } }[] }).acontecimentos.at(-1),
    ).toMatchObject({ tipo: "mensagem", autor: { lado: "cliente", nome: "Davi Souza" } });
  });

  it("responde, a equipe resolve, o cliente confirma, e a mensagem depois abre outro chamado", async () => {
    const id = K.chamado as string;
    const r = await doCliente("POST", `/publico/portal/loja-um/chamados/${id}/responder`, S.clara, {
      texto: "Alguma novidade?",
    });
    expect(r.statusCode, r.body).toBe(200);
    // O responsável recebe o aviso (sem repetir dentro de alguns minutos: a resposta do Davi já tinha avisado).
    const avisos = await dono.query<{ texto: string }>(
      "select texto from avisos where tipo = 'mensagem_no_chamado' and link = $1",
      [`/atendimento/chamados/${id}`],
    );
    expect(avisos.rows).toHaveLength(1);
    expect(avisos.rows[0]?.texto).toContain("pelo portal");

    expect(
      (await pedir("POST", `/atendimento/chamados/${id}`, C.ana as string, { situacao: "resolvido" }))
        .statusCode,
    ).toBe(200);
    const inicio = await doCliente("GET", "/publico/portal/loja-um/inicio", S.clara);
    expect(inicio.json()).toMatchObject({
      inicio: { esperandoVoce: [{ id, situacao: "resolvido", precisaDeVoce: true }] },
    });
    const fim = await doCliente("POST", `/publico/portal/loja-um/chamados/${id}/encerrar`, S.clara);
    expect(fim.statusCode, fim.body).toBe(200);
    expect(fim.json()).toMatchObject({ chamado: { situacao: "fechado", precisaDeVoce: false } });
    expect(
      (fim.json() as { acontecimentos: { tipo: string; situacao: string | null }[] }).acontecimentos
        .filter((x) => x.tipo === "situacao")
        .map((x) => x.situacao),
    ).toEqual(["resolvido", "fechado"]);
    expect(
      (await doCliente("POST", `/publico/portal/loja-um/chamados/${id}/encerrar`, S.clara)).statusCode,
    ).toBe(400);
    const naEquipe = await pedir("GET", `/atendimento/chamados/${id}`, C.ana as string);
    expect(naEquipe.json()).toMatchObject({ chamado: { situacao: "fechado" } });
    // Escrever num chamado encerrado abre outro, ligado ao anterior.
    const depois = await doCliente("POST", `/publico/portal/loja-um/chamados/${id}/responder`, S.clara, {
      texto: "Chegou quebrado!",
    });
    expect(depois.statusCode, depois.body).toBe(200);
    const novo = depois.json() as { chamado: { id: string; situacao: string } };
    expect(novo.chamado.id).not.toBe(id);
    K.novo = novo.chamado.id;
  });

  it("o cliente anexa no chamado dele; o encerrado não recebe anexo", async () => {
    const id = K.novo as string;
    const r = await doCliente("POST", `/publico/portal/loja-um/chamados/${id}/anexos`, S.clara, {
      nome: "foto.png",
      tipo: "image/png",
      arquivo: PNG,
    });
    expect(r.statusCode, r.body).toBe(201);
    const feito = r.json() as { anexos: { id: string; nome: string }[]; acontecimentos: { tipo: string }[] };
    expect(feito.anexos).toMatchObject([{ nome: "foto.png" }]);
    expect(feito.acontecimentos.at(-1)).toMatchObject({ tipo: "anexo", anexo: { nome: "foto.png" } });
    const gravado = await dono.query("select 1 from anexos_de_chamado where enviado_por_contato_id = $1", [
      K.clara,
    ]);
    expect(gravado.rowCount).toBe(1);
    const baixar = await doCliente(
      "GET",
      `/publico/portal/loja-um/chamados/${id}/anexos/${feito.anexos[0]?.id}`,
      S.clara,
    );
    expect(baixar.statusCode).toBe(302);
    expect(
      (
        await doCliente(
          "GET",
          `/publico/portal/loja-um/chamados/${id}/anexos/${feito.anexos[0]?.id}`,
          S.bruno,
        )
      ).statusCode,
    ).toBe(404);
    const fechado = await doCliente("POST", `/publico/portal/loja-um/chamados/${K.chamado}/anexos`, S.clara, {
      nome: "foto.png",
      tipo: "image/png",
      arquivo: PNG,
    });
    expect(fechado.statusCode).toBe(400);
  });

  it("o cliente apaga só o anexo que ele mandou; o da equipe fica", async () => {
    const id = K.novo as string;
    const base = `/publico/portal/loja-um/chamados/${id}`;
    const mandado = await doCliente("POST", `${base}/anexos`, S.clara, {
      nome: "apagar.png",
      tipo: "image/png",
      arquivo: PNG,
    });
    const minha = (mandado.json().anexos as { id: string; nome: string }[]).find(
      (a) => a.nome === "apagar.png",
    )?.id as string;
    expect(
      (mandado.json().acontecimentos as { anexo: { id: string; meu?: boolean } | null }[]).find(
        (a) => a.anexo?.id === minha,
      )?.anexo?.meu,
    ).toBe(true);
    const daEquipe = (
      await pedir("POST", `/atendimento/chamados/${id}/anexos`, C.ana as string, {
        nome: "da-equipe.png",
        tipo: "image/png",
        arquivo: PNG,
      })
    )
      .json()
      .anexos.find((a: { nome: string }) => a.nome === "da-equipe.png").id as string;
    const recusa = await doCliente("DELETE", `${base}/anexos/${daEquipe}`, S.clara);
    expect(recusa.statusCode, recusa.body).toBe(400);
    expect((await doCliente("DELETE", `${base}/anexos/${minha}`, S.bruno)).statusCode).toBe(404);
    // A sessão do portal de outra empresa não vale aqui.
    expect((await doCliente("DELETE", `${base}/anexos/${minha}`, S.dora)).statusCode).toBe(401);
    expect((await doCliente("DELETE", `${base}/anexos/${minha}`, undefined)).statusCode).toBe(401);
    const r = await doCliente("DELETE", `${base}/anexos/${minha}`, S.clara);
    expect(r.statusCode, r.body).toBe(200);
    const feito = r.json() as { anexos: { id: string }[]; acontecimentos: { tipo: string }[] };
    expect(feito.anexos.some((a) => a.id === minha)).toBe(false);
    expect(feito.anexos.some((a) => a.id === daEquipe)).toBe(true);
    expect(feito.acontecimentos.at(-1)).toMatchObject({ tipo: "anexo_apagado" });
  });

  it("avisa pelo WhatsApp quem tem conversa, uma vez a cada 30 minutos; a resposta por e-mail não avisa de novo", async () => {
    const r = await abrir(S.bruno as string, {
      titulo: "Troca de tamanho",
      texto: "Quero trocar o tamanho.",
    });
    expect(r.statusCode, r.body).toBe(201);
    const id = (r.json() as { chamado: { id: string } }).chamado.id;
    // Sem assunto, a organização fica vazia (o Bruno não está em nenhuma).
    const naEquipe = await pedir("GET", `/atendimento/chamados/${id}`, C.ana as string);
    expect(naEquipe.json()).toMatchObject({ chamado: { organizacao: null } });
    for (const texto of ["Pode mandar de volta.", "Esqueci: use a etiqueta."])
      expect(
        (
          await pedir("POST", `/atendimento/chamados/${id}/escrever`, C.ana as string, {
            tipo: "resposta",
            texto,
          })
        ).statusCode,
      ).toBe(200);
    const zap = await dono.query<{ texto_para_o_contato: string }>(
      `select texto_para_o_contato from mensagens_com_contatos m
         join conversas_com_contatos c on c.id = m.conversa_id where c.contato_id = $1 and m.autor = 'sistema'
          and m.texto_para_o_contato like '%respondeu o seu chamado%'`,
      [K.bruno],
    );
    expect(zap.rows).toHaveLength(1);
    expect(zap.rows[0]?.texto_para_o_contato).toContain(`${SITE}/portal/loja-um/chamados/${id}`);
    const antes = await dono.query("select 1 from emails_aos_contatos where chamado_id = $1", [id]);
    expect(antes.rowCount).toBe(2);
    // Pelo e-mail: o e-mail é a própria resposta (sem o link do portal e sem outro aviso).
    expect(
      (
        await pedir("POST", `/atendimento/chamados/${id}/escrever`, C.ana as string, {
          tipo: "resposta",
          texto: "Por e-mail.",
          canal: "email",
        })
      ).statusCode,
    ).toBe(200);
    const pelos = await dono.query<{ texto: string }>(
      "select texto from emails_aos_contatos where chamado_id = $1 order by criado_em desc limit 1",
      [id],
    );
    expect(pelos.rows[0]?.texto).toBe("Por e-mail.");
  });

  it("limita os chamados abertos por hora", async () => {
    for (let i = 0; i < 8; i++) {
      const r = await abrir(S.clara as string, { titulo: `Pedido ${i}`, texto: "Mais um." });
      expect(r.statusCode, r.body).toBe(201);
    }
    const demais = await abrir(S.clara as string, { titulo: "Pedido 11", texto: "Mais um." });
    expect(demais.statusCode).toBe(400);
    expect(demais.body).toContain("muitos chamados");
  });
});
