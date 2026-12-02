-- M9-07: agentes especialistas no canal (decisão 0075). Os especialistas de cada canal (assuntos, limites de
-- negociação) e as etapas do funil em que entram; quem atende a conversa agora e a contagem das passagens seguidas
-- entre agentes; o modelo pronto "Negociação". Contrato em contratos/src/conversas/especialistas.ts. Explicado em
-- docs/banco/decisoes.md, seção 76.

-- Up Migration

CREATE TABLE public.especialistas_do_canal (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  canal_id uuid NOT NULL,
  agente_id uuid NOT NULL,
  assuntos text[] NOT NULL DEFAULT '{}' CHECK (cardinality(assuntos) <= 20),
  desconto_maximo_porcento numeric(5, 2) CHECK (desconto_maximo_porcento BETWEEN 0 AND 100),
  valor_minimo_centavos bigint CHECK (valor_minimo_centavos BETWEEN 0 AND 100000000000),
  ordem smallint NOT NULL DEFAULT 0 CHECK (ordem BETWEEN 0 AND 4),
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT especialistas_do_canal_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT especialistas_do_canal_um_por_agente UNIQUE (canal_id, agente_id),
  CONSTRAINT especialistas_do_canal_canal FOREIGN KEY (empresa_id, canal_id)
    REFERENCES public.canais_de_contato (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT especialistas_do_canal_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE public.especialistas_do_canal IS
  'Os agentes especialistas de cada canal (até 5): os assuntos que atendem e os limites de negociação.';
COMMENT ON COLUMN public.especialistas_do_canal.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.especialistas_do_canal.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.especialistas_do_canal.canal_id IS '[sistema] Canal.';
COMMENT ON COLUMN public.especialistas_do_canal.agente_id IS '[sistema] O agente de atendimento que é especialista.';
COMMENT ON COLUMN public.especialistas_do_canal.assuntos IS '[empresa] Os assuntos que ele atende (ex.: desconto).';
COMMENT ON COLUMN public.especialistas_do_canal.desconto_maximo_porcento IS
  '[empresa] Desconto que ele dá sem pedir aprovação (vazio: todo desconto pede aprovação).';
COMMENT ON COLUMN public.especialistas_do_canal.valor_minimo_centavos IS
  '[empresa] Valor mínimo do negócio depois do desconto (vazio: sem piso).';
COMMENT ON COLUMN public.especialistas_do_canal.ordem IS '[empresa] Ordem na lista do canal.';
COMMENT ON COLUMN public.especialistas_do_canal.criado_em IS '[sistema] Quando entrou no canal.';

CREATE TABLE public.etapas_do_especialista (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  especialista_id uuid NOT NULL,
  etapa_id uuid NOT NULL,
  PRIMARY KEY (especialista_id, etapa_id),
  CONSTRAINT etapas_do_especialista_especialista FOREIGN KEY (empresa_id, especialista_id)
    REFERENCES public.especialistas_do_canal (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT etapas_do_especialista_etapa FOREIGN KEY (empresa_id, etapa_id)
    REFERENCES public.etapas_de_funil (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX etapas_do_especialista_por_etapa ON public.etapas_do_especialista (empresa_id, etapa_id);
COMMENT ON TABLE public.etapas_do_especialista IS 'As etapas do funil em que cada especialista entra.';
COMMENT ON COLUMN public.etapas_do_especialista.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.etapas_do_especialista.especialista_id IS '[sistema] O especialista do canal.';
COMMENT ON COLUMN public.etapas_do_especialista.etapa_id IS '[sistema] A etapa do funil.';

ALTER TABLE public.especialistas_do_canal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.especialistas_do_canal FORCE ROW LEVEL SECURITY;
ALTER TABLE public.etapas_do_especialista ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.etapas_do_especialista FORCE ROW LEVEL SECURITY;
CREATE POLICY especialistas_do_canal_da_empresa_ativa ON public.especialistas_do_canal
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY etapas_do_especialista_da_empresa_ativa ON public.etapas_do_especialista
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- Quem atende a conversa agora (vazio: o agente geral do canal) e as passagens seguidas entre agentes.
ALTER TABLE public.conversas_com_contatos
  ADD COLUMN agente_atual_id uuid,
  ADD COLUMN passagens_entre_agentes smallint NOT NULL DEFAULT 0 CHECK (passagens_entre_agentes BETWEEN 0 AND 10),
  ADD CONSTRAINT conversas_com_contatos_agente_atual FOREIGN KEY (empresa_id, agente_atual_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (agente_atual_id);
COMMENT ON COLUMN public.conversas_com_contatos.agente_atual_id IS
  '[sistema] O especialista que atende agora (vazio: o agente geral do canal).';
COMMENT ON COLUMN public.conversas_com_contatos.passagens_entre_agentes IS
  '[sistema] Passagens seguidas entre agentes sem uma resposta ao cliente (na quarta, vai para uma pessoa).';

ALTER TABLE public.agentes DROP CONSTRAINT agentes_modelo_pronto_check,
  ADD CONSTRAINT agentes_modelo_pronto_check CHECK (modelo_pronto IN ('sdr', 'negociacao'));
COMMENT ON COLUMN public.agentes.modelo_pronto IS
  '[sistema] De que modelo pronto o agente nasceu (sdr, M9-06; negociacao, M9-07); vazio nos outros, inclusive no Atendimento.';

-- Down Migration

UPDATE public.agentes SET modelo_pronto = NULL WHERE modelo_pronto = 'negociacao';
ALTER TABLE public.agentes DROP CONSTRAINT agentes_modelo_pronto_check,
  ADD CONSTRAINT agentes_modelo_pronto_check CHECK (modelo_pronto IN ('sdr'));
COMMENT ON COLUMN public.agentes.modelo_pronto IS
  '[sistema] De que modelo pronto o agente nasceu (sdr, M9-06); vazio nos outros, inclusive no Atendimento.';
ALTER TABLE public.conversas_com_contatos DROP CONSTRAINT conversas_com_contatos_agente_atual,
  DROP COLUMN passagens_entre_agentes, DROP COLUMN agente_atual_id;
DROP TABLE public.etapas_do_especialista;
DROP TABLE public.especialistas_do_canal;
