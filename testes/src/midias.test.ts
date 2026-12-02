/**
 * Mídias comerciais (M9-05, decisão 0073): só o administrador envia (formato pelos bytes, antivírus), todos que veem
 * vendas listam, arquivada e vencida somem da lista do agente, o aviso de validade sai uma vez, e a outra empresa
 * não vê.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { avisarMidiasVencendo } from "@mago-os/nucleo/vendas";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";

describe.skipIf(!bancoDisponivel)("mídias comerciais", () => {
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

  const PNG =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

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

  it("só o administrador envia; formato e antivírus conferidos; a lista some com arquivada e vencida", async () => {
    const ana = await entrar("ana@teste.invalid");
    const fabio = await entrar("fabio@teste.invalid");
    const base = { nome: "foto.png", tipo: "image/png", arquivo: PNG, descricao: "Foto do produto" };
    expect((await pedir("POST", "/vendas/midias", fabio, base)).statusCode).toBe(403);
    const pdfFalso = await pedir("POST", "/vendas/midias", ana, { ...base, tipo: "application/pdf" });
    expect(pdfFalso.json().message).toContain("formato");
    const virus = await pedir("POST", "/vendas/midias", ana, {
      ...base,
      arquivo: Buffer.concat([Buffer.from(PNG, "base64"), Buffer.from(EICAR)]).toString("base64"),
    });
    expect(virus.json().message).toContain("antivírus");
    const r = await pedir("POST", "/vendas/midias", ana, base);
    expect(r.statusCode, r.body).toBe(201);
    const m = r.json().midia;
    expect(m).toMatchObject({ nome: "foto.png", vencida: false, arquivada: false });
    expect(
      (await pedir("GET", "/vendas/midias", fabio)).json().midias.map((x: { id: string }) => x.id),
    ).toEqual([m.id]);
    // O arquivo: o link do depósito para quem vê; a outra empresa não acha.
    const arq = await pedir("GET", `/vendas/midias/${m.id}/arquivo`, fabio);
    expect(arq.statusCode).toBe(302);
    const otto = await entrar("otto@teste.invalid");
    expect((await pedir("GET", `/vendas/midias/${m.id}/arquivo`, otto)).statusCode).toBe(404);
    expect((await pedir("GET", "/vendas/midias", otto)).json().midias).toEqual([]);
    // Arquivada: sai da lista (a tela vê com "todas").
    await pedir("POST", `/vendas/midias/${m.id}`, ana, { arquivada: true });
    expect((await pedir("GET", "/vendas/midias", fabio)).json().midias).toEqual([]);
    expect((await pedir("GET", "/vendas/midias?todas=1", ana)).json().midias).toHaveLength(1);
    // Vencida: também sai.
    await pedir("POST", `/vendas/midias/${m.id}`, ana, { arquivada: false });
    await dono.query("update midias_comerciais set valida_ate = current_date - 1 where id = $1", [m.id]);
    expect((await pedir("GET", "/vendas/midias", fabio)).json().midias).toEqual([]);
  });

  it("a validade avisa os administradores uma vez, uma semana antes", async () => {
    const ana = await entrar("ana@teste.invalid");
    const r = await pedir("POST", "/vendas/midias", ana, {
      nome: "tabela.png",
      tipo: "image/png",
      arquivo: PNG,
      descricao: "Tabela de preços",
      validaAte: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
    });
    expect(r.statusCode, r.body).toBe(201);
    const poolApp = new pg.Pool({ connectionString: banco.urlApp });
    await avisarMidiasVencendo(poolApp);
    await avisarMidiasVencendo(poolApp);
    await poolApp.end();
    const avisos = await dono.query(
      "select pessoa_id from avisos where tipo = 'midia_vencendo' and texto like '%tabela.png%'",
    );
    expect(avisos.rows).toEqual([{ pessoa_id: P.ana }]);
  });
});
