-- Resumo semanal da memória dos agentes (M12-01, decisão 0120, item 9): na segunda-feira, a partir das 8h no fuso
-- da empresa, a rotina do sistema acha as empresas em que a memória mudou nos últimos 7 dias ou que têm memória
-- esperando aprovação, e que não receberam o resumo nos últimos 6 dias. Só ids.
-- Explicado em docs/banco/decisoes.md, seção 122.

-- Up Migration

CREATE FUNCTION public.empresas_para_o_resumo_da_memoria(agora timestamptz)
  RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT e.id FROM public.empresas e
     WHERE extract(isodow FROM agora AT TIME ZONE e.fuso_horario) = 1
       AND extract(hour FROM agora AT TIME ZONE e.fuso_horario) >= 8
       AND NOT EXISTS (
         SELECT 1 FROM public.avisos a
          WHERE a.empresa_id = e.id AND a.tipo = 'resumo_da_memoria' AND a.criado_em > agora - interval '6 days')
       AND EXISTS (
         SELECT 1 FROM public.memorias m
          WHERE m.empresa_id = e.id
            AND (m.situacao = 'aguardando_aprovacao' OR m.atualizada_em > agora - interval '7 days'))
  $$;
COMMENT ON FUNCTION public.empresas_para_o_resumo_da_memoria(timestamptz) IS
  'As empresas que recebem o resumo semanal da memória dos agentes agora (M12-01): só os ids.';
REVOKE EXECUTE ON FUNCTION public.empresas_para_o_resumo_da_memoria(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.empresas_para_o_resumo_da_memoria(timestamptz) TO mago_app;

-- Down Migration

DROP FUNCTION public.empresas_para_o_resumo_da_memoria(timestamptz);
