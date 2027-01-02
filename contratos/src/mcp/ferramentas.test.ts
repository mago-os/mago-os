/**
 * Descrição das ferramentas congelada (regra 14 da segurança dos agentes): este teste guarda a impressão digital de
 * cada ferramenta. Mudou nome, descrição, entrada ou saída? O teste quebra, e a assinatura nova só entra no PR de
 * propósito, com revisão humana.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  FERRAMENTAS_ESSENCIAIS,
  FERRAMENTAS_MCP,
  FERRAMENTAS_QUE_NAO_SE_EXECUTAM,
  PERMISSAO_DAS_FERRAMENTAS,
} from "./ferramentas.ts";

const ASSINATURAS: Record<string, string> = {
  minhas_tarefas: "6efe7b459b843e3d",
  ver_tarefa: "0931f93de2504faf",
  pegar_tarefa: "71a249660a993115",
  soltar_tarefa: "480ec264ab6227fd",
  comentar: "1df5a94d7000fc2f",
  mudar_status: "c7f9a5638a61c58f",
  entregar_resultado: "f29c89924dccdbe2",
  criar_subtarefa: "c421a7c07d989e15",
  marcar_checklist: "34c74f6ba4126e63",
  baixar_anexo: "341caa9771ef5b13",
  estou_vivo: "e1ad16ca48cd4c7a",
  pegar_instrucoes: "6f98fa7b7f891010",
  listar_skills: "0cb3f917f5a79670",
  pegar_skill: "c87ea4362a392c5f",
  listar_contatos: "63604fe7778e5c65",
  ver_contato: "e2b25e81e4de553d",
  // M8-01 (ajuste de 13/12/2026, decisão 0101): o histórico do contato.
  ver_historico_do_contato: "2466f1943f0cb462",
  ver_ficha_do_contato: "772c94214c2c31b0",
  criar_contato: "60854ef5d0cbb22c",
  atualizar_contato: "33844f26342301c6",
  ligar_contato: "be8ebcd543a4477e",
  // M9-06: o motivo de passagem lead_qualificado (conversas) e a nota do lead (negócios) mudaram as saídas.
  // M9-07: a conversa ganhou agenteAtual (quem atende: o agente geral ou um especialista).
  listar_conversas: "6d5cfc4d9c38153b",
  // M8-11: a mensagem ganhou "pelaApi" (decisão 0060).
  ver_conversa: "b964d89d45333546",
  mandar_mensagem_ao_contato: "f0a56f23652e693c",
  escrever_nota_na_conversa: "86e28a058c9d4a02",
  atribuir_conversa: "468bb4898e9f29d7",
  resolver_conversa: "f36f8275b01f64d5",
  // M9-05: mídias comerciais (decisão 0073).
  listar_midias: "f59a8d653884d80d",
  enviar_midia: "f6689b44e11c9975",
  escrever_email: "0d5a579e732c7c5e",
  // M9-04: funis e negócios (decisão 0072).
  listar_negocios: "160c94eb75fdb721",
  ver_negocio: "45aa1690e080f8c1",
  criar_negocio: "f0ffbc93d64abacc",
  atualizar_negocio: "67d96d354da9f13e",
  mover_negocio: "53911950fd1ae088",
  fechar_negocio: "af5cc481a6ac5c6a",
  // M9-03: o catálogo (decisão 0071).
  procurar_no_catalogo: "175207ba158a7839",
  ver_item_do_catalogo: "34a867fd667892c7",
  criar_item_do_catalogo: "b3a6d9a555b70d81",
  atualizar_item_do_catalogo: "3b9a0d234877171d",
  // M10-01: a base do financeiro (decisão 0084).
  listar_categorias_financeiras: "5e8fccbb509d2f0d",
  listar_contas_financeiras: "c9c26dee1a1b09e0",
  listar_lancamentos: "c8afedefeb214f75",
  ver_lancamento: "d2003fd42eb90517",
  lancar_despesa: "2279e0228a6c6e3e",
  lancar_receita: "43847e32936c38cb",
  lembrar: "a5cff5f3c763d334",
  buscar_memoria: "3d96610c00a03ad9",
  esquecer: "4a299a6fd14b4b07",
  ver_cobranca: "10c09e0edfddd938",
  criar_cobranca: "f3eb622e16277e60",
  ver_contrato: "b0d188117d48ca47",
  // M11-01: os chamados do atendimento (decisão 0102).
  listar_chamados: "295819018f010c67",
  // M11-11: a ficha do chamado ganhou a pesquisa de satisfação.
  ver_chamado: "cf03f08ee5c5dc1e",
  abrir_chamado: "3c109a5a3d0f8140",
  escrever_nota_no_chamado: "0b62e5bffe902b10",
  // M11-05 (decisão 0106): responder ao cliente e a trava do "resolvido" na descrição.
  responder_chamado: "82031e0e29df42bf",
  mudar_situacao_do_chamado: "2861dfbe4ec82b3e",
  ver_filas_do_atendimento: "2fcef6124044c38f",
  // M11-11: a pesquisa de satisfação (decisão 0114).
  ver_satisfacao: "6d8d79602db14e35",
  procurar_na_central: "7411d48f9151dd8c",
  sugerir_artigo: "14e1c44eddc89664",
  listar_contratos: "3341c8c89d559d0c",
  // M10-03: o fluxo de caixa (decisão 0086).
  ver_fluxo_de_caixa: "7ebf96c0590be963",
  // M12-11 (decisão 0129): descobrir e executar ações, e ver os próprios pedidos de aprovação.
  descobrir_acoes: "e733540c7738db6f",
  executar_acao: "bb486f729bb2ea62",
  minhas_aprovacoes: "12b221b8d98b608a",
  informar_custo: "e66ec382601867a0",
  guardar_sessao: "fbb591ef59e5fc98",
};

function assinatura(f: (typeof FERRAMENTAS_MCP)[number]): string {
  const texto = JSON.stringify({ nome: f.nome, descricao: f.descricao, entrada: f.entrada, saida: f.saida });
  return createHash("sha256").update(texto).digest("hex").slice(0, 16);
}

describe("ferramentas do MCP", () => {
  it("são as sessenta da spec (oito do M2, duas da M3-02, uma da M3-08, três da M4-05, cinco da M7-01, três da M8-01, quatro da M8-11, quatro da M9-03, seis da M9-04, duas da M9-05, duas da M10-01, quatro da M10-02, uma da M10-03, duas da M10-05, duas da M10-07 cinco da M11-01, uma da M11-02, uma da M11-05, uma da M11-11 três da M12-01, uma da M12-04, três da M12-11 e duas da M12-12), com nomes únicos e descrição", () => {
    expect(FERRAMENTAS_MCP.map((f) => f.nome)).toEqual([
      "minhas_tarefas",
      "ver_tarefa",
      "pegar_tarefa",
      "soltar_tarefa",
      "comentar",
      "mudar_status",
      "entregar_resultado",
      "criar_subtarefa",
      "marcar_checklist",
      "baixar_anexo",
      "estou_vivo",
      "pegar_instrucoes",
      "listar_skills",
      "pegar_skill",
      "listar_midias",
      "enviar_midia",
      "listar_negocios",
      "ver_negocio",
      "criar_negocio",
      "atualizar_negocio",
      "mover_negocio",
      "fechar_negocio",
      "procurar_no_catalogo",
      "ver_item_do_catalogo",
      "criar_item_do_catalogo",
      "atualizar_item_do_catalogo",
      "listar_categorias_financeiras",
      "listar_contas_financeiras",
      "ver_fluxo_de_caixa",
      "listar_lancamentos",
      "ver_lancamento",
      "lancar_despesa",
      "lancar_receita",
      "ver_cobranca",
      "criar_cobranca",
      "listar_contratos",
      "ver_contrato",
      "listar_chamados",
      "ver_chamado",
      "abrir_chamado",
      "escrever_nota_no_chamado",
      "responder_chamado",
      "mudar_situacao_do_chamado",
      "ver_filas_do_atendimento",
      "ver_satisfacao",
      "procurar_na_central",
      "sugerir_artigo",
      "listar_contatos",
      "ver_contato",
      "ver_ficha_do_contato",
      "ver_historico_do_contato",
      "criar_contato",
      "atualizar_contato",
      "ligar_contato",
      "listar_conversas",
      "ver_conversa",
      "mandar_mensagem_ao_contato",
      "escrever_email",
      "escrever_nota_na_conversa",
      "atribuir_conversa",
      "resolver_conversa",
      "lembrar",
      "buscar_memoria",
      "esquecer",
      "descobrir_acoes",
      "executar_acao",
      "minhas_aprovacoes",
      "informar_custo",
      "guardar_sessao",
    ]);
    for (const f of FERRAMENTAS_MCP) expect(f.descricao.length).toBeGreaterThan(20);
  });

  it("descrições congeladas: a assinatura de cada ferramenta não mudou", () => {
    const atuais = Object.fromEntries(FERRAMENTAS_MCP.map((f) => [f.nome, assinatura(f)]));
    expect(atuais).toEqual(ASSINATURAS);
  });
});

describe("descobrir e executar ações (M12-11, decisão 0129)", () => {
  it("toda ferramenta declara a permissão que pede, num módulo e numa ação que existem", () => {
    const nomes = FERRAMENTAS_MCP.map((f) => f.nome).sort();
    expect(Object.keys(PERMISSAO_DAS_FERRAMENTAS).sort()).toEqual(nomes);
    const modulos = ["vendas", "catalogo", "financeiro", "atendimento", "contatos", "conversas"];
    for (const [nome, p] of Object.entries(PERMISSAO_DAS_FERRAMENTAS)) {
      if (p === null) continue;
      expect(modulos, nome).toContain(p.modulo);
      expect(["ver", "criar", "editar"], nome).toContain(p.acao);
    }
  });

  it("a lista essencial tem as tarefas, as instruções, a memória, as aprovações, descobrir, executar, o custo e a sessão", () => {
    expect(FERRAMENTAS_ESSENCIAIS).toHaveLength(22);
    const nomes = new Set(FERRAMENTAS_MCP.map((f) => f.nome));
    for (const n of FERRAMENTAS_ESSENCIAIS) expect(nomes.has(n), n).toBe(true);
    // As essenciais não pedem permissão de módulo: alcançam só o que é do próprio agente.
    for (const n of FERRAMENTAS_ESSENCIAIS) expect(PERMISSAO_DAS_FERRAMENTAS[n], n).toBeNull();
    for (const n of FERRAMENTAS_QUE_NAO_SE_EXECUTAM) expect(FERRAMENTAS_ESSENCIAIS).toContain(n);
  });
});
