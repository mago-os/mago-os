-- Up Migration
-- Uma conta de reserva para a transcrição (decisão 0142): além da principal, a empresa escolhe uma reserva, que só
-- transcreve quando a principal falha. O índice único passa a ser um por empresa e por papel.
ALTER TABLE public.contas_de_ia ADD COLUMN transcricao_reserva boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.contas_de_ia.transcricao_reserva IS
  '[empresa] Com modelo_de_transcricao: esta conta é a reserva da transcrição (só transcreve quando a principal falha).';
DROP INDEX public.contas_de_ia_uma_transcreve;
CREATE UNIQUE INDEX contas_de_ia_uma_transcreve ON public.contas_de_ia (empresa_id, transcricao_reserva)
  WHERE modelo_de_transcricao IS NOT NULL;

-- Down Migration
UPDATE public.contas_de_ia SET modelo_de_transcricao = NULL, preco_da_transcricao = NULL WHERE transcricao_reserva;
DROP INDEX public.contas_de_ia_uma_transcreve;
CREATE UNIQUE INDEX contas_de_ia_uma_transcreve ON public.contas_de_ia (empresa_id)
  WHERE modelo_de_transcricao IS NOT NULL;
ALTER TABLE public.contas_de_ia DROP COLUMN transcricao_reserva;
