-- Up Migration
-- Oito rostos novos na galeria da conversa falada (decisão 0148), em cor e luz.
ALTER TABLE public.configuracoes_de_voz DROP CONSTRAINT IF EXISTS configuracoes_de_voz_personagem_check;
ALTER TABLE public.configuracoes_de_voz ADD CONSTRAINT configuracoes_de_voz_personagem_check
  CHECK (personagem IN ('mago', 'robo', 'coruja', 'gato', 'cachorro', 'leao', 'senhor', 'mulher', 'homem', 'alienigena', 'esfera', 'onda',
    'mago_neon', 'rede', 'holograma', 'androide', 'aurora', 'aneis', 'circuito', 'galaxia'));
ALTER TABLE public.preferencias_de_voz DROP CONSTRAINT IF EXISTS preferencias_de_voz_rosto_check;
ALTER TABLE public.preferencias_de_voz ADD CONSTRAINT preferencias_de_voz_rosto_check
  CHECK (rosto IN ('desligado', 'mago', 'robo', 'coruja', 'gato', 'cachorro', 'leao', 'senhor', 'mulher', 'homem', 'alienigena', 'esfera', 'onda',
    'mago_neon', 'rede', 'holograma', 'androide', 'aurora', 'aneis', 'circuito', 'galaxia'));

-- Down Migration
-- Quem usa um rosto novo volta ao mago (a empresa) ou ao da empresa (a pessoa).
ALTER TABLE public.configuracoes_de_voz DROP CONSTRAINT IF EXISTS configuracoes_de_voz_personagem_check;
UPDATE public.configuracoes_de_voz SET personagem = 'mago'
  WHERE personagem IN ('mago_neon', 'rede', 'holograma', 'androide', 'aurora', 'aneis', 'circuito', 'galaxia');
ALTER TABLE public.configuracoes_de_voz ADD CONSTRAINT configuracoes_de_voz_personagem_check
  CHECK (personagem IN ('mago', 'robo', 'coruja', 'gato', 'cachorro', 'leao', 'senhor', 'mulher', 'homem', 'alienigena', 'esfera', 'onda'));
ALTER TABLE public.preferencias_de_voz DROP CONSTRAINT IF EXISTS preferencias_de_voz_rosto_check;
UPDATE public.preferencias_de_voz SET rosto = NULL
  WHERE rosto IN ('mago_neon', 'rede', 'holograma', 'androide', 'aurora', 'aneis', 'circuito', 'galaxia');
ALTER TABLE public.preferencias_de_voz ADD CONSTRAINT preferencias_de_voz_rosto_check
  CHECK (rosto IN ('desligado', 'mago', 'robo', 'coruja', 'gato', 'cachorro', 'leao', 'senhor', 'mulher', 'homem', 'alienigena', 'esfera', 'onda'));
