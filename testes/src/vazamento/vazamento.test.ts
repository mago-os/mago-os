/**
 * Teste de vazamento entre empresas em todas as partes (M6-01, decisão 1 da spec do M6).
 *
 * Duas empresas com os mesmos perfis. A empresa B usa o sistema inteiro pela API de verdade (todas as rotas, as
 * ferramentas dos agentes internos e do MCP, o Telegram), e cada pedido dela fica gravado. Depois a empresa A repete
 * cada pedido, com os mesmos ids da B, pelo administrador (e, nas consultas, também pelo gestor e pelo funcionário).
 * Nada do que a A recebe pode ter um id ou um texto da B, e as linhas da B não podem mudar. Os canais (Telegram,
 * tempo real, push e e-mail) e os trabalhos da fila são conferidos do mesmo jeito, e no fim nenhuma linha de uma
 * empresa aponta para um id da outra.
 *
 * Rota nova: entra no roteiro da empresa B (função usarTudo) ou na lista FORA, com o motivo. Sem isso, o primeiro
 * teste fica vermelho.
 */
import type { AtualizacaoDoTelegram } from "@mago-os/contratos";
import { embaralharSenha } from "@mago-os/nucleo/acesso";
import { cuidarDosAlertasDaAgenda } from "@mago-os/nucleo/agenda";
import { rodarExecucao, verificarAprovacoesVencidas } from "@mago-os/nucleo/agentes-internos";
import { cuidarDosAnexos } from "@mago-os/nucleo/anexos/servico";
import { enviarPushPendentes, verificarPrazos } from "@mago-os/nucleo/avisos/notificacoes";
import { type BancoTemporario, criarBancoTemporario } from "@mago-os/nucleo/banco-temporario";
import { type ChamadaDeFerramenta, modelosFalsos } from "@mago-os/nucleo/contas-de-ia";
import { criarCanal, receberMensagem } from "@mago-os/nucleo/conversas";
import { comEmpresa } from "@mago-os/nucleo/empresa";
import { cuidarDasRotinas } from "@mago-os/nucleo/rotinas";
import {
  avisarNoTelegram,
  cuidarDasAprovacoesNoTelegram,
  entregarPendentesNoTelegram,
  resumoDoDiaNoTelegram,
  tratarAtualizacao,
} from "@mago-os/nucleo/telegram";
import { cuidarDosWebhooks } from "@mago-os/nucleo/webhooks";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bancoDisponivel } from "../preparar-banco.ts";
import { idsDasEmpresas, referenciasCruzadas, retratoDaEmpresa, vazamentosNoTexto } from "./marcas.ts";
import { type ApiDeTeste, CHAVE_DE_IA, montarApiDeTeste, SITE, TOKEN_DO_PLANO } from "./montar-api.ts";

const SENHA = "uma frase longa e boa para entrar";
const SILENCIO = { info() {}, warn() {}, error() {} };
type Sigla = "A" | "B";
const MARCA: Record<Sigla, string> = { A: "Azq7", B: "Bzq7" };
/** Conta do Telegram de cada administrador. */
const TELEGRAM: Record<Sigla, number> = { A: 7101, B: 7102 };
const TELEGRAM_DO_FUNCIONARIO: Record<Sigla, number> = { A: 7201, B: 7202 };

/**
 * Rotas fora do roteiro, com o motivo. Cada uma é coberta de outro jeito (nesta mesma suíte ou num teste próprio).
 */
const FORA: Record<string, string> = {
  "GET /email/servidor":
    "e-mail da empresa (M13-06): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não cria canal com a caixa, não lista nem libera os filtrados (404) e não vê as conversas",
  "GET /email/app-do-workspace":
    "e-mail da empresa (M13-06): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não cria canal com a caixa, não lista nem libera os filtrados (404) e não vê as conversas",
  "PUT /email/app-do-workspace":
    "e-mail da empresa (M13-06): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não cria canal com a caixa, não lista nem libera os filtrados (404) e não vê as conversas",
  "POST /canais/email":
    "e-mail da empresa (M13-06): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não cria canal com a caixa, não lista nem libera os filtrados (404) e não vê as conversas",
  "POST /canais/:id/email":
    "e-mail da empresa (M13-06): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não cria canal com a caixa, não lista nem libera os filtrados (404) e não vê as conversas",
  "GET /email/filtrados":
    "e-mail da empresa (M13-06): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não cria canal com a caixa, não lista nem libera os filtrados (404) e não vê as conversas",
  "POST /email/filtrados/:id/liberar":
    "e-mail da empresa (M13-06): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não cria canal com a caixa, não lista nem libera os filtrados (404) e não vê as conversas",
  "GET /email/caixas":
    "e-mail da empresa (M13-06, visão E-mails): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não vê as caixas, não escreve pela caixa, não lê o e-mail formatado (404) e não vê, não cria nem apaga rascunhos",
  "POST /email/escrever":
    "e-mail da empresa (M13-06, visão E-mails): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não vê as caixas, não escreve pela caixa, não lê o e-mail formatado (404) e não vê, não cria nem apaga rascunhos",
  "GET /conversas-com-contatos/:id/mensagens/:mensagemId/html":
    "e-mail da empresa (M13-06, visão E-mails): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não vê as caixas, não escreve pela caixa, não lê o e-mail formatado (404) e não vê, não cria nem apaga rascunhos",
  "GET /email/rascunhos":
    "e-mail da empresa (M13-06, visão E-mails): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não vê as caixas, não escreve pela caixa, não lê o e-mail formatado (404) e não vê, não cria nem apaga rascunhos",
  "POST /email/rascunhos":
    "e-mail da empresa (M13-06, visão E-mails): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não vê as caixas, não escreve pela caixa, não lê o e-mail formatado (404) e não vê, não cria nem apaga rascunhos",
  "PUT /email/rascunhos/:id":
    "e-mail da empresa (M13-06, visão E-mails): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não vê as caixas, não escreve pela caixa, não lê o e-mail formatado (404) e não vê, não cria nem apaga rascunhos",
  "DELETE /email/rascunhos/:id":
    "e-mail da empresa (M13-06, visão E-mails): o roteiro não tem caixa de e-mail (pede o servidor IMAP); email.test.ts confere que a outra empresa não vê as caixas, não escreve pela caixa, não lê o e-mail formatado (404) e não vê, não cria nem apaga rascunhos",
  "GET /integracoes/provedores":
    "integrações (M13-01): o roteiro não tem provedor de integração (o primeiro de verdade chega na M13-02); integracoes.test.ts confere que a outra empresa não vê, não testa e não desliga (404) e que o banco não mostra a conexão",
  "GET /integracoes/conexoes":
    "integrações (M13-01): o roteiro não tem provedor de integração (o primeiro de verdade chega na M13-02); integracoes.test.ts confere que a outra empresa não vê, não testa e não desliga (404) e que o banco não mostra a conexão",
  "POST /integracoes/conexoes":
    "integrações (M13-01): o roteiro não tem provedor de integração (o primeiro de verdade chega na M13-02); integracoes.test.ts confere que a outra empresa não vê, não testa e não desliga (404) e que o banco não mostra a conexão",
  "GET /integracoes/retorno":
    "integrações (M13-01): o roteiro não tem provedor de integração (o primeiro de verdade chega na M13-02); integracoes.test.ts confere que a outra empresa não vê, não testa e não desliga (404) e que o banco não mostra a conexão",
  "POST /integracoes/conexoes/:id/testar":
    "integrações (M13-01): o roteiro não tem provedor de integração (o primeiro de verdade chega na M13-02); integracoes.test.ts confere que a outra empresa não vê, não testa e não desliga (404) e que o banco não mostra a conexão",
  "POST /integracoes/conexoes/:id/reconectar":
    "integrações (M13-01): o roteiro não tem provedor de integração (o primeiro de verdade chega na M13-02); integracoes.test.ts confere que a outra empresa não vê, não testa e não desliga (404) e que o banco não mostra a conexão",
  "POST /integracoes/conexoes/:id/responsavel":
    "integrações (M13-01): o roteiro não tem provedor de integração (o primeiro de verdade chega na M13-02); integracoes.test.ts confere que a outra empresa não vê, não testa e não desliga (404) e que o banco não mostra a conexão",
  "DELETE /integracoes/conexoes/:id":
    "integrações (M13-01): o roteiro não tem provedor de integração (o primeiro de verdade chega na M13-02); integracoes.test.ts confere que a outra empresa não vê, não testa e não desliga (404) e que o banco não mostra a conexão",
  "GET /integracoes/agendas":
    "agendas do Google (M13-02): o roteiro não tem conta do Google ligada; agenda-google.test.ts confere que o colega e a outra empresa não leem, não mudam e não tiram as agendas de outra pessoa (404 ou 403)",
  "GET /integracoes/conexoes/:id/agendas":
    "agendas do Google (M13-02): o roteiro não tem conta do Google ligada; agenda-google.test.ts confere que o colega e a outra empresa não leem, não mudam e não tiram as agendas de outra pessoa (404 ou 403)",
  "POST /integracoes/conexoes/:id/agendas":
    "agendas do Google (M13-02): o roteiro não tem conta do Google ligada; agenda-google.test.ts confere que o colega e a outra empresa não leem, não mudam e não tiram as agendas de outra pessoa (404 ou 403)",
  "POST /integracoes/agendas/:id":
    "agendas do Google (M13-02): o roteiro não tem conta do Google ligada; agenda-google.test.ts confere que o colega e a outra empresa não leem, não mudam e não tiram as agendas de outra pessoa (404 ou 403)",
  "DELETE /integracoes/agendas/:id":
    "agendas do Google (M13-02): o roteiro não tem conta do Google ligada; agenda-google.test.ts confere que o colega e a outra empresa não leem, não mudam e não tiram as agendas de outra pessoa (404 ou 403)",
  "POST /integracoes/agendas/:id/sincronizar":
    "agendas do Google (M13-02): o roteiro não tem conta do Google ligada; agenda-google.test.ts confere que o colega e a outra empresa não leem, não mudam e não tiram as agendas de outra pessoa (404 ou 403)",
  "POST /conversas-com-contatos/:id/mensagens/:mensagemId/traducao":
    "ver em português (decisão 0143): pede o modelo do agente do canal (sem modelo no roteiro); atendimento.test.ts confere que a outra empresa recebe 404",
  "POST /conversas-com-contatos/:id/mensagens/:mensagemId/reacao":
    "reagir com emoji (decisão 0149): pede uma mensagem que chegou pela Evolution com o número conectado; mensagens.test.ts confere que a outra empresa recebe 404",
  "POST /conversas-com-contatos/:id/sugestoes":
    "pedir uma sugestão (decisão 0150): pede o agente do canal ligado com um modelo (sem modelo no roteiro); passagem.test.ts confere que a outra empresa recebe 404",
  "POST /contatos/:id/ficha/sugestao":
    "sugerir correção (decisão 0138): pede o modelo do coordenador (sem modelo no roteiro); contatos.test.ts confere que quem não vê o contato e a outra empresa recebem 404",
  "GET /conversas/rascunhos/:id":
    "navegação (M12-17): o rascunho só nasce de uma execução do coordenador (sem modelo no roteiro); navegacao.test.ts confere que outra pessoa e outra empresa recebem rascunho null",
  "POST /conversas/:id/confirmacoes/:confirmacaoId":
    "a ação guardada só nasce de uma execução do coordenador por voz (sem modelo no roteiro); conversa-falada.test.ts confere que outra pessoa e outra empresa recebem 404 e nada roda",
  "POST /ia/contas/:id/tempo-real":
    "voz em tempo real (M12-16): o roteiro não tem conta de voz em tempo real nem provedor; voz-em-tempo-real.test.ts confere que outra empresa não vê a configuração, a conta nem a sessão (404)",
  "GET /voz":
    "voz em tempo real (M12-16): o roteiro não tem conta de voz em tempo real nem provedor; voz-em-tempo-real.test.ts confere que outra empresa não vê a configuração, a conta nem a sessão (404)",
  "POST /voz/configuracao":
    "voz em tempo real (M12-16): o roteiro não tem conta de voz em tempo real nem provedor; voz-em-tempo-real.test.ts confere que outra empresa não vê a configuração, a conta nem a sessão (404)",
  "GET /voz/minha":
    "voz em tempo real (M12-16): o roteiro não tem conta de voz em tempo real nem provedor; voz-em-tempo-real.test.ts confere que outra empresa não vê a configuração, a conta nem a sessão (404)",
  "POST /voz/minha":
    "voz em tempo real (M12-16): o roteiro não tem conta de voz em tempo real nem provedor; voz-em-tempo-real.test.ts confere que outra empresa não vê a configuração, a conta nem a sessão (404)",
  "POST /voz/sessoes":
    "voz em tempo real (M12-16): o roteiro não tem conta de voz em tempo real nem provedor; voz-em-tempo-real.test.ts confere que outra empresa não vê a configuração, a conta nem a sessão (404)",
  "POST /voz/sessoes/:id/minuto":
    "voz em tempo real (M12-16): o roteiro não tem conta de voz em tempo real nem provedor; voz-em-tempo-real.test.ts confere que outra empresa não vê a configuração, a conta nem a sessão (404)",
  "POST /voz/sessoes/:id/encerrar":
    "voz em tempo real (M12-16): o roteiro não tem conta de voz em tempo real nem provedor; voz-em-tempo-real.test.ts confere que outra empresa não vê a configuração, a conta nem a sessão (404)",
  "POST /agentes/:id/voz/amostra":
    "devolve o áudio de uma frase fixa, sem dado da empresa; sem conta que fala no teste, responde 400 (resposta-em-audio.test.ts confere a amostra e a outra empresa)",
  "GET /meu-financeiro/reembolsos/:id/comprovante":
    "redireciona para o link do depósito (não JSON); só o da própria pessoa (financeiro-meu-financeiro.test.ts)",
  "GET /financeiro/reembolsos/:id/comprovante":
    "redireciona para o link do depósito (não JSON); a outra empresa não acha o pedido (financeiro-meu-financeiro.test.ts)",
  "GET /financeiro/lancamentos/:id/comprovantes/:comprovante":
    "redireciona para o link do depósito (não JSON); financeiro-lancamentos.test.ts confere que a outra empresa recebe 404",
  "GET /atendimento/chamados/:id/anexos/:anexo":
    "redireciona para o link do depósito (não JSON); atendimento-chamados.test.ts confere que a outra empresa recebe 404",
  "DELETE /atendimento/chamados/:id/anexos/:anexo":
    "apaga o anexo (não lista nada); atendimento-chamados.test.ts confere que a outra empresa recebe 404",
  "GET /vendas/midias/:id/arquivo":
    "redireciona para o link do depósito (não JSON); midias.test.ts confere que a outra empresa recebe 404",
  "GET /conhecimento/:id/arquivo":
    "redireciona para o link do depósito (não JSON); conhecimento.test.ts confere que a outra empresa recebe 404",
  "POST /vendas/funis/:id/qualificacao/sugerir":
    "chama a IA pela conta do coordenador; qualificacao.test.ts confere que a outra empresa não acha o funil",
  "POST /publico/pagamentos/:gateway/:conta":
    "pública, os avisos do gateway com o token próprio; financeiro-pagamentos.test.ts confere o token e a conta de outra empresa",
  "POST /vendas/midias/sugerir-descricao":
    "chama a IA pelo modelo que lê imagens, com a imagem enviada no pedido (nada da empresa volta); midias.test.ts confere a permissão e a recusa sem modelo",
  "POST /vendas/cadencias/sugerir":
    "chama a IA pela conta do coordenador; cadencias.test.ts confere que a outra empresa não acha o funil",
  "GET /vendas/propostas/:id/pdf":
    "devolve o PDF, não JSON; propostas.test.ts confere que a outra empresa recebe 404",
  "GET /vendas/propostas/:id/comprovante":
    "devolve o PDF, não JSON; propostas.test.ts confere que a outra empresa recebe 404",
  "GET /publico/propostas/:codigo":
    "pública, pelo código do link da proposta (derivado do segredo do servidor); propostas.test.ts confere o link inventado, o de outra empresa, o vencido e o substituído",
  "GET /publico/propostas/:codigo/pdf":
    "pública, pelo código do link: só o PDF dessa proposta (propostas.test.ts)",
  "GET /publico/propostas/:codigo/logo":
    "pública, pelo código do link: só o logo da empresa dela (propostas.test.ts)",
  "POST /publico/propostas/:codigo/codigo":
    "pública, pelo código do link: o código do aceite vai pela conversa do contato, com limites (propostas.test.ts)",
  "POST /publico/propostas/:codigo/aceitar":
    "pública, pelo código do link e o código da conversa, com a trava de 5 erros (propostas.test.ts)",
  "POST /publico/propostas/:codigo/recusar": "pública, pelo código do link (propostas.test.ts)",
  "GET /atendimento/central/imagens/:id":
    "redireciona para o link do depósito (não JSON); central-de-ajuda.test.ts confere que a outra empresa recebe 404",
  "GET /publico/ajuda/:endereco":
    "pública, pelo endereço da central no ar: só o publicado da empresa dela (central-de-ajuda.test.ts)",
  "GET /publico/ajuda/:endereco/busca":
    "pública, pelo endereço: só os trechos publicados da empresa dela (central-de-ajuda.test.ts)",
  "GET /publico/ajuda/:endereco/artigos/:id":
    "pública, pelo endereço: o artigo de outra empresa ou em rascunho dá 404 (central-de-ajuda.test.ts)",
  "POST /publico/ajuda/:endereco/artigos/:id/voto":
    "pública, pelo endereço: um voto por endereço de internet, com limite (central-de-ajuda.test.ts)",
  "POST /publico/ajuda/:endereco/nao-achei":
    "pública, pelo endereço: abre o chamado na empresa da central, com limites (central-de-ajuda.test.ts)",
  "GET /publico/ajuda/:endereco/logo":
    "pública, pelo endereço: só o logo da empresa dela, não JSON (central-de-ajuda.test.ts)",
  "GET /publico/ajuda/:endereco/imagens/:id":
    "pública, redireciona para o depósito: só imagem de artigo publicado da empresa dela (central-de-ajuda.test.ts)",
  "GET /conta/empresas/:id/logo":
    "devolve a imagem, não JSON; marca-da-empresa.test.ts confere que quem não tem vínculo recebe 404",
  "GET /saude": "pública, sem dado de empresa (a saúde da API e do banco)",
  "GET /acesso/estado": "da pessoa, não da empresa (esquema acesso); testada no login",
  "GET /acesso/aparelhos": "aparelhos da própria pessoa (esquema acesso); testada em aparelhos.test",
  "POST /acesso/aparelhos/desconectar": "aparelhos da própria pessoa; testada em aparelhos.test",
  "POST /acesso/aparelhos/desconectar-outros": "aparelhos da própria pessoa; testada em aparelhos.test",
  "GET /acesso/avisos": "avisos de aparelho novo da própria pessoa; testada em aparelhos.test",
  "POST /acesso/avisos/responder": "avisos de aparelho novo da própria pessoa; testada em aparelhos.test",
  "GET /acesso/*": "o login (Better Auth), antes de existir empresa ativa",
  "POST /acesso/*": "o login (Better Auth), antes de existir empresa ativa",
  "GET /acesso/convite/:codigo": "pública, pelo código de uso único do convite; testada em convites.test",
  "POST /acesso/convite/aceitar": "pública, pelo código de uso único do convite; testada em convites.test",
  "POST /acesso/convite-de-empresa/preparar-google":
    "pública, pelo código do convite de empresa; contas.test",
  "GET /acesso/convite-de-empresa/:codigo": "pública, pelo código do convite de empresa; contas.test",
  "POST /acesso/convite-de-empresa/criar": "pública, pelo código do convite de empresa; contas.test",
  "GET /plataforma/regras": "só o Dono da plataforma, que cuida de todas as empresas por definição",
  "PUT /plataforma/regras": "só o Dono da plataforma",
  "GET /plataforma/suporte": "só o Dono da plataforma",
  "PUT /plataforma/suporte": "só o Dono da plataforma",
  "GET /suporte":
    "só diz se o suporte da plataforma está no ar; os pedidos da pessoa rodam na empresa do suporte, filtrados por ela (testes/src/suporte-da-plataforma.test.ts)",
  "POST /suporte/pedidos":
    "o pedido vai para a empresa do suporte, nunca para a empresa ativa (suporte-da-plataforma.test.ts)",
  "GET /suporte/pedidos":
    "só os pedidos da própria pessoa, na empresa do suporte (suporte-da-plataforma.test.ts)",
  "GET /suporte/pedidos/:id":
    "só os pedidos da própria pessoa, na empresa do suporte (suporte-da-plataforma.test.ts)",
  "POST /suporte/pedidos/:id/mensagens":
    "só nos pedidos da própria pessoa, na empresa do suporte (suporte-da-plataforma.test.ts)",
  "POST /suporte/pedidos/:id/anexos":
    "a imagem só entra nos pedidos da própria pessoa, na empresa do suporte (suporte-da-plataforma.test.ts)",
  "GET /suporte/pedidos/:id/anexos/:anexo":
    "só as imagens dos pedidos da própria pessoa, na empresa do suporte (suporte-da-plataforma.test.ts)",
  "DELETE /suporte/pedidos/:id/anexos/:anexo":
    "só as imagens que a própria pessoa mandou, nos pedidos dela (suporte-da-plataforma.test.ts)",
  "GET /plataforma/agentes/paradas": "só o Dono da plataforma",
  "POST /plataforma/agentes/parar-todos": "só o Dono da plataforma",
  "POST /plataforma/agentes/retomar-todos": "só o Dono da plataforma",
  "POST /agentes/importacao":
    'cria um agente ou muda as instruções de um da própria empresa; importar-agente.test.ts confere que a outra empresa recebe "Agente não encontrado" e que nada muda',
  "POST /agentes/:id/liberar":
    "só com o agente pausado por passar do limite (este roteiro não pausa); limite-custo-e-sessao.test.ts confere que a outra empresa recebe 404",
  "POST /agentes/:id/revogar-chave-da-pausa":
    "só com o agente pausado por passar do limite (este roteiro não pausa); limite-custo-e-sessao.test.ts confere que a outra empresa recebe 404",
  "GET /plataforma/empresas": "só o Dono da plataforma",
  "POST /plataforma/empresas/convites": "só o Dono da plataforma",
  "POST /plataforma/empresas/convites/:id/reenviar": "só o Dono da plataforma",
  "POST /plataforma/empresas/convites/:id/cancelar": "só o Dono da plataforma",
  "POST /interno/evolution/avisos":
    "sem sessão: só a Evolution, pela rede interna, com o segredo; a empresa vem no nome da instância e o banco confere (canais.test)",
  "GET /balao.js": "pública, sem nenhum dado (o script da linha de código do balão do site, M8-07)",
  "GET /balao/quadro.js": "pública, sem nenhum dado (o script do quadro do balão)",
  "GET /balao/quadro.css": "pública, sem nenhum dado (o estilo do quadro do balão)",
  "GET /balao/:chave":
    "pública, pela chave do balão: a página do quadro, sem dado de empresa (balao.test confere a chave e os domínios)",
  "GET /balao/:chave/configuracao":
    "pública, pela chave: o nome, a cor e a política do balão, só para os domínios do canal (balao.test)",
  "GET /balao/:chave/desafio": "pública, pela chave: só o desafio da prova de trabalho (balao.test)",
  "GET /balao/:chave/central":
    "pública, pela chave: só os artigos publicados da central da empresa do canal, com a opção ligada (central-de-ajuda.test)",
  "GET /publico/portal/:endereco":
    "página pública do portal, sem login: a empresa pelo endereço (portal-do-cliente.test.ts)",
  "GET /publico/portal/:endereco/logo":
    "o logo da página pública do portal, sem login (portal-do-cliente.test.ts)",
  "POST /publico/portal/:endereco/link":
    "pedir o link por e-mail, sem login: resposta sempre igual e o link só da empresa do endereço (portal-do-cliente.test.ts)",
  "POST /publico/portal/:endereco/codigo":
    "pedir o código pelo WhatsApp, sem login: resposta sempre igual (portal-do-cliente.test.ts)",
  "POST /publico/portal/:endereco/entrar":
    "entrar com o link ou o código: o de uma empresa não entra na outra (portal-do-cliente.test.ts)",
  "GET /publico/portal/:endereco/eu":
    "sessão do cliente, não da equipe: a de uma empresa não vale na outra (portal-do-cliente.test.ts)",
  "POST /publico/portal/:endereco/sair": "sessão do cliente (portal-do-cliente.test.ts)",
  "POST /publico/portal/:endereco/sair-de-todos": "sessão do cliente (portal-do-cliente.test.ts)",
  "POST /publico/portal/:endereco/email":
    "sessão do cliente: trocar o e-mail com código (portal-do-cliente.test.ts)",
  "POST /publico/portal/:endereco/email/confirmar":
    "sessão do cliente: trocar o e-mail com código (portal-do-cliente.test.ts)",
  "GET /publico/portal/:endereco/inicio": "sessão do cliente, no alcance dele (portal-chamados.test.ts)",
  "GET /publico/portal/:endereco/chamados": "sessão do cliente, no alcance dele (portal-chamados.test.ts)",
  "GET /publico/portal/:endereco/categorias": "sessão do cliente (portal-chamados.test.ts)",
  "POST /publico/portal/:endereco/chamados": "sessão do cliente (portal-chamados.test.ts)",
  "GET /publico/portal/:endereco/chamados/:id":
    "sessão do cliente, no alcance dele (portal-chamados.test.ts)",
  "POST /publico/portal/:endereco/chamados/:id/responder":
    "sessão do cliente, no alcance dele (portal-chamados.test.ts)",
  "POST /publico/portal/:endereco/chamados/:id/encerrar":
    "sessão do cliente, no alcance dele (portal-chamados.test.ts)",
  "POST /publico/portal/:endereco/chamados/:id/anexos":
    "sessão do cliente, no alcance dele (portal-chamados.test.ts)",
  "GET /publico/portal/:endereco/chamados/:id/anexos/:anexo":
    "sessão do cliente, no alcance dele (portal-chamados.test.ts)",
  "DELETE /publico/portal/:endereco/chamados/:id/anexos/:anexo":
    "sessão do cliente, só o anexo que ele mandou (portal-chamados.test.ts)",
  "GET /publico/portal/:endereco/projetos": "sessão do cliente, no alcance dele (portal-projetos.test.ts)",
  "GET /publico/portal/:endereco/projetos/:id":
    "sessão do cliente, no alcance dele (portal-projetos.test.ts)",
  "GET /publico/portal/:endereco/tarefas/:id": "sessão do cliente, no alcance dele (portal-projetos.test.ts)",
  "POST /publico/portal/:endereco/tarefas/:id/comentarios":
    "sessão do cliente, no alcance dele (portal-projetos.test.ts)",
  "POST /publico/portal/:endereco/entregas/:id/codigo":
    "sessão do cliente, no alcance dele (portal-projetos.test.ts)",
  "POST /publico/portal/:endereco/entregas/:id/aprovar":
    "sessão do cliente, no alcance dele (portal-projetos.test.ts)",
  "POST /publico/portal/:endereco/entregas/:id/ajuste":
    "sessão do cliente, no alcance dele (portal-projetos.test.ts)",
  "GET /publico/portal/:endereco/tarefas/:id/anexos/:anexo":
    "sessão do cliente, no alcance dele (portal-projetos.test.ts)",
  "GET /publico/portal/:endereco/faturas": "sessão do cliente, no alcance dele (portal-financeiro.test.ts)",
  "GET /publico/portal/:endereco/faturas/:id/recibo":
    "sessão do cliente, no alcance dele (portal-financeiro.test.ts)",
  "POST /publico/portal/:endereco/faturas/:id/segunda-via":
    "sessão do cliente, no alcance dele; vira chamado (portal-financeiro.test.ts)",
  "GET /publico/portal/:endereco/propostas": "sessão do cliente, no alcance dele (portal-financeiro.test.ts)",
  "GET /publico/portal/:endereco/contratos": "sessão do cliente, no alcance dele (portal-financeiro.test.ts)",
  "POST /publico/portal/:endereco/pesquisas/:id":
    "sessão do cliente, só a pesquisa do próprio contato (satisfacao.test.ts)",
  "GET /publico/convites/:codigo":
    "link público do convite ao contato, pela chave e a assinatura do servidor (agenda-cliente.test.ts)",
  "GET /publico/convites/:codigo/logo":
    "link público do convite ao contato, pela chave e a assinatura do servidor (agenda-cliente.test.ts)",
  "POST /publico/convites/:codigo/resposta":
    "link público do convite ao contato, pela chave e a assinatura do servidor (agenda-cliente.test.ts)",
  "POST /publico/google/agenda":
    "aviso do Google sem dados: confere o id do canal e o segredo e só antecipa a leitura da agenda (canais.ts)",
  "GET /publico/agendamentos/pessoa/:endereco/:apelido":
    "link público da pessoa pelo endereço e o apelido, só ligado e só o nome da empresa e de quem atende (agenda-link.test.ts)",
  "GET /publico/agendamentos/:codigo":
    "link público de agendamento, pela chave e a assinatura do servidor (agenda-link.test.ts)",
  "GET /publico/agendamentos/:codigo/logo":
    "link público de agendamento, pela chave e a assinatura do servidor (agenda-link.test.ts)",
  "GET /publico/agendamentos/:codigo/horarios":
    "link público de agendamento, pela chave e a assinatura do servidor (agenda-link.test.ts)",
  "GET /publico/agendamentos/:codigo/desafio":
    "link público de agendamento, pela chave e a assinatura do servidor (agenda-link.test.ts)",
  "POST /publico/agendamentos/:codigo/marcar":
    "link público de agendamento, pela chave e a assinatura do servidor (agenda-link.test.ts)",
  "GET /publico/convites/:codigo/horarios":
    "link público do convite ao contato, pela chave e a assinatura do servidor (agenda-link.test.ts)",
  "POST /publico/convites/:codigo/remarcar":
    "link público do convite ao contato, pela chave e a assinatura do servidor (agenda-link.test.ts)",
  "GET /publico/pesquisas/:codigo":
    "link público da pesquisa, pelo código de 43 caracteres (satisfacao.test.ts)",
  "POST /publico/pesquisas/:codigo":
    "link público da pesquisa, pelo código de 43 caracteres (satisfacao.test.ts)",
  "POST /balao/:chave/visitante":
    "pública, pela chave e a prova de trabalho; a empresa vem da chave, pelo banco (balao.test)",
  "POST /balao/:chave/mensagens":
    "pública, pela chave e o código do visitante: só a conversa dele, com os limites (balao.test)",
  "GET /balao/:chave/mensagens":
    "pública, pela chave e o código do visitante: só a conversa dele, sem as notas internas (balao.test)",
  "POST /conversas-com-contatos/:id/mensagens/:mensagemId/transcrever":
    "a transcrição de novo de um áudio que chegou: só existe com a fila da transcrição (audio.test confere a outra empresa)",
  "POST /balao/:chave/whatsapp": "pública, pela chave e o código do visitante: o código dele (balao.test)",
  "GET /openapi.json": "pública, sem nenhum dado (a documentação da API, M7-02)",
  "GET /docs": "pública, sem nenhum dado (a documentação da API, M7-02)",
  "GET /mcp": "o MCP sem sessão só responde que não aceita; o POST /mcp está no roteiro",
  "DELETE /mcp": "o MCP sem sessão só responde que não aceita; o POST /mcp está no roteiro",
  "PUT /deposito-local":
    "link assinado de 5 minutos (é a própria permissão) e só existe no Mac; o S3 é igual",
  "GET /deposito-local":
    "link assinado de 5 minutos (é a própria permissão) e só existe no Mac; o S3 é igual",
  "GET /tempo-real":
    "WebSocket: a conexão da empresa A fica aberta durante todo o roteiro da B (teste dos canais)",
  "POST /conta/whatsapp/codigo":
    "o código de vínculo da própria pessoa: só com a Meta ligada (este roteiro não liga); testada em whatsapp.test",
  "POST /telegram/webhook":
    "o Telegram chama com o segredo; o roteiro usa o mesmo tratamento (tratarAtualizacao)",
};

interface Pessoa {
  id: string;
  email: string;
  vinculoId: string;
  cookie: string;
}
interface Empresa {
  sigla: Sigla;
  id: string;
  admin: Pessoa;
  gestor: Pessoa;
  func: Pessoa;
  /** Desligada no fim do roteiro (a ação de desligar alguém). */
  extra: Pessoa;
  ids: Record<string, string>;
  chaveDoAgente: string;
  /** A chave de API da empresa (M7-02), em nome do administrador, com todos os módulos. */
  chaveDeApi?: string;
}
interface Pedido {
  metodo: string;
  url: string;
  corpo?: unknown;
  rota: string;
  /** Pedido feito pela chave do agente (MCP e estou-vivo), não por uma pessoa. */
  peloAgente?: boolean;
  /** Pedido feito pela chave de API da empresa (M7-02). */
  pelaApi?: boolean;
  /** Ação que apaga ou encerra: a B só a faz depois que a A tentou. */
  destrutivo?: boolean;
}

describe.skipIf(!bancoDisponivel)("vazamento entre empresas em todas as partes (M6-01)", () => {
  let banco: BancoTemporario;
  let dono: pg.Client;
  let api: ApiDeTeste;
  let ip = 0;
  let numero = 50_000;
  const roteiro: Parameters<typeof modelosFalsos>[0] = [];
  const modelos = modelosFalsos(roteiro);
  const E = {} as Record<Sigla, Empresa>;
  /** Pedidos da empresa B, na ordem. */
  const pedidosDaB: Pedido[] = [];
  /** Ferramentas internas que a empresa B usou (pelo coordenador), com a entrada de cada uma. */
  const ferramentasDaB: {
    nome: string;
    entrada: Record<string, unknown>;
    papel: "coordenador" | "especialista";
  }[] = [];
  const avisosDoTempoReal: string[] = [];
  const pushes: { endpoint: string; texto: string }[] = [];

  // ---------------------------------------------------------------------------------------------- ajudantes

  async function criarPessoa(
    empresaId: string,
    nome: string,
    email: string,
    perfil: string,
    area: string | null,
  ) {
    const p = await dono.query<{ id: string }>(
      "insert into pessoas (nome, email, email_verificado) values ($1, $2, true) returning id",
      [nome, email],
    );
    const id = p.rows[0]?.id as string;
    await dono.query(
      "insert into acesso.credenciais (pessoa_id, provedor, conta_no_provedor, senha) values ($1, 'credential', $2, $3)",
      [id, id, await embaralharSenha(SENHA)],
    );
    const v = await dono.query<{ id: string }>(
      `insert into vinculos (empresa_id, pessoa_id, perfil, area, situacao, convidado_em, entrou_em)
         values ($1, $2, $3, $4, 'ativo', now(), now()) returning id`,
      [empresaId, id, perfil, area],
    );
    ip += 1;
    const r = await api.app.inject({
      method: "POST",
      url: "/acesso/sign-in/email",
      headers: { origin: SITE, "content-type": "application/json", "x-forwarded-for": `198.18.61.${ip}` },
      payload: JSON.stringify({ email, password: SENHA }),
    });
    expect(r.statusCode, r.body).toBe(200);
    await dono.query(
      "update acesso.sessoes set dois_fatores_em = now(), dois_fatores_metodo = 'passkey' where pessoa_id = $1",
      [id],
    );
    await dono.query(
      "insert into acesso.passkeys (pessoa_id, chave_publica, credencial_id, tipo_aparelho) values ($1, 'c', $2, 'multiDevice')",
      [id, email],
    );
    const cookie = ([] as string[])
      .concat(r.headers["set-cookie"] ?? [])
      .map((c) => c.split(";")[0])
      .join("; ");
    return { id, email, vinculoId: v.rows[0]?.id as string, cookie };
  }

  /** A rota registrada que atende o pedido (a mais específica). */
  function rotaDe(metodo: string, url: string): string {
    const caminho = url.split("?")[0] as string;
    const candidatas = api.rotas
      .filter((r) => r.metodo === metodo)
      .filter((r) => {
        const rx = new RegExp(
          `^${r.url
            .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
            .replace(/\*/g, ".*")
            .replace(/:[A-Za-z]+/g, "[^/]+")}$`,
        );
        return rx.test(caminho);
      })
      .sort((a, b) => (a.url.match(/[:*]/g)?.length ?? 0) - (b.url.match(/[:*]/g)?.length ?? 0));
    return candidatas[0] ? `${metodo} ${candidatas[0].url}` : `${metodo} ${caminho} (sem rota)`;
  }

  function injetar(metodo: string, url: string, quem: { cookie?: string; chave?: string }, corpo?: unknown) {
    const mcp = url === "/mcp";
    return api.app.inject({
      method: metodo as "GET",
      url,
      headers: {
        origin: SITE,
        ...(quem.cookie ? { cookie: quem.cookie } : {}),
        ...(quem.chave ? { authorization: `Bearer ${quem.chave}` } : {}),
        ...(corpo !== undefined ? { "content-type": "application/json" } : {}),
        ...(mcp ? { accept: "application/json, text/event-stream" } : {}),
      },
      ...(corpo !== undefined ? { payload: JSON.stringify(corpo) } : {}),
    });
  }

  /**
   * Um pedido do roteiro. Na B fica gravado. O destrutivo só é gravado (a B o faz depois que a A tentou); na A ele
   * nem acontece.
   */
  async function usar(
    x: Empresa,
    quem: Pessoa | { chave: string },
    metodo: string,
    url: string,
    corpo?: unknown,
    opcoes: { destrutivo?: boolean } = {},
    // biome-ignore lint/suspicious/noExplicitAny: as respostas variam por rota; o roteiro lê só o que precisa.
  ): Promise<any> {
    const pelaApi = "chave" in quem && quem.chave.startsWith("mago_api_");
    const peloAgente = "chave" in quem && !pelaApi;
    if (x.sigla === "B")
      pedidosDaB.push({
        metodo,
        url,
        ...(corpo !== undefined ? { corpo } : {}),
        rota: rotaDe(metodo, url),
        ...(peloAgente ? { peloAgente } : {}),
        ...(pelaApi ? { pelaApi } : {}),
        ...(opcoes.destrutivo ? { destrutivo: true } : {}),
      });
    if (opcoes.destrutivo) return null;
    const r = await injetar(metodo, url, quem, corpo);
    expect(r.statusCode, `${x.sigla}: ${metodo} ${url}: ${r.body}`).toBeLessThan(300);
    const tipo = String(r.headers["content-type"] ?? "");
    if (tipo.includes("event-stream")) {
      const dados = /data: (.*)/.exec(r.body)?.[1];
      return dados ? JSON.parse(dados) : null;
    }
    return r.body && tipo.includes("json") ? r.json() : null;
  }

  async function mandarNoTelegram(conta: number, texto: string | null, extra: Record<string, unknown> = {}) {
    numero += 1;
    await tratarAtualizacao(
      api.interno.bot as NonNullable<typeof api.interno.bot>,
      {
        update_id: numero,
        message: {
          message_id: numero,
          date: Math.floor(Date.now() / 1000),
          chat: { id: conta, type: "private" },
          from: { id: conta, is_bot: false, first_name: `Conta ${conta}` },
          ...(texto === null ? {} : { text: texto }),
          ...extra,
        },
      } as AtualizacaoDoTelegram,
    );
  }

  /** Roda as execuções dos agentes que estão na fila (e as que elas criam). */
  async function rodarAgentes() {
    for (let i = 0; i < 50; i++) {
      const t = api.enviados.findIndex((x) => x.fila === "agentes-internos");
      if (t < 0) return;
      const [trabalho] = api.enviados.splice(t, 1);
      const d = trabalho?.dados as { empresaId: string; execucaoId: string };
      await rodarExecucao(api.interno.motor, d.empresaId, d.execucaoId);
    }
  }

  /** O coordenador da empresa usa uma ferramenta (pela conversa) e responde. Devolve o que a ferramenta devolveu. */
  async function coordenadorUsa(x: Empresa, nome: string, entrada: Record<string, unknown>) {
    if (x.sigla === "B") ferramentasDaB.push({ nome, entrada, papel: "coordenador" });
    roteiro.push(
      () => ({ chamadas: [{ id: `f-${nome}`, nome, entrada } as ChamadaDeFerramenta] }),
      () => ({ chamadas: [{ id: "r", nome: "responder", entrada: { texto: "Feito." } }] }),
    );
    const antes = modelos.pedidos.length;
    const r = await injetar("POST", "/conversas/mensagens", x.admin, {
      texto: `Use ${nome} ${MARCA[x.sigla]}`,
    });
    expect(r.statusCode, r.body).toBeLessThan(300);
    await rodarAgentes();
    roteiro.length = 0;
    return resultadosDasFerramentas(antes);
  }

  /** Os resultados de ferramenta que os modelos receberam a partir do pedido "antes". */
  function resultadosDasFerramentas(antes: number): string[] {
    return modelos.pedidos
      .slice(antes)
      .flatMap((p) => p.partes)
      .filter((p) => p.papel === "resultado")
      .map((p) => (p as { conteudo: string }).conteudo);
  }

  // ---------------------------------------------------------------------------------------------- o roteiro

  /** A empresa usa todas as rotas do sistema. Na B, cada pedido fica gravado para a A repetir. */
  async function usarTudo(x: Empresa) {
    const M = MARCA[x.sigla];
    const m = x.sigla.toLowerCase();
    const { admin, gestor, func } = x;
    const ids = x.ids;

    // Pessoas, permissões, segurança e dados da empresa.
    await usar(x, admin, "GET", "/empresa/pessoas");
    await usar(x, func, "GET", "/empresa/minhas-permissoes");
    await usar(x, admin, "GET", `/empresa/pessoas/${func.vinculoId}/permissoes`);
    await usar(x, admin, "PUT", "/empresa/permissoes", {
      vinculoId: func.vinculoId,
      modulo: "pessoas",
      acao: "ver",
      alcance: "equipe",
    });
    // Troca de perfil e áreas (decisões 0067 e 0068): a outra empresa, repetindo, recebe 404 e nada muda.
    await usar(x, admin, "PUT", `/empresa/pessoas/${x.extra.vinculoId}/perfil`, {
      administrador: false,
      areas: [{ area: "comercial", papel: "membro" }],
    });
    await usar(x, admin, "GET", "/empresa/seguranca");
    await usar(x, admin, "PUT", "/empresa/seguranca", { exigirDoisFatores: false, exigirPasskey: false });
    await usar(x, admin, "GET", "/empresa/dados");
    await usar(x, admin, "POST", "/empresa/dados", {
      nome: `Empresa ${M}`,
      tipo: null,
      documento: null,
      nomeLegal: null,
      fusoHorario: "America/Sao_Paulo",
      idioma: "pt-BR",
      telefone: null,
    });
    await usar(x, admin, "GET", "/conta/perfil");
    await usar(x, admin, "PUT", "/conta/perfil", {
      nome: `Admin ${M}`,
      idioma: "pt-BR",
      fusoHorario: "America/Sao_Paulo",
    });
    await usar(x, admin, "GET", "/conta/empresas");
    // Catálogo (M9-03): itens e pacotes.
    ids.itemDoCatalogo = (
      await usar(x, admin, "POST", "/catalogo/itens", {
        tipo: "servico",
        nome: `Serviço ${M}`,
        descricao: `Descrição ${M}`,
        codigo: `SRV-${M}`,
        precoCentavos: 150000,
        recorrencia: "mensal",
      })
    ).item.id;
    await usar(x, func, "GET", `/catalogo?texto=${M}`);
    await usar(x, func, "GET", `/catalogo/itens/${ids.itemDoCatalogo}`);
    await usar(x, admin, "POST", `/catalogo/itens/${ids.itemDoCatalogo}`, { precoCentavos: 180000 });
    ids.pacoteDoCatalogo = (
      await usar(x, admin, "POST", "/catalogo/pacotes", {
        nome: `Pacote ${M}`,
        precoCentavos: 300000,
        itens: [{ itemId: ids.itemDoCatalogo, quantidade: 2 }],
      })
    ).pacote.id;
    await usar(x, func, "GET", `/catalogo/pacotes/${ids.pacoteDoCatalogo}`);
    await usar(x, admin, "POST", `/catalogo/pacotes/${ids.pacoteDoCatalogo}`, { nome: `Pacote ${M} 2` });
    // Financeiro (M10-01): plano de contas, centros de custo e contas.
    await usar(x, admin, "POST", "/financeiro/categorias/modelo", { modelo: "servicos", modo: "trocar" });
    ids.categoriaFinanceira = (
      await usar(x, admin, "POST", "/financeiro/categorias", { tipo: "despesa", nome: `Categoria ${M}` })
    ).categoria.id;
    await usar(x, admin, "GET", `/financeiro/categorias?texto=${M}`);
    await usar(x, admin, "GET", `/financeiro/categorias/${ids.categoriaFinanceira}`);
    await usar(x, admin, "POST", `/financeiro/categorias/${ids.categoriaFinanceira}`, {
      nome: `Categoria ${M} 2`,
    });
    ids.centroDeCusto = (
      await usar(x, admin, "POST", "/financeiro/centros-de-custo", {
        nome: `Centro ${M}`,
        projetoId: ids.projeto,
      })
    ).centro.id;
    await usar(x, admin, "GET", "/financeiro/centros-de-custo");
    await usar(x, admin, "GET", `/financeiro/centros-de-custo/${ids.centroDeCusto}`);
    await usar(x, admin, "POST", `/financeiro/centros-de-custo/${ids.centroDeCusto}`, {
      nome: `Centro ${M} 2`,
    });
    ids.contaFinanceira = (
      await usar(x, admin, "POST", "/financeiro/contas", {
        nome: `Conta ${M}`,
        tipo: "conta_corrente",
        agencia: "1234",
        numero: `${M}-0`,
        saldoInicialCentavos: 100000,
      })
    ).conta.id;
    await usar(x, admin, "GET", "/financeiro/contas");
    await usar(x, admin, "GET", `/financeiro/contas/${ids.contaFinanceira}`);
    await usar(x, admin, "POST", `/financeiro/contas/${ids.contaFinanceira}`, { nome: `Conta ${M} 2` });
    // Transferências, saldos e fluxo de caixa (M10-03).
    const caixa = (await usar(x, admin, "POST", "/financeiro/contas", { nome: `Caixa ${M}`, tipo: "caixa" }))
      .conta.id;
    const transferiu = await usar(x, admin, "POST", "/financeiro/transferencias", {
      contaDeSaidaId: ids.contaFinanceira,
      contaDeEntradaId: caixa,
      valorCentavos: 1234,
      feitaEm: "2020-05-10",
      descricao: `Transferência ${M}`,
    });
    await usar(x, admin, "GET", "/financeiro/transferencias?de=2020-01-01");
    await usar(x, admin, "POST", `/financeiro/transferencias/${transferiu.transferencia.id}/estornar`, {
      motivo: `Estorno ${M}`,
    });
    await usar(x, admin, "GET", "/financeiro/saldos");
    await usar(x, admin, "GET", `/financeiro/fluxo-de-caixa?agrupar=mes&contaId=${ids.contaFinanceira}`);
    // Conta de pagamentos (M10-04): ligar com o Asaas falso, trocar a chave, testar e as notificações.
    const ligou = await usar(x, admin, "POST", "/financeiro/pagamentos", {
      gateway: "asaas",
      ambiente: "testes",
      chave: `$aact_vazamento_${M}_chave_um`,
    });
    ids.contaDePagamentos = ligou.conta.id;
    await usar(x, admin, "POST", "/financeiro/pagamentos", {
      gateway: "asaas",
      ambiente: "testes",
      chave: `$aact_vazamento_${M}_chave_dois`,
    });
    await usar(x, admin, "GET", "/financeiro/pagamentos");
    await usar(x, admin, "POST", `/financeiro/pagamentos/${ids.contaDePagamentos}`, {
      notificacoesDoGateway: true,
    });
    await usar(x, admin, "POST", `/financeiro/pagamentos/${ids.contaDePagamentos}/testar`, {});
    // Contas a pagar e a receber (M10-02): lançar parcelado, mudar, dar baixa, estornar, anexar e cancelar.
    const lancou = await usar(x, admin, "POST", "/financeiro/lancamentos", {
      tipo: "despesa",
      descricao: `Lançamento ${M}`,
      valorCentavos: 30000,
      vencimento: "2020-05-10",
      categoriaId: ids.categoriaFinanceira,
      contaId: ids.contaFinanceira,
      parcelas: 3,
    });
    ids.lancamento = lancou.ids[0];
    ids.lancamento2 = lancou.ids[1];
    await usar(x, admin, "GET", `/financeiro/lancamentos?texto=${M}&situacoes=atrasado,pago`);
    await usar(x, admin, "POST", `/financeiro/lancamentos/${ids.lancamento}`, { observacoes: `Nota ${M}` });
    const baixou = await usar(x, admin, "POST", `/financeiro/lancamentos/${ids.lancamento}/baixas`, {
      pagoEm: "2020-05-10",
    });
    ids.baixa = baixou.baixas[0].id;
    await usar(x, admin, "POST", `/financeiro/baixas/${ids.baixa}/estornar`, { motivo: `Estorno ${M}` });
    await usar(x, admin, "POST", `/financeiro/lancamentos/${ids.lancamento}/comprovantes`, {
      nome: `comprovante-${M}.pdf`,
      tipo: "application/pdf",
      arquivo: Buffer.from(`%PDF-1.4\n% ${M}\n%%EOF`).toString("base64"),
    });
    await usar(x, admin, "GET", `/financeiro/lancamentos/${ids.lancamento}`);
    await usar(x, admin, "POST", `/financeiro/lancamentos/${ids.lancamento2}/cancelar`, {
      motivo: `Cancelado ${M}`,
      aplicarEm: "esta_e_as_seguintes",
    });
    // Repetir todo mês e parar de repetir (M10-02).
    const repetiu = await usar(x, admin, "POST", "/financeiro/lancamentos", {
      tipo: "despesa",
      descricao: `Aluguel ${M}`,
      valorCentavos: 50000,
      vencimento: "2099-05-10",
      repetirTodoMes: true,
    });
    await usar(x, admin, "POST", `/financeiro/lancamentos/${repetiu.ids[0]}/parar-de-repetir`, {
      cancelarEmAberto: true,
    });
    // Meu financeiro (M10-02): o funcionário pede reembolso e grava os dados para receber; o admin decide.
    await usar(x, func, "POST", "/meu-financeiro/dados-para-receber", {
      tipoDaChavePix: "email",
      chavePix: `pix-${m}@exemplo.invalid`,
      banco: null,
      agencia: null,
      conta: null,
      titular: `Titular ${M}`,
    });
    ids.reembolso = (
      await usar(x, func, "POST", "/meu-financeiro/reembolsos", {
        descricao: `Táxi ${M}`,
        valorCentavos: 3200,
        gastoEm: "2020-05-10",
        comprovante: {
          nome: `recibo-${M}.pdf`,
          tipo: "application/pdf",
          arquivo: Buffer.from(`%PDF-1.4\n% ${M}\n%%EOF`).toString("base64"),
        },
      })
    ).id;
    await usar(x, func, "GET", "/meu-financeiro");
    await usar(x, admin, "GET", "/financeiro/reembolsos?situacoes=enviado");
    await usar(x, admin, "GET", `/financeiro/reembolsos/${ids.reembolso}`);
    await usar(x, admin, "POST", `/financeiro/reembolsos/${ids.reembolso}/decidir`, {
      decisao: "aprovar",
      pagarAte: "2099-05-17",
    });
    await usar(x, func, "DELETE", "/meu-financeiro/dados-para-receber");
    // Marca da empresa (M9-02): o logo e o botão do mago de cada empresa.
    await usar(x, admin, "POST", "/empresa/logo", {
      imagem:
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    });
    await usar(x, admin, "POST", "/empresa/botao-do-mago", { texto: `Mago ${M}`, icone: "fone" });
    await usar(x, func, "GET", "/empresa/botao-do-mago");
    await usar(x, admin, "POST", "/empresa/logo/remover", {});
    await usar(x, func, "GET", "/conta/avisos");
    await usar(x, admin, "POST", "/conta/empresa-ativa", { empresaId: x.id });

    // Espaços, projetos, listas e status.
    ids.espaco = (await usar(x, admin, "POST", "/espacos", { nome: `Espaço ${M}` })).id;
    await usar(x, admin, "GET", "/espacos");
    await usar(x, admin, "POST", `/espacos/${ids.espaco}`, { nome: `Espaço ${M} 2` });
    ids.projeto = (
      await usar(x, admin, "POST", "/projetos", { espacoId: ids.espaco, nome: `Projeto ${M}` })
    ).id;
    ids.projeto2 = (
      await usar(x, admin, "POST", "/projetos", { espacoId: ids.espaco, nome: `Outro ${M}` })
    ).id;
    await usar(x, admin, "GET", "/projetos");
    const projeto = await usar(x, admin, "GET", `/projetos/${ids.projeto}`);
    await usar(x, admin, "POST", `/projetos/${ids.projeto}`, { nome: `Projeto ${M} 2` });
    await usar(x, admin, "GET", `/projetos/${ids.projeto}/custo-de-ia`);
    ids.lista = (await usar(x, admin, "POST", `/projetos/${ids.projeto}/listas`, { nome: `Lista ${M}` })).id;
    ids.lista2 = (await usar(x, admin, "POST", `/projetos/${ids.projeto}/listas`, { nome: `Sobra ${M}` })).id;
    await usar(x, admin, "POST", `/listas/${ids.lista}`, { nome: `Lista ${M} 2` });
    const status = (projeto.status ?? projeto.projeto?.status) as {
      id: string;
      nome: string;
      cor: string;
      tipo: string;
    }[];
    await usar(x, admin, "POST", `/projetos/${ids.projeto}/status`, {
      status: [
        ...status.map(({ id, nome, cor, tipo }) => ({ id, nome, cor, tipo })),
        { nome: `Revisão ${M}`, cor: "#8b5cf6", tipo: "em_andamento" },
      ],
    });

    // Etiquetas, tarefas e tudo dentro delas.
    ids.etiqueta = (await usar(x, admin, "POST", "/etiquetas", { nome: `Etiqueta ${M}`, cor: "#3b82f6" })).id;
    ids.etiqueta2 = (await usar(x, admin, "POST", "/etiquetas", { nome: `Sobra ${M}`, cor: "#3b82f6" })).id;
    await usar(x, admin, "GET", "/etiquetas");
    // Decisão 0137: renomear, onde é usada e juntar (a terceira some dentro da primeira).
    await usar(x, admin, "POST", `/etiquetas/${ids.etiqueta2}`, { nome: `Sobra ${M} 2`, cor: "#2f6fde" });
    const junta = (await usar(x, admin, "POST", "/etiquetas", { nome: `Junta ${M}`, cor: "#7c4ddb" })).id;
    await usar(x, admin, "POST", `/etiquetas/${junta}/juntar`, { ficaCom: ids.etiqueta });
    await usar(x, admin, "GET", "/etiquetas/uso");
    ids.tarefa = (
      await usar(x, admin, "POST", "/tarefas", { titulo: `Tarefa ${M}`, projetoId: ids.projeto })
    ).id;
    ids.tarefa2 = (await usar(x, admin, "POST", "/tarefas", { titulo: `Contrato ${M}` })).id;
    ids.tarefa3 = (await usar(x, admin, "POST", "/tarefas", { titulo: `Para apagar ${M}` })).id;
    await usar(x, admin, "GET", "/tarefas");
    await usar(x, gestor, "GET", `/tarefas?projeto=${ids.projeto}&espaco=${ids.espaco}`);
    await usar(x, admin, "GET", `/tarefas?etiquetas=${ids.etiqueta}&responsaveis=p:${func.id}`);
    await usar(x, admin, "GET", `/tarefas/${ids.tarefa}`);
    await usar(x, admin, "GET", `/tarefas/${ids.tarefa}/custo-de-ia`);
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/status`, { status: "precisa_de_ajuda" });
    await usar(x, gestor, "POST", `/tarefas/${ids.tarefa}/seguir`);
    await usar(x, gestor, "DELETE", `/tarefas/${ids.tarefa}/seguir`);
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/lista`, { listaId: ids.lista });
    const item = await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/checklist`, { texto: `Item ${M}` });
    ids.item = item.id ?? item.item?.id;
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/checklist/${ids.item}`, { marcado: true });
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/planejamento`, { prazo: { dia: "2020-02-01" } });
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/responsavel`, {
      responsavel: { tipo: "pessoa", pessoaId: func.id },
    });
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa2}/projeto`, { projetoId: ids.projeto2 });
    const comentario = await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/comentarios`, {
      texto: `Comentário ${M} para @Func`,
    });
    ids.comentario = comentario.id ?? comentario.comentario?.id;
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/comentarios/${ids.comentario}`, {
      texto: `Comentário ${M} editado`,
    });
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa2}/pegar`);
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa2}/soltar`);
    await usar(x, func, "POST", `/tarefas/${ids.tarefa}/pegar`);
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/destravar`, { motivo: `Destravar ${M}` });

    // Prioridades, visões, busca e layouts.
    const prioridades = await usar(x, func, "GET", "/prioridades");
    const chave = (prioridades.itens ?? prioridades)[0]?.chave as string;
    expect(chave, "a tarefa atrasada aparece nas prioridades").toBeTruthy();
    await usar(x, func, "POST", "/prioridades/adiar", { chave, ate: "2031-01-01" });
    await usar(x, func, "POST", "/prioridades/resolver", { chave });
    ids.visao = (
      await usar(x, admin, "POST", "/visoes", {
        nome: `Visão ${M}`,
        tipo: "lista",
        filtro: { prazo: "atrasadas", projetoId: ids.projeto },
        agruparPor: "responsavel",
      })
    ).id;
    await usar(x, admin, "GET", "/visoes");
    await usar(x, admin, "GET", `/busca?texto=${M}`);
    await usar(x, func, "GET", `/busca?texto=${M}`);
    const layout = {
      nome: `Layout ${M}`,
      aparelho: "computador",
      estrutura: {
        paineis: [{ id: "t1", tipo: "tarefas" }],
        divisao: {
          grid: {},
          panels: {
            t1: { id: "t1", contentComponent: "tarefas", params: { painel: { id: "t1", tipo: "tarefas" } } },
          },
        },
      },
    };
    ids.layout = (await usar(x, admin, "POST", "/layouts", layout)).id;
    await usar(x, admin, "GET", "/layouts?aparelho=computador");
    await usar(x, admin, "POST", `/layouts/${ids.layout}`, { ...layout, nome: `Layout ${M} 2` });
    await usar(x, admin, "POST", `/layouts/${ids.layout}/usar`);

    // Agentes, chaves, contas de IA, modelos, regras, limites e custos.
    const agentes = (await usar(x, admin, "GET", "/agentes")) as { id: string; papel: string }[];
    ids.coordenador = agentes.find((a) => a.papel === "coordenador")?.id as string;
    ids.especialista = agentes.find((a) => a.papel === "especialista")?.id as string;
    expect(ids.coordenador && ids.especialista, "agentes padrão da empresa").toBeTruthy();
    ids.robo = (await usar(x, admin, "POST", "/agentes", { nome: `Robô ${M}`, responsavelId: admin.id })).id;
    await usar(x, admin, "GET", `/agentes/${ids.robo}`);
    await usar(x, admin, "POST", `/agentes/${ids.robo}`, { nome: `Robô ${M} 2` });
    await usar(x, admin, "POST", `/agentes/${ids.robo}/pausar`, {});
    await usar(x, admin, "POST", `/agentes/${ids.robo}/retomar`, {});
    await usar(x, admin, "GET", `/agentes/${ids.robo}/limite-de-leitura`);
    await usar(x, admin, "POST", `/agentes/${ids.robo}/limite-de-leitura`, { fixo: 5000, temporario: null });
    // M12-13: a análise da importação devolve só as peças mandadas e a camada da empresa de quem pede.
    await usar(x, admin, "POST", "/agentes/importacao/analisar", {
      origem: "texto",
      nome: "GPT",
      textoColado: "Seja gentil com o cliente.",
      arquivos: [],
    });
    const chave1 = await usar(x, admin, "POST", `/agentes/${ids.robo}/chaves`, { nome: `Chave ${M}` });
    x.chaveDoAgente = chave1.segredo;
    ids.chave2 = (
      await usar(x, admin, "POST", `/agentes/${ids.robo}/chaves`, { nome: `Sobra ${M}` })
    ).chave.id;
    await usar(x, admin, "GET", `/agentes/${ids.robo}/chaves`);
    ids.conta = (
      await usar(x, admin, "POST", "/ia/contas", {
        nome: `Conta ${M}`,
        provedor: "anthropic",
        chave: CHAVE_DE_IA,
      })
    ).id;
    ids.conta2 = (
      await usar(x, admin, "POST", "/ia/contas", {
        nome: `Sobra ${M}`,
        provedor: "anthropic",
        chave: CHAVE_DE_IA,
      })
    ).id;
    await usar(x, admin, "GET", "/ia/contas");
    await usar(x, admin, "POST", `/ia/contas/${ids.conta}`, { nome: `Conta ${M} 2` });
    await usar(x, admin, "POST", `/ia/contas/${ids.conta}/testar`, {});
    await usar(x, admin, "POST", `/ia/contas/${ids.conta}/modelos`, {
      modelos: [{ modelo: "modelo-bom", liberado: true }],
    });
    await usar(x, admin, "GET", `/ia/contas/${ids.conta}/modelos`);
    // M12-10: a marca "lê imagens" (nula: vale o nome).
    await usar(x, admin, "POST", `/ia/contas/${ids.conta}/modelos/le-imagens`, {
      modelo: "modelo-bom",
      leImagens: null,
    });
    await usar(x, admin, "GET", "/ia/modelos");
    await usar(x, admin, "POST", `/ia/contas/${ids.conta}/precos`, {
      modelo: "modelo-bom",
      preco: { entrada: 300, saida: 1500, cache: 30 },
    });
    ids.plano = (
      await usar(x, admin, "POST", "/ia/contas", {
        nome: `Plano ${M}`,
        provedor: "anthropic",
        credencial: "assinatura",
        chave: TOKEN_DO_PLANO,
        aceitoOsTermos: true,
      })
    ).id;
    await usar(x, admin, "POST", `/ia/contas/${ids.plano}/limite-de-tokens`, {
      tokens: 5_000_000,
      aoChegar: "avisar",
    });
    for (const agente of [ids.coordenador, ids.especialista]) {
      await usar(x, admin, "POST", `/agentes/${agente}/modelos`, {
        modelos: { principal: { contaId: ids.conta, modelo: "modelo-bom" }, reserva: null },
      });
      await usar(x, admin, "POST", `/agentes/${agente}/retomar`, {});
    }
    await usar(x, admin, "GET", `/agentes/${ids.coordenador}/modelos`);
    await usar(x, admin, "GET", `/agentes/${ids.coordenador}/limites`);
    await usar(x, admin, "POST", `/agentes/${ids.coordenador}/limites`, { rodadas: 20, minutos: null });
    await usar(x, admin, "GET", `/agentes/${ids.coordenador}/regras`);
    await usar(x, admin, "POST", `/agentes/${ids.coordenador}/regras`, {
      regras: [
        { acao: "mudar_projeto", modo: "executa" },
        { acao: "acrescentar_checklist", modo: "executa" },
      ],
    });
    await usar(x, admin, "GET", "/custos");
    await usar(x, admin, "POST", "/custos/tetos/empresa", { teto: null });
    await usar(x, admin, "POST", `/custos/tetos/agente/${ids.coordenador}`, { teto: null });
    await usar(x, admin, "GET", "/agentes/parada");
    await usar(x, admin, "POST", "/agentes/parar-todos", { motivo: `Parada ${M}` });
    await usar(x, admin, "POST", "/agentes/retomar-todos", { agenteIds: null });

    // Instruções e skills.
    await usar(x, admin, "GET", "/instrucoes/empresa");
    await usar(x, admin, "POST", "/instrucoes/empresa", { texto: `Regra da empresa ${M}` });
    await usar(x, admin, "POST", "/instrucoes/empresa", { texto: `Regra da empresa ${M} v2` });
    await usar(x, admin, "POST", "/instrucoes/empresa/voltar", { versao: 1 });
    await usar(x, admin, "GET", `/instrucoes/projeto/${ids.projeto}`);
    await usar(x, admin, "POST", `/instrucoes/projeto/${ids.projeto}`, { texto: `Regra do projeto ${M}` });
    await usar(x, admin, "POST", `/instrucoes/projeto/${ids.projeto}`, { texto: `Regra do projeto ${M} v2` });
    await usar(x, admin, "POST", `/instrucoes/projeto/${ids.projeto}/voltar`, { versao: 1 });
    await usar(x, admin, "GET", `/agentes/${ids.coordenador}/instrucoes`);
    ids.skill = (
      await usar(x, admin, "POST", "/skills", {
        nome: `skill-${m}zq`,
        descricao: `Skill ${M}`,
        texto: `Texto ${M}`,
      })
    ).id;
    await usar(x, admin, "GET", "/skills");
    await usar(x, admin, "GET", `/skills/${ids.skill}`);
    await usar(x, admin, "POST", `/skills/${ids.skill}/rascunho`, {
      nome: `skill-${m}zq`,
      descricao: `Skill ${M} 2`,
      texto: `Texto ${M} 2`,
    });
    await usar(x, admin, "POST", `/skills/${ids.skill}/publicar`, {});
    await usar(x, admin, "GET", `/agentes/${ids.coordenador}/skills`);
    await usar(x, admin, "POST", `/agentes/${ids.coordenador}/skills`, { skills: [ids.skill] });
    await usar(x, admin, "POST", `/agentes/${ids.robo}/skills`, { skills: [ids.skill] });

    // Anexos (o depósito local do Mac e o conferente de teste no lugar do ClamAV).
    const conteudo = Buffer.from(`Arquivo ${M}`);
    const envio = await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/anexos`, {
      nome: `arquivo-${m}.txt`,
      tipo: "text/plain",
      tamanho: conteudo.length,
      descricao: `Anexo ${M}`,
    });
    ids.anexo = envio.anexo.id;
    const put = await api.app.inject({
      method: "PUT",
      url: (envio.url as string).replace(`${SITE}/api`, ""),
      headers: { "content-type": "text/plain" },
      payload: conteudo,
    });
    expect(put.statusCode, put.body).toBe(200);
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/anexos/${ids.anexo}/enviado`);
    await cuidarDosAnexos(
      api.poolApp,
      api.interno.anexos as NonNullable<typeof api.interno.anexos>,
      SILENCIO,
    );
    await usar(x, admin, "GET", `/tarefas/${ids.tarefa}/anexos`);
    await usar(x, admin, "GET", `/tarefas/${ids.tarefa}/anexos/${ids.anexo}/link`);
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/anexos/${ids.anexo}/descricao`, {
      descricao: `Anexo ${M} 2`,
    });
    await usar(x, admin, "GET", "/empresa/espaco-dos-anexos");

    // Avisos e notificações.
    await usar(x, func, "GET", "/notificacoes");
    await usar(x, func, "POST", "/notificacoes/push", {
      endpoint: `https://push.exemplo.invalid/${m}`,
      chaves: { p256dh: "chave", auth: "segredo" },
    });
    await usar(x, func, "POST", "/notificacoes/preferencias", {
      porTipo: { tarefa_atribuida: { tela: true, push: true } },
      silencio: null,
    });
    await usar(x, admin, "GET", "/avisos");
    const aviso = await dono.query<{ id: string; pessoa_id: string }>(
      "select id, pessoa_id from avisos where empresa_id = $1 and lido_em is null order by criado_em limit 1",
      [x.id],
    );
    const dono_ = [admin, gestor, func, x.extra].find((p) => p.id === aviso.rows[0]?.pessoa_id);
    expect(dono_, "um aviso no sino de alguém da empresa").toBeTruthy();
    await usar(x, dono_ as Pessoa, "POST", `/avisos/${aviso.rows[0]?.id}/lido`);
    await usar(x, admin, "POST", "/avisos/lidos");

    // Agenda.
    ids.evento = (
      await usar(x, admin, "POST", "/agenda/eventos", {
        titulo: `Reunião ${M}`,
        inicio: { dia: "2030-01-10", hora: "15:00" },
        fim: { dia: "2030-01-10", hora: "16:00" },
        participantes: [admin.id, func.id],
        tarefaId: ids.tarefa,
      })
    ).id;
    await usar(x, func, "GET", "/agenda?de=2030-01-01&ate=2030-01-31");
    await usar(x, gestor, "GET", `/agenda?de=2030-01-01&ate=2030-01-31&pessoas=${admin.id},${func.id}`);
    await usar(x, admin, "GET", `/agenda/eventos/${ids.evento}`);
    await usar(x, admin, "POST", `/agenda/eventos/${ids.evento}`, { titulo: `Reunião ${M} 2` });
    await usar(x, func, "POST", `/agenda/eventos/${ids.evento}/resposta`, { resposta: "vou" });
    // Expediente, ausências, feriados e sugestão (M13-03).
    await usar(x, func, "POST", "/agenda/expediente", {
      expediente: {
        "1": [
          ["09:00", "12:00"],
          ["13:00", "18:00"],
        ],
      },
      segueFeriados: true,
    });
    await usar(x, gestor, "GET", `/agenda/expediente?pessoa=${func.id}`);
    await usar(x, func, "POST", "/agenda/ausencias", {
      de: "2030-02-04",
      ate: "2030-02-08",
      motivo: `Férias ${M}`,
    });
    const ausencia = await usar(x, func, "POST", "/agenda/ausencias", {
      de: "2030-03-04",
      ate: "2030-03-04",
    });
    await usar(x, func, "DELETE", `/agenda/ausencias/${ausencia.id}`);
    await usar(x, admin, "GET", `/agenda/ausencias?pessoa=${func.id}`);
    await usar(x, admin, "POST", "/agenda/conferir-horario", {
      inicio: { dia: "2030-02-05", hora: "15:00" },
      fim: { dia: "2030-02-05", hora: "16:00" },
      participantes: [func.id],
    });
    await usar(x, admin, "POST", "/agenda/sugestoes", { participantes: [func.id], duracaoEmMinutos: 60 });
    // Link de agendamento (M13-05).
    await usar(x, func, "POST", "/agenda/meu-link", { titulo: `Conversa ${M}`, boasVindas: `Olá ${M}` });
    await usar(x, func, "GET", "/agenda/meu-link");
    await usar(x, admin, "POST", "/empresa/agenda/expediente-padrao", {
      expedientePadrao: { "2": [["08:00", "17:00"]] },
    });
    await usar(x, admin, "POST", "/empresa/agenda/lembretes-ao-contato", {
      lembretesAoContato: { minutos: [1440], canais: ["email"] },
    });
    const feriadoDaEmpresa = await usar(x, admin, "POST", "/empresa/agenda/feriados", {
      dia: "2030-11-28",
      nome: `Feriado ${M}`,
    });
    await usar(x, admin, "GET", "/empresa/agenda?ano=2030");
    await usar(x, admin, "DELETE", `/empresa/agenda/feriados/${feriadoDaEmpresa.id}`);

    // Contatos (M7-01): organização, pessoa ligada, repetido, tarefa, projeto, visão e juntar.
    ids.organizacao = (
      await usar(x, admin, "POST", "/contatos", {
        tipo: "organizacao",
        nome: `Organização ${M}`,
        papeis: ["cliente"],
        etiquetas: [ids.etiqueta],
        observacoes: `Observação ${M}`,
      })
    ).contato.id;
    ids.contato = (
      await usar(x, admin, "POST", "/contatos", {
        tipo: "pessoa",
        nome: `Contato ${M}`,
        identificadores: [
          { tipo: "email", valor: `contato.${x.sigla.toLowerCase()}@teste.invalid`, principal: true },
        ],
        organizacoes: [{ organizacaoId: ids.organizacao, cargo: `Cargo ${M}` }],
        responsavelId: func.id,
      })
    ).contato.id;
    ids.contato2 = (
      await usar(x, func, "POST", "/contatos", {
        tipo: "pessoa",
        nome: `Contato repetido ${M}`,
        identificadores: [
          { tipo: "email", valor: `contato.${x.sigla.toLowerCase()}@teste.invalid`, principal: true },
        ],
      })
    ).contato.id;
    await usar(x, func, "GET", `/contatos?texto=${encodeURIComponent(M)}&organizacao=${ids.organizacao}`);
    await usar(x, admin, "GET", `/contatos/${ids.organizacao}`);
    await usar(x, admin, "GET", `/contatos/${ids.organizacao}/historico`);
    // A ficha viva (M12-04): ver, acrescentar, corrigir e apagar um fato.
    await usar(x, admin, "GET", `/contatos/${ids.organizacao}/ficha`);
    ids.fato = (
      await usar(x, admin, "POST", `/contatos/${ids.organizacao}/fatos`, {
        texto: `Prefere e-mail ${M}`,
        tipo: "fato",
      })
    ).ficha.fatos[0].id;
    await usar(x, admin, "POST", `/contatos/${ids.organizacao}/fatos/${ids.fato}`, {
      texto: `Prefere WhatsApp ${M}`,
    });
    // Memória › Contatos (decisão 0151): os fatos de todos os contatos.
    await usar(x, admin, "GET", "/contatos/fatos");
    await usar(x, admin, "DELETE", `/contatos/${ids.organizacao}/fatos/${ids.fato}`);
    await usar(x, admin, "POST", `/contatos/${ids.contato}`, {
      observacoes: `Mudou ${M}`,
      etiquetas: [ids.etiqueta],
      documento: "52998224725",
    });
    // Cobranças (M10-05): gerar no Asaas falso, ver, segunda via e cancelar.
    const aCobrar = await usar(x, admin, "POST", "/financeiro/lancamentos", {
      tipo: "receita",
      descricao: `Cobrança ${M}`,
      valorCentavos: 9900,
      vencimento: "2099-01-10",
      contatoId: ids.contato,
    });
    const cobrou = await usar(x, admin, "POST", `/financeiro/lancamentos/${aCobrar.ids[0]}/cobrancas`, {
      forma: "pix",
    });
    await usar(x, admin, "GET", `/financeiro/lancamentos/${aCobrar.ids[0]}/cobrancas`);
    await usar(x, admin, "GET", `/financeiro/lancamentos/${aCobrar.ids[0]}/emails`);
    const segunda = await usar(x, admin, "POST", `/financeiro/cobrancas/${cobrou.cobranca.id}/segunda-via`, {
      vencimento: "2099-02-10",
    });
    await usar(x, admin, "POST", `/financeiro/cobrancas/${segunda.cobranca.id}/cancelar`, {});
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/contatos`, {
      contatos: [ids.contato, ids.organizacao],
    });
    await usar(x, admin, "GET", `/tarefas/${ids.tarefa}/contatos`);
    await usar(x, admin, "POST", `/projetos/${ids.projeto}/contatos`, { contatos: [ids.organizacao] });
    await usar(x, admin, "GET", `/projetos/${ids.projeto}/contatos`);
    ids.visaoDeContatos = (
      await usar(x, admin, "POST", "/contatos-visoes", {
        nome: `Visão ${M}`,
        filtro: { organizacaoId: ids.organizacao, etiquetas: [ids.etiqueta], responsaveis: [func.id] },
      })
    ).id;
    await usar(x, admin, "GET", "/contatos-visoes");

    // Conversas com contatos (M8-01): um canal e duas mensagens do provedor falso (um telefone cadastrado e um novo),
    // a caixa, a conversa, a linha do tempo do contato e trocar o contato da conversa.
    const telefone = x.sigla === "A" ? "+5511977770001" : "+5511977770002";
    await usar(x, admin, "POST", `/contatos/${ids.contato}`, {
      identificadores: [
        { tipo: "email", valor: `contato.${x.sigla.toLowerCase()}@teste.invalid`, principal: true },
        { tipo: "telefone", valor: telefone, principal: true, whatsapp: true },
      ],
    });
    ids.canal = (
      await comEmpresa(api.poolApp, x.id, (c) =>
        criarCanal(c, admin.id, {
          nome: `WhatsApp ${M}`,
          provedor: "evolution",
          identificador: x.sigla === "A" ? "+5511966660001" : "+5511966660002",
          area: "comercial",
        }),
      )
    ).id;
    const recebida = await comEmpresa(api.poolApp, x.id, (c) =>
      receberMensagem(c, {
        canalId: ids.canal as string,
        identificador: telefone.slice(1),
        nomeDoPerfil: `Perfil ${M}`,
        idNoProvedor: `msg-${M}`,
        tipo: "texto",
        texto: `Mensagem do cliente ${M}`,
      }),
    );
    ids.conversaComContato = recebida.conversaId;
    ids.contatoDaConversa = (
      await comEmpresa(api.poolApp, x.id, (c) =>
        receberMensagem(c, {
          canalId: ids.canal as string,
          identificador: x.sigla === "A" ? "5521955550001" : "5521955550002",
          nomeDoPerfil: `Novo ${M}`,
          tipo: "texto",
          texto: `Primeira mensagem ${M}`,
        }),
      )
    ).contatoId;
    await usar(x, admin, "GET", "/canais");
    // Canais de WhatsApp pela Evolution falsa (M8-02): conectar pelo QR, mudar, desconectar e apagar.
    ids.canalWhatsapp = (
      await usar(x, admin, "POST", "/canais", { nome: `WhatsApp novo ${M}`, area: "comercial" })
    ).canal.id;
    await usar(x, admin, "GET", `/canais/${ids.canalWhatsapp}/qr`);
    await usar(x, admin, "POST", `/canais/${ids.canalWhatsapp}`, { nome: `WhatsApp ${M} 2` });
    await usar(x, admin, "POST", `/canais/${ids.canalWhatsapp}/desconectar`);
    await usar(x, admin, "DELETE", `/canais/${ids.canalWhatsapp}`);
    // O balão do site (M8-07): criar com os domínios e trocar a chave.
    ids.canalDoSite = (
      await usar(x, admin, "POST", "/canais/site", {
        nome: `Chat do site ${M}`,
        dominios: [`https://www.loja-${m}.com.br`],
        politicaUrl: `https://www.loja-${m}.com.br/privacidade`,
      })
    ).canal.id;
    await usar(x, admin, "POST", `/canais/${ids.canalDoSite}/chave`);
    // O áudio (M8-08): a conta que transcreve (sem conta compatível com OpenAI no roteiro, a recusa também conta).
    await usar(x, admin, "POST", `/ia/contas/${ids.conta}/transcricao`, { modelo: null });
    // A resposta em áudio (M12-14): a conta que fala e a voz do agente.
    await usar(x, admin, "POST", `/ia/contas/${ids.conta}/voz`, { modelo: null });
    await usar(x, admin, "GET", `/agentes/${ids.coordenador}/voz`);
    // Sem conta que fala, só volta para a voz padrão (a escolha da voz está em resposta-em-audio.test.ts).
    await usar(x, admin, "POST", `/agentes/${ids.coordenador}/voz`, { voz: null });
    await usar(x, func, "GET", `/conversas-com-contatos?canal=${ids.canal}&situacoes=esperando_equipe`);
    await usar(x, gestor, "GET", `/conversas-com-contatos/${ids.conversaComContato}`);
    await usar(x, admin, "GET", `/contatos/${ids.contato}/conversas`);
    await usar(x, admin, "POST", `/conversas-com-contatos/${ids.conversaComContato}/contato`, {
      contatoId: ids.organizacao,
    });
    await usar(x, admin, "POST", `/conversas-com-contatos/${ids.conversaComContato}/contato`, {
      contatoId: ids.contato,
    });
    // Mensagens pela Evolution (M8-03): mandar texto e foto, o link do arquivo e mandar de novo a que falhou.
    ids.mensagemQueSai = (
      await usar(x, admin, "POST", `/conversas-com-contatos/${ids.conversaComContato}/mensagens`, {
        texto: `Resposta ${M}`,
      })
    ).mensagemId;
    await usar(x, admin, "POST", `/conversas-com-contatos/${ids.conversaComContato}/mensagens`, {
      texto: `Foto ${M}`,
      arquivo: {
        nome: `foto-${m}.png`,
        tipo: "image/png",
        base64:
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      },
    });
    // A cobrança mandada ao contato pela conversa e o link de pagamento avulso (M10-05, segunda parte).
    const aMandar = await usar(x, admin, "POST", "/financeiro/lancamentos", {
      tipo: "receita",
      descricao: `Cobrança mandada ${M}`,
      valorCentavos: 7700,
      vencimento: "2099-01-10",
      contatoId: ids.contato,
    });
    const mandar = await usar(x, admin, "POST", `/financeiro/lancamentos/${aMandar.ids[0]}/cobrancas`, {
      forma: "pix",
    });
    const comLink = await usar(
      x,
      admin,
      "POST",
      `/conversas-com-contatos/${ids.conversaComContato}/mensagens`,
      {
        texto: `Link ${M}: ${mandar.cobranca.link}`,
      },
    );
    await usar(x, admin, "POST", `/financeiro/cobrancas/${mandar.cobranca.id}/enviada`, {
      conversaId: ids.conversaComContato,
      mensagemId: comLink.mensagemId,
    });
    // E por e-mail (ajuste de 12/12/2026): o texto com o link vai para a fila dos e-mails ao cliente.
    await usar(x, admin, "POST", `/financeiro/cobrancas/${mandar.cobranca.id}/email`, {
      texto: `E-mail ${M}: ${mandar.cobranca.link}`,
    });
    const linkAvulso = await usar(x, admin, "POST", "/financeiro/links-de-pagamento", {
      nome: `Link avulso ${M}`,
      forma: "pix",
      valorCentavos: 5000,
    });
    await usar(x, admin, "GET", "/financeiro/links-de-pagamento");
    await usar(x, admin, "POST", `/financeiro/links-de-pagamento/${linkAvulso.link.id}/desativar`, {});
    // Contratos recorrentes (M10-07).
    const contrato = await usar(x, admin, "POST", "/financeiro/contratos", {
      titulo: `Mensalidade ${M}`,
      contatoId: ids.contato,
      itens: [{ nome: "Suporte", quantidade: 1, precoCentavos: 30000 }],
      periodicidade: "mensal",
      diaDoVencimento: 10,
      inicio: "2030-01-01",
    });
    await usar(x, admin, "GET", "/financeiro/contratos");
    await usar(x, admin, "GET", `/financeiro/contratos/${contrato.contrato.id}`);
    await usar(x, admin, "POST", `/financeiro/contratos/${contrato.contrato.id}`, { diasDeAntecedencia: 5 });
    await usar(x, admin, "POST", `/financeiro/contratos/${contrato.contrato.id}/pausar`, {});
    await usar(x, admin, "POST", `/financeiro/contratos/${contrato.contrato.id}/retomar`, {});
    await dono.query(
      "update contratos_financeiros set reajuste = 'percentual', reajuste_percentual = 5, mes_do_reajuste = 1, reajuste_pendente = true where id = $1",
      [contrato.contrato.id],
    );
    await usar(x, admin, "POST", `/financeiro/contratos/${contrato.contrato.id}/reajuste`, {
      aplicar: false,
    });
    await usar(x, admin, "POST", `/financeiro/contratos/${contrato.contrato.id}/encerrar`, {
      motivo: "Teste",
    });
    // Chamados do atendimento (M11-01): abrir ligado ao contrato, listar, ver, mudar, escrever, ligar a conversa e
    // a configuração.
    ids.chamado = (
      await usar(x, admin, "POST", "/atendimento/chamados", {
        titulo: `Chamado ${M}`,
        descricao: `Pedido ${M}`,
        contatoId: ids.contato,
        contratoId: contrato.contrato.id,
      })
    ).chamado.id;
    const chamado = { id: ids.chamado };
    await usar(x, admin, "GET", `/atendimento/chamados?texto=${M}`);
    await usar(x, admin, "GET", `/atendimento/chamados/${chamado.id}`);
    await usar(x, admin, "POST", `/atendimento/chamados/${chamado.id}`, { prioridade: "alta" });
    await usar(x, admin, "POST", `/atendimento/chamados/${chamado.id}/escrever`, {
      tipo: "nota",
      texto: `Nota ${M}`,
    });
    await usar(x, admin, "POST", `/atendimento/chamados/${chamado.id}/conversas`, {
      conversaId: ids.conversaComContato,
      ligar: true,
    });
    // M11-04: o botão "Abrir chamado" da caixa (a conversa já ligada devolve o mesmo chamado).
    await usar(x, admin, "POST", `/atendimento/conversas/${ids.conversaComContato}/chamado`, {});
    await usar(x, admin, "POST", `/atendimento/chamados/${chamado.id}/anexos`, {
      nome: `print-${M}.pdf`,
      tipo: "application/pdf",
      arquivo: Buffer.from(`%PDF-1.4\n% ${M}\n%%EOF`).toString("base64"),
    });
    await usar(x, admin, "GET", "/atendimento/configuracao");
    await usar(x, admin, "POST", "/atendimento/configuracao", { diasParaFechar: 4 });
    // A pesquisa de satisfação (M11-11): a lista da equipe.
    await usar(x, admin, "GET", "/atendimento/satisfacao");
    // O painel do atendimento (M11-12).
    await usar(x, admin, "GET", "/atendimento/painel");
    // Filas, categorias, prazos, horário e feriados (M11-02).
    const filaPadrao = (await usar(x, admin, "GET", "/atendimento/filas")).filas[0].id;
    const fila = (
      await usar(x, admin, "POST", "/atendimento/filas", {
        nome: `Fila ${M}`,
        gestorPessoaId: admin.id,
        distribuicao: "rodizio",
        pessoaIds: [admin.id],
      })
    ).fila.id;
    await usar(x, admin, "POST", `/atendimento/filas/${fila}`, {
      nome: `Fila ${M} 2`,
      distribuicao: "manual",
      pessoaIds: [admin.id],
    });
    const categoria = (
      await usar(x, admin, "POST", "/atendimento/categorias", { nome: `Categoria ${M}`, filaId: fila })
    ).categoria.id;
    await usar(x, admin, "POST", `/atendimento/categorias/${categoria}`, {
      nome: `Categoria ${M} 2`,
      filaId: filaPadrao,
    });
    await usar(x, admin, "GET", "/atendimento/categorias");
    await usar(x, admin, "POST", `/atendimento/chamados/${chamado.id}`, {
      categoriaId: categoria,
      filaId: fila,
    });
    const regra = (
      await usar(x, admin, "POST", "/atendimento/prazos", {
        prioridade: "baixa",
        categoriaId: categoria,
        minutosParaResponder: 30,
        minutosParaResolver: 600,
      })
    ).regra.id;
    await usar(x, admin, "GET", "/atendimento/prazos");
    await usar(x, admin, "DELETE", `/atendimento/prazos/${regra}`);
    await usar(x, admin, "POST", "/atendimento/horario", {
      horario: { "1": [["09:00", "17:00"]] },
      percentualDoAviso: 75,
    });
    await usar(x, admin, "GET", "/atendimento/horario");
    const feriado = (
      await usar(x, admin, "POST", "/atendimento/feriados", { dia: "2031-07-09", nome: `Feriado ${M}` })
    ).feriado.id;
    await usar(x, admin, "POST", "/atendimento/feriados/nacionais", { ano: 2031 });
    await usar(x, admin, "DELETE", `/atendimento/feriados/${feriado}`);
    await usar(x, admin, "POST", "/atendimento/disponibilidade", { disponivel: true });
    await usar(x, admin, "POST", `/atendimento/disponibilidade/${admin.id}`, {
      disponivel: true,
      ausenteAte: null,
    });
    // A ficha do chamado (M11-03): a resposta pelo canal, as respostas prontas, dividir, juntar e a tarefa.
    await usar(x, admin, "POST", `/atendimento/chamados/${chamado.id}/escrever`, {
      tipo: "resposta",
      texto: `Resposta ${M}`,
      canal: "portal",
    });
    // M11-05: a resposta sugerida pelo agente (enviar e descartar).
    for (const acao of ["enviar", "descartar"]) {
      const s = await dono.query<{ id: string }>(
        `insert into sugestoes_do_chamado (empresa_id, chamado_id, canal, texto)
         values ($1, $2, 'portal', $3) returning id`,
        [x.id, chamado.id, `Sugestão ${M}`],
      );
      await usar(
        x,
        admin,
        "POST",
        `/atendimento/chamados/${chamado.id}/sugestoes/${s.rows[0]?.id}/${acao}`,
        {},
      );
    }
    const pronta = (
      await usar(x, admin, "POST", "/atendimento/respostas-prontas", {
        nome: `pronta-${m}`,
        texto: `Olá, {primeiro_nome}! ${M}`,
        categoriaId: categoria,
      })
    ).resposta.id;
    await usar(x, admin, "POST", `/atendimento/respostas-prontas/${pronta}`, {
      nome: `pronta-${m}`,
      texto: `Olá de novo, {primeiro_nome}! ${M}`,
      categoriaId: null,
    });
    await usar(x, admin, "GET", "/atendimento/respostas-prontas");
    await usar(x, admin, "GET", `/atendimento/chamados/${chamado.id}/respostas-prontas`);
    const dividido = (
      await usar(x, admin, "POST", `/atendimento/chamados/${chamado.id}/dividir`, {
        titulo: `Dividido ${M}`,
        responsavelPessoaId: admin.id,
      })
    ).novo.id;
    await usar(x, admin, "POST", `/atendimento/chamados/${chamado.id}/juntar`, { chamadoIds: [dividido] });
    await usar(x, admin, "POST", `/atendimento/chamados/${chamado.id}/tarefas`, {
      titulo: `Tarefa do chamado ${M}`,
    });
    await usar(x, admin, "DELETE", `/atendimento/respostas-prontas/${pronta}`);
    await usar(x, admin, "DELETE", `/atendimento/filas/${fila}`);
    // A central de ajuda (M11-06): a configuração, as categorias, os artigos (publicar e voltar para rascunho), a
    // imagem e um chamado resolvido para o agente sugerir artigo.
    await usar(x, admin, "POST", "/atendimento/central", {
      endereco: `ajuda-${m}-vazamento`,
      ligada: true,
      titulo: `Ajuda ${M}`,
      boasVindas: `Boas-vindas ${M}`,
    });
    await usar(x, admin, "GET", "/atendimento/central");
    // O portal do cliente (M11-07): a configuração e o acesso do contato pela ficha (convidar, mudar e tirar).
    await usar(x, admin, "POST", "/atendimento/portal", { ligado: true, entradaPorWhatsapp: true });
    await usar(x, admin, "GET", "/atendimento/portal");
    await usar(x, admin, "POST", `/contatos/${ids.contato}/portal/convidar`, {});
    await usar(x, admin, "GET", `/contatos/${ids.contato}/portal`);
    await usar(x, admin, "POST", `/contatos/${ids.contato}/portal`, { veTudoDaOrganizacao: true });
    await usar(x, admin, "POST", `/contatos/${ids.contato}/portal/tirar`);
    // Os projetos no portal (M11-09): marcar o que o cliente vê, pedir a aprovação, a conversa com o cliente e
    // cancelar a entrega. O contato volta a ter acesso (pela organização, contato do projeto).
    await usar(x, admin, "POST", `/contatos/${ids.contato}/portal/convidar`, { veTudoDaOrganizacao: true });
    await usar(x, admin, "POST", `/projetos/${ids.projeto}/portal`, {
      projeto: true,
      listas: [{ id: ids.lista, visivel: true }],
      tarefas: [{ id: ids.tarefa, visivel: true }],
    });
    await usar(x, admin, "GET", `/projetos/${ids.projeto}/portal`);
    const entrega = (
      await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/entregas`, {
        anexoIds: [],
        mensagem: `Entrega ${M}`,
      })
    ).entrega.id;
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/portal/comentarios`, { texto: `Recado ${M}` });
    await usar(x, admin, "GET", `/tarefas/${ids.tarefa}/portal`);
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa}/entregas/${entrega}/cancelar`);
    const assunto = (await usar(x, admin, "POST", "/atendimento/central/categorias", { nome: `Conta ${M}` }))
      .categoria.id;
    await usar(x, admin, "POST", `/atendimento/central/categorias/${assunto}`, {
      descricao: `Sobre a conta ${M}`,
    });
    ids.artigo = (
      await usar(x, admin, "POST", "/atendimento/central/artigos", {
        titulo: `Trocar a senha ${M}`,
        texto: `Abra o perfil e troque a senha ${M}.`,
        categoriaId: assunto,
      })
    ).artigo.id;
    await usar(x, admin, "GET", `/atendimento/central/artigos?texto=${M}`);
    await usar(x, admin, "GET", `/atendimento/central/artigos/${ids.artigo}`);
    await usar(x, admin, "POST", `/atendimento/central/artigos/${ids.artigo}`, {
      texto: `Abra o perfil, clique em senha e troque ${M}.`,
    });
    await usar(x, admin, "POST", `/atendimento/central/artigos/${ids.artigo}/imagens`, {
      nome: `tela-${m}.png`,
      arquivo:
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    });
    await usar(x, admin, "POST", `/atendimento/central/artigos/${ids.artigo}/publicar`);
    await usar(x, admin, "POST", `/atendimento/central/artigos/${ids.artigo}/despublicar`);
    await usar(x, admin, "POST", `/atendimento/central/artigos/${ids.artigo}/publicar`);
    const rascunho = (
      await usar(x, admin, "POST", "/atendimento/central/artigos", {
        titulo: `Rascunho ${M}`,
        texto: `Apagar ${M}`,
        tipo: "pergunta",
      })
    ).artigo.id;
    await usar(x, admin, "DELETE", `/atendimento/central/artigos/${rascunho}`);
    const outraCategoria = (
      await usar(x, admin, "POST", "/atendimento/central/categorias", { nome: `Apagar ${M}` })
    ).categoria.id;
    await usar(x, admin, "DELETE", `/atendimento/central/categorias/${outraCategoria}`);
    ids.chamadoResolvido = (
      await usar(x, admin, "POST", "/atendimento/chamados", {
        titulo: `Chamado resolvido ${M}`,
        contatoId: ids.contato,
        responsavelPessoaId: admin.id,
      })
    ).chamado.id;
    await usar(x, admin, "POST", `/atendimento/chamados/${ids.chamadoResolvido}`, { situacao: "resolvido" });
    // A régua de cobrança (M10-08).
    const regua = await usar(x, admin, "POST", "/financeiro/reguas", {
      nome: `Régua ${M}`,
      passos: [{ dias: 0, modo: "texto", texto: "Vence hoje: {link}" }],
    });
    await usar(x, admin, "GET", "/financeiro/reguas");
    await usar(x, admin, "POST", `/financeiro/reguas/${regua.regua.id}`, {
      nome: `Régua ${M}`,
      passos: [{ dias: 1, modo: "texto", texto: "Venceu ontem: {link}" }],
    });
    await usar(x, admin, "GET", `/financeiro/lancamentos/${aMandar.ids[0]}/regua`);
    await usar(x, admin, "POST", `/financeiro/lancamentos/${aMandar.ids[0]}/regua`, { acao: "parar" });
    // As regras da cobrança (M10-14).
    await usar(x, admin, "POST", "/financeiro/regras-da-cobranca", {
      canais: ["whatsapp", "email"],
      silencioInicio: "20:00",
      silencioFim: "08:00",
      diasDaSemana: [1, 2, 3, 4, 5, 6],
      limitePorSemana: 7,
    });
    await usar(x, admin, "GET", "/financeiro/regras-da-cobranca");
    // O teto de valor dos agentes no financeiro (M10-12).
    await usar(x, admin, "POST", "/financeiro/agentes/teto", { tetoCentavos: 10_000 });
    await usar(x, admin, "GET", "/financeiro/agentes/teto");
    const comFoto = await usar(x, admin, "GET", `/conversas-com-contatos/${ids.conversaComContato}`);
    ids.arquivoDaConversa = comFoto.mensagens.find((y: { arquivo: unknown }) => y.arquivo)?.arquivo.id;
    await usar(
      x,
      admin,
      "GET",
      `/conversas-com-contatos/${ids.conversaComContato}/arquivos/${ids.arquivoDaConversa}`,
    );
    await dono.query(
      "update mensagens_com_contatos set entrega = 'falhou', motivo_da_falha = 'teste' where id = $1",
      [ids.mensagemQueSai],
    );
    await usar(
      x,
      admin,
      "POST",
      `/conversas-com-contatos/${ids.conversaComContato}/mensagens/${ids.mensagemQueSai}/tentar`,
    );
    // Caixa única (M8-04): o número no menu, assumir, passar, devolver, nota com @, "está respondendo", resolver,
    // reabrir, as respostas prontas e as visões.
    const cx = `/conversas-com-contatos/${ids.conversaComContato}`;
    await usar(x, func, "GET", "/conversas-com-contatos-contador");
    await usar(x, func, "POST", `${cx}/assumir`);
    await usar(x, func, "POST", `${cx}/passar`, { pessoaId: gestor.id });
    await dono.query("update canais_de_contato set agente_id = $2 where id = $1", [
      ids.canal,
      ids.especialista,
    ]);
    await usar(x, admin, "POST", `${cx}/devolver`);
    await usar(x, admin, "POST", `${cx}/notas`, { texto: `Nota ${M}`, mencoes: [func.id] });
    await usar(x, admin, "POST", `${cx}/digitando`);
    await usar(x, admin, "POST", `${cx}/resolver`);
    await usar(x, admin, "POST", `${cx}/reabrir`);
    ids.respostaPronta = (
      await usar(x, admin, "POST", "/respostas-prontas", { nome: `ola-${m}`, texto: `Olá ${M}` })
    ).resposta.id;
    await usar(x, func, "GET", "/respostas-prontas");
    await usar(x, gestor, "POST", `/respostas-prontas/${ids.respostaPronta}`, {
      nome: `ola-${m}`,
      texto: `Olá de novo ${M}`,
    });
    ids.visaoDeConversas = (
      await usar(x, admin, "POST", "/conversas-visoes", {
        nome: `Visão ${M}`,
        filtro: { canalId: ids.canal, donoId: "sem" },
      })
    ).id;
    await usar(x, admin, "GET", "/conversas-visoes");
    await usar(x, func, "GET", `/conversas-com-contatos?texto=${encodeURIComponent(M)}`);
    // Agente na conversa (M8-05): o agente Atendimento do canal e as sugestões dele (enviar e descartar).
    ids.atendente = (await usar(x, admin, "POST", `/canais/${ids.canal}/atendente`)).agenteId;
    for (const chave of ["sugestaoEnviar", "sugestaoDescartar"])
      ids[chave] = (
        await dono.query<{ id: string }>(
          `insert into sugestoes_de_resposta (empresa_id, conversa_id, agente_id, texto) values ($1, $2, $3, $4) returning id`,
          [x.id, ids.conversaComContato, ids.atendente, `Sugestão ${M}`],
        )
      ).rows[0]?.id as string;
    await usar(x, admin, "POST", `${cx}/sugestoes/${ids.sugestaoEnviar}/enviar`, {});
    await usar(x, admin, "POST", `${cx}/sugestoes/${ids.sugestaoDescartar}/descartar`);

    await usar(x, gestor, "POST", "/contatos/juntar", { ficaId: ids.contato, saiId: ids.contato2 });

    // Mídias comerciais (M9-05): enviar (com o antivírus), listar e mudar.
    ids.midia = (
      await usar(x, admin, "POST", "/vendas/midias", {
        nome: `foto-${M}.png`,
        tipo: "image/png",
        arquivo:
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        descricao: `Mandar quando pedirem foto ${M}`,
        itens: [ids.itemDoCatalogo],
      })
    ).midia.id;
    await usar(x, func, "GET", `/vendas/midias?texto=${M}`);
    await usar(x, admin, "POST", `/vendas/midias/${ids.midia}`, { descricao: `Foto do produto ${M}` });

    // Base de conhecimento (M9-14): o documento escrito na tela, a lista, ver, mudar e as etiquetas do coordenador.
    ids.documentoDaBase = (
      await usar(x, admin, "POST", "/conhecimento", {
        titulo: `Perguntas ${M}`,
        texto: `# Garantia\n\nGarantia de 90 dias ${M}.`,
        etiquetas: [ids.etiqueta],
      })
    ).documento.id;
    await usar(x, func, "GET", `/conhecimento?texto=${M}`);
    await usar(x, func, "GET", `/conhecimento/${ids.documentoDaBase}`);
    await usar(x, admin, "POST", `/conhecimento/${ids.documentoDaBase}`, {
      titulo: `Perguntas frequentes ${M}`,
    });
    await usar(x, admin, "POST", `/agentes/${ids.coordenador}/conhecimento`, { etiquetas: [ids.etiqueta] });
    await usar(x, func, "GET", `/agentes/${ids.coordenador}/conhecimento`);

    // Memória dos agentes (M12-01): gravar, listar, ver, mudar, apagar, desfazer e decidir a pendente.
    ids.memoria = (
      await usar(x, admin, "POST", "/memorias", { texto: `Reuniões por vídeo ${M}`, escopo: "empresa" })
    ).memoria.id;
    await usar(x, func, "POST", "/memorias", {
      texto: `Prefiro relatórios às sextas ${M}`,
      escopo: "pessoa",
      pessoaId: func.id,
    });
    await usar(x, func, "GET", `/memorias?texto=${M}`);
    await usar(x, admin, "GET", `/memorias/${ids.memoria}`);
    await usar(x, admin, "POST", `/memorias/${ids.memoria}`, { texto: `Reuniões sempre por vídeo ${M}` });
    await usar(x, admin, "DELETE", `/memorias/${ids.memoria}`);
    await usar(x, admin, "POST", `/memorias/${ids.memoria}/desfazer`);
    await dono.query(
      "update memorias set situacao = 'aguardando_aprovacao', motivo_da_aprovacao = 'contradicao' where id = $1",
      [ids.memoria],
    );
    await usar(x, admin, "POST", `/memorias/${ids.memoria}/decisao`, { decisao: "aprovar" });
    // M12-05: os achados da madrugada, descartar um repetido e o responsável pela memória.
    ids.sugestao = (
      await dono.query<{ id: string }>(
        `insert into sugestoes_de_juntar (empresa_id, contato_a, contato_b, motivo)
         values ($1, least($2::uuid, $3::uuid), greatest($2::uuid, $3::uuid), 'identificador') returning id`,
        [x.id, ids.contato, ids.organizacao],
      )
    ).rows[0]?.id as string;
    await usar(x, admin, "GET", "/memorias/achados");
    await usar(x, admin, "POST", `/memorias/achados/repetidos/${ids.sugestao}/descartar`, {});
    await usar(x, admin, "POST", "/memorias/responsavel", { pessoaId: null });

    // Funis e negócios (M9-04): o funil, os motivos, o negócio com item do catálogo, mover, perder e a opção do canal.
    const funis = (await usar(x, func, "GET", "/vendas/funis")).funis;
    ids.funil = funis[0].id;
    const etapas = funis[0].etapas as { id: string; tipo: string }[];
    await usar(x, admin, "POST", `/vendas/funis/${ids.funil}`, {
      nome: `Vendas ${M}`,
      etapas: etapas.map((e: { id: string; tipo: string }, i: number) => ({
        id: e.id,
        nome: `Etapa ${i} ${M}`,
        tipo: e.tipo,
      })),
    });
    ids.funil2 = (
      await usar(x, admin, "POST", "/vendas/funis", {
        nome: `Outro ${M}`,
        etapas: [
          { nome: "Aberta", tipo: "aberta" },
          { nome: "Ganho", tipo: "ganho" },
          { nome: "Perdido", tipo: "perdido" },
        ],
      })
    ).funil.id;
    const motivos = (await usar(x, admin, "GET", "/vendas/motivos")).motivos;
    await usar(x, admin, "POST", "/vendas/motivos", {
      motivos: [
        ...motivos.map((m: { id: string; nome: string }) => ({ id: m.id, nome: m.nome })),
        { nome: `Motivo ${M}` },
      ],
    });
    ids.negocio = (
      await usar(x, admin, "POST", "/vendas/negocios", {
        titulo: `Negócio ${M}`,
        contatoId: ids.contato,
        itens: [{ itemId: ids.itemDoCatalogo, quantidade: 1 }],
      })
    ).negocio.id;
    await usar(x, func, "GET", `/vendas/negocios?texto=${M}`);
    await usar(x, admin, "POST", "/agenda/links-de-reuniao", {
      titulo: `Reunião do link ${M}`,
      duracaoEmMinutos: 30,
      participantes: [func.id],
      negocioId: ids.negocio,
    });
    await usar(x, admin, "GET", `/agenda/links-de-reuniao?negocioId=${ids.negocio}`);
    await usar(x, admin, "GET", `/vendas/negocios/${ids.negocio}`);
    await usar(x, admin, "POST", `/vendas/negocios/${ids.negocio}`, { valorCentavos: 99000 });
    // Agente SDR (M9-06): a nota na ficha, o perfil de cliente ideal e "Usar o agente SDR" no canal.
    await usar(x, admin, "POST", `/vendas/negocios/${ids.negocio}/nota`, {
      valor: 80,
      motivo: `Bom perfil ${M}`,
    });
    await usar(x, func, "GET", "/vendas/perfil");
    await usar(x, admin, "POST", "/vendas/perfil", {
      texto: `Clínicas pequenas ${M}`,
      segmentos: [`Saúde ${M}`],
      portes: ["pequena"],
      regioes: ["São Paulo"],
      orcamentoMinimoCentavos: 100000,
      vendedorPadraoId: admin.id,
      duracaoDaReuniao: 30,
    });
    ids.sdr = (await usar(x, admin, "POST", `/canais/${ids.canal}/sdr`)).agenteId;
    // Qualificação por critérios (M9-12): os critérios do funil, mudar (com a regra do lead frio) e marcar na ficha.
    const qualificacao = (await usar(x, func, "GET", `/vendas/funis/${ids.funil}/qualificacao`)).qualificacao;
    await usar(x, admin, "POST", `/vendas/funis/${ids.funil}/qualificacao`, {
      criterios: qualificacao.criterios.map((k: { nome: string }, i: number) =>
        i === 0 ? { ...k, nome: `Segmento ${M}` } : k,
      ),
      leadFrio: {
        regra: "deixar",
        etapaDeNutricaoId: null,
        cadenciaDeNutricaoId: null,
        perderSemResposta: false,
      },
    });
    await usar(x, admin, "POST", `/vendas/negocios/${ids.negocio}/qualificacao`, {
      marcas: [
        { criterioId: qualificacao.criterios[0].id, marca: "sim", trecho: `Disse que é clínica ${M}` },
      ],
    });
    await usar(x, admin, "GET", `/vendas/negocios/${ids.negocio}/qualificacao`);
    // Propostas (M9-08): o rascunho do negócio, mudar, enviar pelo link (cria o PDF), a versão nova e a lista.
    const proposta = (
      await usar(x, admin, "POST", "/vendas/propostas", { negocioId: ids.negocio, condicoes: `Entrega ${M}` })
    ).proposta;
    await usar(x, admin, "POST", `/vendas/propostas/${proposta.id}`, { titulo: `Proposta ${M}` });
    await usar(x, admin, "POST", `/vendas/propostas/${proposta.id}/enviar`, { meio: "link" });
    await usar(x, admin, "GET", `/vendas/propostas/${proposta.id}`);
    await usar(x, admin, "POST", `/vendas/propostas/${proposta.id}`, {
      condicoes: `Entrega em 30 dias ${M}`,
    });
    await usar(x, admin, "GET", `/vendas/negocios/${ids.negocio}/propostas`);
    // Um rascunho a mais, que sai no fim (ajuste da M9-08: apagar o rascunho que nunca foi enviado).
    ids.rascunho = (
      await usar(x, admin, "POST", "/vendas/propostas", { negocioId: ids.negocio, condicoes: `Sobra ${M}` })
    ).proposta.id;
    // Cadências (M9-09): criar e mudar, as regras, pôr o negócio na ficha, a lista dele e parar.
    const cadencia = (
      await usar(x, admin, "POST", "/vendas/cadencias", {
        nome: `Follow-up ${M}`,
        passos: [{ esperaEmMinutos: 1440, modo: "texto", texto: `Oi de novo ${M}` }],
      })
    ).cadencia;
    await usar(x, admin, "POST", `/vendas/cadencias/${cadencia.id}`, {
      nome: `Follow-up ${M}`,
      passos: [{ esperaEmMinutos: 2 * 1440, modo: "agente", texto: `Lembre da proposta ${M}` }],
    });
    await usar(x, func, "GET", "/vendas/cadencias");
    await usar(x, admin, "POST", "/vendas/regras-das-cadencias", {
      silencioInicio: "22:00",
      silencioFim: "07:00",
      limitePorSemana: 2,
    });
    await usar(x, func, "GET", "/vendas/regras-das-cadencias");
    await usar(x, admin, "POST", `/vendas/negocios/${ids.negocio}/cadencias`, { cadenciaId: cadencia.id });
    await usar(x, admin, "GET", `/vendas/negocios/${ids.negocio}/cadencias`);
    await usar(x, admin, "POST", `/vendas/negocios/${ids.negocio}/cadencias/parar`, {});
    // Especialistas (M9-07): o agente Negociação no canal, a lista e um especialista em branco.
    const negociacao = await usar(x, admin, "POST", `/canais/${ids.canal}/especialistas/novo`, {
      modelo: "negociacao",
    });
    await usar(x, admin, "POST", `/canais/${ids.canal}/especialistas/novo`, {
      modelo: "em_branco",
      nome: `Suporte ${M}`,
    });
    await usar(x, admin, "GET", `/canais/${ids.canal}/especialistas`);
    await usar(x, admin, "POST", `/canais/${ids.canal}/especialistas`, {
      especialistas: [
        {
          agenteId: negociacao.agenteId,
          assuntos: [`Desconto ${M}`],
          etapas: [],
          descontoMaximoPorcento: 10,
          valorMinimoCentavos: null,
        },
      ],
    });
    await usar(x, admin, "POST", `/vendas/negocios/${ids.negocio}/mover`, {
      etapaId: etapas[1]?.id,
    });
    await usar(x, admin, "POST", `/vendas/negocios/${ids.negocio}/mover`, {
      etapaId: etapas.find((e: { tipo: string }) => e.tipo === "perdido")?.id,
      motivoDaPerdaId: motivos[0].id,
      observacao: `Perdido ${M}`,
    });
    await usar(x, admin, "GET", `/canais/${ids.canal}/negocio`);
    await usar(x, admin, "POST", `/canais/${ids.canal}/negocio`, {
      criarParaContatoNovo: true,
      funilId: ids.funil2,
    });
    // Times de vendas (M9-13): o time do funil do canal, o canal atendido por ele, a cópia do SDR, voltar ao
    // original e duplicar a skill pronta.
    await usar(x, func, "GET", `/vendas/funis/${ids.funil2}/time`);
    await usar(x, admin, "POST", `/vendas/funis/${ids.funil2}/time`, {
      agenteGeralId: ids.sdr,
      especialistas: [
        {
          agenteId: negociacao.agenteId,
          assuntos: [`Time ${M}`],
          etapas: [],
          descontoMaximoPorcento: 5,
          valorMinimoCentavos: null,
        },
      ],
    });
    await usar(x, admin, "GET", `/canais/${ids.canal}/time`);
    await usar(x, admin, "POST", `/canais/${ids.canal}/time/usar-do-funil`);
    await usar(x, admin, "GET", `/agentes/${ids.sdr}/modelo-de-origem`);
    ids.copiaDoSdr = (
      await usar(x, admin, "POST", `/agentes/${ids.sdr}/duplicar`, { nome: `SDR ${M} 2` })
    ).agenteId;
    await usar(x, admin, "POST", `/agentes/${ids.copiaDoSdr}/voltar-ao-original`);
    await usar(x, admin, "POST", `/agentes/${ids.copiaDoSdr}/skills/duplicar`, {
      skillDaPlataforma: "qualificar-lead",
      nome: `qualificar-${m}zq`,
    });

    // API pública (M7-02): a chave da empresa, os endereços /v1 e a troca.
    const criada = await usar(x, admin, "POST", "/empresa/chaves-de-api", {
      nome: `Chave ${M}`,
      escopo: {
        tarefas: "escrever",
        projetos: "ler",
        contatos: "escrever",
        agentes: "ler",
        conversas: "escrever",
        catalogo: "escrever",
        financeiro: "escrever",
        atendimento: "escrever",
      },
      pessoaId: admin.id,
    });
    ids.chaveDeApi = criada.chave.id;
    x.chaveDeApi = criada.segredo;
    await usar(x, admin, "GET", "/empresa/chaves-de-api");
    const k = { chave: criada.segredo as string };
    await usar(x, k, "GET", `/v1/tarefas?projetoId=${ids.projeto}&texto=${encodeURIComponent(M)}`);
    await usar(x, k, "GET", `/v1/tarefas/${ids.tarefa}`);
    ids.tarefaDaApi = (
      await usar(x, k, "POST", "/v1/tarefas", { titulo: `Tarefa pela API ${M}`, projetoId: ids.projeto })
    ).id;
    await usar(x, k, "POST", `/v1/tarefas/${ids.tarefaDaApi}/status`, { status: "em_andamento" });
    await usar(x, k, "GET", `/v1/tarefas/${ids.tarefa}/comentarios`);
    await usar(x, k, "POST", `/v1/tarefas/${ids.tarefaDaApi}/comentarios`, { texto: `Pela API ${M}` });
    await usar(x, k, "POST", `/v1/tarefas/${ids.tarefaDaApi}/contatos`, { contatos: [ids.contato] });
    await usar(x, k, "GET", "/v1/projetos");
    await usar(x, k, "GET", `/v1/projetos/${ids.projeto}`);
    await usar(x, k, "GET", `/v1/contatos?organizacaoId=${ids.organizacao}`);
    await usar(x, k, "GET", `/v1/contatos/${ids.organizacao}`);
    ids.contatoDaApi = (
      await usar(x, k, "POST", "/v1/contatos", { tipo: "pessoa", nome: `Pela API ${M}` })
    ).contato.id;
    await usar(x, k, "POST", `/v1/contatos/${ids.contatoDaApi}`, {
      organizacoes: [{ organizacaoId: ids.organizacao }],
    });
    await usar(x, k, "GET", "/v1/agentes");
    // Catálogo pela API (M9-03).
    await usar(x, k, "GET", `/v1/catalogo?texto=${M}`);
    await usar(x, k, "GET", `/v1/financeiro/categorias?texto=${M}`);
    await usar(x, k, "GET", "/v1/financeiro/centros-de-custo");
    await usar(x, k, "GET", "/v1/financeiro/contas");
    await usar(x, k, "GET", "/v1/financeiro/fluxo-de-caixa?agrupar=mes");
    await usar(x, k, "GET", `/v1/financeiro/lancamentos?texto=${M}&situacoes=atrasado,cancelado`);
    await usar(x, k, "GET", `/v1/financeiro/lancamentos/${ids.lancamento}`);
    // Chamados pela API (M11-01).
    await usar(x, k, "GET", `/v1/atendimento/chamados?texto=${M}`);
    await usar(x, k, "GET", `/v1/atendimento/chamados/${ids.chamado}`);
    ids.chamadoDaApi = (
      await usar(x, k, "POST", "/v1/atendimento/chamados", {
        titulo: `Chamado pela API ${M}`,
        contatoId: ids.contato,
      })
    ).id;
    await usar(x, k, "POST", `/v1/atendimento/chamados/${ids.chamadoDaApi}`, { prioridade: "urgente" });
    await usar(x, k, "POST", `/v1/atendimento/chamados/${ids.chamadoDaApi}/escrever`, {
      tipo: "nota",
      texto: `Nota pela API ${M}`,
    });
    await usar(x, k, "POST", "/v1/financeiro/lancamentos", {
      tipo: "receita",
      descricao: `Receita pela API ${M}`,
      valorCentavos: 5000,
      vencimento: "2099-02-10",
    });
    await usar(x, k, "GET", `/v1/catalogo/itens/${ids.itemDoCatalogo}`);
    ids.itemDaApi = (
      await usar(x, k, "POST", "/v1/catalogo/itens", {
        tipo: "produto",
        nome: `Produto pela API ${M}`,
        precoCentavos: 990,
      })
    ).id;
    await usar(x, k, "POST", `/v1/catalogo/itens/${ids.itemDaApi}`, { precoCentavos: 1990 });
    // Conversas pela API (M8-11): listar, ver, mandar, nota, passar e resolver (e a caixa reabre, para o resto).
    await usar(
      x,
      k,
      "GET",
      `/v1/conversas?canalId=${ids.canal}&situacoes=aberta,esperando_equipe,esperando_cliente`,
    );
    await usar(x, k, "GET", `/v1/conversas/${ids.conversaComContato}`);
    await usar(x, k, "POST", `/v1/conversas/${ids.conversaComContato}/mensagens`, { texto: `Pela API ${M}` });
    await usar(x, k, "POST", `/v1/conversas/${ids.conversaComContato}/notas`, {
      texto: `Nota pela API ${M}`,
    });
    await usar(x, k, "POST", `/v1/conversas/${ids.conversaComContato}/atribuir`, { pessoaId: x.admin.id });
    await usar(x, k, "POST", `/v1/conversas/${ids.conversaComContato}/resolver`, {});
    await usar(x, admin, "POST", `/conversas-com-contatos/${ids.conversaComContato}/reabrir`);
    ids.chaveDeApi2 = (
      await usar(x, admin, "POST", `/empresa/chaves-de-api/${ids.chaveDeApi}/trocar`, {})
    ).chave.id;

    // Webhooks de saída (M7-03): cadastrar, mudar, trocar o segredo, mandar teste, histórico e tentar de novo.
    const wh = await usar(x, admin, "POST", "/empresa/webhooks", {
      nome: `Webhook ${M}`,
      url: `https://n8n-${x.sigla.toLowerCase()}.exemplo.com.br/webhook`,
      eventos: ["tarefa.criada", "tarefa.comentada", "contato.criado"],
    });
    ids.webhook = wh.webhook.id;
    await usar(x, admin, "GET", "/empresa/webhooks");
    await usar(x, admin, "POST", `/empresa/webhooks/${ids.webhook}`, { nome: `Webhook ${M} 2` });
    await usar(x, admin, "POST", `/empresa/webhooks/${ids.webhook}/trocar-segredo`, {});
    ids.entregaDeWebhook = (
      await usar(x, admin, "POST", `/empresa/webhooks/${ids.webhook}/teste`, {})
    ).entregaId;
    await usar(x, admin, "GET", `/empresa/webhooks/${ids.webhook}/entregas`);
    await usar(
      x,
      admin,
      "POST",
      `/empresa/webhooks/${ids.webhook}/entregas/${ids.entregaDeWebhook}/reenviar`,
      {},
    );

    // Aviso imediato ao agente externo (M7-04).
    await usar(x, admin, "POST", `/agentes/${ids.robo}/aviso`, {
      url: `https://agente-${x.sigla.toLowerCase()}.exemplo.com.br/mago`,
    });
    await usar(x, admin, "GET", `/agentes/${ids.robo}/aviso`);
    await usar(x, admin, "POST", `/agentes/${ids.robo}/aviso/trocar-segredo`, {});
    await usar(x, admin, "POST", `/agentes/${ids.robo}/aviso/teste`, {});

    // Rotinas (por horário e por evento, com filtro de projeto).
    ids.rotina = (
      await usar(x, admin, "POST", "/rotinas", {
        nome: `Rotina ${M}`,
        gatilho: {
          tipo: "horario",
          regra: { frequencia: "semanal", intervalo: 1, diasDaSemana: [1] },
          horas: ["08:00"],
          fuso: "America/Sao_Paulo",
          inicio: "2030-01-01",
        },
        acao: {
          tipo: "pedir_ao_agente",
          agenteId: ids.coordenador,
          pedido: `Resuma as atrasadas ${M}`,
          resultado: "mensagem",
        },
      })
    ).id;
    ids.rotinaEvento = (
      await usar(x, admin, "POST", "/rotinas", {
        nome: `Quando concluir ${M}`,
        gatilho: { tipo: "evento", evento: "tarefa_concluida", filtros: { projetoId: ids.projeto } },
        acao: { tipo: "criar_tarefa", titulo: `Revisar {tarefa} ${M}`, projetoId: ids.projeto },
      })
    ).id;
    await usar(x, admin, "GET", "/rotinas");
    await usar(x, admin, "GET", `/rotinas/${ids.rotina}`);
    await usar(x, admin, "POST", `/rotinas/${ids.rotina}`, { nome: `Rotina ${M} 2` });
    await usar(x, admin, "POST", `/rotinas/${ids.rotinaEvento}/ligar`, {});
    await usar(x, admin, "POST", `/rotinas/${ids.rotina}/ligar`, {});
    await usar(x, admin, "POST", `/rotinas/${ids.rotina}/desligar`, {});
    await usar(x, admin, "POST", `/rotinas/${ids.rotina}/rodar`, {});

    // Convites.
    const convite = await usar(x, admin, "POST", "/empresa/convites", {
      email: `nina.${m}@teste.invalid`,
      nome: `Nina ${M}`,
      perfil: "funcionario",
      area: "comercial",
    });
    ids.convite = convite.vinculoId ?? convite.id ?? convite.vinculo?.id;
    await usar(x, admin, "POST", `/empresa/convites/${ids.convite}/reenviar`);

    // Telegram: o administrador e o funcionário vinculam a conta; o administrador conversa e manda um arquivo.
    for (const [pessoa, conta] of [
      [admin, TELEGRAM[x.sigla]],
      [func, TELEGRAM_DO_FUNCIONARIO[x.sigla]],
    ] as const) {
      const { codigo } = await usar(x, pessoa, "POST", "/conta/telegram/codigo");
      await mandarNoTelegram(conta, `/start ${codigo}`);
    }
    await usar(x, admin, "GET", "/conta/telegram");
    // O WhatsApp da plataforma (M8-09): a situação da própria pessoa (sem a Meta ligada neste roteiro).
    await usar(x, admin, "GET", "/conta/whatsapp");
    api.carteiro.arquivos.set(`doc-${m}`, Buffer.from(`Documento ${M}`));
    await mandarNoTelegram(TELEGRAM[x.sigla], null, {
      caption: `guarda este documento ${M}`,
      document: {
        file_id: `doc-${m}`,
        file_unique_id: `u-${m}`,
        file_size: 13,
        file_name: `documento-${m}.txt`,
        mime_type: "text/plain",
      },
    });
    await rodarAgentes();

    // Conversas e execuções.
    roteiro.push(() => ({ chamadas: [{ id: "r", nome: "responder", entrada: { texto: `Olá ${M}` } }] }));
    await usar(x, admin, "POST", "/conversas/mensagens", { texto: `Oi ${M}` });
    await rodarAgentes();
    roteiro.length = 0;
    const conversas = await usar(x, admin, "GET", "/conversas");
    ids.conversa = (conversas.conversas ?? conversas)[0]?.id;
    await usar(x, admin, "GET", `/conversas/${ids.conversa}`);
    const execucao = await dono.query<{ id: string }>(
      "select id from execucoes_de_agente where empresa_id = $1 order by criada_em desc limit 1",
      [x.id],
    );
    ids.execucao = execucao.rows[0]?.id as string;
    await usar(x, admin, "GET", `/execucoes/${ids.execucao}`);
    await usar(x, admin, "GET", `/execucoes/${ids.execucao}/memorias`);
    await usar(x, admin, "GET", `/execucoes/${ids.execucao}/fatos`);
    // M12-07: o 👎 com correção na resposta do coordenador, os exemplos (criar, mudar, aprovar e apagar) e o recibo.
    const respostaDoAgente = (
      await dono.query<{ id: string }>(
        `select id from mensagens_de_conversa where empresa_id = $1 and conversa_id = $2 and autor_agente_id is not null
          order by criada_em desc limit 1`,
        [x.id, ids.conversa],
      )
    ).rows[0]?.id as string;
    await usar(x, admin, "POST", "/avaliacoes", {
      tipo: "mensagem_do_coordenador",
      id: respostaDoAgente,
      nota: "ruim",
      correcao: `A resposta certa ${M}`,
    });
    await usar(x, admin, "GET", `/avaliacoes/mensagem_do_coordenador/${respostaDoAgente}`);
    ids.exemplo = (
      await usar(x, admin, "POST", `/agentes/${ids.coordenador}/exemplos`, {
        pedido: `Pedido ${M}`,
        resposta: `Resposta ${M}`,
      })
    ).exemplo.id;
    await usar(x, admin, "POST", `/exemplos/${ids.exemplo}`, {
      pedido: `Pedido novo ${M}`,
      resposta: `Resposta ${M}`,
    });
    await dono.query("update exemplos_de_resposta set situacao = 'aguardando_aprovacao' where id = $1", [
      ids.exemplo,
    ]);
    await usar(x, admin, "POST", `/exemplos/${ids.exemplo}/aprovar`, {});
    await usar(x, admin, "GET", `/agentes/${ids.coordenador}/exemplos`);
    await usar(x, admin, "GET", `/agentes/${ids.coordenador}/avaliacoes`);
    await usar(x, admin, "GET", `/execucoes/${ids.execucao}/exemplos`);
    await usar(x, admin, "DELETE", `/exemplos/${ids.exemplo}`);
    // M12-08: a área de testes (conversa de teste, rascunho e mensagem), o caso de prova e apagar.
    ids.teste = (
      await usar(x, admin, "POST", `/agentes/${ids.coordenador}/testes`, { nomeDoCliente: `Cliente ${M}` })
    ).id;
    await usar(x, admin, "POST", `/testes/${ids.teste}`, { instrucoesEmRascunho: `Rascunho ${M}` });
    await usar(x, admin, "POST", `/testes/${ids.teste}/mensagens`, { texto: `Teste ${M}` });
    await usar(x, admin, "GET", `/testes/${ids.teste}`);
    await usar(x, admin, "GET", `/agentes/${ids.coordenador}/testes`);
    ids.caso = (
      await usar(x, admin, "POST", `/agentes/${ids.coordenador}/casos-de-prova`, {
        pergunta: `Pergunta ${M}`,
        conversaDeTesteId: ids.teste,
      })
    ).id;
    await usar(x, admin, "GET", `/agentes/${ids.coordenador}/casos-de-prova`);
    const outroCaso = (
      await usar(x, admin, "POST", `/agentes/${ids.coordenador}/casos-de-prova`, { pergunta: `Outra ${M}` })
    ).id;
    await usar(x, admin, "DELETE", `/casos-de-prova/${outroCaso}`);
    const outroTeste = (await usar(x, admin, "POST", `/agentes/${ids.coordenador}/testes`, {})).id;
    await usar(x, admin, "DELETE", `/testes/${outroTeste}`);
    // M12-09: a prova (Provar agora), a semanal, a comparação e as mudanças que esperam a prova.
    ids.prova = (await usar(x, admin, "POST", `/agentes/${ids.coordenador}/provas`, {})).provaId;
    await usar(x, admin, "GET", `/agentes/${ids.coordenador}/prova`);
    await usar(x, admin, "GET", `/provas/${ids.prova}`);
    await usar(x, admin, "POST", `/agentes/${ids.coordenador}/prova-semanal`, { ligada: false });
    ids.comparacao = (
      await usar(x, admin, "POST", `/agentes/${ids.coordenador}/comparacoes`, {
        modelos: [
          { contaId: ids.conta, modelo: "modelo-bom" },
          { contaId: ids.conta, modelo: "modelo-bom" },
        ],
      })
    ).comparacaoId;
    await usar(x, admin, "GET", `/comparacoes/${ids.comparacao}`);
    const descartada = (
      await usar(x, admin, "POST", `/instrucoes/agente/${ids.coordenador}`, { texto: `Em prova ${M}` })
    ).mudanca.id;
    await usar(x, admin, "POST", `/mudancas-em-prova/${descartada}/descartar`, {});
    const publicada = (
      await usar(x, admin, "POST", `/instrucoes/agente/${ids.coordenador}`, { texto: `Publicada ${M}` })
    ).mudanca.id;
    await usar(x, admin, "POST", `/mudancas-em-prova/${publicada}/publicar`, {});
    await usar(x, admin, "GET", `/tarefas/${ids.tarefa}/execucoes`);
    await usar(x, admin, "GET", `/agentes/${ids.coordenador}/execucoes`);

    // As ferramentas dos agentes internos, pelo coordenador e pelo especialista.
    await usarAsFerramentas(x);
    await usar(x, admin, "GET", "/aprovacoes");
    const aprovacao = await dono.query<{ id: string; conferencia: string }>(
      "select id, conferencia from aprovacoes where empresa_id = $1 and situacao = 'pendente' order by id limit 1",
      [x.id],
    );
    ids.aprovacao = aprovacao.rows[0]?.id as string;
    expect(ids.aprovacao, "um pedido de aprovação pendente").toBeTruthy();
    await usar(x, admin, "GET", `/aprovacoes/${ids.aprovacao}`);

    // O agente externo pelo MCP (a tarefa 2 é dele).
    await usar(x, admin, "POST", `/tarefas/${ids.tarefa2}/responsavel`, {
      responsavel: { tipo: "agente", agenteId: ids.robo },
    });
    await usarOMcp(x);

    // A auditoria de tudo isso.
    await usar(x, admin, "GET", "/empresa/auditoria");

    // O que apaga ou encerra (na B, só depois que a A tentou).
    const d = { destrutivo: true };
    await usar(
      x,
      admin,
      "POST",
      `/aprovacoes/${ids.aprovacao}/decidir`,
      {
        decisao: "recusar",
        motivo: `Não ${MARCA[x.sigla]}`,
        conferencia: aprovacao.rows[0]?.conferencia,
      },
      d,
    );
    await usar(x, admin, "DELETE", `/tarefas/${ids.tarefa}/checklist/${ids.item}`, undefined, d);
    await usar(x, admin, "DELETE", `/tarefas/${ids.tarefa}/comentarios/${ids.comentario}`, undefined, d);
    await usar(x, admin, "DELETE", `/tarefas/${ids.tarefa}/anexos/${ids.anexo}`, undefined, d);
    await usar(x, admin, "DELETE", `/visoes/${ids.visao}`, undefined, d);
    await usar(x, admin, "DELETE", `/etiquetas/${ids.etiqueta2}`, undefined, d);
    await usar(x, admin, "DELETE", `/vendas/propostas/${ids.rascunho}`, undefined, d);
    await usar(x, admin, "DELETE", `/layouts/${ids.layout}`, undefined, d);
    await usar(x, admin, "DELETE", `/listas/${ids.lista2}`, undefined, d);
    await usar(x, admin, "DELETE", `/tarefas/${ids.tarefa3}`, undefined, d);
    await usar(x, admin, "DELETE", `/projetos/${ids.projeto2}`, undefined, d);
    await usar(x, admin, "POST", `/agentes/${ids.robo}/chaves/${ids.chave2}/revogar`, undefined, d);
    await usar(x, admin, "DELETE", `/ia/contas/${ids.conta2}`, undefined, d);
    await usar(x, admin, "POST", `/financeiro/pagamentos/${ids.contaDePagamentos}/desligar`, {}, d);
    await usar(x, admin, "DELETE", `/conversas/${ids.conversa}`, undefined, d);
    await usar(x, admin, "POST", `/agenda/eventos/${ids.evento}/cancelar`, {}, d);
    await usar(x, admin, "DELETE", `/rotinas/${ids.rotina}`, undefined, d);
    await usar(x, admin, "DELETE", `/contatos-visoes/${ids.visaoDeContatos}`, undefined, d);
    await usar(x, admin, "DELETE", `/conversas-visoes/${ids.visaoDeConversas}`, undefined, d);
    await usar(x, admin, "DELETE", `/respostas-prontas/${ids.respostaPronta}`, undefined, d);
    await usar(x, admin, "DELETE", `/contatos/${ids.contato2}`, undefined, d);
    await usar(x, admin, "POST", `/empresa/chaves-de-api/${ids.chaveDeApi2}/revogar`, {}, d);
    await usar(x, admin, "POST", `/empresa/chaves-de-api/${ids.chaveDeApi2}/remover`, {}, d);
    await usar(x, admin, "DELETE", `/empresa/webhooks/${ids.webhook}`, undefined, d);
    await usar(x, admin, "DELETE", `/agentes/${ids.robo}/aviso`, undefined, d);
    await usar(x, admin, "POST", `/empresa/convites/${ids.convite}/cancelar`, undefined, d);
    await usar(x, admin, "POST", `/empresa/pessoas/${x.extra.vinculoId}/desligar`, undefined, d);
    await usar(x, func, "DELETE", "/conta/telegram", undefined, d);
    await usar(x, func, "DELETE", "/conta/whatsapp", undefined, d);
    await usar(x, func, "DELETE", "/notificacoes/push", undefined, d);
    await usar(x, admin, "POST", `/agentes/${ids.robo}/desligar`, {}, d);
  }

  /** Cada ferramenta dos agentes internos, com os ids da própria empresa. */
  async function usarAsFerramentas(x: Empresa) {
    const M = MARCA[x.sigla];
    const ids = x.ids;
    const arquivo = await dono.query<{ id: string }>(
      "select id from arquivos_recebidos where empresa_id = $1 order by id limit 1",
      [x.id],
    );
    ids.arquivo = arquivo.rows[0]?.id as string;
    // Caixa única (M10-09): um recibo anexado no chat do app (M10-11), guardado no depósito, vira comprovante.
    roteiro.push(() => ({ chamadas: [{ id: "r", nome: "responder", entrada: { texto: `Recebi ${M}` } }] }));
    await usar(x, x.admin, "POST", "/conversas/mensagens", {
      texto: `Recibo do app ${M}`,
      arquivo: {
        nome: `recibo-${M}.pdf`,
        tipo: "application/pdf",
        base64: Buffer.from(`%PDF-1.4\n% ${M}\n%%EOF`).toString("base64"),
      },
    });
    await rodarAgentes();
    roteiro.length = 0;
    const recibo = await dono.query<{ id: string }>(
      "select id from arquivos_recebidos where empresa_id = $1 and canal = 'app' and nome = $2",
      [x.id, `recibo-${M}.pdf`],
    );
    ids.recibo = recibo.rows[0]?.id as string;
    expect(ids.recibo, `${x.sigla}: o recibo anexado no chat`).toBeTruthy();
    const usos: [string, Record<string, unknown>][] = [
      ["ver_tarefa", { tarefaId: ids.tarefa }],
      ["comentar", { tarefaId: ids.tarefa, texto: `Comentário do agente ${M}` }],
      ["procurar_pessoa", { nome: `Admin ${M}` }],
      ["mudar_prazo", { tarefaId: ids.tarefa2, prazo: { dia: "2031-03-01" } }],
      ["mudar_projeto", { tarefaId: ids.tarefa2, projetoId: ids.projeto }],
      ["acrescentar_checklist", { tarefaId: ids.tarefa, itens: [`Passo ${M}`] }],
      ["minhas_prioridades", {}],
      ["buscar", { texto: M }],
      ["listar_tarefas", { projetoId: ids.projeto, texto: M }],
      ["procurar_projeto", { nome: `Projeto ${M}` }],
      ["arquivos_recebidos", {}],
      ["anexar_arquivo", { arquivoId: ids.arquivo, tarefaId: ids.tarefa, descricao: `Do Telegram ${M}` }],
      [
        "pedir_reembolso",
        {
          descricao: `Recibo do app ${M}`,
          valorCentavos: 1200,
          gastoEm: "2020-01-02",
          arquivoId: ids.recibo,
        },
      ],
      ["pegar_skill", { skillId: ids.skill }],
      ["ver_custos", {}],
      ["listar_rotinas", {}],
      ["ver_rotina", { rotinaId: ids.rotina }],
      ["ver_agenda", { de: "2030-01-01", ate: "2030-01-31", pessoas: [x.admin.id, x.func.id] }],
      [
        "criar_evento",
        {
          titulo: `Evento do agente ${M}`,
          inicio: { dia: "2030-01-12", hora: "10:00" },
          fim: { dia: "2030-01-12", hora: "11:00" },
          participantes: [x.func.id],
          tarefaId: ids.tarefa,
          projetoId: ids.projeto,
        },
      ],
      [
        "criar_rotina",
        {
          nome: `Rotina do agente ${M}`,
          gatilho: { tipo: "evento", evento: "tarefa_criada", filtros: { projetoId: ids.projeto } },
          acao: {
            tipo: "pedir_ao_agente",
            agenteId: ids.especialista,
            pedido: `Olhe ${M}`,
            resultado: "mensagem",
          },
        },
      ],
      ["listar_etiquetas", {}],
      ["listar_categorias_financeiras", { texto: M }],
      ["listar_contas_financeiras", {}],
      ["ver_fluxo_de_caixa", { agrupar: "mes" }],
      ["listar_lancamentos", { texto: M, situacoes: ["atrasado", "pago", "cancelado"] }],
      ["ver_lancamento", { id: ids.lancamento }],
      [
        "lancar_despesa",
        { descricao: `Despesa do agente ${M}`, valorCentavos: 1500, vencimento: "2099-01-10" },
      ],
      [
        "lancar_receita",
        { descricao: `Receita do agente ${M}`, valorCentavos: 2500, vencimento: "2099-01-10" },
      ],
      ["listar_chamados", { texto: M }],
      ["ver_chamado", { chamadoId: ids.chamado }],
      ["abrir_chamado", { titulo: `Chamado do agente ${M}`, contatoId: ids.contato }],
      ["escrever_nota_no_chamado", { chamadoId: ids.chamado, texto: `Nota do agente ${M}` }],
      ["responder_chamado", { chamadoId: ids.chamado, texto: `Resposta do agente ${M}`, canal: "portal" }],
      ["mudar_situacao_do_chamado", { chamadoId: ids.chamado, situacao: "esperando_cliente" }],
      ["ver_filas_do_atendimento", {}],
      ["procurar_na_central", { pergunta: `trocar senha ${M}` }],
      [
        "sugerir_artigo",
        { chamadoId: ids.chamadoResolvido, titulo: `Sugestão do agente ${M}`, texto: `Passo a passo ${M}` },
      ],
      ["listar_contatos", { texto: M, organizacaoId: ids.organizacao }],
      ["ver_contato", { contatoId: ids.organizacao }],
      ["ver_historico_do_contato", { contatoId: ids.organizacao }],
      [
        "criar_contato",
        {
          tipo: "pessoa",
          nome: `Contato do agente ${M}`,
          organizacoes: [{ organizacaoId: ids.organizacao }],
        },
      ],
      ["atualizar_contato", { contatoId: ids.contato, mudancas: { etiquetas: [ids.etiqueta] } }],
      ["ligar_contato", { tarefaId: ids.tarefa, contatos: [ids.contato] }],
      ["listar_conversas", { canalId: ids.canal, contatoId: ids.contato }],
      ["ver_conversa", { conversaId: ids.conversaComContato }],
      ["escrever_nota_na_conversa", { conversaId: ids.conversaComContato, texto: `Nota do agente ${M}` }],
      ["mandar_mensagem_ao_contato", { conversaId: ids.conversaComContato, texto: `Do agente ${M}` }],
      ["atribuir_conversa", { conversaId: ids.conversaComContato, pessoaId: x.admin.id }],
      ["ligar_rotina", { rotinaId: ids.rotina }],
      ["parar_rotina", { rotinaId: ids.rotinaEvento }],
      ["criar_tarefa", { titulo: `Tarefa do agente ${M}`, projetoId: ids.projeto }],
      ["perguntar", { pergunta: `Pergunta ${M}?` }],
    ];
    for (const [nome, entrada] of usos) await coordenadorUsa(x, nome, entrada);
    // Delegar ao especialista, que planeja e atribui.
    if (x.sigla === "B") {
      ferramentasDaB.push(
        {
          nome: "delegar",
          entrada: { tarefaId: ids.tarefa, agenteId: ids.especialista, instrucoes: `Planeje ${M}` },
          papel: "coordenador",
        },
        {
          nome: "planejar",
          entrada: { tarefaId: ids.tarefa, subtarefas: [{ titulo: `Sub ${M}` }], checklist: [`Check ${M}`] },
          papel: "especialista",
        },
        {
          nome: "atribuir",
          entrada: { tarefaId: ids.tarefa, responsavel: { tipo: "pessoa", pessoaId: x.func.id } },
          papel: "especialista",
        },
      );
    }
    roteiro.push(
      () => ({
        chamadas: [
          {
            id: "d",
            nome: "delegar",
            entrada: { tarefaId: ids.tarefa, agenteId: ids.especialista, instrucoes: `Planeje ${M}` },
          },
        ],
      }),
      () => ({ chamadas: [{ id: "r", nome: "responder", entrada: { texto: "Passei ao especialista." } }] }),
      () => ({
        chamadas: [
          {
            id: "p",
            nome: "planejar",
            entrada: {
              tarefaId: ids.tarefa,
              subtarefas: [{ titulo: `Sub ${M}` }],
              checklist: [`Check ${M}`],
            },
          },
          {
            id: "a",
            nome: "atribuir",
            entrada: { tarefaId: ids.tarefa, responsavel: { tipo: "pessoa", pessoaId: x.func.id } },
          },
        ],
      }),
      () => ({ chamadas: [{ id: "r2", nome: "responder", entrada: { texto: "Planejado." } }] }),
    );
    const r = await injetar("POST", "/conversas/mensagens", x.admin, { texto: `Delegue ${M}` });
    expect(r.statusCode, r.body).toBeLessThan(300);
    await rodarAgentes();
    roteiro.length = 0;
  }

  /** Cada ferramenta do MCP, pela chave do agente externo, com os ids da própria empresa. */
  async function usarOMcp(x: Empresa) {
    const M = MARCA[x.sigla];
    const ids = x.ids;
    const chave = { chave: x.chaveDoAgente };
    await usar(x, chave, "POST", "/agente/estou-vivo");
    const chamar = (nome: string, args: Record<string, unknown>) =>
      usar(x, chave, "POST", "/mcp", {
        jsonrpc: "2.0",
        id: nome,
        method: "tools/call",
        params: { name: nome, arguments: args },
      });
    const item = await dono.query<{ id: string }>(
      "select id from itens_de_checklist where empresa_id = $1 and tarefa_id = $2 limit 1",
      [x.id, ids.tarefa2],
    );
    await chamar("minhas_tarefas", {});
    await chamar("listar_categorias_financeiras", { texto: M });
    await chamar("listar_contas_financeiras", {});
    await chamar("ver_fluxo_de_caixa", { agrupar: "mes" });
    await chamar("listar_lancamentos", { texto: M, situacoes: ["atrasado", "pago", "cancelado"] });
    await chamar("ver_lancamento", { id: ids.lancamento });
    await chamar("listar_chamados", { texto: M });
    await chamar("ver_filas_do_atendimento", {});
    await chamar("ver_chamado", { chamadoId: ids.chamado });
    await chamar("abrir_chamado", { titulo: `Chamado pelo MCP ${M}`, contatoId: ids.contato });
    await chamar("escrever_nota_no_chamado", { chamadoId: ids.chamado, texto: `Nota pelo MCP ${M}` });
    await chamar("mudar_situacao_do_chamado", { chamadoId: ids.chamado, situacao: "aberto" });
    await chamar("procurar_na_central", { pergunta: `trocar senha ${M}` });
    await chamar("sugerir_artigo", {
      chamadoId: ids.chamadoResolvido,
      titulo: `Sugestão pelo MCP ${M}`,
      texto: `Passo a passo pelo MCP ${M}`,
    });
    await chamar("lancar_despesa", {
      descricao: `Despesa pelo MCP ${M}`,
      valorCentavos: 1500,
      vencimento: "2099-01-10",
    });
    await chamar("lancar_receita", {
      descricao: `Receita pelo MCP ${M}`,
      valorCentavos: 2500,
      vencimento: "2099-01-10",
    });
    await chamar("ver_tarefa", { tarefaId: ids.tarefa2 });
    await chamar("pegar_tarefa", { tarefaId: ids.tarefa2 });
    await chamar("comentar", { tarefaId: ids.tarefa2, texto: `Comentário pelo MCP ${M}` });
    await chamar("mudar_status", { tarefaId: ids.tarefa2, status: "em_andamento" });
    await chamar("criar_subtarefa", { tarefaId: ids.tarefa2, titulo: `Subtarefa pelo MCP ${M}` });
    if (item.rows[0])
      await chamar("marcar_checklist", { tarefaId: ids.tarefa2, itemId: item.rows[0].id, marcado: true });
    await chamar("baixar_anexo", { tarefaId: ids.tarefa, anexoId: ids.anexo });
    await chamar("estou_vivo", {});
    await chamar("pegar_instrucoes", { tarefaId: ids.tarefa2 });
    await chamar("listar_skills", {});
    await chamar("pegar_skill", { skillId: ids.skill });
    await chamar("entregar_resultado", { tarefaId: ids.tarefa2, resultado: `Resultado ${M}` });
    await chamar("listar_contatos", { texto: M, organizacaoId: ids.organizacao });
    await chamar("ver_contato", { contatoId: ids.organizacao });
    await chamar("ver_historico_do_contato", { contatoId: ids.organizacao });
    await chamar("criar_contato", {
      tipo: "pessoa",
      nome: `Contato pelo MCP ${M}`,
      organizacoes: [{ organizacaoId: ids.organizacao }],
    });
    await chamar("atualizar_contato", { contatoId: ids.contato, mudancas: { etiquetas: [ids.etiqueta] } });
    await chamar("ligar_contato", { tarefaId: ids.tarefa2, contatos: [ids.contato] });
    await chamar("listar_conversas", { canalId: ids.canal, contatoId: ids.contato });
    await chamar("ver_conversa", { conversaId: ids.conversaComContato });
    await chamar("guardar_sessao", { conversaId: ids.conversaComContato, sessao: `conversa-${M}` });
    await chamar("escrever_nota_na_conversa", {
      conversaId: ids.conversaComContato,
      texto: `Nota pelo MCP ${M}`,
    });
    await chamar("mandar_mensagem_ao_contato", {
      conversaId: ids.conversaComContato,
      texto: `Pelo MCP ${M}`,
    });
    await chamar("atribuir_conversa", { conversaId: ids.conversaComContato, pessoaId: x.admin.id });
    await chamar("informar_custo", {
      tarefaId: ids.tarefa2,
      modelo: `modelo-${M}`,
      tokens: { entrada: 100, saida: 50 },
      valorEmDolares: 0.25,
    });
    await chamar("guardar_sessao", { tarefaId: ids.tarefa2, sessao: `tarefa-${M}` });
    await chamar("soltar_tarefa", { tarefaId: ids.tarefa2, motivo: `Soltei ${M}` });
  }

  // ---------------------------------------------------------------------------------------------- preparação

  beforeAll(async () => {
    banco = await criarBancoTemporario();
    dono = new pg.Client({ connectionString: banco.urlDono });
    await dono.connect();
    api = await montarApiDeTeste(banco, { modelos });
    for (const sigla of ["A", "B"] as const) {
      const M = MARCA[sigla];
      const e = await dono.query<{ id: string }>("insert into empresas (nome) values ($1) returning id", [
        `Empresa ${M}`,
      ]);
      const id = e.rows[0]?.id as string;
      const m = sigla.toLowerCase();
      E[sigla] = {
        sigla,
        id,
        admin: await criarPessoa(id, `Admin ${M}`, `admin.${m}@teste.invalid`, "administrador", null),
        gestor: await criarPessoa(id, `Gestor ${M}`, `gestor.${m}@teste.invalid`, "gestor_area", "comercial"),
        func: await criarPessoa(id, `Func ${M}`, `func.${m}@teste.invalid`, "funcionario", "comercial"),
        extra: await criarPessoa(id, `Extra ${M}`, `extra.${m}@teste.invalid`, "funcionario", "comercial"),
        ids: {},
        chaveDoAgente: "",
      };
    }
    // O tempo real da empresa A fica aberto o roteiro inteiro da B.
    const ws = await api.app.injectWS("/tempo-real", { headers: { cookie: E.A.admin.cookie, origin: SITE } });
    ws.on("message", (dados: Buffer) => avisosDoTempoReal.push(dados.toString()));
    await usarTudo(E.A);
    await usarTudo(E.B);
  }, 300_000);

  afterAll(async () => {
    await api?.fechar();
    await dono?.end();
    await banco?.apagar();
  });

  /** Os ids e a marca da B, para procurar no que a A recebe. */
  async function daB() {
    const donoDoId = await idsDasEmpresas(dono);
    const ids = new Set([...donoDoId].filter(([, empresa]) => empresa === E.B.id).map(([id]) => id));
    return { ids, marca: MARCA.B };
  }

  // ---------------------------------------------------------------------------------------------- os testes

  it("toda rota da API está no roteiro ou na lista FORA, com o motivo", () => {
    const usadas = new Set([...pedidosDaB.map((p) => p.rota)]);
    const todas = api.rotas.map((r) => `${r.metodo} ${r.url}`);
    const semCobertura = todas.filter((r) => !usadas.has(r) && !(r in FORA));
    expect(semCobertura, "rota nova: ponha no roteiro (usarTudo) ou em FORA com o motivo").toEqual([]);
    const foraVelhas = Object.keys(FORA).filter((r) => !todas.includes(r));
    expect(foraVelhas, "rota que não existe mais na lista FORA").toEqual([]);
    const semRota = pedidosDaB.filter((p) => p.rota.endsWith("(sem rota)")).map((p) => p.rota);
    expect(semRota).toEqual([]);
  });

  it("a empresa A repete cada pedido da B (com os ids da B) e não vê nem muda nada dela", async () => {
    const outra = await daB();
    // O teste enxerga a B: a lista de tarefas dela, pedida por ela, tem a marca e os ids dela.
    const daPropriaB = await injetar("GET", "/tarefas", E.B.admin);
    expect(vazamentosNoTexto(daPropriaB.body, outra.ids, outra.marca).length).toBeGreaterThan(1);
    const antes = await retratoDaEmpresa(dono, E.B.id);
    const problemas: string[] = [];
    const semLogin: string[] = [];
    let respondidos = 0;
    for (const p of pedidosDaB) {
      // O texto que a A escreve leva a marca dela: a marca da B na resposta só pode ter vindo da B.
      const corpo =
        p.corpo === undefined ? undefined : JSON.parse(JSON.stringify(p.corpo).replaceAll(MARCA.B, "Xzq7"));
      const quem = p.pelaApi
        ? [{ chave: E.A.chaveDeApi as string }]
        : p.peloAgente
          ? [{ chave: E.A.chaveDoAgente }]
          : p.metodo === "GET"
            ? [E.A.admin, E.A.gestor, E.A.func]
            : [E.A.admin];
      for (const q of quem) {
        const r = await injetar(p.metodo, p.url, q, corpo);
        // A pessoa (ou a chave) da A entrou: a recusa veio da empresa, não da falta de login.
        if (r.statusCode === 401) semLogin.push(`${p.metodo} ${p.url}`);
        if (r.statusCode < 300) respondidos += 1;
        const achados = vazamentosNoTexto(r.body, outra.ids, outra.marca);
        if (achados.length > 0)
          problemas.push(`${p.metodo} ${p.url} (${r.statusCode}) mostrou à A: ${achados.join(", ")}`);
      }
    }
    // Os botões do Telegram da A, com os ids da B (convite, aprovação e troca de empresa).
    for (const dados of [
      `ev:vou:${E.B.ids.evento}`,
      `ev:nao:${E.B.ids.evento}`,
      `ap:a:${E.B.ids.aprovacao}`,
      `ap:r:${E.B.ids.aprovacao}`,
      `em:${E.B.id}`,
    ]) {
      numero += 1;
      await tratarAtualizacao(
        api.interno.bot as NonNullable<typeof api.interno.bot>,
        {
          update_id: numero,
          callback_query: {
            id: `q${numero}`,
            from: { id: TELEGRAM.A, is_bot: false, first_name: "Admin A" },
            message: { message_id: 1, chat: { id: TELEGRAM.A, type: "private" } },
            data: dados,
          },
        } as AtualizacaoDoTelegram,
      );
    }
    expect(semLogin).toEqual([]);
    expect(respondidos, "as listas e as ações sem id da B respondem à A normalmente").toBeGreaterThan(50);
    expect(problemas).toEqual([]);
    expect(await retratoDaEmpresa(dono, E.B.id), "as linhas da B não mudam").toEqual(antes);
  }, 300_000);

  it("as ferramentas dos agentes internos da A não alcançam nada da B", async () => {
    const outra = await daB();
    const antes = await retratoDaEmpresa(dono, E.B.id);
    const problemas: string[] = [];
    const ids = E.A.ids;
    for (const original of ferramentasDaB) {
      // Como nos pedidos: o texto que a A escreve leva a marca dela.
      const f = {
        ...original,
        entrada: JSON.parse(JSON.stringify(original.entrada).replaceAll(MARCA.B, "Xzq7")),
      };
      const antesDosPedidos = modelos.pedidos.length;
      if (f.papel === "coordenador") {
        roteiro.push(
          () => ({ chamadas: [{ id: `x-${f.nome}`, nome: f.nome, entrada: f.entrada }] }),
          () => ({ chamadas: [{ id: "r", nome: "responder", entrada: { texto: "Feito." } }] }),
        );
      } else {
        // A ferramenta do especialista: o coordenador da A delega a tarefa da A ao especialista da A, que tenta
        // com os ids da B.
        roteiro.push(
          () => ({
            chamadas: [
              {
                id: "d",
                nome: "delegar",
                entrada: { tarefaId: ids.tarefa, agenteId: ids.especialista, instrucoes: "x" },
              },
            ],
          }),
          () => ({ chamadas: [{ id: "r", nome: "responder", entrada: { texto: "Passei." } }] }),
          () => ({ chamadas: [{ id: `x-${f.nome}`, nome: f.nome, entrada: f.entrada }] }),
          () => ({ chamadas: [{ id: "r2", nome: "responder", entrada: { texto: "Feito." } }] }),
        );
      }
      const r = await injetar("POST", "/conversas/mensagens", E.A.admin, { texto: `Tente ${f.nome}` });
      expect(r.statusCode, r.body).toBeLessThan(300);
      await rodarAgentes();
      roteiro.length = 0;
      const resultados = resultadosDasFerramentas(antesDosPedidos);
      // "perguntar" encerra a execução: não volta resultado ao modelo.
      if (f.nome !== "perguntar")
        expect(resultados.length, `a ferramenta ${f.nome} rodou na A`).toBeGreaterThan(0);
      for (const conteudo of resultados) {
        const achados = vazamentosNoTexto(conteudo, outra.ids, outra.marca);
        if (achados.length > 0) problemas.push(`${f.nome} mostrou à A: ${achados.join(", ")}`);
      }
    }
    // As que pediram aprovação: o administrador da A aprova, e mesmo assim nada da B muda.
    const pendentes = await dono.query<{ id: string; conferencia: string }>(
      "select id, conferencia from aprovacoes where empresa_id = $1 and situacao = 'pendente'",
      [E.A.id],
    );
    for (const a of pendentes.rows) {
      const r = await injetar("POST", `/aprovacoes/${a.id}/decidir`, E.A.admin, {
        decisao: "aprovar",
        conferencia: a.conferencia,
      });
      const achados = vazamentosNoTexto(r.body, outra.ids, outra.marca);
      if (achados.length > 0) problemas.push(`aprovar ${a.id} mostrou à A: ${achados.join(", ")}`);
    }
    await rodarAgentes();
    expect(problemas).toEqual([]);
    expect(await retratoDaEmpresa(dono, E.B.id), "as linhas da B não mudam").toEqual(antes);
  }, 300_000);

  it("a empresa B faz as ações que apagam ou encerram (o roteiro vale), depois que a A tentou", async () => {
    for (const p of pedidosDaB.filter((x) => x.destrutivo)) {
      const quem =
        p.url === "/conta/telegram" || p.url === "/conta/whatsapp" || p.url === "/notificacoes/push"
          ? E.B.func
          : E.B.admin;
      const r = await injetar(p.metodo, p.url, quem, p.corpo);
      expect(r.statusCode, `${p.metodo} ${p.url}: ${r.body}`).toBeLessThan(300);
    }
  });

  it("os avisos dos webhooks (M7-03) da empresa A nunca levam nada da B", async () => {
    await cuidarDosWebhooks(api.interno.webhooks as NonNullable<typeof api.interno.webhooks>);
    const outra = await daB();
    const daA = api.webhooks.filter((w) => w.url.includes("n8n-a."));
    expect(daA.length).toBeGreaterThan(0);
    for (const w of daA) expect(vazamentosNoTexto(w.corpo, outra.ids, outra.marca)).toEqual([]);
  });

  it("os trabalhos da fila rodam para as duas empresas sem misturar", async () => {
    const bot = api.interno.bot as NonNullable<typeof api.interno.bot>;
    const agora = new Date();
    for (const e of [E.A, E.B]) {
      await avisarNoTelegram(bot, e.id, agora);
      await resumoDoDiaNoTelegram(bot, e.id, new Date("2030-01-07T11:05:00Z"));
      await cuidarDasAprovacoesNoTelegram(bot, e.id);
    }
    await cuidarDasRotinas(api.interno.rotinas, new Date("2030-01-07T11:00:30Z"));
    await cuidarDosAlertasDaAgenda(api.poolApp, SILENCIO, new Date("2030-01-10T17:51:00Z"));
    await verificarPrazos(api.poolApp);
    await verificarAprovacoesVencidas(api.poolApp, SILENCIO);
    await cuidarDosAnexos(
      api.poolApp,
      api.interno.anexos as NonNullable<typeof api.interno.anexos>,
      SILENCIO,
    );
    await enviarPushPendentes(
      api.poolApp,
      async (assinatura, conteudo) => {
        pushes.push({ endpoint: assinatura.endpoint, texto: conteudo });
        return { statusCode: 201 };
      },
      SILENCIO,
    );
    await entregarPendentesNoTelegram(bot);
    await rodarAgentes();
    // Nenhuma linha passou a apontar para a outra empresa.
    expect(await referenciasCruzadas(dono)).toEqual([]);
    // O que a fila e as rotinas escreveram em cada empresa é dela.
    for (const e of [E.A, E.B]) {
      const r = await comEmpresa(
        api.poolApp,
        e.id,
        async (c) =>
          (
            await c.query<{ n: string }>(
              "select count(*)::text as n from avisos where empresa_id <> empresa_ativa()",
            )
          ).rows[0]?.n,
      );
      expect(r).toBe("0");
    }
  }, 120_000);

  it("os canais da A (Telegram, tempo real, push e e-mail) nunca levaram nada da B", async () => {
    const outra = await daB();
    const contasDaA = [TELEGRAM.A, TELEGRAM_DO_FUNCIONARIO.A];
    const doTelegram = [
      ...api.carteiro.enviadas.filter((m) => contasDaA.includes(m.chatId)).map((m) => m.texto),
      ...api.carteiro.editadas.filter((m) => contasDaA.includes(m.chatId)).map((m) => m.texto),
      // Só a A tocou em botões (com os ids da B).
      ...api.carteiro.botoesRespondidos.map((b) => b.texto ?? ""),
    ];
    expect(doTelegram.length, "a A recebeu mensagens no Telegram").toBeGreaterThan(0);
    for (const t of doTelegram) expect(vazamentosNoTexto(t, outra.ids, outra.marca), t).toEqual([]);
    expect(avisosDoTempoReal.length, "a conexão da A recebeu os avisos dela").toBeGreaterThan(0);
    for (const aviso of avisosDoTempoReal)
      expect(vazamentosNoTexto(aviso, outra.ids, outra.marca), aviso).toEqual([]);
    for (const p of pushes.filter((x) => x.endpoint.endsWith("/a")))
      expect(vazamentosNoTexto(p.texto, outra.ids, outra.marca), p.texto).toEqual([]);
    const emailsDaA = api.emails.filter((m) => JSON.stringify(m.argumentos).includes(".a@teste.invalid"));
    for (const m of emailsDaA) {
      const texto = JSON.stringify(m.argumentos);
      expect(vazamentosNoTexto(texto, outra.ids, outra.marca), texto).toEqual([]);
    }
  });

  it("no fim, nenhuma linha de uma empresa aponta para um id da outra", async () => {
    expect(await referenciasCruzadas(dono)).toEqual([]);
  });
});
