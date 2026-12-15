/**
 * Faturas, propostas e contratos do cliente no portal (M11-10, decisão 0113): as abas nascem desligadas (404), o
 * alcance (o contato; com "vê tudo", a organização; nunca outro cliente nem outra empresa), o que entra em cada aba
 * (sem a conta cancelada, sem a sem cobrança, sem o rascunho e a proposta substituída), o recibo só da paga, a segunda
 * via que vira um chamado (uma só por fatura aberta) e o resumo no início.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";

describe.skipIf(!bancoDisponivel)("faturas, propostas e contratos do cliente no portal", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  const C: Record<string, string> = {};
  const K: Record<string, string> = {};
  /** O cookie do portal de cada cliente. */
  const S: Record<string, string> = {};
  let ip = 0;
  const novoIp = () => {
    ip += 1;
    return `198.18.98.${ip}`;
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

  const pedir = (metodo: "GET" | "POST", url: string, cookie: string, corpo?: unknown) =>
    api.app.inject({
      method: metodo,
      url,
      headers: { cookie, origin: SITE, ...(corpo ? { "content-type": "application/json" } : {}) },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });

  const doCliente = (
    metodo: "GET" | "POST",
    url: string,
    cookie: string | undefined,
    corpo?: unknown,
    origem = SITE,
  ) =>
    api.app.inject({
      method: metodo,
      url,
      headers: {
        "x-forwarded-for": novoIp(),
        origin: origem,
        ...(cookie ? { cookie } : {}),
        ...(corpo ? { "content-type": "application/json" } : {}),
      },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });

  async function pessoa(
    nome: string,
    email: string,
    empresa: string,
    perfil: "administrador" | "gestor_area" | "funcionario",
    area: string | null,
  ) {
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
      [E[empresa], id, perfil, area],
    );
    return id;
  }

  async function contato(
    empresa: string,
    nome: string,
    o: { email?: string; telefone?: string; tipo?: "pessoa" | "organizacao" } = {},
  ) {
    const id = (
      await dono.query<{ id: string }>(
        "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, $2, $3, $4) returning id",
        [E[empresa], o.tipo ?? "pessoa", nome, empresa === "Um" ? P.ana : P.otto],
      )
    ).rows[0]?.id as string;
    if (o.email)
      await dono.query(
        `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
         values ($1, $2, 'email', $3, true)`,
        [E[empresa], id, o.email],
      );
    if (o.telefone)
      await dono.query(
        `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal, whatsapp)
         values ($1, $2, 'telefone', $3, true, true)`,
        [E[empresa], id, o.telefone],
      );
    return id;
  }

  /** Convida pela ficha e entra pelo link do e-mail; devolve o cookie do portal. */
  async function noPortal(admin: string, contatoId: string, email: string, endereco: string, veTudo = false) {
    const convite = await pedir("POST", `/contatos/${contatoId}/portal/convidar`, admin, {
      veTudoDaOrganizacao: veTudo,
    });
    expect(convite.statusCode, convite.body).toBe(200);
    const e = api.emails
      .filter((x) => x.tipo === "enviarAoContato")
      .map((x) => x.argumentos[0] as { para: string; text: string })
      .filter((x) => x.para === email)
      .at(-1);
    const token = /\/entrar#([A-Za-z0-9_-]{43})/.exec(e?.text ?? "")?.[1];
    const r = await doCliente("POST", `/publico/portal/${endereco}/entrar`, undefined, { token });
    expect(r.statusCode, r.body).toBe(200);
    const c = ([] as string[])
      .concat((r.headers["set-cookie"] as string | string[] | undefined) ?? [])
      .find((x) => x.startsWith("mago_portal="));
    return (c ?? "").split(";")[0] as string;
  }

  const portal = (metodo: "GET" | "POST", caminho: string, cookie: string | undefined, corpo?: unknown) =>
    doCliente(metodo, `/publico/portal/loja-um${caminho}`, cookie, corpo);

  let contaDePagamentos = "";
  let numero = 0;
  /** Uma conta a receber e, se pedir, a cobrança dela (direto no banco, como o gateway deixaria). */
  async function fatura(
    contatoId: string,
    descricao: string,
    vencimento: string,
    o: {
      situacao?: "em_aberto" | "pago" | "cancelado";
      cobranca?: string | null;
      empresa?: string;
    } = {},
  ): Promise<string> {
    const empresa = E[o.empresa ?? "Um"] as string;
    const id = (
      await dono.query<{ id: string }>(
        `insert into lancamentos_financeiros (empresa_id, tipo, descricao, valor_centavos, vencimento, competencia,
                                              contato_id, situacao, pago_em, motivo_do_cancelamento, cancelado_em)
         values ($1, 'receita', $2, 150000, $3, date_trunc('month', $3::date), $4, $5,
                 case when $5 = 'pago' then $3::date end, case when $5 = 'cancelado' then 'Errado' end,
                 case when $5 = 'cancelado' then now() end)
         returning id`,
        [empresa, descricao, vencimento, contatoId, o.situacao ?? "em_aberto"],
      )
    ).rows[0]?.id as string;
    const situacao = o.cobranca === undefined ? "gerada" : o.cobranca;
    if (situacao) {
      numero += 1;
      await dono.query(
        `insert into cobrancas (empresa_id, conta_de_pagamentos_id, lancamento_id, contato_id, cobranca_no_gateway,
                                forma, valor_centavos, vencimento, situacao, link, boleto, cancelada_em, paga_em)
         values ($1, $2, $3, $4, $5, 'o_cliente_escolhe', 150000, $6, $7::text, $8, $9,
                 case when $7::text = 'cancelada' then now() end, case when $7::text = 'paga' then $6::date end)`,
        [
          empresa,
          contaDePagamentos,
          id,
          contatoId,
          `pay_${numero}`,
          vencimento,
          situacao,
          `https://sandbox.asaas.com/i/${numero}`,
          `https://sandbox.asaas.com/b/${numero}`,
        ],
      );
    }
    return id;
  }

  async function proposta(negocioId: string, titulo: string, situacao: string, n: number): Promise<string> {
    return (
      await dono.query<{ id: string }>(
        `insert into propostas (empresa_id, negocio_id, numero, titulo, situacao, valor_centavos, valida_ate,
                                token_hash, enviada_em, pdf_caminho, pdf_sha256)
         values ($1, $2, $3, $4, $5, 900000, '2031-01-31',
                 case when $5 <> 'rascunho' then encode(sha256(convert_to($4, 'UTF8')), 'hex') end,
                 case when $5 <> 'rascunho' then now() end,
                 case when $5 <> 'rascunho' then 'propostas/teste.pdf' end,
                 case when $5 <> 'rascunho' then repeat('c', 64) end)
         returning id`,
        [E.Um, negocioId, n, titulo, situacao],
      )
    ).rows[0]?.id as string;
  }

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const nome of ["Um", "Dois"]) {
      E[nome] = (
        await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [nome])
      ).rows[0]?.id as string;
    }
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", "Um", "administrador", null);
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador", null);
    for (const k of ["ana", "otto"]) C[k] = await entrar(`${k}@teste.invalid`);
    K.clara = await contato("Um", "Clara Moura", { email: "clara@teste.invalid" });
    K.davi = await contato("Um", "Davi Souza", { email: "davi@teste.invalid" });
    K.bia = await contato("Um", "Bia Fora", { email: "bia@teste.invalid" });
    K.acme = await contato("Um", "Acme", { tipo: "organizacao" });
    K.dora = await contato("Dois", "Dora Dois", { email: "dora@teste.invalid" });
    await dono.query(
      "insert into contatos_em_organizacoes (empresa_id, pessoa_id, organizacao_id) values ($1, $2, $3)",
      [E.Um, K.davi, K.acme],
    );
    for (const [admin, endereco] of [
      [C.ana, "loja-um"],
      [C.otto, "loja-dois"],
    ] as const) {
      expect((await pedir("POST", "/atendimento/central", admin as string, { endereco })).statusCode).toBe(
        200,
      );
      expect((await pedir("POST", "/atendimento/portal", admin as string, { ligado: true })).statusCode).toBe(
        200,
      );
    }
    S.clara = await noPortal(C.ana as string, K.clara as string, "clara@teste.invalid", "loja-um");
    S.davi = await noPortal(C.ana as string, K.davi as string, "davi@teste.invalid", "loja-um", true);
    S.bia = await noPortal(C.ana as string, K.bia as string, "bia@teste.invalid", "loja-um");
    S.dora = await noPortal(C.otto as string, K.dora as string, "dora@teste.invalid", "loja-dois");

    // O financeiro: a conta de pagamentos e as contas a receber, nas duas empresas.
    for (const [nome, pessoaId] of [
      ["Um", P.ana],
      ["Dois", P.otto],
    ] as const) {
      const contaFin = (
        await dono.query<{ id: string }>(
          "insert into contas_financeiras (empresa_id, nome, tipo) values ($1, 'Asaas', 'carteira_de_pagamento') returning id",
          [E[nome]],
        )
      ).rows[0]?.id;
      const id = (
        await dono.query<{ id: string }>(
          `insert into contas_de_pagamentos (empresa_id, gateway, ambiente, chave_cifrada, final_da_chave,
                                             resumo_do_token, conta_financeira_id, ligada_por)
           values ($1, 'asaas', 'testes', '\\x00', 'abcd', repeat($4, 64), $2, $3) returning id`,
          [E[nome], contaFin, pessoaId, nome === "Um" ? "a" : "b"],
        )
      ).rows[0]?.id as string;
      if (nome === "Um") contaDePagamentos = id;
      else K.pagamentosDois = id;
    }
    K.aberta = await fatura(K.clara as string, "Site: parcela 2", "2030-06-10");
    K.vencida = await fatura(K.clara as string, "Site: parcela 1", "2020-05-10");
    K.paga = await fatura(K.clara as string, "Entrada do site", "2020-04-10", {
      situacao: "pago",
      cobranca: "paga",
    });
    K.cancelada = await fatura(K.clara as string, "Lançada errado", "2030-06-10", { situacao: "cancelado" });
    K.semCobranca = await fatura(K.clara as string, "Sem cobrança", "2030-06-10", { cobranca: null });
    K.cobrancaCancelada = await fatura(K.clara as string, "Cobrança cancelada", "2030-06-10", {
      cobranca: "cancelada",
    });
    K.daAcme = await fatura(K.acme as string, "Mensalidade da Acme", "2030-07-10");
    K.daBia = await fatura(K.bia as string, "Fatura da Bia", "2030-06-10");
    const contaDois = contaDePagamentos;
    contaDePagamentos = K.pagamentosDois as string;
    K.daDora = await fatura(K.dora as string, "Fatura da Dora", "2030-06-10", { empresa: "Dois" });
    contaDePagamentos = contaDois;

    // As propostas: o negócio da Clara, com a enviada, um rascunho e uma substituída.
    let funil = (
      await dono.query<{ id: string }>(
        "select id from funis where empresa_id = $1 order by padrao desc limit 1",
        [E.Um],
      )
    ).rows[0]?.id;
    if (!funil)
      funil = (
        await dono.query<{ id: string }>(
          "insert into funis (empresa_id, nome, padrao) values ($1, 'Vendas', true) returning id",
          [E.Um],
        )
      ).rows[0]?.id;
    let etapa = (
      await dono.query<{ id: string }>(
        "select id from etapas_de_funil where empresa_id = $1 and funil_id = $2 order by ordem limit 1",
        [E.Um, funil],
      )
    ).rows[0]?.id;
    if (!etapa)
      etapa = (
        await dono.query<{ id: string }>(
          "insert into etapas_de_funil (empresa_id, funil_id, nome, tipo, ordem) values ($1, $2, 'Proposta', 'aberta', 1) returning id",
          [E.Um, funil],
        )
      ).rows[0]?.id;
    const negocio = async (contatoId: string, titulo: string) =>
      (
        await dono.query<{ id: string }>(
          `insert into negocios (empresa_id, titulo, contato_id, funil_id, etapa_id, origem)
           values ($1, $2, $3, $4, $5, 'manual') returning id`,
          [E.Um, titulo, contatoId, funil, etapa],
        )
      ).rows[0]?.id as string;
    const daClara = await negocio(K.clara as string, "Site da Clara");
    K.enviada = await proposta(daClara, "Site institucional", "enviada", 1);
    K.rascunho = await proposta(daClara, "Rascunho escondido", "rascunho", 2);
    K.substituida = await proposta(daClara, "Versão antiga", "substituida", 3);
    K.daBiaProposta = await proposta(
      await negocio(K.bia as string, "Da Bia"),
      "Proposta da Bia",
      "enviada",
      4,
    );

    // Os contratos: um ativo da Clara (com itens) e um encerrado; um da Bia.
    const contrato = async (contatoId: string, titulo: string, situacao: string) =>
      (
        await dono.query<{ id: string }>(
          `insert into contratos_financeiros (empresa_id, titulo, contato_id, valor_centavos, periodicidade,
                                              dia_do_vencimento, inicio, responsavel_id, proximo_vencimento,
                                              situacao, encerrado_em, motivo_do_encerramento)
           values ($1, $2, $3, 49900, 'mensal', 10, '2030-01-10', $4, '2030-07-10', $5,
                   case when $5 = 'encerrado' then now() end, case when $5 = 'encerrado' then 'Fim' end)
           returning id`,
          [E.Um, titulo, contatoId, P.ana, situacao],
        )
      ).rows[0]?.id as string;
    K.contrato = await contrato(K.clara as string, "Manutenção do site", "ativo");
    await dono.query(
      `insert into itens_dos_contratos_financeiros (empresa_id, contrato_id, posicao, nome, quantidade, preco_centavos)
       values ($1, $2, 1, 'Hospedagem', 1, 19900), ($1, $2, 2, 'Horas de suporte', 3, 10000)`,
      [E.Um, K.contrato],
    );
    K.encerrado = await contrato(K.clara as string, "Plano antigo", "encerrado");
    K.daBiaContrato = await contrato(K.bia as string, "Contrato da Bia", "ativo");
  }, 120_000);

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("cada aba nasce desligada: 404 e nada no início", async () => {
    for (const caminho of ["/faturas", "/propostas", "/contratos", `/faturas/${K.paga}/recibo`])
      expect((await portal("GET", caminho, S.clara)).statusCode).toBe(404);
    expect((await portal("POST", `/faturas/${K.vencida}/segunda-via`, S.clara)).statusCode).toBe(404);
    const inicio = await portal("GET", "/inicio", S.clara);
    expect(inicio.statusCode, inicio.body).toBe(200);
    expect(inicio.json().inicio.financeiro).toEqual({
      faturas: false,
      propostas: false,
      contratos: false,
      faturasEmAberto: [],
      propostasEsperando: 0,
    });
    // Sem sessão, nem com a aba ligada.
    const liga = await pedir("POST", "/atendimento/portal", C.ana as string, {
      mostraFaturas: true,
      mostraPropostas: true,
      mostraContratos: true,
    });
    expect(liga.statusCode, liga.body).toBe(200);
    expect(liga.json().portal).toMatchObject({
      mostraFaturas: true,
      mostraPropostas: true,
      mostraContratos: true,
    });
    expect((await portal("GET", "/faturas", undefined)).statusCode).toBe(401);
  });

  it("faturas: só as do cliente com cobrança, com a situação, o link e o boleto", async () => {
    const r = await portal("GET", "/faturas", S.clara);
    expect(r.statusCode, r.body).toBe(200);
    const faturas = r.json().faturas as {
      id: string;
      situacao: string;
      link: string | null;
      pagaEm: string | null;
    }[];
    expect(faturas.map((f) => f.id).sort()).toEqual([K.aberta, K.vencida, K.paga].sort());
    const por = Object.fromEntries(faturas.map((f) => [f.id, f]));
    expect(por[K.aberta as string]).toMatchObject({ situacao: "em_aberto", contato: "Clara Moura" });
    expect(por[K.aberta as string]?.link).toMatch(/^https:\/\/sandbox\.asaas\.com\/i\//);
    expect(por[K.vencida as string]).toMatchObject({ situacao: "vencida" });
    expect(por[K.paga as string]).toMatchObject({
      situacao: "paga",
      link: null,
      boleto: null,
      pagaEm: "2020-04-10",
    });
    // Com "vê tudo", o Davi vê as da Acme; a Clara não. A Bia só a dela.
    const davi = (await portal("GET", "/faturas", S.davi)).json().faturas as {
      id: string;
      contato: string;
    }[];
    expect(davi).toMatchObject([{ id: K.daAcme, contato: "Acme" }]);
    const bia = (await portal("GET", "/faturas", S.bia)).json().faturas as { id: string }[];
    expect(bia.map((f) => f.id)).toEqual([K.daBia]);
    // A outra empresa, com a aba ligada, não enxerga as da primeira.
    expect(
      (await pedir("POST", "/atendimento/portal", C.otto as string, { mostraFaturas: true })).statusCode,
    ).toBe(200);
    const dora = await doCliente("GET", "/publico/portal/loja-dois/faturas", S.dora);
    expect((dora.json().faturas as { id: string }[]).map((f) => f.id)).toEqual([K.daDora]);
    expect(
      (await doCliente("GET", `/publico/portal/loja-dois/faturas/${K.paga}/recibo`, S.dora)).statusCode,
    ).toBe(404);
  });

  it("o recibo só da fatura paga e do próprio cliente", async () => {
    const r = await portal("GET", `/faturas/${K.paga}/recibo`, S.clara);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({
      empresa: "Um",
      pagador: "Clara Moura",
      fatura: { id: K.paga, situacao: "paga", valorCentavos: 150000 },
    });
    expect((await portal("GET", `/faturas/${K.aberta}/recibo`, S.clara)).statusCode).toBe(404);
    expect((await portal("GET", `/faturas/${K.paga}/recibo`, S.bia)).statusCode).toBe(404);
    expect((await portal("GET", "/faturas/nao-e-id/recibo", S.clara)).statusCode).toBe(404);
  });

  it("a segunda via vira um chamado, um só enquanto estiver aberto; a paga não tem", async () => {
    const r = await portal("POST", `/faturas/${K.vencida}/segunda-via`, S.clara);
    expect(r.statusCode, r.body).toBe(201);
    const chamadoId = r.json().chamadoId as string;
    const de = await dono.query<{ titulo: string; descricao: string; origem: string; contato_id: string }>(
      "select titulo, descricao, origem, contato_id from chamados where id = $1",
      [chamadoId],
    );
    expect(de.rows[0]).toMatchObject({
      titulo: "Segunda via: Site: parcela 1",
      origem: "portal",
      contato_id: K.clara,
    });
    expect(de.rows[0]?.descricao).toContain("R$");
    expect(de.rows[0]?.descricao).toContain("10/05/2020");
    const deNovo = await portal("POST", `/faturas/${K.vencida}/segunda-via`, S.clara);
    expect(deNovo.statusCode).toBe(201);
    expect(deNovo.json().chamadoId).toBe(chamadoId);
    const chamados = (await portal("GET", "/chamados", S.clara)).json() as { chamados: { id: string }[] };
    expect(chamados.chamados.map((x) => x.id)).toContain(chamadoId);
    const paga = await portal("POST", `/faturas/${K.paga}/segunda-via`, S.clara);
    expect(paga.statusCode).toBe(400);
    expect(paga.body).toContain("segunda via");
    expect((await portal("POST", `/faturas/${K.daBia}/segunda-via`, S.clara)).statusCode).toBe(400);
    // De outra origem, recusado como os outros POST do portal.
    expect(
      (
        await doCliente(
          "POST",
          `/publico/portal/loja-um/faturas/${K.vencida}/segunda-via`,
          S.clara,
          undefined,
          "https://outro.invalid",
        )
      ).statusCode,
    ).toBe(404);
    const audit = await dono.query(
      "select 1 from auditoria.eventos where acao = 'portal.pediu_segunda_via' and empresa_id = $1",
      [E.Um],
    );
    expect(audit.rowCount).toBe(1);
  });

  it("propostas: só as enviadas, a versão mais nova, com o link da página do aceite", async () => {
    const r = await portal("GET", "/propostas", S.clara);
    expect(r.statusCode, r.body).toBe(200);
    const propostas = r.json().propostas as { id: string; situacao: string; link: string }[];
    expect(propostas.map((p) => p.id)).toEqual([K.enviada]);
    expect(propostas[0]).toMatchObject({
      situacao: "enviada",
      titulo: "Site institucional",
      contato: "Clara Moura",
    });
    expect(propostas[0]?.link).toMatch(/\/p\/[A-Za-z0-9_-]{43}$/);
    const bia = (await portal("GET", "/propostas", S.bia)).json().propostas as { id: string }[];
    expect(bia.map((p) => p.id)).toEqual([K.daBiaProposta]);
    expect((await portal("GET", "/propostas", S.davi)).json().propostas).toEqual([]);
  });

  it("contratos: os do cliente, com o valor do período, os itens e o encerrado sem próximo vencimento", async () => {
    const r = await portal("GET", "/contratos", S.clara);
    expect(r.statusCode, r.body).toBe(200);
    const contratos = r.json().contratos as {
      id: string;
      situacao: string;
      proximoVencimento: string | null;
    }[];
    expect(contratos.map((x) => x.id)).toEqual([K.contrato, K.encerrado]);
    expect(contratos[0]).toMatchObject({
      titulo: "Manutenção do site",
      valorCentavos: 49900,
      periodicidade: "mensal",
      proximoVencimento: "2030-07-10",
      itens: [
        { nome: "Hospedagem", quantidade: 1 },
        { nome: "Horas de suporte", quantidade: 3 },
      ],
    });
    expect(contratos[1]).toMatchObject({ situacao: "encerrado", proximoVencimento: null });
    const bia = (await portal("GET", "/contratos", S.bia)).json().contratos as { id: string }[];
    expect(bia.map((x) => x.id)).toEqual([K.daBiaContrato]);
  });

  it("o início mostra as faturas em aberto (vencidas primeiro) e as propostas esperando", async () => {
    const r = await portal("GET", "/inicio", S.clara);
    expect(r.statusCode, r.body).toBe(200);
    const f = r.json().inicio.financeiro as { faturasEmAberto: { id: string }[]; propostasEsperando: number };
    expect(r.json().inicio.financeiro).toMatchObject({ faturas: true, propostas: true, contratos: true });
    expect(f.faturasEmAberto.map((x) => x.id)).toEqual([K.vencida, K.aberta]);
    expect(f.propostasEsperando).toBe(1);
    // Desligada a aba, some do início e volta o 404.
    expect(
      (await pedir("POST", "/atendimento/portal", C.ana as string, { mostraFaturas: false })).statusCode,
    ).toBe(200);
    expect((await portal("GET", "/inicio", S.clara)).json().inicio.financeiro).toMatchObject({
      faturas: false,
      faturasEmAberto: [],
    });
    expect((await portal("GET", "/faturas", S.clara)).statusCode).toBe(404);
  });
});
