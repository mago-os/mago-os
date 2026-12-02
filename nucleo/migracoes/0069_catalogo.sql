-- M9-03: catálogo de produtos e serviços (contrato em contratos/src/catalogo/catalogo.ts, decisão 0071).
-- 1. itens_do_catalogo: produtos e serviços, com preço em centavos, moeda, unidade, recorrência e situação.
-- 2. pacotes_do_catalogo e itens_do_pacote: itens vendidos juntos, com preço próprio.
-- 3. etiquetas_de_item_do_catalogo: as mesmas etiquetas da empresa que marcam as tarefas e os contatos.
-- 4. O código (SKU) é único na empresa entre itens e pacotes (índice sobre a função codigo_do_catalogo_livre).
-- Nada se apaga de vez: item e pacote são arquivados. Explicado em docs/banco/decisoes.md, seção 72.

-- Up Migration

CREATE TABLE public.itens_do_catalogo (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('produto', 'servico')),
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 200),
  descricao text CHECK (length(descricao) <= 5000),
  codigo text CHECK (codigo ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,59}$'),
  unidade text NOT NULL DEFAULT 'unidade' CHECK (unidade IN ('unidade', 'hora', 'dia', 'mes', 'ano', 'projeto')),
  preco_centavos bigint NOT NULL CHECK (preco_centavos BETWEEN 0 AND 100000000000),
  moeda text NOT NULL DEFAULT 'BRL' CHECK (moeda IN ('BRL', 'USD', 'EUR')),
  recorrencia text NOT NULL DEFAULT 'avulso' CHECK (recorrencia IN ('avulso', 'mensal', 'anual')),
  situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'arquivado')),
  criado_por uuid,
  criado_por_agente_id uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT itens_do_catalogo_id_da_empresa UNIQUE (empresa_id, id)
);
CREATE INDEX itens_do_catalogo_da_empresa ON public.itens_do_catalogo (empresa_id, situacao, lower(nome));
COMMENT ON TABLE public.itens_do_catalogo IS
  'Produtos e serviços do catálogo da empresa (M9-03). Nunca apagados: arquivados somem das escolhas.';
COMMENT ON COLUMN public.itens_do_catalogo.id IS '[sistema] Identificador do item.';
COMMENT ON COLUMN public.itens_do_catalogo.empresa_id IS '[sistema] Empresa dona do item.';
COMMENT ON COLUMN public.itens_do_catalogo.tipo IS '[empresa] produto ou servico.';
COMMENT ON COLUMN public.itens_do_catalogo.nome IS '[empresa] Nome do produto ou serviço.';
COMMENT ON COLUMN public.itens_do_catalogo.descricao IS '[empresa] Descrição, para a equipe e os agentes.';
COMMENT ON COLUMN public.itens_do_catalogo.codigo IS '[empresa] Código (SKU), opcional e único na empresa.';
COMMENT ON COLUMN public.itens_do_catalogo.unidade IS '[empresa] Como é contado: unidade, hora, dia, mês, ano ou projeto.';
COMMENT ON COLUMN public.itens_do_catalogo.preco_centavos IS '[empresa] Preço em centavos da moeda.';
COMMENT ON COLUMN public.itens_do_catalogo.moeda IS '[empresa] Moeda do preço: BRL, USD ou EUR.';
COMMENT ON COLUMN public.itens_do_catalogo.recorrencia IS '[empresa] avulso, mensal ou anual.';
COMMENT ON COLUMN public.itens_do_catalogo.situacao IS '[empresa] ativo ou arquivado.';
COMMENT ON COLUMN public.itens_do_catalogo.criado_por IS '[sistema] Pessoa que cadastrou (ou em nome de quem o agente agiu).';
COMMENT ON COLUMN public.itens_do_catalogo.criado_por_agente_id IS '[sistema] Agente que cadastrou, se foi um agente.';
COMMENT ON COLUMN public.itens_do_catalogo.criado_em IS '[sistema] Quando foi cadastrado.';
COMMENT ON COLUMN public.itens_do_catalogo.atualizado_em IS '[sistema] Última mudança.';

CREATE TABLE public.pacotes_do_catalogo (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 200),
  descricao text CHECK (length(descricao) <= 5000),
  codigo text CHECK (codigo ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,59}$'),
  preco_centavos bigint NOT NULL CHECK (preco_centavos BETWEEN 0 AND 100000000000),
  moeda text NOT NULL DEFAULT 'BRL' CHECK (moeda IN ('BRL', 'USD', 'EUR')),
  recorrencia text NOT NULL DEFAULT 'avulso' CHECK (recorrencia IN ('avulso', 'mensal', 'anual')),
  situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'arquivado')),
  criado_por uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pacotes_do_catalogo_id_da_empresa UNIQUE (empresa_id, id)
);
CREATE INDEX pacotes_do_catalogo_da_empresa ON public.pacotes_do_catalogo (empresa_id, situacao, lower(nome));
COMMENT ON TABLE public.pacotes_do_catalogo IS 'Itens do catálogo vendidos juntos, com preço próprio (M9-03).';
COMMENT ON COLUMN public.pacotes_do_catalogo.id IS '[sistema] Identificador do pacote.';
COMMENT ON COLUMN public.pacotes_do_catalogo.empresa_id IS '[sistema] Empresa dona do pacote.';
COMMENT ON COLUMN public.pacotes_do_catalogo.nome IS '[empresa] Nome do pacote.';
COMMENT ON COLUMN public.pacotes_do_catalogo.descricao IS '[empresa] Descrição do pacote.';
COMMENT ON COLUMN public.pacotes_do_catalogo.codigo IS '[empresa] Código (SKU), opcional e único na empresa.';
COMMENT ON COLUMN public.pacotes_do_catalogo.preco_centavos IS '[empresa] Preço do pacote em centavos.';
COMMENT ON COLUMN public.pacotes_do_catalogo.moeda IS '[empresa] Moeda do pacote (a mesma dos itens).';
COMMENT ON COLUMN public.pacotes_do_catalogo.recorrencia IS '[empresa] avulso, mensal ou anual.';
COMMENT ON COLUMN public.pacotes_do_catalogo.situacao IS '[empresa] ativo ou arquivado.';
COMMENT ON COLUMN public.pacotes_do_catalogo.criado_por IS '[sistema] Pessoa que cadastrou.';
COMMENT ON COLUMN public.pacotes_do_catalogo.criado_em IS '[sistema] Quando foi cadastrado.';
COMMENT ON COLUMN public.pacotes_do_catalogo.atualizado_em IS '[sistema] Última mudança.';

CREATE TABLE public.itens_do_pacote (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  pacote_id uuid NOT NULL,
  item_id uuid NOT NULL,
  quantidade numeric(10, 2) NOT NULL CHECK (quantidade > 0 AND quantidade <= 100000),
  ordem smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (pacote_id, item_id),
  CONSTRAINT itens_do_pacote_pacote FOREIGN KEY (empresa_id, pacote_id)
    REFERENCES public.pacotes_do_catalogo (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT itens_do_pacote_item FOREIGN KEY (empresa_id, item_id)
    REFERENCES public.itens_do_catalogo (empresa_id, id) ON DELETE RESTRICT
);
CREATE INDEX itens_do_pacote_por_item ON public.itens_do_pacote (empresa_id, item_id);
COMMENT ON TABLE public.itens_do_pacote IS 'Os itens de cada pacote, com a quantidade.';
COMMENT ON COLUMN public.itens_do_pacote.empresa_id IS '[sistema] Empresa (a mesma do pacote e do item).';
COMMENT ON COLUMN public.itens_do_pacote.pacote_id IS '[sistema] Pacote.';
COMMENT ON COLUMN public.itens_do_pacote.item_id IS '[sistema] Item.';
COMMENT ON COLUMN public.itens_do_pacote.quantidade IS '[empresa] Quantidade do item no pacote (até 2 casas).';
COMMENT ON COLUMN public.itens_do_pacote.ordem IS '[empresa] Ordem do item no pacote.';

CREATE TABLE public.etiquetas_de_item_do_catalogo (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  item_id uuid NOT NULL,
  etiqueta_id uuid NOT NULL,
  PRIMARY KEY (item_id, etiqueta_id),
  CONSTRAINT etiquetas_do_item FOREIGN KEY (empresa_id, item_id)
    REFERENCES public.itens_do_catalogo (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT etiquetas_de_item_da_empresa FOREIGN KEY (empresa_id, etiqueta_id)
    REFERENCES public.etiquetas (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX etiquetas_de_item_por_etiqueta ON public.etiquetas_de_item_do_catalogo (empresa_id, etiqueta_id);
COMMENT ON TABLE public.etiquetas_de_item_do_catalogo IS 'Quais etiquetas da empresa cada item do catálogo tem.';
COMMENT ON COLUMN public.etiquetas_de_item_do_catalogo.empresa_id IS '[sistema] Empresa (a mesma do item e da etiqueta).';
COMMENT ON COLUMN public.etiquetas_de_item_do_catalogo.item_id IS '[sistema] Item do catálogo.';
COMMENT ON COLUMN public.etiquetas_de_item_do_catalogo.etiqueta_id IS '[sistema] Etiqueta.';

-- Código único na empresa entre itens e pacotes: cada tabela tem o seu índice único, e um gatilho confere a outra.
CREATE UNIQUE INDEX itens_do_catalogo_codigo ON public.itens_do_catalogo (empresa_id, lower(codigo)) WHERE codigo IS NOT NULL;
CREATE UNIQUE INDEX pacotes_do_catalogo_codigo ON public.pacotes_do_catalogo (empresa_id, lower(codigo)) WHERE codigo IS NOT NULL;
CREATE FUNCTION public.codigo_do_catalogo_livre() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF NEW.codigo IS NULL THEN RETURN NEW; END IF;
    -- Dois cadastros ao mesmo tempo com o mesmo código (um item e um pacote) esperam um pelo outro.
    PERFORM pg_advisory_xact_lock(hashtext('catalogo:' || NEW.empresa_id::text || ':' || lower(NEW.codigo)));
    IF TG_TABLE_NAME = 'itens_do_catalogo' THEN
      IF EXISTS (SELECT 1 FROM public.pacotes_do_catalogo p WHERE p.empresa_id = NEW.empresa_id AND lower(p.codigo) = lower(NEW.codigo)) THEN
        RAISE EXCEPTION 'código já usado no catálogo' USING ERRCODE = '23505';
      END IF;
    ELSE
      IF EXISTS (SELECT 1 FROM public.itens_do_catalogo i WHERE i.empresa_id = NEW.empresa_id AND lower(i.codigo) = lower(NEW.codigo)) THEN
        RAISE EXCEPTION 'código já usado no catálogo' USING ERRCODE = '23505';
      END IF;
    END IF;
    RETURN NEW;
  END
  $$;
COMMENT ON FUNCTION public.codigo_do_catalogo_livre() IS 'O código (SKU) não se repete entre itens e pacotes da mesma empresa.';
CREATE TRIGGER codigo_do_item_livre BEFORE INSERT OR UPDATE OF codigo ON public.itens_do_catalogo
  FOR EACH ROW EXECUTE FUNCTION public.codigo_do_catalogo_livre();
CREATE TRIGGER codigo_do_pacote_livre BEFORE INSERT OR UPDATE OF codigo ON public.pacotes_do_catalogo
  FOR EACH ROW EXECUTE FUNCTION public.codigo_do_catalogo_livre();

ALTER TABLE public.itens_do_catalogo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.itens_do_catalogo FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pacotes_do_catalogo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pacotes_do_catalogo FORCE ROW LEVEL SECURITY;
ALTER TABLE public.itens_do_pacote ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.itens_do_pacote FORCE ROW LEVEL SECURITY;
ALTER TABLE public.etiquetas_de_item_do_catalogo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.etiquetas_de_item_do_catalogo FORCE ROW LEVEL SECURITY;
-- Sem DELETE nos itens e pacotes (nada se apaga de vez: arquivar é UPDATE da situação).
CREATE POLICY itens_do_catalogo_ler ON public.itens_do_catalogo
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY itens_do_catalogo_criar ON public.itens_do_catalogo
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY itens_do_catalogo_mudar ON public.itens_do_catalogo
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY pacotes_do_catalogo_ler ON public.pacotes_do_catalogo
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY pacotes_do_catalogo_criar ON public.pacotes_do_catalogo
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY pacotes_do_catalogo_mudar ON public.pacotes_do_catalogo
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY itens_do_pacote_da_empresa_ativa ON public.itens_do_pacote
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY etiquetas_de_item_da_empresa_ativa ON public.etiquetas_de_item_do_catalogo
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- Down Migration

DROP TABLE public.etiquetas_de_item_do_catalogo;
DROP TABLE public.itens_do_pacote;
DROP TABLE public.pacotes_do_catalogo;
DROP TABLE public.itens_do_catalogo;
DROP FUNCTION public.codigo_do_catalogo_livre();
