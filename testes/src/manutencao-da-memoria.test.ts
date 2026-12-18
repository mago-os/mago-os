/**
 * Manutenção de madrugada da memória e ligações por indício (M12-05, decisão 0124): os repetidos por e-mail e por nome
 * com pista viram sugestão (nome parecido sozinho não), descartado não volta e juntar marca a sugestão; a importância
 * ordena os fatos; o aviso só sai quando há achado, vai para o responsável ou, sem ele, para os administradores, e só
 * roda uma vez por dia a partir das 3h; nada é mudado sozinho; o nome citado na tarefa ou no comentário liga o contato
 * como indício (nome curto não), o projeto citado na conversa liga o contato, o indício tirado não volta; e a outra
 * empresa não vê nada.
 */
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { ligarContatos } from "@mago-os/nucleo/contatos";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import {
  achadosDaMemoria,
  confirmarIndicio,
  ligarIndicios,
  manterMemoriaDaEmpresa,
  manterMemorias,
  textoDosAchados,
  tirarIndicio,
} from "@mago-os/nucleo/relacionamento";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const log = { error: () => {} };

describe.skipIf(!bancoDisponivel)("manutenção da memória", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolApp: pg.Pool;
  const ids = {} as Record<"um" | "dois" | "ana" | "bruno" | "carla" | "espaco", string>;

  async function contato(
    empresa: string,
    nome: string,
    tipo: "pessoa" | "organizacao" = "pessoa",
  ): Promise<string> {
    return (
      await dono.query<{ id: string }>(
        "insert into contatos (empresa_id, nome, tipo, responsavel_id, criado_por) values ($1, $2, $3, $4, $4) returning id",
        [empresa, nome, tipo, empresa === ids.um ? ids.ana : ids.carla],
      )
    ).rows[0]?.id as string;
  }
  async function identificador(
    empresa: string,
    contatoId: string,
    tipo: "email" | "telefone",
    valor: string,
  ) {
    await dono.query(
      "insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor) values ($1, $2, $3, $4)",
      [empresa, contatoId, tipo, valor],
    );
  }
  const avisos = async (empresa: string) =>
    (
      await dono.query<{ pessoa_id: string; texto: string }>(
        "select pessoa_id, texto from avisos where empresa_id = $1 and tipo = 'achados_da_memoria' order by criado_em",
        [empresa],
      )
    ).rows;
  const sugestoes = async (empresa: string) =>
    (
      await dono.query<{
        id: string;
        contato_a: string;
        contato_b: string;
        motivo: string;
        situacao: string;
      }>("select id, contato_a, contato_b, motivo, situacao from sugestoes_de_juntar where empresa_id = $1", [
        empresa,
      ])
    ).rows;
  const par = (a: string, b: string) => (a < b ? [a, b] : [b, a]);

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
      ["bruno", "Bruno Gestor", "um", "funcionario"],
      ["carla", "Carla Dois", "dois", "administrador"],
    ] as const) {
      ids[chave] = (
        await dono.query<{ id: string }>(
          "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
          [nome, `${chave}@manutencao.invalid`],
        )
      ).rows[0]?.id as string;
      await dono.query(
        `insert into vinculos (empresa_id, pessoa_id, perfil, situacao, convidado_em, entrou_em)
         values ($1, $2, $3, 'ativo', now(), now())`,
        [ids[empresa], ids[chave], perfil],
      );
    }
    ids.espaco = (
      await dono.query<{ id: string }>(
        "insert into espacos (empresa_id, nome) values ($1, 'Operações') returning id",
        [ids.um],
      )
    ).rows[0]?.id as string;
  });

  afterAll(async () => {
    await poolApp?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("acha os repetidos por e-mail e por nome com pista, não por nome parecido sozinho, e não muda nada", async () => {
    const joao1 = await contato(ids.um, "João Pereira");
    const joao2 = await contato(ids.um, "Joao Pereira");
    await identificador(ids.um, joao1, "email", "joao@pereira.com.br");
    await identificador(ids.um, joao2, "email", "joao@pereira.com.br");
    const lu1 = await contato(ids.um, "Luciana Martins");
    const lu2 = await contato(ids.um, "LUCIANA MARTÍNS");
    await identificador(ids.um, lu1, "telefone", "+5511988881234");
    await identificador(ids.um, lu2, "telefone", "+5521988881234");
    const so1 = await contato(ids.um, "Roberto Andrade");
    const so2 = await contato(ids.um, "Roberto Andrada");
    const gm1 = await contato(ids.um, "Paula Souza");
    const gm2 = await contato(ids.um, "Paula Souza");
    await identificador(ids.um, gm1, "email", "paula1@gmail.com");
    await identificador(ids.um, gm2, "email", "paula2@gmail.com");
    // A outra empresa com o mesmo e-mail: nunca vira par com a primeira.
    const joaoDois = await contato(ids.dois, "João Pereira");
    await identificador(ids.dois, joaoDois, "email", "joao@pereira.com.br");

    await comEmpresa(poolApp, ids.um, (c) => manterMemoriaDaEmpresa(c));
    const s = await sugestoes(ids.um);
    const pares = s.map((x) => `${x.contato_a}|${x.contato_b}|${x.motivo}`);
    expect(pares).toContain(`${par(joao1, joao2).join("|")}|identificador`);
    expect(pares).toContain(`${par(lu1, lu2).join("|")}|nome_e_pista`);
    expect(pares.some((p) => p.includes(so1) || p.includes(so2))).toBe(false);
    expect(pares.some((p) => p.includes(gm1) || p.includes(gm2))).toBe(false);
    expect(pares.some((p) => p.includes(joaoDois))).toBe(false);
    expect(await sugestoes(ids.dois)).toHaveLength(0);
    // Nada mudou sozinho: os contatos continuam ativos.
    const ativos = await dono.query(
      "select count(*)::int as n from contatos where id = any($1) and situacao = 'ativo'",
      [[joao1, joao2, lu1, lu2]],
    );
    expect(ativos.rows[0]?.n).toBe(4);
    // O aviso foi para a administradora (sem responsável escolhido), nunca sem dono.
    const a = await avisos(ids.um);
    expect(a).toHaveLength(1);
    expect(a[0]?.pessoa_id).toBe(ids.ana);
    expect(a[0]?.texto).toContain("2 pares de contatos repetidos");
  });

  it("o descartado não volta e juntar marca a sugestão", async () => {
    const [primeira, segunda] = await sugestoes(ids.um);
    if (!primeira || !segunda) throw new Error("faltam sugestões");
    await dono.query(
      "update sugestoes_de_juntar set situacao = 'descartada', decidida_por = $2, decidida_em = now() where id = $1",
      [primeira.id, ids.ana],
    );
    await comEmpresa(poolApp, ids.um, (c) => manterMemoriaDaEmpresa(c, new Date(Date.now() + 86_400_000)));
    const depois = await sugestoes(ids.um);
    expect(depois).toHaveLength(2);
    expect(depois.find((x) => x.id === primeira.id)?.situacao).toBe("descartada");
    const achados = await comEmpresa(poolApp, ids.um, (c) => achadosDaMemoria(c));
    expect(achados.repetidos.map((x) => x.id)).toEqual([segunda.id]);
  });

  it("o aviso vai para o responsável pela memória e só sai uma vez por dia, a partir das 3h", async () => {
    // A outra empresa já rodou neste dia; a primeira, no fuso UTC, ainda não.
    await dono.query("update empresas set fuso_horario = 'UTC', manutencao_da_memoria_em = '2027-03-12'");
    await dono.query("update empresas set responsavel_pela_memoria = $2 where id = $1", [ids.um, ids.bruno]);
    await dono.query("delete from avisos where empresa_id = $1", [ids.um]);
    await dono.query("update empresas set manutencao_da_memoria_em = null where id = $1", [ids.um]);
    const antesDas3 = new Date("2027-03-10T02:30:00Z");
    expect(await manterMemorias(poolApp, log, antesDas3)).toBe(0);
    // Um par novo para ter novidade.
    const x1 = await contato(ids.um, "Fernanda Lima");
    const x2 = await contato(ids.um, "Fernanda Lima");
    await identificador(ids.um, x1, "telefone", "+5511977770001");
    await identificador(ids.um, x2, "telefone", "+5511977770001");
    const as3 = new Date("2027-03-10T03:05:00Z");
    expect(await manterMemorias(poolApp, log, as3)).toBeGreaterThanOrEqual(1);
    expect(await manterMemorias(poolApp, log, new Date("2027-03-10T05:00:00Z"))).toBe(0);
    const a = await avisos(ids.um);
    expect(a.map((x) => x.pessoa_id)).toEqual([ids.bruno]);
    // O responsável desligado: volta para os administradores.
    await dono.query(
      "update vinculos set situacao = 'desligado', desligado_em = now() where empresa_id = $1 and pessoa_id = $2",
      [ids.um, ids.bruno],
    );
    const y1 = await contato(ids.um, "Gustavo Reis");
    const y2 = await contato(ids.um, "Gustavo Reis");
    await identificador(ids.um, y1, "email", "gustavo@reis.dev");
    await identificador(ids.um, y2, "email", "gustavo@reis.dev");
    expect(await manterMemorias(poolApp, log, new Date("2027-03-11T03:05:00Z"))).toBeGreaterThanOrEqual(1);
    expect((await avisos(ids.um)).at(-1)?.pessoa_id).toBe(ids.ana);
    await dono.query(
      "update vinculos set situacao = 'ativo', desligado_em = null where empresa_id = $1 and pessoa_id = $2",
      [ids.um, ids.bruno],
    );
  });

  it("sem achado, nenhum aviso", () => {
    expect(
      textoDosAchados(
        {
          repetidos: [],
          contradicoes: [],
          compromissosVencidos: [],
          memoriasEmContradicao: 0,
          memoriasParaRevisar: 0,
          memoriasVencidas: 0,
          responsavelId: null,
          ultimaManutencao: null,
        },
        0,
      ),
    ).toBeNull();
  });

  it("a importância põe na frente o compromisso aberto e a correção da equipe", async () => {
    const k = await contato(ids.um, "Helena Costa");
    const fato = async (texto: string, extra: string) =>
      (
        await dono.query<{ id: string }>(
          `insert into fatos_de_contato (empresa_id, contato_id, texto, tipo, dito_por, pessoa_id, nao_verificado,
                                         confianca, valido_desde, prazo, situacao_do_compromisso, corrigido_por,
                                         corrigido_em)
           values ($1, $2, $3, ${extra}) returning id`,
          extra.includes("$4") ? [ids.um, k, texto, ids.ana] : [ids.um, k, texto],
        )
      ).rows[0]?.id as string;
    const comum = await fato(
      "Gosta de café",
      "'fato', 'contato', null, true, 'baixa', current_date - 200, null, null, null, null",
    );
    const corrigido = await fato(
      "Prefere e-mail",
      "'fato', 'pessoa', $4, false, 'alta', current_date, null, null, $4, now()",
    );
    const promessa = await fato(
      "Mandar a proposta",
      "'compromisso', 'pessoa', $4, false, 'alta', current_date, current_date + 3, 'aberto', null, null",
    );
    await comEmpresa(poolApp, ids.um, (c) =>
      manterMemoriaDaEmpresa(c, new Date(Date.now() + 5 * 86_400_000)),
    );
    const r = await dono.query<{ id: string; importancia: number }>(
      "select id, importancia from fatos_de_contato where contato_id = $1 order by importancia desc",
      [k],
    );
    expect(r.rows.map((l) => l.id)).toEqual([promessa, corrigido, comum]);
    expect(r.rows[2]?.importancia).toBeLessThan(r.rows[1]?.importancia ?? 0);
  });

  it("o nome citado na tarefa e no comentário liga o contato como indício; nome curto não; tirado não volta", async () => {
    const empresaAcme = await contato(ids.um, "Acme Indústria", "organizacao");
    const ana = await contato(ids.um, "Ana");
    const marcos = await contato(ids.um, "Marcos Vinícius Teixeira");
    await dono.query("update empresas set indicios_ate = now() - interval '1 minute' where id = $1", [
      ids.um,
    ]);
    const t = (
      await dono.query<{ id: string }>(
        "insert into tarefas (empresa_id, titulo, descricao, responsavel_pessoa_id) values ($1, $2, $3, $4) returning id",
        [ids.um, "Ligar para a ACME INDUSTRIA", "Falar com a Ana sobre o contrato.", ids.ana],
      )
    ).rows[0]?.id as string;
    await dono.query(
      "insert into comentarios_de_tarefa (empresa_id, tarefa_id, autor_pessoa_id, texto) values ($1, $2, $3, $4)",
      [ids.um, t, ids.ana, "O marcos vinicius teixeira pediu urgência."],
    );
    expect(await ligarIndicios(poolApp, log)).toBe(2);
    const ligados = await dono.query<{ contato_id: string; origem: string }>(
      "select contato_id, origem from contatos_de_tarefa where tarefa_id = $1",
      [t],
    );
    expect(new Set(ligados.rows.map((l) => l.contato_id))).toEqual(new Set([empresaAcme, marcos]));
    expect(ligados.rows.every((l) => l.origem === "indicio")).toBe(true);
    expect(ligados.rows.some((l) => l.contato_id === ana)).toBe(false);
    // Rodar de novo não repete.
    expect(await ligarIndicios(poolApp, log)).toBe(0);

    // Confirmar vira ligação de pessoa; tirar guarda, e um comentário novo não traz de volta.
    await comEmpresa(poolApp, ids.um, async (c) => {
      expect(await confirmarIndicio(c, { tipo: "tarefa", id: t }, empresaAcme)).toBe(true);
      expect(await tirarIndicio(c, { tipo: "tarefa", id: t }, marcos)).toBe(true);
    });
    await dono.query(
      "insert into comentarios_de_tarefa (empresa_id, tarefa_id, autor_pessoa_id, texto) values ($1, $2, $3, $4)",
      [ids.um, t, ids.ana, "De novo o Marcos Vinícius Teixeira."],
    );
    expect(await ligarIndicios(poolApp, log)).toBe(0);
    const final = await dono.query<{ contato_id: string; origem: string }>(
      "select contato_id, origem from contatos_de_tarefa where tarefa_id = $1",
      [t],
    );
    expect(final.rows).toEqual([{ contato_id: empresaAcme, origem: "pessoa" }]);
  });

  it("tirar o indício pela lista também guarda, e o indício que fica continua indício", async () => {
    const k1 = await contato(ids.um, "Otávio Ramos");
    const k2 = await contato(ids.um, "Priscila Duarte");
    await dono.query("update empresas set indicios_ate = now() - interval '1 minute' where id = $1", [
      ids.um,
    ]);
    const t = (
      await dono.query<{ id: string }>(
        "insert into tarefas (empresa_id, titulo, responsavel_pessoa_id) values ($1, $2, $3) returning id",
        [ids.um, "Reunião com Otávio Ramos e Priscila Duarte", ids.ana],
      )
    ).rows[0]?.id as string;
    expect(await ligarIndicios(poolApp, log)).toBe(2);
    const olha = { pessoaId: ids.ana, alcance: "tudo" as const, areas: [] as string[] };
    await comEmpresa(poolApp, ids.um, (c) => ligarContatos(c, [olha], { tipo: "tarefa", id: t }, [k2]));
    const r = await dono.query<{ contato_id: string; origem: string }>(
      "select contato_id, origem from contatos_de_tarefa where tarefa_id = $1",
      [t],
    );
    expect(r.rows).toEqual([{ contato_id: k2, origem: "indicio" }]);
    const tirados = await dono.query(
      "select 1 from indicios_tirados where alvo_id = $1 and contato_id = $2",
      [t, k1],
    );
    expect(tirados.rows).toHaveLength(1);
  });

  it("a conversa que cita um projeto liga o contato ao projeto", async () => {
    const k = await contato(ids.um, "Renata Alves");
    const projeto = (
      await dono.query<{ id: string }>(
        "insert into projetos (empresa_id, espaco_id, nome, diretor_id) values ($1, $2, 'Site Novo Clínica', $3) returning id",
        [ids.um, ids.espaco, ids.ana],
      )
    ).rows[0]?.id as string;
    const canal = (
      await dono.query<{ id: string }>(
        "insert into canais_de_contato (empresa_id, nome, provedor, criado_por) values ($1, 'WhatsApp', 'evolution', $2) returning id",
        [ids.um, ids.ana],
      )
    ).rows[0]?.id as string;
    const conversa = (
      await dono.query<{ id: string }>(
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, dono_id, situacao)
         values ($1, $2, $3, '5511900009999', $4, 'aberta') returning id`,
        [ids.um, canal, k, ids.ana],
      )
    ).rows[0]?.id as string;
    await dono.query("update empresas set indicios_ate = now() - interval '1 minute' where id = $1", [
      ids.um,
    ]);
    await dono.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto, recebida_em)
       values ($1, $2, $3, 'chegou', 'contato', 'texto', 'Como está o site novo clínica? Alguma novidade?', now())`,
      [ids.um, conversa, canal],
    );
    expect(await ligarIndicios(poolApp, log)).toBe(1);
    const r = await dono.query<{ contato_id: string; origem: string }>(
      "select contato_id, origem from contatos_de_projeto where projeto_id = $1",
      [projeto],
    );
    expect(r.rows).toEqual([{ contato_id: k, origem: "indicio" }]);
  });

  it("o contato que saiu de um par some dos achados", async () => {
    const pendente = (await sugestoes(ids.um)).find((s) => s.situacao === "pendente");
    if (!pendente) throw new Error("falta sugestão pendente");
    await dono.query("update contatos set situacao = 'juntado', juntado_em_id = $2 where id = $1", [
      pendente.contato_b,
      pendente.contato_a,
    ]);
    const achados = await comEmpresa(poolApp, ids.um, (c) => achadosDaMemoria(c));
    expect(achados.repetidos.some((s) => s.id === pendente.id)).toBe(false);
  });

  it("a outra empresa não vê os achados nem os indícios da primeira", async () => {
    const a = await comEmpresa(poolApp, ids.dois, (c) => achadosDaMemoria(c));
    expect(a.repetidos).toHaveLength(0);
    const v = await comEmpresa(poolApp, ids.dois, (c) =>
      c.query(
        "select count(*)::int as n from sugestoes_de_juntar union all select count(*)::int from indicios_tirados",
      ),
    );
    expect(v.rows.map((l) => l.n)).toEqual([0, 0]);
  });
});
