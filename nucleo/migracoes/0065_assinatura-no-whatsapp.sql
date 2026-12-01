-- Assinatura das mensagens no WhatsApp (decisão 0065): por número, o nome em negrito no começo do texto das
-- mensagens às conversas com clientes (agente, com a marca de IA opcional; equipe; automáticas) e o nome com que o
-- agente se apresenta. O padrão é sem assinatura nenhuma, como antes. Só o envio usa; o texto guardado não muda.
-- Explicado em docs/banco/decisoes.md, seção 68.

-- Up Migration

ALTER TABLE public.canais_de_contato ADD COLUMN assinatura_no_whatsapp jsonb NOT NULL DEFAULT
  '{"nomeDoAgente": null, "assinarAgente": false, "marcaDeIa": true, "textoDaMarca": "IA", "equipe": "nenhuma", "equipeFixo": null, "automaticas": null}'::jsonb;
ALTER TABLE public.canais_de_contato ADD CONSTRAINT canais_de_contato_assinatura_no_whatsapp CHECK (
  jsonb_typeof(assinatura_no_whatsapp) = 'object'
  AND assinatura_no_whatsapp->>'equipe' IN ('nenhuma', 'primeiro_nome', 'primeiro_nome_e_empresa', 'fixo')
  AND (assinatura_no_whatsapp->>'equipe' <> 'fixo' OR length(trim(coalesce(assinatura_no_whatsapp->>'equipeFixo', ''))) > 0)
  AND jsonb_typeof(assinatura_no_whatsapp->'assinarAgente') = 'boolean'
  AND jsonb_typeof(assinatura_no_whatsapp->'marcaDeIa') = 'boolean'
  AND length(trim(coalesce(assinatura_no_whatsapp->>'textoDaMarca', ''))) BETWEEN 1 AND 40);
COMMENT ON COLUMN public.canais_de_contato.assinatura_no_whatsapp IS
  '[empresa] A assinatura das mensagens no WhatsApp (decisão 0065): nomeDoAgente (também o nome com que o agente se apresenta), assinarAgente, marcaDeIa, textoDaMarca, equipe (nenhuma, primeiro_nome, primeiro_nome_e_empresa ou fixo, com equipeFixo) e automaticas (nulo: sem assinatura). O padrão não assina nada. Só vale para os números de WhatsApp, nas conversas com clientes.';

-- Down Migration

ALTER TABLE public.canais_de_contato DROP CONSTRAINT canais_de_contato_assinatura_no_whatsapp;
ALTER TABLE public.canais_de_contato DROP COLUMN assinatura_no_whatsapp;
