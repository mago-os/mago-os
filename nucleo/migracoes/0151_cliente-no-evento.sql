-- Up Migration
-- M13-04 (decisão 0155): o cliente no evento, com convite por e-mail (arquivo de agenda), resposta pela página do
-- link, lembretes por WhatsApp e e-mail e avisos ao responsável. Explicado em docs/banco/decisoes.md, seção 146.
--
-- 1. contatos.horario_comercial: quando o contato atende (nulo: segunda a sexta, das 9h às 18h, no fuso dele).
-- 2. eventos: a ligação com o negócio e o chamado, e os lembretes ao cliente do evento (nulo: o padrão da empresa).
-- 3. agenda_da_empresa.lembretes_ao_contato: o padrão da empresa (nulo: 1 dia e 1 hora antes, por WhatsApp e e-mail).
-- 4. contatos_de_evento: os contatos de cada evento, a resposta, o recado de quem pediu para remarcar e a chave do link.
-- 5. lembretes_ao_contato: os lembretes que já saíram (e o aviso de "não respondeu"), uma vez por vez do evento.
-- 6. emails_aos_contatos: os e-mails de convite e de lembrete, ligados ao evento.
-- 7. convite_do_link(chave): para a página pública, a empresa, o evento e o contato da chave (só ids).
-- 8. Três tipos de aviso novos.

ALTER TABLE public.contatos
  ADD COLUMN horario_comercial jsonb CHECK (horario_comercial IS NULL OR jsonb_typeof(horario_comercial) = 'object');
COMMENT ON COLUMN public.contatos.horario_comercial IS
  '[empresa] Quando o contato atende, por dia da semana ("0" domingo a "6" sábado), com os intervalos HH:MM no fuso dele (nulo: segunda a sexta, das 9h às 18h, estimado).';

ALTER TABLE public.eventos
  ADD COLUMN negocio_id uuid,
  ADD COLUMN chamado_id uuid,
  ADD COLUMN lembretes_ao_contato jsonb CHECK (lembretes_ao_contato IS NULL OR jsonb_typeof(lembretes_ao_contato) = 'object'),
  ADD CONSTRAINT eventos_negocio FOREIGN KEY (empresa_id, negocio_id)
    REFERENCES public.negocios (empresa_id, id) ON DELETE SET NULL (negocio_id),
  ADD CONSTRAINT eventos_chamado FOREIGN KEY (empresa_id, chamado_id)
    REFERENCES public.chamados (empresa_id, id) ON DELETE SET NULL (chamado_id);
CREATE INDEX eventos_do_negocio ON public.eventos (empresa_id, negocio_id) WHERE negocio_id IS NOT NULL;
CREATE INDEX eventos_do_chamado ON public.eventos (empresa_id, chamado_id) WHERE chamado_id IS NOT NULL;
COMMENT ON COLUMN public.eventos.negocio_id IS '[sistema] Negócio ligado ao evento (M13-04).';
COMMENT ON COLUMN public.eventos.chamado_id IS '[sistema] Chamado ligado ao evento (M13-04).';
COMMENT ON COLUMN public.eventos.lembretes_ao_contato IS
  '[empresa] Os lembretes aos contatos do evento: minutos antes e canais (whatsapp, email). Nulo: o padrão da empresa.';

ALTER TABLE public.agenda_da_empresa
  ADD COLUMN lembretes_ao_contato jsonb CHECK (lembretes_ao_contato IS NULL OR jsonb_typeof(lembretes_ao_contato) = 'object');
COMMENT ON COLUMN public.agenda_da_empresa.lembretes_ao_contato IS
  '[empresa] O padrão dos lembretes aos contatos dos eventos (nulo: 1 dia e 1 hora antes, por WhatsApp e e-mail).';

CREATE TABLE public.contatos_de_evento (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  evento_id uuid NOT NULL,
  contato_id uuid NOT NULL,
  resposta text NOT NULL DEFAULT 'pendente' CHECK (resposta IN ('pendente', 'vou', 'nao_vou', 'remarcar')),
  respondeu_em timestamptz,
  recado text CHECK (length(recado) <= 1000),
  chave uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  convidado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (evento_id, contato_id),
  CONSTRAINT contatos_de_evento_do_evento FOREIGN KEY (empresa_id, evento_id)
    REFERENCES public.eventos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT contatos_de_evento_do_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT contatos_de_evento_resposta_com_hora CHECK ((resposta = 'pendente') = (respondeu_em IS NULL))
);
CREATE INDEX contatos_de_evento_por_contato ON public.contatos_de_evento (empresa_id, contato_id);
COMMENT ON TABLE public.contatos_de_evento IS
  'Os contatos (clientes) de cada evento (M13-04), com a resposta pela página do link e a chave do link.';
COMMENT ON COLUMN public.contatos_de_evento.empresa_id IS '[sistema] Empresa do evento.';
COMMENT ON COLUMN public.contatos_de_evento.evento_id IS '[sistema] O evento (ou a série).';
COMMENT ON COLUMN public.contatos_de_evento.contato_id IS '[sistema] O contato convidado.';
COMMENT ON COLUMN public.contatos_de_evento.resposta IS '[pessoal] pendente, vou, nao_vou ou remarcar.';
COMMENT ON COLUMN public.contatos_de_evento.respondeu_em IS '[sistema] Quando respondeu.';
COMMENT ON COLUMN public.contatos_de_evento.recado IS
  '[pessoal] O que o contato escreveu ao pedir para remarcar ou ao cancelar.';
COMMENT ON COLUMN public.contatos_de_evento.chave IS
  '[sensivel] A chave do link do convite. O link leva também a assinatura do servidor, que não é guardada.';
COMMENT ON COLUMN public.contatos_de_evento.convidado_em IS '[sistema] Quando o contato entrou no evento.';
ALTER TABLE public.contatos_de_evento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contatos_de_evento FORCE ROW LEVEL SECURITY;
CREATE POLICY contatos_de_evento_da_empresa_ativa ON public.contatos_de_evento
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.lembretes_ao_contato (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  evento_id uuid NOT NULL,
  contato_id uuid NOT NULL,
  inicio_da_ocorrencia timestamptz NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('lembrete', 'sem_resposta')),
  minutos integer NOT NULL CHECK (minutos BETWEEN 0 AND 10080),
  whatsapp boolean NOT NULL DEFAULT false,
  email boolean NOT NULL DEFAULT false,
  motivo text CHECK (length(motivo) <= 300),
  enviado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (evento_id, contato_id, inicio_da_ocorrencia, tipo, minutos),
  CONSTRAINT lembretes_ao_contato_do_evento FOREIGN KEY (empresa_id, evento_id)
    REFERENCES public.eventos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT lembretes_ao_contato_do_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX lembretes_ao_contato_antigos ON public.lembretes_ao_contato (enviado_em);
COMMENT ON TABLE public.lembretes_ao_contato IS
  'Os lembretes aos contatos de um evento que já saíram, e o aviso ao responsável de que o contato não respondeu (M13-04). Cada um vai uma vez só por vez do evento. 30 dias.';
COMMENT ON COLUMN public.lembretes_ao_contato.empresa_id IS '[sistema] Empresa do evento.';
COMMENT ON COLUMN public.lembretes_ao_contato.evento_id IS '[sistema] O evento (ou a série).';
COMMENT ON COLUMN public.lembretes_ao_contato.contato_id IS '[sistema] O contato.';
COMMENT ON COLUMN public.lembretes_ao_contato.inicio_da_ocorrencia IS '[sistema] O começo da vez do evento.';
COMMENT ON COLUMN public.lembretes_ao_contato.tipo IS
  '[sistema] lembrete (ao contato) ou sem_resposta (o aviso ao responsável de que o contato não confirmou).';
COMMENT ON COLUMN public.lembretes_ao_contato.minutos IS '[sistema] Quantos minutos antes do começo.';
COMMENT ON COLUMN public.lembretes_ao_contato.whatsapp IS '[sistema] Saiu pelo WhatsApp.';
COMMENT ON COLUMN public.lembretes_ao_contato.email IS '[sistema] Saiu por e-mail.';
COMMENT ON COLUMN public.lembretes_ao_contato.motivo IS '[sistema] Por que não saiu (ou por que saiu só por um canal).';
COMMENT ON COLUMN public.lembretes_ao_contato.enviado_em IS '[sistema] Quando foi cuidado.';
ALTER TABLE public.lembretes_ao_contato ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lembretes_ao_contato FORCE ROW LEVEL SECURITY;
CREATE POLICY lembretes_ao_contato_da_empresa_ativa ON public.lembretes_ao_contato
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

ALTER TABLE public.emails_aos_contatos
  ADD COLUMN evento_id uuid,
  ADD CONSTRAINT emails_aos_contatos_evento FOREIGN KEY (empresa_id, evento_id)
    REFERENCES public.eventos (empresa_id, id) ON DELETE SET NULL (evento_id),
  DROP CONSTRAINT emails_aos_contatos_tipo_check,
  ADD CONSTRAINT emails_aos_contatos_tipo_check CHECK (
    tipo IN ('venda_fechada', 'fatura_do_periodo', 'lembrete_da_regua', 'envio_da_cobranca', 'resposta_do_chamado',
             'pesquisa_de_satisfacao', 'confirmacao_do_chamado', 'convite_de_evento', 'lembrete_de_evento')),
  DROP CONSTRAINT emails_aos_contatos_lancamento_ids_check,
  ADD CONSTRAINT emails_aos_contatos_lancamento_ids_check CHECK (
    cardinality(lancamento_ids) <= 60
    AND (tipo IN ('resposta_do_chamado', 'pesquisa_de_satisfacao', 'confirmacao_do_chamado', 'convite_de_evento',
                  'lembrete_de_evento')
         OR cardinality(lancamento_ids) >= 1)),
  DROP CONSTRAINT emails_aos_contatos_de_onde,
  ADD CONSTRAINT emails_aos_contatos_de_onde CHECK (
    (tipo = 'venda_fechada' AND proposta_id IS NOT NULL) OR (tipo = 'fatura_do_periodo' AND contrato_id IS NOT NULL)
    OR (tipo IN ('lembrete_da_regua', 'envio_da_cobranca', 'pesquisa_de_satisfacao')
        AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR (tipo IN ('resposta_do_chamado', 'confirmacao_do_chamado')
        AND chamado_id IS NOT NULL AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR (tipo IN ('convite_de_evento', 'lembrete_de_evento')
        AND evento_id IS NOT NULL AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR situacao <> 'pendente'
  );
CREATE INDEX emails_aos_contatos_do_evento ON public.emails_aos_contatos (empresa_id, evento_id)
  WHERE evento_id IS NOT NULL;
COMMENT ON COLUMN public.emails_aos_contatos.evento_id IS
  '[sistema] O evento do convite ou do lembrete (M13-04).';
COMMENT ON COLUMN public.emails_aos_contatos.tipo IS
  '[empresa] venda_fechada (no aceite), fatura_do_periodo (no período do contrato), lembrete_da_regua, '
  'envio_da_cobranca (uma pessoa mandou o link pela ficha da conta), resposta_do_chamado (M11-03), '
  'pesquisa_de_satisfacao (M11-11), confirmacao_do_chamado (o pedido do "não achei" da central chegou), '
  'convite_de_evento ou lembrete_de_evento (M13-04, com o arquivo de agenda).';

-- Para a página pública do convite: a empresa, o evento e o contato da chave, só ids.
CREATE FUNCTION public.convite_do_link(chave_do_link uuid)
  RETURNS TABLE (empresa_id uuid, evento_id uuid, contato_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT x.empresa_id, x.evento_id, x.contato_id FROM public.contatos_de_evento x WHERE x.chave = chave_do_link
  $$;
COMMENT ON FUNCTION public.convite_do_link(uuid) IS
  'Para a página pública do convite (M13-04): a empresa, o evento e o contato da chave do link. Só ids.';
REVOKE EXECUTE ON FUNCTION public.convite_do_link(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.convite_do_link(uuid) TO mago_app;

ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa', 'mencao_em_conversa',
  'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo', 'whatsapp_desvinculado',
  'midia_vencendo', 'lead_quente', 'proposta_aceita', 'proposta_recusada', 'cadencia_respondida',
  'negocio_para_voce', 'resumo_da_venda_sem_humano', 'lancamento_vencendo', 'lancamento_vencido', 'reembolso_pedido',
  'reembolso_decidido', 'reembolso_pago', 'pagamento_recebido', 'pagamento_estornado', 'pagamentos_com_falha',
  'contrato_reajuste', 'contrato_terminando', 'contrato_renovado', 'contrato_sem_cobranca', 'regua_parada',
  'email_ao_cliente_falhou', 'chamado_para_voce', 'chamado_na_fila', 'prazo_do_chamado_perto',
  'prazo_do_chamado_estourado', 'mensagem_no_chamado', 'sugestao_no_chamado', 'artigo_sugerido', 'entrega_aprovada',
  'ajuste_pedido', 'entrega_sem_resposta', 'comentario_do_cliente', 'nota_baixa', 'triagem_falhou',
  'memoria_para_aprovar', 'resumo_da_memoria', 'achados_da_memoria', 'agente_prova_passou', 'agente_prova_barrou',
  'agente_prova_caiu', 'agente_prova_sem_rodar', 'voz_em_tempo_real_perto_do_limite', 'rotina_sem_etiqueta',
  'voz_reserva_entrou', 'conexao_caiu', 'conexoes_paradas', 'agenda_mudou_nos_dois_lados',
  'cliente_respondeu_ao_evento', 'cliente_sem_resposta_ao_evento', 'lembrete_ao_cliente_falhou'));

-- Down Migration
DELETE FROM public.avisos WHERE tipo IN ('cliente_respondeu_ao_evento', 'cliente_sem_resposta_ao_evento', 'lembrete_ao_cliente_falhou');
ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa', 'mencao_em_conversa',
  'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo', 'whatsapp_desvinculado',
  'midia_vencendo', 'lead_quente', 'proposta_aceita', 'proposta_recusada', 'cadencia_respondida',
  'negocio_para_voce', 'resumo_da_venda_sem_humano', 'lancamento_vencendo', 'lancamento_vencido', 'reembolso_pedido',
  'reembolso_decidido', 'reembolso_pago', 'pagamento_recebido', 'pagamento_estornado', 'pagamentos_com_falha',
  'contrato_reajuste', 'contrato_terminando', 'contrato_renovado', 'contrato_sem_cobranca', 'regua_parada',
  'email_ao_cliente_falhou', 'chamado_para_voce', 'chamado_na_fila', 'prazo_do_chamado_perto',
  'prazo_do_chamado_estourado', 'mensagem_no_chamado', 'sugestao_no_chamado', 'artigo_sugerido', 'entrega_aprovada',
  'ajuste_pedido', 'entrega_sem_resposta', 'comentario_do_cliente', 'nota_baixa', 'triagem_falhou',
  'memoria_para_aprovar', 'resumo_da_memoria', 'achados_da_memoria', 'agente_prova_passou', 'agente_prova_barrou',
  'agente_prova_caiu', 'agente_prova_sem_rodar', 'voz_em_tempo_real_perto_do_limite', 'rotina_sem_etiqueta',
  'voz_reserva_entrou', 'conexao_caiu', 'conexoes_paradas', 'agenda_mudou_nos_dois_lados'));
DROP FUNCTION public.convite_do_link(uuid);
DELETE FROM public.emails_aos_contatos WHERE tipo IN ('convite_de_evento', 'lembrete_de_evento');
DROP INDEX public.emails_aos_contatos_do_evento;
ALTER TABLE public.emails_aos_contatos
  DROP CONSTRAINT emails_aos_contatos_tipo_check,
  ADD CONSTRAINT emails_aos_contatos_tipo_check CHECK (
    tipo IN ('venda_fechada', 'fatura_do_periodo', 'lembrete_da_regua', 'envio_da_cobranca', 'resposta_do_chamado',
             'pesquisa_de_satisfacao', 'confirmacao_do_chamado')),
  DROP CONSTRAINT emails_aos_contatos_lancamento_ids_check,
  ADD CONSTRAINT emails_aos_contatos_lancamento_ids_check CHECK (
    cardinality(lancamento_ids) <= 60
    AND (tipo IN ('resposta_do_chamado', 'pesquisa_de_satisfacao', 'confirmacao_do_chamado')
         OR cardinality(lancamento_ids) >= 1)),
  DROP CONSTRAINT emails_aos_contatos_de_onde,
  ADD CONSTRAINT emails_aos_contatos_de_onde CHECK (
    (tipo = 'venda_fechada' AND proposta_id IS NOT NULL) OR (tipo = 'fatura_do_periodo' AND contrato_id IS NOT NULL)
    OR (tipo IN ('lembrete_da_regua', 'envio_da_cobranca', 'pesquisa_de_satisfacao')
        AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR (tipo IN ('resposta_do_chamado', 'confirmacao_do_chamado')
        AND chamado_id IS NOT NULL AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR situacao <> 'pendente'
  );
COMMENT ON COLUMN public.emails_aos_contatos.tipo IS
  '[empresa] venda_fechada (no aceite), fatura_do_periodo (no período do contrato), lembrete_da_regua, '
  'envio_da_cobranca (uma pessoa mandou o link pela ficha da conta), resposta_do_chamado (M11-03), '
  'pesquisa_de_satisfacao (M11-11) ou confirmacao_do_chamado (o pedido do "não achei" da central chegou).';
ALTER TABLE public.emails_aos_contatos DROP CONSTRAINT emails_aos_contatos_evento, DROP COLUMN evento_id;
DROP TABLE public.lembretes_ao_contato;
DROP TABLE public.contatos_de_evento;
ALTER TABLE public.agenda_da_empresa DROP COLUMN lembretes_ao_contato;
DROP INDEX public.eventos_do_chamado;
DROP INDEX public.eventos_do_negocio;
ALTER TABLE public.eventos
  DROP CONSTRAINT eventos_chamado,
  DROP CONSTRAINT eventos_negocio,
  DROP COLUMN lembretes_ao_contato,
  DROP COLUMN chamado_id,
  DROP COLUMN negocio_id;
ALTER TABLE public.contatos DROP COLUMN horario_comercial;
