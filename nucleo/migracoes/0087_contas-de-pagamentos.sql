-- M10-04: camada de pagamentos e conector Asaas (contrato em contratos/src/financeiro/pagamentos.ts, decisão 0087).
-- 1. contas_de_pagamentos: a conta da empresa num gateway (uma por gateway), com a chave de API cifrada pelo cofre
--    (decisão 0021), o resumo do token dos avisos (nunca o token) e a conta do financeiro onde caem os pagamentos.
-- 2. avisos_de_pagamento: cada aviso recebido do gateway, único pelo id do evento (o gateway entrega "pelo menos uma
--    vez": o repetido só soma em "vezes" e não é processado de novo).
-- 3. conta_de_pagamentos_do_aviso(): para a rota pública dos avisos, a empresa e o resumo do token da conta (só ids).
-- Explicado em docs/banco/decisoes.md, seção 90.

-- Up Migration

CREATE TABLE public.contas_de_pagamentos (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  gateway text NOT NULL CHECK (gateway IN ('asaas')),
  ambiente text NOT NULL CHECK (ambiente IN ('testes', 'producao')),
  situacao text NOT NULL DEFAULT 'ligada' CHECK (situacao IN ('ligada', 'com_falha', 'desligada')),
  chave_cifrada bytea NOT NULL,
  final_da_chave text NOT NULL CHECK (length(final_da_chave) = 4),
  resumo_do_token text NOT NULL CHECK (resumo_do_token ~ '^[0-9a-f]{64}$'),
  avisos_no_gateway_id text CHECK (length(avisos_no_gateway_id) BETWEEN 1 AND 100),
  conta_financeira_id uuid NOT NULL,
  notificacoes_do_gateway boolean NOT NULL DEFAULT false,
  falha text CHECK (length(falha) BETWEEN 1 AND 500),
  falhando_desde timestamptz,
  ultimo_aviso_em timestamptz,
  ligada_por uuid NOT NULL,
  ligada_em timestamptz NOT NULL DEFAULT now(),
  atualizada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contas_de_pagamentos_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT contas_de_pagamentos_uma_por_gateway UNIQUE (empresa_id, gateway),
  CONSTRAINT contas_de_pagamentos_conta_financeira FOREIGN KEY (empresa_id, conta_financeira_id)
    REFERENCES public.contas_financeiras (empresa_id, id),
  CONSTRAINT contas_de_pagamentos_ligada_por FOREIGN KEY (empresa_id, ligada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT contas_de_pagamentos_falha_diz_desde CHECK ((falha IS NULL) = (falhando_desde IS NULL))
);
COMMENT ON TABLE public.contas_de_pagamentos IS
  'A conta da empresa num gateway de pagamento (M10-04): a chave no cofre e onde caem os pagamentos.';
COMMENT ON COLUMN public.contas_de_pagamentos.id IS '[sistema] Identificador (vai no endereço dos avisos).';
COMMENT ON COLUMN public.contas_de_pagamentos.empresa_id IS '[sistema] Empresa dona da conta.';
COMMENT ON COLUMN public.contas_de_pagamentos.gateway IS '[empresa] O gateway (asaas).';
COMMENT ON COLUMN public.contas_de_pagamentos.ambiente IS '[empresa] testes (sandbox) ou producao.';
COMMENT ON COLUMN public.contas_de_pagamentos.situacao IS '[sistema] ligada, com_falha ou desligada.';
COMMENT ON COLUMN public.contas_de_pagamentos.chave_cifrada IS '[sensivel] A chave de API do gateway, cifrada pelo cofre da empresa.';
COMMENT ON COLUMN public.contas_de_pagamentos.final_da_chave IS '[sistema] Os 4 últimos caracteres da chave, para reconhecer na tela.';
COMMENT ON COLUMN public.contas_de_pagamentos.resumo_do_token IS '[sensivel] SHA-256 do token que o gateway manda nos avisos (o token não é guardado).';
COMMENT ON COLUMN public.contas_de_pagamentos.avisos_no_gateway_id IS '[sistema] O id do cadastro do endereço dos avisos no gateway.';
COMMENT ON COLUMN public.contas_de_pagamentos.conta_financeira_id IS '[empresa] A conta do financeiro onde caem os pagamentos (a carteira do gateway).';
COMMENT ON COLUMN public.contas_de_pagamentos.notificacoes_do_gateway IS '[empresa] Se o gateway manda as notificações dele aos clientes (padrão: não).';
COMMENT ON COLUMN public.contas_de_pagamentos.falha IS '[sistema] A última falha da chave ou dos avisos, em palavras simples.';
COMMENT ON COLUMN public.contas_de_pagamentos.falhando_desde IS '[sistema] Desde quando falha.';
COMMENT ON COLUMN public.contas_de_pagamentos.ultimo_aviso_em IS '[sistema] O último aviso certo do gateway.';
COMMENT ON COLUMN public.contas_de_pagamentos.ligada_por IS '[sistema] Pessoa que ligou a conta (ou trocou a chave).';
COMMENT ON COLUMN public.contas_de_pagamentos.ligada_em IS '[sistema] Quando foi ligada.';
COMMENT ON COLUMN public.contas_de_pagamentos.atualizada_em IS '[sistema] A última mudança.';
ALTER TABLE public.contas_de_pagamentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contas_de_pagamentos FORCE ROW LEVEL SECURITY;
-- Sem DELETE: desligar é UPDATE (os avisos já recebidos continuam presos a ela).
CREATE POLICY contas_de_pagamentos_ler ON public.contas_de_pagamentos
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY contas_de_pagamentos_criar ON public.contas_de_pagamentos
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY contas_de_pagamentos_mudar ON public.contas_de_pagamentos
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.avisos_de_pagamento (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  conta_de_pagamentos_id uuid NOT NULL,
  id_do_evento text NOT NULL CHECK (length(id_do_evento) BETWEEN 1 AND 100),
  evento text NOT NULL CHECK (evento ~ '^[A-Z0-9_]{1,80}$'),
  cobranca_no_gateway text CHECK (length(cobranca_no_gateway) BETWEEN 1 AND 100),
  corpo jsonb NOT NULL CHECK (jsonb_typeof(corpo) = 'object'),
  situacao text NOT NULL DEFAULT 'recebido' CHECK (situacao IN ('recebido', 'processado', 'ignorado', 'falhou')),
  erro text CHECK (length(erro) BETWEEN 1 AND 500),
  vezes integer NOT NULL DEFAULT 1 CHECK (vezes >= 1),
  recebido_em timestamptz NOT NULL DEFAULT now(),
  ultima_vez_em timestamptz NOT NULL DEFAULT now(),
  processado_em timestamptz,
  CONSTRAINT avisos_de_pagamento_conta FOREIGN KEY (empresa_id, conta_de_pagamentos_id)
    REFERENCES public.contas_de_pagamentos (empresa_id, id),
  CONSTRAINT avisos_de_pagamento_uma_vez UNIQUE (conta_de_pagamentos_id, id_do_evento)
);
CREATE INDEX avisos_de_pagamento_por_dia ON public.avisos_de_pagamento (empresa_id, recebido_em DESC);
COMMENT ON TABLE public.avisos_de_pagamento IS
  'Os avisos recebidos dos gateways (M10-04), um por evento: o repetido só soma em vezes.';
COMMENT ON COLUMN public.avisos_de_pagamento.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.avisos_de_pagamento.empresa_id IS '[sistema] Empresa do aviso.';
COMMENT ON COLUMN public.avisos_de_pagamento.conta_de_pagamentos_id IS '[sistema] A conta do gateway que avisou.';
COMMENT ON COLUMN public.avisos_de_pagamento.id_do_evento IS '[sistema] O id do evento no gateway (o mesmo no aviso repetido).';
COMMENT ON COLUMN public.avisos_de_pagamento.evento IS '[sistema] O nome do evento no gateway (ex.: PAYMENT_RECEIVED).';
COMMENT ON COLUMN public.avisos_de_pagamento.cobranca_no_gateway IS '[sistema] O id da cobrança no gateway, quando o aviso é de uma.';
COMMENT ON COLUMN public.avisos_de_pagamento.corpo IS '[sensivel] O aviso como chegou (tem dados do cliente e valores).';
COMMENT ON COLUMN public.avisos_de_pagamento.situacao IS '[sistema] recebido, processado, ignorado ou falhou.';
COMMENT ON COLUMN public.avisos_de_pagamento.erro IS '[sistema] Por que falhou, em palavras simples.';
COMMENT ON COLUMN public.avisos_de_pagamento.vezes IS '[sistema] Quantas vezes o gateway mandou o mesmo aviso.';
COMMENT ON COLUMN public.avisos_de_pagamento.recebido_em IS '[sistema] A primeira vez que chegou.';
COMMENT ON COLUMN public.avisos_de_pagamento.ultima_vez_em IS '[sistema] A última vez que chegou.';
COMMENT ON COLUMN public.avisos_de_pagamento.processado_em IS '[sistema] Quando foi processado.';
ALTER TABLE public.avisos_de_pagamento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.avisos_de_pagamento FORCE ROW LEVEL SECURITY;
CREATE POLICY avisos_de_pagamento_ler ON public.avisos_de_pagamento
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY avisos_de_pagamento_criar ON public.avisos_de_pagamento
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY avisos_de_pagamento_mudar ON public.avisos_de_pagamento
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A rota pública dos avisos: a empresa e o resumo do token da conta (só ids e o resumo; nada sem a conta).
CREATE FUNCTION public.conta_de_pagamentos_do_aviso(conta uuid)
  RETURNS TABLE (empresa_id uuid, gateway text, situacao text, resumo_do_token text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT c.empresa_id, c.gateway, c.situacao, c.resumo_do_token FROM public.contas_de_pagamentos c WHERE c.id = conta
  $$;
COMMENT ON FUNCTION public.conta_de_pagamentos_do_aviso(uuid) IS
  'Para a rota pública dos avisos do gateway: a empresa e o resumo do token da conta (M10-04).';
REVOKE EXECUTE ON FUNCTION public.conta_de_pagamentos_do_aviso(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.conta_de_pagamentos_do_aviso(uuid) TO mago_app;

-- Down Migration

DROP FUNCTION public.conta_de_pagamentos_do_aviso(uuid);
DROP TABLE public.avisos_de_pagamento;
DROP TABLE public.contas_de_pagamentos;
