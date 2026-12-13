/**
 * Os e-mails ao cliente (M10-13, decisão 0096), com o banco de verdade, a API inteira e o Asaas falso:
 * - a venda fechada sem o Asaas: o e-mail sai pela rotina, com os itens, o total, o link da proposta e o aviso de que o
 *   link de pagamento vem depois; fica na ficha da conta;
 * - a venda parcelada com o Asaas: o e-mail lista as parcelas, cada uma com o link da cobrança dela;
 * - a fatura do período do contrato, com o link;
 * - o contato sem e-mail: o registro diz o motivo e nada sai;
 * - o provedor recusa 3 vezes: "falhou" e o aviso ao responsável pela conta (regra 13);
 * - os canais da cobrança (M10-14): o funil só com WhatsApp não manda o e-mail da venda; só com e-mail, a cobrança não
 *   vai pela conversa; a mensagem da fatura no silêncio espera o fim dele; o contrato só por e-mail não usa a conversa;
 * - mandar a cobrança por e-mail pela ficha (M10-05, ajuste de 12/12/2026): os canais da conta vêm na lista, o texto
 *   precisa do link, o e-mail sai pela rotina com o assunto fixo e fica na ficha; sem e-mail no contato, recusa.
 */

import type { EmailDaEmpresaAoContato } from "@mago-os/nucleo/acesso";
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { enviarEmailsAosContatos, gerarContratos } from "@mago-os/nucleo/financeiro";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";
const CHAVE = "$aact_hmlg_chave_de_teste_dos_emails_K7q2";

describe.skipIf(!bancoDisponivel)("e-mails ao cliente da venda e da fatura", () => {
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

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    ids.empresa = (
      await dono.query<{ id: string }>(
        `insert into empresas (nome, fuso_horario) values ('Clínicas "Web"', 'UTC') returning id`,
      )
    ).rows[0]?.id as string;
    ids.ana = await pessoa("Ana Admin", "ana@emails.invalid");
    ids.rita = await pessoa("Rita Vendas", "rita@emails.invalid");
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": "198.18.97.2" },
      payload: JSON.stringify({ email: "ana@emails.invalid", password: SENHA }),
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

  let enviados: EmailDaEmpresaAoContato[] = [];
  let recusar = false;
  const carteiro = {
    async enviarAoContato(e: EmailDaEmpresaAoContato) {
      if (recusar) throw new Error("recusado");
      enviados.push(e);
    },
  };
  const deposito = { ler: async () => Buffer.from("%PDF-1.7 falso") } as unknown as Parameters<
    typeof enviarEmailsAosContatos
  >[0]["deposito"];
  const rodar = (agora = new Date()) =>
    enviarEmailsAosContatos(
      { poolApp: api.poolApp, carteiro, deposito, linkDaProposta: (id) => `${SITE}/p/link-${id}` },
      agora,
    );
  const emailsDa = async (lancamentoId: string) => {
    const r = await pedir("GET", `/financeiro/lancamentos/${lancamentoId}/emails`);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().emails as {
      tipo: string;
      para: string | null;
      situacao: string;
      motivo: string | null;
    }[];
  };
  const lancamentosDo = async (negocioId: string) =>
    (
      await dono.query<{ id: string }>(
        "select id from lancamentos_financeiros where negocio_id = $1 order by parcela nulls first",
        [negocioId],
      )
    ).rows.map((l) => l.id);

  it("a venda fechada sem o Asaas: sai pela rotina, com os itens e o link da proposta, e fica na ficha", async () => {
    await dono.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
       values ($1, $2, 'email', 'clara@cliente.invalid', true)`,
      [ids.empresa, ids.contato],
    );
    const { propostaId, negocioId, codigo } = await propostaEnviada(
      "Site da clínica",
      [{ itemId: ids.avulso, quantidade: 1 }],
      { parcelas: 1, forma: "pix", diasParaPagar: 5 },
    );
    expect((await aceitar(codigo)).statusCode).toBe(200);
    const [conta] = await lancamentosDo(negocioId);
    expect(await emailsDa(conta as string)).toEqual([
      expect.objectContaining({ tipo: "venda_fechada", para: "clara@cliente.invalid", situacao: "pendente" }),
    ]);
    enviados = [];
    expect(await rodar()).toEqual({ enviados: 1, falharam: 0 });
    expect(await rodar()).toEqual({ enviados: 0, falharam: 0 });
    const e = enviados[0] as EmailDaEmpresaAoContato;
    expect(e.para).toBe("clara@cliente.invalid");
    expect(e.empresa).toBe('Clínicas "Web"');
    expect(e.responderPara).toBe("rita@emails.invalid");
    expect(e.assunto).toMatch(/venda confirmada \(proposta Nº \d+\)/);
    expect(e.text).toContain("Site institucional");
    expect(e.text).toContain("R$ 3.000,00");
    expect(e.text).toContain(`${SITE}/p/link-${propostaId}`);
    expect(e.text).toContain("O link de pagamento vem a seguir");
    expect(e.html).toContain("Clínicas &quot;Web&quot;");
    expect(`${e.html}${e.text}${e.assunto}`).not.toContain("\u2014");
    const pdf = await dono.query<{ pdf: string | null }>(
      "select pdf_caminho as pdf from propostas where id = $1",
      [propostaId],
    );
    expect(e.anexos.some((a) => a.nome.endsWith(".pdf"))).toBe(pdf.rows[0]?.pdf != null);
    expect(await emailsDa(conta as string)).toEqual([
      expect.objectContaining({ tipo: "venda_fechada", situacao: "enviado" }),
    ]);
  });

  it("a venda parcelada com o Asaas: o e-mail lista as parcelas, cada uma com o link dela", async () => {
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
    const { negocioId, codigo } = await propostaEnviada(
      "Site com manutenção",
      [
        { itemId: ids.avulso, quantidade: 1 },
        { itemId: ids.mensal, quantidade: 1 },
      ],
      { parcelas: 3, forma: "boleto", diasParaPagar: 0 },
    );
    expect((await aceitar(codigo)).statusCode).toBe(200);
    const contas = await lancamentosDo(negocioId);
    expect(contas).toHaveLength(3);
    // O mesmo e-mail aparece na ficha de cada parcela.
    for (const id of contas) expect((await emailsDa(id)).map((m) => m.tipo)).toEqual(["venda_fechada"]);
    enviados = [];
    expect(await rodar()).toEqual({ enviados: 1, falharam: 0 });
    const e = enviados[0] as EmailDaEmpresaAoContato;
    const links = await dono.query<{ link: string }>(
      `select cb.link from cobrancas cb join lancamentos_financeiros l on l.id = cb.lancamento_id
        where l.negocio_id = $1 order by l.parcela`,
      [negocioId],
    );
    expect(links.rows).toHaveLength(3);
    for (const { link } of links.rows) {
      expect(e.text).toContain(link);
      expect(e.html).toContain(link);
    }
    expect(e.text).toContain("Abaixo estão as parcelas");
    // Sem o e-mail da empresa, a resposta foi para quem cuida da conta.
    expect(e.responderPara).toBe("rita@emails.invalid");
  });

  it("a fatura do período do contrato: sai com o link da cobrança", async () => {
    const k = (
      await dono.query<{ id: string; proximo: string }>(
        "select id, proximo_vencimento::text as proximo from contratos_financeiros order by criado_em desc limit 1",
      )
    ).rows[0] as { id: string; proximo: string };
    const dezAntes = new Date(`${k.proximo}T12:00:00Z`);
    dezAntes.setUTCDate(dezAntes.getUTCDate() - 10);
    // Com o e-mail da empresa (Dados da empresa), a resposta do cliente vai para ele.
    await dono.query("update empresas set email = 'financeiro@clinicas.invalid' where id = $1", [
      ids.empresa,
    ]);
    const opcoes = {
      pagamentos: { cofre: api.cofre, conectores: api.gateway.conectores },
      enviar: async () => {},
    };
    expect(await gerarContratos(api.poolApp, dezAntes, opcoes)).toBe(1);
    const periodo = (
      await dono.query<{ id: string; link: string }>(
        `select l.id, cb.link from lancamentos_financeiros l join cobrancas cb on cb.lancamento_id = l.id
          where l.contrato_id = $1`,
        [k.id],
      )
    ).rows[0] as { id: string; link: string };
    expect(await emailsDa(periodo.id)).toEqual([
      expect.objectContaining({ tipo: "fatura_do_periodo", situacao: "pendente" }),
    ]);
    enviados = [];
    expect(await rodar()).toEqual({ enviados: 1, falharam: 0 });
    const e = enviados[0] as EmailDaEmpresaAoContato;
    expect(e.assunto).toMatch(/: fatura de Proposta Nº \d+: Site com manutenção, \d{2}\/\d{4}$/);
    expect(e.text).toContain(periodo.link);
    expect(e.text).toContain("Manutenção mensal");
    expect(e.responderPara).toBe("financeiro@clinicas.invalid");
  });

  it("o contato sem e-mail: o registro diz o motivo e nada sai", async () => {
    await dono.query("delete from identificadores_de_contato where contato_id = $1 and tipo = 'email'", [
      ids.contato,
    ]);
    await dono.query("update funis set gerar_cobranca_ao_aceitar = false where id = $1", [ids.funil]);
    const { negocioId, codigo } = await propostaEnviada(
      "Site sem e-mail",
      [{ itemId: ids.avulso, quantidade: 1 }],
      { parcelas: 1, forma: "pix", diasParaPagar: 3 },
    );
    expect((await aceitar(codigo)).statusCode).toBe(200);
    const [conta] = await lancamentosDo(negocioId);
    expect(await emailsDa(conta as string)).toEqual([
      expect.objectContaining({
        tipo: "venda_fechada",
        para: null,
        situacao: "sem_email",
        motivo: "O contato não tem e-mail cadastrado.",
      }),
    ]);
    enviados = [];
    expect(await rodar()).toEqual({ enviados: 0, falharam: 0 });
  });

  it("o provedor recusa 3 vezes: falhou, e o aviso vai ao responsável pela conta", async () => {
    await dono.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
       values ($1, $2, 'email', 'clara@cliente.invalid', true)`,
      [ids.empresa, ids.contato],
    );
    const { negocioId, codigo } = await propostaEnviada(
      "Site que não chega",
      [{ itemId: ids.avulso, quantidade: 1 }],
      { parcelas: 1, forma: "pix", diasParaPagar: 3 },
    );
    expect((await aceitar(codigo)).statusCode).toBe(200);
    const [conta] = await lancamentosDo(negocioId);
    recusar = true;
    const agora = new Date();
    expect(await rodar(agora)).toEqual({ enviados: 0, falharam: 0 });
    // A próxima tentativa só depois de 10 minutos.
    expect(await rodar(new Date(agora.getTime() + 60_000))).toEqual({ enviados: 0, falharam: 0 });
    expect(await rodar(new Date(agora.getTime() + 11 * 60_000))).toEqual({ enviados: 0, falharam: 0 });
    expect(await rodar(new Date(agora.getTime() + 22 * 60_000))).toEqual({ enviados: 0, falharam: 1 });
    recusar = false;
    expect(await emailsDa(conta as string)).toEqual([
      expect.objectContaining({ situacao: "falhou", motivo: "O provedor de e-mail não aceitou o envio." }),
    ]);
    const aviso = await dono.query<{ pessoa_id: string; texto: string }>(
      "select pessoa_id, texto from avisos where tipo = 'email_ao_cliente_falhou'",
    );
    expect(aviso.rows).toEqual([
      {
        pessoa_id: ids.rita,
        texto: expect.stringMatching(
          /^O e-mail da venda fechada para clara@cliente\.invalid não saiu depois de 3 tentativas\./,
        ),
      },
    ]);
  });

  const linksNaConversa = async () =>
    Number(
      (
        await dono.query<{ n: number }>(
          `select count(*)::int as n from mensagens_com_contatos
            where conversa_id = $1 and autor = 'sistema' and texto like '%link para pagar%'`,
          [ids.conversa],
        )
      ).rows[0]?.n,
    );

  it("os canais do funil: só WhatsApp não manda o e-mail da venda; só e-mail, a cobrança não vai pela conversa", async () => {
    const lista = async () =>
      (
        (await pedir("GET", "/vendas/funis")).json().funis as {
          id: string;
          nome: string;
          canaisDaCobranca: string[] | null;
          etapas: { id: string; nome: string; tipo: string }[];
        }[]
      ).find((f) => f.id === ids.funil);
    const funil = await lista();
    const salvar = async (extra: Record<string, unknown>) => {
      const r = await pedir("POST", `/vendas/funis/${ids.funil}`, {
        nome: funil?.nome,
        etapas: funil?.etapas.map((e) => ({ id: e.id, nome: e.nome, tipo: e.tipo })),
        ...extra,
      });
      expect(r.statusCode, r.body).toBe(200);
    };
    await salvar({ canaisDaCobranca: ["whatsapp"] });
    expect((await lista())?.canaisDaCobranca).toEqual(["whatsapp"]);
    const v1 = await propostaEnviada("Site só no WhatsApp", [{ itemId: ids.avulso, quantidade: 1 }], {
      parcelas: 1,
      forma: "pix",
      diasParaPagar: 3,
    });
    expect((await aceitar(v1.codigo)).statusCode).toBe(200);
    const [c1] = await lancamentosDo(v1.negocioId);
    expect(await emailsDa(c1 as string)).toEqual([]);

    await salvar({ canaisDaCobranca: ["email"], gerarCobrancaAoAceitar: true });
    const antes = await linksNaConversa();
    const v2 = await propostaEnviada("Site só por e-mail", [{ itemId: ids.avulso, quantidade: 1 }], {
      parcelas: 1,
      forma: "pix",
      diasParaPagar: 3,
    });
    expect((await aceitar(v2.codigo)).statusCode).toBe(200);
    const [c2] = await lancamentosDo(v2.negocioId);
    expect(await emailsDa(c2 as string)).toEqual([expect.objectContaining({ tipo: "venda_fechada" })]);
    const cobrancas = await dono.query("select 1 from cobrancas where lancamento_id = $1", [c2]);
    expect(cobrancas.rowCount).toBe(1);
    expect(await linksNaConversa()).toBe(antes);
    const aviso = await dono.query(
      "select distinct texto from avisos where tipo = 'proposta_aceita' and texto like '%Site só por e-mail%'",
    );
    expect(aviso.rows).toEqual([
      { texto: expect.stringMatching(/vai pelo e-mail da venda \(o WhatsApp está fora/) },
    ]);
    // Com o WhatsApp, no silêncio da cobrança (aqui, o dia todo), a mensagem com o link espera o fim dele.
    await salvar({ canaisDaCobranca: null });
    expect((await lista())?.canaisDaCobranca).toBeNull();
    await dono.query(
      "insert into regras_da_cobranca (empresa_id, silencio_inicio, silencio_fim) values ($1, '00:00', '23:59')",
      [ids.empresa],
    );
    const v3 = await propostaEnviada("Site no silêncio", [{ itemId: ids.avulso, quantidade: 1 }], {
      parcelas: 1,
      forma: "pix",
      diasParaPagar: 3,
    });
    expect((await aceitar(v3.codigo)).statusCode).toBe(200);
    expect(await linksNaConversa()).toBe(antes + 1);
    const naFila = api.enviados.at(-1);
    expect(naFila?.fila).toBe("evolution-envios");
    expect(naFila?.opcoes?.startAfter).toBeGreaterThan(0);
    await dono.query("delete from regras_da_cobranca where empresa_id = $1", [ids.empresa]);
    await salvar({ gerarCobrancaAoAceitar: false });
  });

  it("a fatura no silêncio espera o fim dele no WhatsApp; o contrato só por e-mail não usa a conversa", async () => {
    const contrato = async () =>
      (
        await dono.query<{ id: string; proximo: string }>(
          "select id, proximo_vencimento::text as proximo from contratos_financeiros order by criado_em desc limit 1",
        )
      ).rows[0] as { id: string; proximo: string };
    const dezAntesAs = (dia: string, hora: string) => {
      const d = new Date(`${dia}T${hora}:00Z`);
      d.setUTCDate(d.getUTCDate() - 10);
      return d;
    };
    const chamadas: (number | undefined)[] = [];
    const opcoes = {
      pagamentos: { cofre: api.cofre, conectores: api.gateway.conectores },
      enviar: async (_e: string, _m: string, segundos?: number) => {
        chamadas.push(segundos);
      },
    };
    // Às 23h, no silêncio da cobrança (20h às 8h): a mensagem espera 9 horas.
    const k = await contrato();
    expect(await gerarContratos(api.poolApp, dezAntesAs(k.proximo, "23:00"), opcoes)).toBe(1);
    expect(chamadas).toEqual([9 * 3600]);
    // O contrato só por e-mail: a fatura vai pelo e-mail, e nada pela conversa.
    const mudou = await pedir("POST", `/financeiro/contratos/${k.id}`, { canaisDaCobranca: ["email"] });
    expect(mudou.statusCode, mudou.body).toBe(200);
    expect(mudou.json().contrato.canaisDaCobranca).toEqual(["email"]);
    const antes = await linksNaConversa();
    const seguinte = await contrato();
    expect(await gerarContratos(api.poolApp, dezAntesAs(seguinte.proximo, "12:00"), opcoes)).toBe(1);
    expect(chamadas).toHaveLength(1);
    expect(await linksNaConversa()).toBe(antes);
    const periodo = (
      await dono.query<{ id: string }>(
        "select id from lancamentos_financeiros where contrato_id = $1 order by vencimento desc limit 1",
        [k.id],
      )
    ).rows[0] as { id: string };
    expect(await emailsDa(periodo.id)).toEqual([
      expect.objectContaining({ tipo: "fatura_do_periodo", situacao: "pendente" }),
    ]);
  });

  it("manda a cobrança por e-mail pela ficha: os canais da conta, o texto com o link e a ficha", async () => {
    const periodo = (
      await dono.query<{ id: string }>(
        `select l.id from lancamentos_financeiros l join cobrancas cb on cb.lancamento_id = l.id
          where l.contrato_id is not null order by l.vencimento desc limit 1`,
      )
    ).rows[0] as { id: string };
    const lista = await pedir("GET", `/financeiro/lancamentos/${periodo.id}/cobrancas`);
    expect(lista.statusCode, lista.body).toBe(200);
    // O contrato está só por e-mail (o teste anterior) e a Clara tem e-mail: o envio já vem com o e-mail marcado.
    expect(lista.json()).toEqual(expect.objectContaining({ canais: ["email"], contatoTemEmail: true }));
    const cb = (lista.json().cobrancas as { id: string; link: string; vencimento: string }[])[0] as {
      id: string;
      link: string;
      vencimento: string;
    };
    const semLink = await pedir("POST", `/financeiro/cobrancas/${cb.id}/email`, {
      texto: "Oi Clara, tudo bem?",
    });
    expect(semLink.statusCode).toBe(400);
    expect(semLink.json().message).toBe("Deixe o link de pagamento no texto.");
    const r = await pedir("POST", `/financeiro/cobrancas/${cb.id}/email`, {
      texto: `Oi Clara! Segue o link da manutenção deste mês: ${cb.link}`,
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().cobranca.enviadaEm).toEqual(expect.any(String));
    expect((await emailsDa(periodo.id))[0]).toEqual(
      expect.objectContaining({
        tipo: "envio_da_cobranca",
        para: "clara@cliente.invalid",
        situacao: "pendente",
      }),
    );
    enviados = [];
    await rodar();
    const e = enviados.find((x) => x.assunto.includes("Cobrança de")) as EmailDaEmpresaAoContato;
    const dia = cb.vencimento.split("-").reverse().join("/");
    expect(e.assunto).toBe(`Clínicas "Web": Cobrança de R$ 300,00, vence em ${dia}`);
    expect(e.para).toBe("clara@cliente.invalid");
    expect(e.text).toContain("Segue o link da manutenção deste mês");
    expect(e.text).toContain(cb.link);
    expect(e.html).toContain(cb.link);
    expect(`${e.html}${e.text}${e.assunto}`).not.toContain("\u2014");
    expect((await emailsDa(periodo.id))[0]).toEqual(
      expect.objectContaining({ tipo: "envio_da_cobranca", situacao: "enviado" }),
    );
    const audit = await dono.query(
      `select 1 from auditoria.eventos where acao = 'financeiro.enviou_cobranca' and detalhes->>'meio' = 'email'
          and detalhes->>'cobrancaId' = $1`,
      [cb.id],
    );
    expect(audit.rowCount).toBe(1);
    // Sem e-mail no contato: a lista diz, e o envio é recusado sem pôr nada na fila.
    await dono.query("delete from identificadores_de_contato where contato_id = $1 and tipo = 'email'", [
      ids.contato,
    ]);
    expect(
      (await pedir("GET", `/financeiro/lancamentos/${periodo.id}/cobrancas`)).json().contatoTemEmail,
    ).toBe(false);
    const semEmail = await pedir("POST", `/financeiro/cobrancas/${cb.id}/email`, {
      texto: `Oi Clara! ${cb.link}`,
    });
    expect(semEmail.statusCode).toBe(400);
    expect(semEmail.json().message).toMatch(/^O contato não tem e-mail\./);
    expect((await emailsDa(periodo.id)).filter((m) => m.tipo === "envio_da_cobranca")).toHaveLength(1);
    expect(
      (
        await pedir("POST", "/financeiro/cobrancas/00000000-0000-7000-8000-000000000000/email", {
          texto: "x",
        })
      ).statusCode,
    ).toBe(404);
  });

  // O histórico do contato (M8-01, ajuste de 13/12/2026, decisão 0101): a linha do tempo junta o que os testes de
  // cima criaram, cada grupo com a permissão de quem olha.
  it("o histórico do contato junta vendas, contas, cobranças e e-mails, com a permissão de quem olha", async () => {
    const h = await pedir("GET", `/contatos/${ids.contato}/historico`);
    expect(h.statusCode, h.body).toBe(200);
    const pagina = h.json() as {
      itens: { id: string; tipo: string; grupo: string; quando: string; titulo: string; quem: unknown }[];
      antes: string | null;
    };
    const tipos = new Set(pagina.itens.map((i) => i.tipo));
    for (const t of ["email_ao_cliente", "cobranca_gerada", "cobranca_enviada", "conta_lancada"])
      expect(tipos, t).toContain(t);
    // Do mais novo ao mais antigo, e mais páginas até acabar, sem repetir.
    const quando = pagina.itens.map((i) => i.quando);
    expect([...quando].sort().reverse()).toEqual(quando);
    expect(pagina.antes).not.toBeNull();
    const todos = [...pagina.itens];
    let antes = pagina.antes;
    while (antes) {
      const prox = await pedir(
        "GET",
        `/contatos/${ids.contato}/historico?antes=${encodeURIComponent(antes)}`,
      );
      expect(prox.statusCode, prox.body).toBe(200);
      todos.push(...prox.json().itens);
      antes = prox.json().antes;
    }
    expect(new Set(todos.map((i) => i.id)).size).toBe(todos.length);
    const todosTipos = new Set(todos.map((i) => i.tipo));
    for (const t of ["negocio_criado", "proposta_enviada", "proposta_aceita", "negocio_ganho", "conversa"])
      expect(todosTipos, t).toContain(t);
    expect(todos.find((i) => i.tipo === "proposta_aceita")?.quem).toEqual({
      tipo: "contato",
      nome: "Clara Moura",
    });
    expect(todos.find((i) => i.tipo === "negocio_criado")?.quem).toEqual({
      tipo: "pessoa",
      nome: "Ana Admin",
    });
    expect(JSON.stringify(todos)).not.toContain("\u2014");
    // O filtro por grupo.
    const vendas = await pedir("GET", `/contatos/${ids.contato}/historico?grupo=vendas`);
    expect(vendas.json().itens.length).toBeGreaterThan(0);
    expect(vendas.json().itens.every((i: { grupo: string }) => i.grupo === "vendas")).toBe(true);
    expect((await pedir("GET", `/contatos/${ids.contato}/historico?grupo=outro`)).statusCode).toBe(400);
    expect((await pedir("GET", "/contatos/00000000-0000-7000-8000-000000000000/historico")).statusCode).toBe(
      404,
    );

    // O Beto (funcionário) vê o contato, mas não o financeiro nem os negócios dos outros.
    const beto = await pessoa("Beto Atende", "beto@emails.invalid");
    const vinculo = await dono.query<{ id: string }>(
      "update vinculos set perfil = 'funcionario' where pessoa_id = $1 returning id",
      [beto],
    );
    const ajustar = (modulo: string, alcance: string) =>
      dono.query(
        `insert into ajustes_de_permissao (empresa_id, vinculo_id, modulo, acao, alcance, feito_por)
         values ($1, $2, $3, 'ver', $4, $5)`,
        [ids.empresa, vinculo.rows[0]?.id, modulo, alcance, ids.ana],
      );
    await ajustar("contatos", "tudo");
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": "198.18.97.3" },
      payload: JSON.stringify({ email: "beto@emails.invalid", password: SENHA }),
    });
    expect(r.statusCode, r.body).toBe(200);
    const cookieDoBeto = ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .join("; ");
    const doBeto = async (url: string) => {
      const x = await api.app.inject({ method: "GET", url, headers: { cookie: cookieDoBeto, origin: SITE } });
      expect(x.statusCode, x.body).toBe(200);
      return x.json().itens as { grupo: string }[];
    };
    const grupos = async () =>
      new Set((await doBeto(`/contatos/${ids.contato}/historico`)).map((i) => i.grupo));
    expect([...(await grupos())].filter((g) => g === "financeiro" || g === "vendas")).toEqual([]);
    expect(await doBeto(`/contatos/${ids.contato}/historico?grupo=financeiro`)).toEqual([]);
    // Com vendas liberado, os negócios aparecem; o financeiro continua de fora.
    await ajustar("vendas", "tudo");
    const depois = await grupos();
    expect(depois.has("vendas")).toBe(true);
    expect(depois.has("financeiro")).toBe(false);
  });
});
