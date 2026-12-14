-- M11-05 (segundo PR): o agente de suporte e a triagem do chamado novo (decisão 0107).
-- 1. configuracoes_do_atendimento.agente_de_suporte_id: o agente de atendimento que faz a triagem (nulo: sem triagem).
-- 2. chamados.triagem: pendente (espera o agente), feita ou falhou; nula quando não houve triagem.
-- 3. chamados_para_triar: a rotina do sistema acha os pendentes de todas as empresas (só ids).
-- Explicado em docs/banco/decisoes.md, seção 110.

-- Up Migration

ALTER TABLE public.configuracoes_do_atendimento
  ADD COLUMN agente_de_suporte_id uuid,
  ADD CONSTRAINT configuracoes_do_atendimento_agente_de_suporte FOREIGN KEY (empresa_id, agente_de_suporte_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (agente_de_suporte_id);
COMMENT ON COLUMN public.configuracoes_do_atendimento.agente_de_suporte_id IS
  '[empresa] O agente de suporte (M11-05): faz a triagem do chamado novo sem categoria. Nulo: sem triagem.';

ALTER TABLE public.chamados
  ADD COLUMN triagem text CHECK (triagem IN ('pendente', 'feita', 'falhou'));
COMMENT ON COLUMN public.chamados.triagem IS
  '[sistema] A triagem do agente de suporte (M11-05): pendente, feita ou falhou. Nula: sem triagem.';
CREATE INDEX chamados_triagem_pendente ON public.chamados (criado_em) WHERE triagem = 'pendente';

CREATE FUNCTION public.chamados_para_triar(limite integer)
  RETURNS TABLE (empresa_id uuid, chamado_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT ch.empresa_id, ch.id FROM public.chamados ch
     WHERE ch.triagem = 'pendente'
     ORDER BY ch.criado_em
     LIMIT least(greatest(limite, 1), 100)
  $$;
REVOKE EXECUTE ON FUNCTION public.chamados_para_triar(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chamados_para_triar(integer) TO mago_app;

-- Down Migration

DROP FUNCTION public.chamados_para_triar(integer);
DROP INDEX public.chamados_triagem_pendente;
ALTER TABLE public.chamados DROP COLUMN triagem;
ALTER TABLE public.configuracoes_do_atendimento
  DROP CONSTRAINT configuracoes_do_atendimento_agente_de_suporte,
  DROP COLUMN agente_de_suporte_id;
