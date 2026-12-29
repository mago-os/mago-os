-- Up Migration
-- A galeria da conversa falada passa a ter só os oito rostos futuristas (decisão 0148). Quem usa um dos antigos, em
-- pontos, passa ao Mago neon (a empresa) ou ao padrão da empresa (a pessoa). A checagem ainda aceita os antigos, para a
-- versão anterior da API continuar funcionando durante a publicação; o núcleo novo os lê como o padrão.
ALTER TABLE public.configuracoes_de_voz DROP CONSTRAINT IF EXISTS configuracoes_de_voz_personagem_check;
UPDATE public.configuracoes_de_voz SET personagem = 'mago_neon';
ALTER TABLE public.configuracoes_de_voz ALTER COLUMN personagem SET DEFAULT 'mago_neon';
ALTER TABLE public.configuracoes_de_voz ADD CONSTRAINT configuracoes_de_voz_personagem_check
  CHECK (personagem IN ('mago_neon', 'rede', 'holograma', 'androide', 'aurora', 'aneis', 'circuito', 'galaxia',
    'mago', 'robo', 'coruja', 'gato', 'cachorro', 'leao', 'senhor', 'mulher', 'homem', 'alienigena', 'esfera', 'onda'));
COMMENT ON COLUMN public.configuracoes_de_voz.personagem IS
  '[empresa] O rosto padrão da conversa falada; o mago_neon é o padrão. Os de pontos (mago, robo...) são valores antigos, lidos como o padrão.';
ALTER TABLE public.preferencias_de_voz DROP CONSTRAINT IF EXISTS preferencias_de_voz_rosto_check;
UPDATE public.preferencias_de_voz SET rosto = NULL WHERE rosto <> 'desligado';
ALTER TABLE public.preferencias_de_voz ADD CONSTRAINT preferencias_de_voz_rosto_check
  CHECK (rosto IN ('desligado', 'mago_neon', 'rede', 'holograma', 'androide', 'aurora', 'aneis', 'circuito', 'galaxia',
    'mago', 'robo', 'coruja', 'gato', 'cachorro', 'leao', 'senhor', 'mulher', 'homem', 'alienigena', 'esfera', 'onda'));
COMMENT ON COLUMN public.preferencias_de_voz.rosto IS
  '[pessoal] O rosto que a pessoa escolheu, ou desligado (só o ícone); nulo ou um valor antigo: o padrão da empresa.';

-- Down Migration
-- Os rostos novos não existem na versão anterior: a empresa volta ao mago e a pessoa, ao padrão da empresa.
ALTER TABLE public.configuracoes_de_voz DROP CONSTRAINT IF EXISTS configuracoes_de_voz_personagem_check;
UPDATE public.configuracoes_de_voz SET personagem = 'mago'
  WHERE personagem IN ('mago_neon', 'rede', 'holograma', 'androide', 'aurora', 'aneis', 'circuito', 'galaxia');
ALTER TABLE public.configuracoes_de_voz ALTER COLUMN personagem SET DEFAULT 'mago';
ALTER TABLE public.configuracoes_de_voz ADD CONSTRAINT configuracoes_de_voz_personagem_check
  CHECK (personagem IN ('mago', 'robo', 'coruja', 'gato', 'cachorro', 'leao', 'senhor', 'mulher', 'homem', 'alienigena', 'esfera', 'onda'));
COMMENT ON COLUMN public.configuracoes_de_voz.personagem IS
  '[empresa] O personagem padrão do rosto animado da conversa (M12-18); o mago é o padrão.';
ALTER TABLE public.preferencias_de_voz DROP CONSTRAINT IF EXISTS preferencias_de_voz_rosto_check;
UPDATE public.preferencias_de_voz SET rosto = NULL
  WHERE rosto IN ('mago_neon', 'rede', 'holograma', 'androide', 'aurora', 'aneis', 'circuito', 'galaxia');
ALTER TABLE public.preferencias_de_voz ADD CONSTRAINT preferencias_de_voz_rosto_check
  CHECK (rosto IN ('mago', 'robo', 'coruja', 'gato', 'cachorro', 'leao', 'senhor', 'mulher', 'homem', 'alienigena', 'esfera', 'onda', 'desligado'));
COMMENT ON COLUMN public.preferencias_de_voz.rosto IS
  '[pessoal] O personagem que a pessoa escolheu, ou desligado (só o ícone); nulo: o padrão da empresa (M12-18).';
