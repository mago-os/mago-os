-- M9-08 (ajuste de 12/12/2026): apagar o rascunho da proposta que nunca foi enviado (decisão 0098).
-- As propostas continuam sem DELETE, menos o rascunho da primeira versão: ele nunca saiu da empresa (sem link, sem
-- PDF enviado, sem aceite). O rascunho de uma versão nova continua sem apagar, porque a anterior já foi substituída.
-- Os itens saem junto (ON DELETE CASCADE). Explicado em docs/banco/decisoes.md, seção 102.

-- Up Migration

CREATE POLICY propostas_apagar_rascunho ON public.propostas
  FOR DELETE TO mago_app
  USING (empresa_id = public.empresa_ativa() AND situacao = 'rascunho' AND versao = 1);

COMMENT ON TABLE public.propostas IS
  'Propostas comerciais dos negócios (cada versão é uma linha; a anterior fica substituída). Nada se apaga, menos o '
  'rascunho da primeira versão, que nunca foi enviado.';

-- Down Migration

COMMENT ON TABLE public.propostas IS
  'Propostas comerciais dos negócios (cada versão é uma linha; a anterior fica substituída). Nada se apaga.';

DROP POLICY propostas_apagar_rascunho ON public.propostas;
