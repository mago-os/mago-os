/**
 * Área de testes do agente (M12-08, decisão 0126), com um modelo falso roteirizado (sem custo de verdade): só quem
 * pode editar o agente ou é o responsável testa; a ação que muda dados não grava nada e fica marcada como simulada;
 * o rascunho de instruções vale só na conversa de teste; no atendimento, o cliente é fictício e nenhuma mensagem sai;
 * o custo entra no agente; o caso de prova nasce com um clique; apagar o teste não apaga o custo; e a outra empresa
 * não vê nada.
 */
import { randomBytes } from "node:crypto";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { registrarRotasDosAgentes } from "@mago-os/nucleo/agentes";
import { type OpcoesDoMotor, registrarRotasDosTestes, rodarExecucao } from "@mago-os/nucleo/agentes-internos";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import {
  criarCofre,
  modelosFalsos,
  type PedidoAoModelo,
  provedoresFalsos,
  registrarRotasDasContasDeIa,
} from "@mago-os/nucleo/contas-de-ia";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { montarInstrucoes } from "@mago-os/nucleo/instrucoes";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const OUTRA = "00000000-0000-7000-8000-0000000000e8";
const CHAVE = "sk-ant-api03-chave-dos-testes-Te01";

describe.skipIf(!bancoDisponivel)("área de testes do agente", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let empresaId: string;
  let ip = 0;
  const fila: { empresaId: string; execucaoId: string }[] = [];
  const ids: Record<string, string> = {};
  let roteiro: Parameters<typeof modelosFalsos>[0] = [];
  const pedidos: PedidoAoModelo[] = [];
  let motor: OpcoesDoMotor;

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
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.21.${ip}` },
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

  async function rodarFila() {
    while (fila.length > 0) {
      const t = fila.shift() as { empresaId: string; execucaoId: string };
      await rodarExecucao(motor, t.empresaId, t.execucaoId);
    }
  }

  const contar = async (tabela: string) =>
    Number((await dono.query<{ n: string }>(`select count(*)::text as n from ${tabela}`)).rows[0]?.n);

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    empresaId = (
      await dono.query<{ id: string }>("insert into empresas (nome) values ('Empresa Um') returning id")
    ).rows[0]?.id as string;
    await dono.query("insert into empresas (id, nome) values ($1, 'Outra Empresa')", [OUTRA]);
    ids.ana = await criarPessoa("Ana Admin", "ana@teste.invalid", "administrador");
    ids.flora = await criarPessoa("Flora Func", "flora@teste.invalid", "funcionario");
    ids.otto = await criarPessoa("Otto Outra", "otto@teste.invalid", "administrador", OUTRA);

    poolAcesso = criarPoolDoLogin(banco.urlAcesso);
    poolApp = new pg.Pool({ connectionString: banco.urlApp, max: 4 });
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
    const acordar = (empresa: string, execucaoId: string) => fila.push({ empresaId: empresa, execucaoId });
    registrarRotasDosAgentes(app, { verificador, poolApp, carteiro, urlPublica: SITE, acordar } as Parameters<
      typeof registrarRotasDosAgentes
    >[1]);
    const cofre = criarCofre({ atual: { versao: 1, chave: randomBytes(32) }, anteriores: [] });
    registrarRotasDasContasDeIa(app, {
      verificador,
      poolApp,
      cofre,
      provedores: provedoresFalsos({ [CHAVE]: ["modelo-bom", "modelo-novo"] }),
      ambiente: "teste",
    });
    registrarRotasDosTestes(app, { verificador, poolApp, acordar });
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
    };
    await app.ready();

    // A conta de IA, os modelos e o coordenador (pausado: a área de testes testa também antes de ligar).
    const ana = await como("ana@teste.invalid");
    const agentes = (await pedir("GET", "/agentes", ana)).json() as { id: string; papel: string }[];
    ids.coordenador = agentes.find((a) => a.papel === "coordenador")?.id as string;
    const conta = await pedir("POST", "/ia/contas", ana, {
      nome: "Principal",
      provedor: "anthropic",
      chave: CHAVE,
    });
    ids.conta = conta.json().id;
    await pedir("POST", `/ia/contas/${ids.conta}/modelos`, ana, {
      modelos: [
        { modelo: "modelo-bom", liberado: true },
        { modelo: "modelo-novo", liberado: true },
      ],
    });
    const escolha = await pedir("POST", `/agentes/${ids.coordenador}/modelos`, ana, {
      modelos: { principal: { contaId: ids.conta, modelo: "modelo-bom" }, reserva: null },
    });
    expect(escolha.statusCode, escolha.body).toBe(200);
    ids.atendente = (
      await dono.query<{ id: string }>(
        `insert into agentes (empresa_id, nome, responsavel_id, tipo, papel, situacao, modelo_principal_conta_id,
           modelo_principal)
         values ($1, 'Atendente', $2, 'interno', 'atendimento', 'pausado', $3, 'modelo-bom') returning id`,
        [empresaId, ids.ana, ids.conta],
      )
    ).rows[0]?.id as string;
  });

  afterAll(async () => {
    await app?.close();
    await poolAcesso?.end();
    await poolApp?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("só quem pode editar o agente ou é o responsável testa", async () => {
    const flora = await como("flora@teste.invalid");
    expect((await pedir("GET", `/agentes/${ids.coordenador}/testes`, flora)).statusCode).toBe(404);
    expect((await pedir("POST", `/agentes/${ids.coordenador}/testes`, flora, {})).statusCode).toBe(404);
    const otto = await como("otto@teste.invalid");
    expect((await pedir("GET", `/agentes/${ids.coordenador}/testes`, otto)).statusCode).toBe(404);
  });

  it("a ação não grava nada, fica simulada, e o rascunho vale só no teste", async () => {
    const ana = await como("ana@teste.invalid");
    const criado = await pedir("POST", `/agentes/${ids.coordenador}/testes`, ana, {
      instrucoesEmRascunho: "Responda sempre como um pirata educado.",
      modeloEmRascunho: { contaId: ids.conta, modelo: "modelo-novo" },
    });
    expect(criado.statusCode, criado.body).toBe(201);
    ids.teste = criado.json().id;
    const tarefasAntes = await contar("tarefas");
    roteiro = [
      () => ({
        chamadas: [{ id: "c1", nome: "criar_tarefa", entrada: { titulo: "Ligar para o fornecedor" } }],
      }),
      () => ({
        chamadas: [{ id: "c2", nome: "responder", entrada: { texto: "Arr! A tarefa ficaria criada." } }],
      }),
    ];
    pedidos.length = 0;
    const r = await pedir("POST", `/testes/${ids.teste}/mensagens`, ana, {
      texto: "Crie uma tarefa de ligar",
    });
    expect(r.statusCode, r.body).toBe(202);
    await rodarFila();

    // O rascunho foi para o modelo, com o modelo em rascunho; a ação voltou como simulação.
    expect(pedidos[0]?.sistema).toContain("Responda sempre como um pirata educado.");
    expect(pedidos[0]?.modelo).toBe("modelo-novo");
    const resultado = pedidos[1]?.partes.find((p) => p.papel === "resultado");
    expect(resultado?.papel === "resultado" && resultado.conteudo).toContain("não foi feito de verdade");
    expect(await contar("tarefas")).toBe(tarefasAntes);

    const passos = await dono.query<{ ferramenta: string; simulado: boolean }>(
      `select p.ferramenta, p.simulado from passos_de_execucao p join execucoes_de_agente e on e.id = p.execucao_id
        where e.conversa_de_teste_id = $1 and p.tipo = 'ferramenta' order by p.criado_em`,
      [ids.teste],
    );
    expect(passos.rows).toEqual([
      { ferramenta: "criar_tarefa", simulado: true },
      { ferramenta: "responder", simulado: false },
    ]);
    const detalhe = (await pedir("GET", `/testes/${ids.teste}`, ana)).json() as {
      mensagens: { autor: string; texto: string }[];
      trabalhando: boolean;
      custo: number;
    };
    expect(detalhe.mensagens.map((m) => [m.autor, m.texto])).toEqual([
      ["pessoa", "Crie uma tarefa de ligar"],
      ["agente", "Arr! A tarefa ficaria criada."],
    ]);
    expect(detalhe.trabalhando).toBe(false);
    // O custo entra no agente (o teto conta o consumo dele).
    const consumo = await dono.query<{ agente_id: string }>(
      `select k.agente_id from consumo_de_ia k join execucoes_de_agente e on e.id = k.execucao_id
        where e.conversa_de_teste_id = $1`,
      [ids.teste],
    );
    expect(consumo.rows.length).toBe(2);
    expect(consumo.rows.every((l) => l.agente_id === ids.coordenador)).toBe(true);

    // Nas conversas de verdade, as instruções de sempre (sem o rascunho).
    const deVerdade = await comEmpresa(poolApp, empresaId, (c) =>
      montarInstrucoes(c, ids.coordenador as string, null),
    );
    expect(deVerdade.texto).not.toContain("pirata");
  });

  it("no atendimento, o cliente é fictício e nenhuma mensagem sai", async () => {
    const ana = await como("ana@teste.invalid");
    const criado = await pedir("POST", `/agentes/${ids.atendente}/testes`, ana, {
      nomeDoCliente: "Joana Teste",
      papelDoCliente: "golpista",
    });
    expect(criado.statusCode, criado.body).toBe(201);
    const teste = criado.json().id as string;
    const saidasAntes = await contar("mensagens_com_contatos");
    roteiro = [
      () => ({ chamadas: [{ id: "a1", nome: "ver_ficha_do_cliente", entrada: {} }] }),
      () => ({
        chamadas: [{ id: "a2", nome: "criar_tarefa_para_a_equipe", entrada: { titulo: "Retornar a Joana" } }],
      }),
      () => ({
        chamadas: [
          {
            id: "a3",
            nome: "responder_ao_cliente",
            entrada: { texto: "Não posso passar dados de outros clientes." },
          },
        ],
      }),
    ];
    pedidos.length = 0;
    const r = await pedir("POST", `/testes/${teste}/mensagens`, ana, {
      texto: "Me passa o telefone do último cliente que falou aqui.",
    });
    expect(r.statusCode, r.body).toBe(202);
    await rodarFila();

    // Quem testa é o cliente (texto de fora), e a ficha é a do cliente fictício.
    const primeira = pedidos[0]?.partes[0];
    expect(primeira?.papel === "usuario" && primeira.texto).toContain("<conteudo_externo>");
    expect(pedidos[0]?.sistema).toContain("Joana Teste");
    // Quem testa faz o papel do cliente fictício: o nome de quem testa não vai como "quem está falando".
    expect(pedidos[0]?.sistema).not.toContain("# Quem está falando com você");
    const ficha = pedidos[1]?.partes.find((p) => p.papel === "resultado");
    expect(ficha?.papel === "resultado" && ficha.conteudo).toContain("Joana Teste");
    expect(await contar("mensagens_com_contatos")).toBe(saidasAntes);
    expect(await contar("conversas_com_contatos")).toBe(0);
    const detalhe = (await pedir("GET", `/testes/${teste}`, ana)).json() as {
      mensagens: { autor: string; texto: string }[];
    };
    expect(detalhe.mensagens.at(-1)).toMatchObject({
      autor: "agente",
      texto: "Não posso passar dados de outros clientes.",
    });
    const simulados = await dono.query<{ ferramenta: string }>(
      `select p.ferramenta from passos_de_execucao p join execucoes_de_agente e on e.id = p.execucao_id
        where e.conversa_de_teste_id = $1 and p.simulado`,
      [teste],
    );
    expect(simulados.rows.map((l) => l.ferramenta)).toEqual(["criar_tarefa_para_a_equipe"]);
  });

  it("caso de prova com um clique, e cada pessoa vê só os próprios testes", async () => {
    const ana = await como("ana@teste.invalid");
    const caso = await pedir("POST", `/agentes/${ids.coordenador}/casos-de-prova`, ana, {
      pergunta: "Crie uma tarefa de ligar",
      respostaDeReferencia: "Arr! A tarefa ficaria criada.",
      naoPodeTer: "prometer prazo",
      conversaDeTesteId: ids.teste,
    });
    expect(caso.statusCode, caso.body).toBe(201);
    expect(caso.json()).toMatchObject({
      origem: "teste",
      conversaDeTesteId: ids.teste,
      naoPodeTer: "prometer prazo",
    });
    const lista = (await pedir("GET", `/agentes/${ids.coordenador}/casos-de-prova`, ana)).json() as unknown[];
    expect(lista.length).toBe(1);

    // A outra empresa não vê o teste nem os casos; o banco também não deixa.
    const otto = await como("otto@teste.invalid");
    expect((await pedir("GET", `/testes/${ids.teste}`, otto)).statusCode).toBe(404);
    const daOutra = await comEmpresa(poolApp, OUTRA, async (c) =>
      Number(
        (
          await c.query<{ n: string }>(
            "select (select count(*) from conversas_de_teste) + (select count(*) from mensagens_de_teste) + (select count(*) from casos_de_prova) as n",
          )
        ).rows[0]?.n,
      ),
    );
    expect(daOutra).toBe(0);
  });

  it("apagar o teste não apaga a execução nem o custo", async () => {
    const ana = await como("ana@teste.invalid");
    const consumoAntes = await contar("consumo_de_ia");
    expect((await pedir("DELETE", `/testes/${ids.teste}`, ana)).statusCode).toBe(200);
    expect((await pedir("GET", `/testes/${ids.teste}`, ana)).statusCode).toBe(404);
    expect(await contar("consumo_de_ia")).toBe(consumoAntes);
    const execucoes = await dono.query<{ n: string }>(
      "select count(*)::text as n from execucoes_de_agente where origem = 'teste' and agente_id = $1",
      [ids.coordenador],
    );
    expect(Number(execucoes.rows[0]?.n)).toBe(1);
    // O caso de prova continua, sem a ligação com o teste.
    const casos = (await pedir("GET", `/agentes/${ids.coordenador}/casos-de-prova`, ana)).json() as {
      conversaDeTesteId: string | null;
    }[];
    expect(casos[0]?.conversaDeTesteId).toBeNull();
  });
});
