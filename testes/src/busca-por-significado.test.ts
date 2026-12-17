/**
 * Busca por significado (M12-02, decisão 0121), com o vetorizador falso (o modelo de verdade tem o próprio teste em
 * nucleo/src/vetores/modelo.test.ts): a rotina grava os vetores; "quanto tempo demora" acha "prazo de entrega" na base,
 * na central e na memória; sem o serviço (ou com ele falhando) a busca cai para as palavras sem erro; mudar o documento
 * só deixa sem vetor o trecho que mudou; "em junho" só traz o que é de junho; a organização traz os negócios e
 * chamados ligados; e um trecho ou memória de outra empresa nunca aparece.
 */

import { buscarNaCentral } from "@mago-os/nucleo/atendimento";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { consultarBase, gravarTrechos } from "@mago-os/nucleo/conhecimento";
import { modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { type ContextoDaMemoria, executarFerramentaDaMemoria } from "@mago-os/nucleo/memorias";
import { catalogoDeModulos, permissoesNaEmpresa } from "@mago-os/nucleo/permissoes";
import { definirVetorizador, vetorizadorFalso, vetorizarPendentes } from "@mago-os/nucleo/vetores";
import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "./preparar-banco.ts";
import { type ApiDeTeste, montarApiDeTeste } from "./vazamento/montar-api.ts";

const log = { warn: () => {}, error: () => {} };

describe.skipIf(!bancoDisponivel)("busca por significado", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  const ids = {} as Record<
    "um" | "dois" | "ana" | "otto" | "agente" | "agenteDois" | "etiqueta" | "documento" | "outroDocumento",
    string
  >;

  async function pessoa(empresa: string, nome: string, email: string) {
    const id = (
      await dono.query<{ id: string }>(
        "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
        [nome, email],
      )
    ).rows[0]?.id as string;
    await dono.query(
      `insert into vinculos (empresa_id, pessoa_id, perfil, situacao, convidado_em, entrou_em)
         values ($1, $2, 'administrador', 'ativo', now(), now())`,
      [empresa, id],
    );
    return id;
  }

  async function documento(empresa: string, agente: string, titulo: string, texto: string) {
    const etiqueta = (
      await dono.query<{ id: string }>(
        "insert into etiquetas (empresa_id, nome, cor) values ($1, $2, '#2563eb') returning id",
        [empresa, `Base ${titulo}`],
      )
    ).rows[0]?.id as string;
    const id = (
      await dono.query<{ id: string }>(
        "insert into documentos_de_conhecimento (empresa_id, titulo, origem, texto) values ($1, $2, 'texto', $3) returning id",
        [empresa, titulo, texto],
      )
    ).rows[0]?.id as string;
    await dono.query(
      "insert into etiquetas_do_documento (empresa_id, documento_id, etiqueta_id) values ($1, $2, $3)",
      [empresa, id, etiqueta],
    );
    await dono.query(
      "insert into etiquetas_de_conhecimento_do_agente (empresa_id, agente_id, etiqueta_id) values ($1, $2, $3)",
      [empresa, agente, etiqueta],
    );
    await comEmpresa(api.poolApp, empresa, (c) => gravarTrechos(c, id, [{ pagina: null, texto }]));
    return id;
  }

  const agente = async (empresa: string, responsavel: string) =>
    (
      await dono.query<{ id: string }>(
        `insert into agentes (empresa_id, nome, descricao, tipo, responsavel_id, situacao, papel)
         values ($1, 'Coordenador', 'Agente de teste.', 'interno', $2, 'pausado', 'coordenador') returning id`,
        [empresa, responsavel],
      )
    ).rows[0]?.id as string;

  async function buscarMemoria(entrada: Record<string, unknown>) {
    const p = await permissoesNaEmpresa(api.poolApp, ids.ana, ids.um, catalogoDeModulos());
    const ctx: ContextoDaMemoria = {
      poolApp: api.poolApp,
      empresaId: ids.um,
      agenteId: ids.agente,
      atendimento: null,
      pedidaPor: ids.ana,
      leuTextoDeOutros: false,
      externo: false,
      permissoes: p ? [{ pessoaId: ids.ana, permissoes: p }] : [],
      origem: "tarefa",
      origemId: null,
      auditoria: { origem: { canal: "sistema", ip: null, aparelho: null }, rastreio: null, detalhes: {} },
      log,
    };
    return (await executarFerramentaDaMemoria(ctx, "buscar_memoria", entrada)) as {
      memorias: { id: string; texto: string }[];
      ligados?: { tipo: string; titulo: string }[];
    };
  }

  const titulos = (empresa: string, agenteId: string, pergunta: string) =>
    comEmpresa(api.poolApp, empresa, (c) => consultarBase(c, agenteId, pergunta)).then((t) =>
      t.map((x) => x.texto),
    );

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
    ids.ana = await pessoa(ids.um, "Ana Admin", "ana@vetores.invalid");
    ids.otto = await pessoa(ids.dois, "Otto Outra", "otto@vetores.invalid");
    ids.agente = await agente(ids.um, ids.ana);
    ids.agenteDois = await agente(ids.dois, ids.otto);
    ids.documento = await documento(
      ids.um,
      ids.agente,
      "Políticas",
      "# Prazos\n\nO prazo de entrega dos sites é de 30 dias úteis.\n\n# Pagamento\n\nAceitamos Pix e boleto.",
    );
    ids.outroDocumento = await documento(
      ids.dois,
      ids.agenteDois,
      "Políticas da outra",
      "# Prazos\n\nNa outra agência o prazo de entrega é de 90 dias.",
    );
  });

  afterEach(() => definirVetorizador(null));

  afterAll(async () => {
    definirVetorizador(null);
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  it("a rotina grava os vetores e a pergunta sem palavra em comum acha pelo significado", async () => {
    // Sem o serviço: só palavras, e "quanto tempo demora" não tem nenhuma em comum com o trecho.
    expect(await titulos(ids.um, ids.agente, "quanto tempo demora?")).toEqual([]);
    const falso = vetorizadorFalso();
    expect(await vetorizarPendentes(api.poolApp, log, falso)).toBeGreaterThan(0);
    const sem = await dono.query("select 1 from trechos_de_conhecimento where vetor is null");
    expect(sem.rowCount).toBe(0);
    definirVetorizador(falso);
    const achados = await titulos(ids.um, ids.agente, "quanto tempo demora?");
    expect(achados[0]).toContain("prazo de entrega dos sites");
    // A outra empresa nunca aparece, nem com o mesmo sentido.
    expect(achados.join(" ")).not.toContain("90 dias");
    expect((await titulos(ids.dois, ids.agenteDois, "quanto tempo demora?")).join(" ")).not.toContain(
      "30 dias",
    );
  });

  it("com o serviço falhando, a busca segue só pelas palavras, sem erro", async () => {
    definirVetorizador(vetorizadorFalso({ falhar: true }));
    expect(await titulos(ids.um, ids.agente, "quanto tempo demora?")).toEqual([]);
    expect((await titulos(ids.um, ids.agente, "prazo de entrega"))[0]).toContain("30 dias");
    expect(await vetorizarPendentes(api.poolApp, log, vetorizadorFalso({ falhar: true }))).toBe(0);
  });

  it("mudar o documento só deixa sem vetor o trecho que mudou", async () => {
    await vetorizarPendentes(api.poolApp, log, vetorizadorFalso());
    await comEmpresa(api.poolApp, ids.um, (c) =>
      gravarTrechos(c, ids.documento, [
        {
          pagina: null,
          texto:
            "# Prazos\n\nO prazo de entrega dos sites é de 30 dias úteis.\n\n# Pagamento\n\nAceitamos Pix, boleto e cartão.",
        },
      ]),
    );
    const r = await dono.query<{ secao: string; com: boolean }>(
      "select secao, vetor is not null as com from trechos_de_conhecimento where documento_id = $1 order by ordem",
      [ids.documento],
    );
    expect(r.rows).toEqual([
      { secao: "Prazos", com: true },
      { secao: "Pagamento", com: false },
    ]);
  });

  it("a central de ajuda acha pelo significado", async () => {
    const artigo = (
      await dono.query<{ id: string }>(
        `insert into artigos_de_ajuda (empresa_id, tipo, titulo, texto, situacao, publicado_em)
         values ($1, 'artigo', 'Formas de pagamento', 'Aceitamos Pix e boleto bancário.', 'publicado', now())
         returning id`,
        [ids.um],
      )
    ).rows[0]?.id as string;
    await dono.query(
      "insert into trechos_de_artigo (empresa_id, artigo_id, ordem, secao, texto) values ($1, $2, 1, 'Formas de pagamento', 'Aceitamos Pix e boleto bancário.')",
      [ids.um, artigo],
    );
    await vetorizarPendentes(api.poolApp, log, vetorizadorFalso());
    definirVetorizador(vetorizadorFalso());
    const achados = await comEmpresa(api.poolApp, ids.um, (c) =>
      buscarNaCentral(c, "dá para parcelar no crédito?"),
    );
    expect(achados.map((a) => a.id)).toContain(artigo);
  });

  it('memória: pelo significado, "em junho" só traz junho, e a organização traz o que está ligado', async () => {
    const org = (
      await dono.query<{ id: string }>(
        "insert into contatos (empresa_id, nome, tipo, responsavel_id, criado_por) values ($1, 'Clínica Sorriso', 'organizacao', $2, $2) returning id",
        [ids.um, ids.ana],
      )
    ).rows[0]?.id as string;
    const pessoaDaOrg = (
      await dono.query<{ id: string }>(
        "insert into contatos (empresa_id, nome, tipo, responsavel_id, criado_por) values ($1, 'Dra. Lia', 'pessoa', $2, $2) returning id",
        [ids.um, ids.ana],
      )
    ).rows[0]?.id as string;
    await dono.query(
      "insert into contatos_em_organizacoes (empresa_id, pessoa_id, organizacao_id) values ($1, $2, $3)",
      [ids.um, pessoaDaOrg, org],
    );
    const etapa = (
      await dono.query<{ funil: string; etapa: string }>(
        `with f as (insert into funis (empresa_id, nome, padrao) values ($1, 'Vendas', true) returning id)
         insert into etapas_de_funil (empresa_id, funil_id, nome, tipo, ordem)
           select $1, f.id, 'Proposta', 'aberta', 1 from f returning funil_id as funil, id as etapa`,
        [ids.um],
      )
    ).rows[0] as { funil: string; etapa: string };
    await dono.query(
      `insert into negocios (empresa_id, titulo, contato_id, funil_id, etapa_id, origem, responsavel_pessoa_id, criado_por)
       values ($1, 'Site novo da clínica', $2, $3, $4, 'manual', $5, $5)`,
      [ids.um, org, etapa.funil, etapa.etapa, ids.ana],
    );
    await dono.query(
      `insert into chamados (empresa_id, numero, titulo, contato_id, organizacao_id, responsavel_pessoa_id, origem, criado_por)
       values ($1, 1, 'Formulário não envia', $2, $3, $4, 'equipe', $4)`,
      [ids.um, pessoaDaOrg, org, ids.ana],
    );
    const memoria = async (texto: string, quando: string) =>
      (
        await dono.query<{ id: string }>(
          `insert into memorias (empresa_id, texto, escopo, contato_id, autor_pessoa_id, origem, situacao, criada_em)
           values ($1, $2, 'contato', $3, $4, 'tela', 'ativa', $5) returning id`,
          [ids.um, texto, org, ids.ana, quando],
        )
      ).rows[0]?.id as string;
    const junho = await memoria("Pediu para adiar a entrega do site para agosto", "2026-06-12T15:00:00Z");
    const julho = await memoria("Reclamou que a entrega atrasou", "2026-07-08T15:00:00Z");
    await memoria("Paga sempre no dia 10, por boleto", "2026-05-02T15:00:00Z");
    await vetorizarPendentes(api.poolApp, log, vetorizadorFalso());
    definirVetorizador(vetorizadorFalso());

    // Pelo significado: "quando fica pronto" não tem palavra em comum com "entrega".
    const sentido = await buscarMemoria({ pergunta: "quando fica pronto o site?", contatoId: org });
    expect(
      sentido.memorias
        .map((m) => m.id)
        .slice(0, 2)
        .sort(),
    ).toEqual([junho, julho].sort());

    // "em junho": só a de junho, mesmo a pergunta falando de entrega.
    const emJunho = await buscarMemoria({
      pergunta: "o que aconteceu com a entrega em junho?",
      contatoId: org,
    });
    expect(emJunho.memorias.map((m) => m.id)).toEqual([junho]);

    // A organização traz o negócio aberto, o chamado aberto (aberto pela Dra. Lia) e a pessoa dela.
    expect(sentido.ligados?.map((l) => [l.tipo, l.titulo])).toEqual([
      ["negocio", "Site novo da clínica"],
      ["chamado", "#1 Formulário não envia"],
      ["contato", "Dra. Lia"],
    ]);

    // A outra empresa: a mesma pergunta não acha nada da Agência Um.
    const fora = await comEmpresa(api.poolApp, ids.dois, (c) =>
      c.query("select 1 from memorias where empresa_id = empresa_ativa()"),
    );
    expect(fora.rowCount).toBe(0);
  });
});
