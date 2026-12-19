-- M12-15 (decisão 0133): a conversa falada com o coordenador pelo aparelho.
-- 1. mensagens_de_conversa ganha por_voz: a pessoa falou a mensagem (o coordenador responde curto, e a auditoria sabe).
-- 2. confirmacoes_de_voz: a ação de dinheiro, de envio para fora ou de apagar pedida por voz, guardada com os
--    parâmetros exatos até a pessoa dizer "sim" (ou tocar em Confirmar). O "sim" roda exatamente a chamada guardada.
-- Ver docs/banco/decisoes.md, seção 137.

-- Up Migration

ALTER TABLE public.mensagens_de_conversa ADD COLUMN por_voz boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.mensagens_de_conversa.por_voz IS
  '[sistema] A pessoa falou a mensagem na conversa falada com o coordenador (M12-15): só o texto reconhecido chega.';

CREATE TABLE public.confirmacoes_de_voz (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  conversa_id uuid NOT NULL,
  pessoa_id uuid NOT NULL,
  agente_id uuid NOT NULL,
  execucao_id uuid,
  ferramenta text NOT NULL CHECK (ferramenta ~ '^[a-z_]{2,60}$'),
  parametros jsonb NOT NULL CHECK (jsonb_typeof(parametros) = 'object' AND octet_length(parametros::text) <= 50000),
  conferencia text NOT NULL CHECK (conferencia ~ '^[0-9a-f]{64}$'),
  resumo text NOT NULL CHECK (length(trim(resumo)) BETWEEN 1 AND 300),
  situacao text NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'confirmada', 'cancelada', 'falhou')),
  observacao text CHECK (length(observacao) BETWEEN 1 AND 1000),
  criada_em timestamptz NOT NULL DEFAULT now(),
  vence_em timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
  decidida_em timestamptz,
  CONSTRAINT confirmacoes_de_voz_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT confirmacoes_de_voz_da_conversa FOREIGN KEY (empresa_id, conversa_id)
    REFERENCES public.conversas (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT confirmacoes_de_voz_da_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE,
  CONSTRAINT confirmacoes_de_voz_do_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT confirmacoes_de_voz_da_execucao FOREIGN KEY (empresa_id, execucao_id)
    REFERENCES public.execucoes_de_agente (empresa_id, id) ON DELETE SET NULL (execucao_id),
  CONSTRAINT confirmacoes_de_voz_decisao CHECK ((situacao = 'pendente') = (decidida_em IS NULL))
);
CREATE INDEX confirmacoes_de_voz_da_conversa ON public.confirmacoes_de_voz (empresa_id, conversa_id, criada_em DESC);
-- Uma ação guardada por conversa de cada vez: a nova cancela a anterior.
CREATE UNIQUE INDEX confirmacoes_de_voz_uma_pendente ON public.confirmacoes_de_voz (conversa_id)
  WHERE situacao = 'pendente';
COMMENT ON TABLE public.confirmacoes_de_voz IS
  'Ação pedida por voz ao coordenador (M12-15) que espera o "sim" da pessoa: dinheiro, envio para fora ou apagar.';
COMMENT ON COLUMN public.confirmacoes_de_voz.id IS '[sistema] Identificador da ação guardada.';
COMMENT ON COLUMN public.confirmacoes_de_voz.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.confirmacoes_de_voz.conversa_id IS '[sistema] A conversa falada com o coordenador.';
COMMENT ON COLUMN public.confirmacoes_de_voz.pessoa_id IS '[sistema] Quem pediu e é a única que confirma.';
COMMENT ON COLUMN public.confirmacoes_de_voz.agente_id IS '[sistema] O agente que chamou a ferramenta.';
COMMENT ON COLUMN public.confirmacoes_de_voz.execucao_id IS '[sistema] A execução que guardou a ação.';
COMMENT ON COLUMN public.confirmacoes_de_voz.ferramenta IS '[sistema] A ferramenta que vai rodar.';
COMMENT ON COLUMN public.confirmacoes_de_voz.parametros IS
  '[empresa] Os parâmetros exatos da chamada: o "sim" roda estes, sem a IA gerar de novo.';
COMMENT ON COLUMN public.confirmacoes_de_voz.conferencia IS
  '[sistema] O hash dos parâmetros (como nas aprovações): o que roda é o que foi guardado.';
COMMENT ON COLUMN public.confirmacoes_de_voz.resumo IS '[empresa] O que vai ser feito, lido para a pessoa confirmar.';
COMMENT ON COLUMN public.confirmacoes_de_voz.situacao IS '[sistema] pendente, confirmada, cancelada ou falhou.';
COMMENT ON COLUMN public.confirmacoes_de_voz.observacao IS
  '[empresa] O que aconteceu depois de confirmada (feito, foi para a aprovação ou o erro).';
COMMENT ON COLUMN public.confirmacoes_de_voz.criada_em IS '[sistema] Quando foi guardada.';
COMMENT ON COLUMN public.confirmacoes_de_voz.vence_em IS
  '[sistema] Até quando espera o "sim" (10 minutos); depois, conta como cancelada.';
COMMENT ON COLUMN public.confirmacoes_de_voz.decidida_em IS '[sistema] Quando foi confirmada ou cancelada.';

ALTER TABLE public.confirmacoes_de_voz ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.confirmacoes_de_voz FORCE ROW LEVEL SECURITY;
CREATE POLICY confirmacoes_de_voz_da_empresa ON public.confirmacoes_de_voz FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- Down Migration

DROP TABLE public.confirmacoes_de_voz;
ALTER TABLE public.mensagens_de_conversa DROP COLUMN por_voz;
