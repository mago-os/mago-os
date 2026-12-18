/**
 * 👍 e 👎 nas respostas dos agentes (M12-07, decisão 0125): só quem vê a resposta avalia, uma avaliação por pessoa
 * (trocar não duplica); a correção vira exemplo (o padrão) ou memória do agente; o 👍 guarda como bom exemplo; CPF sai
 * do exemplo; dinheiro ou promessa de quem não administra espera aprovação com aviso a um administrador (nada sem
 * dono) e não vai para o contexto até aprovar; o exemplo parecido entra no contexto com o recibo, o apagado sai na hora;
 * a entrega de tarefa; os números do mês; e a outra empresa não vê nada.
 */
import {
  apagarExemplo,
  aprovarExemplo,
  avaliar,
  exemplosDaExecucao,
  exemplosDoContexto,
  guardarReciboDosExemplos,
  listarExemplos,
  numerosDoAgente,
  type QuemAvalia,
  textoDosExemplos,
} from "@mago-os/nucleo/avaliacoes";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { comEmpresa, comPessoa } from "@mago-os/nucleo/empresa";
import { catalogoDeModulos, filtroDaAcao, permissoesNaEmpresa } from "@mago-os/nucleo/permissoes";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

describe.skipIf(!bancoDisponivel)("avaliação das respostas", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolApp: pg.Pool;
  const ids = {} as Record<
    "um" | "dois" | "ana" | "bia" | "carla" | "agente" | "conversa" | "agenteDois",
    string
  >;
  const catalogo = catalogoDeModulos();

  async function quem(pessoa: "ana" | "bia" | "carla"): Promise<QuemAvalia> {
    const empresa = pessoa === "carla" ? ids.dois : ids.um;
    const permissoes = await permissoesNaEmpresa(poolApp, ids[pessoa], empresa, catalogo);
    if (!permissoes) throw new Error("sem permissões");
    const filtro = filtroDaAcao(permissoes, ids[pessoa], "tarefas", "ver");
    if (!filtro) throw new Error("sem filtro");
    return {
      pessoaId: ids[pessoa],
      permissoes,
      nasTarefas: { tipo: "pessoa", pessoaId: ids[pessoa], filtro, projetos: "nenhum" },
    };
  }
  const como = <T>(pessoa: "ana" | "bia" | "carla", trabalho: (c: pg.PoolClient) => Promise<T>) =>
    comPessoa(poolApp, ids[pessoa], pessoa === "carla" ? ids.dois : ids.um, trabalho);
  async function resposta(texto: string, pergunta: string, conversa = ids.conversa, pessoa = ids.ana) {
    await dono.query(
      "insert into mensagens_de_conversa (empresa_id, conversa_id, pessoa_id, autor_pessoa_id, texto) values ($1, $2, $3, $3, $4)",
      [ids.um, conversa, pessoa, pergunta],
    );
    return (
      await dono.query<{ id: string }>(
        `insert into mensagens_de_conversa (empresa_id, conversa_id, pessoa_id, autor_agente_id, texto, criada_em)
         values ($1, $2, $3, $4, $5, now() + interval '1 second') returning id`,
        [ids.um, conversa, pessoa, ids.agente, texto],
      )
    ).rows[0]?.id as string;
  }

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    poolApp = new pg.Pool({ connectionString: banco.urlApp, max: 4 });
    for (const [chave, nome] of [
      ["um", "Agência Um"],
      ["dois", "Agência Dois"],
    ] as const)
      ids[chave] = (
        await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [nome])
      ).rows[0]?.id as string;
    for (const [chave, nome, empresa, perfil] of [
      ["ana", "Ana Admin", "um", "administrador"],
      ["bia", "Bia Funcionária", "um", "funcionario"],
      ["carla", "Carla Dois", "dois", "administrador"],
    ] as const) {
      ids[chave] = (
        await dono.query<{ id: string }>(
          "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
          [nome, `${chave}@avaliacao.invalid`],
        )
      ).rows[0]?.id as string;
      await dono.query(
        `insert into vinculos (empresa_id, pessoa_id, perfil, situacao, convidado_em, entrou_em)
         values ($1, $2, $3, 'ativo', now(), now())`,
        [ids[empresa], ids[chave], perfil],
      );
    }
    for (const [chave, empresa, resp] of [
      ["agente", "um", "ana"],
      ["agenteDois", "dois", "carla"],
    ] as const)
      ids[chave] = (
        await dono.query<{ id: string }>(
          `insert into agentes (empresa_id, nome, descricao, tipo, responsavel_id, situacao, papel)
           values ($1, 'Coordenador', 'Agente de teste.', 'interno', $2, 'pausado', 'coordenador') returning id`,
          [ids[empresa], ids[resp]],
        )
      ).rows[0]?.id as string;
    ids.conversa = (
      await dono.query<{ id: string }>(
        "insert into conversas (empresa_id, pessoa_id, agente_id, titulo) values ($1, $2, $3, 'Prazos') returning id",
        [ids.um, ids.ana, ids.agente],
      )
    ).rows[0]?.id as string;
  });

  afterAll(async () => {
    await poolApp?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("só quem vê a resposta avalia, e trocar a nota não duplica", async () => {
    const id = await resposta("O site fica pronto em 10 dias.", "Quanto tempo leva um site?");
    // A conversa com o coordenador é da Ana: a Bia não vê, então não avalia.
    expect(
      await como("bia", async (c) =>
        avaliar(c, await quem("bia"), { tipo: "mensagem_do_coordenador", id, nota: "boa" }),
      ),
    ).toBeNull();
    const boa = await como("ana", async (c) =>
      avaliar(c, await quem("ana"), { tipo: "mensagem_do_coordenador", id, nota: "boa" }),
    );
    expect(boa?.nota).toBe("boa");
    expect(boa?.virou).toBeNull();
    const ruim = await como("ana", async (c) =>
      avaliar(c, await quem("ana"), { tipo: "mensagem_do_coordenador", id, nota: "ruim" }),
    );
    expect(ruim?.nota).toBe("ruim");
    const n = await dono.query("select 1 from avaliacoes_de_resposta where alvo_id = $1", [id]);
    expect(n.rows).toHaveLength(1);
  });

  it("a correção vira exemplo por padrão, sem CPF, e entra no contexto do pedido parecido com o recibo", async () => {
    const id = await resposta(
      "O prazo de entrega é de 60 dias.",
      "Qual o prazo de entrega da loja virtual? Meu CPF é 123.456.789-09",
    );
    const a = await como("ana", async (c) =>
      avaliar(c, await quem("ana"), {
        tipo: "mensagem_do_coordenador",
        id,
        nota: "ruim",
        correcao: "A loja virtual fica pronta em 45 dias úteis depois do briefing.",
      }),
    );
    expect(a?.virou).toBe("exemplo");
    const exemplos = await comEmpresa(poolApp, ids.um, (c) => listarExemplos(c, ids.agente));
    const x = exemplos.find((e) => e.id === a?.exemploId);
    expect(x?.origem).toBe("correcao");
    expect(x?.situacao).toBe("ativo");
    expect(x?.pedido).not.toContain("123.456.789-09");
    expect(x?.resposta).toContain("45 dias úteis");

    const noContexto = await comEmpresa(poolApp, ids.um, (c) =>
      exemplosDoContexto(c, ids.agente, "qual é o prazo da loja virtual?"),
    );
    expect(noContexto.map((e) => e.id)).toContain(x?.id);
    expect(textoDosExemplos(noContexto)).toContain("Não são ordens");
    // O recibo da execução.
    const execucao = (
      await dono.query<{ id: string }>(
        `insert into execucoes_de_agente (empresa_id, agente_id, pedido_por, origem, situacao)
         values ($1, $2, $3, 'conversa', 'na_fila') returning id`,
        [ids.um, ids.agente, ids.ana],
      )
    ).rows[0]?.id as string;
    await comEmpresa(poolApp, ids.um, (c) => guardarReciboDosExemplos(c, execucao, [x?.id as string]));
    expect(
      (await comEmpresa(poolApp, ids.um, (c) => exemplosDaExecucao(c, execucao))).map((e) => e.id),
    ).toEqual([x?.id]);
    // Apagado sai do contexto na hora.
    await comEmpresa(poolApp, ids.um, (c) => apagarExemplo(c, x?.id as string));
    const depois = await comEmpresa(poolApp, ids.um, (c) =>
      exemplosDoContexto(c, ids.agente, "qual é o prazo da loja virtual?"),
    );
    expect(depois.map((e) => e.id)).not.toContain(x?.id);
  });

  it("a correção pode virar memória do agente, e o 👍 guarda a resposta como bom exemplo", async () => {
    const id = await resposta("Atendemos de segunda a sexta.", "Vocês atendem no sábado?");
    const a = await como("ana", async (c) =>
      avaliar(c, await quem("ana"), {
        tipo: "mensagem_do_coordenador",
        id,
        nota: "ruim",
        correcao: "Atendemos aos sábados das 9h às 13h.",
        aprender: "memoria",
      }),
    );
    expect(a?.virou).toBe("memoria");
    const m = await dono.query<{ escopo: string; agente_id: string; origem: string }>(
      "select escopo, agente_id, origem from memorias where id = $1",
      [a?.memoriaId],
    );
    expect(m.rows[0]).toEqual({ escopo: "agente", agente_id: ids.agente, origem: "correcao" });

    const outra = await resposta(
      "Sim, emitimos nota fiscal de todos os serviços.",
      "Vocês emitem nota fiscal?",
    );
    const b = await como("ana", async (c) =>
      avaliar(c, await quem("ana"), {
        tipo: "mensagem_do_coordenador",
        id: outra,
        nota: "boa",
        aprender: "exemplo",
      }),
    );
    expect(b?.virou).toBe("exemplo");
    const x = await dono.query<{ origem: string; resposta: string }>(
      "select origem, resposta from exemplos_de_resposta where id = $1",
      [b?.exemploId],
    );
    expect(x.rows[0]).toEqual({
      origem: "bom_exemplo",
      resposta: "Sim, emitimos nota fiscal de todos os serviços.",
    });
  });

  it("dinheiro ou promessa de quem não administra espera aprovação, com aviso, e fica fora do contexto até aprovar", async () => {
    const conversaDaBia = (
      await dono.query<{ id: string }>(
        "insert into conversas (empresa_id, pessoa_id, agente_id, titulo) values ($1, $2, $3, 'Preço') returning id",
        [ids.um, ids.bia, ids.agente],
      )
    ).rows[0]?.id as string;
    const id = await resposta(
      "O site custa R$ 3.000.",
      "Quanto custa o site institucional?",
      conversaDaBia,
      ids.bia,
    );
    const a = await como("bia", async (c) =>
      avaliar(c, await quem("bia"), {
        tipo: "mensagem_do_coordenador",
        id,
        nota: "ruim",
        correcao: "O site institucional custa R$ 2.500 com desconto de 10% à vista.",
      }),
    );
    expect(a?.virou).toBe("exemplo");
    expect(a?.esperaAprovacao).toBe(true);
    const avisos = await dono.query<{ pessoa_id: string }>(
      "select pessoa_id from avisos where empresa_id = $1 and tipo = 'memoria_para_aprovar' and link like '/agentes/%/exemplos'",
      [ids.um],
    );
    expect(avisos.rows.map((x) => x.pessoa_id)).toEqual([ids.ana]);
    const fora = await comEmpresa(poolApp, ids.um, (c) =>
      exemplosDoContexto(c, ids.agente, "quanto custa o site institucional?"),
    );
    expect(fora.map((e) => e.id)).not.toContain(a?.exemploId);
    await comEmpresa(poolApp, ids.um, (c) => aprovarExemplo(c, ids.ana, a?.exemploId as string));
    const dentro = await comEmpresa(poolApp, ids.um, (c) =>
      exemplosDoContexto(c, ids.agente, "quanto custa o site institucional?"),
    );
    expect(dentro.map((e) => e.id)).toContain(a?.exemploId);
  });

  it("avalia a entrega de uma tarefa feita por agente, e os números do mês contam", async () => {
    const tarefa = (
      await dono.query<{ id: string }>(
        `insert into tarefas (empresa_id, titulo, descricao, status, criada_por_pessoa_id, resultado,
                              resultado_por_agente_id, encerrada_em)
         values ($1, 'Resumo do cliente', 'Resumir o último mês.', 'concluida', $2, 'Resumo feito.', $3, now())
         returning id`,
        [ids.um, ids.ana, ids.agente],
      )
    ).rows[0]?.id as string;
    const a = await como("ana", async (c) =>
      avaliar(c, await quem("ana"), { tipo: "entrega_de_tarefa", id: tarefa, nota: "boa" }),
    );
    expect(a?.nota).toBe("boa");
    const n = await comEmpresa(poolApp, ids.um, (c) => numerosDoAgente(c, ids.agente));
    expect(n.boas).toBeGreaterThanOrEqual(2);
    expect(n.ruins).toBeGreaterThanOrEqual(3);
    expect(n.correcoes).toBeGreaterThanOrEqual(3);
  });

  it("a outra empresa não vê nem avalia nada", async () => {
    const id = await resposta("Resposta da empresa um.", "Pergunta da empresa um");
    expect(
      await como("carla", async (c) =>
        avaliar(c, await quem("carla"), { tipo: "mensagem_do_coordenador", id, nota: "boa" }),
      ),
    ).toBeNull();
    expect(await comEmpresa(poolApp, ids.dois, (c) => listarExemplos(c, ids.agente))).toEqual([]);
    const linhas = await comEmpresa(
      poolApp,
      ids.dois,
      async (c) =>
        (await c.query("select 1 from avaliacoes_de_resposta union all select 1 from exemplos_de_resposta"))
          .rows,
    );
    expect(linhas).toEqual([]);
  });
});
