/**
 * Base do financeiro (M10-01, decisão 0084): o administrador e o gestor da área financeiro configuram e veem os dados
 * sensíveis; o membro da área vê sem os dados sensíveis e não configura; quem não é da área não vê o financeiro; a
 * outra empresa não vê nada. Plano de contas começa vazio, com modelos (trocar e acrescentar), até 3 níveis, tipo da
 * mãe, arquivar leva as filhas; centro de custo com um vínculo só; conta padrão uma por moeda; auditoria sem valores.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";

describe.skipIf(!bancoDisponivel)("financeiro: plano de contas, centros de custo e contas", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const C: Record<string, string> = {};
  let ip = 0;

  async function entrar(email: string): Promise<string> {
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.93.${ip}` },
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

  /** Pessoa com um vínculo; a área (e o papel nela) só para quem não é administrador. */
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
    // O gatilho do banco põe a área em areas_do_vinculo, com o papel pelo perfil (gestora ou membro).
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
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const nome of ["Um", "Dois"]) {
      const e = await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [
        nome,
      ]);
      E[nome] = e.rows[0]?.id as string;
    }
    await pessoa("Ana Admin", "ana@teste.invalid", "Um", "administrador", null);
    await pessoa("Gil Gestor", "gil@teste.invalid", "Um", "gestor_area", "financeiro");
    await pessoa("Mia Membro", "mia@teste.invalid", "Um", "funcionario", "financeiro");
    await pessoa("Vic Vendas", "vic@teste.invalid", "Um", "funcionario", "comercial");
    await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador", null);
    for (const [k, email] of [
      ["ana", "ana@teste.invalid"],
      ["gil", "gil@teste.invalid"],
      ["mia", "mia@teste.invalid"],
      ["vic", "vic@teste.invalid"],
      ["otto", "otto@teste.invalid"],
    ] as const)
      C[k] = await entrar(email);
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("o plano de contas começa vazio e o modelo de serviços cria as categorias, sem repetir ao acrescentar", async () => {
    const vazio = await pedir("GET", "/financeiro/categorias", C.ana as string);
    expect(vazio.statusCode, vazio.body).toBe(200);
    expect(vazio.json()).toEqual({ categorias: [], temLancamentos: false });

    const r = await pedir("POST", "/financeiro/categorias/modelo", C.ana as string, {
      modelo: "servicos",
      modo: "trocar",
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().arquivadas).toBe(0);
    const criadas = r.json().criadas as number;
    expect(criadas).toBeGreaterThan(15);

    const lista = (await pedir("GET", "/financeiro/categorias", C.ana as string)).json().categorias as {
      nome: string;
      tipo: string;
      nivel: number;
      categoriaPaiId: string | null;
    }[];
    expect(lista[0]?.tipo).toBe("receita");
    const pessoal = lista.find((c) => c.nome === "Pessoal");
    const salarios = lista.find((c) => c.nome === "Salários");
    expect(salarios).toMatchObject({ nivel: 2, tipo: "despesa" });
    // A filha vem logo depois da mãe.
    expect(lista.indexOf(salarios as never)).toBe(lista.indexOf(pessoal as never) + 1);

    // Acrescentar o mesmo modelo não cria nada; o de comércio só traz o que falta.
    const igual = await pedir("POST", "/financeiro/categorias/modelo", C.ana as string, {
      modelo: "servicos",
      modo: "acrescentar",
    });
    expect(igual.json()).toEqual({ criadas: 0, arquivadas: 0 });
    const comercio = await pedir("POST", "/financeiro/categorias/modelo", C.ana as string, {
      modelo: "comercio",
      modo: "acrescentar",
    });
    expect(comercio.json().criadas).toBeGreaterThan(0);
    const depois = (await pedir("GET", "/financeiro/categorias", C.ana as string)).json().categorias as {
      nome: string;
      categoriaPaiId: string | null;
    }[];
    expect(depois.filter((c) => c.nome === "Pessoal" && c.categoriaPaiId === null)).toHaveLength(1);
    expect(depois.some((c) => c.nome === "Compra de mercadorias")).toBe(true);

    // Trocar (sem lançamentos) arquiva as atuais e cria as do outro modelo.
    const trocar = await pedir("POST", "/financeiro/categorias/modelo", C.ana as string, {
      modelo: "autonomo",
      modo: "trocar",
    });
    expect(trocar.json().arquivadas).toBe(depois.length);
    const ativas = (await pedir("GET", "/financeiro/categorias", C.ana as string)).json().categorias as {
      nome: string;
    }[];
    expect(ativas.some((c) => c.nome === "DAS do MEI e impostos")).toBe(true);
    expect(ativas.some((c) => c.nome === "Compra de mercadorias")).toBe(false);
    const arquivadas = await pedir("GET", "/financeiro/categorias?situacao=arquivadas", C.ana as string);
    expect(arquivadas.json().categorias.length).toBe(depois.length);
  });

  it("a árvore tem até 3 níveis, a filha tem o tipo da mãe e arquivar leva as filhas", async () => {
    const criar = (corpo: Record<string, unknown>) =>
      pedir("POST", "/financeiro/categorias", C.ana as string, corpo);
    const a = (await criar({ tipo: "despesa", nome: "Viagens" })).json().categoria;
    const b = (await criar({ tipo: "despesa", nome: "Hospedagem de viagem", categoriaPaiId: a.id })).json()
      .categoria;
    const c = await criar({ tipo: "despesa", nome: "Hotéis", categoriaPaiId: b.id });
    expect(c.statusCode, c.body).toBe(201);
    expect(c.json().categoria.nivel).toBe(3);
    const quarto = await criar({ tipo: "despesa", nome: "Quarto", categoriaPaiId: c.json().categoria.id });
    expect(quarto.statusCode).toBe(400);
    expect(quarto.json().message).toMatch(/3 níveis/);
    const outroTipo = await criar({ tipo: "receita", nome: "Errada", categoriaPaiId: a.id });
    expect(outroTipo.statusCode).toBe(400);

    // Pôr "Viagens" (com 2 níveis embaixo) abaixo de outra passaria de 3 níveis: recusado inteiro.
    const outra = (await criar({ tipo: "despesa", nome: "Diversos" })).json().categoria;
    const mover = await pedir("POST", `/financeiro/categorias/${a.id}`, C.ana as string, {
      categoriaPaiId: outra.id,
    });
    expect(mover.statusCode).toBe(400);

    const arq = await pedir("POST", `/financeiro/categorias/${a.id}`, C.ana as string, {
      situacao: "arquivada",
    });
    expect(arq.statusCode, arq.body).toBe(200);
    const filha = (await pedir("GET", `/financeiro/categorias/${b.id}`, C.ana as string)).json().categoria;
    expect(filha.situacao).toBe("arquivada");
    // Desarquivar a filha com a mãe arquivada é recusado.
    const volta = await pedir("POST", `/financeiro/categorias/${b.id}`, C.ana as string, {
      situacao: "ativa",
    });
    expect(volta.statusCode).toBe(400);

    const repetido = await criar({ tipo: "despesa", nome: "Com código", codigo: "3.1" });
    expect(repetido.statusCode).toBe(201);
    expect((await criar({ tipo: "despesa", nome: "Mesmo código", codigo: "3.1" })).statusCode).toBe(400);
  });

  it("centro de custo liga a um projeto ou a um contato, não aos dois", async () => {
    const contato = await dono.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'organizacao', 'Cliente X', (select id from pessoas where email = 'ana@teste.invalid')) returning id",
      [E.Um],
    );
    const r = await pedir("POST", "/financeiro/centros-de-custo", C.ana as string, {
      nome: "Cliente X",
      contatoId: contato.rows[0]?.id,
    });
    expect(r.statusCode, r.body).toBe(201);
    const outro = await dono.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'organizacao', 'Da outra', (select id from pessoas where email = 'otto@teste.invalid')) returning id",
      [E.Dois],
    );
    const daOutra = await pedir("POST", "/financeiro/centros-de-custo", C.ana as string, {
      nome: "Da outra",
      contatoId: outro.rows[0]?.id,
    });
    expect(daOutra.statusCode).toBe(400);
    const lista = await pedir("GET", "/financeiro/centros-de-custo", C.mia as string);
    expect(lista.json().centros.map((x: { nome: string }) => x.nome)).toEqual(["Cliente X"]);
  });

  it("dados sensíveis da conta só para o administrador e o gestor da área financeiro", async () => {
    const r = await pedir("POST", "/financeiro/contas", C.ana as string, {
      nome: "Itaú PJ",
      tipo: "conta_corrente",
      banco: "Itaú",
      codigoDoBanco: "341",
      agencia: "1234",
      numero: "56789-0",
      saldoInicialCentavos: 1500000,
      saldoInicialEm: "2026-12-01",
      padraoParaReceber: true,
    });
    expect(r.statusCode, r.body).toBe(201);
    const id = r.json().conta.id;
    expect(r.json().conta).toMatchObject({ moeda: "BRL", sensiveis: true, agencia: "1234" });

    const doGestor = (await pedir("GET", `/financeiro/contas/${id}`, C.gil as string)).json().conta;
    expect(doGestor).toMatchObject({ sensiveis: true, saldoInicialCentavos: 1500000, numero: "56789-0" });

    const doMembro = (await pedir("GET", `/financeiro/contas/${id}`, C.mia as string)).json().conta;
    expect(doMembro.sensiveis).toBe(false);
    expect(doMembro).not.toHaveProperty("agencia");
    expect(doMembro).not.toHaveProperty("saldoInicialCentavos");
    expect(JSON.stringify(doMembro)).not.toContain("56789");

    // O membro não configura; quem não é da área não vê o financeiro.
    expect(
      (await pedir("POST", "/financeiro/contas", C.mia as string, { nome: "X", tipo: "caixa" })).statusCode,
    ).toBe(403);
    expect((await pedir("GET", "/financeiro/contas", C.vic as string)).statusCode).toBe(403);
    expect((await pedir("GET", "/financeiro/categorias", C.vic as string)).statusCode).toBe(403);

    // O gestor configura; uma conta padrão por moeda.
    const outra = await pedir("POST", "/financeiro/contas", C.gil as string, {
      nome: "Caixa",
      tipo: "caixa",
      padraoParaReceber: true,
    });
    expect(outra.statusCode).toBe(400);
    expect(outra.json().message).toMatch(/padrão/);
    const usd = await pedir("POST", "/financeiro/contas", C.gil as string, {
      nome: "Conta em dólar",
      tipo: "conta_corrente",
      moeda: "USD",
      padraoParaReceber: true,
    });
    expect(usd.statusCode, usd.body).toBe(201);

    // Arquivar tira a marca de padrão.
    const arq = await pedir("POST", `/financeiro/contas/${usd.json().conta.id}`, C.gil as string, {
      situacao: "arquivada",
    });
    expect(arq.json().conta).toMatchObject({ situacao: "arquivada", padraoParaReceber: false });

    // A auditoria registra a mudança sem os valores.
    await pedir("POST", `/financeiro/contas/${id}`, C.ana as string, {
      numero: "99999-9",
      nome: "Itaú PJ 2",
    });
    const ev = await dono.query<{ detalhes: Record<string, unknown> }>(
      "select detalhes from auditoria.eventos where empresa_id = $1 and acao = 'financeiro.configurou' and alvo->>'id' = $2 order by sequencia desc limit 1",
      [E.Um, id],
    );
    expect(ev.rows[0]?.detalhes).toMatchObject({ mudanca: "mudou", campos: ["nome", "dados_sensiveis"] });
    expect(JSON.stringify(ev.rows[0]?.detalhes)).not.toContain("99999");
  });

  it("um ajuste do administrador libera ou tira os dados sensíveis", async () => {
    const vinculo = await dono.query<{ id: string }>(
      "select v.id from vinculos v join pessoas p on p.id = v.pessoa_id where p.email = 'mia@teste.invalid'",
    );
    await dono.query(
      `insert into ajustes_de_permissao (empresa_id, vinculo_id, modulo, acao, alcance, feito_por)
         values ($1, $2, 'financeiro', 'ver_sensiveis', 'tudo', (select id from pessoas where email = 'ana@teste.invalid'))`,
      [E.Um, vinculo.rows[0]?.id],
    );
    const contas = (await pedir("GET", "/financeiro/contas", C.mia as string)).json().contas;
    expect(contas[0].sensiveis).toBe(true);
  });

  it("a API pública lê o financeiro com a permissão da pessoa da chave", async () => {
    const chave = async (email: string) => {
      const pessoaId = (await dono.query<{ id: string }>("select id from pessoas where email = $1", [email]))
        .rows[0]?.id;
      const r = await pedir("POST", "/empresa/chaves-de-api", C.ana as string, {
        nome: `Chave ${email}`,
        escopo: { financeiro: "ler" },
        pessoaId,
      });
      expect(r.statusCode, r.body).toBe(201);
      return r.json().segredo as string;
    };
    const pelaApi = (url: string, segredo: string) =>
      api.app.inject({
        method: "GET",
        url,
        headers: { authorization: `Bearer ${segredo}`, "x-forwarded-for": "203.0.113.10" },
      });
    const daAna = await chave("ana@teste.invalid");
    const contas = await pelaApi("/v1/financeiro/contas", daAna);
    expect(contas.statusCode, contas.body).toBe(200);
    expect(contas.json().contas.some((c: { sensiveis: boolean }) => c.sensiveis)).toBe(true);
    const categorias = await pelaApi("/v1/financeiro/categorias?tipo=despesa", daAna);
    expect(categorias.json().categorias.every((c: { tipo: string }) => c.tipo === "despesa")).toBe(true);
    expect((await pelaApi("/v1/financeiro/centros-de-custo", daAna)).json().centros.length).toBe(1);
    const doVic = await chave("vic@teste.invalid");
    expect((await pelaApi("/v1/financeiro/contas", doVic)).statusCode).toBe(403);
  });

  it("a outra empresa não vê nada do financeiro da primeira", async () => {
    const lista = await pedir("GET", "/financeiro/contas", C.otto as string);
    expect(lista.json().contas).toEqual([]);
    const id = await dono.query<{ id: string }>(
      "select id from contas_financeiras where empresa_id = $1 limit 1",
      [E.Um],
    );
    expect((await pedir("GET", `/financeiro/contas/${id.rows[0]?.id}`, C.otto as string)).statusCode).toBe(
      404,
    );
    expect(
      (await pedir("POST", `/financeiro/contas/${id.rows[0]?.id}`, C.otto as string, { nome: "Roubo" }))
        .statusCode,
    ).toBe(404);
    expect((await pedir("GET", "/financeiro/categorias", C.otto as string)).json().categorias).toEqual([]);
  });
});
