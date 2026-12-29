-- Up Migration
-- Decisão 0149: a equipe reage com um emoji a uma mensagem do cliente no WhatsApp, e a reação do cliente aparece na
-- caixa. O WhatsApp guarda uma reação de cada lado por mensagem; por isso são colunas da mensagem, não uma tabela.
ALTER TABLE public.mensagens_com_contatos
  ADD COLUMN reacao_da_equipe text CHECK (length(reacao_da_equipe) BETWEEN 1 AND 32),
  ADD COLUMN reacao_da_equipe_por uuid,
  ADD COLUMN reacao_do_contato text CHECK (length(reacao_do_contato) BETWEEN 1 AND 32),
  ADD CONSTRAINT mensagens_com_contatos_quem_reagiu FOREIGN KEY (empresa_id, reacao_da_equipe_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (reacao_da_equipe_por);
COMMENT ON COLUMN public.mensagens_com_contatos.reacao_da_equipe IS
  '[empresa] O emoji com que a equipe reagiu à mensagem no WhatsApp (decisão 0149). Nulo: sem reação.';
COMMENT ON COLUMN public.mensagens_com_contatos.reacao_da_equipe_por IS
  '[sistema] A pessoa que reagiu pela caixa. Nula com reação: foi direto no celular do número.';
COMMENT ON COLUMN public.mensagens_com_contatos.reacao_do_contato IS
  '[pessoal] O emoji com que o contato reagiu à mensagem no WhatsApp (decisão 0149). Nulo: sem reação.';

-- Down Migration
ALTER TABLE public.mensagens_com_contatos
  DROP CONSTRAINT mensagens_com_contatos_quem_reagiu,
  DROP COLUMN reacao_do_contato,
  DROP COLUMN reacao_da_equipe_por,
  DROP COLUMN reacao_da_equipe;
