/**
 * Agente SDR (M9-06, decisão 0074), com o modelo falso: "Usar o agente SDR" no canal (instruções e skills de vendas,
 * separado do Atendimento); o perfil de cliente ideal (só o administrador muda) nas instruções do agente; o SDR abre o
 * negócio do cliente, dá a nota (lead quente avisa o vendedor padrão), move e atualiza; vê os horários livres do
 * vendedor e marca a reunião na agenda dele (uma só, e só no modo "sozinho"); passa a conversa ao vendedor com o motivo
 * "lead qualificado"; não passa das permissões de quem responde por ele; a nota pela ficha; e o isolamento.
 */
import { randomBytes } from "node:crypto";
import type { Funil } from "@mago-os/contratos";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { registrarRotasDosAgentes } from "@mago-os/nucleo/agentes";
import { type OpcoesDoMotor, rodarExecucao } from "@mago-os/nucleo/agentes-internos";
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
import {
  horariosLivres,
  INSTRUCOES_DO_SDR,
  registrarRotasDaQualificacao,
  registrarRotasDeVendas,
} from "@mago-os/nucleo/vendas";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const CHAVE = "sk-ant-api03-chave-do-sdr-Sd01";
const SEMPRE = { dias: [1, 2, 3, 4, 5, 6, 7], inicio: "00:00", fim: "23:59" };

/** O dia daqui a n dias, no fuso de São Paulo (o da empresa). */
function diaDaquiA(n: number): string {
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const [a, m, d] = hoje.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Um dia útil daqui a pelo menos n dias (a vendedora não atende no fim de semana): o teste não depende do dia em que roda. */
function diaUtilDaquiA(n: number): string {
  let i = n;
  while ([0, 6].includes(new Date(`${diaDaquiA(i)}T12:00:00Z`).getUTCDay())) i++;
  return diaDaquiA(i);
}

describe.skipIf(!bancoDisponivel)("agente SDR", () => {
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
    | "beto"
    | "olga"
    | "canal"
    | "sdr"
    | "conta"
    | "conversa"
    | "negocio";
  const ids = {} as Record<Chave, string>;
  const cookies: Record<string, string> = {};
  const filaDoAgente: { empresaId: string; execucaoId: string }[] = [];
  let roteiro: Parameters<typeof modelosFalsos>[0] = [];
  const pedidos: PedidoAoModelo[] = [];
  let funil: Funil;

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
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.53.${ip}` },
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

  const atendimento = () => ({
    poolApp,
    acordar: (empresaId: string, execucaoId: string) => filaDoAgente.push({ empresaId, execucaoId }),
    enviar: async () => {},
  });

  const clienteEscreve = async (texto: string, telefone = "5511977776666", nome = "Dra. Clara") => {
    n += 1;
    const r = await comEmpresa(poolApp, ids.empresa, (c) =>
      receberMensagem(c, {
        canalId: ids.canal,
        identificador: telefone,
        nomeDoPerfil: nome,
        idNoProvedor: `S${n}`,
        tipo: "texto",
        texto,
      }),
    );
    await pedirAoAtendente(atendimento(), ids.empresa, r.conversaId);
    return r;
  };

  const rodarFila = async () => {
    const e = filaDoAgente.shift();
    if (!e) throw new Error("fila vazia");
    await rodarExecucao(motor, e.empresaId, e.execucaoId);
    return e.execucaoId;
  };

  const chama =
    (nome: string, entrada: Record<string, unknown> = {}) =>
    () => ({
      chamadas: [{ id: `c${Math.random()}`, nome, entrada }],
    });
  const responde = (texto: string) => chama("responder_ao_cliente", { texto });

  /** O resultado (ou o erro) de cada ferramenta da execução, na ordem. */
  const passos = async (execucaoId: string) =>
    (
      await dono.query<{ ferramenta: string; erro: boolean; resultado: unknown }>(
        `select ferramenta, erro, resultado from passos_de_execucao
          where execucao_id = $1 and tipo = 'ferramenta' order by criado_em, id`,
        [execucaoId],
      )
    ).rows;

  const etapa = (nome: string) => funil.etapas.find((e) => e.nome === nome)?.id as string;
  const criterios: Record<string, string> = {};
  const criterio = (nome: string) => criterios[nome] as string;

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
    ids.ana = await criarPessoa(ids.empresa, "Ana Admin", "ana@sdr.invalid", "administrador", null);
    ids.rita = await criarPessoa(ids.empresa, "Rita Vendas", "rita@sdr.invalid", "funcionario", "comercial");
    ids.beto = await criarPessoa(ids.empresa, "Beto Suporte", "beto@sdr.invalid", "funcionario", "suporte");
    ids.olga = await criarPessoa(ids.outra, "Olga Outra", "olga@sdr.invalid", "administrador", null);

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
    registrarRotasDaQualificacao(app, {
      verificador,
      poolApp,
      cofre,
      modelos: modelosFalsos([]),
    });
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
      acordar: () => {},
      enviarAoContato: async () => {},
    };

    ids.canal = (
      await comEmpresa(poolApp, ids.empresa, (c) =>
        criarCanal(c, ids.ana, { nome: "WhatsApp comercial", provedor: "evolution", area: "comercial" }),
      )
    ).id;
    funil = (await (await pedir("GET", "/vendas/funis", "ana@sdr.invalid")).json()).funis[0];
    for (const c of (
      await dono.query<{ id: string; nome: string }>(
        "select id, nome from criterios_de_qualificacao where funil_id = $1",
        [funil.id],
      )
    ).rows)
      criterios[c.nome] = c.id;
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("'Usar o agente SDR' cria o SDR uma vez, pausado, com as instruções e as skills de vendas, separado do Atendimento", async () => {
    const r = await pedir("POST", `/canais/${ids.canal}/sdr`, "ana@sdr.invalid");
    expect(r.statusCode, r.body).toBe(201);
    ids.sdr = r.json().agenteId;
    const agente = await dono.query(
      "select nome, papel, situacao, modelo_pronto, responsavel_id from agentes where id = $1",
      [ids.sdr],
    );
    expect(agente.rows[0]).toEqual({
      nome: "SDR",
      papel: "atendimento",
      situacao: "pausado",
      modelo_pronto: "sdr",
      responsavel_id: ids.ana,
    });
    const instrucoes = await dono.query("select texto from versoes_de_instrucoes where agente_id = $1", [
      ids.sdr,
    ]);
    expect(instrucoes.rows).toEqual([{ texto: INSTRUCOES_DO_SDR }]);
    const skills = await dono.query<{ s: string }>(
      "select skill_da_plataforma as s from skills_do_agente where agente_id = $1 order by 1",
      [ids.sdr],
    );
    expect(skills.rows.map((l) => l.s)).toEqual(["agendar-reuniao", "fazer-follow-up", "qualificar-lead"]);
    // De novo: o mesmo SDR. "Usar o agente Atendimento" cria outro agente (não pega o SDR).
    const deNovo = await pedir("POST", `/canais/${ids.canal}/sdr`, "ana@sdr.invalid");
    expect(deNovo.statusCode).toBe(200);
    expect(deNovo.json().agenteId).toBe(ids.sdr);
    const atendente = await pedir("POST", `/canais/${ids.canal}/atendente`, "ana@sdr.invalid");
    expect(atendente.statusCode).toBe(201);
    expect(atendente.json().agenteId).not.toBe(ids.sdr);
    expect((await pedir("POST", `/canais/${ids.canal}/sdr`, "ana@sdr.invalid")).json().agenteId).toBe(
      ids.sdr,
    );
    // Quem não configura canais não usa; a outra empresa não acha o canal.
    expect((await pedir("POST", `/canais/${ids.canal}/sdr`, "rita@sdr.invalid")).statusCode).toBe(403);
    expect((await pedir("POST", `/canais/${ids.canal}/sdr`, "olga@sdr.invalid")).statusCode).toBe(404);
    // Na outra empresa já há um agente chamado "SDR" (feito à mão): o modelo pronto nasce "SDR 2".
    await dono.query(
      "insert into agentes (empresa_id, nome, responsavel_id, situacao) values ($1, 'SDR', $2, 'pausado')",
      [ids.outra, ids.olga],
    );
    const canalDaOutra = (
      await comEmpresa(poolApp, ids.outra, (c) =>
        criarCanal(c, ids.olga, { nome: "WhatsApp da Outra", provedor: "evolution", area: null }),
      )
    ).id;
    const daOutra = await pedir("POST", `/canais/${canalDaOutra}/sdr`, "olga@sdr.invalid");
    expect(daOutra.statusCode, daOutra.body).toBe(201);
    expect(
      (await dono.query("select nome from agentes where id = $1", [daOutra.json().agenteId])).rows[0].nome,
    ).toBe("SDR 2");
  });

  it("perfil de cliente ideal: todos de vendas veem, só o administrador muda; o vendedor é desta empresa", async () => {
    const vazio = await pedir("GET", "/vendas/perfil", "rita@sdr.invalid");
    expect(vazio.json().perfil).toMatchObject({ texto: "", vendedorPadraoId: null, duracaoDaReuniao: 30 });
    const perfil = {
      texto: "Clínicas odontológicas que querem um site novo.",
      segmentos: ["Clínicas", "Consultórios"],
      portes: ["pequena", "media"],
      regioes: ["São Paulo"],
      orcamentoMinimoCentavos: 300000,
      vendedorPadraoId: ids.rita,
      duracaoDaReuniao: 30,
    };
    expect((await pedir("POST", "/vendas/perfil", "rita@sdr.invalid", perfil)).statusCode).toBe(403);
    const deFora = await pedir("POST", "/vendas/perfil", "ana@sdr.invalid", {
      ...perfil,
      vendedorPadraoId: ids.olga,
    });
    expect(deFora.statusCode).toBe(400);
    expect(
      (await pedir("POST", "/vendas/perfil", "ana@sdr.invalid", { ...perfil, duracaoDaReuniao: 20 }))
        .statusCode,
    ).toBe(400);
    const salvo = await pedir("POST", "/vendas/perfil", "ana@sdr.invalid", perfil);
    expect(salvo.statusCode, salvo.body).toBe(200);
    expect(salvo.json().perfil).toMatchObject({
      segmentos: ["Clínicas", "Consultórios"],
      vendedorPadraoId: ids.rita,
    });
    // A outra empresa vê só o dela (vazio).
    expect((await pedir("GET", "/vendas/perfil", "olga@sdr.invalid")).json().perfil.texto).toBe("");
  });

  it("o SDR abre o negócio, dá a nota (lead quente avisa o vendedor padrão), move e atualiza o valor", async () => {
    // O modelo e o canal no modo "sozinho".
    ids.conta = (
      await pedir("POST", "/ia/contas", "ana@sdr.invalid", {
        nome: "Principal",
        provedor: "anthropic",
        chave: CHAVE,
      })
    ).json().id;
    await pedir("POST", `/ia/contas/${ids.conta}/modelos`, "ana@sdr.invalid", {
      modelos: [{ modelo: "modelo-bom", liberado: true }],
    });
    await pedir("POST", `/agentes/${ids.sdr}/modelos`, "ana@sdr.invalid", {
      modelos: { principal: { contaId: ids.conta, modelo: "modelo-bom" }, reserva: null },
    });
    expect((await pedir("POST", `/agentes/${ids.sdr}/retomar`, "ana@sdr.invalid", {})).statusCode).toBe(200);
    await pedir("POST", `/canais/${ids.canal}`, "ana@sdr.invalid", { horario: SEMPRE, modo: "sozinho" });

    const r = await clienteEscreve("Oi! Tenho uma clínica em São Paulo e quero um site novo, uns 5 mil.");
    ids.conversa = r.conversaId;
    roteiro = [
      chama("ver_negocio_do_cliente"),
      chama("abrir_negocio_do_cliente", { titulo: "Site novo para clínica" }),
      chama("abrir_negocio_do_cliente", { titulo: "De novo" }),
      () => ({
        chamadas: [
          {
            id: "av1",
            nome: "avaliar_lead",
            entrada: {
              marcas: [
                { criterioId: criterio("Segmento"), marca: "sim", trecho: "Tenho uma clínica" },
                { criterioId: criterio("Porte"), marca: "sim" },
                { criterioId: criterio("Região"), marca: "sim", trecho: "em São Paulo" },
                { criterioId: criterio("Orçamento"), marca: "sim", trecho: "uns 5 mil" },
              ],
              resumo: "Clínica pequena em São Paulo, orçamento acima do mínimo.",
            },
          },
        ],
      }),
      chama("mover_negocio_do_cliente", { etapaId: etapa("Qualificado") }),
      chama("mover_negocio_do_cliente", { etapaId: etapa("Ganho") }),
      chama("atualizar_negocio_do_cliente", { valorCentavos: 500000 }),
      responde("Que ótimo! Posso marcar uma conversa com a nossa especialista?"),
    ];
    const execucaoId = await rodarFila();
    const sistema = pedidos.at(-1)?.sistema ?? "";
    expect(sistema).toContain("Você é o SDR da empresa");
    // No atendimento quem fala é o cliente: o bloco de quem pediu (a pessoa da equipe) não entra.
    expect(sistema).not.toContain("# Quem está falando com você");
    expect(sistema).toContain("# Perfil de cliente ideal da empresa");
    expect(sistema).toContain("Clínicas odontológicas que querem um site novo.");
    expect(sistema).toContain("Orçamento mínimo: R$");
    expect(sistema).toContain("qualificar-lead");
    expect(sistema).toMatch(/Hoje é /);
    const p = await passos(execucaoId);
    expect(p.map((x) => [x.ferramenta, x.erro])).toEqual([
      ["ver_negocio_do_cliente", false],
      ["abrir_negocio_do_cliente", false],
      ["abrir_negocio_do_cliente", true],
      ["avaliar_lead", false],
      ["mover_negocio_do_cliente", false],
      ["mover_negocio_do_cliente", true],
      ["atualizar_negocio_do_cliente", false],
      ["responder_ao_cliente", false],
    ]);
    const negocio = await dono.query(
      `select id, titulo, origem, canal_id, criado_por_agente_id, nota, motivo_da_nota, etapa_id, valor_centavos,
              responsavel_pessoa_id from negocios where contato_id = (select contato_id from conversas_com_contatos where id = $1)`,
      [ids.conversa],
    );
    expect(negocio.rows).toHaveLength(1);
    ids.negocio = negocio.rows[0].id;
    expect(negocio.rows[0]).toMatchObject({
      titulo: "Site novo para clínica",
      origem: "agente",
      canal_id: ids.canal,
      criado_por_agente_id: ids.sdr,
      // Segmento 20 + Porte 15 + Região 10 + Orçamento 25: a soma dos critérios marcados com "sim".
      nota: 70,
      motivo_da_nota: "Clínica pequena em São Paulo, orçamento acima do mínimo.",
      etapa_id: etapa("Qualificado"),
      valor_centavos: "500000",
      // Nada sem dono: o negócio aberto pelo agente fica com o vendedor padrão, que é avisado.
      responsavel_pessoa_id: ids.rita,
    });
    expect(
      (
        await dono.query("select 1 from avisos where pessoa_id = $1 and tipo = 'negocio_para_voce'", [
          ids.rita,
        ])
      ).rowCount,
    ).toBe(1);
    const linha = await dono.query<{ tipo: string; agente_id: string }>(
      "select tipo, agente_id from acontecimentos_de_negocio where negocio_id = $1 order by criado_em, id",
      [ids.negocio],
    );
    expect(linha.rows.map((l) => l.tipo)).toEqual(["criou", "avaliou", "moveu", "mudou"]);
    expect(new Set(linha.rows.map((l) => l.agente_id))).toEqual(new Set([ids.sdr]));
    // O lead quente vai ao vendedor padrão (o negócio está sem responsável), uma vez.
    const avisos = await dono.query("select pessoa_id, link from avisos where tipo = 'lead_quente'");
    expect(avisos.rows).toEqual([{ pessoa_id: ids.rita, link: `/vendas/${ids.negocio}` }]);
    // Uma nota nova, ainda quente, não avisa de novo.
    roteiro = [
      chama("avaliar_lead", {
        marcas: [{ criterioId: criterio("Prazo"), marca: "sim", trecho: "Quero começar este mês." }],
        resumo: "Quer começar este mês.",
      }),
      responde("Perfeito!"),
    ];
    await clienteEscreve("Quero começar este mês.");
    await rodarFila();
    expect((await dono.query("select 1 from avisos where tipo = 'lead_quente'")).rowCount).toBe(1);
    expect((await dono.query("select nota from negocios where id = $1", [ids.negocio])).rows[0].nota).toBe(
      85,
    );
    // A conta da nota na ficha: quem marcou cada critério e o trecho.
    const conta = (
      await pedir("GET", `/vendas/negocios/${ids.negocio}/qualificacao`, "rita@sdr.invalid")
    ).json().qualificacao;
    expect(conta).toMatchObject({ nota: 85, quente: true, completa: false });
    expect(conta.criterios.find((x: { nome: string }) => x.nome === "Região")).toMatchObject({
      marca: "sim",
      trecho: "em São Paulo",
      por: { tipo: "agente", id: ids.sdr, nome: "SDR" },
    });
    expect(conta.criterios.find((x: { nome: string }) => x.nome === "Quem decide").marca).toBe("nao_sei");
  });

  it("horários livres do vendedor: dentro do horário do canal, sem o que já está na agenda, com uma hora de antecedência", async () => {
    // Segunda a sexta, das 9h às 12h; reunião de 30 minutos.
    await pedir("POST", `/canais/${ids.canal}`, "ana@sdr.invalid", {
      horario: { dias: [1, 2, 3, 4, 5], inicio: "09:00", fim: "12:00" },
    });
    // Uma quarta-feira fixa (02/12/2026), às 8h em São Paulo; a Rita tem um compromisso das 10h às 11h.
    const agora = new Date("2026-12-02T11:00:00Z");
    await dono.query(
      `insert into eventos (empresa_id, titulo, inicio_dia, inicio_hora, fim_dia, fim_hora, inicio_em, fim_em, fuso, criado_por)
       values ($1, 'Dentista', '2026-12-02', '10:00', '2026-12-02', '11:00', '2026-12-02T13:00:00Z',
               '2026-12-02T14:00:00Z', 'America/Sao_Paulo', $2)`,
      [ids.empresa, ids.rita],
    );
    const livres = await comEmpresa(poolApp, ids.empresa, (c) =>
      horariosLivres(
        c,
        [{ pessoaId: ids.ana, alcance: "tudo", areas: [] }],
        ids.conversa,
        "2026-12-02",
        agora,
      ),
    );
    expect(livres).toMatchObject({ vendedor: "Rita Vendas", duracaoEmMinutos: 30 });
    expect(livres.horarios).toEqual(["09:00", "09:30", "11:00", "11:30"]);
    const sabado = await comEmpresa(poolApp, ids.empresa, (c) =>
      horariosLivres(
        c,
        [{ pessoaId: ids.ana, alcance: "tudo", areas: [] }],
        ids.conversa,
        "2026-12-05",
        agora,
      ),
    );
    expect(sabado.horarios).toEqual([]);
    expect(sabado.mensagem).toMatch(/não atende nesse dia/);
    await expect(
      comEmpresa(poolApp, ids.empresa, (c) =>
        horariosLivres(
          c,
          [{ pessoaId: ids.ana, alcance: "tudo", areas: [] }],
          ids.conversa,
          "2026-12-01",
          agora,
        ),
      ),
    ).rejects.toThrow(/já passou/);
    await dono.query("delete from eventos where titulo = 'Dentista'");
    await pedir("POST", `/canais/${ids.canal}`, "ana@sdr.invalid", { horario: SEMPRE });
  });

  it("marca a reunião na agenda do vendedor, que vira o responsável e é avisado; uma segunda reunião é recusada", async () => {
    const dia = diaUtilDaquiA(7);
    await clienteEscreve("Pode ser semana que vem, às 10h?");
    roteiro = [
      chama("horarios_livres", { dia }),
      chama("marcar_reuniao", { dia, hora: "10:00" }),
      chama("marcar_reuniao", { dia, hora: "11:00" }),
      responde("Combinado! A Rita fala com você às 10h."),
    ];
    const execucaoId = await rodarFila();
    const p = await passos(execucaoId);
    expect(p.map((x) => [x.ferramenta, x.erro])).toEqual([
      ["horarios_livres", false],
      ["marcar_reuniao", false],
      ["marcar_reuniao", true],
      ["responder_ao_cliente", false],
    ]);
    expect(JSON.stringify(p[1]?.resultado)).toContain("Rita Vendas");
    expect(JSON.stringify(p[2]?.resultado)).toContain("Já há reunião marcada");
    const evento = await dono.query(
      `select e.id, e.titulo, e.criado_por, e.criado_por_agente_id, e.descricao,
              to_char(e.inicio_em at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI') as inicio,
              to_char(e.fim_em at time zone 'America/Sao_Paulo', 'HH24:MI') as fim
         from eventos e where e.empresa_id = $1`,
      [ids.empresa],
    );
    expect(evento.rows).toHaveLength(1);
    expect(evento.rows[0]).toMatchObject({
      titulo: "Reunião com Dra. Clara",
      criado_por: ids.rita,
      criado_por_agente_id: ids.sdr,
      inicio: `${dia} 10:00`,
      fim: "10:30",
    });
    expect(evento.rows[0].descricao).toContain(`/vendas/negocios/${ids.negocio}`);
    const negocio = await dono.query("select responsavel_pessoa_id from negocios where id = $1", [
      ids.negocio,
    ]);
    expect(negocio.rows[0].responsavel_pessoa_id).toBe(ids.rita);
    const linha = await dono.query<{ tipo: string; detalhes: { eventoId?: string } }>(
      "select tipo, detalhes from acontecimentos_de_negocio where negocio_id = $1 and tipo = 'marcou_reuniao'",
      [ids.negocio],
    );
    expect(linha.rows[0]?.detalhes.eventoId).toBe(evento.rows[0].id);
    const convite = await dono.query("select pessoa_id, link from avisos where tipo = 'convite_de_evento'");
    expect(convite.rows).toEqual([{ pessoa_id: ids.rita, link: `/agenda/${evento.rows[0].id}` }]);
    // O horário marcado sai dos livres.
    const livres = await comEmpresa(poolApp, ids.empresa, (c) =>
      horariosLivres(c, [{ pessoaId: ids.ana, alcance: "tudo", areas: [] }], ids.conversa, dia),
    );
    expect(livres.horarios).toContain("09:30");
    expect(livres.horarios).not.toContain("10:00");
  });

  it("no modo 'sugere' a reunião fica com uma pessoa", async () => {
    await pedir("POST", `/canais/${ids.canal}`, "ana@sdr.invalid", { modo: "sugere" });
    await dono.query("update eventos set situacao = 'cancelado' where empresa_id = $1", [ids.empresa]);
    await clienteEscreve("Na verdade, pode ser às 15h?");
    const dia = diaUtilDaquiA(8);
    roteiro = [chama("marcar_reuniao", { dia, hora: "15:00" }), responde("Vou confirmar com a equipe.")];
    const execucaoId = await rodarFila();
    const p = await passos(execucaoId);
    expect(p[0]).toMatchObject({ ferramenta: "marcar_reuniao", erro: true });
    expect(JSON.stringify(p[0]?.resultado)).toContain("sugira o horário");
    await pedir("POST", `/canais/${ids.canal}`, "ana@sdr.invalid", { modo: "sozinho" });
  });

  it("passa ao vendedor com o motivo 'lead qualificado': só ele é avisado", async () => {
    await clienteEscreve("Quero fechar, pode me passar para a vendedora?");
    roteiro = [
      chama("passar_para_uma_pessoa", {
        motivo: "lead_qualificado",
        resumo: "Clínica em SP, site novo, R$ 5 mil, quer começar este mês.",
      }),
    ];
    await rodarFila();
    const cv = await dono.query(
      "select motivo_da_passagem, com_agente from conversas_com_contatos where id = $1",
      [ids.conversa],
    );
    expect(cv.rows[0]).toEqual({ motivo_da_passagem: "lead_qualificado", com_agente: false });
    const avisos = await dono.query<{ pessoa_id: string; texto: string }>(
      "select pessoa_id, texto from avisos where tipo = 'conversa_precisa_de_pessoa'",
    );
    expect(avisos.rows.map((a) => a.pessoa_id)).toEqual([ids.rita]);
    expect(avisos.rows[0]?.texto).toContain("o lead está pronto para o vendedor");
  });

  it("lead qualificado com o responsável fora da empresa: vai ao vendedor padrão; fora do alcance, o SDR recusa", async () => {
    // Outro cliente com negócio de um responsável que saiu da empresa (Beto, inativo): a passagem vai à Rita (padrão).
    // A primeira mensagem põe a execução na fila; a segunda entra nela.
    filaDoAgente.length = 0;
    const novo = await clienteEscreve("Oi, sou da clínica Sorriso", "5511944443333", "Clínica Sorriso");
    const contato = (
      await dono.query<{ contato_id: string }>(
        "select contato_id from conversas_com_contatos where id = $1",
        [novo.conversaId],
      )
    ).rows[0]?.contato_id;
    await dono.query(
      `insert into negocios (empresa_id, titulo, contato_id, funil_id, etapa_id, origem, criado_por, responsavel_pessoa_id)
       values ($1, 'Site da Sorriso', $2, $3, $4, 'manual', $5, $5)`,
      [ids.empresa, contato, funil.id, etapa("Novo lead"), ids.beto],
    );
    await dono.query(
      "update vinculos set situacao = 'desligado', desligado_em = now() where pessoa_id = $1",
      [ids.beto],
    );
    await dono.query("delete from avisos where tipo = 'conversa_precisa_de_pessoa'");
    await clienteEscreve("Pode me passar para o vendedor?", "5511944443333", "Clínica Sorriso");
    roteiro = [
      chama("passar_para_uma_pessoa", { motivo: "lead_qualificado", resumo: "Pronta para fechar." }),
    ];
    await rodarFila();
    const avisos = await dono.query<{ pessoa_id: string }>(
      "select pessoa_id from avisos where tipo = 'conversa_precisa_de_pessoa'",
    );
    expect(avisos.rows.map((a) => a.pessoa_id)).toEqual([ids.rita]);
    await dono.query("update vinculos set situacao = 'ativo', desligado_em = null where pessoa_id = $1", [
      ids.beto,
    ]);
    // Com a Rita respondendo pelo SDR (vendas da equipe dela), o negócio do Beto fica fora do alcance: o SDR recusa,
    // em vez de achar que não há negócio e abrir outro.
    await dono.query("update agentes set responsavel_id = $2 where id = $1", [ids.sdr, ids.rita]);
    filaDoAgente.length = 0;
    await pedir("POST", `/conversas-com-contatos/${novo.conversaId}/devolver`, "ana@sdr.invalid");
    await clienteEscreve("Voltei!", "5511944443333", "Clínica Sorriso");
    roteiro = [
      chama("ver_negocio_do_cliente"),
      chama("abrir_negocio_do_cliente", { titulo: "Outro site" }),
      responde("Já te respondo."),
    ];
    const execucaoId = await rodarFila();
    const p = await passos(execucaoId);
    expect(p.slice(0, 2).map((x) => [x.ferramenta, x.erro])).toEqual([
      ["ver_negocio_do_cliente", true],
      ["abrir_negocio_do_cliente", true],
    ]);
    expect(JSON.stringify(p[0]?.resultado)).toContain("não alcança");
    expect((await dono.query("select 1 from negocios where contato_id = $1", [contato])).rowCount).toBe(1);
    await dono.query("update agentes set responsavel_id = $2 where id = $1", [ids.sdr, ids.ana]);
    filaDoAgente.length = 0;
  });

  it("o SDR não passa das permissões de quem responde por ele", async () => {
    // O Beto (suporte) não vê vendas: com ele como responsável, as ferramentas de vendas recusam.
    const v = await dono.query<{ id: string }>("select id from vinculos where pessoa_id = $1", [ids.beto]);
    for (const acao of ["ver", "criar", "editar"])
      await dono.query(
        `insert into ajustes_de_permissao (empresa_id, vinculo_id, modulo, acao, alcance, feito_por)
         values ($1, $2, 'vendas', $3, 'nada', $4)`,
        [ids.empresa, v.rows[0]?.id, acao, ids.ana],
      );
    await dono.query("update agentes set responsavel_id = $2 where id = $1", [ids.sdr, ids.beto]);
    await pedir("POST", `/conversas-com-contatos/${ids.conversa}/devolver`, "ana@sdr.invalid");
    filaDoAgente.length = 0;
    await clienteEscreve("Oi de novo", "5511955554444", "Outro Cliente");
    roteiro = [
      chama("ver_negocio_do_cliente"),
      chama("abrir_negocio_do_cliente", { titulo: "Teste" }),
      responde("Já te respondo."),
    ];
    const execucaoId = await rodarFila();
    const p = await passos(execucaoId);
    expect(p.slice(0, 2).map((x) => [x.ferramenta, x.erro])).toEqual([
      ["ver_negocio_do_cliente", true],
      ["abrir_negocio_do_cliente", true],
    ]);
    expect(JSON.stringify(p[0]?.resultado)).toContain("não pode ver negócios");
    await dono.query("update agentes set responsavel_id = $2 where id = $1", [ids.sdr, ids.ana]);
  });

  it("uma pessoa dá ou corrige a nota na ficha; a outra empresa não alcança", async () => {
    const baixa = await pedir("POST", `/vendas/negocios/${ids.negocio}/nota`, "ana@sdr.invalid", {
      valor: 40,
      motivo: "Ainda vai pensar.",
    });
    expect(baixa.statusCode, baixa.body).toBe(200);
    expect(baixa.json().negocio.nota).toMatchObject({ valor: 40, motivo: "Ainda vai pensar." });
    const lista = await pedir("GET", "/vendas/negocios", "ana@sdr.invalid");
    expect(lista.json().negocios[0]).toMatchObject({ id: ids.negocio, nota: 40 });
    // Voltou a 70 ou mais: aviso de lead quente de novo (agora para a Rita, responsável).
    await pedir("POST", `/vendas/negocios/${ids.negocio}/nota`, "ana@sdr.invalid", {
      valor: 75,
      motivo: "Ligou.",
    });
    expect((await dono.query("select 1 from avisos where tipo = 'lead_quente'")).rowCount).toBe(2);
    expect(
      (
        await pedir("POST", `/vendas/negocios/${ids.negocio}/nota`, "ana@sdr.invalid", {
          valor: 101,
          motivo: "x",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await pedir("POST", `/vendas/negocios/${ids.negocio}/nota`, "ana@sdr.invalid", {
          valor: 50,
          motivo: " ",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await pedir("POST", `/vendas/negocios/${ids.negocio}/nota`, "olga@sdr.invalid", {
          valor: 10,
          motivo: "x",
        })
      ).statusCode,
    ).toBe(404);
    expect((await dono.query("select nota from negocios where id = $1", [ids.negocio])).rows[0].nota).toBe(
      75,
    );
  });
});
