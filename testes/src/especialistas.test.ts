/**
 * Agentes especialistas no canal (M9-07, decisão 0075), com o modelo falso: a lista do canal (o agente Negociação
 * pronto, o em branco, só o administrador); a passagem do agente geral ao especialista pela etapa do negócio, com nota
 * interna e o especialista respondendo em seguida; itens e desconto dentro dos limites, acima vira aprovação e, depois
 * da decisão, o agente é acordado para avisar o cliente; devolver ao geral; o laço entre agentes vai para uma pessoa;
 * o assunto do especialista não vai sozinho para uma pessoa; e o isolamento.
 */
import { randomBytes } from "node:crypto";
import type { Aprovacao, ConversaComContato } from "@mago-os/contratos";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { registrarRotasDosAgentes } from "@mago-os/nucleo/agentes";
import {
  type OpcoesDoMotor,
  registrarRotasDasAprovacoes,
  rodarExecucao,
} from "@mago-os/nucleo/agentes-internos";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import {
  criarCofre,
  modelosFalsos,
  type PedidoAoModelo,
  provedoresFalsos,
  registrarRotasDasContasDeIa,
} from "@mago-os/nucleo/contas-de-ia";
import {
  criarCanal,
  pedirAoAtendente,
  receberMensagem,
  registrarRotasDaCaixa,
  registrarRotasDasConversas,
  registrarRotasDosCanais,
} from "@mago-os/nucleo/conversas";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import { registrarRotasDeVendas } from "@mago-os/nucleo/vendas";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const CHAVE = "sk-ant-api03-chave-dos-especialistas-Es01";
const SEMPRE = { dias: [1, 2, 3, 4, 5, 6, 7], inicio: "00:00", fim: "23:59" };

describe.skipIf(!bancoDisponivel)("agentes especialistas no canal", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let motor: OpcoesDoMotor;
  let ip = 0;
  let n = 0;
  type Chave =
    | "empresa"
    | "outra"
    | "ana"
    | "rita"
    | "olga"
    | "canal"
    | "sdr"
    | "negociacao"
    | "suporte"
    | "conta"
    | "conversa"
    | "negocio"
    | "item";
  const ids = {} as Record<Chave, string>;
  const cookies: Record<string, string> = {};
  const filaDoAgente: { empresaId: string; execucaoId: string }[] = [];
  let roteiro: Parameters<typeof modelosFalsos>[0] = [];
  const pedidos: PedidoAoModelo[] = [];
  const etapas: Record<string, string> = {};

  async function criarPessoa(
    empresa: string,
    nome: string,
    email: string,
    perfil: string,
    area: string | null,
  ) {
    const p = await dono.query<{ id: string }>(
      "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
      [nome, email],
    );
    const id = p.rows[0]?.id as string;
    await dono.query(
      "insert into acesso.credenciais (pessoa_id, provedor, conta_no_provedor, senha) values ($1, 'credential', $2, $3)",
      [id, id, await embaralharSenha(SENHA)],
    );
    const v = await dono.query<{ id: string }>(
      `insert into vinculos (empresa_id, pessoa_id, perfil, area, situacao, convidado_em, entrou_em)
         values ($1, $2, $3, $4, 'ativo', now(), now()) returning id`,
      [empresa, id, perfil, area],
    );
    if (area)
      await dono.query(
        `insert into areas_do_vinculo (empresa_id, vinculo_id, area, papel) values ($1, $2, $3, 'membro')
         on conflict do nothing`,
        [empresa, v.rows[0]?.id, area],
      );
    return id;
  }

  async function como(email: string): Promise<string> {
    if (cookies[email]) return cookies[email];
    ip += 1;
    const r = await app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.54.${ip}` },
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

  const acordar = (empresaId: string, execucaoId: string) => filaDoAgente.push({ empresaId, execucaoId });

  const clienteEscreve = async (texto: string, telefone = "5511966665555", nome = "Dra. Clara") => {
    n += 1;
    const r = await comEmpresa(poolApp, ids.empresa, (c) =>
      receberMensagem(c, {
        canalId: ids.canal,
        identificador: telefone,
        nomeDoPerfil: nome,
        idNoProvedor: `E${n}`,
        tipo: "texto",
        texto,
      }),
    );
    const pedido = await pedirAoAtendente(
      { poolApp, acordar, enviar: async () => {} },
      ids.empresa,
      r.conversaId,
    );
    return { ...r, pedido };
  };

  /** Roda a próxima execução da fila e devolve o agente dela. */
  const rodarFila = async () => {
    const e = filaDoAgente.shift();
    if (!e) throw new Error("fila vazia");
    await rodarExecucao(motor, e.empresaId, e.execucaoId);
    const a = await dono.query<{ agente_id: string }>(
      "select agente_id from execucoes_de_agente where id = $1",
      [e.execucaoId],
    );
    return { execucaoId: e.execucaoId, agenteId: a.rows[0]?.agente_id as string };
  };

  const chama =
    (nome: string, entrada: Record<string, unknown> = {}) =>
    () => ({
      chamadas: [{ id: `c${Math.random()}`, nome, entrada }],
    });
  const responde = (texto: string) => chama("responder_ao_cliente", { texto });

  const passos = async (execucaoId: string) =>
    (
      await dono.query<{ ferramenta: string; erro: boolean; resultado: unknown }>(
        `select ferramenta, erro, resultado from passos_de_execucao
          where execucao_id = $1 and tipo = 'ferramenta' order by criado_em, id`,
        [execucaoId],
      )
    ).rows;

  const conversa = async () =>
    (await pedir("GET", `/conversas-com-contatos/${ids.conversa}`, "ana@esp.invalid")).json() as {
      conversa: ConversaComContato;
      mensagens: { autor: string; direcao: string; texto: string | null; autorAgenteId: string | null }[];
    };

  const ligar = async (agenteId: string) => {
    await pedir("POST", `/agentes/${agenteId}/modelos`, "ana@esp.invalid", {
      modelos: { principal: { contaId: ids.conta, modelo: "modelo-bom" }, reserva: null },
    });
    expect((await pedir("POST", `/agentes/${agenteId}/retomar`, "ana@esp.invalid", {})).statusCode).toBe(200);
  };

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    ids.empresa = (
      await dono.query<{ id: string }>(
        "insert into empresas (nome, fuso_horario) values ('Clínicas Web', 'America/Sao_Paulo') returning id",
      )
    ).rows[0]?.id as string;
    ids.outra = (
      await dono.query<{ id: string }>("insert into empresas (nome) values ('Outra') returning id")
    ).rows[0]?.id as string;
    ids.ana = await criarPessoa(ids.empresa, "Ana Admin", "ana@esp.invalid", "administrador", null);
    ids.rita = await criarPessoa(ids.empresa, "Rita Vendas", "rita@esp.invalid", "funcionario", "comercial");
    ids.olga = await criarPessoa(ids.outra, "Olga Outra", "olga@esp.invalid", "administrador", null);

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
    registrarRotasDasConversas(app, verificador, poolApp);
    registrarRotasDaCaixa(app, { verificador, poolApp });
    registrarRotasDosCanais(app, { verificador, poolApp, evolution: null, receber: async () => {} });
    registrarRotasDeVendas(app, verificador, poolApp);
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
      enviarAoContato: async () => {},
    };
    registrarRotasDasAprovacoes(app, {
      verificador,
      poolApp,
      catalogo: catalogoDeModulos(),
      opcoesMcp: motor.opcoesMcp,
      acordar,
    });

    ids.canal = (
      await comEmpresa(poolApp, ids.empresa, (c) =>
        criarCanal(c, ids.ana, { nome: "WhatsApp comercial", provedor: "evolution", area: "comercial" }),
      )
    ).id;
    const funis = (await (await pedir("GET", "/vendas/funis", "ana@esp.invalid")).json()).funis as {
      etapas: { id: string; nome: string }[];
    }[];
    for (const e of funis[0]?.etapas ?? []) etapas[e.nome] = e.id;
    ids.item = (
      await dono.query<{ id: string }>(
        "insert into itens_do_catalogo (empresa_id, tipo, nome, preco_centavos) values ($1, 'servico', 'Site institucional', 500000) returning id",
        [ids.empresa],
      )
    ).rows[0]?.id as string;
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("a lista do canal: o agente Negociação pronto, o em branco, só o administrador muda", async () => {
    // Sem agente geral, não dá para ter especialista.
    const semGeral = await pedir("POST", `/canais/${ids.canal}/especialistas/novo`, "ana@esp.invalid", {
      modelo: "negociacao",
    });
    expect(semGeral.statusCode).toBe(400);
    ids.sdr = (await pedir("POST", `/canais/${ids.canal}/sdr`, "ana@esp.invalid")).json().agenteId;

    const r = await pedir("POST", `/canais/${ids.canal}/especialistas/novo`, "ana@esp.invalid", {
      modelo: "negociacao",
    });
    expect(r.statusCode, r.body).toBe(201);
    ids.negociacao = r.json().agenteId;
    expect(r.json().especialistas).toEqual([
      {
        agenteId: ids.negociacao,
        assuntos: ["desconto", "preço", "negociação"],
        etapas: [etapas.Proposta, etapas["Negociação"]].sort(),
        descontoMaximoPorcento: null,
        valorMinimoCentavos: null,
      },
    ]);
    const agente = await dono.query(
      "select nome, papel, situacao, modelo_pronto from agentes where id = $1",
      [ids.negociacao],
    );
    expect(agente.rows[0]).toEqual({
      nome: "Negociação",
      papel: "atendimento",
      situacao: "pausado",
      modelo_pronto: "negociacao",
    });
    const skills = await dono.query(
      "select skill_da_plataforma as s from skills_do_agente where agente_id = $1",
      [ids.negociacao],
    );
    expect(skills.rows).toEqual([{ s: "negociar" }]);
    // De novo: o mesmo, sem repetir.
    const deNovo = await pedir("POST", `/canais/${ids.canal}/especialistas/novo`, "ana@esp.invalid", {
      modelo: "negociacao",
    });
    expect(deNovo.statusCode).toBe(200);
    expect(deNovo.json().especialistas).toHaveLength(1);
    // O em branco precisa do nome.
    expect(
      (
        await pedir("POST", `/canais/${ids.canal}/especialistas/novo`, "ana@esp.invalid", {
          modelo: "em_branco",
        })
      ).statusCode,
    ).toBe(400);
    const branco = await pedir("POST", `/canais/${ids.canal}/especialistas/novo`, "ana@esp.invalid", {
      modelo: "em_branco",
      nome: "Suporte técnico",
    });
    expect(branco.statusCode, branco.body).toBe(201);
    ids.suporte = branco.json().agenteId;
    expect(branco.json().especialistas).toHaveLength(2);
    // O geral do canal e um agente que não é de atendimento ficam de fora.
    const lista = (await pedir("GET", `/canais/${ids.canal}/especialistas`, "ana@esp.invalid")).json()
      .especialistas;
    const coordenador = (
      await dono.query<{ id: string }>(
        `insert into agentes (empresa_id, nome, tipo, responsavel_id, situacao, papel)
         values ($1, 'Coordenador', 'interno', $2, 'pausado', 'coordenador') returning id`,
        [ids.empresa, ids.ana],
      )
    ).rows[0]?.id;
    for (const agenteId of [ids.sdr, coordenador])
      expect(
        (
          await pedir("POST", `/canais/${ids.canal}/especialistas`, "ana@esp.invalid", {
            especialistas: [
              ...lista,
              { agenteId, assuntos: [], etapas: [], descontoMaximoPorcento: null, valorMinimoCentavos: null },
            ],
          })
        ).statusCode,
      ).toBe(400);
    // A Rita (funcionária) não muda; a outra empresa não acha o canal.
    expect(
      (await pedir("POST", `/canais/${ids.canal}/especialistas`, "rita@esp.invalid", { especialistas: [] }))
        .statusCode,
    ).toBe(403);
    expect((await pedir("GET", `/canais/${ids.canal}/especialistas`, "olga@esp.invalid")).statusCode).toBe(
      404,
    );
    // Os limites do Negociação: até 10% e o negócio nunca abaixo de R$ 4.600,00. O Suporte fica sem etapas.
    const salvo = await pedir("POST", `/canais/${ids.canal}/especialistas`, "ana@esp.invalid", {
      especialistas: [
        { ...lista[0], descontoMaximoPorcento: 10, valorMinimoCentavos: 460000 },
        { ...lista[1], assuntos: ["suporte", "erro no site"] },
      ],
    });
    expect(salvo.statusCode, salvo.body).toBe(200);
  });

  it("pela etapa do negócio, o agente geral passa ao especialista com resumo, e o especialista responde em seguida", async () => {
    ids.conta = (
      await pedir("POST", "/ia/contas", "ana@esp.invalid", {
        nome: "Principal",
        provedor: "anthropic",
        chave: CHAVE,
      })
    ).json().id;
    await pedir("POST", `/ia/contas/${ids.conta}/modelos`, "ana@esp.invalid", {
      modelos: [{ modelo: "modelo-bom", liberado: true }],
    });
    await ligar(ids.sdr);
    await ligar(ids.negociacao);
    await pedir("POST", `/canais/${ids.canal}`, "ana@esp.invalid", {
      horario: SEMPRE,
      modo: "sozinho",
      assuntosParaPessoas: ["desconto", "reclamação"],
    });

    // O negócio da cliente já está em Proposta.
    const r = await clienteEscreve("Oi, recebi a proposta do site.");
    ids.conversa = r.conversaId;
    const contato = (
      await dono.query<{ contato_id: string }>(
        "select contato_id from conversas_com_contatos where id = $1",
        [ids.conversa],
      )
    ).rows[0]?.contato_id;
    const funil = (
      await dono.query<{ id: string }>("select id from funis where empresa_id = $1 and padrao", [ids.empresa])
    ).rows[0]?.id;
    ids.negocio = (
      await dono.query<{ id: string }>(
        `insert into negocios (empresa_id, titulo, contato_id, funil_id, etapa_id, origem, criado_por, canal_id)
         values ($1, 'Site da clínica', $2, $3, $4, 'manual', $5, $6) returning id`,
        [ids.empresa, contato, funil, etapas.Proposta, ids.ana, ids.canal],
      )
    ).rows[0]?.id as string;

    roteiro = [
      chama("passar_para_especialista", { agenteId: ids.suporte, resumo: "x" }),
      chama("passar_para_especialista", {
        agenteId: ids.negociacao,
        resumo: "Clínica recebeu a proposta do site e quer conversar sobre valores.",
      }),
    ];
    const geral = await rodarFila();
    expect(geral.agenteId).toBe(ids.sdr);
    const sistema = pedidos.at(-1)?.sistema ?? "";
    expect(sistema).toContain("# Especialistas deste canal");
    expect(sistema).toContain(`Negociação (agenteId ${ids.negociacao})`);
    expect(sistema).toContain("está na etapa Proposta, que é de Negociação");
    const p = await passos(geral.execucaoId);
    // O Suporte está pausado: a passagem a ele é recusada.
    expect(p.map((x) => [x.ferramenta, x.erro])).toEqual([
      ["passar_para_especialista", true],
      ["passar_para_especialista", false],
    ]);
    expect(JSON.stringify(p[0]?.resultado)).toContain("está pausado");
    let c = await conversa();
    expect(c.conversa.agenteAtual).toEqual({ id: ids.negociacao, nome: "Negociação", especialista: true });
    expect(c.mensagens.at(-1)).toMatchObject({
      direcao: "interna",
      autor: "agente",
      autorAgenteId: ids.sdr,
      texto:
        "Passei a conversa para Negociação: Clínica recebeu a proposta do site e quer conversar sobre valores.",
    });

    // O especialista é acordado na hora e responde ao cliente.
    roteiro = [responde("Olá! Sou da negociação. Vamos ver os valores juntos?")];
    const especialista = await rodarFila();
    expect(especialista.agenteId).toBe(ids.negociacao);
    const instrucoes = pedidos.at(-1)?.sistema ?? "";
    expect(instrucoes).toContain("# Você é especialista neste canal");
    expect(instrucoes).toContain("Você dá até 10% de desconto, sem o negócio ficar abaixo de R$");
    expect(pedidos.at(-1)?.ferramentas.map((f) => f.nome)).toContain("devolver_ao_agente_geral");
    c = await conversa();
    expect(c.mensagens.at(-1)).toMatchObject({
      direcao: "saiu",
      autor: "agente",
      autorAgenteId: ids.negociacao,
      texto: "Olá! Sou da negociação. Vamos ver os valores juntos?",
    });
    const cv = await dono.query("select passagens_entre_agentes from conversas_com_contatos where id = $1", [
      ids.conversa,
    ]);
    expect(cv.rows[0].passagens_entre_agentes).toBe(0);
  });

  it("o assunto do especialista não vai sozinho para uma pessoa; os outros da lista continuam indo", async () => {
    const r = await clienteEscreve("Vocês dão desconto à vista?");
    expect(r.pedido).toBe("na_fila");
    // A próxima mensagem do cliente acorda quem atende agora: o especialista.
    roteiro = [
      chama("itens_do_negocio_do_cliente", { itens: [{ itemId: ids.item, quantidade: 1 }] }),
      chama("oferecer_desconto", { descontoPorcento: 5, motivo: "Pagamento à vista." }),
      chama("oferecer_desconto", { descontoPorcento: 12, motivo: "Quer fechar hoje." }),
      chama("oferecer_desconto", { descontoPorcento: 15, motivo: "Insistiu." }),
      responde("Dei 5% à vista. Para 12%, vou confirmar com a equipe."),
    ];
    const e = await rodarFila();
    expect(e.agenteId).toBe(ids.negociacao);
    const p = await passos(e.execucaoId);
    expect(p.map((x) => [x.ferramenta, x.erro])).toEqual([
      ["itens_do_negocio_do_cliente", false],
      ["oferecer_desconto", false],
      ["oferecer_desconto", false],
      ["oferecer_desconto", false],
      ["responder_ao_cliente", false],
    ]);
    expect(JSON.stringify(p[2]?.resultado)).toContain("o seu limite é 10%");
    // Um pedido de desconto por vez: o segundo, com o primeiro esperando, não vira outro pedido.
    expect(JSON.stringify(p[3]?.resultado)).toContain("Já há um pedido de desconto esperando a equipe");
    const negocio = await dono.query<{ valor_centavos: string }>(
      "select valor_centavos from negocios where id = $1",
      [ids.negocio],
    );
    expect(negocio.rows[0]?.valor_centavos).toBe("475000");
    const pedido = await dono.query<{ id: string; resumo: string; situacao: string }>(
      "select id, resumo, situacao from aprovacoes where acao = 'oferecer_desconto'",
    );
    expect(pedido.rows).toHaveLength(1);
    expect(pedido.rows[0]?.resumo).toBe(
      "Desconto de 12% para Dra. Clara no negócio “Site da clínica” (de R$ 5.000,00 para R$ 4.400,00)",
    );

    // A pessoa aprova: o desconto vale, a decisão entra na conversa e o especialista é acordado para avisar.
    const aprovacao = (
      await pedir("GET", `/aprovacoes/${pedido.rows[0]?.id}`, "ana@esp.invalid")
    ).json() as Aprovacao;
    const decide = await pedir("POST", `/aprovacoes/${pedido.rows[0]?.id}/decidir`, "ana@esp.invalid", {
      decisao: "aprovar",
      conferencia: aprovacao.conferencia,
    });
    expect(decide.statusCode, decide.body).toBe(200);
    const depois = await dono.query<{ valor_centavos: string }>(
      "select valor_centavos from negocios where id = $1",
      [ids.negocio],
    );
    expect(depois.rows[0]?.valor_centavos).toBe("440000");
    const c = await conversa();
    expect(c.mensagens.at(-1)).toMatchObject({
      direcao: "interna",
      autor: "sistema",
      texto: "A equipe aprovou o desconto de 12%: o negócio agora vale R$ 4.400,00. Avise o cliente.",
    });
    roteiro = [responde("Boa notícia: a equipe aprovou os 12%. Fica R$ 4.400,00.")];
    const aviso = await rodarFila();
    expect(aviso.agenteId).toBe(ids.negociacao);
    expect((await conversa()).mensagens.at(-1)?.texto).toBe(
      "Boa notícia: a equipe aprovou os 12%. Fica R$ 4.400,00.",
    );

    // Abaixo do valor mínimo (R$ 4.600,00) também pede aprovação, mesmo dentro dos 10%; a recusa volta ao cliente.
    await clienteEscreve("E com 15%?");
    roteiro = [
      chama("oferecer_desconto", { descontoPorcento: 9, motivo: "Contraproposta." }),
      responde("Vou confirmar com a equipe."),
    ];
    await rodarFila();
    const outro = await dono.query<{ id: string; resumo: string }>(
      "select id, resumo from aprovacoes where acao = 'oferecer_desconto' and situacao = 'pendente'",
    );
    expect(outro.rows).toHaveLength(1);
    const conf = (await pedir("GET", `/aprovacoes/${outro.rows[0]?.id}`, "ana@esp.invalid")).json()
      .conferencia;
    await pedir("POST", `/aprovacoes/${outro.rows[0]?.id}/decidir`, "ana@esp.invalid", {
      decisao: "recusar",
      conferencia: conf,
      motivo: "Margem pequena.",
    });
    expect((await conversa()).mensagens.at(-1)?.texto).toBe(
      "A equipe recusou o desconto de 9% (Margem pequena.). Avise o cliente e siga a negociação sem esse desconto.",
    );
    expect(filaDoAgente).toHaveLength(1);
    roteiro = [responde("A equipe não aprovou os 9%, mas os 12% seguem valendo.")];
    expect((await rodarFila()).agenteId).toBe(ids.negociacao);

    // "reclamação" não é de nenhum especialista: continua indo sozinho para uma pessoa.
    const reclamacao = await clienteEscreve(
      "Tenho uma reclamação sobre o atendimento",
      "5511933332222",
      "Paulo",
    );
    expect(reclamacao.pedido).toBe("passou");
    filaDoAgente.length = 0;
  });

  it("especialista pausado: a conversa volta ao agente geral, e o assunto dele volta a ir para uma pessoa", async () => {
    expect((await pedir("POST", `/agentes/${ids.negociacao}/pausar`, "ana@esp.invalid", {})).statusCode).toBe(
      200,
    );
    await clienteEscreve("Ainda estão aí?");
    const e = await rodarFila().catch(() => null);
    const cv = await dono.query("select agente_atual_id from conversas_com_contatos where id = $1", [
      ids.conversa,
    ]);
    expect(cv.rows[0].agente_atual_id).toBeNull();
    expect(e?.agenteId).toBe(ids.sdr);
    // Com o Negociação pausado, "desconto" volta a ir sozinho para uma pessoa (a lista do canal).
    const outra = await clienteEscreve("Quero um desconto", "5511922221111", "Bruno");
    expect(outra.pedido).toBe("passou");
    filaDoAgente.length = 0;
    expect(
      (await pedir("POST", `/agentes/${ids.negociacao}/retomar`, "ana@esp.invalid", {})).statusCode,
    ).toBe(200);
    // Volta ao especialista para o próximo teste (como depois de uma passagem).
    await dono.query("update conversas_com_contatos set agente_atual_id = $2 where id = $1", [
      ids.conversa,
      ids.negociacao,
    ]);
  });

  it("o especialista devolve ao agente geral, que volta a atender", async () => {
    await clienteEscreve("Na verdade, queria saber o horário de vocês.");
    roteiro = [chama("devolver_ao_agente_geral", { resumo: "Pergunta de horário, não é negociação." })];
    const e = await rodarFila();
    expect(e.agenteId).toBe(ids.negociacao);
    const c = await conversa();
    expect(c.conversa.agenteAtual).toMatchObject({ id: ids.sdr, especialista: false });
    expect(c.mensagens.at(-1)?.texto).toBe(
      "Devolvi a conversa para SDR: Pergunta de horário, não é negociação.",
    );
    roteiro = [responde("Atendemos de segunda a sexta, das 9h às 18h.")];
    const geral = await rodarFila();
    expect(geral.agenteId).toBe(ids.sdr);
  });

  it("passagens seguidas entre agentes: a quarta vai para uma pessoa; devolvida, a conversa volta ao agente geral", async () => {
    await dono.query("update conversas_com_contatos set passagens_entre_agentes = 3 where id = $1", [
      ids.conversa,
    ]);
    await clienteEscreve("Quero negociar de novo.");
    roteiro = [chama("passar_para_especialista", { agenteId: ids.negociacao, resumo: "De novo." })];
    await rodarFila();
    const cv = await dono.query(
      "select com_agente, motivo_da_passagem, agente_atual_id, passagens_entre_agentes from conversas_com_contatos where id = $1",
      [ids.conversa],
    );
    expect(cv.rows[0]).toEqual({
      com_agente: false,
      motivo_da_passagem: "em_circulos",
      agente_atual_id: null,
      passagens_entre_agentes: 0,
    });
    expect(filaDoAgente).toHaveLength(0);
    // Uma pessoa devolve: volta ao agente geral.
    await dono.query("update conversas_com_contatos set agente_atual_id = $2 where id = $1", [
      ids.conversa,
      ids.negociacao,
    ]);
    const d = await pedir("POST", `/conversas-com-contatos/${ids.conversa}/devolver`, "ana@esp.invalid");
    expect(d.statusCode, d.body).toBe(200);
    expect((await conversa()).conversa.agenteAtual).toMatchObject({ id: ids.sdr, especialista: false });
    filaDoAgente.length = 0;
  });

  it("tirar o especialista do canal devolve as conversas dele ao agente geral; a outra empresa não muda nada", async () => {
    await dono.query("update conversas_com_contatos set agente_atual_id = $2 where id = $1", [
      ids.conversa,
      ids.negociacao,
    ]);
    const r = await pedir("POST", `/canais/${ids.canal}/especialistas`, "ana@esp.invalid", {
      especialistas: [],
    });
    expect(r.statusCode).toBe(200);
    const cv = await dono.query("select agente_atual_id from conversas_com_contatos where id = $1", [
      ids.conversa,
    ]);
    expect(cv.rows[0].agente_atual_id).toBeNull();
    expect(
      (await pedir("POST", `/canais/${ids.canal}/especialistas`, "olga@esp.invalid", { especialistas: [] }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await pedir("POST", `/canais/${ids.canal}/especialistas/novo`, "olga@esp.invalid", {
          modelo: "negociacao",
        })
      ).statusCode,
    ).toBe(404);
  });
});
