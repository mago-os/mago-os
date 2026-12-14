/**
 * Filas, categorias, distribuição e prazos do atendimento (M11-02, decisão 0103): a fila padrão, o rodízio que pula
 * quem está fora ou de férias, o chamado "na fila" com dono (regra 13), as categorias em dois níveis, o relógio em
 * horário de atendimento que para em "esperando", os avisos de perto e de estouro (uma vez cada, a quem deve) e os
 * feriados nacionais.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { avisarPrazosDosChamados } from "@mago-os/nucleo/atendimento";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";

describe.skipIf(!bancoDisponivel)("atendimento: filas e prazos", () => {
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
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.94.${ip}` },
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
    // A administradora entra primeiro: é ela quem cuida quando ninguém mais cuida.
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", "Um", "administrador", null);
    P.gil = await pessoa("Gil Gestor", "gil@teste.invalid", "Um", "gestor_area", "atendimento");
    P.mia = await pessoa("Mia Membro", "mia@teste.invalid", "Um", "funcionario", "atendimento");
    P.rui = await pessoa("Rui Membro", "rui@teste.invalid", "Um", "funcionario", "atendimento");
    P.vic = await pessoa("Vic Vendas", "vic@teste.invalid", "Um", "funcionario", "comercial");
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador", null);
    for (const k of ["ana", "gil", "mia", "rui", "vic", "otto"]) C[k] = await entrar(`${k}@teste.invalid`);
    for (const [k, nome, tipo, empresa] of [
      ["clara", "Clara Moura", "pessoa", "Um"],
      ["acme", "Acme Ltda", "organizacao", "Um"],
      ["outra", "Contato da Dois", "pessoa", "Dois"],
    ] as const)
      K[k] = (
        await dono.query<{ id: string }>(
          "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, $2, $3, $4) returning id",
          [E[empresa], tipo, nome, empresa === "Um" ? P.ana : P.otto],
        )
      ).rows[0]?.id as string;
    const canal = (
      await dono.query<{ id: string }>(
        `insert into canais_de_contato (empresa_id, nome, provedor, situacao, identificador, criado_por, finalidade)
         values ($1, 'WhatsApp', 'evolution', 'conectado', '+5511900003333', $2, 'clientes') returning id`,
        [E.Um, P.ana],
      )
    ).rows[0]?.id as string;
    K.conversa = (
      await dono.query<{ id: string }>(
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador)
         values ($1, $2, $3, '+5511966667777') returning id`,
        [E.Um, canal, K.clara],
      )
    ).rows[0]?.id as string;
  });

  afterAll(async () => {
    await api?.fechar();
    await app?.end();
    await dono?.end();
    await banco?.apagar();
  });

  type Ch = {
    id: string;
    numero: number;
    situacao: string;
    prioridade: string;
    naFila: boolean;
    responsavel: { id: string };
    fila: { id: string; nome: string } | null;
    categoria: { id: string; nome: string } | null;
    prazo: {
      responderAte: string | null;
      resolverAte: string | null;
      parado: boolean;
      estourouResposta: boolean;
      estourouSolucao: boolean;
    } | null;
  };
  const abrirCh = async (cookie: string, corpo: Record<string, unknown>) => {
    const r = await pedir("POST", "/atendimento/chamados", cookie, {
      contatoId: K.clara,
      titulo: "Pedido",
      ...corpo,
    });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().chamado as Ch;
  };
  const mudar = async (cookie: string, id: string, corpo: Record<string, unknown>) => {
    const r = await pedir("POST", `/atendimento/chamados/${id}`, cookie, corpo);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().chamado as Ch;
  };
  const avisosDe = async (tipo: string) =>
    (
      await dono.query<{ pessoa_id: string }>(
        "select pessoa_id from avisos where tipo = $1 order by pessoa_id",
        [tipo],
      )
    ).rows.map((x) => x.pessoa_id);
  const filas: Record<string, string> = {};

  it("a empresa sempre tem a fila padrão, e só quem configura mexe nas filas", async () => {
    const r = await pedir("GET", "/atendimento/filas", C.mia as string);
    expect(r.statusCode, r.body).toBe(200);
    const padrao = r.json().filas[0];
    expect(padrao).toMatchObject({ nome: "Atendimento", padrao: true, gestor: { id: P.gil } });
    filas.padrao = padrao.id;
    expect(padrao.membros).toHaveLength(1);
    const membro = await pedir("POST", "/atendimento/filas", C.mia as string, {
      nome: "X",
      pessoaIds: [P.mia],
    });
    expect(membro.statusCode).toBe(403);
    const vazia = await pedir("POST", "/atendimento/filas", C.gil as string, {
      nome: "Vazia",
      pessoaIds: [],
    });
    expect(vazia.statusCode).toBe(400);
    const outraEmpresa = await pedir("POST", "/atendimento/filas", C.gil as string, {
      nome: "Com gente de fora",
      pessoaIds: [P.otto],
    });
    expect(outraEmpresa.statusCode).toBe(400);
    const suporte = await pedir("POST", "/atendimento/filas", C.gil as string, {
      nome: "Suporte",
      gestorPessoaId: P.gil,
      distribuicao: "rodizio",
      pessoaIds: [P.mia, P.rui],
    });
    expect(suporte.statusCode, suporte.body).toBe(201);
    filas.suporte = suporte.json().fila.id;
    const manual = await pedir("POST", "/atendimento/filas", C.gil as string, {
      nome: "Financeiro",
      gestorPessoaId: P.gil,
      pessoaIds: [P.mia],
    });
    filas.financeiro = manual.json().fila.id;
    // A padrão não se apaga.
    const apagar = await api.app.inject({
      method: "DELETE",
      url: `/atendimento/filas/${filas.padrao}`,
      headers: { cookie: C.gil as string, origin: SITE },
    });
    expect(apagar.statusCode).toBe(400);
    // A outra empresa não vê as filas desta.
    const daDois = await pedir("GET", "/atendimento/filas", C.otto as string);
    expect(daDois.json().filas.map((f: { id: string }) => f.id)).not.toContain(filas.suporte);
  });

  it("rodízio: reveza, pula quem está fora ou de férias e, sem ninguém, deixa na fila com o gestor", async () => {
    const a = await abrirCh(C.gil as string, { filaId: filas.suporte });
    const b = await abrirCh(C.gil as string, { filaId: filas.suporte });
    expect([a.responsavel.id, b.responsavel.id].sort()).toEqual([P.mia, P.rui].sort());
    expect(a).toMatchObject({ naFila: false, fila: { id: filas.suporte } });
    const c = await abrirCh(C.gil as string, { filaId: filas.suporte });
    expect(c.responsavel.id).toBe(a.responsavel.id);

    // Mia marca "fora"; o Rui sai de férias (o gestor marca por ele).
    const fora = await pedir("POST", "/atendimento/disponibilidade", C.mia as string, { disponivel: false });
    expect(fora.statusCode, fora.body).toBe(200);
    const d = await abrirCh(C.gil as string, { filaId: filas.suporte });
    expect(d.responsavel.id).toBe(P.rui);
    const ferias = await pedir("POST", `/atendimento/disponibilidade/${P.rui}`, C.gil as string, {
      disponivel: true,
      ausenteAte: "2099-01-31",
    });
    expect(ferias.statusCode, ferias.body).toBe(200);
    await dono.query("delete from avisos");
    const e = await abrirCh(C.ana as string, { filaId: filas.suporte });
    // Nada sem dono: fica na fila, com o gestor da fila, que é avisado.
    expect(e).toMatchObject({ naFila: true, responsavel: { id: P.gil } });
    expect(await avisosDe("chamado_na_fila")).toEqual([P.gil]);
    await pedir("POST", "/atendimento/disponibilidade", C.mia as string, { disponivel: true });
    await pedir("POST", `/atendimento/disponibilidade/${P.rui}`, C.gil as string, {
      disponivel: true,
      ausenteAte: null,
    });
  });

  it("manual: o chamado fica na fila, as pessoas dela veem e uma pega", async () => {
    await dono.query("delete from avisos");
    const ch = await abrirCh(C.ana as string, { filaId: filas.financeiro });
    expect(ch).toMatchObject({ naFila: true, responsavel: { id: P.gil } });
    expect(await avisosDe("chamado_na_fila")).toEqual([P.gil, P.mia].sort());
    // Mia (membro, alcance "meus") vê porque está na fila; o Rui, não.
    const daMia = await pedir(
      "GET",
      `/atendimento/chamados?naFila=true&filaId=${filas.financeiro}`,
      C.mia as string,
    );
    expect(daMia.json().chamados.map((x: { id: string }) => x.id)).toContain(ch.id);
    expect((await pedir("GET", `/atendimento/chamados/${ch.id}`, C.rui as string)).statusCode).toBe(404);
    const pegou = await mudar(C.mia as string, ch.id, { responsavelPessoaId: P.mia });
    expect(pegou).toMatchObject({ naFila: false, responsavel: { id: P.mia } });
    // Mudar de fila sem escolher a pessoa: a fila nova distribui (rodízio).
    const moveu = await mudar(C.gil as string, ch.id, { filaId: filas.suporte });
    expect(moveu.fila?.id).toBe(filas.suporte);
    expect([P.mia, P.rui]).toContain(moveu.responsavel.id);
  });

  it("categorias em dois níveis levam a fila e a prioridade ao chamado", async () => {
    const fin = await pedir("POST", "/atendimento/categorias", C.gil as string, {
      nome: "Financeiro",
      filaId: filas.financeiro,
      prioridadePadrao: "alta",
    });
    expect(fin.statusCode, fin.body).toBe(201);
    const via = await pedir("POST", "/atendimento/categorias", C.gil as string, {
      nome: "Segunda via",
      paiId: fin.json().categoria.id,
    });
    expect(via.json().categoria).toMatchObject({ caminho: "Financeiro > Segunda via", fila: null });
    const terceiro = await pedir("POST", "/atendimento/categorias", C.gil as string, {
      nome: "Boleto",
      paiId: via.json().categoria.id,
    });
    expect(terceiro.statusCode).toBe(400);
    const ch = await abrirCh(C.ana as string, { categoriaId: via.json().categoria.id });
    expect(ch).toMatchObject({
      prioridade: "alta",
      fila: { id: filas.financeiro },
      categoria: { nome: "Financeiro > Segunda via" },
      naFila: true,
    });
    const filtrados = await pedir(
      "GET",
      `/atendimento/chamados?categoriaId=${fin.json().categoria.id}`,
      C.gil as string,
    );
    expect(filtrados.json().chamados.map((x: { id: string }) => x.id)).toContain(ch.id);
  });

  it("o prazo conta no horário, para em esperando o cliente e volta com o que faltava", async () => {
    // Horário 24 horas, todos os dias, para a conta ficar simples; prazo normal de 60 e 120 minutos.
    const todo: Record<string, [string, string][]> = {};
    for (let d = 0; d < 7; d += 1) todo[String(d)] = [["00:00", "24:00"]];
    const h = await pedir("POST", "/atendimento/horario", C.gil as string, {
      horario: todo,
      percentualDoAviso: 80,
    });
    expect(h.statusCode, h.body).toBe(200);
    const semHorario = await pedir("POST", "/atendimento/horario", C.gil as string, {
      horario: {},
      percentualDoAviso: 80,
    });
    expect(semHorario.statusCode).toBe(400);
    const regra = await pedir("POST", "/atendimento/prazos", C.gil as string, {
      prioridade: "normal",
      minutosParaResponder: 60,
      minutosParaResolver: 120,
    });
    expect(regra.statusCode, regra.body).toBe(200);

    const antes = Date.now();
    const ch = await abrirCh(C.gil as string, { responsavelPessoaId: P.mia });
    const responder = Date.parse(ch.prazo?.responderAte ?? "");
    expect(responder - antes).toBeGreaterThanOrEqual(59 * 60_000);
    expect(responder - antes).toBeLessThanOrEqual(61 * 60_000);
    expect(ch.prazo).toMatchObject({ parado: false, estourouResposta: false });

    // 30 minutos já contados (o relógio começou meia hora atrás): ao parar, guarda; ao voltar, falta meia hora.
    await dono.query("update chamados set contando_desde = now() - interval '30 minutes' where id = $1", [
      ch.id,
    ]);
    const parado = await mudar(C.gil as string, ch.id, { situacao: "esperando_cliente" });
    expect(parado.prazo).toMatchObject({ parado: true, responderAte: null, resolverAte: null });
    const voltou = await mudar(C.gil as string, ch.id, { situacao: "aberto" });
    const falta = Date.parse(voltou.prazo?.responderAte ?? "") - Date.now();
    expect(falta).toBeGreaterThan(28 * 60_000);
    expect(falta).toBeLessThan(31 * 60_000);
    const solucao = Date.parse(voltou.prazo?.resolverAte ?? "") - Date.now();
    expect(solucao).toBeGreaterThan(88 * 60_000);
    expect(solucao).toBeLessThan(91 * 60_000);

    // Respondeu depois do prazo: fica marcado como estourado e o prazo da resposta sai.
    await dono.query("update chamados set responder_ate = now() - interval '1 minute' where id = $1", [
      ch.id,
    ]);
    const r = await pedir("POST", `/atendimento/chamados/${ch.id}/escrever`, C.mia as string, {
      tipo: "resposta",
      texto: "Oi",
    });
    expect(r.json().chamado.prazo).toMatchObject({ responderAte: null, estourouResposta: true });

    // Mudar a prioridade recalcula o prazo pela regra nova (urgente, sem regra: o padrão de 4 horas para resolver).
    const urgente = await mudar(C.gil as string, ch.id, { prioridade: "urgente" });
    const resolver = Date.parse(urgente.prazo?.resolverAte ?? "") - Date.now();
    expect(resolver).toBeGreaterThan(205 * 60_000);
    expect(resolver).toBeLessThan(211 * 60_000);
  });

  it("avisa perto do prazo ao responsável e o estouro também aos gestores, uma vez cada; sem o responsável, aos administradores", async () => {
    await dono.query("delete from avisos");
    const ch = await abrirCh(C.gil as string, { responsavelPessoaId: P.rui });
    await dono.query("update chamados set avisar_resposta_em = now() - interval '1 minute' where id = $1", [
      ch.id,
    ]);
    expect(await avisarPrazosDosChamados(app)).toBe(1);
    expect(await avisarPrazosDosChamados(app)).toBe(0);
    expect(await avisosDe("prazo_do_chamado_perto")).toEqual([P.rui]);
    await dono.query("update chamados set responder_ate = now() - interval '1 minute' where id = $1", [
      ch.id,
    ]);
    expect(await avisarPrazosDosChamados(app)).toBe(1);
    expect(await avisarPrazosDosChamados(app)).toBe(0);
    expect(await avisosDe("prazo_do_chamado_estourado")).toEqual([P.gil, P.rui].sort());
    const lista = await pedir("GET", "/atendimento/chamados?prazo=estourado", C.gil as string);
    expect(lista.json().chamados.map((x: { id: string }) => x.id)).toContain(ch.id);
    // Entra na central de prioridades do Rui.
    const central = await pedir("GET", "/prioridades", C.rui as string);
    expect(JSON.stringify(central.json())).toContain(`/atendimento/chamados/${ch.id}`);

    // O responsável saiu da empresa e a fila não tem gestor ativo: o aviso chega aos administradores.
    await dono.query("delete from avisos");
    const outro = await abrirCh(C.gil as string, { responsavelPessoaId: P.vic });
    await dono.query(
      "update vinculos set situacao = 'desligado', desligado_em = now() where pessoa_id = $1",
      [P.vic],
    );
    await dono.query(
      "delete from areas_do_vinculo where vinculo_id in (select id from vinculos where pessoa_id = $1)",
      [P.gil],
    );
    await dono.query("update chamados set avisar_solucao_em = now() - interval '1 minute' where id = $1", [
      outro.id,
    ]);
    expect(await avisarPrazosDosChamados(app)).toBe(1);
    expect(await avisosDe("prazo_do_chamado_perto")).toEqual([P.ana]);
  });

  it("feriados nacionais do ano entram uma vez e o relógio pula o feriado", async () => {
    const r = await pedir("POST", "/atendimento/feriados/nacionais", C.ana as string, { ano: 2027 });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().entraram).toBe(10);
    expect(r.json().feriados.map((f: { dia: string }) => f.dia)).toContain("2027-03-26");
    const de = await pedir("POST", "/atendimento/feriados/nacionais", C.ana as string, { ano: 2027 });
    expect(de.json().entraram).toBe(0);
    const membro = await pedir("POST", "/atendimento/feriados", C.mia as string, {
      dia: "2027-08-01",
      nome: "X",
    });
    expect(membro.statusCode).toBe(403);
  });
});
