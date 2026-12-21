/**
 * Etiquetas da empresa (decisão 0137), de ponta a ponta pelas rotas: quem vê, cria, renomeia, junta e apaga; juntar
 * leva as ligações, as visões salvas e as rotinas; apagar tira o filtro da rotina e avisa o dono; o isolamento.
 */
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { registrarRotasDasEtiquetas } from "@mago-os/nucleo/etiquetas";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import { registrarRotasDosProjetos } from "@mago-os/nucleo/projetos";
import { registrarRotasDasTarefas } from "@mago-os/nucleo/tarefas";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const OUTRA = "00000000-0000-7000-8000-0000000000ee";

describe.skipIf(!bancoDisponivel)("etiquetas da empresa", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let empresaId: string;
  let ip = 0;

  async function criarPessoa(
    nome: string,
    email: string,
    perfil: string,
    area: string | null,
    empresa = empresaId,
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
      [empresa, id, perfil, area],
    );
    return id;
  }

  async function entrar(email: string): Promise<string> {
    ip += 1;
    const r = await app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.37.${ip}` },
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
    return ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .join("; ");
  }

  const cookies: Record<string, string> = {};
  const como = async (email: string) => {
    cookies[email] ??= await entrar(email);
    return cookies[email] as string;
  };
  const ids: Record<string, string> = {};

  function pedir(metodo: "GET" | "POST" | "DELETE", url: string, cookie: string, corpo?: unknown) {
    return app.inject({
      method: metodo,
      url,
      headers: { cookie, origin: SITE, ...(corpo ? { "content-type": "application/json" } : {}) },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });
  }

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    const e = await dono.query<{ id: string }>(
      "insert into empresas (nome) values ('Empresa Um') returning id",
    );
    empresaId = e.rows[0]?.id as string;
    await dono.query("insert into empresas (id, nome) values ($1, 'Outra Empresa')", [OUTRA]);
    ids.ana = await criarPessoa("Ana Admin", "ana@teste.invalid", "administrador", null);
    ids.fabio = await criarPessoa("Fabio Func", "fabio@teste.invalid", "funcionario", "comercial");
    ids.flora = await criarPessoa("Flora Func", "flora@teste.invalid", "funcionario", "comercial");
    ids.otto = await criarPessoa("Otto Outra", "otto@teste.invalid", "administrador", null, OUTRA);

    poolAcesso = criarPoolDoLogin(banco.urlAcesso);
    poolApp = new pg.Pool({ connectionString: banco.urlApp });
    const login = criarLogin(
      {
        bancoUrl: banco.urlAcesso,
        segredo: "segredo-de-teste-com-mais-de-32-caracteres",
        urlPublica: SITE,
        ambiente: "local",
        conferirSenhasVazadas: false,
        carteiro: { async enviarLinkDeSenha() {} },
      },
      poolAcesso,
    );
    app = Fastify({ logger: { level: "error" } });
    registrarRotasDoLogin(app, login, poolAcesso);
    const verificador = criarVerificador(login, poolAcesso, poolApp, catalogoDeModulos());
    registrarRotasDasTarefas(app, verificador, poolApp);
    registrarRotasDasEtiquetas(app, verificador, poolApp);
    registrarRotasDosProjetos(app, verificador, poolApp);
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await poolAcesso?.end();
    await poolApp?.end();
    await dono?.end();
    await banco?.apagar();
  });

  /** Tira de uma pessoa a ação em vários módulos (o padrão dela vale para o resto). */
  async function tirar(pessoaId: string, modulos: string[], acao: string) {
    for (const modulo of modulos) {
      await dono.query(
        `insert into ajustes_de_permissao (empresa_id, vinculo_id, modulo, acao, alcance, feito_por)
         select empresa_id, id, $2, $3, 'nada', $4 from vinculos where pessoa_id = $1 and empresa_id = $5`,
        [pessoaId, modulo, acao, ids.ana as string, empresaId],
      );
    }
  }

  async function rotinaComFiltro(dono_: string, etiquetaId: string, nome: string) {
    const r = await dono.query<{ id: string }>(
      `insert into rotinas (empresa_id, dono_pessoa_id, nome, gatilho, acao)
       values ($1, $2, $3, $4, '{"tipo":"mandar_aviso","texto":"Olhe"}') returning id`,
      [
        empresaId,
        dono_,
        nome,
        JSON.stringify({ tipo: "evento", evento: "tarefa_criada", filtros: { etiquetaId } }),
      ],
    );
    return r.rows[0]?.id as string;
  }

  it("quem vê qualquer módulo com etiqueta lista; quem edita algum cria; sem nenhum, não", async () => {
    const ana = await como("ana@teste.invalid");
    await pedir("POST", "/etiquetas", ana, { nome: "Cliente", cor: "#1aa39a" });
    // A Flora não vê nem edita tarefas, mas vê e edita contatos (o padrão do funcionário).
    await tirar(ids.flora as string, ["tarefas"], "ver");
    await tirar(ids.flora as string, ["tarefas"], "editar");
    const flora = await como("flora@teste.invalid");
    const lista = await pedir("GET", "/etiquetas", flora);
    expect(lista.statusCode).toBe(200);
    expect(lista.json().etiquetas.map((e: { nome: string }) => e.nome)).toContain("Cliente");
    expect((await pedir("POST", "/etiquetas", flora, { nome: "Da Flora", cor: "#2f6fde" })).statusCode).toBe(
      201,
    );
    // Sem ver nenhum dos módulos com etiqueta, não lista.
    await tirar(ids.flora as string, ["contatos", "vendas", "catalogo", "conhecimento"], "ver");
    await tirar(ids.flora as string, ["contatos", "vendas", "catalogo", "conhecimento"], "editar");
    expect((await pedir("GET", "/etiquetas", flora)).statusCode).toBe(403);
    expect((await pedir("POST", "/etiquetas", flora, { nome: "Outra", cor: "#2f6fde" })).statusCode).toBe(
      403,
    );
  });

  it("só o administrador renomeia, troca a cor, vê o uso, junta e apaga", async () => {
    const ana = await como("ana@teste.invalid");
    const fabio = await como("fabio@teste.invalid");
    const e = (await pedir("POST", "/etiquetas", fabio, { nome: "Do Fabio", cor: "#1aa39a" })).json();
    const outra = (await pedir("POST", "/etiquetas", ana, { nome: "Outra do Fabio", cor: "#1aa39a" })).json();
    expect((await pedir("POST", `/etiquetas/${e.id}`, fabio, { nome: "Novo" })).statusCode).toBe(403);
    expect((await pedir("GET", "/etiquetas/uso", fabio)).statusCode).toBe(403);
    expect((await pedir("POST", `/etiquetas/${e.id}/juntar`, fabio, { ficaCom: outra.id })).statusCode).toBe(
      403,
    );
    expect((await pedir("DELETE", `/etiquetas/${e.id}`, fabio)).statusCode).toBe(403);

    const mudou = await pedir("POST", `/etiquetas/${e.id}`, ana, { nome: "Fornecedor", cor: "#7c4ddb" });
    expect(mudou.statusCode).toBe(200);
    expect(mudou.json()).toMatchObject({ nome: "Fornecedor", cor: "#7c4ddb" });
    // Nome que já existe (sem diferença de maiúsculas) é recusado.
    expect((await pedir("POST", `/etiquetas/${e.id}`, ana, { nome: "outra do fabio" })).statusCode).toBe(409);
    const auditoria = await dono.query(
      "select detalhes from auditoria.eventos where empresa_id = $1 and acao = 'etiqueta.mudou' and alvo->>'id' = $2",
      [empresaId, e.id],
    );
    expect(auditoria.rows[0]?.detalhes).toMatchObject({
      antes: { nome: "Do Fabio", cor: "#1aa39a" },
      depois: { nome: "Fornecedor", cor: "#7c4ddb" },
    });
  });

  it("juntar leva as tarefas (sem repetir), as visões salvas e as rotinas, e apaga a de origem", async () => {
    const ana = await como("ana@teste.invalid");
    const a = (await pedir("POST", "/etiquetas", ana, { nome: "Clientes", cor: "#1aa39a" })).json();
    const b = (await pedir("POST", "/etiquetas", ana, { nome: "cliente antigo", cor: "#e0532f" })).json();
    const t1 = (await pedir("POST", "/tarefas", ana, { titulo: "Só a antiga" })).json().id;
    const t2 = (await pedir("POST", "/tarefas", ana, { titulo: "As duas" })).json().id;
    await pedir("POST", `/tarefas/${t1}/planejamento`, ana, { etiquetas: [b.id] });
    await pedir("POST", `/tarefas/${t2}/planejamento`, ana, { etiquetas: [a.id, b.id] });
    const visao = await pedir("POST", "/visoes", ana, {
      nome: "Antigos",
      tipo: "lista",
      filtro: { etiquetas: [b.id] },
    });
    expect(visao.statusCode).toBe(201);
    const rotina = await rotinaComFiltro(ids.fabio as string, b.id, "Avisa dos antigos");

    const uso = (await pedir("GET", "/etiquetas/uso", ana))
      .json()
      .etiquetas.find((x: { etiqueta: { id: string } }) => x.etiqueta.id === b.id);
    expect(uso.uso).toMatchObject({ tarefas: 2, rotinas: 1 });

    const r = await pedir("POST", `/etiquetas/${b.id}/juntar`, ana, { ficaCom: a.id });
    expect(r.statusCode).toBe(200);
    const ligacoes = await dono.query<{ tarefa_id: string; etiqueta_id: string }>(
      "select tarefa_id, etiqueta_id from etiquetas_de_tarefa where tarefa_id = any($1::uuid[]) order by tarefa_id",
      [[t1, t2]],
    );
    expect(ligacoes.rows).toEqual([
      { tarefa_id: t1, etiqueta_id: a.id },
      { tarefa_id: t2, etiqueta_id: a.id },
    ]);
    const v = await dono.query("select filtro from visoes_salvas where id = $1", [visao.json().id]);
    expect(v.rows[0]?.filtro.etiquetas).toEqual([a.id]);
    const ro = await dono.query("select gatilho from rotinas where id = $1", [rotina]);
    expect(ro.rows[0]?.gatilho.filtros.etiquetaId).toBe(a.id);
    expect((await dono.query("select 1 from etiquetas where id = $1", [b.id])).rowCount).toBe(0);
    // Juntar com ela mesma ou com uma que não existe.
    expect((await pedir("POST", `/etiquetas/${a.id}/juntar`, ana, { ficaCom: a.id })).statusCode).toBe(400);
    expect((await pedir("POST", `/etiquetas/${b.id}/juntar`, ana, { ficaCom: a.id })).statusCode).toBe(404);
  });

  it("apagar em uso: a visão e a rotina perdem o filtro, e o dono da rotina recebe o aviso", async () => {
    const ana = await como("ana@teste.invalid");
    const e = (await pedir("POST", "/etiquetas", ana, { nome: "Sai", cor: "#6b7280" })).json();
    const fica = (await pedir("POST", "/etiquetas", ana, { nome: "Fica", cor: "#6b7280" })).json();
    const t = (await pedir("POST", "/tarefas", ana, { titulo: "Com a que sai" })).json().id;
    await pedir("POST", `/tarefas/${t}/planejamento`, ana, { etiquetas: [e.id] });
    const so = (
      await pedir("POST", "/visoes", ana, {
        nome: "Só a que sai",
        tipo: "lista",
        filtro: { etiquetas: [e.id] },
      })
    ).json().id;
    const duas = (
      await pedir("POST", "/visoes", ana, {
        nome: "As duas",
        tipo: "lista",
        filtro: { etiquetas: [e.id, fica.id] },
      })
    ).json().id;
    const rotina = await rotinaComFiltro(ids.fabio as string, e.id, "Rotina do Fabio");

    expect((await pedir("DELETE", `/etiquetas/${e.id}`, ana)).statusCode).toBe(200);
    expect(
      (await dono.query("select 1 from etiquetas_de_tarefa where etiqueta_id = $1", [e.id])).rowCount,
    ).toBe(0);
    const visoes = await dono.query<{ id: string; filtro: { etiquetas?: string[] } }>(
      "select id, filtro from visoes_salvas where id = any($1::uuid[])",
      [[so, duas]],
    );
    expect(visoes.rows.find((x) => x.id === so)?.filtro.etiquetas).toBeUndefined();
    expect(visoes.rows.find((x) => x.id === duas)?.filtro.etiquetas).toEqual([fica.id]);
    const ro = await dono.query("select gatilho from rotinas where id = $1", [rotina]);
    expect(ro.rows[0]?.gatilho.filtros.etiquetaId).toBeUndefined();
    const aviso = await dono.query<{ texto: string; link: string }>(
      "select texto, link from avisos where pessoa_id = $1 and tipo = 'rotina_sem_etiqueta'",
      [ids.fabio as string],
    );
    expect(aviso.rows).toHaveLength(1);
    expect(aviso.rows[0]?.texto).toContain('"Sai"');
    expect(aviso.rows[0]?.link).toBe(`/rotinas/${rotina}`);
    const auditoria = await dono.query(
      "select detalhes from auditoria.eventos where empresa_id = $1 and acao = 'etiqueta.excluiu' and alvo->>'id' = $2",
      [empresaId, e.id],
    );
    expect(auditoria.rows[0]?.detalhes).toMatchObject({ nome: "Sai", uso: { tarefas: 1, rotinas: 1 } });
  });

  it("uma empresa não renomeia, não junta e não apaga etiqueta da outra", async () => {
    const ana = await como("ana@teste.invalid");
    const otto = await como("otto@teste.invalid");
    const daAna = (await pedir("POST", "/etiquetas", ana, { nome: "Da Ana", cor: "#1aa39a" })).json();
    const doOtto = (await pedir("POST", "/etiquetas", otto, { nome: "Do Otto", cor: "#1aa39a" })).json();
    expect((await pedir("POST", `/etiquetas/${daAna.id}`, otto, { nome: "Roubada" })).statusCode).toBe(404);
    expect(
      (await pedir("POST", `/etiquetas/${daAna.id}/juntar`, otto, { ficaCom: doOtto.id })).statusCode,
    ).toBe(404);
    expect(
      (await pedir("POST", `/etiquetas/${doOtto.id}/juntar`, otto, { ficaCom: daAna.id })).statusCode,
    ).toBe(404);
    expect((await pedir("DELETE", `/etiquetas/${daAna.id}`, otto)).statusCode).toBe(404);
    const usoDoOtto = (await pedir("GET", "/etiquetas/uso", otto)).json().etiquetas;
    expect(usoDoOtto.map((x: { etiqueta: { nome: string } }) => x.etiqueta.nome)).toEqual(["Do Otto"]);
  });
});
