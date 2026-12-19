/**
 * O agente responde em áudio (M12-14, decisão 0132), com a Evolution falsa e o falador falso: a regra do canal; a
 * resposta curta em áudio e a longa por escrito; o texto junto (link, valor, lista); a voz paga com custo no teto do
 * agente e a queda para a grátis; por escrito sem nenhuma voz; o idioma; a resposta fixa sem conta de transcrição
 * (uma vez a cada 24 horas); a voz do agente e a amostra; e o isolamento.
 */
import { randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MensagemDaConversa } from "@mago-os/contratos";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { antivirusDeTeste } from "@mago-os/nucleo/anexos/antivirus";
import { criarDepositoEmDisco } from "@mago-os/nucleo/anexos/deposito";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import {
  criarCofre,
  type Falador,
  faladorFalso,
  registrarRotasDaVozDoAgente,
  transcritorFalso,
} from "@mago-os/nucleo/contas-de-ia";
import {
  CABECALHO_DO_SEGREDO,
  type EvolutionFalsa,
  enviarPendente,
  evolutionFalsa,
  nomeDaInstancia,
  registrarRotasDasConversas,
  registrarRotasDosCanais,
  terminarAtendimento,
  transcreverMensagem,
  tratarAvisoDaEvolution,
} from "@mago-os/nucleo/conversas";
import { registrarRotasDosCustos } from "@mago-os/nucleo/custos";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const SEGREDO = "segredo-dos-avisos-da-voz-no-teste-32chars";
const SILENCIO = { info() {}, warn() {}, error() {} };
const AUDIO = Buffer.from("OggS áudio de teste do cliente").toString("base64");

describe.skipIf(!bancoDisponivel)("o agente responde em áudio", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let falsa: EvolutionFalsa;
  let arquivos: { deposito: ReturnType<typeof criarDepositoEmDisco>; antivirus: typeof antivirusDeTeste };
  const filaDeEnvio: string[] = [];
  const filaDaTranscricao: string[] = [];
  let ip = 0;
  let n = 0;
  const ids = {} as Record<
    "empresa" | "outra" | "ana" | "olga" | "canal" | "conta" | "agente" | "coordenador" | "conversa",
    string
  >;
  const cookies: Record<string, string> = {};
  const cofre = criarCofre({ atual: { versao: 1, chave: randomBytes(32) }, anteriores: [] });
  let respostaDoTranscritor = "Oi, quanto custa o site?";
  const transcritor = transcritorFalso(() => respostaDoTranscritor);
  let roteiro = faladorFalso();
  // As rotas da voz usam o falador da vez (o teste troca o roteiro).
  const falador: Falador = {
    get gratis() {
      return roteiro.falador.gratis;
    },
    paga: (p) => roteiro.falador.paga(p),
  };

  async function criarPessoa(empresa: string, nome: string, email: string) {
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
         values ($1, $2, 'administrador', null, 'ativo', now(), now())`,
      [empresa, id],
    );
    return id;
  }

  async function como(email: string): Promise<string> {
    if (cookies[email]) return cookies[email];
    ip += 1;
    const r = await app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.57.${ip}` },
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

  const avisar = (event: string, data: unknown) =>
    app.inject({
      method: "POST",
      url: "/interno/evolution/avisos",
      headers: { "content-type": "application/json", [CABECALHO_DO_SEGREDO]: SEGREDO },
      payload: JSON.stringify({ event, instance: nomeDaInstancia(ids.empresa, ids.canal), data }),
    });

  const chegou = (message: Record<string, unknown>) => {
    n += 1;
    return avisar("messages.upsert", {
      key: { remoteJid: "5511988887777@s.whatsapp.net", fromMe: false, id: `C${n}` },
      pushName: "Bia",
      message,
      messageTimestamp: Math.floor(Date.now() / 1000) - 500 + n,
    });
  };

  /** Um áudio do cliente, já transcrito (como a fila de transcrição faria). */
  const chegouAudio = async (transcricao: string) => {
    const id = `C${n + 1}`;
    falsa.arquivos.set(id, { base64: AUDIO, mime: "audio/ogg; codecs=opus" });
    respostaDoTranscritor = transcricao;
    await chegou({ audioMessage: { mimetype: "audio/ogg; codecs=opus", seconds: 8 } });
    const m = await dono.query<{ id: string; conversa_id: string }>(
      "select id, conversa_id from mensagens_com_contatos where id_no_provedor = $1",
      [id],
    );
    ids.conversa = m.rows[0]?.conversa_id as string;
    const t = filaDaTranscricao.shift();
    if (t)
      await transcreverMensagem(
        { poolApp, arquivos, cofre, transcritor, log: SILENCIO },
        ids.empresa,
        t,
        false,
      );
    return m.rows[0]?.id as string;
  };

  /** O agente responde (como a ferramenta responder_ao_cliente) e a fila manda. */
  const agenteResponde = async (texto: string) => {
    const r = await comEmpresa(poolApp, ids.empresa, (c) =>
      terminarAtendimento(c, ids.conversa, ids.agente, crypto.randomUUID(), texto),
    );
    const id = r.mensagemId as string;
    await enviar(id);
    return id;
  };

  const enviar = async (mensagemId: string) => {
    // Sem esperar o ritmo do número entre uma mensagem e outra.
    await dono.query("update mensagens_com_contatos set enviada_ao_provedor_em = now() - interval '2 hours'");
    await enviarPendente(
      {
        poolApp,
        evolution: falsa,
        arquivos,
        log: SILENCIO,
        fala: { falador, cofre, log: SILENCIO },
        enfileirar: async (_e, id) => {
          filaDeEnvio.push(id);
        },
      },
      ids.empresa,
      mensagemId,
    );
  };

  const mensagem = async (id: string) =>
    (
      (await pedir("GET", `/conversas-com-contatos/${ids.conversa}`, "ana@teste.invalid")).json() as {
        mensagens: MensagemDaConversa[];
      }
    ).mensagens.find((m) => m.id === id);

  const opcoes = () => ({
    poolApp,
    evolution: falsa,
    arquivos,
    log: SILENCIO,
    transcrever: async (_e: string, mensagemId: string) => {
      filaDaTranscricao.push(mensagemId);
    },
  });

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    ids.empresa = (
      await dono.query<{ id: string }>("insert into empresas (nome) values ('4xpert') returning id")
    ).rows[0]?.id as string;
    ids.outra = (
      await dono.query<{ id: string }>("insert into empresas (nome) values ('Outra') returning id")
    ).rows[0]?.id as string;
    ids.ana = await criarPessoa(ids.empresa, "Ana Admin", "ana@teste.invalid");
    ids.olga = await criarPessoa(ids.outra, "Olga Outra", "olga@teste.invalid");
    poolAcesso = criarPoolDoLogin(banco.urlAcesso);
    poolApp = new pg.Pool({ connectionString: banco.urlApp });
    const login = criarLogin(
      {
        bancoUrl: banco.urlAcesso,
        segredo: "segredo-de-teste-com-mais-de-32-caracteres",
        urlPublica: SITE,
        ambiente: "local",
        conferirSenhasVazadas: false,
        carteiro: { async enviarLinkDeSenha() {}, async enviarAparelhoNovo() {} },
      },
      poolAcesso,
    );
    falsa = evolutionFalsa();
    arquivos = {
      deposito: criarDepositoEmDisco(SITE, await mkdtemp(join(tmpdir(), "voz-"))),
      antivirus: antivirusDeTeste,
    };
    app = Fastify({ logger: { level: "error" } });
    registrarRotasDoLogin(app, login, poolAcesso);
    const verificador = criarVerificador(login, poolAcesso, poolApp, catalogoDeModulos());
    registrarRotasDasConversas(app, verificador, poolApp);
    registrarRotasDosCustos(app, verificador, poolApp);
    registrarRotasDaVozDoAgente(app, { verificador, poolApp, cofre, falador });
    registrarRotasDosCanais(app, {
      verificador,
      poolApp,
      evolution: { cliente: falsa, segredo: SEGREDO },
      receber: (aviso) => tratarAvisoDaEvolution(opcoes(), aviso),
    });
    const r = await pedir("POST", "/canais", "ana@teste.invalid", { nome: "WhatsApp" });
    ids.canal = (r.json() as { canal: { id: string } }).canal.id;
    falsa.conectar(nomeDaInstancia(ids.empresa, ids.canal), "+5511900003333");
    await avisar("connection.update", { state: "open", wuid: "5511900003333@s.whatsapp.net" });
    ids.conta = await comEmpresa(poolApp, ids.empresa, async (c) => {
      const id = crypto.randomUUID();
      const cifrada = await cofre.guardarChaveDeIa(c, ids.empresa, id, "sk-chave-da-voz-0001");
      await c.query(
        `insert into contas_de_ia (id, empresa_id, nome, provedor, credencial, endereco, chave_cifrada, final_da_chave,
                                   criada_por, modelo_de_transcricao)
         values ($1, empresa_ativa(), 'OpenAI', 'compativel_openai', 'chave_de_api', 'https://api.openai.invalid/v1',
                 $2, '0001', $3, 'gpt-4o-mini-transcribe')`,
        [id, cifrada, ids.ana],
      );
      return id;
    });
    for (const [nome, papel] of [
      ["Atendimento", "atendimento"],
      ["Coordenador", "coordenador"],
    ] as const) {
      const a = await dono.query<{ id: string }>(
        `insert into agentes (empresa_id, nome, tipo, papel, responsavel_id, situacao)
         values ($1, $2, 'interno', $3, $4, 'ativo') returning id`,
        [ids.empresa, nome, papel, ids.ana],
      );
      if (papel === "atendimento") ids.agente = a.rows[0]?.id as string;
      else ids.coordenador = a.rows[0]?.id as string;
    }
    await dono.query(
      'update canais_de_contato set agente_id = $2, modo = \'sozinho\', horario = \'{"dias":[1,2,3,4,5,6,7],"inicio":"00:00","fim":"23:59"}\' where id = $1',
      [ids.canal, ids.agente],
    );
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("o cliente mandou áudio: a resposta curta sai em áudio, com a voz grátis e a transcrição igual ao texto falado", async () => {
    await chegouAudio("Oi, tudo bem? Eu quero saber quanto custa o site");
    const id = await agenteResponde(
      "Oi, Bia! O site fica pronto em duas semanas. Posso te ajudar com mais alguma coisa?",
    );
    expect(roteiro.pedidos.at(-1)).toMatchObject({
      tipo: "gratis",
      pedido: { voz: "pt_BR-faber-medium", velocidade: 1 },
    });
    expect(falsa.enviadas.at(-1)).toMatchObject({ voz: true, para: "5511988887777" });
    expect(await mensagem(id)).toMatchObject({
      tipo: "audio",
      autor: "agente",
      entrega: "enviada",
      voz: "gratis:pt_BR-faber-medium",
      transcricao: {
        situacao: "pronta",
        texto: "Oi, Bia! O site fica pronto em duas semanas. Posso te ajudar com mais alguma coisa?",
      },
    });
    expect(filaDeEnvio).toHaveLength(0);
  });

  it("link, valor e lista: o áudio avisa e a resposta inteira sai por escrito logo depois", async () => {
    await chegouAudio("Pode me mandar o link de pagamento?");
    const texto = "Claro! O valor é R$ 1.500,00 e o link é https://pague.invalid/123";
    const id = await agenteResponde(texto);
    const audio = await mensagem(id);
    expect(audio?.tipo).toBe("audio");
    expect(audio?.transcricao?.texto).toMatch(/Mandei os detalhes por escrito\.$/);
    expect(audio?.transcricao?.texto).not.toContain("https");
    const depois = filaDeEnvio.shift() as string;
    expect(depois).toBeTruthy();
    await enviar(depois);
    expect(await mensagem(depois)).toMatchObject({
      tipo: "texto",
      texto,
      autor: "agente",
      entrega: "enviada",
    });
    expect(falsa.enviadas.at(-1)).toMatchObject({
      texto: expect.stringContaining("https://pague.invalid/123"),
    });
  });

  it("o cliente escreveu, a resposta é longa demais ou o canal é sempre texto: sai por escrito", async () => {
    await chegou({ conversation: "Oi, prefiro por escrito" });
    const escrita = await agenteResponde("Combinado, respondo por escrito.");
    expect((await mensagem(escrita))?.tipo).toBe("texto");

    await chegouAudio("Me explica tudo com detalhes");
    const longa = await agenteResponde("Explicação. ".repeat(120));
    expect((await mensagem(longa))?.tipo).toBe("texto");

    const r = await pedir("POST", `/canais/${ids.canal}`, "ana@teste.invalid", {
      respostasDoAgente: "sempre_texto",
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().canal).toMatchObject({ respostasDoAgente: "sempre_texto", idiomaPadrao: "pt" });
    await chegouAudio("E o prazo?");
    const sempre = await agenteResponde("O prazo é de duas semanas.");
    expect((await mensagem(sempre))?.tipo).toBe("texto");
    await pedir("POST", `/canais/${ids.canal}`, "ana@teste.invalid", {
      respostasDoAgente: "audio_quando_o_cliente_mandar",
    });
  });

  it("sem nenhuma voz (o serviço fora do ar), a resposta sai por escrito, sem erro", async () => {
    roteiro = faladorFalso({ gratisFalha: true });
    await chegouAudio("Vocês atendem sábado?");
    const id = await agenteResponde("Atendemos sim, das nove ao meio-dia.");
    expect(await mensagem(id)).toMatchObject({ tipo: "texto", entrega: "enviada" });
    roteiro = faladorFalso();
  });

  it("a voz do agente: a paga entra no custo do agente; com a chave falhando, usa a grátis", async () => {
    // Sem conta que fala, a voz paga é recusada.
    const sem = await pedir("POST", `/agentes/${ids.agente}/voz`, "ana@teste.invalid", {
      voz: { paga: true, nome: "nova", velocidade: 1.25 },
    });
    expect(sem.json().code).toBe("SEM_CONTA_DE_VOZ");
    const conta = await pedir("POST", `/ia/contas/${ids.conta}/voz`, "ana@teste.invalid", {
      modelo: "gpt-4o-mini-tts",
    });
    expect(conta.statusCode, conta.body).toBe(200);
    const r = await pedir("POST", `/agentes/${ids.agente}/voz`, "ana@teste.invalid", {
      voz: { paga: true, nome: "nova", velocidade: 1.25 },
    });
    expect(r.statusCode, r.body).toBe(200);
    const ver = await pedir("GET", `/agentes/${ids.agente}/voz`, "ana@teste.invalid");
    expect(ver.json()).toMatchObject({
      voz: { paga: true, nome: "nova", velocidade: 1.25 },
      gratis: { ligada: true },
      paga: { modelo: "gpt-4o-mini-tts" },
    });

    await chegouAudio("Quero contratar");
    const texto = "Que ótimo! Vou te passar para o comercial agora mesmo.";
    const id = await agenteResponde(texto);
    expect(roteiro.pedidos.at(-1)).toMatchObject({
      tipo: "paga",
      pedido: { chave: "sk-chave-da-voz-0001", modelo: "gpt-4o-mini-tts", voz: "nova", velocidade: 1.25 },
    });
    expect((await mensagem(id))?.voz).toBe("paga:gpt-4o-mini-tts:nova");
    const consumo = await dono.query<{ agente_id: string; custo_micros: string; segundos: number }>(
      "select agente_id, custo_micros, segundos from consumo_de_ia where tipo = 'voz'",
    );
    expect(consumo.rows).toHaveLength(1);
    expect(consumo.rows[0]?.agente_id).toBe(ids.agente);
    expect(Number(consumo.rows[0]?.custo_micros)).toBeGreaterThan(0);

    roteiro = faladorFalso({ pagaFalha: true });
    await chegouAudio("E o prazo?");
    const caiu = await agenteResponde("Duas semanas, a contar da aprovação.");
    expect(roteiro.pedidos.map((p) => p.tipo)).toEqual(["paga", "gratis"]);
    expect((await mensagem(caiu))?.voz).toBe("gratis:pt_BR-faber-medium");
    roteiro = faladorFalso();
    await pedir("POST", `/agentes/${ids.agente}/voz`, "ana@teste.invalid", { voz: null });
  });

  it("o idioma: a resposta em inglês usa a voz em inglês; o idioma padrão do canal vale na dúvida", async () => {
    await chegouAudio("Hi, I would like to know the price of the website");
    await agenteResponde("Hi Bia! The website takes two weeks and we can start on Monday.");
    expect(roteiro.pedidos.at(-1)).toMatchObject({ pedido: { voz: "en_US-libritts_r-medium" } });

    await pedir("POST", `/canais/${ids.canal}`, "ana@teste.invalid", { idiomaPadrao: "en" });
    await chegouAudio("Ok");
    await agenteResponde("Ok!");
    expect(roteiro.pedidos.at(-1)).toMatchObject({ pedido: { voz: "en_US-libritts_r-medium" } });
    await pedir("POST", `/canais/${ids.canal}`, "ana@teste.invalid", { idiomaPadrao: "pt" });
  });

  it("a amostra da voz: grátis sem custo; paga no teto do coordenador", async () => {
    const gratis = await pedir("POST", `/agentes/${ids.agente}/voz/amostra`, "ana@teste.invalid", {
      voz: { paga: false, nome: null, velocidade: 1 },
    });
    expect(gratis.statusCode, gratis.body).toBe(200);
    expect(gratis.json()).toMatchObject({ mime: "audio/wav" });
    const paga = await pedir("POST", `/agentes/${ids.agente}/voz/amostra`, "ana@teste.invalid", {
      voz: { paga: true, nome: "alloy", velocidade: 1 },
      idioma: "en",
    });
    expect(paga.statusCode, paga.body).toBe(200);
    const consumo = await dono.query("select 1 from consumo_de_ia where tipo = 'voz' and agente_id = $1", [
      ids.coordenador,
    ]);
    expect(consumo.rowCount).toBe(1);
    // A outra empresa não vê nem muda a voz do agente.
    expect((await pedir("GET", `/agentes/${ids.agente}/voz`, "olga@teste.invalid")).statusCode).toBe(404);
    expect(
      (await pedir("POST", `/agentes/${ids.agente}/voz`, "olga@teste.invalid", { voz: null })).statusCode,
    ).toBe(404);
  });

  it("sem conta de transcrição: o cliente recebe a resposta fixa, uma vez a cada 24 horas", async () => {
    await dono.query("update contas_de_ia set modelo_de_transcricao = null where id = $1", [ids.conta]);
    // O cliente volta a escrever em português (as últimas mensagens dele decidem o idioma).
    for (const t of ["Oi, tudo bem?", "Eu quero falar com vocês", "Mandei um áudio para vocês", "Obrigado"])
      await chegou({ conversation: t });
    await dono.query("update conversas_com_contatos set com_agente = true where id = $1", [ids.conversa]);
    const enviadas: string[] = [];
    const transcrever = async () => {
      const t = filaDaTranscricao.shift() as string;
      return transcreverMensagem(
        {
          poolApp,
          arquivos,
          cofre,
          transcritor,
          atendimento: { poolApp, acordar: () => {}, enviar: async (_e, id) => void enviadas.push(id) },
          log: SILENCIO,
        },
        ids.empresa,
        t,
        true,
      );
    };
    falsa.arquivos.set(`C${n + 1}`, { base64: AUDIO, mime: "audio/ogg" });
    await chegou({ audioMessage: { mimetype: "audio/ogg", seconds: 5 } });
    expect(await transcrever()).toBe("sem_conta");
    expect(enviadas).toHaveLength(1);
    const fixa = await dono.query<{ texto: string; autor: string }>(
      "select texto, autor from mensagens_com_contatos where id = $1",
      [enviadas[0]],
    );
    expect(fixa.rows[0]).toEqual({
      texto: "Recebi seu áudio. Vou pedir para uma pessoa da equipe ouvir e já te respondo.",
      autor: "sistema",
    });
    // O segundo áudio no mesmo dia: a conversa já está com as pessoas e a resposta não se repete.
    await dono.query("update conversas_com_contatos set com_agente = true where id = $1", [ids.conversa]);
    falsa.arquivos.set(`C${n + 1}`, { base64: AUDIO, mime: "audio/ogg" });
    await chegou({ audioMessage: { mimetype: "audio/ogg", seconds: 5 } });
    expect(await transcrever()).toBe("sem_conta");
    expect(enviadas).toHaveLength(1);
  });
});
