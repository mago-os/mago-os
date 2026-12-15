-- M11-09: os projetos do cliente no portal (contrato em contratos/src/portal/projetos.ts, decisão 0112).
-- 1. visivel_ao_cliente em projetos, listas e tarefas: a equipe marca o que o cliente vê. O padrão é nada visível.
-- 2. comentarios_com_o_cliente: a conversa pública de cada tarefa, separada dos comentários da equipe (um comentário
--    interno nunca vira público por engano). Escreve a pessoa da equipe ou o contato, pelo portal.
-- 3. entregas_para_aprovar: a tarefa pede a aprovação do cliente, com os anexos da entrega e o prazo em dias. O
--    cliente aprova (com código) ou pede ajuste com o comentário. Uma pendente por tarefa.
-- 4. codigos_do_portal: a finalidade aprovar_entrega (o código da ação sensível, na sessão).
-- 5. Avisos novos: entrega_aprovada, ajuste_pedido, entrega_sem_resposta e comentario_do_cliente.
-- 6. entregas_sem_resposta(agora): o que a rotina do sistema avisa em todas as empresas (só ids).
-- Explicado em docs/banco/decisoes.md, seção 114.

-- Up Migration

ALTER TABLE public.projetos ADD COLUMN visivel_ao_cliente boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.projetos.visivel_ao_cliente IS
  '[empresa] Se os contatos do projeto veem o projeto no portal do cliente (M11-09). Padrão: não.';
ALTER TABLE public.listas ADD COLUMN visivel_ao_cliente boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.listas.visivel_ao_cliente IS
  '[empresa] Se a lista (etapa) aparece no portal do cliente, com o projeto visível (M11-09). Padrão: não.';
ALTER TABLE public.tarefas ADD COLUMN visivel_ao_cliente boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.tarefas.visivel_ao_cliente IS
  '[empresa] Se a tarefa aparece no portal do cliente, com o projeto e a lista visíveis (M11-09). Padrão: não.';

CREATE TABLE public.comentarios_com_o_cliente (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  tarefa_id uuid NOT NULL,
  autor_pessoa_id uuid,
  autor_contato_id uuid,
  texto text NOT NULL CHECK (length(trim(texto)) BETWEEN 1 AND 10000),
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT comentarios_com_o_cliente_tarefa FOREIGN KEY (empresa_id, tarefa_id)
    REFERENCES public.tarefas (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT comentarios_com_o_cliente_pessoa FOREIGN KEY (empresa_id, autor_pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT comentarios_com_o_cliente_contato FOREIGN KEY (empresa_id, autor_contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE SET NULL (autor_contato_id),
  CONSTRAINT comentarios_com_o_cliente_um_autor CHECK (num_nonnulls(autor_pessoa_id, autor_contato_id) <= 1)
);
CREATE INDEX comentarios_com_o_cliente_por_tarefa ON public.comentarios_com_o_cliente (empresa_id, tarefa_id, criado_em);
CREATE INDEX comentarios_com_o_cliente_por_contato
  ON public.comentarios_com_o_cliente (empresa_id, autor_contato_id, criado_em) WHERE autor_contato_id IS NOT NULL;
COMMENT ON TABLE public.comentarios_com_o_cliente IS
  'A conversa pública de cada tarefa com o cliente, no portal (M11-09). Separada dos comentários da equipe.';
COMMENT ON COLUMN public.comentarios_com_o_cliente.id IS '[sistema] Identificador (UUID v7).';
COMMENT ON COLUMN public.comentarios_com_o_cliente.empresa_id IS '[sistema] Empresa (a mesma da tarefa).';
COMMENT ON COLUMN public.comentarios_com_o_cliente.tarefa_id IS '[sistema] A tarefa.';
COMMENT ON COLUMN public.comentarios_com_o_cliente.autor_pessoa_id IS '[sistema] A pessoa da equipe que escreveu.';
COMMENT ON COLUMN public.comentarios_com_o_cliente.autor_contato_id IS
  '[sistema] O contato que escreveu pelo portal. Os dois vazios: mensagem do sistema (aprovou, pediu ajuste).';
COMMENT ON COLUMN public.comentarios_com_o_cliente.texto IS '[empresa] O texto, em texto simples.';
COMMENT ON COLUMN public.comentarios_com_o_cliente.criado_em IS '[sistema] Quando foi escrito.';
ALTER TABLE public.comentarios_com_o_cliente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comentarios_com_o_cliente FORCE ROW LEVEL SECURITY;
CREATE POLICY comentarios_com_o_cliente_da_empresa_ativa ON public.comentarios_com_o_cliente
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.entregas_para_aprovar (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  tarefa_id uuid NOT NULL,
  mensagem text CHECK (length(trim(mensagem)) BETWEEN 1 AND 5000),
  anexo_ids uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(anexo_ids) <= 20),
  situacao text NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'aprovada', 'ajuste', 'cancelada')),
  dias_para_responder smallint NOT NULL CHECK (dias_para_responder BETWEEN 1 AND 60),
  responder_ate timestamptz NOT NULL,
  avisou_sem_resposta_em timestamptz,
  pedida_por_pessoa_id uuid NOT NULL,
  pedida_em timestamptz NOT NULL DEFAULT now(),
  decidida_por_contato_id uuid,
  decidida_por_pessoa_id uuid,
  decidida_em timestamptz,
  comentario text CHECK (length(trim(comentario)) BETWEEN 1 AND 5000),
  CONSTRAINT entregas_para_aprovar_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT entregas_para_aprovar_tarefa FOREIGN KEY (empresa_id, tarefa_id)
    REFERENCES public.tarefas (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT entregas_para_aprovar_quem_pediu FOREIGN KEY (empresa_id, pedida_por_pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT entregas_para_aprovar_cliente FOREIGN KEY (empresa_id, decidida_por_contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE SET NULL (decidida_por_contato_id),
  CONSTRAINT entregas_para_aprovar_quem_cancelou FOREIGN KEY (empresa_id, decidida_por_pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT entregas_para_aprovar_decidida CHECK ((situacao = 'pendente') = (decidida_em IS NULL)),
  CONSTRAINT entregas_para_aprovar_ajuste_diz_o_que CHECK (situacao <> 'ajuste' OR comentario IS NOT NULL)
);
CREATE UNIQUE INDEX entregas_para_aprovar_uma_pendente
  ON public.entregas_para_aprovar (empresa_id, tarefa_id) WHERE situacao = 'pendente';
CREATE INDEX entregas_para_aprovar_por_tarefa ON public.entregas_para_aprovar (empresa_id, tarefa_id, pedida_em);
CREATE INDEX entregas_para_aprovar_sem_resposta
  ON public.entregas_para_aprovar (responder_ate) WHERE situacao = 'pendente' AND avisou_sem_resposta_em IS NULL;
COMMENT ON TABLE public.entregas_para_aprovar IS
  'As entregas que pedem a aprovação do cliente no portal (M11-09): aprovar com código ou pedir ajuste.';
COMMENT ON COLUMN public.entregas_para_aprovar.id IS '[sistema] Identificador (UUID v7).';
COMMENT ON COLUMN public.entregas_para_aprovar.empresa_id IS '[sistema] Empresa (a mesma da tarefa).';
COMMENT ON COLUMN public.entregas_para_aprovar.tarefa_id IS '[sistema] A tarefa da entrega.';
COMMENT ON COLUMN public.entregas_para_aprovar.mensagem IS '[empresa] O recado da equipe ao cliente.';
COMMENT ON COLUMN public.entregas_para_aprovar.anexo_ids IS '[sistema] Os anexos da tarefa que fazem parte da entrega.';
COMMENT ON COLUMN public.entregas_para_aprovar.situacao IS '[sistema] pendente, aprovada, ajuste ou cancelada.';
COMMENT ON COLUMN public.entregas_para_aprovar.dias_para_responder IS '[empresa] O prazo do cliente, em dias.';
COMMENT ON COLUMN public.entregas_para_aprovar.responder_ate IS '[sistema] Até quando o cliente responde.';
COMMENT ON COLUMN public.entregas_para_aprovar.avisou_sem_resposta_em IS
  '[sistema] Quando a equipe foi avisada de que o prazo passou sem resposta (uma vez).';
COMMENT ON COLUMN public.entregas_para_aprovar.pedida_por_pessoa_id IS '[sistema] Quem pediu a aprovação.';
COMMENT ON COLUMN public.entregas_para_aprovar.pedida_em IS '[sistema] Quando foi pedida.';
COMMENT ON COLUMN public.entregas_para_aprovar.decidida_por_contato_id IS '[sistema] O contato que aprovou ou pediu ajuste.';
COMMENT ON COLUMN public.entregas_para_aprovar.decidida_por_pessoa_id IS '[sistema] A pessoa da equipe que cancelou.';
COMMENT ON COLUMN public.entregas_para_aprovar.decidida_em IS '[sistema] Quando foi aprovada, recusada ou cancelada.';
COMMENT ON COLUMN public.entregas_para_aprovar.comentario IS '[empresa] O que o cliente pediu de ajuste (ou o recado da aprovação).';
ALTER TABLE public.entregas_para_aprovar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entregas_para_aprovar FORCE ROW LEVEL SECURITY;
CREATE POLICY entregas_para_aprovar_da_empresa_ativa ON public.entregas_para_aprovar
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

ALTER TABLE public.codigos_do_portal
  DROP CONSTRAINT codigos_do_portal_finalidade_check,
  ADD CONSTRAINT codigos_do_portal_finalidade_check
    CHECK (finalidade IN ('convite', 'entrar', 'trocar_email', 'aprovar_entrega')),
  DROP CONSTRAINT codigos_do_portal_acao_na_sessao,
  ADD CONSTRAINT codigos_do_portal_acao_na_sessao
    CHECK ((finalidade IN ('trocar_email', 'aprovar_entrega')) = (sessao_id IS NOT NULL));
COMMENT ON COLUMN public.codigos_do_portal.finalidade IS '[sistema] convite, entrar, trocar_email ou aprovar_entrega.';
COMMENT ON COLUMN public.codigos_do_portal.dado IS '[pessoal] Na troca de e-mail: o e-mail novo. Na aprovação: a entrega.';

-- A rotina do sistema: as entregas pendentes que passaram do prazo sem aviso, em todas as empresas (só ids).
CREATE FUNCTION public.entregas_sem_resposta(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, entrega_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT e.empresa_id, e.id FROM public.entregas_para_aprovar e
     WHERE e.situacao = 'pendente' AND e.avisou_sem_resposta_em IS NULL AND e.responder_ate <= agora
     LIMIT 500
  $$;
COMMENT ON FUNCTION public.entregas_sem_resposta(timestamptz) IS
  'Para a rotina do sistema (M11-09): as entregas sem resposta do cliente no prazo, ainda sem aviso. Só ids.';
REVOKE EXECUTE ON FUNCTION public.entregas_sem_resposta(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.entregas_sem_resposta(timestamptz) TO mago_app;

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
  'entrega_aprovada', 'ajuste_pedido', 'entrega_sem_resposta', 'comentario_do_cliente'));

-- Down Migration

DELETE FROM public.avisos WHERE tipo IN ('entrega_aprovada', 'ajuste_pedido', 'entrega_sem_resposta', 'comentario_do_cliente');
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
  'mensagem_no_chamado', 'sugestao_no_chamado', 'artigo_sugerido'));

DROP FUNCTION public.entregas_sem_resposta(timestamptz);
DELETE FROM public.codigos_do_portal WHERE finalidade = 'aprovar_entrega';
ALTER TABLE public.codigos_do_portal
  DROP CONSTRAINT codigos_do_portal_finalidade_check,
  ADD CONSTRAINT codigos_do_portal_finalidade_check CHECK (finalidade IN ('convite', 'entrar', 'trocar_email')),
  DROP CONSTRAINT codigos_do_portal_acao_na_sessao,
  ADD CONSTRAINT codigos_do_portal_acao_na_sessao CHECK ((finalidade = 'trocar_email') = (sessao_id IS NOT NULL));
COMMENT ON COLUMN public.codigos_do_portal.finalidade IS '[sistema] convite, entrar ou trocar_email.';
COMMENT ON COLUMN public.codigos_do_portal.dado IS '[pessoal] Na troca de e-mail: o e-mail novo.';
DROP TABLE public.entregas_para_aprovar;
DROP TABLE public.comentarios_com_o_cliente;
ALTER TABLE public.tarefas DROP COLUMN visivel_ao_cliente;
ALTER TABLE public.listas DROP COLUMN visivel_ao_cliente;
ALTER TABLE public.projetos DROP COLUMN visivel_ao_cliente;
