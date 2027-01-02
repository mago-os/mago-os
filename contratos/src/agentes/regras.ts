/**
 * Regras por ação e aprovações (M4-03, decisão 0025). Cada ferramenta que um agente usa (interno ou externo, pelo MCP)
 * é uma ação com um modo: executa sozinho, executa só nas tarefas dele, pede aprovação ou bloqueado. O padrão vem
 * deste catálogo; o administrador ajusta por agente e por ação (o responsável do agente só deixa mais restrito).
 *
 * Quando a ação pede aprovação, o agente não executa: o núcleo guarda o pedido com os parâmetros exatos, ele aparece na
 * central de prioridades e no sino, e a ação só acontece quando alguém aprova (podendo editar antes). Vence em 24
 * horas. Antes de executar, o núcleo confere que os parâmetros são os mesmos que a pessoa viu.
 */
import { type Static, Type } from "typebox";
import { conferir, DataHora, Id, OuNulo, type Problema, type Regra, Texto } from "../comum.ts";

/**
 * Do mais solto ao mais restrito. executa_nas_dele: executa nas tarefas que o agente pegou ou de que é responsável
 * (e nas subtarefas delas); nas outras, pede aprovação.
 */
export const MODOS_DE_ACAO = ["executa", "executa_nas_dele", "pede_aprovacao", "bloqueado"] as const;
export const ModoDeAcao = Type.Enum(MODOS_DE_ACAO, {
  description: "executa, executa_nas_dele (nas outras tarefas pede aprovação), pede_aprovacao ou bloqueado.",
});
export type ModoDeAcao = Static<typeof ModoDeAcao>;

/** Se o modo b é igual ou mais restrito que a (o responsável do agente só pode ir nessa direção). */
export function maisRestrito(a: ModoDeAcao, b: ModoDeAcao): boolean {
  return MODOS_DE_ACAO.indexOf(b) >= MODOS_DE_ACAO.indexOf(a);
}

/**
 * Áreas das ações, na ordem em que aparecem no quadro de regras do agente (pedido do Sandro em 12/12/2026, cartão
 * #366: com mais de 100 ações, o quadro agrupa por área e tem busca e filtros).
 */
export const AREAS_DAS_ACOES = [
  "tarefas",
  "conversas",
  "contatos",
  "vendas",
  "financeiro",
  "agenda",
  "rotinas",
  "conhecimento",
  "memoria",
  "geral",
] as const;
export const AreaDaAcao = Type.Enum(AREAS_DAS_ACOES, { description: "A área da ação no quadro de regras." });
export type AreaDaAcao = Static<typeof AreaDaAcao>;
export const NOMES_DAS_AREAS_DAS_ACOES: Record<AreaDaAcao, string> = {
  tarefas: "Tarefas e projetos",
  conversas: "Conversas e atendimento",
  contatos: "Contatos",
  vendas: "Vendas",
  financeiro: "Financeiro",
  agenda: "Agenda",
  rotinas: "Rotinas",
  conhecimento: "Base de conhecimento",
  memoria: "Memória",
  geral: "Geral (busca, arquivos, instruções e perguntas)",
};

export interface AcaoDoCatalogo {
  /** O nome da ferramenta (interna ou do MCP). */
  acao: string;
  /** A área, para agrupar no quadro de regras. */
  area: AreaDaAcao;
  /** Como aparece na tela. */
  nome: string;
  /** Muda dados da empresa (as que só leem ou conversam não pedem aprovação). */
  mudaDados: boolean;
  /** Padrão para os agentes internos (decisão 6 da spec do M4). */
  padraoInterno: ModoDeAcao;
  /** Padrão para os agentes externos: as ferramentas do MCP de hoje continuam executando (decisão 7). */
  padraoExterno: ModoDeAcao | null;
  /**
   * Só toca a própria conversa com o cliente e o próprio contato (atendimento, M8-05, decisão 0055): o texto do
   * cliente é sempre texto de outros, e mesmo assim a ação executa (senão o atendimento não funcionaria).
   */
  soNaPropriaConversa?: true;
  /**
   * Sempre pede aprovação, mesmo que a regra do agente diga "executa" (só dá para deixar bloqueada). M13-06: o e-mail
   * a um destinatário novo, escrito por um agente (decisão 0157, pergunta G).
   */
  sempreComAprovacao?: true;
}

/**
 * Todas as ações que um agente pode fazer hoje. Uma ação nova (ferramenta nova) entra aqui no mesmo PR, com o
 * padrão escolhido; o teste confere que nenhuma ferramenta fica sem regra.
 */
export const CATALOGO_DE_ACOES: readonly AcaoDoCatalogo[] = [
  // Ler e conversar: executa sempre (pode ser bloqueado, nunca pede aprovação).
  {
    acao: "minhas_tarefas",
    area: "tarefas",
    nome: "Ver as próprias tarefas",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "ver_tarefa",
    area: "tarefas",
    nome: "Ver uma tarefa",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "procurar_projeto",
    area: "tarefas",
    nome: "Procurar projeto",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "procurar_pessoa",
    area: "geral",
    nome: "Procurar pessoa",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "listar_tarefas",
    area: "tarefas",
    nome: "Listar tarefas",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "minhas_prioridades",
    area: "tarefas",
    nome: "Ver as prioridades de quem pediu",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  // Navegação (M12-17, decisão 0135): leva quem pediu a uma tela ou a um formulário preenchido. Não muda dado nenhum:
  // o formulário só salva no toque da pessoa.
  {
    acao: "abrir_tela",
    area: "geral",
    nome: "Abrir uma tela para quem pediu",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "abrir_formulario",
    area: "geral",
    nome: "Abrir um formulário preenchido para quem pediu",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "buscar",
    area: "geral",
    nome: "Buscar",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  // Arquivos recebidos (M5-03, M10-09: de qualquer canal): ver os que esperam e anexar numa tarefa que quem pediu pode editar.
  {
    acao: "arquivos_recebidos",
    area: "geral",
    nome: "Ver os arquivos recebidos",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "anexar_arquivo",
    area: "geral",
    nome: "Anexar arquivo recebido",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  // Agente SDR (M9-06, decisão 0074): só o cliente da conversa e o negócio aberto dele; executam.
  {
    acao: "ver_negocio_do_cliente",
    area: "vendas",
    nome: "Ver o negócio do cliente da conversa",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "abrir_negocio_do_cliente",
    area: "vendas",
    nome: "Abrir um negócio para o cliente da conversa",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "avaliar_lead",
    area: "vendas",
    nome: "Dar a nota do lead",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "mover_negocio_do_cliente",
    area: "vendas",
    nome: "Mover o negócio do cliente entre etapas abertas",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "atualizar_negocio_do_cliente",
    area: "vendas",
    nome: "Atualizar o valor e a previsão do negócio do cliente",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "horarios_livres",
    area: "vendas",
    nome: "Ver os horários livres do vendedor",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "marcar_reuniao",
    area: "vendas",
    nome: "Marcar a reunião do cliente com o vendedor",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "link_de_agendamento_do_vendedor",
    area: "vendas",
    nome: "Mandar o link de agendamento do vendedor",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  // Agentes especialistas (M9-07, decisão 0075): passar e devolver a conversa entre os agentes do canal, pôr os itens
  // do catálogo no negócio do cliente e oferecer desconto. O desconto executa dentro dos limites do especialista; acima
  // deles (ou sem limites), o núcleo transforma em pedido de aprovação.
  {
    acao: "passar_para_especialista",
    area: "vendas",
    nome: "Passar a conversa com o cliente a um agente especialista",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "devolver_ao_agente_geral",
    area: "vendas",
    nome: "Devolver a conversa com o cliente ao agente geral",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "itens_do_negocio_do_cliente",
    area: "vendas",
    nome: "Pôr os itens do catálogo no negócio do cliente",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "oferecer_desconto",
    area: "vendas",
    nome: "Oferecer desconto no negócio do cliente (acima dos limites, pede aprovação)",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  // Venda sem humano (M9-11, decisão 0083): só com a opção ligada no canal; enviar a proposta e marcar perdido
  // executam na própria conversa, até o valor máximo do canal (a ferramenta confere).
  {
    acao: "enviar_proposta_ao_cliente",
    area: "vendas",
    nome: "Mandar a proposta ao cliente da conversa (venda sem humano)",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "marcar_perdido_do_cliente",
    area: "vendas",
    nome: "Marcar o negócio do cliente da conversa como perdido (venda sem humano)",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  // Mídias comerciais (M9-05, decisão 0073): listar executa; mandar numa conversa sai da empresa e pede aprovação por
  // padrão (como mandar mensagem ao contato); o agente de atendimento manda na própria conversa, conforme o modo do
  // canal (sugere ou responde sozinho).
  {
    acao: "listar_midias",
    area: "vendas",
    nome: "Listar as mídias comerciais",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "enviar_midia",
    area: "vendas",
    nome: "Mandar uma mídia comercial numa conversa",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: "pede_aprovacao",
  },
  {
    acao: "enviar_midia_ao_cliente",
    area: "vendas",
    nome: "Mandar uma mídia comercial ao cliente da conversa",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  // Funis e negócios (M9-04, decisão 0072): ler, cadastrar, mudar e mover entre etapas abertas executam com a
  // permissão de quem pediu; marcar ganho ou perdido pede aprovação por padrão.
  {
    acao: "listar_negocios",
    area: "vendas",
    nome: "Listar negócios",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "ver_negocio",
    area: "vendas",
    nome: "Ver um negócio",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "criar_negocio",
    area: "vendas",
    nome: "Cadastrar negócio",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "atualizar_negocio",
    area: "vendas",
    nome: "Mudar negócio",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "mover_negocio",
    area: "vendas",
    nome: "Mover negócio entre etapas abertas",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "fechar_negocio",
    area: "vendas",
    nome: "Marcar negócio como ganho ou perdido",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: "pede_aprovacao",
  },
  // Base de conhecimento (M9-14, decisão 0081): consultar, listar e ver executam (só o que as etiquetas do agente
  // alcançam); escrever pede aprovação por padrão, porque o texto da base vale como instrução para outros agentes.
  {
    acao: "consultar_base_de_conhecimento",
    area: "conhecimento",
    nome: "Consultar a base de conhecimento",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "listar_documentos_da_base",
    area: "conhecimento",
    nome: "Listar os documentos da base de conhecimento",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "ver_documento_da_base",
    area: "conhecimento",
    nome: "Abrir um documento da base de conhecimento",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "escrever_na_base",
    area: "conhecimento",
    nome: "Escrever um documento na base de conhecimento",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: null,
  },
  // Memórias (M12-01, decisão 0120): as três executam por padrão. A memória que precisa de uma pessoa (os 4 casos da
  // decisão C) fica pendente na própria memória, sem prazo, e não passa pelas aprovações das ações.
  {
    acao: "lembrar",
    area: "memoria",
    nome: "Gravar uma memória",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "buscar_memoria",
    area: "memoria",
    nome: "Buscar nas memórias",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "esquecer",
    area: "memoria",
    nome: "Apagar uma memória",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  // Cadências (M9-09, decisão 0077): listar executa; pôr um negócio numa cadência faz mensagens saírem sozinhas e pede
  // aprovação por padrão; o agente de atendimento põe o cliente da própria conversa.
  {
    acao: "listar_cadencias",
    area: "vendas",
    nome: "Listar as cadências de follow-up",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "colocar_na_cadencia",
    area: "vendas",
    nome: "Pôr um negócio numa cadência de follow-up",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: null,
  },
  {
    acao: "colocar_cliente_na_cadencia",
    area: "vendas",
    nome: "Pôr o cliente da conversa numa cadência de follow-up",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  // Propostas (M9-08, decisão 0076): criar o rascunho e ver executam; enviar sai da empresa e pede aprovação.
  {
    acao: "criar_proposta",
    area: "vendas",
    nome: "Criar o rascunho de uma proposta",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "ver_proposta",
    area: "vendas",
    nome: "Ver uma proposta",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "enviar_proposta",
    area: "vendas",
    nome: "Mandar a proposta ao contato",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: null,
  },
  // Catálogo (M9-03, decisão 0071): ler executa; cadastrar e mudar item pedem aprovação por padrão (preço é
  // sensível). Arquivar é mudar a situação; apagar não existe.
  {
    acao: "procurar_no_catalogo",
    area: "vendas",
    nome: "Procurar no catálogo",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "ver_item_do_catalogo",
    area: "vendas",
    nome: "Ver um item ou pacote do catálogo",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "criar_item_do_catalogo",
    area: "vendas",
    nome: "Cadastrar item no catálogo",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: "pede_aprovacao",
  },
  {
    acao: "atualizar_item_do_catalogo",
    area: "vendas",
    nome: "Mudar item do catálogo",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: "pede_aprovacao",
  },
  // Etiquetas da empresa (decisão 0137): listar executa (só leitura). Criar, juntar e apagar não viram ferramenta.
  {
    acao: "listar_etiquetas",
    area: "tarefas",
    nome: "Listar as etiquetas da empresa",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  // Financeiro (M10-01, decisão 0084): listar executa (só leitura). Configurar o financeiro não vira ferramenta.
  {
    acao: "listar_categorias_financeiras",
    area: "financeiro",
    nome: "Listar o plano de contas e os centros de custo",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "listar_contas_financeiras",
    area: "financeiro",
    nome: "Listar as contas financeiras",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  // Fluxo de caixa (M10-03, decisão 0086): ver executa (só leitura). Transferir não vira ferramenta.
  {
    acao: "ver_fluxo_de_caixa",
    area: "financeiro",
    nome: "Ver o fluxo de caixa e os saldos",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  // Contas a pagar e a receber (M10-02, decisão 0085): ler executa; lançar cria em aberto e executa com a permissão
  // de quem pediu. Dar baixa, estornar e cancelar não viram ferramenta.
  {
    acao: "listar_lancamentos",
    area: "financeiro",
    nome: "Listar as contas a pagar e a receber",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "ver_lancamento",
    area: "financeiro",
    nome: "Ver um lançamento",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "lancar_despesa",
    area: "financeiro",
    nome: "Lançar uma conta a pagar",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "lancar_receita",
    area: "financeiro",
    nome: "Lançar uma conta a receber",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  // Cobranças (M10-05): ver executa; gerar no gateway pede aprovação (decisão D da spec do M10).
  {
    acao: "ver_cobranca",
    area: "financeiro",
    nome: "Ver as cobranças de um lançamento",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "criar_cobranca",
    area: "financeiro",
    nome: "Gerar a cobrança de uma conta a receber no Asaas",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: "pede_aprovacao",
  },
  // Reembolsos e baixa pelo agente (M10-12, decisão 0095): listar executa; decidir e dar baixa nascem bloqueados (cada
  // empresa muda para pede aprovação ou executa), com as travas fixas e o teto de valor da empresa.
  {
    acao: "listar_reembolsos",
    area: "financeiro",
    nome: "Listar os pedidos de reembolso",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "decidir_reembolso",
    area: "financeiro",
    nome: "Aprovar ou recusar um pedido de reembolso",
    mudaDados: true,
    padraoInterno: "bloqueado",
    padraoExterno: null,
  },
  {
    acao: "dar_baixa",
    area: "financeiro",
    nome: "Dar baixa (registrar o pagamento) num lançamento",
    mudaDados: true,
    padraoInterno: "bloqueado",
    padraoExterno: null,
  },
  // Contratos recorrentes (M10-07): só leitura.
  {
    acao: "listar_contratos",
    area: "financeiro",
    nome: "Listar os contratos recorrentes",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "ver_contrato",
    area: "financeiro",
    nome: "Ver um contrato recorrente",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "pedir_reembolso",
    area: "financeiro",
    nome: "Pedir reembolso (Meu financeiro)",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  // Atendimento (M11-01, decisão 0102): ler, abrir, anotar e mudar a situação executam com a permissão de quem pediu
  // (no MCP, a do responsável). Nada disso fala com o cliente.
  {
    acao: "listar_chamados",
    area: "conversas",
    nome: "Listar os chamados",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "ver_chamado",
    area: "conversas",
    nome: "Ver um chamado",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "abrir_chamado",
    area: "conversas",
    nome: "Abrir um chamado",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "escrever_nota_no_chamado",
    area: "conversas",
    nome: "Escrever nota interna num chamado",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  // M11-05 (decisão 0106): responder ao cliente segue o modo do canal; o "sugere" e o agente de fora deixam a
  // resposta esperando uma pessoa, que é a aprovação.
  {
    acao: "responder_chamado",
    area: "conversas",
    nome: "Responder ao cliente num chamado",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "mudar_situacao_do_chamado",
    area: "conversas",
    nome: "Mudar a situação de um chamado",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "ver_filas_do_atendimento",
    area: "conversas",
    nome: "Ver as filas e categorias do atendimento",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  // Pesquisa de satisfação (M11-11): só leitura.
  {
    acao: "ver_satisfacao",
    area: "conversas",
    nome: "Ver a pesquisa de satisfação do atendimento",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  // Central de ajuda (M11-06): procurar lê só o publicado; sugerir cria rascunho, que uma pessoa publica.
  {
    acao: "procurar_na_central",
    area: "conversas",
    nome: "Procurar na central de ajuda",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "sugerir_artigo",
    area: "conversas",
    nome: "Sugerir um artigo para a central de ajuda",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  // Contatos (M7-01, decisão 0045): ler executa; criar, atualizar e ligar executam com a permissão de quem pediu.
  // Juntar e apagar são de alto risco (só no app). Também pelo MCP, com a permissão do responsável pelo agente.
  {
    acao: "listar_contatos",
    area: "contatos",
    nome: "Listar contatos",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "ver_contato",
    area: "contatos",
    nome: "Ver um contato",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "ver_prova_do_agente",
    area: "geral",
    nome: "Ver a prova de um agente",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "ver_ficha_do_contato",
    area: "contatos",
    nome: "Ver a ficha viva de um contato",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "ver_historico_do_contato",
    area: "contatos",
    nome: "Ver o histórico de um contato",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "criar_contato",
    area: "contatos",
    nome: "Cadastrar contato",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "atualizar_contato",
    area: "contatos",
    nome: "Atualizar contato",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "ligar_contato",
    area: "contatos",
    nome: "Ligar contato a tarefa",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  // Atendimento (M8-05, decisão 0055): o agente do canal só alcança aquela conversa e aquele contato; responder,
  // completar o contato não identificado e criar a tarefa executam mesmo com o texto do cliente (texto de outros).
  {
    acao: "ver_ficha_do_cliente",
    area: "conversas",
    nome: "Ver a ficha do cliente da conversa",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "completar_cliente",
    area: "conversas",
    nome: "Completar o nome e o e-mail do cliente da conversa",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "criar_tarefa_para_a_equipe",
    area: "conversas",
    nome: "Criar tarefa para a equipe a partir da conversa",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "responder_ao_cliente",
    area: "conversas",
    nome: "Responder ao cliente",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  {
    acao: "passar_para_uma_pessoa",
    area: "conversas",
    nome: "Passar a conversa com o cliente para uma pessoa",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
    soNaPropriaConversa: true,
  },
  // Conversas com contatos (M8-01, decisão 0051): ler executa. As de ação (M8-11, decisão 0060): mandar mensagem ao
  // contato sai da empresa e pede aprovação por padrão, para internos e externos; nota, atribuir e resolver executam
  // (e pedem aprovação depois de o agente ler o texto do cliente, pela regra do texto de outros).
  {
    acao: "listar_conversas",
    area: "conversas",
    nome: "Listar conversas com contatos",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "ver_conversa",
    area: "conversas",
    nome: "Ver uma conversa com contato",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "mandar_mensagem_ao_contato",
    area: "conversas",
    nome: "Mandar mensagem a um contato numa conversa",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: "pede_aprovacao",
  },
  // M13-06 (decisão 0157, pergunta G): e-mail a um destinatário novo escrito por um agente pede aprovação sempre.
  {
    acao: "escrever_email",
    area: "conversas",
    nome: "Escrever um e-mail novo (abre uma troca)",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: "pede_aprovacao",
    sempreComAprovacao: true,
  },
  {
    acao: "escrever_nota_na_conversa",
    area: "conversas",
    nome: "Escrever nota interna numa conversa",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "atribuir_conversa",
    area: "conversas",
    nome: "Passar uma conversa para uma pessoa",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "resolver_conversa",
    area: "conversas",
    nome: "Resolver uma conversa",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  // Agenda (M5-07): ver executa; marcar um evento pede aprovação (manda convite a outras pessoas).
  {
    acao: "ver_agenda",
    area: "agenda",
    nome: "Ver a agenda",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "criar_evento",
    area: "agenda",
    nome: "Marcar evento na agenda",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: null,
  },
  // M13-03: sugerir horários só lê (diz se as pessoas podem, nunca o que têm marcado).
  {
    acao: "sugerir_horarios",
    area: "agenda",
    nome: "Sugerir horários",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  // M13-05: o link de agendamento. Ver só lê; criar o de uma reunião executa (o link não marca nada sozinho, e quem
  // marca é o cliente, nos horários livres).
  {
    acao: "ver_link_de_agendamento",
    area: "agenda",
    nome: "Ver o link de agendamento",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "criar_link_de_reuniao",
    area: "agenda",
    nome: "Criar o link de uma reunião",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  // Rotinas (M5-05): ler executa; criar e ligar pedem aprovação (a rotina age sozinha depois); parar executa.
  {
    acao: "listar_rotinas",
    area: "rotinas",
    nome: "Ver as rotinas",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "ver_rotina",
    area: "rotinas",
    nome: "Ver uma rotina",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "criar_rotina",
    area: "rotinas",
    nome: "Criar rotina",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: null,
  },
  {
    acao: "ligar_rotina",
    area: "rotinas",
    nome: "Ligar rotina",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: null,
  },
  {
    acao: "parar_rotina",
    area: "rotinas",
    nome: "Desligar rotina",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "ver_custos",
    area: "geral",
    nome: "Ver os custos",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "pegar_instrucoes",
    area: "geral",
    nome: "Ler as instruções",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "listar_skills",
    area: "geral",
    nome: "Listar as skills",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "pegar_skill",
    area: "geral",
    nome: "Ler uma skill",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "baixar_anexo",
    area: "geral",
    nome: "Baixar anexo",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "estou_vivo",
    area: "geral",
    nome: "Avisar que está vivo",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  // M12-11 (decisão 0129): descobrir e executar ações, e ver os próprios pedidos de aprovação (só os externos). A
  // executar_acao em si só lê: a ação que ela roda segue a regra dela.
  {
    acao: "descobrir_acoes",
    area: "geral",
    nome: "Descobrir as ações que pode usar",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "executar_acao",
    area: "geral",
    nome: "Executar uma ação descoberta",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "minhas_aprovacoes",
    area: "geral",
    nome: "Ver os próprios pedidos de aprovação",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  // M12-12 (decisão 0130): só do agente externo e só sobre o próprio trabalho (o custo que ele gastou na conta dele e a
  // sessão dele), por isso não pedem aprovação.
  {
    acao: "informar_custo",
    area: "tarefas",
    nome: "Informar o custo de IA da própria tarefa",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "guardar_sessao",
    area: "tarefas",
    nome: "Guardar a própria sessão para continuar",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "perguntar",
    area: "geral",
    nome: "Perguntar à pessoa",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "responder",
    area: "geral",
    nome: "Responder à pessoa",
    mudaDados: false,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  // Mexer nas tarefas: comentar e criar executam; o resto, só nas tarefas do próprio agente.
  {
    acao: "comentar",
    area: "tarefas",
    nome: "Comentar",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: "executa",
  },
  {
    acao: "criar_tarefa",
    area: "tarefas",
    nome: "Criar tarefa",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  {
    acao: "pegar_tarefa",
    area: "tarefas",
    nome: "Pegar tarefa",
    mudaDados: true,
    padraoInterno: "executa_nas_dele",
    padraoExterno: "executa",
  },
  {
    acao: "soltar_tarefa",
    area: "tarefas",
    nome: "Soltar tarefa",
    mudaDados: true,
    padraoInterno: "executa_nas_dele",
    padraoExterno: "executa",
  },
  {
    acao: "mudar_status",
    area: "tarefas",
    nome: "Mudar status",
    mudaDados: true,
    padraoInterno: "executa_nas_dele",
    padraoExterno: "executa",
  },
  {
    acao: "entregar_resultado",
    area: "tarefas",
    nome: "Entregar resultado",
    mudaDados: true,
    padraoInterno: "executa_nas_dele",
    padraoExterno: "executa",
  },
  {
    acao: "criar_subtarefa",
    area: "tarefas",
    nome: "Criar subtarefa",
    mudaDados: true,
    padraoInterno: "executa_nas_dele",
    padraoExterno: "executa",
  },
  {
    acao: "marcar_checklist",
    area: "tarefas",
    nome: "Marcar checklist",
    mudaDados: true,
    padraoInterno: "executa_nas_dele",
    padraoExterno: "executa",
  },
  {
    acao: "acrescentar_checklist",
    area: "tarefas",
    nome: "Acrescentar ao checklist",
    mudaDados: true,
    padraoInterno: "executa_nas_dele",
    padraoExterno: null,
  },
  {
    acao: "mudar_projeto",
    area: "tarefas",
    nome: "Mudar o projeto da tarefa",
    mudaDados: true,
    padraoInterno: "executa_nas_dele",
    padraoExterno: null,
  },
  {
    acao: "planejar",
    area: "tarefas",
    nome: "Planejar (subtarefas e checklist)",
    mudaDados: true,
    padraoInterno: "executa_nas_dele",
    padraoExterno: null,
  },
  {
    acao: "delegar",
    area: "tarefas",
    nome: "Passar a um especialista",
    mudaDados: true,
    padraoInterno: "executa",
    padraoExterno: null,
  },
  // Pôr outra pessoa ou agente como responsável: pede aprovação.
  {
    acao: "atribuir",
    area: "tarefas",
    nome: "Atribuir a outra pessoa",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: null,
  },
  {
    acao: "mudar_prazo",
    area: "tarefas",
    nome: "Mudar prazo e prioridade",
    mudaDados: true,
    padraoInterno: "pede_aprovacao",
    padraoExterno: null,
  },
];

/** O padrão de uma ação para um tipo de agente (null: a ação não existe para esse tipo). */
export function padraoDaAcao(acao: string, tipo: "interno" | "externo"): ModoDeAcao | null {
  const a = CATALOGO_DE_ACOES.find((x) => x.acao === acao);
  if (!a) return null;
  return tipo === "interno" ? a.padraoInterno : a.padraoExterno;
}

/** A ação sempre pede aprovação quando não está bloqueada (M13-06: o e-mail a um destinatário novo). */
export function sempreComAprovacao(acao: string): boolean {
  return CATALOGO_DE_ACOES.find((x) => x.acao === acao)?.sempreComAprovacao === true;
}

/**
 * Texto de outros (M4-04, decisão 0026): depois que a execução leu texto escrito por outra pessoa (que não quem pediu)
 * ou por um agente externo, o que muda dados pede aprovação, mesmo que a regra diga executa. Ler e conversar com quem
 * pediu continuam; bloqueado continua bloqueado.
 */
export function modoDepoisDeTextoDeOutros(acao: string, modo: ModoDeAcao): ModoDeAcao {
  const a = CATALOGO_DE_ACOES.find((x) => x.acao === acao);
  if (!a?.mudaDados || a.soNaPropriaConversa) return modo;
  return modo === "executa" || modo === "executa_nas_dele" ? "pede_aprovacao" : modo;
}

/**
 * Alto risco (decisão 8 da spec do M4, decisão 0026): na Fase 1, nenhum agente faz, nem com aprovação. Essas ações não
 * existem como ferramenta (o teste barra ferramenta nova com esse jeito); a lista vai no prompt dos agentes internos,
 * que respondem que isso se faz no app, na tela indicada.
 */
export const ACOES_DE_ALTO_RISCO: readonly { assunto: string; ondeNoApp: string }[] = [
  { assunto: "excluir tarefas", ondeNoApp: "na página da tarefa" },
  { assunto: "excluir projetos e espaços", ondeNoApp: "em Projetos" },
  { assunto: "juntar ou apagar contatos", ondeNoApp: "em Contatos" },
  { assunto: "dar ou tirar o acesso do cliente ao portal", ondeNoApp: "na ficha do contato" },
  { assunto: "convidar, mudar ou desligar pessoas", ondeNoApp: "em Pessoas" },
  { assunto: "mudar permissões", ondeNoApp: "em Pessoas" },
  { assunto: "segurança e login (2FA, aparelhos, sessões)", ondeNoApp: "em Segurança e em Meu perfil" },
  {
    assunto: "cadastrar, mudar, pausar ou desligar agentes e mexer nas regras deles",
    ondeNoApp: "em Agentes",
  },
  { assunto: "contas de IA e o cofre", ondeNoApp: "em Agentes › Contas de IA" },
  { assunto: "ver a auditoria", ondeNoApp: "em Auditoria" },
  { assunto: "exportar dados", ondeNoApp: "pelo administrador, no app" },
];

/** Começos de nome que denunciam uma ferramenta de alto risco: nenhuma ferramenta de agente pode ter. */
export const PREFIXOS_DE_ALTO_RISCO = [
  "excluir",
  "juntar",
  "apagar",
  "remover",
  "desligar",
  "exportar",
  "convidar",
  "permiss",
  "auditoria",
  "seguranca",
  "mudar_regra",
  "mudar_perfil",
  "pausar",
] as const;

/** A regra de uma ação para um agente, como a tela mostra. */
export const RegraDeAgente = Type.Object(
  {
    acao: Texto(60, "O nome da ferramenta."),
    nome: Texto(80, "Como aparece na tela."),
    area: AreaDaAcao,
    mudaDados: Type.Boolean(),
    modo: ModoDeAcao,
    /** O modo do catálogo (ou o de agente novo). */
    padrao: ModoDeAcao,
    /** O administrador mudou o padrão. */
    ajustada: Type.Boolean(),
    /** Aprovações seguidas sem edição: aos 20, a tela sugere liberar (a liberação é sempre humana). */
    aprovadasSemEdicao: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);
export type RegraDeAgente = Static<typeof RegraDeAgente>;

export const APROVACOES_PARA_SUGERIR_LIBERAR = 20;
/** Decisão 0146: quanto tempo a confirmação na conversa espera, sem aviso, antes de virar pedido comum. */
export const MINUTOS_PARA_CONFIRMAR_NA_CONVERSA = 15;

/** Mudar as regras de um agente: modo null volta ao padrão. */
export const PedidoDeMudarRegras = Type.Object(
  {
    regras: Type.Array(
      Type.Object(
        { acao: Texto(60, "O nome da ferramenta."), modo: OuNulo(ModoDeAcao) },
        { additionalProperties: false },
      ),
      // "Aplicar a todas" manda todas as ações do agente (o coordenador passou de 50 com as conversas, M8-11, e de
      // 100 com os contratos, M10-07). O limite é o tamanho do catálogo com folga, e o teste confere.
      { minItems: 1, maxItems: 250 },
    ),
  },
  { additionalProperties: false },
);
export type PedidoDeMudarRegras = Static<typeof PedidoDeMudarRegras>;

export const SITUACOES_DA_APROVACAO = ["pendente", "aprovada", "recusada", "vencida", "falhou"] as const;
export const SituacaoDaAprovacao = Type.Enum(SITUACOES_DA_APROVACAO, {
  description:
    "pendente, aprovada (e executada), recusada, vencida (24 horas sem decisão) ou falhou (aprovada, mas a ação não deu certo).",
});
export type SituacaoDaAprovacao = Static<typeof SituacaoDaAprovacao>;

/** Horas até o pedido vencer. */
export const HORAS_PARA_VENCER = 24;

export const Aprovacao = Type.Object(
  {
    id: Id,
    empresaId: Id,
    agenteId: Id,
    /** A execução do agente interno que pediu (os externos não têm). */
    execucaoId: OuNulo(Id),
    /** Em nome de quem o agente agia (o agente interno, quem pediu; o externo, a pessoa responsável por ele). */
    pedidoPor: Id,
    acao: Texto(60, "O nome da ferramenta."),
    tarefaId: OuNulo(Id),
    /** Os parâmetros exatos que vão ser usados. O texto deles aparece só como texto. */
    parametros: Type.Record(Type.String(), Type.Unknown()),
    /** O que o agente quer fazer, numa frase que o núcleo monta (não é texto do agente). */
    resumo: Texto(300, "O que vai acontecer, numa frase."),
    /** Por que o agente quer fazer, nas palavras dele (texto de agente: mostrado só como texto). */
    motivo: OuNulo(Texto(1000, "Por que, nas palavras do agente.")),
    /** Resumo SHA-256 dos parâmetros: quem aprova manda de volta, e o núcleo confere antes de executar. */
    conferencia: Type.String({ pattern: "^[0-9a-f]{64}$" }),
    situacao: SituacaoDaAprovacao,
    decididaPor: OuNulo(Id),
    decididaEm: OuNulo(DataHora),
    /** Motivo da recusa, ou o erro quando a ação aprovada falhou. */
    observacao: OuNulo(Texto(1000, "Motivo da recusa ou o erro.")),
    /** Quem aprovou mudou os parâmetros antes. */
    editada: Type.Boolean(),
    /** Pedido porque o agente leu texto de outra pessoa antes (a regra dizia executa; M4-04). */
    porTextoDeOutros: Type.Boolean(),
    criadaEm: DataHora,
    venceEm: DataHora,
    /** Decisão 0146: a conversa em que quem pediu estava, quando o pedido nasceu como confirmação nela. */
    conversaId: Type.Optional(OuNulo(Id)),
    /** Decisão 0146: até quando ele espera a confirmação na conversa, sem aviso. Nulo: pedido comum. */
    naConversaAte: Type.Optional(OuNulo(DataHora)),
  },
  { additionalProperties: false, description: "Pedido de aprovação de uma ação de agente." },
);
export type Aprovacao = Static<typeof Aprovacao>;

export const regrasDaAprovacao: Regra<Aprovacao>[] = [
  (a): Problema[] => {
    // Pendente: ninguém decidiu. Vencida: tem a hora, sem pessoa. As outras: quem decidiu e quando.
    const certo =
      a.situacao === "pendente"
        ? a.decididaEm === null && a.decididaPor === null
        : a.situacao === "vencida"
          ? a.decididaEm !== null && a.decididaPor === null
          : a.decididaEm !== null && a.decididaPor !== null;
    return certo
      ? []
      : [{ caminho: "/decididaEm", mensagem: "quem decidiu e quando não batem com a situação" }];
  },
  (a): Problema[] =>
    a.situacao === "recusada" && a.observacao === null
      ? [{ caminho: "/observacao", mensagem: "recusa diz o motivo" }]
      : [],
  (a): Problema[] =>
    Date.parse(a.venceEm) <= Date.parse(a.criadaEm)
      ? [{ caminho: "/venceEm", mensagem: "vence depois de criada" }]
      : [],
];

export function conferirAprovacao(valor: unknown) {
  return conferir(Aprovacao, valor, regrasDaAprovacao);
}

/** Aprovar (podendo editar os parâmetros) ou recusar com motivo. */
export const PedidoDeDecisao = Type.Union([
  Type.Object(
    {
      decisao: Type.Literal("aprovar"),
      /** O resumo dos parâmetros que a pessoa viu (a aprovação recusa se mudou). */
      conferencia: Type.String({ pattern: "^[0-9a-f]{64}$" }),
      /** Parâmetros editados: conferidos pelo formato da ferramenta antes de executar. */
      parametros: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      decisao: Type.Literal("recusar"),
      conferencia: Type.String({ pattern: "^[0-9a-f]{64}$" }),
      motivo: Texto(1000, "Por que recusou (o agente e quem pediu recebem)."),
    },
    { additionalProperties: false },
  ),
]);
export type PedidoDeDecisao = Static<typeof PedidoDeDecisao>;

/** Ações de auditoria das regras e das aprovações. */
export const ACOES_REGRAS_E_APROVACOES = [
  "agente.pediu_aprovacao",
  "agente.mudou_regra",
  "agente.bloqueado",
  "aprovacao.aprovou",
  "aprovacao.recusou",
  "aprovacao.venceu",
  "aprovacao.falhou",
] as const;
