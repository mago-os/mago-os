/**
 * Times de vendas por funil e agentes personalizáveis (M9-13, decisão 0080): o time do funil (só o administrador
 * muda, agentes de atendimento, etapas do funil), o canal que vende pelo funil atendido pelo time, o funil sem time
 * usando o do funil padrão, o canal sem funil como antes, a lista própria recusada no canal com time, "Usar o time do
 * funil", o agente geral desligado (aviso ao administrador), "Criar outro SDR", "Voltar ao original", "Duplicar e
 * editar" a skill pronta, o isolamento entre empresas e a migração da configuração de hoje.
 */

import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { registrarRotasDosAgentes } from "@mago-os/nucleo/agentes";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { criarCofre, provedoresFalsos, registrarRotasDasContasDeIa } from "@mago-os/nucleo/contas-de-ia";
import {
  criarCanal,
  pedirAoAtendente,
  receberMensagem,
  registrarRotasDasConversas,
  registrarRotasDosCanais,
} from "@mago-os/nucleo/conversas";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { migrar } from "@mago-os/nucleo/migrar";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import {
  INSTRUCOES_DA_NEGOCIACAO,
  INSTRUCOES_DO_SDR,
  registrarRotasDeVendas,
  registrarRotasDosTimes,
} from "@mago-os/nucleo/vendas";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const CHAVE = "sk-ant-api03-chave-dos-times-de-vendas-Tv01";
const SEMPRE = { dias: [1, 2, 3, 4, 5, 6, 7], inicio: "00:00", fim: "23:59" };
const ANA = "ana@times.invalid";
const RITA = "rita@times.invalid";
const OLGA = "olga@times.invalid";

describe.skipIf(!bancoDisponivel)("times de vendas por funil", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let ip = 0;
  let n = 0;
  type Chave =
    | "empresa"
    | "outra"
    | "ana"
    | "rita"
    | "olga"
    | "conta"
    | "padrao"
    | "trafego"
    | "indicacao"
    | "atendimento"
    | "sdr"
    | "negociacao"
    | "sdrIndicacao"
    | "copia"
    | "WhatsApp tráfego"
    | "WhatsApp indicação"
    | "WhatsApp suporte";
  const ids = {} as Record<Chave, string>;
  const cookies: Record<string, string> = {};
  const fila: { empresaId: string; execucaoId: string }[] = [];
  const etapasDoTrafego: Record<string, string> = {};

  async function criarPessoa(empresa: string, nome: string, email: string, perfil: string) {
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
         values ($1, $2, $3, 'ativo', now(), now())`,
      [empresa, id, perfil],
    );
    return id;
  }

  async function como(email: string): Promise<string> {
    if (cookies[email]) return cookies[email];
    ip += 1;
    const r = await app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.61.${ip}` },
      payload: JSON.stringify({ email, password: SENHA }),
    });
    expect(r.statusCode).toBe(200);
    cookies[email] = ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .join("; ");
    await dono.query(
      "insert into acesso.passkeys (pessoa_id, chave_publica, credencial_id, tipo_aparelho) select id, 'c', $1, 'multiDevice' from pessoas where email = $1 on conflict do nothing",
      [email],
    );
    await dono.query(
      "update acesso.sessoes set dois_fatores_em = now(), dois_fatores_metodo = 'passkey' where pessoa_id = (select id from pessoas where email = $1)",
      [email],
    );
    return cookies[email];
  }

  async function pedir(metodo: "GET" | "POST", url: string, email: string, corpo?: unknown) {
    return app.inject({
      method: metodo,
      url,
      headers: {
        cookie: await como(email),
        origin: SITE,
        ...(corpo !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(corpo !== undefined ? { payload: JSON.stringify(corpo) } : {}),
    });
  }

  const ligar = async (agenteId: string) => {
    await pedir("POST", `/agentes/${agenteId}/modelos`, ANA, {
      modelos: { principal: { contaId: ids.conta, modelo: "modelo-bom" }, reserva: null },
    });
    const r = await pedir("POST", `/agentes/${agenteId}/retomar`, ANA, {});
    expect(r.statusCode, r.body).toBe(200);
  };

  /** O cliente escreve no canal; devolve o agente que a execução acordou. */
  const quemAtende = async (canalId: string, telefone: string) => {
    n += 1;
    const r = await comEmpresa(poolApp, ids.empresa, (c) =>
      receberMensagem(c, {
        canalId,
        identificador: telefone,
        nomeDoPerfil: `Cliente ${n}`,
        idNoProvedor: `T${n}`,
        tipo: "texto",
        texto: "Oi, quero saber dos planos.",
      }),
    );
    fila.length = 0;
    await pedirAoAtendente(
      {
        poolApp,
        acordar: (empresaId, execucaoId) => fila.push({ empresaId, execucaoId }),
        enviar: async () => {},
      },
      ids.empresa,
      r.conversaId,
    );
    const e = fila[0];
    if (!e) return { conversaId: r.conversaId, agenteId: null };
    const a = await dono.query<{ agente_id: string }>(
      "select agente_id from execucoes_de_agente where id = $1",
      [e.execucaoId],
    );
    return { conversaId: r.conversaId, agenteId: a.rows[0]?.agente_id ?? null };
  };

  const novoAgente = async (nome: string) =>
    (
      await dono.query<{ id: string }>(
        `insert into agentes (empresa_id, nome, descricao, tipo, responsavel_id, situacao, papel)
         values ($1, $2, 'Agente de atendimento.', 'interno', $3, 'pausado', 'atendimento') returning id`,
        [ids.empresa, nome, ids.ana],
      )
    ).rows[0]?.id as string;

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    ids.empresa = (
      await dono.query<{ id: string }>(
        "insert into empresas (nome, fuso_horario) values ('Agência Times', 'America/Sao_Paulo') returning id",
      )
    ).rows[0]?.id as string;
    ids.outra = (
      await dono.query<{ id: string }>("insert into empresas (nome) values ('Outra') returning id")
    ).rows[0]?.id as string;
    ids.ana = await criarPessoa(ids.empresa, "Ana Admin", ANA, "administrador");
    ids.rita = await criarPessoa(ids.empresa, "Rita Vendas", RITA, "funcionario");
    ids.olga = await criarPessoa(ids.outra, "Olga Outra", OLGA, "administrador");

    poolAcesso = criarPoolDoLogin(banco.urlAcesso);
    poolApp = new pg.Pool({ connectionString: banco.urlApp });
    const carteiro = { async enviarLinkDeSenha() {}, async enviarAparelhoNovo() {} };
    const login = criarLogin(
      {
        bancoUrl: banco.urlAcesso,
        segredo: "segredo-de-teste-com-mais-de-32-caracteres",
        urlPublica: SITE,
        ambiente: "local",
        conferirSenhasVazadas: false,
        carteiro,
      },
      poolAcesso,
    );
    app = Fastify({ logger: { level: "error" } });
    registrarRotasDoLogin(app, login, poolAcesso);
    const verificador = criarVerificador(login, poolAcesso, poolApp, catalogoDeModulos());
    const cofre = criarCofre({ atual: { versao: 1, chave: randomBytes(32) }, anteriores: [] });
    registrarRotasDosAgentes(app, {
      verificador,
      poolApp,
      carteiro,
      urlPublica: SITE,
      acordar: () => {},
    } as Parameters<typeof registrarRotasDosAgentes>[1]);
    registrarRotasDasContasDeIa(app, {
      verificador,
      poolApp,
      cofre,
      provedores: provedoresFalsos({ [CHAVE]: ["modelo-bom"] }),
      ambiente: "teste",
    });
    registrarRotasDasConversas(app, verificador, poolApp);
    registrarRotasDosCanais(app, { verificador, poolApp, evolution: null, receber: async () => {} });
    registrarRotasDeVendas(app, verificador, poolApp);
    registrarRotasDosTimes(app, verificador, poolApp);

    ids.conta = (
      await pedir("POST", "/ia/contas", ANA, { nome: "Principal", provedor: "anthropic", chave: CHAVE })
    ).json().id;
    await pedir("POST", `/ia/contas/${ids.conta}/modelos`, ANA, {
      modelos: [{ modelo: "modelo-bom", liberado: true }],
    });

    // O funil padrão (criado no primeiro uso) e um funil de tráfego pago.
    const funis = (await (await pedir("GET", "/vendas/funis", ANA)).json()).funis as { id: string }[];
    ids.padrao = funis[0]?.id as string;
    const trafego = await pedir("POST", "/vendas/funis", ANA, {
      nome: "Tráfego pago",
      etapas: [
        { nome: "Novo", tipo: "aberta" },
        { nome: "Proposta", tipo: "aberta" },
        { nome: "Ganho", tipo: "ganho" },
        { nome: "Perdido", tipo: "perdido" },
      ],
    });
    expect(trafego.statusCode, trafego.body).toBe(201);
    ids.trafego = trafego.json().funil.id;
    for (const e of trafego.json().funil.etapas as { id: string; nome: string }[])
      etapasDoTrafego[e.nome] = e.id;

    for (const nome of ["WhatsApp tráfego", "WhatsApp indicação", "WhatsApp suporte"] as const) {
      const canal = await comEmpresa(poolApp, ids.empresa, (c) =>
        criarCanal(c, ids.ana, { nome, provedor: "evolution", area: "comercial" }),
      );
      await pedir("POST", `/canais/${canal.id}`, ANA, { horario: SEMPRE, modo: "sozinho" });
      ids[nome] = canal.id;
    }
    ids.atendimento = (
      await pedir("POST", `/canais/${ids["WhatsApp suporte"]}/atendente`, ANA)
    ).json().agenteId;
    ids.sdr = (await pedir("POST", `/canais/${ids["WhatsApp tráfego"]}/sdr`, ANA)).json().agenteId;
    ids.negociacao = await novoAgente("Negociação");
    ids.sdrIndicacao = await novoAgente("SDR Indicação");
    for (const a of [ids.atendimento, ids.sdr, ids.negociacao, ids.sdrIndicacao]) await ligar(a);
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("o time do funil: só o administrador muda, com agentes de atendimento e etapas do próprio funil", async () => {
    const vazio = await pedir("GET", `/vendas/funis/${ids.trafego}/time`, RITA);
    expect(vazio.statusCode).toBe(200);
    expect(vazio.json().time).toMatchObject({ usaOTimePadrao: true, agenteGeralId: null, especialistas: [] });

    const pedido = {
      agenteGeralId: ids.sdr,
      especialistas: [
        {
          agenteId: ids.negociacao,
          assuntos: ["desconto"],
          etapas: [etapasDoTrafego.Proposta],
          descontoMaximoPorcento: 10,
          valorMinimoCentavos: null,
        },
      ],
    };
    expect((await pedir("POST", `/vendas/funis/${ids.trafego}/time`, RITA, pedido)).statusCode).toBe(403);

    // Etapa de outro funil e agente que não é de atendimento são recusados.
    const etapaDoPadrao = (
      await dono.query<{ id: string }>("select id from etapas_de_funil where funil_id = $1 limit 1", [
        ids.padrao,
      ])
    ).rows[0]?.id;
    const outraEtapa = await pedir("POST", `/vendas/funis/${ids.trafego}/time`, ANA, {
      ...pedido,
      especialistas: [{ ...pedido.especialistas[0], etapas: [etapaDoPadrao] }],
    });
    expect(outraEtapa.statusCode).toBe(400);
    expect(outraEtapa.json().message).toBe("As etapas dos especialistas precisam ser deste funil.");
    const coordenador = (
      await dono.query<{ id: string }>(
        `insert into agentes (empresa_id, nome, tipo, responsavel_id, situacao, papel)
         values ($1, 'Coordenador', 'interno', $2, 'pausado', 'coordenador') returning id`,
        [ids.empresa, ids.ana],
      )
    ).rows[0]?.id;
    const naoAtende = await pedir("POST", `/vendas/funis/${ids.trafego}/time`, ANA, {
      ...pedido,
      agenteGeralId: coordenador,
    });
    expect(naoAtende.statusCode).toBe(400);
    // O mesmo agente como geral e especialista: o contrato recusa.
    const repetido = await pedir("POST", `/vendas/funis/${ids.trafego}/time`, ANA, {
      ...pedido,
      agenteGeralId: ids.negociacao,
    });
    expect(repetido.statusCode).toBe(400);

    const r = await pedir("POST", `/vendas/funis/${ids.trafego}/time`, ANA, pedido);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().time).toMatchObject({
      funilId: ids.trafego,
      usaOTimePadrao: false,
      agenteGeralId: ids.sdr,
      especialistas: [
        { agenteId: ids.negociacao, etapas: [etapasDoTrafego.Proposta], descontoMaximoPorcento: 10 },
      ],
      canais: [],
    });
    const auditoria = await dono.query("select 1 from auditoria.eventos where acao = 'funil.mudou_time'");
    expect(auditoria.rowCount).toBe(1);
  });

  it("o canal que vende pelo funil é atendido pelo time; o canal sem funil continua com o agente dele", async () => {
    const canal = ids["WhatsApp tráfego"] as string;
    // O canal escolhe o funil (o mesmo de "criar negócio para contato novo"), mesmo com a criação desligada.
    await pedir("POST", `/canais/${canal}/negocio`, ANA, {
      criarParaContatoNovo: false,
      funilId: ids.trafego,
    });
    // O agente do próprio canal passa a ser o Atendimento: quem atende continua sendo o SDR do time.
    await dono.query("update canais_de_contato set agente_id = $2 where id = $1", [canal, ids.atendimento]);
    const t = (await pedir("GET", `/canais/${canal}/time`, ANA)).json().time;
    expect(t).toMatchObject({
      funilId: ids.trafego,
      atendidoPorTime: true,
      funilDoTimeId: ids.trafego,
      timeProprio: false,
      agenteGeralId: ids.sdr,
    });
    expect((await quemAtende(canal, "5511900000001")).agenteId).toBe(ids.sdr);
    expect((await pedir("GET", `/vendas/funis/${ids.trafego}/time`, ANA)).json().time.canais).toEqual([
      { id: canal, nome: "WhatsApp tráfego" },
    ]);
    const especialistas = await dono.query<{ agente_id: string }>(
      "select agente_id from especialistas_por_canal where canal_id = $1",
      [canal],
    );
    expect(especialistas.rows.map((l) => l.agente_id)).toEqual([ids.negociacao]);

    // O canal de suporte não vende por funil: o agente dele atende, sem os especialistas do time.
    const suporte = ids["WhatsApp suporte"] as string;
    expect((await pedir("GET", `/canais/${suporte}/time`, ANA)).json().time).toMatchObject({
      funilId: null,
      atendidoPorTime: false,
      agenteGeralId: ids.atendimento,
    });
    expect((await quemAtende(suporte, "5511900000002")).agenteId).toBe(ids.atendimento);
  });

  it("o funil sem time usa o time do funil padrão; sem time no padrão, o canal atende com o agente dele", async () => {
    const canal = ids["WhatsApp indicação"] as string;
    const indicacao = await pedir("POST", "/vendas/funis", ANA, {
      nome: "Indicação",
      etapas: [
        { nome: "Novo", tipo: "aberta" },
        { nome: "Ganho", tipo: "ganho" },
        { nome: "Perdido", tipo: "perdido" },
      ],
    });
    ids.indicacao = indicacao.json().funil.id;
    await pedir("POST", `/canais/${canal}/negocio`, ANA, {
      criarParaContatoNovo: true,
      funilId: ids.indicacao,
    });
    await dono.query("update canais_de_contato set agente_id = $2 where id = $1", [canal, ids.atendimento]);
    // Nem o funil padrão tem time: o agente do canal.
    expect((await quemAtende(canal, "5511900000003")).agenteId).toBe(ids.atendimento);

    // O funil padrão ganha um time: o funil de indicação, sem time, usa o dele.
    await pedir("POST", `/vendas/funis/${ids.padrao}/time`, ANA, {
      agenteGeralId: ids.sdrIndicacao,
      especialistas: [],
    });
    expect((await pedir("GET", `/vendas/funis/${ids.indicacao}/time`, ANA)).json().time).toMatchObject({
      usaOTimePadrao: true,
      agenteGeralId: ids.sdrIndicacao,
    });
    expect((await pedir("GET", `/canais/${canal}/time`, ANA)).json().time).toMatchObject({
      atendidoPorTime: true,
      funilDoTimeId: ids.padrao,
      agenteGeralId: ids.sdrIndicacao,
    });
    expect((await quemAtende(canal, "5511900000004")).agenteId).toBe(ids.sdrIndicacao);

    // Tirar o time do funil padrão (sem geral e sem especialistas) volta ao agente do canal.
    await pedir("POST", `/vendas/funis/${ids.padrao}/time`, ANA, { agenteGeralId: null, especialistas: [] });
    expect(
      (await dono.query("select 1 from times_de_vendas where funil_id = $1", [ids.padrao])).rowCount,
    ).toBe(0);
    expect((await quemAtende(canal, "5511900000005")).agenteId).toBe(ids.atendimento);
  });

  it("no canal com time, a lista própria é recusada; o especialista que sai do time devolve a conversa ao geral", async () => {
    const canal = ids["WhatsApp tráfego"] as string;
    const lista = await pedir("POST", `/canais/${canal}/especialistas`, ANA, { especialistas: [] });
    expect(lista.statusCode).toBe(400);
    expect(lista.json().message).toContain("time do funil");
    const novo = await pedir("POST", `/canais/${canal}/especialistas/novo`, ANA, { modelo: "negociacao" });
    expect(novo.statusCode).toBe(400);

    const { conversaId } = await quemAtende(canal, "5511900000006");
    await dono.query("update conversas_com_contatos set agente_atual_id = $2 where id = $1", [
      conversaId,
      ids.negociacao,
    ]);
    await pedir("POST", `/vendas/funis/${ids.trafego}/time`, ANA, {
      agenteGeralId: ids.sdr,
      especialistas: [],
    });
    const cv = await dono.query("select agente_atual_id from conversas_com_contatos where id = $1", [
      conversaId,
    ]);
    expect(cv.rows[0].agente_atual_id).toBeNull();
  });

  it("o canal com time próprio usa o time do funil quando alguém escolhe", async () => {
    const canal = ids["WhatsApp tráfego"] as string;
    await dono.query("update canais_de_contato set time_proprio = true where id = $1", [canal]);
    await dono.query(
      `insert into especialistas_do_canal (empresa_id, canal_id, agente_id, assuntos) values ($1, $2, $3, '{}')`,
      [ids.empresa, canal, ids.negociacao],
    );
    expect((await pedir("GET", `/canais/${canal}/time`, ANA)).json().time).toMatchObject({
      atendidoPorTime: false,
      timeProprio: true,
      agenteGeralId: ids.atendimento,
    });
    expect((await pedir("POST", `/canais/${canal}/time/usar-do-funil`, RITA)).statusCode).toBe(403);
    const r = await pedir("POST", `/canais/${canal}/time/usar-do-funil`, ANA);
    expect(r.statusCode).toBe(200);
    expect(r.json().time).toMatchObject({
      atendidoPorTime: true,
      timeProprio: false,
      agenteGeralId: ids.sdr,
    });
    const proprios = await dono.query("select 1 from especialistas_do_canal where canal_id = $1", [canal]);
    expect(proprios.rowCount).toBe(0);
  });

  it("trocar o funil do canal devolve ao geral a conversa com o especialista do time antigo", async () => {
    const canal = ids["WhatsApp tráfego"];
    await pedir("POST", `/vendas/funis/${ids.trafego}/time`, ANA, {
      agenteGeralId: ids.sdr,
      especialistas: [
        {
          agenteId: ids.negociacao,
          assuntos: [],
          etapas: [],
          descontoMaximoPorcento: null,
          valorMinimoCentavos: null,
        },
      ],
    });
    const { conversaId } = await quemAtende(canal, "5511900000008");
    await dono.query("update conversas_com_contatos set agente_atual_id = $2 where id = $1", [
      conversaId,
      ids.negociacao,
    ]);
    await pedir("POST", `/canais/${canal}/negocio`, ANA, {
      criarParaContatoNovo: false,
      funilId: ids.indicacao,
    });
    const cv = await dono.query("select agente_atual_id from conversas_com_contatos where id = $1", [
      conversaId,
    ]);
    expect(cv.rows[0].agente_atual_id).toBeNull();
    await pedir("POST", `/canais/${canal}/negocio`, ANA, {
      criarParaContatoNovo: false,
      funilId: ids.trafego,
    });
  });

  it("Criar outro SDR: a cópia leva instruções, skills, modelo, regras e teto, nasce pausada e com dono", async () => {
    await comEmpresa(poolApp, ids.empresa, async (c) => {
      await c.query(
        `insert into versoes_de_instrucoes (empresa_id, camada, agente_id, versao, texto, autor_id)
         values (empresa_ativa(), 'agente', $1,
                 (select max(versao) + 1 from versoes_de_instrucoes where agente_id = $1), 'SDR do tráfego, mudado.', $2)`,
        [ids.sdr, ids.ana],
      );
      await c.query(
        "insert into regras_de_agente (empresa_id, agente_id, acao, modo) values (empresa_ativa(), $1, 'mover_negocio', 'pede_aprovacao')",
        [ids.sdr],
      );
      await c.query(
        "insert into tetos_de_gasto (empresa_id, agente_id, teto) values (empresa_ativa(), $1, 5000)",
        [ids.sdr],
      );
    });
    expect(
      (await pedir("POST", `/agentes/${ids.sdr}/duplicar`, RITA, { nome: "SDR Tráfego" })).statusCode,
    ).toBe(403);
    expect((await pedir("POST", `/agentes/${ids.sdr}/duplicar`, ANA, { nome: "sdr" })).statusCode).toBe(409);
    const r = await pedir("POST", `/agentes/${ids.sdr}/duplicar`, ANA, { nome: "SDR Tráfego" });
    expect(r.statusCode, r.body).toBe(201);
    ids.copia = r.json().agenteId;
    const a = await dono.query(
      `select nome, situacao, responsavel_id, papel, modelo_pronto, copia_do_modelo, modelo_principal from agentes where id = $1`,
      [ids.copia],
    );
    expect(a.rows[0]).toMatchObject({
      nome: "SDR Tráfego",
      situacao: "pausado",
      responsavel_id: ids.ana,
      papel: "atendimento",
      modelo_pronto: null,
      copia_do_modelo: "sdr",
      modelo_principal: "modelo-bom",
    });
    const texto = await dono.query(
      "select texto from versoes_de_instrucoes where agente_id = $1 order by versao desc limit 1",
      [ids.copia],
    );
    expect(texto.rows[0].texto).toBe("SDR do tráfego, mudado.");
    const skills = await dono.query<{ s: string }>(
      "select skill_da_plataforma as s from skills_do_agente where agente_id = $1 order by 1",
      [ids.copia],
    );
    expect(skills.rows.map((l) => l.s)).toEqual(["agendar-reuniao", "fazer-follow-up", "qualificar-lead"]);
    expect(
      (await dono.query("select modo from regras_de_agente where agente_id = $1", [ids.copia])).rows[0]?.modo,
    ).toBe("pede_aprovacao");
    expect(
      (await dono.query("select teto from tetos_de_gasto where agente_id = $1", [ids.copia])).rows[0]?.teto,
    ).toBe(5000);
    // A cópia não é "o" SDR da empresa: "Usar o agente SDR" continua achando o original.
    expect((await pedir("POST", `/canais/${ids["WhatsApp suporte"]}/sdr`, ANA)).json().agenteId).toBe(
      ids.sdr,
    );
    await pedir("POST", `/canais/${ids["WhatsApp suporte"]}/atendente`, ANA);
    // Só agentes de atendimento são duplicados.
    const coordenador = (
      await dono.query<{ id: string }>("select id from agentes where nome = 'Coordenador'")
    ).rows[0]?.id;
    expect((await pedir("POST", `/agentes/${coordenador}/duplicar`, ANA, { nome: "Outro" })).statusCode).toBe(
      400,
    );
  });

  it("o responsável inativo do original não passa para a cópia: fica quem pediu", async () => {
    const leo = await criarPessoa(ids.empresa, "Leo Saiu", "leo@times.invalid", "funcionario");
    await dono.query("update agentes set responsavel_id = $2 where id = $1", [ids.negociacao, leo]);
    await dono.query(
      "update vinculos set situacao = 'desligado', desligado_em = now() where pessoa_id = $1",
      [leo],
    );
    const r = await pedir("POST", `/agentes/${ids.negociacao}/duplicar`, ANA, { nome: "Negociação 2" });
    expect(r.statusCode, r.body).toBe(201);
    const a = await dono.query("select responsavel_id, copia_do_modelo from agentes where id = $1", [
      r.json().agenteId,
    ]);
    expect(a.rows[0]).toMatchObject({ responsavel_id: ids.ana, copia_do_modelo: null });
    await dono.query("update agentes set responsavel_id = $2 where id = $1", [ids.negociacao, ids.ana]);
  });

  it("Voltar ao original grava uma versão nova com o texto do modelo pronto", async () => {
    expect((await pedir("GET", `/agentes/${ids.copia}/modelo-de-origem`, RITA)).json()).toEqual({
      modelo: "sdr",
    });
    expect((await pedir("GET", `/agentes/${ids.negociacao}/modelo-de-origem`, ANA)).json()).toEqual({
      modelo: null,
    });
    expect((await pedir("POST", `/agentes/${ids.negociacao}/voltar-ao-original`, ANA)).statusCode).toBe(409);
    expect((await pedir("POST", `/agentes/${ids.copia}/voltar-ao-original`, RITA)).statusCode).toBe(403);
    const r = await pedir("POST", `/agentes/${ids.copia}/voltar-ao-original`, ANA);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ modelo: "sdr", versao: 2 });
    const versoes = await dono.query<{ texto: string }>(
      "select texto from versoes_de_instrucoes where agente_id = $1 order by versao",
      [ids.copia],
    );
    expect(versoes.rows.map((l) => l.texto)).toEqual(["SDR do tráfego, mudado.", INSTRUCOES_DO_SDR]);
    // O Negociação pronto volta ao texto dele.
    await dono.query("update agentes set copia_do_modelo = 'negociacao' where id = $1", [ids.negociacao]);
    const neg = await pedir("POST", `/agentes/${ids.negociacao}/voltar-ao-original`, ANA);
    expect(neg.json().modelo).toBe("negociacao");
    const t = await dono.query(
      "select texto from versoes_de_instrucoes where agente_id = $1 order by versao desc",
      [ids.negociacao],
    );
    expect(t.rows[0].texto).toBe(INSTRUCOES_DA_NEGOCIACAO);
  });

  it("Duplicar e editar a skill pronta: vira skill da empresa, publicada, só neste agente", async () => {
    const pedido = { skillDaPlataforma: "qualificar-lead", nome: "qualificar-lead-trafego" };
    expect((await pedir("POST", `/agentes/${ids.copia}/skills/duplicar`, RITA, pedido)).statusCode).toBe(403);
    const naoUsa = await pedir("POST", `/agentes/${ids.negociacao}/skills/duplicar`, ANA, pedido);
    expect(naoUsa.statusCode).toBe(400);
    const r = await pedir("POST", `/agentes/${ids.copia}/skills/duplicar`, ANA, pedido);
    expect(r.statusCode, r.body).toBe(201);
    const skillId = r.json().skillId;
    const v = await dono.query("select situacao, texto from versoes_de_skills where skill_id = $1", [
      skillId,
    ]);
    expect(v.rows[0].situacao).toBe("publicada");
    expect(v.rows[0].texto).toContain("Qualificar");
    const daCopia = await dono.query<{ id: string }>(
      "select coalesce(skill_id::text, skill_da_plataforma) as id from skills_do_agente where agente_id = $1 order by 1",
      [ids.copia],
    );
    expect(daCopia.rows.map((l) => l.id).sort()).toEqual(
      [skillId, "agendar-reuniao", "fazer-follow-up"].sort(),
    );
    // O SDR original continua com a pronta.
    const doOriginal = await dono.query(
      "select 1 from skills_do_agente where agente_id = $1 and skill_da_plataforma = 'qualificar-lead'",
      [ids.sdr],
    );
    expect(doOriginal.rowCount).toBe(1);
    // O mesmo nome de novo: em uso.
    await dono.query(
      "insert into skills_do_agente (empresa_id, agente_id, skill_da_plataforma) values ($1, $2, 'qualificar-lead')",
      [ids.empresa, ids.copia],
    );
    expect((await pedir("POST", `/agentes/${ids.copia}/skills/duplicar`, ANA, pedido)).statusCode).toBe(409);
  });

  it("o agente geral desligado: o time deixa de atender e o administrador é avisado", async () => {
    await pedir("POST", `/vendas/funis/${ids.trafego}/time`, ANA, {
      agenteGeralId: ids.copia,
      especialistas: [],
    });
    await ligar(ids.copia as string);
    const r = await pedir("POST", `/agentes/${ids.copia}/desligar`, ANA, {});
    expect(r.statusCode, r.body).toBe(200);
    const t = await dono.query("select agente_geral_id from times_de_vendas where funil_id = $1", [
      ids.trafego,
    ]);
    expect(t.rows[0].agente_geral_id).toBeNull();
    const aviso = await dono.query<{ texto: string }>(
      "select texto from avisos where pessoa_id = $1 and tipo = 'agente_desligado' order by criado_em desc limit 1",
      [ids.ana],
    );
    expect(aviso.rows[0]?.texto).toBe(
      "O agente SDR Tráfego foi desligado e o time do funil Tráfego pago ficou sem agente geral. Escolha outro em Vendas › Configurações.",
    );
    // O canal do tráfego volta ao agente dele (nem o funil padrão tem time).
    expect((await quemAtende(ids["WhatsApp tráfego"] as string, "5511900000007")).agenteId).toBe(
      ids.atendimento,
    );
  });

  it("a outra empresa não vê nem muda o time, o canal ou os agentes", async () => {
    expect((await pedir("GET", `/vendas/funis/${ids.trafego}/time`, OLGA)).statusCode).toBe(404);
    expect(
      (
        await pedir("POST", `/vendas/funis/${ids.trafego}/time`, OLGA, {
          agenteGeralId: null,
          especialistas: [],
        })
      ).statusCode,
    ).toBe(404);
    expect((await pedir("GET", `/canais/${ids["WhatsApp tráfego"]}/time`, OLGA)).statusCode).toBe(404);
    expect(
      (await pedir("POST", `/canais/${ids["WhatsApp tráfego"]}/time/usar-do-funil`, OLGA)).statusCode,
    ).toBe(404);
    expect((await pedir("GET", `/agentes/${ids.sdr}/modelo-de-origem`, OLGA)).statusCode).toBe(404);
    expect((await pedir("POST", `/agentes/${ids.sdr}/duplicar`, OLGA, { nome: "Cópia" })).statusCode).toBe(
      404,
    );
    expect((await pedir("POST", `/agentes/${ids.sdr}/voltar-ao-original`, OLGA)).statusCode).toBe(404);
    expect(
      (
        await pedir("POST", `/agentes/${ids.sdr}/skills/duplicar`, OLGA, {
          skillDaPlataforma: "qualificar-lead",
          nome: "copia-da-outra",
        })
      ).statusCode,
    ).toBe(404);
  });
});

/** Quantas migrações voltar para ficar logo antes da 0079 (as que vieram depois dela também voltam). */
const ATE_ANTES_DA_0079 = readdirSync(new URL("../../nucleo/migracoes/", import.meta.url)).filter(
  (n) => /^\d{4}_.*\.sql$/.test(n) && n >= "0079",
).length;

describe.skipIf(!bancoDisponivel)("migração dos times de vendas", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    await migrar(banco.urlDono, "down", ATE_ANTES_DA_0079);
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
  });

  afterAll(async () => {
    await dono?.end();
    await banco?.apagar();
  });

  it("leva o time de cada canal de vendas para o funil, com o conflito ficando no canal, e volta", async () => {
    const um = async <T>(sql: string, p: unknown[] = []) => (await dono.query(sql, p)).rows[0] as T;
    const empresa = (await um<{ id: string }>("insert into empresas (nome) values ('Migração') returning id"))
      .id;
    const pessoa = (
      await um<{ id: string }>(
        "insert into pessoas (nome, email) values ('Ana', 'ana@migra.invalid') returning id",
      )
    ).id;
    await dono.query(
      "insert into vinculos (empresa_id, pessoa_id, perfil, situacao, convidado_em, entrou_em) values ($1, $2, 'administrador', 'ativo', now(), now())",
      [empresa, pessoa],
    );
    const funil = async (nome: string, padrao: boolean) => {
      const f = (
        await um<{ id: string }>(
          "insert into funis (empresa_id, nome, padrao) values ($1, $2, $3) returning id",
          [empresa, nome, padrao],
        )
      ).id;
      const etapa = (
        await um<{ id: string }>(
          "insert into etapas_de_funil (empresa_id, funil_id, nome, tipo, ordem) values ($1, $2, 'Proposta', 'aberta', 1) returning id",
          [empresa, f],
        )
      ).id;
      return { f, etapa };
    };
    const principal = await funil("Principal", true);
    const indicacao = await funil("Indicação", false);
    const agente = async (nome: string, modelo: string | null) =>
      (
        await um<{ id: string }>(
          `insert into agentes (empresa_id, nome, tipo, responsavel_id, situacao, papel, modelo_pronto)
           values ($1, $2, 'interno', $3, 'pausado', 'atendimento', $4) returning id`,
          [empresa, nome, pessoa, modelo],
        )
      ).id;
    const sdr = await agente("SDR", "sdr");
    const neg = await agente("Negociação", null);
    const sup = await agente("Suporte", null);
    const atend = await agente("Atendimento", null);
    let ordem = 0;
    const canal = async (nome: string, agenteId: string, funilId: string | null) => {
      ordem += 1;
      return (
        await um<{ id: string }>(
          `insert into canais_de_contato (empresa_id, nome, provedor, criado_por, agente_id, funil_para_contato_novo, criado_em)
           values ($1, $2, 'evolution', $3, $4, $5, now() - make_interval(days => 10 - $6)) returning id`,
          [empresa, nome, pessoa, agenteId, funilId, ordem],
        )
      ).id;
    };
    const especialista = async (canalId: string, agenteId: string, etapa: string | null) => {
      const e = (
        await um<{ id: string }>(
          "insert into especialistas_do_canal (empresa_id, canal_id, agente_id, assuntos) values ($1, $2, $3, '{desconto}') returning id",
          [empresa, canalId, agenteId],
        )
      ).id;
      if (etapa)
        await dono.query(
          "insert into etapas_do_especialista (empresa_id, especialista_id, etapa_id) values ($1, $2, $3)",
          [empresa, e, etapa],
        );
    };
    const a = await canal("A", sdr, null); // o mais antigo: o time dele vira o do funil padrão
    await especialista(a, neg, principal.etapa);
    // Uma etapa de outro funil (a tela do canal mostrava todos) não vai para o time.
    await dono.query(
      `insert into etapas_do_especialista (empresa_id, especialista_id, etapa_id)
       select $1, id, $2 from especialistas_do_canal where canal_id = $3`,
      [empresa, indicacao.etapa, a],
    );
    const b = await canal("B", sdr, null); // igual ao A: passa a usar o time
    await especialista(b, neg, principal.etapa);
    const c = await canal("C", sdr, principal.f); // diferente: fica com o time próprio
    await especialista(c, sup, principal.etapa);
    const d = await canal("D", atend, null); // não é de vendas: nada muda
    const e = await canal("E", atend, principal.f); // cria negócio no funil, mas não é de vendas: segue com o agente dele

    await migrar(banco.urlDono, "up");

    const time = await um<{ id: string; agente_geral_id: string }>(
      "select id, agente_geral_id from times_de_vendas where funil_id = $1",
      [principal.f],
    );
    expect(time.agente_geral_id).toBe(sdr);
    const doTime = await dono.query(
      `select e.agente_id, e.canal_id, (select array_agg(etapa_id) from etapas_do_especialista where especialista_id = e.id) as etapas
         from especialistas_do_canal e where e.time_id = $1`,
      [time.id],
    );
    expect(doTime.rows).toEqual([{ agente_id: neg, canal_id: null, etapas: [principal.etapa] }]);
    const canais = await dono.query<{
      nome: string;
      funil: string | null;
      proprio: boolean;
      geral: string;
      time: string | null;
    }>(
      `select nome, funil_para_contato_novo as funil, time_proprio as proprio, agente_geral_do_canal(id) as geral,
              time_do_canal(id) as time
         from canais_de_contato where empresa_id = $1 order by nome`,
      [empresa],
    );
    expect(canais.rows).toEqual([
      { nome: "A", funil: principal.f, proprio: false, geral: sdr, time: time.id },
      { nome: "B", funil: principal.f, proprio: false, geral: sdr, time: time.id },
      { nome: "C", funil: principal.f, proprio: true, geral: sdr, time: null },
      { nome: "D", funil: null, proprio: false, geral: atend, time: null },
      { nome: "E", funil: principal.f, proprio: true, geral: atend, time: null },
    ]);
    expect((await dono.query("select 1 from especialistas_do_canal where canal_id = $1", [b])).rowCount).toBe(
      0,
    );
    const porCanal = await dono.query<{ canal_id: string; agente_id: string }>(
      "select canal_id, agente_id from especialistas_por_canal where empresa_id = $1",
      [empresa],
    );
    const de = (canalId: string) =>
      porCanal.rows.filter((l) => l.canal_id === canalId).map((l) => l.agente_id);
    expect([de(a), de(b), de(c), de(d), de(e)]).toEqual([[neg], [neg], [sup], [], []]);

    await migrar(banco.urlDono, "down", ATE_ANTES_DA_0079);
    const volta = await dono.query<{ canal_id: string; agente_id: string; etapas: string[] | null }>(
      `select e.canal_id, e.agente_id,
              (select array_agg(etapa_id) from etapas_do_especialista where especialista_id = e.id) as etapas
         from especialistas_do_canal e where e.empresa_id = $1 order by e.canal_id`,
      [empresa],
    );
    const lista = (canalId: string) =>
      volta.rows
        .filter((l) => l.canal_id === canalId)
        .map((l) => ({ agente: l.agente_id, etapas: l.etapas }));
    expect(lista(a)).toEqual([{ agente: neg, etapas: [principal.etapa] }]);
    expect(lista(b)).toEqual([{ agente: neg, etapas: [principal.etapa] }]);
    expect(lista(c)).toEqual([{ agente: sup, etapas: [principal.etapa] }]);
    expect(lista(d)).toEqual([]);
  });
});
