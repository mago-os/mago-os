-- M12-13 (decisão 0131): importar um agente que já existe. Os exemplos ganham a origem "importacao" (os que vieram de
-- um agente importado). As memórias já tinham essa origem desde a 0118; o resto da importação usa as tabelas que já
-- existem (instruções, skills, documentos, regras). Compatível com a versão anterior da API (decisão 0044).
-- Ver docs/banco/decisoes.md, seção 134.

-- Up Migration
ALTER TABLE public.exemplos_de_resposta DROP CONSTRAINT exemplos_de_resposta_origem_check;
ALTER TABLE public.exemplos_de_resposta ADD CONSTRAINT exemplos_de_resposta_origem_check
  CHECK (origem IN ('bom_exemplo', 'correcao', 'tela', 'importacao'));
COMMENT ON COLUMN public.exemplos_de_resposta.origem IS
  '[sistema] De onde veio: bom_exemplo (👍 guardado), correcao (👎 com correção), tela (escrito na tela) ou importacao (de um agente importado, M12-13).';

-- Down Migration
DELETE FROM public.exemplos_de_resposta WHERE origem = 'importacao';
ALTER TABLE public.exemplos_de_resposta DROP CONSTRAINT exemplos_de_resposta_origem_check;
ALTER TABLE public.exemplos_de_resposta ADD CONSTRAINT exemplos_de_resposta_origem_check
  CHECK (origem IN ('bom_exemplo', 'correcao', 'tela'));
