-- M8-12: a contagem das mensagens pagas do WhatsApp da plataforma (decisão 0061), para o Dono acompanhar o custo.
-- 1. modelos_pagos_do_whatsapp: por empresa e por mês, quantos modelos a Meta aceitou (os que a Nolask paga). Guarda
--    24 meses.
-- 2. acesso.whatsapp_pago_da_plataforma(): só para o Dono, só as contagens do mês atual e do anterior.
-- Explicado em docs/banco/decisoes.md, seção 66.

-- Up Migration

CREATE TABLE public.modelos_pagos_do_whatsapp (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  mes date NOT NULL CHECK (extract(day FROM mes) = 1),
  quantidade integer NOT NULL DEFAULT 0 CHECK (quantidade >= 0),
  PRIMARY KEY (empresa_id, mes)
);
COMMENT ON TABLE public.modelos_pagos_do_whatsapp IS
  'Mensagens por modelo do WhatsApp da plataforma (M8-12), pagas pela Nolask: quantas por empresa e por mês (24 meses).';
COMMENT ON COLUMN public.modelos_pagos_do_whatsapp.empresa_id IS '[sistema] A empresa da pessoa que recebeu o aviso.';
COMMENT ON COLUMN public.modelos_pagos_do_whatsapp.mes IS '[sistema] O mês (o dia 1, em UTC).';
COMMENT ON COLUMN public.modelos_pagos_do_whatsapp.quantidade IS '[sistema] Quantos modelos a Meta aceitou no mês.';
ALTER TABLE public.modelos_pagos_do_whatsapp ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modelos_pagos_do_whatsapp FORCE ROW LEVEL SECURITY;
CREATE POLICY modelos_pagos_do_whatsapp_da_empresa_ativa ON public.modelos_pagos_do_whatsapp
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- Só para o Dono (confere quem pede), só as contagens: nada de dentro das empresas.
CREATE FUNCTION acesso.whatsapp_pago_da_plataforma(quem uuid)
  RETURNS TABLE (empresa_id uuid, mes date, quantidade integer)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF NOT acesso.e_dono_da_plataforma(quem) THEN
      RAISE EXCEPTION 'Só o Dono da plataforma vê as mensagens pagas do WhatsApp';
    END IF;
    RETURN QUERY
      SELECT m.empresa_id, m.mes, m.quantidade FROM public.modelos_pagos_do_whatsapp m
       WHERE m.mes >= (date_trunc('month', now() AT TIME ZONE 'UTC') - interval '1 month')::date;
  END
  $$;
COMMENT ON FUNCTION acesso.whatsapp_pago_da_plataforma(uuid) IS
  'Mensagens pagas do WhatsApp por empresa, no mês atual e no anterior, para o Dono (M8-12).';
REVOKE EXECUTE ON FUNCTION acesso.whatsapp_pago_da_plataforma(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION acesso.whatsapp_pago_da_plataforma(uuid) TO mago_acesso;

-- Down Migration

DROP FUNCTION acesso.whatsapp_pago_da_plataforma(uuid);
DROP TABLE public.modelos_pagos_do_whatsapp;
