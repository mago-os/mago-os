/**
 * A cobrança gerada pelo aceite da proposta (M10-06, decisão 0089), com o banco de verdade, a API inteira e o Asaas
 * falso:
 * - sem o Asaas: o aceite cria a conta a receber (valor, contato, negócio, condições da proposta) em aberto e o aviso
 *   do aceite pede para cobrar; o aceite repetido não cria outra;
 * - com o Asaas e "gerar cobrança ao aceitar": as parcelas viram lançamentos com a cobrança de cada uma, na categoria
 *   do funil, e a primeira vai pela conversa; o item recorrente entra no primeiro período e vira o contrato mensal
 *   (M10-07), que lança o período seguinte com a cobrança mandada pela conversa;
 * - o contato sem CPF: a conta a receber nasce, a cobrança não, e o aviso diz o motivo.
 */

import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { gerarContratos } from "@mago-os/nucleo/financeiro";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";
const CHAVE = "$aact_hmlg_chave_de_teste_do_aceite_P3x8";

describe.skipIf(!bancoDisponivel)("cobrança gerada pelo aceite da proposta", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  let cookie = "";
  const ids = {} as Record<
    "empresa" | "ana" | "rita" | "canal" | "conversa" | "contato" | "avulso" | "mensal" | "receita" | "funil",
    string
  >;

  const pedir = (metodo: "GET" | "POST", url: string, corpo?: unknown) =>
    api.app.inject({
      method: metodo,
      url,
      headers: { cookie, origin: SITE, ...(corpo ? { "content-type": "application/json" } : {}) },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });

  const publico = (url: string, corpo: unknown) =>
    api.app.inject({
      method: "POST",
      url,
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" },
      payload: JSON.stringify(corpo),
    });

  async function pessoa(nome: string, email: string) {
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
      `insert into vinculos (empresa_id, pessoa_id, perfil, situacao, convidado_em, entrou_em)
       values ($1, $2, 'administrador', 'ativo', now(), now())`,
      [ids.empresa, id],
    );
    return id;
  }

  /** Um negócio novo do contato, com os itens, e a proposta enviada pela conversa. Devolve o código do link. */
  async function propostaEnviada(
    titulo: string,
    itens: { itemId: string; quantidade: number }[],
    pagamento: { parcelas: number; forma: string; diasParaPagar: number },
  ) {
    const n = await pedir("POST", "/vendas/negocios", {
      titulo,
      contatoId: ids.contato,
      itens,
      responsavel: { tipo: "pessoa", pessoaId: ids.rita },
    });
    expect(n.statusCode, n.body).toBe(201);
    const negocio = n.json().negocio as { id: string; funilId: string };
    ids.funil = negocio.funilId;
    const p = await pedir("POST", "/vendas/propostas", { negocioId: negocio.id, pagamento });
    expect(p.statusCode, p.body).toBe(201);
    const proposta = p.json().proposta as { id: string; pagamento: unknown };
    expect(proposta.pagamento).toEqual(pagamento);
    const e = await pedir("POST", `/vendas/propostas/${proposta.id}/enviar`, {
      meio: "conversa",
      conversaId: ids.conversa,
    });
    expect(e.statusCode, e.body).toBe(200);
    return {
      propostaId: proposta.id,
      negocioId: negocio.id,
      codigo: (e.json().link as string).split("/p/")[1] as string,
    };
  }

  /** O contato pede o código e aceita. */
  async function aceitar(codigo: string) {
    const c = await publico(`/publico/propostas/${codigo}/codigo`, { nome: "Clara Moura" });
    expect(c.statusCode, c.body).toBe(200);
    const m = await dono.query<{ para: string }>(
      `select texto_para_o_contato as para from mensagens_com_contatos
        where conversa_id = $1 and texto_para_o_contato is not null order by id desc limit 1`,
      [ids.conversa],
    );
    const seis = m.rows[0]?.para.match(/: (\d{6})\./)?.[1] as string;
    return publico(`/publico/propostas/${codigo}/aceitar`, { nome: "Clara Moura", codigo: seis });
  }

  const avisoDoAceite = async () =>
    (
      await dono.query<{ texto: string }>(
        "select texto from avisos where tipo = 'proposta_aceita' and pessoa_id = $1 order by criado_em desc, id desc limit 1",
        [ids.rita],
      )
    ).rows[0]?.texto ?? "";

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    ids.empresa = (
      await dono.query<{ id: string }>(
        "insert into empresas (nome, fuso_horario) values ('Clínicas Web', 'UTC') returning id",
      )
    ).rows[0]?.id as string;
    ids.ana = await pessoa("Ana Admin", "ana@aceite.invalid");
    ids.rita = await pessoa("Rita Vendas", "rita@aceite.invalid");
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": "198.18.97.1" },
      payload: JSON.stringify({ email: "ana@aceite.invalid", password: SENHA }),
    });
    expect(r.statusCode, r.body).toBe(200);
    cookie = ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .join("; ");
    await dono.query(
      "update acesso.sessoes set dois_fatores_em = now(), dois_fatores_metodo = 'passkey' where pessoa_id = $1",
      [ids.ana],
    );
    await dono.query(
      "insert into acesso.passkeys (pessoa_id, chave_publica, credencial_id, tipo_aparelho) values ($1, 'c', 'ana', 'multiDevice')",
      [ids.ana],
    );
    ids.contato = (
      await dono.query<{ id: string }>(
        `insert into contatos (empresa_id, tipo, nome, documento, papeis, criado_por)
         values ($1, 'pessoa', 'Clara Moura', '52998224725', '{cliente}', $2) returning id`,
        [ids.empresa, ids.ana],
      )
    ).rows[0]?.id as string;
    ids.canal = (
      await dono.query<{ id: string }>(
        `insert into canais_de_contato (empresa_id, nome, provedor, situacao, identificador, criado_por, finalidade)
         values ($1, 'WhatsApp', 'evolution', 'conectado', '+5511900002222', $2, 'clientes') returning id`,
        [ids.empresa, ids.ana],
      )
    ).rows[0]?.id as string;
    ids.conversa = (
      await dono.query<{ id: string }>(
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador)
         values ($1, $2, $3, '+5511966665555') returning id`,
        [ids.empresa, ids.canal, ids.contato],
      )
    ).rows[0]?.id as string;
    for (const [chave, nome, preco, recorrencia] of [
      ["avulso", "Site institucional", 300_000, "avulso"],
      ["mensal", "Manutenção mensal", 30_000, "mensal"],
    ] as const)
      ids[chave] = (
        await dono.query<{ id: string }>(
          "insert into itens_do_catalogo (empresa_id, tipo, nome, preco_centavos, recorrencia) values ($1, 'servico', $2, $3, $4) returning id",
          [ids.empresa, nome, preco, recorrencia],
        )
      ).rows[0]?.id as string;
    const m = await pedir("POST", "/financeiro/categorias/modelo", { modelo: "servicos", modo: "trocar" });
    expect(m.statusCode, m.body).toBe(200);
    const cats = (await pedir("GET", "/financeiro/categorias")).json().categorias as {
      id: string;
      tipo: string;
      nivel: number;
    }[];
    ids.receita = [...cats].filter((c) => c.tipo === "receita").sort((a, b) => b.nivel - a.nivel)[0]
      ?.id as string;
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("sem o Asaas: a conta a receber nasce em aberto, nas condições da proposta, uma vez só; o aviso pede para cobrar", async () => {
    const { propostaId, negocioId, codigo } = await propostaEnviada(
      "Site da clínica",
      [{ itemId: ids.avulso, quantidade: 1 }],
      { parcelas: 1, forma: "pix", diasParaPagar: 5 },
    );
    const r = await aceitar(codigo);
    expect(r.statusCode, r.body).toBe(200);
    const proposta = (await pedir("GET", `/vendas/propostas/${propostaId}`)).json().proposta as {
      lancamentoId: string;
      numero: number;
    };
    expect(proposta.lancamentoId).toEqual(expect.any(String));
    const l = await dono.query(
      `select tipo, descricao, valor_centavos::int as valor, situacao, contato_id, negocio_id, responsavel_id,
              vencimento::text, de_parcelas from lancamentos_financeiros where id = $1`,
      [proposta.lancamentoId],
    );
    const daqui5 = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    expect(l.rows[0]).toEqual({
      tipo: "receita",
      descricao: `Proposta Nº ${proposta.numero}: Site da clínica`,
      valor: 300_000,
      situacao: "em_aberto",
      contato_id: ids.contato,
      negocio_id: negocioId,
      responsavel_id: ids.rita,
      vencimento: daqui5,
      de_parcelas: null,
    });
    expect(await avisoDoAceite()).toMatch(
      /A conta a receber foi lançada, com vencimento em .*: cobre o cliente\./,
    );
    expect((await dono.query("select 1 from cobrancas")).rowCount).toBe(0);
    // O aceite repetido é recusado e não cria outra.
    const deNovo = await publico(`/publico/propostas/${codigo}/aceitar`, {
      nome: "Clara Moura",
      codigo: "123456",
    });
    expect(deNovo.statusCode).toBe(400);
    expect(deNovo.json().message).toMatch(/já foi aceita/);
    expect(
      (await dono.query("select 1 from lancamentos_financeiros where negocio_id = $1", [negocioId])).rowCount,
    ).toBe(1);
  });

  it("com o Asaas e a opção do funil: as parcelas com a cobrança de cada uma; a primeira vai pela conversa", async () => {
    const ligou = await pedir("POST", "/financeiro/pagamentos", {
      gateway: "asaas",
      ambiente: "testes",
      chave: CHAVE,
    });
    expect(ligou.statusCode, ligou.body).toBe(201);
    const funis = (await pedir("GET", "/vendas/funis")).json().funis as {
      id: string;
      nome: string;
      etapas: { id: string; nome: string; tipo: string }[];
    }[];
    const funil = funis.find((f) => f.id === ids.funil);
    const salvo = await pedir("POST", `/vendas/funis/${ids.funil}`, {
      nome: funil?.nome,
      gerarCobrancaAoAceitar: true,
      categoriaDaReceitaId: ids.receita,
      etapas: funil?.etapas.map((e) => ({ id: e.id, nome: e.nome, tipo: e.tipo })),
    });
    expect(salvo.statusCode, salvo.body).toBe(200);
    expect(salvo.json().funil).toMatchObject({
      gerarCobrancaAoAceitar: true,
      categoriaDaReceitaId: ids.receita,
    });

    const pedidasAntes = api.gateway.cobrancasPedidas.length;
    const { negocioId, codigo } = await propostaEnviada(
      "Site com manutenção",
      [
        { itemId: ids.avulso, quantidade: 1 },
        { itemId: ids.mensal, quantidade: 1 },
      ],
      { parcelas: 3, forma: "boleto", diasParaPagar: 0 },
    );
    const r = await aceitar(codigo);
    expect(r.statusCode, r.body).toBe(200);
    const parcelas = await dono.query<{
      id: string;
      valor: number;
      parcela: number;
      categoria_id: string;
      observacoes: string;
    }>(
      `select id, valor_centavos::int as valor, parcela, categoria_id, observacoes from lancamentos_financeiros
        where negocio_id = $1 order by parcela`,
      [negocioId],
    );
    expect(parcelas.rows.map((p) => [p.parcela, p.valor])).toEqual([
      [1, 110_000],
      [2, 110_000],
      [3, 110_000],
    ]);
    expect(parcelas.rows.every((p) => p.categoria_id === ids.receita)).toBe(true);
    expect(parcelas.rows[0]?.observacoes).toMatch(
      /Itens recorrentes \(o primeiro período; os seguintes vêm do contrato\): Manutenção mensal/,
    );
    const cobrancas = await dono.query<{
      lancamento_id: string;
      forma: string;
      enviada_em: Date | null;
      link: string;
    }>(
      `select cb.lancamento_id, cb.forma, cb.enviada_em, cb.link from cobrancas cb
         join lancamentos_financeiros l on l.id = cb.lancamento_id where l.negocio_id = $1 order by l.parcela`,
      [negocioId],
    );
    expect(cobrancas.rows).toHaveLength(3);
    expect(cobrancas.rows.every((c) => c.forma === "boleto")).toBe(true);
    expect(cobrancas.rows.map((c) => c.enviada_em !== null)).toEqual([true, false, false]);
    expect(api.gateway.cobrancasPedidas.length - pedidasAntes).toBe(3);
    // A mensagem com o link da primeira, da empresa, na conversa da proposta.
    const msg = await dono.query<{ texto: string; autor: string }>(
      "select texto, autor from mensagens_com_contatos where conversa_id = $1 and texto like '%primeira parcela%'",
      [ids.conversa],
    );
    expect(msg.rows).toHaveLength(1);
    expect(msg.rows[0]?.autor).toBe("sistema");
    expect(msg.rows[0]?.texto).toContain(cobrancas.rows[0]?.link);
    const aviso = await avisoDoAceite();
    expect(aviso).toMatch(
      /A cobrança foi gerada no Asaas e mandada pela conversa \(a primeira de 3 parcelas\)\./,
    );
    expect(aviso).toMatch(
      /Os itens recorrentes viraram um contrato mensal, que lança os próximos períodos sozinho\./,
    );
    // O contrato do item recorrente: começa hoje, vence no mesmo dia e o primeiro período já está na conta do aceite.
    const hoje = new Date().toISOString().slice(0, 10);
    const contrato = await dono.query(
      `select periodicidade, valor_centavos::int as valor, forma_de_pagamento as forma, dia_do_vencimento as dia,
              inicio::text, proximo_vencimento::text as proximo, responsavel_id, categoria_id, negocio_id
         from contratos_financeiros where proposta_id = (select id from propostas where negocio_id = $1)`,
      [negocioId],
    );
    const mes = new Date(`${hoje.slice(0, 7)}-01T12:00:00Z`);
    mes.setUTCMonth(mes.getUTCMonth() + 1);
    const ultimo = new Date(Date.UTC(mes.getUTCFullYear(), mes.getUTCMonth() + 1, 0)).getUTCDate();
    const proximo = `${mes.toISOString().slice(0, 7)}-${String(Math.min(Number(hoje.slice(8, 10)), ultimo)).padStart(2, "0")}`;
    expect(contrato.rows).toEqual([
      {
        periodicidade: "mensal",
        valor: 30_000,
        forma: "boleto",
        dia: Number(hoje.slice(8, 10)),
        inicio: hoje,
        proximo,
        responsavel_id: ids.rita,
        categoria_id: ids.receita,
        negocio_id: negocioId,
      },
    ]);
  });

  it("o período seguinte do contrato nasce pela rotina, com a cobrança mandada pela conversa", async () => {
    const k = (
      await dono.query<{ id: string; proximo: string }>(
        "select id, proximo_vencimento::text as proximo from contratos_financeiros order by criado_em desc limit 1",
      )
    ).rows[0] as { id: string; proximo: string };
    const enviadas: string[] = [];
    const opcoes = {
      pagamentos: { cofre: api.cofre, conectores: api.gateway.conectores },
      enviar: async (_: string, m: string) => {
        enviadas.push(m);
      },
    };
    const dezAntes = new Date(`${k.proximo}T12:00:00Z`);
    dezAntes.setUTCDate(dezAntes.getUTCDate() - 10);
    expect(await gerarContratos(api.poolApp, dezAntes, opcoes)).toBe(1);
    expect(await gerarContratos(api.poolApp, dezAntes, opcoes)).toBe(0);
    const periodo = await dono.query<{ id: string; valor: number; vencimento: string }>(
      "select id, valor_centavos::int as valor, vencimento::text from lancamentos_financeiros where contrato_id = $1",
      [k.id],
    );
    expect(periodo.rows).toEqual([{ id: expect.any(String), valor: 30_000, vencimento: k.proximo }]);
    const cobranca = await dono.query<{ forma: string; link: string; enviada: boolean }>(
      "select forma, link, enviada_em is not null as enviada from cobrancas where lancamento_id = $1",
      [periodo.rows[0]?.id],
    );
    expect(cobranca.rows).toEqual([{ forma: "boleto", link: expect.any(String), enviada: true }]);
    expect(enviadas).toHaveLength(1);
    const msg = await dono.query<{ texto: string; autor: string }>(
      "select texto, autor from mensagens_com_contatos where id = $1",
      [enviadas[0]],
    );
    expect(msg.rows[0]?.autor).toBe("sistema");
    expect(msg.rows[0]?.texto).toMatch(
      /^Olá, Clara! Segue o link para pagar Proposta Nº \d+: Site com manutenção/,
    );
    expect(msg.rows[0]?.texto).toContain(cobranca.rows[0]?.link);
  });

  it("o contato sem CPF: a conta a receber nasce, a cobrança não, e o aviso diz o motivo", async () => {
    await dono.query("update contatos set documento = null where id = $1", [ids.contato]);
    const { negocioId, codigo } = await propostaEnviada(
      "Site sem CPF",
      [{ itemId: ids.avulso, quantidade: 1 }],
      { parcelas: 1, forma: "pix", diasParaPagar: 3 },
    );
    const r = await aceitar(codigo);
    expect(r.statusCode, r.body).toBe(200);
    const l = await dono.query<{ id: string }>(
      "select id from lancamentos_financeiros where negocio_id = $1",
      [negocioId],
    );
    expect(l.rowCount).toBe(1);
    expect(
      (await dono.query("select 1 from cobrancas where lancamento_id = $1", [l.rows[0]?.id])).rowCount,
    ).toBe(0);
    expect(await avisoDoAceite()).toMatch(
      /a cobrança não foi gerada no Asaas \(Cadastre o CPF ou CNPJ de Clara Moura para gerar a cobrança\.\)/,
    );
  });
});
