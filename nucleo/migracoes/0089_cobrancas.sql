-- M10-05: cobranças por boleto, Pix e cartão a partir de um lançamento a receber (contrato em
-- contratos/src/financeiro/cobrancas.ts, decisão 0088).
-- 1. cobrancas: a cobrança gerada no gateway para um lançamento, com a situação que os avisos do gateway atualizam.
--    Uma só em andamento por lançamento (a segunda via cancela a anterior e aponta para ela).
-- 2. clientes_no_gateway: o cliente criado no gateway para um contato (uma vez por conta de pagamentos).
-- 3. contas_de_pagamentos: juros, multa e desconto até o vencimento da empresa, que vão em cada cobrança.
-- Explicado em docs/banco/decisoes.md, seção 92.

-- Up Migration

ALTER TABLE public.contas_de_pagamentos
  ADD COLUMN juros_ao_mes numeric(4, 2) NOT NULL DEFAULT 0 CHECK (juros_ao_mes BETWEEN 0 AND 10),
  ADD COLUMN multa numeric(4, 2) NOT NULL DEFAULT 0 CHECK (multa BETWEEN 0 AND 10),
  ADD COLUMN desconto numeric(4, 2) NOT NULL DEFAULT 0 CHECK (desconto BETWEEN 0 AND 50);
COMMENT ON COLUMN public.contas_de_pagamentos.juros_ao_mes IS '[empresa] Juros ao mês depois do vencimento, em %, em cada cobrança.';
COMMENT ON COLUMN public.contas_de_pagamentos.multa IS '[empresa] Multa depois do vencimento, em %, em cada cobrança.';
COMMENT ON COLUMN public.contas_de_pagamentos.desconto IS '[empresa] Desconto para pagar até o vencimento, em %, em cada cobrança.';

CREATE TABLE public.clientes_no_gateway (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  conta_de_pagamentos_id uuid NOT NULL,
  contato_id uuid NOT NULL,
  cliente_no_gateway text NOT NULL CHECK (length(cliente_no_gateway) BETWEEN 1 AND 100),
  criado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conta_de_pagamentos_id, contato_id),
  CONSTRAINT clientes_no_gateway_conta FOREIGN KEY (empresa_id, conta_de_pagamentos_id)
    REFERENCES public.contas_de_pagamentos (empresa_id, id),
  CONSTRAINT clientes_no_gateway_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE public.clientes_no_gateway IS
  'O cliente criado no gateway para um contato (M10-05), para não criar de novo a cada cobrança.';
COMMENT ON COLUMN public.clientes_no_gateway.empresa_id IS '[sistema] Empresa do contato.';
COMMENT ON COLUMN public.clientes_no_gateway.conta_de_pagamentos_id IS '[sistema] A conta do gateway onde o cliente foi criado.';
COMMENT ON COLUMN public.clientes_no_gateway.contato_id IS '[sistema] O contato do Mago OS.';
COMMENT ON COLUMN public.clientes_no_gateway.cliente_no_gateway IS '[sistema] O id do cliente no gateway.';
COMMENT ON COLUMN public.clientes_no_gateway.criado_em IS '[sistema] Quando foi criado no gateway.';
ALTER TABLE public.clientes_no_gateway ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes_no_gateway FORCE ROW LEVEL SECURITY;
CREATE POLICY clientes_no_gateway_ler ON public.clientes_no_gateway
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY clientes_no_gateway_criar ON public.clientes_no_gateway
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.cobrancas (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  conta_de_pagamentos_id uuid NOT NULL,
  lancamento_id uuid NOT NULL,
  contato_id uuid,
  cobranca_no_gateway text NOT NULL CHECK (length(cobranca_no_gateway) BETWEEN 1 AND 100),
  forma text NOT NULL CHECK (forma IN ('boleto', 'pix', 'cartao', 'o_cliente_escolhe')),
  valor_centavos bigint NOT NULL CHECK (valor_centavos BETWEEN 1 AND 1000000000000),
  moeda text NOT NULL DEFAULT 'BRL' CHECK (moeda ~ '^[A-Z]{3}$'),
  vencimento date NOT NULL,
  situacao text NOT NULL DEFAULT 'gerada' CHECK (situacao IN
    ('gerada', 'vista', 'vencida', 'confirmada', 'paga', 'em_analise', 'estornada', 'cancelada')),
  link text CHECK (link ~ '^https://' AND length(link) <= 500),
  boleto text CHECK (boleto ~ '^https://' AND length(boleto) <= 500),
  substitui_id uuid,
  criada_por_pessoa_id uuid,
  criada_por_agente_id uuid,
  vista_em timestamptz,
  paga_em date,
  cancelada_em timestamptz,
  criada_em timestamptz NOT NULL DEFAULT now(),
  atualizada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cobrancas_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT cobrancas_uma_no_gateway UNIQUE (conta_de_pagamentos_id, cobranca_no_gateway),
  CONSTRAINT cobrancas_conta FOREIGN KEY (empresa_id, conta_de_pagamentos_id)
    REFERENCES public.contas_de_pagamentos (empresa_id, id),
  CONSTRAINT cobrancas_lancamento FOREIGN KEY (empresa_id, lancamento_id)
    REFERENCES public.lancamentos_financeiros (empresa_id, id),
  CONSTRAINT cobrancas_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE SET NULL (contato_id),
  CONSTRAINT cobrancas_substitui FOREIGN KEY (empresa_id, substitui_id)
    REFERENCES public.cobrancas (empresa_id, id),
  CONSTRAINT cobrancas_criada_por_pessoa FOREIGN KEY (empresa_id, criada_por_pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT cobrancas_criada_por_agente FOREIGN KEY (empresa_id, criada_por_agente_id)
    REFERENCES public.agentes (empresa_id, id),
  CONSTRAINT cobrancas_cancelada_diz_quando CHECK ((situacao = 'cancelada') = (cancelada_em IS NOT NULL))
);
-- Uma cobrança em andamento por lançamento (as canceladas e estornadas ficam no histórico).
CREATE UNIQUE INDEX cobrancas_uma_em_andamento ON public.cobrancas (empresa_id, lancamento_id)
  WHERE situacao NOT IN ('cancelada', 'estornada');
CREATE INDEX cobrancas_do_lancamento ON public.cobrancas (empresa_id, lancamento_id, criada_em DESC);
COMMENT ON TABLE public.cobrancas IS
  'As cobranças geradas no gateway para os lançamentos a receber (M10-05); os avisos do gateway mudam a situação.';
COMMENT ON COLUMN public.cobrancas.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.cobrancas.empresa_id IS '[sistema] Empresa da cobrança.';
COMMENT ON COLUMN public.cobrancas.conta_de_pagamentos_id IS '[sistema] A conta do gateway que gerou.';
COMMENT ON COLUMN public.cobrancas.lancamento_id IS '[empresa] O lançamento a receber cobrado (vai como referência ao gateway).';
COMMENT ON COLUMN public.cobrancas.contato_id IS '[empresa] O contato cobrado.';
COMMENT ON COLUMN public.cobrancas.cobranca_no_gateway IS '[sistema] O id da cobrança no gateway.';
COMMENT ON COLUMN public.cobrancas.forma IS '[empresa] boleto, pix, cartao ou o_cliente_escolhe.';
COMMENT ON COLUMN public.cobrancas.valor_centavos IS '[sensivel] O valor cobrado, em centavos (o que faltava pagar).';
COMMENT ON COLUMN public.cobrancas.moeda IS '[empresa] A moeda (BRL no Asaas).';
COMMENT ON COLUMN public.cobrancas.vencimento IS '[empresa] O vencimento da cobrança.';
COMMENT ON COLUMN public.cobrancas.situacao IS '[sistema] gerada, vista, vencida, confirmada, paga, em_analise, estornada ou cancelada.';
COMMENT ON COLUMN public.cobrancas.link IS '[sistema] A página de pagamento no gateway.';
COMMENT ON COLUMN public.cobrancas.boleto IS '[sistema] O PDF do boleto no gateway, quando houver.';
COMMENT ON COLUMN public.cobrancas.substitui_id IS '[sistema] A cobrança que esta segunda via substituiu.';
COMMENT ON COLUMN public.cobrancas.criada_por_pessoa_id IS '[sistema] Pessoa que gerou (ou que pediu ao agente).';
COMMENT ON COLUMN public.cobrancas.criada_por_agente_id IS '[sistema] Agente que gerou, depois da aprovação.';
COMMENT ON COLUMN public.cobrancas.vista_em IS '[sistema] A primeira vez que o cliente abriu a cobrança.';
COMMENT ON COLUMN public.cobrancas.paga_em IS '[sistema] O dia em que o cliente pagou.';
COMMENT ON COLUMN public.cobrancas.cancelada_em IS '[sistema] Quando foi cancelada.';
COMMENT ON COLUMN public.cobrancas.criada_em IS '[sistema] Quando foi gerada.';
COMMENT ON COLUMN public.cobrancas.atualizada_em IS '[sistema] A última mudança.';
ALTER TABLE public.cobrancas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cobrancas FORCE ROW LEVEL SECURITY;
-- Sem DELETE: cancelar é UPDATE (a cobrança fica no histórico do lançamento).
CREATE POLICY cobrancas_ler ON public.cobrancas
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY cobrancas_criar ON public.cobrancas
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY cobrancas_mudar ON public.cobrancas
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- Down Migration

DROP TABLE public.cobrancas;
DROP TABLE public.clientes_no_gateway;
ALTER TABLE public.contas_de_pagamentos DROP COLUMN desconto, DROP COLUMN multa, DROP COLUMN juros_ao_mes;
