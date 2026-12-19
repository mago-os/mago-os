/**
 * Limite de leitura por agente, custo informado e sessão que continua (M12-12, decisão 0130), com o cliente MCP
 * oficial e as rotas de verdade: o limite fixo e o por um tempo (que volta sozinho ao fixo), a pausa ao passar com o
 * aviso para a responsável e os administradores, Liberar (retoma e zera a hora) e Revogar a chave; o custo informado na
 * tarefa, no projeto e no painel, fora do total e dos tetos, e os valores recusados; a sessão por tarefa e por conversa,
 * só para o próprio agente, sem vazar entre empresas, apagada com a tarefa e depois de 30 dias sem uso.
 */
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { gerarChave, registrarRotasDosAgentes } from "@mago-os/nucleo/agentes";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { registrarRotasDosCustos } from "@mago-os/nucleo/custos";
import { registrarServidorMcp } from "@mago-os/nucleo/mcp";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const OUTRA = "00000000-0000-7000-8000-0000000000c3";

describe.skipIf(!bancoDisponivel)("limite de leitura, custo informado e sessão (M12-12)", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let endereco = "";
  let empresaId = "";
  let ip = 0;
  const ids: Record<string, string> = {};
  const chaves: Record<string, string> = {};
  const chaveIds: Record<string, string> = {};

  async function criarPessoa(nome: string, email: string, perfil: string, empresa = empresaId) {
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

  async function criarAgente(nome: string, responsavelId: string, empresa = empresaId) {
    const a = await dono.query<{ id: string }>(
      "insert into agentes (empresa_id, nome, responsavel_id, situacao) values ($1, $2, $3, 'ativo') returning id",
      [empresa, nome, responsavelId],
    );
    const agenteId = a.rows[0]?.id as string;
    const nova = gerarChave();
    const k = await dono.query<{ id: string }>(
      `insert into chaves_de_agente (empresa_id, agente_id, nome, prefixo, resumo, criada_por)
       values ($1, $2, 'Mac', $3, $4, $5) returning id`,
      [empresa, agenteId, nova.prefixo, nova.resumo, responsavelId],
    );
    ids[nome] = agenteId;
    chaves[nome] = nova.chave;
    chaveIds[nome] = k.rows[0]?.id as string;
  }

  const cookies: Record<string, string> = {};
  async function como(email: string): Promise<string> {
    if (cookies[email]) return cookies[email];
    ip += 1;
    const r = await app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.23.${ip}` },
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

  function pedir(metodo: "GET" | "POST", url: string, cookie: string, corpo?: unknown) {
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

  async function conectar(nome: string): Promise<Client> {
    const cliente = new Client({ name: "teste", version: "1.0.0" });
    const transporte = new StreamableHTTPClientTransport(new URL(`${endereco}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${chaves[nome]}` } },
    });
    await cliente.connect(transporte);
    return cliente;
  }
  type Resposta = {
    isError?: boolean;
    structuredContent?: Record<string, unknown>;
    content: { text: string }[];
  };
  const chamar = async (cliente: Client, nome: string, args: Record<string, unknown> = {}) =>
    (await cliente.callTool({ name: nome, arguments: args })) as unknown as Resposta;
  const texto = (r: Resposta) => r.content.map((c) => c.text).join(" ");

  /** Põe a contagem da hora do agente direto no banco (sem chamar o MCP centenas de vezes). */
  const jaLeu = (agente: string, quantos: number) =>
    dono.query(
      `insert into contadores_de_agente (empresa_id, agente_id, chave_id, janela, inicio, valor)
       values ($1, $2, null, 'leituras_hora', date_trunc('hour', now()), $3)
       on conflict (agente_id, chave_id, janela, inicio) do update set valor = excluded.valor`,
      [empresaId, ids[agente], quantos],
    );
  const situacao = async (agente: string) =>
    (
      await dono.query<{ situacao: string; pausado_por_limite: string | null }>(
        "select situacao, pausado_por_limite from agentes where id = $1",
        [ids[agente]],
      )
    ).rows[0];

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    empresaId = (await dono.query<{ id: string }>("insert into empresas (nome) values ('Um') returning id"))
      .rows[0]?.id as string;
    await dono.query("insert into empresas (id, nome) values ($1, 'Outra Empresa')", [OUTRA]);
    ids.ana = await criarPessoa("Ana Admin", "ana@teste.invalid", "administrador");
    ids.caio = await criarPessoa("Caio Admin", "caio@teste.invalid", "administrador");
    ids.bia = await criarPessoa("Bia Func", "bia@teste.invalid", "funcionario");
    ids.flora = await criarPessoa("Flora Func", "flora@teste.invalid", "funcionario");
    ids.otto = await criarPessoa("Otto Outra", "otto@teste.invalid", "administrador", OUTRA);
    // O Robô responde à Bia (funcionária, sem editar agentes); o Hermes e o Claude, à Ana.
    await criarAgente("Robô", ids.bia);
    await criarAgente("Hermes", ids.ana);
    await criarAgente("Claude", ids.ana);
    await criarAgente("Estrangeiro", ids.otto, OUTRA);

    poolAcesso = criarPoolDoLogin(banco.urlAcesso);
    poolApp = new pg.Pool({ connectionString: banco.urlApp, max: 6 });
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
    registrarRotasDosAgentes(app, { verificador, poolApp, carteiro, urlPublica: SITE } as Parameters<
      typeof registrarRotasDosAgentes
    >[1]);
    registrarRotasDosCustos(app, verificador, poolApp);
    registrarServidorMcp(app, {
      poolApp,
      urlPublica: SITE,
      carteiro,
      limites: { pedidosPorMinuto: 1000, leiturasPorHora: 500 },
    });
    endereco = await app.listen({ port: 0, host: "127.0.0.1" });
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("o limite do agente: o administrador muda; fora de 50 a 50.000 ou por mais de 7 dias é recusado", async () => {
    const ana = await como("ana@teste.invalid");
    const url = `/agentes/${ids.Robô}/limite-de-leitura`;
    const antes = await pedir("GET", url, ana);
    expect(antes.statusCode, antes.body).toBe(200);
    expect(antes.json()).toMatchObject({
      padrao: 500,
      fixo: null,
      temporario: null,
      valendo: 500,
      pausa: null,
    });

    const salvo = await pedir("POST", url, ana, { fixo: 50, temporario: null });
    expect(salvo.statusCode, salvo.body).toBe(200);
    expect(salvo.json()).toMatchObject({ fixo: 50, valendo: 50 });

    expect((await pedir("POST", url, ana, { fixo: 10, temporario: null })).statusCode).toBe(400);
    const oitoDias = new Date(Date.now() + 8 * 24 * 3600_000).toISOString();
    expect(
      (await pedir("POST", url, ana, { fixo: 50, temporario: { valor: 80, ate: oitoDias } })).statusCode,
    ).toBe(400);
    const passado = new Date(Date.now() - 60_000).toISOString();
    expect(
      (await pedir("POST", url, ana, { fixo: 50, temporario: { valor: 80, ate: passado } })).statusCode,
    ).toBe(400);
    // A funcionária responsável vê, mas não muda (mudar é de quem edita agentes).
    const bia = await como("bia@teste.invalid");
    expect((await pedir("GET", url, bia)).json()).toMatchObject({ valendo: 50, podeLiberar: true });
    expect((await pedir("POST", url, bia, { fixo: 60, temporario: null })).statusCode).toBe(403);
    // Agente de outra empresa: não existe aqui.
    expect((await pedir("GET", `/agentes/${ids.Estrangeiro}/limite-de-leitura`, ana)).statusCode).toBe(404);
  });

  it("ao passar do limite dele, o agente é pausado e a responsável e os administradores são avisados na hora", async () => {
    const cliente = await conectar("Robô");
    await jaLeu("Robô", 49);
    expect((await chamar(cliente, "minhas_tarefas")).isError).toBeFalsy(); // 50: ainda cabe.
    const passou = await chamar(cliente, "minhas_tarefas"); // 51: passou.
    expect(passou.isError).toBe(true);
    expect(texto(passou)).toContain("limite de leitura");
    expect(await situacao("Robô")).toEqual({ situacao: "pausado", pausado_por_limite: "leituras" });
    const avisos = await dono.query<{ pessoa_id: string; texto: string }>(
      "select pessoa_id, texto from avisos where tipo = 'agente_passou_do_limite' order by pessoa_id",
    );
    expect(avisos.rows.map((a) => a.pessoa_id).sort()).toEqual([ids.ana, ids.bia, ids.caio].sort());
    expect(avisos.rows.every((a) => a.texto.includes("Robô"))).toBe(true);
    await cliente.close().catch(() => {});

    // O quadro da pausa, com a chave que estava em uso.
    const bia = await como("bia@teste.invalid");
    const limite = (await pedir("GET", `/agentes/${ids.Robô}/limite-de-leitura`, bia)).json();
    expect(limite.pausa).toMatchObject({ motivo: "leituras", chave: { id: chaveIds.Robô, revogada: false } });
    expect(limite.lidasNaHora).toBe(51);
  });

  it("Liberar: a responsável libera (retoma e zera a hora); quem não edita nem é responsável, não", async () => {
    const flora = await como("flora@teste.invalid");
    expect((await pedir("GET", `/agentes/${ids.Robô}/limite-de-leitura`, flora)).json().podeLiberar).toBe(
      false,
    );
    expect((await pedir("POST", `/agentes/${ids.Robô}/liberar`, flora)).statusCode).toBe(403);

    const bia = await como("bia@teste.invalid");
    const liberado = await pedir("POST", `/agentes/${ids.Robô}/liberar`, bia);
    expect(liberado.statusCode, liberado.body).toBe(200);
    expect(liberado.json()).toMatchObject({ pausa: null, lidasNaHora: 0 });
    expect(await situacao("Robô")).toEqual({ situacao: "ativo", pausado_por_limite: null });
    const audit = await dono.query("select 1 from auditoria.eventos where acao = 'agente.liberou_do_limite'");
    expect(audit.rowCount).toBe(1);
    // A contagem começou do zero: a leitura seguinte passa.
    const cliente = await conectar("Robô");
    expect((await chamar(cliente, "minhas_tarefas")).isError).toBeFalsy();
    await cliente.close();
    // Não está mais pausado: liberar de novo não faz sentido.
    expect((await pedir("POST", `/agentes/${ids.Robô}/liberar`, bia)).statusCode).toBe(409);
  });

  it("o limite por um tempo vale até o fim e volta sozinho ao fixo; Revogar a chave deixa o agente pausado", async () => {
    const ana = await como("ana@teste.invalid");
    const url = `/agentes/${ids.Robô}/limite-de-leitura`;
    const ate = new Date(Date.now() + 3600_000).toISOString();
    const r = await pedir("POST", url, ana, { fixo: 50, temporario: { valor: 80, ate } });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ valendo: 80, temporario: { valor: 80 } });

    const cliente = await conectar("Robô");
    await jaLeu("Robô", 70);
    expect((await chamar(cliente, "minhas_tarefas")).isError).toBeFalsy(); // 71 de 80.
    // O fim chegou: volta ao fixo (50) sem ninguém mexer.
    await dono.query(
      "update agentes set leituras_temporario_ate = now() - interval '1 minute' where id = $1",
      [ids.Robô],
    );
    expect((await pedir("GET", url, ana)).json()).toMatchObject({ valendo: 50, temporario: null });
    expect((await chamar(cliente, "minhas_tarefas")).isError).toBe(true); // 72 de 50: pausa.
    await cliente.close().catch(() => {});

    // A outra empresa não acha o agente daqui, nem para liberar nem para revogar.
    const otto = await como("otto@teste.invalid");
    expect((await pedir("POST", `/agentes/${ids.Robô}/liberar`, otto)).statusCode).toBe(404);
    expect((await pedir("POST", `/agentes/${ids.Robô}/revogar-chave-da-pausa`, otto)).statusCode).toBe(404);

    const bia = await como("bia@teste.invalid");
    const revogada = await pedir("POST", `/agentes/${ids.Robô}/revogar-chave-da-pausa`, bia);
    expect(revogada.statusCode, revogada.body).toBe(200);
    expect(revogada.json().pausa).toMatchObject({ chave: { id: chaveIds.Robô, revogada: true } });
    expect((await situacao("Robô"))?.situacao).toBe("pausado");
    const chave = await dono.query<{ revogada_em: Date | null }>(
      "select revogada_em from chaves_de_agente where id = $1",
      [chaveIds.Robô],
    );
    expect(chave.rows[0]?.revogada_em).not.toBeNull();
    expect((await pedir("POST", `/agentes/${ids.Robô}/revogar-chave-da-pausa`, bia)).statusCode).toBe(409);
    // A chave revogada não entra mais.
    const pedido = await fetch(`${endereco}/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${chaves.Robô}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(pedido.status).toBe(401);
  });

  it("informar_custo: entra na tarefa, no projeto e no painel, fora do total e dos tetos; só na tarefa dele", async () => {
    const espaco = await dono.query<{ id: string }>(
      "insert into espacos (empresa_id, nome) values ($1, 'Operações') returning id",
      [empresaId],
    );
    ids.projeto = (
      await dono.query<{ id: string }>(
        "insert into projetos (empresa_id, espaco_id, nome, diretor_id) values ($1, $2, 'Site novo', $3) returning id",
        [empresaId, espaco.rows[0]?.id, ids.ana],
      )
    ).rows[0]?.id as string;
    await dono.query("insert into listas (empresa_id, projeto_id, nome) values ($1, $2, 'Geral')", [
      empresaId,
      ids.projeto,
    ]);
    await dono.query(
      `insert into status_de_projeto (empresa_id, projeto_id, nome, cor, tipo, ordem)
       values ($1, $2, 'A fazer', '#888888', 'a_fazer', 0), ($1, $2, 'Em andamento', '#3366cc', 'em_andamento', 1),
              ($1, $2, 'Concluída', '#22aa55', 'concluida', 2)`,
      [empresaId, ids.projeto],
    );
    ids.tarefa = (
      await dono.query<{ id: string }>(
        `insert into tarefas (empresa_id, titulo, responsavel_agente_id, projeto_id)
         values ($1, 'Montar a página', $2, $3) returning id`,
        [empresaId, ids.Hermes, ids.projeto],
      )
    ).rows[0]?.id as string;
    ids.daAna = (
      await dono.query<{ id: string }>(
        "insert into tarefas (empresa_id, titulo, criada_por_pessoa_id) values ($1, 'Da Ana', $2) returning id",
        [empresaId, ids.ana],
      )
    ).rows[0]?.id as string;
    // Um agente interno trabalhou na mesma tarefa: US$ 2 pela execução.
    const interno = await dono.query<{ id: string }>(
      `insert into agentes (empresa_id, nome, tipo, papel, responsavel_id)
       values ($1, 'Coordenador', 'interno', 'coordenador', $2) returning id`,
      [empresaId, ids.ana],
    );
    const execucao = await dono.query<{ id: string }>(
      `insert into execucoes_de_agente (empresa_id, agente_id, pedido_por, origem, tarefa_id)
       values ($1, $2, $3, 'tarefa', $4) returning id`,
      [empresaId, interno.rows[0]?.id, ids.ana, ids.tarefa],
    );
    await dono.query(
      `insert into consumo_de_ia (empresa_id, execucao_id, agente_id, modelo, tokens_entrada, custo_micros)
       values ($1, $2, $3, 'claude-sonnet-4-5', 100, 2000000)`,
      [empresaId, execucao.rows[0]?.id, interno.rows[0]?.id],
    );

    const cliente = await conectar("Hermes");
    // Pelo preço de referência: 1000 de entrada e 500 de saída no Sonnet = US$ 0,0105.
    const porReferencia = await chamar(cliente, "informar_custo", {
      tarefaId: ids.tarefa,
      modelo: "claude-sonnet-4-5",
      tokens: { entrada: 1000, saida: 500 },
    });
    expect(porReferencia.isError, texto(porReferencia)).toBeFalsy();
    expect(porReferencia.structuredContent).toEqual({ custoEmDolares: 0.0105, semPreco: false });
    // Com o valor dele.
    const comValor = await chamar(cliente, "informar_custo", {
      tarefaId: ids.tarefa,
      modelo: "gpt-5",
      tokens: { entrada: 10, saida: 10, cache: 5 },
      valorEmDolares: 1.5,
    });
    expect(comValor.structuredContent).toEqual({ custoEmDolares: 1.5, semPreco: false });
    // Modelo sem preço e sem valor: o maior preço, marcado.
    const semPreco = await chamar(cliente, "informar_custo", {
      tarefaId: ids.tarefa,
      modelo: "modelo-desconhecido",
      tokens: { entrada: 1, saida: 0 },
    });
    expect(semPreco.structuredContent?.semPreco).toBe(true);

    // Recusados: valor alto, tokens demais, tarefa que não é dele.
    const caro = await chamar(cliente, "informar_custo", {
      tarefaId: ids.tarefa,
      modelo: "gpt-5",
      tokens: { entrada: 1, saida: 1 },
      valorEmDolares: 101,
    });
    expect(caro.isError).toBe(true);
    const muitos = await chamar(cliente, "informar_custo", {
      tarefaId: ids.tarefa,
      modelo: "gpt-5",
      tokens: { entrada: 30_000_000, saida: 30_000_000 },
    });
    expect(muitos.isError).toBe(true);
    expect(texto(muitos)).toContain("50 milhões");
    const alheia = await chamar(cliente, "informar_custo", {
      tarefaId: ids.daAna,
      modelo: "gpt-5",
      tokens: { entrada: 1, saida: 1 },
    });
    expect(alheia.isError).toBe(true);
    expect(texto(alheia)).toContain("não encontrada");
    await cliente.close();

    const ana = await como("ana@teste.invalid");
    const daTarefa = await pedir("GET", `/tarefas/${ids.tarefa}/custo-de-ia`, ana);
    expect(daTarefa.statusCode, daTarefa.body).toBe(200);
    const informado = daTarefa.json().informado.custo as number;
    expect(informado).toBeGreaterThan(1_510_500);
    expect(daTarefa.json()).toMatchObject({ internos: { custo: 2_000_000 }, semPreco: true });
    const doProjeto = await pedir("GET", `/projetos/${ids.projeto}/custo-de-ia`, ana);
    expect(doProjeto.json()).toEqual(daTarefa.json());

    // No painel: num bloco próprio, fora do total (que é só o dos internos).
    const painel = (await pedir("GET", "/custos", ana)).json();
    expect(painel.total.custo).toBe(2_000_000);
    expect(painel.informado.total.custo).toBe(informado);
    expect(painel.informado.porAgente).toEqual([
      expect.objectContaining({
        agenteId: ids.Hermes,
        nome: "Hermes",
        mes: expect.objectContaining({ custo: informado }),
      }),
    ]);
    expect(painel.porDia.reduce((t: number, d: { custo: number }) => t + d.custo, 0)).toBe(2_000_000);

    // Quem não vê os custos não vê o custo da tarefa; a outra empresa não acha.
    expect(
      (await pedir("GET", `/tarefas/${ids.tarefa}/custo-de-ia`, await como("bia@teste.invalid"))).statusCode,
    ).toBe(403);
    expect(
      (await pedir("GET", `/tarefas/${ids.tarefa}/custo-de-ia`, await como("otto@teste.invalid"))).statusCode,
    ).toBe(404);
  });

  it("guardar_sessao: volta só para o próprio agente, por tarefa e por conversa, e some com a tarefa e com o tempo", async () => {
    const hermes = await conectar("Hermes");
    const guardou = await chamar(hermes, "guardar_sessao", { tarefaId: ids.tarefa, sessao: "sessao-1:abc" });
    expect(guardou.structuredContent).toEqual({ guardada: true });
    expect(
      (await chamar(hermes, "ver_tarefa", { tarefaId: ids.tarefa })).structuredContent?.sessaoDoAgente,
    ).toBe("sessao-1:abc");
    // Uma nova substitui a anterior.
    await chamar(hermes, "guardar_sessao", { tarefaId: ids.tarefa, sessao: "sessao-2.def" });
    expect(
      (await chamar(hermes, "ver_tarefa", { tarefaId: ids.tarefa })).structuredContent?.sessaoDoAgente,
    ).toBe("sessao-2.def");
    // As duas, nenhuma, ou um formato estranho: recusado.
    expect((await chamar(hermes, "guardar_sessao", { sessao: "x" })).isError).toBe(true);
    expect(
      (await chamar(hermes, "guardar_sessao", { tarefaId: ids.tarefa, sessao: "tem espaço" })).isError,
    ).toBe(true);
    // A tarefa de outra pessoa: não alcança.
    expect((await chamar(hermes, "guardar_sessao", { tarefaId: ids.daAna, sessao: "x" })).isError).toBe(true);

    // Conversa: os dois agentes da Ana alcançam; cada um vê só a sua sessão.
    const canal = await dono.query<{ id: string }>(
      "insert into canais_de_contato (empresa_id, nome, provedor, criado_por) values ($1, 'WhatsApp', 'evolution', $2) returning id",
      [empresaId, ids.ana],
    );
    const contato = await dono.query<{ id: string }>(
      "insert into contatos (empresa_id, nome, tipo, responsavel_id, criado_por) values ($1, 'Maria', 'pessoa', $2, $2) returning id",
      [empresaId, ids.ana],
    );
    ids.conversa = (
      await dono.query<{ id: string }>(
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, dono_id, situacao)
         values ($1, $2, $3, '5511900000012', $4, 'aberta') returning id`,
        [empresaId, canal.rows[0]?.id, contato.rows[0]?.id, ids.ana],
      )
    ).rows[0]?.id as string;
    await chamar(hermes, "guardar_sessao", { conversaId: ids.conversa, sessao: "conversa-hermes" });
    const claude = await conectar("Claude");
    const vistaPeloClaude = await chamar(claude, "ver_conversa", { conversaId: ids.conversa });
    expect(vistaPeloClaude.isError, texto(vistaPeloClaude)).toBeFalsy();
    expect(vistaPeloClaude.structuredContent?.sessaoDoAgente).toBeUndefined();
    expect(
      (await chamar(hermes, "ver_conversa", { conversaId: ids.conversa })).structuredContent?.sessaoDoAgente,
    ).toBe("conversa-hermes");

    // A outra empresa não alcança a tarefa nem a conversa daqui.
    const estrangeiro = await conectar("Estrangeiro");
    expect((await chamar(estrangeiro, "guardar_sessao", { tarefaId: ids.tarefa, sessao: "x" })).isError).toBe(
      true,
    );
    expect(
      (await chamar(estrangeiro, "guardar_sessao", { conversaId: ids.conversa, sessao: "x" })).isError,
    ).toBe(true);
    const daOutra = await dono.query("select 1 from sessoes_de_agente where empresa_id = $1", [OUTRA]);
    expect(daOutra.rowCount).toBe(0);
    await Promise.all([hermes.close(), claude.close(), estrangeiro.close()]);

    // Some depois de 30 dias sem uso (a limpeza dos contadores apaga) e com a tarefa.
    await dono.query(
      "update sessoes_de_agente set usada_em = now() - interval '31 days' where conversa_id = $1",
      [ids.conversa],
    );
    await poolApp.query("select limpar_contadores_de_agente()");
    expect(
      (await dono.query("select 1 from sessoes_de_agente where conversa_id = $1", [ids.conversa])).rowCount,
    ).toBe(0);
    await dono.query("delete from tarefas where id = $1", [ids.tarefa]);
    expect(
      (await dono.query("select 1 from sessoes_de_agente where tarefa_id = $1", [ids.tarefa])).rowCount,
    ).toBe(0);
    // O custo informado fica no painel, sem a tarefa.
    const custo = await dono.query("select 1 from consumo_de_ia where informado and tarefa_id is null");
    expect(custo.rowCount).toBe(3);
  });
});
