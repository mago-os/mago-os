/**
 * Os projetos do cliente no portal (M11-09, decisão 0112): o que não foi marcado não aparece (projeto, lista, tarefa,
 * subtarefa, descrição, comentários da equipe), o alcance (contato do projeto; com "vê tudo", a organização; nunca outro
 * cliente nem outra empresa), a entrega para aprovar (só com a tarefa visível e os anexos dela), aprovar com código,
 * pedir ajuste (a tarefa volta para o responsável), o aviso de prazo sem resposta (regra 13) e a conversa com o cliente.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { avisarEntregasSemResposta } from "@mago-os/nucleo/portal";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

describe.skipIf(!bancoDisponivel)("projetos do cliente no portal", () => {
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

  const doCliente = (
    metodo: "GET" | "POST",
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

  const emailsPara = (email: string) =>
    api.emails
      .filter((x) => x.tipo === "enviarAoContato")
      .map((x) => x.argumentos[0] as { para: string; text: string; assunto: string })
      .filter((x) => x.para === email);
  const ultimoCodigo = (email: string) =>
    /código: ([0-9]{6})/.exec(emailsPara(email).at(-1)?.text ?? "")?.[1];
  const avisos = async (pessoaId: string, tipo: string) =>
    (
      await dono.query<{ texto: string; link: string }>(
        "select texto, link from avisos where pessoa_id = $1 and tipo = $2 order by criado_em",
        [pessoaId, tipo],
      )
    ).rows;
  const portal = (metodo: "GET" | "POST", caminho: string, cookie: string | undefined, corpo?: unknown) =>
    doCliente(metodo, `/publico/portal/loja-um${caminho}`, cookie, corpo);

  async function tarefa(titulo: string, extra: Record<string, unknown> = {}) {
    const r = await pedir("POST", "/tarefas", C.ana as string, {
      titulo,
      descricao: "SEGREDO INTERNO da equipe",
      projetoId: K.projeto,
      listaId: K.lista,
      responsavel: { tipo: "pessoa", pessoaId: P.gil },
      ...extra,
    });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().id as string;
  }
  async function anexo(tarefaId: string, nome: string, situacao = "disponivel") {
    return (
      await dono.query<{ id: string }>(
        `insert into anexos (empresa_id, tarefa_id, nome, tipo, tamanho, situacao, caminho, enviado_por_pessoa_id,
                             verificado_em)
         values ($1, $2, $3, 'application/pdf', 100, $4, $5, $6, now()) returning id`,
        [E.Um, tarefaId, nome, situacao, `${E.Um}/anexos/${nome}`, P.ana],
      )
    ).rows[0]?.id as string;
  }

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
    P.gil = await pessoa("Gil Gestor", "gil@teste.invalid", "Um", "gestor_area", "operacao");
    P.fabi = await pessoa("Fabi Func", "fabi@teste.invalid", "Um", "funcionario", "operacao");
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador", null);
    for (const k of ["ana", "gil", "fabi", "otto"]) C[k] = await entrar(`${k}@teste.invalid`);
    K.clara = await contato("Um", "Clara Moura", { email: "clara@teste.invalid" });
    K.davi = await contato("Um", "Davi Souza", { email: "davi@teste.invalid" });
    K.bia = await contato("Um", "Bia Fora", { email: "bia@teste.invalid" });
    K.acme = await contato("Um", "Acme", { tipo: "organizacao" });
    K.dora = await contato("Dois", "Dora Dois", { email: "dora@teste.invalid" });
    await dono.query(
      "insert into contatos_em_organizacoes (empresa_id, pessoa_id, organizacao_id) values ($1, $2, $3)",
      [E.Um, K.davi, K.acme],
    );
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
    S.bia = await noPortal(C.ana as string, K.bia as string, "bia@teste.invalid", "loja-um");
    S.dora = await noPortal(C.otto as string, K.dora as string, "dora@teste.invalid", "loja-dois");

    const espaco = (
      await dono.query<{ id: string }>(
        "insert into espacos (empresa_id, nome) values ($1, 'Clientes') returning id",
        [E.Um],
      )
    ).rows[0]?.id;
    const p = await pedir("POST", "/projetos", C.ana as string, {
      espacoId: espaco,
      nome: "Site novo",
      membros: [{ tipo: "pessoa", pessoaId: P.gil }],
    });
    expect(p.statusCode, p.body).toBe(201);
    K.projeto = p.json().id ?? p.json().projeto?.id;
    const contatos = await pedir("POST", `/projetos/${K.projeto}/contatos`, C.ana as string, {
      contatos: [K.clara, K.acme],
    });
    expect(contatos.statusCode, contatos.body).toBe(200);
    for (const [k, nome] of [
      ["lista", "Criação"],
      ["listaOculta", "Interno"],
    ] as const) {
      const l = await pedir("POST", `/projetos/${K.projeto}/listas`, C.ana as string, { nome });
      expect(l.statusCode, l.body).toBe(201);
      K[k] = l.json().id;
    }
    K.tarefa = await tarefa("Layout da home");
    K.oculta = await tarefa("Orçamento interno");
    K.naListaOculta = await tarefa("Reunião interna", { listaId: K.listaOculta });
    K.sub = await tarefa("Ajustar cores", {
      tarefaMaeId: K.tarefa,
      projetoId: undefined,
      listaId: undefined,
    });
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("o que não foi marcado não aparece, e a equipe vê o que o cliente vê", async () => {
    expect((await portal("GET", "/projetos", S.clara)).json()).toEqual({ projetos: [] });
    expect((await portal("GET", `/tarefas/${K.tarefa}`, S.clara)).statusCode).toBe(404);
    const antes = await pedir("GET", `/tarefas/${K.tarefa}/portal`, C.gil as string);
    expect(antes.statusCode, antes.body).toBe(200);
    expect(antes.json()).toMatchObject({ visivel: false, motivo: expect.stringContaining("projeto") });
    // A pedir aprovação, recusa: a tarefa ainda não está visível.
    const cedo = await pedir("POST", `/tarefas/${K.tarefa}/entregas`, C.gil as string, { anexoIds: [] });
    expect(cedo.statusCode, cedo.body).toBe(400);

    // Só quem edita o projeto marca: a funcionária que nem é membro não acha.
    const semPoder = await pedir("POST", `/projetos/${K.projeto}/portal`, C.fabi as string, {
      projeto: true,
    });
    expect([403, 404]).toContain(semPoder.statusCode);
    const marcou = await pedir("POST", `/projetos/${K.projeto}/portal`, C.ana as string, {
      projeto: true,
      listas: [{ id: K.lista, visivel: true }],
      tarefas: [
        { id: K.tarefa, visivel: true },
        { id: K.naListaOculta, visivel: true },
      ],
    });
    expect(marcou.statusCode, marcou.body).toBe(200);
    const v = marcou.json() as {
      portalLigado: boolean;
      contatos: { id: string; temAcesso: boolean }[];
      tarefas: { id: string; visivel: boolean }[];
    };
    expect(v.portalLigado).toBe(true);
    expect(v.contatos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: K.clara, temAcesso: true }),
        expect.objectContaining({ id: K.acme, temAcesso: true }),
      ]),
    );
    // A subtarefa nem aparece na lista do que se marca.
    expect(v.tarefas.map((t) => t.id)).not.toContain(K.sub);
    // Outra empresa não acha o projeto.
    expect((await pedir("GET", `/projetos/${K.projeto}/portal`, C.otto as string)).statusCode).toBe(404);

    const lista = (await portal("GET", "/projetos", S.clara)).json() as {
      projetos: { id: string; tarefas: number }[];
    };
    expect(lista.projetos).toEqual([
      expect.objectContaining({ id: K.projeto, nome: "Site novo", tarefas: 1 }),
    ]);
    const aberto = await portal("GET", `/projetos/${K.projeto}`, S.clara);
    expect(aberto.statusCode, aberto.body).toBe(200);
    expect(aberto.json().etapas).toEqual([
      {
        id: K.lista,
        nome: "Criação",
        tarefas: [expect.objectContaining({ id: K.tarefa, titulo: "Layout da home", situacao: "a_fazer" })],
      },
    ]);
    expect(aberto.body).not.toContain("SEGREDO");
    expect(aberto.body).not.toContain("Orçamento interno");
    expect(aberto.body).not.toContain("Reunião interna");
    for (const id of [K.oculta, K.naListaOculta, K.sub])
      expect((await portal("GET", `/tarefas/${id}`, S.clara)).statusCode).toBe(404);
    const t = await portal("GET", `/tarefas/${K.tarefa}`, S.clara);
    expect(t.statusCode, t.body).toBe(200);
    expect(t.body).not.toContain("SEGREDO");
    expect(t.body).not.toContain("Gil");
  });

  it("o alcance: contato do projeto, a organização com 'vê tudo'; nunca outro cliente nem outra empresa", async () => {
    expect((await portal("GET", "/projetos", S.davi)).json().projetos).toHaveLength(1);
    expect((await portal("GET", `/tarefas/${K.tarefa}`, S.davi)).statusCode).toBe(200);
    expect((await portal("GET", "/projetos", S.bia)).json()).toEqual({ projetos: [] });
    expect((await portal("GET", `/projetos/${K.projeto}`, S.bia)).statusCode).toBe(404);
    expect((await portal("GET", `/tarefas/${K.tarefa}`, S.bia)).statusCode).toBe(404);
    // A sessão de outra empresa não vale neste portal, e o portal dela não acha a tarefa.
    expect((await portal("GET", "/projetos", S.dora)).statusCode).toBe(401);
    expect((await doCliente("GET", `/publico/portal/loja-dois/tarefas/${K.tarefa}`, S.dora)).statusCode).toBe(
      404,
    );
  });

  it("pede a aprovação com os anexos da tarefa, e o cliente vê, baixa só a entrega e recebe o e-mail", async () => {
    const pdf = await anexo(K.tarefa as string, "home.pdf");
    const rascunho = await anexo(K.tarefa as string, "rascunho.pdf");
    const deOutra = await anexo(K.oculta as string, "outro.pdf");
    const preso = await anexo(K.tarefa as string, "virus.pdf", "bloqueado");
    for (const ids of [[deOutra], [preso]]) {
      const r = await pedir("POST", `/tarefas/${K.tarefa}/entregas`, C.gil as string, { anexoIds: ids });
      expect(r.statusCode, r.body).toBe(400);
    }
    const r = await pedir("POST", `/tarefas/${K.tarefa}/entregas`, C.gil as string, {
      anexoIds: [pdf],
      mensagem: "Segue a primeira versão da home.",
      diasParaResponder: 3,
    });
    expect(r.statusCode, r.body).toBe(201);
    K.entrega = r.json().entrega.id;
    expect(r.json()).toMatchObject({ emails: 2, entrega: { situacao: "pendente", diasParaResponder: 3 } });
    const email = emailsPara("clara@teste.invalid").at(-1);
    expect(email?.text).toContain(`${SITE}/portal/loja-um/tarefas/${K.tarefa}`);
    expect(email?.text).toContain("Segue a primeira versão da home.");
    expect(emailsPara("bia@teste.invalid").some((x) => x.text.includes("entrega"))).toBe(false);
    // Uma pendente por tarefa.
    const outra = await pedir("POST", `/tarefas/${K.tarefa}/entregas`, C.gil as string, { anexoIds: [] });
    expect(outra.statusCode).toBe(400);

    const inicio = (await portal("GET", "/inicio", S.clara)).json().inicio;
    expect(inicio).toMatchObject({
      temProjetos: true,
      entregasParaAprovar: [
        { id: K.entrega, tarefaId: K.tarefa, tarefa: "Layout da home", projeto: "Site novo" },
      ],
    });
    expect((await portal("GET", "/inicio", S.bia)).json().inicio).toMatchObject({
      temProjetos: false,
      entregasParaAprovar: [],
    });
    const t = (await portal("GET", `/tarefas/${K.tarefa}`, S.clara)).json();
    expect(t.entregas).toEqual([
      expect.objectContaining({
        id: K.entrega,
        situacao: "pendente",
        anexos: [expect.objectContaining({ id: pdf })],
      }),
    ]);
    expect((await portal("GET", `/tarefas/${K.tarefa}/anexos/${pdf}`, S.clara)).statusCode).toBe(302);
    expect((await portal("GET", `/tarefas/${K.tarefa}/anexos/${rascunho}`, S.clara)).statusCode).toBe(404);
    expect((await portal("GET", `/tarefas/${K.tarefa}/anexos/${pdf}`, S.bia)).statusCode).toBe(404);
  });

  it("aprova só com o código certo, e quem cuida da tarefa é avisado", async () => {
    const semCodigo = await portal("POST", `/entregas/${K.entrega}/aprovar`, S.clara, { codigo: "000000" });
    expect(semCodigo.statusCode).toBe(400);
    // Outro cliente nem acha a entrega.
    expect((await portal("POST", `/entregas/${K.entrega}/codigo`, S.bia, {})).statusCode).toBe(404);
    const pediu = await portal("POST", `/entregas/${K.entrega}/codigo`, S.clara, {});
    expect(pediu.statusCode, pediu.body).toBe(200);
    const codigo = ultimoCodigo("clara@teste.invalid") as string;
    expect(codigo).toMatch(/^[0-9]{6}$/);
    const errado = codigo === "111111" ? "222222" : "111111";
    expect(
      (await portal("POST", `/entregas/${K.entrega}/aprovar`, S.clara, { codigo: errado })).statusCode,
    ).toBe(400);
    // O código vale só na sessão de quem pediu.
    expect((await portal("POST", `/entregas/${K.entrega}/aprovar`, S.davi, { codigo })).statusCode).toBe(400);
    const ok = await portal("POST", `/entregas/${K.entrega}/aprovar`, S.clara, {
      codigo,
      comentario: "Ficou ótimo.",
    });
    expect(ok.statusCode, ok.body).toBe(200);
    // De novo, já não há o que aprovar.
    expect((await portal("POST", `/entregas/${K.entrega}/aprovar`, S.clara, { codigo })).statusCode).toBe(
      404,
    );
    expect(await avisos(P.gil as string, "entrega_aprovada")).toEqual([
      { texto: 'Clara Moura aprovou a entrega da tarefa "Layout da home".', link: `/tarefas/${K.tarefa}` },
    ]);
    const equipe = (await pedir("GET", `/tarefas/${K.tarefa}/portal`, C.gil as string)).json();
    expect(equipe.entregas[0]).toMatchObject({
      situacao: "aprovada",
      comentario: "Ficou ótimo.",
      decididaPor: { lado: "cliente", nome: "Clara Moura" },
    });
    expect(equipe.comentarios.at(-1)).toMatchObject({
      autor: { lado: "cliente" },
      texto: "Aprovei a entrega. Ficou ótimo.",
    });
    const auditoria = await dono.query(
      "select 1 from auditoria.eventos where acao = 'portal.aprovou_entrega'",
    );
    expect(auditoria.rowCount).toBe(1);
  });

  it("pedir ajuste volta a tarefa concluída para o responsável, com o aviso", async () => {
    await dono.query("update tarefas set status = 'concluida', encerrada_em = now() where id = $1", [
      K.tarefa,
    ]);
    const r = await pedir("POST", `/tarefas/${K.tarefa}/entregas`, C.gil as string, { anexoIds: [] });
    expect(r.statusCode, r.body).toBe(201);
    const entrega = r.json().entrega.id as string;
    expect((await portal("POST", `/entregas/${entrega}/ajuste`, S.clara, {})).statusCode).toBe(400);
    const ajuste = await portal("POST", `/entregas/${entrega}/ajuste`, S.clara, {
      comentario: "Troque a foto do topo.",
    });
    expect(ajuste.statusCode, ajuste.body).toBe(200);
    const t = await dono.query<{ status: string; encerrada_em: Date | null }>(
      "select status, encerrada_em from tarefas where id = $1",
      [K.tarefa],
    );
    expect(t.rows[0]).toEqual({ status: "a_fazer", encerrada_em: null });
    expect((await avisos(P.gil as string, "ajuste_pedido"))[0]?.texto).toContain("pediu ajuste");
    const cliente = (await portal("GET", `/tarefas/${K.tarefa}`, S.clara)).json();
    expect(cliente.entregas[0]).toMatchObject({ situacao: "ajuste", comentario: "Troque a foto do topo." });
    // A equipe cancela a pendente; a cancelada some do portal.
    const nova = await pedir("POST", `/tarefas/${K.tarefa}/entregas`, C.gil as string, { anexoIds: [] });
    const id = nova.json().entrega.id as string;
    expect(
      (await pedir("POST", `/tarefas/${K.tarefa}/entregas/${id}/cancelar`, C.gil as string)).statusCode,
    ).toBe(200);
    const depois = (await portal("GET", `/tarefas/${K.tarefa}`, S.clara)).json();
    expect(depois.entregas.map((e: { id: string }) => e.id)).not.toContain(id);
  });

  it("sem resposta no prazo, avisa uma vez quem cuida; sem o responsável, quem pediu", async () => {
    const r = await pedir("POST", `/tarefas/${K.tarefa}/entregas`, C.gil as string, { anexoIds: [] });
    expect(r.statusCode, r.body).toBe(201);
    await dono.query(
      "update entregas_para_aprovar set responder_ate = now() - interval '1 minute' where id = $1",
      [r.json().entrega.id],
    );
    expect(await avisarEntregasSemResposta(api.poolApp)).toBe(1);
    expect(await avisarEntregasSemResposta(api.poolApp)).toBe(0);
    expect((await avisos(P.gil as string, "entrega_sem_resposta"))[0]?.texto).toContain("não respondeu");

    // A tarefa sem responsável: o aviso vai para quem pediu (a Ana).
    const solta = await tarefa("Logo", { responsavel: null });
    await pedir("POST", `/projetos/${K.projeto}/portal`, C.ana as string, {
      tarefas: [{ id: solta, visivel: true }],
    });
    const r2 = await pedir("POST", `/tarefas/${solta}/entregas`, C.ana as string, { anexoIds: [] });
    expect(r2.statusCode, r2.body).toBe(201);
    await dono.query(
      "update entregas_para_aprovar set responder_ate = now() - interval '1 minute' where id = $1",
      [r2.json().entrega.id],
    );
    expect(await avisarEntregasSemResposta(api.poolApp)).toBe(1);
    expect((await avisos(P.ana as string, "entrega_sem_resposta"))[0]?.link).toBe(`/tarefas/${solta}`);
  });

  it("a conversa com o cliente: separada dos comentários da equipe, com o aviso", async () => {
    const interno = await pedir("POST", `/tarefas/${K.tarefa}/comentarios`, C.gil as string, {
      texto: "NOTA INTERNA: cliente é difícil",
    });
    expect(interno.statusCode, interno.body).toBeLessThan(300);
    const daEquipe = await pedir("POST", `/tarefas/${K.tarefa}/portal/comentarios`, C.gil as string, {
      texto: "Vamos mandar a versão nova amanhã.",
    });
    expect(daEquipe.statusCode, daEquipe.body).toBe(200);
    const c = await portal("POST", `/tarefas/${K.tarefa}/comentarios`, S.clara, {
      texto: "Combinado, obrigada!",
    });
    expect(c.statusCode, c.body).toBe(200);
    expect(c.body).not.toContain("NOTA INTERNA");
    expect(c.json().comentarios.slice(-2)).toEqual([
      expect.objectContaining({
        autor: { lado: "equipe", nome: "Gil Gestor" },
        texto: "Vamos mandar a versão nova amanhã.",
      }),
      expect.objectContaining({
        autor: { lado: "cliente", nome: "Clara Moura" },
        texto: "Combinado, obrigada!",
      }),
    ]);
    // Um aviso a cada 5 minutos por tarefa, e outro cliente não comenta.
    await portal("POST", `/tarefas/${K.tarefa}/comentarios`, S.clara, { texto: "Mais uma coisa." });
    expect(await avisos(P.gil as string, "comentario_do_cliente")).toHaveLength(1);
    expect(
      (await portal("POST", `/tarefas/${K.tarefa}/comentarios`, S.bia, { texto: "Oi" })).statusCode,
    ).toBe(404);
  });
});
