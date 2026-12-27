-- Up Migration
-- Voz só paga (decisão 0141): sai a voz do aparelho. A preferência "aparelho" vira "texto" (sem voz em tempo real,
-- a conversa com o coordenador fica em texto). A checagem ainda aceita "aparelho", para a versão anterior da API
-- continuar funcionando durante a publicação; o núcleo novo lê "aparelho" como "texto".
ALTER TABLE public.preferencias_de_voz DROP CONSTRAINT IF EXISTS preferencias_de_voz_voz_check;
UPDATE public.preferencias_de_voz SET voz = 'texto' WHERE voz = 'aparelho';
ALTER TABLE public.preferencias_de_voz ALTER COLUMN voz SET DEFAULT 'texto';
ALTER TABLE public.preferencias_de_voz ADD CONSTRAINT preferencias_de_voz_voz_check
  CHECK (voz IN ('texto', 'tempo_real', 'aparelho'));
COMMENT ON COLUMN public.preferencias_de_voz.voz IS
  '[pessoal] texto (o padrão, sem voz) ou tempo_real (paga). aparelho: valor antigo, lido como texto.';

-- Down Migration
ALTER TABLE public.preferencias_de_voz DROP CONSTRAINT IF EXISTS preferencias_de_voz_voz_check;
UPDATE public.preferencias_de_voz SET voz = 'aparelho' WHERE voz = 'texto';
ALTER TABLE public.preferencias_de_voz ALTER COLUMN voz SET DEFAULT 'aparelho';
ALTER TABLE public.preferencias_de_voz ADD CONSTRAINT preferencias_de_voz_voz_check
  CHECK (voz IN ('aparelho', 'tempo_real'));
COMMENT ON COLUMN public.preferencias_de_voz.voz IS '[pessoal] aparelho (o padrão, grátis) ou tempo_real (paga).';
