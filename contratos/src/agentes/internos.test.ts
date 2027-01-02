/**
 * Agentes internos (M4-02): papel e hierarquia, execuções e as ferramentas, com a descrição congelada como no MCP.
 * Mudou nome, descrição, entrada ou papéis de uma ferramenta? O teste quebra, e a assinatura nova só entra no PR com
 * aprovação humana (o texto muda o que o agente faz).
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { conferir } from "../comum.ts";
import { FERRAMENTAS_MCP } from "../mcp/ferramentas.ts";
import { conferirAgente } from "./agente.ts";
import {
  conferirExecucao,
  conferirPedidoDeMensagem,
  FERRAMENTAS_DO_MCP_NO_ESPECIALISTA,
  FERRAMENTAS_INTERNAS,
  PedidoDeMensagem,
} from "./internos.ts";

const ID = "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const OUTRO = "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";
const AGORA = "2026-11-20T18:00:00Z";

const ASSINATURAS: Record<string, string> = {
  abrir_tela: "5942b9b4e757e28c",
  abrir_formulario: "9ae638ff02da9903",
  ver_tarefa: "8f8e1c5de2161eef",
  comentar: "4d44efce1e4873a0",
  procurar_pessoa: "1cdd4de2d11c5aef",
  mudar_prazo: "213d977fe85b5ba6",
  mudar_projeto: "935355d66f972c80",
  acrescentar_checklist: "45dce69d0d81fcc4",
  minhas_prioridades: "d4cd7643c347fe59",
  buscar: "db6325fc6e668a65",
  listar_tarefas: "e18504f90d2cfd8c",
  procurar_projeto: "b35c4efb2935a448",
  arquivos_recebidos: "e6e0d4fe597d0432",
  anexar_arquivo: "5d404083df0b96e1",
  pegar_skill: "dfed5bf9f13544f2",
  ver_custos: "ad0af9c1bceefbcb",
  ver_agenda: "5c90bfd6bfc76376",
  criar_evento: "6406cd215d036e6f",
  sugerir_horarios: "1ff910a0892a6835",
  ver_link_de_agendamento: "ee2fb33c14629e81",
  criar_link_de_reuniao: "e00362653fa55878",
  link_de_agendamento_do_vendedor: "e65109dfc848e264",
  listar_contatos: "3d39a1b87765eb47",
  ver_contato: "3183e95b071d2017",
  // M8-01 (ajuste de 13/12/2026, decisão 0101): o histórico do contato.
  ver_historico_do_contato: "3324edc96fafad5b",
  ver_ficha_do_contato: "6d7bfa9f4e76f5b0",
  ver_prova_do_agente: "c86a6c461105c962",
  criar_contato: "fa413593e756d9cc",
  atualizar_contato: "300ecbcc93ffd63c",
  ligar_contato: "3660cd46aa7a69a0",
  listar_conversas: "d74462624c47f2bd",
  ver_ficha_do_cliente: "86ab10a5ea80c4ac",
  completar_cliente: "0209be05422281d1",
  criar_tarefa_para_a_equipe: "414f4dc5d0bb9580", // 08/12/2026: prazo e responsável automático
  responder_ao_cliente: "b6f052fb149953b1",
  // M9-06: o motivo lead_qualificado.
  passar_para_uma_pessoa: "70a3cdf34c438215",
  ver_conversa: "e048f9e87ff61f76",
  // M8-11 (decisão 0060): as ações nas conversas.
  mandar_mensagem_ao_contato: "bf631a48cc293055",
  escrever_nota_na_conversa: "fc14a1cb1cf2ddeb",
  atribuir_conversa: "efc8825dbcbcb3cc",
  resolver_conversa: "d2fcc6d29549658f",
  listar_rotinas: "9cf3cc76dd223a54",
  ver_rotina: "c1abcf3d68ed102a",
  criar_rotina: "06fa52f6ef87e141",
  ligar_rotina: "4287c6f255c5a688",
  parar_rotina: "b7398516ad425e3b",
  criar_tarefa: "4e1e0e8b51056cfd",
  delegar: "c22f595c1a17e80c",
  perguntar: "1acac7eb1c4f04a5",
  responder: "b2bf67d03c8117e2",
  planejar: "0f54a54f9d2b823f",
  atribuir: "51fe08e0dac4ee14",
  // M9-05: mídias comerciais (decisão 0073).
  listar_midias: "694dba9afc4d48b7",
  enviar_midia: "05cccc3fd5dd0d51",
  escrever_email: "d430687c5be50fc7",
  enviar_midia_ao_cliente: "525aea06e62ebc0f",
  // M9-04: funis e negócios (decisão 0072).
  listar_negocios: "f12fddc2693ef5be",
  ver_negocio: "a1fcd487b3f3b046",
  criar_negocio: "feac9a2a5a786e14",
  atualizar_negocio: "0349fb267eb19d87",
  mover_negocio: "706528ce37315c7b",
  fechar_negocio: "5f6e0da2a2e851f7",
  // M9-03: o catálogo (decisão 0071).
  procurar_no_catalogo: "59521817c8213a94",
  ver_item_do_catalogo: "68356ac221dc32ed",
  criar_item_do_catalogo: "fb1996ee2e837f24",
  atualizar_item_do_catalogo: "b58bbdf4b5f8906b",
  // M10-01: a base do financeiro (decisão 0084).
  listar_etiquetas: "9b19f5923e917a9e",
  listar_categorias_financeiras: "52fbcd3ce8b7e0d8",
  listar_contas_financeiras: "9838863cfb74ba01",
  listar_lancamentos: "3fc128e1a719b109",
  ver_lancamento: "8065edcdaab7abcb",
  lancar_despesa: "7c47d0b339daef32",
  lancar_receita: "e628db9ef2fc6003",
  lembrar: "a9be54626b6f0bc7",
  buscar_memoria: "c4c320d4ad2280ed",
  esquecer: "5958b2384c40ea39",
  ver_cobranca: "0c2c0ca3b29f21cb",
  criar_cobranca: "1e27eed4960b7728",
  ver_contrato: "20bccc9bb20866ae",
  // M11-01: os chamados do atendimento (decisão 0102).
  listar_chamados: "4413edc4ea1ed254",
  ver_chamado: "df93856eeb5a4bc3",
  abrir_chamado: "c3ccf77d6885aa9e",
  escrever_nota_no_chamado: "67f413978ece791d",
  // M11-05 (decisão 0106): responder ao cliente e a trava do "resolvido" na descrição.
  responder_chamado: "3dc5c033d9bdf791",
  mudar_situacao_do_chamado: "8e669802631e1ad9",
  ver_filas_do_atendimento: "b1d6df844d8f221d",
  ver_satisfacao: "f4895b233371365d",
  procurar_na_central: "710f2e45543622c1",
  sugerir_artigo: "a0469487a1fe0f05",
  listar_contratos: "449c67d4bde0b5cb",
  listar_reembolsos: "fed6d5d0f048a1d9",
  decidir_reembolso: "f393d1a7e546054f",
  dar_baixa: "cc9d6b416ec3f211",
  pedir_reembolso: "94550f8130914be5",
  // M10-03: o fluxo de caixa (decisão 0086).
  ver_fluxo_de_caixa: "8726cb75c339de5f",
  // M9-06: o agente SDR (decisão 0074).
  abrir_negocio_do_cliente: "eddd7865c3e88e98",
  atualizar_negocio_do_cliente: "d57fe0a7ec5506db",
  avaliar_lead: "8a4f4465451c8e5b", // M9-12: marca os critérios do funil
  horarios_livres: "8d40d2b323793311",
  marcar_reuniao: "93d9be24854636a3",
  mover_negocio_do_cliente: "e356ae14ec3fef2c",
  ver_negocio_do_cliente: "15978a577a75062b",
  // M9-07: os agentes especialistas (decisão 0075).
  devolver_ao_agente_geral: "277d60355fc15643",
  itens_do_negocio_do_cliente: "e263062f4176decc",
  oferecer_desconto: "06793ae0815d4b78",
  enviar_proposta_ao_cliente: "342e64cfc709af2a",
  marcar_perdido_do_cliente: "eec759a497b671e6",
  passar_para_especialista: "bec1eb0e575c3e24",
  // M9-08: as propostas (decisão 0076).
  criar_proposta: "685e020494729d3c",
  enviar_proposta: "3c6bd8bd7e6b20ef",
  ver_proposta: "97d662b5b0e50a7b",
  // M9-14: a base de conhecimento (decisão 0081).
  consultar_base_de_conhecimento: "93b56f80636bdce3",
  escrever_na_base: "c878bf70123d738d",
  listar_documentos_da_base: "5ae3e5f0e740961c",
  ver_documento_da_base: "4d6f15396dcfc7f8",
  // M9-09: as cadências (decisão 0077).
  colocar_cliente_na_cadencia: "38e8877183ad230a",
  colocar_na_cadencia: "5bc71a4c5a72ce19",
  listar_cadencias: "20e6142876c17452",
};

function assinatura(f: (typeof FERRAMENTAS_INTERNAS)[number]): string {
  const texto = JSON.stringify({
    nome: f.nome,
    descricao: f.descricao,
    entrada: f.entrada,
    papeis: f.papeis,
  });
  return createHash("sha256").update(texto).digest("hex").slice(0, 16);
}

const externo = {
  id: ID,
  empresaId: ID,
  nome: "Claude no Mac",
  descricao: null,
  tipo: "externo",
  ondeRoda: null,
  responsavelId: ID,
  papel: null,
  especialidade: null,
  respondeAId: null,
  situacao: "ativo",
  minutosSemSinal: 15,
  canais: "os_dois",
  listaDeFerramentas: "essenciais",
  ultimoSinalEm: null,
  criadoEm: AGORA,
  atualizadoEm: AGORA,
  desligadoEm: null,
};

describe("agentes internos", () => {
  it("o externo não tem papel; o coordenador não responde a ninguém; o especialista tem área e coordenador", () => {
    expect(conferirAgente(externo).ok).toBe(true);
    expect(conferirAgente({ ...externo, papel: "coordenador" }).ok).toBe(false);
    const coordenador = { ...externo, tipo: "interno", nome: "Coordenador", papel: "coordenador" };
    expect(conferirAgente(coordenador).ok).toBe(true);
    expect(conferirAgente({ ...coordenador, respondeAId: OUTRO }).ok).toBe(false);
    expect(conferirAgente({ ...coordenador, papel: null }).ok).toBe(false);
    const especialista = {
      ...coordenador,
      id: OUTRO,
      nome: "Gerente de projetos",
      papel: "especialista",
      especialidade: "gerente_de_projetos",
      respondeAId: ID,
    };
    expect(conferirAgente(especialista).ok).toBe(true);
    expect(conferirAgente({ ...especialista, respondeAId: null }).ok).toBe(false);
    expect(conferirAgente({ ...especialista, respondeAId: OUTRO }).ok).toBe(false);
  });

  it("a execução diz de onde veio e tem as horas coerentes com a situação", () => {
    const execucao = {
      id: ID,
      empresaId: ID,
      agenteId: ID,
      pedidoPor: ID,
      origem: "conversa",
      conversaId: ID,
      tarefaId: null,
      execucaoMaeId: null,
      situacao: "rodando",
      leuTextoDeOutros: false,
      modeloUsado: { contaId: ID, modelo: "claude-sonnet-5-5" },
      passouAoReservaPorque: null,
      resumo: null,
      criadaEm: AGORA,
      iniciadaEm: AGORA,
      terminadaEm: null,
    };
    expect(conferirExecucao(execucao).ok).toBe(true);
    expect(conferirExecucao({ ...execucao, conversaId: null }).ok).toBe(false);
    expect(conferirExecucao({ ...execucao, origem: "delegacao", tarefaId: ID }).ok).toBe(false);
    expect(
      conferirExecucao({ ...execucao, origem: "delegacao", tarefaId: ID, execucaoMaeId: OUTRO }).ok,
    ).toBe(true);
    expect(conferirExecucao({ ...execucao, situacao: "concluida" }).ok).toBe(false);
    expect(conferirExecucao({ ...execucao, situacao: "concluida", terminadaEm: AGORA }).ok).toBe(true);
    expect(conferirExecucao({ ...execucao, situacao: "na_fila", iniciadaEm: null }).ok).toBe(true);
  });

  it("o pedido de mensagem tem texto e, se quiser, a conversa", () => {
    expect(conferir(PedidoDeMensagem, { texto: "planeja a migração do blog, prazo sexta" }).ok).toBe(true);
    expect(conferir(PedidoDeMensagem, { texto: "   " }).ok).toBe(false);
    expect(conferir(PedidoDeMensagem, { texto: "x".repeat(4001) }).ok).toBe(false);
  });

  it("com um arquivo (M10-11), o texto é opcional; sem os dois, não vale", () => {
    const arquivo = { nome: "recibo.pdf", tipo: "application/pdf", base64: "JVBERi0xLjQ=" };
    expect(conferirPedidoDeMensagem({ arquivo }).ok).toBe(true);
    expect(conferirPedidoDeMensagem({ texto: "reembolso do táxi", arquivo }).ok).toBe(true);
    expect(conferirPedidoDeMensagem({}).ok).toBe(false);
    expect(conferirPedidoDeMensagem({ arquivo: { ...arquivo, base64: "não é base64" } }).ok).toBe(false);
    expect(conferirPedidoDeMensagem({ arquivo: { ...arquivo, tipo: "pdf" } }).ok).toBe(false);
    expect(conferirPedidoDeMensagem({ arquivo: { ...arquivo, nome: " " } }).ok).toBe(false);
  });

  it("descrições congeladas: a assinatura de cada ferramenta interna não mudou", () => {
    expect(Object.fromEntries(FERRAMENTAS_INTERNAS.map((f) => [f.nome, assinatura(f)]))).toEqual(ASSINATURAS);
  });

  it("as ferramentas do MCP que o especialista usa existem no MCP, e nenhum nome se repete", () => {
    const doMcp = new Set(FERRAMENTAS_MCP.map((f) => f.nome));
    for (const nome of FERRAMENTAS_DO_MCP_NO_ESPECIALISTA) expect(doMcp.has(nome), nome).toBe(true);
    const nomes = [...FERRAMENTAS_INTERNAS.map((f) => f.nome), ...FERRAMENTAS_DO_MCP_NO_ESPECIALISTA];
    expect(new Set(nomes).size).toBe(nomes.length);
  });
});
