-- Busca por significado (M12-02, decisão 0121): a extensão pgvector e, nas tabelas que já existem, o vetor de 384
-- números do modelo multilingual-e5-small (no serviço vetores) e o nome do modelo que o fez, com índice HNSW por
-- distância de cosseno: trechos da base de conhecimento, trechos dos artigos da central de ajuda e memórias. Mudar o
-- texto de uma memória limpa o vetor dela. A rotina do sistema acha o que falta vetorizar em todas as empresas pela
-- função vetores_pendentes (só ids). Nenhuma tabela nova: as linhas continuam com a empresa e a mesma RLS.
-- Explicado em docs/banco/decisoes.md, seção 123.

-- Up Migration

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;

ALTER TABLE public.trechos_de_conhecimento
  ADD COLUMN vetor public.vector(384),
  ADD COLUMN vetor_modelo text CHECK (length(vetor_modelo) BETWEEN 1 AND 100),
  ADD CONSTRAINT trechos_de_conhecimento_vetor_com_modelo CHECK ((vetor IS NULL) = (vetor_modelo IS NULL));
COMMENT ON COLUMN public.trechos_de_conhecimento.vetor IS
  '[sistema] O significado do trecho (título, seção e texto) para a busca por significado.';
COMMENT ON COLUMN public.trechos_de_conhecimento.vetor_modelo IS '[sistema] O modelo que fez o vetor.';
CREATE INDEX trechos_de_conhecimento_vetor ON public.trechos_de_conhecimento
  USING hnsw (vetor public.vector_cosine_ops);

ALTER TABLE public.trechos_de_artigo
  ADD COLUMN vetor public.vector(384),
  ADD COLUMN vetor_modelo text CHECK (length(vetor_modelo) BETWEEN 1 AND 100),
  ADD CONSTRAINT trechos_de_artigo_vetor_com_modelo CHECK ((vetor IS NULL) = (vetor_modelo IS NULL));
COMMENT ON COLUMN public.trechos_de_artigo.vetor IS
  '[sistema] O significado do trecho (título, seção e texto) para a busca por significado.';
COMMENT ON COLUMN public.trechos_de_artigo.vetor_modelo IS '[sistema] O modelo que fez o vetor.';
CREATE INDEX trechos_de_artigo_vetor ON public.trechos_de_artigo USING hnsw (vetor public.vector_cosine_ops);

ALTER TABLE public.memorias
  ADD COLUMN vetor public.vector(384),
  ADD COLUMN vetor_modelo text CHECK (length(vetor_modelo) BETWEEN 1 AND 100),
  ADD CONSTRAINT memorias_vetor_com_modelo CHECK ((vetor IS NULL) = (vetor_modelo IS NULL));
COMMENT ON COLUMN public.memorias.vetor IS '[sistema] O significado da memória para a busca por significado.';
COMMENT ON COLUMN public.memorias.vetor_modelo IS '[sistema] O modelo que fez o vetor.';
CREATE INDEX memorias_vetor ON public.memorias USING hnsw (vetor public.vector_cosine_ops);

-- O texto mudou: o vetor velho não vale mais (a rotina faz o novo).
CREATE FUNCTION public.memorias_limpar_vetor() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF NEW.texto IS DISTINCT FROM OLD.texto THEN
      NEW.vetor := NULL;
      NEW.vetor_modelo := NULL;
    END IF;
    RETURN NEW;
  END
  $$;
CREATE TRIGGER memorias_limpar_vetor BEFORE UPDATE OF texto ON public.memorias
  FOR EACH ROW EXECUTE FUNCTION public.memorias_limpar_vetor();

CREATE FUNCTION public.vetores_pendentes(modelo text, limite integer)
  RETURNS TABLE (empresa_id uuid, tabela text, id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    (SELECT t.empresa_id, 'trechos_de_conhecimento', t.id FROM public.trechos_de_conhecimento t
      WHERE t.vetor_modelo IS DISTINCT FROM modelo LIMIT limite)
    UNION ALL
    (SELECT t.empresa_id, 'trechos_de_artigo', t.id FROM public.trechos_de_artigo t
      WHERE t.vetor_modelo IS DISTINCT FROM modelo LIMIT limite)
    UNION ALL
    (SELECT m.empresa_id, 'memorias', m.id FROM public.memorias m
      WHERE m.vetor_modelo IS DISTINCT FROM modelo AND m.situacao <> 'apagada' LIMIT limite)
    LIMIT limite
  $$;
COMMENT ON FUNCTION public.vetores_pendentes(text, integer) IS
  'O que ainda não tem vetor do modelo atual, em todas as empresas (M12-02): só os ids.';
REVOKE EXECUTE ON FUNCTION public.vetores_pendentes(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.vetores_pendentes(text, integer) TO mago_app;

-- Down Migration

DROP FUNCTION public.vetores_pendentes(text, integer);
DROP TRIGGER memorias_limpar_vetor ON public.memorias;
DROP FUNCTION public.memorias_limpar_vetor();
ALTER TABLE public.memorias DROP COLUMN vetor, DROP COLUMN vetor_modelo;
ALTER TABLE public.trechos_de_artigo DROP COLUMN vetor, DROP COLUMN vetor_modelo;
ALTER TABLE public.trechos_de_conhecimento DROP COLUMN vetor, DROP COLUMN vetor_modelo;
DROP EXTENSION IF EXISTS vector;
