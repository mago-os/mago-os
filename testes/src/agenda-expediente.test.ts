/**
 * Expediente, ausências, feriados e sugestão de horários (M13-03, decisão 0154), com o banco real: o padrão da empresa
 * vem do horário do atendimento; a pessoa muda o dela e o colega não; a ausência aparece como "Ausente" para o colega
 * e com o motivo para o gestor da área; os feriados nacionais entram sozinhos uma vez (o tirado não volta); a conferência
 * avisa fora do expediente, no feriado e na ausência, no fuso de cada um; a série que pula feriado não mostra o dia; a
 * sugestão cruza tudo isso com os compromissos, sem dizer o que cada um tem.
 */
import type { OcorrenciaNaAgenda } from "@mago-os/contratos";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { registrarRotasDaAgenda, registrarRotasDoExpediente } from "@mago-os/nucleo/agenda";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";

describe.skipIf(!bancoDisponivel)("expediente, feriados e sugestão de horários", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let empresaId: string;
  let ip = 0;
  const ids = {} as { ana: string; gil: string; rita: string; flora: string; sandro: string };
  const cookies: Record<string, string> = {};

  async function criarPessoa(
    nome: string,
    email: string,
    perfil: string,
    area: string | null,
    fuso = "America/Sao_Paulo",
  ) {
    const p = await dono.query<{ id: string }>(
      "insert into pessoas (nome, email, email_verificado, fuso_horario) values ($1, $2, true, $3) returning id",
      [nome, email, fuso],
    );
    const id = p.rows[0]?.id as string;
    await dono.query(
      "insert into acesso.credenciais (pessoa_id, provedor, conta_no_provedor, senha) values ($1, 'credential', $2, $3)",
      [id, id, await embaralharSenha(SENHA)],
    );
    await dono.query(
      `insert into vinculos (empresa_id, pessoa_id, perfil, area, situacao, convidado_em, entrou_em)
         values ($1, $2, $3, $4, 'ativo', now(), now())`,
      [empresaId, id, perfil, area],
    );
    return id;
  }

  async function como(email: string): Promise<string> {
    if (cookies[email]) return cookies[email];
    ip += 1;
    const r = await app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.43.${ip}` },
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

  async function pedir(metodo: "GET" | "POST" | "DELETE", url: string, email: string, corpo?: unknown) {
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

  const agendaDe = async (email: string, de: string, ate: string, pessoas: string[]) =>
    (
      (await pedir("GET", `/agenda?de=${de}&ate=${ate}&pessoas=${pessoas.join(",")}`, email)).json() as {
        ocorrencias: OcorrenciaNaAgenda[];
      }
    ).ocorrencias;

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    const e = await dono.query<{ id: string }>(
      "insert into empresas (nome, fuso_horario) values ('4xpert', 'America/Sao_Paulo') returning id",
    );
    empresaId = e.rows[0]?.id as string;
    ids.ana = await criarPessoa("Ana Admin", "ana@teste.invalid", "administrador", null);
    ids.gil = await criarPessoa("Gil Gestor", "gil@teste.invalid", "gestor_area", "comercial");
    ids.rita = await criarPessoa("Rita Vendas", "rita@teste.invalid", "funcionario", "comercial");
    ids.flora = await criarPessoa("Flora Func", "flora@teste.invalid", "funcionario", "operacoes");
    ids.sandro = await criarPessoa(
      "Sandro Lisboa",
      "sandro@teste.invalid",
      "funcionario",
      "comercial",
      "Europe/Lisbon",
    );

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
    registrarRotasDaAgenda(app, verificador, poolApp);
    registrarRotasDoExpediente(app, verificador, poolApp);
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("o padrão vem do atendimento; a pessoa muda o dela, o colega não, o gestor da área sim", async () => {
    const r = await pedir("GET", "/agenda/expediente", "rita@teste.invalid");
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ usaOPadrao: true, segueFeriados: true, podeMudar: true });
    expect(r.json().expediente["1"]).toEqual([["08:00", "18:00"]]);

    const com_almoco = {
      "1": [
        ["09:00", "12:00"],
        ["13:00", "18:00"],
      ],
      "2": [
        ["09:00", "12:00"],
        ["13:00", "18:00"],
      ],
    };
    const mudou = await pedir("POST", "/agenda/expediente", "rita@teste.invalid", { expediente: com_almoco });
    expect(mudou.statusCode).toBe(200);
    expect(mudou.json()).toMatchObject({ usaOPadrao: false, expediente: com_almoco });

    expect(
      (
        await pedir("POST", `/agenda/expediente?pessoa=${ids.rita}`, "flora@teste.invalid", {
          segueFeriados: false,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await pedir("POST", `/agenda/expediente?pessoa=${ids.flora}`, "gil@teste.invalid", {
          segueFeriados: false,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await pedir("POST", `/agenda/expediente?pessoa=${ids.sandro}`, "gil@teste.invalid", {
          segueFeriados: false,
        })
      ).statusCode,
    ).toBe(200);
    // O que vem errado não entra.
    expect(
      (
        await pedir("POST", "/agenda/expediente", "rita@teste.invalid", {
          expediente: { "1": [["18:00", "09:00"]] },
        })
      ).statusCode,
    ).toBe(400);
    const auditoria = await dono.query(
      "select 1 from auditoria.eventos where acao = 'expediente.mudou' and empresa_id = $1",
      [empresaId],
    );
    expect(auditoria.rowCount).toBe(2);
  });

  it("a ausência é Ausente para o colega e tem o motivo para a pessoa e o gestor da área", async () => {
    const r = await pedir("POST", "/agenda/ausencias", "rita@teste.invalid", {
      de: "2031-03-03",
      ate: "2031-03-07",
      motivo: "Férias na praia",
    });
    expect(r.statusCode).toBe(201);
    const ausencias = async (email: string) =>
      (await agendaDe(email, "2031-03-01", "2031-03-10", [ids.rita])).filter((o) => o.ausencia);
    expect((await ausencias("flora@teste.invalid")).map((o) => o.titulo)).toEqual(["Ausente"]);
    expect((await ausencias("gil@teste.invalid")).map((o) => o.titulo)).toEqual(["Ausente: Férias na praia"]);
    expect((await ausencias("rita@teste.invalid")).map((o) => o.titulo)).toEqual([
      "Ausente: Férias na praia",
    ]);
    // O colega não tira a ausência dos outros; o motivo não vai para a auditoria.
    expect(
      (await pedir("DELETE", `/agenda/ausencias/${r.json().id}`, "flora@teste.invalid")).statusCode,
    ).toBe(403);
    const auditoria = await dono.query<{ detalhes: unknown }>(
      "select detalhes from auditoria.eventos where acao = 'ausencia.marcou'",
    );
    expect(JSON.stringify(auditoria.rows)).not.toContain("praia");
  });

  it("os nacionais entram sozinhos uma vez: o tirado não volta", async () => {
    const r = await pedir("GET", "/empresa/agenda?ano=2031", "ana@teste.invalid");
    expect(r.statusCode).toBe(200);
    const feriados = r.json().feriados as { id: string; dia: string; nome: string }[];
    expect(feriados.some((f) => f.dia === "2031-12-25")).toBe(true);
    const natal = feriados.find((f) => f.dia === "2031-12-25") as { id: string };
    expect(
      (await pedir("DELETE", `/empresa/agenda/feriados/${natal.id}`, "ana@teste.invalid")).statusCode,
    ).toBe(204);
    const depois = (await pedir("GET", "/empresa/agenda?ano=2031", "ana@teste.invalid")).json().feriados as {
      dia: string;
    }[];
    expect(depois.some((f) => f.dia === "2031-12-25")).toBe(false);
    // Só quem edita a empresa mexe nos feriados.
    expect(
      (
        await pedir("POST", "/empresa/agenda/feriados", "rita@teste.invalid", {
          dia: "2031-01-25",
          nome: "SP",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await pedir("POST", "/empresa/agenda/feriados", "ana@teste.invalid", {
          dia: "2031-01-27",
          nome: "Dia da empresa",
        })
      ).statusCode,
    ).toBe(201);
  });

  it("a conferência avisa no fuso de cada um: fora do expediente, feriado e ausente", async () => {
    const conferir = async (dia: string, hora: string, fim: string, participantes: string[]) =>
      (
        await pedir("POST", "/agenda/conferir-horario", "ana@teste.invalid", {
          inicio: { dia, hora },
          fim: { dia, hora: fim },
          participantes,
        })
      ).json() as {
        temAviso: boolean;
        participantes: { pessoaId: string; inicio: { hora: string }; aviso: string | null }[];
      };
    // Segunda 2031-01-06, 15h em São Paulo: 18h em Lisboa (fora do expediente do Sandro, que segue o padrão até 18h).
    const a = await conferir("2031-01-06", "15:00", "16:00", [ids.rita, ids.sandro]);
    const sandro = a.participantes.find((p) => p.pessoaId === ids.sandro);
    expect(sandro).toMatchObject({ inicio: { hora: "18:00" }, aviso: "fora_do_expediente" });
    expect(a.participantes.find((p) => p.pessoaId === ids.rita)?.aviso).toBeNull();
    // Na hora do almoço da Rita.
    expect(
      (await conferir("2031-01-06", "12:00", "13:00", [ids.rita])).participantes.find(
        (p) => p.pessoaId === ids.rita,
      )?.aviso,
    ).toBe("fora_do_expediente");
    // No feriado da empresa (o Sandro não segue os feriados) e na ausência.
    const feriado = await conferir("2031-01-27", "10:00", "11:00", [ids.rita, ids.sandro]);
    expect(feriado.participantes.find((p) => p.pessoaId === ids.rita)?.aviso).toBe("feriado");
    expect(feriado.participantes.find((p) => p.pessoaId === ids.sandro)?.aviso).toBeNull();
    expect(
      (await conferir("2031-03-04", "10:00", "11:00", [ids.rita])).participantes.find(
        (p) => p.pessoaId === ids.rita,
      )?.aviso,
    ).toBe("ausente");
  });

  it("a série que pula feriado não mostra o dia (e a outra mostra)", async () => {
    const serie = async (pularFeriados: boolean) =>
      (
        await pedir("POST", "/agenda/eventos", "ana@teste.invalid", {
          titulo: pularFeriados ? "Reunião que pula" : "Reunião que não pula",
          inicio: { dia: "2031-01-20", hora: "10:00" },
          fim: { dia: "2031-01-20", hora: "11:00" },
          participantes: [],
          regra: { frequencia: "semanal", intervalo: 1, diasDaSemana: [1] },
          pularFeriados,
        })
      ).json() as { id: string; pularFeriados: boolean };
    const pula = await serie(true);
    expect(pula.pularFeriados).toBe(true);
    const naoPula = await serie(false);
    const dias = (await agendaDe("ana@teste.invalid", "2031-01-20", "2031-02-10", [ids.ana])).filter(
      (o) => !o.ausencia,
    );
    const de = (id: string) => dias.filter((o) => o.eventoId === id).map((o) => o.ocorrencia);
    expect(de(naoPula.id)).toContain("2031-01-27");
    expect(de(pula.id)).not.toContain("2031-01-27");
    expect(de(pula.id)).toEqual(["2031-01-20", "2031-02-03", "2031-02-10"]);
  });

  it("a sugestão cruza expediente, feriados, ausências e compromissos, sem dizer o que cada um tem", async () => {
    // A Flora tem um compromisso na segunda de manhã.
    const flora = (
      await pedir("POST", "/agenda/eventos", "flora@teste.invalid", {
        titulo: "Consulta médica",
        inicio: { dia: "2031-01-06", hora: "08:00" },
        fim: { dia: "2031-01-06", hora: "11:00" },
        participantes: [],
      })
    ).json() as { id: string };
    expect(flora.id).toBeTruthy();
    const r = await pedir("POST", "/agenda/sugestoes", "rita@teste.invalid", {
      participantes: [ids.flora],
      duracaoEmMinutos: 60,
      de: "2031-01-06",
      ate: "2031-01-08",
    });
    expect(r.statusCode).toBe(200);
    const s = r.json() as { fuso: string; sugestoes: { inicio: { dia: string; hora: string } }[] };
    expect(s.fuso).toBe("America/Sao_Paulo");
    // Segunda: a Rita começa às 9h, almoça às 12h, e a Flora está ocupada até as 11h. Terça: 9h e 10h. Quarta: a Rita não trabalha.
    expect(s.sugestoes.map((x) => `${x.inicio.dia} ${x.inicio.hora}`)).toEqual([
      "2031-01-06 11:00",
      "2031-01-06 13:00",
      "2031-01-07 09:00",
      "2031-01-07 10:00",
    ]);
    expect(r.body).not.toContain("Consulta");
  });
});
