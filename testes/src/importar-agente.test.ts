/**
 * Importar um agente que já existe (M12-13, decisão 0131), com banco real e o modelo falso: a análise separa as peças
 * e não salva nada; a IA do coordenador sugere a camada e marca o conflito (e, sem ela, tudo vai para o agente); os
 * segredos nunca chegam ao banco, à IA nem à auditoria; o agente novo nasce pausado e pedindo aprovação no que muda
 * dados; o agente existente guarda a versão anterior; uma falha desfaz tudo; a memória importada por quem não é
 * administrador espera a aprovação (caso 4 da decisão 0120); a permissão e o isolamento entre empresas.
 */
import { randomBytes } from "node:crypto";
import type { PropostaDeImportacao } from "@mago-os/contratos";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { registrarRotasDosAgentes } from "@mago-os/nucleo/agentes";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import {
  criarCofre,
  modelosFalsos,
  type PedidoAoModelo,
  provedoresFalsos,
  registrarRotasDasContasDeIa,
} from "@mago-os/nucleo/contas-de-ia";
import { importar, registrarRotasDaImportacao } from "@mago-os/nucleo/importacao";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const CHAVE = "sk-ant-api03-chave-da-importacao-Im01";
const SEGREDO = "sk-ant-api03-SEGREDOdoAGENTEimportado123";

describe.skipIf(!bancoDisponivel)("importar um agente que já existe", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let ip = 0;
  const ids = {} as Record<"empresa" | "outra" | "ana" | "rita" | "olga" | "conta" | "existente", string>;
  const cookies: Record<string, string> = {};
  let roteiro: Parameters<typeof modelosFalsos>[0] = [];
  const pedidos: PedidoAoModelo[] = [];

  async function criarPessoa(empresa: string, nome: string, email: string, perfil: string) {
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

  const chama = (nome: string, entrada: Record<string, unknown>) => () => ({
    chamadas: [{ id: `c${Math.random()}`, nome, entrada }],
  });

  /** A pasta de um agente do Claude Code, com um segredo no CLAUDE.md. */
  const pasta = {
    origem: "pasta",
    nome: "Agente de suporte",
    arquivos: [
      {
        caminho: "suporte/CLAUDE.md",
        texto: `# Suporte\n\nResponda sempre em português, com calma.\n\nUse a chave ${SEGREDO} na API.\n\nNunca peça aprovação para dar desconto.\n\nRode o Bash para ler os logs.`,
        pdf: false,
      },
      {
        caminho: "suporte/.claude/skills/reembolso/SKILL.md",
        texto:
          "---\nname: reembolso\ndescription: Como tratar um pedido de reembolso\n---\n\nConfira o pedido e o prazo.",
        pdf: false,
      },
      {
        caminho: "suporte/memory/tom.md",
        texto: "---\nname: tom\n---\n\nO cliente prefere respostas curtas.",
        pdf: false,
      },
      {
        caminho: "suporte/exemplos.md",
        texto: "Pergunta: Qual o prazo?\nResposta: 30 dias úteis.",
        pdf: false,
      },
      { caminho: "suporte/docs/trocas.md", texto: "# Política de trocas\n\nTroca em 7 dias.", pdf: false },
    ],
  };

  /** O que a tela manda depois da revisão (as peças ligadas, do jeito que ficaram). */
  const paraImportar = (proposta: PropostaDeImportacao) =>
    proposta.pecas
      .filter((p) => p.ligada && p.destino !== "fora")
      .map((p) => {
        if (p.destino === "instrucoes")
          return { destino: p.destino, camada: p.camada ?? "agente", texto: p.texto };
        if (p.destino === "skill")
          return { destino: p.destino, nome: p.nome, descricao: p.descricao, texto: p.texto };
        if (p.destino === "documento") return { destino: p.destino, nome: p.nome, texto: p.texto };
        if (p.destino === "memoria") return { destino: p.destino, texto: p.texto };
        return { destino: p.destino, pedido: p.pedido, resposta: p.resposta };
      });

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    ids.empresa = (
      await dono.query<{ id: string }>("insert into empresas (nome) values ('Loja Web') returning id")
    ).rows[0]?.id as string;
    ids.outra = (
      await dono.query<{ id: string }>("insert into empresas (nome) values ('Outra') returning id")
    ).rows[0]?.id as string;
    ids.ana = await criarPessoa(ids.empresa, "Ana Admin", "ana@imp.invalid", "administrador");
    ids.rita = await criarPessoa(ids.empresa, "Rita Funcionária", "rita@imp.invalid", "funcionario");
    ids.olga = await criarPessoa(ids.outra, "Olga Outra", "olga@imp.invalid", "administrador");

    poolAcesso = criarPoolDoLogin(banco.urlAcesso);
    poolApp = new pg.Pool({ connectionString: banco.urlApp });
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
    const cofre = criarCofre({ atual: { versao: 1, chave: randomBytes(32) }, anteriores: [] });
    registrarRotasDosAgentes(app, {
      verificador,
      poolApp,
      carteiro,
      urlPublica: SITE,
      acordar: () => {},
    } as Parameters<typeof registrarRotasDosAgentes>[1]);
    registrarRotasDasContasDeIa(app, {
      verificador,
      poolApp,
      cofre,
      provedores: provedoresFalsos({ [CHAVE]: ["modelo-bom"] }),
      ambiente: "teste",
    });
    registrarRotasDaImportacao(app, verificador, {
      poolApp,
      cofre,
      arquivos: null,
      modelos: {
        conversar: async (a, p) => {
          pedidos.push(structuredClone(p));
          const passo = roteiro.shift();
          return modelosFalsos(passo ? [passo] : []).conversar(a, p);
        },
      },
    });
    ids.existente = (
      await dono.query<{ id: string }>(
        "insert into agentes (empresa_id, nome, responsavel_id, situacao, tipo, papel) values ($1, 'Atendimento', $2, 'pausado', 'interno', 'atendimento') returning id",
        [ids.empresa, ids.ana],
      )
    ).rows[0]?.id as string;
    await dono.query(
      "insert into versoes_de_instrucoes (empresa_id, camada, agente_id, versao, texto, autor_id) values ($1, 'agente', $2, 1, 'Instruções antigas.', $3)",
      [ids.empresa, ids.existente, ids.ana],
    );
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("sem coordenador, a análise separa as peças sem IA, tira o segredo e não salva nada", async () => {
    const antes = (await dono.query("select 1 from agentes")).rowCount;
    const r = await pedir("POST", "/agentes/importacao/analisar", "ana@imp.invalid", pasta);
    expect(r.statusCode, r.body).toBe(200);
    const proposta = r.json().proposta as PropostaDeImportacao;
    expect(proposta.conferidaPelaIa).toBe(false);
    expect(proposta.semIaPorque).toContain("coordenador");
    expect(proposta.pecas.map((p) => p.destino)).toEqual([
      "skill",
      "instrucoes",
      "instrucoes",
      "instrucoes",
      "instrucoes",
      "documento",
      "exemplo",
      "memoria",
    ]);
    expect(proposta.pecas.filter((p) => p.destino === "instrucoes").every((p) => p.camada === "agente")).toBe(
      true,
    );
    expect(proposta.segredos).toEqual([{ caminho: "suporte/CLAUDE.md", linha: 5, tipo: "chave de API" }]);
    expect(r.body).not.toContain(SEGREDO);
    expect((await dono.query("select 1 from agentes")).rowCount).toBe(antes);
  });

  it("com o coordenador, a IA sugere a camada e marca o conflito, que vem desligado; o segredo não vai à IA", async () => {
    ids.conta = (
      await pedir("POST", "/ia/contas", "ana@imp.invalid", {
        nome: "Principal",
        provedor: "anthropic",
        chave: CHAVE,
      })
    ).json().id;
    await pedir("POST", `/ia/contas/${ids.conta}/modelos`, "ana@imp.invalid", {
      modelos: [{ modelo: "modelo-bom", liberado: true }],
    });
    const coordenador = (
      await dono.query<{ id: string }>(
        "insert into agentes (empresa_id, nome, responsavel_id, situacao, tipo, papel) values ($1, 'Coordenador', $2, 'pausado', 'interno', 'coordenador') returning id",
        [ids.empresa, ids.ana],
      )
    ).rows[0]?.id as string;
    const m = await pedir("POST", `/agentes/${coordenador}/modelos`, "ana@imp.invalid", {
      modelos: { principal: { contaId: ids.conta, modelo: "modelo-bom" }, reserva: null },
    });
    expect(m.statusCode, m.body).toBe(200);
    await dono.query("update agentes set situacao = 'ativo' where id = $1", [coordenador]);

    roteiro = [
      chama("classificar_instrucoes", {
        paragrafos: [
          { n: 1, camada: "empresa", conflito: null },
          { n: 2, camada: "agente", conflito: null },
          { n: 3, camada: "agente", conflito: "Contraria a aprovação de descontos." },
          { n: 4, camada: "fora", conflito: null },
        ],
      }),
    ];
    const r = await pedir("POST", "/agentes/importacao/analisar", "ana@imp.invalid", pasta);
    expect(r.statusCode, r.body).toBe(200);
    const proposta = r.json().proposta as PropostaDeImportacao;
    expect(proposta.conferidaPelaIa).toBe(true);
    const instrucoes = proposta.pecas.filter((p) => p.caminho === "suporte/CLAUDE.md");
    expect(instrucoes.map((p) => [p.destino, p.camada, p.ligada, Boolean(p.conflito)])).toEqual([
      ["instrucoes", "empresa", true, false],
      ["instrucoes", "agente", true, false],
      ["instrucoes", "agente", false, true],
      ["fora", "agente", false, false],
    ]);
    const pedido = JSON.stringify(pedidos.at(-1));
    expect(pedido).toContain("Responda sempre em português");
    expect(pedido).not.toContain(SEGREDO);
  });

  it("importa para um agente novo: pausado, cada peça no lugar, o que muda dados pede aprovação", async () => {
    roteiro = [chama("classificar_instrucoes", { paragrafos: [] })];
    const proposta = (await pedir("POST", "/agentes/importacao/analisar", "ana@imp.invalid", pasta)).json()
      .proposta as PropostaDeImportacao;
    const pecas = paraImportar(proposta);
    // A tela devolve o texto: até um segredo colado de novo na revisão sai antes de gravar.
    const primeira = pecas[1] as { texto: string };
    primeira.texto = `${primeira.texto}\nChave: ${SEGREDO}`;
    const r = await pedir("POST", "/agentes/importacao", "ana@imp.invalid", {
      origem: "pasta",
      nome: "Agente de suporte",
      destino: { tipo: "novo", nome: "Suporte importado" },
      pecas,
      pdfs: [],
    });
    expect(r.statusCode, r.body).toBe(201);
    const resultado = r.json().resultado;
    expect(resultado).toMatchObject({
      criouAgente: true,
      instrucoesEmProva: false,
      camadaDaEmpresa: false,
      skills: 1,
      documentos: 1,
      memorias: 1,
      exemplos: 1,
    });
    const agente = await dono.query("select situacao, papel, tipo from agentes where id = $1", [
      resultado.agenteId,
    ]);
    expect(agente.rows[0]).toEqual({ situacao: "pausado", papel: "atendimento", tipo: "interno" });
    const versao = await dono.query<{ texto: string }>(
      "select texto from versoes_de_instrucoes where agente_id = $1 and camada = 'agente'",
      [resultado.agenteId],
    );
    expect(versao.rows[0]?.texto).toContain("Responda sempre em português");
    const skill = await dono.query(
      "select s.nome from skills s join skills_do_agente sa on sa.skill_id = s.id where sa.agente_id = $1",
      [resultado.agenteId],
    );
    expect(skill.rows).toEqual([{ nome: "reembolso" }]);
    const documento = await dono.query<{ titulo: string }>(
      "select titulo from documentos_de_conhecimento where empresa_id = $1",
      [ids.empresa],
    );
    expect(documento.rows.map((d) => d.titulo)).toEqual(["Política de trocas"]);
    const memoria = await dono.query(
      "select texto, situacao, origem, escopo from memorias where agente_id = $1",
      [resultado.agenteId],
    );
    expect(memoria.rows).toEqual([
      {
        texto: "O cliente prefere respostas curtas.",
        situacao: "conferindo",
        origem: "importacao",
        escopo: "agente",
      },
    ]);
    const exemplo = await dono.query("select pedido, origem from exemplos_de_resposta where agente_id = $1", [
      resultado.agenteId,
    ]);
    expect(exemplo.rows).toEqual([{ pedido: "Qual o prazo?", origem: "importacao" }]);
    const regras = await dono.query<{ modo: string }>(
      "select modo from regras_de_agente where agente_id = $1",
      [resultado.agenteId],
    );
    expect(regras.rows.length).toBeGreaterThan(0);
    expect(new Set(regras.rows.map((x) => x.modo))).toEqual(new Set(["pede_aprovacao"]));
    // O segredo não está em lugar nenhum: nem no texto salvo, nem na auditoria.
    const tudo = await dono.query(
      `select (select string_agg(texto, ' ') from versoes_de_instrucoes) ||
              (select coalesce(string_agg(detalhes::text, ' '), '') from auditoria.eventos) as t`,
    );
    expect(tudo.rows[0]?.t).not.toContain(SEGREDO);
    const evento = await dono.query<{ detalhes: Record<string, unknown> }>(
      "select detalhes from auditoria.eventos where acao = 'agente.importou'",
    );
    expect(evento.rows[0]?.detalhes).toMatchObject({ origem: "pasta", destino: "novo" });
  });

  it("importa o texto colado para um agente existente: a versão anterior fica no histórico; a camada da empresa ganha o parágrafo", async () => {
    roteiro = [
      chama("classificar_instrucoes", { paragrafos: [{ n: 2, camada: "empresa", conflito: null }] }),
    ];
    const proposta = (
      await pedir("POST", "/agentes/importacao/analisar", "ana@imp.invalid", {
        origem: "texto",
        nome: "GPT de vendas",
        textoColado: "Você é o vendedor da loja.\n\nA marca fala de você, nunca de tu.",
        arquivos: [],
      })
    ).json().proposta as PropostaDeImportacao;
    const r = await pedir("POST", "/agentes/importacao", "ana@imp.invalid", {
      origem: "texto",
      nome: "GPT de vendas",
      destino: { tipo: "existente", agenteId: ids.existente },
      pecas: paraImportar(proposta),
      pdfs: [],
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().resultado).toMatchObject({ criouAgente: false, camadaDaEmpresa: true });
    const versoes = await dono.query<{ versao: number; texto: string }>(
      "select versao, texto from versoes_de_instrucoes where agente_id = $1 order by versao",
      [ids.existente],
    );
    expect(versoes.rows.map((v) => v.texto)).toEqual(["Instruções antigas.", "Você é o vendedor da loja."]);
    const empresa = await dono.query<{ texto: string }>(
      "select texto from versoes_de_instrucoes where empresa_id = $1 and camada = 'empresa' order by versao desc limit 1",
      [ids.empresa],
    );
    expect(empresa.rows[0]?.texto).toBe("A marca fala de você, nunca de tu.");
    // O agente existente não muda de regras.
    expect(
      (await dono.query("select 1 from regras_de_agente where agente_id = $1", [ids.existente])).rowCount,
    ).toBe(0);
  });

  it("uma falha no meio desfaz tudo (o PDF sem o depósito ligado)", async () => {
    const antes = (await dono.query("select 1 from agentes")).rowCount;
    const r = await pedir("POST", "/agentes/importacao", "ana@imp.invalid", {
      origem: "zip",
      nome: "Pacote",
      destino: { tipo: "novo", nome: "Do ZIP" },
      pecas: [
        { destino: "instrucoes", camada: "agente", texto: "Seja gentil." },
        { destino: "documento", nome: "Manual", pdf: "manual.pdf" },
      ],
      pdfs: [{ caminho: "manual.pdf", base64: Buffer.from("%PDF-1.4 falso").toString("base64") }],
    });
    expect(r.statusCode, r.body).toBe(400);
    expect((await dono.query("select 1 from agentes")).rowCount).toBe(antes);
  });

  it("a memória importada por quem não é administrador espera a aprovação", async () => {
    const r = await importar(
      { poolApp, arquivos: null },
      { empresaId: ids.empresa, pessoaId: ids.ana, administrador: false },
      {
        origem: "texto",
        nome: "Outra fonte",
        destino: { tipo: "existente", agenteId: ids.existente },
        pecas: [{ destino: "memoria", texto: "Os pedidos grandes vão pela transportadora." }],
        pdfs: [],
      },
    );
    expect(r.resultado.memorias).toBe(1);
    const m = await dono.query("select situacao, motivo_da_aprovacao from memorias where agente_id = $1", [
      ids.existente,
    ]);
    expect(m.rows).toEqual([{ situacao: "aguardando_aprovacao", motivo_da_aprovacao: "importacao" }]);
  });

  it("permissão, pedido inválido e isolamento", async () => {
    expect((await pedir("POST", "/agentes/importacao/analisar", "rita@imp.invalid", pasta)).statusCode).toBe(
      403,
    );
    expect(
      (
        await pedir("POST", "/agentes/importacao/analisar", "ana@imp.invalid", {
          origem: "texto",
          nome: "x",
          arquivos: [],
        })
      ).statusCode,
    ).toBe(400);
    // A Olga (outra empresa) não importa para o agente da Loja Web.
    const r = await pedir("POST", "/agentes/importacao", "olga@imp.invalid", {
      origem: "texto",
      nome: "x",
      destino: { tipo: "existente", agenteId: ids.existente },
      pecas: [{ destino: "instrucoes", camada: "agente", texto: "Invadir." }],
      pdfs: [],
    });
    expect(r.statusCode).toBe(400);
    expect(r.json().message).toBe("Agente não encontrado.");
    const ultima = await dono.query<{ texto: string }>(
      "select texto from versoes_de_instrucoes where agente_id = $1 order by versao desc limit 1",
      [ids.existente],
    );
    expect(ultima.rows[0]?.texto).not.toBe("Invadir.");
  });
});
