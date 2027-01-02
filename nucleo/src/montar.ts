/**
 * Monta a API inteira (rotas e trabalhos da fila) sem ligar nada: o iniciar.ts liga a fila, os trabalhos e a porta.
 * Separado do iniciar.ts para os testes montarem a mesma API de verdade, com todas as rotas (M6-01: o teste de
 * vazamento percorre todas elas), trocando só o que fala com fora (Telegram, modelos e provedores de IA).
 */

import { PROVEDOR_GOOGLE_AGENDA } from "@mago-os/contratos";
import { symmetricDecrypt } from "better-auth/crypto";
import type { FastifyInstance, RouteOptions } from "fastify";
import type { PgBoss } from "pg-boss";
import { carteiroDoLog, carteiroResend } from "./acesso/carteiro.ts";
import { apagarLimitesAntigos } from "./acesso/limite-de-pedidos.ts";
import { criarLogin, type criarPoolDoLogin } from "./acesso/login.ts";
import { registrarRotasDoLogin } from "./acesso/rotas.ts";
import {
  cuidarDosAlertasDaAgenda,
  cuidarDosLembretesAosContatos,
  registrarRotasDaAgenda,
  registrarRotasDoAgendamento,
  registrarRotasDoConvitePublico,
  registrarRotasDoExpediente,
} from "./agenda/index.ts";
import { verificarAgentesVivos } from "./agentes/chaves.ts";
import { registrarRotasDoAgente, registrarRotasDosAgentes } from "./agentes/rotas.ts";
import { registrarRotasDaParada, registrarRotasDaParadaDaPlataforma } from "./agentes/rotas-da-parada.ts";
import {
  acompanharProvas,
  apagarPassosAntigos,
  type OpcoesDoMotor,
  registrarRotasDaConversa,
  registrarRotasDasAprovacoes,
  registrarRotasDasProvas,
  registrarRotasDosLimites,
  registrarRotasDosPassos,
  registrarRotasDosTestes,
  rodarExecucao,
  rodarProvasSemanais,
  verificarAprovacoesVencidas,
  verificarExecucoesEsquecidas,
} from "./agentes-internos/index.ts";
import { antivirusDeTeste, criarClamav } from "./anexos/antivirus.ts";
import {
  criarDepositoEmDisco,
  criarDepositoS3,
  type DepositoEmDisco,
  regiaoDoEndpoint,
} from "./anexos/deposito.ts";
import { registrarDepositoLocal, registrarRotasDosAnexos } from "./anexos/index.ts";
import { cuidarDosAnexos, espacoTotal, type ServicosDosAnexos } from "./anexos/servico.ts";
import { avisarChavesVencendo, registrarApiPublica } from "./api-publica/index.ts";
import { avisarPrazosDosChamados } from "./atendimento/filas.ts";
import { registrarRotasDoAtendimento } from "./atendimento/rotas.ts";
import { registrarRotasDaCentral } from "./atendimento/rotas-da-central.ts";
import { registrarRotasDoSuporte } from "./atendimento/rotas-do-suporte.ts";
import { cuidarDasPesquisas } from "./atendimento/satisfacao.ts";
import { fecharChamadosResolvidos } from "./atendimento/servico.ts";
import { triarChamados } from "./atendimento/triagem.ts";
import { registrarRotasDasAvaliacoes } from "./avaliacoes/rotas.ts";
import { registrarRotasDosAvisos } from "./avisos/index.ts";
import { enviadorWebPush, enviarPushPendentes, verificarPrazos } from "./avisos/notificacoes.ts";
import type { criarBanco } from "./banco.ts";
import { registrarRotaDaBusca } from "./busca/index.ts";
import { registrarRotasDoCatalogo } from "./catalogo/rotas.ts";
import type { Config } from "./config.ts";
import { registrarRotasDaBase } from "./conhecimento/rotas.ts";
import { registrarRotasDaConta } from "./conta/rotas.ts";
import { registrarRotasDasContas } from "./contas/rotas.ts";
import { rodarPeloClaudeCode, testarPeloClaudeCode } from "./contas-de-ia/claude-code.ts";
import { criarCofre } from "./contas-de-ia/cofre.ts";
import { modelosDeVerdade } from "./contas-de-ia/conversa.ts";
import { provedoresDeVerdade } from "./contas-de-ia/provedores.ts";
import { registrarRotasDasContasDeIa } from "./contas-de-ia/rotas.ts";
import { registrarRotasDaVozDoAgente } from "./contas-de-ia/rotas-da-voz.ts";
import { type Transcritor, transcritorDeVerdade } from "./contas-de-ia/transcricao.ts";
import { type Falador, faladorDeVerdade } from "./contas-de-ia/voz.ts";
import { registrarRotasDosContatos } from "./contatos/rotas.ts";
import { cuidarDosVisitantesVencidos, registrarRotasDoBalao } from "./conversas/balao.ts";
import { registrarRotasDaCaixa } from "./conversas/caixa.ts";
import { registrarRotasDosCanais, tratarAvisoDaEvolution } from "./conversas/canais.ts";
import { cuidarDoPrazoDosArquivos, enviarPendente, registrarRotasDoEnvio } from "./conversas/envio.ts";
import { type ClienteDaEvolution, criarClienteDaEvolution } from "./conversas/evolution.ts";
import { cuidarDasPassagensVencidas } from "./conversas/passagem.ts";
import { registrarRotasDasReacoes } from "./conversas/reacoes.ts";
import { registrarRotasDasConversas } from "./conversas/rotas.ts";
import { transcreverMensagem } from "./conversas/transcricao.ts";
import { registrarRotasDosConvites } from "./convites/rotas.ts";
import { registrarRotasDosCustos } from "./custos/index.ts";
import { registrarRotasDosDadosDaEmpresa } from "./dados-da-empresa/index.ts";
import { registrarRotasDaMarca } from "./dados-da-empresa/marca.ts";
import { type ClienteDeEmail, clienteDeEmail } from "./email/cliente.ts";
import { enviarEmailPendente } from "./email/enviar.ts";
import { comecarLeituras, lerCaixasDeEmail } from "./email/ler.ts";
import { ehProvedorDeEmail, provedoresDeEmail, type ResolverMx } from "./email/provedores.ts";
import { registrarRotasDoEmail } from "./email/rotas.ts";
import { comEmpresa } from "./empresa.ts";
import { registrarRotasDasEtiquetas } from "./etiquetas/rotas.ts";
import { registrarRotasDosAgentesNoFinanceiro } from "./financeiro/agentes.ts";
import { conferirContasDePagamentos } from "./financeiro/baixa-automatica.ts";
import { enviarEmailsAosContatos } from "./financeiro/emails.ts";
import { conectoresDeVerdade, type FabricaDeConectores } from "./financeiro/pagamentos.ts";
import { cuidarDaReguaDeCobranca } from "./financeiro/regua.ts";
import { registrarRotasDoFinanceiro } from "./financeiro/rotas.ts";
import { registrarRotasDaRegua } from "./financeiro/rotas-da-regua.ts";
import { registrarRotasDasCobrancas } from "./financeiro/rotas-das-cobrancas.ts";
import { registrarRotasDoFluxo } from "./financeiro/rotas-do-fluxo.ts";
import { registrarRotasDosContratos } from "./financeiro/rotas-dos-contratos.ts";
import { registrarRotasDosLancamentos } from "./financeiro/rotas-dos-lancamentos.ts";
import { registrarRotasDosPagamentos } from "./financeiro/rotas-dos-pagamentos.ts";
import { registrarRotasDosReembolsos } from "./financeiro/rotas-dos-reembolsos.ts";
import {
  avisarFimDosContratos,
  avisarVencimentos,
  gerarContratos,
  gerarRepeticoes,
} from "./financeiro/rotina.ts";
import { registrarRotasDaImportacao } from "./importacao/rotas.ts";
import { registrarRotasDasInstrucoes } from "./instrucoes/index.ts";
import {
  agendasQueDependem,
  type CamadaDoProvedor,
  criarProvedores,
  cuidarDasAgendas,
  cuidarDasIntegracoes,
  cuidarDosCanais,
  lerAgendasDasPessoas,
  ligarAgendaDaConta,
  type OpcoesDasIntegracoes,
  provedorGoogleAgenda,
  registrarAvisoDoGoogle,
  registrarRotasDasAgendas,
  registrarRotasDasIntegracoes,
} from "./integracoes/index.ts";
import { registrarRotasDosLayouts } from "./layouts/index.ts";
import { registrarServidorMcp } from "./mcp/index.ts";
import { conferirMemorias } from "./memorias/conferencia.ts";
import { resumirMemorias } from "./memorias/resumo.ts";
import { registrarRotasDaMemoria } from "./memorias/rotas.ts";
import { catalogoDeModulos } from "./permissoes/modulos.ts";
import {
  registrarRotaDaAuditoria,
  registrarRotasDePermissoes,
  registrarRotasDoAdministrador,
} from "./permissoes/rotas.ts";
import { criarVerificador } from "./permissoes/verificar.ts";
import { avisarEntregasSemResposta } from "./portal/projetos.ts";
import { registrarRotasDoPortal } from "./portal/rotas.ts";
import { registrarRotasDosProjetos } from "./projetos/rotas.ts";
import { continuarRastreio, levarRastreio, type RastreioLevado } from "./rastreio-dos-trabalhos.ts";
import { aprenderComOsNegocios } from "./relacionamento/aprendizado.ts";
import { criarEpisodios } from "./relacionamento/episodios.ts";
import { extrairFatos } from "./relacionamento/extracao.ts";
import { refazerFichas } from "./relacionamento/ficha.ts";
import { ligarIndicios } from "./relacionamento/indicios.ts";
import { manterMemorias } from "./relacionamento/manutencao.ts";
import { resumirConversasLongas } from "./relacionamento/resumo.ts";
import {
  cuidarDaExecucao,
  cuidarDasRotinas,
  type OpcoesDoMotorDasRotinas,
  registrarRotasDasRotinas,
} from "./rotinas/index.ts";
import { criarServidor } from "./servidor.ts";
import { registrarRotasDasTarefas } from "./tarefas/rotas.ts";
import { cuidarDasAprovacoesNoTelegram } from "./telegram/aprovacoes.ts";
import { criarAutenticador } from "./telegram/autenticador.ts";
import { carteiroDoTelegram as carteiroDeVerdadeDoTelegram } from "./telegram/carteiro.ts";
import {
  digitandoNoTelegram,
  entregarNoTelegram,
  entregarPendentesNoTelegram,
  type OpcoesDaConversaPeloTelegram,
} from "./telegram/conversa.ts";
import { type BotLigado, registrarRotasDoTelegram } from "./telegram/rotas.ts";
import { COMANDOS_LIGADOS, type OpcoesDoTelegram, tratarAtualizacao } from "./telegram/servico.ts";
import { registrarTempoReal } from "./tempo-real/index.ts";
import { cuidarDasCadencias } from "./vendas/cadencias.ts";
import { avisarMidiasVencendo, registrarRotasDasMidias } from "./vendas/midias.ts";
import { codigoDoLink } from "./vendas/propostas.ts";
import { registrarRotasDeVendas } from "./vendas/rotas.ts";
import { registrarRotasDaQualificacao } from "./vendas/rotas-da-qualificacao.ts";
import { registrarRotasDasCadencias } from "./vendas/rotas-das-cadencias.ts";
import { registrarRotasDasPropostas } from "./vendas/rotas-das-propostas.ts";
import { registrarRotasDosTimes } from "./vendas/rotas-dos-times.ts";
import { cuidarDosResumosSemHumano } from "./vendas/venda-sem-humano.ts";
import { definirVetorizador, vetorizadorPorHttp } from "./vetores/cliente.ts";
import { vetorizarPendentes } from "./vetores/rotina.ts";
import { type VozEmTempoReal, vozEmTempoRealDeVerdade } from "./voz-em-tempo-real/provedores.ts";
import { registrarRotasDaVozEmTempoReal } from "./voz-em-tempo-real/rotas.ts";
import {
  cuidarDosWebhooks,
  type Enviar,
  type OpcoesDaEntrega,
  registrarRotasDosWebhooks,
} from "./webhooks/index.ts";
import { type CarteiroDaMeta, carteiroDaMeta } from "./whatsapp/carteiro.ts";
import {
  cuidarDasAprovacoesNoWhatsapp,
  entregarNoWhatsapp,
  entregarPendentesNoWhatsapp,
} from "./whatsapp/entrega.ts";
import { carteiroDoNumeroDaEquipe, receberDaEquipeNaEvolution } from "./whatsapp/numero-da-equipe.ts";
import { type MetaLigada, registrarRotasDoWhatsapp } from "./whatsapp/rotas.ts";
import { type OpcoesDoWhatsapp, tratarAvisoDaMeta } from "./whatsapp/servico.ts";

/** Fila da verificação de agente vivo (a cada minuto). */
const FILA_AGENTES_VIVOS = "agentes-vivos";
const FILA_NOTIFICACOES = "notificacoes";
const FILA_EMAILS_AOS_CONTATOS = "emails-aos-contatos";
/** Execuções dos agentes internos (M4-02): uma por trabalho, chegam na hora em que a pessoa manda a mensagem. */
const FILA_AGENTES_INTERNOS = "agentes-internos";
const FILA_EXECUCOES_ESQUECIDAS = "agentes-internos-esquecidas";
const FILA_APROVACOES_VENCIDAS = "aprovacoes-vencidas";
/** Rotinas (M5-05): a cada minuto, as que chegaram na hora e as execuções a acompanhar. */
const FILA_ROTINAS = "rotinas";
/** Agenda (M5-07): a cada minuto, os alertas dos eventos. */
const FILA_AGENDA = "agenda";
const FILA_PASSOS_ANTIGOS = "passos-antigos";
const FILA_LIMITES_ANTIGOS = "limites-antigos";
/** Fila dos anexos (M3-08): antivírus, envios parados e arquivos para apagar. A cada minuto, e na hora do envio. */
const FILA_ANEXOS = "anexos";
/** Aviso de espaço dos anexos (conta gratuita do Backblaze): uma vez por dia. */
const FILA_ESPACO = "anexos-espaco";
const LIMITE_DE_AVISO_DO_ESPACO = 5 * 1024 * 1024 * 1024;
/** Mensagens do Telegram (M5-01): o webhook responde na hora e a mensagem é tratada aqui. */
const FILA_TELEGRAM = "telegram";
/** Os avisos da Evolution (M8-02): número conectou ou caiu; depois, as mensagens (M8-03). */
const FILA_EVOLUTION = "evolution";
/** As mensagens que saem pela Evolution (M8-03), com o ritmo do número. */
const FILA_EVOLUTION_ENVIOS = "evolution-envios";
/** O prazo de 180 dias dos arquivos das conversas (M8-03), uma vez por dia. */
const FILA_PRAZO_DAS_CONVERSAS = "conversas-prazo";
/** O prazo para assumir a conversa que o agente passou para a equipe (M8-06), a cada minuto. */
const FILA_PASSAGENS_DAS_CONVERSAS = "conversas-passagens";
/** As cadências de follow-up (M9-09): a cada minuto, quem respondeu para e o passo da vez sai. */
const FILA_CADENCIAS = "vendas-cadencias";
const FILA_RESUMO_SEM_HUMANO = "vendas-resumo-sem-humano";
/** O balão do site (M8-07): os visitantes vencidos, os pedidos antigos e as conversas sem contato de 90 dias. */
const FILA_VISITANTES_DO_SITE = "balao-visitantes";
/** A transcrição dos áudios das conversas (M8-08): na chegada e no "transcrever de novo". */
const FILA_TRANSCRICAO = "conversas-transcricao";
/** O WhatsApp da plataforma (M8-09): os avisos da Meta, e a verificação a cada minuto do que vai por lá. */
const FILA_WHATSAPP = "whatsapp";
const FILA_WHATSAPP_ENTREGAS = "whatsapp-entregas";
const FILA_TELEGRAM_ENTREGAS = "telegram-entregas";
/** As integrações (M13-01): a cada minuto, os testes, os avisos, quem saiu da empresa e o que esperava uma conexão. */
const FILA_INTEGRACOES = "integracoes";
const FILA_EMAIL = "email_leitura";
const FILA_AGENDA_GOOGLE = "agenda_google";
/** M13-05: a cada hora, abre e renova os canais de aviso de mudança do Google. */
const FILA_CANAIS_DO_GOOGLE = "agenda_google_canais";

/** O que a API recebe pronto de quem a monta. */
export interface DependenciasDaApi {
  banco: ReturnType<typeof criarBanco>;
  /** A fila: a API manda trabalhos (send) e os trabalhos se registram nela quando ligados. */
  fila: Pick<PgBoss, "send" | "createQueue" | "schedule" | "work">;
  /** Conexão do login (esquema acesso); sem ela, o login fica desligado (só no Mac). */
  poolDoLogin: ReturnType<typeof criarPoolDoLogin> | null;
  /** Nos testes: o Telegram, os modelos e os provedores de IA falsos. Padrão: os de verdade. */
  carteiroDoTelegram?: typeof carteiroDeVerdadeDoTelegram;
  modelos?: OpcoesDoMotor["modelos"];
  provedores?: ReturnType<typeof provedoresDeVerdade>;
  /** Nos testes: cada rota registrada (o teste de vazamento confere que cobre todas). */
  aoRegistrarRota?: (rota: RouteOptions) => void;
  /** Nos testes: o carteiro dos e-mails (padrão: o Resend, ou o registro sem a chave). */
  carteiroDeEmail?: ReturnType<typeof carteiroDoLog>;
  /** Nos testes: quem manda os avisos dos webhooks (padrão: https de verdade, M7-03). */
  enviarWebhook?: Enviar;
  /** Nos testes: sem a entrega a cada 5 segundos (o teste chama a entrega quando quer). */
  semRelogioDosWebhooks?: boolean;
  /** Nos testes: a Evolution falsa (M8-02). Padrão: a de verdade, quando configurada. */
  evolution?: ClienteDaEvolution;
  /** Nos testes: o transcritor falso (M8-08). Padrão: o de verdade (o endereço da conta de IA da empresa). */
  transcritor?: Transcritor;
  /** Nos testes: o falador falso (M12-14). Padrão: a conta da empresa que fala. */
  falador?: Falador;
  /** Nos testes: a voz em tempo real falsa (M12-16). Padrão: os provedores de verdade. */
  vozEmTempoReal?: VozEmTempoReal;
  /** Nos testes: a Meta falsa (M8-09). Padrão: a de verdade, quando configurada. */
  carteiroDaMeta?: CarteiroDaMeta;
  /** Nos testes: o gateway de pagamento falso (M10-04). Padrão: o Asaas de verdade. */
  conectoresDePagamento?: FabricaDeConectores;
  /** Os provedores das integrações (M13-01). Nos testes, o falso. */
  integracoes?: CamadaDoProvedor[];
  /** Nos testes: o servidor de e-mail falso (M13-06). Padrão: IMAP e SMTP de verdade. */
  clienteDeEmail?: ClienteDeEmail;
  /** Nos testes: a consulta do MX dos domínios (M13-06). Padrão: o DNS de verdade. */
  mxDoEmail?: ResolverMx;
}

/** As peças de dentro, para os testes rodarem os trabalhos da fila com a mesma montagem (M6-01). */
export interface InternoDaApi {
  motor: OpcoesDoMotor;
  rotinas: OpcoesDoMotorDasRotinas;
  bot: OpcoesDoTelegram | null;
  anexos: ServicosDosAnexos | null;
  /** A entrega dos webhooks (M7-03); nula sem o cofre. */
  webhooks: OpcoesDaEntrega | null;
}

export interface ApiMontada {
  app: FastifyInstance;
  /** Trabalhos da fila, para ligar depois que ela começar. */
  trabalhos: (() => Promise<void>)[];
  /** Nulo com o login desligado. */
  interno: InternoDaApi | null;
}

export async function montarApi(config: Config, deps: DependenciasDaApi): Promise<ApiMontada> {
  const { banco, fila, poolDoLogin } = deps;
  // M12-02: o serviço vetores, quando configurado (os testes trocam pelo falso com definirVetorizador).
  if (config.vetores) definirVetorizador(vetorizadorPorHttp(config.vetores));
  const app = criarServidor(
    config,
    banco,
    deps.aoRegistrarRota ? { aoRegistrarRota: deps.aoRegistrarRota } : {},
  );
  /** Trabalhos da fila, ligados depois que ela começa. */
  const trabalhos: (() => Promise<void>)[] = [];
  // Anexos (M3-08): bucket e ClamAV em teste e produção; pasta do computador e conferente de teste no Mac.
  const depositoLocal: DepositoEmDisco | null =
    config.anexos?.deposito.tipo === "disco"
      ? criarDepositoEmDisco(config.acesso?.urlPublica ?? `http://127.0.0.1:${config.porta}`)
      : null;
  const servicosDosAnexos: ServicosDosAnexos | null = (() => {
    const a = config.anexos;
    if (!a) return null;
    const deposito =
      a.deposito.tipo === "s3"
        ? criarDepositoS3({ ...a.deposito, regiao: regiaoDoEndpoint(a.deposito.endpoint) })
        : (depositoLocal as DepositoEmDisco);
    return { deposito, antivirus: a.clamav ? criarClamav(a.clamav) : antivirusDeTeste };
  })();
  if (!servicosDosAnexos) app.log.warn("Anexos desligados: o depósito não foi configurado");
  let interno: InternoDaApi | null = null;
  if (config.acesso && poolDoLogin) {
    const carteiro = deps.carteiroDeEmail
      ? deps.carteiroDeEmail
      : config.acesso.resend
        ? carteiroResend(config.acesso.resend)
        : carteiroDoLog(app.log, config.ambiente);
    const login = criarLogin({ ...config.acesso, ambiente: config.ambiente, carteiro }, poolDoLogin);
    registrarRotasDoLogin(app, login, poolDoLogin);
    const verificador = criarVerificador(login, poolDoLogin, banco.pool, catalogoDeModulos());
    registrarRotasDePermissoes(app, verificador, banco.pool);
    // Agentes internos (M4-02): a mensagem da pessoa, a delegação e a tarefa atribuída (M4-04) viram trabalho na fila; o motor roda cada um.
    const acordarAgente = (empresaId: string, execucaoId: string, segundos = 0) => {
      void fila
        .send(
          FILA_AGENTES_INTERNOS,
          { empresaId, execucaoId, rastreio: levarRastreio() },
          segundos > 0 ? { startAfter: segundos } : {},
        )
        .catch((erro) =>
          app.log.error({ erro, execucaoId }, "Fila dos agentes internos não recebeu o trabalho"),
        );
    };
    /** Acorda a fila dos anexos (o antivírus), do app e do Telegram. */
    const acordarFilaDosAnexos = () => {
      void fila
        .send(FILA_ANEXOS, { rastreio: levarRastreio() })
        .catch((erro) => app.log.warn({ erro }, "Fila dos anexos não acordou"));
    };
    registrarRotasDasTarefas(app, verificador, banco.pool, { acordarAgente });
    registrarRotasDasEtiquetas(app, verificador, banco.pool);
    registrarRotasDosProjetos(app, verificador, banco.pool);
    registrarRotaDaBusca(app, verificador, banco.pool);
    registrarRotasDosLayouts(app, verificador, banco.pool);
    registrarRotasDasInstrucoes(app, verificador, banco.pool, acordarAgente);
    registrarRotasDosCustos(app, verificador, banco.pool);
    registrarRotasDosDadosDaEmpresa(app, verificador, banco.pool);
    registrarRotasDaMarca(app, verificador, banco.pool, servicosDosAnexos?.antivirus ?? null);
    await registrarTempoReal(app, {
      login,
      poolAcesso: poolDoLogin,
      poolApp: banco.pool,
      verificador,
      bancoUrl: config.bancoUrl,
    });
    const opcoesDosAgentes = {
      verificador,
      poolApp: banco.pool,
      carteiro,
      urlPublica: config.acesso.urlPublica,
      acordar: acordarAgente,
    };
    registrarRotasDosAgentes(app, opcoesDosAgentes);
    // Parar todos os agentes (M4-09).
    registrarRotasDaParada(app, { verificador, poolApp: banco.pool, acordar: acordarAgente });
    // Contas de IA (M4-01): sem a chave mestra fora do Mac, ficam desligadas.
    if (!config.cofre) app.log.warn("Contas de IA desligadas: MAGO_COFRE_CHAVE_MESTRA não foi informada");
    else if (config.cofre.deTeste) app.log.warn("Cofre com a chave fixa do Mac: só para dados falsos");
    const cofre = config.cofre ? criarCofre(config.cofre) : null;
    // A resposta em áudio (M12-14): a voz da conta da empresa que fala.
    const falador = deps.falador ?? faladorDeVerdade(config.ambiente);
    // Webhooks de saída (M7-03): as rotas e a entrega a cada 5 segundos (a fila do pg-boss vai de minuto em minuto, e
    // o aviso tem que sair logo; cada entrega é reivindicada no banco, então mais de uma cópia da API não repete).
    const opcoesDosWebhooks: OpcoesDaEntrega | null = cofre
      ? {
          poolApp: banco.pool,
          cofre,
          log: app.log,
          ...(deps.enviarWebhook ? { enviar: deps.enviarWebhook } : {}),
        }
      : null;
    let entregando = false;
    const entregarWebhooks = () => {
      if (!opcoesDosWebhooks || entregando) return;
      entregando = true;
      void cuidarDosWebhooks(opcoesDosWebhooks)
        .catch((erro) => app.log.error({ erro }, "Webhooks: falha na entrega"))
        .finally(() => {
          entregando = false;
        });
    };
    registrarRotasDosWebhooks(app, {
      verificador,
      poolApp: banco.pool,
      cofre,
      ...(deps.semRelogioDosWebhooks ? {} : { acordar: entregarWebhooks }),
    });
    let relogioDosWebhooks: ReturnType<typeof setInterval> | null = null;
    app.addHook("onClose", async () => {
      if (relogioDosWebhooks) clearInterval(relogioDosWebhooks);
    });
    trabalhos.push(async () => {
      if (!opcoesDosWebhooks || relogioDosWebhooks || deps.semRelogioDosWebhooks) return;
      relogioDosWebhooks = setInterval(entregarWebhooks, 5000);
      relogioDosWebhooks.unref();
    });
    registrarRotasDasContasDeIa(app, {
      verificador,
      poolApp: banco.pool,
      cofre,
      acordar: acordarAgente,
      provedores:
        deps.provedores ??
        provedoresDeVerdade(config.ambiente, undefined, (token, modelo) =>
          testarPeloClaudeCode(rodarPeloClaudeCode, token, modelo),
        ),
      ambiente: config.ambiente,
    });
    registrarRotasDaVozDoAgente(app, { verificador, poolApp: banco.pool, cofre, falador });
    // A voz em tempo real com o coordenador (M12-16, decisão 0134).
    registrarRotasDaVozEmTempoReal(app, {
      verificador,
      poolApp: banco.pool,
      cofre,
      voz: deps.vozEmTempoReal ?? vozEmTempoRealDeVerdade(),
    });
    // Integrações (M13-01, decisão 0152): as conexões com os provedores de fora, a saúde e o que espera por elas. O
    // Google Agenda (M13-02, decisão 0153) liga com MAGO_GOOGLE_ID e MAGO_GOOGLE_SEGREDO.
    // M13-06 (decisão 0157): as caixas de e-mail da empresa são conexões das integrações, pelo IMAP e pelo SMTP.
    const clienteDoEmail = deps.clienteDeEmail ?? clienteDeEmail();
    const camadasDasIntegracoes =
      deps.integracoes ?? (config.acesso?.google ? [provedorGoogleAgenda(config.acesso.google)] : []);
    const opcoesDasIntegracoes: OpcoesDasIntegracoes = {
      poolApp: banco.pool,
      cofre,
      provedores: criarProvedores([
        ...camadasDasIntegracoes,
        ...provedoresDeEmail({
          cliente: clienteDoEmail,
          ...(deps.mxDoEmail ? { mx: deps.mxDoEmail } : {}),
        }).filter((e) => !camadasDasIntegracoes.some((x) => x.id === e.id)),
      ]),
      dependentes: [agendasQueDependem],
      log: app.log,
      reenviar: async (nome, dados) => {
        await fila.send(nome, dados);
      },
    };
    registrarRotasDasIntegracoes(app, {
      ...opcoesDasIntegracoes,
      verificador,
      urlPublica: config.acesso.urlPublica,
      aoConectar: async (empresaId, conexaoId, provedor) => {
        if (provedor === PROVEDOR_GOOGLE_AGENDA)
          await ligarAgendaDaConta(opcoesDasIntegracoes, empresaId, conexaoId);
        // M13-06: a caixa de e-mail começa a ser lida (só o que chegar daqui em diante).
        if (ehProvedorDeEmail(provedor))
          await comEmpresa(banco.pool, empresaId, (c) => comecarLeituras(c, conexaoId));
      },
    });
    registrarRotasDasAgendas(app, { ...opcoesDasIntegracoes, verificador });
    // M13-05: o aviso de mudança do Google (sem login) e os canais, abertos e renovados a cada hora.
    registrarAvisoDoGoogle(app, opcoesDasIntegracoes);
    const urlPublicaDosCanais = config.acesso.urlPublica;
    trabalhos.push(async () => {
      await fila.createQueue(FILA_CANAIS_DO_GOOGLE);
      await fila.schedule(FILA_CANAIS_DO_GOOGLE, "17 * * * *");
      await fila.work(FILA_CANAIS_DO_GOOGLE, () =>
        continuarRastreio(null, FILA_CANAIS_DO_GOOGLE, async () => {
          const n = await cuidarDosCanais({ ...opcoesDasIntegracoes, urlPublica: urlPublicaDosCanais });
          if (n > 0) app.log.info({ evento: "agenda_google.canais", n }, "Agenda do Google");
        }),
      );
    });
    trabalhos.push(async () => {
      await fila.createQueue(FILA_AGENDA_GOOGLE);
      await fila.schedule(FILA_AGENDA_GOOGLE, "* * * * *");
      await fila.work(FILA_AGENDA_GOOGLE, () =>
        continuarRastreio(null, FILA_AGENDA_GOOGLE, async () => {
          const n = await cuidarDasAgendas(opcoesDasIntegracoes);
          if (n > 0) app.log.info({ evento: "agenda_google.cuidou", n }, "Agenda do Google");
        }),
      );
    });
    trabalhos.push(async () => {
      await fila.createQueue(FILA_INTEGRACOES);
      await fila.schedule(FILA_INTEGRACOES, "* * * * *");
      await fila.work(FILA_INTEGRACOES, () =>
        continuarRastreio(null, FILA_INTEGRACOES, async () => {
          const n = await cuidarDasIntegracoes(opcoesDasIntegracoes);
          if (n > 0) app.log.info({ evento: "integracoes.cuidou", n }, "Integrações");
        }),
      );
    });
    // Telegram (M5-01, decisão 0032): sem o token, desligado.
    let usuarioDoBot: string | null = null;
    const bot: BotLigado | null = config.telegram
      ? {
          carteiro: (deps.carteiroDoTelegram ?? carteiroDeVerdadeDoTelegram)(config.telegram.token),
          segredo: config.telegram.segredo,
          usuario: () => usuarioDoBot,
        }
      : null;
    if (!bot) app.log.warn("Telegram desligado: MAGO_TELEGRAM_TOKEN não foi informado");
    // Usado só com o bot ligado (os pontos que chamam conferem "bot" antes).
    const opcoesDoBot = {
      poolApp: banco.pool,
      carteiro: bot?.carteiro as NonNullable<typeof bot>["carteiro"],
      log: app.log,
      conversa: {
        catalogo: verificador.catalogo,
        acordar: acordarAgente,
        urlPublica: config.acesso.urlPublica,
      },
    };
    // O WhatsApp oficial da plataforma (M8-09): sem os quatro segredos da Meta, desligado.
    const meta: MetaLigada | null = config.meta
      ? {
          carteiro:
            deps.carteiroDaMeta ??
            carteiroDaMeta({ token: config.meta.token, numeroId: config.meta.numeroId }),
          segredoDoApp: config.meta.segredoDoApp,
          verificacao: config.meta.verificacao,
        }
      : null;
    if (!meta) app.log.warn("WhatsApp da plataforma desligado: faltam os segredos MAGO_META_*");
    // O WhatsApp da equipe (M8-09 e M8-13): pelo número do Mago OS (só a empresa da Nolask) e pelo número de equipe
    // de cada empresa (pela Evolution). Liga com qualquer um dos dois.
    const opcoesDoWhatsapp: OpcoesDoWhatsapp | null =
      meta || config.evolution
        ? {
            poolApp: banco.pool,
            carteiro: meta?.carteiro ?? null,
            numeroId: config.meta?.numeroId ?? "",
            empresaDoMagoOs: config.meta?.empresa ?? null,
            // M10-10: a foto e o documento que chegam esperam o uso na caixa, guardados no depósito.
            deposito: servicosDosAnexos?.deposito ?? null,
            carteiroDoCanal: (empresaId, canalId) =>
              evolution
                ? carteiroDoNumeroDaEquipe(banco.pool, evolution.cliente, empresaId, canalId)
                : Promise.resolve(null),
            log: app.log,
            conversa: {
              catalogo: verificador.catalogo,
              acordar: acordarAgente,
              urlPublica: config.acesso.urlPublica,
            },
          }
        : null;
    const opcoesDoMotor: OpcoesDoMotor = {
      poolApp: banco.pool,
      cofre,
      modelos: deps.modelos ?? modelosDeVerdade(config.ambiente),
      claudeCode: rodarPeloClaudeCode,
      catalogo: verificador.catalogo,
      // Atendimento (M8-05): a resposta do agente ao cliente sai pela fila de envio.
      enviarAoContato: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
      opcoesMcp: {
        poolApp: banco.pool,
        carteiro,
        urlPublica: config.acesso.urlPublica,
        log: app.log,
        origem: { canal: "sistema", ip: null, aparelho: null },
        anexos: servicosDosAnexos,
        // As ações nas conversas (M8-11), pelos agentes internos e pelas aprovações dos externos.
        enviarAoContato: (empresaId: string, mensagemId: string) => enfileirarEnvio(empresaId, mensagemId),
        // O link público das propostas (M9-08), que o agente manda com enviar_proposta.
        segredoDosLinks: config.acesso.segredo,
        // Cobranças (M10-05): criar_cobranca, depois da aprovação, abre a chave do gateway.
        pagamentos: cofre ? { cofre, conectores: deps.conectoresDePagamento ?? conectoresDeVerdade } : null,
        // Caixa de arquivos recebidos (M10-09): anexar_arquivo acorda o antivírus, venha o arquivo de qualquer canal.
        acordarAnexos: acordarFilaDosAnexos,
        // Arquivos mandados pelo Telegram (M5-03): a ferramenta anexar_arquivo baixa e acorda o antivírus.
        telegram: bot
          ? {
              baixar: (id: string) => bot.carteiro.baixarArquivo(id),
              acordarAnexos: acordarFilaDosAnexos,
            }
          : null,
      },
      log: app.log,
      acordar: acordarAgente,
      // Telegram (M5-02): "digitando" a cada rodada e as respostas mandadas ao fim de cada execução.
      ...(opcoesDoBot
        ? {
            canais: {
              aoRodar: (empresaId: string, conversaId: string) => {
                void digitandoNoTelegram(opcoesDoBot, empresaId, conversaId).catch(() => {});
              },
              aoTerminar: (empresaId: string) => {
                // As respostas e os pedidos de aprovação que a execução abriu (M5-04) vão logo, cada um por si.
                void Promise.allSettled([
                  entregarNoTelegram(opcoesDoBot, empresaId),
                  cuidarDasAprovacoesNoTelegram(opcoesDoBot, empresaId),
                  // O WhatsApp da plataforma (M8-09), do mesmo jeito.
                  ...(opcoesDoWhatsapp
                    ? [
                        entregarNoWhatsapp(opcoesDoWhatsapp, empresaId),
                        cuidarDasAprovacoesNoWhatsapp(opcoesDoWhatsapp, empresaId),
                      ]
                    : []),
                ]).then((r) => {
                  for (const x of r)
                    if (x.status === "rejected")
                      app.log.warn({ erro: x.reason }, "Telegram: entrega ao fim da execução falhou");
                });
              },
            },
          }
        : {}),
    };
    registrarRotasDaConversa(app, {
      verificador,
      poolApp: banco.pool,
      catalogo: verificador.catalogo,
      opcoesMcp: opcoesDoMotor.opcoesMcp,
      acordar: acordarAgente,
      // M10-11: o arquivo anexado no chat do app espera o uso na caixa única.
      deposito: servicosDosAnexos?.deposito ?? null,
    });
    // Área de testes do agente (M12-08).
    registrarRotasDosTestes(app, { verificador, poolApp: banco.pool, acordar: acordarAgente });
    // A prova dos agentes (M12-09).
    registrarRotasDasProvas(app, { verificador, poolApp: banco.pool, acordar: acordarAgente });
    // Passo a passo das execuções (M4-07).
    registrarRotasDosPassos(app, verificador, banco.pool);
    registrarRotasDosLimites(app, verificador, banco.pool);
    // Regras por ação e aprovações (M4-03).
    registrarRotasDasAprovacoes(app, {
      verificador,
      poolApp: banco.pool,
      catalogo: verificador.catalogo,
      opcoesMcp: opcoesDoMotor.opcoesMcp,
      acordar: acordarAgente,
    });
    // Aprovar pelo Telegram (M5-04): o mesmo serviço de decidir do app e o código do app autenticador.
    const conversaDoBot: OpcoesDaConversaPeloTelegram | undefined = opcoesDoBot?.conversa;
    if (conversaDoBot) {
      const segredoDoLogin = (await login.$context).secretConfig;
      conversaDoBot.aprovacoes = {
        decidir: {
          poolApp: banco.pool,
          catalogo: verificador.catalogo,
          opcoesMcp: opcoesDoMotor.opcoesMcp,
          acordar: acordarAgente,
        },
        autenticador: criarAutenticador({
          poolAcesso: poolDoLogin,
          poolApp: banco.pool,
          abrir: (cifrado) => symmetricDecrypt({ key: segredoDoLogin, data: cifrado }),
        }),
      };
      // O WhatsApp aprova do mesmo jeito (o mesmo serviço e o mesmo autenticador, M8-09).
      if (opcoesDoWhatsapp?.conversa) opcoesDoWhatsapp.conversa.aprovacoes = conversaDoBot.aprovacoes;
    }
    trabalhos.push(async () => {
      await fila.createQueue(FILA_AGENTES_INTERNOS);
      await fila.work<{ empresaId: string; execucaoId: string; rastreio?: RastreioLevado }>(
        FILA_AGENTES_INTERNOS,
        { batchSize: 1 },
        async (trabalhos) => {
          for (const t of trabalhos)
            await continuarRastreio(t.data.rastreio, "agentes-internos", () =>
              rodarExecucao(opcoesDoMotor, t.data.empresaId, t.data.execucaoId),
            );
        },
      );
      // Todo dia, às 4h (UTC): os passos com mais de 90 dias são apagados (M4-07).
      // Todo dia, às 4h10 (UTC): as contagens de pedidos com mais de um dia são apagadas (M6-04; a chave tem o IP).
      await fila.createQueue(FILA_LIMITES_ANTIGOS);
      await fila.schedule(FILA_LIMITES_ANTIGOS, "10 4 * * *");
      await fila.work(FILA_LIMITES_ANTIGOS, () =>
        continuarRastreio(null, FILA_LIMITES_ANTIGOS, async () => {
          const n = await apagarLimitesAntigos(poolDoLogin);
          if (n > 0) app.log.info({ evento: "limites.apagados", n }, "Contagens de pedidos antigas apagadas");
        }),
      );
      await fila.createQueue(FILA_PASSOS_ANTIGOS);
      await fila.schedule(FILA_PASSOS_ANTIGOS, "0 4 * * *");
      await fila.work(FILA_PASSOS_ANTIGOS, () =>
        continuarRastreio(null, FILA_PASSOS_ANTIGOS, async () => {
          const n = await apagarPassosAntigos(banco.pool);
          if (n > 0) app.log.info({ evento: "passos.apagados", n }, "Passos com mais de 90 dias apagados");
        }),
      );
      // A cada minuto: pedidos de aprovação de mais de 24 horas vencem (M4-03).
      await fila.createQueue(FILA_APROVACOES_VENCIDAS);
      await fila.schedule(FILA_APROVACOES_VENCIDAS, "* * * * *");
      await fila.work(FILA_APROVACOES_VENCIDAS, () =>
        continuarRastreio(null, FILA_APROVACOES_VENCIDAS, async () => {
          const n = await verificarAprovacoesVencidas(banco.pool, app.log);
          if (n > 0) app.log.info({ evento: "aprovacoes.vencidas", n }, "Pedidos de aprovação vencidos");
        }),
      );
      // A cada minuto: execuções esquecidas (reinício no meio, ou trabalho que não chegou à fila).
      await fila.createQueue(FILA_EXECUCOES_ESQUECIDAS);
      await fila.schedule(FILA_EXECUCOES_ESQUECIDAS, "* * * * *");
      await fila.work(FILA_EXECUCOES_ESQUECIDAS, () =>
        continuarRastreio(null, FILA_EXECUCOES_ESQUECIDAS, async () => {
          // Só a travada de verdade vira o evento que avisa a operação; a que esperava a vez só volta para a fila.
          const { cuidadas, travadas } = await verificarExecucoesEsquecidas(opcoesDoMotor);
          if (travadas > 0)
            app.log.warn(
              { evento: "agentes_internos.esquecidas", n: travadas },
              "Execuções travadas cuidadas",
            );
          else if (cuidadas > 0)
            app.log.info(
              { evento: "agentes_internos.na_fila_de_novo", n: cuidadas },
              "Execuções acordadas de novo",
            );
        }),
      );
    });
    registrarRotasDoAgente(app, opcoesDosAgentes);
    registrarServidorMcp(app, {
      ...opcoesDosAgentes,
      anexos: servicosDosAnexos,
      pagamentos: cofre ? { cofre, conectores: deps.conectoresDePagamento ?? conectoresDeVerdade } : null,
      // As ações nas conversas (M8-11): a mensagem do agente ao contato sai pela fila de envio.
      enviarAoContato: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
    });
    // API pública (M7-02): /v1, a documentação e as chaves de API da empresa.
    registrarApiPublica(app, { verificador, poolApp: banco.pool, urlPublica: opcoesDosAgentes.urlPublica });
    registrarRotasDosAnexos(app, {
      verificador,
      poolApp: banco.pool,
      servicos: servicosDosAnexos,
      acordarFila: acordarFilaDosAnexos,
    });
    if (depositoLocal) await registrarDepositoLocal(app, depositoLocal);
    registrarRotasDosAvisos(app, verificador, banco.pool, config.acesso.vapid?.publica ?? null);
    // Agenda (M5-07): as rotas e os alertas, na verificação a cada minuto.
    registrarRotasDaAgenda(app, verificador, banco.pool);
    // M13-04: a página do convite ao contato (sem login, /publico/convites/*).
    registrarRotasDoConvitePublico(app, {
      poolApp: banco.pool,
      poolAcesso: poolDoLogin,
      segredo: config.acesso.segredo,
    });
    registrarRotasDoExpediente(app, verificador, banco.pool);
    // M13-05: o link de agendamento (com login, e a página pública /publico/agendamentos/*), que lê o Google na hora.
    registrarRotasDoAgendamento(app, {
      poolApp: banco.pool,
      poolAcesso: poolDoLogin,
      verificador,
      segredo: config.acesso.segredo,
      urlPublica: config.acesso.urlPublica,
      lerGoogle: (empresaId, pessoas) => lerAgendasDasPessoas(opcoesDasIntegracoes, empresaId, pessoas),
    });
    registrarRotasDosContatos(app, verificador, banco.pool, {
      poolApp: banco.pool,
      cofre,
      modelos: opcoesDoMotor.modelos,
      claudeCode: opcoesDoMotor.claudeCode ?? null,
      log: app.log,
    });
    registrarRotasDoCatalogo(app, verificador, banco.pool);
    registrarRotasDoFinanceiro(app, verificador, banco.pool);
    // A resposta do chamado pela conversa (M11-03) sai pela mesma fila de envio das conversas.
    registrarRotasDoAtendimento(
      app,
      verificador,
      banco.pool,
      servicosDosAnexos,
      (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
      config.acesso.urlPublica,
    );
    // A central de ajuda (M11-06): as rotas da equipe e as públicas (/publico/ajuda/*).
    registrarRotasDaCentral(app, {
      verificador,
      poolApp: banco.pool,
      arquivos: servicosDosAnexos,
      segredo: config.acesso.segredo,
      urlPublica: config.acesso.urlPublica,
    });
    // O acesso do cliente ao portal (M11-07): o convite e o link por e-mail, e o código pelo WhatsApp na fila de envio.
    registrarRotasDoPortal(app, {
      verificador,
      poolApp: banco.pool,
      poolAcesso: poolDoLogin,
      carteiro,
      urlPublica: config.acesso.urlPublica,
      ambiente: config.ambiente,
      enviar: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
      arquivos: servicosDosAnexos,
      // M11-10: a página pública da proposta, onde o cliente aceita com o código (M9-08).
      linkDaProposta: (
        (acesso) => (id: string) =>
          `${acesso.urlPublica}/p/${codigoDoLink(acesso.segredo, id)}`
      )(config.acesso),
    });
    registrarRotasDosLancamentos(app, verificador, banco.pool, servicosDosAnexos);
    registrarRotasDosReembolsos(app, verificador, banco.pool, servicosDosAnexos);
    registrarRotasDoFluxo(app, verificador, banco.pool);
    // Conta de pagamentos e os avisos do gateway (M10-04): a chave no cofre.
    registrarRotasDosPagamentos(app, {
      verificador,
      poolApp: banco.pool,
      cofre,
      urlPublica: config.acesso.urlPublica,
      ...(deps.conectoresDePagamento ? { conectores: deps.conectoresDePagamento } : {}),
    });
    // Cobranças (M10-05): gerar, segunda via e cancelar no gateway, a partir dos lançamentos a receber.
    registrarRotasDasCobrancas(app, {
      verificador,
      poolApp: banco.pool,
      cofre,
      ...(deps.conectoresDePagamento ? { conectores: deps.conectoresDePagamento } : {}),
    });
    // Contratos recorrentes (M10-07): cada período vira uma conta a receber.
    registrarRotasDosContratos(app, verificador, banco.pool, {
      pagamentos: cofre ? { cofre, conectores: deps.conectoresDePagamento ?? conectoresDeVerdade } : null,
      enviar: (empresaId, mensagemId, segundos) => enfileirarEnvio(empresaId, mensagemId, segundos),
    });
    // A régua de cobrança (M10-08).
    registrarRotasDaRegua(app, verificador, banco.pool);
    // O teto de valor dos agentes no financeiro (M10-12).
    registrarRotasDosAgentesNoFinanceiro(app, verificador, banco.pool);
    registrarRotasDeVendas(app, verificador, banco.pool);
    // "Criar cadência com IA" (M9-15) usa a IA do coordenador, como a sugestão de critérios.
    registrarRotasDasCadencias(app, verificador, banco.pool, {
      cofre,
      modelos: opcoesDoMotor.modelos,
      claudeCode: opcoesDoMotor.claudeCode ?? null,
    });
    // Importar um agente que já existe (M12-13): a leitura das instruções usa a IA do coordenador.
    registrarRotasDaImportacao(
      app,
      verificador,
      {
        poolApp: banco.pool,
        cofre,
        modelos: opcoesDoMotor.modelos,
        claudeCode: opcoesDoMotor.claudeCode ?? null,
        arquivos: servicosDosAnexos,
      },
      acordarAgente,
    );
    // Os times de vendas por funil e os agentes personalizáveis (M9-13).
    registrarRotasDosTimes(app, verificador, banco.pool);
    // A qualificação por critérios (M9-12): a sugestão usa a IA do coordenador (o mesmo cofre e os modelos do motor).
    registrarRotasDaQualificacao(app, {
      verificador,
      poolApp: banco.pool,
      cofre,
      modelos: opcoesDoMotor.modelos,
      claudeCode: opcoesDoMotor.claudeCode ?? null,
    });
    registrarRotasDasMidias(app, verificador, banco.pool, servicosDosAnexos, {
      poolApp: banco.pool,
      cofre,
      modelos: opcoesDoMotor.modelos,
      claudeCode: opcoesDoMotor.claudeCode ?? null,
      log: app.log,
    });
    registrarRotasDaBase(app, verificador, banco.pool, servicosDosAnexos);
    registrarRotasDaMemoria(app, verificador, banco.pool);
    registrarRotasDasAvaliacoes(app, verificador, banco.pool);
    // As propostas (M9-08, decisão 0076): na empresa e a página pública do link (sem login).
    registrarRotasDasPropostas(app, {
      verificador,
      poolApp: banco.pool,
      arquivos: servicosDosAnexos,
      segredo: config.acesso.segredo,
      urlPublica: config.acesso.urlPublica,
      enviar: (empresaId, mensagemId, segundos) => enfileirarEnvio(empresaId, mensagemId, segundos),
      pagamentos: cofre ? { cofre, conectores: deps.conectoresDePagamento ?? conectoresDeVerdade } : null,
    });
    registrarRotasDasConversas(app, verificador, banco.pool, {
      poolApp: banco.pool,
      cofre,
      modelos: opcoesDoMotor.modelos,
      claudeCode: opcoesDoMotor.claudeCode ?? null,
      log: app.log,
    });
    registrarRotasDaCaixa(app, {
      verificador,
      poolApp: banco.pool,
      // Devolver ao agente com a última mensagem do contato sem resposta: o agente responde na hora.
      atendimento: {
        poolApp: banco.pool,
        acordar: acordarAgente,
        enviar: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
      },
    });
    // Canais de WhatsApp pela Evolution API (M8-02): os avisos dela vão para a fila, com novas tentativas.
    const evolution = config.evolution
      ? {
          cliente: deps.evolution ?? criarClienteDaEvolution(config.evolution),
          segredo: config.evolution.segredo,
        }
      : null;
    registrarRotasDosCanais(app, {
      verificador,
      poolApp: banco.pool,
      evolution,
      receber: async (aviso) => {
        await fila.send(
          FILA_EVOLUTION,
          { aviso, rastreio: levarRastreio() },
          { retryLimit: 5, retryDelay: 30, retryBackoff: true },
        );
      },
    });
    // Mandar mensagens (M8-03): a rota cria a mensagem pendente e a fila manda, respeitando o ritmo do número.
    const enfileirarEnvio = async (empresaId: string, mensagemId: string, segundos = 0) => {
      await fila.send(
        FILA_EVOLUTION_ENVIOS,
        { empresaId, mensagemId, rastreio: levarRastreio() },
        { retryLimit: 3, retryDelay: 30, ...(segundos > 0 ? { startAfter: segundos } : {}) },
      );
    };
    // A transcrição dos áudios (M8-08): pela fila, com novas tentativas só para erro do sistema.
    const enfileirarTranscricao = async (empresaId: string, mensagemId: string, automatica: boolean) => {
      await fila.send(
        FILA_TRANSCRICAO,
        { empresaId, mensagemId, automatica, rastreio: levarRastreio() },
        { retryLimit: 2, retryDelay: 30 },
      );
    };
    const transcritor = deps.transcritor ?? transcritorDeVerdade(config.ambiente);
    trabalhos.push(async () => {
      await fila.createQueue(FILA_TRANSCRICAO);
      await fila.work<{
        empresaId: string;
        mensagemId: string;
        automatica: boolean;
        rastreio?: RastreioLevado;
      }>(FILA_TRANSCRICAO, async (lote) => {
        for (const t of lote)
          await continuarRastreio(t.data.rastreio, FILA_TRANSCRICAO, () =>
            transcreverMensagem(
              {
                poolApp: banco.pool,
                arquivos: servicosDosAnexos,
                cofre,
                transcritor,
                atendimento: {
                  poolApp: banco.pool,
                  acordar: acordarAgente,
                  enviar: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
                },
                log: app.log,
              },
              t.data.empresaId,
              t.data.mensagemId,
              t.data.automatica,
            ),
          );
      });
    });
    registrarRotasDoEnvio(app, {
      verificador,
      poolApp: banco.pool,
      arquivos: servicosDosAnexos,
      enfileirar: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
      transcreverDeNovo: (empresaId, mensagemId) => enfileirarTranscricao(empresaId, mensagemId, false),
    });
    registrarRotasDasReacoes(app, {
      verificador,
      poolApp: banco.pool,
      evolution: evolution?.cliente ?? null,
    });
    // A fila de envio existe sempre (a mensagem pode ser criada antes de a Evolution ser ligada); quem manda, só com ela.
    trabalhos.push(async () => {
      await fila.createQueue(FILA_EVOLUTION_ENVIOS);
    });
    // M13-06: o e-mail sai pela mesma fila de envio, pela caixa do canal (sem depender da Evolution).
    const opcoesDoEmail = {
      ...opcoesDasIntegracoes,
      cliente: clienteDoEmail,
      arquivos: servicosDosAnexos,
      log: app.log,
      atendimento: {
        poolApp: banco.pool,
        acordar: acordarAgente,
        enviar: (empresaId: string, mensagemId: string) => enfileirarEnvio(empresaId, mensagemId),
      },
    };
    const enviarEmail = (empresaId: string, mensagemId: string) =>
      enviarEmailPendente(opcoesDoEmail, empresaId, mensagemId);
    trabalhos.push(async () => {
      await fila.work<{ empresaId: string; mensagemId: string; rastreio?: RastreioLevado }>(
        FILA_EVOLUTION_ENVIOS,
        async (lote) => {
          for (const t of lote) {
            const esperar = await continuarRastreio(t.data.rastreio, FILA_EVOLUTION_ENVIOS, () =>
              evolution
                ? enviarPendente(
                    {
                      poolApp: banco.pool,
                      evolution: evolution.cliente,
                      arquivos: servicosDosAnexos,
                      log: app.log,
                      fala: { falador, cofre, log: app.log },
                      enfileirar: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
                      email: enviarEmail,
                    },
                    t.data.empresaId,
                    t.data.mensagemId,
                  )
                : // Sem a Evolution, só o e-mail sai (o WhatsApp fica pendente, como antes).
                  enviarEmail(t.data.empresaId, t.data.mensagemId),
            );
            if (esperar !== null) await enfileirarEnvio(t.data.empresaId, t.data.mensagemId, esperar);
          }
        },
      );
    });
    // A leitura das caixas de e-mail, a cada minuto (M13-06).
    trabalhos.push(async () => {
      await fila.createQueue(FILA_EMAIL);
      await fila.schedule(FILA_EMAIL, "* * * * *");
      await fila.work(FILA_EMAIL, () =>
        continuarRastreio(null, FILA_EMAIL, async () => {
          const { lidos } = await lerCaixasDeEmail(opcoesDoEmail);
          if (lidos > 0) app.log.info({ evento: "email.leu", lidos }, "E-mail");
        }),
      );
    });
    registrarRotasDoEmail(app, {
      ...opcoesDoEmail,
      verificador,
      enviar: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
      ...(deps.mxDoEmail ? { mx: deps.mxDoEmail } : {}),
    });
    // O balão do site (M8-07, decisão 0057): as rotas públicas, sem login, separadas em /balao/*.
    registrarRotasDoBalao(app, {
      poolApp: banco.pool,
      segredo: config.acesso.segredo,
      urlPublica: config.acesso.urlPublica,
      atendimento: {
        poolApp: banco.pool,
        acordar: acordarAgente,
        enviar: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
      },
      log: app.log,
    });
    trabalhos.push(async () => {
      await fila.createQueue(FILA_VISITANTES_DO_SITE);
      await fila.schedule(FILA_VISITANTES_DO_SITE, "50 4 * * *");
      await fila.work(FILA_VISITANTES_DO_SITE, () =>
        continuarRastreio(null, FILA_VISITANTES_DO_SITE, async () => {
          const n = await cuidarDosVisitantesVencidos(banco.pool);
          if (n > 0)
            app.log.info(
              { evento: "balao.conversas_vencidas", n },
              "Conversas de visitantes sem contato apagadas",
            );
        }),
      );
    });
    // O prazo da passagem para uma pessoa (M8-06): sem ninguém assumir, o gestor é avisado.
    trabalhos.push(async () => {
      await fila.createQueue(FILA_PASSAGENS_DAS_CONVERSAS);
      await fila.schedule(FILA_PASSAGENS_DAS_CONVERSAS, "* * * * *");
      await fila.work(FILA_PASSAGENS_DAS_CONVERSAS, () =>
        continuarRastreio(null, FILA_PASSAGENS_DAS_CONVERSAS, async () => {
          const n = await cuidarDasPassagensVencidas(banco.pool);
          if (n > 0)
            app.log.info(
              { evento: "conversas.passagens_vencidas", n },
              "Conversas passadas sem ninguém assumir: gestor avisado",
            );
        }),
      );
    });
    // As cadências de follow-up (M9-09, decisão 0077): a verificação a cada minuto.
    trabalhos.push(async () => {
      await fila.createQueue(FILA_CADENCIAS);
      await fila.schedule(FILA_CADENCIAS, "* * * * *");
      await fila.work(FILA_CADENCIAS, () =>
        continuarRastreio(null, FILA_CADENCIAS, async () => {
          const r = await cuidarDasCadencias({
            poolApp: banco.pool,
            enviar: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
            acordar: (empresaId, execucaoId) => acordarAgente(empresaId, execucaoId),
            log: app.log,
          });
          if (r.enviados + r.responderam + r.sairam > 0)
            app.log.info({ evento: "vendas.cadencias", ...r }, "Cadências de follow-up: passos e respostas");
          // A régua de cobrança (M10-08), na mesma volta: os lembretes somam no limite por semana das cadências.
          const regua = await cuidarDaReguaDeCobranca({
            poolApp: banco.pool,
            enviar: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
            acordar: (empresaId, execucaoId) => acordarAgente(empresaId, execucaoId),
            log: app.log,
          });
          if (regua.enviados + regua.pararam > 0)
            app.log.info({ evento: "financeiro.regua", ...regua }, "Régua de cobrança: lembretes e paradas");
          // A pesquisa de satisfação (M11-11), na mesma volta: o silêncio é o das mensagens automáticas de vendas.
          const pesquisas = await cuidarDasPesquisas({
            poolApp: banco.pool,
            link: config.acesso
              ? { urlPublica: config.acesso.urlPublica, segredo: config.acesso.segredo }
              : null,
            enviar: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
            log: app.log,
          });
          if (pesquisas.criadas + pesquisas.enviadas + pesquisas.puladas > 0)
            app.log.info({ evento: "atendimento.pesquisas", ...pesquisas }, "Pesquisas de satisfação");
        }),
      );
    });
    // O resumo diário da venda sem humano (M9-11, decisão 0083): às 8h no fuso de cada empresa.
    trabalhos.push(async () => {
      await fila.createQueue(FILA_RESUMO_SEM_HUMANO);
      await fila.schedule(FILA_RESUMO_SEM_HUMANO, "*/15 * * * *");
      await fila.work(FILA_RESUMO_SEM_HUMANO, () =>
        continuarRastreio(null, FILA_RESUMO_SEM_HUMANO, async () => {
          const n = await cuidarDosResumosSemHumano({ poolApp: banco.pool, log: app.log });
          if (n > 0)
            app.log.info({ evento: "vendas.resumo_sem_humano", n }, "Resumos da venda sem humano mandados");
        }),
      );
    });
    if (servicosDosAnexos)
      trabalhos.push(async () => {
        await fila.createQueue(FILA_PRAZO_DAS_CONVERSAS);
        await fila.schedule(FILA_PRAZO_DAS_CONVERSAS, "40 4 * * *");
        await fila.work(FILA_PRAZO_DAS_CONVERSAS, () =>
          continuarRastreio(null, FILA_PRAZO_DAS_CONVERSAS, async () => {
            const n = await cuidarDoPrazoDosArquivos(banco.pool, servicosDosAnexos, app.log);
            if (n > 0)
              app.log.info(
                { evento: "conversas.arquivos_vencidos", n },
                "Arquivos das conversas apagados pelo prazo",
              );
          }),
        );
      });
    if (evolution)
      trabalhos.push(async () => {
        await fila.createQueue(FILA_EVOLUTION);
        await fila.work<{ aviso: Parameters<typeof tratarAvisoDaEvolution>[1]; rastreio?: RastreioLevado }>(
          FILA_EVOLUTION,
          async (lote) => {
            for (const t of lote)
              await continuarRastreio(t.data.rastreio, FILA_EVOLUTION, () =>
                tratarAvisoDaEvolution(
                  {
                    poolApp: banco.pool,
                    evolution: evolution.cliente,
                    arquivos: servicosDosAnexos,
                    log: app.log,
                    atendimento: {
                      poolApp: banco.pool,
                      acordar: acordarAgente,
                      enviar: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
                    },
                    transcrever: (empresaId, mensagemId) =>
                      enfileirarTranscricao(empresaId, mensagemId, true),
                    // O número de equipe (M8-13): a mensagem da equipe vai para o coordenador, não para a caixa.
                    ...(opcoesDoWhatsapp
                      ? {
                          equipe: (quem, instancia, data, mensagem, arquivo) =>
                            receberDaEquipeNaEvolution(
                              opcoesDoWhatsapp,
                              evolution.cliente,
                              quem,
                              instancia,
                              data,
                              mensagem,
                              arquivo,
                            ),
                        }
                      : {}),
                  },
                  t.data.aviso,
                ),
              );
          },
        );
      });
    trabalhos.push(async () => {
      await fila.createQueue(FILA_AGENDA);
      await fila.schedule(FILA_AGENDA, "* * * * *");
      await fila.work(FILA_AGENDA, () =>
        continuarRastreio(null, FILA_AGENDA, async () => {
          const n = await cuidarDosAlertasDaAgenda(banco.pool, app.log);
          if (n > 0) app.log.info({ evento: "agenda.alertas", n }, "Alertas da agenda");
          // M13-04: os lembretes aos contatos dos eventos e o aviso de quem não confirmou.
          const l = await cuidarDosLembretesAosContatos({
            poolApp: banco.pool,
            link: config.acesso
              ? { urlPublica: config.acesso.urlPublica, segredo: config.acesso.segredo }
              : null,
            enviar: (empresaId, mensagemId) => enfileirarEnvio(empresaId, mensagemId),
            log: app.log,
          });
          if (l > 0)
            app.log.info({ evento: "agenda.lembretes_aos_contatos", n: l }, "Lembretes aos contatos");
        }),
      );
    });
    // Rotinas (M5-05): a verificação a cada minuto roda as que chegaram na hora; o "Rodar agora" roda na hora.
    const opcoesDasRotinas: OpcoesDoMotorDasRotinas = {
      poolApp: banco.pool,
      catalogo: verificador.catalogo,
      log: app.log,
      acordar: acordarAgente,
    };
    registrarRotasDasRotinas(app, {
      verificador,
      poolApp: banco.pool,
      rodarAgora: (empresaId, execucaoId) => {
        void cuidarDaExecucao(opcoesDasRotinas, empresaId, execucaoId).catch((erro) =>
          app.log.error(
            { erro, execucaoId },
            "Rotinas: o Rodar agora falhou (a verificação do minuto tenta)",
          ),
        );
      },
    });
    trabalhos.push(async () => {
      await fila.createQueue(FILA_ROTINAS);
      await fila.schedule(FILA_ROTINAS, "* * * * *");
      await fila.work(FILA_ROTINAS, () =>
        continuarRastreio(null, FILA_ROTINAS, async () => {
          const n = await cuidarDasRotinas(opcoesDasRotinas);
          if (n > 0) app.log.info({ evento: "rotinas.cuidadas", n }, "Rotinas cuidadas");
        }),
      );
    });
    // Os e-mails ao cliente (M10-13): venda fechada e fatura do período, a cada minuto.
    trabalhos.push(async () => {
      const acesso = config.acesso as NonNullable<Config["acesso"]>;
      await fila.createQueue(FILA_EMAILS_AOS_CONTATOS);
      await fila.schedule(FILA_EMAILS_AOS_CONTATOS, "* * * * *");
      await fila.work(FILA_EMAILS_AOS_CONTATOS, () =>
        continuarRastreio(null, FILA_EMAILS_AOS_CONTATOS, async () => {
          const r = await enviarEmailsAosContatos({
            poolApp: banco.pool,
            carteiro,
            deposito: servicosDosAnexos?.deposito ?? null,
            linkDaProposta: (id) => `${acesso.urlPublica}/p/${codigoDoLink(acesso.segredo, id)}`,
            linkDoConvite: { urlPublica: acesso.urlPublica, segredo: acesso.segredo },
            log: app.log,
          });
          if (r.enviados + r.falharam > 0)
            app.log.info({ evento: "financeiro.emails", ...r }, "E-mails ao cliente");
        }),
      );
    });
    // Verificação a cada minuto (M2-04): tarefas de agentes sem sinal voltam para A fazer. O pg-boss garante que só
    // uma cópia da API roda cada vez.
    trabalhos.push(async () => {
      // Avisos de prazo e push (M3-06), a cada minuto.
      await fila.createQueue(FILA_NOTIFICACOES);
      await fila.schedule(FILA_NOTIFICACOES, "* * * * *");
      const vapid = config.acesso?.vapid ?? null;
      const enviar = vapid ? enviadorWebPush(vapid) : null;
      await fila.work(FILA_NOTIFICACOES, () =>
        continuarRastreio(null, FILA_NOTIFICACOES, async () => {
          // Uma parte com erro não para a outra.
          const prazos = await verificarPrazos(banco.pool).catch((erro) => {
            app.log.error({ erro }, "Verificação de prazos falhou");
            return 0;
          });
          const pushes = enviar ? await enviarPushPendentes(banco.pool, enviar, app.log) : 0;
          if (prazos + pushes > 0)
            app.log.info({ evento: "notificacoes", prazos, pushes }, "Avisos de prazo e push");
        }),
      );
      if (servicosDosAnexos) {
        await fila.createQueue(FILA_ANEXOS);
        await fila.schedule(FILA_ANEXOS, "* * * * *");
        // Acordada por um envio (com o rastreio de quem enviou) ou pela verificação a cada minuto.
        await fila.work<{ rastreio?: RastreioLevado } | null>(FILA_ANEXOS, (trabalhos) =>
          continuarRastreio(trabalhos[0]?.data?.rastreio, FILA_ANEXOS, async () => {
            const feito = await cuidarDosAnexos(banco.pool, servicosDosAnexos, app.log);
            if (feito.liberados + feito.bloqueados + feito.apagados > 0)
              app.log.info({ evento: "anexos", ...feito }, "Anexos cuidados");
          }),
        );
        await fila.createQueue(FILA_ESPACO);
        await fila.schedule(FILA_ESPACO, "0 9 * * *");
        await fila.work(FILA_ESPACO, () =>
          continuarRastreio(null, FILA_ESPACO, async () => {
            const bytes = await espacoTotal(banco.pool);
            if (bytes > LIMITE_DE_AVISO_DO_ESPACO)
              app.log.error(
                { evento: "anexos.espaco", bytes, limite: LIMITE_DE_AVISO_DO_ESPACO },
                "Os anexos passaram de 5 GB: hora de rever o plano do depósito",
              );
          }),
        );
      }
      await fila.createQueue(FILA_AGENTES_VIVOS);
      await fila.schedule(FILA_AGENTES_VIVOS, "* * * * *");
      await fila.work(FILA_AGENTES_VIVOS, () =>
        continuarRastreio(null, FILA_AGENTES_VIVOS, async () => {
          const devolvidas = await verificarAgentesVivos({ ...opcoesDosAgentes, log: app.log });
          await avisarChavesVencendo(banco.pool);
          await avisarMidiasVencendo(banco.pool);
          await gerarRepeticoes(banco.pool);
          // M11-01: o chamado resolvido sem resposta do cliente fecha sozinho depois dos dias da empresa.
          await fecharChamadosResolvidos(banco.pool);
          // M11-02: o aviso de prazo perto de estourar e do prazo estourado, uma vez cada.
          await avisarPrazosDosChamados(banco.pool);
          // M11-09: a entrega sem resposta do cliente no prazo avisa quem cuida da tarefa, uma vez.
          await avisarEntregasSemResposta(banco.pool);
          // M11-05: a triagem do chamado novo pelo agente de suporte (uma falha não para o resto).
          await triarChamados({
            poolApp: banco.pool,
            cofre,
            modelos: opcoesDoMotor.modelos,
            claudeCode: opcoesDoMotor.claudeCode ?? null,
            log: app.log,
          }).catch((erro) => app.log.error({ erro }, "Triagem dos chamados falhou"));
          // M12-01: a conferência das memórias novas pelo modelo da empresa, e as apagadas há 30 dias somem de vez.
          await conferirMemorias({
            poolApp: banco.pool,
            cofre,
            modelos: opcoesDoMotor.modelos,
            claudeCode: opcoesDoMotor.claudeCode ?? null,
            log: app.log,
          }).catch((erro) => app.log.error({ erro }, "Conferência das memórias falhou"));
          await banco.pool
            .query("select apagar_memorias_de_vez()")
            .catch((erro) => app.log.error({ erro }, "Memórias apagadas: a limpeza falhou"));
          await resumirMemorias(banco.pool).catch((erro) =>
            app.log.error({ erro }, "Resumo da memória falhou"),
          );
          // M12-02: os trechos e as memórias sem vetor, aos poucos.
          await vetorizarPendentes(banco.pool, app.log).catch((erro) =>
            app.log.error({ erro }, "Vetores pendentes falharam"),
          );
          // M12-03: a memória de relacionamento: os episódios novos e a extração dos fatos.
          await criarEpisodios(banco.pool, app.log).catch((erro) =>
            app.log.error({ erro }, "Episódios da memória de relacionamento falharam"),
          );
          await extrairFatos({
            poolApp: banco.pool,
            cofre,
            modelos: opcoesDoMotor.modelos,
            claudeCode: opcoesDoMotor.claudeCode ?? null,
            log: app.log,
          }).catch((erro) => app.log.error({ erro }, "Extração dos fatos falhou"));
          const opcoesDoRelacionamento = {
            poolApp: banco.pool,
            cofre,
            modelos: opcoesDoMotor.modelos,
            claudeCode: opcoesDoMotor.claudeCode ?? null,
            log: app.log,
          };
          await resumirConversasLongas(opcoesDoRelacionamento).catch((erro) =>
            app.log.error({ erro }, "Resumo corrido das conversas falhou"),
          );
          await aprenderComOsNegocios(opcoesDoRelacionamento).catch((erro) =>
            app.log.error({ erro }, "Aprendizado com os negócios falhou"),
          );
          // M12-04: a ficha viva dos contatos com fato novo.
          // M12-09: a prova dos agentes (corrigir e fechar) e a semanal.
          const opcoesDaProva = { ...opcoesDoRelacionamento, acordar: acordarAgente };
          await acompanharProvas(opcoesDaProva).catch((erro) =>
            app.log.error({ erro }, "Acompanhar as provas dos agentes falhou"),
          );
          await rodarProvasSemanais(opcoesDaProva).catch((erro) =>
            app.log.error({ erro }, "Provas semanais dos agentes falharam"),
          );
          await refazerFichas(opcoesDoRelacionamento).catch((erro) =>
            app.log.error({ erro }, "Ficha viva dos contatos falhou"),
          );
          // M12-05: a manutenção de madrugada da memória e as ligações por indício, sem IA.
          await manterMemorias(banco.pool, app.log).catch((erro) =>
            app.log.error({ erro }, "Manutenção da memória falhou"),
          );
          await ligarIndicios(banco.pool, app.log).catch((erro) =>
            app.log.error({ erro }, "Ligações por indício falharam"),
          );
          await gerarContratos(banco.pool, new Date(), {
            pagamentos: cofre
              ? { cofre, conectores: deps.conectoresDePagamento ?? conectoresDeVerdade }
              : null,
            enviar: (empresaId, mensagemId, segundos) => enfileirarEnvio(empresaId, mensagemId, segundos),
          });
          await avisarFimDosContratos(banco.pool);
          await avisarVencimentos(banco.pool);
          // A conta de pagamentos de cada empresa, de 6 em 6 horas (M10-04): a chave e os avisos no gateway.
          if (cofre)
            await conferirContasDePagamentos(
              banco.pool,
              cofre,
              deps.conectoresDePagamento ?? conectoresDeVerdade,
              config.acesso?.urlPublica ?? "",
            ).catch((erro) => app.log.error({ erro }, "Pagamentos: falha na conferência das contas"));
          if (devolvidas > 0) app.log.warn({ evento: "agente.sem_sinal", devolvidas }, "Tarefas devolvidas");
        }),
      );
    });
    registrarRotaDaAuditoria(app, verificador, banco.pool);
    registrarRotasDoAdministrador(app, verificador, banco.pool);
    registrarRotasDaConta(app, login, poolDoLogin, banco.pool);
    registrarRotasDoSuporte(app, {
      login,
      poolAcesso: poolDoLogin,
      poolApp: banco.pool,
      arquivos: servicosDosAnexos,
    });
    registrarRotasDosConvites(app, {
      login,
      verificador,
      poolApp: banco.pool,
      poolAcesso: poolDoLogin,
      carteiro,
      urlPublica: config.acesso.urlPublica,
      conferirSenhasVazadas: config.acesso.conferirSenhasVazadas,
    });
    registrarRotasDoTelegram(app, {
      login,
      poolAcesso: poolDoLogin,
      poolApp: banco.pool,
      bot,
      receber: async (atualizacao) => {
        // Sem repetir: vincular e as travas não podem rodar duas vezes (tratarAtualizacao não lança pelo envio).
        await fila.send(FILA_TELEGRAM, { atualizacao, rastreio: levarRastreio() }, { retryLimit: 0 });
      },
    });
    if (bot && opcoesDoBot) {
      const urlDoWebhook = `${config.acesso.urlPublica}/api/telegram/webhook`;
      trabalhos.push(async () => {
        await fila.createQueue(FILA_TELEGRAM);
        type MensagemNaFila = {
          atualizacao: Parameters<typeof tratarAtualizacao>[1];
          rastreio?: RastreioLevado;
        };
        await fila.work<MensagemNaFila | Parameters<typeof tratarAtualizacao>[1]>(
          FILA_TELEGRAM,
          async (lote) => {
            for (const t of lote) {
              // As mensagens que já estavam na fila antes do rastreio vêm sem o envelope.
              const m = "atualizacao" in t.data ? t.data : { atualizacao: t.data };
              await continuarRastreio(m.rastreio, "telegram", () =>
                tratarAtualizacao(opcoesDoBot, m.atualizacao),
              );
            }
          },
        );
        // A cada minuto: respostas que não chegaram ao Telegram (servidor reiniciado, Telegram fora do ar).
        await fila.createQueue(FILA_TELEGRAM_ENTREGAS);
        await fila.schedule(FILA_TELEGRAM_ENTREGAS, "* * * * *");
        await fila.work(FILA_TELEGRAM_ENTREGAS, () =>
          continuarRastreio(null, FILA_TELEGRAM_ENTREGAS, async () => {
            const n = await entregarPendentesNoTelegram(opcoesDoBot);
            if (n > 0)
              app.log.info({ evento: "telegram.entregas", n }, "Respostas atrasadas entregues no Telegram");
          }),
        );
        // Ligar o webhook não segura a subida da API: se o Telegram não responder, tenta de novo a cada minuto. O
        // cartão de Meu perfil só deixa gerar código depois que o webhook ligou.
        const ligarBot = async () => {
          try {
            const usuario = await bot.carteiro.quemSouEu();
            await bot.carteiro.ligarWebhook(urlDoWebhook, bot.segredo);
            await bot.carteiro.definirComandos(COMANDOS_LIGADOS);
            usuarioDoBot = usuario;
            app.log.info({ evento: "telegram.ligado", bot: usuario }, "Bot do Telegram ligado");
          } catch (erro) {
            app.log.error({ erro }, "Telegram: o bot não ligou; tenta de novo em 1 minuto");
            setTimeout(() => void ligarBot(), 60_000).unref();
          }
        };
        void ligarBot();
      });
    }
    registrarRotasDoWhatsapp(app, {
      login,
      poolAcesso: poolDoLogin,
      poolApp: banco.pool,
      meta,
      empresaDoMagoOs: config.meta?.empresa ?? null,
      equipe: opcoesDoWhatsapp,
      receber: async (aviso) => {
        await fila.send(FILA_WHATSAPP, { aviso, rastreio: levarRastreio() }, { retryLimit: 0 });
      },
    });
    if (opcoesDoWhatsapp) {
      trabalhos.push(async () => {
        if (meta) {
          await fila.createQueue(FILA_WHATSAPP);
          await fila.work<{ aviso: Parameters<typeof tratarAvisoDaMeta>[1]; rastreio?: RastreioLevado }>(
            FILA_WHATSAPP,
            async (lote) => {
              for (const t of lote)
                await continuarRastreio(t.data.rastreio, FILA_WHATSAPP, () =>
                  tratarAvisoDaMeta(opcoesDoWhatsapp, t.data.aviso),
                );
            },
          );
        }
        await fila.createQueue(FILA_WHATSAPP_ENTREGAS);
        await fila.schedule(FILA_WHATSAPP_ENTREGAS, "* * * * *");
        await fila.work(FILA_WHATSAPP_ENTREGAS, () =>
          continuarRastreio(null, FILA_WHATSAPP_ENTREGAS, async () => {
            const n = await entregarPendentesNoWhatsapp(opcoesDoWhatsapp);
            if (n > 0)
              app.log.info({ evento: "whatsapp.entregas", n }, "Respostas atrasadas entregues no WhatsApp");
          }),
        );
        // O número do Mago OS (para o link do wa.me): não segura a subida; tenta de novo a cada minuto.
        if (!meta) return;
        const descobrir = async () => {
          try {
            await meta.carteiro.descobrirNumero();
            app.log.info({ evento: "whatsapp.ligado" }, "WhatsApp da plataforma ligado");
          } catch (erro) {
            app.log.error(
              { erro: (erro as Error).message },
              "WhatsApp: a Meta não respondeu; tenta de novo em 1 minuto",
            );
            setTimeout(() => void descobrir(), 60_000).unref();
          }
        };
        void descobrir();
      });
    }
    registrarRotasDaParadaDaPlataforma(app, {
      login,
      poolAcesso: poolDoLogin,
      poolApp: banco.pool,
      acordar: acordarAgente,
    });
    registrarRotasDasContas(app, {
      login,
      poolAcesso: poolDoLogin,
      carteiro,
      urlPublica: config.acesso.urlPublica,
      conferirSenhasVazadas: config.acesso.conferirSenhasVazadas,
    });
    interno = {
      motor: opcoesDoMotor,
      rotinas: opcoesDasRotinas,
      bot: bot ? opcoesDoBot : null,
      anexos: servicosDosAnexos,
      webhooks: opcoesDosWebhooks,
    };
  } else {
    app.log.warn("Login desligado: DATABASE_URL_ACESSO não foi informada (só permitido no Mac)");
  }
  return { app, trabalhos, interno };
}
