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

import { randomUUID } from "node:crypto";
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { avaliarAcao, resumoDaAcao } from "@mago-os/nucleo/agentes";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { conferirContasDePagamentos, executarFerramentaDoFinanceiro } from "@mago-os/nucleo/financeiro";
import { catalogoDeModulos, permissoesNaEmpresa } from "@mago-os/nucleo/permissoes";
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
  const P: Record<string, string> = {};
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
    P.ana = await pessoa("Ana Admin", "ana@pag.invalid", "Um", "administrador", null);
    P.mia = await pessoa("Mia Membro", "mia@pag.invalid", "Um", "funcionario", "financeiro");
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
    // Sem a referência de um lançamento: guardado e ignorado (cobrança feita fora do Mago OS).
    expect(a.json()).toEqual({ recebido: true, repetido: false, processado: "ignorado" });
    const b = await avisar(url, cadastro.token, pago("evt_um"));
    expect(b.json()).toEqual({ recebido: true, repetido: true, processado: "ignorado" });
    const lista = (await pedir("GET", "/financeiro/pagamentos", C.ana as string)).json();
    expect(lista.avisos).toEqual([
      expect.objectContaining({
        evento: "PAYMENT_RECEIVED",
        cobrancaNoGateway: "pay_1",
        situacao: "ignorado",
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

  // ---------- Baixa automática (parte 2) ----------

  const hoje = new Date().toISOString().slice(0, 10);
  let receita = "";
  let tarifas = "";
  let preparado = false;

  async function aReceber(descricao: string, valorCentavos: number) {
    if (!preparado) {
      preparado = true;
      await dono.query("update empresas set fuso_horario = 'UTC'");
      const m = await pedir("POST", "/financeiro/categorias/modelo", C.ana as string, {
        modelo: "servicos",
        modo: "trocar",
      });
      expect(m.statusCode, m.body).toBe(200);
      const cats = (await pedir("GET", "/financeiro/categorias", C.ana as string)).json().categorias as {
        id: string;
        tipo: string;
        nivel: number;
        nome: string;
      }[];
      receita = [...cats].filter((c) => c.tipo === "receita").sort((a, b) => b.nivel - a.nivel)[0]
        ?.id as string;
      tarifas = cats.find((c) => c.tipo === "despesa" && /^tarifa/i.test(c.nome))?.id ?? "";
    }
    const r = await pedir("POST", "/financeiro/lancamentos", C.ana as string, {
      tipo: "receita",
      descricao,
      valorCentavos,
      vencimento: hoje,
      categoriaId: receita,
      responsavelId: P.mia,
    });
    expect(r.statusCode, r.body).toBe(201);
    return (r.json().ids as string[])[0] as string;
  }

  const cobranca = (evento: string, id: string, lancamentoId: string, valor: number, liquido: number) => ({
    id,
    event: evento,
    dateCreated: `${hoje} 10:00:00`,
    payment: {
      id: `pay_${lancamentoId.slice(-6)}`,
      value: valor,
      netValue: liquido,
      billingType: evento === "PAYMENT_CONFIRMED" ? "CREDIT_CARD" : "PIX",
      status:
        evento === "PAYMENT_CONFIRMED"
          ? "CONFIRMED"
          : evento === "PAYMENT_REFUNDED"
            ? "REFUNDED"
            : "RECEIVED",
      dueDate: hoje,
      clientPaymentDate: hoje,
      confirmedDate: hoje,
      externalReference: lancamentoId,
    },
  });

  const avisarAgora = (corpo: unknown) =>
    avisar(`/publico/pagamentos/asaas/${contaId}`, cadastroUnico().token, corpo);

  const lancamento = async (id: string) => {
    const r = await pedir("GET", `/financeiro/lancamentos/${id}`, C.ana as string);
    expect(r.statusCode, r.body).toBe(200);
    return r.json();
  };

  const avisosDe = async (email: string, tipo: string) =>
    (
      await dono.query<{ texto: string }>(
        "select texto from avisos where tipo = $1 and pessoa_id = (select id from pessoas where email = $2)",
        [tipo, email],
      )
    ).rows.map((x) => x.texto);

  it("Pix pago: baixa na carteira, tarifa lançada como despesa paga, avisa o responsável, uma vez só", async () => {
    const id = await aReceber("Consultoria Pix", 10_000);
    const r = await avisarAgora(cobranca("PAYMENT_RECEIVED", "evt_pix", id, 100, 98.01));
    expect(r.json()).toEqual({ recebido: true, repetido: false, processado: "processado" });
    const ficha = await lancamento(id);
    expect(ficha.lancamento.situacao).toBe("pago");
    const carteira = (await pedir("GET", "/financeiro/pagamentos", C.ana as string)).json().contas[0]
      .contaFinanceiraId as string;
    expect(ficha.baixas).toEqual([
      expect.objectContaining({
        valorPagoCentavos: 10_000,
        contaId: carteira,
        pagoEm: hoje,
        automatica: true,
        feitaPor: null,
      }),
    ]);
    const tarifa = await dono.query<{
      valor_centavos: string;
      situacao: string;
      categoria_id: string | null;
    }>(
      "select valor_centavos, situacao, categoria_id from lancamentos_financeiros where descricao = 'Tarifa do Asaas: Consultoria Pix'",
    );
    expect(tarifas).not.toBe("");
    expect(tarifa.rows).toEqual([{ valor_centavos: "199", situacao: "pago", categoria_id: tarifas }]);
    expect(await avisosDe("mia@pag.invalid", "pagamento_recebido")).toEqual([
      expect.stringContaining('"Consultoria Pix" foi paga'),
    ]);
    // O saldo da carteira bate com o líquido do Asaas.
    const saldos = (await pedir("GET", "/financeiro/saldos", C.ana as string)).json().saldos as {
      contaId: string;
      saldoCentavos: number;
    }[];
    expect(saldos.find((s) => s.contaId === carteira)?.saldoCentavos).toBe(9_801);
    // O mesmo aviso de novo não dá outra baixa.
    const deNovo = await avisarAgora(cobranca("PAYMENT_RECEIVED", "evt_pix", id, 100, 98.01));
    expect(deNovo.json()).toMatchObject({ repetido: true });
    expect((await lancamento(id)).baixas).toHaveLength(1);
    expect(await avisosDe("mia@pag.invalid", "pagamento_recebido")).toHaveLength(1);
  });

  it("cartão: a baixa sai na confirmação; o recebido depois é ignorado", async () => {
    const id = await aReceber("Curso no cartão", 50_000);
    const c1 = await avisarAgora(cobranca("PAYMENT_CONFIRMED", "evt_cartao_1", id, 500, 480.51));
    expect(c1.json().processado).toBe("processado");
    expect((await lancamento(id)).lancamento.situacao).toBe("pago");
    const c2 = await avisarAgora(cobranca("PAYMENT_RECEIVED", "evt_cartao_2", id, 500, 480.51));
    expect(c2.json().processado).toBe("ignorado");
    expect((await lancamento(id)).baixas).toHaveLength(1);
    const lancadas = await dono.query(
      "select 1 from lancamentos_financeiros where descricao = 'Tarifa do Asaas: Curso no cartão'",
    );
    expect(lancadas.rowCount).toBe(1);
    expect(await avisosDe("mia@pag.invalid", "pagamento_recebido")).toEqual(
      expect.arrayContaining([expect.stringContaining('"Curso no cartão" foi confirmada no Asaas')]),
    );
  });

  it("pago com juros vira juros; estorno no Asaas avisa quem cuida e não estorna sozinho", async () => {
    const id = await aReceber("Atrasado com juros", 10_000);
    await avisarAgora(cobranca("PAYMENT_RECEIVED", "evt_juros", id, 102.5, 100.51));
    const ficha = await lancamento(id);
    expect(ficha.baixas[0]).toMatchObject({ valorPagoCentavos: 10_250, jurosCentavos: 250 });
    const e = await avisarAgora(cobranca("PAYMENT_REFUNDED", "evt_estorno", id, 102.5, 100.51));
    expect(e.json().processado).toBe("processado");
    expect((await lancamento(id)).lancamento.situacao).toBe("pago");
    expect(await avisosDe("ana@pag.invalid", "pagamento_estornado")).toEqual([
      expect.stringContaining('"Atrasado com juros" foi estornado no Asaas'),
    ]);
  });

  it("lançamento cancelado: o aviso falha e avisa quem cuida dos pagamentos", async () => {
    const id = await aReceber("Cancelado antes", 3_000);
    const cancelou = await pedir("POST", `/financeiro/lancamentos/${id}/cancelar`, C.ana as string, {
      motivo: "Cliente desistiu",
    });
    expect(cancelou.statusCode, cancelou.body).toBeLessThan(300);
    const r = await avisarAgora(cobranca("PAYMENT_RECEIVED", "evt_cancelado", id, 30, 29));
    expect(r.statusCode).toBe(200);
    expect(r.json().processado).toBe("falhou");
    expect(await avisosDe("ana@pag.invalid", "pagamentos_com_falha")).toEqual([
      expect.stringContaining('"Cancelado antes" foi paga, mas o lançamento está cancelado'),
    ]);
    const lista = (await pedir("GET", "/financeiro/pagamentos", C.ana as string)).json().avisos as {
      situacao: string;
    }[];
    expect(lista[0]?.situacao).toBe("falhou");
  });

  it("a conferência de 6 em 6 horas avisa uma vez quando os avisos param no Asaas e limpa quando voltam", async () => {
    await dono.query(
      "update contas_de_pagamentos set ligada_em = now() - interval '1 day', conferida_em = null",
    );
    const conferir = () => conferirContasDePagamentos(api.poolApp, api.cofre, api.gateway.conectores, SITE);
    api.gateway.avisosInterrompidos = true;
    expect(await conferir()).toBe(1);
    expect(await conferir()).toBe(0);
    await dono.query("update contas_de_pagamentos set conferida_em = null");
    expect(await conferir()).toBe(1);
    const conta = (await pedir("GET", "/financeiro/pagamentos", C.ana as string)).json().contas[0];
    expect(conta).toMatchObject({
      situacao: "com_falha",
      falha: expect.stringMatching(/parou de mandar os avisos/),
    });
    expect(
      (await avisosDe("ana@pag.invalid", "pagamentos_com_falha")).filter((t) =>
        t.includes("parou de mandar"),
      ),
    ).toHaveLength(1);
    api.gateway.avisosInterrompidos = false;
    await dono.query("update contas_de_pagamentos set conferida_em = null");
    await conferir();
    expect((await pedir("GET", "/financeiro/pagamentos", C.ana as string)).json().contas[0].situacao).toBe(
      "ligada",
    );
  });

  // ---------- Cobranças (M10-05) ----------

  async function contato(nome: string, documento: string | null) {
    const r = await dono.query<{ id: string }>(
      `insert into contatos (empresa_id, tipo, nome, documento, papeis, criado_por)
       values ($1, 'pessoa', $2, $3, '{cliente}', $4) returning id`,
      [E.Um, nome, documento, P.ana],
    );
    const id = r.rows[0]?.id as string;
    await dono.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal, whatsapp)
       values ($1, $2, 'email', $3, true, false), ($1, $2, 'telefone', '+5511987654321', true, true)`,
      [E.Um, id, `${nome.split(" ")[0]?.toLowerCase()}@cliente.invalid`],
    );
    return id;
  }

  async function aReceberDe(descricao: string, valorCentavos: number, contatoId: string | null) {
    const id = await aReceber(descricao, valorCentavos);
    if (contatoId)
      await dono.query("update lancamentos_financeiros set contato_id = $2 where id = $1", [id, contatoId]);
    return id;
  }

  const cobrancasDe = async (lancamentoId: string) => {
    const r = await pedir("GET", `/financeiro/lancamentos/${lancamentoId}/cobrancas`, C.ana as string);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().cobrancas as { id: string; situacao: string; link: string | null; vencimento: string }[];
  };

  const gatewayIdDe = async (cobrancaId: string) =>
    (
      await dono.query<{ g: string }>("select cobranca_no_gateway as g from cobrancas where id = $1", [
        cobrancaId,
      ])
    ).rows[0]?.g as string;

  const eventoDaCobranca = (
    evento: string,
    idDoEvento: string,
    gatewayId: string,
    lancamentoId: string,
    valor: number,
  ) => ({
    id: idDoEvento,
    event: evento,
    dateCreated: `${hoje} 11:00:00`,
    payment: {
      id: gatewayId,
      value: valor,
      netValue: valor - 0.99,
      billingType: "PIX",
      status:
        evento === "PAYMENT_RECEIVED" ? "RECEIVED" : evento === "PAYMENT_OVERDUE" ? "OVERDUE" : "PENDING",
      dueDate: hoje,
      ...(evento === "PAYMENT_RECEIVED" ? { clientPaymentDate: hoje } : {}),
      externalReference: lancamentoId,
    },
  });

  it("gera a cobrança do que falta, com os juros, a multa e o desconto da empresa; o cliente é criado uma vez", async () => {
    const mudou = await pedir("POST", `/financeiro/pagamentos/${contaId}`, C.ana as string, {
      jurosAoMes: 1,
      multa: 2,
      desconto: 5,
    });
    expect(mudou.statusCode, mudou.body).toBe(200);
    expect(mudou.json().conta).toMatchObject({ jurosAoMes: 1, multa: 2, desconto: 5 });
    const bia = await contato("Bia Cliente", "12345678909");
    const id = await aReceberDe("Mensalidade de janeiro", 20_000, bia);
    const r = await pedir("POST", `/financeiro/lancamentos/${id}/cobrancas`, C.ana as string, {
      forma: "pix",
    });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().cobranca).toMatchObject({
      lancamentoId: id,
      contatoId: bia,
      forma: "pix",
      valorCentavos: 20_000,
      situacao: "gerada",
      vencimento: hoje,
      link: expect.stringMatching(/^https:\/\//),
      criadaPorPessoaId: P.ana,
    });
    expect(api.gateway.cobrancasPedidas.at(-1)).toMatchObject({
      referencia: id,
      valorCentavos: 20_000,
      jurosAoMes: 1,
      multa: 2,
      descontoCentavos: 1_000,
    });
    // Uma em andamento por lançamento.
    const de_novo = await pedir("POST", `/financeiro/lancamentos/${id}/cobrancas`, C.ana as string, {
      forma: "boleto",
    });
    expect(de_novo.statusCode).toBe(400);
    expect(de_novo.json().message).toMatch(/já tem uma cobrança/);
    // Outro lançamento do mesmo contato não cria o cliente de novo.
    const clientes = api.gateway.clientes.length;
    const outro = await aReceberDe("Mensalidade de fevereiro", 20_000, bia);
    expect(
      (
        await pedir("POST", `/financeiro/lancamentos/${outro}/cobrancas`, C.ana as string, {
          forma: "boleto",
        })
      ).statusCode,
    ).toBe(201);
    expect(api.gateway.clientes.length).toBe(clientes);
    expect(api.gateway.clientes.at(-1)).toMatchObject({ nome: "Bia Cliente" });
  });

  it("sem contato, sem CPF ou sem o segundo fator, não gera", async () => {
    const semContato = await aReceberDe("Sem contato", 5_000, null);
    const r1 = await pedir("POST", `/financeiro/lancamentos/${semContato}/cobrancas`, C.ana as string, {
      forma: "pix",
    });
    expect(r1.json().message).toMatch(/Ligue o lançamento ao contato/);
    const semCpf = await aReceberDe("Sem CPF", 5_000, await contato("Caio Semcpf", null));
    const r2 = await pedir("POST", `/financeiro/lancamentos/${semCpf}/cobrancas`, C.ana as string, {
      forma: "pix",
    });
    expect(r2.statusCode).toBe(400);
    expect(r2.json().message).toBe("Cadastre o CPF ou CNPJ de Caio Semcpf para gerar a cobrança.");
    const ontem = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const r3 = await pedir("POST", `/financeiro/lancamentos/${semCpf}/cobrancas`, C.ana as string, {
      forma: "pix",
      vencimento: ontem,
    });
    expect(r3.statusCode).toBe(400);
    const r4 = await pedir("POST", `/financeiro/lancamentos/${semCpf}/cobrancas`, C.rui as string, {
      forma: "pix",
    });
    expect(r4.statusCode).toBe(403);
    expect(r4.json().code).toBe("SEGUNDO_FATOR_NECESSARIO");
    expect(await dono.query("select 1 from cobrancas where lancamento_id = $1", [semCpf])).toMatchObject({
      rowCount: 0,
    });
  });

  it("a situação vem dos avisos: vista, vencida e paga (com a baixa)", async () => {
    const id = await aReceberDe("Projeto avulso", 30_000, await contato("Dani Paga", "98765432100"));
    const cobranca = (
      await pedir("POST", `/financeiro/lancamentos/${id}/cobrancas`, C.ana as string, {
        forma: "o_cliente_escolhe",
      })
    ).json().cobranca as { id: string };
    const g = await gatewayIdDe(cobranca.id);
    const viu = await avisarAgora(eventoDaCobranca("PAYMENT_CHECKOUT_VIEWED", "evt_viu", g, id, 300));
    expect(viu.json().processado).toBe("processado");
    expect((await cobrancasDe(id))[0]).toMatchObject({ situacao: "vista", vistaEm: expect.any(String) });
    await avisarAgora(eventoDaCobranca("PAYMENT_OVERDUE", "evt_venceu", g, id, 300));
    expect((await cobrancasDe(id))[0]?.situacao).toBe("vencida");
    await avisarAgora(eventoDaCobranca("PAYMENT_RECEIVED", "evt_pagou", g, id, 300));
    expect((await cobrancasDe(id))[0]).toMatchObject({ situacao: "paga", pagaEm: hoje });
    expect((await lancamento(id)).lancamento.situacao).toBe("pago");
    // O aviso atrasado de vencida não volta a paga para trás.
    await avisarAgora(eventoDaCobranca("PAYMENT_OVERDUE", "evt_atrasado", g, id, 300));
    expect((await cobrancasDe(id))[0]?.situacao).toBe("paga");
    // A paga não se cancela.
    const cancelar = await pedir("POST", `/financeiro/cobrancas/${cobranca.id}/cancelar`, C.ana as string);
    expect(cancelar.statusCode).toBe(400);
  });

  it("segunda via cancela a anterior no Asaas e gera outra; cancelar tira do Asaas", async () => {
    const id = await aReceberDe("Consultoria vencida", 12_000, await contato("Edu Segunda", "11144477735"));
    const primeira = (
      await pedir("POST", `/financeiro/lancamentos/${id}/cobrancas`, C.ana as string, { forma: "boleto" })
    ).json().cobranca as { id: string };
    const g1 = await gatewayIdDe(primeira.id);
    const depois = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    const r = await pedir("POST", `/financeiro/cobrancas/${primeira.id}/segunda-via`, C.ana as string, {
      vencimento: depois,
    });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().cobranca).toMatchObject({
      substituiId: primeira.id,
      vencimento: depois,
      forma: "boleto",
    });
    expect(api.gateway.cobrancas.get(g1)?.situacao).toBe("cancelada");
    const lista = await cobrancasDe(id);
    expect(lista.map((x) => x.situacao)).toEqual(["gerada", "cancelada"]);
    const atual = lista[0] as { id: string };
    const cancelou = await pedir("POST", `/financeiro/cobrancas/${atual.id}/cancelar`, C.ana as string);
    expect(cancelou.statusCode, cancelou.body).toBe(200);
    expect(cancelou.json().cobranca).toMatchObject({
      situacao: "cancelada",
      canceladaEm: expect.any(String),
    });
    expect(api.gateway.cobrancas.get(await gatewayIdDe(atual.id))?.situacao).toBe("cancelada");
    const auditoria = await dono.query<{ acao: string }>(
      "select acao from auditoria.eventos where alvo->>'id' = $1 order by ocorrido_em",
      [id],
    );
    expect(auditoria.rows.map((x) => x.acao)).toEqual(
      expect.arrayContaining([
        "financeiro.gerou_cobranca",
        "financeiro.gerou_segunda_via",
        "financeiro.cancelou_cobranca",
      ]),
    );
  });

  it("agente: criar_cobranca pede a aprovação de uma pessoa; aprovada, gera com a permissão de quem pediu", async () => {
    const id = await aReceberDe("Cobrança do agente", 8_000, await contato("Fabi Agente", "52998224725"));
    const avaliacao = await comEmpresa(api.poolApp, E.Um as string, (c) =>
      avaliarAcao(c, { id: randomUUID(), tipo: "interno" }, "criar_cobranca", {
        lancamentoId: id,
        forma: "pix",
      }),
    );
    expect(avaliacao).toBe("aprovacao");
    const externo = await comEmpresa(api.poolApp, E.Um as string, (c) =>
      avaliarAcao(c, { id: randomUUID(), tipo: "externo" }, "criar_cobranca", {
        lancamentoId: id,
        forma: "pix",
      }),
    );
    expect(externo).toBe("aprovacao");
    const resumo = await comEmpresa(api.poolApp, E.Um as string, (c) =>
      resumoDaAcao(c, "criar_cobranca", { lancamentoId: id, forma: "pix", vencimento: "2027-01-10" }),
    );
    expect(resumo).toContain("Gerar no Asaas a cobrança de “Cobrança do agente” para “Fabi Agente” por Pix");
    expect(resumo).toContain("10/01/2027");
    const permissoes = await permissoesNaEmpresa(
      api.poolApp,
      P.ana as string,
      E.Um as string,
      catalogoDeModulos(),
    );
    if (!permissoes) throw new Error("sem permissões");
    const ctx = {
      poolApp: api.poolApp,
      empresaId: E.Um as string,
      permissoes: [permissoes],
      pessoaId: P.ana as string,
    };
    // Sem o cofre e os conectores (ambiente sem pagamentos), recusa.
    await expect(
      executarFerramentaDoFinanceiro(ctx, "criar_cobranca", { lancamentoId: id, forma: "pix" }),
    ).rejects.toThrow(/desligadas/);
    const feito = (await executarFerramentaDoFinanceiro(
      { ...ctx, pagamentos: { cofre: api.cofre, conectores: api.gateway.conectores } },
      "criar_cobranca",
      { lancamentoId: id, forma: "pix" },
    )) as { cobranca: { situacao: string; link: string } };
    expect(feito.cobranca).toMatchObject({ situacao: "gerada", link: expect.stringMatching(/^https:/) });
    const visto = (await executarFerramentaDoFinanceiro(ctx, "ver_cobranca", { lancamentoId: id })) as {
      cobrancas: unknown[];
    };
    expect(visto.cobrancas).toHaveLength(1);
  });

  it("a outra empresa não vê nem mexe nas cobranças", async () => {
    const id = await aReceberDe("Segredo da cobrança", 4_000, await contato("Gil Isolado", "39053344705"));
    const cb = (
      await pedir("POST", `/financeiro/lancamentos/${id}/cobrancas`, C.ana as string, { forma: "pix" })
    ).json().cobranca as { id: string };
    expect((await pedir("GET", `/financeiro/lancamentos/${id}/cobrancas`, C.otto as string)).statusCode).toBe(
      404,
    );
    expect(
      (await pedir("POST", `/financeiro/cobrancas/${cb.id}/cancelar`, C.otto as string)).statusCode,
    ).not.toBe(200);
    const outraEmpresa = await comEmpresa(
      api.poolApp,
      E.Dois as string,
      async (c) => (await c.query("select 1 from cobrancas")).rowCount,
    );
    expect(outraEmpresa).toBe(0);
  });

  it("manda a cobrança ao contato pela conversa: só com a mensagem do link, na conversa dele", async () => {
    const leo = await contato("Leo Conversa", "71428793860");
    const id = await aReceberDe("Instalação", 15_000, leo);
    const cb = (
      await pedir("POST", `/financeiro/lancamentos/${id}/cobrancas`, C.ana as string, { forma: "pix" })
    ).json().cobranca as { id: string; link: string };
    const canal = (
      await dono.query<{ id: string }>(
        `insert into canais_de_contato (empresa_id, nome, provedor, situacao, identificador, criado_por, finalidade)
         values ($1, 'WhatsApp', 'evolution', 'conectado', '+5511900001111', $2, 'clientes') returning id`,
        [E.Um, P.ana],
      )
    ).rows[0]?.id as string;
    const conversa = (
      await dono.query<{ id: string }>(
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador)
         values ($1, $2, $3, '+5511987654321') returning id`,
        [E.Um, canal, leo],
      )
    ).rows[0]?.id as string;
    const mensagem = async (texto: string) =>
      (
        await dono.query<{ id: string }>(
          `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, autor_pessoa_id,
             tipo, texto, entrega)
           values ($1, $2, $3, 'saiu', 'pessoa', $4, 'texto', $5, 'enviada') returning id`,
          [E.Um, conversa, canal, P.ana, texto],
        )
      ).rows[0]?.id as string;
    const semLink = await mensagem("Oi Leo, tudo bem?");
    const r1 = await pedir("POST", `/financeiro/cobrancas/${cb.id}/enviada`, C.ana as string, {
      conversaId: conversa,
      mensagemId: semLink,
    });
    expect(r1.statusCode).toBe(400);
    expect(r1.json().message).toMatch(/não saiu na conversa/);
    const comLink = await mensagem(`Oi Leo, segue o link para pagar: ${cb.link}`);
    const r2 = await pedir("POST", `/financeiro/cobrancas/${cb.id}/enviada`, C.ana as string, {
      conversaId: conversa,
      mensagemId: comLink,
    });
    expect(r2.statusCode, r2.body).toBe(200);
    expect(r2.json().cobranca.enviadaEm).toEqual(expect.any(String));
    // A mensagem de outra cobrança (outro contato) não conta.
    const outro = await aReceberDe("De outro", 5_000, await contato("Nina Outra", "86288366757"));
    const cb2 = (
      await pedir("POST", `/financeiro/lancamentos/${outro}/cobrancas`, C.ana as string, { forma: "pix" })
    ).json().cobranca as { id: string };
    const r3 = await pedir("POST", `/financeiro/cobrancas/${cb2.id}/enviada`, C.ana as string, {
      conversaId: conversa,
      mensagemId: comLink,
    });
    expect(r3.statusCode).toBe(400);
    const audit = await dono.query(
      "select 1 from auditoria.eventos where acao = 'financeiro.enviou_cobranca' and alvo->>'id' = $1",
      [id],
    );
    expect(audit.rowCount).toBe(1);
  });

  it("link avulso: valor fixo ou do catálogo; cada pagamento vira um lançamento pago, ligado ao contato pelo CPF", async () => {
    const semValor = await pedir("POST", "/financeiro/links-de-pagamento", C.ana as string, {
      nome: "Sem valor",
      forma: "pix",
    });
    expect(semValor.statusCode).toBe(400);
    const sem2fa = await pedir("POST", "/financeiro/links-de-pagamento", C.rui as string, {
      nome: "Sem 2FA",
      forma: "pix",
      valorCentavos: 10_000,
    });
    expect(sem2fa.statusCode).toBe(403);
    const item = (
      await dono.query<{ id: string }>(
        "insert into itens_do_catalogo (empresa_id, tipo, nome, preco_centavos) values ($1, 'servico', 'Aula avulsa', 8000) returning id",
        [E.Um],
      )
    ).rows[0]?.id as string;
    const r = await pedir("POST", "/financeiro/links-de-pagamento", C.ana as string, {
      nome: "Aula avulsa",
      forma: "o_cliente_escolhe",
      itemDoCatalogoId: item,
      categoriaId: receita,
      responsavelId: P.mia,
    });
    expect(r.statusCode, r.body).toBe(201);
    const link = r.json().link as { id: string; url: string; valorCentavos: number };
    expect(link).toMatchObject({ valorCentavos: 8_000, situacao: "ativo", pagamentos: 0 });
    expect(link.url).toMatch(/^https:\/\//);
    const noGateway = (
      await dono.query<{ g: string }>("select link_no_gateway as g from links_de_pagamento where id = $1", [
        link.id,
      ])
    ).rows[0]?.g as string;
    expect(api.gateway.links.get(noGateway)).toMatchObject({ valorCentavos: 8_000, referencia: link.id });

    // Quem pagou já é contato (pelo CPF): o lançamento nasce ligado a ele, pago, com a baixa.
    const olga = await contato("Olga Pagou", "15350946056");
    api.gateway.clientesDeFora.set("cus_olga", { nome: "Olga", documento: "15350946056", email: null });
    const pagamento = (idDoEvento: string, gatewayId: string, cliente: string) => ({
      id: idDoEvento,
      event: "PAYMENT_RECEIVED",
      dateCreated: `${hoje} 12:00:00`,
      payment: {
        id: gatewayId,
        value: 80,
        netValue: 79.01,
        billingType: "PIX",
        status: "RECEIVED",
        dueDate: hoje,
        clientPaymentDate: hoje,
        paymentLink: noGateway,
        customer: cliente,
        invoiceUrl: "https://sandbox.asaas.invalid/i/pay_link1",
      },
    });
    const a1 = await avisarAgora(pagamento("evt_link1", "pay_link1", "cus_olga"));
    expect(a1.json().processado, a1.body).toBe("processado");
    const nasceu = await dono.query<{
      id: string;
      contato_id: string;
      situacao: string;
      responsavel_id: string;
    }>(
      `select l.id, l.contato_id, l.situacao, l.responsavel_id from lancamentos_financeiros l
         join cobrancas cb on cb.lancamento_id = l.id where cb.cobranca_no_gateway = 'pay_link1'`,
    );
    expect(nasceu.rows[0]).toMatchObject({ contato_id: olga, situacao: "pago", responsavel_id: P.mia });
    expect((await cobrancasDe(nasceu.rows[0]?.id as string))[0]).toMatchObject({
      situacao: "paga",
      linkDePagamentoId: link.id,
    });
    // O aviso repetido (outro evento do mesmo pagamento) não cria outro lançamento.
    await avisarAgora({ ...pagamento("evt_link1b", "pay_link1", "cus_olga"), event: "PAYMENT_CONFIRMED" });
    // Quem não é contato: o lançamento fica sem contato.
    api.gateway.clientesDeFora.set("cus_novo", {
      nome: "Novo",
      documento: "11122233396",
      email: "novo@x.invalid",
    });
    await avisarAgora(pagamento("evt_link2", "pay_link2", "cus_novo"));
    const doLink = await dono.query<{ contato_id: string | null }>(
      `select l.contato_id from lancamentos_financeiros l join cobrancas cb on cb.lancamento_id = l.id
        where cb.link_de_pagamento_id = $1 order by l.criado_em`,
      [link.id],
    );
    expect(doLink.rows).toEqual([{ contato_id: olga }, { contato_id: null }]);
    const lista = (await pedir("GET", "/financeiro/links-de-pagamento", C.ana as string)).json().links as {
      id: string;
      pagamentos: number;
    }[];
    expect(lista.find((k) => k.id === link.id)?.pagamentos).toBe(2);

    // Desativar tira do Asaas; o pagamento que chega depois de um link desconhecido é ignorado.
    const d = await pedir("POST", `/financeiro/links-de-pagamento/${link.id}/desativar`, C.ana as string);
    expect(d.statusCode, d.body).toBe(200);
    expect(d.json().link.situacao).toBe("desativado");
    expect(api.gateway.links.get(noGateway)?.ativo).toBe(false);
    const estranho = await avisarAgora({
      ...pagamento("evt_link3", "pay_link3", "cus_novo"),
      payment: { ...pagamento("x", "pay_link3", "cus_novo").payment, paymentLink: "lnk_de_fora" },
    });
    expect(estranho.json().processado).toBe("ignorado");
    // A outra empresa não vê os links.
    expect(
      (await pedir("GET", "/financeiro/links-de-pagamento", C.otto as string)).json().links ?? [],
    ).toHaveLength(0);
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
      "financeiro.mudou_pagamentos",
      "financeiro.desligou_pagamentos",
    ]);
  });
});
