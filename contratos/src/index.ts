/**
 * Contratos do Mago OS.
 *
 * Um módulo só conversa com outro por aqui, nunca importando o código do outro.
 * Cada contrato é um esquema TypeBox (decisão 0008): confere os dados e vira JSON Schema para a API e o MCP.
 */

/** Versão do formato dos contratos. Sobe quando um contrato muda de forma incompatível. */
export const VERSAO_CONTRATOS = 1 as const;

export * from "./agenda/eventos.ts";
export * from "./agenda/expediente.ts";
export * from "./agentes/agente.ts";
export * from "./agentes/avaliacoes.ts";
export * from "./agentes/chave.ts";
export * from "./agentes/conhecimento.ts";
export * from "./agentes/contas-de-ia.ts";
export * from "./agentes/custos.ts";
export * from "./agentes/importacao.ts";
export * from "./agentes/instrucoes.ts";
export * from "./agentes/internos.ts";
export * from "./agentes/limites.ts";
export * from "./agentes/memorias.ts";
export * from "./agentes/parada.ts";
export * from "./agentes/passos.ts";
export * from "./agentes/provas.ts";
export * from "./agentes/regras.ts";
export * from "./agentes/relacionamento.ts";
export * from "./agentes/testes.ts";
export * from "./api/publica.ts";
export * from "./api/webhooks.ts";
export * from "./atendimento/central.ts";
export * from "./atendimento/chamados.ts";
export * from "./atendimento/filas.ts";
export * from "./atendimento/painel.ts";
export * from "./atendimento/respostas-prontas.ts";
export * from "./atendimento/satisfacao.ts";
export * from "./atendimento/suporte.ts";
export * from "./auditoria.ts";
export * from "./avisos/notificacoes.ts";
export * from "./busca/busca.ts";
export * from "./canais/arquivos-recebidos.ts";
export * from "./canais/telegram.ts";
export * from "./canais/whatsapp.ts";
export * from "./catalogo/catalogo.ts";
export * from "./comum.ts";
export * from "./contatos/contatos.ts";
export * from "./contatos/historico.ts";
export * from "./conversas/balao.ts";
export * from "./conversas/conversa-falada.ts";
export * from "./conversas/conversas.ts";
export * from "./conversas/especialistas.ts";
export * from "./conversas/fala.ts";
export * from "./conversas/navegacao.ts";
export * from "./conversas/voz-em-tempo-real.ts";
export * from "./dinheiro-ou-promessa.ts";
export * from "./etiquetas.ts";
export * from "./financeiro/agentes.ts";
export * from "./financeiro/canais.ts";
export * from "./financeiro/cobrancas.ts";
export * from "./financeiro/contratos.ts";
export * from "./financeiro/emails.ts";
export * from "./financeiro/financeiro.ts";
export * from "./financeiro/fluxo.ts";
export * from "./financeiro/lancamentos.ts";
export * from "./financeiro/pagamentos.ts";
export * from "./financeiro/reembolsos.ts";
export * from "./financeiro/regua.ts";
export * from "./identidade/documento.ts";
export * from "./identidade/empresa.ts";
export * from "./identidade/pessoa.ts";
export * from "./identidade/plataforma.ts";
export * from "./identidade/sessao.ts";
export * from "./identidade/vinculo.ts";
export * from "./integracoes/agenda.ts";
export * from "./integracoes.ts";
export * from "./mcp/ferramentas.ts";
export * from "./permissoes.ts";
export * from "./portal/acesso.ts";
export * from "./portal/chamados.ts";
export * from "./portal/financeiro.ts";
export * from "./portal/projetos.ts";
export * from "./projetos/lista.ts";
export * from "./projetos/projeto.ts";
export * from "./rotinas/rotinas.ts";
export * from "./tarefas/anexos.ts";
export * from "./tarefas/checklist.ts";
export * from "./tarefas/prazos.ts";
export * from "./tarefas/prioridades.ts";
export * from "./tarefas/tarefa.ts";
export * from "./tarefas/visoes.ts";
export * from "./telas/layouts.ts";
export * from "./vendas/cadencias.ts";
export * from "./vendas/midias.ts";
export * from "./vendas/negocios.ts";
export * from "./vendas/propostas.ts";
export * from "./vendas/qualificacao.ts";
export * from "./vendas/sdr.ts";
export * from "./vendas/times.ts";
