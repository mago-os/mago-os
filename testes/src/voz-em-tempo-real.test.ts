/**
 * A voz em tempo real com o coordenador (M12-16, decisão 0134), com o provedor falso (sem custo): a conta da empresa
 * (uma só), quem pode usar, o aviso da primeira vez, a sessão (o primeiro minuto, os avisos da tela, o fim sem sinal),
 * o limite mensal com o aviso aos 80% e o fim da conversa falada (segue por escrito), a ElevenLabs guardando o agente criado e
 * outra empresa sem acesso.
 */
import { randomBytes } from "node:crypto";
import { PERSONAGENS } from "@mago-os/contratos";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { type Cofre, criarCofre } from "@mago-os/nucleo/contas-de-ia";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import { registrarRotasDaVozEmTempoReal, vozEmTempoRealFalsa } from "@mago-os/nucleo/voz-em-tempo-real";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";

describe.skipIf(!bancoDisponivel)("voz em tempo real com o coordenador", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolAcesso: pg.Pool;
  let poolApp: pg.Pool;
  let app: FastifyInstance;
  let cofre: Cofre;
  let empresaId: string;
  let outraId: string;
  let ip = 0;
  const ids: Record<string, string> = {};
  const voz = vozEmTempoRealFalsa();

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
         values ($1, $2, $3, null, 'ativo', now(), now() + ($4 || ' seconds')::interval)`,
      [empresa, id, perfil, String(Object.keys(ids).length)],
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
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.16.${ip}` },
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

  async function novaConta(
    nome: string,
    provedor: string,
    final: string,
    empresa = empresaId,
  ): Promise<string> {
    return comEmpresa(poolApp, empresa, async (c) => {
      const id = crypto.randomUUID();
      const cifrada = await cofre.guardarChaveDeIa(c, empresa, id, `chave-da-voz-${final}`);
      await c.query(
        `insert into contas_de_ia (id, empresa_id, nome, provedor, credencial, endereco, chave_cifrada, final_da_chave, criada_por)
         values ($1, empresa_ativa(), $2, $3, 'chave_de_api', $4, $5, $6,
                 (select pessoa_id from vinculos where empresa_id = empresa_ativa() limit 1))`,
        [
          id,
          nome,
          provedor,
          provedor === "compativel_openai" ? "https://api.openai.invalid/v1" : null,
          cifrada,
          final,
        ],
      );
      return id;
    });
  }

  async function consumo(): Promise<{ custo: number; linhas: number }> {
    const r = await dono.query<{ custo: string; linhas: string }>(
      `select coalesce(sum(custo_micros), 0) as custo, count(*) as linhas from consumo_de_ia
        where empresa_id = $1 and tipo = 'voz_em_tempo_real'`,
      [empresaId],
    );
    return { custo: Number(r.rows[0]?.custo), linhas: Number(r.rows[0]?.linhas) };
  }

  /** Faz o último sinal da sessão ficar no passado (o minuto seguinte conta). */
  async function passarUmMinuto(sessaoId: string) {
    await dono.query(
      "update sessoes_de_voz set ultimo_sinal_em = now() - interval '61 seconds', iniciada_em = iniciada_em - interval '61 seconds' where id = $1",
      [sessaoId],
    );
  }

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    empresaId = (
      await dono.query<{ id: string }>("insert into empresas (nome) values ('Empresa da Voz') returning id")
    ).rows[0]?.id as string;
    outraId = (
      await dono.query<{ id: string }>("insert into empresas (nome) values ('Outra Empresa') returning id")
    ).rows[0]?.id as string;
    ids.ana = await criarPessoa("Ana Admin", "ana@voz.invalid", "administrador");
    ids.flora = await criarPessoa("Flora Func", "flora@voz.invalid", "funcionario");
    ids.gil = await criarPessoa("Gil Gerente", "gil@voz.invalid", "administrador");
    ids.otto = await criarPessoa("Otto Outra", "otto@voz.invalid", "administrador", outraId);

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
    cofre = criarCofre({ atual: { versao: 1, chave: randomBytes(32) }, anteriores: [] });
    registrarRotasDaVozEmTempoReal(app, { verificador, poolApp, cofre, voz });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("sem conta de voz em tempo real, ninguém abre a sessão e a tela sabe por quê", async () => {
    const minha = await pedir("GET", "/voz/minha", "flora@voz.invalid");
    expect(minha.statusCode).toBe(200);
    expect(minha.json()).toMatchObject({
      preferencia: "texto",
      avisoAceito: false,
      tempoReal: { liberada: false, motivo: "A empresa ainda não tem uma conta de voz em tempo real." },
    });
    const s = await pedir("POST", "/voz/sessoes", "ana@voz.invalid");
    expect(s.statusCode).toBe(409);
    expect(voz.pedidos).toHaveLength(0);
  });

  it("a conta da voz em tempo real é uma por empresa e só de OpenAI, ElevenLabs ou Google por chave", async () => {
    ids.anthropic = await novaConta("Anthropic", "anthropic", "0001");
    ids.openai = await novaConta("OpenAI", "compativel_openai", "0002");
    ids.google = await novaConta("Google", "google", "0003");
    const recusa = await pedir("POST", `/ia/contas/${ids.anthropic}/tempo-real`, "ana@voz.invalid", {
      modelo: "claude-voz",
    });
    expect(recusa.statusCode).toBe(400);
    expect(recusa.json().code).toBe("NAO_FALA_EM_TEMPO_REAL");

    const a = await pedir("POST", `/ia/contas/${ids.openai}/tempo-real`, "ana@voz.invalid", {
      modelo: "gpt-realtime-2.1-mini",
    });
    expect(a.statusCode).toBe(200);
    const b = await pedir("POST", `/ia/contas/${ids.google}/tempo-real`, "ana@voz.invalid", {
      modelo: "gemini-live-1",
    });
    expect(b.statusCode).toBe(200);
    const escolhidas = await dono.query<{ id: string }>(
      "select id from contas_de_ia where empresa_id = $1 and modelo_de_tempo_real is not null",
      [empresaId],
    );
    expect(escolhidas.rows.map((l) => l.id)).toEqual([ids.google]);

    // Quem só conversa com o coordenador não escolhe a conta.
    const flora = await pedir("POST", `/ia/contas/${ids.openai}/tempo-real`, "flora@voz.invalid", {
      modelo: "gpt-realtime-2.1-mini",
    });
    expect(flora.statusCode).toBe(403);
  });

  it("começa liberada para ninguém; o administrador libera por perfil ou pessoa", async () => {
    const painel = await pedir("GET", "/voz", "ana@voz.invalid");
    expect(painel.json()).toMatchObject({
      configuracao: { tempoReal: "ninguem", limiteMensal: null },
      conta: { id: ids.google, provedor: "google", modelo: "gemini-live-1" },
      gastoDoMes: 0,
    });
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().tempoReal).toMatchObject({
      liberada: false,
      motivo: "A empresa não liberou a voz em tempo real para você.",
    });
    expect(
      (
        await pedir("POST", "/voz/configuracao", "flora@voz.invalid", {
          tempoReal: "todos",
          perfis: [],
          pessoas: [],
          voz: null,
          limiteMensal: null,
        })
      ).statusCode,
    ).toBe(403);
    const semNinguem = await pedir("POST", "/voz/configuracao", "ana@voz.invalid", {
      tempoReal: "alguns",
      perfis: [],
      pessoas: [],
      voz: null,
      limiteMensal: null,
    });
    expect(semNinguem.statusCode).toBe(400);

    // Pessoas de outra empresa saem da lista; o perfil libera quem tem ele.
    const salvo = await pedir("POST", "/voz/configuracao", "ana@voz.invalid", {
      tempoReal: "alguns",
      perfis: ["funcionario"],
      pessoas: [ids.otto],
      voz: "Kore",
      limiteMensal: null,
    });
    expect(salvo.statusCode).toBe(200);
    expect(salvo.json().pessoas).toEqual([]);
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().tempoReal.liberada).toBe(true);
    expect((await pedir("GET", "/voz/minha", "gil@voz.invalid")).json().tempoReal.liberada).toBe(false);
    const gil = await pedir("POST", "/voz/configuracao", "ana@voz.invalid", {
      tempoReal: "alguns",
      perfis: ["funcionario"],
      pessoas: [ids.gil, ids.otto],
      voz: "Kore",
      limiteMensal: null,
    });
    expect(gil.json().pessoas).toEqual([ids.gil]);
    expect((await pedir("GET", "/voz/minha", "gil@voz.invalid")).json().tempoReal.liberada).toBe(true);
  });

  it("na primeira vez, a pessoa aceita o aviso de que o áudio vai para o provedor", async () => {
    const sem = await pedir("POST", "/voz/minha", "flora@voz.invalid", { voz: "tempo_real" });
    expect(sem.statusCode).toBe(400);
    expect(sem.json().code).toBe("AVISO_NAO_ACEITO");
    const com = await pedir("POST", "/voz/minha", "flora@voz.invalid", {
      voz: "tempo_real",
      aceitoOAviso: true,
    });
    expect(com.json()).toMatchObject({ preferencia: "tempo_real", avisoAceito: true });
    // Voltar a só texto e de novo ao tempo real não pede o aviso outra vez.
    await pedir("POST", "/voz/minha", "flora@voz.invalid", { voz: "texto" });
    expect((await pedir("POST", "/voz/minha", "flora@voz.invalid", { voz: "tempo_real" })).statusCode).toBe(
      200,
    );
  });

  it("o rosto da conversa: o padrão da empresa, a escolha da pessoa e o desligado (M12-18)", async () => {
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().rosto).toEqual({
      efetivo: "mago_neon",
      escolhido: null,
      padrao: "mago_neon",
      podeEscolher: true,
    });
    // A pessoa escolhe o holograma; a voz fica a que estava.
    const holograma = await pedir("POST", "/voz/minha", "flora@voz.invalid", { rosto: "holograma" });
    expect(holograma.json()).toMatchObject({
      preferencia: "tempo_real",
      rosto: { efetivo: "holograma", escolhido: "holograma" },
    });
    expect((await pedir("POST", "/voz/minha", "flora@voz.invalid", { rosto: "dragao" })).statusCode).toBe(
      400,
    );
    // Os de pontos saíram da galeria (decisão 0148).
    expect((await pedir("POST", "/voz/minha", "flora@voz.invalid", { rosto: "gato" })).statusCode).toBe(400);
    for (const rosto of PERSONAGENS)
      expect((await pedir("POST", "/voz/minha", "flora@voz.invalid", { rosto })).json().rosto.efetivo).toBe(
        rosto,
      );
    await pedir("POST", "/voz/minha", "flora@voz.invalid", { rosto: "holograma" });
    // Mudar a voz não mexe no rosto.
    await pedir("POST", "/voz/minha", "flora@voz.invalid", { voz: "texto" });
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().rosto.efetivo).toBe("holograma");

    // A empresa muda o padrão e tira a escolha: vale o padrão; o "desligado" a pessoa sempre pode.
    const atual = (await pedir("GET", "/voz", "ana@voz.invalid")).json().configuracao;
    expect(atual).toMatchObject({ personagem: "mago_neon", pessoasEscolhemPersonagem: true });
    const salvo = await pedir("POST", "/voz/configuracao", "ana@voz.invalid", {
      ...atual,
      personagem: "androide",
      pessoasEscolhemPersonagem: false,
    });
    expect(salvo.json()).toMatchObject({ personagem: "androide", pessoasEscolhemPersonagem: false });
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().rosto).toEqual({
      efetivo: "androide",
      escolhido: "holograma",
      padrao: "androide",
      podeEscolher: false,
    });
    await pedir("POST", "/voz/minha", "flora@voz.invalid", { rosto: "desligado" });
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().rosto.efetivo).toBe("desligado");
    // Salvar sem os campos do rosto mantém o que estava.
    const { personagem: _p, pessoasEscolhemPersonagem: _e, ...semRosto } = atual;
    expect(
      (
        await pedir("POST", "/voz/configuracao", "ana@voz.invalid", {
          ...semRosto,
          pessoasEscolhemPersonagem: true,
        })
      ).json().personagem,
    ).toBe("androide");
    // Um rosto antigo que a versão anterior da API gravou durante a publicação vale como o padrão (decisão 0148).
    await dono.query("update configuracoes_de_voz set personagem = 'robo' where empresa_id = $1", [
      empresaId,
    ]);
    await dono.query("update preferencias_de_voz set rosto = 'gato' where empresa_id = $1", [empresaId]);
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().rosto).toMatchObject({
      efetivo: "mago_neon",
      escolhido: null,
      padrao: "mago_neon",
    });
    await dono.query("update configuracoes_de_voz set personagem = 'androide' where empresa_id = $1", [
      empresaId,
    ]);
    // Voltar ao padrão da empresa.
    await pedir("POST", "/voz/minha", "flora@voz.invalid", { rosto: null });
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().rosto.efetivo).toBe("androide");
    await pedir("POST", "/voz/minha", "flora@voz.invalid", { voz: "tempo_real" });
  });

  it("o nome do coordenador: o do agente, a chave da empresa e o nome de cada pessoa (decisão 0147)", async () => {
    // Sem coordenador cadastrado, o nome é "Coordenador"; com ele, o nome do agente.
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().nomeDoCoordenador).toEqual({
      efetivo: "Coordenador",
      escolhido: null,
      padrao: "Coordenador",
      podeEscolher: false,
    });
    const coordenador = (
      await dono.query<{ id: string }>(
        `insert into agentes (empresa_id, nome, tipo, papel, responsavel_id)
         values ($1, 'Mago', 'interno', 'coordenador', $2) returning id`,
        [empresaId, ids.ana],
      )
    ).rows[0]?.id as string;
    await dono.query(
      `insert into agentes (empresa_id, nome, tipo, papel, especialidade, responde_a_id, responsavel_id)
       values ($1, 'Gerente de projetos', 'interno', 'especialista', 'gerente_de_projetos', $2, $3)`,
      [empresaId, coordenador, ids.ana],
    );
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().nomeDoCoordenador.efetivo).toBe(
      "Mago",
    );
    // Com a chave desligada (o padrão), a pessoa não escolhe.
    const fechado = await pedir("POST", "/voz/minha", "flora@voz.invalid", { nomeDoCoordenador: "Merlin" });
    expect(fechado.statusCode).toBe(403);
    expect(fechado.json().code).toBe("NOME_DO_COORDENADOR_FECHADO");
    // O administrador liga a chave; salvar sem o campo mantém o que estava.
    const atual = (await pedir("GET", "/voz", "ana@voz.invalid")).json().configuracao;
    expect(atual.pessoasEscolhemNome).toBe(false);
    await pedir("POST", "/voz/configuracao", "ana@voz.invalid", { ...atual, pessoasEscolhemNome: true });
    const { pessoasEscolhemNome: _n, ...semNome } = atual;
    expect(
      (await pedir("POST", "/voz/configuracao", "ana@voz.invalid", semNome)).json().pessoasEscolhemNome,
    ).toBe(true);
    // O nome de outro agente não vale; o da pessoa vale só para ela.
    const deOutro = await pedir("POST", "/voz/minha", "flora@voz.invalid", {
      nomeDoCoordenador: " gerente de PROJETOS ",
    });
    expect(deOutro.statusCode).toBe(409);
    expect(deOutro.json().code).toBe("NOME_DE_OUTRO_AGENTE");
    expect(
      (await pedir("POST", "/voz/minha", "flora@voz.invalid", { nomeDoCoordenador: "x".repeat(41) }))
        .statusCode,
    ).toBe(400);
    const merlin = await pedir("POST", "/voz/minha", "flora@voz.invalid", { nomeDoCoordenador: "  Merlin " });
    expect(merlin.json().nomeDoCoordenador).toEqual({
      efetivo: "Merlin",
      escolhido: "Merlin",
      padrao: "Mago",
      podeEscolher: true,
    });
    expect((await pedir("GET", "/voz/minha", "ana@voz.invalid")).json().nomeDoCoordenador.efetivo).toBe(
      "Mago",
    );
    // Mudar a voz ou o rosto não mexe no nome.
    await pedir("POST", "/voz/minha", "flora@voz.invalid", { rosto: "holograma" });
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().nomeDoCoordenador.escolhido).toBe(
      "Merlin",
    );
    await pedir("POST", "/voz/minha", "flora@voz.invalid", { rosto: null });
    // A chave desligada: todos voltam ao da empresa, e o nome da pessoa fica guardado.
    await pedir("POST", "/voz/configuracao", "ana@voz.invalid", { ...atual, pessoasEscolhemNome: false });
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().nomeDoCoordenador).toMatchObject({
      efetivo: "Mago",
      escolhido: "Merlin",
      podeEscolher: false,
    });
    // Ligada de novo, volta o Merlin (a sessão de voz abaixo se apresenta como ele).
    await pedir("POST", "/voz/configuracao", "ana@voz.invalid", { ...atual, pessoasEscolhemNome: true });
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().nomeDoCoordenador.efetivo).toBe(
      "Merlin",
    );
  });

  it("a sessão conta o primeiro minuto, cada minuto avisado e fecha sem sinal", async () => {
    const s = await pedir("POST", "/voz/sessoes", "flora@voz.invalid");
    expect(s.statusCode).toBe(201);
    const sessao = s.json();
    expect(sessao).toMatchObject({ provedor: "falso", modelo: "gemini-live-1", conexao: { tipo: "falso" } });
    expect(voz.pedidos.at(-1)).toMatchObject({
      conta: { provedor: "google", chave: "chave-da-voz-0003", modelo: "gemini-live-1" },
      voz: "Kore",
    });
    // Decisão 0147: a voz se apresenta pelo nome que a Flora usa para o coordenador.
    expect(voz.pedidos.at(-1)?.instrucoes).toContain("Você é Merlin, o coordenador da empresa no Mago OS");
    expect(await consumo()).toEqual({ custo: 30_000, linhas: 1 });
    const pessoa = await dono.query<{ pessoa_id: string }>(
      "select pessoa_id from consumo_de_ia where tipo = 'voz_em_tempo_real' limit 1",
    );
    expect(pessoa.rows[0]?.pessoa_id).toBe(ids.flora);

    // Aviso logo depois de abrir não conta de novo.
    expect((await pedir("POST", `/voz/sessoes/${sessao.id}/minuto`, "flora@voz.invalid")).json()).toEqual({
      continua: true,
      motivo: null,
    });
    await passarUmMinuto(sessao.id);
    expect(
      (await pedir("POST", `/voz/sessoes/${sessao.id}/minuto`, "flora@voz.invalid")).json().continua,
    ).toBe(true);
    expect(await consumo()).toEqual({ custo: 60_000, linhas: 2 });

    // Outra empresa e outra pessoa não mexem na sessão.
    expect((await pedir("POST", `/voz/sessoes/${sessao.id}/minuto`, "otto@voz.invalid")).statusCode).toBe(
      404,
    );
    expect((await pedir("POST", `/voz/sessoes/${sessao.id}/minuto`, "ana@voz.invalid")).statusCode).toBe(404);

    // A tela parou de avisar: a sessão fecha quando alguém abre outra.
    await dono.query(
      "update sessoes_de_voz set ultimo_sinal_em = now() - interval '3 minutes' where id = $1",
      [sessao.id],
    );
    await pedir("POST", "/voz/sessoes", "gil@voz.invalid");
    const fechada = await dono.query<{ motivo_do_fim: string }>(
      "select motivo_do_fim from sessoes_de_voz where id = $1",
      [sessao.id],
    );
    expect(fechada.rows[0]?.motivo_do_fim).toBe("sem_sinal");
    expect(
      (await pedir("POST", `/voz/sessoes/${sessao.id}/minuto`, "flora@voz.invalid")).json().continua,
    ).toBe(false);
  });

  it("passou de 15 minutos: a sessão termina e a tela abre outra", async () => {
    const s = (await pedir("POST", "/voz/sessoes", "flora@voz.invalid")).json();
    await dono.query(
      "update sessoes_de_voz set iniciada_em = now() - interval '17 minutes', ultimo_sinal_em = now() - interval '61 seconds' where id = $1",
      [s.id],
    );
    const r = await pedir("POST", `/voz/sessoes/${s.id}/minuto`, "flora@voz.invalid");
    expect(r.json()).toEqual({ continua: false, motivo: "A sessão passou de 15 minutos." });
    const enc = await pedir("POST", `/voz/sessoes/${s.id}/encerrar`, "flora@voz.invalid", {
      motivo: "terminou_o_tempo",
    });
    expect(enc.statusCode).toBe(204);
  });

  it("aos 80% do limite avisa os administradores uma vez; no limite a conversa falada para", async () => {
    await dono.query("delete from consumo_de_ia where empresa_id = $1", [empresaId]);
    // US$ 0,10 de limite: com US$ 0,03 por minuto, o terceiro minuto passa de 80% e o quarto do limite.
    await pedir("POST", "/voz/configuracao", "ana@voz.invalid", {
      tempoReal: "todos",
      perfis: [],
      pessoas: [],
      voz: null,
      limiteMensal: 10,
    });
    const s = (await pedir("POST", "/voz/sessoes", "flora@voz.invalid")).json();
    for (let i = 0; i < 2; i++) {
      await passarUmMinuto(s.id);
      expect((await pedir("POST", `/voz/sessoes/${s.id}/minuto`, "flora@voz.invalid")).json().continua).toBe(
        true,
      );
    }
    const avisos = await dono.query<{ pessoa_id: string }>(
      "select pessoa_id from avisos where empresa_id = $1 and tipo = 'voz_em_tempo_real_perto_do_limite'",
      [empresaId],
    );
    expect(avisos.rows.map((l) => l.pessoa_id).sort()).toEqual([ids.ana, ids.gil].sort());
    await passarUmMinuto(s.id);
    expect((await pedir("POST", `/voz/sessoes/${s.id}/minuto`, "flora@voz.invalid")).json().continua).toBe(
      true,
    );
    await passarUmMinuto(s.id);
    expect((await pedir("POST", `/voz/sessoes/${s.id}/minuto`, "flora@voz.invalid")).json()).toEqual({
      continua: false,
      motivo: "o limite de voz em tempo real deste mês acabou",
    });
    expect(
      (
        await dono.query(
          "select 1 from avisos where empresa_id = $1 and tipo = 'voz_em_tempo_real_perto_do_limite'",
          [empresaId],
        )
      ).rowCount,
    ).toBe(2);
    const nova = await pedir("POST", "/voz/sessoes", "flora@voz.invalid");
    expect(nova.statusCode).toBe(409);
    expect((await pedir("GET", "/voz/minha", "flora@voz.invalid")).json().tempoReal).toMatchObject({
      liberada: false,
      motivo: "Sem voz em tempo real agora: o limite de voz em tempo real deste mês acabou.",
    });
    await pedir("POST", "/voz/configuracao", "ana@voz.invalid", {
      tempoReal: "todos",
      perfis: [],
      pessoas: [],
      voz: null,
      limiteMensal: null,
    });
  });

  it("na ElevenLabs, o agente criado na primeira sessão fica guardado", async () => {
    ids.eleven = await novaConta("ElevenLabs", "elevenlabs", "0004");
    await pedir("POST", `/ia/contas/${ids.eleven}/tempo-real`, "ana@voz.invalid", {
      modelo: "eleven_flash_v2_5",
    });
    expect((await pedir("POST", "/voz/sessoes", "ana@voz.invalid")).statusCode).toBe(201);
    const conta = await dono.query<{ agente_no_provedor: string | null }>(
      "select agente_no_provedor from contas_de_ia where id = $1",
      [ids.eleven],
    );
    expect(conta.rows[0]?.agente_no_provedor).toBe("agente_falso");
    await pedir("POST", "/voz/sessoes", "ana@voz.invalid");
    expect(voz.pedidos.at(-1)?.conta.agenteNoProvedor).toBe("agente_falso");
  });

  it("o provedor falhou: a tela recebe o motivo e nada é cobrado", async () => {
    const antes = await consumo();
    voz.falhar = true;
    const r = await pedir("POST", "/voz/sessoes", "ana@voz.invalid");
    voz.falhar = false;
    expect(r.statusCode).toBe(424);
    expect(r.json().code).toBe("PROVEDOR_DE_VOZ_FALHOU");
    expect(await consumo()).toEqual(antes);
  });

  it("a reserva abre quando a principal falha, com a voz padrão dela e um aviso por dia (decisão 0141)", async () => {
    // A principal agora é a ElevenLabs; a OpenAI vira a reserva, sem tirar a principal.
    const r = await pedir("POST", `/ia/contas/${ids.openai}/tempo-real`, "ana@voz.invalid", {
      modelo: "gpt-realtime-2.1-mini",
      reserva: true,
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ reserva: true });
    const escolhidas = await dono.query<{ id: string; tempo_real_reserva: boolean }>(
      `select id, tempo_real_reserva from contas_de_ia
        where empresa_id = $1 and modelo_de_tempo_real is not null order by tempo_real_reserva`,
      [empresaId],
    );
    expect(escolhidas.rows).toEqual([
      { id: ids.eleven, tempo_real_reserva: false },
      { id: ids.openai, tempo_real_reserva: true },
    ]);
    await dono.query("update configuracoes_de_voz set voz = 'alloy' where empresa_id = $1", [empresaId]);

    // A principal funciona: a reserva nem é tentada.
    voz.pedidos.length = 0;
    expect((await pedir("POST", "/voz/sessoes", "ana@voz.invalid")).statusCode).toBe(201);
    expect(voz.pedidos.map((p) => p.conta.id)).toEqual([ids.eleven]);

    // A principal falha ao abrir: abre a reserva, com a voz padrão dela (outro provedor).
    voz.pedidos.length = 0;
    voz.falharConta = ids.eleven as string;
    const s = await pedir("POST", "/voz/sessoes", "ana@voz.invalid");
    expect(s.statusCode).toBe(201);
    expect(voz.pedidos.map((p) => [p.conta.id, p.voz])).toEqual([
      [ids.eleven, "alloy"],
      [ids.openai, null],
    ]);
    const sessao = await dono.query<{ conta_id: string }>(
      "select conta_id from sessoes_de_voz where id = $1",
      [s.json().id],
    );
    expect(sessao.rows[0]?.conta_id).toBe(ids.openai);
    const avisos = async () =>
      (
        await dono.query<{ pessoa_id: string; texto: string }>(
          "select pessoa_id, texto from avisos where empresa_id = $1 and tipo = 'voz_reserva_entrou' order by pessoa_id",
          [empresaId],
        )
      ).rows;
    const primeiros = await avisos();
    expect(primeiros.map((a) => a.pessoa_id).sort()).toEqual([ids.ana, ids.gil].sort());
    expect(primeiros[0]?.texto).toContain(
      'A conta "ElevenLabs" falhou na voz em tempo real e a reserva "OpenAI"',
    );

    // De novo no mesmo dia: abre a reserva, sem aviso novo.
    expect((await pedir("POST", "/voz/sessoes", "ana@voz.invalid")).statusCode).toBe(201);
    expect(await avisos()).toHaveLength(2);

    // A principal abriu, mas o provedor fechou no navegador: a tela pede só a reserva.
    voz.pedidos.length = 0;
    voz.falharConta = null;
    const pelaTela = await pedir("POST", "/voz/sessoes", "ana@voz.invalid", {
      reserva: { motivo: "A ElevenLabs recusou a conversa: os créditos da conta podem ter acabado." },
    });
    expect(pelaTela.statusCode).toBe(201);
    expect(voz.pedidos.map((p) => p.conta.id)).toEqual([ids.openai]);
    expect(await avisos()).toHaveLength(2);
    expect(
      (await pedir("POST", "/voz/sessoes", "ana@voz.invalid", { reserva: { motivo: "" } })).statusCode,
    ).toBe(400);
    voz.falharConta = ids.eleven as string;

    // As duas falham: a tela recebe o motivo.
    voz.falhar = true;
    const falhou = await pedir("POST", "/voz/sessoes", "ana@voz.invalid");
    voz.falhar = false;
    voz.falharConta = null;
    expect(falhou.statusCode).toBe(424);

    // Tirar a reserva deixa só a principal.
    await pedir("POST", `/ia/contas/${ids.openai}/tempo-real`, "ana@voz.invalid", { modelo: null });
    await dono.query("update configuracoes_de_voz set voz = null where empresa_id = $1", [empresaId]);
    const depois = await dono.query<{ id: string }>(
      "select id from contas_de_ia where empresa_id = $1 and modelo_de_tempo_real is not null",
      [empresaId],
    );
    expect(depois.rows.map((l) => l.id)).toEqual([ids.eleven]);
    // Sem reserva, o pedido da reserva volta com o código para a tela mostrar o motivo da principal.
    const semReserva = await pedir("POST", "/voz/sessoes", "ana@voz.invalid", {
      reserva: { motivo: "fechou" },
    });
    expect(semReserva.statusCode).toBe(409);
    expect(semReserva.json()).toMatchObject({ code: "SEM_RESERVA" });
  });

  it("outra empresa não vê a configuração nem a conta desta", async () => {
    const painel = await pedir("GET", "/voz", "otto@voz.invalid");
    expect(painel.json()).toMatchObject({
      conta: null,
      configuracao: { tempoReal: "ninguem" },
      gastoDoMes: 0,
    });
    expect(
      (
        await pedir("POST", `/ia/contas/${ids.google}/tempo-real`, "otto@voz.invalid", {
          modelo: "gemini-live-1",
        })
      ).statusCode,
    ).toBe(404);
  });
});
