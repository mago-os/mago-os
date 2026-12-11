-- M10-08: régua de cobrança (decisão 0091). Lembretes antes e depois do vencimento das contas a receber com cobrança
-- no Asaas, pela conversa do cliente.
-- 1. reguas_de_cobranca: as réguas da empresa (uma é a padrão), desligadas ao nascer, com a hora do envio.
-- 2. passos_de_regua: os passos (dias em relação ao vencimento, texto pronto ou orientação para o agente).
-- 3. envios_de_regua: cada lembrete que saiu (ou ficou de fora), por cobrança, um por passo.
-- 4. lancamentos_financeiros.regua_parada_em, regua_parada_motivo e regua_retomada_em: a régua do lançamento parada
--    (o contato respondeu ou uma pessoa parou) e retomada.
-- 5. contratos_financeiros.regua_id: a régua própria do contrato.
-- 6. A execução do agente que escreve o lembrete (tipo de atendimento 'regua'), o aviso 'regua_parada' e
--    empresas_com_regua() para a verificação a cada minuto (só ids).
-- Explicado em docs/banco/decisoes.md, seção 97.

-- Up Migration

CREATE TABLE public.reguas_de_cobranca (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 80),
  ativa boolean NOT NULL DEFAULT false,
  padrao boolean NOT NULL DEFAULT false,
  hora_do_envio time NOT NULL DEFAULT '09:00',
  criada_por uuid,
  criada_em timestamptz NOT NULL DEFAULT now(),
  atualizada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reguas_de_cobranca_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT reguas_de_cobranca_criada_por FOREIGN KEY (empresa_id, criada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (criada_por)
);
CREATE UNIQUE INDEX reguas_de_cobranca_nome_unico ON public.reguas_de_cobranca (empresa_id, lower(nome));
CREATE UNIQUE INDEX reguas_de_cobranca_uma_padrao ON public.reguas_de_cobranca (empresa_id) WHERE padrao;
COMMENT ON TABLE public.reguas_de_cobranca IS 'As réguas de cobrança da empresa (lembretes antes e depois do vencimento). Nada se apaga.';
COMMENT ON COLUMN public.reguas_de_cobranca.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.reguas_de_cobranca.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.reguas_de_cobranca.nome IS '[empresa] Nome da régua.';
COMMENT ON COLUMN public.reguas_de_cobranca.ativa IS '[empresa] Ligada (desligada, nenhum lembrete sai).';
COMMENT ON COLUMN public.reguas_de_cobranca.padrao IS '[empresa] A régua das contas sem contrato e dos contratos sem régua própria.';
COMMENT ON COLUMN public.reguas_de_cobranca.hora_do_envio IS '[empresa] A hora em que os lembretes saem (no fuso da empresa).';
COMMENT ON COLUMN public.reguas_de_cobranca.criada_por IS '[sistema] Quem criou.';
COMMENT ON COLUMN public.reguas_de_cobranca.criada_em IS '[sistema] Quando foi criada.';
COMMENT ON COLUMN public.reguas_de_cobranca.atualizada_em IS '[sistema] Última mudança.';

CREATE TABLE public.passos_de_regua (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  regua_id uuid NOT NULL,
  ordem smallint NOT NULL CHECK (ordem BETWEEN 0 AND 9),
  dias smallint NOT NULL CHECK (dias BETWEEN -30 AND 60),
  modo text NOT NULL CHECK (modo IN ('texto', 'agente')),
  texto text NOT NULL CHECK (length(trim(texto)) BETWEEN 1 AND 2000),
  PRIMARY KEY (regua_id, ordem),
  CONSTRAINT passos_de_regua_um_por_dia UNIQUE (regua_id, dias),
  CONSTRAINT passos_de_regua_regua FOREIGN KEY (empresa_id, regua_id)
    REFERENCES public.reguas_de_cobranca (empresa_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE public.passos_de_regua IS 'Os passos de cada régua, em ordem de dia.';
COMMENT ON COLUMN public.passos_de_regua.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.passos_de_regua.regua_id IS '[sistema] A régua.';
COMMENT ON COLUMN public.passos_de_regua.ordem IS '[empresa] Ordem do passo (a partir de 0).';
COMMENT ON COLUMN public.passos_de_regua.dias IS '[empresa] Dias em relação ao vencimento (negativo antes, 0 no dia, positivo depois).';
COMMENT ON COLUMN public.passos_de_regua.modo IS '[empresa] texto (sai como está) ou agente (o agente escreve pela orientação).';
COMMENT ON COLUMN public.passos_de_regua.texto IS '[empresa] O texto da mensagem, ou a orientação para o agente.';

CREATE TABLE public.envios_de_regua (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  regua_id uuid NOT NULL,
  lancamento_id uuid NOT NULL,
  cobranca_id uuid NOT NULL,
  contato_id uuid NOT NULL,
  dias smallint NOT NULL CHECK (dias BETWEEN -30 AND 60),
  pulado boolean NOT NULL DEFAULT false,
  mensagem_id uuid,
  execucao_id uuid,
  enviado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT envios_de_regua_um_por_passo UNIQUE (cobranca_id, regua_id, dias),
  CONSTRAINT envios_de_regua_regua FOREIGN KEY (empresa_id, regua_id)
    REFERENCES public.reguas_de_cobranca (empresa_id, id),
  CONSTRAINT envios_de_regua_lancamento FOREIGN KEY (empresa_id, lancamento_id)
    REFERENCES public.lancamentos_financeiros (empresa_id, id),
  CONSTRAINT envios_de_regua_cobranca FOREIGN KEY (empresa_id, cobranca_id)
    REFERENCES public.cobrancas (empresa_id, id),
  CONSTRAINT envios_de_regua_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id),
  CONSTRAINT envios_de_regua_mensagem FOREIGN KEY (empresa_id, mensagem_id)
    REFERENCES public.mensagens_com_contatos (empresa_id, id) ON DELETE SET NULL (mensagem_id),
  CONSTRAINT envios_de_regua_execucao FOREIGN KEY (empresa_id, execucao_id)
    REFERENCES public.execucoes_de_agente (empresa_id, id) ON DELETE SET NULL (execucao_id),
  CONSTRAINT envios_de_regua_pulado_sem_mensagem CHECK (NOT pulado OR (mensagem_id IS NULL AND execucao_id IS NULL))
);
CREATE INDEX envios_de_regua_por_contato ON public.envios_de_regua (empresa_id, contato_id, enviado_em) WHERE NOT pulado;
CREATE INDEX envios_de_regua_por_lancamento ON public.envios_de_regua (empresa_id, lancamento_id, enviado_em);
COMMENT ON TABLE public.envios_de_regua IS 'Cada lembrete da régua que saiu (a mensagem, ou a execução do agente que escreve), ou que ficou de fora.';
COMMENT ON COLUMN public.envios_de_regua.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.envios_de_regua.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.envios_de_regua.regua_id IS '[sistema] A régua.';
COMMENT ON COLUMN public.envios_de_regua.lancamento_id IS '[sistema] O lançamento a receber.';
COMMENT ON COLUMN public.envios_de_regua.cobranca_id IS '[sistema] A cobrança cujo link foi no lembrete.';
COMMENT ON COLUMN public.envios_de_regua.contato_id IS '[sistema] O contato (para o limite por semana).';
COMMENT ON COLUMN public.envios_de_regua.dias IS '[sistema] O passo (dias em relação ao vencimento).';
COMMENT ON COLUMN public.envios_de_regua.pulado IS '[sistema] O passo ficou de fora (antes da cobrança, ou a régua ficou para trás).';
COMMENT ON COLUMN public.envios_de_regua.mensagem_id IS '[sistema] A mensagem que saiu.';
COMMENT ON COLUMN public.envios_de_regua.execucao_id IS '[sistema] A execução do agente que escreve o lembrete.';
COMMENT ON COLUMN public.envios_de_regua.enviado_em IS '[sistema] Quando saiu.';

ALTER TABLE public.reguas_de_cobranca ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reguas_de_cobranca FORCE ROW LEVEL SECURITY;
ALTER TABLE public.passos_de_regua ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passos_de_regua FORCE ROW LEVEL SECURITY;
ALTER TABLE public.envios_de_regua ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.envios_de_regua FORCE ROW LEVEL SECURITY;
-- Réguas: sem DELETE (desligar é a situação). Passos: a lista é trocada inteira. Envios: sem DELETE.
CREATE POLICY reguas_de_cobranca_ler ON public.reguas_de_cobranca
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY reguas_de_cobranca_criar ON public.reguas_de_cobranca
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY reguas_de_cobranca_mudar ON public.reguas_de_cobranca
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY passos_de_regua_da_empresa_ativa ON public.passos_de_regua
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY envios_de_regua_ler ON public.envios_de_regua
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY envios_de_regua_criar ON public.envios_de_regua
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY envios_de_regua_mudar ON public.envios_de_regua
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

ALTER TABLE public.lancamentos_financeiros
  ADD COLUMN regua_parada_em timestamptz,
  ADD COLUMN regua_parada_motivo text CHECK (length(regua_parada_motivo) <= 300),
  ADD COLUMN regua_retomada_em timestamptz,
  ADD CONSTRAINT lancamentos_financeiros_regua_parada_diz_por_que
    CHECK ((regua_parada_em IS NULL) = (regua_parada_motivo IS NULL));
COMMENT ON COLUMN public.lancamentos_financeiros.regua_parada_em IS '[sistema] Quando a régua de cobrança deste lançamento parou.';
COMMENT ON COLUMN public.lancamentos_financeiros.regua_parada_motivo IS '[sistema] Por que parou (sem texto do contato).';
COMMENT ON COLUMN public.lancamentos_financeiros.regua_retomada_em IS '[sistema] Quando uma pessoa retomou a régua (as respostas antes disso não contam).';

ALTER TABLE public.contratos_financeiros
  ADD COLUMN regua_id uuid,
  ADD CONSTRAINT contratos_financeiros_regua FOREIGN KEY (empresa_id, regua_id)
    REFERENCES public.reguas_de_cobranca (empresa_id, id);
COMMENT ON COLUMN public.contratos_financeiros.regua_id IS '[empresa] A régua de cobrança própria do contrato (nula: a padrão da empresa).';

ALTER TABLE public.execucoes_de_agente DROP CONSTRAINT execucoes_de_agente_tipo_de_atendimento_check,
  ADD CONSTRAINT execucoes_de_agente_tipo_de_atendimento_check
    CHECK (tipo_de_atendimento IN ('atender', 'sugerir', 'resumir', 'cadencia', 'regua'));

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

-- A verificação a cada minuto: as empresas com alguma régua ligada (só ids).
CREATE FUNCTION public.empresas_com_regua()
  RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT DISTINCT r.empresa_id FROM public.reguas_de_cobranca r WHERE r.ativa
  $$;
COMMENT ON FUNCTION public.empresas_com_regua() IS 'A verificação da régua de cobrança: as empresas com alguma régua ligada. Só ids.';
REVOKE EXECUTE ON FUNCTION public.empresas_com_regua() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.empresas_com_regua() TO mago_app;

-- Down Migration

DROP FUNCTION public.empresas_com_regua();
DELETE FROM public.avisos WHERE tipo = 'regua_parada';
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
UPDATE public.execucoes_de_agente SET tipo_de_atendimento = 'atender' WHERE tipo_de_atendimento = 'regua';
ALTER TABLE public.execucoes_de_agente DROP CONSTRAINT execucoes_de_agente_tipo_de_atendimento_check,
  ADD CONSTRAINT execucoes_de_agente_tipo_de_atendimento_check
    CHECK (tipo_de_atendimento IN ('atender', 'sugerir', 'resumir', 'cadencia'));
ALTER TABLE public.contratos_financeiros DROP CONSTRAINT contratos_financeiros_regua, DROP COLUMN regua_id;
ALTER TABLE public.lancamentos_financeiros
  DROP CONSTRAINT lancamentos_financeiros_regua_parada_diz_por_que,
  DROP COLUMN regua_retomada_em,
  DROP COLUMN regua_parada_motivo,
  DROP COLUMN regua_parada_em;
DROP TABLE public.envios_de_regua;
DROP TABLE public.passos_de_regua;
DROP TABLE public.reguas_de_cobranca;
