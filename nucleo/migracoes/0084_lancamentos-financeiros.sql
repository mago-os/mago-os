-- M10-02: contas a pagar e a receber (contrato em contratos/src/financeiro/lancamentos.ts, decisão 0085).
-- 1. lancamentos_financeiros: receitas e despesas, com vencimento, competência, categoria, centro de custo, conta
--    prevista, contato, negócio e projeto ligados e o responsável. Parcelas ligadas por grupo_de_parcelas_id.
--    "Atrasado" não é gravado: é em_aberto com o vencimento antes de hoje no fuso da empresa.
-- 2. baixas_financeiras: os pagamentos de cada lançamento (vários: baixa parcial), com juros, multa e desconto, e o
--    estorno com motivo (a baixa estornada fica, marcada).
-- 3. comprovantes_financeiros: os arquivos do lançamento (boleto, nota, recibo), no depósito dos anexos, já
--    conferidos pelo antivírus.
-- Nada se apaga de vez: o lançamento é cancelado com motivo. Explicado em docs/banco/decisoes.md, seção 87.

-- Up Migration

CREATE TABLE public.lancamentos_financeiros (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('receita', 'despesa')),
  descricao text NOT NULL CHECK (length(trim(descricao)) BETWEEN 1 AND 300),
  valor_centavos bigint NOT NULL CHECK (valor_centavos BETWEEN 1 AND 1000000000000),
  moeda text NOT NULL DEFAULT 'BRL' CHECK (moeda ~ '^[A-Z]{3}$'),
  vencimento date NOT NULL,
  competencia date NOT NULL CHECK (extract(day FROM competencia) = 1),
  categoria_id uuid,
  centro_de_custo_id uuid,
  conta_id uuid,
  contato_id uuid,
  negocio_id uuid,
  projeto_id uuid,
  responsavel_id uuid,
  lancado_por_pessoa_id uuid,
  lancado_por_agente_id uuid,
  grupo_de_parcelas_id uuid,
  parcela smallint,
  de_parcelas smallint,
  observacoes text CHECK (length(observacoes) <= 2000),
  situacao text NOT NULL DEFAULT 'em_aberto' CHECK (situacao IN ('em_aberto', 'pago', 'cancelado')),
  motivo_do_cancelamento text CHECK (length(trim(motivo_do_cancelamento)) BETWEEN 1 AND 500),
  pago_em date,
  cancelado_em timestamptz,
  avisou_vencendo_em timestamptz,
  avisou_vencido_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lancamentos_financeiros_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT lancamentos_financeiros_categoria FOREIGN KEY (empresa_id, categoria_id)
    REFERENCES public.categorias_financeiras (empresa_id, id),
  CONSTRAINT lancamentos_financeiros_centro FOREIGN KEY (empresa_id, centro_de_custo_id)
    REFERENCES public.centros_de_custo (empresa_id, id),
  CONSTRAINT lancamentos_financeiros_conta FOREIGN KEY (empresa_id, conta_id)
    REFERENCES public.contas_financeiras (empresa_id, id),
  CONSTRAINT lancamentos_financeiros_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE SET NULL (contato_id),
  CONSTRAINT lancamentos_financeiros_negocio FOREIGN KEY (empresa_id, negocio_id)
    REFERENCES public.negocios (empresa_id, id) ON DELETE SET NULL (negocio_id),
  CONSTRAINT lancamentos_financeiros_projeto FOREIGN KEY (empresa_id, projeto_id)
    REFERENCES public.projetos (empresa_id, id) ON DELETE SET NULL (projeto_id),
  CONSTRAINT lancamentos_financeiros_responsavel FOREIGN KEY (empresa_id, responsavel_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT lancamentos_financeiros_pessoa FOREIGN KEY (empresa_id, lancado_por_pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT lancamentos_financeiros_agente FOREIGN KEY (empresa_id, lancado_por_agente_id)
    REFERENCES public.agentes (empresa_id, id),
  CONSTRAINT lancamentos_financeiros_um_autor
    CHECK (num_nonnulls(lancado_por_pessoa_id, lancado_por_agente_id) <= 1),
  CONSTRAINT lancamentos_financeiros_parcela CHECK (
    (grupo_de_parcelas_id IS NULL AND parcela IS NULL AND de_parcelas IS NULL)
    OR (grupo_de_parcelas_id IS NOT NULL AND de_parcelas BETWEEN 2 AND 360 AND parcela BETWEEN 1 AND de_parcelas)
  ),
  CONSTRAINT lancamentos_financeiros_cancelado CHECK (
    (situacao = 'cancelado') = (cancelado_em IS NOT NULL AND motivo_do_cancelamento IS NOT NULL)
  ),
  CONSTRAINT lancamentos_financeiros_pago CHECK ((situacao = 'pago') = (pago_em IS NOT NULL))
);
CREATE INDEX lancamentos_financeiros_da_empresa
  ON public.lancamentos_financeiros (empresa_id, tipo, situacao, vencimento);
CREATE INDEX lancamentos_financeiros_em_aberto
  ON public.lancamentos_financeiros (empresa_id, vencimento) WHERE situacao = 'em_aberto';
CREATE INDEX lancamentos_financeiros_do_grupo
  ON public.lancamentos_financeiros (empresa_id, grupo_de_parcelas_id, parcela) WHERE grupo_de_parcelas_id IS NOT NULL;
CREATE INDEX lancamentos_financeiros_do_contato
  ON public.lancamentos_financeiros (empresa_id, contato_id) WHERE contato_id IS NOT NULL;
CREATE INDEX lancamentos_financeiros_do_negocio
  ON public.lancamentos_financeiros (empresa_id, negocio_id) WHERE negocio_id IS NOT NULL;
CREATE INDEX lancamentos_financeiros_do_responsavel
  ON public.lancamentos_financeiros (empresa_id, responsavel_id);
CREATE UNIQUE INDEX lancamentos_financeiros_parcela_unica
  ON public.lancamentos_financeiros (empresa_id, grupo_de_parcelas_id, parcela) WHERE grupo_de_parcelas_id IS NOT NULL;
COMMENT ON TABLE public.lancamentos_financeiros IS
  'Contas a pagar e a receber (M10-02). Atrasado é em_aberto com o vencimento antes de hoje no fuso da empresa. Nunca apagados: cancelados com motivo.';
COMMENT ON COLUMN public.lancamentos_financeiros.id IS '[sistema] Identificador do lançamento.';
COMMENT ON COLUMN public.lancamentos_financeiros.empresa_id IS '[sistema] Empresa dona do lançamento.';
COMMENT ON COLUMN public.lancamentos_financeiros.tipo IS '[empresa] receita (a receber) ou despesa (a pagar).';
COMMENT ON COLUMN public.lancamentos_financeiros.descricao IS '[empresa] O que é (ex.: Hospedagem de dezembro).';
COMMENT ON COLUMN public.lancamentos_financeiros.valor_centavos IS '[sensivel] Valor em centavos (nunca vai à auditoria).';
COMMENT ON COLUMN public.lancamentos_financeiros.moeda IS '[empresa] Moeda do valor (ISO 4217).';
COMMENT ON COLUMN public.lancamentos_financeiros.vencimento IS '[empresa] Dia do vencimento.';
COMMENT ON COLUMN public.lancamentos_financeiros.competencia IS '[empresa] Mês de competência (o dia 1 do mês).';
COMMENT ON COLUMN public.lancamentos_financeiros.categoria_id IS '[empresa] Categoria do plano de contas (do mesmo tipo).';
COMMENT ON COLUMN public.lancamentos_financeiros.centro_de_custo_id IS '[empresa] Centro de custo, se houver.';
COMMENT ON COLUMN public.lancamentos_financeiros.conta_id IS '[empresa] Conta prevista para pagar ou receber (da mesma moeda).';
COMMENT ON COLUMN public.lancamentos_financeiros.contato_id IS '[empresa] Cliente ou fornecedor.';
COMMENT ON COLUMN public.lancamentos_financeiros.negocio_id IS '[empresa] Negócio ligado.';
COMMENT ON COLUMN public.lancamentos_financeiros.projeto_id IS '[empresa] Projeto ligado.';
COMMENT ON COLUMN public.lancamentos_financeiros.responsavel_id IS '[empresa] Pessoa que cuida (recebe os avisos de vencimento).';
COMMENT ON COLUMN public.lancamentos_financeiros.lancado_por_pessoa_id IS '[sistema] Pessoa que lançou.';
COMMENT ON COLUMN public.lancamentos_financeiros.lancado_por_agente_id IS '[sistema] Agente que lançou (a pedido de uma pessoa).';
COMMENT ON COLUMN public.lancamentos_financeiros.grupo_de_parcelas_id IS '[sistema] O mesmo em todas as parcelas de um parcelamento.';
COMMENT ON COLUMN public.lancamentos_financeiros.parcela IS '[empresa] Número da parcela.';
COMMENT ON COLUMN public.lancamentos_financeiros.de_parcelas IS '[empresa] Total de parcelas.';
COMMENT ON COLUMN public.lancamentos_financeiros.observacoes IS '[empresa] Observações livres.';
COMMENT ON COLUMN public.lancamentos_financeiros.situacao IS '[empresa] em_aberto, pago ou cancelado.';
COMMENT ON COLUMN public.lancamentos_financeiros.motivo_do_cancelamento IS '[empresa] Por que foi cancelado.';
COMMENT ON COLUMN public.lancamentos_financeiros.pago_em IS '[empresa] Dia da baixa que completou o valor.';
COMMENT ON COLUMN public.lancamentos_financeiros.cancelado_em IS '[sistema] Quando foi cancelado.';
COMMENT ON COLUMN public.lancamentos_financeiros.avisou_vencendo_em IS '[sistema] Quando o aviso de véspera saiu.';
COMMENT ON COLUMN public.lancamentos_financeiros.avisou_vencido_em IS '[sistema] Quando o aviso de vencido saiu.';
COMMENT ON COLUMN public.lancamentos_financeiros.criado_em IS '[sistema] Quando foi lançado.';
COMMENT ON COLUMN public.lancamentos_financeiros.atualizado_em IS '[sistema] Última mudança.';

CREATE TABLE public.baixas_financeiras (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  lancamento_id uuid NOT NULL,
  pago_em date NOT NULL,
  conta_id uuid NOT NULL,
  valor_pago_centavos bigint NOT NULL CHECK (valor_pago_centavos BETWEEN 1 AND 1000000000000),
  juros_centavos bigint NOT NULL DEFAULT 0 CHECK (juros_centavos >= 0),
  multa_centavos bigint NOT NULL DEFAULT 0 CHECK (multa_centavos >= 0),
  desconto_centavos bigint NOT NULL DEFAULT 0 CHECK (desconto_centavos >= 0),
  feita_por uuid NOT NULL,
  feita_em timestamptz NOT NULL DEFAULT now(),
  estornada_em timestamptz,
  estornada_por uuid,
  motivo_do_estorno text CHECK (length(trim(motivo_do_estorno)) BETWEEN 1 AND 500),
  CONSTRAINT baixas_financeiras_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT baixas_financeiras_lancamento FOREIGN KEY (empresa_id, lancamento_id)
    REFERENCES public.lancamentos_financeiros (empresa_id, id),
  CONSTRAINT baixas_financeiras_conta FOREIGN KEY (empresa_id, conta_id)
    REFERENCES public.contas_financeiras (empresa_id, id),
  CONSTRAINT baixas_financeiras_feita_por FOREIGN KEY (empresa_id, feita_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT baixas_financeiras_estornada_por FOREIGN KEY (empresa_id, estornada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT baixas_financeiras_estorno CHECK (
    (estornada_em IS NULL AND estornada_por IS NULL AND motivo_do_estorno IS NULL)
    OR (estornada_em IS NOT NULL AND estornada_por IS NOT NULL AND motivo_do_estorno IS NOT NULL)
  )
);
CREATE INDEX baixas_financeiras_do_lancamento ON public.baixas_financeiras (empresa_id, lancamento_id, pago_em);
CREATE INDEX baixas_financeiras_da_conta ON public.baixas_financeiras (empresa_id, conta_id, pago_em)
  WHERE estornada_em IS NULL;
COMMENT ON TABLE public.baixas_financeiras IS
  'Pagamentos de cada lançamento (M10-02): vários por lançamento (baixa parcial). O estorno marca a baixa, não apaga.';
COMMENT ON COLUMN public.baixas_financeiras.id IS '[sistema] Identificador da baixa.';
COMMENT ON COLUMN public.baixas_financeiras.empresa_id IS '[sistema] Empresa dona da baixa.';
COMMENT ON COLUMN public.baixas_financeiras.lancamento_id IS '[sistema] Lançamento pago.';
COMMENT ON COLUMN public.baixas_financeiras.pago_em IS '[empresa] Dia do pagamento.';
COMMENT ON COLUMN public.baixas_financeiras.conta_id IS '[empresa] Conta onde o dinheiro entrou ou saiu (da mesma moeda).';
COMMENT ON COLUMN public.baixas_financeiras.valor_pago_centavos IS '[sensivel] Valor pago, com juros e multa, menos o desconto.';
COMMENT ON COLUMN public.baixas_financeiras.juros_centavos IS '[sensivel] Juros pagos.';
COMMENT ON COLUMN public.baixas_financeiras.multa_centavos IS '[sensivel] Multa paga.';
COMMENT ON COLUMN public.baixas_financeiras.desconto_centavos IS '[sensivel] Desconto obtido.';
COMMENT ON COLUMN public.baixas_financeiras.feita_por IS '[sistema] Pessoa que deu a baixa.';
COMMENT ON COLUMN public.baixas_financeiras.feita_em IS '[sistema] Quando a baixa foi registrada.';
COMMENT ON COLUMN public.baixas_financeiras.estornada_em IS '[sistema] Quando foi estornada.';
COMMENT ON COLUMN public.baixas_financeiras.estornada_por IS '[sistema] Pessoa que estornou.';
COMMENT ON COLUMN public.baixas_financeiras.motivo_do_estorno IS '[empresa] Por que foi estornada.';

CREATE TABLE public.comprovantes_financeiros (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  lancamento_id uuid NOT NULL,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 200),
  tipo text NOT NULL CHECK (tipo IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  tamanho bigint NOT NULL CHECK (tamanho BETWEEN 1 AND 26214400),
  caminho text NOT NULL CHECK (length(caminho) BETWEEN 1 AND 300),
  enviado_por_pessoa_id uuid,
  enviado_por_agente_id uuid,
  enviado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT comprovantes_financeiros_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT comprovantes_financeiros_lancamento FOREIGN KEY (empresa_id, lancamento_id)
    REFERENCES public.lancamentos_financeiros (empresa_id, id),
  CONSTRAINT comprovantes_financeiros_pessoa FOREIGN KEY (empresa_id, enviado_por_pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT comprovantes_financeiros_agente FOREIGN KEY (empresa_id, enviado_por_agente_id)
    REFERENCES public.agentes (empresa_id, id),
  CONSTRAINT comprovantes_financeiros_um_autor
    CHECK (num_nonnulls(enviado_por_pessoa_id, enviado_por_agente_id) <= 1)
);
CREATE INDEX comprovantes_financeiros_do_lancamento
  ON public.comprovantes_financeiros (empresa_id, lancamento_id, enviado_em);
COMMENT ON TABLE public.comprovantes_financeiros IS
  'Comprovantes de cada lançamento (M10-02): boleto, nota, recibo. O arquivo fica no depósito, já conferido pelo antivírus.';
COMMENT ON COLUMN public.comprovantes_financeiros.id IS '[sistema] Identificador do comprovante.';
COMMENT ON COLUMN public.comprovantes_financeiros.empresa_id IS '[sistema] Empresa dona do comprovante.';
COMMENT ON COLUMN public.comprovantes_financeiros.lancamento_id IS '[sistema] Lançamento do comprovante.';
COMMENT ON COLUMN public.comprovantes_financeiros.nome IS '[empresa] Nome do arquivo.';
COMMENT ON COLUMN public.comprovantes_financeiros.tipo IS '[empresa] Formato (imagem ou PDF).';
COMMENT ON COLUMN public.comprovantes_financeiros.tamanho IS '[sistema] Tamanho em bytes.';
COMMENT ON COLUMN public.comprovantes_financeiros.caminho IS '[sistema] Onde o arquivo está no depósito (separado por empresa).';
COMMENT ON COLUMN public.comprovantes_financeiros.enviado_por_pessoa_id IS '[sistema] Pessoa que enviou.';
COMMENT ON COLUMN public.comprovantes_financeiros.enviado_por_agente_id IS '[sistema] Agente que enviou.';
COMMENT ON COLUMN public.comprovantes_financeiros.enviado_em IS '[sistema] Quando foi enviado.';

ALTER TABLE public.lancamentos_financeiros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lancamentos_financeiros FORCE ROW LEVEL SECURITY;
ALTER TABLE public.baixas_financeiras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.baixas_financeiras FORCE ROW LEVEL SECURITY;
ALTER TABLE public.comprovantes_financeiros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comprovantes_financeiros FORCE ROW LEVEL SECURITY;
-- Sem DELETE: cancelar e estornar são UPDATE; o comprovante fica com o lançamento.
CREATE POLICY lancamentos_financeiros_ler ON public.lancamentos_financeiros
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY lancamentos_financeiros_criar ON public.lancamentos_financeiros
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY lancamentos_financeiros_mudar ON public.lancamentos_financeiros
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY baixas_financeiras_ler ON public.baixas_financeiras
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY baixas_financeiras_criar ON public.baixas_financeiras
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY baixas_financeiras_mudar ON public.baixas_financeiras
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY comprovantes_financeiros_ler ON public.comprovantes_financeiros
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY comprovantes_financeiros_criar ON public.comprovantes_financeiros
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());

-- Down Migration

DROP TABLE public.comprovantes_financeiros;
DROP TABLE public.baixas_financeiras;
DROP TABLE public.lancamentos_financeiros;
