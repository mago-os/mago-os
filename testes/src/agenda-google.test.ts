/**
 * Google Agenda nos dois sentidos (M13-02, decisão 0153), com o Google falso: duas contas, a série com exceção, a
 * repetição que o Mago OS não guarda, a mudança dos dois lados, o fuso, a conexão caindo no meio, a agenda "só
 * ocupado" e o isolamento entre pessoas e empresas.
 */
import { randomBytes } from "node:crypto";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { registrarRotasDaAgenda } from "@mago-os/nucleo/agenda";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { criarCofre } from "@mago-os/nucleo/contas-de-ia";
import {
  agendasQueDependem,
  controleDoProvedorFalso,
  criarProvedores,
  cuidarDasAgendas,
  cuidarDosCanais,
  GoogleFalso,
  googleAgendaFalso,
  ligarAgendaDaConta,
  type OpcoesDasIntegracoes,
  registrarAvisoDoGoogle,
  registrarRotasDasAgendas,
  registrarRotasDasIntegracoes,
} from "@mago-os/nucleo/integracoes";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const OUTRA = "00000000-0000-7000-8000-0000000000e7";
const SP = "America/Sao_Paulo";
const FLORA = "flora@gmail.invalid";
const GIL = "gil@gmail.invalid";

/** Um dia daqui a `n` dias, AAAA-MM-DD. */
const dia = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const compacto = (d: string) => d.replaceAll("-", "");

describe.skipIf(!bancoDisponivel)("Google Agenda nos dois sentidos", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let empresaId: string;
  let ip = 0;
  const controle = controleDoProvedorFalso();
  const google = new GoogleFalso(controle);
  let opcoes: OpcoesDasIntegracoes;
  const ids: Record<string, string> = {};

  async function criarPessoa(nome: string, email: string, perfil: string, empresa = empresaId) {
    const p = await dono.query<{ id: string }>(
      "insert into pessoas (nome, email, email_verificado, fuso_horario) values ($1, $2, true, $3) returning id",
      [nome, email, SP],
    );
    const id = p.rows[0]?.id as string;
    await dono.query(
      "insert into acesso.credenciais (pessoa_id, provedor, conta_no_provedor, senha) values ($1, 'credential', $2, $3)",
      [id, id, await embaralharSenha(SENHA)],
    );
    await dono.query(
      `insert into vinculos (empresa_id, pessoa_id, perfil, area, situacao, convidado_em, entrou_em)
         values ($1, $2, $3, null, 'ativo', now(), now())`,
      [empresa, id, perfil],
    );
    return id;
  }

  const cookies: Record<string, string> = {};
  async function como(email: string): Promise<string> {
    if (cookies[email]) return cookies[email];
    ip += 1;
    const r = await app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.14.${ip}` },
      payload: JSON.stringify({ email, password: SENHA }),
    });
    expect(r.statusCode).toBe(200);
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

  async function conectar(cookie: string, conta: string, codigo: string): Promise<string> {
    const r = await pedir("POST", "/integracoes/conexoes", cookie, {
      provedor: "google_agenda",
      tipo: "pessoa",
      forma: "login",
    });
    expect(r.statusCode).toBe(200);
    const irPara = new URL(r.json().irPara as string);
    controle.codigos.set(codigo, {
      conta,
      permissoes: ["google_agenda.eventos", "google_agenda.agendas"],
      desafio: irPara.searchParams.get("code_challenge") as string,
    });
    const volta = await pedir(
      "GET",
      `/integracoes/retorno?code=${codigo}&state=${irPara.searchParams.get("state")}`,
      cookie,
    );
    expect(volta.statusCode).toBe(303);
    return new URL(volta.headers.location as string, SITE).searchParams.get("conexao") as string;
  }

  /** Uma volta da fila, com todas as agendas na hora de ler. */
  async function rodar(vezes = 1) {
    for (let i = 0; i < vezes; i++) {
      await dono.query("update agendas_ligadas set proxima_em = now()");
      await cuidarDasAgendas(opcoes);
    }
  }

  async function eventosDaPessoa(pessoaId: string | undefined) {
    const r = await dono.query<{
      id: string;
      titulo: string;
      inicio_hora: string | null;
      situacao: string;
      serie_id: string | null;
      ocorrencia_original: string | null;
      regra: unknown;
    }>(
      `select e.id, e.titulo, to_char(e.inicio_hora, 'HH24:MI') as inicio_hora, e.situacao, e.serie_id,
              e.ocorrencia_original::text, e.regra
         from eventos e join participantes_de_evento p on p.evento_id = e.id
        where p.pessoa_id = $1 order by e.criado_em`,
      [pessoaId],
    );
    return r.rows;
  }

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    const e = await dono.query<{ id: string }>(
      "insert into empresas (nome, fuso_horario) values ('Empresa Um', $1) returning id",
      [SP],
    );
    empresaId = e.rows[0]?.id as string;
    await dono.query("insert into empresas (id, nome) values ($1, 'Outra Empresa')", [OUTRA]);
    ids.ana = await criarPessoa("Ana Admin", "ana@teste.invalid", "administrador");
    ids.flora = await criarPessoa("Flora Func", "flora@teste.invalid", "funcionario");
    ids.gil = await criarPessoa("Gil Func", "gil@teste.invalid", "funcionario");
    ids.otto = await criarPessoa("Otto Outra", "otto@teste.invalid", "administrador", OUTRA);
    google.conta(FLORA, [{ id: "pessoal@group.invalid", summary: "Pessoal" }]);
    google.conta(GIL);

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
    app = Fastify({ logger: { level: "error" } });
    registrarRotasDoLogin(app, login, poolAcesso);
    const verificador = criarVerificador(login, poolAcesso, poolApp, catalogoDeModulos());
    opcoes = {
      poolApp,
      cofre: criarCofre({ atual: { versao: 1, chave: randomBytes(32) }, anteriores: [] }),
      provedores: criarProvedores([googleAgendaFalso(controle, google)]),
      log: app.log,
      dependentes: [agendasQueDependem],
    };
    registrarRotasDasIntegracoes(app, {
      ...opcoes,
      verificador,
      urlPublica: SITE,
      aoConectar: (empresa, conexao) => ligarAgendaDaConta(opcoes, empresa, conexao),
    });
    registrarRotasDasAgendas(app, { ...opcoes, verificador });
    registrarRotasDaAgenda(app, verificador, poolApp);
    registrarAvisoDoGoogle(app, opcoes);
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await poolAcesso?.end();
    await poolApp?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("ao conectar, a agenda da conta entra completa e vira a principal; a pessoa liga outra como só ocupado", async () => {
    const flora = await como("flora@teste.invalid");
    ids.conexaoFlora = await conectar(flora, FLORA, "cod-flora");
    const minhas = (await pedir("GET", "/integracoes/agendas", flora)).json().agendas;
    expect(minhas).toHaveLength(1);
    expect(minhas[0]).toMatchObject({ conta: FLORA, modo: "completa", principal: true });
    ids.principalFlora = minhas[0].id;
    const daConta = (await pedir("GET", `/integracoes/conexoes/${ids.conexaoFlora}/agendas`, flora)).json()
      .agendas;
    expect(daConta.map((a: { nome: string }) => a.nome)).toEqual([FLORA, "Pessoal"]);
    const r = await pedir("POST", `/integracoes/conexoes/${ids.conexaoFlora}/agendas`, flora, {
      idNoGoogle: "pessoal@group.invalid",
      modo: "so_ocupado",
    });
    expect(r.statusCode).toBe(201);
    ids.pessoalFlora = r.json().agenda.id;
    const gil = await como("gil@teste.invalid");
    ids.conexaoGil = await conectar(gil, GIL, "cod-gil");
  });

  it("o colega e a outra empresa não mexem nas agendas da pessoa", async () => {
    const gil = await como("gil@teste.invalid");
    const otto = await como("otto@teste.invalid");
    expect((await pedir("GET", `/integracoes/conexoes/${ids.conexaoFlora}/agendas`, gil)).statusCode).toBe(
      404,
    );
    expect(
      (await pedir("POST", `/integracoes/agendas/${ids.principalFlora}`, gil, { principal: true }))
        .statusCode,
    ).toBe(404);
    expect([403, 404]).toContain(
      (await pedir("DELETE", `/integracoes/agendas/${ids.principalFlora}`, otto)).statusCode,
    );
    const daOutra = await pedir("GET", "/integracoes/agendas", otto);
    expect(daOutra.statusCode === 200 ? daOutra.json().agendas : []).toEqual([]);
  });

  it("o evento criado no Google entra no Mago OS no fuso certo, e a mudança no Mago OS volta sem eco", async () => {
    const d = dia(3);
    google.criarNoGoogle(FLORA, FLORA, {
      id: "g-reuniao",
      summary: "Reunião com fornecedor",
      start: { dateTime: `${d}T12:00:00Z`, timeZone: SP },
      end: { dateTime: `${d}T13:00:00Z`, timeZone: SP },
    });
    await rodar();
    const [e] = await eventosDaPessoa(ids.flora);
    expect(e).toMatchObject({ titulo: "Reunião com fornecedor", inicio_hora: "09:00" });
    ids.reuniao = e?.id as string;
    const flora = await como("flora@teste.invalid");
    const visto = (await pedir("GET", `/agenda/eventos/${ids.reuniao}`, flora)).json();
    expect(visto.evento.google).toMatchObject({ agendaId: ids.principalFlora, mudaNoMago: true });
    google.chamadas.length = 0;
    const mudou = await pedir("POST", `/agenda/eventos/${ids.reuniao}`, flora, {
      titulo: "Reunião remarcada",
    });
    expect(mudou.statusCode).toBe(200);
    await rodar(2);
    expect(google.evento(FLORA, FLORA, "g-reuniao")?.summary).toBe("Reunião remarcada");
    expect((await dono.query("select 1 from eventos_a_enviar")).rowCount).toBe(0);
    // Uma só ida ao Google, e nada voltou como mudança nova.
    expect(google.chamadas.filter((c) => c.metodo !== "buscar")).toHaveLength(1);
    expect((await eventosDaPessoa(ids.flora)).filter((x) => x.titulo.startsWith("Reunião"))).toHaveLength(1);
  });

  it("o evento do Mago OS com convidado vai para a agenda principal de cada um, sem repetir na volta", async () => {
    const flora = await como("flora@teste.invalid");
    const d = dia(4);
    const r = await pedir("POST", "/agenda/eventos", flora, {
      titulo: "Planejamento",
      inicio: { dia: d, hora: "14:00" },
      fim: { dia: d, hora: "15:00" },
      fuso: SP,
      participantes: [ids.gil],
    });
    expect(r.statusCode).toBe(201);
    ids.planejamento = r.json().id ?? r.json().evento?.id;
    await rodar(2);
    const naFlora = google.eventos(FLORA, FLORA).find((x) => x.iCalUID === `${ids.planejamento}@osmago.com`);
    const noGil = google.eventos(GIL, GIL).find((x) => x.iCalUID === `${ids.planejamento}@osmago.com`);
    expect(naFlora?.start).toEqual({ dateTime: `${d}T14:00:00`, timeZone: SP });
    expect(noGil?.summary).toBe("Planejamento");
    const doGil = await eventosDaPessoa(ids.gil);
    expect(doGil.filter((x) => x.titulo === "Planejamento")).toHaveLength(1);
    // O Gil recusa no Mago OS: a cópia dele sai do Google dele.
    const gil = await como("gil@teste.invalid");
    await pedir("POST", `/agenda/eventos/${ids.planejamento}/resposta`, gil, { resposta: "nao_vou" });
    await rodar();
    expect(google.evento(GIL, GIL, noGil?.id as string)?.status).toBe("cancelled");
  });

  it("a série do Google vira série, com a vez mudada e a vez cancelada", async () => {
    const inicio = dia(7);
    google.criarNoGoogle(FLORA, FLORA, {
      id: "g-semanal",
      summary: "Semanal",
      start: { dateTime: `${inicio}T13:00:00Z`, timeZone: SP },
      end: { dateTime: `${inicio}T14:00:00Z`, timeZone: SP },
      recurrence: [
        `RRULE:FREQ=WEEKLY;BYDAY=${["SU", "MO", "TU", "WE", "TH", "FR", "SA"][new Date(`${inicio}T12:00:00Z`).getUTCDay()]}`,
      ],
    });
    const semana2 = dia(14);
    const semana3 = dia(21);
    google.mudarNoGoogle(FLORA, FLORA, `g-semanal_${compacto(semana2)}T130000Z`, {
      start: { dateTime: `${semana2}T15:00:00Z`, timeZone: SP },
      end: { dateTime: `${semana2}T16:00:00Z`, timeZone: SP },
    });
    google.apagarNoGoogle(FLORA, FLORA, `g-semanal_${compacto(semana3)}T130000Z`);
    await rodar();
    const todos = (await eventosDaPessoa(ids.flora)).filter((x) => x.titulo === "Semanal");
    const serie = todos.find((x) => x.regra);
    expect(serie).toBeDefined();
    const excecoes = todos.filter((x) => x.serie_id === serie?.id);
    expect(excecoes.map((x) => [x.ocorrencia_original, x.situacao, x.inicio_hora]).sort()).toEqual(
      [
        [semana2, "marcado", "12:00"],
        [semana3, "cancelado", "10:00"],
      ].sort(),
    );
  });

  it("a repetição que o Mago OS não guarda entra vez por vez e só muda no Google", async () => {
    const d1 = dia(9);
    const d2 = dia(37);
    const instancia = (d: string) => ({
      id: `g-mensal_${compacto(d)}T120000Z`,
      iCalUID: "g-mensal@google.com",
      etag: `"i-${d}"`,
      status: "confirmed" as const,
      updated: new Date().toISOString(),
      summary: "Comitê",
      recurringEventId: "g-mensal",
      start: { dateTime: `${d}T12:00:00Z`, timeZone: SP },
      end: { dateTime: `${d}T13:00:00Z`, timeZone: SP },
    });
    google.instancias.set("g-mensal", [instancia(d1), instancia(d2)]);
    google.criarNoGoogle(FLORA, FLORA, {
      id: "g-mensal",
      summary: "Comitê",
      start: { dateTime: `${d1}T12:00:00Z`, timeZone: SP },
      end: { dateTime: `${d1}T13:00:00Z`, timeZone: SP },
      recurrence: ["RRULE:FREQ=MONTHLY;BYDAY=2TU"],
    });
    await rodar();
    const comite = (await eventosDaPessoa(ids.flora)).filter((x) => x.titulo === "Comitê");
    expect(comite).toHaveLength(2);
    expect(comite.every((x) => x.regra === null)).toBe(true);
    const flora = await como("flora@teste.invalid");
    const mudar = await pedir("POST", `/agenda/eventos/${comite[0]?.id}`, flora, { titulo: "Outro" });
    expect(mudar.statusCode).toBe(400);
    expect(mudar.json().message).toContain("só muda no Google");
  });

  it("mudou dos dois lados: fica a última mudança, e a dona é avisada", async () => {
    const flora = await como("flora@teste.invalid");
    await pedir("POST", `/agenda/eventos/${ids.reuniao}`, flora, { titulo: "Pelo Mago" });
    // O Google muda depois (mais recente) e antes do envio: vence o Google.
    google.mudarNoGoogle(FLORA, FLORA, "g-reuniao", { summary: "Pelo Google" });
    await dono.query("delete from eventos_a_enviar");
    await dono.query("update agendas_ligadas set proxima_em = now()");
    await cuidarDasAgendas(opcoes);
    const r = await dono.query<{ titulo: string }>("select titulo from eventos where id = $1", [ids.reuniao]);
    expect(r.rows[0]?.titulo).toBe("Pelo Google");
    const aviso = await dono.query(
      "select 1 from avisos where pessoa_id = $1 and tipo = 'agenda_mudou_nos_dois_lados'",
      [ids.flora],
    );
    expect(aviso.rowCount).toBe(1);
  });

  it("a agenda só ocupado entra só como horário: o colega vê ocupado, sem nome nem título", async () => {
    const d = dia(5);
    google.criarNoGoogle(FLORA, "pessoal@group.invalid", {
      id: "g-medico",
      summary: "Consulta médica",
      start: { dateTime: `${d}T17:00:00Z`, timeZone: SP },
      end: { dateTime: `${d}T18:00:00Z`, timeZone: SP },
    });
    await rodar();
    const gil = await como("gil@teste.invalid");
    const flora = await como("flora@teste.invalid");
    const q = `/agenda?de=${d}&ate=${d}&pessoas=${ids.flora}`;
    const vistoPeloGil = (await pedir("GET", q, gil)).json();
    expect(JSON.stringify(vistoPeloGil)).not.toContain("Consulta");
    expect(JSON.stringify(vistoPeloGil)).not.toContain("Pessoal");
    const bloco = vistoPeloGil.ocorrencias.find((o: { soOcupado?: boolean }) => o.soOcupado);
    expect(bloco).toMatchObject({ ocupado: true, titulo: null, nomeDaAgenda: null });
    const vistoPelaFlora = (await pedir("GET", q, flora)).json();
    expect(vistoPelaFlora.ocorrencias.find((o: { soOcupado?: boolean }) => o.soOcupado).nomeDaAgenda).toBe(
      "Pessoal",
    );
    expect(JSON.stringify(vistoPelaFlora)).not.toContain("Consulta");
  });

  it("a conexão caída deixa o evento esperando, e ele vai quando ela volta", async () => {
    const flora = await como("flora@teste.invalid");
    const d = dia(6);
    controle.foraDoAr = true;
    const r = await pedir("POST", "/agenda/eventos", flora, {
      titulo: "Durante a queda",
      inicio: { dia: d, hora: "10:00" },
      fim: { dia: d, hora: "11:00" },
      fuso: SP,
      participantes: [],
    });
    const id = r.json().id ?? r.json().evento?.id;
    await rodar();
    const esperando = await dono.query("select 1 from eventos_a_enviar where evento_id = $1", [id]);
    expect(esperando.rowCount).toBe(1);
    controle.foraDoAr = false;
    await dono.query("update conexoes set estado = 'funcionando'");
    await rodar();
    expect(google.eventos(FLORA, FLORA).some((x) => x.iCalUID === `${id}@osmago.com`)).toBe(true);
    expect((await dono.query("select 1 from eventos_a_enviar where evento_id = $1", [id])).rowCount).toBe(0);
  });

  it("tirar a agenda tira os eventos que vieram dela (os do Mago OS ficam)", async () => {
    const flora = await como("flora@teste.invalid");
    expect((await pedir("DELETE", `/integracoes/agendas/${ids.pessoalFlora}`, flora)).statusCode).toBe(204);
    expect(
      (await dono.query("select 1 from horarios_ocupados where pessoa_id = $1", [ids.flora])).rowCount,
    ).toBe(0);
    await pedir("DELETE", `/integracoes/conexoes/${ids.conexaoFlora}`, flora);
    const restantes = await dono.query<{ titulo: string }>(
      "select titulo from eventos where criado_por = $1 and agenda_de_origem_id is not null",
      [ids.flora],
    );
    expect(restantes.rows).toEqual([]);
    const doMago = await dono.query("select 1 from eventos where id = $1", [ids.planejamento]);
    expect(doMago.rowCount).toBe(1);
  });
  it("M13-05: cada agenda completa ganha o canal de aviso; o aviso certo lê a agenda na hora, o errado não faz nada", async () => {
    // Sem https, os canais ficam desligados.
    expect(await cuidarDosCanais({ ...opcoes, urlPublica: "http://127.0.0.1:3000" })).toBe(0);
    const abertos = await cuidarDosCanais({ ...opcoes, urlPublica: SITE });
    const completas = await dono.query<{ id: string }>(
      "select id from agendas_ligadas where modo = 'completa'",
    );
    expect(abertos).toBe(completas.rowCount);
    expect(google.canais.size).toBe(abertos);
    // Na hora seguinte, nada a abrir (vencem em 7 dias).
    expect(await cuidarDosCanais({ ...opcoes, urlPublica: SITE })).toBe(0);

    const [canalId, canal] = [...google.canais.entries()][0] as [string, { agenda: string; segredo: string }];
    const agenda = await dono.query<{ id: string }>(
      "select agenda_id as id from canais_do_google where id = $1",
      [canalId],
    );
    const agendaId = agenda.rows[0]?.id as string;
    await dono.query("update agendas_ligadas set proxima_em = now() + interval '1 hour' where id = $1", [
      agendaId,
    ]);
    const avisar = (token: string, estado = "exists") =>
      app.inject({
        method: "POST",
        url: "/publico/google/agenda",
        headers: {
          "x-goog-channel-id": canalId,
          "x-goog-channel-token": token,
          "x-goog-resource-state": estado,
        },
      });
    const proxima = async () =>
      (
        await dono.query<{ cedo: boolean }>(
          "select proxima_em <= now() as cedo from agendas_ligadas where id = $1",
          [agendaId],
        )
      ).rows[0]?.cedo;
    expect((await avisar("segredo-errado")).statusCode).toBe(204);
    expect(await proxima()).toBe(false);
    expect((await avisar(canal.segredo, "sync")).statusCode).toBe(204);
    expect(await proxima()).toBe(false);
    expect((await avisar(canal.segredo)).statusCode).toBe(204);
    expect(await proxima()).toBe(true);
  });

  it("M13-05: o Google recusar o canal não derruba a conexão, e o canal vencido é renovado", async () => {
    await dono.query("update canais_do_google set vence_em = now() + interval '1 hour'");
    google.recusarCanais = true;
    expect(await cuidarDosCanais({ ...opcoes, urlPublica: SITE })).toBe(0);
    const caidas = await dono.query(
      "select 1 from conexoes where estado in ('autorizacao_vencida', 'provedor_fora') or ultimo_erro is not null",
    );
    expect(caidas.rowCount).toBe(0);
    google.recusarCanais = false;
    const antes = google.canais.size;
    const renovados = await cuidarDosCanais({ ...opcoes, urlPublica: SITE });
    expect(renovados).toBeGreaterThan(0);
    // O canal antigo parou: o Google fica só com os novos.
    expect(google.canais.size).toBe(antes);
    const linhas = await dono.query("select 1 from canais_do_google");
    expect(linhas.rowCount).toBe(renovados);
  });
});
