-- Up Migration

-- Venda sem humano (M9-11, decisão 0083): a opção por canal, o valor máximo por negócio, as condições que vão em toda
-- proposta do agente e quem recebe o resumo diário; a marca do resumo já mandado (um por canal e dia) e o tipo de aviso.
ALTER TABLE public.canais_de_contato
  ADD COLUMN venda_sem_humano boolean NOT NULL DEFAULT false,
  ADD COLUMN valor_maximo_sem_humano_centavos bigint,
  ADD COLUMN condicoes_sem_humano text NOT NULL DEFAULT '',
  ADD COLUMN resumo_sem_humano_para uuid[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT canais_de_contato_valor_maximo_sem_humano
    CHECK (valor_maximo_sem_humano_centavos BETWEEN 100 AND 100000000000),
  ADD CONSTRAINT canais_de_contato_venda_sem_humano_tem_valor
    CHECK (NOT venda_sem_humano OR valor_maximo_sem_humano_centavos IS NOT NULL),
  ADD CONSTRAINT canais_de_contato_condicoes_sem_humano CHECK (length(condicoes_sem_humano) <= 2000),
  ADD CONSTRAINT canais_de_contato_resumo_sem_humano_para CHECK (cardinality(resumo_sem_humano_para) <= 5);
COMMENT ON COLUMN public.canais_de_contato.venda_sem_humano IS
  '[empresa] Venda sem humano (M9-11): o agente do canal envia a proposta, dá desconto até o limite dele e marca perdido, sem uma pessoa a cada passo.';
COMMENT ON COLUMN public.canais_de_contato.valor_maximo_sem_humano_centavos IS
  '[empresa] Na venda sem humano, o valor máximo por negócio, em centavos (acima dele, a venda volta para uma pessoa).';
COMMENT ON COLUMN public.canais_de_contato.condicoes_sem_humano IS
  '[empresa] Na venda sem humano, as condições que vão em toda proposta do agente (vazio: sem condições).';
COMMENT ON COLUMN public.canais_de_contato.resumo_sem_humano_para IS
  '[empresa] Na venda sem humano, as pessoas que recebem o resumo diário (até 5; sem ninguém ativo, os administradores).';

CREATE TABLE public.resumos_da_venda_sem_humano (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  canal_id uuid NOT NULL,
  dia date NOT NULL,
  mandado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, canal_id, dia),
  CONSTRAINT resumos_da_venda_sem_humano_canal FOREIGN KEY (empresa_id, canal_id)
    REFERENCES public.canais_de_contato (empresa_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE public.resumos_da_venda_sem_humano IS
  'O resumo diário da venda sem humano já mandado (um por canal e dia), para não mandar duas vezes (M9-11).';
COMMENT ON COLUMN public.resumos_da_venda_sem_humano.empresa_id IS '[sistema] A empresa dona do canal.';
COMMENT ON COLUMN public.resumos_da_venda_sem_humano.canal_id IS '[empresa] O canal com a venda sem humano.';
COMMENT ON COLUMN public.resumos_da_venda_sem_humano.dia IS '[empresa] O dia resumido, no fuso da empresa.';
COMMENT ON COLUMN public.resumos_da_venda_sem_humano.mandado_em IS '[sistema] Quando o resumo foi mandado.';
ALTER TABLE public.resumos_da_venda_sem_humano ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resumos_da_venda_sem_humano FORCE ROW LEVEL SECURITY;
CREATE POLICY resumos_da_venda_sem_humano_da_empresa_ativa ON public.resumos_da_venda_sem_humano
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A verificação do resumo diário: as empresas com algum canal com a venda sem humano (só ids).
CREATE FUNCTION public.empresas_com_venda_sem_humano()
  RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$ SELECT DISTINCT c.empresa_id FROM public.canais_de_contato c WHERE c.venda_sem_humano $$;
COMMENT ON FUNCTION public.empresas_com_venda_sem_humano() IS
  'O resumo diário da venda sem humano: as empresas com algum canal com a opção ligada. Só ids.';
REVOKE EXECUTE ON FUNCTION public.empresas_com_venda_sem_humano() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.empresas_com_venda_sem_humano() TO mago_app;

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
  'cadencia_respondida', 'negocio_para_voce', 'resumo_da_venda_sem_humano'));

-- O motivo novo da passagem: o negócio passou do valor máximo da venda sem humano.
ALTER TABLE public.conversas_com_contatos DROP CONSTRAINT conversas_com_contatos_motivo_da_passagem_check,
  ADD CONSTRAINT conversas_com_contatos_motivo_da_passagem_check CHECK (motivo_da_passagem IN (
    'pediu_pessoa', 'irritado', 'repetiu', 'em_circulos', 'nao_soube', 'assunto_do_canal', 'lead_qualificado',
    'acima_do_valor_maximo'));

-- Down Migration

UPDATE public.conversas_com_contatos SET motivo_da_passagem = 'nao_soube' WHERE motivo_da_passagem = 'acima_do_valor_maximo';
ALTER TABLE public.conversas_com_contatos DROP CONSTRAINT conversas_com_contatos_motivo_da_passagem_check,
  ADD CONSTRAINT conversas_com_contatos_motivo_da_passagem_check CHECK (motivo_da_passagem IN (
    'pediu_pessoa', 'irritado', 'repetiu', 'em_circulos', 'nao_soube', 'assunto_do_canal', 'lead_qualificado'));

DELETE FROM public.avisos WHERE tipo = 'resumo_da_venda_sem_humano';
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
  'cadencia_respondida', 'negocio_para_voce'));
DROP FUNCTION public.empresas_com_venda_sem_humano();
DROP TABLE public.resumos_da_venda_sem_humano;
ALTER TABLE public.canais_de_contato
  DROP COLUMN resumo_sem_humano_para,
  DROP COLUMN condicoes_sem_humano,
  DROP COLUMN valor_maximo_sem_humano_centavos,
  DROP COLUMN venda_sem_humano;
