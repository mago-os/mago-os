-- M11-04: o chamado a partir das conversas (contrato em contratos/src/atendimento/chamados.ts e
-- contratos/src/conversas/conversas.ts, decisão 0105).
-- 1. canais_de_contato: o canal de suporte ("toda conversa vira chamado"), com a categoria e a fila padrão.
-- 2. acontecimentos_de_chamado: a mesma mensagem da conversa entra uma vez só na linha do tempo do chamado.
-- 3. Aviso novo mensagem_no_chamado: o cliente escreveu na conversa de um chamado de outra pessoa.
-- Explicado em docs/banco/decisoes.md, seção 108.

-- Up Migration

ALTER TABLE public.canais_de_contato
  ADD COLUMN abre_chamado boolean NOT NULL DEFAULT false,
  ADD COLUMN categoria_do_chamado_id uuid,
  ADD COLUMN fila_do_chamado_id uuid,
  ADD CONSTRAINT canais_de_contato_categoria_do_chamado FOREIGN KEY (empresa_id, categoria_do_chamado_id)
    REFERENCES public.categorias_de_chamado (empresa_id, id) ON DELETE SET NULL (categoria_do_chamado_id),
  ADD CONSTRAINT canais_de_contato_fila_do_chamado FOREIGN KEY (empresa_id, fila_do_chamado_id)
    REFERENCES public.filas_de_atendimento (empresa_id, id) ON DELETE SET NULL (fila_do_chamado_id),
  -- O número da equipe (avisos e coordenador) não atende clientes, então não abre chamado.
  ADD CONSTRAINT canais_de_contato_chamado_so_de_clientes CHECK (NOT abre_chamado OR finalidade <> 'equipe');
COMMENT ON COLUMN public.canais_de_contato.abre_chamado IS
  '[empresa] Canal de suporte (M11-04): a conversa atendida por pessoas vira chamado na primeira mensagem do cliente; '
  'a atendida pelo agente, na passagem para uma pessoa.';
COMMENT ON COLUMN public.canais_de_contato.categoria_do_chamado_id IS
  '[empresa] A categoria dos chamados que o canal abre (nula: sem categoria).';
COMMENT ON COLUMN public.canais_de_contato.fila_do_chamado_id IS
  '[empresa] A fila dos chamados que o canal abre (nula: a da categoria, ou a padrão).';

CREATE UNIQUE INDEX acontecimentos_de_chamado_mensagem_uma_vez ON public.acontecimentos_de_chamado
  (empresa_id, chamado_id, (detalhes ->> 'mensagemId'))
  WHERE tipo IN ('resposta', 'mensagem_do_cliente') AND detalhes ? 'mensagemId';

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

-- Down Migration

DELETE FROM public.avisos WHERE tipo = 'mensagem_no_chamado';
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
  'chamado_na_fila', 'prazo_do_chamado_perto', 'prazo_do_chamado_estourado'));

DROP INDEX public.acontecimentos_de_chamado_mensagem_uma_vez;
ALTER TABLE public.canais_de_contato
  DROP CONSTRAINT canais_de_contato_chamado_so_de_clientes,
  DROP CONSTRAINT canais_de_contato_fila_do_chamado,
  DROP CONSTRAINT canais_de_contato_categoria_do_chamado,
  DROP COLUMN fila_do_chamado_id,
  DROP COLUMN categoria_do_chamado_id,
  DROP COLUMN abre_chamado;
