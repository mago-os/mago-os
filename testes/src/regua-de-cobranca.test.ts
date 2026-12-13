/**
 * A régua de cobrança (M10-08, decisão 0091), com o banco de verdade, a API inteira, o Asaas falso e o relógio falso:
 * - a régua nasce desligada e a primeira é a padrão; nome repetido e passos fora de ordem são recusados; só quem
 *   configura o financeiro cria;
 * - desligada, nada sai; ligada, cada passo sai uma vez na hora do envio (no dia certo), com o nome, o valor, o
 *   vencimento e o link da cobrança; antes da hora, nada;
 * - respeita o silêncio e o limite por contato por semana das regras da cobrança, separados das cadências de vendas
 *   (M10-14); os dias da semana e no máximo um lembrete por cobrança por dia;
 * - os canais (M10-14): o e-mail com o assunto fixo; sem conversa, sai pelo e-mail e a ficha diz o motivo; sem canal
 *   nenhum, a régua para e avisa; o contrato e o passo trocam os canais; as regras da cobrança por rota, só para quem
 *   configura, e separadas por empresa;
 * - a régua que ficou para trás manda só o passo mais recente; os outros ficam de fora;
 * - para quando o contato responde (e o responsável é avisado), e retoma pela ficha; quem pede para sair não recebe
 *   mais nada; a conta paga não recebe lembrete;
 * - o contrato com régua própria usa a dele; outra empresa não vê a régua da conta.
 */

import { REGRAS_DA_COBRANCA_PADRAO, REGUA_SUGERIDA } from "@mago-os/contratos";
import type { EmailDaEmpresaAoContato } from "@mago-os/nucleo/acesso";
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { cuidarDaReguaDeCobranca, enviarEmailsAosContatos } from "@mago-os/nucleo/financeiro";
import { mensagensAutomaticasNaSemana } from "@mago-os/nucleo/vendas";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";
const CHAVE = "$aact_hmlg_chave_de_teste_da_regua_Q7z2";
const DIA = 86_400_000;

describe.skipIf(!bancoDisponivel)("régua de cobrança", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  let ip = 0;
  const cookies: Record<string, string> = {};
  const ids = {} as Record<
    "empresa" | "outra" | "ana" | "rita" | "olga" | "canal" | "regua" | "clara" | "bruno" | "duda",
    string
  >;
  const conversas: Record<string, string> = {};
  const enviadas: string[] = [];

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
      [empresa, id, perfil, area],
    );
    return id;
  }

  async function entrar(email: string): Promise<string> {
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.96.${ip}` },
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

  const pedir = (metodo: "GET" | "POST", url: string, corpo?: unknown, cookie = cookies.ana as string) =>
    api.app.inject({
      method: metodo,
      url,
      headers: { cookie, origin: SITE, ...(corpo ? { "content-type": "application/json" } : {}) },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });

  const cuidar = (agora: Date) =>
    cuidarDaReguaDeCobranca(
      {
        poolApp: api.poolApp,
        enviar: async (_e, m) => {
          enviadas.push(m);
        },
        acordar: () => {},
        log: { error: (o) => console.error(o) },
      },
      agora,
    );

  /** Um contato com CPF e conversa no WhatsApp ligado. */
  async function contato(nome: string, telefone: string) {
    const id = (
      await dono.query<{ id: string }>(
        `insert into contatos (empresa_id, tipo, nome, documento, papeis, criado_por)
         values ($1, 'pessoa', $2, '52998224725', '{cliente}', $3) returning id`,
        [ids.empresa, nome, ids.ana],
      )
    ).rows[0]?.id as string;
    conversas[id] = (
      await dono.query<{ id: string }>(
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador)
         values ($1, $2, $3, $4) returning id`,
        [ids.empresa, ids.canal, id, telefone],
      )
    ).rows[0]?.id as string;
    return id;
  }

  const vencimento = (dias: number) => new Date(Date.now() + dias * DIA).toISOString().slice(0, 10);
  /** Um instante no dia do vencimento mais `dias`, numa hora UTC (a empresa está em UTC). */
  const no = (venc: string, dias: number, hora = "12:00") =>
    new Date(new Date(`${venc}T${hora}:00Z`).getTime() + dias * DIA);

  /** Uma conta a receber do contato, com a cobrança Pix gerada no Asaas falso. */
  async function contaComCobranca(contatoId: string, descricao: string, venc: string, extra = {}) {
    const l = await pedir("POST", "/financeiro/lancamentos", {
      tipo: "receita",
      descricao,
      valorCentavos: 15_000,
      vencimento: venc,
      contatoId,
      ...extra,
    });
    expect(l.statusCode, l.body).toBe(201);
    const id = (l.json().lancamento as { id: string }).id;
    const c = await pedir("POST", `/financeiro/lancamentos/${id}/cobrancas`, { forma: "pix" });
    expect(c.statusCode, c.body).toBe(201);
    return { id, link: (c.json().cobranca as { link: string }).link };
  }

  const textos = async (contatoId: string) =>
    (
      await dono.query<{ texto: string }>(
        `select texto from mensagens_com_contatos where conversa_id = $1 and direcao = 'saiu' and autor = 'sistema'
          order by id`,
        [conversas[contatoId]],
      )
    ).rows.map((m) => m.texto);

  const clienteEscreve = (contatoId: string, texto: string, em: Date) =>
    dono.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, recebida_em)
       values ($1, $2, $3, 'chegou', 'contato', 'texto', $4, $5)`,
      [ids.empresa, conversas[contatoId], ids.canal, texto, em],
    );

  const reguaDa = async (lancamentoId: string, cookie = cookies.ana as string) => {
    const r = await pedir("GET", `/financeiro/lancamentos/${lancamentoId}/regua`, undefined, cookie);
    return r;
  };

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const [chave, nome] of [
      ["empresa", "Clínicas Web"],
      ["outra", "Outra Ltda"],
    ] as const)
      ids[chave] = (
        await dono.query<{ id: string }>(
          "insert into empresas (nome, fuso_horario) values ($1, 'UTC') returning id",
          [nome],
        )
      ).rows[0]?.id as string;
    ids.ana = await pessoa("Ana Admin", "ana@regua.invalid", ids.empresa, "administrador", null);
    ids.rita = await pessoa("Rita Membro", "rita@regua.invalid", ids.empresa, "funcionario", "financeiro");
    ids.olga = await pessoa("Olga Outra", "olga@regua.invalid", ids.outra, "administrador", null);
    cookies.ana = await entrar("ana@regua.invalid");
    cookies.rita = await entrar("rita@regua.invalid");
    cookies.olga = await entrar("olga@regua.invalid");
    ids.canal = (
      await dono.query<{ id: string }>(
        `insert into canais_de_contato (empresa_id, nome, provedor, situacao, identificador, criado_por, finalidade)
         values ($1, 'WhatsApp', 'evolution', 'conectado', '+5511900003333', $2, 'clientes') returning id`,
        [ids.empresa, ids.ana],
      )
    ).rows[0]?.id as string;
    // Todos os dias da semana, para o teste não depender do dia em que roda (o domingo fica de fora por padrão).
    await dono.query(
      "insert into regras_da_cobranca (empresa_id, dias_da_semana) values ($1, '{0,1,2,3,4,5,6}')",
      [ids.empresa],
    );
    ids.clara = await contato("Clara Moura", "+5511966660001");
    ids.bruno = await contato("Bruno Lima", "+5511966660002");
    ids.duda = await contato("Duda Reis", "+5511966660003");
    const ligou = await pedir("POST", "/financeiro/pagamentos", {
      gateway: "asaas",
      ambiente: "testes",
      chave: CHAVE,
    });
    expect(ligou.statusCode, ligou.body).toBe(201);
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("a régua nasce desligada e a primeira é a padrão; nome repetido, passos fora de ordem e quem não configura são recusados", async () => {
    // O fuso da empresa vem junto: a hora do envio vale nele (ajuste de 13/12/2026).
    expect((await pedir("GET", "/financeiro/reguas")).json()).toEqual({ reguas: [], fuso: "UTC" });
    const { ativa: _a, padrao: _p, ...semEstado } = REGUA_SUGERIDA;
    const r = await pedir("POST", "/financeiro/reguas", semEstado);
    expect(r.statusCode, r.body).toBe(201);
    const regua = r.json().regua as { id: string; ativa: boolean; padrao: boolean; passos: unknown[] };
    expect(regua).toMatchObject({ ativa: false, padrao: true, horaDoEnvio: "09:00", contratos: 0 });
    expect(regua.passos).toHaveLength(4);
    ids.regua = regua.id;
    const repetida = await pedir("POST", "/financeiro/reguas", { ...semEstado, nome: "régua PADRÃO" });
    expect(repetida.statusCode).toBe(400);
    const foraDeOrdem = await pedir("POST", "/financeiro/reguas", {
      nome: "Outra",
      passos: [
        { dias: 3, modo: "texto", texto: "Oi {link}" },
        { dias: -3, modo: "texto", texto: "Oi {link}" },
      ],
    });
    expect(foraDeOrdem.statusCode).toBe(400);
    expect(foraDeOrdem.json().message).toMatch(/em ordem/);
    const semPermissao = await pedir(
      "POST",
      "/financeiro/reguas",
      { ...semEstado, nome: "Da Rita" },
      cookies.rita,
    );
    expect(semPermissao.statusCode).toBe(403);
  });

  it("desligada nada sai; ligada, cada passo sai uma vez na hora certa, com os dados e o link; o atrasado manda só o mais recente", async () => {
    const venc = vencimento(10);
    const conta = await contaComCobranca(ids.clara, "Mensalidade de março", venc);
    expect(await cuidar(no(venc, -3))).toEqual({ enviados: 0, pararam: 0 });
    expect((await reguaDa(conta.id)).json().regua).toMatchObject({
      situacao: "sem_regua",
      motivo: "a régua está desligada",
    });
    const ligar = await pedir("POST", `/financeiro/reguas/${ids.regua}`, {
      nome: REGUA_SUGERIDA.nome,
      ativa: true,
      passos: REGUA_SUGERIDA.passos,
    });
    expect(ligar.statusCode, ligar.body).toBe(200);
    // Antes das 9h do dia, nada; às 12h, o lembrete de 3 dias antes, uma vez só.
    expect((await cuidar(no(venc, -3, "08:30"))).enviados).toBe(0);
    expect((await cuidar(no(venc, -3))).enviados).toBe(1);
    expect((await cuidar(no(venc, -3, "13:00"))).enviados).toBe(0);
    const [primeiro] = await textos(ids.clara);
    expect(primeiro).toBe(
      `Olá, Clara! Passando para lembrar que a sua cobrança de R$ 150,00 vence em ${venc.split("-").reverse().join("/")}. Para pagar: ${conta.link}`,
    );
    expect(enviadas).toHaveLength(1);
    // No dia do vencimento.
    expect((await cuidar(no(venc, 0))).enviados).toBe(1);
    expect((await textos(ids.clara))[1]).toMatch(/vence hoje/);
    // A régua ficou para trás (o passo de 3 dias depois não saiu): no oitavo dia sai só o de 7 dias depois.
    expect((await cuidar(no(venc, 8))).enviados).toBe(1);
    expect((await textos(ids.clara))[2]).toMatch(/continua em aberto/);
    const ficha = (await reguaDa(conta.id)).json().regua as {
      situacao: string;
      passos: { dias: number; enviadoEm: string | null; pulado: boolean }[];
    };
    expect(ficha.situacao).toBe("terminou");
    expect(ficha.passos.map((p) => [p.dias, !!p.enviadoEm, p.pulado])).toEqual([
      [-3, true, false],
      [0, true, false],
      [3, false, true],
      [7, true, false],
    ]);
    expect((await cuidar(no(venc, 20))).enviados).toBe(0);
  });

  it("respeita o silêncio e o limite por contato por semana das regras da cobrança, separados das cadências", async () => {
    const venc = vencimento(12);
    const conta = await contaComCobranca(ids.duda, "Implantação", venc);
    // As regras de vendas não valem para a régua: o silêncio do dia todo e o limite de 1 das cadências não seguram nada.
    await dono.query(
      `insert into regras_de_cadencia (empresa_id, silencio_inicio, silencio_fim, limite_por_semana)
       values ($1, '00:00', '23:59', 1)`,
      [ids.empresa],
    );
    await dono.query(
      "update regras_da_cobranca set silencio_inicio = '11:00', silencio_fim = '13:00', limite_por_semana = 1 where empresa_id = $1",
      [ids.empresa],
    );
    // No silêncio da cobrança (11h às 13h), nada.
    expect((await cuidar(no(venc, -3))).enviados).toBe(0);
    expect((await cuidar(no(venc, -3, "14:00"))).enviados).toBe(1);
    // O limite da cobrança é 1 por semana: o do dia do vencimento espera.
    expect((await cuidar(no(venc, 0, "14:00"))).enviados).toBe(0);
    await dono.query("update regras_da_cobranca set limite_por_semana = 3 where empresa_id = $1", [
      ids.empresa,
    ]);
    expect((await cuidar(no(venc, 0, "14:00"))).enviados).toBe(1);
    // As cadências não contam os lembretes da régua no limite delas.
    expect(
      await comEmpresa(api.poolApp, ids.empresa, (c) =>
        mensagensAutomaticasNaSemana(c, ids.duda, no(venc, 0, "15:00")),
      ),
    ).toBe(0);
    await dono.query(
      "update regras_da_cobranca set silencio_inicio = '20:00', silencio_fim = '08:00', limite_por_semana = 7 where empresa_id = $1",
      [ids.empresa],
    );
    await dono.query("delete from regras_de_cadencia where empresa_id = $1", [ids.empresa]);
    expect((await reguaDa(conta.id)).json().regua.situacao).toBe("na_regua");
    // Uma pessoa para a régua desta conta.
    const parou = await pedir("POST", `/financeiro/lancamentos/${conta.id}/regua`, { acao: "parar" });
    expect(parou.statusCode, parou.body).toBe(200);
    expect(parou.json().regua).toMatchObject({ situacao: "parada", motivo: "uma pessoa parou" });
    expect((await cuidar(no(venc, 3, "14:00"))).enviados).toBe(0);
  });

  it("para quando o contato responde (o responsável é avisado) e retoma pela ficha; quem pede para sair não recebe mais", async () => {
    const venc = vencimento(15);
    const conta = await contaComCobranca(ids.bruno, "Consultoria", venc, { responsavelId: ids.rita });
    expect((await cuidar(no(venc, -3))).enviados).toBe(1);
    await clienteEscreve(ids.bruno, "Vou pagar amanhã, obrigado", no(venc, -2));
    expect(await cuidar(no(venc, -2))).toEqual({ enviados: 0, pararam: 1 });
    const aviso = await dono.query<{ texto: string; link: string; pessoa_id: string }>(
      "select texto, link, pessoa_id from avisos where tipo = 'regua_parada'",
    );
    expect(aviso.rows).toEqual([
      {
        pessoa_id: ids.rita,
        link: `/financeiro/a-receber/${conta.id}`,
        texto:
          'Bruno Lima respondeu a um lembrete da cobrança. A régua de cobrança de "Consultoria" parou; retome pela ficha da conta, se fizer sentido.',
      },
    ]);
    expect((await reguaDa(conta.id)).json().regua).toMatchObject({
      situacao: "parada",
      motivo: "o contato respondeu",
    });
    expect((await cuidar(no(venc, 0))).enviados).toBe(0);
    // Retomar: a resposta anterior não conta mais (a retomada é agora, antes do relógio falso).
    const retomou = await pedir("POST", `/financeiro/lancamentos/${conta.id}/regua`, { acao: "retomar" });
    expect(retomou.statusCode, retomou.body).toBe(200);
    expect(retomou.json().regua.situacao).toBe("na_regua");
    await dono.query("update lancamentos_financeiros set regua_retomada_em = $2 where id = $1", [
      conta.id,
      no(venc, -1),
    ]);
    expect((await cuidar(no(venc, 0))).enviados).toBe(1);
    // Agora pede para sair: para, e o contato não recebe mais mensagens automáticas.
    await clienteEscreve(ids.bruno, "Sair", no(venc, 1));
    expect((await cuidar(no(venc, 1))).pararam).toBe(1);
    const k = await dono.query(
      "select sem_mensagens_automaticas_em is not null as sem from contatos where id = $1",
      [ids.bruno],
    );
    expect(k.rows[0]).toEqual({ sem: true });
    await pedir("POST", `/financeiro/lancamentos/${conta.id}/regua`, { acao: "retomar" });
    await dono.query("update lancamentos_financeiros set regua_retomada_em = $2 where id = $1", [
      conta.id,
      no(venc, 2),
    ]);
    expect(await cuidar(no(venc, 3))).toEqual({ enviados: 0, pararam: 1 });
  });

  it("a conta paga não recebe lembrete; o contrato com régua própria usa a dele; outra empresa não vê", async () => {
    const venc = vencimento(18);
    const paga = await contaComCobranca(ids.clara, "Hospedagem", venc);
    await dono.query(
      "update lancamentos_financeiros set situacao = 'pago', pago_em = current_date where id = $1",
      [paga.id],
    );
    expect((await cuidar(no(venc, -3))).enviados).toBe(0);
    expect((await reguaDa(paga.id)).json().regua.situacao).toBe("sem_regua");

    const propria = await pedir("POST", "/financeiro/reguas", {
      nome: "Contratos grandes",
      ativa: true,
      passos: [{ dias: -1, modo: "texto", texto: "{nome}, amanhã vence {valor}." }],
    });
    expect(propria.statusCode, propria.body).toBe(201);
    const reguaPropria = propria.json().regua as { id: string; padrao: boolean };
    expect(reguaPropria.padrao).toBe(false);
    const contrato = await pedir("POST", "/financeiro/contratos", {
      contatoId: ids.duda,
      titulo: "Suporte",
      itens: [{ nome: "Suporte", quantidade: 1, precoCentavos: 10_000 }],
      periodicidade: "mensal",
      diaDoVencimento: 10,
      inicio: "2040-01-01",
      reguaId: reguaPropria.id,
    });
    expect(contrato.statusCode, contrato.body).toBe(201);
    expect(contrato.json().contrato.reguaId).toBe(reguaPropria.id);
    const venc2 = vencimento(19);
    const conta = await contaComCobranca(ids.duda, "Suporte de abril", venc2);
    await dono.query("update lancamentos_financeiros set contrato_id = $2 where id = $1", [
      conta.id,
      contrato.json().contrato.id,
    ]);
    expect((await reguaDa(conta.id)).json().regua.regua).toEqual({
      id: reguaPropria.id,
      nome: "Contratos grandes",
    });
    expect((await cuidar(no(venc2, -1))).enviados).toBe(1);
    expect((await textos(ids.duda)).at(-1)).toBe(`Duda, amanhã vence R$ 150,00.\n${conta.link}`);
    expect(
      (await pedir("GET", "/financeiro/reguas"))
        .json()
        .reguas.find((r: { id: string }) => r.id === reguaPropria.id),
    ).toMatchObject({ contratos: 1 });
    // Outra empresa não vê a régua da conta nem as réguas.
    expect((await reguaDa(conta.id, cookies.olga)).statusCode).toBe(404);
    expect((await pedir("GET", "/financeiro/reguas", undefined, cookies.olga)).json().reguas).toEqual([]);
  });
  it("o passo escrito pelo agente sem agente ligado no canal para a régua e avisa quem cuida do financeiro", async () => {
    const r = await pedir("POST", "/financeiro/reguas", {
      nome: "Pelo agente",
      ativa: true,
      passos: [{ dias: 0, modo: "agente", texto: "Lembre com gentileza." }],
    });
    expect(r.statusCode, r.body).toBe(201);
    const contrato = await pedir("POST", "/financeiro/contratos", {
      contatoId: ids.clara,
      titulo: "Hospedagem",
      itens: [{ nome: "Hospedagem", quantidade: 1, precoCentavos: 5_000 }],
      periodicidade: "mensal",
      diaDoVencimento: 5,
      inicio: "2040-01-01",
      reguaId: r.json().regua.id,
    });
    expect(contrato.statusCode, contrato.body).toBe(201);
    const venc = vencimento(25);
    const conta = await contaComCobranca(ids.clara, "Hospedagem de maio", venc);
    await dono.query(
      "update lancamentos_financeiros set contrato_id = $2, responsavel_id = null where id = $1",
      [conta.id, contrato.json().contrato.id],
    );
    expect(await cuidar(no(venc, 0))).toEqual({ enviados: 0, pararam: 1 });
    const aviso = await dono.query<{ pessoa_id: string; texto: string }>(
      "select pessoa_id, texto from avisos where tipo = 'regua_parada' and link = $1",
      [`/financeiro/a-receber/${conta.id}`],
    );
    // Sem responsável ativo na conta, vai ao responsável do contrato (quem criou).
    expect(aviso.rows).toEqual([
      {
        pessoa_id: ids.ana,
        texto: expect.stringMatching(/não tem um agente ligado para escrever o lembrete/),
      },
    ]);
  });

  // --- M10-14: canais e regras próprias da régua --------------------------------------------------------------------

  /** Um contato com CPF, sem conversa, com e-mail (ou sem). */
  async function contatoSemConversa(nome: string, email: string | null) {
    const id = (
      await dono.query<{ id: string }>(
        `insert into contatos (empresa_id, tipo, nome, documento, papeis, criado_por)
         values ($1, 'pessoa', $2, '52998224725', '{cliente}', $3) returning id`,
        [ids.empresa, nome, ids.ana],
      )
    ).rows[0]?.id as string;
    if (email) await comEmail(id, email);
    return id;
  }
  const comEmail = (contatoId: string, email: string) =>
    dono.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
       values ($1, $2, 'email', $3, true)`,
      [ids.empresa, contatoId, email],
    );
  /** Um contrato do contato com a régua dada; a conta passa a ser dele. */
  async function noContrato(contatoId: string, contaId: string, extra: Record<string, unknown>) {
    const k = await pedir("POST", "/financeiro/contratos", {
      contatoId,
      titulo: "Plano",
      itens: [{ nome: "Plano", quantidade: 1, precoCentavos: 10_000 }],
      periodicidade: "mensal",
      diaDoVencimento: 7,
      inicio: "2040-01-01",
      ...extra,
    });
    expect(k.statusCode, k.body).toBe(201);
    await dono.query("update lancamentos_financeiros set contrato_id = $2 where id = $1", [
      contaId,
      k.json().contrato.id,
    ]);
    return k.json().contrato as { id: string; canaisDaCobranca: string[] | null };
  }
  const encerrar = (contaId: string) =>
    dono.query(
      "update lancamentos_financeiros set regua_parada_em = now(), regua_parada_motivo = 'fim do teste' where id = $1",
      [contaId],
    );
  const emailsDaRegua = (contatoId: string) =>
    dono.query<{ assunto: string; texto: string; para: string; situacao: string }>(
      `select assunto, texto, para, situacao from emails_aos_contatos
        where contato_id = $1 and tipo = 'lembrete_da_regua' order by criado_em`,
      [contatoId],
    );

  it("as regras da cobrança: os valores iniciais, só quem configura muda, pedido inválido recusado, cada empresa a sua", async () => {
    const daOutra = await pedir("GET", "/financeiro/regras-da-cobranca", undefined, cookies.olga);
    expect(daOutra.statusCode, daOutra.body).toBe(200);
    expect(daOutra.json().regras).toEqual(REGRAS_DA_COBRANCA_PADRAO);
    const novas = {
      canais: ["whatsapp", "email"],
      silencioInicio: "20:00",
      silencioFim: "08:00",
      diasDaSemana: [0, 1, 2, 3, 4, 5, 6],
      limitePorSemana: 5,
    };
    expect((await pedir("POST", "/financeiro/regras-da-cobranca", novas, cookies.rita)).statusCode).toBe(403);
    const vazio = await pedir("POST", "/financeiro/regras-da-cobranca", { ...novas, canais: [] });
    expect(vazio.statusCode).toBe(400);
    const outro = await pedir("POST", "/financeiro/regras-da-cobranca", { ...novas, canais: ["sms"] });
    expect(outro.statusCode).toBe(400);
    const salvou = await pedir("POST", "/financeiro/regras-da-cobranca", novas);
    expect(salvou.statusCode, salvou.body).toBe(200);
    expect(salvou.json().regras).toEqual(novas);
    expect(
      (await pedir("GET", "/financeiro/regras-da-cobranca", undefined, cookies.rita)).json().regras,
    ).toEqual(novas);
    // A outra empresa continua com os valores iniciais.
    expect(
      (await pedir("GET", "/financeiro/regras-da-cobranca", undefined, cookies.olga)).json().regras,
    ).toEqual(REGRAS_DA_COBRANCA_PADRAO);
    await pedir("POST", "/financeiro/regras-da-cobranca", { ...novas, limitePorSemana: 7 });
  });

  it("os dias da semana e no máximo um lembrete por cobrança por dia", async () => {
    const eva = await contato("Eva Souza", "+5511966660004");
    const regua = await pedir("POST", "/financeiro/reguas", {
      nome: "Dois seguidos",
      ativa: true,
      passos: [
        { dias: -1, modo: "texto", texto: "{nome}, amanhã vence {valor}: {link}" },
        { dias: 0, modo: "texto", texto: "{nome}, hoje vence {valor}: {link}" },
      ],
    });
    expect(regua.statusCode, regua.body).toBe(201);
    const venc = vencimento(30);
    const conta = await contaComCobranca(eva, "Plano de junho", venc);
    await noContrato(eva, conta.id, { reguaId: regua.json().regua.id });
    // O dia antes do vencimento fica fora dos dias da régua.
    const semana = no(venc, -1).getUTCDay();
    await dono.query("update regras_da_cobranca set dias_da_semana = $2 where empresa_id = $1", [
      ids.empresa,
      [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== semana),
    ]);
    expect((await cuidar(no(venc, -1))).enviados).toBe(0);
    // No dia do vencimento, às 8h (antes da hora do envio), sai o lembrete atrasado da véspera.
    expect((await cuidar(no(venc, 0, "08:00"))).enviados).toBe(1);
    expect((await textos(eva)).at(-1)).toMatch(/^Eva, amanhã vence/);
    // Às 10h o do dia já está na hora, mas a cobrança já recebeu um lembrete hoje: espera o dia seguinte.
    expect((await cuidar(no(venc, 0, "10:00"))).enviados).toBe(0);
    expect((await cuidar(no(venc, 1, "10:00"))).enviados).toBe(1);
    expect((await textos(eva)).at(-1)).toMatch(/^Eva, hoje vence/);
    expect((await textos(eva)).length).toBe(2);
    await dono.query(
      "update regras_da_cobranca set dias_da_semana = '{0,1,2,3,4,5,6}' where empresa_id = $1",
      [ids.empresa],
    );
    await encerrar(conta.id);
  });

  it("sem conversa, o lembrete sai por e-mail com o assunto fixo e a ficha diz por que o WhatsApp ficou de fora", async () => {
    const gil = await contatoSemConversa("Gil Matos", "gil@cliente.invalid");
    const venc = vencimento(40);
    const conta = await contaComCobranca(gil, "Mentoria", venc);
    expect(await cuidar(no(venc, -3))).toEqual({ enviados: 1, pararam: 0 });
    const dia = venc.split("-").reverse().join("/");
    expect((await emailsDaRegua(gil)).rows).toEqual([
      {
        assunto: `Lembrete: cobrança de R$ 150,00 vence em ${dia}`,
        texto: `Olá, Gil! Passando para lembrar que a sua cobrança de R$ 150,00 vence em ${dia}. Para pagar: ${conta.link}`,
        para: "gil@cliente.invalid",
        situacao: "pendente",
      },
    ]);
    const ficha = (await reguaDa(conta.id)).json().regua as {
      situacao: string;
      passos: { dias: number; canais: string[]; emailId: string | null; deFora: string | null }[];
    };
    expect(ficha.situacao).toBe("na_regua");
    expect(ficha.passos[0]).toMatchObject({
      dias: -3,
      canais: ["whatsapp", "email"],
      emailId: expect.any(String),
      deFora: "WhatsApp: o contato não tem conversa num canal ligado (WhatsApp ou chat do site)",
    });
    // A rotina dos e-mails manda, em nome da empresa.
    const enviados: EmailDaEmpresaAoContato[] = [];
    const feito = await enviarEmailsAosContatos(
      {
        poolApp: api.poolApp,
        carteiro: {
          async enviarAoContato(e: EmailDaEmpresaAoContato) {
            enviados.push(e);
          },
        },
        deposito: { ler: async () => Buffer.from("") } as unknown as Parameters<
          typeof enviarEmailsAosContatos
        >[0]["deposito"],
        linkDaProposta: (id) => `${SITE}/p/${id}`,
      },
      no(venc, -3, "12:01"),
    );
    expect(feito).toEqual({ enviados: 1, falharam: 0 });
    const e = enviados[0] as EmailDaEmpresaAoContato;
    expect(e.assunto).toBe(`Clínicas Web: Lembrete: cobrança de R$ 150,00 vence em ${dia}`);
    expect(e.para).toBe("gil@cliente.invalid");
    expect(e.text).toContain(conta.link);
    expect(e.html).toContain(conta.link);
    expect(`${e.html}${e.text}${e.assunto}`).not.toContain("—");
    // Depois do vencimento, o assunto diz que venceu.
    expect((await cuidar(no(venc, 3))).enviados).toBe(1);
    expect((await emailsDaRegua(gil)).rows.at(-1)?.assunto).toBe(
      `Lembrete: cobrança de R$ 150,00 venceu em ${dia}`,
    );
    await encerrar(conta.id);
  });

  it("sem canal nenhum que sirva, a régua para e avisa quem cuida da conta", async () => {
    const hugo = await contatoSemConversa("Hugo Dias", null);
    const venc = vencimento(45);
    const conta = await contaComCobranca(hugo, "Treinamento", venc, { responsavelId: ids.rita });
    expect(await cuidar(no(venc, -3))).toEqual({ enviados: 0, pararam: 1 });
    expect((await reguaDa(conta.id)).json().regua).toMatchObject({
      situacao: "parada",
      motivo:
        "WhatsApp: o contato não tem conversa num canal ligado (WhatsApp ou chat do site); E-mail: o contato não tem e-mail",
    });
    const aviso = await dono.query<{ pessoa_id: string; texto: string }>(
      "select pessoa_id, texto from avisos where tipo = 'regua_parada' and link = $1",
      [`/financeiro/a-receber/${conta.id}`],
    );
    expect(aviso.rows).toEqual([
      {
        pessoa_id: ids.rita,
        texto:
          'O lembrete para Hugo Dias não saiu: WhatsApp, o contato não tem conversa num canal ligado (WhatsApp ou chat do site); E-mail, o contato não tem e-mail. A régua de cobrança de "Treinamento" parou; retome pela ficha da conta, se fizer sentido.',
      },
    ]);
  });

  it("o contrato e o passo trocam os canais: o contrato só por e-mail, o passo só pelo WhatsApp", async () => {
    const ivo = await contato("Ivo Prado", "+5511966660005");
    await comEmail(ivo, "ivo@cliente.invalid");
    const regua = await pedir("POST", "/financeiro/reguas", {
      nome: "Por canal",
      ativa: true,
      passos: [
        { dias: -3, modo: "texto", texto: "{nome}, vence em {vencimento}: {link}" },
        { dias: 0, modo: "texto", texto: "{nome}, vence hoje: {link}", canais: ["whatsapp"] },
      ],
    });
    expect(regua.statusCode, regua.body).toBe(201);
    expect(regua.json().regua.passos.map((p: { canais: unknown }) => p.canais)).toEqual([null, ["whatsapp"]]);
    const venc = vencimento(50);
    const conta = await contaComCobranca(ivo, "Plano de agosto", venc);
    const k = await noContrato(ivo, conta.id, {
      reguaId: regua.json().regua.id,
      canaisDaCobranca: ["email"],
    });
    expect(k.canaisDaCobranca).toEqual(["email"]);
    expect((await reguaDa(conta.id)).json().regua.passos.map((p: { canais: string[] }) => p.canais)).toEqual([
      ["email"],
      ["whatsapp"],
    ]);
    // 3 dias antes: só o e-mail (o contrato).
    expect((await cuidar(no(venc, -3))).enviados).toBe(1);
    expect(await textos(ivo)).toEqual([]);
    expect((await emailsDaRegua(ivo)).rows).toHaveLength(1);
    // No dia: só o WhatsApp (o passo).
    expect((await cuidar(no(venc, 0))).enviados).toBe(1);
    expect(await textos(ivo)).toEqual([`Ivo, vence hoje: ${conta.link}`]);
    expect((await emailsDaRegua(ivo)).rows).toHaveLength(1);
    // Voltar aos canais de cima: nulo.
    const voltou = await pedir("POST", `/financeiro/contratos/${k.id}`, { canaisDaCobranca: null });
    expect(voltou.statusCode, voltou.body).toBe(200);
    expect(voltou.json().contrato.canaisDaCobranca).toBeNull();
    await encerrar(conta.id);
  });
});
