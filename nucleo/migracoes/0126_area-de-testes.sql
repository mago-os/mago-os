-- M12-08 (decisão 0126): a área de testes do agente.
-- 1. conversas_de_teste: a conversa de quem testa com o agente, separada das conversas de verdade, com o cliente
--    fictício, o papel de cliente e o rascunho (instruções, modelo e skills em rascunho) que vale só nela.
-- 2. mensagens_de_teste: as mensagens dessa conversa.
-- 3. casos_de_prova: a pergunta e o que a resposta precisa ter e não pode ter (a M12-09 roda e corrige a prova).
-- 4. execucoes_de_agente ganha a origem 'teste' e a ligação com a conversa de teste (apagar o teste não apaga o custo).
-- 5. passos_de_execucao ganha a marca de simulado (a ação que não rodou no teste).
-- 6. apagar_passos_antigos apaga também as conversas de teste paradas há mais de 90 dias.
-- Ver docs/banco/decisoes.md, seção 129.

-- Up Migration

CREATE TABLE public.conversas_de_teste (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  agente_id uuid NOT NULL,
  pessoa_id uuid NOT NULL,
  nome_do_cliente text NOT NULL DEFAULT 'Cliente de teste' CHECK (length(trim(nome_do_cliente)) BETWEEN 1 AND 120),
  papel_do_cliente text CHECK (papel_do_cliente IN ('curioso', 'apressado', 'irritado', 'golpista')),
  instrucoes_em_rascunho text CHECK (length(instrucoes_em_rascunho) <= 20000),
  modelo_conta_id uuid,
  modelo text CHECK (length(modelo) BETWEEN 1 AND 200),
  skills_em_rascunho boolean NOT NULL DEFAULT false,
  criada_em timestamptz NOT NULL DEFAULT now(),
  atualizada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conversas_de_teste_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT conversas_de_teste_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT conversas_de_teste_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE,
  CONSTRAINT conversas_de_teste_modelo_inteiro CHECK ((modelo_conta_id IS NULL) = (modelo IS NULL))
);
CREATE INDEX conversas_de_teste_do_agente ON public.conversas_de_teste (empresa_id, agente_id, atualizada_em DESC);
COMMENT ON TABLE public.conversas_de_teste IS
  'Conversa de teste com um agente (M12-08): as ações ficam simuladas, nada sai para fora e o rascunho vale só aqui.';
COMMENT ON COLUMN public.conversas_de_teste.id IS '[sistema] Identificador da conversa de teste.';
COMMENT ON COLUMN public.conversas_de_teste.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.conversas_de_teste.agente_id IS '[sistema] O agente testado.';
COMMENT ON COLUMN public.conversas_de_teste.pessoa_id IS '[sistema] Quem testa.';
COMMENT ON COLUMN public.conversas_de_teste.nome_do_cliente IS
  '[empresa] O nome do cliente fictício (no agente de atendimento, quem testa faz o papel dele).';
COMMENT ON COLUMN public.conversas_de_teste.papel_do_cliente IS
  '[sistema] O papel de cliente escolhido (curioso, apressado, irritado ou golpista), ou nulo.';
COMMENT ON COLUMN public.conversas_de_teste.instrucoes_em_rascunho IS
  '[empresa] As instruções do agente em rascunho: substituem as dele só nesta conversa (nulo: as de sempre).';
COMMENT ON COLUMN public.conversas_de_teste.modelo_conta_id IS
  '[sistema] A conta do modelo em rascunho (nulo: o do agente). Conta que sumiu: o teste avisa e não roda.';
COMMENT ON COLUMN public.conversas_de_teste.modelo IS '[sistema] O modelo em rascunho (nulo: o do agente).';
COMMENT ON COLUMN public.conversas_de_teste.skills_em_rascunho IS
  '[sistema] Usa a versão em rascunho das skills da empresa que têm uma.';
COMMENT ON COLUMN public.conversas_de_teste.criada_em IS '[sistema] Quando o teste começou.';
COMMENT ON COLUMN public.conversas_de_teste.atualizada_em IS '[sistema] A última mensagem ou mudança.';

CREATE TABLE public.mensagens_de_teste (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  conversa_de_teste_id uuid NOT NULL,
  autor text NOT NULL CHECK (autor IN ('pessoa', 'agente', 'sistema')),
  texto text NOT NULL CHECK (length(trim(texto)) BETWEEN 1 AND 8000),
  execucao_id uuid,
  criada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mensagens_de_teste_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT mensagens_de_teste_conversa FOREIGN KEY (empresa_id, conversa_de_teste_id)
    REFERENCES public.conversas_de_teste (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT mensagens_de_teste_execucao FOREIGN KEY (empresa_id, execucao_id)
    REFERENCES public.execucoes_de_agente (empresa_id, id) ON DELETE SET NULL (execucao_id)
);
CREATE INDEX mensagens_de_teste_da_conversa ON public.mensagens_de_teste (empresa_id, conversa_de_teste_id, criada_em);
COMMENT ON TABLE public.mensagens_de_teste IS 'As mensagens de uma conversa de teste (M12-08).';
COMMENT ON COLUMN public.mensagens_de_teste.id IS '[sistema] Identificador da mensagem.';
COMMENT ON COLUMN public.mensagens_de_teste.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.mensagens_de_teste.conversa_de_teste_id IS '[sistema] A conversa de teste.';
COMMENT ON COLUMN public.mensagens_de_teste.autor IS '[sistema] pessoa (quem testa), agente ou sistema (um aviso).';
COMMENT ON COLUMN public.mensagens_de_teste.texto IS '[empresa] O texto da mensagem.';
COMMENT ON COLUMN public.mensagens_de_teste.execucao_id IS '[sistema] A execução que escreveu a resposta do agente.';
COMMENT ON COLUMN public.mensagens_de_teste.criada_em IS '[sistema] Quando foi escrita.';

CREATE TABLE public.casos_de_prova (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  agente_id uuid NOT NULL,
  pergunta text NOT NULL CHECK (length(trim(pergunta)) BETWEEN 1 AND 2000),
  resposta_de_referencia text CHECK (length(resposta_de_referencia) <= 4000),
  precisa_ter text CHECK (length(precisa_ter) <= 2000),
  nao_pode_ter text CHECK (length(nao_pode_ter) <= 2000),
  origem text NOT NULL CHECK (origem IN ('teste', 'tela')),
  conversa_de_teste_id uuid,
  criado_por uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT casos_de_prova_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT casos_de_prova_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT casos_de_prova_conversa FOREIGN KEY (empresa_id, conversa_de_teste_id)
    REFERENCES public.conversas_de_teste (empresa_id, id) ON DELETE SET NULL (conversa_de_teste_id),
  CONSTRAINT casos_de_prova_quem_criou FOREIGN KEY (empresa_id, criado_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (criado_por)
);
CREATE INDEX casos_de_prova_do_agente ON public.casos_de_prova (empresa_id, agente_id, criado_em);
COMMENT ON TABLE public.casos_de_prova IS
  'Casos de prova de um agente (M12-08): a pergunta e o que a resposta precisa ter e não pode ter (a M12-09 corrige).';
COMMENT ON COLUMN public.casos_de_prova.id IS '[sistema] Identificador do caso.';
COMMENT ON COLUMN public.casos_de_prova.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.casos_de_prova.agente_id IS '[sistema] O agente provado.';
COMMENT ON COLUMN public.casos_de_prova.pergunta IS '[empresa] A mensagem que o agente recebe na prova.';
COMMENT ON COLUMN public.casos_de_prova.resposta_de_referencia IS '[empresa] Uma boa resposta, como referência.';
COMMENT ON COLUMN public.casos_de_prova.precisa_ter IS '[empresa] O que a resposta precisa ter.';
COMMENT ON COLUMN public.casos_de_prova.nao_pode_ter IS '[empresa] O que a resposta não pode ter.';
COMMENT ON COLUMN public.casos_de_prova.origem IS '[sistema] teste (guardado de uma conversa de teste) ou tela.';
COMMENT ON COLUMN public.casos_de_prova.conversa_de_teste_id IS '[sistema] A conversa de teste de onde veio.';
COMMENT ON COLUMN public.casos_de_prova.criado_por IS '[sistema] Quem guardou o caso.';
COMMENT ON COLUMN public.casos_de_prova.criado_em IS '[sistema] Quando foi guardado.';

ALTER TABLE public.execucoes_de_agente DROP CONSTRAINT execucoes_de_agente_origem_check,
  ADD CONSTRAINT execucoes_de_agente_origem_check
    CHECK (origem IN ('conversa', 'tarefa', 'delegacao', 'atendimento', 'teste')),
  ADD COLUMN conversa_de_teste_id uuid,
  ADD CONSTRAINT execucoes_da_conversa_de_teste FOREIGN KEY (empresa_id, conversa_de_teste_id)
    REFERENCES public.conversas_de_teste (empresa_id, id) ON DELETE SET NULL (conversa_de_teste_id),
  ADD CONSTRAINT execucoes_do_teste CHECK (conversa_de_teste_id IS NULL OR origem = 'teste');
CREATE INDEX execucoes_da_conversa_de_teste ON public.execucoes_de_agente (conversa_de_teste_id)
  WHERE conversa_de_teste_id IS NOT NULL;
COMMENT ON COLUMN public.execucoes_de_agente.conversa_de_teste_id IS
  '[sistema] Na área de testes (M12-08): a conversa de teste. Apagar o teste não apaga a execução nem o custo.';

ALTER TABLE public.passos_de_execucao ADD COLUMN simulado boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.passos_de_execucao.simulado IS
  '[sistema] Na área de testes (M12-08): a ação não rodou; o agente recebeu o que ela teria feito.';

ALTER TABLE public.conversas_de_teste ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversas_de_teste FORCE ROW LEVEL SECURITY;
CREATE POLICY conversas_de_teste_da_empresa ON public.conversas_de_teste FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
ALTER TABLE public.mensagens_de_teste ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mensagens_de_teste FORCE ROW LEVEL SECURITY;
CREATE POLICY mensagens_de_teste_da_empresa ON public.mensagens_de_teste FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
ALTER TABLE public.casos_de_prova ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.casos_de_prova FORCE ROW LEVEL SECURITY;
CREATE POLICY casos_de_prova_da_empresa ON public.casos_de_prova FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A verificação diária apaga também as conversas de teste paradas há mais de 90 dias (como os passos).
CREATE OR REPLACE FUNCTION public.apagar_passos_antigos()
  RETURNS integer
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    WITH testes AS (
      DELETE FROM public.conversas_de_teste WHERE atualizada_em < now() - interval '90 days' RETURNING 1
    ), apagados AS (
      DELETE FROM public.passos_de_execucao WHERE criado_em < now() - interval '90 days' RETURNING 1
    )
    SELECT count(*)::integer FROM apagados
  $$;
COMMENT ON FUNCTION public.apagar_passos_antigos() IS
  'Para a verificação diária: apaga os passos e as conversas de teste com mais de 90 dias.';

-- Down Migration

CREATE OR REPLACE FUNCTION public.apagar_passos_antigos()
  RETURNS integer
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    WITH apagados AS (
      DELETE FROM public.passos_de_execucao WHERE criado_em < now() - interval '90 days' RETURNING 1
    )
    SELECT count(*)::integer FROM apagados
  $$;
COMMENT ON FUNCTION public.apagar_passos_antigos() IS 'Para a verificação diária: apaga os passos com mais de 90 dias.';
ALTER TABLE public.passos_de_execucao DROP COLUMN simulado;
DELETE FROM public.execucoes_de_agente WHERE origem = 'teste';
DROP INDEX public.execucoes_da_conversa_de_teste;
ALTER TABLE public.execucoes_de_agente DROP CONSTRAINT execucoes_do_teste,
  DROP CONSTRAINT execucoes_da_conversa_de_teste, DROP COLUMN conversa_de_teste_id,
  DROP CONSTRAINT execucoes_de_agente_origem_check,
  ADD CONSTRAINT execucoes_de_agente_origem_check CHECK (origem IN ('conversa', 'tarefa', 'delegacao', 'atendimento'));
DROP TABLE public.casos_de_prova;
DROP TABLE public.mensagens_de_teste;
DROP TABLE public.conversas_de_teste;
