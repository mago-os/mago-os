-- M9-13: times de vendas por funil (decisão 0080). Cada funil pode ter um time (o agente geral e até 5 especialistas);
-- o canal que vende por um funil usa o time dele, ou o do funil padrão; o canal sem funil, ou com o time próprio que
-- a migração deixou, continua com o agente e os especialistas dele. Contrato em contratos/src/vendas/times.ts.
-- Explicado em docs/banco/decisoes.md, seção 82.

-- Up Migration

CREATE TABLE public.times_de_vendas (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  funil_id uuid NOT NULL,
  agente_geral_id uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT times_de_vendas_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT times_de_vendas_um_por_funil UNIQUE (funil_id),
  CONSTRAINT times_de_vendas_funil FOREIGN KEY (empresa_id, funil_id)
    REFERENCES public.funis (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT times_de_vendas_agente FOREIGN KEY (empresa_id, agente_geral_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (agente_geral_id)
);
COMMENT ON TABLE public.times_de_vendas IS
  'O time de vendas de cada funil: o agente geral (o SDR) e, em especialistas_do_canal, os especialistas.';
COMMENT ON COLUMN public.times_de_vendas.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.times_de_vendas.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.times_de_vendas.funil_id IS '[sistema] O funil do time (um time por funil).';
COMMENT ON COLUMN public.times_de_vendas.agente_geral_id IS
  '[sistema] O agente geral (vazio: o funil usa o time do funil padrão, e o canal, o agente dele).';
COMMENT ON COLUMN public.times_de_vendas.criado_em IS '[sistema] Quando foi criado.';
COMMENT ON COLUMN public.times_de_vendas.atualizado_em IS '[sistema] Última mudança.';
ALTER TABLE public.times_de_vendas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.times_de_vendas FORCE ROW LEVEL SECURITY;
CREATE POLICY times_de_vendas_da_empresa_ativa ON public.times_de_vendas
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- Os especialistas são de um canal (o canal sem funil ou com time próprio) ou de um time de funil.
ALTER TABLE public.especialistas_do_canal
  ADD COLUMN time_id uuid,
  ALTER COLUMN canal_id DROP NOT NULL,
  ADD CONSTRAINT especialistas_do_canal_time FOREIGN KEY (empresa_id, time_id)
    REFERENCES public.times_de_vendas (empresa_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT especialistas_do_canal_canal_ou_time CHECK (num_nonnulls(canal_id, time_id) = 1),
  ADD CONSTRAINT especialistas_do_canal_um_por_agente_no_time UNIQUE (time_id, agente_id);
COMMENT ON TABLE public.especialistas_do_canal IS
  'Os agentes especialistas (até 5) de um canal ou de um time de funil: os assuntos e os limites de negociação.';
COMMENT ON COLUMN public.especialistas_do_canal.canal_id IS '[sistema] Canal (vazio quando é de um time).';
COMMENT ON COLUMN public.especialistas_do_canal.time_id IS '[sistema] Time do funil (vazio quando é de um canal).';

-- O canal que a migração deixou com o time dele (outro canal do mesmo funil já tinha outro time).
ALTER TABLE public.canais_de_contato ADD COLUMN time_proprio boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.canais_de_contato.time_proprio IS
  '[empresa] Usa o agente e os especialistas do próprio canal mesmo vendendo por um funil (até alguém escolher o time do funil).';
COMMENT ON COLUMN public.canais_de_contato.funil_para_contato_novo IS
  '[empresa] O funil por que o canal vende: o time dele atende e, com a opção ligada, o contato novo vira negócio nele.';

-- A cópia de um agente pronto ("Criar outro SDR") guarda de que modelo veio, para "Voltar ao original". O modelo
-- pronto continua um por empresa (agentes_um_por_modelo_pronto); as cópias não contam.
ALTER TABLE public.agentes ADD COLUMN copia_do_modelo text,
  ADD CONSTRAINT agentes_copia_do_modelo_check CHECK (copia_do_modelo IN ('sdr', 'negociacao')),
  ADD CONSTRAINT agentes_copia_do_modelo_do_atendimento CHECK (copia_do_modelo IS NULL OR papel = 'atendimento');
COMMENT ON COLUMN public.agentes.copia_do_modelo IS
  '[empresa] O modelo pronto de que o agente é cópia (sdr ou negociacao), para voltar ao texto original.';

-- O time que atende o canal: o do funil do canal, ou o do funil padrão; nenhum no canal sem funil ou com time próprio.
CREATE FUNCTION public.time_do_canal(p_canal uuid) RETURNS uuid
  LANGUAGE sql STABLE
  AS $$
    select t.id
      from public.canais_de_contato cn
      join public.funis f on f.empresa_id = cn.empresa_id and (f.id = cn.funil_para_contato_novo or f.padrao)
       and not f.arquivado
      join public.times_de_vendas t on t.funil_id = f.id and t.empresa_id = f.empresa_id
     where cn.id = p_canal and cn.funil_para_contato_novo is not null and not cn.time_proprio
       and t.agente_geral_id is not null
     order by (f.id = cn.funil_para_contato_novo) desc
     limit 1
  $$;
COMMENT ON FUNCTION public.time_do_canal(uuid) IS
  'O time de vendas que atende o canal (o do funil dele ou o do funil padrão), ou nenhum. Respeita a empresa ativa.';

CREATE FUNCTION public.agente_geral_do_canal(p_canal uuid) RETURNS uuid
  LANGUAGE sql STABLE
  AS $$
    select coalesce(
      (select t.agente_geral_id from public.times_de_vendas t where t.id = public.time_do_canal(p_canal)),
      (select cn.agente_id from public.canais_de_contato cn where cn.id = p_canal))
  $$;
COMMENT ON FUNCTION public.agente_geral_do_canal(uuid) IS
  'O agente geral que atende o canal: o do time de vendas, ou o agente do próprio canal.';

-- Os especialistas que valem em cada canal (os do time, ou os do próprio canal). Com a permissão de quem consulta.
CREATE VIEW public.especialistas_por_canal WITH (security_invoker = true) AS
  select cn.id as canal_id, e.id, e.empresa_id, e.agente_id, e.assuntos, e.desconto_maximo_porcento,
         e.valor_minimo_centavos, e.ordem, e.criado_em, e.time_id
    from public.canais_de_contato cn
    join public.especialistas_do_canal e on e.empresa_id = cn.empresa_id
     and ((e.time_id is not null and e.time_id = public.time_do_canal(cn.id))
          or (e.canal_id = cn.id and public.time_do_canal(cn.id) is null));
COMMENT ON VIEW public.especialistas_por_canal IS
  'Os especialistas que atendem em cada canal: os do time de vendas do funil, ou os do próprio canal.';

-- A configuração de hoje vai para os times: cada canal de vendas (com o SDR ou com especialistas que têm etapas), do
-- mais antigo para o mais novo, leva o time dele para o funil (o de contato novo ou o padrão) que ainda não tem time.
-- Se o funil já tem um time igual, o canal passa a usá-lo; se diferente, o canal fica com o time próprio.
DO $$
DECLARE
  cn record;
  v_funil uuid;
  v_time uuid;
  v_geral uuid;
  v_igual boolean;
  v_vistos uuid[] := '{}';
BEGIN
  FOR cn IN
    SELECT c.id, c.empresa_id, c.agente_id, c.funil_para_contato_novo
      FROM public.canais_de_contato c
     WHERE c.agente_id IS NOT NULL
       AND (EXISTS (SELECT 1 FROM public.agentes a WHERE a.id = c.agente_id AND a.modelo_pronto = 'sdr')
            OR EXISTS (SELECT 1 FROM public.especialistas_do_canal e
                         JOIN public.etapas_do_especialista ee ON ee.especialista_id = e.id
                        WHERE e.canal_id = c.id))
     ORDER BY c.criado_em, c.id
  LOOP
    v_funil := coalesce(cn.funil_para_contato_novo,
      (SELECT f.id FROM public.funis f WHERE f.empresa_id = cn.empresa_id AND f.padrao));
    CONTINUE WHEN v_funil IS NULL;
    v_vistos := v_vistos || cn.id;
    SELECT t.id, t.agente_geral_id INTO v_time, v_geral FROM public.times_de_vendas t WHERE t.funil_id = v_funil;
    IF v_time IS NULL THEN
      INSERT INTO public.times_de_vendas (empresa_id, funil_id, agente_geral_id)
        VALUES (cn.empresa_id, v_funil, cn.agente_id) RETURNING id INTO v_time;
      -- Uma etapa de outro funil (a tela do canal mostrava todos) não vale no time deste funil.
      DELETE FROM public.etapas_do_especialista ee USING public.especialistas_do_canal e, public.etapas_de_funil et
       WHERE ee.especialista_id = e.id AND e.canal_id = cn.id AND et.id = ee.etapa_id AND et.funil_id <> v_funil;
      UPDATE public.especialistas_do_canal SET time_id = v_time, canal_id = NULL WHERE canal_id = cn.id;
      UPDATE public.canais_de_contato SET funil_para_contato_novo = v_funil WHERE id = cn.id;
    ELSE
      v_igual := v_geral = cn.agente_id AND
        coalesce((SELECT array_agg(agente_id ORDER BY agente_id) FROM public.especialistas_do_canal WHERE canal_id = cn.id), '{}')
        = coalesce((SELECT array_agg(agente_id ORDER BY agente_id) FROM public.especialistas_do_canal WHERE time_id = v_time), '{}');
      IF v_igual THEN
        DELETE FROM public.especialistas_do_canal WHERE canal_id = cn.id;
        UPDATE public.canais_de_contato SET funil_para_contato_novo = v_funil WHERE id = cn.id;
      ELSE
        UPDATE public.canais_de_contato SET funil_para_contato_novo = v_funil, time_proprio = true WHERE id = cn.id;
      END IF;
    END IF;
  END LOOP;
  -- Os outros canais com funil (não eram de vendas: o agente comum, sem especialistas com etapas) continuam com o
  -- agente deles, em vez de passar ao time novo do funil padrão.
  UPDATE public.canais_de_contato c SET time_proprio = true
   WHERE c.funil_para_contato_novo IS NOT NULL AND NOT (c.id = ANY (v_vistos))
     AND public.time_do_canal(c.id) IS NOT NULL;
END
$$;

-- Down Migration

-- Os especialistas dos times voltam para cada canal que usava o time (a lista antiga do canal, que não valia, sai).
-- O funil que a migração pôs nos canais sem funil fica (é o padrão, o mesmo de antes para criar o negócio).
DELETE FROM public.especialistas_do_canal e
 WHERE e.canal_id IS NOT NULL AND public.time_do_canal(e.canal_id) IS NOT NULL;
INSERT INTO public.especialistas_do_canal (empresa_id, canal_id, agente_id, assuntos, desconto_maximo_porcento,
                                           valor_minimo_centavos, ordem)
  SELECT p.empresa_id, p.canal_id, p.agente_id, p.assuntos, p.desconto_maximo_porcento, p.valor_minimo_centavos, p.ordem
    FROM public.especialistas_por_canal p WHERE p.time_id IS NOT NULL
  ON CONFLICT DO NOTHING;
INSERT INTO public.etapas_do_especialista (empresa_id, especialista_id, etapa_id)
  SELECT novo.empresa_id, novo.id, ee.etapa_id
    FROM public.especialistas_do_canal novo
    JOIN public.especialistas_do_canal antigo ON antigo.time_id IS NOT NULL AND antigo.agente_id = novo.agente_id
     AND antigo.time_id = public.time_do_canal(novo.canal_id)
    JOIN public.etapas_do_especialista ee ON ee.especialista_id = antigo.id
   WHERE novo.canal_id IS NOT NULL
  ON CONFLICT DO NOTHING;
UPDATE public.canais_de_contato cn SET agente_id = public.agente_geral_do_canal(cn.id)
 WHERE public.time_do_canal(cn.id) IS NOT NULL;
DELETE FROM public.especialistas_do_canal WHERE time_id IS NOT NULL;
DROP VIEW public.especialistas_por_canal;
DROP FUNCTION public.agente_geral_do_canal(uuid);
DROP FUNCTION public.time_do_canal(uuid);
COMMENT ON COLUMN public.canais_de_contato.funil_para_contato_novo IS
  '[empresa] O funil desse negócio (vazio: o padrão).';
ALTER TABLE public.canais_de_contato DROP COLUMN time_proprio;
ALTER TABLE public.agentes DROP COLUMN copia_do_modelo;
ALTER TABLE public.especialistas_do_canal DROP CONSTRAINT especialistas_do_canal_um_por_agente_no_time,
  DROP CONSTRAINT especialistas_do_canal_canal_ou_time, DROP CONSTRAINT especialistas_do_canal_time,
  ALTER COLUMN canal_id SET NOT NULL, DROP COLUMN time_id;
COMMENT ON TABLE public.especialistas_do_canal IS
  'Os agentes especialistas de cada canal (até 5): os assuntos que atendem e os limites de negociação.';
COMMENT ON COLUMN public.especialistas_do_canal.canal_id IS '[sistema] Canal.';
DROP TABLE public.times_de_vendas;
