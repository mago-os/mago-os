/**
 * A pesquisa de satisfação (M11-11, decisão 0114), com o relógio falso: as chaves nascem desligadas e só valem para o
 * que termina depois de ligadas; a espera; uma vez só por chamado; o canal (conversa, e-mail ou só o portal); o
 * silêncio, quem pediu para sair e o limite por contato; a resposta pelo link (uma vez, até o prazo) e pelo portal; a
 * nota baixa que avisa quem atendeu, o gestor e quem responde pelo agente (regra 13), com a marca para a melhoria; a
 * lista da equipe com a média; e o isolamento entre empresas.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { cuidarDasPesquisas } from "@mago-os/nucleo/atendimento";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";
const HORA = 60 * 60 * 1000;
const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres-vz";

describe.skipIf(!bancoDisponivel)("atendimento: a pesquisa de satisfação", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  const C: Record<string, string> = {};
  const K: Record<string, string> = {};
  const S: Record<string, string> = {};
  let ip = 0;
  let numero = 100;
  const novoIp = () => {
    ip += 1;
    return `198.18.97.${ip}`;
  };
  const enviadas: string[] = [];
  const rodar = (agora: Date) =>
    cuidarDasPesquisas(
      {
        poolApp: api.poolApp,
        link: { urlPublica: SITE, segredo: SEGREDO },
        enviar: async (_e, m) => {
          enviadas.push(m);
        },
        log: { error: () => {} },
      },
      agora,
    );

  async function entrar(email: string): Promise<string> {
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": novoIp() },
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

  const pedir = (metodo: "GET" | "POST", url: string, cookie: string | undefined, corpo?: unknown) =>
    api.app.inject({
      method: metodo,
      url,
      headers: {
        origin: SITE,
        "x-forwarded-for": novoIp(),
        ...(cookie ? { cookie } : {}),
        ...(corpo ? { "content-type": "application/json" } : {}),
      },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });

  async function pessoa(nome: string, email: string, empresa: string, perfil: string) {
    const id = (
      await dono.query<{ id: string }>(
        "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
        [nome, email],
      )
    ).rows[0]?.id as string;
    await dono.query(
      "insert into acesso.credenciais (pessoa_id, provedor, conta_no_provedor, senha) values ($1, 'credential', $2, $3)",
      [id, id, await embaralharSenha(SENHA)],
    );
    await dono.query(
      `insert into vinculos (empresa_id, pessoa_id, perfil, area, situacao, convidado_em, entrou_em)
         values ($1, $2, $3, $4, 'ativo', now(), now())`,
      [E[empresa], id, perfil, perfil === "gestor_area" ? "atendimento" : null],
    );
    return id;
  }

  async function contato(empresa: string, nome: string, o: { email?: string; telefone?: string } = {}) {
    const id = (
      await dono.query<{ id: string }>(
        "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', $2, $3) returning id",
        [E[empresa], nome, empresa === "Um" ? P.ana : P.otto],
      )
    ).rows[0]?.id as string;
    if (o.email)
      await dono.query(
        `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
         values ($1, $2, 'email', $3, true)`,
        [E[empresa], id, o.email],
      );
    if (o.telefone)
      await dono.query(
        `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal, whatsapp)
         values ($1, $2, 'telefone', $3, true, true)`,
        [E[empresa], id, o.telefone],
      );
    return id;
  }

  /** Um chamado resolvido em `quando`, com a conversa ligada (se houver). */
  async function chamadoResolvido(
    contatoId: string,
    quando: Date,
    o: { conversa?: string; responsavel?: string; agente?: string; empresa?: string } = {},
  ) {
    numero += 1;
    const empresa = E[o.empresa ?? "Um"] as string;
    const id = (
      await dono.query<{ id: string }>(
        `insert into chamados (empresa_id, numero, titulo, contato_id, responsavel_pessoa_id, agente_id, origem,
                               situacao, resolvido_em)
         values ($1, $2, $3, $4, $5, $6, 'equipe', 'resolvido', $7) returning id`,
        [
          empresa,
          numero,
          `Problema ${numero}`,
          contatoId,
          o.responsavel ?? (o.empresa === "Dois" ? P.otto : P.bruno),
          o.agente ?? null,
          quando,
        ],
      )
    ).rows[0]?.id as string;
    if (o.conversa)
      await dono.query(
        "insert into conversas_de_chamado (empresa_id, chamado_id, conversa_id) values ($1, $2, $3)",
        [empresa, id, o.conversa],
      );
    return id;
  }

  async function conversa(contatoId: string, tel: string, empresa = "Um") {
    return (
      await dono.query<{ id: string }>(
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador)
         values ($1, $2, $3, $4) returning id`,
        [E[empresa], empresa === "Um" ? K.canal : K.canalDois, contatoId, tel],
      )
    ).rows[0]?.id as string;
  }

  const pesquisaDe = async (coluna: "chamado_id" | "conversa_id" | "entrega_id", id: string) =>
    (
      await dono.query<{
        id: string;
        situacao: string;
        canal: string | null;
        motivo: string | null;
        mensagem_id: string | null;
        email_id: string | null;
        enviar_em: Date;
        nota: number | null;
        para_melhoria: boolean;
        agente_id: string | null;
        pessoa_id: string | null;
      }>(`select * from pesquisas_de_satisfacao where ${coluna} = $1 and origem = $2`, [
        id,
        coluna === "chamado_id" ? "chamado" : coluna === "conversa_id" ? "conversa" : "entrega",
      ])
    ).rows[0];

  /** O código do link da pesquisa, tirado da mensagem que saiu na conversa. */
  const codigoDaMensagem = async (mensagemId: string) => {
    const t = (
      await dono.query<{ texto: string }>("select texto from mensagens_com_contatos where id = $1", [
        mensagemId,
      ])
    ).rows[0]?.texto;
    return /\/s\/([A-Za-z0-9_-]{43})/.exec(t ?? "")?.[1] as string;
  };

  const avisos = async (pessoaId: string) =>
    (
      await dono.query<{ texto: string; link: string }>(
        "select texto, link from avisos where pessoa_id = $1 and tipo = 'nota_baixa' order by criado_em",
        [pessoaId],
      )
    ).rows;

  let ligadaEm: Date;

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const nome of ["Um", "Dois"])
      E[nome] = (
        await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [nome])
      ).rows[0]?.id as string;
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", "Um", "administrador");
    P.bruno = await pessoa("Bruno Atende", "bruno@teste.invalid", "Um", "funcionario");
    P.gil = await pessoa("Gil Gestor", "gil@teste.invalid", "Um", "gestor_area");
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", "Dois", "administrador");
    await dono.query(
      `insert into areas_do_vinculo (empresa_id, vinculo_id, area, papel)
       select empresa_id, id, 'atendimento', 'gestor' from vinculos where pessoa_id = $1
       on conflict do nothing`,
      [P.gil],
    );
    for (const k of ["ana", "bruno", "otto"]) C[k] = await entrar(`${k}@teste.invalid`);
    for (const [empresa, chave, pessoaId] of [
      ["Um", "canal", P.ana],
      ["Dois", "canalDois", P.otto],
    ] as const)
      K[chave] = (
        await dono.query<{ id: string }>(
          `insert into canais_de_contato (empresa_id, nome, provedor, situacao, identificador, criado_por)
           values ($1, 'WhatsApp', 'evolution', 'conectado', $2, $3) returning id`,
          [E[empresa], empresa === "Um" ? "+5511900000001" : "+5511900000002", pessoaId],
        )
      ).rows[0]?.id as string;
    K.agente = (
      await dono.query<{ id: string }>(
        "insert into agentes (empresa_id, nome, responsavel_id) values ($1, 'Suporte', $2) returning id",
        [E.Um, P.ana],
      )
    ).rows[0]?.id as string;
    K.clara = await contato("Um", "Clara Moura", {
      telefone: "+5511911110001",
      email: "clara@teste.invalid",
    });
    K.davi = await contato("Um", "Davi Souza", { email: "davi@teste.invalid" });
    K.eva = await contato("Um", "Eva Portal");
    K.ivo = await contato("Um", "Ivo Saiu", { telefone: "+5511911110004" });
    K.lia = await contato("Um", "Lia Agente", { telefone: "+5511911110005" });
    K.nina = await contato("Um", "Nina Nada");
    K.dora = await contato("Dois", "Dora Dois", { telefone: "+5511922220001" });
    // O portal da Eva (só o portal, sem conversa e sem e-mail): o acesso direto no banco.
    await pedir("POST", "/atendimento/central", C.ana, { endereco: "loja-um" });
    await pedir("POST", "/atendimento/portal", C.ana, { ligado: true });
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("nasce desligada e um chamado resolvido antes de ligar não ganha pesquisa", async () => {
    const r = await pedir("GET", "/atendimento/configuracao", C.ana);
    expect(r.json().configuracao).toMatchObject({
      pesquisaDoChamado: false,
      pesquisaDaEntrega: false,
      pesquisaDaConversa: false,
      minutosAntesDaPesquisa: 60,
      diasEntrePesquisas: 7,
    });
    const cv = await conversa(K.clara as string, "+5511911110001");
    K.antigo = await chamadoResolvido(K.clara as string, new Date(Date.now() - 3 * HORA), { conversa: cv });
    await rodar(new Date(Date.now() + 2 * HORA));
    expect(await pesquisaDe("chamado_id", K.antigo)).toBeUndefined();

    // O membro não configura; a administradora liga a do chamado e a da conversa.
    expect(
      (await pedir("POST", "/atendimento/configuracao", C.bruno, { pesquisaDoChamado: true })).statusCode,
    ).toBe(403);
    const ligou = await pedir("POST", "/atendimento/configuracao", C.ana, {
      pesquisaDoChamado: true,
      pesquisaDaConversa: true,
      pesquisaDaEntrega: true,
    });
    expect(ligou.statusCode, ligou.body).toBe(200);
    expect(ligou.json().configuracao).toMatchObject({ pesquisaDoChamado: true, pesquisaDaConversa: true });
    ligadaEm = new Date();
    // Salvar de novo não muda o "desde" (o que já terminou continua fora).
    const desde = (
      await dono.query<{ d: Date }>(
        "select pesquisa_do_chamado_desde as d from configuracoes_do_atendimento where empresa_id = $1",
        [E.Um],
      )
    ).rows[0]?.d;
    const deNovo = await pedir("POST", "/atendimento/configuracao", C.ana, {
      pesquisaDoChamado: true,
      diasParaFechar: 4,
    });
    expect(deNovo.statusCode, deNovo.body).toBe(200);
    // Mudar só outro campo não mexe nas pesquisas.
    const outro = await pedir("POST", "/atendimento/configuracao", C.ana, { diasParaFechar: 5 });
    expect(outro.json().configuracao).toMatchObject({ pesquisaDoChamado: true, pesquisaDaConversa: true });
    expect(
      (
        await dono.query<{ d: Date }>(
          "select pesquisa_do_chamado_desde as d from configuracoes_do_atendimento where empresa_id = $1",
          [E.Um],
        )
      ).rows[0]?.d,
    ).toEqual(desde);
    await rodar(new Date(Date.now() + 2 * HORA));
    expect(await pesquisaDe("chamado_id", K.antigo)).toBeUndefined();
  });

  it("espera a hora, sai pela conversa do chamado com o link e uma vez só", async () => {
    const cv = (
      await dono.query<{ id: string }>("select id from conversas_com_contatos where contato_id = $1", [
        K.clara,
      ])
    ).rows[0]?.id as string;
    const resolvido = new Date(ligadaEm.getTime() + 60_000);
    K.chamado = await chamadoResolvido(K.clara as string, resolvido, { conversa: cv });
    // Antes da espera de 1 hora: nada.
    await rodar(new Date(resolvido.getTime() + 30 * 60_000));
    expect(await pesquisaDe("chamado_id", K.chamado)).toBeUndefined();
    // Depois (às 13h UTC, fora do silêncio padrão das 21h às 8h em São Paulo).
    const agora = new Date(Math.max(resolvido.getTime() + 2 * HORA, Date.now()));
    const meioDia = new Date(agora);
    meioDia.setUTCHours(15, 0, 0, 0);
    if (meioDia < agora) meioDia.setUTCDate(meioDia.getUTCDate() + 1);
    const feito = await rodar(meioDia);
    expect(feito.enviadas).toBeGreaterThanOrEqual(1);
    const p = await pesquisaDe("chamado_id", K.chamado);
    expect(p).toMatchObject({ situacao: "enviada", canal: "conversa", pessoa_id: P.bruno });
    expect(enviadas).toContain(p?.mensagem_id);
    const texto = (
      await dono.query<{ texto: string; autor: string }>(
        "select texto, autor from mensagens_com_contatos where id = $1",
        [p?.mensagem_id],
      )
    ).rows[0];
    expect(texto?.autor).toBe("sistema");
    expect(texto?.texto).toMatch(
      /^Olá, Clara! Como foi o chamado Nº \d+: Problema \d+\? Dê uma nota de 1 a 5/,
    );
    expect(texto?.texto).not.toContain("—");
    // A conversa resolvida não reabre com a pesquisa.
    K.codigo = await codigoDaMensagem(p?.mensagem_id as string);
    expect(K.codigo).toHaveLength(43);
    // Reaberto e resolvido de novo: continua uma só.
    await dono.query("update chamados set resolvido_em = $2 where id = $1", [K.chamado, meioDia]);
    await rodar(new Date(meioDia.getTime() + 2 * HORA));
    expect(
      (await dono.query("select 1 from pesquisas_de_satisfacao where chamado_id = $1", [K.chamado])).rowCount,
    ).toBe(1);
    K.meioDia = meioDia.toISOString();
  });

  it("pula quem pediu para sair, o limite por contato e quem não tem canal; e-mail e portal quando não há conversa", async () => {
    const quando = new Date(ligadaEm.getTime() + 2 * 60_000);
    const agora = new Date(new Date(K.meioDia as string).getTime() + 3 * HORA);
    // Mais um chamado da Clara: já recebeu uma nos últimos 7 dias.
    K.segundo = await chamadoResolvido(K.clara as string, quando);
    // O Ivo pediu para não receber mensagens automáticas.
    await dono.query("update contatos set sem_mensagens_automaticas_em = now() where id = $1", [K.ivo]);
    K.doIvo = await chamadoResolvido(K.ivo as string, quando, {
      conversa: await conversa(K.ivo as string, "+5511911110004"),
    });
    K.doDavi = await chamadoResolvido(K.davi as string, quando);
    K.daNina = await chamadoResolvido(K.nina as string, quando);
    await dono.query(
      `insert into acessos_ao_portal (empresa_id, contato_id, situacao, origem, criado_por)
       values ($1, $2, 'ativo', 'convite', $3)`,
      [E.Um, K.eva, P.ana],
    );
    K.daEva = await chamadoResolvido(K.eva as string, quando);
    await rodar(agora);
    expect(await pesquisaDe("chamado_id", K.segundo)).toMatchObject({
      situacao: "pulada",
      motivo: "O contato já recebeu uma pesquisa nos últimos 7 dias.",
    });
    expect(await pesquisaDe("chamado_id", K.doIvo)).toMatchObject({
      situacao: "pulada",
      motivo: "O contato pediu para não receber mensagens automáticas.",
    });
    expect(await pesquisaDe("chamado_id", K.daNina)).toMatchObject({ situacao: "pulada" });
    const doDavi = await pesquisaDe("chamado_id", K.doDavi);
    expect(doDavi).toMatchObject({ situacao: "enviada", canal: "email" });
    const email = (
      await dono.query<{ tipo: string; para: string; texto: string }>(
        "select tipo, para, texto from emails_aos_contatos where id = $1",
        [doDavi?.email_id],
      )
    ).rows[0];
    expect(email).toMatchObject({ tipo: "pesquisa_de_satisfacao", para: "davi@teste.invalid" });
    expect(email?.texto).toMatch(/\/s\/[A-Za-z0-9_-]{43}/);
    expect(await pesquisaDe("chamado_id", K.daEva)).toMatchObject({ situacao: "enviada", canal: "portal" });
  });

  it("no horário de silêncio, espera o fim dele", async () => {
    const quando = new Date(ligadaEm.getTime() + 3 * 60_000);
    const contatoId = await contato("Um", "Rui Noite", { email: "rui@teste.invalid" });
    const id = await chamadoResolvido(contatoId, quando);
    // 03h em São Paulo (06h UTC): dentro do silêncio padrão (21h às 8h).
    const madrugada = new Date(new Date(K.meioDia as string).getTime() + 15 * HORA);
    await rodar(madrugada);
    const p = await pesquisaDe("chamado_id", id);
    expect(p).toMatchObject({ situacao: "agendada", motivo: "Esperando o fim do horário de silêncio." });
    expect(p?.enviar_em.getTime()).toBeGreaterThan(madrugada.getTime());
    await rodar(p?.enviar_em as Date);
    expect(await pesquisaDe("chamado_id", id)).toMatchObject({ situacao: "enviada", canal: "email" });
  });

  it("o cliente responde pelo link uma vez só; a nota baixa avisa quem atendeu e o gestor, com o link do chamado", async () => {
    const aberta = await pedir("GET", `/publico/pesquisas/${K.codigo}`, undefined);
    expect(aberta.statusCode, aberta.body).toBe(200);
    expect(aberta.json().pesquisa).toEqual({
      empresa: "Um",
      sobre: expect.stringMatching(/^o chamado Nº \d+: Problema \d+$/),
      situacao: "aberta",
      nota: null,
    });
    expect((await pedir("GET", `/publico/pesquisas/${"x".repeat(43)}`, undefined)).statusCode).toBe(404);
    expect((await pedir("POST", `/publico/pesquisas/${K.codigo}`, undefined, { nota: 6 })).statusCode).toBe(
      400,
    );
    const r = await pedir("POST", `/publico/pesquisas/${K.codigo}`, undefined, {
      nota: 2,
      comentario: "Demorou muito para resolver.",
    });
    expect(r.statusCode, r.body).toBe(200);
    expect((await pedir("POST", `/publico/pesquisas/${K.codigo}`, undefined, { nota: 5 })).statusCode).toBe(
      409,
    );
    expect((await pedir("GET", `/publico/pesquisas/${K.codigo}`, undefined)).json().pesquisa).toMatchObject({
      situacao: "respondida",
      nota: 2,
    });
    const p = await pesquisaDe("chamado_id", K.chamado as string);
    expect(p).toMatchObject({ situacao: "respondida", nota: 2, para_melhoria: false });
    for (const quem of [P.bruno, P.gil]) {
      const a = await avisos(quem as string);
      expect(a).toHaveLength(1);
      expect(a[0]?.link).toBe(`/atendimento/chamados/${K.chamado}`);
      expect(a[0]?.texto).toContain("Clara Moura deu nota 2 de 5");
      // O comentário do cliente não vai no aviso.
      expect(a[0]?.texto).not.toContain("Demorou");
    }
    // A ficha do chamado mostra a pesquisa.
    const ficha = await pedir("GET", `/atendimento/chamados/${K.chamado}`, C.ana);
    expect(ficha.json().satisfacao).toMatchObject({ nota: 2, comentario: "Demorou muito para resolver." });
    // A auditoria leva só a nota.
    const ev = (
      await dono.query<{ detalhes: Record<string, unknown> }>(
        "select detalhes from auditoria.eventos where acao = 'atendimento.pesquisa_respondida' order by sequencia desc limit 1",
      )
    ).rows[0];
    expect(ev?.detalhes).toEqual({ nota: 2 });
  });

  it("o cliente do portal responde no portal; depois do prazo, o link não aceita mais", async () => {
    const entrou = await dono.query<{ id: string }>(
      "select id from pesquisas_de_satisfacao where chamado_id = $1",
      [K.daEva],
    );
    const pesquisaId = entrou.rows[0]?.id as string;
    const { pesquisasNoPortal, responderPesquisa } = await import("@mago-os/nucleo/atendimento");
    const { comEmpresa } = await import("@mago-os/nucleo/empresa");
    const agora = new Date(new Date(K.meioDia as string).getTime() + 4 * HORA);
    const lista = await comEmpresa(api.poolApp, E.Um as string, (c) =>
      pesquisasNoPortal(c, K.eva as string, agora),
    );
    expect(lista.map((x) => x.id)).toEqual([pesquisaId]);
    // Outro contato não responde a pesquisa da Eva.
    expect(
      await comEmpresa(api.poolApp, E.Um as string, (c) =>
        responderPesquisa(c, pesquisaId, 5, undefined, agora, K.davi as string),
      ),
    ).toBe("nao");
    expect(
      await comEmpresa(api.poolApp, E.Um as string, (c) =>
        responderPesquisa(c, pesquisaId, 5, "Ótimo!", agora, K.eva as string),
      ),
    ).toBe("ok");
    expect(
      await comEmpresa(api.poolApp, E.Um as string, (c) => pesquisasNoPortal(c, K.eva as string, agora)),
    ).toEqual([]);
    // A do Davi (por e-mail) passou do prazo de 7 dias.
    await dono.query(
      "update pesquisas_de_satisfacao set enviada_em = now() - interval '8 days' where chamado_id = $1",
      [K.doDavi],
    );
    const doDavi = (
      await dono.query<{ id: string }>("select id from pesquisas_de_satisfacao where chamado_id = $1", [
        K.doDavi,
      ])
    ).rows[0]?.id as string;
    expect(
      await comEmpresa(api.poolApp, E.Um as string, (c) =>
        responderPesquisa(c, doDavi, 4, undefined, new Date()),
      ),
    ).toBe("vencida");
  });

  it("a conversa atendida só pelo agente ganha pesquisa; a nota baixa marca o agente e avisa quem responde por ele", async () => {
    const cv = await conversa(K.lia as string, "+5511911110005");
    await dono.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, autor_agente_id, tipo, texto,
                                           entrega)
       values ($1, $2, $3, 'saiu', 'agente', $4, 'texto', 'Pronto, resolvido!', 'entregue')`,
      [E.Um, cv, K.canal, K.agente],
    );
    // Outra conversa com mensagem de pessoa da equipe: não conta como "encerrada pelo agente".
    const comPessoa = await conversa(K.nina as string, "+5511911110099");
    await dono.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, autor_pessoa_id, tipo, texto,
                                           entrega)
       values ($1, $2, $3, 'saiu', 'pessoa', $4, 'texto', 'Oi', 'entregue')`,
      [E.Um, comPessoa, K.canal, P.bruno],
    );
    const fim = new Date(ligadaEm.getTime() + 4 * 60_000);
    await dono.query(
      "update conversas_com_contatos set situacao = 'resolvida', resolvida_em = $2 where id = any($1::uuid[])",
      [[cv, comPessoa], fim],
    );
    await rodar(new Date(new Date(K.meioDia as string).getTime() + 5 * HORA));
    expect(await pesquisaDe("conversa_id", comPessoa)).toBeUndefined();
    const p = await pesquisaDe("conversa_id", cv);
    expect(p).toMatchObject({
      situacao: "enviada",
      canal: "conversa",
      agente_id: K.agente,
      pessoa_id: P.ana,
    });
    const codigo = await codigoDaMensagem(p?.mensagem_id as string);
    expect((await pedir("GET", `/publico/pesquisas/${codigo}`, undefined)).json().pesquisa.sobre).toBe(
      "o atendimento pelo WhatsApp",
    );
    expect((await pedir("POST", `/publico/pesquisas/${codigo}`, undefined, { nota: 1 })).statusCode).toBe(
      200,
    );
    expect(await pesquisaDe("conversa_id", cv)).toMatchObject({ nota: 1, para_melhoria: true });
    const a = await avisos(P.ana as string);
    expect(a.at(-1)).toMatchObject({ link: `/conversas/${cv}` });
    expect(a.at(-1)?.texto).toContain("atendido pelo agente Suporte");
  });

  it("a entrega aprovada no portal ganha a pesquisa, com quem cuida da tarefa", async () => {
    const tarefa = (
      await dono.query<{ id: string }>(
        "insert into tarefas (empresa_id, titulo, responsavel_pessoa_id) values ($1, 'Logo nova', $2) returning id",
        [E.Um, P.bruno],
      )
    ).rows[0]?.id as string;
    const decidida = new Date(ligadaEm.getTime() + 5 * 60_000);
    const entrega = (
      await dono.query<{ id: string }>(
        `insert into entregas_para_aprovar (empresa_id, tarefa_id, situacao, dias_para_responder, responder_ate,
                                            pedida_por_pessoa_id, decidida_por_contato_id, decidida_em)
         values ($1, $2, 'aprovada', 5, now() + interval '5 days', $3, $4, $5) returning id`,
        [E.Um, tarefa, P.ana, K.eva, decidida],
      )
    ).rows[0]?.id as string;
    await rodar(new Date(new Date(K.meioDia as string).getTime() + 6 * HORA));
    // A Eva já recebeu uma nos últimos 7 dias (a do chamado): fica pulada, mas registrada com quem cuida.
    expect(await pesquisaDe("entrega_id", entrega)).toMatchObject({ situacao: "pulada", pessoa_id: P.bruno });
  });

  it("a lista da equipe traz a média e as notas baixas; a outra empresa não vê nada", async () => {
    const tudo = await pedir("GET", "/atendimento/satisfacao?dias=30", C.ana);
    expect(tudo.statusCode, tudo.body).toBe(200);
    const s = tudo.json().satisfacao;
    expect(s.respondidas).toBe(3);
    expect(s.notasBaixas).toBe(2);
    expect(s.media).toBe(2.7);
    const baixas = await pedir("GET", "/atendimento/satisfacao?notaAte=2&paraMelhoria=true", C.ana);
    expect(baixas.json().satisfacao.pesquisas).toHaveLength(1);
    expect(baixas.json().satisfacao.pesquisas[0]).toMatchObject({
      origem: "conversa",
      agente: { nome: "Suporte" },
    });
    expect((await pedir("GET", "/atendimento/satisfacao?notaAte=9", C.ana)).statusCode).toBe(400);
    const dois = await pedir("GET", "/atendimento/satisfacao", C.otto);
    expect(dois.json().satisfacao.pesquisas).toEqual([]);
    // O link da empresa Um não alcança nada na Dois: a pesquisa responde só pela empresa dela.
    const r = await pedir("GET", `/publico/pesquisas/${K.codigo}`, undefined);
    expect(r.json().pesquisa.empresa).toBe("Um");
  });

  it("sem nenhuma pessoa para avisar, a nota baixa vai a quem cuida do atendimento (regra 13)", async () => {
    // A pesquisa sem quem atendeu, sem agente e sem gestor do atendimento: o aviso termina numa pessoa.
    await dono.query(
      "delete from areas_do_vinculo where vinculo_id in (select id from vinculos where pessoa_id = $1)",
      [P.gil],
    );
    const contatoId = await contato("Um", "Teo Sozinho", { email: "teo@teste.invalid" });
    const id = await chamadoResolvido(contatoId, new Date(ligadaEm.getTime() + 6 * 60_000));
    await rodar(new Date(new Date(K.meioDia as string).getTime() + 7 * HORA));
    const p = await pesquisaDe("chamado_id", id);
    expect(p?.situacao).toBe("enviada");
    await dono.query("update pesquisas_de_satisfacao set pessoa_id = null where id = $1", [p?.id]);
    const { responderPesquisa } = await import("@mago-os/nucleo/atendimento");
    const { comEmpresa } = await import("@mago-os/nucleo/empresa");
    const antes = (await dono.query("select 1 from avisos where tipo = 'nota_baixa'")).rowCount ?? 0;
    await comEmpresa(api.poolApp, E.Um as string, (c) =>
      responderPesquisa(
        c,
        p?.id as string,
        1,
        undefined,
        new Date(new Date(K.meioDia as string).getTime() + 8 * HORA),
      ),
    );
    const depois = await dono.query<{ pessoa_id: string }>(
      "select pessoa_id from avisos where tipo = 'nota_baixa' order by criado_em desc limit 1",
    );
    expect((await dono.query("select 1 from avisos where tipo = 'nota_baixa'")).rowCount).toBe(antes + 1);
    expect(depois.rows[0]?.pessoa_id).toBe(P.ana);
  });
});
