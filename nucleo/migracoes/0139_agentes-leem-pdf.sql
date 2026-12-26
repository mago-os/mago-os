-- Decisão 0140: os agentes leem PDF. arquivos_de_conversa ganha o texto tirado do PDF do cliente pelo servidor (sem
-- IA), guardado para não ler duas vezes e apagado junto com o arquivo. O PDF sem texto (digitalizado) usa a descrição
-- da IA, que já existe (M12-10).
-- Ver docs/banco/decisoes.md, seção 141.

-- Up Migration

ALTER TABLE public.arquivos_de_conversa
  ADD COLUMN texto_do_pdf text CHECK (length(texto_do_pdf) BETWEEN 1 AND 30000),
  ADD COLUMN texto_tirado_em timestamptz,
  -- O texto só existe enquanto o arquivo existe, e sempre com a hora.
  ADD CONSTRAINT arquivos_de_conversa_texto_do_pdf CHECK (
    (texto_do_pdf IS NULL OR situacao = 'disponivel') AND ((texto_do_pdf IS NULL) = (texto_tirado_em IS NULL))
  );
COMMENT ON COLUMN public.arquivos_de_conversa.texto_do_pdf IS
  '[pessoal] O texto das primeiras páginas do PDF do cliente, tirado pelo servidor para o agente (decisão 0140): dado de fora.';
COMMENT ON COLUMN public.arquivos_de_conversa.texto_tirado_em IS '[sistema] Quando o texto do PDF foi tirado.';

-- Down Migration

ALTER TABLE public.arquivos_de_conversa DROP CONSTRAINT arquivos_de_conversa_texto_do_pdf;
ALTER TABLE public.arquivos_de_conversa DROP COLUMN texto_tirado_em;
ALTER TABLE public.arquivos_de_conversa DROP COLUMN texto_do_pdf;
