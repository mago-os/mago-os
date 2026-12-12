-- M10-13: e-mails ao cliente da venda fechada e da fatura de cada período do contrato (decisão 0096).
-- 1. emails_aos_contatos: a fila e o registro dos e-mails que a empresa manda ao contato pelo Mago OS. Nasce
--    "pendente" (ou "sem_email", quando o contato não tem e-mail) na mesma transação do aceite ou do período do
--    contrato; a rotina manda e marca "enviado" ou, depois de 3 tentativas, "falhou" (com aviso ao responsável).
-- 2. emails_para_enviar(agora): o que a rotina manda em todas as empresas (só ids).
-- 3. Aviso novo: email_ao_cliente_falhou.
-- 4. empresas.email: o e-mail da empresa para os clientes (Dados da empresa); a resposta dos e-mails ao cliente vai
--    para ele (sem ele, para o e-mail de quem cuida da conta).
-- Explicado em docs/banco/decisoes.md, seção 100.

-- Up Migration

ALTER TABLE public.empresas
  ADD COLUMN email text CHECK (email IS NULL OR (email = lower(trim(email)) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    AND length(email) <= 254));
COMMENT ON COLUMN public.empresas.email IS
  '[empresa] E-mail da empresa para os clientes (opcional): as respostas aos e-mails de venda e de cobrança chegam nele.';

CREATE TABLE public.emails_aos_contatos (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('venda_fechada', 'fatura_do_periodo')),
  contato_id uuid NOT NULL,
  para text CHECK (para IS NULL OR (para = lower(trim(para)) AND length(para) BETWEEN 3 AND 254)),
  lancamento_ids uuid[] NOT NULL CHECK (cardinality(lancamento_ids) BETWEEN 1 AND 60),
  proposta_id uuid,
  contrato_id uuid,
  situacao text NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'enviado', 'falhou', 'sem_email')),
  motivo text CHECK (motivo IS NULL OR length(motivo) <= 500),
  tentativas smallint NOT NULL DEFAULT 0 CHECK (tentativas BETWEEN 0 AND 10),
  proxima_tentativa_em timestamptz NOT NULL DEFAULT now(),
  criado_em timestamptz NOT NULL DEFAULT now(),
  enviado_em timestamptz,
  CONSTRAINT emails_aos_contatos_sem_email_sem_para CHECK ((situacao = 'sem_email') = (para IS NULL)),
  CONSTRAINT emails_aos_contatos_de_onde CHECK (
    (tipo = 'venda_fechada' AND proposta_id IS NOT NULL) OR (tipo = 'fatura_do_periodo' AND contrato_id IS NOT NULL)
    OR situacao <> 'pendente'
  ),
  CONSTRAINT emails_aos_contatos_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT emails_aos_contatos_proposta FOREIGN KEY (empresa_id, proposta_id)
    REFERENCES public.propostas (empresa_id, id) ON DELETE SET NULL (proposta_id),
  CONSTRAINT emails_aos_contatos_contrato FOREIGN KEY (empresa_id, contrato_id)
    REFERENCES public.contratos_financeiros (empresa_id, id) ON DELETE SET NULL (contrato_id)
);
COMMENT ON TABLE public.emails_aos_contatos IS
  'Os e-mails da empresa ao contato pelo Mago OS (M10-13): a venda fechada e a fatura de cada período do contrato.';
COMMENT ON COLUMN public.emails_aos_contatos.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.emails_aos_contatos.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.emails_aos_contatos.tipo IS '[empresa] venda_fechada (no aceite) ou fatura_do_periodo (no período do contrato).';
COMMENT ON COLUMN public.emails_aos_contatos.contato_id IS '[empresa] O contato que recebe.';
COMMENT ON COLUMN public.emails_aos_contatos.para IS '[pessoal] O e-mail do contato no momento do envio (nulo: o contato não tinha e-mail).';
COMMENT ON COLUMN public.emails_aos_contatos.lancamento_ids IS '[empresa] As contas a receber do e-mail (as parcelas da venda, ou o período).';
COMMENT ON COLUMN public.emails_aos_contatos.proposta_id IS '[empresa] A proposta aceita (venda fechada).';
COMMENT ON COLUMN public.emails_aos_contatos.contrato_id IS '[empresa] O contrato (fatura do período).';
COMMENT ON COLUMN public.emails_aos_contatos.situacao IS '[sistema] pendente, enviado, falhou ou sem_email.';
COMMENT ON COLUMN public.emails_aos_contatos.motivo IS '[sistema] Por que não saiu (falhou ou sem_email).';
COMMENT ON COLUMN public.emails_aos_contatos.tentativas IS '[sistema] Quantas vezes a rotina tentou mandar.';
COMMENT ON COLUMN public.emails_aos_contatos.proxima_tentativa_em IS '[sistema] Quando a rotina tenta de novo.';
COMMENT ON COLUMN public.emails_aos_contatos.criado_em IS '[sistema] Quando entrou na fila.';
COMMENT ON COLUMN public.emails_aos_contatos.enviado_em IS '[sistema] Quando o provedor aceitou o e-mail.';
CREATE INDEX emails_aos_contatos_pendentes ON public.emails_aos_contatos (proxima_tentativa_em)
  WHERE situacao = 'pendente';
CREATE INDEX emails_aos_contatos_lancamentos ON public.emails_aos_contatos USING gin (lancamento_ids);

ALTER TABLE public.emails_aos_contatos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emails_aos_contatos FORCE ROW LEVEL SECURITY;
-- Sem DELETE: o registro fica (sai com o contato ou a empresa).
CREATE POLICY emails_aos_contatos_ler ON public.emails_aos_contatos
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY emails_aos_contatos_criar ON public.emails_aos_contatos
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY emails_aos_contatos_mudar ON public.emails_aos_contatos
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A rotina a cada minuto: os e-mails pendentes de todas as empresas (só ids).
CREATE FUNCTION public.emails_para_enviar(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, email_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT m.empresa_id, m.id FROM public.emails_aos_contatos m
     WHERE m.situacao = 'pendente' AND m.proxima_tentativa_em <= agora
     ORDER BY m.proxima_tentativa_em
     LIMIT 200
  $$;
COMMENT ON FUNCTION public.emails_para_enviar(timestamptz) IS
  'A rotina dos e-mails ao contato (M10-13): os pendentes de todas as empresas. Só ids.';
REVOKE EXECUTE ON FUNCTION public.emails_para_enviar(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.emails_para_enviar(timestamptz) TO mago_app;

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
  'email_ao_cliente_falhou'));

-- Down Migration

DELETE FROM public.avisos WHERE tipo = 'email_ao_cliente_falhou';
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
  'contrato_reajuste', 'contrato_terminando', 'contrato_renovado', 'contrato_sem_cobranca', 'regua_parada'));
DROP FUNCTION public.emails_para_enviar(timestamptz);
DROP TABLE public.emails_aos_contatos;
ALTER TABLE public.empresas DROP COLUMN email;
