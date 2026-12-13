-- M10-05 (ajuste de 12/12/2026): mandar a cobrança ao contato por e-mail pela ficha da conta (decisão 0099).
-- emails_aos_contatos ganha o tipo envio_da_cobranca: uma pessoa manda o link da cobrança por e-mail, com o texto dela
-- e o assunto fixo, prontos (como o lembrete da régua). Sai pela mesma fila e fica na ficha da conta.
-- Explicado em docs/banco/decisoes.md, seção 103.

-- Up Migration

ALTER TABLE public.emails_aos_contatos
  DROP CONSTRAINT emails_aos_contatos_tipo_check,
  ADD CONSTRAINT emails_aos_contatos_tipo_check
    CHECK (tipo IN ('venda_fechada', 'fatura_do_periodo', 'lembrete_da_regua', 'envio_da_cobranca')),
  DROP CONSTRAINT emails_aos_contatos_de_onde,
  ADD CONSTRAINT emails_aos_contatos_de_onde CHECK (
    (tipo = 'venda_fechada' AND proposta_id IS NOT NULL) OR (tipo = 'fatura_do_periodo' AND contrato_id IS NOT NULL)
    OR (tipo IN ('lembrete_da_regua', 'envio_da_cobranca') AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR situacao <> 'pendente'
  );
COMMENT ON COLUMN public.emails_aos_contatos.tipo IS
  '[empresa] venda_fechada (no aceite), fatura_do_periodo (no período do contrato), lembrete_da_regua ou '
  'envio_da_cobranca (uma pessoa mandou o link pela ficha da conta).';
COMMENT ON COLUMN public.emails_aos_contatos.assunto IS '[empresa] O assunto do lembrete da régua ou do envio da cobrança.';
COMMENT ON COLUMN public.emails_aos_contatos.texto IS
  '[pessoal] O texto do lembrete da régua ou do envio da cobrança, pronto (com o nome do contato).';

-- Down Migration

DELETE FROM public.emails_aos_contatos WHERE tipo = 'envio_da_cobranca';
COMMENT ON COLUMN public.emails_aos_contatos.texto IS '[pessoal] O texto do lembrete da régua, pronto (com o nome do contato).';
COMMENT ON COLUMN public.emails_aos_contatos.assunto IS '[empresa] O assunto do lembrete da régua.';
COMMENT ON COLUMN public.emails_aos_contatos.tipo IS '[empresa] venda_fechada (no aceite), fatura_do_periodo (no período do contrato) ou lembrete_da_regua.';
ALTER TABLE public.emails_aos_contatos
  DROP CONSTRAINT emails_aos_contatos_de_onde,
  ADD CONSTRAINT emails_aos_contatos_de_onde CHECK (
    (tipo = 'venda_fechada' AND proposta_id IS NOT NULL) OR (tipo = 'fatura_do_periodo' AND contrato_id IS NOT NULL)
    OR (tipo = 'lembrete_da_regua' AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR situacao <> 'pendente'
  ),
  DROP CONSTRAINT emails_aos_contatos_tipo_check,
  ADD CONSTRAINT emails_aos_contatos_tipo_check CHECK (tipo IN ('venda_fechada', 'fatura_do_periodo', 'lembrete_da_regua'));
