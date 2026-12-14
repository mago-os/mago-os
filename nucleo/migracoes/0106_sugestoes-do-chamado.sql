-- M11-05: a resposta do agente que espera uma pessoa (contrato em contratos/src/atendimento/chamados.ts, decisão 0106).
-- 1. sugestoes_do_chamado: o que o agente sugere responder ao cliente (canal em "sugere", e-mail e portal), até uma
--    pessoa enviar (com ou sem mudança) ou descartar.
-- 2. Aviso novo sugestao_no_chamado: o responsável pelo chamado tem uma resposta do agente para conferir.
-- Explicado em docs/banco/decisoes.md, seção 109.

-- Up Migration

CREATE TABLE public.sugestoes_do_chamado (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  chamado_id uuid NOT NULL,
  agente_id uuid,
  canal text NOT NULL CHECK (canal IN ('conversa', 'email', 'portal')),
  conversa_id uuid,
  texto text NOT NULL CHECK (length(trim(texto)) BETWEEN 1 AND 4096),
  situacao text NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'enviada', 'editada', 'descartada')),
  criada_em timestamptz NOT NULL DEFAULT now(),
  decidida_por uuid,
  decidida_em timestamptz,
  CONSTRAINT sugestoes_do_chamado_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT sugestoes_do_chamado_chamado FOREIGN KEY (empresa_id, chamado_id)
    REFERENCES public.chamados (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT sugestoes_do_chamado_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (agente_id),
  CONSTRAINT sugestoes_do_chamado_conversa FOREIGN KEY (empresa_id, conversa_id)
    REFERENCES public.conversas_com_contatos (empresa_id, id) ON DELETE SET NULL (conversa_id),
  CONSTRAINT sugestoes_do_chamado_quem_decidiu FOREIGN KEY (empresa_id, decidida_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (decidida_por),
  CONSTRAINT sugestoes_do_chamado_decididas CHECK ((situacao = 'pendente') = (decidida_em IS NULL))
);
-- Uma sugestão pendente por chamado: a nova substitui a anterior.
CREATE UNIQUE INDEX sugestoes_do_chamado_uma_pendente ON public.sugestoes_do_chamado (empresa_id, chamado_id)
  WHERE situacao = 'pendente';
COMMENT ON TABLE public.sugestoes_do_chamado IS
  'Respostas do agente ao cliente que esperam uma pessoa (M11-05): o canal em "sugere", o e-mail e o portal.';
COMMENT ON COLUMN public.sugestoes_do_chamado.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.sugestoes_do_chamado.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.sugestoes_do_chamado.chamado_id IS '[sistema] Chamado.';
COMMENT ON COLUMN public.sugestoes_do_chamado.agente_id IS '[sistema] O agente que sugeriu.';
COMMENT ON COLUMN public.sugestoes_do_chamado.canal IS '[sistema] Por onde a resposta sai: conversa, email ou portal.';
COMMENT ON COLUMN public.sugestoes_do_chamado.conversa_id IS '[sistema] A conversa, quando o canal é a conversa.';
COMMENT ON COLUMN public.sugestoes_do_chamado.texto IS '[pessoal] O texto sugerido ao cliente.';
COMMENT ON COLUMN public.sugestoes_do_chamado.situacao IS
  '[sistema] pendente, enviada (sem mudança), editada (enviada com mudança) ou descartada.';
COMMENT ON COLUMN public.sugestoes_do_chamado.criada_em IS '[sistema] Quando o agente sugeriu.';
COMMENT ON COLUMN public.sugestoes_do_chamado.decidida_por IS '[sistema] A pessoa que enviou ou descartou.';
COMMENT ON COLUMN public.sugestoes_do_chamado.decidida_em IS '[sistema] Quando foi enviada ou descartada.';

ALTER TABLE public.sugestoes_do_chamado ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sugestoes_do_chamado FORCE ROW LEVEL SECURITY;
CREATE POLICY sugestoes_do_chamado_da_empresa_ativa ON public.sugestoes_do_chamado
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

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
  'mensagem_no_chamado', 'sugestao_no_chamado'));

-- Down Migration

DELETE FROM public.avisos WHERE tipo = 'sugestao_no_chamado';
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
  'mensagem_no_chamado'));

DROP TABLE public.sugestoes_do_chamado;
