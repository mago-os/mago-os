-- M11-02: filas, categorias, prazos (SLA) e horário do atendimento (contrato em contratos/src/atendimento/filas.ts,
-- decisão 0103).
-- 1. filas_de_atendimento e membros_da_fila: quem atende cada tipo de chamado, com o gestor, a distribuição (manual ou
--    rodízio), uma fila padrão por empresa e a disponibilidade de cada pessoa (fora e férias).
-- 2. categorias_de_chamado: árvore de dois níveis, com a fila e a prioridade padrão.
-- 3. regras_de_prazo: minutos para responder e para resolver, por prioridade e, se quiser, por categoria ou contrato.
-- 4. feriados_do_atendimento e o horário em configuracoes_do_atendimento (com o percentual do aviso).
-- 5. chamados: categoria, fila, "na fila" (ninguém pegou ainda) e o relógio do prazo (minutos contados, desde quando
--    conta, os prazos e os avisos já dados).
-- 6. chamados_com_prazo_para_avisar(agora): o que a rotina do sistema avisa em todas as empresas (só ids).
-- 7. Avisos novos: chamado_na_fila, prazo_do_chamado_perto e prazo_do_chamado_estourado.
-- Explicado em docs/banco/decisoes.md, seção 106.

-- Up Migration

CREATE TABLE public.filas_de_atendimento (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 80),
  gestor_pessoa_id uuid,
  distribuicao text NOT NULL DEFAULT 'manual' CHECK (distribuicao IN ('manual', 'rodizio')),
  padrao boolean NOT NULL DEFAULT false,
  criada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT filas_de_atendimento_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT filas_de_atendimento_gestor FOREIGN KEY (empresa_id, gestor_pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id)
);
CREATE UNIQUE INDEX filas_de_atendimento_nome ON public.filas_de_atendimento (empresa_id, lower(trim(nome)));
CREATE UNIQUE INDEX filas_de_atendimento_uma_padrao ON public.filas_de_atendimento (empresa_id) WHERE padrao;
COMMENT ON TABLE public.filas_de_atendimento IS
  'Filas do atendimento (M11-02): quem atende cada tipo de chamado, com o gestor e a distribuição.';
COMMENT ON COLUMN public.filas_de_atendimento.id IS '[sistema] Identificador da fila.';
COMMENT ON COLUMN public.filas_de_atendimento.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.filas_de_atendimento.nome IS '[empresa] Nome (ex.: Suporte, Financeiro).';
COMMENT ON COLUMN public.filas_de_atendimento.gestor_pessoa_id IS
  '[empresa] Gestor da fila: com quem o chamado fica enquanto ninguém pega.';
COMMENT ON COLUMN public.filas_de_atendimento.distribuicao IS '[empresa] manual (quem pegar primeiro) ou rodizio.';
COMMENT ON COLUMN public.filas_de_atendimento.padrao IS '[empresa] A fila padrão da empresa (uma só).';
COMMENT ON COLUMN public.filas_de_atendimento.criada_em IS '[sistema] Quando foi criada.';

CREATE TABLE public.membros_da_fila (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  fila_id uuid NOT NULL,
  pessoa_id uuid,
  agente_id uuid,
  disponivel boolean NOT NULL DEFAULT true,
  ausente_ate date,
  ultimo_chamado_em timestamptz,
  CONSTRAINT membros_da_fila_fila FOREIGN KEY (empresa_id, fila_id)
    REFERENCES public.filas_de_atendimento (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT membros_da_fila_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT membros_da_fila_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT membros_da_fila_um CHECK (num_nonnulls(pessoa_id, agente_id) = 1)
);
CREATE UNIQUE INDEX membros_da_fila_pessoa_unica ON public.membros_da_fila (fila_id, pessoa_id) WHERE pessoa_id IS NOT NULL;
CREATE UNIQUE INDEX membros_da_fila_agente_unico ON public.membros_da_fila (fila_id, agente_id) WHERE agente_id IS NOT NULL;
CREATE INDEX membros_da_fila_por_pessoa ON public.membros_da_fila (empresa_id, pessoa_id) WHERE pessoa_id IS NOT NULL;
COMMENT ON TABLE public.membros_da_fila IS 'As pessoas e os agentes de cada fila (M11-02). Só as pessoas entram no rodízio.';
COMMENT ON COLUMN public.membros_da_fila.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.membros_da_fila.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.membros_da_fila.fila_id IS '[sistema] Fila.';
COMMENT ON COLUMN public.membros_da_fila.pessoa_id IS '[empresa] Pessoa da fila.';
COMMENT ON COLUMN public.membros_da_fila.agente_id IS '[empresa] Agente da fila.';
COMMENT ON COLUMN public.membros_da_fila.disponivel IS
  '[empresa] A pessoa está disponível (falso: marcou fora, não recebe pelo rodízio).';
COMMENT ON COLUMN public.membros_da_fila.ausente_ate IS '[empresa] De férias até este dia (inclusive).';
COMMENT ON COLUMN public.membros_da_fila.ultimo_chamado_em IS '[sistema] Último chamado recebido pelo rodízio.';

CREATE TABLE public.categorias_de_chamado (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 80),
  pai_id uuid,
  fila_id uuid,
  prioridade_padrao text CHECK (prioridade_padrao IN ('baixa', 'normal', 'alta', 'urgente')),
  ativa boolean NOT NULL DEFAULT true,
  criada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT categorias_de_chamado_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT categorias_de_chamado_pai FOREIGN KEY (empresa_id, pai_id)
    REFERENCES public.categorias_de_chamado (empresa_id, id),
  CONSTRAINT categorias_de_chamado_fila FOREIGN KEY (empresa_id, fila_id)
    REFERENCES public.filas_de_atendimento (empresa_id, id) ON DELETE SET NULL (fila_id),
  CONSTRAINT categorias_de_chamado_nao_e_pai_de_si CHECK (pai_id IS NULL OR pai_id <> id)
);
CREATE UNIQUE INDEX categorias_de_chamado_nome ON public.categorias_de_chamado
  (empresa_id, coalesce(pai_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(trim(nome)));
COMMENT ON TABLE public.categorias_de_chamado IS
  'Categorias dos chamados (M11-02), em dois níveis no máximo, com a fila e a prioridade padrão.';
COMMENT ON COLUMN public.categorias_de_chamado.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.categorias_de_chamado.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.categorias_de_chamado.nome IS '[empresa] Nome (ex.: Segunda via).';
COMMENT ON COLUMN public.categorias_de_chamado.pai_id IS '[empresa] A categoria de cima (ex.: Financeiro).';
COMMENT ON COLUMN public.categorias_de_chamado.fila_id IS '[empresa] Fila que atende esta categoria.';
COMMENT ON COLUMN public.categorias_de_chamado.prioridade_padrao IS '[empresa] Prioridade do chamado novo.';
COMMENT ON COLUMN public.categorias_de_chamado.ativa IS '[empresa] Aparece para escolher (falso: arquivada).';
COMMENT ON COLUMN public.categorias_de_chamado.criada_em IS '[sistema] Quando foi criada.';

-- Dois níveis no máximo: a de cima não pode ter pai.
CREATE FUNCTION public.categoria_de_dois_niveis() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF NEW.pai_id IS NOT NULL AND (
         EXISTS (SELECT 1 FROM public.categorias_de_chamado c WHERE c.id = NEW.pai_id AND c.pai_id IS NOT NULL)
         OR EXISTS (SELECT 1 FROM public.categorias_de_chamado c WHERE c.pai_id = NEW.id)) THEN
      RAISE EXCEPTION 'a categoria tem no máximo dois níveis' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END
  $$;
COMMENT ON FUNCTION public.categoria_de_dois_niveis() IS 'As categorias de chamado têm no máximo dois níveis.';
CREATE TRIGGER categoria_de_dois_niveis BEFORE INSERT OR UPDATE OF pai_id ON public.categorias_de_chamado
  FOR EACH ROW EXECUTE FUNCTION public.categoria_de_dois_niveis();

CREATE TABLE public.regras_de_prazo (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  prioridade text NOT NULL CHECK (prioridade IN ('baixa', 'normal', 'alta', 'urgente')),
  categoria_id uuid,
  contrato_id uuid,
  minutos_para_responder integer CHECK (minutos_para_responder BETWEEN 1 AND 43200),
  minutos_para_resolver integer CHECK (minutos_para_resolver BETWEEN 1 AND 43200),
  criada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT regras_de_prazo_categoria FOREIGN KEY (empresa_id, categoria_id)
    REFERENCES public.categorias_de_chamado (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT regras_de_prazo_contrato FOREIGN KEY (empresa_id, contrato_id)
    REFERENCES public.contratos_financeiros (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT regras_de_prazo_um_alvo CHECK (num_nonnulls(categoria_id, contrato_id) <= 1)
);
CREATE UNIQUE INDEX regras_de_prazo_unica ON public.regras_de_prazo (empresa_id, prioridade, categoria_id, contrato_id)
  NULLS NOT DISTINCT;
COMMENT ON TABLE public.regras_de_prazo IS
  'Prazos do atendimento (M11-02), em minutos de horário de atendimento: o mais específico vale.';
COMMENT ON COLUMN public.regras_de_prazo.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.regras_de_prazo.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.regras_de_prazo.prioridade IS '[empresa] Prioridade a que a regra vale.';
COMMENT ON COLUMN public.regras_de_prazo.categoria_id IS '[empresa] Só para esta categoria (e as de baixo).';
COMMENT ON COLUMN public.regras_de_prazo.contrato_id IS '[empresa] Só para os chamados deste contrato.';
COMMENT ON COLUMN public.regras_de_prazo.minutos_para_responder IS '[empresa] Prazo da primeira resposta (nulo: sem).';
COMMENT ON COLUMN public.regras_de_prazo.minutos_para_resolver IS '[empresa] Prazo da solução (nulo: sem).';
COMMENT ON COLUMN public.regras_de_prazo.criada_em IS '[sistema] Quando foi criada.';

CREATE TABLE public.feriados_do_atendimento (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  dia date NOT NULL,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 80),
  CONSTRAINT feriados_do_atendimento_dia UNIQUE (empresa_id, dia)
);
COMMENT ON TABLE public.feriados_do_atendimento IS 'Feriados em que o prazo do atendimento não conta (M11-02).';
COMMENT ON COLUMN public.feriados_do_atendimento.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.feriados_do_atendimento.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.feriados_do_atendimento.dia IS '[empresa] O dia.';
COMMENT ON COLUMN public.feriados_do_atendimento.nome IS '[empresa] Nome do feriado.';

ALTER TABLE public.configuracoes_do_atendimento
  ADD COLUMN horario jsonb CHECK (horario IS NULL OR jsonb_typeof(horario) = 'object'),
  ADD COLUMN percentual_do_aviso smallint NOT NULL DEFAULT 80 CHECK (percentual_do_aviso BETWEEN 50 AND 95);
COMMENT ON COLUMN public.configuracoes_do_atendimento.horario IS
  '[empresa] Horário de atendimento por dia da semana ("0" domingo a "6" sábado), com os intervalos HH:MM (nulo: o padrão, segunda a sexta das 8h às 18h).';
COMMENT ON COLUMN public.configuracoes_do_atendimento.percentual_do_aviso IS
  '[empresa] Com quanto do prazo gasto sai o aviso de perto de estourar.';

ALTER TABLE public.chamados
  ADD COLUMN categoria_id uuid,
  ADD COLUMN fila_id uuid,
  ADD COLUMN na_fila boolean NOT NULL DEFAULT false,
  ADD COLUMN minutos_para_responder integer,
  ADD COLUMN minutos_para_resolver integer,
  ADD COLUMN minutos_contados integer NOT NULL DEFAULT 0 CHECK (minutos_contados >= 0),
  ADD COLUMN contando_desde timestamptz,
  ADD COLUMN responder_ate timestamptz,
  ADD COLUMN avisar_resposta_em timestamptz,
  ADD COLUMN resolver_ate timestamptz,
  ADD COLUMN avisar_solucao_em timestamptz,
  ADD COLUMN avisou_resposta_perto boolean NOT NULL DEFAULT false,
  ADD COLUMN avisou_solucao_perto boolean NOT NULL DEFAULT false,
  ADD COLUMN estourou_resposta boolean NOT NULL DEFAULT false,
  ADD COLUMN estourou_solucao boolean NOT NULL DEFAULT false,
  ADD COLUMN avisou_resposta_estourada boolean NOT NULL DEFAULT false,
  ADD COLUMN avisou_solucao_estourada boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT chamados_categoria FOREIGN KEY (empresa_id, categoria_id)
    REFERENCES public.categorias_de_chamado (empresa_id, id),
  ADD CONSTRAINT chamados_fila FOREIGN KEY (empresa_id, fila_id)
    REFERENCES public.filas_de_atendimento (empresa_id, id) ON DELETE SET NULL (fila_id);
CREATE INDEX chamados_por_fila ON public.chamados (empresa_id, fila_id) WHERE situacao NOT IN ('resolvido', 'fechado');
CREATE INDEX chamados_com_aviso_de_prazo ON public.chamados (least(avisar_resposta_em, avisar_solucao_em))
  WHERE contando_desde IS NOT NULL;
COMMENT ON COLUMN public.chamados.categoria_id IS '[empresa] Categoria do chamado.';
COMMENT ON COLUMN public.chamados.fila_id IS '[empresa] Fila que atende o chamado.';
COMMENT ON COLUMN public.chamados.na_fila IS
  '[sistema] Ninguém da fila pegou ainda (o responsável é provisório: quem cuida da fila).';
COMMENT ON COLUMN public.chamados.minutos_para_responder IS
  '[sistema] Prazo da primeira resposta, em minutos de horário de atendimento (copiado da regra; nulo: sem prazo).';
COMMENT ON COLUMN public.chamados.minutos_para_resolver IS
  '[sistema] Prazo da solução, em minutos de horário de atendimento (copiado da regra; nulo: sem prazo).';
COMMENT ON COLUMN public.chamados.minutos_contados IS
  '[sistema] Minutos de horário de atendimento já contados antes da última parada do relógio.';
COMMENT ON COLUMN public.chamados.contando_desde IS '[sistema] Desde quando o relógio conta (nulo: parado).';
COMMENT ON COLUMN public.chamados.responder_ate IS '[sistema] Até quando responder (nulo: respondido, sem prazo ou parado).';
COMMENT ON COLUMN public.chamados.avisar_resposta_em IS '[sistema] Quando avisar que a resposta está perto do prazo.';
COMMENT ON COLUMN public.chamados.resolver_ate IS '[sistema] Até quando resolver (nulo: sem prazo ou parado).';
COMMENT ON COLUMN public.chamados.avisar_solucao_em IS '[sistema] Quando avisar que a solução está perto do prazo.';
COMMENT ON COLUMN public.chamados.avisou_resposta_perto IS '[sistema] Já avisou que a resposta está perto do prazo.';
COMMENT ON COLUMN public.chamados.avisou_solucao_perto IS '[sistema] Já avisou que a solução está perto do prazo.';
COMMENT ON COLUMN public.chamados.estourou_resposta IS '[sistema] A primeira resposta passou do prazo.';
COMMENT ON COLUMN public.chamados.estourou_solucao IS '[sistema] A solução passou do prazo.';
COMMENT ON COLUMN public.chamados.avisou_resposta_estourada IS '[sistema] Já avisou que a resposta estourou o prazo.';
COMMENT ON COLUMN public.chamados.avisou_solucao_estourada IS '[sistema] Já avisou que a solução estourou o prazo.';

ALTER TABLE public.filas_de_atendimento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.filas_de_atendimento FORCE ROW LEVEL SECURITY;
ALTER TABLE public.membros_da_fila ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membros_da_fila FORCE ROW LEVEL SECURITY;
ALTER TABLE public.categorias_de_chamado ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categorias_de_chamado FORCE ROW LEVEL SECURITY;
ALTER TABLE public.regras_de_prazo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.regras_de_prazo FORCE ROW LEVEL SECURITY;
ALTER TABLE public.feriados_do_atendimento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feriados_do_atendimento FORCE ROW LEVEL SECURITY;
CREATE POLICY filas_de_atendimento_da_empresa_ativa ON public.filas_de_atendimento
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY membros_da_fila_da_empresa_ativa ON public.membros_da_fila
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
-- Categorias: sem DELETE (os chamados apontam para elas; arquivar é ativa = false).
CREATE POLICY categorias_de_chamado_ler ON public.categorias_de_chamado
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY categorias_de_chamado_criar ON public.categorias_de_chamado
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY categorias_de_chamado_mudar ON public.categorias_de_chamado
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY regras_de_prazo_da_empresa_ativa ON public.regras_de_prazo
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY feriados_do_atendimento_da_empresa_ativa ON public.feriados_do_atendimento
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A rotina do sistema: os chamados com o relógio contando que passaram do momento de avisar (só ids).
CREATE FUNCTION public.chamados_com_prazo_para_avisar(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, chamado_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT ch.empresa_id, ch.id
      FROM public.chamados ch
     WHERE ch.contando_desde IS NOT NULL
       AND ((ch.avisar_resposta_em <= agora AND NOT ch.avisou_resposta_perto)
         OR (ch.responder_ate <= agora AND NOT ch.avisou_resposta_estourada)
         OR (ch.avisar_solucao_em <= agora AND NOT ch.avisou_solucao_perto)
         OR (ch.resolver_ate <= agora AND NOT ch.avisou_solucao_estourada))
     LIMIT 500
  $$;
REVOKE EXECUTE ON FUNCTION public.chamados_com_prazo_para_avisar(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chamados_com_prazo_para_avisar(timestamptz) TO mago_app;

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

-- Down Migration

DELETE FROM public.avisos WHERE tipo IN ('chamado_na_fila', 'prazo_do_chamado_perto', 'prazo_do_chamado_estourado');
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
  'email_ao_cliente_falhou', 'chamado_para_voce'));
DROP FUNCTION public.chamados_com_prazo_para_avisar(timestamptz);
DROP INDEX public.chamados_com_aviso_de_prazo;
DROP INDEX public.chamados_por_fila;
ALTER TABLE public.chamados
  DROP CONSTRAINT chamados_fila,
  DROP CONSTRAINT chamados_categoria,
  DROP COLUMN avisou_solucao_estourada,
  DROP COLUMN avisou_resposta_estourada,
  DROP COLUMN estourou_solucao,
  DROP COLUMN estourou_resposta,
  DROP COLUMN avisou_solucao_perto,
  DROP COLUMN avisou_resposta_perto,
  DROP COLUMN avisar_solucao_em,
  DROP COLUMN resolver_ate,
  DROP COLUMN avisar_resposta_em,
  DROP COLUMN responder_ate,
  DROP COLUMN contando_desde,
  DROP COLUMN minutos_contados,
  DROP COLUMN minutos_para_resolver,
  DROP COLUMN minutos_para_responder,
  DROP COLUMN na_fila,
  DROP COLUMN fila_id,
  DROP COLUMN categoria_id;
ALTER TABLE public.configuracoes_do_atendimento DROP COLUMN percentual_do_aviso, DROP COLUMN horario;
DROP TABLE public.feriados_do_atendimento;
DROP TABLE public.regras_de_prazo;
DROP TRIGGER categoria_de_dois_niveis ON public.categorias_de_chamado;
DROP TABLE public.categorias_de_chamado;
DROP FUNCTION public.categoria_de_dois_niveis();
DROP TABLE public.membros_da_fila;
DROP TABLE public.filas_de_atendimento;
