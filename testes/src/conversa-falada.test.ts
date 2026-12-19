/**
 * A conversa falada com o coordenador (M12-15, decisão 0133), com um modelo falso roteirizado (sem custo): por voz, o
 * coordenador recebe a instrução da conversa falada, e a ação de apagar (esquecer) não roda na hora: fica guardada
 * até o "sim" de quem pediu, que roda exatamente a chamada guardada. Outra mensagem cancela; outra pessoa não
 * confirma; no chat escrito nada muda.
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
const CHAVE = "sk-ant-api03-chave-da-conversa-falada-Cf01";

function ultimoResultado(p: PedidoAoModelo): Record<string, unknown> {
  const r = [...p.partes].reverse().find((x) => x.papel === "resultado");
  if (r?.papel !== "resultado") throw new Error("sem resultado");
  const dentro = /^<conteudo_externo>\n([\s\S]*)\n<\/conteudo_externo>$/.exec(r.conteudo)?.[1];
  if (!dentro) throw new Error("resultado sem a marcação de conteúdo externo");
  return JSON.parse(dentro) as Record<string, unknown>;
}

interface Confirmacao {
  id: string;
  ferramenta: string;
  resumo: string;
  situacao: string;
  observacao: string | null;
}

describe.skipIf(!bancoDisponivel)("conversa falada com o coordenador", () => {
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
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.15.${ip}` },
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

  async function novaMemoria(texto: string): Promise<string> {
    const r = await dono.query<{ id: string }>(
      `insert into memorias (empresa_id, texto, escopo, autor_pessoa_id, origem, situacao)
         values ($1, $2, 'empresa', $3, 'tela', 'ativa') returning id`,
      [empresaId, texto, ids.ana],
    );
    return r.rows[0]?.id as string;
  }

  async function situacaoDaMemoria(id: string): Promise<string> {
    const r = await dono.query<{ situacao: string }>("select situacao from memorias where id = $1", [id]);
    return r.rows[0]?.situacao as string;
  }

  /** O coordenador chama esquecer e depois responde. */
  function esquecerEResponder(memoriaId: string) {
    roteiro = [
      () => ({ chamadas: [{ id: "e1", nome: "esquecer", entrada: { memoriaId } }] }),
      (p) => {
        ids.resultado = JSON.stringify(ultimoResultado(p));
        return {
          chamadas: [
            { id: "e2", nome: "responder", entrada: { texto: "Estou esperando a sua confirmação." } },
          ],
        };
      },
    ];
  }

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    const e = await dono.query<{ id: string }>(
      "insert into empresas (nome) values ('Empresa Falada') returning id",
    );
    empresaId = e.rows[0]?.id as string;
    ids.ana = await criarPessoa("Ana Admin", "ana@falada.invalid", "administrador");
    ids.flora = await criarPessoa("Flora Func", "flora@falada.invalid", "funcionario");
    const outra = await dono.query<{ id: string }>(
      "insert into empresas (nome) values ('Outra Empresa') returning id",
    );
    ids.otto = await criarPessoa(
      "Otto Outra",
      "otto@falada.invalid",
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

    const ana = await como("ana@falada.invalid");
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
    await poolAcesso?.end();
    await poolApp?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("por voz, apagar espera o sim: o sim de quem pediu roda exatamente a chamada guardada", async () => {
    const ana = await como("ana@falada.invalid");
    const memoria = await novaMemoria("O expediente da equipe começa às 9h.");
    esquecerEResponder(memoria);
    const r = await pedir("POST", "/conversas/mensagens", ana, {
      texto: "esquece a memória do expediente",
      porVoz: true,
    });
    expect(r.statusCode).toBe(201);
    ids.conversa = r.json().conversa.id;
    await rodarFila();

    // O coordenador recebeu a instrução da conversa falada, e a ação ficou guardada sem rodar.
    expect(pedidos.at(-1)?.sistema).toContain("# Conversa falada");
    expect(JSON.parse(ids.resultado as string)).toMatchObject({ acaoGuardada: expect.any(String) });
    expect(await situacaoDaMemoria(memoria)).toBe("ativa");

    const conversa = (await pedir("GET", `/conversas/${ids.conversa}`, ana)).json() as {
      mensagens: { texto: string; porVoz?: boolean }[];
      confirmacoes: Confirmacao[];
    };
    expect(conversa.mensagens[0]).toMatchObject({ texto: "esquece a memória do expediente", porVoz: true });
    expect(conversa.confirmacoes).toHaveLength(1);
    const guardada = conversa.confirmacoes[0] as Confirmacao;
    expect(guardada).toMatchObject({ ferramenta: "esquecer", situacao: "pendente" });
    expect(guardada.resumo.length).toBeGreaterThan(0);

    // Outra pessoa da empresa não confirma a ação de quem pediu.
    const flora = await como("flora@falada.invalid");
    const daFlora = await pedir("POST", `/conversas/${ids.conversa}/confirmacoes/${guardada.id}`, flora, {
      decisao: "confirmar",
    });
    expect(daFlora.statusCode).toBe(404);
    // Nem a outra empresa.
    const otto = await como("otto@falada.invalid");
    const daOutra = await pedir("POST", `/conversas/${ids.conversa}/confirmacoes/${guardada.id}`, otto, {
      decisao: "confirmar",
    });
    expect(daOutra.statusCode).toBe(404);
    expect(await situacaoDaMemoria(memoria)).toBe("ativa");

    // O "sim" falado de quem pediu roda a chamada guardada.
    const sim = await pedir("POST", `/conversas/${ids.conversa}/confirmacoes/${guardada.id}`, ana, {
      decisao: "confirmar",
      porVoz: true,
    });
    expect(sim.statusCode).toBe(200);
    expect(sim.json().confirmacao).toMatchObject({ situacao: "confirmada", observacao: "Feito." });
    expect(await situacaoDaMemoria(memoria)).toBe("apagada");

    // Não roda duas vezes.
    const deNovo = await pedir("POST", `/conversas/${ids.conversa}/confirmacoes/${guardada.id}`, ana, {
      decisao: "confirmar",
    });
    expect(deNovo.statusCode).toBe(409);

    const depois = (await pedir("GET", `/conversas/${ids.conversa}`, ana)).json() as {
      mensagens: { texto: string; porVoz?: boolean; autor: { tipo: string } }[];
    };
    const ultimas = depois.mensagens.slice(-2);
    expect(ultimas[0]).toMatchObject({ texto: "Sim", porVoz: true });
    expect(ultimas[1]?.autor.tipo).toBe("sistema");
    expect(ultimas[1]?.texto).toMatch(/^Feito: /);
  });

  it("o não cancela, e outra mensagem também cancela a ação guardada", async () => {
    const ana = await como("ana@falada.invalid");
    const primeira = await novaMemoria("A reunião de segunda é às 10h.");
    esquecerEResponder(primeira);
    await pedir("POST", "/conversas/mensagens", ana, {
      conversaId: ids.conversa,
      texto: "esquece a da reunião",
      porVoz: true,
    });
    await rodarFila();
    let conversa = (await pedir("GET", `/conversas/${ids.conversa}`, ana)).json() as {
      confirmacoes: Confirmacao[];
    };
    const guardada = conversa.confirmacoes[0] as Confirmacao;
    expect(guardada.situacao).toBe("pendente");
    const nao = await pedir("POST", `/conversas/${ids.conversa}/confirmacoes/${guardada.id}`, ana, {
      decisao: "cancelar",
      porVoz: true,
    });
    expect(nao.json().confirmacao).toMatchObject({ situacao: "cancelada" });
    expect(await situacaoDaMemoria(primeira)).toBe("ativa");

    // Guardada de novo; a pessoa fala outra coisa: a ação é cancelada e não roda.
    esquecerEResponder(primeira);
    await pedir("POST", "/conversas/mensagens", ana, {
      conversaId: ids.conversa,
      texto: "esquece a da reunião",
      porVoz: true,
    });
    await rodarFila();
    roteiro = [() => ({ chamadas: [{ id: "r1", nome: "responder", entrada: { texto: "São 10h." } }] })];
    await pedir("POST", "/conversas/mensagens", ana, {
      conversaId: ids.conversa,
      texto: "que horas é a reunião?",
      porVoz: true,
    });
    await rodarFila();
    conversa = (await pedir("GET", `/conversas/${ids.conversa}`, ana)).json() as {
      confirmacoes: Confirmacao[];
    };
    expect(conversa.confirmacoes[0]).toMatchObject({
      situacao: "cancelada",
      observacao: "A pessoa mandou outra mensagem.",
    });
    expect(await situacaoDaMemoria(primeira)).toBe("ativa");
  });

  it("no chat escrito nada muda: apagar roda na hora, sem a instrução da conversa falada", async () => {
    const ana = await como("ana@falada.invalid");
    const memoria = await novaMemoria("O almoço da equipe é ao meio-dia.");
    roteiro = [
      () => ({ chamadas: [{ id: "w1", nome: "esquecer", entrada: { memoriaId: memoria } }] }),
      () => ({ chamadas: [{ id: "w2", nome: "responder", entrada: { texto: "Apaguei." } }] }),
    ];
    const r = await pedir("POST", "/conversas/mensagens", ana, { texto: "esquece a do almoço" });
    expect(r.statusCode).toBe(201);
    await rodarFila();
    expect(pedidos.at(-1)?.sistema).not.toContain("# Conversa falada");
    expect(await situacaoDaMemoria(memoria)).toBe("apagada");
    const conversa = (await pedir("GET", `/conversas/${r.json().conversa.id}`, ana)).json() as {
      confirmacoes: Confirmacao[];
    };
    expect(conversa.confirmacoes).toEqual([]);
  });
});
