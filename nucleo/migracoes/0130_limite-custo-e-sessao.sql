-- M12-12 (decisão 0130): limite de leitura por agente externo, custo informado e sessão que continua.
-- 1. agentes ganha o limite de leitura por hora do agente externo (o fixo e o por um tempo, com o fim) e a marca da
--    pausa por passar do limite (leitura ou pedidos, quando, e a chave que estava em uso), para o quadro da pausa
--    com Liberar e Revogar a chave.
-- 2. consumo_de_ia ganha a tarefa e a marca "informado pelo agente": o custo que o agente externo informa com
--    informar_custo. Não sai das contas de IA do Mago OS (fica sem conta e sem execução) e não conta para os tetos.
-- 3. sessoes_de_agente: o identificador da sessão do agente externo (como o do Claude Code), um por agente e por tarefa
--    ou conversa, devolvido só a ele em ver_tarefa e ver_conversa.
-- 4. limpar_contadores_de_agente apaga também as sessões sem uso há mais de 30 dias.
-- Ver docs/banco/decisoes.md, seção 133.

-- Up Migration

ALTER TABLE public.agentes
  ADD COLUMN leituras_por_hora integer CHECK (leituras_por_hora BETWEEN 50 AND 50000),
  ADD COLUMN leituras_por_hora_temporario integer CHECK (leituras_por_hora_temporario BETWEEN 50 AND 50000),
  ADD COLUMN leituras_temporario_ate timestamptz,
  ADD COLUMN pausado_por_limite text CHECK (pausado_por_limite IN ('leituras', 'pedidos')),
  ADD COLUMN pausado_por_limite_em timestamptz,
  ADD COLUMN pausado_pela_chave_id uuid,
  ADD CONSTRAINT agentes_limite_temporario_completo
    CHECK ((leituras_por_hora_temporario IS NULL) = (leituras_temporario_ate IS NULL)),
  ADD CONSTRAINT agentes_pausa_por_limite_completa
    CHECK ((pausado_por_limite IS NULL) = (pausado_por_limite_em IS NULL));
COMMENT ON COLUMN public.agentes.leituras_por_hora IS
  '[empresa] Agente externo: registros que ele lê por hora antes de ser pausado (M12-12). Vazio: o padrão (500).';
COMMENT ON COLUMN public.agentes.leituras_por_hora_temporario IS
  '[empresa] Agente externo: o limite de leitura por um tempo, que vale até leituras_temporario_ate (M12-12).';
COMMENT ON COLUMN public.agentes.leituras_temporario_ate IS
  '[empresa] Até quando vale o limite de leitura por um tempo; depois volta sozinho ao fixo (M12-12).';
COMMENT ON COLUMN public.agentes.pausado_por_limite IS
  '[sistema] O agente externo foi pausado por passar do limite de leitura ou de pedidos (M12-12). Some quando a situação muda.';
COMMENT ON COLUMN public.agentes.pausado_por_limite_em IS '[sistema] Quando o agente externo passou do limite e foi pausado (M12-12).';
COMMENT ON COLUMN public.agentes.pausado_pela_chave_id IS
  '[sistema] A chave que estava em uso quando o agente passou do limite, para o botão Revogar a chave (M12-12).';

ALTER TABLE public.consumo_de_ia
  ADD COLUMN tarefa_id uuid,
  ADD COLUMN informado boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT consumo_da_tarefa FOREIGN KEY (empresa_id, tarefa_id)
    REFERENCES public.tarefas (empresa_id, id) ON DELETE SET NULL (tarefa_id),
  ADD CONSTRAINT consumo_informado_fora_das_contas
    CHECK (NOT informado OR (conta_id IS NULL AND execucao_id IS NULL AND agente_id IS NOT NULL AND tipo = 'modelo'));
CREATE INDEX consumo_por_tarefa ON public.consumo_de_ia (empresa_id, tarefa_id) WHERE tarefa_id IS NOT NULL;
COMMENT ON COLUMN public.consumo_de_ia.tarefa_id IS
  '[sistema] O custo informado pelo agente externo: a tarefa em que ele trabalhou (M12-12).';
COMMENT ON COLUMN public.consumo_de_ia.informado IS
  '[sistema] Custo informado pelo agente externo (informar_custo, M12-12): fora dos tetos e num bloco próprio no painel.';

CREATE TABLE public.sessoes_de_agente (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  agente_id uuid NOT NULL,
  tarefa_id uuid,
  conversa_id uuid,
  sessao text NOT NULL CHECK (sessao ~ '^[A-Za-z0-9._:-]{1,200}$'),
  criada_em timestamptz NOT NULL DEFAULT now(),
  usada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sessoes_do_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT sessoes_da_tarefa FOREIGN KEY (empresa_id, tarefa_id)
    REFERENCES public.tarefas (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT sessoes_da_conversa FOREIGN KEY (empresa_id, conversa_id)
    REFERENCES public.conversas_com_contatos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT sessoes_de_uma_tarefa_ou_conversa CHECK ((tarefa_id IS NULL) <> (conversa_id IS NULL))
);
CREATE UNIQUE INDEX sessoes_por_tarefa ON public.sessoes_de_agente (agente_id, tarefa_id) WHERE tarefa_id IS NOT NULL;
CREATE UNIQUE INDEX sessoes_por_conversa ON public.sessoes_de_agente (agente_id, conversa_id)
  WHERE conversa_id IS NOT NULL;
CREATE INDEX sessoes_por_uso ON public.sessoes_de_agente (usada_em);
COMMENT ON TABLE public.sessoes_de_agente IS
  'A sessão do agente externo (como a do Claude Code), por tarefa ou conversa, devolvida só a ele (M12-12). Some com a tarefa ou a conversa e depois de 30 dias sem uso.';
COMMENT ON COLUMN public.sessoes_de_agente.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.sessoes_de_agente.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.sessoes_de_agente.agente_id IS '[sistema] O agente externo dono da sessão.';
COMMENT ON COLUMN public.sessoes_de_agente.tarefa_id IS '[sistema] A tarefa da sessão (ou a conversa, nunca as duas).';
COMMENT ON COLUMN public.sessoes_de_agente.conversa_id IS '[sistema] A conversa com o contato da sessão (ou a tarefa).';
COMMENT ON COLUMN public.sessoes_de_agente.sessao IS
  '[sistema] O identificador que o agente devolveu (letras, números e . _ : -, até 200). Não aparece nas telas nem na auditoria.';
COMMENT ON COLUMN public.sessoes_de_agente.criada_em IS '[sistema] Quando foi guardada a primeira vez.';
COMMENT ON COLUMN public.sessoes_de_agente.usada_em IS '[sistema] A última vez que foi guardada ou devolvida ao agente.';
ALTER TABLE public.sessoes_de_agente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessoes_de_agente FORCE ROW LEVEL SECURITY;
CREATE POLICY sessoes_de_agente_da_empresa_ativa ON public.sessoes_de_agente
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE OR REPLACE FUNCTION public.limpar_contadores_de_agente() RETURNS integer
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    WITH apagados AS (DELETE FROM public.contadores_de_agente WHERE inicio < now() - interval '2 hours' RETURNING 1),
         da_api AS (DELETE FROM public.contadores_da_api WHERE inicio < now() - interval '2 hours' RETURNING 1),
         sessoes AS (DELETE FROM public.sessoes_de_agente WHERE usada_em < now() - interval '30 days' RETURNING 1)
    SELECT ((SELECT count(*) FROM apagados) + (SELECT count(*) FROM da_api) + (SELECT count(*) FROM sessoes))::integer
  $$;
COMMENT ON FUNCTION public.limpar_contadores_de_agente() IS
  'Apaga os contadores de limite (dos agentes e da API pública) com mais de 2 horas e as sessões dos agentes externos sem uso há mais de 30 dias.';

-- Down Migration

CREATE OR REPLACE FUNCTION public.limpar_contadores_de_agente() RETURNS integer
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    WITH apagados AS (DELETE FROM public.contadores_de_agente WHERE inicio < now() - interval '2 hours' RETURNING 1),
         da_api AS (DELETE FROM public.contadores_da_api WHERE inicio < now() - interval '2 hours' RETURNING 1)
    SELECT ((SELECT count(*) FROM apagados) + (SELECT count(*) FROM da_api))::integer
  $$;
COMMENT ON FUNCTION public.limpar_contadores_de_agente() IS
  'Apaga os contadores de limite (dos agentes e da API pública) com mais de 2 horas.';
DROP TABLE public.sessoes_de_agente;
DELETE FROM public.consumo_de_ia WHERE informado;
ALTER TABLE public.consumo_de_ia DROP CONSTRAINT consumo_informado_fora_das_contas,
  DROP CONSTRAINT consumo_da_tarefa, DROP COLUMN informado, DROP COLUMN tarefa_id;
ALTER TABLE public.agentes DROP CONSTRAINT agentes_pausa_por_limite_completa,
  DROP CONSTRAINT agentes_limite_temporario_completo, DROP COLUMN pausado_pela_chave_id,
  DROP COLUMN pausado_por_limite_em, DROP COLUMN pausado_por_limite, DROP COLUMN leituras_temporario_ate,
  DROP COLUMN leituras_por_hora_temporario, DROP COLUMN leituras_por_hora;
