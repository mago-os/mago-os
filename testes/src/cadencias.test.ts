/**
 * Cadências de follow-up (M9-09, decisão 0077), com o relógio falso e o modelo falso: só o administrador cria e muda
 * as cadências e as regras; a etapa do funil põe o negócio na cadência, e na ficha entra, aparece e para; a verificação
 * a cada minuto manda o texto pronto e o passo escrito pelo agente na hora certa, respeita o silêncio e o limite por
 * semana; quem responde para a cadência (e o responsável é avisado); quem pede para sair não recebe mais nada; o
 * agente de atendimento põe o cliente da conversa; o negócio fechado e a cadência desligada param; e o isolamento.
 * M9-15 (decisão 0082): a espera em minutos e horas com o mínimo de 15 minutos, a cadência padrão do funil, onde cada
 * cadência é usada e "Criar cadência com IA" (o modelo falso).
 */
import { randomBytes } from "node:crypto";
import type { Cadencia, Funil, InscricaoNaCadencia, SugestaoDeCadencia } from "@mago-os/contratos";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { registrarRotasDosAgentes } from "@mago-os/nucleo/agentes";
import { type OpcoesDoMotor, rodarExecucao } from "@mago-os/nucleo/agentes-internos";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import {
  criarCofre,
  modelosFalsos,
  type PedidoAoModelo,
  provedoresFalsos,
  registrarRotasDasContasDeIa,
} from "@mago-os/nucleo/contas-de-ia";
import {
  criarCanal,
  pedirAoAtendente,
  receberMensagem,
  registrarRotasDasConversas,
  registrarRotasDosCanais,
} from "@mago-os/nucleo/conversas";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { cuidarDaReguaDeCobranca } from "@mago-os/nucleo/financeiro";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import {
  cuidarDasCadencias,
  registrarRotasDasCadencias,
  registrarRotasDeVendas,
} from "@mago-os/nucleo/vendas";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const CHAVE = "sk-ant-api03-chave-das-cadencias-Cd01";
const SEMPRE = { dias: [1, 2, 3, 4, 5, 6, 7], inicio: "00:00", fim: "23:59" };
const DIA = 86_400_000;
/** 12h em São Paulo (UTC-3, sem horário de verão). */
const MEIO_DIA = new Date("2030-01-10T15:00:00Z");

describe.skipIf(!bancoDisponivel)("cadências de follow-up", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let motor: OpcoesDoMotor;
  let ip = 0;
  let n = 0;
  type Chave =
    | "empresa"
    | "outra"
    | "ana"
    | "rita"
    | "olga"
    | "canal"
    | "sdr"
    | "conta"
    | "conversa"
    | "contato"
    | "negocio"
    | "funil"
    | "cadencia"
    | "curta"
    | "motivo"
    | "negocio2"
    | "padrao";
  const ids = {} as Record<Chave, string>;
  const cookies: Record<string, string> = {};
  const etapas: Record<string, string> = {};
  const filaDoAgente: { empresaId: string; execucaoId: string }[] = [];
  const enviadas: string[] = [];
  let roteiro: Parameters<typeof modelosFalsos>[0] = [];
  const pedidos: PedidoAoModelo[] = [];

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
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.56.${ip}` },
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

  const acordar = (empresaId: string, execucaoId: string) => filaDoAgente.push({ empresaId, execucaoId });
  const cuidar = (agora: Date) =>
    cuidarDasCadencias(
      {
        poolApp,
        enviar: async (_e, mensagemId) => {
          enviadas.push(mensagemId);
        },
        acordar,
        log: { error: (o) => console.error(o) },
      },
      agora,
    );

  /** A cliente escreve (sem chamar o agente, a menos que peça). */
  const clienteEscreve = async (texto: string, comAgente = false) => {
    n += 1;
    const r = await comEmpresa(poolApp, ids.empresa, (c) =>
      receberMensagem(c, {
        canalId: ids.canal,
        identificador: "5511966665555",
        nomeDoPerfil: "Dra. Clara",
        idNoProvedor: `C${n}`,
        tipo: "texto",
        texto,
      }),
    );
    if (comAgente)
      await pedirAoAtendente({ poolApp, acordar, enviar: async () => {} }, ids.empresa, r.conversaId);
    return r;
  };

  const chama =
    (nome: string, entrada: Record<string, unknown> = {}) =>
    () => ({ chamadas: [{ id: `c${Math.random()}`, nome, entrada }] });
  const responde = (texto: string) => chama("responder_ao_cliente", { texto });

  const inscricoes = async () =>
    (await pedir("GET", `/vendas/negocios/${ids.negocio}/cadencias`, "ana@cad.invalid")).json()
      .inscricoes as InscricaoNaCadencia[];
  const ativa = async () => (await inscricoes()).find((i) => i.situacao === "ativa");
  /** O próximo passo sai um minuto antes de "agora" (o relógio falso). */
  const vencer = async (agora: Date) =>
    dono.query(
      "update inscricoes_em_cadencia set proximo_em = $2 where negocio_id = $1 and situacao = 'ativa'",
      [ids.negocio, new Date(agora.getTime() - 60_000)],
    );
  const entrar = async (cadenciaId = ids.cadencia) => {
    const r = await pedir("POST", `/vendas/negocios/${ids.negocio}/cadencias`, "ana@cad.invalid", {
      cadenciaId,
    });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().inscricao as InscricaoNaCadencia;
  };

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    ids.empresa = (
      await dono.query<{ id: string }>(
        "insert into empresas (nome, fuso_horario) values ('Clínicas Web', 'America/Sao_Paulo') returning id",
      )
    ).rows[0]?.id as string;
    ids.outra = (
      await dono.query<{ id: string }>("insert into empresas (nome) values ('Outra') returning id")
    ).rows[0]?.id as string;
    ids.ana = await criarPessoa(ids.empresa, "Ana Admin", "ana@cad.invalid", "administrador");
    ids.rita = await criarPessoa(ids.empresa, "Rita Vendas", "rita@cad.invalid", "funcionario");
    ids.olga = await criarPessoa(ids.outra, "Olga Outra", "olga@cad.invalid", "administrador");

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
    // "Criar cadência com IA" usa os mesmos modelos falsos do motor (definido logo abaixo).
    registrarRotasDasCadencias(app, verificador, poolApp, {
      cofre,
      modelos: { conversar: (a, p) => motor.modelos.conversar(a, p) },
    });
    motor = {
      poolApp,
      cofre,
      modelos: {
        conversar: async (a, p) => {
          pedidos.push(structuredClone(p));
          const passo = roteiro.shift();
          return modelosFalsos(passo ? [passo] : []).conversar(a, p);
        },
      },
      catalogo: catalogoDeModulos(),
      opcoesMcp: {
        poolApp,
        carteiro,
        urlPublica: SITE,
        log: app.log,
        origem: { canal: "sistema", ip: null, aparelho: null },
      },
      log: { error: () => {}, warn: () => {} },
      acordar,
      enviarAoContato: async () => {},
    };

    ids.canal = (
      await comEmpresa(poolApp, ids.empresa, (c) =>
        criarCanal(c, ids.ana, { nome: "WhatsApp comercial", provedor: "evolution", area: null }),
      )
    ).id;
    await dono.query("update canais_de_contato set situacao = 'conectado' where id = $1", [ids.canal]);
    const r = await clienteEscreve("Oi, quero saber do site.");
    ids.conversa = r.conversaId;
    ids.contato = (
      await dono.query<{ contato_id: string }>(
        "select contato_id from conversas_com_contatos where id = $1",
        [ids.conversa],
      )
    ).rows[0]?.contato_id as string;
    const negocio = await pedir("POST", "/vendas/negocios", "ana@cad.invalid", {
      titulo: "Site da clínica",
      contatoId: ids.contato,
      responsavel: { tipo: "pessoa", pessoaId: ids.rita },
    });
    expect(negocio.statusCode, negocio.body).toBe(201);
    ids.negocio = negocio.json().negocio.id;
    ids.funil = negocio.json().negocio.funilId;
    const funis = (await pedir("GET", "/vendas/funis", "ana@cad.invalid")).json().funis as {
      etapas: { id: string; nome: string }[];
    }[];
    for (const e of funis[0]?.etapas ?? []) etapas[e.nome] = e.id;
    ids.motivo = (await pedir("GET", "/vendas/motivos", "ana@cad.invalid")).json().motivos[0].id;
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("só o administrador cria e muda as cadências e as regras; a lista mostra os passos e os números", async () => {
    const pedido = {
      nome: "Lead que sumiu",
      passos: [
        { esperaEmMinutos: 1440, modo: "texto", texto: "Oi! Ficou alguma dúvida sobre o site?" },
        {
          esperaEmMinutos: 2 * 1440,
          modo: "agente",
          texto: "Lembre da proposta do site e ofereça uma conversa rápida.",
        },
        {
          esperaEmMinutos: 3 * 1440,
          modo: "texto",
          texto: "Vou encerrar por aqui. Quando quiser, é só chamar.",
        },
      ],
    };
    expect((await pedir("POST", "/vendas/cadencias", "rita@cad.invalid", pedido)).statusCode).toBe(403);
    const vazio = await pedir("POST", "/vendas/cadencias", "ana@cad.invalid", {
      ...pedido,
      passos: [{ esperaEmMinutos: 1440, modo: "texto", texto: "   " }],
    });
    expect(vazio.statusCode).toBe(400);
    const r = await pedir("POST", "/vendas/cadencias", "ana@cad.invalid", pedido);
    expect(r.statusCode, r.body).toBe(201);
    const cadencia = r.json().cadencia as Cadencia;
    ids.cadencia = cadencia.id;
    expect(cadencia).toMatchObject({
      nome: "Lead que sumiu",
      ativa: true,
      passos: pedido.passos,
      numeros: { entraram: 0, ativas: 0, responderam: 0, sairam: 0, concluidas: 0 },
    });
    // O nome é único na empresa (sem diferença de maiúsculas).
    const repetido = await pedir("POST", "/vendas/cadencias", "ana@cad.invalid", {
      ...pedido,
      nome: "LEAD QUE SUMIU",
    });
    expect(repetido.statusCode).toBe(400);
    ids.curta = (
      await pedir("POST", "/vendas/cadencias", "ana@cad.invalid", {
        nome: "Lembrete curto",
        passos: [{ esperaEmMinutos: 0, modo: "texto", texto: "Oi, tudo bem por aí?" }],
      })
    ).json().cadencia.id;
    // A Rita vê a lista (vendas: ver), mas não muda.
    const lista = await pedir("GET", "/vendas/cadencias", "rita@cad.invalid");
    expect(lista.statusCode).toBe(200);
    expect((lista.json().cadencias as Cadencia[]).map((k) => k.nome).sort()).toEqual([
      "Lead que sumiu",
      "Lembrete curto",
    ]);

    // As regras: o padrão, e só o administrador muda.
    expect((await pedir("GET", "/vendas/regras-das-cadencias", "rita@cad.invalid")).json().regras).toEqual({
      silencioInicio: "21:00",
      silencioFim: "08:00",
      limitePorSemana: 3,
    });
    const regras = { silencioInicio: "21:00", silencioFim: "08:00", limitePorSemana: 2 };
    expect((await pedir("POST", "/vendas/regras-das-cadencias", "rita@cad.invalid", regras)).statusCode).toBe(
      403,
    );
    const salvo = await pedir("POST", "/vendas/regras-das-cadencias", "ana@cad.invalid", regras);
    expect(salvo.statusCode, salvo.body).toBe(200);
    expect(salvo.json().regras).toEqual(regras);
  });

  it("a etapa do funil põe o negócio na cadência; na ficha, entra, aparece e para", async () => {
    const funil = (await pedir("GET", "/vendas/funis", "ana@cad.invalid")).json().funis[0] as {
      nome: string;
      etapas: { id: string; nome: string; tipo: string }[];
    };
    const r = await pedir("POST", `/vendas/funis/${ids.funil}`, "ana@cad.invalid", {
      nome: funil.nome,
      etapas: funil.etapas.map((e) => ({
        id: e.id,
        nome: e.nome,
        tipo: e.tipo,
        ...(e.nome === "Proposta" ? { cadenciaId: ids.cadencia } : {}),
      })),
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().funil.etapas.find((e: { nome: string }) => e.nome === "Proposta").cadenciaId).toBe(
      ids.cadencia,
    );
    expect(await inscricoes()).toEqual([]);

    const antes = Date.now();
    const movido = await pedir("POST", `/vendas/negocios/${ids.negocio}/mover`, "ana@cad.invalid", {
      etapaId: etapas.Proposta,
    });
    expect(movido.statusCode, movido.body).toBe(200);
    const i = await ativa();
    expect(i).toMatchObject({
      cadencia: { id: ids.cadencia, nome: "Lead que sumiu" },
      origem: "etapa",
      proximoPasso: 1,
      totalDePassos: 3,
      enviados: [],
      terminouEm: null,
    });
    // O primeiro passo sai um dia depois de entrar.
    const proximo = new Date(i?.proximoEm as string).getTime();
    expect(proximo - antes).toBeGreaterThanOrEqual(DIA - 1000);
    expect(proximo - Date.now()).toBeLessThanOrEqual(DIA + 1000);
    // Mexer de novo na mesma etapa não cria outra inscrição.
    await pedir("POST", `/vendas/negocios/${ids.negocio}/mover`, "ana@cad.invalid", {
      etapaId: etapas.Proposta,
    });
    expect((await inscricoes()).filter((x) => x.situacao === "ativa")).toHaveLength(1);

    // Parar na ficha; de novo, nada a parar.
    const parar = await pedir(
      "POST",
      `/vendas/negocios/${ids.negocio}/cadencias/parar`,
      "ana@cad.invalid",
      {},
    );
    expect(parar.json()).toEqual({ parou: true });
    expect(
      (await pedir("POST", `/vendas/negocios/${ids.negocio}/cadencias/parar`, "ana@cad.invalid", {})).json(),
    ).toEqual({ parou: false });
    expect((await inscricoes())[0]?.situacao).toBe("parada");

    // Entrar à mão; entrar em outra para a anterior (uma ativa por vez).
    await entrar(ids.curta);
    const manual = await entrar();
    expect(manual).toMatchObject({ origem: "manual", situacao: "ativa", proximoPasso: 1 });
    const todas = await inscricoes();
    expect(todas.filter((x) => x.situacao === "ativa").map((x) => x.cadencia.id)).toEqual([ids.cadencia]);
    expect(todas.find((x) => x.cadencia.id === ids.curta)?.situacao).toBe("parada");
  });

  it("a verificação a cada minuto: o texto pronto e o passo escrito pelo agente saem na hora certa", async () => {
    // Antes da hora, nada sai.
    expect((await cuidar(new Date())).enviados).toBe(0);

    // Passo 1 (texto pronto), ao meio-dia em São Paulo.
    await vencer(MEIO_DIA);
    const r1 = await cuidar(MEIO_DIA);
    expect(r1.enviados).toBe(1);
    const m1 = (
      await dono.query<{ id: string; autor: string; texto: string; entrega: string }>(
        `select id, autor, texto, entrega from mensagens_com_contatos where conversa_id = $1 and direcao = 'saiu'
          order by recebida_em desc, id desc limit 1`,
        [ids.conversa],
      )
    ).rows[0];
    expect(m1).toMatchObject({
      autor: "sistema",
      texto: "Oi! Ficou alguma dúvida sobre o site?",
      entrega: "pendente",
    });
    expect(enviadas).toContain(m1?.id);
    let i = await ativa();
    expect(i?.proximoPasso).toBe(2);
    expect(i?.enviados).toEqual([{ passo: 1, em: MEIO_DIA.toISOString(), mensagemId: m1?.id }]);
    expect(i?.proximoEm).toBe(new Date(MEIO_DIA.getTime() + 2 * DIA).toISOString());

    // Passo 2 (o agente escreve): precisa do agente do canal ligado.
    ids.sdr = (await pedir("POST", `/canais/${ids.canal}/sdr`, "ana@cad.invalid")).json().agenteId;
    ids.conta = (
      await pedir("POST", "/ia/contas", "ana@cad.invalid", {
        nome: "Principal",
        provedor: "anthropic",
        chave: CHAVE,
      })
    ).json().id;
    await pedir("POST", `/ia/contas/${ids.conta}/modelos`, "ana@cad.invalid", {
      modelos: [{ modelo: "modelo-bom", liberado: true }],
    });
    await pedir("POST", `/agentes/${ids.sdr}/modelos`, "ana@cad.invalid", {
      modelos: { principal: { contaId: ids.conta, modelo: "modelo-bom" }, reserva: null },
    });
    expect((await pedir("POST", `/agentes/${ids.sdr}/retomar`, "ana@cad.invalid", {})).statusCode).toBe(200);
    // Com o canal no modo "sugere", o passo da cadência sai do mesmo jeito (a empresa ligou a cadência).
    await pedir("POST", `/canais/${ids.canal}`, "ana@cad.invalid", { horario: SEMPRE, modo: "sugere" });

    const dois = new Date(MEIO_DIA.getTime() + 2 * DIA);
    const r2 = await cuidar(dois);
    expect(r2.enviados).toBe(1);
    expect(filaDoAgente).toHaveLength(1);
    roteiro = [responde("Oi, Dra. Clara! Conseguiu ver a proposta do site? Posso explicar em 10 minutos.")];
    const e = filaDoAgente.shift() as { empresaId: string; execucaoId: string };
    await rodarExecucao(motor, e.empresaId, e.execucaoId);
    const pedidoAoModelo = pedidos.at(-1);
    expect(pedidoAoModelo?.sistema).toContain("Lembre da proposta do site e ofereça uma conversa rápida.");
    expect(pedidoAoModelo?.ferramentas.map((f) => f.nome).sort()).toEqual(
      [
        "procurar_no_catalogo",
        "responder_ao_cliente",
        "ver_ficha_do_cliente",
        "ver_item_do_catalogo",
        "ver_negocio_do_cliente",
        "consultar_base_de_conhecimento",
      ].sort(),
    );
    const m2 = (
      await dono.query<{ id: string; autor: string; texto: string; autor_agente_id: string }>(
        `select id, autor, texto, autor_agente_id from mensagens_com_contatos where conversa_id = $1 and direcao = 'saiu'
          order by recebida_em desc, id desc limit 1`,
        [ids.conversa],
      )
    ).rows[0];
    expect(m2).toMatchObject({
      autor: "agente",
      autor_agente_id: ids.sdr,
      texto: "Oi, Dra. Clara! Conseguiu ver a proposta do site? Posso explicar em 10 minutos.",
    });
    i = await ativa();
    expect(i?.enviados.map((x) => [x.passo, x.mensagemId])).toEqual([
      [1, m1?.id],
      [2, m2?.id],
    ]);
    expect(i?.proximoPasso).toBe(3);
    // Nenhuma sugestão ficou na caixa e a conversa não foi passada a ninguém.
    expect(
      (await dono.query("select 1 from sugestoes_de_resposta where conversa_id = $1", [ids.conversa]))
        .rowCount,
    ).toBe(0);

    // Passo 3: o limite é de 2 por semana (os dois saíram nos últimos 7 dias): espera o dia seguinte.
    const cinco = new Date(MEIO_DIA.getTime() + 5 * DIA);
    await vencer(cinco);
    const r3 = await cuidar(cinco);
    expect(r3).toMatchObject({ enviados: 0, adiados: 1 });
    expect((await ativa())?.proximoEm).toBe(new Date(cinco.getTime() + DIA).toISOString());
    // Oito dias depois do primeiro, só um envio na janela: sai, e a cadência termina.
    const oito = new Date(MEIO_DIA.getTime() + 8 * DIA);
    await vencer(oito);
    expect((await cuidar(oito)).enviados).toBe(1);
    const fim = (await inscricoes())[0];
    expect(fim).toMatchObject({ situacao: "concluida", proximoPasso: null, proximoEm: null });
    expect(fim?.enviados).toHaveLength(3);
    const k = (await pedir("GET", "/vendas/cadencias", "ana@cad.invalid")).json().cadencias as Cadencia[];
    expect(k.find((x) => x.id === ids.cadencia)?.numeros).toEqual({
      entraram: 2,
      ativas: 0,
      responderam: 0,
      sairam: 0,
      concluidas: 1,
    });
    await pedir("POST", `/canais/${ids.canal}`, "ana@cad.invalid", { horario: SEMPRE, modo: "sozinho" });
  });

  it("no horário de silêncio o passo espera o fim dele, no fuso da empresa", async () => {
    await dono.query("delete from envios_de_cadencia where contato_id = $1", [ids.contato]);
    await entrar(ids.curta);
    // 23h30 em São Paulo: o silêncio vai até as 8h do dia seguinte.
    const noite = new Date("2030-02-20T02:30:00Z");
    await vencer(noite);
    expect(await cuidar(noite)).toMatchObject({ enviados: 0, adiados: 1 });
    expect((await ativa())?.proximoEm).toBe("2030-02-20T11:00:00.000Z");
    // 2h da manhã: até as 8h do mesmo dia.
    const madrugada = new Date("2030-02-21T05:00:00Z");
    await vencer(madrugada);
    await cuidar(madrugada);
    expect((await ativa())?.proximoEm).toBe("2030-02-21T11:00:00.000Z");
    // Às 8h sai.
    const manha = new Date("2030-02-21T11:00:00Z");
    expect((await cuidar(manha)).enviados).toBe(1);
    expect((await inscricoes())[0]?.situacao).toBe("concluida");
  });

  it("quem responde para a cadência (e o responsável é avisado); quem pede para sair não recebe mais nada", async () => {
    await entrar();
    await clienteEscreve("Pode me ligar amanhã?");
    expect(await cuidar(new Date())).toMatchObject({ responderam: 1 });
    expect((await inscricoes())[0]?.situacao).toBe("respondeu");
    const aviso = await dono.query<{ pessoa_id: string; texto: string; link: string }>(
      "select pessoa_id, texto, link from avisos where tipo = 'cadencia_respondida'",
    );
    expect(aviso.rows).toEqual([
      {
        pessoa_id: ids.rita,
        texto: 'Dra. Clara respondeu ao follow-up "Lead que sumiu" do negócio "Site da clínica".',
        link: `/vendas/${ids.negocio}`,
      },
    ]);

    await entrar();
    await clienteEscreve("Não quero mais receber mensagens, obrigada.");
    expect(await cuidar(new Date())).toMatchObject({ sairam: 1 });
    expect((await inscricoes())[0]?.situacao).toBe("saiu");
    const contato = await dono.query("select sem_mensagens_automaticas_em from contatos where id = $1", [
      ids.contato,
    ]);
    expect(contato.rows[0]?.sem_mensagens_automaticas_em).not.toBeNull();
    // Nenhuma cadência aceita o contato de novo.
    const deNovo = await pedir("POST", `/vendas/negocios/${ids.negocio}/cadencias`, "ana@cad.invalid", {
      cadenciaId: ids.curta,
    });
    expect(deNovo.statusCode).toBe(400);
    expect(deNovo.json().message).toBe("O contato pediu para não receber mensagens automáticas.");
    await dono.query("update contatos set sem_mensagens_automaticas_em = null where id = $1", [ids.contato]);

    // O pedido de sair depois de já ter respondido também vale (nos 30 dias seguintes).
    await entrar();
    await clienteEscreve("Quem é?");
    expect(await cuidar(new Date())).toMatchObject({ responderam: 1 });
    await clienteEscreve("SAIR");
    expect(await cuidar(new Date())).toMatchObject({ sairam: 1 });
    expect((await inscricoes())[0]?.situacao).toBe("saiu");
    expect(
      (
        await dono.query("select sem_mensagens_automaticas_em as em from contatos where id = $1", [
          ids.contato,
        ])
      ).rows[0]?.em,
    ).not.toBeNull();
    await dono.query("update contatos set sem_mensagens_automaticas_em = null where id = $1", [ids.contato]);
  });

  it("o agente de atendimento põe o cliente da própria conversa numa cadência", async () => {
    roteiro = [
      chama("listar_cadencias"),
      chama("colocar_cliente_na_cadencia", { cadenciaId: ids.cadencia }),
      responde("Combinado! Te mando um lembrete na semana que vem."),
    ];
    // A conversa nasceu antes de o canal ter agente: passa a ser do agente.
    await dono.query("update conversas_com_contatos set com_agente = true where id = $1", [ids.conversa]);
    await clienteEscreve("Agora não dá, me chama semana que vem.", true);
    const e = filaDoAgente.shift() as { empresaId: string; execucaoId: string };
    await rodarExecucao(motor, e.empresaId, e.execucaoId);
    const passos = await dono.query<{ ferramenta: string; erro: boolean; resultado?: unknown }>(
      `select ferramenta, erro, resultado from passos_de_execucao where execucao_id = $1 and tipo = 'ferramenta' order by criado_em, id`,
      [e.execucaoId],
    );
    expect(passos.rows.map(({ resultado: _r, ...x }) => x)).toEqual([
      { ferramenta: "listar_cadencias", erro: false },
      { ferramenta: "colocar_cliente_na_cadencia", erro: false },
      { ferramenta: "responder_ao_cliente", erro: false },
    ]);
    expect(await ativa()).toMatchObject({ origem: "agente", cadencia: { id: ids.cadencia } });
    // A mensagem da cliente veio antes de entrar: a cadência continua.
    await cuidar(new Date());
    expect((await ativa())?.situacao).toBe("ativa");
  });

  it("a tarefa que o agente cria para a equipe vai ao responsável do negócio, com o prazo, o aviso e a linha do tempo", async () => {
    await dono.query("update conversas_com_contatos set com_agente = true where id = $1", [ids.conversa]);
    roteiro = [
      // Um prazo no passado (o ano errado) é recusado.
      chama("criar_tarefa_para_a_equipe", { titulo: "Prazo errado", prazo: { dia: "2020-01-15" } }),
      chama("criar_tarefa_para_a_equipe", {
        titulo: "Ligar para a Dra. Clara sobre o site",
        descricao: "Ela pediu uma ligação amanhã de manhã.",
        prazo: { dia: "2030-01-15", hora: "10:00" },
      }),
      responde("Combinado! A equipe te liga amanhã às 10h."),
    ];
    await clienteEscreve("Pode me ligar amanhã às 10h?", true);
    const e = filaDoAgente.shift() as { empresaId: string; execucaoId: string };
    await rodarExecucao(motor, e.empresaId, e.execucaoId);
    const t = await dono.query<{
      id: string;
      responsavel_pessoa_id: string;
      prazo_dia: string;
      prazo_hora: string;
      descricao: string;
    }>(
      `select id, responsavel_pessoa_id, to_char(prazo_dia, 'YYYY-MM-DD') as prazo_dia,
              to_char(prazo_hora, 'HH24:MI') as prazo_hora, descricao
         from tarefas where titulo = 'Ligar para a Dra. Clara sobre o site'`,
    );
    expect(t.rows[0]).toMatchObject({
      responsavel_pessoa_id: ids.rita,
      prazo_dia: "2030-01-15",
      prazo_hora: "10:00",
    });
    expect(t.rows[0]?.descricao).toContain(`/vendas/${ids.negocio}`);
    const aviso = await dono.query(
      "select texto from avisos where pessoa_id = $1 and tipo = 'tarefa_atribuida' and link like $2",
      [ids.rita, `%${t.rows[0]?.id}%`],
    );
    expect(aviso.rowCount).toBe(1);
    const linha = await dono.query<{ detalhes: { titulo: string } }>(
      "select detalhes from acontecimentos_de_negocio where negocio_id = $1 and tipo = 'criou_tarefa'",
      [ids.negocio],
    );
    expect(linha.rows[0]?.detalhes.titulo).toBe("Ligar para a Dra. Clara sobre o site");
    expect((await dono.query("select 1 from tarefas where titulo = 'Prazo errado'")).rowCount).toBe(0);
  });

  it("o negócio fechado e a cadência desligada param as inscrições", async () => {
    const perdido = await pedir("POST", `/vendas/negocios/${ids.negocio}/mover`, "ana@cad.invalid", {
      etapaId: etapas.Perdido,
      motivoDaPerdaId: ids.motivo,
    });
    expect(perdido.statusCode, perdido.body).toBe(200);
    expect(await ativa()).toBeUndefined();
    const fechado = await pedir("POST", `/vendas/negocios/${ids.negocio}/cadencias`, "ana@cad.invalid", {
      cadenciaId: ids.cadencia,
    });
    expect(fechado.statusCode).toBe(400);
    // Reaberto numa etapa sem cadência, entra à mão; desligar a cadência para a inscrição.
    await pedir("POST", `/vendas/negocios/${ids.negocio}/mover`, "ana@cad.invalid", {
      etapaId: etapas["Novo lead"],
    });
    await entrar();
    const k = (await pedir("GET", "/vendas/cadencias", "ana@cad.invalid")).json().cadencias as Cadencia[];
    const atual = k.find((x) => x.id === ids.cadencia) as Cadencia;
    const desligar = await pedir("POST", `/vendas/cadencias/${ids.cadencia}`, "ana@cad.invalid", {
      nome: atual.nome,
      ativa: false,
      passos: atual.passos,
    });
    expect(desligar.statusCode, desligar.body).toBe(200);
    expect(await ativa()).toBeUndefined();
    expect((await inscricoes())[0]?.situacao).toBe("parada");
    // A etapa não ganha uma cadência desligada (a que já estava na etapa Proposta fica, e a tela mostra "desligada").
    const funil = (await pedir("GET", "/vendas/funis", "ana@cad.invalid")).json().funis[0] as {
      nome: string;
      etapas: { id: string; nome: string; tipo: string; cadenciaId?: string | null }[];
    };
    const comEtapas = (extra: Record<string, string>) => ({
      nome: funil.nome,
      etapas: funil.etapas.map((e) => ({
        id: e.id,
        nome: e.nome,
        tipo: e.tipo,
        ...(e.tipo === "aberta" ? { cadenciaId: extra[e.nome] ?? e.cadenciaId ?? null } : {}),
      })),
    });
    expect(
      (await pedir("POST", `/vendas/funis/${ids.funil}`, "ana@cad.invalid", comEtapas({}))).statusCode,
    ).toBe(200);
    const nova = await pedir(
      "POST",
      `/vendas/funis/${ids.funil}`,
      "ana@cad.invalid",
      comEtapas({ Reunião: ids.cadencia }),
    );
    expect(nova.statusCode).toBe(400);
    // Desligada, ninguém entra.
    expect(
      (
        await pedir("POST", `/vendas/negocios/${ids.negocio}/cadencias`, "ana@cad.invalid", {
          cadenciaId: ids.cadencia,
        })
      ).statusCode,
    ).toBe(400);
  });

  it("o cliente escreve com o passo do agente na fila: a execução vira o atendimento dele, e a cadência para", async () => {
    const k = await pedir("POST", "/vendas/cadencias", "ana@cad.invalid", {
      nome: "Só o agente",
      passos: [
        { esperaEmMinutos: 0, modo: "agente", texto: "Pergunte se a cliente ainda quer o site." },
        { esperaEmMinutos: 3 * 1440, modo: "agente", texto: "Despeça-se com educação." },
      ],
    });
    await entrar(k.json().cadencia.id);
    await dono.query("delete from envios_de_cadencia where contato_id = $1", [ids.contato]);
    filaDoAgente.length = 0;
    const agora = new Date(MEIO_DIA.getTime() + 60 * DIA);
    await vencer(agora);
    expect((await cuidar(agora)).enviados).toBe(1);
    const e = filaDoAgente.shift() as { execucaoId: string };
    await clienteEscreve("Oi, voltei! Ainda quero o site.", true);
    const x = await dono.query(
      "select tipo_de_atendimento as tipo, instrucoes from execucoes_de_agente where id = $1",
      [e.execucaoId],
    );
    expect(x.rows[0]).toEqual({ tipo: "atender", instrucoes: null });
    expect(await cuidar(new Date())).toMatchObject({ responderam: 1 });
  });

  it("o passo do agente na fila não sai se a cadência parou antes de ele escrever", async () => {
    const k = (await pedir("GET", "/vendas/cadencias", "ana@cad.invalid")).json().cadencias as Cadencia[];
    await entrar(k.find((x) => x.nome === "Só o agente")?.id);
    // O atendimento que ficou na fila no teste anterior (com a fila ocupada, o passo esperaria uma hora).
    await dono.query(
      "update execucoes_de_agente set situacao = 'concluida', iniciada_em = now(), terminada_em = now() where conversa_com_contato_id = $1 and situacao = 'na_fila'",
      [ids.conversa],
    );
    filaDoAgente.length = 0;
    const agora = new Date(MEIO_DIA.getTime() + 90 * DIA);
    await vencer(agora);
    expect((await cuidar(agora)).enviados).toBe(1);
    const e = filaDoAgente.shift() as { empresaId: string; execucaoId: string };
    await pedir("POST", `/vendas/negocios/${ids.negocio}/cadencias/parar`, "ana@cad.invalid", {});
    const antes = pedidos.length;
    roteiro = [responde("Oi! Ainda tem interesse no site?")];
    await rodarExecucao(motor, e.empresaId, e.execucaoId);
    // O modelo nem foi chamado, e nada saiu para a cliente.
    expect(pedidos.length).toBe(antes);
    roteiro = [];
    const m = await dono.query(
      "select 1 from mensagens_com_contatos where conversa_id = $1 and texto = 'Oi! Ainda tem interesse no site?'",
      [ids.conversa],
    );
    expect(m.rowCount).toBe(0);
  });

  it("nada sem dono: sem responsável nem vendedor padrão, a resposta à cadência avisa o administrador", async () => {
    await dono.query("update negocios set responsavel_pessoa_id = null where id = $1", [ids.negocio]);
    await dono.query(
      "update inscricoes_em_cadencia set situacao = 'parada', terminou_em = now(), proximo_em = null, proximo_passo = null where negocio_id = $1 and situacao = 'ativa'",
      [ids.negocio],
    );
    await entrar(ids.curta);
    await clienteEscreve("Oi, voltei a pensar no site.");
    expect(await cuidar(new Date())).toMatchObject({ responderam: 1 });
    const aviso = await dono.query(
      "select 1 from avisos where pessoa_id = $1 and tipo = 'cadencia_respondida'",
      [ids.ana],
    );
    expect(aviso.rowCount).toBe(1);
  });

  // -------------------------------------------------------------------------------------------------------------
  // M9-15 (decisão 0082)

  const inscricoesDo = async (negocioId: string) =>
    (await pedir("GET", `/vendas/negocios/${negocioId}/cadencias`, "ana@cad.invalid")).json()
      .inscricoes as InscricaoNaCadencia[];
  const moverO = async (negocioId: string, etapa: string) => {
    const r = await pedir("POST", `/vendas/negocios/${negocioId}/mover`, "ana@cad.invalid", {
      etapaId: etapas[etapa],
    });
    expect(r.statusCode, r.body).toBe(200);
  };
  const salvarOFunil = async (mudar: {
    padrao?: string | null;
    etapas?: Record<string, { cadenciaId?: string | null; usaCadenciaPadrao?: boolean }>;
  }) => {
    const funil = (await pedir("GET", "/vendas/funis", "ana@cad.invalid")).json().funis[0] as Funil;
    return pedir("POST", `/vendas/funis/${ids.funil}`, "ana@cad.invalid", {
      nome: funil.nome,
      ...(mudar.padrao !== undefined ? { cadenciaPadraoId: mudar.padrao } : {}),
      etapas: funil.etapas.map((e) => ({
        id: e.id,
        nome: e.nome,
        tipo: e.tipo,
        ...(mudar.etapas?.[e.nome] ?? {}),
      })),
    });
  };

  it("a espera em minutos e horas: do segundo passo em diante, pelo menos 15 minutos; o passo sai na hora certa", async () => {
    const curta = await pedir("POST", "/vendas/cadencias", "ana@cad.invalid", {
      nome: "Rápida demais",
      passos: [
        { esperaEmMinutos: 0, modo: "texto", texto: "Oi!" },
        { esperaEmMinutos: 10, modo: "texto", texto: "Oi de novo!" },
      ],
    });
    expect(curta.statusCode).toBe(400);
    expect(curta.json().message).toContain("15 minutos");
    // Pelo banco também: a versão anterior da API grava em dias, e o gatilho mantém os minutos (e o mínimo).
    const r = await pedir("POST", "/vendas/cadencias", "ana@cad.invalid", {
      nome: "No mesmo dia",
      passos: [
        { esperaEmMinutos: 0, modo: "texto", texto: "Oi! Recebeu o orçamento?" },
        { esperaEmMinutos: 120, modo: "texto", texto: "Posso te ligar em 5 minutos para explicar?" },
        { esperaEmMinutos: 1440 + 180, modo: "agente", texto: "Pergunte se ficou alguma dúvida." },
      ],
    });
    expect(r.statusCode, r.body).toBe(201);
    const k = r.json().cadencia as Cadencia;
    expect(k.passos.map((p) => p.esperaEmMinutos)).toEqual([0, 120, 1620]);
    expect(
      (
        await dono.query<{ dias: number[] }>(
          "select array_agg(espera_em_dias order by ordem) as dias from passos_de_cadencia where cadencia_id = $1",
          [k.id],
        )
      ).rows[0]?.dias,
    ).toEqual([0, 1, 2]);
    const empresa = (
      await dono.query<{ empresa_id: string }>("select empresa_id from cadencias where id = $1", [k.id])
    ).rows[0]?.empresa_id;
    await dono.query(
      "insert into passos_de_cadencia (empresa_id, cadencia_id, ordem, espera_em_dias, modo, texto) values ($1, $2, 3, 0, 'texto', 'Antiga')",
      [empresa, k.id],
    );
    expect(
      (
        await dono.query<{ m: number }>(
          "select espera_em_minutos as m from passos_de_cadencia where cadencia_id = $1 and ordem = 3",
          [k.id],
        )
      ).rows[0]?.m,
    ).toBe(15);
    await dono.query("delete from passos_de_cadencia where cadencia_id = $1 and ordem = 3", [k.id]);

    // Um segundo negócio do mesmo contato entra à mão: o primeiro passo sai logo, o segundo 2 horas depois.
    const negocio = await pedir("POST", "/vendas/negocios", "ana@cad.invalid", {
      titulo: "Manutenção do site",
      contatoId: ids.contato,
      responsavel: { tipo: "pessoa", pessoaId: ids.rita },
    });
    expect(negocio.statusCode, negocio.body).toBe(201);
    ids.negocio2 = negocio.json().negocio.id;
    const antes = Date.now();
    const entrou = await pedir("POST", `/vendas/negocios/${ids.negocio2}/cadencias`, "ana@cad.invalid", {
      cadenciaId: k.id,
    });
    expect(entrou.statusCode, entrou.body).toBe(201);
    expect(new Date(entrou.json().inscricao.proximoEm).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    expect(new Date(entrou.json().inscricao.proximoEm).getTime()).toBeGreaterThanOrEqual(antes - 1000);
    const agora = new Date(MEIO_DIA.getTime() + 200 * DIA);
    await dono.query(
      "update inscricoes_em_cadencia set proximo_em = $2 where negocio_id = $1 and situacao = 'ativa'",
      [ids.negocio2, agora],
    );
    expect((await cuidar(agora)).enviados).toBe(1);
    let i = (await inscricoesDo(ids.negocio2)).find((x) => x.situacao === "ativa");
    expect(i?.proximoEm).toBe(new Date(agora.getTime() + 120 * 60_000).toISOString());
    const depois = new Date(agora.getTime() + 120 * 60_000);
    expect((await cuidar(depois)).enviados).toBe(1);
    i = (await inscricoesDo(ids.negocio2)).find((x) => x.situacao === "ativa");
    expect(i?.proximoPasso).toBe(3);
    expect(i?.proximoEm).toBe(new Date(depois.getTime() + 1620 * 60_000).toISOString());
    await pedir("POST", `/vendas/negocios/${ids.negocio2}/cadencias/parar`, "ana@cad.invalid", {});
  });

  it("a cadência padrão do funil vale nas etapas abertas sem cadência própria; a lista mostra onde cada uma é usada", async () => {
    // Começa ligada nas etapas abertas, menos a primeira; ganho e perdido nunca.
    const funil = (await pedir("GET", "/vendas/funis", "ana@cad.invalid")).json().funis[0] as Funil;
    expect(funil.cadenciaPadraoId).toBeNull();
    expect(Object.fromEntries(funil.etapas.map((e) => [e.nome, e.usaCadenciaPadrao]))).toEqual({
      "Novo lead": false,
      Qualificado: true,
      Reunião: true,
      Proposta: true,
      Negociação: true,
      Ganho: false,
      Perdido: false,
    });
    // A padrão precisa estar ligada (a do teste anterior foi desligada).
    expect((await salvarOFunil({ padrao: ids.cadencia })).statusCode).toBe(400);
    ids.padrao = (
      await pedir("POST", "/vendas/cadencias", "ana@cad.invalid", {
        nome: "Padrão do funil",
        passos: [
          { esperaEmMinutos: 60, modo: "texto", texto: "Oi! Posso ajudar em algo?" },
          { esperaEmMinutos: 2 * 1440, modo: "agente", texto: "Retome a conversa com educação." },
        ],
      })
    ).json().cadencia.id;
    expect((await pedir("POST", `/vendas/funis/${ids.funil}`, "rita@cad.invalid", {})).statusCode).toBe(403);
    const salvo = await salvarOFunil({
      padrao: ids.padrao,
      etapas: { Qualificado: { cadenciaId: ids.curta }, Negociação: { usaCadenciaPadrao: false } },
    });
    expect(salvo.statusCode, salvo.body).toBe(200);
    expect(salvo.json().funil).toMatchObject({ cadenciaPadraoId: ids.padrao });
    expect((salvo.json().funil as Funil).etapas.find((e) => e.nome === "Negociação")?.usaCadenciaPadrao).toBe(
      false,
    );

    // Na primeira etapa, nada; a cadência própria vale antes da padrão.
    await moverO(ids.negocio2, "Novo lead");
    expect((await inscricoesDo(ids.negocio2)).filter((x) => x.situacao === "ativa")).toEqual([]);
    await moverO(ids.negocio2, "Qualificado");
    expect((await inscricoesDo(ids.negocio2)).find((x) => x.situacao === "ativa")?.cadencia.id).toBe(
      ids.curta,
    );
    // Reunião usa a padrão: entra nela (e a outra para).
    await moverO(ids.negocio2, "Reunião");
    const naPadrao = (await inscricoesDo(ids.negocio2)).filter((x) => x.situacao === "ativa");
    expect(naPadrao).toHaveLength(1);
    expect(naPadrao[0]).toMatchObject({ cadencia: { id: ids.padrao }, origem: "etapa" });
    // Passar para outra etapa com a padrão (ou para uma que não usa) não recomeça.
    await dono.query("update etapas_de_funil set cadencia_id = null where id = $1", [etapas.Proposta]);
    await moverO(ids.negocio2, "Proposta");
    await moverO(ids.negocio2, "Negociação");
    const ainda = (await inscricoesDo(ids.negocio2)).filter((x) => x.cadencia.id === ids.padrao);
    expect(ainda.map((x) => [x.id, x.situacao])).toEqual([[naPadrao[0]?.id, "ativa"]]);
    // Nem depois de terminar: o cliente respondeu, e a próxima etapa com a padrão não manda tudo de novo.
    await dono.query(
      "update inscricoes_em_cadencia set situacao = 'respondeu', terminou_em = now(), proximo_em = null, proximo_passo = null where id = $1",
      [naPadrao[0]?.id],
    );
    await moverO(ids.negocio2, "Proposta");
    expect(
      (await inscricoesDo(ids.negocio2)).filter((x) => x.cadencia.id === ids.padrao).map((x) => x.situacao),
    ).toEqual(["respondeu"]);
    // A padrão não troca a cadência que uma pessoa (ou um agente) escolheu.
    await dono.query("delete from inscricoes_em_cadencia where negocio_id = $1 and cadencia_id = $2", [
      ids.negocio2,
      ids.padrao,
    ]);
    const manual = await pedir("POST", `/vendas/negocios/${ids.negocio2}/cadencias`, "ana@cad.invalid", {
      cadenciaId: ids.curta,
    });
    expect(manual.statusCode, manual.body).toBe(201);
    await moverO(ids.negocio2, "Reunião");
    expect(
      (await inscricoesDo(ids.negocio2))
        .filter((x) => x.situacao === "ativa")
        .map((x) => [x.cadencia.id, x.origem]),
    ).toEqual([[ids.curta, "manual"]]);
    await dono.query("update etapas_de_funil set cadencia_id = $2 where id = $1", [
      etapas.Proposta,
      ids.cadencia,
    ]);

    // Na etapa de nutrição do lead frio, a padrão não vale (a regra do lead frio põe na de nutrição).
    await pedir("POST", `/vendas/negocios/${ids.negocio2}/cadencias/parar`, "ana@cad.invalid", {});
    await dono.query(
      "update funis set lead_frio = 'nutrir', etapa_de_nutricao_id = $2, cadencia_de_nutricao_id = $3 where id = $1",
      [ids.funil, etapas.Reunião, ids.curta],
    );
    await moverO(ids.negocio2, "Reunião");
    expect((await inscricoesDo(ids.negocio2)).filter((x) => x.situacao === "ativa")).toEqual([]);

    // Onde cada uma é usada, e o filtro por funil.
    const lista = (await pedir("GET", "/vendas/cadencias", "rita@cad.invalid")).json()
      .cadencias as Cadencia[];
    const usos = (id: string) => lista.find((k) => k.id === id)?.usos.map((u) => [u.tipo, u.etapa]);
    expect(usos(ids.padrao)).toEqual([["padrao", null]]);
    expect(usos(ids.curta)).toEqual([
      ["etapa", "Qualificado"],
      ["nutricao", null],
    ]);
    expect(usos(ids.cadencia)).toEqual([["etapa", "Proposta"]]);
    expect(lista.find((k) => k.id === ids.padrao)?.usos[0]).toMatchObject({
      funilId: ids.funil,
      funil: funil.nome,
      etapaId: null,
    });
    const doFunil = (await pedir("GET", `/vendas/cadencias?funilId=${ids.funil}`, "rita@cad.invalid")).json()
      .cadencias as Cadencia[];
    expect(doFunil.map((k) => k.nome).sort()).toEqual([
      "Lead que sumiu",
      "Lembrete curto",
      "Padrão do funil",
    ]);
    expect(
      (await pedir("GET", `/vendas/cadencias?funilId=${ids.negocio}`, "rita@cad.invalid")).json().cadencias,
    ).toEqual([]);
    expect((await pedir("GET", "/vendas/cadencias?funilId=nada", "rita@cad.invalid")).statusCode).toBe(400);
    await dono.query(
      "update funis set lead_frio = 'deixar', etapa_de_nutricao_id = null, cadencia_de_nutricao_id = null where id = $1",
      [ids.funil],
    );
  });

  it("criar cadência com IA: o coordenador propõe, o sistema ajusta às regras e nada é salvo", async () => {
    const url = "/vendas/cadencias/sugerir";
    const pedido = { objetivo: "Lead que pediu orçamento de site e sumiu", funilId: ids.funil };
    expect((await pedir("POST", url, "rita@cad.invalid", pedido)).statusCode).toBe(403);
    expect((await pedir("POST", url, "ana@cad.invalid", { objetivo: "" })).statusCode).toBe(400);
    const sem = await pedir("POST", url, "ana@cad.invalid", pedido);
    expect(sem.statusCode).toBe(400);
    expect(sem.json().message).toContain("coordenador");

    const coordenador = (
      await dono.query<{ id: string }>(
        "insert into agentes (empresa_id, nome, responsavel_id, situacao, tipo, papel) values ($1, 'Coordenador', $2, 'pausado', 'interno', 'coordenador') returning id",
        [ids.empresa, ids.ana],
      )
    ).rows[0]?.id as string;
    const m = await pedir("POST", `/agentes/${coordenador}/modelos`, "ana@cad.invalid", {
      modelos: { principal: { contaId: ids.conta, modelo: "modelo-bom" }, reserva: null },
    });
    expect(m.statusCode, m.body).toBe(200);
    await dono.query("update agentes set situacao = 'ativo' where id = $1", [coordenador]);

    // A IA erra: espera curta demais no segundo passo, longa demais no terceiro e um passo sem modo válido.
    roteiro = [
      chama("propor_cadencia", {
        nome: "Orçamento sem resposta",
        passos: [
          { esperaEmMinutos: 120, modo: "texto", texto: "Oi! Conseguiu ver o orçamento do site?" },
          { esperaEmMinutos: 5, modo: "agente", texto: "Ofereça uma conversa rápida sobre o orçamento." },
          {
            esperaEmMinutos: 999_999,
            modo: "texto",
            texto: "Vou encerrar por aqui. Quando quiser, é só chamar.",
          },
          { esperaEmMinutos: 60, modo: "outro", texto: "Ignorado" },
        ],
      }),
    ];
    const total = (await dono.query("select 1 from cadencias where empresa_id = $1", [ids.empresa])).rowCount;
    const r = await pedir("POST", url, "ana@cad.invalid", pedido);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().sugestao as SugestaoDeCadencia).toEqual({
      nome: "Orçamento sem resposta",
      passos: [
        { esperaEmMinutos: 120, modo: "texto", texto: "Oi! Conseguiu ver o orçamento do site?" },
        { esperaEmMinutos: 15, modo: "agente", texto: "Ofereça uma conversa rápida sobre o orçamento." },
        {
          esperaEmMinutos: 86_400,
          modo: "texto",
          texto: "Vou encerrar por aqui. Quando quiser, é só chamar.",
        },
      ],
    });
    // O pedido leva o objetivo e o funil com as etapas; nada foi salvo, e o consumo entra no gasto do coordenador.
    const texto = pedidos.at(-1)?.partes[0];
    expect(texto).toMatchObject({ texto: expect.stringContaining("orçamento de site e sumiu") });
    expect(texto).toMatchObject({ texto: expect.stringContaining("Negociação") });
    expect((await dono.query("select 1 from cadencias where empresa_id = $1", [ids.empresa])).rowCount).toBe(
      total,
    );
    expect(
      (await dono.query("select 1 from consumo_de_ia where agente_id = $1", [coordenador])).rowCount,
    ).toBe(1);
    expect(
      (await dono.query("select 1 from auditoria.eventos where acao = 'cadencia.pediu_sugestao'")).rowCount,
    ).toBe(1);
    // Sem o funil também vale; sem resposta da IA, a recusa explica.
    roteiro = [chama("outra_coisa", {})];
    const vazia = await pedir("POST", url, "ana@cad.invalid", { objetivo: "Reativar clientes antigos" });
    expect(vazia.statusCode).toBe(400);
    expect(vazia.json().message).toContain("não devolveu");
    expect(pedidos.at(-1)?.partes[0]).not.toMatchObject({ texto: expect.stringContaining("Negociação") });
    await dono.query("update agentes set situacao = 'pausado' where id = $1", [coordenador]);
  });

  it("isolamento: a outra empresa não vê nem mexe nas cadências, nas regras nem nas inscrições", async () => {
    expect((await pedir("GET", "/vendas/cadencias", "olga@cad.invalid")).json().cadencias).toEqual([]);
    expect((await pedir("GET", "/vendas/regras-das-cadencias", "olga@cad.invalid")).json().regras).toEqual({
      silencioInicio: "21:00",
      silencioFim: "08:00",
      limitePorSemana: 3,
    });
    expect(
      (
        await pedir("POST", `/vendas/cadencias/${ids.curta}`, "olga@cad.invalid", {
          nome: "Tomada",
          passos: [{ esperaEmMinutos: 0, modo: "texto", texto: "x" }],
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await pedir("GET", `/vendas/negocios/${ids.negocio}/cadencias`, "olga@cad.invalid")).statusCode,
    ).toBe(404);
    expect(
      (
        await pedir("POST", `/vendas/negocios/${ids.negocio}/cadencias`, "olga@cad.invalid", {
          cadenciaId: ids.curta,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await pedir("POST", `/vendas/negocios/${ids.negocio}/cadencias/parar`, "olga@cad.invalid", {}))
        .statusCode,
    ).toBe(404);
    // Pelo banco, a empresa da Olga não enxerga nada.
    const r = await comEmpresa(poolApp, ids.outra, (c) =>
      c.query("select (select count(*) from cadencias) + (select count(*) from inscricoes_em_cadencia) as n"),
    );
    expect(Number(r.rows[0]?.n)).toBe(0);
    // M9-15: o filtro por funil e a sugestão com o funil de outra empresa não acham nada.
    expect(
      (await pedir("GET", `/vendas/cadencias?funilId=${ids.funil}`, "olga@cad.invalid")).json().cadencias,
    ).toEqual([]);
    const sugestao = await pedir("POST", "/vendas/cadencias/sugerir", "olga@cad.invalid", {
      objetivo: "Tomar o funil",
      funilId: ids.funil,
    });
    expect(sugestao.statusCode).toBe(400);
    expect(sugestao.json().message).toBe("Funil não encontrado.");
    // A cadência da Olga não vira a padrão do funil da Ana, nem aparece na lista dela.
    const daOlga = (
      await pedir("POST", "/vendas/cadencias", "olga@cad.invalid", {
        nome: "Da Olga",
        passos: [{ esperaEmMinutos: 0, modo: "texto", texto: "Oi!" }],
      })
    ).json().cadencia.id as string;
    expect((await salvarOFunil({ padrao: daOlga })).statusCode).toBe(400);
    const daAna = (await pedir("GET", "/vendas/cadencias", "ana@cad.invalid")).json().cadencias as Cadencia[];
    expect(daAna.map((k) => k.id)).not.toContain(daOlga);
  });
  it("régua de cobrança (M10-08): o lembrete escrito pelo agente sai pela conversa e leva sempre o link da cobrança", async () => {
    // Uma conta a receber com a cobrança no Asaas (direto no banco) e a régua padrão ligada, com o passo do agente.
    await dono.query("update contatos set sem_mensagens_automaticas_em = null where id = $1", [ids.contato]);
    await dono.query("delete from regras_de_cadencia where empresa_id = $1", [ids.empresa]);
    await dono.query("update agentes set situacao = 'ativo' where id = $1", [ids.sdr]);
    await dono.query(
      "update execucoes_de_agente set situacao = 'falhou', terminada_em = now() where empresa_id = $1 and situacao in ('na_fila', 'rodando')",
      [ids.empresa],
    );
    const contaFin = (
      await dono.query<{ id: string }>(
        "insert into contas_financeiras (empresa_id, nome, tipo) values ($1, 'Asaas', 'carteira_de_pagamento') returning id",
        [ids.empresa],
      )
    ).rows[0]?.id;
    const pagamentos = (
      await dono.query<{ id: string }>(
        `insert into contas_de_pagamentos (empresa_id, gateway, ambiente, chave_cifrada, final_da_chave, resumo_do_token,
           conta_financeira_id, ligada_por)
         values ($1, 'asaas', 'testes', '\\x00', 'abcd', repeat('a', 64), $2, $3) returning id`,
        [ids.empresa, contaFin, ids.ana],
      )
    ).rows[0]?.id;
    const venc = "2030-06-10";
    const lancamento = (
      await dono.query<{ id: string }>(
        `insert into lancamentos_financeiros (empresa_id, tipo, descricao, valor_centavos, vencimento, competencia, contato_id)
         values ($1, 'receita', 'Site: parcela 1', 120000, $2, '2030-06-01', $3) returning id`,
        [ids.empresa, venc, ids.contato],
      )
    ).rows[0]?.id as string;
    const link = "https://sandbox.asaas.com/i/regua123";
    await dono.query(
      `insert into cobrancas (empresa_id, conta_de_pagamentos_id, lancamento_id, contato_id, cobranca_no_gateway, forma,
         valor_centavos, vencimento, link, criada_em)
       values ($1, $2, $3, $4, 'pay_regua', 'pix', 120000, $5, $6, '2030-06-01')`,
      [ids.empresa, pagamentos, lancamento, ids.contato, venc, link],
    );
    const regua = (
      await dono.query<{ id: string }>(
        "insert into reguas_de_cobranca (empresa_id, nome, ativa, padrao) values ($1, 'Padrão', true, true) returning id",
        [ids.empresa],
      )
    ).rows[0]?.id;
    await dono.query(
      "insert into passos_de_regua (empresa_id, regua_id, ordem, dias, modo, texto) values ($1, $2, 0, 0, 'agente', $3)",
      [ids.empresa, regua, "Lembre com gentileza que vence hoje."],
    );
    filaDoAgente.length = 0;
    const r = await cuidarDaReguaDeCobranca(
      { poolApp, enviar: async () => {}, acordar, log: { error: (o) => console.error(o) } },
      new Date(`${venc}T15:00:00Z`),
    );
    expect(r).toEqual({ enviados: 1, pararam: 0 });
    expect(filaDoAgente).toHaveLength(1);
    // O agente esquece o link: ele vai no fim.
    roteiro = [responde("Oi, Dra. Clara! Só lembrando que a parcela do site vence hoje.")];
    const e = filaDoAgente.shift() as { empresaId: string; execucaoId: string };
    await rodarExecucao(motor, e.empresaId, e.execucaoId);
    const pedidoAoModelo = pedidos.at(-1);
    expect(pedidoAoModelo?.sistema).toContain("Lembre com gentileza que vence hoje.");
    expect(pedidoAoModelo?.sistema).toContain(link);
    expect(pedidoAoModelo?.ferramentas.map((f) => f.nome).sort()).toEqual(
      ["consultar_base_de_conhecimento", "responder_ao_cliente", "ver_ficha_do_cliente"].sort(),
    );
    const m = (
      await dono.query<{ id: string; texto: string; autor: string }>(
        `select id, texto, autor from mensagens_com_contatos where conversa_id = $1 and direcao = 'saiu'
          order by recebida_em desc, id desc limit 1`,
        [ids.conversa],
      )
    ).rows[0];
    expect(m).toMatchObject({
      autor: "agente",
      texto: `Oi, Dra. Clara! Só lembrando que a parcela do site vence hoje.\n${link}`,
    });
    const envio = await dono.query("select mensagem_id from envios_de_regua where execucao_id = $1", [
      e.execucaoId,
    ]);
    expect(envio.rows[0]).toEqual({ mensagem_id: m?.id });
  });
});
