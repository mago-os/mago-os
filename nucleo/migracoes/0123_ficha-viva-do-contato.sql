-- Up Migration
-- M12-04 (decisão 0123; docs/banco/decisoes.md seção 126):
-- 1. fatos_de_contato ganha corrigido_por e corrigido_em: o fato corrigido ou acrescentado pela equipe é verificado e a
--    extração não o encerra mais.
-- 2. fichas_de_contato: a ficha viva e o cartão curto de cada contato, refeitos pela fila quando um fato muda.
-- 3. fichas_para_refazer: os contatos com fato mais novo que a ficha, de todas as empresas (só ids).

ALTER TABLE public.fatos_de_contato
  ADD COLUMN corrigido_por uuid,
  ADD COLUMN corrigido_em timestamptz,
  ADD CONSTRAINT fatos_de_contato_corrigido_por FOREIGN KEY (empresa_id, corrigido_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (corrigido_por),
  ADD CONSTRAINT fatos_de_contato_correcao CHECK ((corrigido_por IS NULL) OR (corrigido_em IS NOT NULL)),
  DROP CONSTRAINT fatos_de_contato_verificacao,
  ADD CONSTRAINT fatos_de_contato_verificacao
    CHECK (NOT nao_verificado OR (dito_por = 'contato' AND corrigido_em IS NULL));
COMMENT ON COLUMN public.fatos_de_contato.corrigido_por IS
  '[sistema] A pessoa da equipe que corrigiu ou acrescentou o fato (a extração não o encerra mais).';
COMMENT ON COLUMN public.fatos_de_contato.corrigido_em IS '[sistema] Quando a equipe corrigiu ou acrescentou o fato.';

CREATE TABLE public.fichas_de_contato (
  contato_id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  cartao text NOT NULL CHECK (length(trim(cartao)) BETWEEN 1 AND 600),
  ficha text NOT NULL CHECK (length(trim(ficha)) BETWEEN 1 AND 4000),
  atencao jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(atencao) = 'array' AND jsonb_array_length(atencao) <= 10),
  fatos uuid[] NOT NULL DEFAULT '{}',
  ate timestamptz NOT NULL,
  sem_ia boolean NOT NULL DEFAULT false,
  agente_id uuid,
  feita_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fichas_de_contato_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT fichas_de_contato_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (agente_id)
);
COMMENT ON TABLE public.fichas_de_contato IS
  'A ficha viva (o que sabemos hoje) e o cartão curto de cada contato, feitos a partir dos fatos que valem (M12-04).';
COMMENT ON COLUMN public.fichas_de_contato.contato_id IS '[sistema] O contato.';
COMMENT ON COLUMN public.fichas_de_contato.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.fichas_de_contato.cartao IS '[pessoal] O cartão curto (até 5 linhas), que sempre vai para o agente.';
COMMENT ON COLUMN public.fichas_de_contato.ficha IS '[pessoal] A ficha completa: o que sabemos hoje do contato.';
COMMENT ON COLUMN public.fichas_de_contato.atencao IS '[pessoal] Os pontos de atenção que o modelo achou (como uma contradição).';
COMMENT ON COLUMN public.fichas_de_contato.fatos IS '[sistema] Os fatos que entraram na ficha (para o recibo das execuções).';
COMMENT ON COLUMN public.fichas_de_contato.ate IS '[sistema] A última mudança de fato que a ficha cobre.';
COMMENT ON COLUMN public.fichas_de_contato.sem_ia IS '[sistema] Feita sem IA (sem conta ou sem modelo disponível).';
COMMENT ON COLUMN public.fichas_de_contato.agente_id IS '[sistema] O agente cujo modelo fez a ficha.';
COMMENT ON COLUMN public.fichas_de_contato.feita_em IS '[sistema] Quando a ficha foi feita.';
ALTER TABLE public.fichas_de_contato ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fichas_de_contato FORCE ROW LEVEL SECURITY;
CREATE POLICY fichas_de_contato_da_empresa_ativa ON public.fichas_de_contato
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A última mudança dos fatos de um contato (entrar, mudar, corrigir; o apagar marca a ficha como velha).
CREATE INDEX fatos_de_contato_por_mudanca ON public.fatos_de_contato (empresa_id, contato_id, atualizado_em);

-- Apagar um fato deixa a ficha velha: a fila a refaz.
CREATE FUNCTION public.fato_apagado_envelhece_a_ficha() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF EXISTS (SELECT 1 FROM public.fatos_de_contato WHERE empresa_id = OLD.empresa_id AND contato_id = OLD.contato_id) THEN
      UPDATE public.fichas_de_contato SET ate = '-infinity'
       WHERE empresa_id = OLD.empresa_id AND contato_id = OLD.contato_id;
    ELSE
      DELETE FROM public.fichas_de_contato WHERE empresa_id = OLD.empresa_id AND contato_id = OLD.contato_id;
    END IF;
    RETURN NULL;
  END
  $$;
CREATE TRIGGER fatos_de_contato_envelhecem_a_ficha AFTER DELETE ON public.fatos_de_contato
  FOR EACH ROW EXECUTE FUNCTION public.fato_apagado_envelhece_a_ficha();

-- Sem modelo, a ficha sai pronta (sem IA); a tentativa só marca uma falha inesperada, para não repetir a cada minuto.
ALTER TABLE public.contatos ADD COLUMN ficha_tentou_em timestamptz;
COMMENT ON COLUMN public.contatos.ficha_tentou_em IS
  '[sistema] A última vez que a ficha viva falhou (a fila tenta de novo depois de uma hora, M12-04).';

CREATE FUNCTION public.fichas_para_refazer(limite integer)
  RETURNS TABLE (empresa_id uuid, contato_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT f.empresa_id, f.contato_id
      FROM public.fatos_de_contato f
      LEFT JOIN public.fichas_de_contato fc ON fc.contato_id = f.contato_id AND fc.empresa_id = f.empresa_id
      LEFT JOIN public.contatos k ON k.id = f.contato_id AND k.empresa_id = f.empresa_id
     GROUP BY f.empresa_id, f.contato_id, fc.ate, k.ficha_tentou_em
    HAVING (fc.ate IS NULL OR max(f.atualizado_em) > fc.ate)
       AND (k.ficha_tentou_em IS NULL OR k.ficha_tentou_em < now() - interval '1 hour')
     ORDER BY max(f.atualizado_em)
     LIMIT least(greatest(limite, 1), 100)
  $$;

COMMENT ON FUNCTION public.fichas_para_refazer(integer) IS
  'Os contatos com fato mais novo que a ficha viva (M12-04), de todas as empresas: só os ids.';
REVOKE EXECUTE ON FUNCTION public.fichas_para_refazer(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fichas_para_refazer(integer) TO mago_app;

-- Down Migration

DROP FUNCTION public.fichas_para_refazer(integer);
ALTER TABLE public.contatos DROP COLUMN ficha_tentou_em;
DROP TRIGGER fatos_de_contato_envelhecem_a_ficha ON public.fatos_de_contato;
DROP FUNCTION public.fato_apagado_envelhece_a_ficha();
DROP INDEX public.fatos_de_contato_por_mudanca;
DROP TABLE public.fichas_de_contato;
ALTER TABLE public.fatos_de_contato
  DROP CONSTRAINT fatos_de_contato_verificacao,
  DROP CONSTRAINT fatos_de_contato_correcao,
  DROP CONSTRAINT fatos_de_contato_corrigido_por,
  DROP COLUMN corrigido_em,
  DROP COLUMN corrigido_por;
UPDATE public.fatos_de_contato SET nao_verificado = (dito_por = 'contato');
ALTER TABLE public.fatos_de_contato ADD CONSTRAINT fatos_de_contato_verificacao CHECK (nao_verificado = (dito_por = 'contato'));
