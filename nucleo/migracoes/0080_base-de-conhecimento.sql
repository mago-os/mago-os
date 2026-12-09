-- M9-14: base de conhecimento dos agentes (decisão 0081). Uma biblioteca da empresa com textos e arquivos (PDF, texto
-- e Markdown), por etiquetas; cada agente consulta só os documentos com as etiquetas marcadas para ele. O texto é
-- dividido em trechos com uma coluna de busca de texto em português sem acento. Contrato em
-- contratos/src/agentes/conhecimento.ts. Explicado em docs/banco/decisoes.md, seção 83.

-- Up Migration

-- A busca de texto em português, sem acento ("garantía" e "garantia" valem igual), por radicais.
CREATE TEXT SEARCH CONFIGURATION public.portugues_sem_acento (COPY = pg_catalog.portuguese);
ALTER TEXT SEARCH CONFIGURATION public.portugues_sem_acento
  ALTER MAPPING FOR hword, hword_part, word WITH public.unaccent, portuguese_stem;
COMMENT ON TEXT SEARCH CONFIGURATION public.portugues_sem_acento IS
  'Busca de texto em português sem acento (M9-14): a de português do PostgreSQL com o unaccent na frente.';

CREATE TABLE public.documentos_de_conhecimento (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  titulo text NOT NULL CHECK (length(trim(titulo)) BETWEEN 1 AND 200),
  origem text NOT NULL CHECK (origem IN ('texto', 'arquivo')),
  texto text NOT NULL CHECK (length(trim(texto)) >= 1 AND length(texto) <= 300000),
  arquivo_nome text CHECK (length(trim(arquivo_nome)) BETWEEN 1 AND 200),
  arquivo_tipo text CHECK (arquivo_tipo IN ('application/pdf', 'text/plain', 'text/markdown')),
  arquivo_tamanho bigint CHECK (arquivo_tamanho BETWEEN 1 AND 26214400),
  arquivo_paginas integer CHECK (arquivo_paginas >= 1),
  arquivo_caminho text CHECK (length(arquivo_caminho) BETWEEN 1 AND 300),
  arquivado boolean NOT NULL DEFAULT false,
  criado_por uuid,
  criado_por_agente_id uuid,
  atualizado_por uuid,
  atualizado_por_agente_id uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT documentos_de_conhecimento_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT documentos_de_conhecimento_arquivo CHECK (
    CASE WHEN origem = 'arquivo'
      THEN arquivo_nome IS NOT NULL AND arquivo_tipo IS NOT NULL AND arquivo_tamanho IS NOT NULL
           AND arquivo_caminho IS NOT NULL
      ELSE arquivo_nome IS NULL AND arquivo_tipo IS NULL AND arquivo_tamanho IS NULL AND arquivo_caminho IS NULL
           AND arquivo_paginas IS NULL
    END)
);
CREATE INDEX documentos_de_conhecimento_da_empresa
  ON public.documentos_de_conhecimento (empresa_id, arquivado, lower(titulo));
COMMENT ON TABLE public.documentos_de_conhecimento IS
  'Documentos da base de conhecimento (M9-14) que os agentes consultam: textos escritos na tela e arquivos.';
COMMENT ON COLUMN public.documentos_de_conhecimento.id IS '[sistema] Identificador do documento.';
COMMENT ON COLUMN public.documentos_de_conhecimento.empresa_id IS '[sistema] Empresa dona do documento.';
COMMENT ON COLUMN public.documentos_de_conhecimento.titulo IS '[empresa] Título (o nome que o agente cita).';
COMMENT ON COLUMN public.documentos_de_conhecimento.origem IS '[sistema] texto (escrito na tela) ou arquivo (enviado).';
COMMENT ON COLUMN public.documentos_de_conhecimento.texto IS '[empresa] O texto: o escrito na tela ou o extraído do arquivo.';
COMMENT ON COLUMN public.documentos_de_conhecimento.arquivo_nome IS '[empresa] Nome do arquivo enviado.';
COMMENT ON COLUMN public.documentos_de_conhecimento.arquivo_tipo IS '[sistema] Formato do arquivo.';
COMMENT ON COLUMN public.documentos_de_conhecimento.arquivo_tamanho IS '[sistema] Tamanho do arquivo em bytes.';
COMMENT ON COLUMN public.documentos_de_conhecimento.arquivo_paginas IS '[sistema] Páginas do PDF.';
COMMENT ON COLUMN public.documentos_de_conhecimento.arquivo_caminho IS '[sistema] Onde o arquivo está no depósito (separado por empresa).';
COMMENT ON COLUMN public.documentos_de_conhecimento.arquivado IS '[empresa] Arquivado: nenhum agente lê, sem apagar.';
COMMENT ON COLUMN public.documentos_de_conhecimento.criado_por IS '[sistema] A pessoa que criou (ou aprovou o que o agente escreveu).';
COMMENT ON COLUMN public.documentos_de_conhecimento.criado_por_agente_id IS '[sistema] O agente que escreveu, quando veio de escrever_na_base.';
COMMENT ON COLUMN public.documentos_de_conhecimento.atualizado_por IS '[sistema] A pessoa da última mudança.';
COMMENT ON COLUMN public.documentos_de_conhecimento.atualizado_por_agente_id IS '[sistema] O agente da última mudança, quando foi um agente.';
COMMENT ON COLUMN public.documentos_de_conhecimento.criado_em IS '[sistema] Quando foi criado.';
COMMENT ON COLUMN public.documentos_de_conhecimento.atualizado_em IS '[sistema] Última mudança.';

CREATE TABLE public.etiquetas_do_documento (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  documento_id uuid NOT NULL,
  etiqueta_id uuid NOT NULL,
  PRIMARY KEY (documento_id, etiqueta_id),
  CONSTRAINT etiquetas_do_documento_documento FOREIGN KEY (empresa_id, documento_id)
    REFERENCES public.documentos_de_conhecimento (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT etiquetas_do_documento_etiqueta FOREIGN KEY (empresa_id, etiqueta_id)
    REFERENCES public.etiquetas (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX etiquetas_do_documento_por_etiqueta ON public.etiquetas_do_documento (empresa_id, etiqueta_id);
COMMENT ON TABLE public.etiquetas_do_documento IS 'Quais etiquetas da empresa cada documento da base tem.';
COMMENT ON COLUMN public.etiquetas_do_documento.empresa_id IS '[sistema] Empresa (a mesma do documento e da etiqueta).';
COMMENT ON COLUMN public.etiquetas_do_documento.documento_id IS '[sistema] Documento.';
COMMENT ON COLUMN public.etiquetas_do_documento.etiqueta_id IS '[sistema] Etiqueta.';

CREATE TABLE public.etiquetas_de_conhecimento_do_agente (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  agente_id uuid NOT NULL,
  etiqueta_id uuid NOT NULL,
  PRIMARY KEY (agente_id, etiqueta_id),
  CONSTRAINT etiquetas_de_conhecimento_do_agente_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT etiquetas_de_conhecimento_do_agente_etiqueta FOREIGN KEY (empresa_id, etiqueta_id)
    REFERENCES public.etiquetas (empresa_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE public.etiquetas_de_conhecimento_do_agente IS
  'As etiquetas da base de conhecimento que cada agente consulta (sem nenhuma, não consulta nada).';
COMMENT ON COLUMN public.etiquetas_de_conhecimento_do_agente.empresa_id IS '[sistema] Empresa (a mesma do agente e da etiqueta).';
COMMENT ON COLUMN public.etiquetas_de_conhecimento_do_agente.agente_id IS '[sistema] Agente.';
COMMENT ON COLUMN public.etiquetas_de_conhecimento_do_agente.etiqueta_id IS '[sistema] Etiqueta que ele consulta.';

CREATE TABLE public.trechos_de_conhecimento (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  documento_id uuid NOT NULL,
  ordem integer NOT NULL CHECK (ordem >= 1),
  pagina integer CHECK (pagina >= 1),
  secao text CHECK (length(secao) <= 200),
  texto text NOT NULL CHECK (length(trim(texto)) >= 1 AND length(texto) <= 4000),
  busca tsvector NOT NULL GENERATED ALWAYS AS (
    setweight(to_tsvector('public.portugues_sem_acento'::regconfig, coalesce(secao, '')), 'A')
    || setweight(to_tsvector('public.portugues_sem_acento'::regconfig, texto), 'B')
  ) STORED,
  CONSTRAINT trechos_de_conhecimento_documento FOREIGN KEY (empresa_id, documento_id)
    REFERENCES public.documentos_de_conhecimento (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT trechos_de_conhecimento_ordem UNIQUE (documento_id, ordem)
);
CREATE INDEX trechos_de_conhecimento_busca ON public.trechos_de_conhecimento USING gin (busca);
CREATE INDEX trechos_de_conhecimento_da_empresa ON public.trechos_de_conhecimento (empresa_id, documento_id);
COMMENT ON TABLE public.trechos_de_conhecimento IS
  'Os trechos de cada documento da base (cerca de 1.200 caracteres), que a consulta dos agentes procura.';
COMMENT ON COLUMN public.trechos_de_conhecimento.id IS '[sistema] Identificador do trecho.';
COMMENT ON COLUMN public.trechos_de_conhecimento.empresa_id IS '[sistema] Empresa (a mesma do documento).';
COMMENT ON COLUMN public.trechos_de_conhecimento.documento_id IS '[sistema] Documento de onde veio.';
COMMENT ON COLUMN public.trechos_de_conhecimento.ordem IS '[sistema] Posição do trecho no documento.';
COMMENT ON COLUMN public.trechos_de_conhecimento.pagina IS '[sistema] Página do PDF (nos outros, vazio).';
COMMENT ON COLUMN public.trechos_de_conhecimento.secao IS '[empresa] Título da seção em que o trecho está.';
COMMENT ON COLUMN public.trechos_de_conhecimento.texto IS '[empresa] O texto do trecho.';
COMMENT ON COLUMN public.trechos_de_conhecimento.busca IS '[sistema] As palavras do trecho para a busca (gerada pelo banco).';

ALTER TABLE public.documentos_de_conhecimento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documentos_de_conhecimento FORCE ROW LEVEL SECURITY;
ALTER TABLE public.etiquetas_do_documento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.etiquetas_do_documento FORCE ROW LEVEL SECURITY;
ALTER TABLE public.etiquetas_de_conhecimento_do_agente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.etiquetas_de_conhecimento_do_agente FORCE ROW LEVEL SECURITY;
ALTER TABLE public.trechos_de_conhecimento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trechos_de_conhecimento FORCE ROW LEVEL SECURITY;
-- Sem DELETE nos documentos (arquivar é UPDATE).
CREATE POLICY documentos_de_conhecimento_ler ON public.documentos_de_conhecimento
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY documentos_de_conhecimento_criar ON public.documentos_de_conhecimento
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY documentos_de_conhecimento_mudar ON public.documentos_de_conhecimento
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY etiquetas_do_documento_da_empresa_ativa ON public.etiquetas_do_documento
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY etiquetas_de_conhecimento_do_agente_da_empresa_ativa ON public.etiquetas_de_conhecimento_do_agente
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY trechos_de_conhecimento_da_empresa_ativa ON public.trechos_de_conhecimento
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- O agente alcança o documento: não arquivado e com pelo menos uma etiqueta que ele consulta. A regra fica num lugar só.
CREATE FUNCTION public.documento_ao_alcance_do_agente(p_agente uuid, p_documento uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp
  AS $$
    SELECT EXISTS (
      SELECT 1 FROM public.documentos_de_conhecimento d
        JOIN public.etiquetas_do_documento ed ON ed.documento_id = d.id AND ed.empresa_id = d.empresa_id
        JOIN public.etiquetas_de_conhecimento_do_agente ea
          ON ea.etiqueta_id = ed.etiqueta_id AND ea.empresa_id = ed.empresa_id AND ea.agente_id = p_agente
       WHERE d.id = p_documento AND d.empresa_id = public.empresa_ativa() AND NOT d.arquivado)
  $$;
COMMENT ON FUNCTION public.documento_ao_alcance_do_agente(uuid, uuid) IS
  'Se o agente lê o documento da base (M9-14): não arquivado e com uma etiqueta que ele consulta.';
REVOKE EXECUTE ON FUNCTION public.documento_ao_alcance_do_agente(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.documento_ao_alcance_do_agente(uuid, uuid) TO mago_app;

-- Down Migration

DROP FUNCTION public.documento_ao_alcance_do_agente(uuid, uuid);
DROP TABLE public.trechos_de_conhecimento;
DROP TABLE public.etiquetas_de_conhecimento_do_agente;
DROP TABLE public.etiquetas_do_documento;
DROP TABLE public.documentos_de_conhecimento;
DROP TEXT SEARCH CONFIGURATION public.portugues_sem_acento;
