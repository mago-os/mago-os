/**
 * A ficha do chamado (M11-03, decisão 0104): a resposta vai pelo canal escolhido (a conversa ligada, o e-mail do
 * contato ou só o chamado, para o portal), a resposta por e-mail que falha avisa o responsável (regra 13), as
 * respostas prontas por categoria com os campos trocados, juntar e dividir chamados, a tarefa criada a partir do
 * chamado e os filtros novos da lista.
 */
import type { EmailDaEmpresaAoContato } from "@mago-os/nucleo/acesso";
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { enviarEmailsAosContatos } from "@mago-os/nucleo/financeiro";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";

interface ChamadoVisto {
  id: string;
  numero: number;
  situacao: string;
  responsavel: { id: string };
  conversaIds: string[];
  juntadoEm: { id: string; numero: number } | null;
  divididoDe: { id: string; numero: number } | null;
  vinculos: Record<string, string | null>;
}

describe.skipIf(!bancoDisponivel)("atendimento: a ficha do chamado", () => {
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
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.95.${ip}` },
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

  const abrir = async (cookie: string, corpo: Record<string, unknown>): Promise<ChamadoVisto> => {
    const r = await pedir("POST", "/atendimento/chamados", cookie, { contatoId: K.clara, ...corpo });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().chamado;
  };
  const ver = async (id: string, cookie = C.gil as string) => {
    const r = await pedir("GET", `/atendimento/chamados/${id}`, cookie);
    expect(r.statusCode, r.body).toBe(200);
    return r.json() as {
      chamado: ChamadoVisto;
      acontecimentos: { tipo: string; texto: string | null; detalhes: Record<string, unknown> }[];
      ondeResponder: { conversas: { id: string; aberta: boolean }[]; email: string | null };
      tarefas: { id: string; titulo: string; responsavel: { id: string } | null }[];
    };
  };

  const enviados: EmailDaEmpresaAoContato[] = [];
  let recusar = false;
  const rodarEmails = (agora = new Date()) =>
    enviarEmailsAosContatos(
      {
        poolApp: app,
        carteiro: {
          async enviarAoContato(e: EmailDaEmpresaAoContato) {
            if (recusar) throw new Error("recusado");
            enviados.push(e);
          },
        },
        deposito: null,
        linkDaProposta: (id) => `${SITE}/p/${id}`,
      },
      agora,
    );

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    app = new pg.Pool({ connectionString: banco.urlApp });
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const nome of ["Clínica Um", "Dois"]) {
      const e = await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [
        nome,
      ]);
      E[nome === "Clínica Um" ? "Um" : nome] = e.rows[0]?.id as string;
    }
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", "Um", "administrador", null);
    P.gil = await pessoa("Gil Gestor", "gil@teste.invalid", "Um", "gestor_area", "atendimento");
    P.mia = await pessoa("Mia Membro", "mia@teste.invalid", "Um", "funcionario", "atendimento");
    P.rui = await pessoa("Rui Membro", "rui@teste.invalid", "Um", "funcionario", "atendimento");
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador", null);
    for (const k of ["ana", "gil", "mia", "rui", "otto"]) C[k] = await entrar(`${k}@teste.invalid`);
    for (const [k, nome, empresa] of [
      ["clara", "Clara Moura Lima", "Um"],
      ["beto", "Beto Sem Email", "Um"],
      ["outra", "Contato da Dois", "Dois"],
    ] as const)
      K[k] = (
        await dono.query<{ id: string }>(
          "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', $2, $3) returning id",
          [E[empresa], nome, empresa === "Um" ? P.ana : P.otto],
        )
      ).rows[0]?.id as string;
    await dono.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
       values ($1, $2, 'email', 'clara@cliente.invalid', true)`,
      [E.Um, K.clara],
    );
    for (const [k, nome, numero, conversa] of [
      ["conversa", "WhatsApp do suporte", "+5511900004444", "+5511966668888"],
      ["conversa2", "WhatsApp do comercial", "+5511900005555", "+5511966669999"],
    ] as const) {
      const canal = (
        await dono.query<{ id: string }>(
          `insert into canais_de_contato (empresa_id, nome, provedor, situacao, identificador, criado_por, finalidade)
           values ($1, $2, 'evolution', 'conectado', $3, $4, 'clientes') returning id`,
          [E.Um, nome, numero, P.ana],
        )
      ).rows[0]?.id as string;
      K[k] = (
        await dono.query<{ id: string }>(
          `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador)
           values ($1, $2, $3, $4) returning id`,
          [E.Um, canal, K.clara, conversa],
        )
      ).rows[0]?.id as string;
    }
  });

  afterAll(async () => {
    await api?.fechar();
    await app?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("a resposta vai pela conversa ligada, com a entrega na linha do tempo", async () => {
    const ch = await abrir(C.gil as string, { titulo: "Não chega o boleto", conversaId: K.conversa });
    const visto = await ver(ch.id);
    expect(visto.ondeResponder).toEqual({
      conversas: [{ id: K.conversa, canal: "WhatsApp do suporte", provedor: "evolution", aberta: true }],
      email: "cl***@cliente.invalid",
    });
    const r = await pedir("POST", `/atendimento/chamados/${ch.id}/escrever`, C.gil as string, {
      tipo: "resposta",
      texto: "Olá, Clara! Mandei o boleto de novo.",
      canal: "conversa",
    });
    expect(r.statusCode, r.body).toBe(200);
    const msg = await dono.query<{ id: string; texto: string; direcao: string; autor_pessoa_id: string }>(
      "select id, texto, direcao, autor_pessoa_id from mensagens_com_contatos where conversa_id = $1",
      [K.conversa],
    );
    expect(msg.rows).toEqual([
      {
        id: expect.any(String),
        texto: "Olá, Clara! Mandei o boleto de novo.",
        direcao: "saiu",
        autor_pessoa_id: P.gil,
      },
    ]);
    const depois = await ver(ch.id);
    const resposta = depois.acontecimentos.find((x) => x.tipo === "resposta");
    expect(resposta?.detalhes).toMatchObject({
      canal: "conversa",
      conversaId: K.conversa,
      mensagemId: msg.rows[0]?.id,
      entrega: expect.any(String),
    });
    // A conversa que não está ligada ao chamado não serve.
    const naoLigada = await pedir("POST", `/atendimento/chamados/${ch.id}/escrever`, C.gil as string, {
      tipo: "resposta",
      texto: "Por outra conversa",
      canal: "conversa",
      conversaId: K.conversa2,
    });
    expect(naoLigada.statusCode).toBe(400);
    expect(naoLigada.json().message).toMatch(/não está ligada/);
    // A conversa resolvida não recebe: reabra antes.
    await dono.query(
      "update conversas_com_contatos set situacao = 'resolvida', resolvida_em = now() where id = $1",
      [K.conversa],
    );
    const resolvida = await pedir("POST", `/atendimento/chamados/${ch.id}/escrever`, C.gil as string, {
      tipo: "resposta",
      texto: "Pela resolvida",
      canal: "conversa",
    });
    expect(resolvida.statusCode).toBe(400);
    await dono.query(
      "update conversas_com_contatos set situacao = 'esperando_equipe', resolvida_em = null where id = $1",
      [K.conversa],
    );
    // A nota interna não sai por canal nenhum.
    const nota = await pedir("POST", `/atendimento/chamados/${ch.id}/escrever`, C.gil as string, {
      tipo: "nota",
      texto: "interna",
      canal: "conversa",
    });
    expect(nota.statusCode).toBe(400);
  });

  it("a resposta por e-mail sai pela fila com o número do chamado; sem e-mail, recusa", async () => {
    const ch = await abrir(C.gil as string, { titulo: "Segunda via" });
    const r = await pedir("POST", `/atendimento/chamados/${ch.id}/escrever`, C.gil as string, {
      tipo: "resposta",
      texto: "Olá, Clara!\nSegue a segunda via.",
      canal: "email",
    });
    expect(r.statusCode, r.body).toBe(200);
    const email = await dono.query<{ tipo: string; para: string; assunto: string; lancamento_ids: string[] }>(
      "select tipo, para, assunto, lancamento_ids from emails_aos_contatos where chamado_id = $1",
      [ch.id],
    );
    expect(email.rows).toEqual([
      {
        tipo: "resposta_do_chamado",
        para: "clara@cliente.invalid",
        assunto: `Chamado Nº ${ch.numero}: Segunda via`,
        lancamento_ids: [],
      },
    ]);
    expect(await rodarEmails()).toEqual({ enviados: 1, falharam: 0 });
    expect(enviados.at(-1)).toMatchObject({
      para: "clara@cliente.invalid",
      assunto: `Clínica Um: Chamado Nº ${ch.numero}: Segunda via`,
    });
    expect(enviados.at(-1)?.text).toContain("Segue a segunda via.");
    const depois = await ver(ch.id);
    expect(depois.acontecimentos.find((x) => x.tipo === "resposta")?.detalhes).toMatchObject({
      canal: "email",
      entrega: "enviado",
    });

    const semEmail = await abrir(C.gil as string, { titulo: "Do Beto", contatoId: K.beto });
    expect((await ver(semEmail.id)).ondeResponder).toEqual({ conversas: [], email: null });
    const recusada = await pedir("POST", `/atendimento/chamados/${semEmail.id}/escrever`, C.gil as string, {
      tipo: "resposta",
      texto: "Oi",
      canal: "email",
    });
    expect(recusada.statusCode).toBe(400);
    expect(recusada.json().message).toMatch(/não tem e-mail/);
    // Sem canal (ou "portal"), a resposta fica só no chamado, para o portal.
    const portal = await pedir("POST", `/atendimento/chamados/${semEmail.id}/escrever`, C.gil as string, {
      tipo: "resposta",
      texto: "Fica no portal",
      canal: "portal",
    });
    expect(portal.statusCode, portal.body).toBe(200);
    expect((await ver(semEmail.id)).acontecimentos.find((x) => x.tipo === "resposta")?.detalhes).toEqual({
      canal: "portal",
    });
  });

  it("nada sem dono: a resposta por e-mail que não sai avisa o responsável pelo chamado", async () => {
    const ch = await abrir(C.gil as string, { titulo: "E-mail que não chega", responsavelPessoaId: P.mia });
    await pedir("POST", `/atendimento/chamados/${ch.id}/escrever`, C.mia as string, {
      tipo: "resposta",
      texto: "Respondendo",
      canal: "email",
    });
    recusar = true;
    const agora = new Date();
    await rodarEmails(agora);
    await rodarEmails(new Date(agora.getTime() + 11 * 60_000));
    expect(await rodarEmails(new Date(agora.getTime() + 22 * 60_000))).toEqual({ enviados: 0, falharam: 1 });
    recusar = false;
    const aviso = await dono.query<{ pessoa_id: string; texto: string; link: string }>(
      "select pessoa_id, texto, link from avisos where tipo = 'email_ao_cliente_falhou'",
    );
    expect(aviso.rows).toEqual([
      {
        pessoa_id: P.mia,
        texto: expect.stringMatching(/^A resposta por e-mail para clara@cliente\.invalid não saiu/),
        link: `/atendimento/chamados/${ch.id}`,
      },
    ]);
    expect((await ver(ch.id)).acontecimentos.find((x) => x.tipo === "resposta")?.detalhes).toMatchObject({
      entrega: "falhou",
    });
  });

  it("respostas prontas: o gestor cuida, a categoria vem primeiro e os campos são trocados", async () => {
    const categoria = (
      await pedir("POST", "/atendimento/categorias", C.gil as string, { nome: "Financeiro" })
    ).json().categoria.id as string;
    const sub = (
      await pedir("POST", "/atendimento/categorias", C.gil as string, { nome: "Boleto", paiId: categoria })
    ).json().categoria.id as string;
    expect(
      (
        await pedir("POST", "/atendimento/respostas-prontas", C.mia as string, {
          nome: "nao-pode",
          texto: "x",
        })
      ).statusCode,
    ).toBe(403);
    for (const [nome, texto, categoriaId] of [
      ["geral", "Olá, {primeiro_nome}. Aqui é {responsavel}, da {empresa}.", null],
      ["boleto", "O chamado #{numero} ({titulo}) foi resolvido. {campo_que_nao_existe}", categoria],
    ] as const) {
      const r = await pedir("POST", "/atendimento/respostas-prontas", C.gil as string, {
        nome,
        texto,
        categoriaId,
      });
      expect(r.statusCode, r.body).toBe(201);
    }
    const repetida = await pedir("POST", "/atendimento/respostas-prontas", C.gil as string, {
      nome: "geral",
      texto: "de novo",
    });
    expect(repetida.statusCode).toBe(400);
    const lista = await pedir("GET", "/atendimento/respostas-prontas", C.mia as string);
    expect(lista.json()).toMatchObject({ podeCuidar: false });
    expect(lista.json().respostas.map((x: { nome: string }) => x.nome)).toEqual(["boleto", "geral"]);
    // A mesma lista aparece na caixa das conversas (M8-04).
    const naCaixa = await pedir("GET", "/respostas-prontas", C.ana as string);
    expect(
      naCaixa
        .json()
        .respostas.map((x: { nome: string }) => x.nome)
        .sort(),
    ).toEqual(["boleto", "geral"]);

    const ch = await abrir(C.gil as string, { titulo: "Boleto vencido", categoriaId: sub });
    const r = await pedir("GET", `/atendimento/chamados/${ch.id}/respostas-prontas`, C.gil as string);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().respostas).toEqual([
      {
        id: expect.any(String),
        nome: "boleto",
        texto: `O chamado #${ch.numero} (Boleto vencido) foi resolvido. {campo_que_nao_existe}`,
        categoria: { id: categoria, nome: "Financeiro" },
      },
      {
        id: expect.any(String),
        nome: "geral",
        texto: "Olá, Clara. Aqui é Gil Gestor, da Clínica Um.",
        categoria: null,
      },
    ]);
    // A outra empresa não vê as respostas nem o chamado.
    expect((await pedir("GET", "/atendimento/respostas-prontas", C.otto as string)).json().respostas).toEqual(
      [],
    );
    expect(
      (await pedir("GET", `/atendimento/chamados/${ch.id}/respostas-prontas`, C.otto as string)).statusCode,
    ).toBe(404);
  });

  it("juntar: os repetidos do mesmo contato fecham e as conversas vêm para o principal", async () => {
    const principal = await abrir(C.gil as string, { titulo: "Não consigo entrar" });
    const repetido = await abrir(C.gil as string, {
      titulo: "Não consigo entrar (de novo)",
      conversaId: K.conversa2,
    });
    const doBeto = await abrir(C.gil as string, { titulo: "Outro contato", contatoId: K.beto });
    const outroContato = await pedir(
      "POST",
      `/atendimento/chamados/${principal.id}/juntar`,
      C.gil as string,
      {
        chamadoIds: [doBeto.id],
      },
    );
    expect(outroContato.statusCode).toBe(400);
    expect(outroContato.json().message).toMatch(/outro contato/);
    // O membro não junta o que não alcança.
    const daMia = await pedir("POST", `/atendimento/chamados/${principal.id}/juntar`, C.mia as string, {
      chamadoIds: [repetido.id],
    });
    expect(daMia.statusCode).toBe(404);

    const r = await pedir("POST", `/atendimento/chamados/${principal.id}/juntar`, C.gil as string, {
      chamadoIds: [repetido.id],
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().chamado.conversaIds).toEqual([K.conversa2]);
    const fechado = await ver(repetido.id);
    expect(fechado.chamado).toMatchObject({
      situacao: "fechado",
      conversaIds: [],
      juntadoEm: { id: principal.id, numero: principal.numero },
    });
    expect(fechado.acontecimentos.at(-1)).toMatchObject({ tipo: "foi_juntado" });
    expect((await ver(principal.id)).acontecimentos.at(-1)).toMatchObject({
      tipo: "juntou",
      detalhes: { chamados: [{ id: repetido.id, numero: repetido.numero }] },
    });
    // O fechado não se junta de novo.
    const deNovo = await pedir("POST", `/atendimento/chamados/${principal.id}/juntar`, C.gil as string, {
      chamadoIds: [repetido.id],
    });
    expect(deNovo.statusCode).toBe(400);
  });

  it("dividir: nasce outro do mesmo contato, com os itens ligados, e a fila distribui", async () => {
    const origem = await abrir(C.gil as string, { titulo: "Dois problemas", prioridade: "alta" });
    // Quem só alcança os seus não passa o novo para outra pessoa.
    const mia = await abrir(C.gil as string, { titulo: "Da Mia", responsavelPessoaId: P.mia });
    const recusado = await pedir("POST", `/atendimento/chamados/${mia.id}/dividir`, C.mia as string, {
      titulo: "Para o Rui",
      responsavelPessoaId: P.rui,
    });
    expect(recusado.statusCode).toBe(400);
    const daMia = await pedir("POST", `/atendimento/chamados/${mia.id}/dividir`, C.mia as string, {
      titulo: "Fica comigo",
      responsavelPessoaId: P.mia,
    });
    expect(daMia.statusCode, daMia.body).toBe(201);

    const r = await pedir("POST", `/atendimento/chamados/${origem.id}/dividir`, C.gil as string, {
      titulo: "O segundo problema",
      descricao: "A nota fiscal também não veio.",
    });
    expect(r.statusCode, r.body).toBe(201);
    const novo = r.json().novo as ChamadoVisto & { prioridade: string; contato: { id: string } };
    expect(novo).toMatchObject({
      situacao: "novo",
      prioridade: "alta",
      contato: { id: K.clara },
      divididoDe: { id: origem.id, numero: origem.numero },
    });
    expect((await ver(origem.id)).acontecimentos.at(-1)).toMatchObject({
      tipo: "dividiu",
      detalhes: { chamadoId: novo.id, numero: novo.numero },
    });
    expect((await ver(novo.id)).acontecimentos.map((x) => x.tipo)).toEqual(["criou", "veio_de"]);
  });

  it("a tarefa do chamado fica ligada a ele e ao contato, com o responsável do chamado e o aviso", async () => {
    const ch = await abrir(C.gil as string, { titulo: "Visita técnica", responsavelPessoaId: P.mia });
    const passado = await pedir("POST", `/atendimento/chamados/${ch.id}/tarefas`, C.gil as string, {
      titulo: "Agendar a visita",
      prazo: "2020-01-01",
    });
    expect(passado.statusCode).toBe(400);
    const r = await pedir("POST", `/atendimento/chamados/${ch.id}/tarefas`, C.gil as string, {
      titulo: "Agendar a visita",
      prazo: "2099-01-10",
    });
    expect(r.statusCode, r.body).toBe(201);
    const tarefaId = r.json().tarefaId as string;
    const t = await dono.query<{
      responsavel_pessoa_id: string;
      descricao: string;
      prazo_dia: string | null;
    }>(
      "select responsavel_pessoa_id, descricao, to_char(prazo_dia, 'YYYY-MM-DD') as prazo_dia from tarefas where id = $1",
      [tarefaId],
    );
    expect(t.rows[0]).toMatchObject({
      responsavel_pessoa_id: P.mia,
      descricao: `Do chamado Nº ${ch.numero} (Visita técnica): /atendimento/chamados/${ch.id}`,
      prazo_dia: "2099-01-10",
    });
    const contato = await dono.query(
      "select 1 from contatos_de_tarefa where tarefa_id = $1 and contato_id = $2",
      [tarefaId, K.clara],
    );
    expect(contato.rowCount).toBe(1);
    const visto = await ver(ch.id);
    expect(visto.tarefas).toEqual([
      {
        id: tarefaId,
        titulo: "Agendar a visita",
        status: "a_fazer",
        responsavel: { id: P.mia, nome: "Mia Membro" },
      },
    ]);
    expect(visto.acontecimentos.at(-1)).toMatchObject({ tipo: "criou_tarefa", detalhes: { tarefaId } });
    const aviso = await dono.query(
      "select 1 from avisos where pessoa_id = $1 and tipo = 'tarefa_atribuida'",
      [P.mia],
    );
    expect(aviso.rowCount).toBeGreaterThanOrEqual(1);
    // O responsável da outra empresa não serve.
    const daOutra = await pedir("POST", `/atendimento/chamados/${ch.id}/tarefas`, C.gil as string, {
      titulo: "Para fora",
      responsavelPessoaId: P.otto,
    });
    expect(daOutra.statusCode).toBe(400);
  });

  it("tempo real: a mudança no chamado avisa a tela da empresa, só com o tipo e o id", async () => {
    const ouvinte = new pg.Client({ connectionString: banco.urlApp });
    await ouvinte.connect();
    const avisos: { empresaId: string; tipo: string; id: string }[] = [];
    ouvinte.on("notification", (m) => {
      if (m.channel === "mago_mudancas" && m.payload) avisos.push(JSON.parse(m.payload));
    });
    await ouvinte.query("listen mago_mudancas");
    try {
      const ch = await abrir(C.gil as string, { titulo: "Ao vivo" });
      await pedir("POST", `/atendimento/chamados/${ch.id}/escrever`, C.gil as string, {
        tipo: "nota",
        texto: "segredo",
      });
      await new Promise((r) => setTimeout(r, 300));
      const doChamado = avisos.filter((x) => x.tipo === "chamado" && x.id === ch.id);
      expect(doChamado.length).toBeGreaterThanOrEqual(2);
      expect(doChamado.every((x) => x.empresaId === E.Um)).toBe(true);
      expect(JSON.stringify(avisos)).not.toContain("segredo");
    } finally {
      await ouvinte.end();
    }
  });

  it("a lista filtra pelas minhas filas, pelo prazo de hoje e pelo período", async () => {
    const fila = (
      await pedir("POST", "/atendimento/filas", C.gil as string, {
        nome: "Suporte técnico",
        gestorPessoaId: P.gil,
        distribuicao: "manual",
        pessoaIds: [P.rui],
      })
    ).json().fila.id as string;
    const naFila = await abrir(C.gil as string, { titulo: "Na fila técnica", filaId: fila });
    const doRui = await pedir("GET", "/atendimento/chamados?minhasFilas=true", C.rui as string);
    expect(doRui.statusCode, doRui.body).toBe(200);
    expect(doRui.json().chamados.map((x: { id: string }) => x.id)).toEqual([naFila.id]);
    const daAna = await pedir("GET", "/atendimento/chamados?minhasFilas=true", C.ana as string);
    expect(daAna.json().chamados.map((x: { id: string }) => x.id)).not.toContain(naFila.id);

    // O período conta no fuso da empresa.
    const hoje = (
      await dono.query<{ dia: string }>(
        "select (now() at time zone fuso_horario)::date::text as dia from empresas where id = $1",
        [E.Um],
      )
    ).rows[0]?.dia as string;
    const noPeriodo = await pedir(
      "GET",
      `/atendimento/chamados?criadoDe=${hoje}&criadoAte=${hoje}`,
      C.gil as string,
    );
    expect(noPeriodo.json().chamados.length).toBeGreaterThan(0);
    const antes = await pedir("GET", "/atendimento/chamados?criadoAte=2020-01-01", C.gil as string);
    expect(antes.json().chamados).toEqual([]);
    // Vence hoje: o prazo de resolver do chamado acaba daqui a pouco.
    await dono.query("update chamados set resolver_ate = now() + interval '1 minute' where id = $1", [
      naFila.id,
    ]);
    const vencendo = await pedir("GET", "/atendimento/chamados?prazo=hoje", C.gil as string);
    expect(vencendo.statusCode, vencendo.body).toBe(200);
    expect(vencendo.json().chamados.map((x: { id: string }) => x.id)).toContain(naFila.id);
    // Passou do aviso e ainda não venceu: "perto", a cor amarela da lista.
    await dono.query("update chamados set avisar_solucao_em = now() - interval '1 minute' where id = $1", [
      naFila.id,
    ]);
    const perto = (await pedir("GET", "/atendimento/chamados?prazo=perto", C.gil as string)).json()
      .chamados as {
      id: string;
      prazo: { perto: boolean } | null;
    }[];
    expect(perto.find((x) => x.id === naFila.id)?.prazo?.perto).toBe(true);
  });
});
