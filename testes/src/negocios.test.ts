/**
 * Funis e negócios (M9-04, decisão 0072): o funil padrão nasce sozinho, o perdido pede motivo, a situação vem da
 * etapa, os itens somam o valor, o funcionário vê os dele e os dos canais da área dele, a outra empresa não vê, o
 * canal cria o negócio do contato novo, e a etapa ocupada não sai do funil.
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

describe.skipIf(!bancoDisponivel)("funis e negócios", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  const E: Record<string, string> = {};
  const P: Record<string, string> = {};
  let ip = 0;

  async function entrar(email: string): Promise<string> {
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.91.${ip}` },
      payload: JSON.stringify({ email, password: SENHA }),
    });
    expect(r.statusCode, r.body).toBe(200);
    await dono.query(
      "update acesso.sessoes set dois_fatores_em = now(), dois_fatores_metodo = 'passkey' where pessoa_id = (select id from pessoas where email = $1)",
      [email],
    );
    await dono.query(
      "insert into acesso.passkeys (pessoa_id, chave_publica, credencial_id, tipo_aparelho) select id, 'c', $1, 'multiDevice' from pessoas where email = $1 on conflict do nothing",
      [email],
    );
    return ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .join("; ");
  }

  const pedir = (metodo: "GET" | "POST", url: string, cookie: string, corpo?: unknown) =>
    api.app.inject({
      method: metodo,
      url,
      headers: { cookie, origin: SITE, ...(corpo ? { "content-type": "application/json" } : {}) },
      ...(corpo ? { payload: JSON.stringify(corpo) } : {}),
    });

  async function pessoa(nome: string, email: string, vinculos: [string, string][]) {
    const p = await dono.query<{ id: string }>(
      "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
      [nome, email],
    );
    const id = p.rows[0]?.id as string;
    await dono.query(
      "insert into acesso.credenciais (pessoa_id, provedor, conta_no_provedor, senha) values ($1, 'credential', $2, $3)",
      [id, id, await embaralharSenha(SENHA)],
    );
    for (const [empresa, perfil] of vinculos)
      await dono.query(
        `insert into vinculos (empresa_id, pessoa_id, perfil, area, situacao, convidado_em, entrou_em)
           values ($1, $2, $3, $4, 'ativo', now(), now())`,
        [E[empresa], id, perfil, perfil === "administrador" ? null : "comercial"],
      );
    return id;
  }

  const ids: Record<string, string> = {};

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const nome of ["Um", "Dois"]) {
      const e = await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [
        nome,
      ]);
      E[nome] = e.rows[0]?.id as string;
    }
    P.ana = await pessoa("Ana Admin", "ana@teste.invalid", [["Um", "administrador"]]);
    P.fabio = await pessoa("Fabio Func", "fabio@teste.invalid", [["Um", "funcionario"]]);
    P.otto = await pessoa("Otto Outra", "otto@teste.invalid", [["Dois", "administrador"]]);
    const k = await dono.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Carla Cliente', $2) returning id",
      [E.Um, P.ana],
    );
    ids.contato = k.rows[0]?.id as string;
    const poolApp = new pg.Pool({ connectionString: banco.urlApp });
    ids.canal = (
      await comEmpresa(poolApp, E.Um as string, (c) =>
        criarCanal(c, P.ana as string, {
          nome: "WhatsApp comercial",
          provedor: "evolution",
          identificador: "+5511900002222",
          area: "comercial",
        }),
      )
    ).id;
    await poolApp.end();
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("o funil padrão nasce sozinho; perdido pede motivo; a situação vem da etapa", async () => {
    const ana = await entrar("ana@teste.invalid");
    const funis = (await pedir("GET", "/vendas/funis", ana)).json().funis;
    expect(funis).toHaveLength(1);
    expect(funis[0].etapas.map((e: { nome: string }) => e.nome)).toEqual([
      "Novo lead",
      "Qualificado",
      "Reunião",
      "Proposta",
      "Negociação",
      "Ganho",
      "Perdido",
    ]);
    const etapas = funis[0].etapas as { id: string; tipo: string; nome: string }[];
    const item = (
      await pedir("POST", "/catalogo/itens", ana, { tipo: "servico", nome: "Site", precoCentavos: 100000 })
    ).json().item;
    const r = await pedir("POST", "/vendas/negocios", ana, {
      titulo: "Site novo",
      contatoId: ids.contato,
      itens: [{ itemId: item.id, quantidade: 2, descontoPorcento: 10 }],
    });
    expect(r.statusCode, r.body).toBe(201);
    const n = r.json().negocio;
    expect(n).toMatchObject({
      situacao: "aberto",
      valorCentavos: 180000,
      etapaId: etapas[0]?.id,
      origem: "manual",
    });
    const perdido = etapas.find((e) => e.tipo === "perdido") as { id: string };
    const sem = await pedir("POST", `/vendas/negocios/${n.id}/mover`, ana, { etapaId: perdido.id });
    expect(sem.json().message).toContain("motivo");
    const motivos = (await pedir("GET", "/vendas/motivos", ana)).json().motivos;
    const p = await pedir("POST", `/vendas/negocios/${n.id}/mover`, ana, {
      etapaId: perdido.id,
      motivoDaPerdaId: motivos[0].id,
    });
    expect(p.json().negocio).toMatchObject({ situacao: "perdido", motivoDaPerda: { nome: "Preço" } });
    expect(p.json().negocio.fechadoEm).not.toBeNull();
    // Reabrir: volta a uma etapa aberta, sem motivo nem data de fechamento.
    const re = await pedir("POST", `/vendas/negocios/${n.id}/mover`, ana, { etapaId: etapas[1]?.id });
    expect(re.json().negocio).toMatchObject({ situacao: "aberto", motivoDaPerda: null, fechadoEm: null });
    const ficha = (await pedir("GET", `/vendas/negocios/${n.id}`, ana)).json();
    expect(ficha.acontecimentos.map((a: { tipo: string }) => a.tipo)).toEqual(["criou", "perdeu", "reabriu"]);
    // A etapa ocupada não sai, e o tipo de uma etapa não muda.
    const tirando = await pedir("POST", `/vendas/funis/${funis[0].id}`, ana, {
      nome: "Vendas",
      etapas: etapas
        .filter((e) => e.id !== etapas[1]?.id)
        .map((e) => ({ id: e.id, nome: e.nome, tipo: e.tipo })),
    });
    expect(tirando.json().message).toContain("tem negócios");
    const trocando = await pedir("POST", `/vendas/funis/${funis[0].id}`, ana, {
      nome: "Vendas",
      etapas: etapas.map((e, i) => ({
        id: e.id,
        nome: e.nome,
        tipo: i === 0 ? "ganho" : e.tipo === "ganho" ? "aberta" : e.tipo,
      })),
    });
    expect(trocando.json().message).toContain("não muda");
  });

  it("o funcionário vê os dele e os dos canais da área; não configura o funil; a outra empresa não vê", async () => {
    const ana = await entrar("ana@teste.invalid");
    const fabio = await entrar("fabio@teste.invalid");
    const outro = (
      await pedir("POST", "/vendas/negocios", ana, { titulo: "Da Ana", contatoId: ids.contato })
    ).json().negocio;
    // O contato da Ana o Fabio não vê (contatos "meus"): não cria negócio para ele.
    expect(
      (await pedir("POST", "/vendas/negocios", fabio, { titulo: "Escondido", contatoId: ids.contato })).json()
        .message,
    ).toContain("Contato não encontrado");
    const k = await dono.query<{ id: string }>(
      "insert into contatos (empresa_id, tipo, nome, criado_por) values ($1, 'pessoa', 'Cliente do Fabio', $2) returning id",
      [E.Um, P.fabio],
    );
    const meu = await pedir("POST", "/vendas/negocios", fabio, {
      titulo: "Do Fabio",
      contatoId: k.rows[0]?.id,
    });
    expect(meu.statusCode, meu.body).toBe(201);
    expect(meu.json().negocio.responsavel).toEqual({ tipo: "pessoa", pessoaId: P.fabio });
    const lista = (await pedir("GET", "/vendas/negocios", fabio))
      .json()
      .negocios.map((n: { titulo: string }) => n.titulo);
    expect(lista).toContain("Do Fabio");
    expect(lista).not.toContain("Da Ana");
    expect((await pedir("GET", `/vendas/negocios/${outro.id}`, fabio)).statusCode).toBe(404);
    expect((await pedir("POST", "/vendas/motivos", fabio, { motivos: [{ nome: "X" }] })).statusCode).toBe(
      403,
    );
    const otto = await entrar("otto@teste.invalid");
    expect((await pedir("GET", `/vendas/negocios/${outro.id}`, otto)).statusCode).toBe(404);
    expect(
      (await pedir("POST", "/vendas/negocios", otto, { titulo: "Invasão", contatoId: ids.contato })).json()
        .message,
    ).toContain("Contato não encontrado");
  });

  it("canal com a opção ligada cria o negócio do contato novo, e o funcionário da área vê", async () => {
    const ana = await entrar("ana@teste.invalid");
    const fabio = await entrar("fabio@teste.invalid");
    expect(
      (
        await pedir("POST", `/canais/${ids.canal}/negocio`, ana, {
          criarParaContatoNovo: true,
          funilId: null,
        })
      ).statusCode,
    ).toBe(200);
    await dono.query(
      "insert into areas_do_vinculo (empresa_id, vinculo_id, area, papel) select empresa_id, id, 'comercial', 'membro' from vinculos where pessoa_id = $1 on conflict do nothing",
      [P.fabio],
    );
    const poolApp = new pg.Pool({ connectionString: banco.urlApp });
    const r = await comEmpresa(poolApp, E.Um as string, (c) =>
      receberMensagem(c, {
        canalId: ids.canal as string,
        identificador: "+5511988887777",
        nomeDoPerfil: "Lia Lead",
        tipo: "texto",
        texto: "Oi, quero um orçamento",
      }),
    );
    await poolApp.end();
    const negocios = (await pedir("GET", `/vendas/negocios?contatoId=${r.contatoId}`, fabio)).json().negocios;
    expect(negocios).toHaveLength(1);
    // Nada sem dono: sem vendedor padrão, o negócio do canal fica com o administrador, que é avisado.
    expect(negocios[0]).toMatchObject({
      titulo: "Contato pelo WhatsApp comercial",
      responsavel: { tipo: "pessoa", pessoaId: P.ana },
    });
    expect(
      (
        await dono.query(
          "select 1 from avisos where pessoa_id = $1 and tipo = 'negocio_para_voce' and link = $2",
          [P.ana, `/vendas/${negocios[0].id}`],
        )
      ).rowCount,
    ).toBe(1);
  });
});
