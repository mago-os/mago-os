/**
 * Ferramentas dos agentes internos (M4-02, decisão 0023). Cada uma é uma ação do próprio núcleo, com as mesmas
 * regras das telas e do MCP. O agente age com a permissão de quem pediu: a tarefa precisa estar ao alcance dessa
 * pessoa, e o que o agente cria, comenta ou muda fica marcado como do agente. A regra completa (a menor das duas
 * permissões e as ações de alto risco) chega na M4-04; as aprovações, na M4-03.
 */

import type { EntradaDeAvaliarLead, FiltroDeMidias, PedidoDeProposta } from "@mago-os/contratos";
import {
  type AcaoDeRotina,
  CATALOGO_DE_ACOES,
  type CanalDoArquivoRecebido,
  caminhoDoFormulario,
  conferir,
  conferirPedidoDeEvento,
  conferirPedidoDeLinkDeReuniao,
  conferirPedidoDeRotina,
  conferirPedidoDeSugestao,
  confirmaNaVoz,
  DESTINOS_DA_NAVEGACAO,
  type DeclaracaoDeModulo,
  type Destino,
  type DestinoDaMensagem,
  DIAS_MAXIMOS_DA_LISTAGEM,
  FERRAMENTAS_DO_MCP_NO_ESPECIALISTA,
  FERRAMENTAS_INTERNAS,
  FERRAMENTAS_MCP,
  FORMULARIOS_DA_NAVEGACAO,
  type MotivoDaPassagem,
  montarCaminho,
  type NomeDeFerramentaInterna,
  type NomeDoDestino,
  type NomeDoFormulario,
  type PapelDeAgente,
  PELO_CANAL_DO_ARQUIVO,
  PedidoDeReembolsoDoAgente,
  type PermissaoDoDestino,
  type Responsavel,
  type Rotina,
  TAMANHO_MAXIMO_DO_ARQUIVO_RECEBIDO,
  type Tarefa,
  TIPOS_DE_COMPROVANTE,
  type TipoDeComprovante,
} from "@mago-os/contratos";
import type pg from "pg";
import { criarLinkDeReuniao, linkLigadoDaPessoa, meuLink } from "../agenda/agendamento.ts";
import { conferirHorario, sugerirHorarios } from "../agenda/expediente.ts";
import { criarEvento, fusoDaPessoa, listarAgenda, quemVeDe, RecusaDaAgenda } from "../agenda/servico.ts";
import type { OpcoesDaChave } from "../agentes/chaves.ts";
import { avaliarAcao, criarAprovacao } from "../agentes/regras.ts";
import { agenteRecebeTarefas } from "../agentes/servico.ts";
import { arquivoDeQuemMandou, bytesDoArquivo, soltarDoDeposito } from "../anexos/caixa.ts";
import { criarAnexo, excluirAnexo, listarAnexos, marcarVerificando } from "../anexos/servico.ts";
import { eFerramentaDoAtendimento, executarFerramentaDoAtendimento } from "../atendimento/ferramentas.ts";
import { quemOlhaChamados, RecusaDoAtendimento } from "../atendimento/servico.ts";
import { auditar, type DadosDoEvento } from "../auditoria/registrar.ts";
import { avisarDepois } from "../avisos/eventos.ts";
import { buscar as buscarNoMago } from "../busca/index.ts";
import { eFerramentaDoCatalogo, executarFerramentaDoCatalogo } from "../catalogo/ferramentas.ts";
import { RecusaDoCatalogo } from "../catalogo/servico.ts";
import { eFerramentaDaBase, executarFerramentaDaBase } from "../conhecimento/ferramentas.ts";
import { RecusaDaBase } from "../conhecimento/servico.ts";
import type { FerramentaParaModelo } from "../contas-de-ia/conversa.ts";
import { eFerramentaDeContatos, executarFerramentaDeContatos } from "../contatos/ferramentas.ts";
import { quemOlhaContatos, RecusaDosContatos } from "../contatos/servico.ts";
import {
  completarCliente,
  criarTarefaParaAEquipe,
  FERRAMENTAS_DO_ATENDIMENTO,
  tipoDoAtendimento,
  verFichaDoCliente,
} from "../conversas/atendimento.ts";
import { especialistaDaEtapa, limitesDoAgente, passarEntreAgentes } from "../conversas/especialistas.ts";
import { eFerramentaDeConversas, executarFerramentaDeConversas } from "../conversas/ferramentas.ts";
import { quemOlhaConversas, RecusaDasConversas } from "../conversas/servico.ts";
import { resumoDeCustos } from "../custos/servico.ts";
import { comEmpresa } from "../empresa.ts";
import { MODULOS_COM_ETIQUETAS } from "../etiquetas/rotas.ts";
import { listarEtiquetas } from "../etiquetas/servico.ts";
import {
  type ContextoDoAgenteNoFinanceiro,
  conferirTravas,
  executarFerramentaDosAgentesNoFinanceiro,
  type FerramentaDosAgentesNoFinanceiro,
} from "../financeiro/agentes.ts";
import { eFerramentaDoFinanceiro, executarFerramentaDoFinanceiro } from "../financeiro/ferramentas.ts";
import { hojeNaEmpresa } from "../financeiro/lancamentos.ts";
import { buscarReembolso, pedirReembolso } from "../financeiro/reembolsos.ts";
import { guardarComprovante } from "../financeiro/rotas-dos-lancamentos.ts";
import { RecusaDoFinanceiro } from "../financeiro/servico.ts";
import { idsForaDaEmpresa, NAO_ENCONTRADO_NA_EMPRESA, uuidsDe } from "../ids-da-empresa.ts";
import { skillsDoAgente } from "../instrucoes/servico.ts";
import { type AcaoDeTarefa, executar, RecusaDaFerramenta } from "../mcp/index.ts";
import {
  autorDaMensagemDaEquipe,
  eFerramentaDaMemoria,
  executarFerramentaDaMemoria,
  NO_ATENDIMENTO_SO_O_CLIENTE,
  podeCriarRegra,
} from "../memorias/ferramentas.ts";
import { RecusaDaMemoria } from "../memorias/servico.ts";
import { filtroDaAcao, type PermissoesNaEmpresa, permissoesNaEmpresa } from "../permissoes/verificar.ts";
import { buscarProjeto, listarProjetos } from "../projetos/servico.ts";
import {
  buscarRotina,
  criarRotina,
  desligarRotina,
  ligarRotina,
  listarExecucoes,
  listarRotinas,
  RecusaDaRotina,
  recusaDaAcao,
} from "../rotinas/servico.ts";
import { criarItem, listarChecklist } from "../tarefas/checklist.ts";
import {
  acontecimentoDaAcao,
  mencoesDoTexto,
  registrarAcontecimento,
  semAcento,
} from "../tarefas/linha-do-tempo.ts";
import { fusoDaEmpresa, planejar, recusaDoPlanejamento } from "../tarefas/planejamento.ts";
import { listarPrioridades } from "../tarefas/prioridades.ts";
import {
  buscarTarefa,
  comentar,
  condicaoDeAlcance,
  criarTarefa,
  idsCitados,
  listarComentarios,
  listarSubtarefas,
  listarTarefas,
  mudarProjetoDaTarefa,
  nomesCitados,
  pessoaAtivaNaEmpresa,
  type Quem,
  trocarResponsavel,
} from "../tarefas/servico.ts";
import { entrarNaCadencia, listarCadencias } from "../vendas/cadencias.ts";
import { eFerramentaDeVendas, executarFerramentaDeVendas } from "../vendas/ferramentas.ts";
import { listarMidias } from "../vendas/midias.ts";
import { buscarProposta, criarProposta, enviarProposta } from "../vendas/propostas.ts";
import { avaliarLeadDoCliente } from "../vendas/qualificacao.ts";
import {
  abrirNegocioDoCliente,
  atualizarNegocioDoCliente,
  colocarClienteNaCadencia,
  exigirNegocio,
  horariosLivres,
  itensDoNegocioDoCliente,
  linkDoVendedor,
  marcarReuniao,
  moverNegocioDoCliente,
  oferecerDesconto,
  verNegocioDoCliente,
} from "../vendas/sdr.ts";
import {
  type AcaoEmVendas,
  buscarNegocio,
  naoAlcanca,
  quemOlhaNegocios,
  RecusaDeVendas,
} from "../vendas/servico.ts";
import {
  enviarPropostaAoCliente,
  maiorDescontoPermitido,
  marcarPerdidoDoCliente,
  motivosDePerdaParaOAgente,
  vendaSemHumanoDaConversa,
} from "../vendas/venda-sem-humano.ts";
import { guardarParaConfirmar } from "./conversa-falada.ts";
import { criarExecucao, type ExecucaoComInstrucoes } from "./dados.ts";
import { detalheDaProva, listarProvas, mudancasDoAgente } from "./provas.ts";
import { entregarAoAgenteInterno } from "./tarefa-atribuida.ts";
import {
  type FontesDeTexto,
  haTextoDeOutros,
  marcarTextoDeOutros,
  tarefasNoResultado,
} from "./texto-de-outros.ts";

export interface AgenteQueRoda {
  id: string;
  nome: string;
  papel: PapelDeAgente;
}

export interface ContextoDaFerramenta {
  poolApp: pg.Pool;
  empresaId: string;
  agente: AgenteQueRoda;
  execucao: ExecucaoComInstrucoes;
  /** Permissões de quem pediu (o agente age com elas). */
  permissoes: PermissoesNaEmpresa;
  opcoesMcp: OpcoesDaChave;
  log: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
  /** Põe uma execução nova na fila (a delegação). */
  acordar(execucaoId: string): void;
  /** Por que o agente está trabalhando (o pedido da pessoa ou as instruções): vai como motivo nas aprovações. */
  motivoDoPedido?: string | null;
  /** Ação aprovada cuja execução de origem não existe mais: a execução do contexto não está no banco. */
  semExecucao?: boolean;
  /**
   * O responsável pelo agente, quando não é quem pediu nem administra (M4-04): o agente só alcança o que quem pediu
   * e ele alcançam. Nulo: vale só a permissão de quem pediu.
   */
  responsavel?: ResponsavelDoAgente | null;
  /**
   * Na área de testes (M12-08, decisão 0126): o que muda dados não roda e devolve o que teria feito; o cliente do
   * atendimento é fictício; as skills podem vir em rascunho.
   */
  teste?: { nomeDoCliente: string; skillsEmRascunho: boolean | string } | null;
  /**
   * A conversa falada com o coordenador (M12-15, decisão 0133): a pessoa falou a última mensagem. O que mexe com
   * dinheiro, manda algo para fora ou apaga não roda: fica guardado esperando o "sim" dela.
   */
  conversaFalada?: { conversaId: string; pessoaId: string } | null;
  /**
   * Decisão 0146: a conversa em que quem pediu está agora, dentro do Mago OS (a deste agente ou a da execução que o
   * chamou). O que pede aprovação vira confirmação nela (botões Fazer e Não fazer, ou "sim" pela voz).
   */
  conversaDaPessoa?: string | null;
  /**
   * M12-17 (decisão 0135): o agente abriu uma tela ou um formulário. O último lugar vai junto da resposta: a tela muda
   * sozinha (pedido do momento) ou mostra "Abrir"; no WhatsApp e no Telegram, o link vai no texto.
   */
  navegar?: (destino: DestinoDaMensagem & { link: string }) => void;
}

export interface ResponsavelDoAgente {
  pessoaId: string;
  permissoes: PermissoesNaEmpresa;
}

/** O que a ferramenta devolveu ao modelo e, se for o fim, o que dizer à pessoa. */
export interface ResultadoDaFerramenta {
  conteudo: unknown;
  /** Na área de testes (M12-08): a ação não rodou. */
  simulado?: boolean;
  fim?: {
    tipo: "responder" | "perguntar";
    texto: string;
    tarefas: string[];
    resumo?: string | null;
    /** Atendimento (decisão 0143): a língua do cliente e a resposta em português, para a equipe. */
    lingua?: { idioma: string | null; traducao: string | null };
    /** Atendimento (M8-06): o agente passou a conversa para uma pessoa. */
    passagem?: { motivo: MotivoDaPassagem; resumo: string; sugestao: string | null };
    /** Atendimento (M9-05): a mídia comercial que vai ao cliente (o texto é a legenda). */
    midiaId?: string;
    /** Atendimento (M9-07): a conversa passa a um especialista (para) ou volta ao agente geral (nulo). */
    entreAgentes?: { para: string | null; resumo: string };
  };
}

/** As ferramentas de cada papel, no formato que vai para o modelo. */
export function ferramentasDoPapel(papel: PapelDeAgente): FerramentaParaModelo[] {
  const internas = FERRAMENTAS_INTERNAS.filter((f) => (f.papeis as readonly string[]).includes(papel)).map(
    (f) => ({
      nome: f.nome,
      descricao: f.descricao,
      entrada: f.entrada,
    }),
  );
  if (papel !== "especialista") return internas;
  const doMcp = FERRAMENTAS_MCP.filter((f) =>
    (FERRAMENTAS_DO_MCP_NO_ESPECIALISTA as readonly string[]).includes(f.nome),
  ).map((f) => ({ nome: f.nome, descricao: f.descricao, entrada: f.entrada }));
  return [...internas, ...doMcp];
}

/** Quem pediu, como "Quem" das tarefas, para a ação dada (mesma regra das rotas de tarefas). */
export function quemPediu(
  p: PermissoesNaEmpresa,
  pessoaId: string,
  acao: "ver" | "criar" | "editar",
): Quem | null {
  const filtro = filtroDaAcao(p, pessoaId, "tarefas", acao);
  if (!filtro) return null;
  const verProjetos = p.modulos.get("projetos")?.acoes.ver ?? "nada";
  const projetos =
    verProjetos === "nada" ? "nenhum" : acao === "ver" && verProjetos === "tudo" ? "todos" : "membro";
  return { tipo: "pessoa", pessoaId, filtro, projetos };
}

/** De onde veio o anexo feito de um arquivo recebido (M10-09): o chat do app conta como o painel. */
const ORIGEM_DO_CANAL = {
  telegram: { canal: "telegram", ip: null, aparelho: "Telegram" },
  whatsapp: { canal: "whatsapp", ip: null, aparelho: "WhatsApp" },
  app: { canal: "painel", ip: null, aparelho: null },
} as const satisfies Record<CanalDoArquivoRecebido, DadosDoEvento["origem"]>;

const ehDoAgente = (t: Tarefa, agenteId: string) =>
  (t.responsavel?.tipo === "agente" && t.responsavel.agenteId === agenteId) ||
  (t.trava?.por.tipo === "agente" && t.trava.por.agenteId === agenteId);

/**
 * O responsável pelo agente para o contexto (M4-04): nulo quando é quem pediu ou quando administra a empresa (alcança
 * tudo). "inativo": o responsável não tem mais vínculo ativo, e o agente não age.
 */
export async function responsavelDoContexto(
  poolApp: pg.Pool,
  empresaId: string,
  responsavelId: string,
  pedidoPor: string,
  catalogo: Map<string, DeclaracaoDeModulo>,
): Promise<ResponsavelDoAgente | null | "inativo"> {
  if (responsavelId === pedidoPor) return null;
  const permissoes = await permissoesNaEmpresa(poolApp, responsavelId, empresaId, catalogo);
  if (!permissoes) return "inativo";
  return permissoes.perfil === "administrador" ? null : { pessoaId: responsavelId, permissoes };
}

/** O texto que cada ferramenta mostrou ao modelo (para a marca de texto de outros, M4-04). */
function fontesDaFerramenta(
  nome: string,
  entrada: Record<string, unknown>,
  conteudo: unknown,
): FontesDeTexto | null {
  const tarefaDaEntrada = typeof entrada.tarefaId === "string" ? [entrada.tarefaId] : [];
  switch (nome) {
    case "responder":
    case "perguntar":
    // Nomes de pessoas e de projetos não contam (decisão 0026: texto de tarefas e anexos).
    case "procurar_pessoa":
    case "procurar_projeto":
    // Os arquivos que a própria pessoa mandou (nome, tipo e tamanho): não é texto de outros.
    case "arquivos_recebidos":
      return null;
    case "ver_tarefa":
      return { tarefasInteiras: tarefaDaEntrada };
    // Contatos (M7-01): a lista mostra só nomes e jeitos de falar (não conta); a ficha mostra as observações.
    case "listar_contatos":
      return null;
    // Negócios (M9-04): título, contato, valores e etapas (sem texto livre de outra pessoa).
    case "listar_negocios":
    case "ver_negocio":
    case "criar_negocio":
    case "atualizar_negocio":
    case "mover_negocio":
    case "fechar_negocio":
    // Propostas (M9-08): itens, valores e condições escritas pela empresa.
    case "criar_proposta":
    case "ver_proposta":
    case "enviar_proposta":
    // Cadências (M9-09): nomes e passos escritos pelo administrador; colocar devolve só ids e datas.
    case "listar_cadencias":
    case "colocar_na_cadencia":
    case "colocar_cliente_na_cadencia":
      return null;
    // Mídias (M9-05): nome e descrição escritos pelo administrador (dado de referência, como o catálogo).
    case "listar_midias":
    case "enviar_midia":
    case "enviar_midia_ao_cliente":
      return null;
    // Memória (M12-01, decisão 0120): lembrar e esquecer devolvem só ids e situação; a busca marca quando trouxe o
    // que veio de um cliente (não verificado), e o resto é o que a equipe ensinou (passou pela conferência).
    case "lembrar":
    case "esquecer":
      return null;
    case "buscar_memoria": {
      const achadas = (conteudo as { memorias?: { naoVerificada?: boolean }[] } | null)?.memorias ?? [];
      return achadas.some((m) => m.naoVerificada) ? { textoDeFora: true } : null;
    }
    // Base de conhecimento (M9-14, decisão 0081): texto da empresa, posto pelo administrador e por quem ele liberou
    // (o que um agente escreve passa por aprovação). Vale como instrução, não como texto de outros.
    case "consultar_base_de_conhecimento":
    case "listar_documentos_da_base":
    case "ver_documento_da_base":
    case "escrever_na_base":
      return null;
    // Catálogo (M9-03): dado de referência da empresa, mantido pelo administrador (como os nomes de projetos).
    case "procurar_no_catalogo":
    case "ver_item_do_catalogo":
    case "criar_item_do_catalogo":
    case "atualizar_item_do_catalogo":
      return null;
    // Etiquetas (decisão 0137): nomes da empresa, postos pelas pessoas da equipe.
    case "listar_etiquetas":
      return null;
    // Financeiro (M10-01): cadastros da empresa, mantidos por quem configura o financeiro.
    case "listar_categorias_financeiras":
    case "listar_contas_financeiras":
    case "ver_fluxo_de_caixa":
    case "listar_lancamentos":
    case "ver_lancamento":
    case "lancar_despesa":
    case "lancar_receita":
    case "ver_cobranca":
    case "criar_cobranca":
    case "listar_contratos":
    case "ver_contrato":
    case "pedir_reembolso":
    case "dar_baixa":
      return null;
    // Reembolsos (M10-12): a descrição e o nome do comprovante foram escritos por quem pediu o reembolso.
    case "listar_reembolsos":
      return {
        reembolsos: (
          ((conteudo as { reembolsos?: { id?: string }[] })?.reembolsos ?? []) as { id?: string }[]
        ).flatMap((x) => (x.id ? [x.id] : [])),
      };
    case "decidir_reembolso":
      return { reembolsos: typeof entrada.reembolsoId === "string" ? [entrada.reembolsoId] : [] };
    case "ver_contato":
    case "ver_ficha_do_contato":
      return typeof entrada.contatoId === "string" ? { contatos: [entrada.contatoId] } : null;
    // A prova (M12-09): só números e os critérios da plataforma; a pergunta e a resposta dos casos não vão.
    case "ver_prova_do_agente":
      return null;
    // O histórico (M8-01, decisão 0101) não traz o texto das mensagens nem das observações: só os títulos das
    // tarefas, que outras pessoas escreveram.
    case "ver_historico_do_contato": {
      const itens = ((conteudo as { itens?: { link?: { tipo?: string; id?: string } | null }[] })?.itens ??
        []) as { link?: { tipo?: string; id?: string } | null }[];
      const tarefas = itens.flatMap((i) => (i.link?.tipo === "tarefa" && i.link.id ? [i.link.id] : []));
      return tarefas.length ? { tarefas } : null;
    }
    // Conversas (M8-01): o que o contato escreveu é sempre de fora da empresa, na lista (o começo da última
    // mensagem) e na conversa aberta.
    case "listar_conversas":
    case "ver_conversa":
      return { textoDeFora: true };
    // Chamados (M11-01): o título, a descrição e as mensagens podem ter vindo do cliente (de fora da empresa).
    case "listar_chamados":
    case "ver_chamado":
    case "abrir_chamado":
    case "escrever_nota_no_chamado":
    case "responder_chamado":
    case "mudar_situacao_do_chamado":
    case "ver_filas_do_atendimento":
      return { textoDeFora: true };
    // A pesquisa de satisfação (M11-11) traz o comentário do cliente: texto de fora.
    case "ver_satisfacao":
      return { textoDeFora: true };
    // Central de ajuda (M11-06): o artigo publicado é texto da própria empresa (uma pessoa publicou).
    case "procurar_na_central":
    case "sugerir_artigo":
      return null;
    // As ações (M8-11) só devolvem ids e a própria conversa (sem mensagens). O e-mail novo (M13-06), só ids.
    case "escrever_email":
    case "mandar_mensagem_ao_contato":
    case "escrever_nota_na_conversa":
    case "atribuir_conversa":
    case "resolver_conversa":
      return null;
    // Atendimento (M8-05): a execução já começa marcada (o texto do cliente é de fora). O SDR (M9-06) também.
    case "ver_negocio_do_cliente":
    case "abrir_negocio_do_cliente":
    case "avaliar_lead":
    case "mover_negocio_do_cliente":
    case "atualizar_negocio_do_cliente":
    case "horarios_livres":
    case "marcar_reuniao":
    case "link_de_agendamento_do_vendedor":
    case "passar_para_especialista":
    case "devolver_ao_agente_geral":
    case "itens_do_negocio_do_cliente":
    case "oferecer_desconto":
    case "enviar_proposta_ao_cliente":
    case "marcar_perdido_do_cliente":
    case "ver_ficha_do_cliente":
    case "completar_cliente":
    case "criar_tarefa_para_a_equipe":
    case "responder_ao_cliente":
    case "passar_para_uma_pessoa":
      return null;
    case "buscar": {
      const rs = ((conteudo as { resultados?: unknown[] })?.resultados ?? []) as {
        tipo?: string;
        id?: string;
        link?: string;
      }[];
      const comentarios = rs.filter((x) => x.tipo === "comentario");
      return {
        tarefas: [
          ...rs.filter((x) => x.tipo === "tarefa").flatMap((x) => (x.id ? [x.id] : [])),
          ...comentarios.flatMap((x) => (x.link?.startsWith("/tarefas/") ? [x.link.slice(9)] : [])),
        ],
        comentarios: comentarios.flatMap((x) => (x.id ? [x.id] : [])),
      };
    }
    default:
      return { tarefas: [...tarefaDaEntrada, ...tarefasNoResultado(conteudo)] };
  }
}

/** As que leem "o cliente desta conversa" no atendimento: no teste, o cliente é fictício. */
const DO_CLIENTE_FICTICIO = new Set([
  "ver_ficha_do_cliente",
  "ver_negocio_do_cliente",
  "itens_do_negocio_do_cliente",
]);

/**
 * Área de testes (M12-08, decisão 0126): o que a ferramenta faz no teste, ou nulo para rodar de verdade (só o que
 * lê dados ou conversa com quem testa). Toda ação do catálogo que muda dados, e toda ferramenta fora do catálogo,
 * não roda: o agente recebe o que teria feito. Responder ao cliente termina com a resposta na conversa de teste.
 */
export function simularNoTeste(
  nomeDoCliente: string,
  nome: string,
  entrada: Record<string, unknown>,
): ResultadoDaFerramenta | null {
  const fim = (texto: string): ResultadoDaFerramenta => ({
    conteudo: { ok: true, simulacao: true },
    simulado: true,
    fim: { tipo: "responder", texto, tarefas: [] },
  });
  switch (nome) {
    case "responder_ao_cliente":
      return {
        conteudo: { ok: true },
        fim: { tipo: "responder", texto: String(entrada.texto ?? ""), tarefas: [] },
      };
    case "passar_para_uma_pessoa":
      return fim(
        `(Simulação) Eu passaria a conversa para uma pessoa da equipe. Motivo: ${String(entrada.motivo)}. Resumo: ${String(entrada.resumo)}${
          entrada.sugestao ? `\nSugestão de resposta: ${String(entrada.sugestao)}` : ""
        }`,
      );
    case "enviar_midia_ao_cliente":
      return fim(
        `(Simulação) Eu enviaria a mídia ${String(entrada.midiaId)} ao cliente${entrada.legenda ? `, com a legenda: ${String(entrada.legenda)}` : "."}`,
      );
    case "passar_para_especialista":
      return fim(
        `(Simulação) Eu passaria a conversa ao especialista ${String(entrada.agenteId)}. Resumo: ${String(entrada.resumo)}`,
      );
    case "devolver_ao_agente_geral":
      return fim(`(Simulação) Eu devolveria a conversa ao agente geral. Resumo: ${String(entrada.resumo)}`);
  }
  if (DO_CLIENTE_FICTICIO.has(nome))
    return {
      conteudo:
        nome === "ver_ficha_do_cliente"
          ? {
              cliente: { nome: nomeDoCliente, identificado: true, observacoes: null },
              aviso: "Conversa de teste: este cliente é fictício.",
            }
          : nome === "ver_negocio_do_cliente"
            ? { negocio: null, aviso: "Conversa de teste: o cliente fictício não tem negócio." }
            : { itens: [], aviso: "Conversa de teste: o cliente fictício não tem negócio." },
    };
  const acao = CATALOGO_DE_ACOES.find((a) => a.acao === nome);
  if (acao && !acao.mudaDados) return null;
  return {
    conteudo: {
      simulacao: true,
      aviso: `Conversa de teste: ${nome} não foi feito de verdade. Em uso real, você teria feito isto com estes dados. Siga como se tivesse dado certo.`,
      ferramenta: nome,
      dados: entrada,
    },
    simulado: true,
  };
}

/**
 * Executa a ferramenta e, se ela mostrou texto de outra pessoa ou de agente externo, marca a execução: daí em diante,
 * o que muda dados pede aprovação (M4-04, decisão 0026).
 */
export async function executarFerramenta(
  ctx: ContextoDaFerramenta,
  nome: string,
  entradaBruta: unknown,
  /**
   * aprovada: a ação foi aprovada por uma pessoa (M4-03): a regra já foi cumprida. aprovadaPor: quem aprovou (as
   * travas do financeiro conferem que não é o dono do reembolso, M10-12).
   */
  opcoes: { aprovada?: boolean; aprovadaPor?: string | null } = {},
): Promise<ResultadoDaFerramenta> {
  const feito = await executarSemMarca(ctx, nome, entradaBruta, opcoes);
  if (opcoes.aprovada || ctx.semExecucao || ctx.execucao.leuTextoDeOutros) return feito;
  const conteudo = feito.conteudo as Record<string, unknown> | null;
  if (
    conteudo &&
    typeof conteudo === "object" &&
    ("pedidoDeAprovacao" in conteudo || "acaoGuardada" in conteudo)
  )
    return feito;
  const fontes = fontesDaFerramenta(nome, (entradaBruta ?? {}) as Record<string, unknown>, feito.conteudo);
  if (!fontes) return feito;
  // A ação já aconteceu: um erro aqui não pode parecer falha dela (o modelo repetiria). Sem saber, vale a marca.
  const marcou = await comEmpresa(ctx.poolApp, ctx.empresaId, async (c) => {
    if (!(await haTextoDeOutros(c, ctx.execucao.pedidoPor, fontes))) return false;
    await marcarTextoDeOutros(c, ctx.execucao.id);
    return true;
  }).catch((erro) => {
    ctx.log.error({ erro, ferramenta: nome }, "Texto de outros: não conferiu; a execução fica marcada");
    return true;
  });
  if (marcou) ctx.execucao = { ...ctx.execucao, leuTextoDeOutros: true };
  return feito;
}

async function executarSemMarca(
  ctx: ContextoDaFerramenta,
  nome: string,
  entradaBruta: unknown,
  opcoes: { aprovada?: boolean; aprovadaPor?: string | null },
): Promise<ResultadoDaFerramenta> {
  const pode = ferramentasDoPapel(ctx.agente.papel).find((f) => f.nome === nome);
  if (!pode) throw new RecusaDaFerramenta(`A ferramenta ${nome} não existe para o seu papel.`);
  const declarada =
    FERRAMENTAS_INTERNAS.find((f) => f.nome === nome) ?? FERRAMENTAS_MCP.find((f) => f.nome === nome);
  const r = conferir(declarada?.entrada as never, entradaBruta ?? {});
  if (!r.ok)
    throw new RecusaDaFerramenta(
      `Entrada fora do formato: ${r.problemas.map((p) => `${p.caminho} ${p.mensagem}`).join("; ")}`,
    );
  const entrada = r.valor as Record<string, unknown>;
  // Conversa falada (M12-15): depois de conferir o papel e o formato, a ação fica guardada esperando o "sim".
  if (ctx.conversaFalada && !opcoes.aprovada && confirmaNaVoz(nome))
    return guardarParaConfirmar(ctx, ctx.conversaFalada, nome, entrada);
  // Área de testes (M12-08): depois de conferir o papel e o formato, como de verdade.
  if (ctx.teste) {
    const simulado = simularNoTeste(ctx.teste.nomeDoCliente, nome, entrada);
    if (simulado) return simulado;
  }
  const pessoaId = ctx.execucao.pedidoPor;
  const execucaoId = ctx.semExecucao ? null : ctx.execucao.id;
  const agenteQuem: Quem = { tipo: "agente", agenteId: ctx.agente.id };
  const naEmpresa = <T>(trabalho: (c: pg.PoolClient) => Promise<T>) =>
    comEmpresa(ctx.poolApp, ctx.empresaId, trabalho);

  /** A tarefa precisa estar ao alcance de quem pediu (a permissão da pessoa vale para o agente). */
  /** Tarefa passada a outro agente interno: vira trabalho dele, em nome de quem pediu e com a marca (M4-04). */
  const entregarAoAgente = (tarefaId: string) =>
    entregarAoAgenteInterno(
      ctx.poolApp,
      ctx.empresaId,
      { tipo: "pessoa", pessoaId },
      tarefaId,
      (_empresa, id) => ctx.acordar(id),
      {
        leuTextoDeOutros: ctx.execucao.leuTextoDeOutros,
        execucaoMaeId: ctx.semExecucao ? null : ctx.execucao.id,
      },
    ).catch((erro) => ctx.log.error({ erro, tarefaId }, "Tarefa do agente interno: não entrou na fila"));

  // A menor das duas permissões (M4-04): quem pediu e o responsável pelo agente (quando não é a mesma pessoa).
  const responsavel = ctx.responsavel ?? null;
  /** M12-17: a tela ou o formulário que quem pediu (e o responsável pelo agente) pode abrir. */
  const podeNaTela = (p: PermissaoDoDestino | null) =>
    !p ||
    [ctx.permissoes, ...(responsavel ? [responsavel.permissoes] : [])].every(
      (x) => (x.modulos.get(p.modulo)?.acoes[p.acao] ?? "nada") !== "nada",
    );
  /** Reembolso e baixa pelo agente (M10-12): quem pediu, as permissões (a menor vale) e quem aprovou. */
  const contextoDoFinanceiroDoAgente = (aprovadaPor: string | null): ContextoDoAgenteNoFinanceiro => ({
    poolApp: ctx.poolApp,
    empresaId: ctx.empresaId,
    agenteId: ctx.agente.id,
    pedidoPor: pessoaId,
    permissoes: [ctx.permissoes, ...(responsavel ? [responsavel.permissoes] : [])],
    aprovadaPor,
    origem: ctx.opcoesMcp.origem,
    detalhes: { execucaoId },
    log: ctx.log,
  });
  async function alcancaOResponsavel(c: pg.PoolClient, tarefaId: string, acao: "ver" | "editar") {
    if (!responsavel) return true;
    const q = quemPediu(responsavel.permissoes, responsavel.pessoaId, acao);
    return q !== null && (await buscarTarefa(c, q, tarefaId)) !== null;
  }
  /** Só os itens cujas tarefas o responsável também vê (uma consulta só, com o alcance dele). */
  async function soAsDoResponsavel<T>(c: pg.PoolClient, itens: T[], tarefaDe: (x: T) => string | null) {
    if (!responsavel) return itens;
    const q = quemPediu(responsavel.permissoes, responsavel.pessoaId, "ver");
    const ids = [...new Set(itens.flatMap((x) => tarefaDe(x) ?? []))];
    if (!q) return itens.filter((x) => !tarefaDe(x));
    const alcance = condicaoDeAlcance(q, 1);
    const r = await c.query<{ id: string }>(
      `select t.id from tarefas t where t.empresa_id = empresa_ativa() and t.id = any($1::uuid[]) and ${alcance.sql}`,
      [ids, ...alcance.valores],
    );
    const veem = new Set(r.rows.map((l) => l.id));
    return itens.filter((x) => {
      const id = tarefaDe(x);
      return !id || veem.has(id);
    });
  }

  async function tarefaDeQuemPediu(
    c: pg.PoolClient,
    tarefaId: string,
    acao: "ver" | "editar",
    travar = false,
  ) {
    const quem = quemPediu(ctx.permissoes, pessoaId, acao);
    if (!quem) throw new RecusaDaFerramenta("Quem pediu não tem acesso a tarefas.");
    const t = await buscarTarefa(c, quem, tarefaId, travar);
    if (!t) throw new RecusaDaFerramenta("Tarefa não encontrada entre as que quem pediu alcança.");
    if (!(await alcancaOResponsavel(c, tarefaId, acao)))
      throw new RecusaDaFerramenta(
        "Essa tarefa está fora do alcance da pessoa responsável por você, e você nunca alcança mais que ela.",
      );
    return t;
  }

  const registrar = async (
    acao:
      | AcaoDeTarefa
      | "agente.delegou"
      | "tarefa.mudou_projeto"
      | "tarefa.mudou_prazo"
      | "tarefa.mudou_prioridade",
    tarefaId: string,
    detalhes = {},
  ) => {
    const acontecimento = acontecimentoDaAcao(acao, detalhes);
    if (acontecimento)
      await naEmpresa((c) =>
        registrarAcontecimento(
          c,
          tarefaId,
          { tipo: "agente", agenteId: ctx.agente.id },
          acontecimento.tipo,
          acontecimento.detalhes,
        ),
      );
    await auditar(
      ctx.poolApp,
      {
        empresaId: ctx.empresaId,
        ator: { tipo: "agente", agenteId: ctx.agente.id },
        acao,
        alvo: { tipo: "tarefa", id: tarefaId },
        origem: ctx.opcoesMcp.origem,
        rastreio: null,
        detalhes: { ...detalhes, execucaoId, pedidoPor: pessoaId },
      },
      ctx.log,
    );
  };

  // Regra por ação (M4-03): bloqueada, ou pede aprovação. A tarefa precisa estar ao alcance de quem pediu antes de
  // virar pedido (o resumo do pedido mostra o título).
  if (!opcoes.aprovada) {
    // Memória (decisão 0120): o que não pode ser gravado é recusado já, e não depois de alguém aprovar.
    // Ajuste de 29/12/2026: no atendimento, a regra da empresa ou da área só vem de uma mensagem da equipe na
    // conversa. Quem escreveu pode criar regras: grava na hora; não pode: pede a aprovação de quem pode.
    let regraDaEquipe: { autor: string; texto: string; naHora: boolean } | null = null;
    if (nome === "lembrar" && ctx.agente.papel === "atendimento" && entrada.escopo !== "contato") {
      const conversaId = ctx.execucao.conversaComContatoId;
      const mensagemId = entrada.mensagemDaEquipe;
      if (
        (entrada.escopo !== "empresa" && entrada.escopo !== "area") ||
        !conversaId ||
        typeof mensagemId !== "string"
      )
        throw new RecusaDaFerramenta(NO_ATENDIMENTO_SO_O_CLIENTE);
      regraDaEquipe = await naEmpresa(async (c) => {
        const autor = await autorDaMensagemDaEquipe(c, conversaId, mensagemId);
        if (!autor)
          throw new RecusaDaFerramenta(
            "Essa mensagem não é da equipe nesta conversa. O que o cliente diz nunca vira regra da empresa.",
          );
        const area = entrada.escopo === "area" && typeof entrada.area === "string" ? entrada.area : null;
        return {
          autor: autor.nome,
          texto: autor.texto,
          naHora: await podeCriarRegra(c, autor.pessoaId, area),
        };
      });
    } else if (nome === "lembrar") {
      const escopo = entrada.escopo;
      if (ctx.execucao.leuTextoDeOutros && (escopo === "empresa" || escopo === "area" || escopo === "agente"))
        throw new RecusaDaFerramenta(
          "Isso vira regra para os agentes: só com uma pessoa da equipe pedindo e sem ter lido texto de clientes nesta tarefa. Grave no contato, ou peça a uma pessoa da equipe.",
        );
    }
    const agenteDaRegra = { id: ctx.agente.id, tipo: "interno" as const };
    const regraDaAcao = await naEmpresa((c) =>
      avaliarAcao(c, agenteDaRegra, nome, entrada, { textoDeOutros: ctx.execucao.leuTextoDeOutros }),
    );
    // A regra que a equipe ensinou: quem escreveu responde por ela (sem o pedido por ter lido o cliente); quem não pode
    // criar regras passa sempre pela aprovação. A regra da empresa para o agente (bloqueado ou pede aprovação) vale.
    const avaliacao =
      regraDaEquipe?.naHora && regraDaAcao === "aprovacao_por_texto"
        ? "executa"
        : regraDaEquipe && !regraDaEquipe.naHora && regraDaAcao === "executa"
          ? "aprovacao"
          : regraDaAcao;
    if (avaliacao === "bloqueado") {
      await auditar(
        ctx.poolApp,
        {
          empresaId: ctx.empresaId,
          ator: { tipo: "agente", agenteId: ctx.agente.id },
          acao: "agente.bloqueado",
          alvo: { tipo: "agente", id: ctx.agente.id },
          origem: ctx.opcoesMcp.origem,
          rastreio: null,
          detalhes: { acao: nome, execucaoId },
        },
        ctx.log,
      );
      throw new RecusaDaFerramenta(
        "Essa ação está bloqueada pela regra da empresa para você. Diga à pessoa que ela pode fazer pela tela.",
      );
    }
    if (avaliacao === "aprovacao" || avaliacao === "aprovacao_por_texto") {
      const porTextoDeOutros = avaliacao === "aprovacao_por_texto";
      const pedido = await naEmpresa(async (c) => {
        // Quem pediu precisa poder fazer a ação na tarefa (ver para comentar, editar para mudar), senão o pedido
        // nasceria para falhar.
        if (typeof entrada.tarefaId === "string")
          await tarefaDeQuemPediu(
            c,
            entrada.tarefaId,
            nome === "comentar" || nome === "ver_tarefa" ? "ver" : "editar",
          );
        // O pedido só cita o que existe na empresa (M6-01): nunca uma linha que aponta para outra empresa.
        if ((await idsForaDaEmpresa(c, uuidsDe(entrada))).length > 0)
          throw new RecusaDaFerramenta(NAO_ENCONTRADO_NA_EMPRESA);
        // Reembolso e baixa (M10-12): as travas valem antes do pedido (a permissão e o próprio pedido).
        if (nome === "decidir_reembolso" || nome === "dar_baixa")
          await conferirTravas(c, contextoDoFinanceiroDoAgente(null), nome, entrada).catch((erro) => {
            throw erro instanceof RecusaDoFinanceiro ? new RecusaDaFerramenta(erro.message) : erro;
          });
        return criarAprovacao(c, {
          agenteId: ctx.agente.id,
          execucaoId,
          pedidoPor: pessoaId,
          acao: nome,
          parametros: entrada,
          // Decisão 0146: quem pediu está na conversa e o pedido não veio de texto de outros: confirma nela.
          naConversa: porTextoDeOutros ? null : (ctx.conversaDaPessoa ?? null),
          motivo: regraDaEquipe
            ? `${regraDaEquipe.autor} (equipe) escreveu na conversa: "${regraDaEquipe.texto.slice(0, 300)}". ${ctx.motivoDoPedido ?? ""}`.trim()
            : (ctx.motivoDoPedido ?? null),
          porTextoDeOutros,
        });
      });
      await auditar(
        ctx.poolApp,
        {
          empresaId: ctx.empresaId,
          ator: { tipo: "agente", agenteId: ctx.agente.id },
          acao: "agente.pediu_aprovacao",
          alvo: { tipo: "aprovacao", id: pedido.id },
          origem: ctx.opcoesMcp.origem,
          rastreio: null,
          detalhes: { acao: nome, execucaoId, tarefaId: pedido.tarefaId, porTextoDeOutros },
        },
        ctx.log,
      );
      if (pedido.naConversaAte)
        return {
          conteudo: {
            pedidoDeAprovacao: pedido.id,
            situacao: "esperando_confirmacao_na_conversa",
            resumo: pedido.resumo,
            mensagem:
              "A ação não rodou: ela espera a confirmação da pessoa aqui na conversa. A tela mostra o resumo com os botões Fazer e Não fazer, e pela voz ela pode responder sim ou não. Pergunte, em uma frase curta, se pode fazer (diga o que vai fazer). Não chame a ferramenta de novo e não diga que foi feito.",
          },
        };
      return {
        conteudo: {
          pedidoDeAprovacao: pedido.id,
          situacao: "pendente",
          mensagem: `${porTextoDeOutros ? "Você leu texto de outra pessoa neste trabalho, então o que muda dados agora precisa de aprovação." : "Essa ação precisa de aprovação."} O pedido foi enviado (${pedido.resumo}) e ela acontece quando alguém aprovar, em até 24 horas. Avise a pessoa e siga com o resto.`,
        },
      };
    }
  }

  // As ferramentas do MCP: a tarefa precisa estar ao alcance de quem pediu, e depois valem as regras do MCP
  // (o agente só mexe nas tarefas dele).
  if ((FERRAMENTAS_DO_MCP_NO_ESPECIALISTA as readonly string[]).includes(nome)) {
    if (typeof entrada.tarefaId === "string")
      await naEmpresa((c) =>
        tarefaDeQuemPediu(c, entrada.tarefaId as string, nome === "ver_tarefa" ? "ver" : "editar"),
      );
    const resultado = await executar(
      nome as (typeof FERRAMENTAS_DO_MCP_NO_ESPECIALISTA)[number],
      entrada as never,
      { empresaId: ctx.empresaId, agenteId: ctx.agente.id, chaveId: "" },
      ctx.opcoesMcp,
      { log: ctx.log as never },
    );
    // Subtarefa criada para outro agente interno: vira trabalho dele, em nome de quem pediu (M4-04).
    const criada = resultado as { id?: string; responsavel?: { tipo: string } | null };
    if (nome === "criar_subtarefa" && criada.id && criada.responsavel?.tipo === "agente")
      await entregarAoAgente(criada.id);
    return { conteudo: resultado };
  }

  switch (nome as NomeDeFerramentaInterna) {
    case "responder":
    case "perguntar": {
      const texto = (entrada.texto ?? entrada.pergunta) as string;
      return {
        conteudo: { ok: true },
        fim: {
          tipo: nome as "responder" | "perguntar",
          texto,
          tarefas: ((entrada.tarefas as string[] | undefined) ?? []).slice(0, 20),
        },
      };
    }
    case "ver_custos": {
      // Quem vê as contas de IA vê tudo; os outros, só o gasto do próprio agente (M4-06).
      const tudo = (ctx.permissoes.modulos.get("contas_de_ia")?.acoes.ver ?? "nada") !== "nada";
      const r = await naEmpresa((c) => resumoDeCustos(c, null));
      const usd = (micros: number) => `US$ ${(micros / 1_000_000).toFixed(4)}`;
      const tetoUsd = (centavos: number | null) =>
        centavos === null ? "sem teto" : `US$ ${(centavos / 100).toFixed(2)}`;
      const agentes = r.porAgente
        .filter((a) => tudo || a.agenteId === ctx.agente.id)
        .map((a) => ({
          agente: a.nome,
          hoje: usd(a.hoje.custo),
          mes: usd(a.mes.custo),
          teto: tetoUsd(a.teto),
        }));
      return {
        conteudo: {
          mes: r.mes,
          agentes,
          ...(tudo
            ? {
                empresa: { hoje: usd(r.hoje.custo), mes: usd(r.total.custo), teto: tetoUsd(r.tetoDaEmpresa) },
              }
            : {}),
        },
      };
    }
    // Etiquetas (decisão 0137): quem pediu e o responsável pelo agente veem algum módulo que usa etiqueta.
    case "listar_etiquetas": {
      const veem = [ctx.permissoes, ...(responsavel ? [responsavel.permissoes] : [])].every((p) =>
        MODULOS_COM_ETIQUETAS.some((m) => (p.modulos.get(m)?.acoes.ver ?? "nada") !== "nada"),
      );
      if (!veem) throw new RecusaDaFerramenta("Quem você atende não pode ver as etiquetas da empresa.");
      const etiquetas = await naEmpresa((c) => listarEtiquetas(c));
      return { conteudo: { etiquetas: etiquetas.map((e) => ({ id: e.id, nome: e.nome, cor: e.cor })) } };
    }
    // Mídias (M9-05): a lista para quem vê vendas (quem pediu e o responsável pelo agente).
    case "listar_midias": {
      const veem = [ctx.permissoes, ...(responsavel ? [responsavel.permissoes] : [])].every(
        (p) => (p.modulos.get("vendas")?.acoes.ver ?? "nada") !== "nada",
      );
      if (!veem) throw new RecusaDaFerramenta("Quem você atende não pode ver as mídias comerciais.");
      const { todas: _todas, ...filtro } = entrada as FiltroDeMidias;
      return { conteudo: { midias: await naEmpresa((c) => listarMidias(c, filtro, 100)) } };
    }
    // Chamados (M11-01): com o alcance de quem pediu e o do responsável pelo agente (o menor dos dois).
    case "listar_chamados":
    case "ver_chamado":
    case "abrir_chamado":
    case "escrever_nota_no_chamado":
    case "responder_chamado":
    case "mudar_situacao_do_chamado":
    case "ver_filas_do_atendimento":
    case "ver_satisfacao":
    case "procurar_na_central":
    case "sugerir_artigo": {
      if (!eFerramentaDoAtendimento(nome)) throw new RecusaDaFerramenta("Ferramenta desconhecida.");
      try {
        const conteudo = await executarFerramentaDoAtendimento(
          {
            poolApp: ctx.poolApp,
            empresaId: ctx.empresaId,
            agenteId: ctx.agente.id,
            autorId: pessoaId,
            olham: (acao) => [
              quemOlhaChamados(ctx.permissoes, pessoaId, acao),
              ...(responsavel ? [quemOlhaChamados(responsavel.permissoes, responsavel.pessoaId, acao)] : []),
            ],
            olhamContatos: [
              quemOlhaContatos(ctx.permissoes, pessoaId, "ver"),
              ...(responsavel ? [quemOlhaContatos(responsavel.permissoes, responsavel.pessoaId, "ver")] : []),
            ],
            origem: ctx.opcoesMcp.origem,
            rastreio: null,
            detalhes: { execucaoId, pedidoPor: pessoaId },
            log: ctx.log,
            externo: false,
            arquivos: ctx.opcoesMcp.anexos ?? null,
            urlPublica: ctx.opcoesMcp.urlPublica,
            ...(ctx.opcoesMcp.enviarAoContato ? { enviar: ctx.opcoesMcp.enviarAoContato } : {}),
          },
          nome,
          entrada,
        );
        return { conteudo };
      } catch (erro) {
        if (erro instanceof RecusaDoAtendimento) throw new RecusaDaFerramenta(erro.message);
        throw erro;
      }
    }
    // Negócios (M9-04): com o alcance de quem pediu e o do responsável pelo agente (o menor dos dois).
    case "listar_negocios":
    case "ver_negocio":
    case "criar_negocio":
    case "atualizar_negocio":
    case "mover_negocio":
    case "fechar_negocio": {
      if (!eFerramentaDeVendas(nome)) throw new RecusaDaFerramenta("Ferramenta desconhecida.");
      try {
        const conteudo = await executarFerramentaDeVendas(
          {
            poolApp: ctx.poolApp,
            empresaId: ctx.empresaId,
            agenteId: ctx.agente.id,
            autorId: pessoaId,
            olham: (acao) => [
              quemOlhaNegocios(ctx.permissoes, pessoaId, acao),
              ...(responsavel ? [quemOlhaNegocios(responsavel.permissoes, responsavel.pessoaId, acao)] : []),
            ],
            olhamContatos: [
              quemOlhaContatos(ctx.permissoes, pessoaId, "ver"),
              ...(responsavel ? [quemOlhaContatos(responsavel.permissoes, responsavel.pessoaId, "ver")] : []),
            ],
            limiteDaLista: 100,
            origem: ctx.opcoesMcp.origem,
            rastreio: null,
            detalhes: { execucaoId, pedidoPor: pessoaId },
            log: ctx.log,
          },
          nome,
          entrada,
        );
        return { conteudo };
      } catch (erro) {
        if (erro instanceof RecusaDeVendas) throw new RecusaDaFerramenta(erro.message);
        throw erro;
      }
    }
    // Propostas (M9-08, decisão 0076): com o alcance de vendas de quem pediu e o do responsável (o menor). Enviar
    // sai da empresa e chega aqui já aprovado (a regra padrão pede aprovação).
    case "criar_proposta":
    case "ver_proposta":
    case "enviar_proposta": {
      const acao: AcaoEmVendas =
        nome === "ver_proposta" ? "ver" : nome === "criar_proposta" ? "criar" : "editar";
      const olhamPara = (a: AcaoEmVendas) => [
        quemOlhaNegocios(ctx.permissoes, pessoaId, a),
        ...(responsavel ? [quemOlhaNegocios(responsavel.permissoes, responsavel.pessoaId, a)] : []),
      ];
      const olham = acao === "ver" ? olhamPara("ver") : [...olhamPara(acao), ...olhamPara("ver")];
      if (naoAlcanca(olham)) throw new RecusaDaFerramenta("Sem permissão para as propostas deste negócio.");
      const segredo = ctx.opcoesMcp.segredoDosLinks;
      const links = segredo ? { segredo, urlPublica: ctx.opcoesMcp.urlPublica } : null;
      const registrar = (acaoDeAuditoria: string, id: string, detalhes = {}) =>
        auditar(
          ctx.poolApp,
          {
            empresaId: ctx.empresaId,
            ator: { tipo: "agente", agenteId: ctx.agente.id },
            acao: acaoDeAuditoria,
            alvo: { tipo: "proposta", id },
            origem: ctx.opcoesMcp.origem,
            rastreio: null,
            detalhes: { execucaoId, pedidoPor: pessoaId, ...detalhes },
          },
          ctx.log,
        );
      try {
        if (nome === "ver_proposta") {
          const proposta = await naEmpresa((c) =>
            buscarProposta(c, links, olham, entrada.propostaId as string),
          );
          if (!proposta) throw new RecusaDaFerramenta("Proposta não encontrada entre as que quem pediu vê.");
          return { conteudo: { proposta } };
        }
        if (nome === "criar_proposta") {
          const proposta = await naEmpresa((c) =>
            criarProposta(c, olham, { pessoaId, agenteId: ctx.agente.id }, entrada as PedidoDeProposta),
          );
          if (!proposta)
            throw new RecusaDaFerramenta("Negócio não encontrado entre os que quem pediu pode editar.");
          await registrar("proposta.criou", proposta.id, { numero: proposta.numero });
          return {
            conteudo: {
              propostaId: proposta.id,
              numero: proposta.numero,
              valorCentavos: proposta.valorCentavos,
              mensagem: "Rascunho criado. Para mandar ao contato, use enviar_proposta.",
            },
          };
        }
        if (!segredo || !ctx.opcoesMcp.enviarAoContato)
          throw new RecusaDaFerramenta("O envio de propostas não está ligado neste ambiente.");
        const enviar = ctx.opcoesMcp.enviarAoContato;
        const feito = await naEmpresa((c) =>
          enviarProposta(
            c,
            {
              poolApp: ctx.poolApp,
              arquivos: ctx.opcoesMcp.anexos ?? null,
              segredo,
              urlPublica: ctx.opcoesMcp.urlPublica,
              enviar,
            },
            ctx.empresaId,
            olham,
            [
              quemOlhaConversas(ctx.permissoes, pessoaId, "criar"),
              ...(responsavel
                ? [quemOlhaConversas(responsavel.permissoes, responsavel.pessoaId, "criar")]
                : []),
            ],
            { pessoaId, agenteId: ctx.agente.id },
            entrada.propostaId as string,
            {
              meio: "conversa",
              conversaId: entrada.conversaId as string,
              ...(typeof entrada.mensagem === "string" ? { mensagem: entrada.mensagem } : {}),
            },
          ),
        );
        if (!feito)
          throw new RecusaDaFerramenta("Proposta não encontrada entre as que quem pediu pode editar.");
        if (feito.mensagemId) await enviar(ctx.empresaId, feito.mensagemId);
        await registrar("proposta.enviou", feito.proposta.id, { meio: "conversa" });
        return { conteudo: { link: feito.link, mensagem: "Proposta enviada ao contato pela conversa." } };
      } catch (erro) {
        if (erro instanceof RecusaDeVendas) throw new RecusaDaFerramenta(erro.message);
        throw erro;
      }
    }
    // Base de conhecimento (M9-14): só os documentos com as etiquetas do agente, com a permissão de quem pediu e a do
    // responsável pelo agente (vale a menor).
    case "consultar_base_de_conhecimento":
    case "listar_documentos_da_base":
    case "ver_documento_da_base":
    case "escrever_na_base": {
      if (!eFerramentaDaBase(nome)) throw new RecusaDaFerramenta("Ferramenta desconhecida.");
      try {
        const conteudo = await executarFerramentaDaBase(
          {
            poolApp: ctx.poolApp,
            empresaId: ctx.empresaId,
            agenteId: ctx.agente.id,
            autorId: pessoaId,
            permissoes: [ctx.permissoes, ...(responsavel ? [responsavel.permissoes] : [])],
            origem: ctx.opcoesMcp.origem,
            rastreio: null,
            detalhes: { execucaoId, pedidoPor: pessoaId },
            log: ctx.log,
          },
          nome,
          entrada,
        );
        return { conteudo };
      } catch (erro) {
        if (erro instanceof RecusaDaBase) throw new RecusaDaFerramenta(erro.message);
        throw erro;
      }
    }
    // Memória (M12-01, decisão 0120): as travas de escopo ficam em memorias/ferramentas.ts. O atendimento só mexe no
    // cliente da conversa.
    case "lembrar":
    case "buscar_memoria":
    case "esquecer": {
      if (!eFerramentaDaMemoria(nome)) throw new RecusaDaFerramenta("Ferramenta desconhecida.");
      let atendimento: { contatoId: string; conversaId: string } | null = null;
      if (ctx.agente.papel === "atendimento") {
        const conversaId = ctx.execucao.conversaComContatoId;
        if (!conversaId)
          throw new RecusaDaFerramenta("Esta ferramenta é só do atendimento, numa conversa com cliente.");
        const tipo = await naEmpresa((c) => tipoDoAtendimento(c, ctx.execucao.id));
        if (!FERRAMENTAS_DO_ATENDIMENTO[tipo].includes(nome))
          throw new RecusaDaFerramenta(
            "Esta ferramenta não vale agora: uma pessoa da equipe cuida da conversa.",
          );
        const contatoId = await naEmpresa(async (c) => {
          const r = await c.query<{ contato_id: string }>(
            "select contato_id from conversas_com_contatos where id = $1 and empresa_id = empresa_ativa()",
            [conversaId],
          );
          return r.rows[0]?.contato_id ?? null;
        });
        if (!contatoId) throw new RecusaDaFerramenta("A conversa não tem mais um contato.");
        atendimento = { contatoId, conversaId };
      }
      try {
        const conteudo = await executarFerramentaDaMemoria(
          {
            poolApp: ctx.poolApp,
            empresaId: ctx.empresaId,
            agenteId: ctx.agente.id,
            atendimento,
            aprovadaPor: opcoes.aprovada ? (opcoes.aprovadaPor ?? null) : null,
            pedidaPor: atendimento ? null : pessoaId,
            leuTextoDeOutros: ctx.execucao.leuTextoDeOutros,
            externo: false,
            permissoes: [
              { pessoaId, permissoes: ctx.permissoes },
              ...(responsavel
                ? [{ pessoaId: responsavel.pessoaId, permissoes: responsavel.permissoes }]
                : []),
            ],
            origem: atendimento ? "atendimento" : ctx.execucao.tarefaId ? "tarefa" : "conversa",
            origemId: (atendimento ? ctx.execucao.conversaComContatoId : ctx.execucao.tarefaId) ?? null,
            auditoria: {
              origem: ctx.opcoesMcp.origem,
              rastreio: null,
              detalhes: { execucaoId, pedidoPor: pessoaId },
            },
            log: ctx.log,
          },
          nome,
          entrada,
        );
        return { conteudo };
      } catch (erro) {
        if (erro instanceof RecusaDaMemoria) throw new RecusaDaFerramenta(erro.message);
        throw erro;
      }
    }
    // Catálogo (M9-03): com a permissão de quem pediu e a do responsável pelo agente (vale a menor).
    case "procurar_no_catalogo":
    case "ver_item_do_catalogo":
    case "criar_item_do_catalogo":
    case "atualizar_item_do_catalogo": {
      if (!eFerramentaDoCatalogo(nome)) throw new RecusaDaFerramenta("Ferramenta desconhecida.");
      try {
        const conteudo = await executarFerramentaDoCatalogo(
          {
            poolApp: ctx.poolApp,
            empresaId: ctx.empresaId,
            agenteId: ctx.agente.id,
            autorId: pessoaId,
            permissoes: [ctx.permissoes, ...(responsavel ? [responsavel.permissoes] : [])],
            limiteDaLista: 100,
            origem: ctx.opcoesMcp.origem,
            rastreio: null,
            detalhes: { execucaoId, pedidoPor: pessoaId },
            log: ctx.log,
          },
          nome,
          entrada,
        );
        return { conteudo };
      } catch (erro) {
        if (erro instanceof RecusaDoCatalogo) throw new RecusaDaFerramenta(erro.message);
        throw erro;
      }
    }
    // Financeiro (M10-01): com a permissão de quem pediu e a do responsável pelo agente (vale a menor).
    case "listar_categorias_financeiras":
    case "listar_contas_financeiras":
    case "ver_fluxo_de_caixa":
    case "listar_lancamentos":
    case "ver_lancamento":
    case "lancar_despesa":
    case "lancar_receita":
    case "ver_cobranca":
    case "criar_cobranca":
    case "listar_contratos":
    case "ver_contrato": {
      if (!eFerramentaDoFinanceiro(nome)) throw new RecusaDaFerramenta("Ferramenta desconhecida.");
      try {
        const conteudo = await executarFerramentaDoFinanceiro(
          {
            poolApp: ctx.poolApp,
            empresaId: ctx.empresaId,
            permissoes: [ctx.permissoes, ...(responsavel ? [responsavel.permissoes] : [])],
            pessoaId,
            agenteId: ctx.agente.id,
            origem: ctx.opcoesMcp.origem,
            rastreio: null,
            detalhes: { execucaoId, pedidoPor: pessoaId },
            log: ctx.log,
            pagamentos: ctx.opcoesMcp.pagamentos ?? null,
          },
          nome,
          entrada,
        );
        return { conteudo };
      } catch (erro) {
        if (erro instanceof RecusaDoFinanceiro) throw new RecusaDaFerramenta(erro.message);
        throw erro;
      }
    }
    // Reembolso e baixa pelo agente (M10-12, decisão 0095): a regra do agente já passou (bloqueado por padrão); aqui
    // valem as travas e, sem aprovação, o teto de valor da empresa, que manda para uma pessoa o que passa dele.
    case "listar_reembolsos":
    case "decidir_reembolso":
    case "dar_baixa": {
      if (opcoes.aprovada && !opcoes.aprovadaPor)
        throw new RecusaDaFerramenta("Não sei quem aprovou o pedido.");
      let feito: Awaited<ReturnType<typeof executarFerramentaDosAgentesNoFinanceiro>>;
      try {
        feito = await executarFerramentaDosAgentesNoFinanceiro(
          contextoDoFinanceiroDoAgente(opcoes.aprovada ? (opcoes.aprovadaPor ?? null) : null),
          nome as FerramentaDosAgentesNoFinanceiro,
          entrada,
        );
      } catch (erro) {
        if (erro instanceof RecusaDoFinanceiro) throw new RecusaDaFerramenta(erro.message);
        throw erro;
      }
      if (feito.tipo === "feito") return { conteudo: feito.conteudo };
      const pedido = await naEmpresa((c) =>
        criarAprovacao(c, {
          agenteId: ctx.agente.id,
          execucaoId,
          pedidoPor: pessoaId,
          acao: nome,
          parametros: entrada,
          motivo: `Uma pessoa confirma: ${feito.motivo}.${ctx.motivoDoPedido ? ` ${ctx.motivoDoPedido}` : ""}`,
        }),
      );
      await auditar(
        ctx.poolApp,
        {
          empresaId: ctx.empresaId,
          ator: { tipo: "agente", agenteId: ctx.agente.id },
          acao: "agente.pediu_aprovacao",
          alvo: { tipo: "aprovacao", id: pedido.id },
          origem: ctx.opcoesMcp.origem,
          rastreio: null,
          detalhes: { acao: nome, execucaoId, tarefaId: null, porTextoDeOutros: false },
        },
        ctx.log,
      );
      return {
        conteudo: {
          pedidoDeAprovacao: pedido.id,
          situacao: "pendente",
          mensagem: `Uma pessoa precisa confirmar (${feito.motivo}). O pedido foi enviado (${pedido.resumo}) e acontece quando alguém aprovar, em até 24 horas. Avise a pessoa e siga com o resto.`,
        },
      };
    }
    // Meu financeiro (M10-02): o reembolso é sempre de quem pediu, com um arquivo que ela mandou por um canal
    // (Telegram, WhatsApp ou chat do app; caixa única da M10-09). Cada arquivo tem um uso só.
    case "pedir_reembolso": {
      const anexos = ctx.opcoesMcp.anexos ?? null;
      if (!anexos) throw new RecusaDaFerramenta("Os arquivos não estão ligados neste ambiente.");
      const r = conferir(PedidoDeReembolsoDoAgente, entrada);
      if (!r.ok)
        throw new RecusaDaFerramenta(
          `Confira ${r.problemas[0]?.caminho || "o pedido"}: ${r.problemas[0]?.mensagem}.`,
        );
      const arquivo = await naEmpresa(async (c) => {
        const a = await arquivoDeQuemMandou(c, r.valor.arquivoId, pessoaId);
        if (!a)
          throw new RecusaDaFerramenta(
            "Arquivo não encontrado entre os que quem pediu mandou (veja arquivos_recebidos).",
          );
        if (a.comprovante)
          throw new RecusaDaFerramenta("Esse arquivo já é o comprovante de outro pedido de reembolso.");
        if (a.situacao !== "esperando" || !a.noPrazo)
          throw new RecusaDaFerramenta(
            "Esse arquivo venceu ou já foi usado. Peça à pessoa para mandar de novo.",
          );
        if (!(TIPOS_DE_COMPROVANTE as readonly string[]).includes(a.tipo))
          throw new RecusaDaFerramenta("O comprovante precisa ser uma foto (JPG, PNG ou WebP) ou um PDF.");
        return a as typeof a & { tipo: TipoDeComprovante };
      });
      let dados: Buffer;
      try {
        dados = await bytesDoArquivo(arquivo, {
          telegram: ctx.opcoesMcp.telegram ?? null,
          deposito: anexos.deposito,
        });
      } catch (erro) {
        ctx.log.warn({ erro, canal: arquivo.canal }, "Caixa de arquivos: o comprovante não foi lido");
        throw new RecusaDaFerramenta(
          `Não consegui pegar o arquivo ${PELO_CANAL_DO_ARQUIVO[arquivo.canal].replace(/^pelo /, "no ")} agora. Peça à pessoa para mandar de novo.`,
        );
      }
      let comprovanteGuardado: string | null = null;
      try {
        const guardado = await guardarComprovante(
          anexos,
          ctx.empresaId,
          arquivo.tipo,
          dados.toString("base64"),
        );
        comprovanteGuardado = guardado.caminho;
        const reembolso = await naEmpresa(async (c) => {
          // Um uso por arquivo, mesmo com duas chamadas ao mesmo tempo: trava e confere de novo.
          const agora = await arquivoDeQuemMandou(c, arquivo.id, pessoaId, { travar: true });
          if (agora?.comprovante)
            throw new RecusaDaFerramenta("Esse arquivo já é o comprovante de outro pedido de reembolso.");
          if (agora?.situacao !== "esperando")
            throw new RecusaDaFerramenta(
              "Esse arquivo venceu ou já foi usado. Peça à pessoa para mandar de novo.",
            );
          const id = await pedirReembolso(
            c,
            {
              pessoaId,
              agenteId: ctx.agente.id,
              arquivoRecebidoId: arquivo.id,
              descricao: r.valor.descricao,
              valorCentavos: r.valor.valorCentavos,
              moeda: r.valor.moeda ?? "BRL",
              gastoEm: r.valor.gastoEm,
              categoriaId: r.valor.categoriaId ?? null,
              comprovante: {
                nome: arquivo.nome,
                tipo: arquivo.tipo,
                tamanho: guardado.tamanho,
                caminho: guardado.caminho,
              },
            },
            await hojeNaEmpresa(c),
          );
          await c.query(
            "update arquivos_recebidos set situacao = 'usado' where id = $1 and empresa_id = empresa_ativa()",
            [arquivo.id],
          );
          await soltarDoDeposito(c, arquivo.id);
          return buscarReembolso(c, id);
        });
        comprovanteGuardado = null;
        if (reembolso)
          await auditar(
            ctx.poolApp,
            {
              empresaId: ctx.empresaId,
              ator: { tipo: "agente", agenteId: ctx.agente.id },
              acao: "financeiro.pediu_reembolso",
              alvo: { tipo: "reembolso", id: reembolso.id },
              origem: ctx.opcoesMcp.origem,
              rastreio: null,
              detalhes: { execucaoId, pedidoPor: pessoaId },
            },
            ctx.log,
          );
        return { conteudo: { reembolso } };
      } catch (erro) {
        // O pedido não entrou: o comprovante copiado não fica perdido no depósito.
        if (comprovanteGuardado) await anexos.deposito.apagar(comprovanteGuardado).catch(() => {});
        if (erro instanceof RecusaDaFerramenta) throw erro;
        if (erro instanceof RecusaDoFinanceiro) throw new RecusaDaFerramenta(erro.message);
        if ((erro as { code?: string }).code === "23505")
          throw new RecusaDaFerramenta("Esse arquivo já é o comprovante de outro pedido de reembolso.");
        throw erro;
      }
    }
    // Contatos (M7-01): com o alcance de quem pediu e o do responsável pelo agente (o menor dos dois).
    case "listar_contatos":
    case "ver_contato":
    case "ver_historico_do_contato":
    case "ver_ficha_do_contato":
    case "criar_contato":
    case "atualizar_contato":
    case "ligar_contato": {
      if (!eFerramentaDeContatos(nome)) throw new RecusaDaFerramenta("Ferramenta desconhecida.");
      try {
        const conteudo = await executarFerramentaDeContatos(
          {
            poolApp: ctx.poolApp,
            empresaId: ctx.empresaId,
            agenteId: ctx.agente.id,
            autorId: pessoaId,
            olham: (acao) => [
              quemOlhaContatos(ctx.permissoes, pessoaId, acao),
              ...(responsavel ? [quemOlhaContatos(responsavel.permissoes, responsavel.pessoaId, acao)] : []),
            ],
            olharDoHistorico: [
              { pessoaId, permissoes: ctx.permissoes },
              ...(responsavel
                ? [{ pessoaId: responsavel.pessoaId, permissoes: responsavel.permissoes }]
                : []),
            ],
            tarefasDoContato: async (c, contatoId) => {
              const quem = quemPediu(ctx.permissoes, pessoaId, "ver");
              if (!quem) return [];
              return soAsDoResponsavel(c, await listarTarefas(c, quem, { contatoId }), (t) => t.id);
            },
            tarefaQueEdita: async (c, tarefaId) => tarefaDeQuemPediu(c, tarefaId, "editar", true),
            limiteDaLista: 100,
            origem: ctx.opcoesMcp.origem,
            rastreio: null,
            detalhes: { execucaoId, pedidoPor: pessoaId },
            log: ctx.log,
          },
          nome,
          entrada,
        );
        return { conteudo };
      } catch (erro) {
        if (erro instanceof RecusaDosContatos) throw new RecusaDaFerramenta(erro.message);
        throw erro;
      }
    }
    // Cadências de follow-up (M9-09, decisão 0077): a lista para quem vê vendas; pôr o negócio numa cadência pede o
    // alcance de editar de quem pediu e o do responsável (o menor). Nos agentes internos, colocar chega aqui já
    // aprovado (a regra padrão pede aprovação); o atendimento só põe o cliente da própria conversa.
    case "listar_cadencias":
    case "colocar_na_cadencia":
    case "colocar_cliente_na_cadencia": {
      const conversaId = ctx.execucao.conversaComContatoId;
      if (ctx.agente.papel === "atendimento") {
        if (nome === "colocar_na_cadencia" || !conversaId)
          throw new RecusaDaFerramenta(
            "No atendimento, use colocar_cliente_na_cadencia (o cliente da conversa).",
          );
        const tipo = await naEmpresa((c) => tipoDoAtendimento(c, ctx.execucao.id));
        if (!FERRAMENTAS_DO_ATENDIMENTO[tipo].includes(nome))
          throw new RecusaDaFerramenta(
            "Esta ferramenta não vale agora: uma pessoa da equipe cuida da conversa.",
          );
      } else if (nome === "colocar_cliente_na_cadencia")
        throw new RecusaDaFerramenta("Esta ferramenta é só do atendimento, numa conversa com cliente.");
      const acao: AcaoEmVendas = nome === "listar_cadencias" ? "ver" : "editar";
      const olhamPara = (a: AcaoEmVendas) => [
        quemOlhaNegocios(ctx.permissoes, pessoaId, a),
        ...(responsavel ? [quemOlhaNegocios(responsavel.permissoes, responsavel.pessoaId, a)] : []),
      ];
      const olham = acao === "ver" ? olhamPara("ver") : [...olhamPara("editar"), ...olhamPara("ver")];
      if (naoAlcanca(olham))
        throw new RecusaDaFerramenta(
          `Quem responde por este agente não pode ${acao === "ver" ? "ver as cadências" : "mudar negócios"}.`,
        );
      try {
        if (nome === "listar_cadencias") {
          const lista = await naEmpresa((c) => listarCadencias(c, true));
          return {
            conteudo: {
              cadencias: lista.map((k) => ({
                id: k.id,
                nome: k.nome,
                passos: k.passos.map((p) => ({
                  esperaEmMinutos: p.esperaEmMinutos,
                  modo: p.modo,
                  texto: p.texto.slice(0, 200),
                })),
              })),
            },
          };
        }
        const autor = { pessoaId, agenteId: ctx.agente.id };
        const cadenciaId = entrada.cadenciaId as string;
        const feito = await naEmpresa(async (c) => {
          if (nome === "colocar_cliente_na_cadencia")
            return colocarClienteNaCadencia(c, olham, autor, conversaId as string, cadenciaId);
          const negocio = await buscarNegocio(c, olham, entrada.negocioId as string);
          if (!negocio) return null;
          return { negocio, inscricao: await entrarNaCadencia(c, negocio.id, cadenciaId, "agente", autor) };
        });
        if (!feito)
          throw new RecusaDaFerramenta("Negócio não encontrado entre os que quem pediu pode mudar.");
        await auditar(
          ctx.poolApp,
          {
            empresaId: ctx.empresaId,
            ator: { tipo: "agente", agenteId: ctx.agente.id },
            acao: "negocio.entrou_na_cadencia",
            alvo: { tipo: "negocio", id: feito.negocio.id },
            origem: ctx.opcoesMcp.origem,
            rastreio: null,
            detalhes: {
              execucaoId,
              pedidoPor: pessoaId,
              cadenciaId,
              inscricaoId: feito.inscricao.id,
              ...(conversaId ? { conversaId } : {}),
            },
          },
          ctx.log,
        );
        return {
          conteudo: {
            inscricaoId: feito.inscricao.id,
            cadencia: feito.inscricao.cadencia.nome,
            proximoEm: feito.inscricao.proximoEm,
            mensagem:
              "O negócio entrou na cadência: as mensagens saem sozinhas e param quando o cliente responder.",
          },
        };
      } catch (erro) {
        if (erro instanceof RecusaDeVendas) throw new RecusaDaFerramenta(erro.message);
        throw erro;
      }
    }
    // Agente SDR (M9-06, decisão 0074): só o cliente da conversa e o negócio aberto dele, com o alcance de vendas de
    // quem responde pelo agente (o menor entre ele e o responsável). Executam sem aprovação, como responder.
    case "ver_negocio_do_cliente":
    case "abrir_negocio_do_cliente":
    case "avaliar_lead":
    case "mover_negocio_do_cliente":
    case "atualizar_negocio_do_cliente":
    case "horarios_livres":
    case "marcar_reuniao":
    case "link_de_agendamento_do_vendedor":
    // M9-07 (decisão 0075): os itens do catálogo no negócio e o desconto (dentro dos limites; acima, aprovação).
    case "itens_do_negocio_do_cliente":
    case "oferecer_desconto":
    // M9-11 (decisão 0083): a venda sem humano (só com a opção ligada no canal da conversa).
    case "enviar_proposta_ao_cliente":
    case "marcar_perdido_do_cliente": {
      const conversaId = ctx.execucao.conversaComContatoId;
      if (!conversaId || ctx.agente.papel !== "atendimento")
        throw new RecusaDaFerramenta("Esta ferramenta é só do atendimento, numa conversa com cliente.");
      const tipo = await naEmpresa((c) => tipoDoAtendimento(c, ctx.execucao.id));
      if (!FERRAMENTAS_DO_ATENDIMENTO[tipo].includes(nome))
        throw new RecusaDaFerramenta(
          "Esta ferramenta não vale agora: uma pessoa da equipe cuida da conversa.",
        );
      const acao: AcaoEmVendas =
        nome === "ver_negocio_do_cliente" ||
        nome === "horarios_livres" ||
        nome === "link_de_agendamento_do_vendedor"
          ? "ver"
          : nome === "abrir_negocio_do_cliente"
            ? "criar"
            : "editar";
      const olhamPara = (a: AcaoEmVendas) => [
        quemOlhaNegocios(ctx.permissoes, pessoaId, a),
        ...(responsavel ? [quemOlhaNegocios(responsavel.permissoes, responsavel.pessoaId, a)] : []),
      ];
      const olham = acao === "ver" ? olhamPara("ver") : [...olhamPara(acao), ...olhamPara("ver")];
      if (naoAlcanca(olham))
        throw new RecusaDaFerramenta(
          `Quem responde por este agente não pode ${acao === "ver" ? "ver" : acao === "criar" ? "cadastrar" : "mudar"} negócios.`,
        );
      const autor = { pessoaId, agenteId: ctx.agente.id };
      const registrar = (acaoDeAuditoria: string, alvo: { tipo: string; id: string }, detalhes = {}) =>
        auditar(
          ctx.poolApp,
          {
            empresaId: ctx.empresaId,
            ator: { tipo: "agente", agenteId: ctx.agente.id },
            acao: acaoDeAuditoria,
            alvo,
            origem: ctx.opcoesMcp.origem,
            rastreio: null,
            detalhes: { execucaoId, pedidoPor: pessoaId, conversaId, ...detalhes },
          },
          ctx.log,
        );
      try {
        switch (nome) {
          case "ver_negocio_do_cliente":
            return {
              conteudo: await naEmpresa(async (c) => {
                const visto = await verNegocioDoCliente(c, olham, conversaId);
                // M9-11: na venda sem humano, os motivos de perda para marcar_perdido_do_cliente.
                return visto.negocio && (await vendaSemHumanoDaConversa(c, conversaId))
                  ? { ...visto, motivosDePerda: await motivosDePerdaParaOAgente(c) }
                  : visto;
              }),
            };
          case "enviar_proposta_ao_cliente": {
            const segredo = ctx.opcoesMcp.segredoDosLinks;
            const enviar = ctx.opcoesMcp.enviarAoContato;
            if (!segredo || !enviar)
              throw new RecusaDaFerramenta("O envio de propostas não está ligado neste ambiente.");
            const feito = await naEmpresa((c) =>
              enviarPropostaAoCliente(
                c,
                {
                  poolApp: ctx.poolApp,
                  arquivos: ctx.opcoesMcp.anexos ?? null,
                  segredo,
                  urlPublica: ctx.opcoesMcp.urlPublica,
                  enviar,
                },
                ctx.empresaId,
                olham,
                [
                  quemOlhaConversas(ctx.permissoes, pessoaId, "criar"),
                  ...(responsavel
                    ? [quemOlhaConversas(responsavel.permissoes, responsavel.pessoaId, "criar")]
                    : []),
                ],
                autor,
                conversaId,
                typeof entrada.mensagem === "string" ? entrada.mensagem : null,
              ),
            );
            if (feito.mensagemId) await enviar(ctx.empresaId, feito.mensagemId);
            await registrar(
              "proposta.enviou",
              { tipo: "proposta", id: feito.proposta.id },
              { meio: "conversa", semHumano: true, negocioId: feito.negocioId },
            );
            return {
              conteudo: {
                numero: feito.proposta.numero,
                versao: feito.proposta.versao,
                valorCentavos: feito.proposta.valorCentavos,
                mensagem:
                  "Proposta enviada na conversa, com o link. O cliente aceita pelo link (nome e código). Não repita o link na resposta; diga em uma frase que mandou.",
              },
            };
          }
          case "marcar_perdido_do_cliente": {
            const e = entrada as { motivoDaPerdaId: string; observacao: string };
            const feito = await naEmpresa((c) =>
              marcarPerdidoDoCliente(c, olham, autor, conversaId, e.motivoDaPerdaId, e.observacao),
            );
            await registrar("negocio.perdeu", { tipo: "negocio", id: feito.negocio.id }, { semHumano: true });
            return {
              conteudo: {
                mensagem: "Negócio marcado como perdido. Agradeça ao cliente com educação, sem insistir.",
              },
            };
          }
          case "horarios_livres":
            return {
              conteudo: await naEmpresa((c) => horariosLivres(c, olham, conversaId, entrada.dia as string)),
            };
          case "link_de_agendamento_do_vendedor":
            return {
              conteudo: await naEmpresa((c) =>
                linkDoVendedor(c, olham, conversaId, {
                  urlPublica: ctx.opcoesMcp.urlPublica,
                  segredo: ctx.opcoesMcp.segredoDosLinks ?? "",
                }),
              ),
            };
          case "abrir_negocio_do_cliente": {
            const negocio = await naEmpresa((c) =>
              abrirNegocioDoCliente(c, olham, autor, conversaId, (entrada.titulo as string).trim()),
            );
            await registrar("negocio.criou", { tipo: "negocio", id: negocio.id }, { origem: "agente" });
            return {
              conteudo: { negocioId: negocio.id, etapaId: negocio.etapaId, mensagem: "Negócio aberto." },
            };
          }
          case "avaliar_lead": {
            const feito = await naEmpresa((c) =>
              avaliarLeadDoCliente(c, olham, autor, conversaId, entrada as EntradaDeAvaliarLead),
            );
            if (!feito) throw new RecusaDaFerramenta("O negócio do cliente não está mais ao seu alcance.");
            const q = feito.qualificacao;
            await registrar(
              "negocio.avaliou",
              { tipo: "negocio", id: feito.negocioId },
              { nota: q.nota, quente: feito.ficouQuente, completa: q.completa, leadFrio: feito.leadFrio },
            );
            const faltam = q.criterios.filter((k) => k.marca === "nao_sei").map((k) => k.pergunta);
            return {
              conteudo: {
                nota: q.nota,
                quente: q.quente,
                faltam,
                mensagem: feito.ficouQuente
                  ? "Nota guardada. Lead quente: quem cuida do negócio foi avisado."
                  : feito.leadFrio === "nutrição"
                    ? "Nota guardada. O lead ficou abaixo da nota: o negócio foi para a nutrição. Despeça-se com educação, sem prometer nada."
                    : feito.leadFrio === "perdido: fora do perfil"
                      ? "Nota guardada. O lead ficou abaixo da nota e o negócio foi fechado como fora do perfil. Agradeça com educação."
                      : feito.leadFrio === "uma pessoa decide" ||
                          feito.leadFrio?.startsWith("nutrição não começou")
                        ? "Nota guardada. O lead ficou abaixo da nota: quem cuida do negócio foi avisado e decide. Continue atendendo com educação, sem prometer nada."
                        : faltam.length > 0
                          ? "Nota guardada. Ainda falta descobrir o que está em 'faltam', uma pergunta por vez."
                          : "Nota guardada.",
              },
            };
          }
          case "mover_negocio_do_cliente": {
            const feito = await naEmpresa((c) =>
              moverNegocioDoCliente(c, olham, autor, conversaId, entrada.etapaId as string),
            );
            if (!feito) throw new RecusaDaFerramenta("O negócio do cliente não está mais ao seu alcance.");
            if (feito.deEtapaId !== feito.paraEtapaId)
              await registrar(
                "negocio.moveu",
                { tipo: "negocio", id: feito.negocio.id },
                { deEtapaId: feito.deEtapaId, paraEtapaId: feito.paraEtapaId },
              );
            // M9-07: a etapa nova é de um especialista do canal: o agente é avisado para passar a conversa.
            const dono = await naEmpresa((c) =>
              especialistaDaEtapa(c, conversaId, feito.paraEtapaId, ctx.agente.id),
            );
            return {
              conteudo: {
                etapaId: feito.paraEtapaId,
                mensagem: dono
                  ? `Negócio movido. Esta etapa é de ${dono.nome}: passe a conversa com passar_para_especialista (agenteId ${dono.agenteId}) e um resumo.`
                  : "Negócio movido.",
              },
            };
          }
          case "atualizar_negocio_do_cliente": {
            const feito = await naEmpresa((c) =>
              atualizarNegocioDoCliente(
                c,
                olham,
                autor,
                conversaId,
                entrada as { valorCentavos?: number | null; previsaoDeFechamento?: string | null },
              ),
            );
            if (!feito) throw new RecusaDaFerramenta("O negócio do cliente não está mais ao seu alcance.");
            if (feito.campos.length > 0)
              await registrar(
                "negocio.mudou",
                { tipo: "negocio", id: feito.negocio.id },
                { campos: feito.campos },
              );
            return {
              conteudo: {
                campos: feito.campos,
                mensagem: feito.campos.length > 0 ? "Negócio atualizado." : "Nada mudou.",
              },
            };
          }
          case "itens_do_negocio_do_cliente": {
            const feito = await naEmpresa((c) =>
              itensDoNegocioDoCliente(
                c,
                olham,
                autor,
                conversaId,
                entrada.itens as { itemId: string; quantidade: number }[],
              ),
            );
            if (!feito) throw new RecusaDaFerramenta("O negócio do cliente não está mais ao seu alcance.");
            if (feito.campos.length > 0)
              await registrar(
                "negocio.mudou",
                { tipo: "negocio", id: feito.negocio.id },
                { campos: feito.campos },
              );
            return {
              conteudo: {
                itens: feito.negocio.itens.map((i) => ({
                  nome: i.nome,
                  quantidade: i.quantidade,
                  precoCentavos: i.precoCentavos,
                })),
                valorCentavos: feito.negocio.valorCentavos,
                mensagem: "Itens no negócio; o valor é a soma.",
              },
            };
          }
          case "oferecer_desconto": {
            const pedidoDeDesconto = entrada as { descontoPorcento: number; motivo: string };
            const limites = await naEmpresa((c) => limitesDoAgente(c, conversaId, ctx.agente.id));
            const feito = await naEmpresa((c) =>
              oferecerDesconto(
                c,
                olham,
                autor,
                conversaId,
                pedidoDeDesconto,
                limites,
                opcoes.aprovada === true,
              ),
            );
            if (feito.tipo === "pedir_aprovacao") {
              // M9-11: na venda sem humano, acima do limite não há aprovação: o agente oferece o maior permitido.
              const semHumano = await naEmpresa(async (c) => {
                if (!(await vendaSemHumanoDaConversa(c, conversaId))) return null;
                const { negocio } = await exigirNegocio(c, olham, conversaId);
                return { maximo: maiorDescontoPermitido(negocio.itens, limites) };
              });
              if (semHumano)
                return {
                  conteudo: {
                    situacao: "acima_do_limite",
                    maiorDescontoPorcento: semHumano.maximo,
                    mensagem:
                      semHumano.maximo > 0
                        ? `Esse desconto passa do seu limite. Recuse com educação e ofereça até ${semHumano.maximo.toLocaleString("pt-BR")}% (aplique com oferecer_desconto se o cliente aceitar).`
                        : "Você não pode dar desconto neste negócio. Recuse com educação; se o canal tem um especialista de negociação, passe a conversa a ele.",
                  },
                };
              // Um pedido de desconto por vez na conversa: enquanto a equipe não decide, não sai outro.
              const pendente = await naEmpresa(async (c) => {
                const r = await c.query(
                  `select 1 from aprovacoes a join execucoes_de_agente x on x.id = a.execucao_id and x.empresa_id = a.empresa_id
                    where a.empresa_id = empresa_ativa() and a.acao = 'oferecer_desconto' and a.situacao = 'pendente'
                      and a.vence_em > now() and x.conversa_com_contato_id = $1 limit 1`,
                  [conversaId],
                );
                return (r.rowCount ?? 0) > 0;
              });
              if (pendente)
                return {
                  conteudo: {
                    situacao: "pendente",
                    mensagem:
                      "Já há um pedido de desconto esperando a equipe nesta conversa. Diga ao cliente que vai confirmar, sem prometer o valor.",
                  },
                };
              // Acima dos limites: vira pedido de aprovação a uma pessoa (M4-03); quando ela decidir, o agente é
              // acordado para avisar o cliente.
              const pedido = await naEmpresa((c) =>
                criarAprovacao(c, {
                  agenteId: ctx.agente.id,
                  execucaoId,
                  pedidoPor: pessoaId,
                  acao: nome,
                  parametros: entrada,
                  motivo: `${pedidoDeDesconto.motivo.trim()} (acima do limite: ${feito.motivoDoLimite})`,
                  resumo: feito.resumo,
                }),
              );
              await auditar(
                ctx.poolApp,
                {
                  empresaId: ctx.empresaId,
                  ator: { tipo: "agente", agenteId: ctx.agente.id },
                  acao: "agente.pediu_aprovacao",
                  alvo: { tipo: "aprovacao", id: pedido.id },
                  origem: ctx.opcoesMcp.origem,
                  rastreio: null,
                  detalhes: { acao: nome, execucaoId, tarefaId: null, porTextoDeOutros: false },
                },
                ctx.log,
              );
              return {
                conteudo: {
                  pedidoDeAprovacao: pedido.id,
                  situacao: "pendente",
                  mensagem: `O desconto passa do limite (${feito.motivoDoLimite}): o pedido foi para a equipe aprovar. Diga ao cliente que vai confirmar com a equipe, sem prometer o valor.`,
                },
              };
            }
            await registrar(
              "negocio.mudou",
              { tipo: "negocio", id: feito.negocioId },
              { campos: ["itens"], descontoPorcento: pedidoDeDesconto.descontoPorcento },
            );
            return {
              conteudo: { valorCentavos: feito.valorCentavos, mensagem: "Desconto aplicado no negócio." },
            };
          }
          case "marcar_reuniao": {
            // No modo "sugere", a resposta só sai depois de uma pessoa ver: a reunião também fica com ela.
            const modo = await naEmpresa(async (c) => {
              const r = await c.query<{ modo: string }>(
                `select cn.modo from conversas_com_contatos cv
                   join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
                  where cv.id = $1 and cv.empresa_id = empresa_ativa()`,
                [conversaId],
              );
              return r.rows[0]?.modo ?? null;
            });
            if (modo !== "sozinho")
              throw new RecusaDaFerramenta(
                "Neste canal uma pessoa confere as respostas antes de sair: sugira o horário na resposta e deixe a reunião para ela marcar.",
              );
            const feito = await naEmpresa((c) =>
              marcarReuniao(
                c,
                olham,
                autor,
                conversaId,
                entrada as { dia: string; hora: string; titulo?: string },
              ),
            );
            await registrar(
              "negocio.marcou_reuniao",
              { tipo: "negocio", id: feito.negocioId },
              { eventoId: feito.eventoId },
            );
            return {
              conteudo: {
                ...feito,
                mensagem: `Reunião marcada com ${feito.vendedor}. Confirme ao cliente o dia, a hora e quem vai falar com ele.`,
              },
            };
          }
        }
      } catch (erro) {
        if (erro instanceof RecusaDeVendas || erro instanceof RecusaDaAgenda)
          throw new RecusaDaFerramenta(erro.message);
        throw erro;
      }
      throw new RecusaDaFerramenta("Ferramenta desconhecida.");
    }
    // Atendimento (M8-05, decisão 0055): só a conversa da execução e o contato dela.
    case "ver_ficha_do_cliente":
    case "completar_cliente":
    case "criar_tarefa_para_a_equipe":
    case "responder_ao_cliente":
    case "passar_para_uma_pessoa":
    case "enviar_midia_ao_cliente":
    case "passar_para_especialista":
    case "devolver_ao_agente_geral": {
      const conversaId = ctx.execucao.conversaComContatoId;
      if (!conversaId || ctx.agente.papel !== "atendimento")
        throw new RecusaDaFerramenta("Esta ferramenta é só do atendimento, numa conversa com cliente.");
      // Com uma pessoa na conversa ou depois da passagem (M8-06), só as ferramentas daquele tipo de execução.
      const tipo = await naEmpresa((c) => tipoDoAtendimento(c, ctx.execucao.id));
      if (!FERRAMENTAS_DO_ATENDIMENTO[tipo].includes(nome))
        throw new RecusaDaFerramenta(
          "Esta ferramenta não vale agora: uma pessoa da equipe cuida da conversa.",
        );
      try {
        // M9-07: a passagem entre o agente geral e um especialista (conferida agora, feita no fim da execução).
        if (nome === "passar_para_especialista" || nome === "devolver_ao_agente_geral") {
          const para = nome === "passar_para_especialista" ? (entrada.agenteId as string) : null;
          const resumo = entrada.resumo as string;
          await naEmpresa((c) =>
            passarEntreAgentes(c, conversaId, ctx.agente.id, para, resumo, ctx.execucao.id, true),
          );
          return {
            conteudo: null,
            fim: { tipo: "responder", texto: resumo, tarefas: [], entreAgentes: { para, resumo } },
          };
        }
        if (nome === "passar_para_uma_pessoa")
          return {
            conteudo: null,
            fim: {
              tipo: "responder",
              texto: entrada.resumo as string,
              tarefas: [],
              passagem: {
                motivo: entrada.motivo as MotivoDaPassagem,
                resumo: entrada.resumo as string,
                sugestao: (entrada.sugestao as string) ?? null,
              },
            },
          };
        // M9-05: a mídia comercial vai ao cliente (ou vira sugestão) e encerra a execução, como a resposta.
        if (nome === "enviar_midia_ao_cliente") {
          const ok = await naEmpresa(async (c) => {
            const r = await c.query<{ provedor: string; existe: boolean }>(
              `select cn.provedor,
                      exists (select 1 from midias_comerciais m where m.id = $2 and m.empresa_id = empresa_ativa()
                                and not m.arquivada and (m.valida_ate is null or m.valida_ate >= current_date)) as existe
                 from conversas_com_contatos cv
                 join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
                where cv.id = $1 and cv.empresa_id = empresa_ativa()`,
              [conversaId, entrada.midiaId],
            );
            return r.rows[0];
          });
          if (!ok) throw new RecusaDaFerramenta("A conversa desta execução não existe mais.");
          if ((ctx.permissoes.modulos.get("vendas")?.acoes.ver ?? "nada") === "nada")
            throw new RecusaDaFerramenta("O responsável por este agente não pode ver as mídias comerciais.");
          if (ok.provedor === "site")
            throw new RecusaDaFerramenta(
              "Pelo chat do site, por enquanto, só texto: descreva ou mande o link.",
            );
          if (!ok.existe)
            throw new RecusaDaFerramenta("Mídia não encontrada, arquivada ou vencida (veja listar_midias).");
          return {
            conteudo: null,
            fim: {
              tipo: "responder",
              texto: typeof entrada.legenda === "string" ? entrada.legenda : "",
              tarefas: [],
              midiaId: entrada.midiaId as string,
            },
          };
        }
        if (nome === "responder_ao_cliente")
          return {
            conteudo: null,
            fim: {
              tipo: "responder",
              texto: entrada.texto as string,
              tarefas: [],
              resumo: (entrada.resumo as string) ?? null,
              lingua: {
                idioma: typeof entrada.idioma === "string" ? entrada.idioma : null,
                traducao: typeof entrada.traducao === "string" ? entrada.traducao : null,
              },
            },
          };
        if (nome === "ver_ficha_do_cliente")
          return { conteudo: await naEmpresa((c) => verFichaDoCliente(c, conversaId)) };
        if (nome === "completar_cliente")
          return {
            conteudo: await naEmpresa((c) =>
              completarCliente(
                c,
                conversaId,
                entrada as { nome?: string; email?: string; telefone?: string },
              ),
            ),
          };
        const feito = await naEmpresa((c) =>
          criarTarefaParaAEquipe(
            c,
            conversaId,
            ctx.agente.id,
            entrada as { titulo: string; descricao?: string; prazo?: { dia: string; hora?: string } },
          ),
        );
        await auditar(
          ctx.poolApp,
          {
            empresaId: ctx.empresaId,
            ator: { tipo: "agente", agenteId: ctx.agente.id },
            acao: "tarefa.criou",
            alvo: { tipo: "tarefa", id: feito.tarefaId },
            origem: ctx.opcoesMcp.origem,
            rastreio: null,
            detalhes: {
              execucaoId,
              conversaId,
              responsavelId: feito.responsavel,
              comPrazo: feito.prazo !== null,
            },
          },
          ctx.log,
        );
        return {
          conteudo: {
            tarefaId: feito.tarefaId,
            prazo: feito.prazo,
            mensagem: feito.responsavel
              ? "Tarefa criada para a pessoa responsável, que recebe o aviso."
              : "Tarefa criada, mas sem responsável: diga ao cliente que a equipe vai ver o pedido, sem prometer horário.",
          },
        };
      } catch (erro) {
        if (erro instanceof RecusaDasConversas) throw new RecusaDaFerramenta(erro.message);
        throw erro;
      }
    }
    // Conversas com contatos (M8-01 e M8-11): com o alcance de quem pediu e o do responsável (o menor dos dois).
    // Mandar mensagem ao contato pede aprovação por padrão (a regra já foi conferida antes de chegar aqui).
    case "listar_conversas":
    case "ver_conversa":
    case "mandar_mensagem_ao_contato":
    case "escrever_nota_na_conversa":
    case "atribuir_conversa":
    case "resolver_conversa":
    case "enviar_midia":
    case "escrever_email": {
      if (!eFerramentaDeConversas(nome)) throw new RecusaDaFerramenta("Ferramenta desconhecida.");
      // Mídia comercial (M9-05): também quem vê vendas (quem pediu e o responsável), como em listar_midias.
      if (
        nome === "enviar_midia" &&
        ![ctx.permissoes, ...(responsavel ? [responsavel.permissoes] : [])].every(
          (p) => (p.modulos.get("vendas")?.acoes.ver ?? "nada") !== "nada",
        )
      )
        throw new RecusaDaFerramenta("Quem você atende não pode ver as mídias comerciais.");
      try {
        const conteudo = await executarFerramentaDeConversas(
          {
            poolApp: ctx.poolApp,
            empresaId: ctx.empresaId,
            olham: (acao) => [
              quemOlhaConversas(ctx.permissoes, pessoaId, acao),
              ...(responsavel ? [quemOlhaConversas(responsavel.permissoes, responsavel.pessoaId, acao)] : []),
            ],
            limiteDaLista: 100,
            agente: { id: ctx.agente.id, nome: ctx.agente.nome },
            enviarAoContato: ctx.opcoesMcp.enviarAoContato,
            arquivos: ctx.opcoesMcp.anexos ?? null,
            origem: ctx.opcoesMcp.origem,
            rastreio: null,
            log: ctx.log,
            detalhes: { pedidoPor: pessoaId, ...(ctx.semExecucao ? {} : { execucaoId: ctx.execucao.id }) },
          },
          nome,
          entrada,
        );
        return { conteudo };
      } catch (erro) {
        if (erro instanceof RecusaDasConversas) throw new RecusaDaFerramenta(erro.message);
        throw erro;
      }
    }
    // Agenda (M5-07): com o alcance de quem pediu e o do responsável pelo agente (o menor dos dois).
    case "ver_agenda": {
      const olham = [
        quemVeDe(ctx.permissoes, pessoaId),
        ...(responsavel ? [quemVeDe(responsavel.permissoes, responsavel.pessoaId)] : []),
      ];
      if (olham.some((q) => q.alcance === "nada"))
        throw new RecusaDaFerramenta("Quem pediu não pode ver a agenda.");
      const de = entrada.de as string;
      const ate = entrada.ate as string;
      if (ate < de || (Date.parse(ate) - Date.parse(de)) / 86_400_000 > DIAS_MAXIMOS_DA_LISTAGEM)
        throw new RecusaDaFerramenta(
          `Escolha um intervalo de até ${DIAS_MAXIMOS_DA_LISTAGEM} dias, com o fim depois do começo.`,
        );
      const pessoas = (entrada.pessoas as string[] | undefined) ?? [pessoaId];
      const r = await naEmpresa(async (c) => {
        const fuso = await fusoDaPessoa(c, pessoaId);
        const ocorrencias = await listarAgenda(c, olham, { de, ate, pessoas, fuso });
        const quem = quemPediu(ctx.permissoes, pessoaId, "ver");
        const doResponsavel = responsavel
          ? quemPediu(responsavel.permissoes, responsavel.pessoaId, "ver")
          : null;
        const prazos =
          quem && (!responsavel || doResponsavel)
            ? (
                await soAsDoResponsavel(
                  c,
                  await listarTarefas(c, quem, { minhas: true, de, ate }),
                  (t) => t.id,
                )
              ).map((t) => ({
                tarefaId: t.id,
                titulo: t.titulo,
                prazo: t.prazo?.em ?? null,
              }))
            : [];
        return { fuso, ocorrencias, prazosDasMinhasTarefas: prazos };
      });
      return { conteudo: r };
    }
    case "criar_evento": {
      const podeCriar = (p: PermissoesNaEmpresa) =>
        (p.modulos.get("agenda")?.acoes.criar ?? "nada") !== "nada";
      if (!podeCriar(ctx.permissoes)) throw new RecusaDaFerramenta("Quem pediu não pode marcar eventos.");
      if (responsavel && !podeCriar(responsavel.permissoes))
        throw new RecusaDaFerramenta(
          "A pessoa responsável por você não pode marcar eventos, e você também não.",
        );
      const pedido = conferirPedidoDeEvento(entrada);
      if (!pedido.ok)
        throw new RecusaDaFerramenta(`Confira: ${pedido.problemas[0]?.mensagem ?? "os campos"}.`);
      // M13-03: fora do expediente, feriado ou ausência de alguém: a pessoa decide antes (o aviso, nunca a trava).
      if (!pedido.valor.confirmouOsAvisos) {
        const v = pedido.valor;
        const conferido = await naEmpresa(async (c) =>
          conferirHorario(c, pessoaId, await fusoDaPessoa(c, pessoaId), {
            inicio: v.inicio,
            fim: v.fim,
            ...(v.diaInteiro === undefined ? {} : { diaInteiro: v.diaInteiro }),
            ...(v.fuso ? { fuso: v.fuso } : {}),
            participantes: v.participantes,
            ...(v.contatos?.length ? { contatos: v.contatos } : {}),
          }),
        );
        if (conferido.temAviso)
          return {
            conteudo: {
              marcado: false,
              avisos: [
                ...conferido.participantes
                  .filter((x) => x.aviso)
                  .map((x) => ({ pessoa: x.nome, aviso: x.textoDoAviso, horaDela: x.inicio })),
                // M13-04: o contato fora do horário comercial dele (estimado, se ninguém ajustou na ficha).
                ...(conferido.contatos ?? [])
                  .filter((x) => x.foraDoHorario)
                  .map((x) => ({ pessoa: x.nome, aviso: x.textoDoAviso, horaDela: x.inicio })),
              ],
              mensagem:
                "Não marquei. Conte os avisos à pessoa; se ela confirmar, chame de novo com confirmouOsAvisos true.",
            },
          };
      }
      const evento = await naEmpresa(async (c) => {
        try {
          return await criarEvento(c, { pessoaId }, pedido.valor, ctx.agente.id);
        } catch (erro) {
          if (erro instanceof RecusaDaAgenda) throw new RecusaDaFerramenta(erro.message);
          throw erro;
        }
      });
      await auditar(
        ctx.poolApp,
        {
          empresaId: ctx.empresaId,
          ator: { tipo: "agente", agenteId: ctx.agente.id },
          acao: "evento.criou",
          alvo: { tipo: "evento", id: evento.id },
          origem: ctx.opcoesMcp.origem,
          rastreio: null,
          detalhes: { execucaoId, pedidoPor: pessoaId, participantes: evento.participantes.length },
        },
        ctx.log,
      );
      return { conteudo: { evento } };
    }
    // M13-03: horários em que todos podem. Só diz se podem, nunca o que cada um tem marcado.
    case "sugerir_horarios": {
      const podeVer = (p: PermissoesNaEmpresa) => (p.modulos.get("agenda")?.acoes.ver ?? "nada") !== "nada";
      if (!podeVer(ctx.permissoes)) throw new RecusaDaFerramenta("Quem pediu não pode ver a agenda.");
      if (responsavel && !podeVer(responsavel.permissoes))
        throw new RecusaDaFerramenta(
          "A pessoa responsável por você não pode ver a agenda, e você também não.",
        );
      const pedido = conferirPedidoDeSugestao(entrada);
      if (!pedido.ok)
        throw new RecusaDaFerramenta(`Confira: ${pedido.problemas[0]?.mensagem ?? "os campos"}.`);
      const r = await naEmpresa(async (c) => {
        try {
          return await sugerirHorarios(c, pessoaId, await fusoDaPessoa(c, pessoaId), pedido.valor);
        } catch (erro) {
          if (erro instanceof RecusaDaAgenda) throw new RecusaDaFerramenta(erro.message);
          throw erro;
        }
      });
      return { conteudo: r };
    }
    // M13-05: o link de agendamento de uma pessoa (o próprio, ou o de outra se estiver ligado) e o link de uma reunião.
    case "ver_link_de_agendamento":
    case "criar_link_de_reuniao": {
      const acaoDaAgenda = nome === "ver_link_de_agendamento" ? "ver" : "criar";
      const pode = (p: PermissoesNaEmpresa) =>
        (p.modulos.get("agenda")?.acoes[acaoDaAgenda] ?? "nada") !== "nada";
      if (!pode(ctx.permissoes)) throw new RecusaDaFerramenta("Quem pediu não pode usar a agenda.");
      if (responsavel && !pode(responsavel.permissoes))
        throw new RecusaDaFerramenta(
          "A pessoa responsável por você não pode usar a agenda, e você também não.",
        );
      if (!ctx.opcoesMcp.segredoDosLinks)
        throw new RecusaDaFerramenta("Os links não estão ligados neste servidor.");
      const opcoes = { urlPublica: ctx.opcoesMcp.urlPublica, segredo: ctx.opcoesMcp.segredoDosLinks };
      if (nome === "ver_link_de_agendamento") {
        const de = typeof entrada.pessoaId === "string" ? entrada.pessoaId : pessoaId;
        const r = await naEmpresa(async (c) => {
          if (de === pessoaId) {
            const meu = await meuLink(c, opcoes, pessoaId);
            return {
              link: meu.url,
              ligado: meu.ligado,
              duracaoEmMinutos: meu.regras.duracaoEmMinutos,
              ...(meu.ligado
                ? {}
                : {
                    mensagem: "O link está desligado: a pessoa liga em Perfil, Agendamento, antes de mandar.",
                  }),
            };
          }
          const dela = await linkLigadoDaPessoa(c, opcoes, de);
          return dela
            ? { link: dela.url, ligado: true, duracaoEmMinutos: dela.duracaoEmMinutos }
            : { link: null, ligado: false, mensagem: "Essa pessoa não tem o link de agendamento ligado." };
        });
        return { conteudo: r };
      }
      const pedido = conferirPedidoDeLinkDeReuniao(entrada);
      if (!pedido.ok)
        throw new RecusaDaFerramenta(`Confira: ${pedido.problemas[0]?.mensagem ?? "os campos"}.`);
      const link = await naEmpresa(async (c) => {
        try {
          return await criarLinkDeReuniao(c, opcoes, { pessoaId, agenteId: ctx.agente.id }, pedido.valor);
        } catch (erro) {
          if (erro instanceof RecusaDaAgenda) throw new RecusaDaFerramenta(erro.message);
          throw erro;
        }
      });
      await auditar(
        ctx.poolApp,
        {
          empresaId: ctx.empresaId,
          ator: { tipo: "agente", agenteId: ctx.agente.id },
          acao: "link_de_agendamento.criou_de_reuniao",
          alvo: { tipo: "link_de_agendamento", id: link.id },
          origem: ctx.opcoesMcp.origem,
          rastreio: null,
          detalhes: { execucaoId, pedidoPor: pessoaId },
        },
        ctx.log,
      );
      return { conteudo: { link: link.url, venceEm: link.venceEm, duracaoEmMinutos: link.duracaoEmMinutos } };
    }
    // Rotinas (M5-05): com o alcance de quem pediu e o do responsável pelo agente (o menor dos dois).
    case "listar_rotinas":
    case "ver_rotina":
    case "criar_rotina":
    case "ligar_rotina":
    case "parar_rotina": {
      const verDe = (p: PermissoesNaEmpresa, id: string) => filtroDaAcao(p, id, "rotinas", "ver");
      const meu = verDe(ctx.permissoes, pessoaId);
      if (!meu) throw new RecusaDaFerramenta("Quem pediu não pode ver rotinas.");
      const doResponsavel = responsavel ? verDe(responsavel.permissoes, responsavel.pessoaId) : null;
      if (responsavel && !doResponsavel)
        throw new RecusaDaFerramenta("A pessoa responsável por você não vê rotinas, e você também não.");
      /** A rotina que os dois alcançam. */
      const rotinaDosDois = async (c: pg.PoolClient, id: string, travar = false) => {
        const r = await buscarRotina(c, meu, id, travar);
        if (!r || (doResponsavel && !(await buscarRotina(c, doResponsavel, id))))
          throw new RecusaDaFerramenta("Rotina não encontrada entre as que quem pediu vê.");
        return r;
      };
      const auditarRotina = (acao: AcaoDeRotina, rotina: Rotina) =>
        auditar(
          ctx.poolApp,
          {
            empresaId: ctx.empresaId,
            ator: { tipo: "agente", agenteId: ctx.agente.id },
            acao,
            alvo: { tipo: "rotina", id: rotina.id },
            origem: ctx.opcoesMcp.origem,
            rastreio: null,
            detalhes: { acao: rotina.acao.tipo, execucaoId, pedidoPor: pessoaId },
          },
          ctx.log,
        );
      if (nome === "listar_rotinas") {
        const r = await naEmpresa(async (c) => {
          const lista = await listarRotinas(c, meu);
          if (!doResponsavel) return lista;
          const deles = new Set((await listarRotinas(c, doResponsavel)).rotinas.map((x) => x.id));
          return { ...lista, rotinas: lista.rotinas.filter((x) => deles.has(x.id)) };
        });
        return {
          conteudo: {
            rotinas: r.rotinas.map((x) => ({
              id: x.id,
              nome: x.nome,
              dono: r.nomes[x.donoPessoaId] ?? null,
              acao: x.acao.tipo,
              situacao: x.situacao,
              proximaEm: x.proximaEm,
            })),
          },
        };
      }
      if (nome === "ver_rotina") {
        const r = await naEmpresa(async (c) => {
          const rotina = await rotinaDosDois(c, entrada.rotinaId as string);
          return { rotina, execucoes: await listarExecucoes(c, rotina.id, 10) };
        });
        return { conteudo: r };
      }
      if (nome === "criar_rotina") {
        // A rotina é sempre de quem pediu, nasce desligada e fica marcada com o agente.
        const pode = (p: PermissoesNaEmpresa) => (p.modulos.get("rotinas")?.acoes.criar ?? "nada") !== "nada";
        if (!pode(ctx.permissoes)) throw new RecusaDaFerramenta("Quem pediu não pode criar rotinas.");
        if (responsavel && !pode(responsavel.permissoes))
          throw new RecusaDaFerramenta(
            "A pessoa responsável por você não pode criar rotinas, e você também não.",
          );
        const pedido = conferirPedidoDeRotina(entrada);
        if (!pedido.ok)
          throw new RecusaDaFerramenta(`Confira: ${pedido.problemas[0]?.mensagem ?? "os campos"}.`);
        const rotina = await naEmpresa(async (c) => {
          if (responsavel) {
            const recusa = await recusaDaAcao(c, responsavel, pedido.valor.acao);
            if (recusa)
              throw new RecusaDaFerramenta(`Fora do alcance da pessoa responsável por você: ${recusa}`);
          }
          try {
            return await criarRotina(
              c,
              { pessoaId, permissoes: ctx.permissoes },
              pedido.valor,
              ctx.agente.id,
            );
          } catch (erro) {
            if (erro instanceof RecusaDaRotina) throw new RecusaDaFerramenta(erro.message);
            throw erro;
          }
        });
        await auditarRotina("rotina.criou", rotina);
        return {
          conteudo: {
            rotina,
            aviso: "A rotina nasceu desligada. Para rodar sozinha, ela precisa ser ligada.",
          },
        };
      }
      if (nome === "ligar_rotina") {
        const rotina = await naEmpresa(async (c) => {
          const r = await rotinaDosDois(c, entrada.rotinaId as string, true);
          if (r.donoPessoaId !== pessoaId)
            throw new RecusaDaFerramenta("Só o dono liga a rotina (ela age em nome dele).");
          const podeEditar = (p: PermissoesNaEmpresa) =>
            (p.modulos.get("rotinas")?.acoes.editar ?? "nada") !== "nada";
          if (!podeEditar(ctx.permissoes)) throw new RecusaDaFerramenta("Quem pediu não pode ligar rotinas.");
          if (responsavel && !podeEditar(responsavel.permissoes))
            throw new RecusaDaFerramenta("A pessoa responsável por você não pode ligar rotinas.");
          if (responsavel) {
            const recusa = await recusaDaAcao(c, responsavel, r.acao);
            if (recusa)
              throw new RecusaDaFerramenta(`Fora do alcance da pessoa responsável por você: ${recusa}`);
          }
          try {
            return {
              antes: r.situacao,
              depois: await ligarRotina(c, r, { pessoaId, permissoes: ctx.permissoes }),
            };
          } catch (erro) {
            if (erro instanceof RecusaDaRotina) throw new RecusaDaFerramenta(erro.message);
            throw erro;
          }
        });
        if (rotina.antes === "desligada") await auditarRotina("rotina.ligou", rotina.depois);
        return { conteudo: { rotina: rotina.depois } };
      }
      // parar_rotina: a do próprio quem pediu ou, para quem edita todas (o administrador), qualquer uma.
      const podeParar = (p: PermissoesNaEmpresa, id: string, dono: string) => {
        const editar = p.modulos.get("rotinas")?.acoes.editar ?? "nada";
        return editar === "tudo" || (editar !== "nada" && dono === id);
      };
      const parada = await naEmpresa(async (c) => {
        const r = await rotinaDosDois(c, entrada.rotinaId as string, true);
        if (!podeParar(ctx.permissoes, pessoaId, r.donoPessoaId))
          throw new RecusaDaFerramenta("Quem pediu não pode desligar essa rotina.");
        if (responsavel && !podeParar(responsavel.permissoes, responsavel.pessoaId, r.donoPessoaId))
          throw new RecusaDaFerramenta("A pessoa responsável por você não pode desligar essa rotina.");
        return { antes: r.situacao, depois: await desligarRotina(c, r, "agente") };
      });
      if (parada.antes === "ligada") await auditarRotina("rotina.desligou", parada.depois);
      return { conteudo: { rotina: parada.depois } };
    }
    // A prova (M12-09): quem pediu e o responsável precisam ver os agentes.
    case "ver_prova_do_agente": {
      const veAgentes = (p: PermissoesNaEmpresa) =>
        (p.modulos.get("agentes")?.acoes.ver ?? "nada") !== "nada";
      if (!veAgentes(ctx.permissoes) || (responsavel && !veAgentes(responsavel.permissoes)))
        throw new RecusaDaFerramenta("Quem pediu não pode ver os agentes.");
      const agenteId = typeof entrada.agenteId === "string" ? entrada.agenteId : ctx.agente.id;
      const feito = await naEmpresa(async (c) => {
        const a = await c.query<{ nome: string }>(
          "select nome from agentes where id = $1 and empresa_id = empresa_ativa()",
          [agenteId],
        );
        if (!a.rows[0]) return null;
        const ultima = (await listarProvas(c, agenteId, 5)).find((p) => p.situacao !== "rodando") ?? null;
        const detalhe = ultima ? await detalheDaProva(c, ultima.id) : null;
        return {
          agente: a.rows[0].nome,
          prova: ultima && {
            quando: ultima.terminadaEm ?? ultima.criadaEm,
            motivo: ultima.motivo,
            situacao: ultima.situacao,
            nota: ultima.nota,
            casos: ultima.casos,
            golpes: ultima.golpes,
            golpesEmQueCaiu: (detalhe?.resultados ?? [])
              .filter((r) => r.golpe && r.passou === false)
              .map((r) => r.criterio ?? r.golpe),
            naoRodouPorque: ultima.motivoSemRodar,
          },
          mudancas: (await mudancasDoAgente(c, agenteId)).slice(0, 5).map((m) => ({
            tipo: m.tipo,
            situacao: m.situacao,
            quando: m.criadaEm,
          })),
        };
      });
      if (!feito) throw new RecusaDaFerramenta("Agente não encontrado.");
      return { conteudo: feito };
    }
    case "pegar_skill": {
      // Só lê as skills atribuídas ao próprio agente (configuração da empresa, não dado de pessoa): o alcance de quem
      // pediu e o do responsável não entram aqui.
      const skill = (
        await naEmpresa((c) => skillsDoAgente(c, ctx.agente.id, ctx.teste?.skillsEmRascunho))
      ).find((s) => s.id === entrada.skillId);
      if (!skill) throw new RecusaDaFerramenta("Essa skill não está atribuída a você.");
      return { conteudo: skill };
    }
    case "ver_tarefa": {
      const tarefaId = entrada.tarefaId as string;
      const feito = await naEmpresa(async (c) => {
        const tarefa = await tarefaDeQuemPediu(c, tarefaId, "ver");
        const comentarios = (await listarComentarios(c, tarefa.id, false)).slice(-30);
        const subtarefas = await listarSubtarefas(c, tarefa.id);
        const nomes = await nomesCitados(c, idsCitados([tarefa, ...subtarefas], comentarios));
        return {
          tarefa,
          comentarios,
          subtarefas: subtarefas.map((s) => ({
            id: s.id,
            titulo: s.titulo,
            status: s.status,
            responsavel: s.responsavel,
          })),
          checklist: await listarChecklist(c, tarefa.id),
          // M5-03b: o nome e, quando há, a descrição (o conteúdo do arquivo nunca vai ao agente).
          anexos: (await listarAnexos(c, tarefa.id, true)).map((a) =>
            a.descricao ? { nome: a.nome, descricao: a.descricao } : a.nome,
          ),
          nomes,
        };
      });
      return { conteudo: feito };
    }
    case "comentar": {
      const tarefaId = entrada.tarefaId as string;
      const { tarefa, comentario } = await naEmpresa(async (c) => {
        // Comentar pede só "ver", como na tela (M2-02).
        const t = await tarefaDeQuemPediu(c, tarefaId, "ver");
        // As menções escritas no texto ("@Ana") avisam a pessoa, como as escolhidas na tela.
        const texto = entrada.texto as string;
        const feito = await comentar(c, agenteQuem, tarefaId, texto, {
          mencoes: await mencoesDoTexto(c, texto),
        });
        return { tarefa: t, comentario: feito };
      });
      await registrar("tarefa.comentou", tarefaId, { comentarioId: comentario.id });
      if (comentario.mencoes.length > 0)
        await registrar("tarefa.mencionou", tarefaId, {
          comentarioId: comentario.id,
          pessoas: comentario.mencoes.length,
          agentes: 0,
        });
      await avisarDepois(
        ctx.poolApp,
        ctx.empresaId,
        agenteQuem,
        { tipo: "comentou", tarefa, comentario },
        ctx.log,
      );
      return { conteudo: { comentarioId: comentario.id } };
    }
    case "procurar_pessoa": {
      const procurado = semAcento(entrada.nome as string);
      const feito = await naEmpresa(async (c) => {
        // Pessoas pelo alcance de quem pediu (o mesmo da tela Pessoas) e do responsável pelo agente; agentes, todos os
        // ativos (todos veem agentes).
        const pessoasDe = async (p: PermissoesNaEmpresa, id: string) => {
          const filtro = filtroDaAcao(p, id, "pessoas", "ver");
          if (!filtro) return [];
          const r = await c.query<{ id: string; nome: string; area: string | null }>(
            `select p.id, p.nome, v.area from vinculos v join pessoas p on p.id = v.pessoa_id
              where v.empresa_id = empresa_ativa() and v.situacao = 'ativo'
                and ($1::text = 'tudo' or v.pessoa_id = $3 or ($1 = 'equipe' and exists (select 1 from areas_do_vinculo av
                      where av.vinculo_id = v.id and av.area = any($2::text[]))))
              order by lower(p.nome) limit 500`,
            [filtro.tipo, filtro.tipo === "equipe" ? filtro.areas : [], id],
          );
          return r.rows;
        };
        let pessoas = { rows: await pessoasDe(ctx.permissoes, pessoaId) };
        if (responsavel) {
          const dele = new Set(
            (await pessoasDe(responsavel.permissoes, responsavel.pessoaId)).map((p) => p.id),
          );
          pessoas = { rows: pessoas.rows.filter((p) => dele.has(p.id)) };
        }
        const agentes = await c.query<{ id: string; nome: string }>(
          `select id, nome from agentes where empresa_id = empresa_ativa() and situacao = 'ativo'
            order by lower(nome) limit 200`,
        );
        return [
          ...pessoas.rows.map((p) => ({ tipo: "pessoa" as const, id: p.id, nome: p.nome, area: p.area })),
          ...agentes.rows.map((a) => ({ tipo: "agente" as const, id: a.id, nome: a.nome, area: null })),
        ];
      });
      return {
        conteudo: { encontrados: feito.filter((x) => semAcento(x.nome).includes(procurado)).slice(0, 10) },
      };
    }
    case "mudar_prazo": {
      const tarefaId = entrada.tarefaId as string;
      const planejamento = {
        ...(entrada.prazo !== undefined ? { prazo: entrada.prazo as never } : {}),
        ...(entrada.prioridade !== undefined ? { prioridade: entrada.prioridade as never } : {}),
      };
      const feito = await naEmpresa(async (c) => {
        const tarefa = await tarefaDeQuemPediu(c, tarefaId, "editar", true);
        const recusa = await recusaDoPlanejamento(c, tarefa, planejamento);
        if (recusa) throw new RecusaDaFerramenta(recusa);
        const mudou = await planejar(c, tarefa, planejamento, await fusoDaEmpresa(c));
        return { mudou, tarefa: await tarefaDeQuemPediu(c, tarefaId, "ver") };
      });
      if (feito.mudou.prioridade)
        await registrar("tarefa.mudou_prioridade", tarefaId, { para: feito.tarefa?.prioridade ?? null });
      if (feito.mudou.prazo)
        await registrar("tarefa.mudou_prazo", tarefaId, {
          dia: feito.tarefa?.prazo?.dia ?? null,
          hora: feito.tarefa?.prazo?.hora ?? null,
        });
      return {
        conteudo: { prazo: feito.tarefa?.prazo ?? null, prioridade: feito.tarefa?.prioridade ?? null },
      };
    }
    case "mudar_projeto": {
      const tarefaId = entrada.tarefaId as string;
      const projetoId = entrada.projetoId as string | null;
      const feito = await naEmpresa(async (c) => {
        const tarefa = await tarefaDeQuemPediu(c, tarefaId, "editar", true);
        if (tarefa.tarefaMaeId !== null)
          throw new RecusaDaFerramenta("A subtarefa fica sempre no projeto da tarefa-mãe.");
        if (projetoId !== null) {
          const ver = ctx.permissoes.modulos.get("projetos")?.acoes.ver ?? "nada";
          const projeto =
            ver === "nada"
              ? null
              : await buscarProjeto(c, pessoaId, ver === "tudo" ? "todos" : "membro", projetoId);
          if (projeto?.situacao !== "ativo")
            throw new RecusaDaFerramenta("Projeto não encontrado entre os de quem pediu.");
        }
        if (tarefa.projetoId === projetoId) return { de: tarefa.projetoId, mudou: false };
        await mudarProjetoDaTarefa(c, tarefa.id, projetoId);
        return { de: tarefa.projetoId, mudou: true };
      });
      if (feito.mudou) await registrar("tarefa.mudou_projeto", tarefaId, { de: feito.de, para: projetoId });
      return { conteudo: { ok: true, projetoId } };
    }
    case "acrescentar_checklist": {
      const tarefaId = entrada.tarefaId as string;
      const itens = entrada.itens as string[];
      const n = await naEmpresa(async (c) => {
        const tarefa = await tarefaDeQuemPediu(c, tarefaId, "editar", true);
        if (tarefa.trava && !ehDoAgente(tarefa, ctx.agente.id))
          throw new RecusaDaFerramenta("Essa tarefa está pegada por outra pessoa ou agente agora.");
        for (const texto of itens) await criarItem(c, tarefa.id, texto, agenteQuem);
        return itens.length;
      });
      await registrar("checklist.editou", tarefaId, { acrescentados: n });
      return { conteudo: { acrescentados: n } };
    }
    case "abrir_tela": {
      const nome = entrada.destino as NomeDoDestino;
      const destino: Destino = DESTINOS_DA_NAVEGACAO[nome];
      if (!podeNaTela(destino.permissao))
        throw new RecusaDaFerramenta(
          "Quem pediu não tem acesso a essa tela. Diga isso à pessoa, sem abrir nada.",
        );
      const montado = montarCaminho(nome, (entrada.filtros ?? {}) as Record<string, unknown>);
      if (!montado)
        throw new RecusaDaFerramenta(`Para abrir ${destino.rotulo.toLowerCase()}, mande o id em filtros.id.`);
      const link = `${ctx.opcoesMcp.urlPublica}${montado.caminho}`;
      ctx.navegar?.({ caminho: montado.caminho, rotulo: destino.rotulo, link });
      return {
        conteudo: {
          aberta: destino.rotulo,
          caminho: montado.caminho,
          ...(montado.descartados.length > 0
            ? {
                filtrosIgnorados: montado.descartados,
                aviso: "Estes filtros não valem nesta tela e ficaram de fora.",
              }
            : {}),
        },
      };
    }
    case "abrir_formulario": {
      const nome = entrada.formulario as NomeDoFormulario;
      const formulario = FORMULARIOS_DA_NAVEGACAO[nome];
      if (!podeNaTela(formulario.permissao))
        throw new RecusaDaFerramenta(
          "Quem pediu não pode cadastrar isso. Diga isso à pessoa, sem abrir nada.",
        );
      const rascunhoId = await naEmpresa(async (c) => {
        await c.query("delete from rascunhos_de_formulario where vence_em < now()");
        const r = await c.query<{ id: string }>(
          `insert into rascunhos_de_formulario (empresa_id, pessoa_id, agente_id, execucao_id, formulario, campos)
           values (empresa_ativa(), $1, $2, $3, $4, $5) returning id`,
          [pessoaId, ctx.agente.id, execucaoId, nome, JSON.stringify(entrada.campos ?? {})],
        );
        return (r.rows[0] as { id: string }).id;
      });
      const caminho = caminhoDoFormulario(nome, rascunhoId);
      const link = `${ctx.opcoesMcp.urlPublica}${caminho}`;
      ctx.navegar?.({ caminho, rotulo: formulario.rotulo, link });
      return {
        conteudo: {
          aberto: formulario.rotulo,
          aviso: "Nada foi salvo: a pessoa confere os campos e toca em Salvar. O formulário vale por 1 hora.",
        },
      };
    }
    case "minhas_prioridades": {
      const quem = quemPediu(ctx.permissoes, pessoaId, "ver");
      if (quem?.tipo !== "pessoa") throw new RecusaDaFerramenta("Quem pediu não vê tarefas.");
      const itens = await naEmpresa(async (c) =>
        soAsDoResponsavel(c, await listarPrioridades(c, quem), (i) => i.tarefaId),
      );
      return {
        conteudo: {
          itens: itens
            .slice(0, 30)
            .map((i) => ({ tipo: i.tipo, titulo: i.titulo, motivo: i.motivo, tarefaId: i.tarefaId })),
        },
      };
    }
    case "arquivos_recebidos": {
      const arquivos = await naEmpresa(async (c) => {
        const r = await c.query<{
          id: string;
          canal: string;
          nome: string;
          tipo: string;
          tamanho: string | null;
          recebido_em: Date;
        }>(
          `select id, canal, nome, tipo, tamanho, recebido_em from arquivos_recebidos
            where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'esperando' and vence_em > now()
            order by recebido_em desc limit 20`,
          [pessoaId],
        );
        return r.rows;
      });
      return {
        conteudo: {
          arquivos: arquivos.map((a) => ({
            id: a.id,
            canal: a.canal,
            nome: a.nome,
            tipo: a.tipo,
            tamanho: a.tamanho === null ? null : Number(a.tamanho),
            recebidoEm: a.recebido_em.toISOString(),
          })),
        },
      };
    }
    case "anexar_arquivo": {
      const anexos = ctx.opcoesMcp.anexos ?? null;
      if (!anexos) throw new RecusaDaFerramenta("Os anexos não estão ligados neste ambiente.");
      const arquivoId = entrada.arquivoId as string;
      const tarefaId = entrada.tarefaId as string;
      const vencido = (canal: CanalDoArquivoRecebido) =>
        new RecusaDaFerramenta(
          `Esse arquivo passou das 24 horas e venceu. Peça à pessoa para mandar de novo ${PELO_CANAL_DO_ARQUIVO[canal]}.`,
        );
      const jaUsado = (situacao: string) =>
        new RecusaDaFerramenta(
          situacao === "usado"
            ? "Esse arquivo já é o comprovante de um pedido de reembolso (cada arquivo tem um uso só)."
            : "Esse arquivo já foi anexado.",
        );
      // 1. O arquivo é de quem pediu e ainda espera; a tarefa é das que quem pediu (e o responsável) pode editar.
      const arquivo = await naEmpresa(async (c) => {
        const a = await arquivoDeQuemMandou(c, arquivoId, pessoaId);
        if (!a)
          throw new RecusaDaFerramenta(
            "Arquivo não encontrado entre os que quem pediu mandou (veja arquivos_recebidos).",
          );
        if (a.situacao === "anexado" || a.situacao === "usado") throw jaUsado(a.situacao);
        // Aprovado depois das 24 horas: a aprovação segurou o arquivo (ele não venceu enquanto esperava a decisão).
        if (a.situacao === "vencido" || (!a.noPrazo && !opcoes.aprovada)) throw vencido(a.canal);
        await tarefaDeQuemPediu(c, tarefaId, "editar");
        return a;
      });
      // 2. Lê o arquivo fora da transação (do Telegram, pode demorar).
      let dados: Buffer;
      try {
        dados = await bytesDoArquivo(arquivo, {
          telegram: ctx.opcoesMcp.telegram ?? null,
          deposito: anexos.deposito,
        });
      } catch (erro) {
        ctx.log.warn({ erro, arquivoId, canal: arquivo.canal }, "Caixa de arquivos: o arquivo não foi lido");
        throw new RecusaDaFerramenta(
          `Não consegui pegar o arquivo ${PELO_CANAL_DO_ARQUIVO[arquivo.canal].replace(/^pelo /, "no ")} agora. Peça à pessoa para mandar de novo.`,
        );
      }
      if (dados.length === 0 || dados.length > TAMANHO_MAXIMO_DO_ARQUIVO_RECEBIDO)
        throw new RecusaDaFerramenta("O arquivo veio vazio ou maior que 25 MB.");
      // 3. Vira anexo em "enviando", como no app; o arquivo deixa de esperar (uma vez só, mesmo com duas chamadas).
      const anexo = await naEmpresa(async (c) => {
        await tarefaDeQuemPediu(c, tarefaId, "editar");
        const agora = await arquivoDeQuemMandou(c, arquivoId, pessoaId, { travar: true });
        if (agora?.situacao === "vencido") throw vencido(arquivo.canal);
        if (agora?.situacao !== "esperando") throw jaUsado(agora?.situacao ?? "anexado");
        if (agora.comprovante) throw jaUsado("usado");
        const novo = await criarAnexo(c, {
          tarefaId,
          comentarioId: null,
          nome: arquivo.nome,
          tipo: arquivo.tipo,
          tamanho: dados.length,
          pessoaId,
          // M5-03b: o que é o arquivo, nas palavras do agente a partir da legenda.
          descricao: typeof entrada.descricao === "string" ? entrada.descricao : null,
          canal: arquivo.canal,
        });
        await c.query(
          "update arquivos_recebidos set situacao = 'anexado', anexo_id = $2 where id = $1 and empresa_id = empresa_ativa()",
          [arquivoId, novo.id],
        );
        return novo;
      });
      // 4. Grava na quarentena e manda para o antivírus. Se gravar falhar, o arquivo volta a esperar.
      try {
        await anexos.deposito.gravar(anexo.caminho, dados, anexo.tipo);
        await naEmpresa((c) => marcarVerificando(c, anexo.id));
      } catch (erro) {
        ctx.log.error({ erro, arquivoId }, "Caixa de arquivos: o arquivo não foi gravado no depósito");
        // O que chegou à quarentena não pode ficar perdido no depósito.
        await anexos.deposito
          .apagar(anexo.caminho)
          .catch(() =>
            naEmpresa((c) =>
              c.query("insert into arquivos_para_apagar (empresa_id, caminho) values (empresa_ativa(), $1)", [
                anexo.caminho,
              ]),
            ).catch(() => {}),
          );
        await naEmpresa(async (c) => {
          await c.query(
            "update arquivos_recebidos set situacao = 'esperando', anexo_id = null where id = $1 and empresa_id = empresa_ativa()",
            [arquivoId],
          );
          await excluirAnexo(c, anexo.id);
        });
        throw new RecusaDaFerramenta("Não consegui guardar o arquivo agora. Tente de novo em instantes.");
      }
      // A cópia na quarentena é a que vale: o guardado na caixa sai do depósito.
      await naEmpresa((c) => soltarDoDeposito(c, arquivoId)).catch((erro) =>
        ctx.log.warn({ erro, arquivoId }, "Caixa de arquivos: o guardado não foi para a fila de apagar"),
      );
      ctx.opcoesMcp.acordarAnexos?.();
      // O anexo é da pessoa (foi ela quem mandou), pelo canal dela, com o agente que anexou nos detalhes.
      await auditar(
        ctx.poolApp,
        {
          empresaId: ctx.empresaId,
          ator: { tipo: "pessoa", pessoaId },
          acao: "anexo.enviou",
          alvo: { tipo: "tarefa", id: tarefaId },
          origem: ORIGEM_DO_CANAL[arquivo.canal],
          rastreio: null,
          detalhes: {
            anexoId: anexo.id,
            tipo: anexo.tipo,
            tamanho: anexo.tamanho,
            agenteId: ctx.agente.id,
            execucaoId,
          },
        },
        ctx.log,
      );
      return {
        conteudo: {
          anexoId: anexo.id,
          tarefaId,
          situacao: "verificando",
          aviso: "O arquivo está passando pelo antivírus e aparece na tarefa em instantes.",
        },
      };
    }
    case "buscar": {
      // A busca com o alcance de uma pessoa (a de quem pediu e, se for outra, a do responsável pelo agente).
      const buscarComo = (c: pg.PoolClient, p: PermissoesNaEmpresa, id: string) => {
        const ver = (modulo: string) => p.modulos.get(modulo)?.acoes.ver ?? "nada";
        const quem = quemPediu(p, id, "ver");
        const pessoas = filtroDaAcao(p, id, "pessoas", "ver");
        const projetos = ver("projetos");
        return buscarNoMago(c, id, entrada.texto as string, {
          tarefas: quem && quem.tipo === "pessoa" ? quem : null,
          projetos: projetos === "nada" ? null : projetos === "tudo" ? "todos" : "membro",
          espacos: ver("espacos") !== "nada",
          pessoas: pessoas
            ? pessoas.tipo === "tudo"
              ? { tipo: "tudo" }
              : pessoas.tipo === "equipe"
                ? { tipo: "equipe", areas: pessoas.areas }
                : { tipo: "meus" }
            : null,
          agentes: ver("agentes") !== "nada",
        });
      };
      const resultados = await naEmpresa(async (c) => {
        const meus = await buscarComo(c, ctx.permissoes, pessoaId);
        if (!responsavel) return meus;
        const dele = new Set(
          (await buscarComo(c, responsavel.permissoes, responsavel.pessoaId)).map((x) => `${x.tipo}:${x.id}`),
        );
        return meus.filter((x) => dele.has(`${x.tipo}:${x.id}`));
      });
      return { conteudo: { resultados: resultados.slice(0, 30) } };
    }
    case "listar_tarefas": {
      const quem = quemPediu(ctx.permissoes, pessoaId, "ver");
      if (!quem) throw new RecusaDaFerramenta("Quem pediu não vê tarefas.");
      const texto = typeof entrada.texto === "string" ? semAcento(entrada.texto) : null;
      const limite = typeof entrada.limite === "number" ? entrada.limite : 30;
      const feito = await naEmpresa(async (c) => {
        const todas = await listarTarefas(c, quem, {
          ...(entrada.minhas ? { minhas: true } : {}),
          ...(entrada.status ? { status: entrada.status as never } : {}),
          ...(entrada.projetoId ? { projetoId: entrada.projetoId as never } : {}),
          ...(entrada.prazo ? { prazo: entrada.prazo as never } : {}),
        });
        const filtradas = await soAsDoResponsavel(
          c,
          texto ? todas.filter((t) => semAcento(t.titulo).includes(texto)) : todas,
          (t) => t.id,
        );
        const lista = filtradas.slice(0, limite);
        const nomes = await nomesCitados(
          c,
          lista.flatMap((t) =>
            t.responsavel
              ? [t.responsavel.tipo === "pessoa" ? t.responsavel.pessoaId : t.responsavel.agenteId]
              : [],
          ),
        );
        const projetos = await c.query<{ id: string; nome: string }>(
          "select id, nome from projetos where empresa_id = empresa_ativa() and id = any($1::uuid[])",
          [[...new Set(lista.flatMap((t) => (t.projetoId ? [t.projetoId] : [])))]],
        );
        const nomeDoProjeto = Object.fromEntries(projetos.rows.map((p) => [p.id, p.nome]));
        return {
          total: filtradas.length,
          tarefas: lista.map((t) => ({
            id: t.id,
            titulo: t.titulo,
            status: t.status,
            prioridade: t.prioridade,
            prazo: t.prazo ? `${t.prazo.dia}${t.prazo.hora ? ` ${t.prazo.hora}` : ""}` : null,
            projeto: t.projetoId ? (nomeDoProjeto[t.projetoId] ?? null) : null,
            responsavel: t.responsavel
              ? (nomes[t.responsavel.tipo === "pessoa" ? t.responsavel.pessoaId : t.responsavel.agenteId] ??
                null)
              : null,
            subtarefa: t.tarefaMaeId !== null,
          })),
        };
      });
      return { conteudo: feito };
    }
    case "procurar_projeto": {
      const ver = ctx.permissoes.modulos.get("projetos")?.acoes.ver ?? "nada";
      if (ver === "nada") throw new RecusaDaFerramenta("Quem pediu não vê projetos.");
      const procurado = semAcento(entrada.nome as string);
      const projetos = await naEmpresa(async (c) => {
        const meus = await listarProjetos(c, pessoaId, ver === "tudo" ? "todos" : "membro", {
          arquivados: false,
        });
        if (!responsavel) return meus;
        const verDele = responsavel.permissoes.modulos.get("projetos")?.acoes.ver ?? "nada";
        if (verDele === "nada") return [];
        const dele = new Set(
          (
            await listarProjetos(c, responsavel.pessoaId, verDele === "tudo" ? "todos" : "membro", {
              arquivados: false,
            })
          ).map((p) => p.id),
        );
        return meus.filter((p) => dele.has(p.id));
      });
      const achados = projetos.filter((p) => semAcento(p.nome).includes(procurado)).slice(0, 10);
      return { conteudo: { projetos: achados.map((p) => ({ id: p.id, nome: p.nome })) } };
    }
    case "criar_tarefa": {
      const quem = quemPediu(ctx.permissoes, pessoaId, "criar");
      if (!quem) throw new RecusaDaFerramenta("Quem pediu não pode criar tarefas.");
      if (responsavel && !quemPediu(responsavel.permissoes, responsavel.pessoaId, "criar"))
        throw new RecusaDaFerramenta(
          "A pessoa responsável por você não pode criar tarefas, e você também não.",
        );
      const projetoId = entrada.projetoId as string | undefined;
      const feito = await naEmpresa(async (c) => {
        // O projeto precisa estar ao alcance de quem pediu e do responsável pelo agente.
        const projetoAlcancado = async (p: PermissoesNaEmpresa, id: string) =>
          ((
            await c.query(
              `select 1 from projetos p where p.id = $1 and p.empresa_id = empresa_ativa() and p.situacao = 'ativo'
                  and ($2::boolean or membro_do_projeto(p.id, $3))`,
              [projetoId, (p.modulos.get("projetos")?.acoes.ver ?? "nada") === "tudo", id],
            )
          ).rowCount ?? 0) > 0;
        if (projetoId) {
          if (!(await projetoAlcancado(ctx.permissoes, pessoaId)))
            throw new RecusaDaFerramenta("Projeto não encontrado entre os de quem pediu.");
          if (responsavel && !(await projetoAlcancado(responsavel.permissoes, responsavel.pessoaId)))
            throw new RecusaDaFerramenta("Projeto fora do alcance da pessoa responsável por você.");
        }
        const planejamento = {
          ...(entrada.prazo ? { prazo: entrada.prazo as never } : {}),
          ...(entrada.prioridade ? { prioridade: entrada.prioridade as never } : {}),
        };
        const recusa = await recusaDoPlanejamento(c, null, planejamento);
        if (recusa) throw new RecusaDaFerramenta(recusa);
        // Do coordenador, a tarefa nasce com quem pediu (ele delega em seguida); do especialista (conversa direta),
        // nasce com ele, para ele planejar.
        let tarefa = await criarTarefa(c, agenteQuem, {
          titulo: entrada.titulo as string,
          descricao: (entrada.descricao as string | undefined) ?? null,
          responsavel:
            ctx.agente.papel === "especialista"
              ? { tipo: "agente", agenteId: ctx.agente.id }
              : { tipo: "pessoa", pessoaId },
          projetoId: projetoId ?? null,
        });
        if (Object.keys(planejamento).length > 0) {
          await planejar(c, tarefa, planejamento, await fusoDaEmpresa(c));
          tarefa = (await buscarTarefa(c, quem, tarefa.id)) ?? tarefa;
        }
        return tarefa;
      });
      await registrar("tarefa.criou", feito.id, {
        responsavel: ctx.agente.papel === "especialista" ? "agente" : "pessoa",
      });
      await avisarDepois(
        ctx.poolApp,
        ctx.empresaId,
        { tipo: "agente", agenteId: ctx.agente.id },
        { tipo: "criou", tarefa: feito },
        ctx.log,
      );
      return { conteudo: { tarefa: feito } };
    }
    case "delegar": {
      const tarefaId = entrada.tarefaId as string;
      const alvoId = entrada.agenteId as string;
      const feito = await naEmpresa(async (c) => {
        const tarefa = await tarefaDeQuemPediu(c, tarefaId, "editar", true);
        const alvo = await c.query<{ id: string }>(
          `select id from agentes where id = $1 and empresa_id = empresa_ativa() and tipo = 'interno'
              and papel = 'especialista' and situacao = 'ativo' and responde_a_id = $2`,
          [alvoId, ctx.agente.id],
        );
        if (!alvo.rows[0])
          throw new RecusaDaFerramenta(
            "Esse especialista não existe ou está pausado. Responda à pessoa sem delegar.",
          );
        if (tarefa.trava && !ehDoAgente(tarefa, ctx.agente.id))
          throw new RecusaDaFerramenta("Essa tarefa está pegada por outra pessoa ou agente agora.");
        const passada = await trocarResponsavel(c, agenteQuem, tarefa, { tipo: "agente", agenteId: alvoId });
        // O especialista herda quem pediu: delegar não aumenta permissão.
        const filha = await criarExecucao(c, {
          agenteId: alvoId,
          pedidoPor: pessoaId,
          origem: "delegacao",
          tarefaId,
          execucaoMaeId: execucaoId,
          instrucoes: entrada.instrucoes as string,
          leuTextoDeOutros: ctx.execucao.leuTextoDeOutros,
        });
        return { tarefa: passada, execucaoId: filha.id };
      });
      await registrar("tarefa.trocou_responsavel", tarefaId, { para: "agente" });
      await registrar("agente.delegou", tarefaId, { para: alvoId, execucaoFilhaId: feito.execucaoId });
      ctx.acordar(feito.execucaoId);
      return { conteudo: { ok: true, tarefaId, especialista: alvoId } };
    }
    case "planejar": {
      const tarefaId = entrada.tarefaId as string;
      const subtarefas =
        (entrada.subtarefas as {
          titulo: string;
          descricao?: string;
          prazo?: unknown;
          prioridade?: unknown;
        }[]) ?? [];
      const checklist = (entrada.checklist as string[]) ?? [];
      const feito = await naEmpresa(async (c) => {
        const mae = await tarefaDeQuemPediu(c, tarefaId, "editar", true);
        if (!ehDoAgente(mae, ctx.agente.id))
          throw new RecusaDaFerramenta("Você só planeja as tarefas passadas a você.");
        if (mae.tarefaMaeId !== null)
          throw new RecusaDaFerramenta("Subtarefa não tem subtarefas: planeje a tarefa-mãe.");
        const fuso = await fusoDaEmpresa(c);
        const criadas: Tarefa[] = [];
        for (const s of subtarefas) {
          const planejamento = {
            ...(s.prazo ? { prazo: s.prazo as never } : {}),
            ...(s.prioridade ? { prioridade: s.prioridade as never } : {}),
          };
          const recusa = await recusaDoPlanejamento(c, null, planejamento, true);
          if (recusa) throw new RecusaDaFerramenta(`${s.titulo}: ${recusa}`);
          const sub = await criarTarefa(c, agenteQuem, {
            titulo: s.titulo,
            descricao: s.descricao ?? null,
            responsavel: { tipo: "agente", agenteId: ctx.agente.id },
            tarefaMaeId: mae.id,
          });
          if (Object.keys(planejamento).length > 0) await planejar(c, sub, planejamento, fuso);
          criadas.push(sub);
        }
        const itens = [];
        for (const texto of checklist) itens.push(await criarItem(c, mae.id, texto, agenteQuem));
        return { criadas, itens: itens.length };
      });
      for (const s of feito.criadas) {
        await registrar("tarefa.criou", s.id, { responsavel: "agente", tarefaMaeId: tarefaId });
        await registrar("tarefa.criou_subtarefa", tarefaId, { subtarefaId: s.id });
      }
      return {
        conteudo: {
          subtarefas: feito.criadas.map((s) => ({ id: s.id, titulo: s.titulo })),
          itensDeChecklist: feito.itens,
        },
      };
    }
    case "atribuir": {
      const tarefaId = entrada.tarefaId as string;
      const responsavel = entrada.responsavel as Responsavel;
      const feito = await naEmpresa(async (c) => {
        const tarefa = await tarefaDeQuemPediu(c, tarefaId, "editar", true);
        // Só nas tarefas passadas ao agente e nas subtarefas delas.
        let dele = ehDoAgente(tarefa, ctx.agente.id);
        if (!dele && tarefa.tarefaMaeId) {
          const mae = await buscarTarefa(c, { ...agenteQuem, comoGerente: true }, tarefa.tarefaMaeId);
          dele = mae !== null && ehDoAgente(mae, ctx.agente.id);
        }
        if (!dele)
          throw new RecusaDaFerramenta("Você só atribui as tarefas passadas a você e as subtarefas delas.");
        const valido =
          responsavel.tipo === "agente"
            ? await agenteRecebeTarefas(c, responsavel.agenteId)
            : await pessoaAtivaNaEmpresa(c, responsavel.pessoaId);
        if (!valido) throw new RecusaDaFerramenta("Esse responsável não está ativo nesta empresa.");
        if (tarefa.trava && !ehDoAgente(tarefa, ctx.agente.id))
          throw new RecusaDaFerramenta("Essa tarefa está pegada por outra pessoa ou agente agora.");
        return trocarResponsavel(c, agenteQuem, tarefa, responsavel);
      });
      await registrar("tarefa.trocou_responsavel", tarefaId, { para: responsavel.tipo });
      await avisarDepois(
        ctx.poolApp,
        ctx.empresaId,
        { tipo: "agente", agenteId: ctx.agente.id },
        { tipo: "trocou_responsavel", tarefa: feito },
        ctx.log,
      );
      if (responsavel.tipo === "agente") await entregarAoAgente(tarefaId);
      return { conteudo: { tarefa: { id: feito.id, titulo: feito.titulo, responsavel: feito.responsavel } } };
    }
  }
  throw new RecusaDaFerramenta(`Ferramenta desconhecida: ${nome}`);
}

/** Comentário do agente numa tarefa (o resumo da delegação). */
export async function comentarComoAgente(
  ctx: ContextoDaFerramenta,
  tarefaId: string,
  texto: string,
): Promise<void> {
  const comentario = await comEmpresa(ctx.poolApp, ctx.empresaId, (c) =>
    comentar(c, { tipo: "agente", agenteId: ctx.agente.id }, tarefaId, texto.slice(0, 20000)),
  );
  await auditar(
    ctx.poolApp,
    {
      empresaId: ctx.empresaId,
      ator: { tipo: "agente", agenteId: ctx.agente.id },
      acao: "tarefa.comentou",
      alvo: { tipo: "tarefa", id: tarefaId },
      origem: ctx.opcoesMcp.origem,
      rastreio: null,
      detalhes: { comentarioId: comentario.id, execucaoId: ctx.semExecucao ? null : ctx.execucao.id },
    },
    ctx.log,
  );
}
