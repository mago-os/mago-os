-- Up Migration
-- Decisão 0147: o nome do coordenador. O da empresa é o nome do agente (agentes.nome); o administrador escolhe se cada
-- pessoa pode dar outro nome, e a pessoa escolhe o dela. As tabelas são as da voz (0135), que já isolam as empresas.

ALTER TABLE public.configuracoes_de_voz
  ADD COLUMN pessoas_escolhem_nome boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.configuracoes_de_voz.pessoas_escolhem_nome IS
  '[empresa] Se cada pessoa pode escolher como chamar o coordenador (não por padrão: vale o nome do agente).';

ALTER TABLE public.preferencias_de_voz
  ADD COLUMN nome_do_coordenador text CHECK (length(trim(nome_do_coordenador)) BETWEEN 1 AND 40);
COMMENT ON COLUMN public.preferencias_de_voz.nome_do_coordenador IS
  '[pessoal] Como a pessoa chama o coordenador; nulo: o nome do agente. Só vale com pessoas_escolhem_nome.';

-- Down Migration
ALTER TABLE public.preferencias_de_voz DROP COLUMN nome_do_coordenador;
ALTER TABLE public.configuracoes_de_voz DROP COLUMN pessoas_escolhem_nome;
