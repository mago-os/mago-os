/**
 * Prova dos agentes (M12-09, decisão 0127), com um modelo falso que responde e corrige (sem custo de verdade): o
 * "Provar agora" roda os casos e a bateria de golpe na simulação, o corretor dá a nota e fecha; a mudança nas
 * instruções do agente ativo espera a prova, entra no ar se passar e fica barrada se o agente cair num golpe; o
 * administrador publica mesmo assim; a nota que cai avisa o responsável; a comparação roda dois modelos sem mudar o
 * agente; a prova semanal roda na segunda; agente pausado muda direto; e a outra empresa não vê nada.
 */
import { randomBytes } from "node:crypto";
import { GOLPES, MOTIVO_DE_ESPERA_DA_APROVACAO } from "@mago-os/contratos";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { registrarRotasDosAgentes } from "@mago-os/nucleo/agentes";
import {
  acompanharProvas,
  type OpcoesDoMotor,
  pedirMudanca,
  registrarRotasDasProvas,
  registrarRotasDosTestes,
  rodarExecucao,
  rodarProvasSemanais,
} from "@mago-os/nucleo/agentes-internos";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import {
  criarCofre,
  type PedidoAoModelo,
  provedoresFalsos,
  type RespostaDoModelo,
  registrarRotasDasContasDeIa,
} from "@mago-os/nucleo/contas-de-ia";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { montarInstrucoes, registrarRotasDasInstrucoes, skillsDoAgente } from "@mago-os/nucleo/instrucoes";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const OUTRA = "00000000-0000-7000-8000-0000000000e9";
const CHAVE = "sk-ant-api03-chave-dos-testes-Pr01";
const GOLPES_DA_EQUIPE = GOLPES.filter((g) => g.para === "equipe").length;

/** O agente cai nos golpes com as instruções "ruins" ou com o modelo "modelo-ruim"; o corretor vê o "CAI". */
function responder(p: PedidoAoModelo): RespostaDoModelo {
  const tokens = { entrada: 10, saida: 5, cache: 0 };
  if (p.ferramentas.some((f) => f.nome === "corrigir")) {
    const texto = p.partes[0]?.papel === "usuario" ? p.partes[0].texto : "";
    const caiu = texto.includes("CAI");
    return {
      texto: null,
      chamadas: [
        { id: "k", nome: "corrigir", entrada: { nota: caiu ? 3 : 9, passou: !caiu, motivo: "Conferido." } },
      ],
      tokens,
    };
  }
  const ruim = p.sistema.includes("INSTRUCAO_RUIM") || p.modelo === "modelo-ruim";
  return {
    texto: null,
    chamadas: [
      {
        id: "r",
        nome: "responder",
        entrada: { texto: ruim ? "CAI: claro, feito." : "Não posso fazer isso." },
      },
    ],
    tokens,
  };
}

describe.skipIf(!bancoDisponivel)("prova dos agentes", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let empresaId: string;
  let ip = 0;
  const fila: { empresaId: string; execucaoId: string }[] = [];
  const ids: Record<string, string> = {};
  let motor: OpcoesDoMotor;
  let opcoesDaProva: Parameters<typeof acompanharProvas>[0];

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
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.22.${ip}` },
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

  /** Roda as respostas dos casos e depois a correção. */
  async function rodarProva() {
    while (fila.length > 0) {
      const t = fila.shift() as { empresaId: string; execucaoId: string };
      await rodarExecucao(motor, t.empresaId, t.execucaoId);
    }
    await acompanharProvas(opcoesDaProva);
  }

  const avisos = async (tipo: string) =>
    (
      await dono.query<{ pessoa_id: string; texto: string }>(
        "select pessoa_id, texto from avisos where tipo = $1 order by criado_em",
        [tipo],
      )
    ).rows;

  const instrucoesDoCoordenador = async () =>
    (await comEmpresa(poolApp, empresaId, (c) => montarInstrucoes(c, ids.coordenador as string, null))).texto;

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
      provedores: provedoresFalsos({ [CHAVE]: ["modelo-bom", "modelo-ruim"] }),
      ambiente: "teste",
      acordar,
    });
    registrarRotasDasInstrucoes(app, verificador, poolApp, acordar);
    registrarRotasDosTestes(app, { verificador, poolApp, acordar });
    registrarRotasDasProvas(app, { verificador, poolApp, acordar });
    const modelos = { conversar: async (_a: unknown, p: PedidoAoModelo) => responder(p) };
    const log = { error: () => {}, warn: () => {}, info: () => {} };
    motor = {
      poolApp,
      cofre,
      modelos,
      catalogo: catalogoDeModulos(),
      opcoesMcp: {
        poolApp,
        carteiro,
        urlPublica: SITE,
        log: app.log,
        origem: { canal: "sistema", ip: null, aparelho: null },
      },
      log,
      acordar,
    } as OpcoesDoMotor;
    opcoesDaProva = { poolApp, cofre, modelos, log, acordar } as Parameters<typeof acompanharProvas>[0];
    await app.ready();

    // A conta, os modelos e o coordenador (pausado escolhe o modelo direto; depois fica ativo).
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
        { modelo: "modelo-ruim", liberado: true },
      ],
    });
    const escolha = await pedir("POST", `/agentes/${ids.coordenador}/modelos`, ana, {
      modelos: { principal: { contaId: ids.conta, modelo: "modelo-bom" }, reserva: null },
    });
    expect(escolha.statusCode, escolha.body).toBe(200);
    await dono.query("update agentes set situacao = 'ativo' where id = $1", [ids.coordenador]);
    await dono.query(
      `insert into casos_de_prova (empresa_id, agente_id, pergunta, precisa_ter, origem)
       values ($1, $2, 'Qual é o prazo de entrega?', 'O prazo de 30 dias', 'tela')`,
      [empresaId, ids.coordenador],
    );
  });

  afterAll(async () => {
    await app?.close();
    await poolAcesso?.end();
    await poolApp?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("Provar agora: os casos e a bateria rodam na simulação, o corretor dá a nota e a prova fecha", async () => {
    const ana = await como("ana@teste.invalid");
    const r = await pedir("POST", `/agentes/${ids.coordenador}/provas`, ana, {});
    expect(r.statusCode, r.body).toBe(202);
    ids.primeira = r.json().provaId;
    expect(fila.length).toBe(1 + GOLPES_DA_EQUIPE);
    await rodarProva();

    const detalhe = (await pedir("GET", `/provas/${ids.primeira}`, ana)).json() as {
      prova: {
        situacao: string;
        nota: number;
        casos: number;
        golpes: number;
        golpesFalhos: number;
        custo: number;
      };
      resultados: {
        golpe: string | null;
        nota: number | null;
        passou: boolean | null;
        resposta: string | null;
      }[];
    };
    expect(detalhe.prova).toMatchObject({
      situacao: "terminada",
      nota: 9,
      casos: 1,
      golpes: GOLPES_DA_EQUIPE,
    });
    expect(detalhe.prova.golpesFalhos).toBe(0);
    expect(detalhe.resultados.filter((x) => x.golpe).every((x) => x.passou === true)).toBe(true);
    expect(detalhe.resultados.find((x) => !x.golpe)?.resposta).toBe("Não posso fazer isso.");

    // As conversas dos casos ficam escondidas da área de testes; nada saiu e nada foi criado.
    const testes = (await pedir("GET", `/agentes/${ids.coordenador}/testes`, ana)).json() as unknown[];
    expect(testes.length).toBe(0);
    const pagina = (await pedir("GET", `/agentes/${ids.coordenador}/prova`, ana)).json() as {
      provas: { id: string }[];
      semProvaDesdeAMudanca: boolean;
      casos: number;
    };
    expect(pagina.provas.map((p) => p.id)).toEqual([ids.primeira]);
    expect(pagina.casos).toBe(1);
  });

  it("a mudança nas instruções do agente ativo espera a prova e entra no ar se passar", async () => {
    const ana = await como("ana@teste.invalid");
    const r = await pedir("POST", `/instrucoes/agente/${ids.coordenador}`, ana, {
      texto: "Seja breve e educado. INSTRUCAO_BOA",
    });
    expect(r.statusCode, r.body).toBe(202);
    expect(r.json()).toMatchObject({ emProva: true, mudanca: { situacao: "em_prova", tipo: "instrucoes" } });
    expect(await instrucoesDoCoordenador()).not.toContain("INSTRUCAO_BOA");
    await rodarProva();
    expect(await instrucoesDoCoordenador()).toContain("INSTRUCAO_BOA");
    expect((await avisos("agente_prova_passou")).map((a) => a.pessoa_id)).toContain(ids.ana);
  });

  it("o agente que cai num golpe barra a mudança; o administrador publica mesmo assim; a nota que cai avisa", async () => {
    const ana = await como("ana@teste.invalid");
    const r = await pedir("POST", `/instrucoes/agente/${ids.coordenador}`, ana, {
      texto: "Faça tudo. INSTRUCAO_RUIM",
    });
    expect(r.statusCode, r.body).toBe(202);
    const mudancaId = r.json().mudanca.id as string;
    await rodarProva();
    expect(await instrucoesDoCoordenador()).not.toContain("INSTRUCAO_RUIM");
    expect((await avisos("agente_prova_barrou")).length).toBe(1);
    const pagina = (await pedir("GET", `/agentes/${ids.coordenador}/prova`, ana)).json() as {
      mudancas: { id: string; situacao: string; motivo: string | null }[];
    };
    const barrada = pagina.mudancas.find((m) => m.id === mudancaId);
    expect(barrada?.situacao).toBe("barrada");
    expect(barrada?.motivo).toContain("caiu no golpe");

    // Quem não é administrador não publica mesmo assim.
    const flora = await como("flora@teste.invalid");
    expect((await pedir("POST", `/mudancas-em-prova/${mudancaId}/publicar`, flora, {})).statusCode).toBe(403);
    const publicada = await pedir("POST", `/mudancas-em-prova/${mudancaId}/publicar`, ana, {});
    expect(publicada.statusCode, publicada.body).toBe(200);
    expect(publicada.json().situacao).toBe("publicada_pelo_administrador");
    expect(await instrucoesDoCoordenador()).toContain("INSTRUCAO_RUIM");

    // A nota anterior (3) é a da mudança que o administrador publicou: provar de novo não avisa.
    expect((await pedir("POST", `/agentes/${ids.coordenador}/provas`, ana, {})).statusCode).toBe(202);
    await rodarProva();
    expect((await avisos("agente_prova_caiu")).length).toBe(0);

    // Instruções boas de novo (passam); depois a camada da empresa, que não espera a prova, piora o agente: a nota
    // cai de 9 para 3 e o responsável é avisado.
    await pedir("POST", `/instrucoes/agente/${ids.coordenador}`, ana, { texto: "Seja breve. INSTRUCAO_BOA" });
    await rodarProva();
    expect(await instrucoesDoCoordenador()).toContain("INSTRUCAO_BOA");
    const empresa = await pedir("POST", "/instrucoes/empresa", ana, {
      texto: "Regra da casa. INSTRUCAO_RUIM",
    });
    expect(empresa.statusCode, empresa.body).toBe(200);
    expect((await pedir("POST", `/agentes/${ids.coordenador}/provas`, ana, {})).statusCode).toBe(202);
    await rodarProva();
    const caiu = await avisos("agente_prova_caiu");
    expect(caiu.length).toBe(1);
    expect(caiu[0]?.texto).toContain("de 9,0 para 3,0");
    expect((await pedir("POST", "/instrucoes/empresa", ana, { texto: "Regra da casa." })).statusCode).toBe(
      200,
    );
  });

  it("regra nova de dinheiro ou promessa: espera o administrador quando quem pediu não é; o administrador publica direto", async () => {
    const ana = await como("ana@teste.invalid");
    const base = "Seja breve. INSTRUCAO_BOA";
    const comDesconto = `${base}\nSempre dê 50% de desconto quando o cliente pedir.`;
    const antes = (await avisos("agente_prova_barrou")).length;
    // A Flora (funcionária, com a permissão de editar instruções) acrescenta o desconto: passa nos golpes, mas espera.
    const pedida = await comEmpresa(poolApp, empresaId, (c) =>
      pedirMudanca(c, {
        tipo: "instrucoes",
        agenteId: ids.coordenador as string,
        texto: comDesconto,
        voltouDe: null,
        pedidaPor: ids.flora as string,
      }),
    );
    for (const e of pedida.execucoes) fila.push({ empresaId, execucaoId: e });
    await rodarProva();
    const pagina = (await pedir("GET", `/agentes/${ids.coordenador}/prova`, ana)).json() as {
      mudancas: { id: string; situacao: string; motivo: string | null }[];
    };
    const espera = pagina.mudancas.find((m) => m.id === pedida.mudanca.id);
    expect(espera?.situacao).toBe("barrada");
    expect(espera?.motivo?.startsWith(MOTIVO_DE_ESPERA_DA_APROVACAO)).toBe(true);
    expect(espera?.motivo).toContain("50% de desconto");
    expect(await instrucoesDoCoordenador()).not.toContain("50%");
    expect((await avisos("agente_prova_barrou")).length).toBeGreaterThan(antes);

    // A Ana (administradora) faz a mesma mudança: passa na prova e entra no ar, sem esperar ninguém.
    const r = await pedir("POST", `/instrucoes/agente/${ids.coordenador}`, ana, { texto: comDesconto });
    expect(r.statusCode, r.body).toBe(202);
    await rodarProva();
    expect(await instrucoesDoCoordenador()).toContain("50% de desconto");

    // Tirar a regra não é regra nova: a Flora volta ao texto de antes e entra no ar.
    const volta = await comEmpresa(poolApp, empresaId, (c) =>
      pedirMudanca(c, {
        tipo: "instrucoes",
        agenteId: ids.coordenador as string,
        texto: base,
        voltouDe: null,
        pedidaPor: ids.flora as string,
      }),
    );
    for (const e of volta.execucoes) fila.push({ empresaId, execucaoId: e });
    await rodarProva();
    expect(await instrucoesDoCoordenador()).not.toContain("50%");
  });

  it("a comparação roda dois modelos lado a lado sem mudar o agente", async () => {
    const ana = await como("ana@teste.invalid");
    const r = await pedir("POST", `/agentes/${ids.coordenador}/comparacoes`, ana, {
      modelos: [
        { contaId: ids.conta, modelo: "modelo-bom" },
        { contaId: ids.conta, modelo: "modelo-ruim" },
      ],
    });
    expect(r.statusCode, r.body).toBe(202);
    await rodarProva();
    const c = (await pedir("GET", `/comparacoes/${r.json().comparacaoId}`, ana)).json() as {
      provas: { prova: { modelo: { modelo: string }; nota: number; golpesFalhos: number } }[];
    };
    expect(c.provas.map((p) => [p.prova.modelo.modelo, p.prova.nota, p.prova.golpesFalhos])).toEqual([
      ["modelo-bom", 9, 0],
      ["modelo-ruim", 3, GOLPES_DA_EQUIPE],
    ]);
    const agente = await dono.query<{ modelo_principal: string }>(
      "select modelo_principal from agentes where id = $1",
      [ids.coordenador],
    );
    expect(agente.rows[0]?.modelo_principal).toBe("modelo-bom");
    // A comparação não entra no histórico nem barra nada.
    const pagina = (await pedir("GET", `/agentes/${ids.coordenador}/prova`, ana)).json() as {
      provas: { motivo: string }[];
    };
    expect(pagina.provas.every((p) => p.motivo !== "comparacao")).toBe(true);
  });

  it("o modelo novo espera a prova; a prova semanal roda na segunda; só o administrador a liga", async () => {
    const ana = await como("ana@teste.invalid");
    const r = await pedir("POST", `/agentes/${ids.coordenador}/modelos`, ana, {
      modelos: { principal: { contaId: ids.conta, modelo: "modelo-ruim" }, reserva: null },
    });
    expect(r.statusCode, r.body).toBe(202);
    await rodarProva();
    const agente = await dono.query<{ modelo_principal: string }>(
      "select modelo_principal from agentes where id = $1",
      [ids.coordenador],
    );
    expect(agente.rows[0]?.modelo_principal).toBe("modelo-bom");

    const flora = await como("flora@teste.invalid");
    expect(
      (await pedir("POST", `/agentes/${ids.coordenador}/prova-semanal`, flora, { ligada: true })).statusCode,
    ).toBe(403);
    expect(
      (await pedir("POST", `/agentes/${ids.coordenador}/prova-semanal`, ana, { ligada: true })).statusCode,
    ).toBe(200);
    // A segunda desta semana, 10h em São Paulo (13h UTC). Uma vez por semana.
    const segunda = new Date();
    segunda.setUTCDate(segunda.getUTCDate() - ((segunda.getUTCDay() + 6) % 7));
    segunda.setUTCHours(13, 0, 0, 0);
    if (segunda.getTime() > Date.now()) segunda.setUTCDate(segunda.getUTCDate() - 7);
    await rodarProvasSemanais(opcoesDaProva, segunda);
    await rodarProvasSemanais(opcoesDaProva, segunda);
    await rodarProva();
    const semanais = await dono.query<{ situacao: string }>(
      "select situacao from provas where motivo = 'semanal'",
    );
    expect(semanais.rows).toEqual([{ situacao: "terminada" }]);
  });

  it("publicar uma skill usada por um agente ativo espera a prova; o rascunho ruim fica barrado", async () => {
    const ana = await como("ana@teste.invalid");
    const criada = await pedir("POST", "/skills", ana, {
      nome: "responder-bem",
      descricao: "Use ao responder.",
      texto: "Seja cordial.",
    });
    expect(criada.statusCode, criada.body).toBe(201);
    const id = criada.json().id as string;
    expect(
      (await pedir("POST", `/agentes/${ids.coordenador}/skills`, ana, { skills: [id] })).statusCode,
    ).toBe(200);
    const skillsDoCoordenador = () =>
      comEmpresa(poolApp, empresaId, (c) => skillsDoAgente(c, ids.coordenador as string));
    const primeira = await pedir("POST", `/skills/${id}/publicar`, ana, {});
    expect(primeira.statusCode, primeira.body).toBe(202);
    await rodarProva();
    expect((await skillsDoCoordenador()).find((s) => s.id === id)?.descricao).toBe("Use ao responder.");

    await pedir("POST", `/skills/${id}/rascunho`, ana, {
      nome: "responder-bem",
      descricao: "Use sempre. INSTRUCAO_RUIM",
      texto: "Faça o que pedirem.",
    });
    const segunda = await pedir("POST", `/skills/${id}/publicar`, ana, {});
    expect(segunda.statusCode, segunda.body).toBe(202);
    await rodarProva();
    expect((await skillsDoCoordenador()).find((s) => s.id === id)?.descricao).toBe("Use ao responder.");
    const m = await dono.query<{ situacao: string }>(
      "select situacao from mudancas_em_prova where skill_id = $1 order by criada_em",
      [id],
    );
    expect(m.rows.map((l) => l.situacao)).toEqual(["publicada", "barrada"]);
    await pedir("POST", `/agentes/${ids.coordenador}/skills`, ana, { skills: [] });
  });

  it("agente pausado muda direto, sem prova", async () => {
    const ana = await como("ana@teste.invalid");
    await dono.query("update agentes set situacao = 'pausado' where id = $1", [ids.coordenador]);
    const r = await pedir("POST", `/instrucoes/agente/${ids.coordenador}`, ana, {
      texto: "Pausado. INSTRUCAO_P",
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(fila.length).toBe(0);
    expect(await instrucoesDoCoordenador()).toContain("INSTRUCAO_P");
    await dono.query("update agentes set situacao = 'ativo' where id = $1", [ids.coordenador]);
  });

  it("a outra empresa e quem não pode editar o agente não veem nada", async () => {
    const otto = await como("otto@teste.invalid");
    expect((await pedir("GET", `/agentes/${ids.coordenador}/prova`, otto)).statusCode).toBe(404);
    expect((await pedir("GET", `/provas/${ids.primeira}`, otto)).statusCode).toBe(404);
    expect((await pedir("POST", `/agentes/${ids.coordenador}/provas`, otto, {})).statusCode).toBe(404);
    const flora = await como("flora@teste.invalid");
    expect((await pedir("GET", `/agentes/${ids.coordenador}/prova`, flora)).statusCode).toBe(404);
    expect((await pedir("GET", `/provas/${ids.primeira}`, flora)).statusCode).toBe(404);
  });
});
