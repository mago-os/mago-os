-- M10-07, segunda parte: contratos recorrentes com cobrança, reajuste e avisos (decisão 0090).
-- 1. contratos_financeiros.forma_de_pagamento: a forma da cobrança de cada período no Asaas.
-- 2. O reajuste anual: reajuste_pendente (o aviso foi ao responsável e espera a confirmação, até o período do mês do
--    reajuste ser lançado), reajuste_pendente_percentual (o percentual proposto; no índice, quem confirma informa),
--    reajuste_conferido_em (o mês do reajuste já conferido, para não avisar duas vezes) e ultimo_reajuste_em.
-- 3. avisou_fim_em: o fim da vigência que já teve o aviso de 30 dias antes (renova ou termina).
-- 4. contratos_para_gerar passa a trazer também o contrato com o reajuste a conferir (uma semana antes de lançar o
--    período do mês do reajuste); contratos_para_avisar traz o fim da vigência a 30 dias. Só ids.
-- 5. Os avisos novos: reajuste para confirmar, contrato terminando, renovado e cobrança que não saiu.
-- Explicado em docs/banco/decisoes.md, seção 96.

-- Up Migration

ALTER TABLE public.contratos_financeiros
  ADD COLUMN forma_de_pagamento text NOT NULL DEFAULT 'o_cliente_escolhe'
    CHECK (forma_de_pagamento IN ('boleto', 'pix', 'cartao', 'o_cliente_escolhe')),
  ADD COLUMN reajuste_pendente boolean NOT NULL DEFAULT false,
  ADD COLUMN reajuste_pendente_percentual numeric(5, 2) CHECK (reajuste_pendente_percentual BETWEEN 0.01 AND 100),
  ADD COLUMN reajuste_conferido_em date,
  ADD COLUMN ultimo_reajuste_em date,
  ADD COLUMN avisou_fim_em date,
  ADD CONSTRAINT contratos_financeiros_pendente_com_reajuste CHECK (NOT reajuste_pendente OR reajuste <> 'nenhum');
COMMENT ON COLUMN public.contratos_financeiros.forma_de_pagamento IS '[empresa] Forma da cobrança de cada período no Asaas: boleto, pix, cartao ou o_cliente_escolhe.';
COMMENT ON COLUMN public.contratos_financeiros.reajuste_pendente IS '[sistema] O aviso do reajuste foi ao responsável e espera a confirmação (vale até o período do mês do reajuste ser lançado).';
COMMENT ON COLUMN public.contratos_financeiros.reajuste_pendente_percentual IS '[empresa] Percentual proposto no aviso (no índice, nulo até quem confirma informar).';
COMMENT ON COLUMN public.contratos_financeiros.reajuste_conferido_em IS '[sistema] Primeiro dia do mês do reajuste já conferido (não avisa duas vezes no mesmo ano).';
COMMENT ON COLUMN public.contratos_financeiros.ultimo_reajuste_em IS '[sistema] Dia em que o último reajuste foi confirmado.';
COMMENT ON COLUMN public.contratos_financeiros.avisou_fim_em IS '[sistema] Fim da vigência que já teve o aviso de 30 dias antes.';

CREATE OR REPLACE FUNCTION public.contratos_para_gerar(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, contrato_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT k.empresa_id, k.id
      FROM public.contratos_financeiros k
      JOIN public.empresas e ON e.id = k.empresa_id
     WHERE k.situacao = 'ativo'
       AND (k.proximo_vencimento - k.dias_de_antecedencia
              <= (agora AT TIME ZONE coalesce(e.fuso_horario, 'UTC'))::date
            OR (k.reajuste <> 'nenhum'
                AND extract(month FROM k.proximo_vencimento) = k.mes_do_reajuste
                AND (k.reajuste_conferido_em IS NULL
                     OR k.reajuste_conferido_em < date_trunc('month', k.proximo_vencimento)::date)
                AND k.proximo_vencimento - k.dias_de_antecedencia - 7
                      <= (agora AT TIME ZONE coalesce(e.fuso_horario, 'UTC'))::date))
     LIMIT 500
  $$;

-- Os contratos ativos a 30 dias do fim da vigência, ainda sem o aviso desse fim.
CREATE FUNCTION public.contratos_para_avisar(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, contrato_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT k.empresa_id, k.id
      FROM public.contratos_financeiros k
      JOIN public.empresas e ON e.id = k.empresa_id
     WHERE k.situacao = 'ativo'
       AND k.fim_da_vigencia IS NOT NULL
       AND k.avisou_fim_em IS DISTINCT FROM k.fim_da_vigencia
       AND k.fim_da_vigencia - 30 <= (agora AT TIME ZONE coalesce(e.fuso_horario, 'UTC'))::date
     LIMIT 500
  $$;
REVOKE EXECUTE ON FUNCTION public.contratos_para_avisar(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.contratos_para_avisar(timestamptz) TO mago_app;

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
  'contrato_reajuste', 'contrato_terminando', 'contrato_renovado', 'contrato_sem_cobranca'));

-- Down Migration

DELETE FROM public.avisos
 WHERE tipo IN ('contrato_reajuste', 'contrato_terminando', 'contrato_renovado', 'contrato_sem_cobranca');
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
DROP FUNCTION public.contratos_para_avisar(timestamptz);
CREATE OR REPLACE FUNCTION public.contratos_para_gerar(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, contrato_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT k.empresa_id, k.id
      FROM public.contratos_financeiros k
      JOIN public.empresas e ON e.id = k.empresa_id
     WHERE k.situacao = 'ativo'
       AND k.proximo_vencimento - k.dias_de_antecedencia <= (agora AT TIME ZONE coalesce(e.fuso_horario, 'UTC'))::date
     LIMIT 500
  $$;
ALTER TABLE public.contratos_financeiros
  DROP CONSTRAINT contratos_financeiros_pendente_com_reajuste,
  DROP COLUMN avisou_fim_em,
  DROP COLUMN ultimo_reajuste_em,
  DROP COLUMN reajuste_conferido_em,
  DROP COLUMN reajuste_pendente_percentual,
  DROP COLUMN reajuste_pendente,
  DROP COLUMN forma_de_pagamento;
