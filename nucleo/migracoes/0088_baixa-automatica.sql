-- M10-04 (parte 2): baixa automática pelos avisos do gateway (decisão 0087, respostas A e B do Sandro em 11/12/2026).
-- 1. A baixa e o lançamento podem vir de um aviso do gateway, sem pessoa: baixas_financeiras.aviso_de_pagamento_id
--    (feita_por fica vazia nesse caso) e lancamentos_financeiros.aviso_de_pagamento_id (a tarifa do gateway, lançada
--    sozinha). Um aviso dá no máximo uma baixa por lançamento.
-- 2. A conta de pagamentos guarda quando foi conferida (a chave e o endereço dos avisos, de 6 em 6 horas).
-- 3. avisos_de_pagamento ganha o lançamento que pagou.
-- 4. contas_de_pagamentos_para_conferir(agora): as contas ligadas a conferir (só ids), marcando a hora.
-- 5. Avisos novos: pagamento_recebido, pagamento_estornado e pagamentos_com_falha.
-- Explicado em docs/banco/decisoes.md, seção 91.

-- Up Migration

ALTER TABLE public.avisos_de_pagamento
  ADD CONSTRAINT avisos_de_pagamento_id_da_empresa UNIQUE (empresa_id, id),
  ADD COLUMN lancamento_id uuid,
  ADD CONSTRAINT avisos_de_pagamento_lancamento FOREIGN KEY (empresa_id, lancamento_id)
    REFERENCES public.lancamentos_financeiros (empresa_id, id);
COMMENT ON COLUMN public.avisos_de_pagamento.lancamento_id IS '[sistema] O lançamento da cobrança (pela referência que vai ao gateway).';

ALTER TABLE public.baixas_financeiras
  ALTER COLUMN feita_por DROP NOT NULL,
  ADD COLUMN aviso_de_pagamento_id uuid,
  ADD CONSTRAINT baixas_financeiras_aviso FOREIGN KEY (empresa_id, aviso_de_pagamento_id)
    REFERENCES public.avisos_de_pagamento (empresa_id, id),
  ADD CONSTRAINT baixas_financeiras_quem_fez CHECK (num_nonnulls(feita_por, aviso_de_pagamento_id) = 1);
CREATE UNIQUE INDEX baixas_financeiras_uma_por_aviso
  ON public.baixas_financeiras (aviso_de_pagamento_id, lancamento_id) WHERE aviso_de_pagamento_id IS NOT NULL;
COMMENT ON COLUMN public.baixas_financeiras.feita_por IS '[sistema] Pessoa que deu a baixa (vazia na baixa automática).';
COMMENT ON COLUMN public.baixas_financeiras.aviso_de_pagamento_id IS '[sistema] O aviso do gateway que deu a baixa automática.';

ALTER TABLE public.lancamentos_financeiros
  ADD COLUMN aviso_de_pagamento_id uuid,
  ADD CONSTRAINT lancamentos_financeiros_aviso FOREIGN KEY (empresa_id, aviso_de_pagamento_id)
    REFERENCES public.avisos_de_pagamento (empresa_id, id);
CREATE UNIQUE INDEX lancamentos_financeiros_um_por_aviso
  ON public.lancamentos_financeiros (aviso_de_pagamento_id) WHERE aviso_de_pagamento_id IS NOT NULL;
COMMENT ON COLUMN public.lancamentos_financeiros.aviso_de_pagamento_id IS
  '[sistema] O aviso do gateway que lançou sozinho (a tarifa da cobrança paga).';

ALTER TABLE public.contas_de_pagamentos ADD COLUMN conferida_em timestamptz;
COMMENT ON COLUMN public.contas_de_pagamentos.conferida_em IS '[sistema] A última conferência da chave e dos avisos.';

CREATE FUNCTION public.contas_de_pagamentos_para_conferir(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, conta_id uuid)
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    UPDATE public.contas_de_pagamentos c SET conferida_em = agora
     WHERE c.situacao <> 'desligada' AND (c.conferida_em IS NULL OR c.conferida_em < agora - interval '6 hours')
       AND c.ligada_em < agora - interval '10 minutes'
    RETURNING c.empresa_id, c.id
  $$;
COMMENT ON FUNCTION public.contas_de_pagamentos_para_conferir(timestamptz) IS
  'Para a rotina: as contas de pagamentos a conferir de 6 em 6 horas, marcando a hora (M10-04, só ids).';
REVOKE EXECUTE ON FUNCTION public.contas_de_pagamentos_para_conferir(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.contas_de_pagamentos_para_conferir(timestamptz) TO mago_app;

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
  'pagamento_recebido', 'pagamento_estornado', 'pagamentos_com_falha'));

-- Down Migration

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
  'lancamento_vencido', 'reembolso_pedido', 'reembolso_decidido', 'reembolso_pago'));
DROP FUNCTION public.contas_de_pagamentos_para_conferir(timestamptz);
ALTER TABLE public.contas_de_pagamentos DROP COLUMN conferida_em;
DROP INDEX public.lancamentos_financeiros_um_por_aviso;
ALTER TABLE public.lancamentos_financeiros DROP COLUMN aviso_de_pagamento_id;
DROP INDEX public.baixas_financeiras_uma_por_aviso;
ALTER TABLE public.baixas_financeiras DROP CONSTRAINT baixas_financeiras_quem_fez;
ALTER TABLE public.baixas_financeiras DROP COLUMN aviso_de_pagamento_id;
ALTER TABLE public.baixas_financeiras ALTER COLUMN feita_por SET NOT NULL;
COMMENT ON COLUMN public.baixas_financeiras.feita_por IS '[sistema] Pessoa que deu a baixa.';
ALTER TABLE public.avisos_de_pagamento DROP COLUMN lancamento_id;
ALTER TABLE public.avisos_de_pagamento DROP CONSTRAINT avisos_de_pagamento_id_da_empresa;
