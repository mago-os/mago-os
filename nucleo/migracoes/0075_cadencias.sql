-- M9-09: cadências de follow-up (decisão 0077). As cadências da empresa com os passos, as regras (silêncio e limite
-- por semana), as inscrições dos negócios e os envios, a cadência de cada etapa do funil, o contato que pediu para não
-- receber mensagens automáticas, a execução do agente que escreve o passo e o aviso novo. Contrato em
-- contratos/src/vendas/cadencias.ts. Explicado em docs/banco/decisoes.md, seção 78.

-- Up Migration

CREATE TABLE public.cadencias (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 80),
  ativa boolean NOT NULL DEFAULT true,
  criada_por uuid,
  criada_em timestamptz NOT NULL DEFAULT now(),
  atualizada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cadencias_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT cadencias_criada_por FOREIGN KEY (empresa_id, criada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (criada_por)
);
CREATE UNIQUE INDEX cadencias_nome_unico ON public.cadencias (empresa_id, lower(nome));
COMMENT ON TABLE public.cadencias IS 'As cadências de follow-up da empresa (sequências de mensagens com espera). Nada se apaga.';
COMMENT ON COLUMN public.cadencias.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.cadencias.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.cadencias.nome IS '[empresa] Nome da cadência.';
COMMENT ON COLUMN public.cadencias.ativa IS '[empresa] Ligada (desligada, ninguém entra e as inscrições param).';
COMMENT ON COLUMN public.cadencias.criada_por IS '[sistema] Quem criou.';
COMMENT ON COLUMN public.cadencias.criada_em IS '[sistema] Quando foi criada.';
COMMENT ON COLUMN public.cadencias.atualizada_em IS '[sistema] Última mudança.';

CREATE TABLE public.passos_de_cadencia (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  cadencia_id uuid NOT NULL,
  ordem smallint NOT NULL CHECK (ordem BETWEEN 0 AND 9),
  espera_em_dias smallint NOT NULL CHECK (espera_em_dias BETWEEN 0 AND 60),
  modo text NOT NULL CHECK (modo IN ('texto', 'agente')),
  texto text NOT NULL CHECK (length(trim(texto)) BETWEEN 1 AND 2000),
  PRIMARY KEY (cadencia_id, ordem),
  CONSTRAINT passos_de_cadencia_cadencia FOREIGN KEY (empresa_id, cadencia_id)
    REFERENCES public.cadencias (empresa_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE public.passos_de_cadencia IS 'Os passos de cada cadência, em ordem.';
COMMENT ON COLUMN public.passos_de_cadencia.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.passos_de_cadencia.cadencia_id IS '[sistema] A cadência.';
COMMENT ON COLUMN public.passos_de_cadencia.ordem IS '[empresa] Ordem do passo (a partir de 0).';
COMMENT ON COLUMN public.passos_de_cadencia.espera_em_dias IS '[empresa] Dias depois do passo anterior (no primeiro, depois de entrar).';
COMMENT ON COLUMN public.passos_de_cadencia.modo IS '[empresa] texto (sai como está) ou agente (o agente escreve pela orientação).';
COMMENT ON COLUMN public.passos_de_cadencia.texto IS '[empresa] O texto da mensagem, ou a orientação para o agente.';

CREATE TABLE public.regras_de_cadencia (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas (id) ON DELETE CASCADE,
  silencio_inicio time NOT NULL DEFAULT '21:00',
  silencio_fim time NOT NULL DEFAULT '08:00',
  limite_por_semana smallint NOT NULL DEFAULT 3 CHECK (limite_por_semana BETWEEN 1 AND 14),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.regras_de_cadencia IS 'As regras da empresa para todas as cadências (uma linha por empresa; sem ela, o padrão).';
COMMENT ON COLUMN public.regras_de_cadencia.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.regras_de_cadencia.silencio_inicio IS '[empresa] Começo do horário de silêncio (no fuso da empresa).';
COMMENT ON COLUMN public.regras_de_cadencia.silencio_fim IS '[empresa] Fim do horário de silêncio.';
COMMENT ON COLUMN public.regras_de_cadencia.limite_por_semana IS '[empresa] Mensagens automáticas por contato em 7 dias.';
COMMENT ON COLUMN public.regras_de_cadencia.atualizado_em IS '[sistema] Última mudança.';

CREATE TABLE public.inscricoes_em_cadencia (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  cadencia_id uuid NOT NULL,
  negocio_id uuid NOT NULL,
  contato_id uuid NOT NULL,
  situacao text NOT NULL DEFAULT 'ativa' CHECK (situacao IN ('ativa', 'respondeu', 'saiu', 'concluida', 'parada')),
  origem text NOT NULL CHECK (origem IN ('manual', 'agente', 'etapa')),
  proximo_passo smallint CHECK (proximo_passo BETWEEN 0 AND 9),
  proximo_em timestamptz,
  motivo text CHECK (length(motivo) <= 300),
  entrou_por uuid,
  entrou_por_agente_id uuid,
  entrou_em timestamptz NOT NULL DEFAULT now(),
  terminou_em timestamptz,
  CONSTRAINT inscricoes_em_cadencia_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT inscricoes_em_cadencia_cadencia FOREIGN KEY (empresa_id, cadencia_id)
    REFERENCES public.cadencias (empresa_id, id),
  CONSTRAINT inscricoes_em_cadencia_negocio FOREIGN KEY (empresa_id, negocio_id)
    REFERENCES public.negocios (empresa_id, id),
  CONSTRAINT inscricoes_em_cadencia_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id),
  CONSTRAINT inscricoes_em_cadencia_entrou_por FOREIGN KEY (empresa_id, entrou_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (entrou_por),
  CONSTRAINT inscricoes_em_cadencia_agente FOREIGN KEY (empresa_id, entrou_por_agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (entrou_por_agente_id),
  CONSTRAINT inscricoes_em_cadencia_ativa_tem_proximo CHECK (
    (situacao = 'ativa') = (proximo_em IS NOT NULL AND proximo_passo IS NOT NULL)),
  CONSTRAINT inscricoes_em_cadencia_terminou CHECK ((situacao = 'ativa') = (terminou_em IS NULL))
);
-- Um negócio fica em uma cadência ativa por vez.
CREATE UNIQUE INDEX inscricoes_em_cadencia_uma_ativa ON public.inscricoes_em_cadencia (empresa_id, negocio_id)
  WHERE situacao = 'ativa';
CREATE INDEX inscricoes_em_cadencia_na_hora ON public.inscricoes_em_cadencia (empresa_id, proximo_em)
  WHERE situacao = 'ativa';
CREATE INDEX inscricoes_em_cadencia_respondidas ON public.inscricoes_em_cadencia (empresa_id, terminou_em)
  WHERE situacao = 'respondeu';
COMMENT ON TABLE public.inscricoes_em_cadencia IS 'Os negócios nas cadências: o próximo passo, quando sai e como terminou.';
COMMENT ON COLUMN public.inscricoes_em_cadencia.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.inscricoes_em_cadencia.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.inscricoes_em_cadencia.cadencia_id IS '[sistema] A cadência.';
COMMENT ON COLUMN public.inscricoes_em_cadencia.negocio_id IS '[sistema] O negócio.';
COMMENT ON COLUMN public.inscricoes_em_cadencia.contato_id IS '[sistema] O contato do negócio (quem recebe).';
COMMENT ON COLUMN public.inscricoes_em_cadencia.situacao IS '[sistema] ativa, respondeu, saiu, concluida ou parada.';
COMMENT ON COLUMN public.inscricoes_em_cadencia.origem IS '[sistema] Como entrou: manual, agente ou etapa.';
COMMENT ON COLUMN public.inscricoes_em_cadencia.proximo_passo IS '[sistema] O próximo passo (a partir de 0).';
COMMENT ON COLUMN public.inscricoes_em_cadencia.proximo_em IS '[sistema] Quando sai o próximo passo.';
COMMENT ON COLUMN public.inscricoes_em_cadencia.motivo IS '[sistema] Por que parou (sem texto do contato).';
COMMENT ON COLUMN public.inscricoes_em_cadencia.entrou_por IS '[sistema] Quem pôs (pessoa), ou em nome de quem o agente pôs.';
COMMENT ON COLUMN public.inscricoes_em_cadencia.entrou_por_agente_id IS '[sistema] Agente que pôs.';
COMMENT ON COLUMN public.inscricoes_em_cadencia.entrou_em IS '[sistema] Quando entrou.';
COMMENT ON COLUMN public.inscricoes_em_cadencia.terminou_em IS '[sistema] Quando terminou.';

CREATE TABLE public.envios_de_cadencia (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  inscricao_id uuid NOT NULL,
  contato_id uuid NOT NULL,
  passo smallint NOT NULL CHECK (passo BETWEEN 0 AND 9),
  mensagem_id uuid,
  execucao_id uuid,
  enviado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT envios_de_cadencia_inscricao FOREIGN KEY (empresa_id, inscricao_id)
    REFERENCES public.inscricoes_em_cadencia (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT envios_de_cadencia_mensagem FOREIGN KEY (empresa_id, mensagem_id)
    REFERENCES public.mensagens_com_contatos (empresa_id, id) ON DELETE SET NULL (mensagem_id),
  CONSTRAINT envios_de_cadencia_execucao FOREIGN KEY (empresa_id, execucao_id)
    REFERENCES public.execucoes_de_agente (empresa_id, id) ON DELETE SET NULL (execucao_id)
);
CREATE INDEX envios_de_cadencia_por_contato ON public.envios_de_cadencia (empresa_id, contato_id, enviado_em);
CREATE INDEX envios_de_cadencia_por_inscricao ON public.envios_de_cadencia (empresa_id, inscricao_id, passo);
COMMENT ON TABLE public.envios_de_cadencia IS 'Cada passo que saiu (a mensagem, ou a execução do agente que escreve).';
COMMENT ON COLUMN public.envios_de_cadencia.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.envios_de_cadencia.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.envios_de_cadencia.inscricao_id IS '[sistema] A inscrição.';
COMMENT ON COLUMN public.envios_de_cadencia.contato_id IS '[sistema] O contato (para o limite por semana).';
COMMENT ON COLUMN public.envios_de_cadencia.passo IS '[sistema] O passo (a partir de 0).';
COMMENT ON COLUMN public.envios_de_cadencia.mensagem_id IS '[sistema] A mensagem que saiu.';
COMMENT ON COLUMN public.envios_de_cadencia.execucao_id IS '[sistema] A execução do agente que escreve o passo.';
COMMENT ON COLUMN public.envios_de_cadencia.enviado_em IS '[sistema] Quando saiu.';

ALTER TABLE public.cadencias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cadencias FORCE ROW LEVEL SECURITY;
ALTER TABLE public.passos_de_cadencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passos_de_cadencia FORCE ROW LEVEL SECURITY;
ALTER TABLE public.regras_de_cadencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.regras_de_cadencia FORCE ROW LEVEL SECURITY;
ALTER TABLE public.inscricoes_em_cadencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inscricoes_em_cadencia FORCE ROW LEVEL SECURITY;
ALTER TABLE public.envios_de_cadencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.envios_de_cadencia FORCE ROW LEVEL SECURITY;
-- Cadências: sem DELETE (desligar é a situação). Passos: a lista é trocada inteira.
CREATE POLICY cadencias_ler ON public.cadencias FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY cadencias_criar ON public.cadencias FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY cadencias_mudar ON public.cadencias
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY passos_de_cadencia_da_empresa_ativa ON public.passos_de_cadencia
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY regras_de_cadencia_da_empresa_ativa ON public.regras_de_cadencia
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY inscricoes_em_cadencia_ler ON public.inscricoes_em_cadencia
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY inscricoes_em_cadencia_criar ON public.inscricoes_em_cadencia
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY inscricoes_em_cadencia_mudar ON public.inscricoes_em_cadencia
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY envios_de_cadencia_ler ON public.envios_de_cadencia
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY envios_de_cadencia_criar ON public.envios_de_cadencia
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY envios_de_cadencia_mudar ON public.envios_de_cadencia
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A cadência de cada etapa do funil.
ALTER TABLE public.etapas_de_funil
  ADD COLUMN cadencia_id uuid,
  ADD CONSTRAINT etapas_de_funil_cadencia FOREIGN KEY (empresa_id, cadencia_id)
    REFERENCES public.cadencias (empresa_id, id) ON DELETE SET NULL (cadencia_id);
COMMENT ON COLUMN public.etapas_de_funil.cadencia_id IS '[empresa] O negócio que chega a esta etapa entra nesta cadência.';

-- O contato que pediu para não receber mensagens automáticas.
ALTER TABLE public.contatos ADD COLUMN sem_mensagens_automaticas_em timestamptz;
COMMENT ON COLUMN public.contatos.sem_mensagens_automaticas_em IS
  '[sistema] Quando o contato pediu para não receber mensagens automáticas (as cadências não mandam mais nada).';

-- A execução do agente que escreve um passo da cadência.
ALTER TABLE public.execucoes_de_agente DROP CONSTRAINT execucoes_de_agente_tipo_de_atendimento_check,
  ADD CONSTRAINT execucoes_de_agente_tipo_de_atendimento_check
    CHECK (tipo_de_atendimento IN ('atender', 'sugerir', 'resumir', 'cadencia'));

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
  'cadencia_respondida'));

-- A verificação a cada minuto: as empresas com inscrições ativas (só ids).
CREATE FUNCTION public.empresas_com_cadencias()
  RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT DISTINCT i.empresa_id FROM public.inscricoes_em_cadencia i
     WHERE i.situacao = 'ativa' OR (i.situacao = 'respondeu' AND i.terminou_em > now() - interval '30 days')
  $$;
COMMENT ON FUNCTION public.empresas_com_cadencias() IS 'A verificação das cadências: empresas com inscrições ativas ou respondidas nos últimos 30 dias (para o pedido de sair que vem depois). Só ids.';
REVOKE EXECUTE ON FUNCTION public.empresas_com_cadencias() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.empresas_com_cadencias() TO mago_app;

-- Down Migration

DROP FUNCTION public.empresas_com_cadencias();
DELETE FROM public.avisos WHERE tipo = 'cadencia_respondida';
ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa',
  'mencao_em_conversa', 'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo',
  'whatsapp_desvinculado', 'midia_vencendo', 'lead_quente', 'proposta_aceita', 'proposta_recusada'));
UPDATE public.execucoes_de_agente SET tipo_de_atendimento = 'atender' WHERE tipo_de_atendimento = 'cadencia';
ALTER TABLE public.execucoes_de_agente DROP CONSTRAINT execucoes_de_agente_tipo_de_atendimento_check,
  ADD CONSTRAINT execucoes_de_agente_tipo_de_atendimento_check
    CHECK (tipo_de_atendimento IN ('atender', 'sugerir', 'resumir'));
ALTER TABLE public.contatos DROP COLUMN sem_mensagens_automaticas_em;
ALTER TABLE public.etapas_de_funil DROP CONSTRAINT etapas_de_funil_cadencia, DROP COLUMN cadencia_id;
DROP TABLE public.envios_de_cadencia;
DROP TABLE public.inscricoes_em_cadencia;
DROP TABLE public.regras_de_cadencia;
DROP TABLE public.passos_de_cadencia;
DROP TABLE public.cadencias;
