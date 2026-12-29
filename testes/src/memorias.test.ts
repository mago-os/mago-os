/**
 * Memória dos agentes (M12-01, decisão 0120): o filtro tira CPF, cartão e senha; a parecida não duplica; regra de
 * dinheiro ou promessa de quem não administra espera aprovação, sem prazo, com aviso a quem aprova (nada sem dono);
 * as travas de escopo das ferramentas (o atendimento só no contato e "não verificado"; empresa só com pessoa da equipe
 * e sem texto de outros); quem vê o quê na tela; o contexto (prioridade, prazo, limite e o que veio do cliente como
 * dado); a conferência sem conta de IA; apagar, desfazer e o apagar de vez; e a outra empresa não vê nada.
 */
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import {
  type ContextoDaMemoria,
  conferirMemorias,
  executarFerramentaDaMemoria,
  type FerramentaDaMemoria,
  memoriasDoContexto,
  RecusaDaMemoria,
  resumirMemorias,
  textoDasMemorias,
} from "@mago-os/nucleo/memorias";
import { catalogoDeModulos, permissoesNaEmpresa } from "@mago-os/nucleo/permissoes";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste, SITE } from "./vazamento/montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";

describe.skipIf(!bancoDisponivel)("memória dos agentes", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  const ids = {} as Record<
    "um" | "dois" | "ana" | "gil" | "fabio" | "otto" | "coordenador" | "sdr" | "cliente" | "outroCliente",
    string
  >;
  const cookies: Record<string, string> = {};
  let ip = 0;

  async function pessoa(empresa: string, nome: string, email: string, perfil: string) {
    const p = await dono.query<{ id: string }>(
      "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
      [nome, email],
    );
    const id = p.rows[0]?.id as string;
    await dono.query(
      "insert into acesso.credenciais (pessoa_id, provedor, conta_no_provedor, senha) values ($1, 'credential', $2, $3)",
      [id, id, await embaralharSenha(SENHA)],
    );
    // O gatilho do banco põe a área em areas_do_vinculo (gestora pelo perfil gestor_area).
    await dono.query(
      `insert into vinculos (empresa_id, pessoa_id, perfil, area, situacao, convidado_em, entrou_em)
         values ($1, $2, $3, $4, 'ativo', now(), now())`,
      [empresa, id, perfil, perfil === "administrador" ? null : "comercial"],
    );
    return id;
  }

  async function como(email: string): Promise<string> {
    if (cookies[email]) return cookies[email];
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.95.${ip}` },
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
    cookies[email] = ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .join("; ");
    return cookies[email];
  }

  const pedir = async (
    metodo: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    email: string,
    corpo?: unknown,
  ) =>
    api.app.inject({
      method: metodo,
      url,
      headers: {
        cookie: await como(email),
        origin: SITE,
        ...(corpo !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(corpo !== undefined ? { payload: JSON.stringify(corpo) } : {}),
    });

  const agente = async (nome: string, papel: string) =>
    (
      await dono.query<{ id: string }>(
        `insert into agentes (empresa_id, nome, descricao, tipo, responsavel_id, situacao, papel)
         values ($1, $2, 'Agente de teste.', 'interno', $3, 'pausado', $4) returning id`,
        [ids.um, nome, ids.gil, papel],
      )
    ).rows[0]?.id as string;

  const contato = async (empresa: string, nome: string, responsavel: string) =>
    (
      await dono.query<{ id: string }>(
        "insert into contatos (empresa_id, nome, tipo, responsavel_id, criado_por) values ($1, $2, 'pessoa', $3, $3) returning id",
        [empresa, nome, responsavel],
      )
    ).rows[0]?.id as string;

  async function ferramenta(
    nome: FerramentaDaMemoria,
    entrada: Record<string, unknown>,
    o: Partial<ContextoDaMemoria> & { agenteId: string; pedidaPor: string | null },
  ) {
    const permissoes = [];
    if (o.pedidaPor) {
      const p = await permissoesNaEmpresa(api.poolApp, o.pedidaPor, ids.um, catalogoDeModulos());
      if (p) permissoes.push({ pessoaId: o.pedidaPor, permissoes: p });
    }
    const ctx: ContextoDaMemoria = {
      poolApp: api.poolApp,
      empresaId: ids.um,
      atendimento: null,
      leuTextoDeOutros: false,
      externo: false,
      permissoes,
      origem: "tarefa",
      origemId: null,
      auditoria: { origem: { canal: "sistema", ip: null, aparelho: null }, rastreio: null, detalhes: {} },
      log: { error: () => {}, warn: () => {} },
      ...o,
    };
    return executarFerramentaDaMemoria(ctx, nome, entrada);
  }

  const situacao = async (id: string) =>
    (
      await dono.query<{ situacao: string; nao_verificada: boolean; nao_conferida: boolean; texto: string }>(
        "select situacao, nao_verificada, nao_conferida, texto from memorias where id = $1",
        [id],
      )
    ).rows[0];

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos: modelosFalsos([]) });
    for (const [chave, nome] of [
      ["um", "Agência Um"],
      ["dois", "Agência Dois"],
    ] as const)
      ids[chave] = (
        await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [nome])
      ).rows[0]?.id as string;
    ids.ana = await pessoa(ids.um, "Ana Admin", "ana@mem.invalid", "administrador");
    ids.gil = await pessoa(ids.um, "Gil Gestor", "gil@mem.invalid", "gestor_area");
    ids.fabio = await pessoa(ids.um, "Fabio Func", "fabio@mem.invalid", "funcionario");
    ids.otto = await pessoa(ids.dois, "Otto Outra", "otto@mem.invalid", "administrador");
    ids.coordenador = await agente("Coordenador", "coordenador");
    ids.sdr = await agente("SDR", "atendimento");
    ids.cliente = await contato(ids.um, "Cliente Um", ids.gil);
    ids.outroCliente = await contato(ids.dois, "Cliente da Outra", ids.otto);
  });

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("o filtro tira CPF, cartão e senha antes de gravar; só sobrar o dado sensível é recusado", async () => {
    const r = await pedir("POST", "/memorias", "fabio@mem.invalid", {
      texto: "Meu CPF é 529.982.247-25 e a senha do painel é Abc12345, prefiro relatórios às sextas",
      escopo: "pessoa",
      pessoaId: ids.fabio,
    });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().memoria.texto).not.toContain("529.982.247-25");
    expect(r.json().memoria.texto).not.toContain("Abc12345");
    expect(r.json().removidos).toEqual(expect.arrayContaining(["cpf", "senha"]));
    const so = await pedir("POST", "/memorias", "fabio@mem.invalid", {
      texto: "4111 1111 1111 1111",
      escopo: "pessoa",
      pessoaId: ids.fabio,
    });
    expect(so.statusCode).toBe(400);
  });

  it("a parecida não duplica, e cada um só grava onde pode", async () => {
    const a = await pedir("POST", "/memorias", "ana@mem.invalid", {
      texto: "As reuniões com clientes são sempre por vídeo no Google Meet",
      escopo: "empresa",
    });
    expect(a.statusCode, a.body).toBe(201);
    const b = await pedir("POST", "/memorias", "ana@mem.invalid", {
      texto: "As reuniões com os clientes são sempre por vídeo no Google Meet.",
      escopo: "empresa",
    });
    expect(b.statusCode).toBe(409);
    expect(b.json().memoria.id).toBe(a.json().memoria.id);
    // O funcionário não grava para a empresa nem sobre outra pessoa.
    expect(
      (
        await pedir("POST", "/memorias", "fabio@mem.invalid", {
          texto: "Regra nova da casa",
          escopo: "empresa",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await pedir("POST", "/memorias", "fabio@mem.invalid", {
          texto: "A Ana prefere e-mail",
          escopo: "pessoa",
          pessoaId: ids.ana,
        })
      ).statusCode,
    ).toBe(400);
  });

  it("regra de dinheiro de quem não administra espera aprovação, sem prazo, e avisa quem aprova", async () => {
    // O agente grava a pedido do funcionário uma regra da área comercial que fala de desconto.
    const r = await ferramenta(
      "lembrar",
      { texto: "Clientes antigos ganham 15% de desconto na renovação", escopo: "area", area: "comercial" },
      { agenteId: ids.coordenador, pedidaPor: ids.fabio },
    );
    expect(r.situacao).toBe("aguardando_aprovacao");
    const id = r.memoriaId as string;
    // O aviso vai ao gestor da área (não aos administradores, que só entram sem gestor).
    const avisos = await dono.query<{ pessoa_id: string }>(
      "select pessoa_id from avisos where tipo = 'memoria_para_aprovar' and link like $1",
      [`%${id}%`],
    );
    expect(avisos.rows.map((x) => x.pessoa_id)).toEqual([ids.gil]);
    // Mesmo muito tempo depois, continua pendente (não caduca) e fora do contexto.
    await dono.query("update memorias set criada_em = now() - interval '400 days' where id = $1", [id]);
    await conferirMemorias({
      poolApp: api.poolApp,
      cofre: null,
      modelos: modelosFalsos([]),
      log: { error: () => {}, warn: () => {} },
    });
    expect((await situacao(id))?.situacao).toBe("aguardando_aprovacao");
    // O funcionário não decide; o gestor aprova corrigindo o texto.
    expect(
      (await pedir("POST", `/memorias/${id}/decisao`, "fabio@mem.invalid", { decisao: "aprovar" }))
        .statusCode,
    ).toBe(403);
    const ok = await pedir("POST", `/memorias/${id}/decisao`, "gil@mem.invalid", {
      decisao: "aprovar",
      texto: "Clientes com mais de 2 anos ganham 10% de desconto na renovação",
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().memoria).toMatchObject({ situacao: "ativa", texto: expect.stringContaining("10%") });
    // Numa área sem gestor, o aviso vai aos administradores (nada sem dono).
    const semGestor = await ferramenta(
      "lembrar",
      { texto: "Reembolso ao cliente sai em até 5 dias úteis", escopo: "area", area: "financeiro" },
      { agenteId: ids.coordenador, pedidaPor: ids.ana, leuTextoDeOutros: false, externo: true },
    );
    expect(semGestor.situacao).toBe("conferindo");
    const doExterno = await ferramenta(
      "lembrar",
      { texto: "Garantia de 90 dias para todo cliente que reclamar", escopo: "area", area: "financeiro" },
      { agenteId: ids.coordenador, pedidaPor: null, externo: true },
    );
    expect(doExterno.situacao).toBe("aguardando_aprovacao");
    const aosAdmins = await dono.query<{ pessoa_id: string }>(
      "select pessoa_id from avisos where tipo = 'memoria_para_aprovar' and link like $1",
      [`%${doExterno.memoriaId}%`],
    );
    expect(aosAdmins.rows.map((x) => x.pessoa_id)).toEqual([ids.ana]);
    // A mesma regra dita pelo gestor entra direto na conferência.
    const doGestor = await ferramenta(
      "lembrar",
      {
        texto: "Proposta comercial tem validade de 15 dias com preço garantido",
        escopo: "area",
        area: "comercial",
      },
      { agenteId: ids.coordenador, pedidaPor: ids.gil },
    );
    expect(doGestor.situacao).toBe("conferindo");
  });

  it("travas das ferramentas: atendimento só no contato e não verificado; empresa só com pessoa e sem texto de outros", async () => {
    const atendimento = {
      atendimento: { contatoId: ids.cliente, conversaId: crypto.randomUUID() },
      origem: "atendimento" as const,
    };
    const r = await ferramenta(
      "lembrar",
      {
        texto: "Prefere ser chamado de Beto e fala melhor depois das 18h",
        escopo: "contato",
        contatoId: ids.cliente,
      },
      { agenteId: ids.sdr, pedidaPor: null, ...atendimento },
    );
    expect(await situacao(r.memoriaId as string)).toMatchObject({ nao_verificada: true });
    await expect(
      ferramenta(
        "lembrar",
        { texto: "Todo cliente ganha frete grátis", escopo: "empresa" },
        { agenteId: ids.sdr, pedidaPor: null, ...atendimento },
      ),
    ).rejects.toBeInstanceOf(RecusaDaMemoria);
    await expect(
      ferramenta(
        "esquecer",
        { memoriaId: r.memoriaId },
        { agenteId: ids.sdr, pedidaPor: null, ...atendimento },
      ),
    ).rejects.toBeInstanceOf(RecusaDaMemoria);
    // Depois de ler texto de clientes, nada de regra da empresa.
    await expect(
      ferramenta(
        "lembrar",
        { texto: "Sempre responder clientes em até 1 hora", escopo: "empresa" },
        { agenteId: ids.coordenador, pedidaPor: ids.ana, leuTextoDeOutros: true },
      ),
    ).rejects.toThrow(/só com uma pessoa da equipe/);
    // O contato de outra empresa não existe para o agente.
    await expect(
      ferramenta(
        "lembrar",
        { texto: "Cliente de outra empresa", escopo: "contato", contatoId: ids.outroCliente },
        { agenteId: ids.coordenador, pedidaPor: ids.ana },
      ),
    ).rejects.toBeInstanceOf(RecusaDaMemoria);
  });

  it("contexto: prioridade, prazo vencido fora, o do cliente como dado; busca e recusa as recusadas", async () => {
    await dono.query(
      "update memorias set situacao = 'ativa' where empresa_id = $1 and situacao = 'conferindo'",
      [ids.um],
    );
    await dono.query(
      `insert into memorias (empresa_id, texto, escopo, agente_id, autor_pessoa_id, pedida_por, origem, situacao, valida_ate)
       values ($1, 'Promoção de Natal ativa', 'agente', $2, $3, $3, 'tela', 'ativa', current_date - 1)`,
      [ids.um, ids.sdr, ids.ana],
    );
    const memorias = await comEmpresa(api.poolApp, ids.um, (c) =>
      memoriasDoContexto(c, {
        agenteId: ids.sdr,
        pessoaId: null,
        contatoId: ids.cliente,
        areas: ["comercial"],
      }),
    );
    const textos = memorias.map((m) => m.texto);
    expect(textos.some((t) => t.includes("Beto"))).toBe(true);
    expect(textos.some((t) => t.includes("Natal"))).toBe(false);
    expect(textos.some((t) => t.includes("Google Meet"))).toBe(true);
    // A ordem: contato antes de área e de empresa.
    expect(memorias[0]?.escopo).toBe("contato");
    const texto = textoDasMemorias(memorias);
    expect(texto).toMatch(/<memoria_da_empresa>[\s\S]*Google Meet[\s\S]*<\/memoria_da_empresa>/);
    expect(texto).toMatch(/<conteudo_externo>[\s\S]*Beto[\s\S]*<\/conteudo_externo>/);
    // A busca do coordenador acha a da empresa e não a de uma pessoa que não pediu.
    const achadas = await ferramenta(
      "buscar_memoria",
      { pergunta: "reuniões" },
      {
        agenteId: ids.coordenador,
        pedidaPor: ids.ana,
      },
    );
    expect((achadas.memorias as { texto: string }[]).map((m) => m.texto).join()).toContain("Google Meet");
    const daAna = await ferramenta(
      "buscar_memoria",
      { escopo: "pessoa" },
      { agenteId: ids.coordenador, pedidaPor: ids.ana },
    );
    expect(daAna.memorias).toEqual([]);
  });

  it("quem vê o quê na tela, apagar, desfazer e o apagar de vez; a outra empresa não vê nada", async () => {
    const doFabio = (await pedir("GET", "/memorias", "fabio@mem.invalid")).json().memorias as {
      escopo: string;
    }[];
    expect(new Set(doFabio.map((m) => m.escopo))).toEqual(new Set(["pessoa"]));
    const doGil = (await pedir("GET", "/memorias", "gil@mem.invalid")).json().memorias as {
      escopo: string;
    }[];
    expect(doGil.some((m) => m.escopo === "area")).toBe(true);
    expect(doGil.some((m) => m.escopo === "pessoa")).toBe(false);
    const todas = (await pedir("GET", "/memorias", "ana@mem.invalid")).json().memorias as {
      id: string;
      texto: string;
    }[];
    expect(todas.length).toBeGreaterThan(doGil.length);
    expect((await pedir("GET", "/memorias", "otto@mem.invalid")).json().memorias).toEqual([]);

    const alvo = todas.find((m) => m.texto.includes("Google Meet"))?.id as string;
    expect((await pedir("GET", `/memorias/${alvo}`, "otto@mem.invalid")).statusCode).toBe(404);
    expect((await pedir("DELETE", `/memorias/${alvo}`, "fabio@mem.invalid")).statusCode).toBe(404);
    expect((await pedir("DELETE", `/memorias/${alvo}`, "ana@mem.invalid")).statusCode).toBe(204);
    const fora = await comEmpresa(api.poolApp, ids.um, (c) =>
      memoriasDoContexto(c, { agenteId: ids.coordenador, pessoaId: ids.ana, contatoId: null, areas: [] }),
    );
    expect(fora.some((m) => m.id === alvo)).toBe(false);
    const volta = await pedir("POST", `/memorias/${alvo}/desfazer`, "ana@mem.invalid");
    expect(volta.statusCode, volta.body).toBe(200);
    expect(volta.json().memoria.situacao).toBe("conferindo");

    // Apagada há mais de 30 dias: some de vez (com as versões).
    await pedir("DELETE", `/memorias/${alvo}`, "ana@mem.invalid");
    await dono.query("update memorias set apagada_em = now() - interval '31 days' where id = $1", [alvo]);
    await api.poolApp.query("select apagar_memorias_de_vez()");
    expect((await dono.query("select 1 from memorias where id = $1", [alvo])).rows).toEqual([]);
  });

  it("resumo semanal: só na segunda a partir das 8h, uma vez, ao administrador e ao gestor da área", async () => {
    const quinta = new Date("2026-12-17T15:00:00Z");
    expect(await resumirMemorias(api.poolApp, quinta)).toBe(0);
    const segundaCedo = new Date("2026-12-21T09:00:00Z"); // 6h em São Paulo
    expect(await resumirMemorias(api.poolApp, segundaCedo)).toBe(0);
    const segunda = new Date("2026-12-21T13:00:00Z"); // 10h em São Paulo
    expect(await resumirMemorias(api.poolApp, segunda)).toBe(1);
    const avisos = await dono.query<{ pessoa_id: string; texto: string; link: string }>(
      "select pessoa_id, texto, link from avisos where empresa_id = $1 and tipo = 'resumo_da_memoria' order by texto",
      [ids.um],
    );
    expect(avisos.rows.map((a) => a.pessoa_id).sort()).toEqual([ids.ana, ids.gil].sort());
    expect(avisos.rows.find((a) => a.pessoa_id === ids.gil)?.texto).toContain("da área comercial");
    expect(avisos.rows.every((a) => a.link === "/agentes/memoria")).toBe(true);
    // Na mesma semana, não repete; a outra empresa (sem memória) não recebe.
    expect(await resumirMemorias(api.poolApp, new Date("2026-12-21T18:00:00Z"))).toBe(0);
    expect(
      (
        await dono.query("select 1 from avisos where empresa_id = $1 and tipo = 'resumo_da_memoria'", [
          ids.dois,
        ])
      ).rows,
    ).toEqual([]);
  });

  it("sem conta de IA: a da equipe entra sem conferência; a do cliente espera", async () => {
    const daEquipe = await ferramenta(
      "lembrar",
      { texto: "O Coordenador manda o resumo do dia às 17h", escopo: "agente", agenteId: ids.coordenador },
      { agenteId: ids.coordenador, pedidaPor: ids.ana },
    );
    const doCliente = await ferramenta(
      "lembrar",
      { texto: "Tem dois filhos e gosta de futebol", escopo: "contato", contatoId: ids.cliente },
      {
        agenteId: ids.sdr,
        pedidaPor: null,
        atendimento: { contatoId: ids.cliente, conversaId: crypto.randomUUID() },
      },
    );
    await conferirMemorias({
      poolApp: api.poolApp,
      cofre: null,
      modelos: modelosFalsos([]),
      log: { error: () => {}, warn: () => {} },
    });
    expect(await situacao(daEquipe.memoriaId as string)).toMatchObject({
      situacao: "ativa",
      nao_conferida: true,
    });
    expect(await situacao(doCliente.memoriaId as string)).toMatchObject({ situacao: "conferindo" });
    // Apagar o contato apaga as memórias dele na hora (LGPD).
    await dono.query("delete from contatos where id = $1", [ids.cliente]);
    expect((await dono.query("select 1 from memorias where contato_id = $1", [ids.cliente])).rows).toEqual(
      [],
    );
  });

  it("os achados da madrugada: só quem cuida da memória da empresa vê, e o responsável é uma pessoa ativa da empresa", async () => {
    expect((await pedir("GET", "/memorias/achados", "fabio@mem.invalid")).statusCode).toBe(403);
    expect((await pedir("GET", "/memorias/achados", "gil@mem.invalid")).statusCode).toBe(403);
    const a = await pedir("GET", "/memorias/achados", "ana@mem.invalid");
    expect(a.statusCode, a.body).toBe(200);
    expect(a.json()).toMatchObject({ repetidos: [], responsavelId: null });
    // Só o administrador escolhe; uma pessoa de outra empresa é recusada.
    expect(
      (await pedir("POST", "/memorias/responsavel", "gil@mem.invalid", { pessoaId: ids.gil })).statusCode,
    ).toBe(403);
    expect(
      (await pedir("POST", "/memorias/responsavel", "ana@mem.invalid", { pessoaId: ids.otto })).statusCode,
    ).toBe(400);
    const ok = await pedir("POST", "/memorias/responsavel", "ana@mem.invalid", { pessoaId: ids.gil });
    expect(ok.statusCode, ok.body).toBe(200);
    expect((await pedir("GET", "/memorias/achados", "ana@mem.invalid")).json().responsavelId).toBe(ids.gil);
    // Descartar uma sugestão de outra empresa: não encontrada.
    expect(
      (
        await pedir(
          "POST",
          `/memorias/achados/repetidos/${crypto.randomUUID()}/descartar`,
          "ana@mem.invalid",
          {},
        )
      ).statusCode,
    ).toBe(404);
  });
});
