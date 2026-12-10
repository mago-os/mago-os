-- M10-01: base do financeiro (contrato em contratos/src/financeiro/financeiro.ts, decisão 0084).
-- 1. categorias_financeiras: o plano de contas da empresa, em árvore de até 3 níveis (receita ou despesa).
-- 2. centros_de_custo: opcionais em cada lançamento, ligados a um projeto ou a um contato.
-- 3. contas_financeiras: contas bancárias, caixas, cartões e carteiras de pagamento, com uma moeda cada.
-- Nada se apaga de vez: tudo é arquivado. Valores e dados bancários são [sensivel]. Explicado em
-- docs/banco/decisoes.md, seção 86.

-- Up Migration

CREATE TABLE public.categorias_financeiras (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('receita', 'despesa')),
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 120),
  codigo text CHECK (codigo ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$'),
  categoria_pai_id uuid,
  nivel smallint NOT NULL DEFAULT 1 CHECK (nivel BETWEEN 1 AND 3),
  ordem integer NOT NULL DEFAULT 0,
  situacao text NOT NULL DEFAULT 'ativa' CHECK (situacao IN ('ativa', 'arquivada')),
  criado_por uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT categorias_financeiras_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT categorias_financeiras_pai FOREIGN KEY (empresa_id, categoria_pai_id)
    REFERENCES public.categorias_financeiras (empresa_id, id),
  CONSTRAINT categorias_financeiras_nao_e_pai_dela CHECK (categoria_pai_id IS NULL OR categoria_pai_id <> id),
  CONSTRAINT categorias_financeiras_nivel_e_pai CHECK ((nivel = 1) = (categoria_pai_id IS NULL))
);
CREATE INDEX categorias_financeiras_da_empresa ON public.categorias_financeiras (empresa_id, tipo, situacao, ordem);
CREATE INDEX categorias_financeiras_filhas ON public.categorias_financeiras (empresa_id, categoria_pai_id);
CREATE UNIQUE INDEX categorias_financeiras_codigo
  ON public.categorias_financeiras (empresa_id, lower(codigo)) WHERE codigo IS NOT NULL;
COMMENT ON TABLE public.categorias_financeiras IS
  'Plano de contas da empresa (M10-01): categorias de receita e despesa em até 3 níveis. Nunca apagadas: arquivadas.';
COMMENT ON COLUMN public.categorias_financeiras.id IS '[sistema] Identificador da categoria.';
COMMENT ON COLUMN public.categorias_financeiras.empresa_id IS '[sistema] Empresa dona da categoria.';
COMMENT ON COLUMN public.categorias_financeiras.tipo IS '[empresa] receita ou despesa (a mesma da categoria de cima).';
COMMENT ON COLUMN public.categorias_financeiras.nome IS '[empresa] Nome da categoria.';
COMMENT ON COLUMN public.categorias_financeiras.codigo IS '[empresa] Código opcional (do contador), único na empresa.';
COMMENT ON COLUMN public.categorias_financeiras.categoria_pai_id IS '[empresa] Categoria de cima; vazia no primeiro nível.';
COMMENT ON COLUMN public.categorias_financeiras.nivel IS '[sistema] Nível na árvore (1 a 3), mantido pelo gatilho.';
COMMENT ON COLUMN public.categorias_financeiras.ordem IS '[empresa] Ordem entre as irmãs.';
COMMENT ON COLUMN public.categorias_financeiras.situacao IS '[empresa] ativa ou arquivada.';
COMMENT ON COLUMN public.categorias_financeiras.criado_por IS '[sistema] Pessoa que criou (vazio quando veio de um modelo pelo sistema).';
COMMENT ON COLUMN public.categorias_financeiras.criado_em IS '[sistema] Quando foi criada.';
COMMENT ON COLUMN public.categorias_financeiras.atualizado_em IS '[sistema] Última mudança.';

-- O nível e o tipo vêm da categoria de cima: até 3 níveis, sem ciclo, e a filha tem o tipo da mãe.
CREATE FUNCTION public.categoria_financeira_na_arvore() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  DECLARE
    pai record;
    passo uuid;
    voltas integer := 0;
  BEGIN
    IF NEW.categoria_pai_id IS NULL THEN
      NEW.nivel := 1;
      RETURN NEW;
    END IF;
    SELECT tipo, nivel INTO pai FROM public.categorias_financeiras
      WHERE empresa_id = NEW.empresa_id AND id = NEW.categoria_pai_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'categoria de cima não existe' USING ERRCODE = '23503';
    END IF;
    IF pai.tipo <> NEW.tipo THEN
      RAISE EXCEPTION 'a categoria de cima é de outro tipo' USING ERRCODE = '23514';
    END IF;
    IF pai.nivel >= 3 THEN
      RAISE EXCEPTION 'o plano de contas tem no máximo 3 níveis' USING ERRCODE = '23514';
    END IF;
    -- Sem ciclo: subindo a partir da mãe, nunca se chega à própria categoria.
    passo := NEW.categoria_pai_id;
    WHILE passo IS NOT NULL AND voltas < 5 LOOP
      IF passo = NEW.id THEN
        RAISE EXCEPTION 'a categoria não pode ficar abaixo dela mesma' USING ERRCODE = '23514';
      END IF;
      SELECT categoria_pai_id INTO passo FROM public.categorias_financeiras
        WHERE empresa_id = NEW.empresa_id AND id = passo;
      voltas := voltas + 1;
    END LOOP;
    NEW.nivel := pai.nivel + 1;
    RETURN NEW;
  END
  $$;
COMMENT ON FUNCTION public.categoria_financeira_na_arvore() IS
  'Mantém o nível da categoria (até 3), o tipo igual ao da categoria de cima e a árvore sem ciclo.';
CREATE TRIGGER categoria_financeira_na_arvore BEFORE INSERT OR UPDATE OF categoria_pai_id, tipo
  ON public.categorias_financeiras FOR EACH ROW EXECUTE FUNCTION public.categoria_financeira_na_arvore();

-- Mudar o nível ou o tipo de uma categoria leva as filhas junto (o gatilho de cima confere cada uma de novo, e
-- recusa a mudança inteira se alguma passar de 3 níveis).
CREATE FUNCTION public.categoria_financeira_leva_as_filhas() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF NEW.nivel IS DISTINCT FROM OLD.nivel OR NEW.tipo IS DISTINCT FROM OLD.tipo THEN
      UPDATE public.categorias_financeiras
        SET tipo = NEW.tipo, categoria_pai_id = categoria_pai_id, atualizado_em = now()
        WHERE empresa_id = NEW.empresa_id AND categoria_pai_id = NEW.id;
    END IF;
    RETURN NULL;
  END
  $$;
COMMENT ON FUNCTION public.categoria_financeira_leva_as_filhas() IS
  'Ao mudar o nível ou o tipo de uma categoria, refaz o nível e o tipo das filhas.';
CREATE TRIGGER categoria_financeira_leva_as_filhas AFTER UPDATE OF categoria_pai_id, tipo
  ON public.categorias_financeiras FOR EACH ROW EXECUTE FUNCTION public.categoria_financeira_leva_as_filhas();

CREATE TABLE public.centros_de_custo (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 120),
  codigo text CHECK (codigo ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$'),
  projeto_id uuid,
  contato_id uuid,
  situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'arquivado')),
  criado_por uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT centros_de_custo_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT centros_de_custo_projeto FOREIGN KEY (empresa_id, projeto_id)
    REFERENCES public.projetos (empresa_id, id) ON DELETE SET NULL (projeto_id),
  CONSTRAINT centros_de_custo_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE SET NULL (contato_id),
  CONSTRAINT centros_de_custo_um_so_vinculo CHECK (projeto_id IS NULL OR contato_id IS NULL)
);
CREATE INDEX centros_de_custo_da_empresa ON public.centros_de_custo (empresa_id, situacao, lower(nome));
CREATE UNIQUE INDEX centros_de_custo_codigo
  ON public.centros_de_custo (empresa_id, lower(codigo)) WHERE codigo IS NOT NULL;
COMMENT ON TABLE public.centros_de_custo IS
  'Centros de custo da empresa (M10-01), opcionais nos lançamentos. Nunca apagados: arquivados.';
COMMENT ON COLUMN public.centros_de_custo.id IS '[sistema] Identificador do centro de custo.';
COMMENT ON COLUMN public.centros_de_custo.empresa_id IS '[sistema] Empresa dona do centro de custo.';
COMMENT ON COLUMN public.centros_de_custo.nome IS '[empresa] Nome (por exemplo, uma área, um cliente ou um projeto).';
COMMENT ON COLUMN public.centros_de_custo.codigo IS '[empresa] Código opcional, único na empresa.';
COMMENT ON COLUMN public.centros_de_custo.projeto_id IS '[empresa] Projeto ligado, se houver (ou o projeto, ou o contato).';
COMMENT ON COLUMN public.centros_de_custo.contato_id IS '[empresa] Contato (cliente) ligado, se houver.';
COMMENT ON COLUMN public.centros_de_custo.situacao IS '[empresa] ativo ou arquivado.';
COMMENT ON COLUMN public.centros_de_custo.criado_por IS '[sistema] Pessoa que criou.';
COMMENT ON COLUMN public.centros_de_custo.criado_em IS '[sistema] Quando foi criado.';
COMMENT ON COLUMN public.centros_de_custo.atualizado_em IS '[sistema] Última mudança.';

CREATE TABLE public.contas_financeiras (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 120),
  tipo text NOT NULL CHECK (tipo IN ('conta_corrente', 'poupanca', 'caixa', 'cartao_de_credito', 'carteira_de_pagamento')),
  banco text CHECK (length(banco) <= 120),
  codigo_do_banco text CHECK (codigo_do_banco ~ '^[0-9]{3}$'),
  agencia text CHECK (agencia ~ '^[0-9A-Za-z-]{1,10}$'),
  numero text CHECK (numero ~ '^[0-9A-Za-z-]{1,20}$'),
  moeda text NOT NULL DEFAULT 'BRL' CHECK (moeda IN ('BRL', 'USD', 'EUR')),
  saldo_inicial_centavos bigint NOT NULL DEFAULT 0
    CHECK (saldo_inicial_centavos BETWEEN -1000000000000 AND 1000000000000),
  saldo_inicial_em date NOT NULL DEFAULT current_date,
  padrao_para_receber boolean NOT NULL DEFAULT false,
  situacao text NOT NULL DEFAULT 'ativa' CHECK (situacao IN ('ativa', 'arquivada')),
  criado_por uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contas_financeiras_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT contas_financeiras_padrao_ativa CHECK (NOT padrao_para_receber OR situacao = 'ativa')
);
CREATE INDEX contas_financeiras_da_empresa ON public.contas_financeiras (empresa_id, situacao, lower(nome));
-- Uma conta padrão para receber por moeda.
CREATE UNIQUE INDEX contas_financeiras_padrao_por_moeda
  ON public.contas_financeiras (empresa_id, moeda) WHERE padrao_para_receber;
COMMENT ON TABLE public.contas_financeiras IS
  'Contas bancárias, caixas, cartões e carteiras de pagamento da empresa (M10-01), uma moeda cada. Nunca apagadas.';
COMMENT ON COLUMN public.contas_financeiras.id IS '[sistema] Identificador da conta.';
COMMENT ON COLUMN public.contas_financeiras.empresa_id IS '[sistema] Empresa dona da conta.';
COMMENT ON COLUMN public.contas_financeiras.nome IS '[empresa] Nome da conta (por exemplo, "Itaú PJ" ou "Caixa da loja").';
COMMENT ON COLUMN public.contas_financeiras.tipo IS '[empresa] conta_corrente, poupanca, caixa, cartao_de_credito ou carteira_de_pagamento.';
COMMENT ON COLUMN public.contas_financeiras.banco IS '[empresa] Nome do banco ou da instituição.';
COMMENT ON COLUMN public.contas_financeiras.codigo_do_banco IS '[empresa] Código do banco (3 dígitos), opcional.';
COMMENT ON COLUMN public.contas_financeiras.agencia IS '[sensivel] Agência.';
COMMENT ON COLUMN public.contas_financeiras.numero IS '[sensivel] Número da conta.';
COMMENT ON COLUMN public.contas_financeiras.moeda IS '[empresa] Moeda da conta: BRL, USD ou EUR.';
COMMENT ON COLUMN public.contas_financeiras.saldo_inicial_centavos IS '[sensivel] Saldo no dia do saldo inicial, em centavos.';
COMMENT ON COLUMN public.contas_financeiras.saldo_inicial_em IS '[sensivel] Dia do saldo inicial.';
COMMENT ON COLUMN public.contas_financeiras.padrao_para_receber IS '[empresa] Conta padrão para receber nesta moeda (uma por moeda).';
COMMENT ON COLUMN public.contas_financeiras.situacao IS '[empresa] ativa ou arquivada.';
COMMENT ON COLUMN public.contas_financeiras.criado_por IS '[sistema] Pessoa que criou.';
COMMENT ON COLUMN public.contas_financeiras.criado_em IS '[sistema] Quando foi criada.';
COMMENT ON COLUMN public.contas_financeiras.atualizado_em IS '[sistema] Última mudança.';

ALTER TABLE public.categorias_financeiras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categorias_financeiras FORCE ROW LEVEL SECURITY;
ALTER TABLE public.centros_de_custo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.centros_de_custo FORCE ROW LEVEL SECURITY;
ALTER TABLE public.contas_financeiras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contas_financeiras FORCE ROW LEVEL SECURITY;
-- Sem DELETE: arquivar é UPDATE da situação.
CREATE POLICY categorias_financeiras_ler ON public.categorias_financeiras
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY categorias_financeiras_criar ON public.categorias_financeiras
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY categorias_financeiras_mudar ON public.categorias_financeiras
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY centros_de_custo_ler ON public.centros_de_custo
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY centros_de_custo_criar ON public.centros_de_custo
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY centros_de_custo_mudar ON public.centros_de_custo
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY contas_financeiras_ler ON public.contas_financeiras
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY contas_financeiras_criar ON public.contas_financeiras
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY contas_financeiras_mudar ON public.contas_financeiras
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- Down Migration

DROP TABLE public.contas_financeiras;
DROP TABLE public.centros_de_custo;
DROP TABLE public.categorias_financeiras;
DROP FUNCTION public.categoria_financeira_leva_as_filhas();
DROP FUNCTION public.categoria_financeira_na_arvore();
