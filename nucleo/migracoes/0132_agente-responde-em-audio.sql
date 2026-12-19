-- M12-14 (decisão 0132): o agente responde em áudio.
-- 1. canais_de_contato: quando o agente responde em áudio e o idioma padrão (na dúvida das regras).
-- 2. contas_de_ia: o modelo de voz e o preço por minuto (uma conta por empresa fala), como a transcrição.
-- 3. agentes: a voz e a velocidade do agente (nulo: a voz grátis padrão do idioma).
-- 4. mensagens_com_contatos: a resposta que ainda vai virar fala, a voz que falou e o texto que sai logo depois.
-- 5. conversas_com_contatos: quando saiu a resposta fixa do áudio sem transcrição (uma vez a cada 24 horas).
-- 6. consumo_de_ia: o tipo "voz" (a voz paga, com o agente).
-- Compatível com a versão anterior da API (decisão 0044). Ver docs/banco/decisoes.md, seção 135.

-- Up Migration
ALTER TABLE public.canais_de_contato
  ADD COLUMN respostas_do_agente text NOT NULL DEFAULT 'audio_quando_o_cliente_mandar'
    CHECK (respostas_do_agente IN ('audio_quando_o_cliente_mandar', 'sempre_texto')),
  ADD COLUMN idioma_padrao text NOT NULL DEFAULT 'pt' CHECK (idioma_padrao IN ('pt', 'en'));
COMMENT ON COLUMN public.canais_de_contato.respostas_do_agente IS
  '[empresa] Como o agente responde (M12-14): audio_quando_o_cliente_mandar (em áudio quando o cliente mandou áudio) ou sempre_texto.';
COMMENT ON COLUMN public.canais_de_contato.idioma_padrao IS
  '[empresa] O idioma da conversa quando as regras ficam na dúvida (M12-14): pt ou en.';

ALTER TABLE public.contas_de_ia
  ADD COLUMN modelo_de_voz text CHECK (length(modelo_de_voz) BETWEEN 1 AND 120),
  ADD COLUMN preco_da_voz integer CHECK (preco_da_voz BETWEEN 0 AND 10000000);
CREATE UNIQUE INDEX contas_de_ia_uma_fala ON public.contas_de_ia (empresa_id) WHERE modelo_de_voz IS NOT NULL;
COMMENT ON COLUMN public.contas_de_ia.modelo_de_voz IS
  '[empresa] O modelo que transforma as respostas dos agentes em fala (M12-14); nulo: esta conta não fala.';
COMMENT ON COLUMN public.contas_de_ia.preco_da_voz IS
  '[empresa] Preço da voz em microdólares por minuto de fala, ajustado pelo administrador (nulo: o de referência).';

ALTER TABLE public.agentes
  ADD COLUMN voz jsonb CHECK (voz IS NULL OR jsonb_typeof(voz) = 'object');
COMMENT ON COLUMN public.agentes.voz IS
  '[empresa] A voz do agente nas respostas em áudio (M12-14): { paga, nome, velocidade }; nulo: a voz grátis padrão do idioma.';

ALTER TABLE public.mensagens_com_contatos
  ADD COLUMN falar boolean NOT NULL DEFAULT false,
  ADD COLUMN voz text CHECK (length(voz) BETWEEN 1 AND 160),
  ADD COLUMN texto_depois text CHECK (length(texto_depois) <= 4096);
CREATE INDEX mensagens_para_falar ON public.mensagens_com_contatos (empresa_id, id) WHERE falar;
COMMENT ON COLUMN public.mensagens_com_contatos.falar IS
  '[sistema] A resposta do agente ainda vai virar fala no envio (M12-14); sem voz, sai por escrito.';
COMMENT ON COLUMN public.mensagens_com_contatos.voz IS
  '[sistema] A voz que falou a mensagem (M12-14), como "gratis:pt_BR-faber-medium" ou "paga:gpt-4o-mini-tts:alloy".';
COMMENT ON COLUMN public.mensagens_com_contatos.texto_depois IS
  '[empresa] O texto que sai por escrito logo depois do áudio (links, valores, listas e códigos, M12-14).';

ALTER TABLE public.conversas_com_contatos ADD COLUMN aviso_de_audio_em timestamptz;
COMMENT ON COLUMN public.conversas_com_contatos.aviso_de_audio_em IS
  '[sistema] Quando saiu ao cliente a resposta fixa do áudio sem transcrição (M12-14), para não repetir em 24 horas.';

ALTER TABLE public.consumo_de_ia DROP CONSTRAINT consumo_de_ia_tipo_check;
ALTER TABLE public.consumo_de_ia ADD CONSTRAINT consumo_de_ia_tipo_check
  CHECK (tipo IN ('modelo', 'transcricao', 'voz'));
COMMENT ON COLUMN public.consumo_de_ia.tipo IS
  '[sistema] modelo (uma chamada de agente), transcricao (um áudio, M8-08) ou voz (uma resposta falada pela voz paga, M12-14).';
COMMENT ON COLUMN public.consumo_de_ia.segundos IS '[sistema] Na transcrição e na voz: os segundos de áudio.';

-- Down Migration
DELETE FROM public.consumo_de_ia WHERE tipo = 'voz';
ALTER TABLE public.consumo_de_ia DROP CONSTRAINT consumo_de_ia_tipo_check;
ALTER TABLE public.consumo_de_ia ADD CONSTRAINT consumo_de_ia_tipo_check CHECK (tipo IN ('modelo', 'transcricao'));
ALTER TABLE public.conversas_com_contatos DROP COLUMN aviso_de_audio_em;
DROP INDEX public.mensagens_para_falar;
ALTER TABLE public.mensagens_com_contatos DROP COLUMN texto_depois, DROP COLUMN voz, DROP COLUMN falar;
ALTER TABLE public.agentes DROP COLUMN voz;
DROP INDEX public.contas_de_ia_uma_fala;
ALTER TABLE public.contas_de_ia DROP COLUMN preco_da_voz, DROP COLUMN modelo_de_voz;
ALTER TABLE public.canais_de_contato DROP COLUMN idioma_padrao, DROP COLUMN respostas_do_agente;
