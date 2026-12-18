-- M12-07 (decisão 0125): 👍 e 👎 nas respostas dos agentes, com a correção que vira exemplo ou memória.
-- 1. exemplos_de_resposta: os exemplos de boa resposta de cada agente (pedido e resposta), com a busca por palavras e
--    o vetor da M12-02. O que fala de dinheiro ou promessa e veio de quem não é administrador espera aprovação.
-- 2. exemplos_usados: o recibo de quais exemplos foram para o contexto de cada execução.
-- 3. avaliacoes_de_resposta: a nota de cada pessoa para cada resposta de agente (uma por pessoa), com a correção.
-- 4. vetores_pendentes passa a achar também os exemplos.
-- Ver docs/banco/decisoes.md, seção 128.

-- Up Migration

CREATE TABLE public.exemplos_de_resposta (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  agente_id uuid NOT NULL,
  pedido text NOT NULL CHECK (length(trim(pedido)) BETWEEN 1 AND 2000),
  resposta text NOT NULL CHECK (length(trim(resposta)) BETWEEN 1 AND 4000),
  origem text NOT NULL CHECK (origem IN ('bom_exemplo', 'correcao', 'tela')),
  situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'aguardando_aprovacao', 'apagado')),
  criado_por uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  decidido_por uuid,
  busca tsvector NOT NULL GENERATED ALWAYS AS (
    to_tsvector('public.portugues_sem_acento'::regconfig, pedido || ' ' || resposta)) STORED,
  vetor public.vector(384),
  vetor_modelo text CHECK (length(vetor_modelo) BETWEEN 1 AND 100),
  CONSTRAINT exemplos_de_resposta_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT exemplos_de_resposta_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT exemplos_de_resposta_quem_criou FOREIGN KEY (empresa_id, criado_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (criado_por),
  CONSTRAINT exemplos_de_resposta_quem_decidiu FOREIGN KEY (empresa_id, decidido_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (decidido_por),
  CONSTRAINT exemplos_de_resposta_vetor_com_modelo CHECK ((vetor IS NULL) = (vetor_modelo IS NULL))
);
CREATE INDEX exemplos_de_resposta_do_agente ON public.exemplos_de_resposta (empresa_id, agente_id, situacao);
CREATE INDEX exemplos_de_resposta_busca ON public.exemplos_de_resposta USING gin (busca);
CREATE INDEX exemplos_de_resposta_vetor ON public.exemplos_de_resposta USING hnsw (vetor public.vector_cosine_ops);
COMMENT ON TABLE public.exemplos_de_resposta IS
  'Exemplos de boa resposta de um agente (M12-07): os mais parecidos com o pedido entram no contexto dele, como modelo.';
COMMENT ON COLUMN public.exemplos_de_resposta.id IS '[sistema] Identificador do exemplo.';
COMMENT ON COLUMN public.exemplos_de_resposta.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.exemplos_de_resposta.agente_id IS '[sistema] O agente que aprende com o exemplo.';
COMMENT ON COLUMN public.exemplos_de_resposta.pedido IS
  '[empresa] O que veio antes da resposta (a pergunta, as mensagens do contato ou a tarefa), sem CPF, cartão e senha.';
COMMENT ON COLUMN public.exemplos_de_resposta.resposta IS '[empresa] A boa resposta (a do agente ou a corrigida).';
COMMENT ON COLUMN public.exemplos_de_resposta.origem IS
  '[sistema] bom_exemplo (👍), correcao (👎 com a resposta certa) ou tela (escrito na tela de exemplos).';
COMMENT ON COLUMN public.exemplos_de_resposta.situacao IS
  '[sistema] ativo (vai para o contexto), aguardando_aprovacao (fala de dinheiro ou promessa) ou apagado.';
COMMENT ON COLUMN public.exemplos_de_resposta.criado_por IS '[sistema] Quem criou o exemplo.';
COMMENT ON COLUMN public.exemplos_de_resposta.criado_em IS '[sistema] Quando foi criado.';
COMMENT ON COLUMN public.exemplos_de_resposta.atualizado_em IS '[sistema] Quando mudou pela última vez.';
COMMENT ON COLUMN public.exemplos_de_resposta.decidido_por IS '[sistema] Quem aprovou o exemplo que esperava.';
COMMENT ON COLUMN public.exemplos_de_resposta.busca IS '[sistema] O pedido e a resposta para a busca por palavras.';
COMMENT ON COLUMN public.exemplos_de_resposta.vetor IS '[sistema] O significado do pedido, para a busca por significado.';
COMMENT ON COLUMN public.exemplos_de_resposta.vetor_modelo IS '[sistema] O modelo que fez o vetor.';

-- O pedido mudou: o vetor velho não vale mais (a rotina faz o novo).
CREATE FUNCTION public.exemplos_limpar_vetor() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF NEW.pedido IS DISTINCT FROM OLD.pedido THEN
      NEW.vetor := NULL;
      NEW.vetor_modelo := NULL;
    END IF;
    RETURN NEW;
  END
  $$;
CREATE TRIGGER exemplos_limpar_vetor BEFORE UPDATE OF pedido ON public.exemplos_de_resposta
  FOR EACH ROW EXECUTE FUNCTION public.exemplos_limpar_vetor();

CREATE TABLE public.exemplos_usados (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  execucao_id uuid NOT NULL,
  exemplo_id uuid NOT NULL,
  PRIMARY KEY (execucao_id, exemplo_id),
  CONSTRAINT exemplos_usados_execucao FOREIGN KEY (empresa_id, execucao_id)
    REFERENCES public.execucoes_de_agente (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT exemplos_usados_exemplo FOREIGN KEY (empresa_id, exemplo_id)
    REFERENCES public.exemplos_de_resposta (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX exemplos_usados_por_exemplo ON public.exemplos_usados (empresa_id, exemplo_id);
COMMENT ON TABLE public.exemplos_usados IS 'Quais exemplos de resposta foram para o contexto de cada execução (M12-07).';
COMMENT ON COLUMN public.exemplos_usados.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.exemplos_usados.execucao_id IS '[sistema] A execução do agente.';
COMMENT ON COLUMN public.exemplos_usados.exemplo_id IS '[sistema] O exemplo que foi usado.';

CREATE TABLE public.avaliacoes_de_resposta (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  agente_id uuid NOT NULL,
  alvo_tipo text NOT NULL CHECK (alvo_tipo IN (
    'mensagem_do_coordenador', 'sugestao_de_resposta', 'sugestao_do_chamado', 'entrega_de_tarefa', 'mensagem_ao_contato')),
  alvo_id uuid NOT NULL,
  nota text NOT NULL CHECK (nota IN ('boa', 'ruim')),
  correcao text CHECK (length(trim(correcao)) BETWEEN 1 AND 4000),
  virou text CHECK (virou IN ('exemplo', 'memoria')),
  exemplo_id uuid,
  memoria_id uuid,
  avaliada_por uuid NOT NULL,
  criada_em timestamptz NOT NULL DEFAULT now(),
  atualizada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT avaliacoes_de_resposta_uma_por_pessoa UNIQUE (empresa_id, alvo_tipo, alvo_id, avaliada_por),
  CONSTRAINT avaliacoes_de_resposta_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT avaliacoes_de_resposta_quem FOREIGN KEY (empresa_id, avaliada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE,
  CONSTRAINT avaliacoes_de_resposta_exemplo FOREIGN KEY (empresa_id, exemplo_id)
    REFERENCES public.exemplos_de_resposta (empresa_id, id) ON DELETE SET NULL (exemplo_id),
  CONSTRAINT avaliacoes_de_resposta_memoria FOREIGN KEY (empresa_id, memoria_id)
    REFERENCES public.memorias (empresa_id, id) ON DELETE SET NULL (memoria_id),
  CONSTRAINT avaliacoes_de_resposta_correcao_no_ruim CHECK (correcao IS NULL OR nota = 'ruim')
);
CREATE INDEX avaliacoes_de_resposta_do_agente ON public.avaliacoes_de_resposta (empresa_id, agente_id, criada_em);
COMMENT ON TABLE public.avaliacoes_de_resposta IS
  'O 👍 ou 👎 de uma pessoa numa resposta de agente (M12-07), uma por pessoa e resposta, com a correção no 👎.';
COMMENT ON COLUMN public.avaliacoes_de_resposta.id IS '[sistema] Identificador da avaliação.';
COMMENT ON COLUMN public.avaliacoes_de_resposta.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.avaliacoes_de_resposta.agente_id IS '[sistema] O agente que respondeu.';
COMMENT ON COLUMN public.avaliacoes_de_resposta.alvo_tipo IS
  '[sistema] De onde é a resposta: conversa com o coordenador, sugestão da conversa ou do chamado, entrega de tarefa ou mensagem ao contato.';
COMMENT ON COLUMN public.avaliacoes_de_resposta.alvo_id IS '[sistema] A resposta avaliada (a mensagem, a sugestão ou a tarefa).';
COMMENT ON COLUMN public.avaliacoes_de_resposta.nota IS '[sistema] boa (👍) ou ruim (👎).';
COMMENT ON COLUMN public.avaliacoes_de_resposta.correcao IS '[empresa] A correção ou a resposta certa, no 👎.';
COMMENT ON COLUMN public.avaliacoes_de_resposta.virou IS '[sistema] O que a avaliação ensinou: exemplo ou memória.';
COMMENT ON COLUMN public.avaliacoes_de_resposta.exemplo_id IS '[sistema] O exemplo que nasceu dela.';
COMMENT ON COLUMN public.avaliacoes_de_resposta.memoria_id IS '[sistema] A memória que nasceu dela.';
COMMENT ON COLUMN public.avaliacoes_de_resposta.avaliada_por IS '[sistema] Quem avaliou.';
COMMENT ON COLUMN public.avaliacoes_de_resposta.criada_em IS '[sistema] Quando avaliou.';
COMMENT ON COLUMN public.avaliacoes_de_resposta.atualizada_em IS '[sistema] Quando trocou a avaliação.';

ALTER TABLE public.exemplos_de_resposta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exemplos_de_resposta FORCE ROW LEVEL SECURITY;
CREATE POLICY exemplos_de_resposta_da_empresa ON public.exemplos_de_resposta FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
ALTER TABLE public.exemplos_usados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exemplos_usados FORCE ROW LEVEL SECURITY;
CREATE POLICY exemplos_usados_da_empresa ON public.exemplos_usados FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
ALTER TABLE public.avaliacoes_de_resposta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.avaliacoes_de_resposta FORCE ROW LEVEL SECURITY;
CREATE POLICY avaliacoes_de_resposta_da_empresa ON public.avaliacoes_de_resposta FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE OR REPLACE FUNCTION public.vetores_pendentes(modelo text, limite integer)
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
    UNION ALL
    (SELECT x.empresa_id, 'exemplos_de_resposta', x.id FROM public.exemplos_de_resposta x
      WHERE x.vetor_modelo IS DISTINCT FROM modelo AND x.situacao <> 'apagado' LIMIT limite)
    LIMIT limite
  $$;

-- Down Migration

CREATE OR REPLACE FUNCTION public.vetores_pendentes(modelo text, limite integer)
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
DROP TABLE public.avaliacoes_de_resposta;
DROP TABLE public.exemplos_usados;
DROP TRIGGER exemplos_limpar_vetor ON public.exemplos_de_resposta;
DROP FUNCTION public.exemplos_limpar_vetor();
DROP TABLE public.exemplos_de_resposta;
