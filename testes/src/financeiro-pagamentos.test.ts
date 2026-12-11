/**
 * Conta de pagamentos e avisos do gateway (M10-04, decisão 0087), com o banco de verdade e o Asaas falso:
 * - ligar testa a chave e cadastra o endereço dos avisos com um token próprio; a chave vai cifrada e nunca volta
 *   (nem na resposta, nem na auditoria); nasce a carteira do gateway no financeiro;
 * - o aviso com o token certo é guardado uma vez (o repetido só soma); token errado, conta desconhecida, outro
 *   gateway e corpo sem id são recusados sem guardar nada;
 * - trocar a chave tira o cadastro antigo e o token antigo deixa de valer; testar marca e limpa a falha; desligar tira
 *   o cadastro e para de receber;
 * - só quem vê os dados sensíveis vê; configurar pede "aprovar" e o segundo fator; outra empresa não vê nem mexe.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";
const CHAVE = "$aact_hmlg_chave_de_teste_do_asaas_K9z1";
const OUTRA_CHAVE = "$aact_hmlg_outra_chave_do_asaas_Q7w2";

describe.skipIf(!bancoDisponivel)("financeiro: conta de pagamentos e avisos do Asaas", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const C: Record<string, string> = {};
  let ip = 0;
  let contaId = "";

  async function pessoa(nome: string, email: string, empresa: string, perfil: string, area: string | null) {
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

  async function entrar(email: string, comSegundoFator = true): Promise<string> {
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.96.${ip}` },
      payload: JSON.stringify({ email, password: SENHA }),
    });
    expect(r.statusCode, r.body).toBe(200);
    if (comSegundoFator) {
      await dono.query(
        "update acesso.sessoes set dois_fatores_em = now(), dois_fatores_metodo = 'passkey' where pessoa_id = (select id from pessoas where email = $1)",
        [email],
      );
      await dono.query(
        "insert into acesso.passkeys (pessoa_id, chave_publica, credencial_id, tipo_aparelho) select id, 'c', $1, 'multiDevice' from pessoas where email = $1 on conflict do nothing",
        [email],
      );
    }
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

  const avisar = (url: string, token: string | null, corpo: unknown) =>
    api.app.inject({
      method: "POST",
      url,
      headers: { "content-type": "application/json", ...(token ? { "asaas-access-token": token } : {}) },
      payload: JSON.stringify(corpo),
    });

  const pago = (id: string) => ({
    id,
    event: "PAYMENT_RECEIVED",
    dateCreated: "2026-12-11 10:00:00",
    payment: { id: "pay_1", value: 100, netValue: 98.01, status: "RECEIVED", billingType: "PIX" },
  });

  const cadastroAtual = () => [...api.gateway.avisos.entries()];
  /** O único cadastro de avisos no gateway falso. */
  const cadastroUnico = () => {
    const todos = cadastroAtual();
    expect(todos).toHaveLength(1);
    const [id, dados] = todos[0] as [
      string,
      { endereco: string; token: string; email: string; chave: string },
    ];
    return { id, ...dados };
  };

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
    await pessoa("Ana Admin", "ana@pag.invalid", "Um", "administrador", null);
    await pessoa("Mia Membro", "mia@pag.invalid", "Um", "funcionario", "financeiro");
    await pessoa("Rui Sem 2FA", "rui@pag.invalid", "Um", "gestor_area", "financeiro");
    await pessoa("Otto Outra", "otto@pag.invalid", "Dois", "administrador", null);
    for (const k of ["ana", "mia", "otto"]) C[k] = await entrar(`${k}@pag.invalid`);
    C.rui = await entrar("rui@pag.invalid", false);
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("começa sem conta; o membro da área e quem não tem o 2FA não configuram", async () => {
    const r = await pedir("GET", "/financeiro/pagamentos", C.ana as string);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toEqual({ contas: [], avisos: [] });
    expect((await pedir("GET", "/financeiro/pagamentos", C.mia as string)).statusCode).toBe(403);
    const corpo = { gateway: "asaas", ambiente: "testes", chave: CHAVE };
    expect((await pedir("POST", "/financeiro/pagamentos", C.mia as string, corpo)).statusCode).toBe(403);
    const semDois = await pedir("POST", "/financeiro/pagamentos", C.rui as string, corpo);
    expect(semDois.statusCode).toBe(403);
    expect(semDois.json().code).toBe("SEGUNDO_FATOR_NECESSARIO");
    expect(api.gateway.pedidos).toEqual([]);
  });

  it("a chave recusada não grava nada nem cadastra avisos", async () => {
    const r = await pedir("POST", "/financeiro/pagamentos", C.ana as string, {
      gateway: "asaas",
      ambiente: "producao",
      chave: "errada_chave_de_producao_123",
    });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toMatchObject({
      code: "GATEWAY",
      message: expect.stringMatching(/não aceitou a chave/),
    });
    expect(cadastroAtual()).toHaveLength(0);
    expect((await dono.query("select 1 from contas_de_pagamentos")).rowCount).toBe(0);
  });

  it("liga: testa, cadastra os avisos com token próprio, cria a carteira e guarda a chave cifrada", async () => {
    const r = await pedir("POST", "/financeiro/pagamentos", C.ana as string, {
      gateway: "asaas",
      ambiente: "testes",
      chave: CHAVE,
    });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.body).not.toContain(CHAVE);
    const { conta, teste } = r.json();
    contaId = conta.id;
    expect(teste).toEqual({ ok: true, saldoCentavos: 123_456, mensagem: "A chave funcionou." });
    expect(conta).toMatchObject({
      gateway: "asaas",
      ambiente: "testes",
      situacao: "ligada",
      finalDaChave: "K9z1",
      notificacoesDoGateway: false,
      enderecoDosAvisos: `${SITE}/api/publico/pagamentos/asaas/${contaId}`,
    });
    const cadastro = cadastroUnico();
    expect(cadastro.endereco).toBe(conta.enderecoDosAvisos);
    expect(cadastro.email).toBe("ana@pag.invalid");
    expect(cadastro.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(cadastro.token).not.toBe(CHAVE);
    const banco_ = await dono.query<{ chave_cifrada: Buffer; resumo_do_token: string }>(
      "select chave_cifrada, resumo_do_token from contas_de_pagamentos",
    );
    expect(banco_.rows[0]?.chave_cifrada.toString("latin1")).not.toContain("chave_de_teste");
    expect(banco_.rows[0]?.resumo_do_token).not.toContain(cadastro.token);
    const carteira = await dono.query("select nome, tipo, moeda from contas_financeiras where id = $1", [
      conta.contaFinanceiraId,
    ]);
    expect(carteira.rows[0]).toEqual({ nome: "Carteira Asaas", tipo: "carteira_de_pagamento", moeda: "BRL" });
    const auditoria = await dono.query<{ detalhes: unknown }>(
      "select detalhes from auditoria.eventos where acao = 'financeiro.ligou_pagamentos'",
    );
    expect(auditoria.rows).toEqual([{ detalhes: { gateway: "asaas", ambiente: "testes" } }]);
  });

  it("o aviso com o token certo é guardado uma vez; o repetido só soma", async () => {
    const cadastro = cadastroUnico();
    const url = `/publico/pagamentos/asaas/${contaId}`;
    const a = await avisar(url, cadastro.token, pago("evt_um"));
    expect(a.statusCode, a.body).toBe(200);
    expect(a.json()).toEqual({ recebido: true, repetido: false });
    const b = await avisar(url, cadastro.token, pago("evt_um"));
    expect(b.json()).toEqual({ recebido: true, repetido: true });
    const lista = (await pedir("GET", "/financeiro/pagamentos", C.ana as string)).json();
    expect(lista.avisos).toEqual([
      expect.objectContaining({
        evento: "PAYMENT_RECEIVED",
        cobrancaNoGateway: "pay_1",
        situacao: "recebido",
        vezes: 2,
      }),
    ]);
    expect(lista.contas[0].ultimoAvisoEm).not.toBeNull();
  });

  it("recusa token errado, sem token, conta desconhecida, outro gateway e corpo sem id, sem guardar nada", async () => {
    const cadastro = cadastroUnico();
    const url = `/publico/pagamentos/asaas/${contaId}`;
    expect((await avisar(url, "x".repeat(43), pago("evt_dois"))).statusCode).toBe(401);
    expect((await avisar(url, null, pago("evt_dois"))).statusCode).toBe(401);
    expect((await avisar(url, CHAVE, pago("evt_dois"))).statusCode).toBe(401);
    expect(
      (
        await avisar(
          "/publico/pagamentos/asaas/0190f3c1-0000-7000-8000-000000000000",
          cadastro.token,
          pago("evt_dois"),
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (await avisar(`/publico/pagamentos/stripe/${contaId}`, cadastro.token, pago("evt_dois"))).statusCode,
    ).toBe(404);
    expect((await avisar(url, cadastro.token, { event: "PAYMENT_RECEIVED" })).statusCode).toBe(400);
    expect((await dono.query("select 1 from avisos_de_pagamento")).rowCount).toBe(1);
  });

  it("outra empresa não vê nem mexe", async () => {
    expect((await pedir("GET", "/financeiro/pagamentos", C.otto as string)).json()).toEqual({
      contas: [],
      avisos: [],
    });
    for (const fim of ["/testar", "/desligar", ""])
      expect(
        (
          await pedir("POST", `/financeiro/pagamentos/${contaId}${fim}`, C.otto as string, {
            notificacoesDoGateway: true,
          })
        ).statusCode,
      ).toBe(404);
    expect(cadastroAtual()).toHaveLength(1);
  });

  it("muda as notificações do gateway e testa a chave (a falha fica marcada e some quando volta)", async () => {
    const n = await pedir("POST", `/financeiro/pagamentos/${contaId}`, C.ana as string, {
      notificacoesDoGateway: true,
    });
    expect(n.statusCode, n.body).toBe(200);
    expect(n.json().conta.notificacoesDoGateway).toBe(true);
    api.gateway.foraDoAr = true;
    const falhou = await pedir("POST", `/financeiro/pagamentos/${contaId}/testar`, C.ana as string);
    expect(falhou.statusCode, falhou.body).toBe(200);
    expect(falhou.json().teste.ok).toBe(false);
    expect(falhou.json().conta).toMatchObject({
      situacao: "com_falha",
      falha: expect.stringMatching(/não respondeu/),
    });
    api.gateway.foraDoAr = false;
    const voltou = await pedir("POST", `/financeiro/pagamentos/${contaId}/testar`, C.ana as string);
    expect(voltou.json().conta).toMatchObject({ situacao: "ligada", falha: null, falhandoDesde: null });
  });

  it("trocar a chave tira o cadastro antigo e o token antigo deixa de valer", async () => {
    const antigo = cadastroUnico();
    const idAntigo = antigo.id;
    const r = await pedir("POST", "/financeiro/pagamentos", C.ana as string, {
      gateway: "asaas",
      ambiente: "testes",
      chave: OUTRA_CHAVE,
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().conta).toMatchObject({ id: contaId, finalDaChave: "Q7w2", notificacoesDoGateway: true });
    const agora = cadastroAtual() as [string, { token: string; chave: string }][];
    expect(agora).toHaveLength(1);
    expect(agora[0]?.[0]).not.toBe(idAntigo);
    expect(agora[0]?.[1].chave).toBe(OUTRA_CHAVE);
    const url = `/publico/pagamentos/asaas/${contaId}`;
    expect((await avisar(url, antigo.token, pago("evt_tres"))).statusCode).toBe(401);
    expect((await avisar(url, agora[0]?.[1].token ?? null, pago("evt_tres"))).statusCode).toBe(200);
    expect(
      (
        await dono.query(
          "select count(*)::int as n from contas_financeiras where tipo = 'carteira_de_pagamento'",
        )
      ).rows[0],
    ).toEqual({ n: 1 });
  });

  it("desligar tira o cadastro e a rota pública para de receber", async () => {
    const cadastro = cadastroUnico();
    const r = await pedir("POST", `/financeiro/pagamentos/${contaId}/desligar`, C.ana as string);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().conta.situacao).toBe("desligada");
    expect(cadastroAtual()).toHaveLength(0);
    expect(
      (await avisar(`/publico/pagamentos/asaas/${contaId}`, cadastro.token, pago("evt_quatro"))).statusCode,
    ).toBe(404);
    const acoes = await dono.query<{ acao: string }>(
      "select acao from auditoria.eventos where acao like 'financeiro.%pagamentos' order by ocorrido_em",
    );
    expect(acoes.rows.map((l) => l.acao)).toEqual([
      "financeiro.ligou_pagamentos",
      "financeiro.mudou_pagamentos",
      "financeiro.trocou_chave_de_pagamentos",
      "financeiro.desligou_pagamentos",
    ]);
  });
});
