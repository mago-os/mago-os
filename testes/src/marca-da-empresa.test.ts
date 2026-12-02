/**
 * Marca da empresa (M9-02, decisão 0070): o logo (só PNG, JPG ou WebP até 1 MB, conferido pelo antivírus, só o
 * administrador troca, cada empresa vê só o próprio), o botão "Falar com o mago" e a última empresa usada no login.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";
/** Um PNG de 1x1 de verdade. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

describe.skipIf(!bancoDisponivel)("marca da empresa", () => {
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
    for (const nome of ["Beta", "Alfa", "Gama"]) {
      const e = await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [
        nome,
      ]);
      E[nome] = e.rows[0]?.id as string;
    }
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", [
      ["Beta", "administrador"],
      ["Alfa", "funcionario"],
    ]);
    P.fabio = await pessoa("Fabio Func", "fabio@teste.invalid", [["Beta", "funcionario"]]);
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", [["Gama", "administrador"]]);
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("sem última empresa, o login abre a primeira em ordem alfabética; trocar grava a última", async () => {
    const c1 = await entrar("ana@teste.invalid");
    const lista = (await pedir("GET", "/conta/empresas", c1)).json() as { nome: string; ativa: boolean }[];
    expect(lista.find((e) => e.ativa)?.nome).toBe("Alfa");
    expect((await pedir("POST", "/conta/empresa-ativa", c1, { empresaId: E.Beta })).statusCode).toBe(200);
    const u = await dono.query("select ultima_empresa_id from pessoas where id = $1", [P.ana]);
    expect(u.rows[0]?.ultima_empresa_id).toBe(E.Beta);
    // Novo login (outro aparelho): abre na última usada.
    const c2 = await entrar("ana@teste.invalid");
    const outra = (await pedir("GET", "/conta/empresas", c2)).json() as { nome: string; ativa: boolean }[];
    expect(outra.find((e) => e.ativa)?.nome).toBe("Beta");
    // Saiu da última: volta para a primeira em ordem alfabética.
    await dono.query(
      "update vinculos set situacao = 'desligado', desligado_em = now() where pessoa_id = $1 and empresa_id = $2",
      [P.ana, E.Beta],
    );
    const c3 = await entrar("ana@teste.invalid");
    const depois = (await pedir("GET", "/conta/empresas", c3)).json() as { nome: string; ativa: boolean }[];
    expect(depois.map((e) => e.nome)).toEqual(["Alfa"]);
    expect(depois[0]?.ativa).toBe(true);
    await dono.query(
      "update vinculos set situacao = 'ativo', desligado_em = null where pessoa_id = $1 and empresa_id = $2",
      [P.ana, E.Beta],
    );
  });

  it("só o administrador troca o logo, só em PNG, JPG ou WebP, e o antivírus confere", async () => {
    const ana = await entrar("ana@teste.invalid");
    await pedir("POST", "/conta/empresa-ativa", ana, { empresaId: E.Beta });
    const fabio = await entrar("fabio@teste.invalid");
    expect((await pedir("POST", "/empresa/logo", fabio, { imagem: PNG.toString("base64") })).statusCode).toBe(
      403,
    );
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const r1 = await pedir("POST", "/empresa/logo", ana, { imagem: svg.toString("base64") });
    expect(r1.json().code).toBe("LOGO_FORMATO");
    const grande = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(1_048_577 - 8)]);
    expect(
      (await pedir("POST", "/empresa/logo", ana, { imagem: grande.toString("base64") })).json().code,
    ).toBe("LOGO_GRANDE");
    const virus = Buffer.concat([PNG.subarray(0, 8), Buffer.from(EICAR)]);
    expect(
      (await pedir("POST", "/empresa/logo", ana, { imagem: virus.toString("base64") })).json().code,
    ).toBe("LOGO_RECUSADO");
    const ok = await pedir("POST", "/empresa/logo", ana, { imagem: PNG.toString("base64") });
    expect(ok.statusCode, ok.body).toBe(200);
    const versao = ok.json().logo as string;
    expect(versao).toMatch(/^[0-9a-f]{16}$/);

    // Quem tem vínculo vê; a lista traz a versão; quem é de outra empresa não vê.
    const lista = (await pedir("GET", "/conta/empresas", fabio)).json() as {
      id: string;
      logo: string | null;
    }[];
    expect(lista.find((e) => e.id === E.Beta)?.logo).toBe(versao);
    const img = await pedir("GET", `/conta/empresas/${E.Beta}/logo?v=${versao}`, fabio);
    expect(img.statusCode).toBe(200);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(img.headers["cache-control"]).toContain("immutable");
    const otto = await entrar("otto@teste.invalid");
    expect((await pedir("GET", `/conta/empresas/${E.Beta}/logo`, otto)).statusCode).toBe(404);
    // Ana vê o logo da Beta mesmo com a Alfa aberta.
    await pedir("POST", "/conta/empresa-ativa", ana, { empresaId: E.Alfa });
    expect((await pedir("GET", `/conta/empresas/${E.Beta}/logo`, ana)).statusCode).toBe(200);
    await pedir("POST", "/conta/empresa-ativa", ana, { empresaId: E.Beta });

    expect((await pedir("POST", "/empresa/logo/remover", ana, {})).statusCode).toBe(200);
    expect((await pedir("GET", `/conta/empresas/${E.Beta}/logo`, fabio)).statusCode).toBe(404);
    const eventos = await dono.query(
      "select count(*)::int as n from auditoria.eventos where empresa_id = $1 and acao = 'empresa.alterou'",
      [E.Beta],
    );
    expect(eventos.rows[0]?.n).toBe(2);
  });

  it("o administrador muda o texto e o ícone do botão do mago; a lista mostra para todos", async () => {
    const ana = await entrar("ana@teste.invalid");
    await pedir("POST", "/conta/empresa-ativa", ana, { empresaId: E.Beta });
    const fabio = await entrar("fabio@teste.invalid");
    expect(
      (await pedir("POST", "/empresa/botao-do-mago", fabio, { texto: "Oi", icone: "fone" })).statusCode,
    ).toBe(403);
    expect(
      (await pedir("POST", "/empresa/botao-do-mago", ana, { texto: "x".repeat(31), icone: "fone" }))
        .statusCode,
    ).toBe(400);
    const r = await pedir("POST", "/empresa/botao-do-mago", ana, {
      texto: "  Falar com a Bia ",
      icone: "fone",
    });
    expect(r.statusCode, r.body).toBe(200);
    const lista = (await pedir("GET", "/conta/empresas", fabio)).json() as {
      id: string;
      botaoDoMago: { texto: string | null; icone: string };
    }[];
    expect(lista.find((e) => e.id === E.Beta)?.botaoDoMago).toEqual({
      texto: "Falar com a Bia",
      icone: "fone",
    });
    expect((await pedir("POST", "/empresa/botao-do-mago", ana, { texto: "", icone: "mago" })).json()).toEqual(
      {
        texto: null,
        icone: "mago",
      },
    );
  });
});
