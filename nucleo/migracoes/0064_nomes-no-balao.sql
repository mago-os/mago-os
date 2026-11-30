-- Nomes que o visitante vê no balão do site (decisão 0063): por canal do site, o nome do agente, como saem as
-- mensagens da equipe (primeiro nome, primeiro nome e empresa, ou um nome fixo), o nome das mensagens automáticas e a
-- marca de IA (ligada e editável). Nulo mantém o de sempre. A caixa da equipe e o WhatsApp não mudam.
-- Explicado em docs/banco/decisoes.md, seção 67.

-- Up Migration

ALTER TABLE public.canais_de_contato ADD COLUMN nomes_no_balao jsonb NOT NULL DEFAULT
  '{"agente": null, "equipe": "primeiro_nome", "equipeFixo": null, "automaticas": null, "marcaDeIa": true, "textoDaMarca": "assistente virtual"}'::jsonb;
ALTER TABLE public.canais_de_contato ADD CONSTRAINT canais_de_contato_nomes_no_balao CHECK (
  jsonb_typeof(nomes_no_balao) = 'object'
  AND nomes_no_balao->>'equipe' IN ('primeiro_nome', 'primeiro_nome_e_empresa', 'fixo')
  AND (nomes_no_balao->>'equipe' <> 'fixo' OR length(trim(coalesce(nomes_no_balao->>'equipeFixo', ''))) > 0)
  AND jsonb_typeof(nomes_no_balao->'marcaDeIa') = 'boolean'
  AND length(trim(coalesce(nomes_no_balao->>'textoDaMarca', ''))) BETWEEN 1 AND 40);
COMMENT ON COLUMN public.canais_de_contato.nomes_no_balao IS
  '[empresa] Os nomes que o visitante vê no balão do site (decisão 0063): agente, equipe (primeiro_nome, primeiro_nome_e_empresa ou fixo, com equipeFixo), automaticas, marcaDeIa e textoDaMarca. Nulo em agente, equipeFixo e automaticas mantém o nome de sempre. Só vale para o balão.';

-- Down Migration

ALTER TABLE public.canais_de_contato DROP CONSTRAINT canais_de_contato_nomes_no_balao;
ALTER TABLE public.canais_de_contato DROP COLUMN nomes_no_balao;
