/**
 * Catálogo de produtos e serviços (M9-03, decisão 0071): só o administrador cadastra e muda, todos veem, a outra
 * empresa não vê; código único entre itens e pacotes; pacote com itens ativos da mesma moeda; nada se apaga, e o item
 * de um pacote ativo não arquiva.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";

describe.skipIf(!bancoDisponivel)("catálogo", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  let ip = 0;

  async function entrar(email: string): Promise<string> {
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.91.${ip}` },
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

  async function pessoa(nome: string, email: string, vinculos: [string, string][]) {
    const p = await dono.query<{ id: string }>(
      "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
      [nome, email],
    );
    const id = p.rows[0]?.id as string;
    await dono.query(
      "insert into acesso.credenciais (pessoa_id, provedor, conta_no_provedor, senha) values ($1, 'credential', $2, $3)",
      [id, id, await embaralharSenha(SENHA)],
    );
    for (const [empresa, perfil] of vinculos)
      await dono.query(
        `insert into vinculos (empresa_id, pessoa_id, perfil, area, situacao, convidado_em, entrou_em)
           values ($1, $2, $3, $4, 'ativo', now(), now())`,
        [E[empresa], id, perfil, perfil === "administrador" ? null : "comercial"],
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
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", [["Um", "administrador"]]);
    P.fabio = await pessoa("Fabio Func", "fabio@teste.invalid", [["Um", "funcionario"]]);
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", [["Dois", "administrador"]]);
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("o administrador cadastra; todos veem; o funcionário não muda", async () => {
    const ana = await entrar("ana@teste.invalid");
    const fabio = await entrar("fabio@teste.invalid");
    const r = await pedir("POST", "/catalogo/itens", ana, {
      tipo: "servico",
      nome: "Gestão de tráfego",
      codigo: "TRAF-01",
      precoCentavos: 150000,
      recorrencia: "mensal",
    });
    expect(r.statusCode, r.body).toBe(201);
    const item = r.json().item;
    expect(item).toMatchObject({
      unidade: "unidade",
      moeda: "BRL",
      situacao: "ativo",
      precoCentavos: 150000,
    });
    expect(
      (await pedir("POST", "/catalogo/itens", fabio, { tipo: "produto", nome: "X", precoCentavos: 1 }))
        .statusCode,
    ).toBe(403);
    expect((await pedir("POST", `/catalogo/itens/${item.id}`, fabio, { precoCentavos: 1 })).statusCode).toBe(
      403,
    );
    const lista = (await pedir("GET", "/catalogo?texto=trafego", fabio)).json().itens;
    expect(lista.map((i: { nome: string }) => i.nome)).toEqual(["Gestão de tráfego"]);
    // Código repetido (sem diferença de maiúscula) é recusado, também entre item e pacote.
    const repetido = await pedir("POST", "/catalogo/itens", ana, {
      tipo: "produto",
      nome: "Outro",
      codigo: "traf-01",
      precoCentavos: 1,
    });
    expect(repetido.json().message).toContain("código já está em uso");
    // A outra empresa não vê.
    const otto = await entrar("otto@teste.invalid");
    expect((await pedir("GET", `/catalogo/itens/${item.id}`, otto)).statusCode).toBe(404);
    expect((await pedir("GET", "/catalogo", otto)).json().itens).toEqual([]);
  });

  it("pacote: itens ativos da mesma moeda, soma dos itens, e o item no pacote não arquiva", async () => {
    const ana = await entrar("ana@teste.invalid");
    const a = (
      await pedir("POST", "/catalogo/itens", ana, { tipo: "servico", nome: "Site", precoCentavos: 300000 })
    ).json().item;
    const b = (
      await pedir("POST", "/catalogo/itens", ana, {
        tipo: "servico",
        nome: "Hora extra",
        unidade: "hora",
        precoCentavos: 20000,
      })
    ).json().item;
    const usd = (
      await pedir("POST", "/catalogo/itens", ana, {
        tipo: "produto",
        nome: "Licença",
        moeda: "USD",
        precoCentavos: 900,
      })
    ).json().item;
    const misturado = await pedir("POST", "/catalogo/pacotes", ana, {
      nome: "Misturado",
      precoCentavos: 1,
      itens: [
        { itemId: a.id, quantidade: 1 },
        { itemId: usd.id, quantidade: 1 },
      ],
    });
    expect(misturado.json().message).toContain("outra moeda");
    const r = await pedir("POST", "/catalogo/pacotes", ana, {
      nome: "Site + horas",
      codigo: "COMBO-1",
      precoCentavos: 320000,
      itens: [
        { itemId: a.id, quantidade: 1 },
        { itemId: b.id, quantidade: 1.5 },
      ],
    });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().pacote.somaDosItensCentavos).toBe(330000);
    const arquivar = await pedir("POST", `/catalogo/itens/${b.id}`, ana, { situacao: "arquivado" });
    expect(arquivar.json().message).toContain("Site + horas");
    // Arquiva o pacote e depois o item: some da lista dos ativos, aparece nos arquivados.
    expect(
      (await pedir("POST", `/catalogo/pacotes/${r.json().pacote.id}`, ana, { situacao: "arquivado" }))
        .statusCode,
    ).toBe(200);
    expect((await pedir("POST", `/catalogo/itens/${b.id}`, ana, { situacao: "arquivado" })).statusCode).toBe(
      200,
    );
    const ativos = (await pedir("GET", "/catalogo", ana)).json().itens.map((i: { nome: string }) => i.nome);
    expect(ativos).not.toContain("Hora extra");
    expect(ativos).not.toContain("Site + horas");
    const arquivados = (await pedir("GET", "/catalogo?situacao=arquivado", ana))
      .json()
      .itens.map((i: { nome: string }) => i.nome);
    expect(arquivados).toEqual(["Hora extra", "Site + horas"]);
    // Mudar o preço vai para a auditoria com o antes e o depois.
    await pedir("POST", `/catalogo/itens/${a.id}`, ana, { precoCentavos: 350000 });
    const ev = await dono.query(
      "select detalhes from auditoria.eventos where empresa_id = $1 and acao = 'catalogo.mudou' order by sequencia desc limit 1",
      [E.Um],
    );
    expect(ev.rows[0]?.detalhes).toMatchObject({
      campos: ["precoCentavos"],
      precoAntes: 300000,
      precoDepois: 350000,
    });
  });
});
