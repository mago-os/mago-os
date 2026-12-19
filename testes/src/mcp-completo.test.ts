/**
 * O MCP completo (M12-11, decisão 0129), de ponta a ponta com o cliente MCP oficial: a lista enxuta e a "Todas",
 * "descobrir ações" só com o que o agente pode usar (regra e permissão do responsável), "executar ação" pelo mesmo
 * caminho da chamada direta (regra, aprovação, auditoria e passo), a ação desligada que some e é recusada, e os
 * pedidos de aprovação do próprio agente.
 */
import { FERRAMENTAS_ESSENCIAIS, FERRAMENTAS_MCP } from "@mago-os/contratos";
import { gerarChave } from "@mago-os/nucleo/agentes";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { registrarServidorMcp } from "@mago-os/nucleo/mcp";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";

describe.skipIf(!bancoDisponivel)("MCP completo (M12-11)", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let endereco = "";
  let empresaId = "";
  const agentes: Record<string, string> = {};
  const chaves: Record<string, string> = {};

  async function criarPessoa(nome: string, perfil: "administrador" | "funcionario"): Promise<string> {
    const p = await dono.query<{ id: string }>(
      "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
      [nome, `${nome.toLowerCase()}@teste.invalid`],
    );
    const pessoaId = p.rows[0]?.id as string;
    await dono.query(
      `insert into vinculos (empresa_id, pessoa_id, perfil, situacao, convidado_em, entrou_em)
       values ($1, $2, $3, 'ativo', now(), now())`,
      [empresaId, pessoaId, perfil],
    );
    return pessoaId;
  }

  async function criarAgente(nome: string, responsavelId: string) {
    const a = await dono.query<{ id: string }>(
      "insert into agentes (empresa_id, nome, responsavel_id) values ($1, $2, $3) returning id",
      [empresaId, nome, responsavelId],
    );
    const agenteId = a.rows[0]?.id as string;
    const nova = gerarChave();
    await dono.query(
      `insert into chaves_de_agente (empresa_id, agente_id, nome, prefixo, resumo, criada_por)
       values ($1, $2, 'teste', $3, $4, $5)`,
      [empresaId, agenteId, nova.prefixo, nova.resumo, responsavelId],
    );
    agentes[nome] = agenteId;
    chaves[nome] = nova.chave;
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

  const regra = (agente: string, acao: string, modo: string) =>
    dono.query(
      `insert into regras_de_agente (empresa_id, agente_id, acao, modo) values ($1, $2, $3, $4)
       on conflict (agente_id, acao) do update set modo = excluded.modo`,
      [empresaId, agentes[agente], acao, modo],
    );

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    poolApp = new pg.Pool({ connectionString: banco.urlApp });
    const e = await dono.query<{ id: string }>("insert into empresas (nome) values ('Um') returning id");
    empresaId = e.rows[0]?.id as string;
    const ana = await criarPessoa("Ana", "administrador");
    const bia = await criarPessoa("Bia", "funcionario");
    // Hermes responde à administradora; o Ajudante, a uma funcionária (sem financeiro nem atendimento).
    await criarAgente("Hermes", ana);
    await criarAgente("Ajudante", bia);
    app = Fastify();
    registrarServidorMcp(app, { poolApp, urlPublica: SITE, carteiro: { async enviarLinkDeSenha() {} } });
    endereco = await app.listen({ port: 0, host: "127.0.0.1" });
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it('o agente novo vê só as essenciais; em "Todas", vê todas; qualquer ferramenta responde pelo nome', async () => {
    const cliente = await conectar("Hermes");
    const enxuta = (await cliente.listTools()).tools.map((t) => t.name);
    const essenciais = FERRAMENTAS_ESSENCIAIS as readonly string[];
    expect(enxuta).toEqual(FERRAMENTAS_MCP.map((f) => f.nome).filter((n) => essenciais.includes(n)));
    expect(enxuta).toHaveLength(22); // 20 da M12-11 e 2 da M12-12.
    // Fora da lista, mas pelo nome: funciona igual.
    const contatos = await chamar(cliente, "listar_contatos");
    expect(contatos.isError).toBeFalsy();

    await dono.query("update agentes set lista_de_ferramentas = 'todas' where id = $1", [agentes.Hermes]);
    const todas = (await cliente.listTools()).tools.map((t) => t.name);
    expect(todas).toHaveLength(FERRAMENTAS_MCP.length);
    await dono.query("update agentes set lista_de_ferramentas = 'essenciais' where id = $1", [
      agentes.Hermes,
    ]);
    await cliente.close();
  });

  it("descobrir_acoes: sem área, as áreas com quantas ações; com área, as ações com o modo e o formato", async () => {
    const cliente = await conectar("Hermes");
    const areas = (await chamar(cliente, "descobrir_acoes")).structuredContent?.areas as {
      area: string;
      nome: string;
      acoes: number;
    }[];
    expect(areas.map((a) => a.area)).toEqual(expect.arrayContaining(["tarefas", "contatos", "financeiro"]));
    expect(areas.every((a) => a.acoes > 0 && a.nome.length > 0)).toBe(true);
    const doFinanceiro = (await chamar(cliente, "descobrir_acoes", { area: "financeiro" })).structuredContent
      ?.acoes as { nome: string; modo: string; entrada: { type: string }; descricao: string }[];
    expect(doFinanceiro.map((a) => a.nome)).toContain("lancar_despesa");
    const lancar = doFinanceiro.find((a) => a.nome === "lancar_despesa");
    expect(lancar?.entrada.type).toBe("object");
    expect(lancar?.descricao.length).toBeGreaterThan(20);
    expect(["executa", "executa_nas_dele", "pede_aprovacao"]).toContain(lancar?.modo);
    // A descoberta e a execução não aparecem como ações.
    const geral = (await chamar(cliente, "descobrir_acoes", { area: "geral" })).structuredContent?.acoes as {
      nome: string;
    }[];
    expect(geral.map((a) => a.nome)).not.toContain("executar_acao");
    expect(geral.map((a) => a.nome)).not.toContain("descobrir_acoes");
    await cliente.close();
  });

  it("o responsável sem a permissão do módulo: a ação não aparece e é recusada pelo executar_acao", async () => {
    const cliente = await conectar("Ajudante");
    const areas = (await chamar(cliente, "descobrir_acoes")).structuredContent?.areas as { area: string }[];
    expect(areas.map((a) => a.area)).not.toContain("financeiro");
    expect(areas.map((a) => a.area)).toContain("tarefas");
    const financeiro = await chamar(cliente, "descobrir_acoes", { area: "financeiro" });
    expect(financeiro.structuredContent?.acoes).toEqual([]);
    const tentou = await chamar(cliente, "executar_acao", {
      acao: "listar_lancamentos",
      entrada: {},
    });
    expect(tentou.isError).toBe(true);
    expect(tentou.content[0]?.text).toContain("não está liberada para você");
    const ev = await dono.query<{ detalhes: Record<string, unknown> }>(
      `select detalhes from auditoria.eventos
        where acao = 'agente.bloqueado' and ator->>'agenteId' = $1 order by sequencia desc limit 1`,
      [agentes.Ajudante],
    );
    expect(ev.rows[0]?.detalhes).toMatchObject({ acao: "listar_lancamentos", via: "executar_acao" });
    await cliente.close();
  });

  it("a ação desligada (Bloqueado) some do que o agente descobre e é recusada pelo nome e pelo executar_acao", async () => {
    await regra("Hermes", "listar_contatos", "bloqueado");
    const cliente = await conectar("Hermes");
    const contatos = (await chamar(cliente, "descobrir_acoes", { area: "contatos" })).structuredContent
      ?.acoes as { nome: string }[];
    expect(contatos.map((a) => a.nome)).not.toContain("listar_contatos");
    expect(contatos.map((a) => a.nome)).toContain("ver_contato");
    const peloExecutar = await chamar(cliente, "executar_acao", { acao: "listar_contatos", entrada: {} });
    expect(peloExecutar.isError).toBe(true);
    expect(peloExecutar.content[0]?.text).toContain("não está liberada");
    const direto = await chamar(cliente, "listar_contatos");
    expect(direto.isError).toBe(true);
    expect(direto.content[0]?.text).toContain("bloqueada pela regra");
    await dono.query("delete from regras_de_agente where agente_id = $1 and acao = 'listar_contatos'", [
      agentes.Hermes,
    ]);
    await cliente.close();
  });

  it("executar_acao faz o mesmo que a chamada direta, com a auditoria e o passo marcados", async () => {
    const t = await dono.query<{ id: string }>(
      "insert into tarefas (empresa_id, titulo, responsavel_agente_id) values ($1, 'Rever a proposta', $2) returning id",
      [empresaId, agentes.Hermes],
    );
    const tarefaId = t.rows[0]?.id as string;
    const cliente = await conectar("Hermes");
    const pegou = await chamar(cliente, "executar_acao", { acao: "pegar_tarefa", entrada: { tarefaId } });
    expect(pegou.structuredContent).toMatchObject({ status: "em_andamento" });
    const comentou = await chamar(cliente, "executar_acao", {
      acao: "comentar",
      entrada: { tarefaId, texto: "Começando pela parte de preços." },
    });
    expect(comentou.structuredContent).toMatchObject({ autor: { tipo: "agente", agenteId: agentes.Hermes } });
    // A entrada fora do formato da ação é recusada como na chamada direta.
    const errada = await chamar(cliente, "executar_acao", { acao: "comentar", entrada: { tarefaId } });
    expect(errada.isError).toBe(true);
    expect(errada.content[0]?.text).toContain("Entrada fora do formato");

    const ev = await dono.query<{ acao: string; detalhes: Record<string, unknown> }>(
      "select acao, detalhes from auditoria.eventos where alvo->>'id' = $1 order by sequencia",
      [tarefaId],
    );
    expect(ev.rows.map((l) => l.acao)).toEqual(["tarefa.pegou", "tarefa.comentou"]);
    expect(ev.rows.every((l) => l.detalhes.via === "executar_acao")).toBe(true);
    const passos = await dono.query<{ ferramenta: string; texto: string | null }>(
      "select ferramenta, texto from passos_de_execucao where tarefa_id = $1 order by criado_em",
      [tarefaId],
    );
    expect(passos.rows.map((p) => p.ferramenta)).toEqual(["pegar_tarefa", "comentar"]);
    expect(passos.rows.every((p) => p.texto === "Pelo executar_acao.")).toBe(true);
    await cliente.close();
  });

  it("pelo executar_acao, a ação que pede aprovação vira pedido, e minhas_aprovacoes mostra só os dele", async () => {
    await regra("Hermes", "criar_contato", "pede_aprovacao");
    const cliente = await conectar("Hermes");
    const pediu = await chamar(cliente, "executar_acao", {
      acao: "criar_contato",
      entrada: { tipo: "pessoa", nome: "Carla Souza" },
    });
    expect(pediu.isError).toBe(true);
    expect(pediu.content[0]?.text).toContain("precisa de aprovação");
    const aprovacoes = (await chamar(cliente, "minhas_aprovacoes")).structuredContent?.aprovacoes as {
      acao: string;
      situacao: string;
      resultado: unknown;
    }[];
    expect(aprovacoes).toHaveLength(1);
    expect(aprovacoes[0]).toMatchObject({ acao: "criar_contato", situacao: "pendente", resultado: null });
    const soAprovadas = await chamar(cliente, "minhas_aprovacoes", { situacao: "aprovada" });
    expect(soAprovadas.structuredContent?.aprovacoes).toEqual([]);
    await cliente.close();

    const outro = await conectar("Ajudante");
    const deles = await chamar(outro, "minhas_aprovacoes");
    expect(deles.structuredContent?.aprovacoes).toEqual([]);
    await outro.close();
  });

  it("executar_acao não roda a si mesma nem a descoberta, e recusa a ação desconhecida", async () => {
    const cliente = await conectar("Hermes");
    const asi = await chamar(cliente, "executar_acao", {
      acao: "executar_acao",
      entrada: { acao: "minhas_tarefas", entrada: {} },
    });
    expect(asi.isError).toBe(true);
    expect(asi.content[0]?.text).toContain("Chame executar_acao direto");
    const nenhuma = await chamar(cliente, "executar_acao", { acao: "apagar_tudo", entrada: {} });
    expect(nenhuma.isError).toBe(true);
    expect(nenhuma.content[0]?.text).toContain("Ação desconhecida");
    // Uma essencial também roda pelo executar_acao.
    const tarefas = await chamar(cliente, "executar_acao", { acao: "minhas_tarefas", entrada: {} });
    expect(tarefas.isError).toBeFalsy();
    await cliente.close();
  });
});
