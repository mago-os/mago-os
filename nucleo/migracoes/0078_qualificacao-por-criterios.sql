-- M9-12: qualificação por critérios com pontos, por funil (decisão 0079). Os critérios de cada funil (somando 100),
-- as marcas de cada critério nos negócios, a regra do lead que fica abaixo da nota (nutrir, perder ou deixar) e a nota
-- de lead quente da empresa. Contrato em contratos/src/vendas/qualificacao.ts. Explicado em docs/banco/decisoes.md,
-- seção 81.

-- Up Migration

CREATE TABLE public.criterios_de_qualificacao (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  funil_id uuid NOT NULL,
  ordem smallint NOT NULL CHECK (ordem BETWEEN 0 AND 11),
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 80),
  pergunta text NOT NULL CHECK (length(trim(pergunta)) BETWEEN 1 AND 300),
  pontos smallint NOT NULL CHECK (pontos BETWEEN 1 AND 100),
  CONSTRAINT criterios_de_qualificacao_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT criterios_de_qualificacao_funil FOREIGN KEY (empresa_id, funil_id)
    REFERENCES public.funis (empresa_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX criterios_de_qualificacao_nome_unico
  ON public.criterios_de_qualificacao (funil_id, lower(nome));
CREATE INDEX criterios_de_qualificacao_do_funil ON public.criterios_de_qualificacao (empresa_id, funil_id, ordem);
COMMENT ON TABLE public.criterios_de_qualificacao IS
  'Os critérios de qualificação de cada funil (até 12, somando 100 pontos): a nota do lead é a soma dos "sim".';
COMMENT ON COLUMN public.criterios_de_qualificacao.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.criterios_de_qualificacao.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.criterios_de_qualificacao.funil_id IS '[sistema] O funil.';
COMMENT ON COLUMN public.criterios_de_qualificacao.ordem IS '[empresa] Ordem do critério (a partir de 0).';
COMMENT ON COLUMN public.criterios_de_qualificacao.nome IS '[empresa] Nome curto, ex.: Orçamento.';
COMMENT ON COLUMN public.criterios_de_qualificacao.pergunta IS '[empresa] O que o agente precisa descobrir.';
COMMENT ON COLUMN public.criterios_de_qualificacao.pontos IS '[empresa] Pontos que o "sim" soma na nota.';

CREATE TABLE public.marcas_de_criterio (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  negocio_id uuid NOT NULL,
  criterio_id uuid NOT NULL,
  marca text NOT NULL CHECK (marca IN ('sim', 'nao', 'nao_sei')),
  trecho text CHECK (length(trecho) <= 500),
  pessoa_id uuid,
  agente_id uuid,
  marcada_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (negocio_id, criterio_id),
  CONSTRAINT marcas_de_criterio_negocio FOREIGN KEY (empresa_id, negocio_id)
    REFERENCES public.negocios (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT marcas_de_criterio_criterio FOREIGN KEY (empresa_id, criterio_id)
    REFERENCES public.criterios_de_qualificacao (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT marcas_de_criterio_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (pessoa_id),
  CONSTRAINT marcas_de_criterio_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (agente_id)
);
CREATE INDEX marcas_de_criterio_do_criterio ON public.marcas_de_criterio (empresa_id, criterio_id);
COMMENT ON TABLE public.marcas_de_criterio IS
  'A marca de cada critério em cada negócio (a última vale): sim, não ou ainda não sei, com o trecho e quem marcou.';
COMMENT ON COLUMN public.marcas_de_criterio.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.marcas_de_criterio.negocio_id IS '[sistema] O negócio.';
COMMENT ON COLUMN public.marcas_de_criterio.criterio_id IS '[sistema] O critério do funil.';
COMMENT ON COLUMN public.marcas_de_criterio.marca IS '[empresa] sim, nao ou nao_sei.';
COMMENT ON COLUMN public.marcas_de_criterio.trecho IS '[pessoal] O que o cliente disse que justifica a marca.';
COMMENT ON COLUMN public.marcas_de_criterio.pessoa_id IS '[sistema] A pessoa que marcou (ou nulo).';
COMMENT ON COLUMN public.marcas_de_criterio.agente_id IS '[sistema] O agente que marcou (ou nulo).';
COMMENT ON COLUMN public.marcas_de_criterio.marcada_em IS '[sistema] Quando foi marcada.';

ALTER TABLE public.funis
  ADD COLUMN lead_frio text NOT NULL DEFAULT 'deixar' CHECK (lead_frio IN ('nutrir', 'perder', 'deixar')),
  ADD COLUMN etapa_de_nutricao_id uuid,
  ADD COLUMN cadencia_de_nutricao_id uuid,
  ADD COLUMN perder_sem_resposta boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT funis_etapa_de_nutricao FOREIGN KEY (empresa_id, etapa_de_nutricao_id)
    REFERENCES public.etapas_de_funil (empresa_id, id) ON DELETE SET NULL (etapa_de_nutricao_id),
  ADD CONSTRAINT funis_cadencia_de_nutricao FOREIGN KEY (empresa_id, cadencia_de_nutricao_id)
    REFERENCES public.cadencias (empresa_id, id) ON DELETE SET NULL (cadencia_de_nutricao_id);
COMMENT ON COLUMN public.funis.lead_frio IS
  '[empresa] O lead abaixo da nota, com todos os critérios respondidos: nutrir, perder ou deixar (uma pessoa decide).';
COMMENT ON COLUMN public.funis.etapa_de_nutricao_id IS '[empresa] Nutrir: a etapa aberta para onde o negócio vai.';
COMMENT ON COLUMN public.funis.cadencia_de_nutricao_id IS '[empresa] Nutrir: a cadência em que o negócio entra.';
COMMENT ON COLUMN public.funis.perder_sem_resposta IS
  '[empresa] Nutrir: sem resposta até o fim da cadência, o negócio vira perdido (motivo "Parou de responder").';

ALTER TABLE public.inscricoes_em_cadencia
  ADD COLUMN de_nutricao boolean NOT NULL DEFAULT false,
  DROP CONSTRAINT inscricoes_em_cadencia_proximo_passo_check,
  ADD CONSTRAINT inscricoes_em_cadencia_proximo_passo_check CHECK (proximo_passo BETWEEN 0 AND 10);
COMMENT ON COLUMN public.inscricoes_em_cadencia.de_nutricao IS
  '[sistema] A inscrição veio da regra do lead frio (nutrir): depois do último passo espera uma semana pela resposta, e no fim sem resposta o funil pode marcar perdido.';

ALTER TABLE public.perfis_de_cliente_ideal
  ADD COLUMN nota_de_lead_quente smallint NOT NULL DEFAULT 70 CHECK (nota_de_lead_quente BETWEEN 50 AND 95);
COMMENT ON COLUMN public.perfis_de_cliente_ideal.nota_de_lead_quente IS
  '[empresa] A nota a partir da qual o lead é quente (50 a 95).';

-- Os critérios padrão em todos os funis que já existem (a pessoa ajusta depois).
INSERT INTO public.criterios_de_qualificacao (empresa_id, funil_id, ordem, nome, pergunta, pontos)
SELECT f.empresa_id, f.id, c.ordem, c.nome, c.pergunta, c.pontos
  FROM public.funis f
 CROSS JOIN (VALUES
   (0, 'Segmento', 'O cliente é de um segmento que a empresa atende?', 20),
   (1, 'Porte', 'O porte do cliente combina com o perfil de cliente ideal?', 15),
   (2, 'Região', 'O cliente está numa cidade ou estado que a empresa atende?', 10),
   (3, 'Orçamento', 'O orçamento do cliente chega ao mínimo da empresa?', 25),
   (4, 'Prazo', 'O cliente quer começar em até 60 dias?', 15),
   (5, 'Quem decide', 'Quem está conversando é quem decide a compra?', 15)
 ) AS c (ordem, nome, pergunta, pontos);

ALTER TABLE public.criterios_de_qualificacao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.criterios_de_qualificacao FORCE ROW LEVEL SECURITY;
ALTER TABLE public.marcas_de_criterio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marcas_de_criterio FORCE ROW LEVEL SECURITY;
CREATE POLICY criterios_de_qualificacao_da_empresa_ativa ON public.criterios_de_qualificacao
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY marcas_de_criterio_da_empresa_ativa ON public.marcas_de_criterio
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- Down Migration

ALTER TABLE public.perfis_de_cliente_ideal DROP COLUMN nota_de_lead_quente;
UPDATE public.inscricoes_em_cadencia SET proximo_passo = 9 WHERE proximo_passo = 10;
ALTER TABLE public.inscricoes_em_cadencia DROP COLUMN de_nutricao,
  DROP CONSTRAINT inscricoes_em_cadencia_proximo_passo_check,
  ADD CONSTRAINT inscricoes_em_cadencia_proximo_passo_check CHECK (proximo_passo BETWEEN 0 AND 9);
ALTER TABLE public.funis
  DROP CONSTRAINT funis_cadencia_de_nutricao,
  DROP CONSTRAINT funis_etapa_de_nutricao,
  DROP COLUMN perder_sem_resposta,
  DROP COLUMN cadencia_de_nutricao_id,
  DROP COLUMN etapa_de_nutricao_id,
  DROP COLUMN lead_frio;
DROP TABLE public.marcas_de_criterio;
DROP TABLE public.criterios_de_qualificacao;
