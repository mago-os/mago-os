/**
 * O nome e a cor de quem escreveu vêm com a conversa (decisão 0066, ajuste de 01/12/2026), com a API inteira montada.
 * Achado do Sandro: quem só vê a própria área na lista de pessoas ("pessoas.ver" = meus) via "Alguém da equipe" nas
 * mensagens do administrador, e as cores mudavam de um perfil para outro. Agora a conversa traz, de cada pessoa que
 * escreveu (mensagem ou nota), está com ela ou a resolveu, só o id, o primeiro nome e a posição da cor, calculada
 * sobre todas as pessoas da empresa: igual para todos e sem e-mail. Nada de outra empresa entra.
 */

import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { criarCanal, receberMensagem } from "@mago-os/nucleo/conversas";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";

interface Pessoa {
  id: string;
  cookie: string;
  email: string;
}

describe.skipIf(!bancoDisponivel)("nome e cor de quem escreveu vêm com a conversa", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  let ip = 0;
  let n = 0;
  const ids: Record<string, string> = {};
  const P: Record<string, Pessoa> = {};

  async function criarPessoa(
    rotulo: string,
    nome: string,
    empresaId: string,
    perfil: string,
    area: string | null,
  ): Promise<Pessoa> {
    const email = `${rotulo}@teste.invalid`;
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
         values ($1, $2, $3, $4, 'ativo', now(), now())`,
      [empresaId, id, perfil, area],
    );
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.82.${ip}` },
      payload: JSON.stringify({ email, password: SENHA }),
    });
    expect(r.statusCode, r.body).toBe(200);
    await dono.query(
      "update acesso.sessoes set dois_fatores_em = now(), dois_fatores_metodo = 'passkey' where pessoa_id = $1",
      [id],
    );
    await dono.query(
      "insert into acesso.passkeys (pessoa_id, chave_publica, credencial_id, tipo_aparelho) values ($1, 'c', $2, 'multiDevice')",
      [id, email],
    );
    const cookie = ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .join("; ");
    return { id, cookie, email };
  }

  const naTela = (metodo: "GET" | "POST", url: string, quem: Pessoa | undefined, corpo?: unknown) =>
    api.app.inject({
      method: metodo,
      url,
      headers: {
        cookie: quem?.cookie ?? "",
        origin: SITE,
        ...(corpo !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(corpo !== undefined ? { payload: JSON.stringify(corpo) } : {}),
    });

  const chegou = (empresaId: string, canalId: string, texto: string, identificador: string) => {
    n += 1;
    return comEmpresa(api.poolApp, empresaId, (c) =>
      receberMensagem(c, {
        canalId,
        identificador,
        nomeDoPerfil: "Bia Cliente",
        idNoProvedor: `pessoas-${n}`,
        tipo: "texto",
        texto,
      }),
    );
  };

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    const empresa = async (nome: string) =>
      (await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [nome]))
        .rows[0]?.id as string;
    ids.empresa = await empresa("4xpert");
    ids.outra = await empresa("Outra empresa");
    // As pessoas da outra empresa entram no meio: a posição de cor só conta as pessoas da empresa da conversa.
    P.admin = await criarPessoa("admin", "Sandro Nolasco", ids.empresa, "administrador", null);
    P.outraAdmin = await criarPessoa("outra-admin", "Olga Outra", ids.outra, "administrador", null);
    P.suporte = await criarPessoa("suporte", "Gil Suporte", ids.empresa, "funcionario", "suporte");
    P.area = await criarPessoa("area", "Eng Expose", ids.empresa, "funcionario", "comercial");
    ids.canal = (
      await comEmpresa(api.poolApp, ids.empresa, (c) =>
        criarCanal(c, P.admin?.id as string, {
          nome: "WhatsApp comercial",
          provedor: "evolution",
          identificador: "+5511966661111",
          area: "comercial",
        }),
      )
    ).id;
    ids.canalDaOutra = (
      await comEmpresa(api.poolApp, ids.outra, (c) =>
        criarCanal(c, P.outraAdmin?.id as string, {
          nome: "WhatsApp da outra",
          provedor: "evolution",
          identificador: "+5511966662222",
        }),
      )
    ).id;
    ids.conversa = (
      await chegou(ids.empresa, ids.canal, "Quero saber do meu pedido", "5511988881111")
    ).conversaId;
    ids.daOutra = (
      await chegou(ids.outra, ids.canalDaOutra, "Oi, outra empresa", "5511988882222")
    ).conversaId;
    // O administrador escreve uma nota e a pessoa da área assume a conversa; na outra empresa, a admin dela escreve.
    const nota = await naTela("POST", `/conversas-com-contatos/${ids.conversa}/notas`, P.admin, {
      texto: "Cliente antigo, tratar com carinho.",
    });
    expect(nota.statusCode, nota.body).toBeLessThan(300);
    const assumiu = await naTela("POST", `/conversas-com-contatos/${ids.conversa}/assumir`, P.area, {});
    expect(assumiu.statusCode, assumiu.body).toBe(200);
    const notaDaOutra = await naTela("POST", `/conversas-com-contatos/${ids.daOutra}/notas`, P.outraAdmin, {
      texto: "Nota da outra empresa.",
    });
    expect(notaDaOutra.statusCode, notaDaOutra.body).toBeLessThan(300);
  }, 120_000);

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  type PessoaNaResposta = { id: string; primeiroNome: string; posicao: number };

  it("quem só vê a própria área vê o primeiro nome e a mesma cor do administrador, sem e-mail", async () => {
    // A causa do achado: a lista de pessoas de quem só vê a si mesmo não traz o administrador.
    const lista = await naTela("GET", "/empresa/pessoas", P.area);
    expect(lista.statusCode).toBe(200);
    expect((lista.json() as { id: string }[]).map((p) => p.id)).toEqual([P.area?.id]);

    const doAdmin = await naTela("GET", `/conversas-com-contatos/${ids.conversa}`, P.admin);
    const daArea = await naTela("GET", `/conversas-com-contatos/${ids.conversa}`, P.area);
    expect(doAdmin.statusCode, doAdmin.body).toBe(200);
    expect(daArea.statusCode, daArea.body).toBe(200);
    const pessoas = daArea.json().pessoas as PessoaNaResposta[];
    expect(pessoas).toEqual(doAdmin.json().pessoas);
    // Autor da nota e dono atual; a posição é a ordem de entrada na 4xpert (a outra empresa não conta).
    expect(pessoas).toEqual([
      { id: P.admin?.id, primeiroNome: "Sandro", posicao: 0 },
      { id: P.area?.id, primeiroNome: "Eng", posicao: 2 },
    ]);
    for (const p of pessoas) expect(Object.keys(p).sort()).toEqual(["id", "posicao", "primeiroNome"]);
    expect(daArea.body).not.toContain(P.admin?.email);
    expect(daArea.body).not.toContain("Nolasco");
  });

  it("a lista traz o nome e a cor de quem está com cada conversa, igual para todos", async () => {
    const daArea = await naTela("GET", "/conversas-com-contatos", P.area);
    const doAdmin = await naTela("GET", "/conversas-com-contatos", P.admin);
    expect(daArea.statusCode, daArea.body).toBe(200);
    expect(daArea.json().pessoas).toEqual([{ id: P.area?.id, primeiroNome: "Eng", posicao: 2 }]);
    expect(doAdmin.json().pessoas).toEqual(daArea.json().pessoas);
  });

  it("quem resolveu entra, e nada de outra empresa aparece", async () => {
    const resolveu = await naTela("POST", `/conversas-com-contatos/${ids.conversa}/resolver`, P.area, {});
    expect(resolveu.statusCode, resolveu.body).toBe(200);
    const r = await naTela("GET", `/conversas-com-contatos/${ids.conversa}`, P.admin);
    const pessoas = r.json().pessoas as PessoaNaResposta[];
    expect(pessoas.map((p) => p.id)).toEqual([P.admin?.id, P.area?.id]);
    expect(r.body).not.toContain(P.outraAdmin?.id);
    expect(r.body).not.toContain("Olga");

    // A conversa da outra empresa não abre, nem pelo administrador da 4xpert.
    expect((await naTela("GET", `/conversas-com-contatos/${ids.daOutra}`, P.admin)).statusCode).toBe(404);
    const lista = await naTela("GET", "/conversas-com-contatos", P.admin);
    expect(lista.body).not.toContain(P.outraAdmin?.id);

    // Na outra empresa, a admin de lá é a primeira (posição 0), e ninguém da 4xpert aparece.
    const daOutra = await naTela("GET", `/conversas-com-contatos/${ids.daOutra}`, P.outraAdmin);
    expect(daOutra.statusCode, daOutra.body).toBe(200);
    expect(daOutra.json().pessoas).toEqual([{ id: P.outraAdmin?.id, primeiroNome: "Olga", posicao: 0 }]);
    expect(daOutra.body).not.toContain(P.admin?.id);
  });
});
