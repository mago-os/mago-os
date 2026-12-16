-- O "não achei" da central de ajuda (M11-06) passa a confirmar por e-mail que o pedido chegou (decisão 0118): um tipo
-- novo na fila dos e-mails ao contato, ligado ao chamado, com o assunto e o texto fixos (nada do que o visitante
-- escreveu vai no e-mail).

-- Up Migration
ALTER TABLE public.emails_aos_contatos
  DROP CONSTRAINT emails_aos_contatos_tipo_check,
  ADD CONSTRAINT emails_aos_contatos_tipo_check CHECK (
    tipo IN ('venda_fechada', 'fatura_do_periodo', 'lembrete_da_regua', 'envio_da_cobranca', 'resposta_do_chamado',
             'pesquisa_de_satisfacao', 'confirmacao_do_chamado')),
  DROP CONSTRAINT emails_aos_contatos_lancamento_ids_check,
  ADD CONSTRAINT emails_aos_contatos_lancamento_ids_check CHECK (
    cardinality(lancamento_ids) <= 60
    AND (tipo IN ('resposta_do_chamado', 'pesquisa_de_satisfacao', 'confirmacao_do_chamado')
         OR cardinality(lancamento_ids) >= 1)),
  DROP CONSTRAINT emails_aos_contatos_de_onde,
  ADD CONSTRAINT emails_aos_contatos_de_onde CHECK (
    (tipo = 'venda_fechada' AND proposta_id IS NOT NULL) OR (tipo = 'fatura_do_periodo' AND contrato_id IS NOT NULL)
    OR (tipo IN ('lembrete_da_regua', 'envio_da_cobranca', 'pesquisa_de_satisfacao')
        AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR (tipo IN ('resposta_do_chamado', 'confirmacao_do_chamado')
        AND chamado_id IS NOT NULL AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR situacao <> 'pendente'
  );
COMMENT ON COLUMN public.emails_aos_contatos.tipo IS
  '[empresa] venda_fechada (no aceite), fatura_do_periodo (no período do contrato), lembrete_da_regua, '
  'envio_da_cobranca (uma pessoa mandou o link pela ficha da conta), resposta_do_chamado (M11-03), '
  'pesquisa_de_satisfacao (M11-11) ou confirmacao_do_chamado (o pedido do "não achei" da central chegou).';

-- Down Migration
DELETE FROM public.emails_aos_contatos WHERE tipo = 'confirmacao_do_chamado';
ALTER TABLE public.emails_aos_contatos
  DROP CONSTRAINT emails_aos_contatos_tipo_check,
  ADD CONSTRAINT emails_aos_contatos_tipo_check CHECK (
    tipo IN ('venda_fechada', 'fatura_do_periodo', 'lembrete_da_regua', 'envio_da_cobranca', 'resposta_do_chamado',
             'pesquisa_de_satisfacao')),
  DROP CONSTRAINT emails_aos_contatos_lancamento_ids_check,
  ADD CONSTRAINT emails_aos_contatos_lancamento_ids_check CHECK (
    cardinality(lancamento_ids) <= 60
    AND (tipo IN ('resposta_do_chamado', 'pesquisa_de_satisfacao') OR cardinality(lancamento_ids) >= 1)),
  DROP CONSTRAINT emails_aos_contatos_de_onde,
  ADD CONSTRAINT emails_aos_contatos_de_onde CHECK (
    (tipo = 'venda_fechada' AND proposta_id IS NOT NULL) OR (tipo = 'fatura_do_periodo' AND contrato_id IS NOT NULL)
    OR (tipo IN ('lembrete_da_regua', 'envio_da_cobranca', 'pesquisa_de_satisfacao')
        AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR (tipo = 'resposta_do_chamado' AND chamado_id IS NOT NULL AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR situacao <> 'pendente'
  );
COMMENT ON COLUMN public.emails_aos_contatos.tipo IS
  '[empresa] venda_fechada (no aceite), fatura_do_periodo (no período do contrato), lembrete_da_regua, '
  'envio_da_cobranca (uma pessoa mandou o link pela ficha da conta), resposta_do_chamado (M11-03) ou '
  'pesquisa_de_satisfacao (M11-11).';
