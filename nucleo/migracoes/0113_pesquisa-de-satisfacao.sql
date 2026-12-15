-- M11-11: a pesquisa de satisfação (contrato em contratos/src/atendimento/satisfacao.ts, decisão 0114).
-- 1. configuracoes_do_atendimento: as três pesquisas (desde quando cada uma está ligada; vazio é desligada), a espera
--    depois do fim do atendimento e os dias entre duas pesquisas ao mesmo contato.
-- 2. pesquisas_de_satisfacao: uma por chamado, por entrega e por conversa, com a nota de 1 a 5 e o comentário.
-- 3. pesquisas_a_criar(agora) e pesquisas_devidas(agora): o que a rotina do sistema cria e manda em todas as empresas
--    (só ids). pesquisa_do_link(resumo): a empresa e a pesquisa do link público.
-- 4. O e-mail ao contato pesquisa_de_satisfacao (com o assunto e o texto prontos) e o aviso nota_baixa.
-- Explicado em docs/banco/decisoes.md, seção 116.

-- Up Migration

ALTER TABLE public.configuracoes_do_atendimento
  ADD COLUMN pesquisa_do_chamado_desde timestamptz,
  ADD COLUMN pesquisa_da_entrega_desde timestamptz,
  ADD COLUMN pesquisa_da_conversa_desde timestamptz,
  ADD COLUMN minutos_antes_da_pesquisa smallint NOT NULL DEFAULT 60 CHECK (minutos_antes_da_pesquisa BETWEEN 0 AND 2880),
  ADD COLUMN dias_entre_pesquisas smallint NOT NULL DEFAULT 7 CHECK (dias_entre_pesquisas BETWEEN 1 AND 90);
COMMENT ON COLUMN public.configuracoes_do_atendimento.pesquisa_do_chamado_desde IS
  '[empresa] Desde quando a pesquisa depois do chamado resolvido está ligada (vazio: desligada). Vale para o que '
  'terminar depois.';
COMMENT ON COLUMN public.configuracoes_do_atendimento.pesquisa_da_entrega_desde IS
  '[empresa] Desde quando a pesquisa depois da entrega aprovada no portal está ligada (vazio: desligada).';
COMMENT ON COLUMN public.configuracoes_do_atendimento.pesquisa_da_conversa_desde IS
  '[empresa] Desde quando a pesquisa depois da conversa encerrada pelo agente está ligada (vazio: desligada).';
COMMENT ON COLUMN public.configuracoes_do_atendimento.minutos_antes_da_pesquisa IS
  '[empresa] A espera depois do fim do atendimento antes da pesquisa, em minutos (padrão 60).';
COMMENT ON COLUMN public.configuracoes_do_atendimento.dias_entre_pesquisas IS
  '[empresa] No máximo uma pesquisa por contato a cada tantos dias (padrão 7).';

CREATE TABLE public.pesquisas_de_satisfacao (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  origem text NOT NULL CHECK (origem IN ('chamado', 'entrega', 'conversa')),
  chamado_id uuid,
  entrega_id uuid,
  conversa_id uuid,
  contato_id uuid NOT NULL,
  pessoa_id uuid,
  agente_id uuid,
  situacao text NOT NULL DEFAULT 'agendada' CHECK (situacao IN ('agendada', 'enviada', 'respondida', 'pulada')),
  motivo text CHECK (length(motivo) BETWEEN 1 AND 200),
  canal text CHECK (canal IN ('conversa', 'email', 'portal')),
  mensagem_id uuid,
  email_id uuid,
  token_hash text UNIQUE CHECK (length(token_hash) = 64),
  enviar_em timestamptz NOT NULL,
  enviada_em timestamptz,
  respondida_em timestamptz,
  nota smallint CHECK (nota BETWEEN 1 AND 5),
  comentario text CHECK (length(trim(comentario)) BETWEEN 1 AND 2000),
  para_melhoria boolean NOT NULL DEFAULT false,
  criada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pesquisas_de_satisfacao_chamado FOREIGN KEY (empresa_id, chamado_id)
    REFERENCES public.chamados (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT pesquisas_de_satisfacao_entrega FOREIGN KEY (empresa_id, entrega_id)
    REFERENCES public.entregas_para_aprovar (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT pesquisas_de_satisfacao_conversa FOREIGN KEY (empresa_id, conversa_id)
    REFERENCES public.conversas_com_contatos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT pesquisas_de_satisfacao_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT pesquisas_de_satisfacao_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT pesquisas_de_satisfacao_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (agente_id),
  CONSTRAINT pesquisas_de_satisfacao_de_onde CHECK (
    (origem = 'chamado' AND chamado_id IS NOT NULL AND entrega_id IS NULL)
    OR (origem = 'entrega' AND entrega_id IS NOT NULL AND chamado_id IS NULL)
    OR (origem = 'conversa' AND conversa_id IS NOT NULL AND chamado_id IS NULL AND entrega_id IS NULL)),
  CONSTRAINT pesquisas_de_satisfacao_enviada CHECK (
    (situacao IN ('enviada', 'respondida')) = (enviada_em IS NOT NULL AND canal IS NOT NULL AND token_hash IS NOT NULL)),
  CONSTRAINT pesquisas_de_satisfacao_respondida CHECK (
    (situacao = 'respondida') = (respondida_em IS NOT NULL AND nota IS NOT NULL)),
  CONSTRAINT pesquisas_de_satisfacao_comentario_com_nota CHECK (comentario IS NULL OR nota IS NOT NULL),
  CONSTRAINT pesquisas_de_satisfacao_pulada_diz_por_que CHECK (situacao <> 'pulada' OR motivo IS NOT NULL),
  CONSTRAINT pesquisas_de_satisfacao_melhoria_de_agente CHECK (NOT para_melhoria OR agente_id IS NOT NULL)
);
-- Uma vez só por chamado, por entrega e por conversa (a pesquisa do chamado guarda a conversa por onde saiu).
CREATE UNIQUE INDEX pesquisas_de_satisfacao_um_chamado
  ON public.pesquisas_de_satisfacao (empresa_id, chamado_id) WHERE origem = 'chamado';
CREATE UNIQUE INDEX pesquisas_de_satisfacao_uma_entrega
  ON public.pesquisas_de_satisfacao (empresa_id, entrega_id) WHERE origem = 'entrega';
CREATE UNIQUE INDEX pesquisas_de_satisfacao_uma_conversa
  ON public.pesquisas_de_satisfacao (empresa_id, conversa_id) WHERE origem = 'conversa';
CREATE INDEX pesquisas_de_satisfacao_por_contato
  ON public.pesquisas_de_satisfacao (empresa_id, contato_id, enviada_em DESC) WHERE enviada_em IS NOT NULL;
CREATE INDEX pesquisas_de_satisfacao_do_periodo ON public.pesquisas_de_satisfacao (empresa_id, criada_em DESC);
CREATE INDEX pesquisas_de_satisfacao_agendadas
  ON public.pesquisas_de_satisfacao (enviar_em) WHERE situacao = 'agendada';
COMMENT ON TABLE public.pesquisas_de_satisfacao IS
  'A pesquisa de satisfação (M11-11): a nota de 1 a 5 depois do chamado resolvido, da entrega aprovada e da conversa '
  'encerrada pelo agente. Uma por chamado, entrega ou conversa.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.id IS '[sistema] Identificador (UUID v7).';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.origem IS '[sistema] chamado, entrega ou conversa.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.chamado_id IS '[sistema] O chamado resolvido (origem chamado).';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.entrega_id IS '[sistema] A entrega aprovada no portal (origem entrega).';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.conversa_id IS
  '[sistema] A conversa encerrada pelo agente (origem conversa); no chamado e na entrega, a conversa por onde a '
  'pesquisa saiu.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.contato_id IS '[sistema] O contato que responde.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.pessoa_id IS
  '[sistema] A pessoa que atendeu: o responsável pelo chamado, pela tarefa da entrega ou pelo agente da conversa.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.agente_id IS '[sistema] O agente que atendeu, quando houve.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.situacao IS
  '[sistema] agendada (esperando a hora ou o fim do silêncio), enviada, respondida ou pulada (não saiu).';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.motivo IS
  '[sistema] Por que não saiu (pulada) ou por que ainda espera (agendada).';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.canal IS '[sistema] Por onde saiu: conversa, email ou portal.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.mensagem_id IS '[sistema] A mensagem na conversa, quando saiu por ela.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.email_id IS '[sistema] O e-mail ao contato, quando saiu por e-mail.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.token_hash IS
  '[sensivel] O resumo (SHA-256) do código do link público. O código só vai ao contato.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.enviar_em IS '[sistema] Quando a pesquisa pode sair.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.enviada_em IS '[sistema] Quando saiu.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.respondida_em IS '[sistema] Quando o contato respondeu.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.nota IS '[empresa] A nota do contato, de 1 (ruim) a 5 (ótimo).';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.comentario IS '[pessoal] O comentário do contato (opcional).';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.para_melhoria IS
  '[sistema] Nota baixa (1 ou 2) de atendimento de agente: marcada para a melhoria contínua dos agentes.';
COMMENT ON COLUMN public.pesquisas_de_satisfacao.criada_em IS '[sistema] Quando foi criada.';
ALTER TABLE public.pesquisas_de_satisfacao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pesquisas_de_satisfacao FORCE ROW LEVEL SECURITY;
CREATE POLICY pesquisas_de_satisfacao_da_empresa_ativa ON public.pesquisas_de_satisfacao
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A rotina do sistema: o que já pode virar pesquisa, em todas as empresas com a pesquisa ligada (só ids). Só o que
-- terminou depois de a pesquisa ser ligada, há no máximo 7 dias, e ainda sem pesquisa. A conversa conta quando foi
-- atendida só pelo agente (nenhuma pessoa da equipe escreveu) e não está ligada a um chamado (a do chamado já cobre).
CREATE FUNCTION public.pesquisas_a_criar(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, origem text, alvo_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    (SELECT ch.empresa_id, 'chamado', ch.id
       FROM public.configuracoes_do_atendimento ca
       JOIN public.chamados ch ON ch.empresa_id = ca.empresa_id
      WHERE ca.pesquisa_do_chamado_desde IS NOT NULL AND ch.situacao IN ('resolvido', 'fechado')
        AND ch.resolvido_em >= ca.pesquisa_do_chamado_desde
        AND ch.resolvido_em >= agora - interval '7 days'
        AND ch.resolvido_em <= agora - make_interval(mins => ca.minutos_antes_da_pesquisa)
        AND NOT EXISTS (SELECT 1 FROM public.pesquisas_de_satisfacao p
                         WHERE p.empresa_id = ch.empresa_id AND p.origem = 'chamado' AND p.chamado_id = ch.id)
      LIMIT 200)
    UNION ALL
    (SELECT e.empresa_id, 'entrega', e.id
       FROM public.configuracoes_do_atendimento ca
       JOIN public.entregas_para_aprovar e ON e.empresa_id = ca.empresa_id
      WHERE ca.pesquisa_da_entrega_desde IS NOT NULL AND e.situacao = 'aprovada'
        AND e.decidida_por_contato_id IS NOT NULL
        AND e.decidida_em >= ca.pesquisa_da_entrega_desde
        AND e.decidida_em >= agora - interval '7 days'
        AND e.decidida_em <= agora - make_interval(mins => ca.minutos_antes_da_pesquisa)
        AND NOT EXISTS (SELECT 1 FROM public.pesquisas_de_satisfacao p
                         WHERE p.empresa_id = e.empresa_id AND p.origem = 'entrega' AND p.entrega_id = e.id)
      LIMIT 200)
    UNION ALL
    (SELECT cv.empresa_id, 'conversa', cv.id
       FROM public.configuracoes_do_atendimento ca
       JOIN public.conversas_com_contatos cv ON cv.empresa_id = ca.empresa_id
      WHERE ca.pesquisa_da_conversa_desde IS NOT NULL AND cv.situacao = 'resolvida'
        AND cv.resolvida_em >= ca.pesquisa_da_conversa_desde
        AND cv.resolvida_em >= agora - interval '7 days'
        AND cv.resolvida_em <= agora - make_interval(mins => ca.minutos_antes_da_pesquisa)
        AND EXISTS (SELECT 1 FROM public.mensagens_com_contatos m
                     WHERE m.empresa_id = cv.empresa_id AND m.conversa_id = cv.id AND m.autor = 'agente'
                       AND m.direcao = 'saiu')
        AND NOT EXISTS (SELECT 1 FROM public.mensagens_com_contatos m
                         WHERE m.empresa_id = cv.empresa_id AND m.conversa_id = cv.id AND m.autor = 'pessoa'
                           AND m.direcao = 'saiu')
        AND NOT EXISTS (SELECT 1 FROM public.conversas_de_chamado cc
                         WHERE cc.empresa_id = cv.empresa_id AND cc.conversa_id = cv.id)
        AND NOT EXISTS (SELECT 1 FROM public.pesquisas_de_satisfacao p
                         WHERE p.empresa_id = cv.empresa_id AND p.origem = 'conversa' AND p.conversa_id = cv.id)
      LIMIT 200)
  $$;
COMMENT ON FUNCTION public.pesquisas_a_criar(timestamptz) IS
  'Para a rotina do sistema (M11-11): os chamados, as entregas e as conversas que já podem ganhar a pesquisa. Só ids.';
REVOKE EXECUTE ON FUNCTION public.pesquisas_a_criar(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pesquisas_a_criar(timestamptz) TO mago_app;

CREATE FUNCTION public.pesquisas_devidas(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, pesquisa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT p.empresa_id, p.id FROM public.pesquisas_de_satisfacao p
     WHERE p.situacao = 'agendada' AND p.enviar_em <= agora
     ORDER BY p.enviar_em LIMIT 500
  $$;
COMMENT ON FUNCTION public.pesquisas_devidas(timestamptz) IS
  'Para a rotina do sistema (M11-11): as pesquisas agendadas que já podem sair, em todas as empresas. Só ids.';
REVOKE EXECUTE ON FUNCTION public.pesquisas_devidas(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pesquisas_devidas(timestamptz) TO mago_app;

CREATE FUNCTION public.pesquisa_do_link(resumo text)
  RETURNS TABLE (empresa_id uuid, pesquisa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT p.empresa_id, p.id FROM public.pesquisas_de_satisfacao p WHERE p.token_hash = resumo
  $$;
COMMENT ON FUNCTION public.pesquisa_do_link(text) IS 'Para a página pública da pesquisa: a empresa e a pesquisa do link. Só ids.';
REVOKE EXECUTE ON FUNCTION public.pesquisa_do_link(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pesquisa_do_link(text) TO mago_app;

ALTER TABLE public.emails_aos_contatos
  DROP CONSTRAINT emails_aos_contatos_tipo_check,
  ADD CONSTRAINT emails_aos_contatos_tipo_check CHECK (
    tipo IN ('venda_fechada', 'fatura_do_periodo', 'lembrete_da_regua', 'envio_da_cobranca', 'resposta_do_chamado',
             'pesquisa_de_satisfacao')),
  DROP CONSTRAINT emails_aos_contatos_lancamento_ids_check,
  ADD CONSTRAINT emails_aos_contatos_lancamento_ids_check CHECK (
    cardinality(lancamento_ids) <= 60
    AND (tipo IN ('resposta_do_chamado', 'pesquisa_de_satisfacao') OR cardinality(lancamento_ids) >= 1)),
  DROP CONSTRAINT emails_aos_contatos_de_onde,
  ADD CONSTRAINT emails_aos_contatos_de_onde CHECK (
    (tipo = 'venda_fechada' AND proposta_id IS NOT NULL) OR (tipo = 'fatura_do_periodo' AND contrato_id IS NOT NULL)
    OR (tipo IN ('lembrete_da_regua', 'envio_da_cobranca', 'pesquisa_de_satisfacao')
        AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR (tipo = 'resposta_do_chamado' AND chamado_id IS NOT NULL AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR situacao <> 'pendente'
  );
COMMENT ON COLUMN public.emails_aos_contatos.tipo IS
  '[empresa] venda_fechada (no aceite), fatura_do_periodo (no período do contrato), lembrete_da_regua, '
  'envio_da_cobranca (uma pessoa mandou o link pela ficha da conta), resposta_do_chamado (M11-03) ou '
  'pesquisa_de_satisfacao (M11-11).';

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
  'entrega_aprovada', 'ajuste_pedido', 'entrega_sem_resposta', 'comentario_do_cliente', 'nota_baixa'));

-- Down Migration

DELETE FROM public.avisos WHERE tipo = 'nota_baixa';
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

DELETE FROM public.emails_aos_contatos WHERE tipo = 'pesquisa_de_satisfacao';
COMMENT ON COLUMN public.emails_aos_contatos.tipo IS
  '[empresa] venda_fechada (no aceite), fatura_do_periodo (no período do contrato), lembrete_da_regua, '
  'envio_da_cobranca (uma pessoa mandou o link pela ficha da conta) ou resposta_do_chamado (M11-03).';
ALTER TABLE public.emails_aos_contatos
  DROP CONSTRAINT emails_aos_contatos_de_onde,
  ADD CONSTRAINT emails_aos_contatos_de_onde CHECK (
    (tipo = 'venda_fechada' AND proposta_id IS NOT NULL) OR (tipo = 'fatura_do_periodo' AND contrato_id IS NOT NULL)
    OR (tipo IN ('lembrete_da_regua', 'envio_da_cobranca') AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR (tipo = 'resposta_do_chamado' AND chamado_id IS NOT NULL AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR situacao <> 'pendente'
  ),
  DROP CONSTRAINT emails_aos_contatos_lancamento_ids_check,
  ADD CONSTRAINT emails_aos_contatos_lancamento_ids_check CHECK (
    cardinality(lancamento_ids) <= 60 AND (tipo = 'resposta_do_chamado' OR cardinality(lancamento_ids) >= 1)),
  DROP CONSTRAINT emails_aos_contatos_tipo_check,
  ADD CONSTRAINT emails_aos_contatos_tipo_check CHECK (
    tipo IN ('venda_fechada', 'fatura_do_periodo', 'lembrete_da_regua', 'envio_da_cobranca', 'resposta_do_chamado'));

DROP FUNCTION public.pesquisa_do_link(text);
DROP FUNCTION public.pesquisas_devidas(timestamptz);
DROP FUNCTION public.pesquisas_a_criar(timestamptz);
DROP TABLE public.pesquisas_de_satisfacao;
ALTER TABLE public.configuracoes_do_atendimento
  DROP COLUMN dias_entre_pesquisas,
  DROP COLUMN minutos_antes_da_pesquisa,
  DROP COLUMN pesquisa_da_conversa_desde,
  DROP COLUMN pesquisa_da_entrega_desde,
  DROP COLUMN pesquisa_do_chamado_desde;
