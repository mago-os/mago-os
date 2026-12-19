-- M12-14, parte 2: a ElevenLabs como provedor só de voz (contrato em contratos/src/agentes/contas-de-ia.ts,
-- decisão 0132).
--
-- 1. contas_de_ia.provedor aceita 'elevenlabs', só por chave de API e sem endereço (o oficial fica no código). A conta
--    não conversa nem tem modelos para os agentes: só fala as respostas em áudio (modelo_de_voz e preco_da_voz).
-- Explicado em docs/banco/decisoes.md, seção 136.

-- Up Migration

ALTER TABLE public.contas_de_ia
  DROP CONSTRAINT contas_de_ia_provedor_check,
  DROP CONSTRAINT contas_de_ia_credencial_do_provedor,
  ADD CONSTRAINT contas_de_ia_provedor_check CHECK (provedor IN ('anthropic', 'compativel_openai', 'chatgpt', 'elevenlabs')),
  ADD CONSTRAINT contas_de_ia_credencial_do_provedor CHECK (
    (provedor = 'anthropic')
    OR (provedor = 'compativel_openai' AND credencial = 'chave_de_api')
    OR (provedor = 'chatgpt' AND credencial = 'assinatura')
    OR (provedor = 'elevenlabs' AND credencial = 'chave_de_api')
  );
COMMENT ON COLUMN public.contas_de_ia.provedor IS
  '[empresa] anthropic, compativel_openai (OpenAI e parecidos, pelo endereço), chatgpt (só assinatura) ou elevenlabs (só voz, M12-14).';

-- Down Migration

UPDATE public.agentes SET voz = NULL
  WHERE EXISTS (SELECT 1 FROM public.contas_de_ia c WHERE c.empresa_id = agentes.empresa_id AND c.provedor = 'elevenlabs'
                  AND c.modelo_de_voz IS NOT NULL);
DELETE FROM public.contas_de_ia WHERE provedor = 'elevenlabs';
ALTER TABLE public.contas_de_ia
  DROP CONSTRAINT contas_de_ia_credencial_do_provedor,
  DROP CONSTRAINT contas_de_ia_provedor_check,
  ADD CONSTRAINT contas_de_ia_provedor_check CHECK (provedor IN ('anthropic', 'compativel_openai', 'chatgpt')),
  ADD CONSTRAINT contas_de_ia_credencial_do_provedor CHECK (
    (provedor = 'anthropic')
    OR (provedor = 'compativel_openai' AND credencial = 'chave_de_api')
    OR (provedor = 'chatgpt' AND credencial = 'assinatura')
  );
COMMENT ON COLUMN public.contas_de_ia.provedor IS '[empresa] anthropic ou compativel_openai.';
