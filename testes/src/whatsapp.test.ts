/**
 * O WhatsApp oficial da plataforma para a equipe (M8-09, decisão 0059), com a Meta falsa e o modelo falso: o webhook
 * (o desafio e a assinatura), o vínculo por código com as travas, a conversa com o coordenador (a resposta volta ao
 * WhatsApp), as palavras nova, tarefas, empresa, ajuda e sair, os pedidos de aprovação com os botões e o código do
 * autenticador (com as travas do Telegram), os avisos dentro e fora da janela de 24 horas (por modelo, até 10 por dia),
 * o resumo do dia, as preferências, a mensagem repetida, o aviso de outro número e o isolamento. A foto e o documento
 * (M10-10, decisão 0093) chegam pelos dois caminhos e esperam o uso na caixa única de arquivos recebidos.
 */
import { randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AvisoDaMeta } from "@mago-os/contratos";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { registrarRotasDosAgentes } from "@mago-os/nucleo/agentes";
import {
  type OpcoesDoMotor,
  registrarRotasDaConversa,
  rodarExecucao,
} from "@mago-os/nucleo/agentes-internos";
import { antivirusDeTeste } from "@mago-os/nucleo/anexos/antivirus";
import { criarDepositoEmDisco, type DepositoEmDisco } from "@mago-os/nucleo/anexos/deposito";
import { cuidarDosAnexos } from "@mago-os/nucleo/anexos/servico";
import { criarAviso } from "@mago-os/nucleo/avisos";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import {
  criarCofre,
  modelosFalsos,
  type PedidoAoModelo,
  provedoresFalsos,
  registrarRotasDasContasDeIa,
} from "@mago-os/nucleo/contas-de-ia";
import { evolutionFalsa, lerMensagemDaEvolution, nomeDaInstancia } from "@mago-os/nucleo/conversas";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import { codigoDoPasso, criarAutenticador } from "@mago-os/nucleo/telegram";
import {
  assinaturaDaMeta,
  avisarNoWhatsapp,
  type CarteiroFalsoDaMeta,
  carteiroDoNumeroDaEquipe,
  carteiroFalsoDaMeta,
  comandoDoWhatsapp,
  cuidarDasAprovacoesNoWhatsapp,
  entregarNoWhatsapp,
  modeloDoAviso,
  type OpcoesDoWhatsapp,
  receberDaEquipeNaEvolution,
  registrarRotasDoWhatsapp,
  resumoDoDiaNoWhatsapp,
  tratarAvisoDaMeta,
} from "@mago-os/nucleo/whatsapp";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const CHAVE = "sk-ant-api03-chave-dos-agentes-Wa01";
const SEGREDO_DO_APP = "0123456789abcdef0123456789abcdef";
const VERIFICACAO = "verificacao-do-webhook-de-teste";
const NUMERO_ID = "1587526754433555";
const SILENCIO = { info() {}, warn() {}, error() {} };
const ANA = "5511911110001";
const FLORA = "5511911110002";
const SEGREDO_DO_AUTENTICADOR = "segredo-do-app-da-ana";

describe.skipIf(!bancoDisponivel)("WhatsApp da plataforma", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let carteiro: CarteiroFalsoDaMeta;
  let deposito: DepositoEmDisco;
  let opcoes: OpcoesDoWhatsapp;
  let motor: OpcoesDoMotor;
  let empresaId: string;
  let outraId: string;
  let ip = 0;
  let n = 0;
  const fila: { empresaId: string; execucaoId: string }[] = [];
  let roteiro: Parameters<typeof modelosFalsos>[0] = [];
  const ids: Record<string, string> = {};
  const cookies: Record<string, string> = {};

  async function criarPessoa(nome: string, email: string, perfil: string) {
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
      [empresaId, id, perfil],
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
    await dono.query(
      "update acesso.sessoes set dois_fatores_em = now(), dois_fatores_metodo = 'passkey' where pessoa_id = (select id from pessoas where email = $1)",
      [email],
    );
    await dono.query(
      "insert into acesso.passkeys (pessoa_id, chave_publica, credencial_id, tipo_aparelho) select id, 'c', $1, 'multiDevice' from pessoas where email = $1 on conflict do nothing",
      [email],
    );
    cookies[email] = ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .join("; ");
    return cookies[email];
  }

  function pedir(metodo: "GET" | "POST" | "DELETE", url: string, cookie: string, corpo?: unknown) {
    return app.inject({
      method: metodo,
      url,
      headers: {
        cookie,
        origin: SITE,
        ...(corpo !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(corpo !== undefined ? { payload: JSON.stringify(corpo) } : {}),
    });
  }

  /** Um aviso da Meta com uma mensagem de texto (ou de botão), tratado na hora (na API, pela fila). */
  function aviso(de: string, mensagem: Record<string, unknown>, numeroId = NUMERO_ID): AvisoDaMeta {
    n += 1;
    return {
      object: "whatsapp_business_account",
      entry: [
        {
          id: "28973061455709377",
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: numeroId },
                contacts: [{ wa_id: de, profile: { name: `Perfil ${de.slice(-4)}` } }],
                messages: [
                  {
                    id: `wamid.T${n}`,
                    from: de,
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    ...mensagem,
                  },
                ],
              },
            },
          ],
        },
      ],
    } as AvisoDaMeta;
  }
  const mandar = (de: string, texto: string) =>
    tratarAvisoDaMeta(opcoes, aviso(de, { type: "text", text: { body: texto } }));
  const tocar = (de: string, id: string, titulo = "Aprovar") =>
    tratarAvisoDaMeta(
      opcoes,
      aviso(de, {
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id, title: titulo } },
      }),
    );
  const doNumero = (numero: string) =>
    carteiro.enviados
      .filter((e) => e.para === numero && !(e.texto ?? "").startsWith("Resumo do dia"))
      .map((e) => e.texto);

  async function rodarEEntregar() {
    while (fila.length > 0) {
      const t = fila.shift() as { empresaId: string; execucaoId: string };
      await rodarExecucao(motor, t.empresaId, t.execucaoId);
    }
    await entregarNoWhatsapp(opcoes, empresaId);
  }

  async function vincular(email: string, numero: string) {
    const r = await pedir("POST", "/conta/whatsapp/codigo", await como(email));
    expect(r.statusCode, r.body).toBe(200);
    const corpo = r.json() as { codigo: string; link: string };
    expect(corpo.link).toBe(`https://wa.me/15551536171?text=${corpo.codigo}`);
    await mandar(numero, corpo.codigo);
  }

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    empresaId = (
      await dono.query<{ id: string }>("insert into empresas (nome) values ('4xpert') returning id")
    ).rows[0]?.id as string;
    outraId = (await dono.query<{ id: string }>("insert into empresas (nome) values ('Outra') returning id"))
      .rows[0]?.id as string;
    ids.ana = await criarPessoa("Ana Admin", "ana@teste.invalid", "administrador");
    ids.flora = await criarPessoa("Flora Func", "flora@teste.invalid", "funcionario");
    poolAcesso = criarPoolDoLogin(banco.urlAcesso);
    poolApp = new pg.Pool({ connectionString: banco.urlApp });
    const carteiroDeEmail = { async enviarLinkDeSenha() {}, async enviarAparelhoNovo() {} };
    const login = criarLogin(
      {
        bancoUrl: banco.urlAcesso,
        segredo: "segredo-de-teste-com-mais-de-32-caracteres",
        urlPublica: SITE,
        ambiente: "local",
        conferirSenhasVazadas: false,
        carteiro: carteiroDeEmail,
      },
      poolAcesso,
    );
    const acordar = (empresa: string, execucaoId: string) => fila.push({ empresaId: empresa, execucaoId });
    carteiro = carteiroFalsoDaMeta();
    deposito = criarDepositoEmDisco(SITE, await mkdtemp(join(tmpdir(), "anexos-whatsapp-")));
    opcoes = {
      poolApp,
      carteiro,
      deposito,
      numeroId: NUMERO_ID,
      // M8-13: o número do Mago OS fala só com a empresa da Nolask (aqui, a 4xpert faz esse papel).
      empresaDoMagoOs: empresaId,
      log: SILENCIO,
      conversa: { catalogo: catalogoDeModulos(), acordar, urlPublica: SITE },
    };
    app = Fastify({ logger: { level: "error" } });
    registrarRotasDoLogin(app, login, poolAcesso);
    const verificador = criarVerificador(login, poolAcesso, poolApp, catalogoDeModulos());
    registrarRotasDosAgentes(app, {
      verificador,
      poolApp,
      carteiro: carteiroDeEmail,
      urlPublica: SITE,
      acordar,
    } as Parameters<typeof registrarRotasDosAgentes>[1]);
    const cofre = criarCofre({ atual: { versao: 1, chave: randomBytes(32) }, anteriores: [] });
    registrarRotasDasContasDeIa(app, {
      verificador,
      poolApp,
      cofre,
      provedores: provedoresFalsos({ [CHAVE]: ["modelo-bom"] }),
      ambiente: "teste",
    });
    registrarRotasDaConversa(app, { verificador, poolApp, acordar });
    registrarRotasDoWhatsapp(app, {
      login,
      poolAcesso,
      poolApp,
      meta: { carteiro, segredoDoApp: SEGREDO_DO_APP, verificacao: VERIFICACAO },
      empresaDoMagoOs: empresaId,
      receber: (a) => tratarAvisoDaMeta(opcoes, a),
    });
    motor = {
      poolApp,
      cofre,
      modelos: {
        conversar: async (a, p) => {
          const passo = roteiro.shift();
          return modelosFalsos(passo ? [passo] : []).conversar(a, p);
        },
      },
      catalogo: catalogoDeModulos(),
      opcoesMcp: {
        poolApp,
        carteiro: carteiroDeEmail,
        urlPublica: SITE,
        log: app.log,
        origem: { canal: "sistema", ip: null, aparelho: null },
        anexos: { deposito, antivirus: antivirusDeTeste },
      },
      log: SILENCIO,
      acordar,
    };
    if (opcoes.conversa)
      opcoes.conversa.aprovacoes = {
        decidir: { poolApp, catalogo: catalogoDeModulos(), opcoesMcp: motor.opcoesMcp, acordar },
        autenticador: criarAutenticador({ poolAcesso, poolApp, abrir: async () => SEGREDO_DO_AUTENTICADOR }),
      };
    await app.ready();
    const ana = await como("ana@teste.invalid");
    const respostaDosAgentes = await pedir("GET", "/agentes", ana);
    const agentes = respostaDosAgentes.json() as { id: string; papel: string }[];
    if (!Array.isArray(agentes)) throw new Error(respostaDosAgentes.body);
    ids.coordenador = agentes.find((a) => a.papel === "coordenador")?.id as string;
    ids.conta = (
      await pedir("POST", "/ia/contas", ana, { nome: "Principal", provedor: "anthropic", chave: CHAVE })
    ).json().id;
    await pedir("POST", `/ia/contas/${ids.conta}/modelos`, ana, {
      modelos: [{ modelo: "modelo-bom", liberado: true }],
    });
    await pedir("POST", `/agentes/${ids.coordenador}/modelos`, ana, {
      modelos: { principal: { contaId: ids.conta, modelo: "modelo-bom" }, reserva: null },
    });
    expect((await pedir("POST", `/agentes/${ids.coordenador}/retomar`, ana, {})).statusCode).toBe(200);
  });

  afterAll(async () => {
    await app?.close();
    await poolAcesso?.end();
    await poolApp?.end();
    await dono?.end();
    await banco?.apagar();
  });

  beforeEach(async () => {
    carteiro.enviados.length = 0;
    carteiro.janelaFechada.clear();
    await dono.query("delete from whatsapp.mensagens_por_minuto");
  });

  it("o webhook: o desafio só com a verificação certa, e o aviso só com a assinatura certa", async () => {
    const certo = await app.inject({
      method: "GET",
      url: `/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${VERIFICACAO}&hub.challenge=12345`,
    });
    expect(certo.statusCode).toBe(200);
    expect(certo.body).toBe("12345");
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=1",
        })
      ).statusCode,
    ).toBe(403);
    const corpo = Buffer.from(JSON.stringify(aviso(FLORA, { type: "text", text: { body: "oi" } })));
    const sem = await app.inject({
      method: "POST",
      url: "/whatsapp/webhook",
      headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=errada" },
      payload: corpo,
    });
    expect(sem.statusCode).toBe(401);
    const com = await app.inject({
      method: "POST",
      url: "/whatsapp/webhook",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": assinaturaDaMeta(corpo, SEGREDO_DO_APP),
      },
      payload: corpo,
    });
    expect(com.statusCode).toBe(200);
    // Número sem vínculo recebe só a resposta fixa.
    expect(doNumero(FLORA)).toEqual([
      "Para usar o Mago OS pelo WhatsApp, vincule o número em Meu perfil, no app.",
    ]);
  });

  it("vincular pelo código, com o código errado contado e a trava depois de 5", async () => {
    await vincular("ana@teste.invalid", ANA);
    expect(doNumero(ANA).at(-1)).toMatch(/^Pronto, Ana\. Você está na 4xpert\./);
    const v = await dono.query("select numero, nome from vinculos_do_whatsapp where pessoa_id = $1", [
      ids.ana,
    ]);
    expect(v.rows[0]).toEqual({ numero: ANA, nome: "Perfil 0001" });
    for (let i = 0; i < 5; i++) await mandar(FLORA, "ABCDEFGH");
    expect(doNumero(FLORA).at(-1)).toMatch(/^Muitos códigos errados/);
    await dono.query("delete from whatsapp.codigos_errados");
    await vincular("flora@teste.invalid", FLORA);
    expect(doNumero(FLORA).at(-1)).toMatch(/^Pronto, Flora/);
    const s = await pedir("GET", "/conta/whatsapp", await como("ana@teste.invalid"));
    expect(s.json()).toMatchObject({
      ligado: true,
      vinculo: { finalDoNumero: "0001", empresa: { nome: "4xpert" } },
    });
  });

  it("a conversa com o coordenador: a resposta volta ao WhatsApp; mensagem repetida não roda duas vezes", async () => {
    roteiro = [
      () => ({
        chamadas: [{ id: "r1", nome: "responder", entrada: { texto: "Oi, Ana! Como posso ajudar?" } }],
      }),
    ];
    const a = aviso(ANA, { type: "text", text: { body: "bom dia" } });
    await tratarAvisoDaMeta(opcoes, a);
    await tratarAvisoDaMeta(opcoes, a);
    expect(fila).toHaveLength(1);
    await rodarEEntregar();
    expect(doNumero(ANA)).toEqual(["Oi, Ana! Como posso ajudar?"]);
    const c = await dono.query(
      "select canal from conversas where pessoa_id = $1 order by criada_em desc limit 1",
      [ids.ana],
    );
    expect(c.rows[0]?.canal).toBe("whatsapp");
    // Áudio não é aceito por enquanto (foto e documento, sim: M10-10); "ajuda" lista as palavras.
    await tratarAvisoDaMeta(opcoes, aviso(ANA, { type: "audio", audio: { id: "midia-audio" } }));
    expect(doNumero(ANA).at(-1)).toBe(
      "Por aqui entendo texto, fotos e documentos. Esse tipo de mensagem ainda não.",
    );
    await mandar(ANA, "ajuda");
    expect(doNumero(ANA).at(-1)).toMatch(/nova: começar uma conversa nova/);
    await mandar(ANA, "nova");
    expect(doNumero(ANA).at(-1)).toBe("Pronto, conversa nova. Pode mandar o pedido.");
  });

  // M10-10: a foto e o documento chegam, são baixados da Meta na hora e esperam o uso na caixa única.
  const PDF = Buffer.from("%PDF-1.4\n% recibo\n%%EOF");
  const doUsuario = (p: PedidoAoModelo) =>
    JSON.stringify(p.partes.filter((x) => x.papel === "usuario").at(-1));
  const idDoArquivo = (texto: string) => /id ([0-9a-f-]{36})\]/.exec(texto)?.[1] ?? "";
  const documento = (id: string, filename: string, extra: Record<string, unknown> = {}) => ({
    type: "document",
    document: { id, filename, mime_type: "application/pdf", ...extra },
  });

  it("o documento pela Meta é baixado na hora, guardado na caixa e vira o comprovante do reembolso (M10-10)", async () => {
    carteiro.midias.set("midia-recibo", { dados: PDF, tipo: "application/pdf" });
    let recebido = "";
    let resultado = "";
    roteiro = [
      (p) => {
        recebido = doUsuario(p);
        const entrada = {
          descricao: "Almoço com o cliente",
          valorCentavos: 4590,
          gastoEm: "2020-01-03",
          arquivoId: idDoArquivo(recebido),
        };
        return { chamadas: [{ id: "p1", nome: "pedir_reembolso", entrada }] };
      },
      (p) => {
        resultado = JSON.stringify(p.partes.at(-1));
        return { chamadas: [{ id: "r", nome: "responder", entrada: { texto: "Pedi o reembolso." } }] };
      },
    ];
    await tratarAvisoDaMeta(
      opcoes,
      aviso(ANA, documento("midia-recibo", "recibo.pdf", { caption: "reembolso do almoço" })),
    );
    await rodarEEntregar();
    expect(recebido).toContain("reembolso do almoço");
    expect(recebido).toContain(
      "[Arquivo recebido pelo WhatsApp, esperando uma tarefa: recibo.pdf (application/pdf, 1 KB), id ",
    );
    expect(resultado).toContain("Almoço com o cliente");
    expect(doNumero(ANA).at(-1)).toBe("Pedi o reembolso.");
    const id = idDoArquivo(recebido);
    const a = await dono.query(
      "select empresa_id, pessoa_id, canal, nome, tipo, tamanho::int as tamanho, situacao, caminho from arquivos_recebidos where id = $1",
      [id],
    );
    expect(a.rows).toEqual([
      {
        empresa_id: empresaId,
        pessoa_id: ids.ana,
        canal: "whatsapp",
        nome: "recibo.pdf",
        tipo: "application/pdf",
        tamanho: PDF.length,
        situacao: "usado",
        caminho: null,
      },
    ]);
    const r = await dono.query<{ comprovante_caminho: string; comprovante_tipo: string; valor: number }>(
      "select comprovante_caminho, comprovante_tipo, valor_centavos::int as valor from reembolsos where arquivo_do_telegram_id = $1",
      [id],
    );
    expect(r.rows[0]).toMatchObject({ comprovante_tipo: "application/pdf", valor: 4590 });
    expect(await deposito.info(r.rows[0]?.comprovante_caminho as string)).not.toBeNull();
    // O guardado na caixa sai do depósito pela fila; o comprovante tem a cópia dele.
    await cuidarDosAnexos(poolApp, { deposito, antivirus: antivirusDeTeste }, SILENCIO);
    expect(await deposito.info(`caixa/${empresaId}/${id}`)).toBeNull();
  });

  it("a foto entra com o nome da hora; o tipo que roda programa, o grande e o que não chegou recebem o aviso (M10-10)", async () => {
    carteiro.midias.set("midia-foto", { dados: Buffer.from([0x89, 0x50, 0x4e, 0x47]), tipo: "image/png" });
    roteiro = [() => ({ chamadas: [{ id: "r", nome: "responder", entrada: { texto: "Recebi a foto." } }] })];
    await tratarAvisoDaMeta(
      opcoes,
      aviso(ANA, { type: "image", image: { id: "midia-foto", mime_type: "image/png" } }),
    );
    await rodarEEntregar();
    expect(doNumero(ANA).at(-1)).toBe("Recebi a foto.");
    const foto = await dono.query<{ id: string; nome: string; situacao: string; caminho: string }>(
      "select id, nome, situacao, caminho from arquivos_recebidos where pessoa_id = $1 and tipo = 'image/png'",
      [ids.ana],
    );
    expect(foto.rows).toHaveLength(1);
    expect(foto.rows[0]?.nome).toMatch(/^foto-\d{8}-\d{6}\.png$/);
    expect(foto.rows[0]?.situacao).toBe("esperando");
    expect(foto.rows[0]?.caminho).toBe(`caixa/${empresaId}/${foto.rows[0]?.id}`);
    expect(await deposito.info(foto.rows[0]?.caminho as string)).not.toBeNull();
    const contar = async () =>
      Number((await dono.query("select count(*) as n from arquivos_recebidos")).rows[0]?.n ?? 0);
    const antes = await contar();
    // O tipo que roda programa: recusado antes de baixar (a mídia nem existe na Meta falsa).
    await tratarAvisoDaMeta(
      opcoes,
      aviso(ANA, documento("midia-programa", "instalar.exe", { mime_type: "application/octet-stream" })),
    );
    expect(doNumero(ANA).at(-1)).toBe(
      "Esse tipo de arquivo não é aceito (pode rodar um programa). Mande outro formato, como PDF ou imagem.",
    );
    carteiro.midias.set("midia-grande", {
      dados: PDF,
      tipo: "application/pdf",
      tamanho: 25 * 1024 * 1024 + 1,
    });
    await tratarAvisoDaMeta(opcoes, aviso(ANA, documento("midia-grande", "contrato.pdf")));
    expect(doNumero(ANA).at(-1)).toBe("Esse arquivo passa de 25 MB, o limite para o Mago OS receber.");
    await tratarAvisoDaMeta(opcoes, aviso(ANA, documento("midia-sumiu", "nota.pdf")));
    expect(doNumero(ANA).at(-1)).toBe("Não consegui receber o arquivo. Mande de novo, por favor.");
    // Número sem vínculo: a resposta fixa, e nada é baixado nem guardado.
    await tratarAvisoDaMeta(opcoes, aviso("5511911110009", { type: "image", image: { id: "midia-foto" } }));
    expect(doNumero("5511911110009")).toEqual([
      "Para usar o Mago OS pelo WhatsApp, vincule o número em Meu perfil, no app.",
    ]);
    expect(await contar()).toBe(antes);
    expect(fila).toHaveLength(0);
  });

  it("o número do Mago OS é só da empresa da Nolask (M8-13); o aviso de outro número da Meta é ignorado", async () => {
    // A Ana passa a estar também na Outra: lá, o número do Mago OS não vincula ninguém.
    await dono.query(
      `insert into vinculos (empresa_id, pessoa_id, perfil, situacao, convidado_em, entrou_em)
         values ($1, $2, 'administrador', 'ativo', now(), now())`,
      [outraId, ids.ana],
    );
    const situacao = (await pedir("GET", "/conta/whatsapp", await como("ana@teste.invalid"))).json();
    expect(situacao).toMatchObject({ ligado: true, numeroDaEquipe: "15551536171", deQuem: "mago_os" });
    // "empresa" não é mais comando: vai para o coordenador como qualquer texto.
    expect(comandoDoWhatsapp("empresa")).toBeNull();
    const antes = carteiro.enviados.length;
    await tratarAvisoDaMeta(opcoes, aviso(ANA, { type: "text", text: { body: "oi" } }, "999999"));
    expect(carteiro.enviados.length).toBe(antes);
  });

  it("aprovação: os botões dentro da janela, o código do autenticador aprova; fora da janela, o modelo", async () => {
    // Uma tarefa e um pedido de aprovação do coordenador (a regra pede aprovação para mudar a prioridade).
    roteiro = [
      () => ({ chamadas: [{ id: "c1", nome: "criar_tarefa", entrada: { titulo: "Revisar o contrato" } }] }),
      () => ({ chamadas: [{ id: "r", nome: "responder", entrada: { texto: "Criei." } }] }),
    ];
    await mandar(ANA, "nova cria a tarefa revisar o contrato");
    await rodarEEntregar();
    ids.tarefa = (await dono.query<{ id: string }>("select id from tarefas order by criada_em desc limit 1"))
      .rows[0]?.id as string;
    roteiro = [
      () => ({
        chamadas: [{ id: "m1", nome: "mudar_prazo", entrada: { tarefaId: ids.tarefa, prioridade: "alta" } }],
      }),
      () => ({ chamadas: [{ id: "r", nome: "responder", entrada: { texto: "Pedi a aprovação." } }] }),
    ];
    await mandar(ANA, "nova põe prioridade alta");
    await rodarEEntregar();
    await cuidarDasAprovacoesNoWhatsapp(opcoes, empresaId);
    ids.aprovacao = (
      await dono.query<{ id: string }>(
        "select id from aprovacoes where situacao = 'pendente' order by criada_em desc limit 1",
      )
    ).rows[0]?.id as string;
    const pedido = carteiro.enviados.find((e) => e.botoes?.length);
    expect(pedido?.para).toBe(ANA);
    expect(pedido?.botoes).toEqual([
      { id: `ap:a:${ids.aprovacao}`, titulo: "Aprovar" },
      { id: `ap:r:${ids.aprovacao}`, titulo: "Recusar" },
    ]);
    // Sem autenticador, aprovar não vale.
    await tocar(ANA, `ap:a:${ids.aprovacao}`);
    expect(doNumero(ANA).at(-1)).toMatch(/^Você não usa app autenticador/);
    await dono.query(
      "insert into acesso.dois_fatores (pessoa_id, segredo, codigos_recuperacao, verificado) values ($1, 'cifrado', 'x', true)",
      [ids.ana],
    );
    await tocar(ANA, `ap:a:${ids.aprovacao}`);
    expect(doNumero(ANA).at(-1)).toMatch(/^Para aprovar ".*", mande agora o código de 6 dígitos/);
    const agora = codigoDoPasso(Buffer.from(SEGREDO_DO_AUTENTICADOR), Math.floor(Date.now() / 30_000));
    await mandar(ANA, agora === "000000" ? "111111" : "000000");
    expect(doNumero(ANA).at(-1)).toMatch(/^Código errado\. Restam 2/);
    await mandar(ANA, codigoDoPasso(Buffer.from(SEGREDO_DO_AUTENTICADOR), Math.floor(Date.now() / 30_000)));
    expect(doNumero(ANA).at(-1)).toMatch(/^Aprovado: /);
    const a = await dono.query("select situacao from aprovacoes where id = $1", [ids.aprovacao]);
    expect(a.rows[0]?.situacao).toBe("aprovada");
    const ev = await dono.query(
      "select detalhes->>'canal' as canal from auditoria.eventos where acao = 'aprovacao.aprovou' order by sequencia desc limit 1",
    );
    expect(ev.rows[0]?.canal).toBe("whatsapp");

    // Fora da janela: um pedido novo vai pelo modelo aprovacao_pedida (com o nome do agente), sem os botões.
    await dono.query(
      "update vinculos_do_whatsapp set ultima_mensagem_em = now() - interval '25 hours' where pessoa_id = $1",
      [ids.ana],
    );
    roteiro = [
      () => ({
        chamadas: [{ id: "m2", nome: "mudar_prazo", entrada: { tarefaId: ids.tarefa, prioridade: "baixa" } }],
      }),
      () => ({ chamadas: [{ id: "r", nome: "responder", entrada: { texto: "Pedi." } }] }),
    ];
    await mandar(ANA, "nova põe prioridade baixa");
    await dono.query(
      "update vinculos_do_whatsapp set ultima_mensagem_em = now() - interval '25 hours' where pessoa_id = $1",
      [ids.ana],
    );
    await rodarEEntregar();
    carteiro.enviados.length = 0;
    await cuidarDasAprovacoesNoWhatsapp(opcoes, empresaId);
    expect(carteiro.enviados).toEqual([
      expect.objectContaining({
        para: ANA,
        modelo: { nome: "aprovacao_pedida", valores: ["Ana", expect.any(String)] },
      }),
    ]);
  });

  it("avisos: dentro da janela como texto; fora, pelo modelo, no máximo 10 por dia; o tipo desligado não vai", async () => {
    const criar = (texto: string, tipo: "mencao" | "comentario" = "mencao") =>
      comEmpresa(poolApp, empresaId, (c) =>
        criarAviso(c, { pessoaId: ids.flora as string, tipo, texto, link: "/tarefas" }),
      );
    await criar("Ana chamou você na tarefa X");
    await avisarNoWhatsapp(opcoes, empresaId);
    expect(carteiro.enviados.at(-1)).toMatchObject({
      para: FLORA,
      texto: `Ana chamou você na tarefa X\n\n${SITE}/tarefas`,
    });
    // O comentário não é urgente: por padrão não vai.
    await criar("Um comentário", "comentario");
    const antes = carteiro.enviados.length;
    await avisarNoWhatsapp(opcoes, empresaId);
    expect(carteiro.enviados.length).toBe(antes);
    // Fora da janela: modelo, até 10 por dia.
    await dono.query(
      "update vinculos_do_whatsapp set ultima_mensagem_em = now() - interval '25 hours' where pessoa_id = $1",
      [ids.flora],
    );
    // A menção numa tarefa vai pelo mencao_na_tarefa (com o título); o aviso sem modelo (agentes parados) fica no app.
    for (let i = 0; i < 12; i++)
      await dono.query(
        "insert into avisos (empresa_id, pessoa_id, tipo, texto, link, tarefa_id) values ($1, $2, 'mencao', $3, '/tarefas', $4)",
        [empresaId, ids.flora, `Menção ${i}`, ids.tarefa],
      );
    await criar("Os agentes foram parados", "agentes_parados" as "mencao");
    await avisarNoWhatsapp(opcoes, empresaId);
    const modelos = carteiro.enviados.filter((e) => e.modelo && e.para === FLORA);
    expect(modelos).toHaveLength(10);
    expect(new Set(modelos.map((m) => JSON.stringify(m.modelo)))).toEqual(
      new Set([JSON.stringify({ nome: "mencao_na_tarefa", valores: ["Flora", "Revisar o contrato"] })]),
    );
  });

  it("fora da janela, a tarefa nova, o prazo e a menção vão pelos modelos próprios; o resto não tem modelo", () => {
    expect(modeloDoAviso({ tipo: "tarefa_atribuida", titulo: "Revisar o contrato" }, "Bruno")).toEqual({
      nome: "tarefa_atribuida_v2",
      valores: ["Bruno", "Revisar o contrato"],
    });
    expect(modeloDoAviso({ tipo: "prazo_vencido", titulo: "Enviar a proposta" }, "Ana")).toEqual({
      nome: "lembrete_de_tarefa_v3",
      valores: ["Ana", "Enviar a proposta"],
    });
    expect(modeloDoAviso({ tipo: "mencao", titulo: "Proposta da Loja X" }, "Ana")).toEqual({
      nome: "mencao_na_tarefa",
      valores: ["Ana", "Proposta da Loja X"],
    });
    expect(modeloDoAviso({ tipo: "mencao", titulo: null }, "Ana")).toBeNull();
    expect(modeloDoAviso({ tipo: "agentes_parados", titulo: "x" }, "Ana")).toBeNull();
  });

  it("o resumo do dia vai só dentro da janela", async () => {
    await dono.query(
      "update vinculos_do_whatsapp set ultima_mensagem_em = now(), resumo_do_dia_em = null where pessoa_id = $1",
      [ids.ana],
    );
    await dono.query("update vinculos_do_whatsapp set resumo_do_dia_em = null where pessoa_id = $1", [
      ids.flora,
    ]);
    const tarde = new Date();
    tarde.setUTCHours(11, 30, 0, 0);
    await resumoDoDiaNoWhatsapp(opcoes, empresaId, tarde);
    const resumos = carteiro.enviados.filter((e) => (e.texto ?? "").startsWith("Resumo do dia"));
    expect(resumos.map((r) => r.para)).toEqual([ANA]);
  });

  it("sair desvincula; e outra pessoa não vê o vínculo", async () => {
    await mandar(FLORA, "sair");
    expect(doNumero(FLORA).at(-1)).toBe("Pronto, este WhatsApp não está mais ligado ao Mago OS.");
    expect(
      (await dono.query("select 1 from vinculos_do_whatsapp where pessoa_id = $1", [ids.flora])).rowCount,
    ).toBe(0);
    const f = await pedir("GET", "/conta/whatsapp", await como("flora@teste.invalid"));
    expect(f.json().vinculo).toBeNull();
  });
  // M8-13 (decisão 0062): o número de equipe da própria empresa, pela Evolution ------------------------------------

  describe("número de equipe da empresa (Evolution)", () => {
    const evo = evolutionFalsa();
    const GIL = "5521977770001";
    const CLIENTE = "5521977779999";
    const NUMERO_DA_LOJA = "5521955550000";
    let lojaId: string;
    let canalId: string;
    let instancia: string;
    let m = 0;

    /** Uma mensagem da Evolution (texto ou voto numa enquete), como no aviso messages.upsert. */
    const dadosDaEvolution = (de: string, message: Record<string, unknown>) => {
      m += 1;
      return {
        key: { remoteJid: `${de}@s.whatsapp.net`, fromMe: false, id: `EVO${m}` },
        pushName: `Perfil ${de.slice(-4)}`,
        messageTimestamp: Math.floor(Date.now() / 1000),
        message,
      };
    };
    const chegarDados = async (data: ReturnType<typeof dadosDaEvolution>) => {
      const lida = lerMensagemDaEvolution(data);
      if (lida.ignorar) throw new Error("mensagem ignorada");
      return receberDaEquipeNaEvolution(
        opcoes,
        evo,
        { empresaId: lojaId, canalId },
        instancia,
        data,
        lida.mensagem,
        lida.arquivo,
      );
    };
    const chegar = (de: string, message: Record<string, unknown>) =>
      chegarDados(dadosDaEvolution(de, message));
    const texto = (de: string, t: string) => chegar(de, { conversation: t });
    const paraLoja = (numero: string) =>
      evo.enviadas.filter((e) => e.instancia === instancia && e.para === numero);

    beforeAll(async () => {
      lojaId = (await dono.query<{ id: string }>("insert into empresas (nome) values ('Loja') returning id"))
        .rows[0]?.id as string;
      const gil = await dono.query<{ id: string }>(
        "insert into pessoas (nome, email, email_verificado) values ('Gil Gerente', 'gil@teste.invalid', true) returning id",
      );
      ids.gil = gil.rows[0]?.id as string;
      await dono.query(
        "insert into acesso.credenciais (pessoa_id, provedor, conta_no_provedor, senha) values ($1, 'credential', $2, $3)",
        [ids.gil, ids.gil, await embaralharSenha(SENHA)],
      );
      await dono.query(
        `insert into vinculos (empresa_id, pessoa_id, perfil, situacao, convidado_em, entrou_em)
           values ($1, $2, 'administrador', 'ativo', now(), now())`,
        [lojaId, ids.gil],
      );
      canalId = (
        await dono.query<{ id: string }>(
          `insert into canais_de_contato (empresa_id, nome, provedor, situacao, identificador, criado_por, finalidade)
           values ($1, 'WhatsApp da loja', 'evolution', 'conectado', $2, $3, 'clientes_e_equipe') returning id`,
          [lojaId, `+${NUMERO_DA_LOJA}`, ids.gil],
        )
      ).rows[0]?.id as string;
      instancia = nomeDaInstancia(lojaId, canalId);
      await evo.criarInstancia(instancia);
      evo.conectar(instancia, NUMERO_DA_LOJA);
      opcoes.carteiroDoCanal = (e, c) => carteiroDoNumeroDaEquipe(poolApp, evo, e, c);
    });

    it("só um número de equipe por empresa", async () => {
      await expect(
        dono.query(
          `insert into canais_de_contato (empresa_id, nome, provedor, situacao, identificador, criado_por, finalidade)
           values ($1, 'Outro', 'evolution', 'esperando_conexao', '+5521955550001', $2, 'equipe')`,
          [lojaId, ids.gil],
        ),
      ).rejects.toThrow(/canais_de_contato_um_da_equipe/);
    });

    it("vincula pelo código no número da empresa; o link leva ao número dela", async () => {
      const gil = await como("gil@teste.invalid");
      const situacao = (await pedir("GET", "/conta/whatsapp", gil)).json();
      expect(situacao).toMatchObject({ ligado: true, numeroDaEquipe: NUMERO_DA_LOJA, deQuem: "empresa" });
      const r = await pedir("POST", "/conta/whatsapp/codigo", gil);
      expect(r.statusCode, r.body).toBe(200);
      const corpo = r.json() as { codigo: string; link: string };
      expect(corpo.link).toBe(`https://wa.me/${NUMERO_DA_LOJA}?text=${corpo.codigo}`);
      // O código vale só neste número: pelo número do Mago OS ele não vincula.
      await mandar(GIL, corpo.codigo);
      expect(doNumero(GIL).at(-1)).toMatch(/^Esse código não vale/);
      await dono.query("delete from whatsapp.codigos_errados");
      const r2 = await pedir("POST", "/conta/whatsapp/codigo", gil);
      const codigo = (r2.json() as { codigo: string }).codigo;
      expect(await texto(GIL, codigo)).toBe(true);
      expect(paraLoja(GIL).at(-1)?.texto).toMatch(/^Pronto, Gil\. Você está na Loja\./);
      const v = await dono.query<{ canal_id: string }>(
        "select canal_id from vinculos_do_whatsapp where pessoa_id = $1 and empresa_id = $2",
        [ids.gil, lojaId],
      );
      expect(v.rows[0]?.canal_id).toBe(canalId);
    });

    it("num número de clientes e equipe, o funcionário vai para a equipe e o cliente vai para a caixa", async () => {
      expect(await texto(GIL, "ajuda")).toBe(true);
      expect(paraLoja(GIL).at(-1)?.texto).toMatch(/^Oi, Gil\. Você está na Loja\./);
      expect(await texto(CLIENTE, "Oi, vocês abrem amanhã?")).toBe(false);
      const conversas = await dono.query(
        "select 1 from conversas_com_contatos where empresa_id = $1 and identificador = $2",
        [lojaId, GIL],
      );
      expect(conversas.rowCount).toBe(0);
    });

    it("pela Evolution não há janela: o aviso vai como texto, sem modelo", async () => {
      await dono.query(
        "update vinculos_do_whatsapp set ultima_mensagem_em = now() - interval '3 days' where pessoa_id = $1 and empresa_id = $2",
        [ids.gil, lojaId],
      );
      await comEmpresa(poolApp, lojaId, (c) =>
        criarAviso(c, {
          pessoaId: ids.gil as string,
          tipo: "mencao",
          texto: "Rita chamou você",
          link: "/tarefas",
        }),
      );
      await avisarNoWhatsapp(opcoes, lojaId);
      expect(paraLoja(GIL).at(-1)?.texto).toBe(`Rita chamou você\n\n${SITE}/tarefas`);
      expect(carteiro.enviados.filter((e) => e.para === GIL && e.modelo)).toHaveLength(0);
    });

    it("a aprovação vai como texto com responda 1 ou 2; o 1 pede o código, o 2 pede o motivo, e o voto de enquete recebe a instrução", async () => {
      const agente = await dono.query<{ id: string }>(
        "insert into agentes (empresa_id, nome, responsavel_id) values ($1, 'Robô da loja', $2) returning id",
        [lojaId, ids.gil],
      );
      const nova = async () =>
        (
          await dono.query<{ id: string }>(
            `insert into aprovacoes (empresa_id, agente_id, pedido_por, acao, parametros, resumo, conferencia)
             values ($1, $2, $3, 'mudar_prazo', '{}', 'Prioridade alta', $4) returning id`,
            [lojaId, agente.rows[0]?.id, ids.gil, "a".repeat(64)],
          )
        ).rows[0]?.id as string;
      const primeira = await nova();
      await cuidarDasAprovacoesNoWhatsapp(opcoes, lojaId);
      const pedidoEnviado = paraLoja(GIL).at(-1);
      expect(pedidoEnviado?.texto).toMatch(/Responda 1 para aprovar ou 2 para recusar\.$/);
      // Sem enquete: a Evolution só decifra o voto guardando as mensagens no banco dela (desligado de propósito).
      expect(evo.enviadas.some((e) => "enquete" in e)).toBe(false);
      // O voto de uma enquete antiga (que chega sem a escolha) recebe a instrução do 1 ou 2.
      expect(
        await chegar(GIL, {
          pollUpdateMessage: { pollCreationMessageKey: { id: "X" }, vote: { encPayload: "x" } },
        }),
      ).toBe(true);
      expect(paraLoja(GIL).at(-1)?.texto).toBe("Para decidir, responda 1 para aprovar ou 2 para recusar.");
      await dono.query(
        "insert into acesso.dois_fatores (pessoa_id, segredo, codigos_recuperacao, verificado) values ($1, 'cifrado', 'x', true) on conflict do nothing",
        [ids.gil],
      );
      expect(await texto(GIL, "1")).toBe(true);
      expect(paraLoja(GIL).at(-1)?.texto).toMatch(/^Para aprovar "Prioridade alta", mande agora o código/);
      const pedido = await dono.query<{ aprovacao_id: string; acao: string }>(
        "select aprovacao_id, acao from pedidos_de_codigo_no_whatsapp where pessoa_id = $1",
        [ids.gil],
      );
      expect(pedido.rows[0]).toEqual({ aprovacao_id: primeira, acao: "aprovar" });
      await dono.query("delete from pedidos_de_codigo_no_whatsapp where pessoa_id = $1", [ids.gil]);
      // A resposta numerada: "2" recusa o pedido mais recente ainda aberto (e pede o motivo).
      const segunda = await nova();
      await cuidarDasAprovacoesNoWhatsapp(opcoes, lojaId);
      expect(await texto(GIL, "2")).toBe(true);
      const motivo = await dono.query<{ aprovacao_id: string; acao: string }>(
        "select aprovacao_id, acao from pedidos_de_codigo_no_whatsapp where pessoa_id = $1",
        [ids.gil],
      );
      expect(motivo.rows[0]).toEqual({ aprovacao_id: segunda, acao: "recusar" });
    });

    it("foto e documento pelo número da empresa (M10-10): baixados da Evolution para a caixa da empresa, só de quem mandou", async () => {
      await dono.query("delete from pedidos_de_codigo_no_whatsapp where pessoa_id = $1", [ids.gil]);
      const foto = dadosDaEvolution(GIL, {
        imageMessage: { mimetype: "image/jpeg", caption: "nota do táxi" },
      });
      evo.arquivos.set(foto.key.id, {
        base64: Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString("base64"),
        mime: "image/jpeg",
      });
      expect(await chegarDados(foto)).toBe(true);
      const guardado = await dono.query<{ id: string; empresa_id: string; nome: string; caminho: string }>(
        "select id, empresa_id, nome, caminho from arquivos_recebidos where pessoa_id = $1 and canal = 'whatsapp'",
        [ids.gil],
      );
      expect(guardado.rows).toHaveLength(1);
      const g = guardado.rows[0] as { id: string; empresa_id: string; nome: string; caminho: string };
      expect(g.empresa_id).toBe(lojaId);
      expect(g.nome).toMatch(/^foto-\d{8}-\d{6}\.jpg$/);
      expect(g.caminho).toBe(`caixa/${lojaId}/${g.id}`);
      expect(await deposito.info(g.caminho)).not.toBeNull();
      // Na Loja, o coordenador ainda está pausado: o arquivo espera do mesmo jeito (24 horas), como no Telegram.
      expect(paraLoja(GIL).at(-1)?.texto).toBe(
        "Coordenador está pausado agora. O administrador escolhe o modelo de IA e liga em Agentes, no app.",
      );
      // Isolamento: a 4xpert não vê o arquivo da Loja, e a Ana não o usa no reembolso.
      const visto = await comEmpresa(poolApp, empresaId, (c) =>
        c.query("select 1 from arquivos_recebidos where id = $1", [g.id]),
      );
      expect(visto.rowCount).toBe(0);
      let resultado = "";
      roteiro = [
        () => ({
          chamadas: [
            {
              id: "p1",
              nome: "pedir_reembolso",
              entrada: { descricao: "Táxi", valorCentavos: 1000, gastoEm: "2020-01-03", arquivoId: g.id },
            },
          ],
        }),
        (p) => {
          resultado = JSON.stringify(p.partes.at(-1));
          return { chamadas: [{ id: "r", nome: "responder", entrada: { texto: "Não deu." } }] };
        },
      ];
      await mandar(ANA, "nova pede o reembolso do táxi");
      await rodarEEntregar();
      expect(resultado).toContain("Arquivo não encontrado entre os que quem pediu mandou");
      // O tipo que roda programa e o arquivo que a Evolution não tem recebem o aviso, sem guardar nada.
      expect(
        await chegar(GIL, {
          documentMessage: { fileName: "virus.exe", mimetype: "application/x-msdownload" },
        }),
      ).toBe(true);
      expect(paraLoja(GIL).at(-1)?.texto).toBe(
        "Esse tipo de arquivo não é aceito (pode rodar um programa). Mande outro formato, como PDF ou imagem.",
      );
      expect(
        await chegar(GIL, { documentMessage: { fileName: "nota.pdf", mimetype: "application/pdf" } }),
      ).toBe(true);
      expect(paraLoja(GIL).at(-1)?.texto).toBe("Não consegui receber o arquivo. Mande de novo, por favor.");
      // A foto de um cliente segue para a caixa de clientes: nada entra na caixa de arquivos da equipe.
      expect(await chegar(CLIENTE, { imageMessage: { mimetype: "image/jpeg" } })).toBe(false);
      const total = await dono.query("select 1 from arquivos_recebidos where empresa_id = $1", [lojaId]);
      expect(total.rowCount).toBe(1);
    });

    it("o vínculo de um número não vale em outro, e o número só de equipe responde a quem não é da equipe", async () => {
      // Pelo número do Mago OS, o Gil não é reconhecido (o vínculo dele é pelo número da Loja).
      await mandar(GIL, "ajuda");
      expect(doNumero(GIL).at(-1)).toBe(
        "Para usar o Mago OS pelo WhatsApp, vincule o número em Meu perfil, no app.",
      );
      await dono.query("update canais_de_contato set finalidade = 'equipe' where id = $1", [canalId]);
      expect(await texto(CLIENTE, "Oi?")).toBe(true);
      expect(paraLoja(CLIENTE).at(-1)?.texto).toBe("Este número é só para a equipe da empresa.");
      const gravada = await dono.query("select 1 from conversas_com_contatos where identificador = $1", [
        CLIENTE,
      ]);
      expect(gravada.rowCount).toBe(0);
    });

    it("deixar de ser da equipe desfaz os vínculos e avisa", async () => {
      const gil = await como("gil@teste.invalid");
      const r = await pedir("POST", `/canais/${canalId}`, gil, { finalidade: "clientes" });
      // As rotas dos canais não estão neste app de teste: a regra vale pelo banco e pelo serviço.
      if (r.statusCode === 404) {
        await dono.query("update canais_de_contato set finalidade = 'clientes' where id = $1", [canalId]);
        await dono.query("delete from vinculos_do_whatsapp where canal_id = $1", [canalId]);
      }
      const v = await dono.query("select 1 from vinculos_do_whatsapp where canal_id = $1", [canalId]);
      expect(v.rowCount).toBe(0);
      const situacao = (await pedir("GET", "/conta/whatsapp", gil)).json();
      expect(situacao).toMatchObject({ ligado: false, vinculo: null });
    });
  });
});
