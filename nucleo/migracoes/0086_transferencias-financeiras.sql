-- M10-03: transferências entre contas (contrato em contratos/src/financeiro/fluxo.ts, decisão 0086).
-- transferencias_financeiras: o dinheiro que sai de uma conta e entra em outra da mesma moeda (pagar a fatura do
-- cartão, levar o caixa ao banco). Não é receita nem despesa: muda o saldo das duas contas e some no saldo
-- consolidado. O saldo e o fluxo de caixa não são gravados: são calculados das contas, das baixas, das transferências
-- e dos lançamentos em aberto. Nada se apaga de vez: a transferência errada é estornada com motivo.
-- Explicado em docs/banco/decisoes.md, seção 89.

-- Up Migration

CREATE TABLE public.transferencias_financeiras (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  conta_de_saida_id uuid NOT NULL,
  conta_de_entrada_id uuid NOT NULL,
  valor_centavos bigint NOT NULL CHECK (valor_centavos BETWEEN 1 AND 1000000000000),
  moeda text NOT NULL CHECK (moeda ~ '^[A-Z]{3}$'),
  feita_em date NOT NULL,
  descricao text CHECK (length(trim(descricao)) BETWEEN 1 AND 300),
  feita_por uuid NOT NULL,
  registrada_em timestamptz NOT NULL DEFAULT now(),
  estornada_em timestamptz,
  estornada_por uuid,
  motivo_do_estorno text CHECK (length(trim(motivo_do_estorno)) BETWEEN 1 AND 500),
  CONSTRAINT transferencias_financeiras_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT transferencias_financeiras_contas_diferentes CHECK (conta_de_saida_id <> conta_de_entrada_id),
  CONSTRAINT transferencias_financeiras_saida FOREIGN KEY (empresa_id, conta_de_saida_id)
    REFERENCES public.contas_financeiras (empresa_id, id),
  CONSTRAINT transferencias_financeiras_entrada FOREIGN KEY (empresa_id, conta_de_entrada_id)
    REFERENCES public.contas_financeiras (empresa_id, id),
  CONSTRAINT transferencias_financeiras_feita_por FOREIGN KEY (empresa_id, feita_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT transferencias_financeiras_estornada_por FOREIGN KEY (empresa_id, estornada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT transferencias_financeiras_estorno CHECK (
    (estornada_em IS NULL AND estornada_por IS NULL AND motivo_do_estorno IS NULL)
    OR (estornada_em IS NOT NULL AND estornada_por IS NOT NULL AND motivo_do_estorno IS NOT NULL)
  )
);
CREATE INDEX transferencias_financeiras_por_dia ON public.transferencias_financeiras (empresa_id, feita_em);

COMMENT ON TABLE public.transferencias_financeiras IS
  'Transferências entre duas contas da mesma moeda (M10-03). Não são receita nem despesa; a estornada fica, marcada.';
COMMENT ON COLUMN public.transferencias_financeiras.id IS '[sistema] Identificador da transferência.';
COMMENT ON COLUMN public.transferencias_financeiras.empresa_id IS '[sistema] Empresa dona da transferência.';
COMMENT ON COLUMN public.transferencias_financeiras.conta_de_saida_id IS '[empresa] Conta de onde o dinheiro saiu.';
COMMENT ON COLUMN public.transferencias_financeiras.conta_de_entrada_id IS '[empresa] Conta onde o dinheiro entrou.';
COMMENT ON COLUMN public.transferencias_financeiras.valor_centavos IS '[sensivel] Valor transferido, em centavos.';
COMMENT ON COLUMN public.transferencias_financeiras.moeda IS '[empresa] Moeda das duas contas.';
COMMENT ON COLUMN public.transferencias_financeiras.feita_em IS '[empresa] Dia da transferência.';
COMMENT ON COLUMN public.transferencias_financeiras.descricao IS '[empresa] Para que foi (opcional).';
COMMENT ON COLUMN public.transferencias_financeiras.feita_por IS '[sistema] Pessoa que registrou.';
COMMENT ON COLUMN public.transferencias_financeiras.registrada_em IS '[sistema] Quando foi registrada.';
COMMENT ON COLUMN public.transferencias_financeiras.estornada_em IS '[sistema] Quando foi estornada.';
COMMENT ON COLUMN public.transferencias_financeiras.estornada_por IS '[sistema] Pessoa que estornou.';
COMMENT ON COLUMN public.transferencias_financeiras.motivo_do_estorno IS '[empresa] Por que foi estornada.';

-- As duas contas têm a moeda da transferência (uma conta tem uma moeda só, e o saldo soma por moeda, sem converter).
CREATE FUNCTION public.conferir_moeda_da_transferencia() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.contas_financeiras
     WHERE empresa_id = NEW.empresa_id AND id IN (NEW.conta_de_saida_id, NEW.conta_de_entrada_id)
       AND moeda <> NEW.moeda
  ) THEN
    RAISE EXCEPTION 'as duas contas da transferência precisam ser da moeda %', NEW.moeda USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
COMMENT ON FUNCTION public.conferir_moeda_da_transferencia() IS
  'Recusa a transferência entre contas de moedas diferentes (M10-03).';
CREATE TRIGGER transferencias_financeiras_moeda
  BEFORE INSERT OR UPDATE OF conta_de_saida_id, conta_de_entrada_id, moeda ON public.transferencias_financeiras
  FOR EACH ROW EXECUTE FUNCTION public.conferir_moeda_da_transferencia();

ALTER TABLE public.transferencias_financeiras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transferencias_financeiras FORCE ROW LEVEL SECURITY;
-- Sem DELETE: estornar é UPDATE.
CREATE POLICY transferencias_financeiras_ler ON public.transferencias_financeiras
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY transferencias_financeiras_criar ON public.transferencias_financeiras
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY transferencias_financeiras_mudar ON public.transferencias_financeiras
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- Down Migration

DROP TABLE public.transferencias_financeiras;
DROP FUNCTION public.conferir_moeda_da_transferencia();
