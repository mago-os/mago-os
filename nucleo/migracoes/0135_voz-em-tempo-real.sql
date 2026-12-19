-- M12-16 (decisão 0134): a voz em tempo real paga com o coordenador.
-- 1. contas_de_ia: o provedor google (Gemini, só por chave de API, sem endereço) e a escolha da conta da voz em tempo
--    real (modelo, preço por minuto e, na ElevenLabs, o id do agente criado na conta dela), uma por empresa.
-- 2. configuracoes_de_voz: quem pode usar a voz em tempo real (ninguém, todos ou alguns perfis e pessoas), a voz e o
--    limite mensal de gasto, com o mês em que o aviso dos 80% já foi.
-- 3. preferencias_de_voz: a escolha de cada pessoa (voz do aparelho ou em tempo real) e o aceite do aviso.
-- 4. sessoes_de_voz: cada sessão em tempo real, com os minutos contados (o gasto entra em consumo_de_ia).
-- 5. consumo_de_ia.tipo aceita 'voz_em_tempo_real', com a pessoa; avisos ganham o tipo do limite perto do fim.
-- Ver docs/banco/decisoes.md, seção 138.

-- Up Migration

ALTER TABLE public.contas_de_ia
  DROP CONSTRAINT contas_de_ia_provedor_check,
  DROP CONSTRAINT contas_de_ia_credencial_do_provedor,
  ADD CONSTRAINT contas_de_ia_provedor_check
    CHECK (provedor IN ('anthropic', 'compativel_openai', 'chatgpt', 'elevenlabs', 'google')),
  ADD CONSTRAINT contas_de_ia_credencial_do_provedor CHECK (
    (provedor = 'anthropic')
    OR (provedor = 'compativel_openai' AND credencial = 'chave_de_api')
    OR (provedor = 'chatgpt' AND credencial = 'assinatura')
    OR (provedor = 'elevenlabs' AND credencial = 'chave_de_api')
    OR (provedor = 'google' AND credencial = 'chave_de_api')
  ),
  ADD COLUMN modelo_de_tempo_real text CHECK (length(modelo_de_tempo_real) BETWEEN 1 AND 120),
  ADD COLUMN preco_do_tempo_real integer CHECK (preco_do_tempo_real BETWEEN 0 AND 10000000),
  ADD COLUMN agente_no_provedor text CHECK (agente_no_provedor ~ '^[A-Za-z0-9_-]{1,120}$'),
  ADD CONSTRAINT contas_de_ia_tempo_real_por_chave
    CHECK (modelo_de_tempo_real IS NULL OR (credencial = 'chave_de_api' AND provedor IN ('compativel_openai', 'elevenlabs', 'google')));
CREATE UNIQUE INDEX contas_de_ia_um_tempo_real ON public.contas_de_ia (empresa_id) WHERE modelo_de_tempo_real IS NOT NULL;
COMMENT ON COLUMN public.contas_de_ia.provedor IS
  '[empresa] anthropic, compativel_openai (OpenAI e parecidos, pelo endereço), chatgpt (só assinatura), elevenlabs (só voz, M12-14) ou google (Gemini, só a voz em tempo real por enquanto, M12-16).';
COMMENT ON COLUMN public.contas_de_ia.modelo_de_tempo_real IS
  '[empresa] O modelo da voz em tempo real com o coordenador (M12-16); nulo: esta conta não é a da voz em tempo real.';
COMMENT ON COLUMN public.contas_de_ia.preco_do_tempo_real IS
  '[empresa] Preço da voz em tempo real em microdólares por minuto de sessão, ajustado pelo administrador (nulo: o de referência).';
COMMENT ON COLUMN public.contas_de_ia.agente_no_provedor IS
  '[sistema] Na ElevenLabs, o id do agente "Mago OS" que o sistema criou na conta dela para a voz em tempo real.';

CREATE TABLE public.configuracoes_de_voz (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas (id) ON DELETE CASCADE,
  tempo_real text NOT NULL DEFAULT 'ninguem' CHECK (tempo_real IN ('ninguem', 'todos', 'alguns')),
  perfis text[] NOT NULL DEFAULT '{}'
    CHECK (perfis <@ ARRAY['administrador', 'gestor_area', 'funcionario']::text[]),
  pessoas uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(pessoas) <= 500),
  voz text CHECK (voz ~ '^[A-Za-z0-9_-]{1,60}$'),
  limite_mensal integer CHECK (limite_mensal BETWEEN 0 AND 10000000),
  avisou_no_mes date,
  atualizada_por uuid REFERENCES public.pessoas (id) ON DELETE SET NULL,
  atualizada_em timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.configuracoes_de_voz IS
  'Quem pode usar a voz em tempo real paga na empresa (M12-16) e o limite mensal de gasto com ela.';
COMMENT ON COLUMN public.configuracoes_de_voz.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.configuracoes_de_voz.tempo_real IS
  '[empresa] Quem pode usar: ninguem (o padrão), todos ou alguns (os perfis e as pessoas da lista).';
COMMENT ON COLUMN public.configuracoes_de_voz.perfis IS '[empresa] Os perfis liberados, quando tempo_real = alguns.';
COMMENT ON COLUMN public.configuracoes_de_voz.pessoas IS '[empresa] As pessoas liberadas, quando tempo_real = alguns.';
COMMENT ON COLUMN public.configuracoes_de_voz.voz IS '[empresa] A voz do provedor (nula: a padrão dele).';
COMMENT ON COLUMN public.configuracoes_de_voz.limite_mensal IS
  '[empresa] Limite mensal de gasto com a voz em tempo real, em centavos de dólar (nulo: só o teto da empresa).';
COMMENT ON COLUMN public.configuracoes_de_voz.avisou_no_mes IS
  '[sistema] O mês (dia 1) em que o aviso dos 80% do limite já foi, para avisar uma vez por mês.';
COMMENT ON COLUMN public.configuracoes_de_voz.atualizada_por IS '[sistema] Quem mudou por último.';
COMMENT ON COLUMN public.configuracoes_de_voz.atualizada_em IS '[sistema] Quando mudou por último.';
ALTER TABLE public.configuracoes_de_voz ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracoes_de_voz FORCE ROW LEVEL SECURITY;
CREATE POLICY configuracoes_de_voz_da_empresa ON public.configuracoes_de_voz FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.preferencias_de_voz (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  pessoa_id uuid NOT NULL,
  voz text NOT NULL DEFAULT 'aparelho' CHECK (voz IN ('aparelho', 'tempo_real')),
  aviso_aceito_em timestamptz,
  atualizada_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, pessoa_id),
  CONSTRAINT preferencias_de_voz_da_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE
);
COMMENT ON TABLE public.preferencias_de_voz IS 'A voz que cada pessoa usa na conversa falada (M12-16).';
COMMENT ON COLUMN public.preferencias_de_voz.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.preferencias_de_voz.pessoa_id IS '[sistema] A pessoa.';
COMMENT ON COLUMN public.preferencias_de_voz.voz IS '[pessoal] aparelho (o padrão, grátis) ou tempo_real (paga).';
COMMENT ON COLUMN public.preferencias_de_voz.aviso_aceito_em IS
  '[pessoal] Quando a pessoa viu o aviso de que o áudio vai para o provedor de voz.';
COMMENT ON COLUMN public.preferencias_de_voz.atualizada_em IS '[sistema] Quando mudou por último.';
ALTER TABLE public.preferencias_de_voz ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preferencias_de_voz FORCE ROW LEVEL SECURITY;
CREATE POLICY preferencias_de_voz_da_empresa ON public.preferencias_de_voz FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.sessoes_de_voz (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  pessoa_id uuid NOT NULL,
  conta_id uuid,
  provedor text NOT NULL CHECK (provedor IN ('compativel_openai', 'elevenlabs', 'google', 'falso')),
  modelo text NOT NULL CHECK (length(modelo) BETWEEN 1 AND 120),
  iniciada_em timestamptz NOT NULL DEFAULT now(),
  ultimo_sinal_em timestamptz NOT NULL DEFAULT now(),
  encerrada_em timestamptz,
  minutos integer NOT NULL DEFAULT 0 CHECK (minutos BETWEEN 0 AND 1440),
  motivo_do_fim text CHECK (length(motivo_do_fim) BETWEEN 1 AND 200),
  CONSTRAINT sessoes_de_voz_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT sessoes_de_voz_da_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE,
  CONSTRAINT sessoes_de_voz_da_conta FOREIGN KEY (empresa_id, conta_id)
    REFERENCES public.contas_de_ia (empresa_id, id) ON DELETE SET NULL (conta_id),
  CONSTRAINT sessoes_de_voz_fim CHECK ((encerrada_em IS NULL) = (motivo_do_fim IS NULL))
);
CREATE INDEX sessoes_de_voz_abertas ON public.sessoes_de_voz (empresa_id, pessoa_id) WHERE encerrada_em IS NULL;
COMMENT ON TABLE public.sessoes_de_voz IS
  'Cada conversa na voz em tempo real (M12-16): o áudio vai do aparelho direto ao provedor; aqui ficam os minutos.';
COMMENT ON COLUMN public.sessoes_de_voz.id IS '[sistema] Identificador da sessão.';
COMMENT ON COLUMN public.sessoes_de_voz.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.sessoes_de_voz.pessoa_id IS '[sistema] Quem conversou.';
COMMENT ON COLUMN public.sessoes_de_voz.conta_id IS '[sistema] A conta de IA da voz em tempo real (nula se apagada).';
COMMENT ON COLUMN public.sessoes_de_voz.provedor IS '[sistema] O provedor (falso só nos testes).';
COMMENT ON COLUMN public.sessoes_de_voz.modelo IS '[sistema] O modelo usado.';
COMMENT ON COLUMN public.sessoes_de_voz.iniciada_em IS '[sistema] Quando a sessão abriu.';
COMMENT ON COLUMN public.sessoes_de_voz.ultimo_sinal_em IS
  '[sistema] O último minuto avisado pela tela; sem sinal por 2 minutos, a sessão é dada por encerrada.';
COMMENT ON COLUMN public.sessoes_de_voz.encerrada_em IS '[sistema] Quando a sessão terminou.';
COMMENT ON COLUMN public.sessoes_de_voz.minutos IS '[sistema] Os minutos contados (cada um entra no consumo).';
COMMENT ON COLUMN public.sessoes_de_voz.motivo_do_fim IS
  '[sistema] Por que terminou (a pessoa encerrou, sem sinal, sem fala, limite, 15 minutos).';
ALTER TABLE public.sessoes_de_voz ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessoes_de_voz FORCE ROW LEVEL SECURITY;
CREATE POLICY sessoes_de_voz_da_empresa ON public.sessoes_de_voz FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

ALTER TABLE public.consumo_de_ia DROP CONSTRAINT consumo_de_ia_tipo_check;
ALTER TABLE public.consumo_de_ia ADD CONSTRAINT consumo_de_ia_tipo_check
  CHECK (tipo IN ('modelo', 'transcricao', 'voz', 'voz_em_tempo_real'));
ALTER TABLE public.consumo_de_ia ADD COLUMN pessoa_id uuid REFERENCES public.pessoas (id) ON DELETE SET NULL;
-- A voz em tempo real não tem agente (é da pessoa que conversa com o coordenador).
ALTER TABLE public.consumo_de_ia DROP CONSTRAINT consumo_com_agente;
ALTER TABLE public.consumo_de_ia ADD CONSTRAINT consumo_com_agente
  CHECK (tipo IN ('transcricao', 'voz_em_tempo_real') OR agente_id IS NOT NULL);
COMMENT ON COLUMN public.consumo_de_ia.tipo IS
  '[sistema] modelo (tokens), transcricao (minutos de áudio), voz (segundos falados, M12-14) ou voz_em_tempo_real (minutos de sessão com o coordenador, M12-16).';
COMMENT ON COLUMN public.consumo_de_ia.pessoa_id IS
  '[sistema] Na voz em tempo real, quem conversou (o gasto do mês por pessoa).';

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
  'entrega_aprovada', 'ajuste_pedido', 'entrega_sem_resposta', 'comentario_do_cliente', 'nota_baixa',
  'triagem_falhou',
  'memoria_para_aprovar', 'resumo_da_memoria', 'achados_da_memoria',
  'agente_prova_passou', 'agente_prova_barrou', 'agente_prova_caiu', 'agente_prova_sem_rodar',
  'voz_em_tempo_real_perto_do_limite'));

-- Down Migration

DELETE FROM public.avisos WHERE tipo = 'voz_em_tempo_real_perto_do_limite';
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
  'entrega_aprovada', 'ajuste_pedido', 'entrega_sem_resposta', 'comentario_do_cliente', 'nota_baixa',
  'triagem_falhou',
  'memoria_para_aprovar', 'resumo_da_memoria', 'achados_da_memoria',
  'agente_prova_passou', 'agente_prova_barrou', 'agente_prova_caiu', 'agente_prova_sem_rodar'));
DELETE FROM public.consumo_de_ia WHERE tipo = 'voz_em_tempo_real';
ALTER TABLE public.consumo_de_ia DROP CONSTRAINT consumo_com_agente;
ALTER TABLE public.consumo_de_ia ADD CONSTRAINT consumo_com_agente CHECK (tipo = 'transcricao' OR agente_id IS NOT NULL);
ALTER TABLE public.consumo_de_ia DROP COLUMN pessoa_id;
ALTER TABLE public.consumo_de_ia DROP CONSTRAINT consumo_de_ia_tipo_check;
ALTER TABLE public.consumo_de_ia ADD CONSTRAINT consumo_de_ia_tipo_check CHECK (tipo IN ('modelo', 'transcricao', 'voz'));
DROP TABLE public.sessoes_de_voz;
DROP TABLE public.preferencias_de_voz;
DROP TABLE public.configuracoes_de_voz;
DELETE FROM public.contas_de_ia WHERE provedor = 'google';
DROP INDEX public.contas_de_ia_um_tempo_real;
ALTER TABLE public.contas_de_ia
  DROP CONSTRAINT contas_de_ia_tempo_real_por_chave,
  DROP COLUMN agente_no_provedor,
  DROP COLUMN preco_do_tempo_real,
  DROP COLUMN modelo_de_tempo_real,
  DROP CONSTRAINT contas_de_ia_credencial_do_provedor,
  DROP CONSTRAINT contas_de_ia_provedor_check,
  ADD CONSTRAINT contas_de_ia_provedor_check CHECK (provedor IN ('anthropic', 'compativel_openai', 'chatgpt', 'elevenlabs')),
  ADD CONSTRAINT contas_de_ia_credencial_do_provedor CHECK (
    (provedor = 'anthropic')
    OR (provedor = 'compativel_openai' AND credencial = 'chave_de_api')
    OR (provedor = 'chatgpt' AND credencial = 'assinatura')
    OR (provedor = 'elevenlabs' AND credencial = 'chave_de_api')
  );
COMMENT ON COLUMN public.contas_de_ia.provedor IS
  '[empresa] anthropic, compativel_openai (OpenAI e parecidos, pelo endereço), chatgpt (só assinatura) ou elevenlabs (só voz, M12-14).';
