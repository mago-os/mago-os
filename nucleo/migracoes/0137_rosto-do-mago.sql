-- Up Migration
-- M12-18 (decisão 0136): o rosto animado da conversa. A empresa escolhe o personagem padrão e se cada pessoa pode
-- escolher o próprio; a pessoa escolhe um personagem ou "desligado" (só o ícone). As tabelas são as da voz (0135),
-- que já isolam as empresas.

ALTER TABLE public.configuracoes_de_voz
  ADD COLUMN personagem text NOT NULL DEFAULT 'mago' CHECK (personagem IN (
    'mago', 'robo', 'coruja', 'gato', 'cachorro', 'leao', 'senhor', 'mulher', 'homem', 'alienigena', 'esfera', 'onda')),
  ADD COLUMN pessoas_escolhem_personagem boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN public.configuracoes_de_voz.personagem IS
  '[empresa] O personagem padrão do rosto animado da conversa (M12-18); o mago é o padrão.';
COMMENT ON COLUMN public.configuracoes_de_voz.pessoas_escolhem_personagem IS
  '[empresa] Se cada pessoa pode escolher o próprio personagem (sim por padrão).';

ALTER TABLE public.preferencias_de_voz
  ADD COLUMN rosto text CHECK (rosto IN (
    'mago', 'robo', 'coruja', 'gato', 'cachorro', 'leao', 'senhor', 'mulher', 'homem', 'alienigena', 'esfera', 'onda',
    'desligado'));
COMMENT ON COLUMN public.preferencias_de_voz.rosto IS
  '[pessoal] O personagem que a pessoa escolheu, ou desligado (só o ícone); nulo: o padrão da empresa (M12-18).';

-- Down Migration
ALTER TABLE public.preferencias_de_voz DROP COLUMN rosto;
ALTER TABLE public.configuracoes_de_voz DROP COLUMN pessoas_escolhem_personagem, DROP COLUMN personagem;
