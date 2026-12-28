-- Up Migration
-- Decisão 0143: o atendimento responde ao cliente na língua dele, a empresa escolhe por canal e a equipe vê a tradução.

ALTER TABLE public.canais_de_contato
  ADD COLUMN responder_no_idioma_do_cliente boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN public.canais_de_contato.responder_no_idioma_do_cliente IS
  '[empresa] O agente responde ao cliente na língua dele (decisão 0143). Falso: sempre em português do Brasil.';

ALTER TABLE public.conversas_com_contatos
  ADD COLUMN idioma_do_cliente text CHECK (idioma_do_cliente ~ '^[a-z]{2,3}$');
COMMENT ON COLUMN public.conversas_com_contatos.idioma_do_cliente IS
  '[sistema] A última língua em que o cliente escreveu, pelo código ISO 639 (pt, en, es...), como o agente informou (decisão 0143). Nula: ainda não se sabe.';

ALTER TABLE public.mensagens_com_contatos
  ADD COLUMN traducao text CHECK (length(traducao) BETWEEN 1 AND 20000);
COMMENT ON COLUMN public.mensagens_com_contatos.traducao IS
  '[pessoal] A mensagem traduzida para o português, só para a equipe (decisão 0143): a do cliente quando alguém pede "Ver em português"; a do agente, quando ele respondeu em outra língua.';

ALTER TABLE public.sugestoes_de_resposta
  ADD COLUMN traducao text CHECK (length(traducao) BETWEEN 1 AND 4096);
COMMENT ON COLUMN public.sugestoes_de_resposta.traducao IS
  '[pessoal] A sugestão traduzida para o português, quando ela está em outra língua (decisão 0143). Só para a equipe.';

-- Down Migration
ALTER TABLE public.sugestoes_de_resposta DROP COLUMN traducao;
ALTER TABLE public.mensagens_com_contatos DROP COLUMN traducao;
ALTER TABLE public.conversas_com_contatos DROP COLUMN idioma_do_cliente;
ALTER TABLE public.canais_de_contato DROP COLUMN responder_no_idioma_do_cliente;
