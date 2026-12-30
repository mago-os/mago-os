-- Up Migration
-- M13-03 (decisão 0154): expediente de cada pessoa, ausências, feriados da empresa na agenda e sugestão de horários.
-- Explicado em docs/banco/decisoes.md, seção 145.
--
-- 1. agenda_da_empresa: o expediente padrão da empresa (nulo: o horário do atendimento) e até que ano os feriados
--    nacionais já entraram sozinhos na lista (tirar um deles fica valendo).
-- 2. expedientes: o expediente de cada pessoa (nulo: o padrão da empresa) e se ela segue os feriados da empresa.
-- 3. ausencias: os dias inteiros em que a pessoa não está (férias, folga, viagem), com o motivo opcional.
-- 4. eventos.pular_feriados: a repetição deixa de fora as vezes que caem num feriado da empresa.
-- A lista de feriados continua sendo feriados_do_atendimento, agora usada também pela agenda.

CREATE TABLE public.agenda_da_empresa (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas (id) ON DELETE CASCADE,
  expediente_padrao jsonb CHECK (expediente_padrao IS NULL OR jsonb_typeof(expediente_padrao) = 'object'),
  nacionais_ate smallint CHECK (nacionais_ate BETWEEN 2000 AND 2200),
  atualizada_em timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.agenda_da_empresa IS
  'O expediente padrão da empresa e o controle dos feriados nacionais que entram sozinhos (decisão 0154).';
COMMENT ON COLUMN public.agenda_da_empresa.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.agenda_da_empresa.expediente_padrao IS
  '[empresa] Expediente de quem não preencheu o seu, por dia da semana ("0" domingo a "6" sábado), com os intervalos HH:MM no fuso de cada pessoa (nulo: o horário do atendimento).';
COMMENT ON COLUMN public.agenda_da_empresa.nacionais_ate IS
  '[sistema] Até que ano os feriados nacionais do Brasil já entraram sozinhos na lista.';
COMMENT ON COLUMN public.agenda_da_empresa.atualizada_em IS '[sistema] Última mudança.';
ALTER TABLE public.agenda_da_empresa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agenda_da_empresa FORCE ROW LEVEL SECURITY;
CREATE POLICY agenda_da_empresa_da_empresa_ativa ON public.agenda_da_empresa
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.expedientes (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  pessoa_id uuid NOT NULL,
  expediente jsonb CHECK (expediente IS NULL OR jsonb_typeof(expediente) = 'object'),
  segue_feriados boolean NOT NULL DEFAULT true,
  atualizado_por uuid,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, pessoa_id),
  CONSTRAINT expedientes_da_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE
);
COMMENT ON TABLE public.expedientes IS 'O expediente de cada pessoa e se ela segue os feriados da empresa (decisão 0154).';
COMMENT ON COLUMN public.expedientes.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.expedientes.pessoa_id IS '[sistema] A pessoa.';
COMMENT ON COLUMN public.expedientes.expediente IS
  '[pessoal] Quando a pessoa trabalha, por dia da semana ("0" domingo a "6" sábado), com os intervalos HH:MM no fuso dela (nulo: o padrão da empresa).';
COMMENT ON COLUMN public.expedientes.segue_feriados IS
  '[pessoal] A pessoa folga nos feriados da empresa (falso: mora em outro lugar, por exemplo).';
COMMENT ON COLUMN public.expedientes.atualizado_por IS '[sistema] Quem mudou por último (a pessoa, o gestor ou o administrador).';
COMMENT ON COLUMN public.expedientes.atualizado_em IS '[sistema] Última mudança.';
ALTER TABLE public.expedientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expedientes FORCE ROW LEVEL SECURITY;
-- Todos da empresa leem (a sugestão de horários cruza o expediente de todos); quem muda, a API confere.
CREATE POLICY expedientes_da_empresa_ativa ON public.expedientes
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.ausencias (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  pessoa_id uuid NOT NULL,
  de date NOT NULL,
  ate date NOT NULL,
  motivo text CHECK (length(trim(motivo)) BETWEEN 1 AND 200),
  criada_por uuid NOT NULL,
  criada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ausencias_periodo CHECK (ate >= de AND ate - de <= 366),
  CONSTRAINT ausencias_da_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE
);
CREATE INDEX ausencias_da_pessoa_idx ON public.ausencias (empresa_id, pessoa_id, de);
COMMENT ON TABLE public.ausencias IS 'Os dias inteiros em que a pessoa não está: férias, folga, viagem (decisão 0154).';
COMMENT ON COLUMN public.ausencias.id IS '[sistema] Identificador (UUID v7).';
COMMENT ON COLUMN public.ausencias.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.ausencias.pessoa_id IS '[sistema] Quem não está.';
COMMENT ON COLUMN public.ausencias.de IS '[pessoal] O primeiro dia da ausência.';
COMMENT ON COLUMN public.ausencias.ate IS '[pessoal] O último dia da ausência.';
COMMENT ON COLUMN public.ausencias.motivo IS
  '[pessoal] Por quê (opcional). Só a pessoa, o gestor da área e o administrador veem; os colegas veem "Ausente".';
COMMENT ON COLUMN public.ausencias.criada_por IS '[sistema] Quem marcou.';
COMMENT ON COLUMN public.ausencias.criada_em IS '[sistema] Quando foi marcada.';
ALTER TABLE public.ausencias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ausencias FORCE ROW LEVEL SECURITY;
CREATE POLICY ausencias_da_empresa_ativa ON public.ausencias
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

ALTER TABLE public.eventos ADD COLUMN pular_feriados boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.eventos.pular_feriados IS
  '[empresa] Na repetição, as vezes que caem num feriado da empresa ficam de fora.';

COMMENT ON TABLE public.feriados_do_atendimento IS
  'Os feriados da empresa: o prazo do atendimento não conta neles (M11-02) e a agenda os respeita (M13-03).';

-- Down Migration
COMMENT ON TABLE public.feriados_do_atendimento IS 'Feriados em que o prazo do atendimento não conta (M11-02).';
ALTER TABLE public.eventos DROP COLUMN pular_feriados;
DROP TABLE public.ausencias;
DROP TABLE public.expedientes;
DROP TABLE public.agenda_da_empresa;
