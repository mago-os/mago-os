/**
 * A navegação pelo coordenador (M12-17, decisão 0135), com um modelo falso roteirizado (sem custo): abrir_tela leva o
 * destino com os filtros aceitos (o resto é descartado) na resposta; sem a permissão da tela, recusa; no Telegram, o
 * link vai no texto; abrir_formulario guarda os campos sugeridos, que só quem pediu abre, e nada é criado.
 */
import { randomBytes } from "node:crypto";
import { criarLogin, criarPoolDoLogin, embaralharSenha, registrarRotasDoLogin } from "@mago-os/nucleo/acesso";
import { registrarRotasDosAgentes } from "@mago-os/nucleo/agentes";
import {
  type OpcoesDoMotor,
  registrarRotasDaConversa,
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
import { catalogoDeModulos, criarVerificador } from "@mago-os/nucleo/permissoes";
import Fastify, { type FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const SITE = "https://teste.osmago.invalid";
const SENHA = "uma frase longa e boa para entrar";
const CHAVE = "sk-ant-api03-chave-da-navegacao-Nv01";

function ultimoResultado(p: PedidoAoModelo): string {
  const r = [...p.partes].reverse().find((x) => x.papel === "resultado");
  if (r?.papel !== "resultado") throw new Error("sem resultado");
  return r.conteudo;
}

interface Mensagem {
  autor: { tipo: string };
  texto: string;
  canal: string;
  destino?: { caminho: string; rotulo: string };
}

describe.skipIf(!bancoDisponivel)("navegação pelo coordenador", () => {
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
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.17.${ip}` },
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

  async function rodarFila() {
    while (fila.length > 0) {
      const t = fila.shift() as { empresaId: string; execucaoId: string };
      await rodarExecucao(motor, t.empresaId, t.execucaoId);
    }
  }

  /** A pessoa pede; o coordenador chama a ferramenta e responde. Devolve a última mensagem do agente. */
  async function pedirAoCoordenador(
    email: string,
    ferramenta: { nome: string; entrada: Record<string, unknown> },
    antesDeRodar?: (conversaId: string) => Promise<void>,
  ): Promise<{ resposta: Mensagem; resultado: string; conversaId: string }> {
    let resultado = "";
    roteiro = [
      () => ({ chamadas: [{ id: "n1", nome: ferramenta.nome, entrada: ferramenta.entrada }] }),
      (p) => {
        resultado = ultimoResultado(p);
        return { chamadas: [{ id: "n2", nome: "responder", entrada: { texto: "Abri para você." } }] };
      },
    ];
    const cookie = await como(email);
    const r = await pedir("POST", "/conversas/mensagens", cookie, { texto: "abre isso para mim" });
    expect(r.statusCode, r.body).toBe(201);
    const conversaId = (r.json() as { conversa: { id: string } }).conversa.id;
    if (antesDeRodar) await antesDeRodar(conversaId);
    await rodarFila();
    const aberta = (await pedir("GET", `/conversas/${conversaId}`, cookie)).json() as {
      mensagens: Mensagem[];
    };
    const resposta = aberta.mensagens.filter((m) => m.autor.tipo === "agente").at(-1) as Mensagem;
    return { resposta, resultado, conversaId };
  }

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    const e = await dono.query<{ id: string }>(
      "insert into empresas (nome) values ('Empresa Navega') returning id",
    );
    empresaId = e.rows[0]?.id as string;
    ids.ana = await criarPessoa("Ana Admin", "ana@navega.invalid", "administrador");
    ids.flora = await criarPessoa("Flora Func", "flora@navega.invalid", "funcionario");
    const outra = await dono.query<{ id: string }>(
      "insert into empresas (nome) values ('Outra Empresa') returning id",
    );
    ids.otto = await criarPessoa(
      "Otto Outra",
      "otto@navega.invalid",
      "administrador",
      outra.rows[0]?.id as string,
    );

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
    const acordar = (empresa: string, execucaoId: string) => fila.push({ empresaId: empresa, execucaoId });
    registrarRotasDosAgentes(app, {
      verificador,
      poolApp,
      carteiro,
      urlPublica: SITE,
      acordar,
    } as Parameters<typeof registrarRotasDosAgentes>[1]);
    const cofre = criarCofre({ atual: { versao: 1, chave: randomBytes(32) }, anteriores: [] });
    registrarRotasDasContasDeIa(app, {
      verificador,
      poolApp,
      cofre,
      provedores: provedoresFalsos({ [CHAVE]: ["modelo-bom"] }),
      ambiente: "teste",
    });
    const opcoesMcp = {
      poolApp,
      carteiro,
      urlPublica: SITE,
      log: app.log,
      origem: { canal: "sistema" as const, ip: null, aparelho: null },
    };
    registrarRotasDaConversa(app, {
      verificador,
      poolApp,
      catalogo: catalogoDeModulos(),
      opcoesMcp,
      acordar,
    });
    motor = {
      poolApp,
      cofre,
      modelos: {
        conversar: async (a, p) => {
          pedidos.push(p);
          const passo = roteiro.shift();
          return modelosFalsos(passo ? [passo] : []).conversar(a, p);
        },
      },
      catalogo: catalogoDeModulos(),
      opcoesMcp,
      log: { error: () => {}, warn: () => {} },
      acordar,
    };
    await app.ready();

    const ana = await como("ana@navega.invalid");
    const agentes = (await pedir("GET", "/agentes", ana)).json() as { id: string; papel: string }[];
    ids.coordenador = agentes.find((a) => a.papel === "coordenador")?.id as string;
    const conta = await pedir("POST", "/ia/contas", ana, {
      nome: "Principal",
      provedor: "anthropic",
      chave: CHAVE,
    });
    expect(conta.statusCode, conta.body).toBe(201);
    const liberar = await pedir("POST", `/ia/contas/${conta.json().id}/modelos`, ana, {
      modelos: [{ modelo: "modelo-bom", liberado: true }],
    });
    expect(liberar.statusCode, liberar.body).toBe(200);
    const escolha = await pedir("POST", `/agentes/${ids.coordenador}/modelos`, ana, {
      modelos: { principal: { contaId: conta.json().id, modelo: "modelo-bom" }, reserva: null },
    });
    expect(escolha.statusCode, escolha.body).toBe(200);
    const retomar = await pedir("POST", `/agentes/${ids.coordenador}/retomar`, ana, {});
    expect(retomar.statusCode).toBe(200);
  });

  afterAll(async () => {
    await app?.close();
    await poolApp?.end();
    await poolAcesso?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("abrir_tela leva o destino com os filtros aceitos e descarta o resto", async () => {
    const { resposta, resultado } = await pedirAoCoordenador("ana@navega.invalid", {
      nome: "abrir_tela",
      entrada: { destino: "tarefas", filtros: { visao: "kanban", prazo: "atrasadas", texto: "x" } },
    });
    expect(resposta.destino).toEqual({ caminho: "/tarefas?visao=kanban&prazo=atrasadas", rotulo: "Tarefas" });
    expect(resposta.texto).toBe("Abri para você.");
    expect(resultado).toContain("filtrosIgnorados");
  });

  it("abrir_tela com id monta o caminho da ficha; sem id, recusa", async () => {
    const id = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
    const { resposta } = await pedirAoCoordenador("ana@navega.invalid", {
      nome: "abrir_tela",
      entrada: { destino: "contato", filtros: { id } },
    });
    expect(resposta.destino).toEqual({ caminho: `/contatos/${id}`, rotulo: "Ficha do contato" });
    const sem = await pedirAoCoordenador("ana@navega.invalid", {
      nome: "abrir_tela",
      entrada: { destino: "contato" },
    });
    expect(sem.resultado).toContain("mande o id");
    expect(sem.resposta.destino).toBeUndefined();
  });

  it("sem a permissão da tela, recusa e nada abre", async () => {
    const { resposta, resultado } = await pedirAoCoordenador("flora@navega.invalid", {
      nome: "abrir_tela",
      entrada: { destino: "fluxo_de_caixa" },
    });
    expect(resultado).toContain("não tem acesso a essa tela");
    expect(resposta.destino).toBeUndefined();
  });

  it("no Telegram, o link completo vai junto do texto", async () => {
    const { resposta } = await pedirAoCoordenador(
      "ana@navega.invalid",
      { nome: "abrir_tela", entrada: { destino: "agenda", filtros: { dia: "2026-12-21" } } },
      async (conversaId) => {
        await dono.query("update mensagens_de_conversa set canal = 'telegram' where conversa_id = $1", [
          conversaId,
        ]);
      },
    );
    expect(resposta.canal).toBe("telegram");
    expect(resposta.texto).toBe(`Abri para você.\n\nAgenda: ${SITE}/agenda?dia=2026-12-21`);
  });

  it("abrir_formulario guarda os campos, só quem pediu abre e nada é criado", async () => {
    const antes = await dono.query("select count(*)::int as n from tarefas");
    const { resposta } = await pedirAoCoordenador("ana@navega.invalid", {
      nome: "abrir_formulario",
      entrada: {
        formulario: "tarefa",
        campos: { titulo: "Revisar o contrato", responsavelId: ids.flora, prazo: "2026-12-26" },
      },
    });
    const caminho = resposta.destino?.caminho as string;
    expect(caminho).toMatch(/^\/tarefas\?rascunho=[0-9a-f-]{36}$/);
    const rascunhoId = caminho.split("=")[1] as string;
    const depois = await dono.query("select count(*)::int as n from tarefas");
    expect(depois.rows[0]).toEqual(antes.rows[0]);

    const daAna = await pedir("GET", `/conversas/rascunhos/${rascunhoId}`, await como("ana@navega.invalid"));
    expect(daAna.json()).toMatchObject({
      rascunho: {
        id: rascunhoId,
        formulario: "tarefa",
        campos: { titulo: "Revisar o contrato", responsavelId: ids.flora, prazo: "2026-12-26" },
      },
    });
    const daFlora = await pedir(
      "GET",
      `/conversas/rascunhos/${rascunhoId}`,
      await como("flora@navega.invalid"),
    );
    expect(daFlora.json()).toEqual({ rascunho: null });
    const doOtto = await pedir(
      "GET",
      `/conversas/rascunhos/${rascunhoId}`,
      await como("otto@navega.invalid"),
    );
    expect(doOtto.json()).toEqual({ rascunho: null });

    await dono.query(
      "update rascunhos_de_formulario set vence_em = now() - interval '1 minute' where id = $1",
      [rascunhoId],
    );
    const vencido = await pedir(
      "GET",
      `/conversas/rascunhos/${rascunhoId}`,
      await como("ana@navega.invalid"),
    );
    expect(vencido.json()).toEqual({ rascunho: null });
  });

  it("formulário sem permissão de cadastrar é recusado", async () => {
    const { resultado, resposta } = await pedirAoCoordenador("flora@navega.invalid", {
      nome: "abrir_formulario",
      entrada: { formulario: "conta_a_pagar", campos: { descricao: "Aluguel", valorCentavos: 150000 } },
    });
    expect(resultado).toContain("não pode cadastrar");
    expect(resposta.destino).toBeUndefined();
  });
});
