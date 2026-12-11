-- M10-07, primeira parte: contratos recorrentes com os clientes (decisão 0090).
-- 1. contratos_financeiros: o contato, o valor de cada período (a soma dos itens), a periodicidade (mensal,
--    trimestral ou anual), o dia do vencimento, o início, a vigência (com renovação automática ou não), o reajuste
--    anual (percentual fixo ou índice informado à mão), a antecedência com que cada período é lançado e a situação
--    (ativo, pausado, encerrado). proximo_vencimento é o próximo período a lançar.
-- 2. itens_dos_contratos_financeiros: os itens do contrato, com o preço do momento (o do catálogo pode mudar).
-- 3. lancamentos_financeiros.contrato_id: o período que o contrato lançou; um por competência (nunca em dobro).
-- 4. contratos_para_gerar(agora): os contratos ativos com período a lançar, em todas as empresas (só ids).
-- Nada se apaga de vez: o contrato é encerrado com o motivo. Explicado em docs/banco/decisoes.md, seção 95.

-- Up Migration

CREATE TABLE public.contratos_financeiros (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  titulo text NOT NULL CHECK (length(trim(titulo)) BETWEEN 1 AND 200),
  contato_id uuid NOT NULL,
  negocio_id uuid,
  proposta_id uuid,
  valor_centavos bigint NOT NULL CHECK (valor_centavos BETWEEN 1 AND 1000000000000),
  moeda text NOT NULL DEFAULT 'BRL' CHECK (moeda ~ '^[A-Z]{3}$'),
  periodicidade text NOT NULL CHECK (periodicidade IN ('mensal', 'trimestral', 'anual')),
  dia_do_vencimento smallint NOT NULL CHECK (dia_do_vencimento BETWEEN 1 AND 31),
  inicio date NOT NULL,
  fim_da_vigencia date,
  meses_de_vigencia smallint CHECK (meses_de_vigencia BETWEEN 1 AND 120),
  renovacao_automatica boolean NOT NULL DEFAULT true,
  reajuste text NOT NULL DEFAULT 'nenhum' CHECK (reajuste IN ('nenhum', 'percentual', 'indice')),
  reajuste_percentual numeric(5, 2) CHECK (reajuste_percentual BETWEEN 0.01 AND 100),
  indice_do_reajuste text CHECK (length(trim(indice_do_reajuste)) BETWEEN 1 AND 40),
  mes_do_reajuste smallint CHECK (mes_do_reajuste BETWEEN 1 AND 12),
  dias_de_antecedencia smallint NOT NULL DEFAULT 10 CHECK (dias_de_antecedencia BETWEEN 0 AND 60),
  mandar_cobranca boolean NOT NULL DEFAULT true,
  categoria_id uuid,
  centro_de_custo_id uuid,
  conta_id uuid,
  responsavel_id uuid NOT NULL,
  proximo_vencimento date NOT NULL,
  situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'pausado', 'encerrado')),
  encerrado_em timestamptz,
  motivo_do_encerramento text CHECK (length(trim(motivo_do_encerramento)) BETWEEN 1 AND 500),
  criado_por_pessoa_id uuid,
  criado_por_agente_id uuid,
  observacoes text CHECK (length(observacoes) <= 2000),
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contratos_financeiros_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT contratos_financeiros_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id),
  CONSTRAINT contratos_financeiros_negocio FOREIGN KEY (empresa_id, negocio_id)
    REFERENCES public.negocios (empresa_id, id),
  CONSTRAINT contratos_financeiros_proposta FOREIGN KEY (empresa_id, proposta_id)
    REFERENCES public.propostas (empresa_id, id),
  CONSTRAINT contratos_financeiros_categoria FOREIGN KEY (empresa_id, categoria_id)
    REFERENCES public.categorias_financeiras (empresa_id, id),
  CONSTRAINT contratos_financeiros_centro FOREIGN KEY (empresa_id, centro_de_custo_id)
    REFERENCES public.centros_de_custo (empresa_id, id),
  CONSTRAINT contratos_financeiros_conta FOREIGN KEY (empresa_id, conta_id)
    REFERENCES public.contas_financeiras (empresa_id, id),
  CONSTRAINT contratos_financeiros_responsavel FOREIGN KEY (empresa_id, responsavel_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT contratos_financeiros_pessoa FOREIGN KEY (empresa_id, criado_por_pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT contratos_financeiros_agente FOREIGN KEY (empresa_id, criado_por_agente_id)
    REFERENCES public.agentes (empresa_id, id),
  CONSTRAINT contratos_financeiros_um_autor CHECK (num_nonnulls(criado_por_pessoa_id, criado_por_agente_id) <= 1),
  CONSTRAINT contratos_financeiros_vigencia CHECK (fim_da_vigencia IS NULL OR fim_da_vigencia >= inicio),
  CONSTRAINT contratos_financeiros_renova_com_meses CHECK (NOT renovacao_automatica OR fim_da_vigencia IS NULL
    OR meses_de_vigencia IS NOT NULL),
  CONSTRAINT contratos_financeiros_reajuste_completo CHECK (
    (reajuste = 'nenhum' AND reajuste_percentual IS NULL AND indice_do_reajuste IS NULL AND mes_do_reajuste IS NULL)
    OR (reajuste = 'percentual' AND reajuste_percentual IS NOT NULL AND indice_do_reajuste IS NULL
        AND mes_do_reajuste IS NOT NULL)
    OR (reajuste = 'indice' AND reajuste_percentual IS NULL AND indice_do_reajuste IS NOT NULL
        AND mes_do_reajuste IS NOT NULL)),
  CONSTRAINT contratos_financeiros_encerrado CHECK (
    (situacao = 'encerrado') = (encerrado_em IS NOT NULL) AND (encerrado_em IS NULL) = (motivo_do_encerramento IS NULL))
);
CREATE INDEX contratos_financeiros_da_empresa ON public.contratos_financeiros (empresa_id, situacao, criado_em DESC);
CREATE INDEX contratos_financeiros_do_contato ON public.contratos_financeiros (empresa_id, contato_id);
CREATE INDEX contratos_financeiros_a_gerar ON public.contratos_financeiros (proximo_vencimento) WHERE situacao = 'ativo';
COMMENT ON TABLE public.contratos_financeiros IS
  'Contratos recorrentes com os clientes (M10-07): cada período vira uma conta a receber, lançada com antecedência. Nunca apagados: encerrados com o motivo.';
COMMENT ON COLUMN public.contratos_financeiros.id IS '[sistema] Identificador do contrato.';
COMMENT ON COLUMN public.contratos_financeiros.empresa_id IS '[sistema] Empresa dona do contrato.';
COMMENT ON COLUMN public.contratos_financeiros.titulo IS '[empresa] O que é (ex.: Manutenção do site).';
COMMENT ON COLUMN public.contratos_financeiros.contato_id IS '[empresa] O cliente.';
COMMENT ON COLUMN public.contratos_financeiros.negocio_id IS '[empresa] O negócio de onde veio, se houver.';
COMMENT ON COLUMN public.contratos_financeiros.proposta_id IS '[empresa] A proposta aceita de onde veio, se houver.';
COMMENT ON COLUMN public.contratos_financeiros.valor_centavos IS '[sensivel] Valor de cada período em centavos (a soma dos itens).';
COMMENT ON COLUMN public.contratos_financeiros.moeda IS '[empresa] Moeda do valor (ISO 4217).';
COMMENT ON COLUMN public.contratos_financeiros.periodicidade IS '[empresa] mensal, trimestral ou anual.';
COMMENT ON COLUMN public.contratos_financeiros.dia_do_vencimento IS '[empresa] Dia do vencimento (no mês menor, o último dia).';
COMMENT ON COLUMN public.contratos_financeiros.inicio IS '[empresa] Quando o contrato começa.';
COMMENT ON COLUMN public.contratos_financeiros.fim_da_vigencia IS '[empresa] Até quando vale. Vazio: sem prazo.';
COMMENT ON COLUMN public.contratos_financeiros.meses_de_vigencia IS '[empresa] Quantos meses cada renovação acrescenta.';
COMMENT ON COLUMN public.contratos_financeiros.renovacao_automatica IS '[empresa] No fim da vigência, renova sozinho por mais meses_de_vigencia.';
COMMENT ON COLUMN public.contratos_financeiros.reajuste IS '[empresa] nenhum, percentual (fixo) ou indice (informado à mão no mês do reajuste).';
COMMENT ON COLUMN public.contratos_financeiros.reajuste_percentual IS '[empresa] O percentual fixo do reajuste anual.';
COMMENT ON COLUMN public.contratos_financeiros.indice_do_reajuste IS '[empresa] O nome do índice (ex.: IPCA, IGP-M).';
COMMENT ON COLUMN public.contratos_financeiros.mes_do_reajuste IS '[empresa] Mês do ano em que o reajuste é proposto (1 a 12).';
COMMENT ON COLUMN public.contratos_financeiros.dias_de_antecedencia IS '[empresa] Quantos dias antes do vencimento cada período é lançado.';
COMMENT ON COLUMN public.contratos_financeiros.mandar_cobranca IS '[empresa] Com o Asaas ligado, gera a cobrança de cada período e manda pela conversa.';
COMMENT ON COLUMN public.contratos_financeiros.categoria_id IS '[empresa] Categoria de receita dos períodos.';
COMMENT ON COLUMN public.contratos_financeiros.centro_de_custo_id IS '[empresa] Centro de custo dos períodos, se houver.';
COMMENT ON COLUMN public.contratos_financeiros.conta_id IS '[empresa] Conta prevista dos períodos.';
COMMENT ON COLUMN public.contratos_financeiros.responsavel_id IS '[empresa] Pessoa que cuida do contrato e dos períodos.';
COMMENT ON COLUMN public.contratos_financeiros.proximo_vencimento IS '[sistema] Vencimento do próximo período a lançar.';
COMMENT ON COLUMN public.contratos_financeiros.situacao IS '[empresa] ativo, pausado (não lança) ou encerrado.';
COMMENT ON COLUMN public.contratos_financeiros.encerrado_em IS '[sistema] Quando foi encerrado.';
COMMENT ON COLUMN public.contratos_financeiros.motivo_do_encerramento IS '[empresa] Por que foi encerrado.';
COMMENT ON COLUMN public.contratos_financeiros.criado_por_pessoa_id IS '[sistema] Pessoa que criou.';
COMMENT ON COLUMN public.contratos_financeiros.criado_por_agente_id IS '[sistema] Agente que criou (a pedido de uma pessoa).';
COMMENT ON COLUMN public.contratos_financeiros.observacoes IS '[empresa] Observações livres.';
COMMENT ON COLUMN public.contratos_financeiros.criado_em IS '[sistema] Quando foi criado.';
COMMENT ON COLUMN public.contratos_financeiros.atualizado_em IS '[sistema] Última mudança.';

CREATE TABLE public.itens_dos_contratos_financeiros (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  contrato_id uuid NOT NULL,
  posicao smallint NOT NULL CHECK (posicao BETWEEN 1 AND 50),
  item_do_catalogo_id uuid,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 200),
  quantidade numeric(12, 3) NOT NULL CHECK (quantidade > 0 AND quantidade <= 1000000),
  preco_centavos bigint NOT NULL CHECK (preco_centavos BETWEEN 0 AND 100000000000),
  CONSTRAINT itens_dos_contratos_financeiros_posicao UNIQUE (empresa_id, contrato_id, posicao) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT itens_dos_contratos_financeiros_contrato FOREIGN KEY (empresa_id, contrato_id)
    REFERENCES public.contratos_financeiros (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT itens_dos_contratos_financeiros_item FOREIGN KEY (empresa_id, item_do_catalogo_id)
    REFERENCES public.itens_do_catalogo (empresa_id, id) ON DELETE SET NULL (item_do_catalogo_id)
);
COMMENT ON TABLE public.itens_dos_contratos_financeiros IS
  'Os itens de cada contrato (M10-07), com o preço do momento. Mudar os itens muda o valor dos próximos períodos.';
COMMENT ON COLUMN public.itens_dos_contratos_financeiros.id IS '[sistema] Identificador do item.';
COMMENT ON COLUMN public.itens_dos_contratos_financeiros.empresa_id IS '[sistema] Empresa dona do contrato.';
COMMENT ON COLUMN public.itens_dos_contratos_financeiros.contrato_id IS '[sistema] O contrato.';
COMMENT ON COLUMN public.itens_dos_contratos_financeiros.posicao IS '[empresa] Ordem do item no contrato.';
COMMENT ON COLUMN public.itens_dos_contratos_financeiros.item_do_catalogo_id IS '[empresa] O item do catálogo, se veio de lá.';
COMMENT ON COLUMN public.itens_dos_contratos_financeiros.nome IS '[empresa] Nome do item.';
COMMENT ON COLUMN public.itens_dos_contratos_financeiros.quantidade IS '[empresa] Quantidade em cada período.';
COMMENT ON COLUMN public.itens_dos_contratos_financeiros.preco_centavos IS '[sensivel] Preço unitário em centavos, no contrato.';

ALTER TABLE public.lancamentos_financeiros
  ADD COLUMN contrato_id uuid,
  ADD CONSTRAINT lancamentos_financeiros_contrato FOREIGN KEY (empresa_id, contrato_id)
    REFERENCES public.contratos_financeiros (empresa_id, id);
CREATE UNIQUE INDEX lancamentos_financeiros_um_por_periodo
  ON public.lancamentos_financeiros (empresa_id, contrato_id, competencia) WHERE contrato_id IS NOT NULL;
COMMENT ON COLUMN public.lancamentos_financeiros.contrato_id IS '[empresa] O contrato que lançou este período (M10-07).';

ALTER TABLE public.contratos_financeiros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contratos_financeiros FORCE ROW LEVEL SECURITY;
ALTER TABLE public.itens_dos_contratos_financeiros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.itens_dos_contratos_financeiros FORCE ROW LEVEL SECURITY;
-- Sem DELETE nos contratos (encerra); os itens são trocados ao mudar o contrato.
CREATE POLICY contratos_financeiros_ler ON public.contratos_financeiros
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY contratos_financeiros_criar ON public.contratos_financeiros
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY contratos_financeiros_mudar ON public.contratos_financeiros
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY itens_dos_contratos_financeiros_ler ON public.itens_dos_contratos_financeiros
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY itens_dos_contratos_financeiros_criar ON public.itens_dos_contratos_financeiros
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY itens_dos_contratos_financeiros_apagar ON public.itens_dos_contratos_financeiros
  FOR DELETE TO mago_app USING (empresa_id = public.empresa_ativa());

-- Os contratos ativos com um período a lançar hoje (o vencimento menos a antecedência), no fuso de cada empresa.
CREATE FUNCTION public.contratos_para_gerar(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, contrato_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT k.empresa_id, k.id
      FROM public.contratos_financeiros k
      JOIN public.empresas e ON e.id = k.empresa_id
     WHERE k.situacao = 'ativo'
       AND k.proximo_vencimento - k.dias_de_antecedencia <= (agora AT TIME ZONE coalesce(e.fuso_horario, 'UTC'))::date
     LIMIT 500
  $$;
REVOKE EXECUTE ON FUNCTION public.contratos_para_gerar(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.contratos_para_gerar(timestamptz) TO mago_app;

-- Down Migration

DROP FUNCTION public.contratos_para_gerar(timestamptz);
DROP INDEX public.lancamentos_financeiros_um_por_periodo;
ALTER TABLE public.lancamentos_financeiros
  DROP CONSTRAINT lancamentos_financeiros_contrato,
  DROP COLUMN contrato_id;
DROP TABLE public.itens_dos_contratos_financeiros;
DROP TABLE public.contratos_financeiros;
