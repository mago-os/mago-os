-- M10-06: a cobrança gerada pelo aceite da proposta (decisão 0089).
-- 1. propostas: as condições de pagamento (parcelas, forma e dias até o primeiro vencimento) e o lançamento a receber
--    que o aceite criou (a primeira parcela; o aceite repetido não cria outro).
-- 2. funis: "gerar cobrança ao aceitar" e a categoria de receita dos lançamentos que nascem do aceite.
-- 3. cobrancas: o envio feito pelo sistema (sem pessoa), como o da cobrança mandada sozinha depois do aceite.
-- Explicado em docs/banco/decisoes.md, seção 94.

-- Up Migration

ALTER TABLE public.propostas
  ADD COLUMN parcelas smallint NOT NULL DEFAULT 1 CHECK (parcelas BETWEEN 1 AND 12),
  ADD COLUMN forma_de_pagamento text NOT NULL DEFAULT 'o_cliente_escolhe'
    CHECK (forma_de_pagamento IN ('boleto', 'pix', 'cartao', 'o_cliente_escolhe')),
  ADD COLUMN dias_para_pagar smallint NOT NULL DEFAULT 3 CHECK (dias_para_pagar BETWEEN 0 AND 90),
  ADD COLUMN lancamento_id uuid,
  ADD CONSTRAINT propostas_lancamento FOREIGN KEY (empresa_id, lancamento_id)
    REFERENCES public.lancamentos_financeiros (empresa_id, id) ON DELETE SET NULL (lancamento_id);
COMMENT ON COLUMN public.propostas.parcelas IS '[empresa] Em quantas parcelas mensais (1: à vista).';
COMMENT ON COLUMN public.propostas.forma_de_pagamento IS '[empresa] boleto, pix, cartao ou o_cliente_escolhe.';
COMMENT ON COLUMN public.propostas.dias_para_pagar IS '[empresa] Dias entre o aceite e o primeiro vencimento.';
COMMENT ON COLUMN public.propostas.lancamento_id IS '[sistema] A conta a receber (primeira parcela) criada pelo aceite.';

ALTER TABLE public.funis
  ADD COLUMN gerar_cobranca_ao_aceitar boolean NOT NULL DEFAULT false,
  ADD COLUMN categoria_da_receita_id uuid,
  ADD CONSTRAINT funis_categoria_da_receita FOREIGN KEY (empresa_id, categoria_da_receita_id)
    REFERENCES public.categorias_financeiras (empresa_id, id);
COMMENT ON COLUMN public.funis.gerar_cobranca_ao_aceitar IS
  '[empresa] Com o Asaas ligado, o aceite gera as cobranças e manda a primeira pela conversa.';
COMMENT ON COLUMN public.funis.categoria_da_receita_id IS '[empresa] Categoria das contas a receber criadas pelo aceite.';

ALTER TABLE public.cobrancas DROP CONSTRAINT cobrancas_enviada_diz_quem;
ALTER TABLE public.cobrancas
  ADD CONSTRAINT cobrancas_enviada_diz_quando CHECK (enviada_por IS NULL OR enviada_em IS NOT NULL);
COMMENT ON COLUMN public.cobrancas.enviada_por IS
  '[sistema] Pessoa que mandou a cobrança ao contato (nula com enviada_em: mandada pelo sistema).';

-- Down Migration

UPDATE public.cobrancas SET enviada_em = NULL WHERE enviada_por IS NULL;
ALTER TABLE public.cobrancas DROP CONSTRAINT cobrancas_enviada_diz_quando;
ALTER TABLE public.cobrancas
  ADD CONSTRAINT cobrancas_enviada_diz_quem CHECK ((enviada_em IS NULL) = (enviada_por IS NULL));
COMMENT ON COLUMN public.cobrancas.enviada_por IS '[sistema] Pessoa que mandou a cobrança ao contato.';
ALTER TABLE public.funis
  DROP CONSTRAINT funis_categoria_da_receita,
  DROP COLUMN categoria_da_receita_id,
  DROP COLUMN gerar_cobranca_ao_aceitar;
ALTER TABLE public.propostas
  DROP CONSTRAINT propostas_lancamento,
  DROP COLUMN lancamento_id,
  DROP COLUMN dias_para_pagar,
  DROP COLUMN forma_de_pagamento,
  DROP COLUMN parcelas;
