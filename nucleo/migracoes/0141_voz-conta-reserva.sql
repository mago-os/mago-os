-- Up Migration
-- Uma conta de reserva para cada voz (decisão 0141, item G): além da principal, a empresa escolhe uma reserva para a
-- voz em tempo real e outra para a voz das respostas em áudio. A reserva só entra quando a principal falha ao abrir.
ALTER TABLE public.contas_de_ia
  ADD COLUMN voz_reserva boolean NOT NULL DEFAULT false,
  ADD COLUMN tempo_real_reserva boolean NOT NULL DEFAULT false,
  ADD COLUMN falha_avisada_em timestamptz;
COMMENT ON COLUMN public.contas_de_ia.voz_reserva IS
  '[empresa] Com modelo_de_voz: esta conta é a reserva da voz das respostas (fala só quando a principal falha).';
COMMENT ON COLUMN public.contas_de_ia.tempo_real_reserva IS
  '[empresa] Com modelo_de_tempo_real: esta conta é a reserva da voz em tempo real (abre só quando a principal falha).';
COMMENT ON COLUMN public.contas_de_ia.falha_avisada_em IS
  '[sistema] Quando os administradores foram avisados da última falha desta conta como principal de uma voz (no máximo um aviso por dia).';
DROP INDEX public.contas_de_ia_uma_fala;
CREATE UNIQUE INDEX contas_de_ia_uma_fala ON public.contas_de_ia (empresa_id, voz_reserva) WHERE modelo_de_voz IS NOT NULL;
DROP INDEX public.contas_de_ia_um_tempo_real;
CREATE UNIQUE INDEX contas_de_ia_um_tempo_real ON public.contas_de_ia (empresa_id, tempo_real_reserva)
  WHERE modelo_de_tempo_real IS NOT NULL;

ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa',
  'mencao_em_conversa', 'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo',
  'whatsapp_desvinculado', 'midia_vencendo', 'lead_quente', 'proposta_aceita', 'proposta_recusada',
  'cadencia_respondida', 'negocio_para_voce', 'resumo_da_venda_sem_humano', 'lancamento_vencendo',
  'lancamento_vencido', 'reembolso_pedido', 'reembolso_decidido', 'reembolso_pago',
  'pagamento_recebido', 'pagamento_estornado', 'pagamentos_com_falha',
  'contrato_reajuste', 'contrato_terminando', 'contrato_renovado', 'contrato_sem_cobranca', 'regua_parada',
  'email_ao_cliente_falhou', 'chamado_para_voce',
  'chamado_na_fila', 'prazo_do_chamado_perto', 'prazo_do_chamado_estourado',
  'mensagem_no_chamado', 'sugestao_no_chamado', 'artigo_sugerido',
  'entrega_aprovada', 'ajuste_pedido', 'entrega_sem_resposta', 'comentario_do_cliente', 'nota_baixa',
  'triagem_falhou',
  'memoria_para_aprovar', 'resumo_da_memoria', 'achados_da_memoria',
  'agente_prova_passou', 'agente_prova_barrou', 'agente_prova_caiu', 'agente_prova_sem_rodar',
  'voz_em_tempo_real_perto_do_limite',
  'rotina_sem_etiqueta', 'voz_reserva_entrou'));

-- Down Migration
DELETE FROM public.avisos WHERE tipo = 'voz_reserva_entrou';
ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa',
  'mencao_em_conversa', 'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo',
  'whatsapp_desvinculado', 'midia_vencendo', 'lead_quente', 'proposta_aceita', 'proposta_recusada',
  'cadencia_respondida', 'negocio_para_voce', 'resumo_da_venda_sem_humano', 'lancamento_vencendo',
  'lancamento_vencido', 'reembolso_pedido', 'reembolso_decidido', 'reembolso_pago',
  'pagamento_recebido', 'pagamento_estornado', 'pagamentos_com_falha',
  'contrato_reajuste', 'contrato_terminando', 'contrato_renovado', 'contrato_sem_cobranca', 'regua_parada',
  'email_ao_cliente_falhou', 'chamado_para_voce',
  'chamado_na_fila', 'prazo_do_chamado_perto', 'prazo_do_chamado_estourado',
  'mensagem_no_chamado', 'sugestao_no_chamado', 'artigo_sugerido',
  'entrega_aprovada', 'ajuste_pedido', 'entrega_sem_resposta', 'comentario_do_cliente', 'nota_baixa',
  'triagem_falhou',
  'memoria_para_aprovar', 'resumo_da_memoria', 'achados_da_memoria',
  'agente_prova_passou', 'agente_prova_barrou', 'agente_prova_caiu', 'agente_prova_sem_rodar',
  'voz_em_tempo_real_perto_do_limite',
  'rotina_sem_etiqueta'));
UPDATE public.contas_de_ia SET modelo_de_voz = NULL, preco_da_voz = NULL WHERE voz_reserva;
UPDATE public.contas_de_ia SET modelo_de_tempo_real = NULL, preco_do_tempo_real = NULL WHERE tempo_real_reserva;
DROP INDEX public.contas_de_ia_uma_fala;
CREATE UNIQUE INDEX contas_de_ia_uma_fala ON public.contas_de_ia (empresa_id) WHERE modelo_de_voz IS NOT NULL;
DROP INDEX public.contas_de_ia_um_tempo_real;
CREATE UNIQUE INDEX contas_de_ia_um_tempo_real ON public.contas_de_ia (empresa_id) WHERE modelo_de_tempo_real IS NOT NULL;
ALTER TABLE public.contas_de_ia DROP COLUMN falha_avisada_em, DROP COLUMN tempo_real_reserva, DROP COLUMN voz_reserva;
