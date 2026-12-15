/**
 * O painel do atendimento (M11-12, decisão 0115) com o banco real: os números no alcance de quem vê (o administrador
 * vê tudo; o membro, só os chamados dele), os filtros, o pedido inválido e o isolamento entre empresas.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";

describe.skipIf(!bancoDisponivel)("atendimento: o painel", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  const C: Record<string, string> = {};
  const K: Record<string, string> = {};
  let ip = 0;
  let numero = 0;
  const novoIp = () => {
    ip += 1;
    return `198.18.95.${ip}`;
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

  const pedir = (metodo: "GET" | "POST", url: string, cookie: string | undefined, corpo?: unknown) =>
    api.app.inject({
      method: metodo,
      url,
      headers: {
        origin: SITE,
        "x-forwarded-for": novoIp(),
        ...(cookie ? { cookie } : {}),
        ...(corpo ? { "content-type": "application/json" } : {}),
      },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });

  async function pessoa(nome: string, email: string, empresa: string, perfil: string) {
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
      [E[empresa], id, perfil, perfil === "administrador" ? null : "atendimento"],
    );
    return id;
  }

  async function chamado(
    empresa: string,
    responsavel: string,
    o: {
      situacao?: string;
      resolvidoEm?: string;
      minutos?: number;
      estourou?: boolean;
      categoria?: string;
    } = {},
  ) {
    numero += 1;
    await dono.query(
      `insert into chamados (empresa_id, numero, titulo, contato_id, responsavel_pessoa_id, origem, situacao,
                             resolvido_em, minutos_contados, estourou_solucao, categoria_id)
       values ($1, $2, 'Chamado', $3, $4, 'equipe', $5, $6, $7, $8, $9)`,
      [
        E[empresa],
        numero,
        empresa === "Um" ? K.clara : K.dora,
        responsavel,
        o.situacao ?? "aberto",
        o.resolvidoEm ?? null,
        o.minutos ?? 0,
        o.estourou ?? false,
        o.categoria ?? null,
      ],
    );
  }

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const nome of ["Um", "Dois"])
      E[nome] = (
        await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [nome])
      ).rows[0]?.id as string;
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", "Um", "administrador");
    P.bruno = await pessoa("Bruno Membro", "bruno@teste.invalid", "Um", "funcionario");
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador");
    for (const k of ["ana", "bruno", "otto"]) C[k] = await entrar(`${k}@teste.invalid`);
    for (const [empresa, nome, chave, quem] of [
      ["Um", "Clara", "clara", P.ana],
      ["Dois", "Dora", "dora", P.otto],
    ] as const)
      K[chave] = (
        await dono.query<{ id: string }>(
          "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', $2, $3) returning id",
          [E[empresa], nome, quem],
        )
      ).rows[0]?.id as string;
    K.categoria = (
      await dono.query<{ id: string }>(
        "insert into categorias_de_chamado (empresa_id, nome) values ($1, 'Financeiro') returning id",
        [E.Um],
      )
    ).rows[0]?.id as string;
    const ontem = new Date(Date.now() - 24 * 3600_000).toISOString();
    await chamado("Um", P.ana as string, { estourou: true, categoria: K.categoria });
    await chamado("Um", P.ana as string, { situacao: "esperando_cliente" });
    await chamado("Um", P.bruno as string, { situacao: "novo" });
    await chamado("Um", P.bruno as string, { situacao: "resolvido", resolvidoEm: ontem, minutos: 120 });
    await chamado("Dois", P.otto as string);
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  const painel = async (quem: string, consulta = "") => {
    const r = await pedir("GET", `/atendimento/painel${consulta}`, C[quem]);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().painel;
  };

  it("o administrador vê todos os chamados da empresa", async () => {
    const p = await painel("ana");
    expect(p.dias).toBe(30);
    expect(p.emAndamentoPorSituacao).toEqual([
      { situacao: "novo", quantidade: 1 },
      { situacao: "aberto", quantidade: 1 },
      { situacao: "esperando_cliente", quantidade: 1 },
      { situacao: "esperando_terceiros", quantidade: 0 },
    ]);
    expect(p.estourados).toBe(1);
    expect(p.abertos).toBe(4);
    expect(p.resolvidos).toBe(1);
    expect(p.minutosAteSolucao).toBe(120);
    expect(p.porCategoria).toContainEqual({
      categoria: { id: K.categoria, nome: "Financeiro" },
      quantidade: 1,
    });
    expect(p.porQuem.map((q: { pessoa: { nome: string } }) => q.pessoa.nome).sort()).toEqual([
      "Ana Admin",
      "Bruno Membro",
    ]);
  });

  it("o membro vê só os chamados dele, e o filtro por pessoa funciona", async () => {
    const p = await painel("bruno");
    expect(p.abertos).toBe(2);
    expect(p.estourados).toBe(0);
    expect(p.porQuem).toHaveLength(1);
    expect(p.porQuem[0].pessoa.id).toBe(P.bruno);
    const soAna = await painel("ana", `?pessoaId=${P.ana}&dias=7`);
    expect(soAna.dias).toBe(7);
    expect(soAna.abertos).toBe(2);
  });

  it("a outra empresa não vê nada da primeira, e o pedido inválido volta 400", async () => {
    const p = await painel("otto");
    expect(p.abertos).toBe(1);
    expect(p.porQuem.map((q: { pessoa: { id: string } }) => q.pessoa.id)).toEqual([P.otto]);
    expect((await pedir("GET", "/atendimento/painel?dias=0", C.ana)).statusCode).toBe(400);
    expect((await pedir("GET", "/atendimento/painel?outro=1", C.ana)).statusCode).toBe(400);
  });
});
