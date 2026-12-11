-- M10-05, segunda parte: o link de pagamento avulso e o envio da cobrança ao contato (decisão 0088).
-- 1. links_de_pagamento: o link avulso criado no gateway (valor fixo ou do item do catálogo). Cada pagamento por ele
--    vira um lançamento a receber, já com a baixa automática.
-- 2. cobrancas: o link que gerou a cobrança, e quando e por quem ela foi enviada ao contato pela conversa.
-- Explicado em docs/banco/decisoes.md, seção 93.

-- Up Migration

CREATE TABLE public.links_de_pagamento (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  conta_de_pagamentos_id uuid NOT NULL,
  link_no_gateway text NOT NULL CHECK (length(link_no_gateway) BETWEEN 1 AND 100),
  url text NOT NULL CHECK (url ~ '^https://' AND length(url) <= 500),
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 200),
  descricao text CHECK (length(descricao) <= 500),
  valor_centavos bigint NOT NULL CHECK (valor_centavos BETWEEN 1 AND 1000000000000),
  forma text NOT NULL CHECK (forma IN ('boleto', 'pix', 'cartao', 'o_cliente_escolhe')),
  item_do_catalogo_id uuid,
  categoria_id uuid,
  responsavel_id uuid NOT NULL,
  situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'desativado')),
  criado_por uuid NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  desativado_em timestamptz,
  CONSTRAINT links_de_pagamento_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT links_de_pagamento_um_no_gateway UNIQUE (conta_de_pagamentos_id, link_no_gateway),
  CONSTRAINT links_de_pagamento_conta FOREIGN KEY (empresa_id, conta_de_pagamentos_id)
    REFERENCES public.contas_de_pagamentos (empresa_id, id),
  CONSTRAINT links_de_pagamento_item FOREIGN KEY (empresa_id, item_do_catalogo_id)
    REFERENCES public.itens_do_catalogo (empresa_id, id) ON DELETE SET NULL (item_do_catalogo_id),
  CONSTRAINT links_de_pagamento_categoria FOREIGN KEY (empresa_id, categoria_id)
    REFERENCES public.categorias_financeiras (empresa_id, id),
  CONSTRAINT links_de_pagamento_responsavel FOREIGN KEY (empresa_id, responsavel_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT links_de_pagamento_criado_por FOREIGN KEY (empresa_id, criado_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT links_de_pagamento_desativado_diz_quando CHECK ((situacao = 'desativado') = (desativado_em IS NOT NULL))
);
CREATE INDEX links_de_pagamento_da_empresa ON public.links_de_pagamento (empresa_id, criado_em DESC);
COMMENT ON TABLE public.links_de_pagamento IS
  'Os links de pagamento avulsos criados no gateway (M10-05): cada pagamento vira um lançamento a receber pago.';
COMMENT ON COLUMN public.links_de_pagamento.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.links_de_pagamento.empresa_id IS '[sistema] Empresa do link.';
COMMENT ON COLUMN public.links_de_pagamento.conta_de_pagamentos_id IS '[sistema] A conta do gateway onde o link foi criado.';
COMMENT ON COLUMN public.links_de_pagamento.link_no_gateway IS '[sistema] O id do link no gateway.';
COMMENT ON COLUMN public.links_de_pagamento.url IS '[sistema] O endereço do link, para mandar ao cliente.';
COMMENT ON COLUMN public.links_de_pagamento.nome IS '[empresa] O nome do link (vira a descrição do lançamento).';
COMMENT ON COLUMN public.links_de_pagamento.descricao IS '[empresa] O texto que o cliente vê no link.';
COMMENT ON COLUMN public.links_de_pagamento.valor_centavos IS '[sensivel] O valor de cada pagamento, em centavos de real.';
COMMENT ON COLUMN public.links_de_pagamento.forma IS '[empresa] boleto, pix, cartao ou o_cliente_escolhe.';
COMMENT ON COLUMN public.links_de_pagamento.item_do_catalogo_id IS '[empresa] O item do catálogo de onde veio o valor, se veio.';
COMMENT ON COLUMN public.links_de_pagamento.categoria_id IS '[empresa] A categoria de receita dos lançamentos que nascem do link.';
COMMENT ON COLUMN public.links_de_pagamento.responsavel_id IS '[empresa] Quem cuida dos lançamentos que nascem do link (recebe o aviso do pagamento).';
COMMENT ON COLUMN public.links_de_pagamento.situacao IS '[sistema] ativo ou desativado (desativado não recebe mais pagamentos).';
COMMENT ON COLUMN public.links_de_pagamento.criado_por IS '[sistema] Pessoa que criou o link.';
COMMENT ON COLUMN public.links_de_pagamento.criado_em IS '[sistema] Quando foi criado.';
COMMENT ON COLUMN public.links_de_pagamento.desativado_em IS '[sistema] Quando foi desativado.';
ALTER TABLE public.links_de_pagamento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.links_de_pagamento FORCE ROW LEVEL SECURITY;
-- Sem DELETE: desativar é UPDATE (os lançamentos que nasceram dele apontam para ele).
CREATE POLICY links_de_pagamento_ler ON public.links_de_pagamento
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY links_de_pagamento_criar ON public.links_de_pagamento
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY links_de_pagamento_mudar ON public.links_de_pagamento
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

ALTER TABLE public.cobrancas
  ADD COLUMN link_de_pagamento_id uuid,
  ADD COLUMN enviada_em timestamptz,
  ADD COLUMN enviada_por uuid,
  ADD CONSTRAINT cobrancas_link_de_pagamento FOREIGN KEY (empresa_id, link_de_pagamento_id)
    REFERENCES public.links_de_pagamento (empresa_id, id),
  ADD CONSTRAINT cobrancas_enviada_por FOREIGN KEY (empresa_id, enviada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  ADD CONSTRAINT cobrancas_enviada_diz_quem CHECK ((enviada_em IS NULL) = (enviada_por IS NULL));
COMMENT ON COLUMN public.cobrancas.link_de_pagamento_id IS '[sistema] O link avulso que gerou a cobrança (o cliente pagou por ele).';
COMMENT ON COLUMN public.cobrancas.enviada_em IS '[sistema] A última vez que a cobrança foi mandada ao contato pela conversa.';
COMMENT ON COLUMN public.cobrancas.enviada_por IS '[sistema] Pessoa que mandou a cobrança ao contato.';

-- Down Migration

ALTER TABLE public.cobrancas
  DROP CONSTRAINT cobrancas_enviada_diz_quem,
  DROP CONSTRAINT cobrancas_enviada_por,
  DROP CONSTRAINT cobrancas_link_de_pagamento,
  DROP COLUMN enviada_por,
  DROP COLUMN enviada_em,
  DROP COLUMN link_de_pagamento_id;
DROP TABLE public.links_de_pagamento;
