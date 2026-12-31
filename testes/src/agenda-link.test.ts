/**
 * O link de agendamento (M13-05, decisão 0156), com o banco real: o link da pessoa nasce desligado; ligado, a página
 * mostra os horários livres (expediente e compromissos) no fuso de quem olha; marcar pede a prova de trabalho, cria o
 * contato novo como lead do dono do link (ou acha o que já existe, sem duplicar), avisa o dono e não deixa dois clientes
 * no mesmo horário; o mesmo e-mail tem no máximo 2 reuniões futuras por link; o convite remarca para um horário livre;
 * o link de uma reunião junta os horários comuns da equipe e vale para uma marcação só.
 */
import { createHash } from "node:crypto";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import {
  registrarRotasDaAgenda,
  registrarRotasDoAgendamento,
  registrarRotasDoConvitePublico,
  registrarRotasDoExpediente,
} from "@mago-os/nucleo/agenda";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";

/** A prova de trabalho: o primeiro número cujo SHA-256 com o desafio começa com os bits zerados. */
function resolver(desafio: string, dificuldade: number): string {
  for (let n = 0; ; n++) {
    const h = createHash("sha256").update(`${desafio}:${n}`).digest();
    let bits = dificuldade;
    let ok = true;
    for (let i = 0; bits > 0; i++) {
      const b = h[i] ?? 0;
      if (bits >= 8) {
        if (b !== 0) ok = false;
        bits -= 8;
      } else {
        if (b >> (8 - bits) !== 0) ok = false;
        bits = 0;
      }
    }
    if (ok) return String(n);
  }
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Semana {
  fuso: string;
  dias: { dia: string; horarios: { hora: string; inicioEm: string; fimEm: string }[] }[];
  temMais: boolean;
  primeiroDia: string | null;
}

describe.skipIf(!bancoDisponivel)("link de agendamento: página, marcar, remarcar e link de reunião", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let empresaId: string;
  let ip = 0;
  const ids = {} as { ana: string; rita: string; clara: string };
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

  async function criarContato(
    nome: string,
    email: string | null,
    telefone: string | null,
    empresa = empresaId,
  ) {
    const r = await dono.query<{ id: string }>(
      `insert into contatos (empresa_id, tipo, nome, papeis, criado_por, responsavel_id)
       values ($1, 'pessoa', $2, '{cliente}', $3, $3) returning id`,
      [empresa, nome, ids.ana],
    );
    const id = r.rows[0]?.id as string;
    if (email)
      await dono.query(
        `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
         values ($1, $2, 'email', $3, true)`,
        [empresa, id, email],
      );
    if (telefone)
      await dono.query(
        `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
         values ($1, $2, 'telefone', $3, true)`,
        [empresa, id, telefone],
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

  const publico = (metodo: "GET" | "POST", url: string, corpo?: unknown) => {
    ip += 1;
    return app.inject({
      method: metodo,
      url,
      headers: {
        origin: SITE,
        "x-forwarded-for": `198.18.57.${ip}`,
        ...(corpo !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(corpo !== undefined ? { payload: JSON.stringify(corpo) } : {}),
    });
  };

  /** Os horários livres de um link (a primeira semana com horário). */
  async function livres(codigo: string): Promise<string[]> {
    let r = await publico("GET", `/publico/agendamentos/${codigo}/horarios?fuso=America/Sao_Paulo`);
    expect(r.statusCode).toBe(200);
    let s = r.json() as Semana;
    if (!s.dias.some((d) => d.horarios.length) && s.primeiroDia) {
      r = await publico(
        "GET",
        `/publico/agendamentos/${codigo}/horarios?fuso=America/Sao_Paulo&de=${s.primeiroDia}`,
      );
      s = r.json() as Semana;
    }
    return s.dias.flatMap((d) => d.horarios.map((h) => h.inicioEm));
  }

  /** Marca pelo link, com a prova de trabalho (o desafio só vale depois de 2 segundos). */
  async function marcar(
    codigo: string,
    inicioEm: string,
    quem: { nome: string; email: string },
    prova = true,
  ) {
    const d = (await publico("GET", `/publico/agendamentos/${codigo}/desafio`)).json() as {
      desafio: string;
      dificuldade: number;
    };
    await esperar(2100);
    return publico("POST", `/publico/agendamentos/${codigo}/marcar`, {
      inicioEm,
      fuso: "America/Sao_Paulo",
      ...quem,
      desafio: d.desafio,
      resposta: prova ? resolver(d.desafio, d.dificuldade) : "0",
    });
  }

  const codigoDe = (url: string) => url.split("/agendar/")[1] as string;

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    const e = await dono.query<{ id: string }>(
      "insert into empresas (nome, fuso_horario, email) values ('4xpert', 'America/Sao_Paulo', 'contato@4xpert.invalid') returning id",
    );
    empresaId = e.rows[0]?.id as string;
    ids.ana = await criarPessoa("Ana Admin", "ana@teste.invalid", "administrador");
    ids.rita = await criarPessoa("Rita Vendas", "rita@teste.invalid", "funcionario");
    const c = await dono.query<{ id: string }>(
      `insert into contatos (empresa_id, tipo, nome, papeis, criado_por, responsavel_id)
       values ($1, 'pessoa', 'Clara Moura', '{cliente}', $2, $2) returning id`,
      [empresaId, ids.rita],
    );
    ids.clara = c.rows[0]?.id as string;
    await dono.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
       values ($1, $2, 'email', 'clara@cliente.invalid', true)`,
      [empresaId, ids.clara],
    );
    // Todo dia, das 8h às 20h, para ter horário em qualquer dia em que o teste rodar.
    const semana = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [String(i), [["08:00", "20:00"]]]));
    for (const p of [ids.ana, ids.rita])
      await dono.query(
        "insert into expedientes (empresa_id, pessoa_id, expediente, segue_feriados) values ($1, $2, $3, false)",
        [empresaId, p, JSON.stringify(semana)],
      );

    poolAcesso = criarPoolDoLogin(banco.urlAcesso);
    poolApp = new pg.Pool({ connectionString: banco.urlApp });
    const login = criarLogin(
      {
        bancoUrl: banco.urlAcesso,
        segredo: SEGREDO,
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
    registrarRotasDoConvitePublico(app, { poolApp, poolAcesso, segredo: SEGREDO });
    registrarRotasDoAgendamento(app, {
      poolApp,
      poolAcesso,
      verificador,
      segredo: SEGREDO,
      urlPublica: SITE,
    });
    await app.ready();
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  let codigoDaAna: string;
  let primeiro: string;
  let conviteDoLead: string;

  it("o link nasce desligado, com o apelido do nome e sem endereço legível sem a central", async () => {
    const r = await pedir("GET", "/agenda/meu-link", "ana@teste.invalid");
    expect(r.statusCode).toBe(200);
    const l = r.json() as { ligado: boolean; apelido: string; url: string; enderecoDaEmpresa: string | null };
    expect(l).toMatchObject({ ligado: false, apelido: "ana-admin", enderecoDaEmpresa: null });
    codigoDaAna = codigoDe(l.url);
    const p = await publico("GET", `/publico/agendamentos/${codigoDaAna}`);
    expect(p.json().pagina.situacao).toBe("desligado");
    expect((await publico("GET", `/publico/agendamentos/${codigoDaAna.slice(0, -2)}xx`)).statusCode).toBe(
      404,
    );
  });

  it("ligado, com o endereço da empresa, abre pelo apelido; o apelido não se repete", async () => {
    await dono.query("insert into centrais_de_ajuda (empresa_id, endereco) values ($1, 'quatro-xpert')", [
      empresaId,
    ]);
    const r = await pedir("POST", "/agenda/meu-link", "ana@teste.invalid", { ligado: true, apelido: "ana" });
    expect(r.statusCode).toBe(200);
    expect(r.json().url).toBe(`${SITE}/agendar/quatro-xpert/ana`);
    const p = await publico("GET", "/publico/agendamentos/pessoa/quatro-xpert/ana");
    expect(p.statusCode).toBe(200);
    expect(p.json().pagina).toMatchObject({ situacao: "aberto", empresa: "4xpert", codigo: codigoDaAna });
    const repetido = await pedir("POST", "/agenda/meu-link", "rita@teste.invalid", { apelido: "ana" });
    expect(repetido.statusCode).toBeGreaterThanOrEqual(400);
  });

  it("marcar pede a prova; o lead novo nasce com a Ana responsável e ela é avisada", async () => {
    const horarios = await livres(codigoDaAna);
    expect(horarios.length).toBeGreaterThan(2);
    primeiro = horarios[0] as string;
    // Nada antes da antecedência padrão (4 horas).
    expect(Date.parse(primeiro)).toBeGreaterThan(Date.now() + 4 * 3_600_000 - 60_000);
    const semProva = await marcar(
      codigoDaAna,
      primeiro,
      { nome: "Lia Lead", email: "lia@lead.invalid" },
      false,
    );
    expect(semProva.statusCode).toBe(400);
    const r = await marcar(codigoDaAna, primeiro, { nome: "Lia Lead", email: "lia@lead.invalid" });
    expect(r.statusCode).toBe(201);
    conviteDoLead = r.json().convite;
    const contato = await dono.query<{ papeis: string[]; responsavel_id: string }>(
      `select c.papeis, c.responsavel_id from contatos c join identificadores_de_contato i on i.contato_id = c.id
        where i.valor = 'lia@lead.invalid'`,
    );
    expect(contato.rows).toEqual([{ papeis: ["lead"], responsavel_id: ids.ana }]);
    const ev = await dono.query<{ n: number }>(
      "select count(*)::int as n from eventos where link_de_agendamento_id is not null and inicio_em = $1",
      [primeiro],
    );
    expect(ev.rows[0]?.n).toBe(1);
    const aviso = await dono.query(
      "select 1 from avisos where pessoa_id = $1 and tipo = 'cliente_marcou_pelo_link'",
      [ids.ana],
    );
    expect(aviso.rowCount).toBe(1);
    const convite = await publico("GET", `/publico/convites/${conviteDoLead}`);
    expect(convite.json().convite.resposta).toBe("vou");
  }, 30_000);

  it("dois clientes não ficam com o mesmo horário, e o horário some da página", async () => {
    const r = await marcar(codigoDaAna, primeiro, { nome: "Outro", email: "outro@lead.invalid" });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe("HORARIO_PEGO");
    expect(await livres(codigoDaAna)).not.toContain(primeiro);
  }, 30_000);

  it("quem já é contato é achado pelo e-mail, sem duplicar nem mudar a ficha", async () => {
    const h = (await livres(codigoDaAna))[2] as string;
    const r = await marcar(codigoDaAna, h, { nome: "Outro Nome", email: "clara@cliente.invalid" });
    expect(r.statusCode).toBe(201);
    const c = await dono.query<{ nome: string; responsavel_id: string }>(
      `select c.nome, c.responsavel_id from contatos c join identificadores_de_contato i on i.contato_id = c.id
        where lower(i.valor) = 'clara@cliente.invalid'`,
    );
    expect(c.rows).toEqual([{ nome: "Clara Moura", responsavel_id: ids.rita }]);
  }, 30_000);

  it("no máximo 2 reuniões futuras por e-mail em cada link", async () => {
    const h = await livres(codigoDaAna);
    expect(
      (await marcar(codigoDaAna, h[3] as string, { nome: "Lia Lead", email: "lia@lead.invalid" })).statusCode,
    ).toBe(201);
    const terceira = await marcar(codigoDaAna, h[6] as string, {
      nome: "Lia Lead",
      email: "lia@lead.invalid",
    });
    expect(terceira.statusCode).toBe(429);
    expect(terceira.json().code).toBe("LIMITE_DO_LINK");
  }, 30_000);

  it("o convite remarca para um horário livre", async () => {
    const r = await publico("GET", `/publico/convites/${conviteDoLead}/horarios?fuso=America/Sao_Paulo`);
    expect(r.statusCode).toBe(200);
    const s = r.json().horarios as Semana;
    const novos = s.dias.flatMap((d) => d.horarios.map((x) => x.inicioEm)).filter((x) => x !== primeiro);
    const novo = novos[novos.length - 1] as string;
    const m = await publico("POST", `/publico/convites/${conviteDoLead}/remarcar`, {
      inicioEm: novo,
      fuso: "America/Sao_Paulo",
    });
    expect(m.statusCode).toBe(200);
    const ev = await dono.query(
      "select 1 from eventos where inicio_em = $1 and link_de_agendamento_id is not null",
      [novo],
    );
    expect(ev.rowCount).toBe(1);
    expect(await livres(codigoDaAna)).toContain(primeiro);
  }, 30_000);

  it("o link de reunião junta os horários da equipe e vale para uma marcação só", async () => {
    // A Rita tem um compromisso: o horário some do link de reunião, mas não do link da Ana.
    const livresDaAna = await livres(codigoDaAna);
    const ocupado = livresDaAna[1] as string;
    const sp = (iso: string, mais = 0) => {
      const p = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", {
          timeZone: "America/Sao_Paulo",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        })
          .formatToParts(new Date(Date.parse(iso) + mais))
          .map((x) => [x.type, x.value]),
      );
      return { dia: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
    };
    const daRita = await pedir("POST", "/agenda/eventos", "rita@teste.invalid", {
      titulo: "Da Rita",
      inicio: sp(ocupado),
      fim: sp(ocupado, 30 * 60_000),
      participantes: [ids.rita],
      confirmouOsAvisos: true,
    });
    expect(daRita.statusCode).toBe(201);
    const r = await pedir("POST", "/agenda/links-de-reuniao", "ana@teste.invalid", {
      titulo: "Reunião com a equipe",
      duracaoEmMinutos: 30,
      participantes: [ids.rita],
    });
    expect(r.statusCode).toBe(201);
    const codigo = codigoDe(r.json().url);
    const h = await livres(codigo);
    expect(h.length).toBeGreaterThan(0);
    expect(h).not.toContain(ocupado);
    expect(await livres(codigoDaAna)).toContain(ocupado);
    const feito = await marcar(codigo, h[0] as string, { nome: "Bia", email: "bia@lead.invalid" });
    expect(feito.statusCode).toBe(201);
    const p = await publico("GET", `/publico/agendamentos/${codigo}`);
    expect(p.json().pagina.situacao).toBe("usado");
    const deNovo = await marcar(codigo, h[1] as string, { nome: "Bia", email: "bia@lead.invalid" });
    expect(deNovo.statusCode).toBe(409);
  }, 30_000);
});
