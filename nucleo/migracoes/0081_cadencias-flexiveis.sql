-- Up Migration
-- M9-15 (decisão 0082): cadências mais flexíveis.
-- 1. A espera de cada passo em minutos (do segundo passo em diante, pelo menos 15). A coluna em dias fica, mantida
--    pelo gatilho, porque a versão anterior da API (que roda contra o banco novo durante a publicação) ainda lê e
--    grava em dias. Ela some numa migração futura.
-- 2. A cadência padrão do funil e, em cada etapa aberta, se ela usa a padrão quando não tem cadência própria.

ALTER TABLE public.passos_de_cadencia ADD COLUMN espera_em_minutos integer;
UPDATE public.passos_de_cadencia
   SET espera_em_minutos = CASE WHEN ordem > 0 THEN greatest(espera_em_dias * 1440, 15) ELSE espera_em_dias * 1440 END;
ALTER TABLE public.passos_de_cadencia
  ALTER COLUMN espera_em_minutos SET NOT NULL,
  ADD CONSTRAINT passos_de_cadencia_espera_em_minutos CHECK (espera_em_minutos BETWEEN 0 AND 86400),
  ADD CONSTRAINT passos_de_cadencia_espera_minima CHECK (ordem = 0 OR espera_em_minutos >= 15);
COMMENT ON COLUMN public.passos_de_cadencia.espera_em_minutos IS
  '[empresa] Minutos depois do passo anterior (no primeiro, depois de entrar); do segundo passo em diante, pelo menos 15.';
COMMENT ON COLUMN public.passos_de_cadencia.espera_em_dias IS
  '[empresa] A espera em dias inteiros (arredondada para cima), mantida pelo gatilho para a versão anterior da API (some numa migração futura).';

-- Quem grava só os dias (a versão anterior) ganha os minutos; quem grava os minutos ganha os dias, arredondados para
-- cima (para a versão anterior, um passo de 2 horas espera 1 dia, e nunca sai colado no anterior).
CREATE FUNCTION public.espera_do_passo_de_cadencia() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF NEW.espera_em_minutos IS NULL
       OR (TG_OP = 'UPDATE' AND NEW.espera_em_minutos IS NOT DISTINCT FROM OLD.espera_em_minutos
           AND NEW.espera_em_dias IS DISTINCT FROM OLD.espera_em_dias) THEN
      NEW.espera_em_minutos := CASE WHEN NEW.ordem > 0 THEN greatest(NEW.espera_em_dias * 1440, 15)
                                    ELSE NEW.espera_em_dias * 1440 END;
    END IF;
    NEW.espera_em_dias := (NEW.espera_em_minutos + 1439) / 1440;
    RETURN NEW;
  END
  $$;
COMMENT ON FUNCTION public.espera_do_passo_de_cadencia() IS
  'Mantém a espera em dias e em minutos dos passos de cadência iguais enquanto a versão anterior da API usa os dias.';
CREATE TRIGGER espera_do_passo_de_cadencia BEFORE INSERT OR UPDATE ON public.passos_de_cadencia
  FOR EACH ROW EXECUTE FUNCTION public.espera_do_passo_de_cadencia();

ALTER TABLE public.funis
  ADD COLUMN cadencia_padrao_id uuid,
  ADD CONSTRAINT funis_cadencia_padrao FOREIGN KEY (empresa_id, cadencia_padrao_id)
    REFERENCES public.cadencias (empresa_id, id) ON DELETE SET NULL (cadencia_padrao_id);
COMMENT ON COLUMN public.funis.cadencia_padrao_id IS
  '[empresa] A cadência usada nas etapas abertas sem cadência própria que usam a padrão (nula: nenhuma).';

-- Começa ligado nas etapas abertas, menos a primeira de cada funil (onde o SDR ainda está conversando).
ALTER TABLE public.etapas_de_funil ADD COLUMN usa_cadencia_padrao boolean NOT NULL DEFAULT true;
UPDATE public.etapas_de_funil e SET usa_cadencia_padrao = false
 WHERE e.tipo <> 'aberta'
    OR e.id = (SELECT x.id FROM public.etapas_de_funil x
                WHERE x.funil_id = e.funil_id AND x.empresa_id = e.empresa_id AND x.tipo = 'aberta'
                ORDER BY x.ordem, x.nome LIMIT 1);
COMMENT ON COLUMN public.etapas_de_funil.usa_cadencia_padrao IS
  '[empresa] Sem cadência própria, a etapa aberta usa a cadência padrão do funil (falso: nenhuma).';

-- Down Migration

ALTER TABLE public.etapas_de_funil DROP COLUMN usa_cadencia_padrao;
ALTER TABLE public.funis DROP CONSTRAINT funis_cadencia_padrao, DROP COLUMN cadencia_padrao_id;
DROP TRIGGER espera_do_passo_de_cadencia ON public.passos_de_cadencia;
DROP FUNCTION public.espera_do_passo_de_cadencia();
ALTER TABLE public.passos_de_cadencia DROP COLUMN espera_em_minutos;
COMMENT ON COLUMN public.passos_de_cadencia.espera_em_dias IS
  '[empresa] Dias depois do passo anterior (no primeiro, depois de entrar).';
