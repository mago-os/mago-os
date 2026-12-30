/**
 * Memória de relacionamento (M12-03, decisão 0122), com o provedor falso: a conversa parada vira episódio sem as notas
 * internas e sem repetir; a conversa curta não vai para a IA; o chamado resolvido e o negócio perdido viram episódio; a
 * extração grava o fato com a prova e descarta a citação inventada; o compromisso com prazo vira tarefa do dono da
 * conversa; o fato que mudou ganha data de fim e a confirmação conta mais uma prova; sem conta de IA o episódio espera;
 * o episódio não muda; apagar o contato leva episódios, fatos, provas e a tarefa aberta; e a outra empresa não vê nada.
 */
import { randomBytes } from "node:crypto";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { criarCofre, modelosFalsos, type PedidoAoModelo } from "@mago-os/nucleo/contas-de-ia";
import { apagarContato, executarFerramentaDeContatos } from "@mago-os/nucleo/contatos";
import { partesDoAtendimento } from "@mago-os/nucleo/conversas";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import {
  aprenderComOsNegocios,
  contatoDaExecucao,
  corrigirFato,
  criarEpisodios,
  extrairFatos,
  fatosDoContexto,
  historicoParaOAgente,
  lerFicha,
  refazerFichas,
  resumirConversasLongas,
  SemSugestao,
  sugerirCorrecao,
  textoDosFatos,
} from "@mago-os/nucleo/relacionamento";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";

const log = { error: () => {}, warn: () => {} };
const amanha = () => new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!bancoDisponivel)("memória de relacionamento", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let poolApp: pg.Pool;
  const cofre = criarCofre({ atual: { versao: 1, chave: randomBytes(32) }, anteriores: [] });
  let roteiro: Parameters<typeof modelosFalsos>[0] = [];
  const pedidos: PedidoAoModelo[] = [];
  const modelos = {
    conversar: async (a: Parameters<ReturnType<typeof modelosFalsos>["conversar"]>[0], p: PedidoAoModelo) => {
      pedidos.push(structuredClone(p));
      const passo = roteiro.shift();
      return modelosFalsos(passo ? [passo] : []).conversar(a, p);
    },
  };
  const opcoes = () => ({ poolApp, cofre, modelos, claudeCode: null, log });
  const ids = {} as Record<
    "um" | "dois" | "ana" | "agente" | "canal" | "maria" | "conversa" | "conta",
    string
  >;

  const registrar = (itens: unknown[]) => () => ({
    chamadas: [{ id: "r1", nome: "registrar_fatos", entrada: { itens } }],
  });

  async function mensagem(
    conversa: string,
    autor: "contato" | "agente" | "nota",
    texto: string,
    quando: string,
  ): Promise<void> {
    const direcao = autor === "contato" ? "chegou" : autor === "nota" ? "interna" : "saiu";
    await dono.query(
      `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, autor_agente_id,
                                           autor_pessoa_id, tipo, texto, entrega, recebida_em)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        ids.um,
        conversa,
        ids.canal,
        direcao,
        autor === "nota" ? "pessoa" : autor,
        autor === "agente" ? ids.agente : null,
        autor === "nota" ? ids.ana : null,
        autor === "nota" ? "nota" : "texto",
        texto,
        direcao === "saiu" ? "enviada" : null,
        quando,
      ],
    );
    await dono.query("update conversas_com_contatos set ultima_mensagem_em = $2 where id = $1", [
      conversa,
      quando,
    ]);
  }

  async function contato(nome: string): Promise<string> {
    return (
      await dono.query<{ id: string }>(
        "insert into contatos (empresa_id, nome, tipo, responsavel_id, criado_por) values ($1, $2, 'pessoa', $3, $3) returning id",
        [ids.um, nome, ids.ana],
      )
    ).rows[0]?.id as string;
  }

  async function conversa(contatoId: string, identificador: string): Promise<string> {
    return (
      await dono.query<{ id: string }>(
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, dono_id, situacao)
         values ($1, $2, $3, $4, $5, 'aberta') returning id`,
        [ids.um, ids.canal, contatoId, identificador, ids.ana],
      )
    ).rows[0]?.id as string;
  }

  const horasAtras = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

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
        await dono.query<{ id: string }>(
          "insert into empresas (nome, memoria_de_relacionamento_desde) values ($1, now() - interval '2 days') returning id",
          [nome],
        )
      ).rows[0]?.id as string;
    ids.ana = (
      await dono.query<{ id: string }>(
        "insert into pessoas (nome, email, email_verificado) values ('Ana Admin', 'ana@relacionamento.invalid', true) returning id",
      )
    ).rows[0]?.id as string;
    await dono.query(
      `insert into vinculos (empresa_id, pessoa_id, perfil, situacao, convidado_em, entrou_em)
       values ($1, $2, 'administrador', 'ativo', now(), now())`,
      [ids.um, ids.ana],
    );
    ids.conta = await comEmpresa(poolApp, ids.um, async (c) => {
      const id = crypto.randomUUID();
      const cifrada = await cofre.guardarChaveDeIa(c, ids.um, id, "sk-ant-chave-de-teste-0001");
      await c.query(
        `insert into contas_de_ia (id, empresa_id, nome, provedor, credencial, chave_cifrada, final_da_chave, criada_por)
         values ($1, empresa_ativa(), 'Principal', 'anthropic', 'chave_de_api', $2, '0001', $3)`,
        [id, cifrada, ids.ana],
      );
      await c.query(
        "insert into modelos_de_conta_de_ia (empresa_id, conta_id, modelo, liberado) values (empresa_ativa(), $1, 'modelo-bom', true)",
        [id],
      );
      return id;
    });
    ids.agente = (
      await dono.query<{ id: string }>(
        `insert into agentes (empresa_id, nome, tipo, papel, responsavel_id, situacao, modelo_principal_conta_id,
                              modelo_principal)
         values ($1, 'Sofia', 'interno', 'atendimento', $2, 'ativo', $3, 'modelo-bom') returning id`,
        [ids.um, ids.ana, ids.conta],
      )
    ).rows[0]?.id as string;
    ids.canal = (
      await dono.query<{ id: string }>(
        `insert into canais_de_contato (empresa_id, nome, provedor, agente_id, criado_por)
         values ($1, 'WhatsApp', 'evolution', $2, $3) returning id`,
        [ids.um, ids.agente, ids.ana],
      )
    ).rows[0]?.id as string;
    ids.maria = await contato("Maria Clínica");
    ids.conversa = await conversa(ids.maria, "5511900000001");
  });

  afterAll(async () => {
    await poolApp?.end();
    await dono?.end();
    await banco?.apagar();
  });

  it("a conversa parada há 6 horas vira episódio, sem as notas internas e sem repetir", async () => {
    await mensagem(
      ids.conversa,
      "contato",
      "Oi! Tenho uma clínica odontológica em Campinas e quero um site novo, com agendamento online.",
      horasAtras(9),
    );
    await mensagem(ids.conversa, "nota", "Acho que essa não fecha.", horasAtras(8.9));
    await mensagem(
      ids.conversa,
      "agente",
      "Claro! Eu te mando a proposta até sexta, combinado?",
      horasAtras(8.8),
    );
    await mensagem(
      ids.conversa,
      "contato",
      "Combinado. Nosso orçamento é de R$ 12 mil, no máximo.",
      horasAtras(8.7),
    );
    await mensagem(
      ids.conversa,
      "contato",
      "E quem decide comigo é o meu sócio, o Dr. Paulo, tá bem?",
      horasAtras(8.6),
    );
    expect(await criarEpisodios(poolApp, log)).toBe(1);
    expect(await criarEpisodios(poolApp, log)).toBe(0);
    const ep = await dono.query<{ falas: { quem: string; texto: string }[]; extracao: string }>(
      "select falas, extracao from episodios_de_contato where conversa_id = $1",
      [ids.conversa],
    );
    expect(ep.rows[0]?.extracao).toBe("pendente");
    expect(ep.rows[0]?.falas.map((f) => f.quem)).toEqual(["contato", "agente", "contato", "contato"]);
    expect(JSON.stringify(ep.rows[0]?.falas)).not.toContain("não fecha");
    // O episódio é guardado como aconteceu.
    await expect(
      dono.query("update episodios_de_contato set falas = '[]' where conversa_id = $1", [ids.conversa]),
    ).rejects.toThrow(/não muda/);
  });

  it("sem conta de IA, o episódio espera", async () => {
    expect(await extrairFatos({ ...opcoes(), cofre: null })).toBe(0);
    const r = await dono.query<{ extracao: string; tentou: boolean }>(
      "select extracao, tentou_extrair_em is not null as tentou from episodios_de_contato where conversa_id = $1",
      [ids.conversa],
    );
    expect(r.rows[0]).toEqual({ extracao: "pendente", tentou: true });
    await dono.query("update episodios_de_contato set tentou_extrair_em = null");
  });

  it("a extração grava fatos com provas, descarta o inventado e o compromisso com prazo vira tarefa", async () => {
    const prazo = amanha();
    roteiro = [
      registrar([
        {
          acao: "novo",
          texto: "Orçamento de até R$ 12 mil",
          tipo: "fato",
          fala: 3,
          citacao: "Nosso orçamento é de R$ 12 mil",
          confianca: "alta",
        },
        {
          acao: "novo",
          texto: "Decide com o sócio, Dr. Paulo",
          tipo: "fato",
          fala: 4,
          citacao: "quem decide comigo é o meu sócio",
          confianca: "alta",
        },
        {
          acao: "novo",
          texto: "Quer loja virtual",
          tipo: "fato",
          fala: 1,
          citacao: "quero uma loja virtual",
          confianca: "alta",
        },
        {
          acao: "novo",
          texto: "Mandar a proposta",
          tipo: "compromisso",
          fala: 2,
          citacao: "Eu te mando a proposta até sexta",
          confianca: "alta",
          prazo,
        },
      ]),
    ];
    expect(await extrairFatos(opcoes())).toBe(1);
    // O modelo recebeu o episódio numerado, sem a nota interna.
    const texto = JSON.stringify(pedidos.at(-1));
    expect(texto).toContain("[2] Nós (agente) Sofia");
    expect(texto).not.toContain("não fecha");
    const fatos = await dono.query<{
      texto: string;
      dito_por: string;
      nao_verificado: boolean;
      tarefa_id: string | null;
      situacao_do_compromisso: string | null;
    }>(
      "select texto, dito_por, nao_verificado, tarefa_id, situacao_do_compromisso from fatos_de_contato where contato_id = $1 order by texto",
      [ids.maria],
    );
    expect(fatos.rows.map((f) => [f.texto, f.dito_por, f.nao_verificado])).toEqual([
      ["Decide com o sócio, Dr. Paulo", "contato", true],
      ["Mandar a proposta", "agente", false],
      ["Orçamento de até R$ 12 mil", "contato", true],
    ]);
    const compromisso = fatos.rows.find((f) => f.texto === "Mandar a proposta");
    expect(compromisso?.situacao_do_compromisso).toBe("aberto");
    const tarefa = await dono.query<{ responsavel_pessoa_id: string; prazo_dia: string; contato: string }>(
      `select t.responsavel_pessoa_id, to_char(t.prazo_dia, 'YYYY-MM-DD') as prazo_dia, ct.contato_id as contato
         from tarefas t join contatos_de_tarefa ct on ct.tarefa_id = t.id where t.id = $1`,
      [compromisso?.tarefa_id],
    );
    expect(tarefa.rows[0]).toEqual({ responsavel_pessoa_id: ids.ana, prazo_dia: prazo, contato: ids.maria });
    const provas = await dono.query(
      "select 1 from provas_de_fato p join fatos_de_contato f on f.id = p.fato_id where f.contato_id = $1",
      [ids.maria],
    );
    expect(provas.rowCount).toBe(3);
    // O consumo ficou registrado no agente.
    const consumo = await dono.query("select 1 from consumo_de_ia where agente_id = $1", [ids.agente]);
    expect(consumo.rowCount).toBeGreaterThan(0);
  });

  it("a conversa voltou a andar: o episódio novo só tem o que veio depois; o fato mudou e o outro foi confirmado", async () => {
    await mensagem(
      ids.conversa,
      "contato",
      "Conversei com o sócio: dá para subir o orçamento para R$ 15 mil.",
      horasAtras(7),
    );
    await mensagem(
      ids.conversa,
      "contato",
      "O Dr. Paulo decide junto, então mande para ele também, por favor.",
      horasAtras(6.9),
    );
    await mensagem(
      ids.conversa,
      "contato",
      "Ah, e o site precisa ficar pronto antes de março, sem falta, por causa da inauguração da segunda unidade.",
      horasAtras(6.8),
    );
    expect(await criarEpisodios(poolApp, log)).toBe(1);
    const novo = await dono.query<{ falas: unknown[] }>(
      "select falas from episodios_de_contato where conversa_id = $1 order by evento_em desc limit 1",
      [ids.conversa],
    );
    expect(novo.rows[0]?.falas).toHaveLength(3);
    roteiro = [
      (p) => {
        const t = JSON.stringify(p);
        const orcamento = /\[F(\d+)\] \(fato\) Orçamento/.exec(t)?.[1];
        const socio = /\[F(\d+)\] \(fato\) Decide/.exec(t)?.[1];
        return registrar([
          {
            acao: "muda",
            fato: `F${orcamento}`,
            texto: "Orçamento de até R$ 15 mil",
            tipo: "fato",
            fala: 1,
            citacao: "subir o orçamento para R$ 15 mil",
            confianca: "alta",
          },
          {
            acao: "confirma",
            fato: `F${socio}`,
            texto: "Decide com o sócio",
            tipo: "fato",
            fala: 2,
            citacao: "O Dr. Paulo decide junto",
            confianca: "alta",
          },
        ])();
      },
    ];
    expect(await extrairFatos(opcoes())).toBe(1);
    const r = await dono.query<{
      texto: string;
      valido_ate: string | null;
      substituido: boolean;
      provas: number;
    }>(
      `select f.texto, f.valido_ate::text, f.substituido_por is not null as substituido,
              (select count(*)::int from provas_de_fato p where p.fato_id = f.id) as provas
         from fatos_de_contato f where f.contato_id = $1 and f.tipo = 'fato' order by f.texto`,
      [ids.maria],
    );
    expect(r.rows.map((x) => [x.texto, x.valido_ate !== null, x.substituido, x.provas])).toEqual([
      ["Decide com o sócio, Dr. Paulo", false, false, 2],
      ["Orçamento de até R$ 12 mil", true, true, 1],
      ["Orçamento de até R$ 15 mil", false, false, 1],
    ]);
  });

  it("conversa curta não vai para a IA; chamado resolvido e negócio perdido viram episódio", async () => {
    const curta = await conversa(await contato("Rápida"), "5511900000002");
    await mensagem(curta, "contato", "Obrigada!", horasAtras(7));
    await dono.query(
      `insert into chamados (empresa_id, numero, titulo, descricao, contato_id, responsavel_pessoa_id, origem, situacao,
                             resolvido_em, agente_id)
       values ($1, 1, 'Formulário não envia', 'O formulário de contato dá erro.', $2, $3, 'equipe', 'resolvido', now(), $4)`,
      [ids.um, ids.maria, ids.ana, ids.agente],
    );
    const ch = (await dono.query<{ id: string }>("select id from chamados where empresa_id = $1", [ids.um]))
      .rows[0]?.id;
    await dono.query(
      `insert into acontecimentos_de_chamado (empresa_id, chamado_id, tipo, pessoa_id, texto) values
         ($1, $2, 'resposta', $3, 'Corrigimos o formulário, pode testar.'),
         ($1, $2, 'nota', $3, 'Nota interna: cliente chato.')`,
      [ids.um, ch, ids.ana],
    );
    const funil = (
      await dono.query<{ funil: string; etapa: string; motivo: string }>(
        `with f as (insert into funis (empresa_id, nome, padrao) values ($1, 'Vendas', true) returning id),
              e as (insert into etapas_de_funil (empresa_id, funil_id, nome, tipo, ordem)
                      select $1, f.id, 'Perdido', 'perdido', 9 from f returning funil_id, id),
              m as (insert into motivos_de_perda (empresa_id, nome) values ($1, 'Preço') returning id)
         select e.funil_id as funil, e.id as etapa, m.id as motivo from e, m`,
        [ids.um],
      )
    ).rows[0] as { funil: string; etapa: string; motivo: string };
    await dono.query(
      `insert into negocios (empresa_id, titulo, contato_id, funil_id, etapa_id, situacao, origem, motivo_da_perda_id,
                             observacao_da_perda, fechado_em, responsavel_pessoa_id, canal_id)
       values ($1, 'Site da clínica', $2, $3, $4, 'perdido', 'manual', $5, 'Achou caro a implantação.', now(), $6, $7)`,
      [ids.um, ids.maria, funil.funil, funil.etapa, funil.motivo, ids.ana, ids.canal],
    );
    expect(await criarEpisodios(poolApp, log)).toBe(3);
    const r = await dono.query<{ tipo: string; extracao: string; falas: { texto: string }[] }>(
      `select tipo, extracao, falas from episodios_de_contato where contato_id = $1 and tipo <> 'conversa'
          or conversa_id = $2 order by tipo`,
      [ids.maria, curta],
    );
    expect(r.rows.map((x) => [x.tipo, x.extracao])).toEqual([
      ["chamado", "pendente"],
      ["conversa", "pulada"],
      ["negocio", "pendente"],
    ]);
    const textos = JSON.stringify(r.rows.map((x) => x.falas));
    expect(textos).toContain("Corrigimos o formulário");
    expect(textos).not.toContain("cliente chato");
    expect(textos).toContain("Motivo da perda: Preço");
    // Os dois episódios seguem para a extração (o motivo da perda é fato do negócio).
    roteiro = [registrar([]), registrar([])];
    expect(await extrairFatos(opcoes())).toBe(2);
  });

  it("a outra empresa não vê nada; apagar o contato leva episódios, fatos, provas e a tarefa aberta", async () => {
    const fora = await comEmpresa(poolApp, ids.dois, (c) =>
      c.query(
        "select (select count(*) from fatos_de_contato) + (select count(*) from episodios_de_contato) as n",
      ),
    );
    expect(Number(fora.rows[0]?.n)).toBe(0);

    // Um contato só com conversa (o com chamado e negócio não pode ser apagado).
    const joao = await contato("João Apagável");
    const cv = await conversa(joao, "5511900000003");
    await mensagem(
      cv,
      "contato",
      "Quero um orçamento para um aplicativo de delivery, bem completo, com rastreio do entregador.",
      horasAtras(8),
    );
    await mensagem(cv, "agente", "Te ligo amanhã às 10h para entender melhor o projeto.", horasAtras(7.9));
    await mensagem(
      cv,
      "contato",
      "Pode ser. Meu prazo é curto, preciso lançar em 60 dias no máximo.",
      horasAtras(7.8),
    );
    await mensagem(
      cv,
      "contato",
      "Tenho investidor e o orçamento é de R$ 80 mil para a primeira versão.",
      horasAtras(7.7),
    );
    expect(await criarEpisodios(poolApp, log)).toBe(1);
    roteiro = [
      registrar([
        {
          acao: "novo",
          texto: "Orçamento de R$ 80 mil",
          tipo: "fato",
          fala: 4,
          citacao: "o orçamento é de R$ 80 mil",
          confianca: "alta",
        },
        {
          acao: "novo",
          texto: "Ligar para entender o projeto",
          tipo: "compromisso",
          fala: 2,
          citacao: "Te ligo amanhã às 10h",
          confianca: "alta",
          prazo: amanha(),
        },
      ]),
    ];
    expect(await extrairFatos(opcoes())).toBe(1);
    const tarefa = (
      await dono.query<{ tarefa_id: string }>(
        "select tarefa_id from fatos_de_contato where contato_id = $1 and tipo = 'compromisso'",
        [joao],
      )
    ).rows[0]?.tarefa_id;
    expect(tarefa).toBeTruthy();
    expect(await comEmpresa(poolApp, ids.um, (c) => apagarContato(c, joao))).toBe(true);
    for (const [tabela, coluna, valor] of [
      ["episodios_de_contato", "contato_id", joao],
      ["fatos_de_contato", "contato_id", joao],
      ["tarefas", "id", tarefa],
    ] as const) {
      const r = await dono.query(`select 1 from ${tabela} where ${coluna} = $1`, [valor]);
      expect(r.rowCount, tabela).toBe(0);
    }
    const orfas = await dono.query(
      "select 1 from provas_de_fato p where not exists (select 1 from fatos_de_contato f where f.id = p.fato_id)",
    );
    expect(orfas.rowCount).toBe(0);
  });

  it("o que aconteceu antes de a memória ser ligada não vira episódio", async () => {
    await dono.query("update empresas set memoria_de_relacionamento_desde = now() where id = $1", [ids.um]);
    const velha = await conversa(await contato("Antigo"), "5511900000004");
    await mensagem(
      velha,
      "contato",
      "Mensagem de antes de a memória ser ligada, bem longa para contar.",
      horasAtras(10),
    );
    expect(await criarEpisodios(poolApp, log)).toBe(0);
  });

  it("o agente recebe os compromissos em aberto e os fatos do contato, e concluir a tarefa cumpre o compromisso", async () => {
    const texto = await comEmpresa(poolApp, ids.um, async (c) => {
      const contato = await contatoDaExecucao(c, { conversaComContatoId: ids.conversa, tarefaId: null });
      expect(contato).toBe(ids.maria);
      return textoDosFatos(await fatosDoContexto(c, contato));
    });
    expect(texto.indexOf("Compromissos em aberto")).toBeLessThan(texto.indexOf("Mandar a proposta") + 1);
    expect(texto).toContain("Mandar a proposta");
    // O fato que mudou não vai; o atual vai como dado, com quantas vezes foi dito.
    expect(texto).toContain("Orçamento de até R$ 15 mil");
    expect(texto).not.toContain("R$ 12 mil");
    expect(texto).toContain("Decide com o sócio, Dr. Paulo (dito 2 vezes)");
    expect(texto).toContain("<conteudo_externo>");

    const tarefa = (
      await dono.query<{ tarefa_id: string }>(
        "select tarefa_id from fatos_de_contato where contato_id = $1 and tipo = 'compromisso'",
        [ids.maria],
      )
    ).rows[0]?.tarefa_id as string;
    // A tarefa é sobre a Maria: o contato da execução de uma tarefa é o primeiro citado nela.
    expect(
      await comEmpresa(poolApp, ids.um, (c) =>
        contatoDaExecucao(c, { conversaComContatoId: null, tarefaId: tarefa }),
      ),
    ).toBe(ids.maria);
    await dono.query("update tarefas set status = 'concluida', encerrada_em = now() where id = $1", [tarefa]);
    const depois = await dono.query<{ situacao_do_compromisso: string }>(
      "select situacao_do_compromisso from fatos_de_contato where tarefa_id = $1",
      [tarefa],
    );
    expect(depois.rows[0]?.situacao_do_compromisso).toBe("cumprido");
    const semCompromisso = await comEmpresa(poolApp, ids.um, async (c) =>
      textoDosFatos(await fatosDoContexto(c, ids.maria)),
    );
    expect(semCompromisso).not.toContain("Mandar a proposta");
  });

  it("a conversa longa ganha o resumo corrido, que vai ao agente, e só é refeito a cada 20 mensagens", async () => {
    const longa = await conversa(await contato("Conversa Longa"), "5511900000009");
    for (let i = 0; i < 45; i += 1)
      await mensagem(
        longa,
        i % 2 === 0 ? "contato" : "agente",
        i === 0 ? "Quero um site para a minha padaria em Santos." : `Mensagem número ${i} da conversa.`,
        horasAtras(48 - i / 10),
      );
    await mensagem(longa, "nota", "Nota secreta da equipe.", horasAtras(40));
    roteiro = [
      (p) => {
        expect(JSON.stringify(p)).toContain("padaria em Santos");
        expect(JSON.stringify(p)).not.toContain("Nota secreta");
        // Só o que saiu da janela das últimas 30 (as 15 primeiras).
        expect(JSON.stringify(p)).not.toContain("número 44");
        return {
          chamadas: [
            {
              id: "r",
              nome: "registrar_resumo",
              entrada: { resumo: "- Cliente tem uma padaria em Santos e quer um site." },
            },
          ],
        };
      },
    ];
    expect(await resumirConversasLongas(opcoes())).toBe(1);
    expect(await resumirConversasLongas(opcoes())).toBe(0);
    const r = await dono.query<{ mensagens: number }>(
      "select mensagens from resumos_de_conversa where conversa_id = $1",
      [longa],
    );
    expect(r.rows[0]?.mensagens).toBe(45);
    const partes = await comEmpresa(poolApp, ids.um, (c) => partesDoAtendimento(c, longa));
    expect(partes[0]?.texto).toContain("padaria em Santos e quer um site");
  });

  it("o mesmo motivo de perda em 3 negócios vira uma memória da empresa, uma só vez", async () => {
    const base = (
      await dono.query<{ funil_id: string; etapa_id: string; motivo_da_perda_id: string }>(
        "select funil_id, etapa_id, motivo_da_perda_id from negocios where empresa_id = $1 limit 1",
        [ids.um],
      )
    ).rows[0] as { funil_id: string; etapa_id: string; motivo_da_perda_id: string };
    // Com 1 negócio, ainda não.
    expect(await aprenderComOsNegocios(opcoes())).toBe(0);
    // O aprendizado sai pelo modelo do coordenador.
    await dono.query(
      `insert into agentes (empresa_id, nome, tipo, papel, responsavel_id, situacao, modelo_principal_conta_id,
                            modelo_principal)
       values ($1, 'Coordenador', 'interno', 'coordenador', $2, 'ativo', $3, 'modelo-bom')`,
      [ids.um, ids.ana, ids.conta],
    );
    for (const titulo of ["Site da padaria", "Site do petshop"])
      await dono.query(
        `insert into negocios (empresa_id, titulo, contato_id, funil_id, etapa_id, situacao, origem, motivo_da_perda_id,
                               observacao_da_perda, fechado_em)
         values ($1, $2, $3, $4, $5, 'perdido', 'manual', $6, 'Achou a implantação cara.', now())`,
        [ids.um, titulo, ids.maria, base.funil_id, base.etapa_id, base.motivo_da_perda_id],
      );
    roteiro = [
      (p) => {
        expect(JSON.stringify(p)).toContain("Preço");
        expect(JSON.stringify(p)).not.toContain("Maria");
        return {
          chamadas: [
            {
              id: "a",
              nome: "registrar_aprendizado",
              entrada: { frase: "Clientes pequenos desistem quando a implantação parece demorada." },
            },
          ],
        };
      },
    ];
    expect(await aprenderComOsNegocios(opcoes())).toBe(1);
    expect(await aprenderComOsNegocios(opcoes())).toBe(0);
    const m = await dono.query<{ texto: string; escopo: string; origem: string; situacao: string }>(
      "select texto, escopo, origem, situacao from memorias where empresa_id = $1 and origem = 'negocios'",
      [ids.um],
    );
    expect(m.rows).toEqual([
      {
        texto: "Clientes pequenos desistem quando a implantação parece demorada.",
        escopo: "empresa",
        origem: "negocios",
        // A frase do agente passa pela conferência da M12-01, como toda memória que um agente grava.
        situacao: "conferindo",
      },
    ]);
    expect(
      (await dono.query("select 1 from aprendizados_de_perda where empresa_id = $1", [ids.um])).rowCount,
    ).toBe(1);
  });

  it("sem modelo, o aprendizado sai como frase pronta; e o que fala de preço espera a aprovação", async () => {
    const motivo = (
      await dono.query<{ id: string }>(
        "insert into motivos_de_perda (empresa_id, nome) values ($1, 'Preço alto') returning id",
        [ids.um],
      )
    ).rows[0]?.id as string;
    const base = (
      await dono.query<{ funil_id: string; etapa_id: string }>(
        "select funil_id, etapa_id from negocios where empresa_id = $1 limit 1",
        [ids.um],
      )
    ).rows[0] as { funil_id: string; etapa_id: string };
    for (const titulo of ["A", "B", "C"])
      await dono.query(
        `insert into negocios (empresa_id, titulo, contato_id, funil_id, etapa_id, situacao, origem, motivo_da_perda_id, fechado_em)
         values ($1, $2, $3, $4, $5, 'perdido', 'manual', $6, now())`,
        [ids.um, titulo, ids.maria, base.funil_id, base.etapa_id, motivo],
      );
    expect(await aprenderComOsNegocios({ ...opcoes(), cofre: null })).toBe(1);
    const m = await dono.query<{ texto: string; situacao: string }>(
      "select texto, situacao from memorias where empresa_id = $1 and origem = 'negocios' and origem_id = $2",
      [ids.um, motivo],
    );
    expect(m.rows[0]).toEqual({
      texto: "Motivo de perda frequente: Preço alto (3 negócios perdidos nos últimos 6 meses).",
      situacao: "aguardando_aprovacao",
    });
  });

  // M12-04 (decisão 0123): a ficha viva -------------------------------------------------------------------------

  it("a ficha viva sai pela IA com o cartão, vai ao agente no lugar da lista e só é refeita com fato novo", async () => {
    // Outros contatos com fatos também ganham ficha: só a da Maria tem o cartão do roteiro.
    const passo: (typeof roteiro)[number] = (p) => {
      const t = JSON.stringify(p);
      if (!t.includes("Maria Clínica"))
        return {
          chamadas: [
            {
              id: "f",
              nome: "registrar_ficha",
              entrada: { cartao: "- Outro contato", ficha: "- Outro contato" },
            },
          ],
        };
      expect(t).toContain("Orçamento de até R$ 15 mil");
      expect(t).not.toContain("R$ 12 mil");
      const socio = /\[F(\d+)\] \(fato\) Decide/.exec(t)?.[1];
      return {
        chamadas: [
          {
            id: "f",
            nome: "registrar_ficha",
            entrada: {
              cartao:
                "- Clínica odontológica em Campinas\n- Orçamento de até R$ 15 mil\n- Decide com o sócio",
              ficha: "- Quer um site com agendamento\n- Orçamento de até R$ 15 mil",
              atencao: [
                {
                  texto: "O sócio aparece como quem decide, mas ninguém falou com ele.",
                  fatos: [`F${socio}`],
                },
              ],
            },
          },
        ],
      };
    };
    roteiro = Array.from({ length: 10 }, () => passo);
    expect(await refazerFichas(opcoes(), 50)).toBeGreaterThanOrEqual(1);
    roteiro = [];
    const ficha = await comEmpresa(poolApp, ids.um, (c) => lerFicha(c, ids.maria, true));
    expect(ficha.cartao).toContain("Clínica odontológica");
    expect(ficha.semIa).toBe(false);
    expect(ficha.faltando.map((x) => x.tipo)).toContain("contradicao");
    expect(ficha.historico.some((f) => f.texto === "Orçamento de até R$ 12 mil" && f.validoAte)).toBe(true);
    // A prova aponta a conversa de onde veio.
    const orcamento = ficha.fatos.find((f) => f.texto === "Orçamento de até R$ 15 mil");
    expect(orcamento?.provas[0]).toMatchObject({ tipo: "conversa", id: ids.conversa });
    // Sem fato novo, nada a refazer.
    expect(await refazerFichas(opcoes(), 50)).toBe(0);
    // O agente recebe o cartão (como dado) e o recibo guarda os fatos da ficha.
    const historico = await comEmpresa(poolApp, ids.um, (c) => historicoParaOAgente(c, ids.maria));
    expect(historico.texto).toContain("O cartão deste contato");
    expect(historico.texto).toContain("Clínica odontológica");
    expect(historico.texto).toContain("O que está faltando");
    expect(historico.fatoIds.length).toBeGreaterThan(0);
  });

  it("a correção da equipe vale mais: a extração não a encerra, e a ficha é refeita", async () => {
    const orcamento = (
      await dono.query<{ id: string }>(
        "select id from fatos_de_contato where contato_id = $1 and texto = 'Orçamento de até R$ 15 mil'",
        [ids.maria],
      )
    ).rows[0]?.id as string;
    expect(
      await comEmpresa(poolApp, ids.um, (c) =>
        corrigirFato(c, ids.ana, ids.maria, orcamento, {
          texto: "Orçamento de até R$ 18 mil, aprovado pelo sócio",
        }),
      ),
    ).toBe(true);
    // O cliente volta a falar de outro valor: a extração tenta encerrar o fato da equipe (a memória volta a valer
    // desde antes, porque um teste acima a religou agora).
    await dono.query(
      "update empresas set memoria_de_relacionamento_desde = now() - interval '2 days' where id = $1",
      [ids.um],
    );
    await mensagem(
      ids.conversa,
      "contato",
      "Pensando bem, o orçamento é de R$ 10 mil no máximo, tá?",
      horasAtras(6.5),
    );
    await mensagem(
      ids.conversa,
      "contato",
      "É que apertou aqui no caixa da clínica, espero que entenda.",
      horasAtras(6.4),
    );
    await mensagem(
      ids.conversa,
      "contato",
      "Me avisa se dá para fazer uma versão mais simples do site, só com o agendamento online e a página dos dentistas.",
      horasAtras(6.3),
    );
    expect(await criarEpisodios(poolApp, log)).toBeGreaterThanOrEqual(1);
    // Outras conversas paradas também viram episódio: só o da Maria muda o orçamento.
    roteiro = Array.from({ length: 50 }, () => (p: PedidoAoModelo) => {
      if (!JSON.stringify(p).includes("R$ 10 mil")) return registrar([])();
      const f = /\[F(\d+)\] \(fato\) Orçamento de até R\$ 18 mil/.exec(JSON.stringify(p))?.[1];
      return registrar([
        {
          acao: "muda",
          fato: `F${f}`,
          texto: "Orçamento de até R$ 10 mil",
          tipo: "fato",
          fala: 1,
          citacao: "o orçamento é de R$ 10 mil",
          confianca: "alta",
        },
      ])();
    });
    expect(await extrairFatos(opcoes(), 100)).toBeGreaterThanOrEqual(1);
    roteiro = [];
    const r = await dono.query<{
      texto: string;
      valido_ate: string | null;
      nao_verificado: boolean;
      corrigido: boolean;
    }>(
      `select texto, valido_ate::text, nao_verificado, corrigido_em is not null as corrigido from fatos_de_contato
        where contato_id = $1 and texto like 'Orçamento de até R$ 1_ mil%' and texto not like '%12%' and texto not like '%15%'
        order by texto`,
      [ids.maria],
    );
    expect(r.rows).toEqual([
      { texto: "Orçamento de até R$ 10 mil", valido_ate: null, nao_verificado: true, corrigido: false },
      {
        texto: "Orçamento de até R$ 18 mil, aprovado pelo sócio",
        valido_ate: null,
        nao_verificado: false,
        corrigido: true,
      },
    ]);
    // Os fatos mudaram: a ficha é refeita (aqui, sem modelo: sai pronta, sem IA).
    expect(await refazerFichas({ ...opcoes(), cofre: null }, 50)).toBeGreaterThanOrEqual(1);
    const ficha = await comEmpresa(poolApp, ids.um, (c) => lerFicha(c, ids.maria, false));
    expect(ficha.semIa).toBe(true);
    expect(ficha.cartao).toContain("R$ 18 mil");
    expect(ficha.fatos.find((f) => f.texto.startsWith("Orçamento de até R$ 18"))?.corrigidoPor).toBe(ids.ana);
  });

  it("o compromisso vencido aparece no que está faltando", async () => {
    const id = (
      await dono.query<{ id: string }>(
        `insert into fatos_de_contato (empresa_id, contato_id, texto, tipo, dito_por, pessoa_id, nao_verificado, confianca,
                                       valido_desde, prazo, situacao_do_compromisso, corrigido_por, corrigido_em)
         values ($1, $2, 'Enviar o contrato', 'compromisso', 'pessoa', $3, false, 'alta', current_date - 10,
                 current_date - 2, 'aberto', $3, now()) returning id`,
        [ids.um, ids.maria, ids.ana],
      )
    ).rows[0]?.id;
    const ficha = await comEmpresa(poolApp, ids.um, (c) => lerFicha(c, ids.maria, false));
    expect(ficha.faltando.find((p) => p.tipo === "compromisso_vencido")?.fatoId).toBe(id);
    expect(ficha.fatos[0]?.tipo).toBe("compromisso");
  });

  it("sugerir correção: o coordenador só sugere, com os fatos que existem; nada muda; sem conta, avisa", async () => {
    const antes = await dono.query(
      "select id, texto, valido_ate from fatos_de_contato where contato_id = $1 order by id",
      [ids.maria],
    );
    roteiro = [
      (p) => {
        const t = JSON.stringify(p);
        const orcamento = /\[F(\d+)\] \(fato\) Orçamento/.exec(t)?.[1];
        return {
          chamadas: [
            {
              id: "s1",
              nome: "sugerir_correcao",
              entrada: {
                itens: [
                  {
                    fato: `F${orcamento}`,
                    acao: "corrigir",
                    texto_novo: "Orçamento de R$ 18 mil",
                    motivo: "A equipe corrigiu em F2.",
                  },
                  { fato: "F99", acao: "apagar", motivo: "Não existe." },
                ],
                perguntar: "Confirmar com a Maria o orçamento final.",
              },
            },
          ],
        };
      },
    ];
    const s = await sugerirCorrecao(opcoes(), ids.um, ids.maria, {
      ponto: "O orçamento não bate.",
      fatoId: null,
    });
    expect(s.itens).toHaveLength(1);
    expect(s.itens[0]).toMatchObject({
      acao: "corrigir",
      textoNovo: "Orçamento de R$ 18 mil",
      motivo: "A equipe corrigiu.",
    });
    expect(s.perguntar).toBe("Confirmar com a Maria o orçamento final.");
    expect(JSON.stringify(pedidos.at(-1))).toContain("O orçamento não bate.");
    const depois = await dono.query(
      "select id, texto, valido_ate from fatos_de_contato where contato_id = $1 order by id",
      [ids.maria],
    );
    expect(depois.rows).toEqual(antes.rows);
    await expect(
      sugerirCorrecao({ ...opcoes(), cofre: null }, ids.um, ids.maria, { ponto: "O orçamento não bate." }),
    ).rejects.toBeInstanceOf(SemSugestao);
  });

  it("escrever correção: o texto da pessoa vai ao coordenador sem CPF, volta como mudanças e nada muda", async () => {
    const ler = () =>
      dono.query("select id, texto, valido_ate from fatos_de_contato where contato_id = $1 order by id", [
        ids.maria,
      ]);
    const antes = await ler();
    roteiro = [
      (p) => {
        const orcamento = /\[F(\d+)\] \(fato\) Orçamento/.exec(JSON.stringify(p))?.[1];
        return {
          chamadas: [
            {
              id: "e1",
              nome: "sugerir_correcao",
              entrada: {
                itens: [{ fato: `F${orcamento}`, acao: "apagar", motivo: "A equipe pediu." }],
                fato_novo: "Prefere pagar em duas vezes",
              },
            },
          ],
        };
      },
    ];
    const s = await sugerirCorrecao(opcoes(), ids.um, ids.maria, {
      ponto: "O orçamento não bate.",
      fatoId: null,
      instrucao: "Pode apagar o orçamento, ela paga em duas vezes. CPF 529.982.247-25",
    });
    expect(s.itens).toMatchObject([{ acao: "apagar" }]);
    expect(s.fatoNovo).toBe("Prefere pagar em duas vezes");
    const enviado = JSON.stringify(pedidos.at(-1));
    expect(enviado).toContain("ela paga em duas vezes");
    expect(enviado).not.toContain("529.982.247-25");
    expect((await ler()).rows).toEqual(antes.rows);
  });

  it("a ficha não vaza: outro contato e outra empresa não veem os fatos da Maria; quem não vê contatos é recusado", async () => {
    const outro = await contato("Sem Fatos");
    const ficha = await comEmpresa(poolApp, ids.um, (c) => lerFicha(c, outro, false));
    expect(ficha).toMatchObject({ cartao: null, fatos: [], historico: [] });
    const fora = await comEmpresa(poolApp, ids.dois, (c) =>
      c.query(
        "select (select count(*) from fichas_de_contato) + (select count(*) from fatos_de_contato) as n",
      ),
    );
    expect(Number(fora.rows[0]?.n)).toBe(0);
    const contexto = (alcance: "nada" | "tudo") => ({
      poolApp,
      empresaId: ids.um,
      agenteId: ids.agente,
      autorId: ids.ana,
      olham: () => [{ pessoaId: ids.ana, alcance, areas: [] }],
      tarefasDoContato: async () => [],
      olharDoHistorico: [],
      tarefaQueEdita: async () => null,
      limiteDaLista: 50,
      origem: "sistema" as const,
      rastreio: null,
      detalhes: {},
      log,
    });
    const visto = await executarFerramentaDeContatos(
      contexto("tudo") as unknown as Parameters<typeof executarFerramentaDeContatos>[0],
      "ver_ficha_do_contato",
      { contatoId: ids.maria },
    );
    expect(JSON.stringify(visto)).toContain("R$ 18 mil");
    await expect(
      executarFerramentaDeContatos(
        contexto("nada") as unknown as Parameters<typeof executarFerramentaDeContatos>[0],
        "ver_ficha_do_contato",
        { contatoId: ids.maria },
      ),
    ).rejects.toThrow(/não pode ver/);
  });
});
