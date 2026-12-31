/**
 * O cliente no evento (M13-04, decisão 0155), com o banco real: o evento com contatos põe o convite na fila (quem não tem
 * e-mail fica marcado "sem e-mail"); o e-mail sai com o arquivo de agenda e os botões; a página do link mostra o
 * convite no fuso do contato e recebe a resposta (a última vale, e remarcar avisa o responsável na hora); o link
 * mexido, o do contato que saiu e o vencido não abrem; o cancelamento vai com o arquivo de cancelar; os lembretes saem
 * uma vez só, não saem para quem cancelou nem para quem pediu para não receber; o aviso de "não confirmou" chega a uma
 * pessoa mesmo quando quem marcou saiu da empresa (regra 13); e o histórico do contato mostra a reunião.
 */
import type { EventoDaAgenda } from "@mago-os/contratos";
import type { EmailDaEmpresaAoContato } from "@mago-os/nucleo/acesso";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import {
  lembretesDaEmpresa,
  registrarRotasDaAgenda,
  registrarRotasDoConvitePublico,
  registrarRotasDoExpediente,
} from "@mago-os/nucleo/agenda";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { registrarRotasDosContatos } from "@mago-os/nucleo/contatos";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { enviarEmailsAosContatos } from "@mago-os/nucleo/financeiro";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";

describe.skipIf(!bancoDisponivel)("cliente no evento: convite, resposta e lembretes", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let empresaId: string;
  let ip = 0;
  const ids = {} as { ana: string; rita: string; clara: string; davi: string; outro: string };
  const cookies: Record<string, string> = {};
  let enviados: EmailDaEmpresaAoContato[] = [];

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
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.46.${ip}` },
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
        "x-forwarded-for": `198.18.47.${ip}`,
        ...(corpo !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(corpo !== undefined ? { payload: JSON.stringify(corpo) } : {}),
    });
  };

  const carteiro = {
    async enviarAoContato(e: EmailDaEmpresaAoContato) {
      enviados.push(e);
    },
  };
  const mandarEmails = (agora = new Date()) =>
    enviarEmailsAosContatos(
      {
        poolApp,
        carteiro,
        deposito: null,
        linkDaProposta: (id) => `${SITE}/p/${id}`,
        linkDoConvite: { urlPublica: SITE, segredo: SEGREDO },
      },
      agora,
    );
  const ics = (e: EmailDaEmpresaAoContato) =>
    e.anexos
      .find((a) => a.nome.endsWith(".ics"))
      ?.conteudo.toString("utf8")
      .replace(/\r\n /g, "") ?? "";
  const codigoDo = (e: EmailDaEmpresaAoContato) =>
    /\/convite\/([0-9a-f]{32}\.[A-Za-z0-9_-]{43})/.exec(e.text)?.[1] as string;
  const avisos = async (pessoaId: string, tipo: string) =>
    (
      await dono.query<{ texto: string }>(
        "select texto from avisos where pessoa_id = $1 and tipo = $2 order by criado_em",
        [pessoaId, tipo],
      )
    ).rows.map((x) => x.texto);

  /** Um dia e hora daqui a n horas, em São Paulo. */
  const daquiA = (horas: number) => {
    const d = new Date(Date.now() + horas * 3_600_000);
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
        .formatToParts(d)
        .map((x) => [x.type, x.value]),
    );
    return { dia: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:00` };
  };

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
    ids.clara = await criarContato("Clara Moura", "clara@cliente.invalid", "+5592999990000");
    ids.davi = await criarContato("Davi Sem Email", null, null);
    const outra = await dono.query<{ id: string }>(
      "insert into empresas (nome) values ('Outra') returning id",
    );
    ids.outro = (
      await dono.query<{ id: string }>(
        `insert into contatos (empresa_id, tipo, nome, papeis, criado_por)
         values ($1, 'pessoa', 'De Outra Empresa', '{cliente}', $2) returning id`,
        [outra.rows[0]?.id, ids.ana],
      )
    ).rows[0]?.id as string;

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
    registrarRotasDosContatos(app, verificador, poolApp);
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  let evento: EventoDaAgenda;
  let codigoDaClara: string;

  it("o contato de outra empresa não entra no evento", async () => {
    const quando = daquiA(30);
    const r = await pedir("POST", "/agenda/eventos", "rita@teste.invalid", {
      titulo: "Não pode",
      inicio: quando,
      fim: {
        dia: quando.dia,
        hora: quando.hora.replace(/^(\d\d)/, (h) => String((Number(h) + 1) % 24).padStart(2, "0")),
      },
      participantes: [],
      contatos: [ids.outro],
      confirmouOsAvisos: true,
    });
    expect(r.statusCode, r.body).toBe(400);
  });

  it("marca com dois contatos: o convite vai para a fila; quem não tem e-mail fica marcado", async () => {
    const inicio = daquiA(30);
    const fim = daquiA(31);
    const r = await pedir("POST", "/agenda/eventos", "rita@teste.invalid", {
      titulo: "Apresentação da proposta",
      inicio,
      fim,
      link: "https://meet.example.invalid/abc",
      participantes: [],
      contatos: [ids.clara, ids.davi],
      confirmouOsAvisos: true,
    });
    expect(r.statusCode, r.body).toBe(201);
    evento = r.json() as EventoDaAgenda;
    expect(evento.contatos?.map((x) => x.contatoId).sort()).toEqual([ids.clara, ids.davi].sort());
    const davi = evento.contatos?.find((x) => x.contatoId === ids.davi);
    expect(davi?.convite).toBe("sem_email");
    expect(evento.contatos?.find((x) => x.contatoId === ids.clara)?.convite).toBe("na_fila");
  });

  it("o e-mail sai com o arquivo de agenda e os botões, no fuso da Clara (Manaus)", async () => {
    enviados = [];
    const r = await mandarEmails();
    expect(r.enviados).toBe(1);
    const e = enviados[0] as EmailDaEmpresaAoContato;
    expect(e.assunto).toContain("Convite: Apresentação da proposta");
    expect(e.html).toContain("Confirmar presença");
    expect(e.text).toContain("horário de Manaus");
    const arquivo = ics(e);
    expect(arquivo).toContain("METHOD:REQUEST");
    expect(arquivo).toContain(`UID:${evento.id}@osmago.com`);
    expect(arquivo).toContain("mailto:clara@cliente.invalid");
    expect(e.anexos.find((a) => a.nome.endsWith(".ics"))?.tipoDoConteudo).toContain("method=REQUEST");
    codigoDaClara = codigoDo(e);
    expect(codigoDaClara).toBeTruthy();
  });

  it("a página do link abre só com o código certo", async () => {
    const r = await publico("GET", `/publico/convites/${codigoDaClara}`);
    expect(r.statusCode, r.body).toBe(200);
    const c = r.json().convite;
    expect(c).toMatchObject({
      nome: "Clara",
      titulo: "Apresentação da proposta",
      resposta: "pendente",
      situacao: "marcado",
    });
    expect(c.fuso).toBe("America/Manaus");
    const [chave, assinatura] = codigoDaClara.split(".") as [string, string];
    const mexido = `${chave}.${assinatura.slice(0, -1)}${assinatura.endsWith("A") ? "B" : "A"}`;
    expect((await publico("GET", `/publico/convites/${mexido}`)).statusCode).toBe(404);
    expect((await publico("GET", "/publico/convites/qualquer-coisa")).statusCode).toBe(404);
  });

  it("pedir para remarcar avisa quem marcou na hora; a última resposta vale", async () => {
    const r = await publico("POST", `/publico/convites/${codigoDaClara}/resposta`, {
      resposta: "remarcar",
      recado: "Pode ser na sexta de manhã?",
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().convite.resposta).toBe("remarcar");
    const ditos = await avisos(ids.rita, "cliente_respondeu_ao_evento");
    expect(ditos).toHaveLength(1);
    expect(ditos[0]).toContain("Clara Moura pediu para remarcar");
    expect(ditos[0]).toContain("sexta de manhã");
    const de = await pedir("GET", `/agenda/eventos/${evento.id}`, "rita@teste.invalid");
    expect(
      de.json().evento.contatos.find((x: { contatoId: string }) => x.contatoId === ids.clara),
    ).toMatchObject({
      resposta: "remarcar",
      recado: "Pode ser na sexta de manhã?",
    });
    const vou = await publico("POST", `/publico/convites/${codigoDaClara}/resposta`, { resposta: "vou" });
    expect(vou.json().convite).toMatchObject({ resposta: "vou", recado: null });
    expect(await avisos(ids.rita, "cliente_respondeu_ao_evento")).toHaveLength(1);
  });

  it("o histórico da Clara mostra a reunião e a resposta", async () => {
    const r = await pedir("GET", `/contatos/${ids.clara}/historico?grupo=agenda`, "ana@teste.invalid");
    expect(r.statusCode, r.body).toBe(200);
    const itens = r.json().itens as {
      tipo: string;
      titulo: string;
      link: { tipo: string; id: string } | null;
    }[];
    expect(itens.map((x) => x.tipo).sort()).toEqual(["evento_marcado", "evento_respondido"]);
    expect(itens.find((x) => x.tipo === "evento_respondido")?.titulo).toBe(
      "Confirmou: Apresentação da proposta",
    );
    expect(itens[0]?.link).toEqual({ tipo: "evento", id: evento.id });
    // A Flora (funcionária, nem marcou nem participa) não vê a reunião no histórico.
    await criarPessoa("Flora Func", "flora@teste.invalid", "funcionario");
    const flora = await pedir("GET", `/contatos/${ids.clara}/historico?grupo=agenda`, "flora@teste.invalid");
    if (flora.statusCode === 200) expect(flora.json().itens).toEqual([]);
  });

  it("os lembretes saem uma vez só, e não para quem pediu para não receber", async () => {
    const lembretes = async (agora: Date) =>
      comEmpresa(poolApp, empresaId, (c) =>
        lembretesDaEmpresa(c, { urlPublica: SITE, segredo: SEGREDO }, agora),
      );
    const inicio = new Date(evento.inicioEm);
    const umDiaAntes = new Date(inicio.getTime() - 24 * 3_600_000 + 60_000);
    const a = await lembretes(umDiaAntes);
    expect(a.n).toBe(1); // A Clara (e-mail); o Davi sem canal nenhum.
    const b = await lembretes(new Date(umDiaAntes.getTime() + 60_000));
    const log = await dono.query(
      "select contato_id, tipo, minutos, inicio_da_ocorrencia, motivo from lembretes_ao_contato",
    );
    expect(b.n, JSON.stringify(log.rows)).toBe(0);
    const fila = await dono.query<{ tipo: string; contato_id: string }>(
      "select tipo, contato_id from emails_aos_contatos where tipo = 'lembrete_de_evento'",
    );
    expect(fila.rows.map((x) => x.contato_id)).toEqual([ids.clara]);
    const davi = await dono.query<{ motivo: string | null }>(
      "select motivo from lembretes_ao_contato where contato_id = $1 and tipo = 'lembrete'",
      [ids.davi],
    );
    expect(davi.rows[0]?.motivo).toContain("Nenhum canal");
    // O aviso de que o lembrete do Davi não saiu chega a quem marcou (uma vez).
    expect(await avisos(ids.rita, "lembrete_ao_cliente_falhou")).toHaveLength(1);
    // Quem pediu para não receber mensagens automáticas: o lembrete de 1 hora não sai.
    await dono.query("update contatos set sem_mensagens_automaticas_em = now() where id = $1", [ids.clara]);
    const umaHoraAntes = new Date(inicio.getTime() - 3_600_000 + 60_000);
    await lembretes(umaHoraAntes);
    const emails = await dono.query(
      "select count(*)::int as n from emails_aos_contatos where tipo = 'lembrete_de_evento'",
    );
    expect(emails.rows[0]).toEqual({ n: 1 });
    const optou = await dono.query<{ motivo: string | null }>(
      "select motivo from lembretes_ao_contato where contato_id = $1 and minutos = 60",
      [ids.clara],
    );
    expect(optou.rows[0]?.motivo).toContain("não receber");
    await dono.query("update contatos set sem_mensagens_automaticas_em = null where id = $1", [ids.clara]);
    // O lembrete pelo e-mail sai com o horário e sem o arquivo de agenda.
    enviados = [];
    await mandarEmails();
    const lembrete = enviados.find((e) => e.assunto.includes("Lembrete"));
    expect(lembrete?.text).toContain("Apresentação da proposta");
    expect(lembrete?.anexos.some((x) => x.nome.endsWith(".ics"))).toBe(false);
  });

  it("quem não confirmou: o aviso 2 horas antes chega a uma pessoa, mesmo com quem marcou fora da empresa", async () => {
    await dono.query(
      "update contatos_de_evento set resposta = 'pendente', respondeu_em = null where evento_id = $1",
      [evento.id],
    );
    await dono.query(
      "update vinculos set situacao = 'desligado', desligado_em = now() where pessoa_id = $1 and empresa_id = $2",
      [ids.rita, empresaId],
    );
    const inicio = new Date(evento.inicioEm);
    await comEmpresa(poolApp, empresaId, (c) =>
      lembretesDaEmpresa(c, null, new Date(inicio.getTime() - 2 * 3_600_000 + 60_000)),
    );
    // Quem marcou saiu: o aviso vai a quem cuida da Clara (a Ana). O do Davi já tinha ido à Rita na volta anterior.
    const ditos = await avisos(ids.ana, "cliente_sem_resposta_ao_evento");
    expect(ditos.length).toBe(1);
    expect(ditos.some((t) => t.includes("Clara Moura ainda não confirmou"))).toBe(true);
    await dono.query(
      "update vinculos set situacao = 'ativo', desligado_em = null where pessoa_id = $1 and empresa_id = $2",
      [ids.rita, empresaId],
    );
  });

  it("tirar o contato do evento manda o cancelamento a ele e fecha o link", async () => {
    const r = await pedir("POST", `/agenda/eventos/${evento.id}`, "ana@teste.invalid", {
      contatos: [ids.davi],
    });
    expect(r.statusCode, r.body).toBe(200);
    expect((await publico("GET", `/publico/convites/${codigoDaClara}`)).statusCode).toBe(404);
    enviados = [];
    await mandarEmails();
    const e = enviados.find((x) => x.para === "clara@cliente.invalid");
    expect(e && ics(e)).toContain("METHOD:CANCEL");
  });

  it("cancelar o evento manda o arquivo de cancelar e para os lembretes", async () => {
    const r = await pedir("POST", `/agenda/eventos/${evento.id}`, "ana@teste.invalid", {
      contatos: [ids.clara, ids.davi],
    });
    expect(r.statusCode, r.body).toBe(200);
    enviados = [];
    await mandarEmails();
    codigoDaClara = codigoDo(
      enviados.find((x) => x.para === "clara@cliente.invalid") as EmailDaEmpresaAoContato,
    );
    const c = await pedir("POST", `/agenda/eventos/${evento.id}/cancelar`, "ana@teste.invalid", {});
    expect(c.statusCode, c.body).toBe(200);
    enviados = [];
    await mandarEmails();
    const e = enviados.find((x) => x.para === "clara@cliente.invalid") as EmailDaEmpresaAoContato;
    expect(ics(e)).toContain("METHOD:CANCEL");
    expect(e.assunto).toContain("Reunião cancelada");
    const pagina = await publico("GET", `/publico/convites/${codigoDaClara}`);
    expect(pagina.json().convite.situacao).toBe("cancelado");
    const resposta = await publico("POST", `/publico/convites/${codigoDaClara}/resposta`, {
      resposta: "vou",
    });
    expect(resposta.statusCode).toBe(409);
    const antes = await dono.query(
      "select count(*)::int as n from emails_aos_contatos where tipo = 'lembrete_de_evento'",
    );
    await comEmpresa(poolApp, empresaId, (cc) =>
      lembretesDaEmpresa(cc, null, new Date(new Date(evento.inicioEm).getTime() - 3_600_000 + 30_000)),
    );
    const depois = await dono.query(
      "select count(*)::int as n from emails_aos_contatos where tipo = 'lembrete_de_evento'",
    );
    expect(depois.rows[0]).toEqual(antes.rows[0]);
  });

  it("o link vence 24 horas depois do fim", async () => {
    const inicio = daquiA(2);
    const fim = daquiA(3);
    const r = await pedir("POST", "/agenda/eventos", "ana@teste.invalid", {
      titulo: "Café rápido",
      inicio,
      fim,
      participantes: [],
      contatos: [ids.clara],
      confirmouOsAvisos: true,
    });
    expect(r.statusCode, r.body).toBe(201);
    const id = r.json().id as string;
    enviados = [];
    await mandarEmails();
    const codigo = codigoDo(enviados[0] as EmailDaEmpresaAoContato);
    expect((await publico("GET", `/publico/convites/${codigo}`)).statusCode).toBe(200);
    await dono.query("update eventos set inicio_dia = inicio_dia - 3, fim_dia = fim_dia - 3 where id = $1", [
      id,
    ]);
    expect((await publico("GET", `/publico/convites/${codigo}`)).statusCode).toBe(404);
  });

  it("o horário comercial da Clara: a conferência avisa fora dele, no fuso de Manaus", async () => {
    const r = await pedir("POST", "/agenda/conferir-horario", "ana@teste.invalid", {
      inicio: { dia: "2027-03-03", hora: "20:00" },
      fim: { dia: "2027-03-03", hora: "21:00" },
      fuso: "America/Sao_Paulo",
      participantes: [],
      contatos: [ids.clara],
    });
    expect(r.statusCode, r.body).toBe(200);
    const c = r.json().contatos[0];
    expect(c).toMatchObject({ fuso: "America/Manaus", estimado: true, foraDoHorario: true });
    expect(c.inicio).toEqual({ dia: "2027-03-03", hora: "19:00" });
  });

  it("o padrão da empresa para os lembretes", async () => {
    const r = await pedir("POST", "/empresa/agenda/lembretes-ao-contato", "ana@teste.invalid", {
      lembretesAoContato: { minutos: [120], canais: ["email"] },
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({
      lembretesAoContato: { minutos: [120], canais: ["email"] },
      lembretesDoPadrao: false,
    });
    const nao = await pedir("POST", "/empresa/agenda/lembretes-ao-contato", "flora@teste.invalid", {
      lembretesAoContato: null,
    });
    expect(nao.statusCode).toBe(403);
  });
});
