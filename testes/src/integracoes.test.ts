/**
 * Integrações (M13-01, decisão 0152): o token nunca sai do cofre, cada pessoa vê só as próprias conexões (o
 * administrador vê e desliga, mas não usa), uma empresa não toca a conexão da outra, a conexão vencida avisa e o
 * trabalho espera até ela voltar, o provedor fora do ar só avisa depois de 1 hora, e a pessoa desligada tem as
 * conexões paradas e canceladas no provedor, com o aviso aos administradores (nada sem dono).
 */
import { randomBytes } from "node:crypto";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { criarCofre } from "@mago-os/nucleo/contas-de-ia";
import { comEmpresa, comPessoa } from "@mago-os/nucleo/empresa";
import {
  ConexaoIndisponivel,
  controleDoProvedorFalso,
  criarProvedores,
  cuidarDasIntegracoes,
  type OpcoesDasIntegracoes,
  provedorFalso,
  registrarRotasDasIntegracoes,
  usarConexao,
  usarOuEsperar,
} from "@mago-os/nucleo/integracoes";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const OUTRA = "00000000-0000-7000-8000-0000000000d4";

describe.skipIf(!bancoDisponivel)("integrações", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let empresaId: string;
  let ip = 0;
  const controle = controleDoProvedorFalso();
  const reenviados: { fila: string; dados: Record<string, unknown> }[] = [];
  let opcoes: OpcoesDasIntegracoes;
  const ids: Record<string, string> = {};

  async function criarPessoa(nome: string, email: string, perfil: string, empresa = empresaId) {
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
         values ($1, $2, $3, null, 'ativo', now(), now())`,
      [empresa, id, perfil],
    );
    return id;
  }

  const cookies: Record<string, string> = {};
  async function como(email: string): Promise<string> {
    if (cookies[email]) return cookies[email];
    ip += 1;
    const r = await app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.13.${ip}` },
      payload: JSON.stringify({ email, password: SENHA }),
    });
    expect(r.statusCode).toBe(200);
    await dono.query(
      "update acesso.sessoes set dois_fatores_em = now(), dois_fatores_metodo = 'passkey' where pessoa_id = (select id from pessoas where email = $1)",
      [email],
    );
    await dono.query(
      "insert into acesso.passkeys (pessoa_id, chave_publica, credencial_id, tipo_aparelho) select id, 'c', $1, 'multiDevice' from pessoas where email = $1 on conflict do nothing",
      [email],
    );
    cookies[email] = ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .join("; ");
    return cookies[email];
  }

  function pedir(metodo: "GET" | "POST" | "PUT" | "DELETE", url: string, cookie: string, corpo?: unknown) {
    return app.inject({
      method: metodo,
      url,
      headers: {
        cookie,
        origin: SITE,
        ...(corpo !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(corpo !== undefined ? { payload: JSON.stringify(corpo) } : {}),
    });
  }

  /** Faz o "login" no provedor falso: abre o pedido, a pessoa aceita e o provedor devolve ao retorno. */
  async function conectarPeloLogin(
    cookie: string,
    tipo: "empresa" | "pessoa",
    conta: string,
    codigo: string,
    reconectar?: string,
  ) {
    const r = reconectar
      ? await pedir("POST", `/integracoes/conexoes/${reconectar}/reconectar`, cookie, {})
      : await pedir("POST", "/integracoes/conexoes", cookie, { provedor: "falso", tipo, forma: "login" });
    expect(r.statusCode).toBe(200);
    const irPara = new URL(r.json().irPara as string);
    expect(irPara.searchParams.get("redirect_uri")).toBe(`${SITE}/api/integracoes/retorno`);
    controle.codigos.set(codigo, {
      conta,
      permissoes: ["falso.agenda", "falso.email"],
      desafio: irPara.searchParams.get("code_challenge") as string,
    });
    const estado = irPara.searchParams.get("state") as string;
    const volta = await pedir("GET", `/integracoes/retorno?code=${codigo}&state=${estado}`, cookie);
    expect(volta.statusCode).toBe(303);
    return { local: volta.headers.location as string, estado };
  }

  const idDaVolta = (local: string) => new URL(local, SITE).searchParams.get("conexao") as string;

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    const e = await dono.query<{ id: string }>(
      "insert into empresas (nome) values ('Empresa Um') returning id",
    );
    empresaId = e.rows[0]?.id as string;
    await dono.query("insert into empresas (id, nome) values ($1, 'Outra Empresa')", [OUTRA]);
    ids.ana = await criarPessoa("Ana Admin", "ana@teste.invalid", "administrador");
    ids.bia = await criarPessoa("Bia Admin", "bia@teste.invalid", "administrador");
    ids.flora = await criarPessoa("Flora Func", "flora@teste.invalid", "funcionario");
    ids.gil = await criarPessoa("Gil Func", "gil@teste.invalid", "funcionario");
    ids.otto = await criarPessoa("Otto Outra", "otto@teste.invalid", "administrador", OUTRA);

    poolAcesso = criarPoolDoLogin(banco.urlAcesso);
    poolApp = new pg.Pool({ connectionString: banco.urlApp });
    const login = criarLogin(
      {
        bancoUrl: banco.urlAcesso,
        segredo: "segredo-de-teste-com-mais-de-32-caracteres",
        urlPublica: SITE,
        ambiente: "local",
        conferirSenhasVazadas: false,
        carteiro: { async enviarLinkDeSenha() {}, async enviarAparelhoNovo() {} },
      },
      poolAcesso,
    );
    app = Fastify({ logger: { level: "error" } });
    registrarRotasDoLogin(app, login, poolAcesso);
    const verificador = criarVerificador(login, poolAcesso, poolApp, catalogoDeModulos());
    opcoes = {
      poolApp,
      cofre: criarCofre({ atual: { versao: 1, chave: randomBytes(32) }, anteriores: [] }),
      provedores: criarProvedores([provedorFalso(controle)]),
      log: app.log,
      reenviar: async (fila, dados) => {
        reenviados.push({ fila, dados });
      },
      dependentes: [async () => ["a agenda Trabalho"]],
    };
    registrarRotasDasIntegracoes(app, { ...opcoes, verificador, urlPublica: SITE });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await poolAcesso?.end();
    await poolApp?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("conecta pelo login e o token nunca sai: nem na resposta, nem no banco aberto, nem na auditoria", async () => {
    const ana = await como("ana@teste.invalid");
    const { local } = await conectarPeloLogin(ana, "empresa", "suporte@empresa.invalid", "cod-ana-1");
    expect(local).toMatch(/^\/integracoes\?conexao=/);
    ids.daEmpresa = idDaVolta(local);
    const lista = await pedir("GET", "/integracoes/conexoes", ana);
    expect(lista.statusCode).toBe(200);
    const texto = lista.body;
    expect(texto).not.toContain("acesso-cod-ana-1");
    expect(texto).not.toContain("renovacao-cod-ana-1");
    const conexao = lista.json().conexoes[0];
    expect(conexao).toMatchObject({
      id: ids.daEmpresa,
      tipo: "empresa",
      conta: "suporte@empresa.invalid",
      estado: "funcionando",
      responsavel: { id: ids.ana },
      podeMexer: true,
    });
    expect(conexao.permissoes.map((p: { id: string }) => p.id)).toEqual(["falso.agenda", "falso.email"]);
    const linha = await dono.query<{ segredo_cifrado: Buffer }>(
      "select segredo_cifrado from conexoes where id = $1",
      [ids.daEmpresa],
    );
    expect(linha.rows[0]?.segredo_cifrado.toString("latin1")).not.toContain("renovacao-cod-ana-1");
    const auditoria = await dono.query<{ acao: string; detalhes: unknown }>(
      "select acao, detalhes from auditoria.eventos where alvo->>'id' = $1",
      [ids.daEmpresa],
    );
    expect(auditoria.rows.map((a) => a.acao)).toContain("integracao.conectou");
    expect(JSON.stringify(auditoria.rows)).not.toContain("cod-ana-1");
    // O login é de uso único: o mesmo state não vale de novo.
  });

  it("o state é de uso único e só vale para quem abriu o login", async () => {
    const ana = await como("ana@teste.invalid");
    const flora = await como("flora@teste.invalid");
    const r = await pedir("POST", "/integracoes/conexoes", ana, {
      provedor: "falso",
      tipo: "empresa",
      forma: "login",
    });
    const estado = new URL(r.json().irPara).searchParams.get("state") as string;
    controle.codigos.set("cod-roubado", { conta: "x@empresa.invalid", permissoes: [] });
    const outra = await pedir("GET", `/integracoes/retorno?code=cod-roubado&state=${estado}`, flora);
    expect(outra.headers.location).toBe("/integracoes?erro=LOGIN_VENCIDO");
    const certa = await pedir("GET", `/integracoes/retorno?code=cod-roubado&state=${estado}`, ana);
    expect(certa.headers.location).toMatch(/conexao=/);
    const repetida = await pedir("GET", `/integracoes/retorno?code=cod-roubado&state=${estado}`, ana);
    expect(repetida.headers.location).toBe("/integracoes?erro=LOGIN_VENCIDO");
    await pedir("DELETE", `/integracoes/conexoes/${idDaVolta(certa.headers.location as string)}`, ana);
  });

  it("a pessoa conecta só as próprias; o administrador vê e desliga, mas não usa; o colega não vê", async () => {
    const flora = await como("flora@teste.invalid");
    const gil = await como("gil@teste.invalid");
    const ana = await como("ana@teste.invalid");
    const daEmpresa = await pedir("POST", "/integracoes/conexoes", flora, {
      provedor: "falso",
      tipo: "empresa",
      forma: "login",
    });
    expect(daEmpresa.statusCode).toBe(403);
    const { local } = await conectarPeloLogin(flora, "pessoa", "flora@gmail.invalid", "cod-flora-1");
    expect(local).toMatch(/^\/perfil\?conexao=/);
    ids.daFlora = idDaVolta(local);
    const minhas = (await pedir("GET", "/integracoes/conexoes", flora)).json().conexoes;
    expect(minhas.map((c: { id: string }) => c.id)).toEqual([ids.daFlora]);
    expect((await pedir("GET", "/integracoes/conexoes", gil)).json().conexoes).toEqual([]);
    expect((await pedir("POST", `/integracoes/conexoes/${ids.daFlora}/testar`, gil)).statusCode).toBe(404);
    const vistaPeloAdmin = (await pedir("GET", "/integracoes/conexoes", ana))
      .json()
      .conexoes.find((c: { id: string }) => c.id === ids.daFlora);
    expect(vistaPeloAdmin).toMatchObject({ dona: { id: ids.flora }, podeMexer: false, podeDesligar: true });
    expect((await pedir("POST", `/integracoes/conexoes/${ids.daFlora}/testar`, ana)).statusCode).toBe(404);
    expect((await pedir("POST", `/integracoes/conexoes/${ids.daFlora}/reconectar`, ana, {})).statusCode).toBe(
      404,
    );
    // No banco também: a conexão da Flora não aparece para o Gil.
    const peloBanco = await comPessoa(poolApp, ids.gil as string, empresaId, (c) =>
      c.query("select id from conexoes where id = $1", [ids.daFlora]),
    );
    expect(peloBanco.rowCount).toBe(0);
  });

  it("uma empresa não vê nem mexe na conexão da outra", async () => {
    const otto = await como("otto@teste.invalid");
    expect((await pedir("GET", "/integracoes/conexoes", otto)).json().conexoes).toEqual([]);
    expect((await pedir("POST", `/integracoes/conexoes/${ids.daEmpresa}/testar`, otto)).statusCode).toBe(404);
    expect((await pedir("DELETE", `/integracoes/conexoes/${ids.daEmpresa}`, otto)).statusCode).toBe(404);
    const peloBanco = await comEmpresa(poolApp, OUTRA, (c) => c.query("select id from conexoes"));
    expect(peloBanco.rowCount).toBe(0);
  });

  it("autorização vencida: o trabalho espera, o responsável é avisado e tudo continua depois de reconectar", async () => {
    const ana = await como("ana@teste.invalid");
    controle.validos.delete("renovacao-cod-ana-1");
    const resultado = await usarOuEsperar(
      opcoes,
      empresaId,
      ids.daEmpresa as string,
      { fila: "agenda-sincronizar", dados: { agendaId: "a1" } },
      async () => "usou",
    );
    expect(resultado).toBeUndefined();
    const conexao = await pedir("GET", "/integracoes/conexoes", ana);
    expect(conexao.json().conexoes.find((c: { id: string }) => c.id === ids.daEmpresa)).toMatchObject({
      estado: "autorizacao_vencida",
      esperando: 1,
    });
    const avisos = await dono.query<{ pessoa_id: string; texto: string }>(
      "select pessoa_id, texto from avisos where tipo = 'conexao_caiu'",
    );
    expect(avisos.rows.map((a) => a.pessoa_id)).toEqual([ids.ana]);
    expect(avisos.rows[0]?.texto).toContain("Reconectar");
    // A fila não avisa de novo antes de 3 dias.
    await cuidarDasIntegracoes(opcoes);
    expect((await dono.query("select 1 from avisos where tipo = 'conexao_caiu'")).rowCount).toBe(1);
    // Outra conta ao reconectar é recusada.
    const errada = await conectarPeloLogin(
      ana,
      "empresa",
      "outra@empresa.invalid",
      "cod-ana-2",
      ids.daEmpresa,
    );
    expect(errada.local).toBe("/integracoes?erro=CONTA_DIFERENTE");
    expect(controle.revogados).toContain("renovacao-cod-ana-2");
    const certa = await conectarPeloLogin(
      ana,
      "empresa",
      "Suporte@empresa.invalid",
      "cod-ana-3",
      ids.daEmpresa,
    );
    expect(idDaVolta(certa.local)).toBe(ids.daEmpresa);
    await cuidarDasIntegracoes(opcoes);
    expect(reenviados).toEqual([{ fila: "agenda-sincronizar", dados: { agendaId: "a1", empresaId } }]);
    expect((await dono.query("select 1 from esperas_de_conexao")).rowCount).toBe(0);
    expect(await usarConexao(opcoes, empresaId, ids.daEmpresa as string, async () => "usou")).toBe("usou");
  });

  it("provedor fora do ar: volta sozinha e só avisa depois de 1 hora seguida", async () => {
    controle.foraDoAr = true;
    await expect(
      usarConexao(opcoes, empresaId, ids.daEmpresa as string, async () => "x"),
    ).rejects.toBeInstanceOf(ConexaoIndisponivel);
    const linha = await dono.query<{ estado: string }>("select estado from conexoes where id = $1", [
      ids.daEmpresa,
    ]);
    expect(linha.rows[0]?.estado).toBe("provedor_fora");
    await cuidarDasIntegracoes(opcoes);
    expect((await dono.query("select 1 from avisos where tipo = 'conexao_caiu'")).rowCount).toBe(1);
    await dono.query("update conexoes set fora_desde = now() - interval '61 minutes' where id = $1", [
      ids.daEmpresa,
    ]);
    await cuidarDasIntegracoes(opcoes);
    expect((await dono.query("select 1 from avisos where tipo = 'conexao_caiu'")).rowCount).toBe(2);
    controle.foraDoAr = false;
    await testarDeNovo(ids.daEmpresa as string);
    const depois = await dono.query<{ estado: string; fora_desde: Date | null }>(
      "select estado, fora_desde from conexoes where id = $1",
      [ids.daEmpresa],
    );
    expect(depois.rows[0]).toMatchObject({ estado: "funcionando", fora_desde: null });
  });

  it("forma senha: a senha errada não entra, a certa só entra e nunca volta", async () => {
    const gil = await como("gil@teste.invalid");
    controle.senhas.set("gil@gmail.invalid", "abcd efgh ijkl mnop");
    const errada = await pedir("POST", "/integracoes/conexoes", gil, {
      provedor: "falso",
      tipo: "pessoa",
      forma: "senha",
      conta: "gil@gmail.invalid",
      senha: "senha-errada",
    });
    expect(errada.statusCode).toBe(422);
    expect((await dono.query("select 1 from conexoes where conta = 'gil@gmail.invalid'")).rowCount).toBe(0);
    const certa = await pedir("POST", "/integracoes/conexoes", gil, {
      provedor: "falso",
      tipo: "pessoa",
      forma: "senha",
      conta: "gil@gmail.invalid",
      senha: "abcd efgh ijkl mnop",
      servidor: "imap.provedor.invalid",
    });
    expect(certa.statusCode).toBe(200);
    expect(certa.body).not.toContain("abcd efgh");
    expect(certa.json().conexao).toMatchObject({
      forma: "senha",
      dona: { id: ids.gil },
      estado: "funcionando",
    });
    ids.doGil = certa.json().conexao.id;
  });

  it("pessoa desligada: as conexões dela param na hora, são canceladas no provedor e os administradores recebem a lista", async () => {
    const ana = await como("ana@teste.invalid");
    // A Flora passa a ser a responsável pela conexão da empresa.
    const trocou = await pedir("POST", `/integracoes/conexoes/${ids.daEmpresa}/responsavel`, ana, {
      pessoaId: ids.flora,
    });
    expect(trocou.json().conexao.responsavel.id).toBe(ids.flora);
    await dono.query(
      "update vinculos set situacao = 'desligado', desligado_em = now() where empresa_id = $1 and pessoa_id = $2",
      [empresaId, ids.flora],
    );
    // Na hora: nada mais usa a conexão dela.
    await expect(
      usarConexao(opcoes, empresaId, ids.daFlora as string, async () => "x"),
    ).rejects.toBeInstanceOf(ConexaoIndisponivel);
    await cuidarDasIntegracoes(opcoes);
    expect(controle.revogados).toContain("renovacao-cod-flora-1");
    const dela = await dono.query<{
      estado: string;
      segredo_cifrado: Buffer | null;
      saida_de: string | null;
    }>("select estado, segredo_cifrado, saida_de from conexoes where id = $1", [ids.daFlora]);
    expect(dela.rows[0]).toMatchObject({ estado: "parada", segredo_cifrado: null, saida_de: null });
    const daEmpresa = await dono.query<{ estado: string; responsavel_id: string | null }>(
      "select estado, responsavel_id from conexoes where id = $1",
      [ids.daEmpresa],
    );
    expect(daEmpresa.rows[0]).toMatchObject({ estado: "funcionando", responsavel_id: null });
    const avisos = await dono.query<{ pessoa_id: string; texto: string }>(
      "select pessoa_id, texto from avisos where tipo = 'conexoes_paradas' order by pessoa_id",
    );
    expect(avisos.rows.map((a) => a.pessoa_id).sort()).toEqual([ids.ana, ids.bia].sort());
    expect(avisos.rows[0]?.texto).toContain("Flora Func saiu da empresa");
    expect(avisos.rows[0]?.texto).toContain("a agenda Trabalho");
    expect(avisos.rows[0]?.texto).toContain("precisa de um novo responsável");
    // Sem responsável, o aviso da conexão da empresa vai aos administradores (nada sem dono).
    controle.validos.delete("renovacao-cod-ana-3");
    await testarDeNovo(ids.daEmpresa as string);
    const caiu = await dono.query<{ pessoa_id: string }>(
      "select pessoa_id from avisos where tipo = 'conexao_caiu' and criado_em > now() - interval '1 minute'",
    );
    expect(caiu.rows.map((a) => a.pessoa_id)).toEqual(expect.arrayContaining([ids.ana, ids.bia]));
  });

  async function testarDeNovo(id: string) {
    await dono.query("update conexoes set proximo_teste_em = now() - interval '1 minute' where id = $1", [
      id,
    ]);
    await cuidarDasIntegracoes(opcoes);
  }

  it("desligar apaga o segredo na hora e cancela a autorização no provedor", async () => {
    const gil = await como("gil@teste.invalid");
    const r = await pedir("DELETE", `/integracoes/conexoes/${ids.doGil}`, gil);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ ok: true, cancelouNoProvedor: true, linkParaTirarOAcesso: null });
    expect(controle.revogados).toContain("senha-gil@gmail.invalid");
    const linha = await dono.query<{ estado: string; segredo_cifrado: Buffer | null }>(
      "select estado, segredo_cifrado from conexoes where id = $1",
      [ids.doGil],
    );
    expect(linha.rows[0]).toMatchObject({ estado: "desligada", segredo_cifrado: null });
    expect((await pedir("GET", "/integracoes/conexoes", gil)).json().conexoes).toEqual([]);
  });
});
