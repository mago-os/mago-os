-- M11-06 (segundo PR): o balão do site mostra a busca da central de ajuda antes da conversa (decisão 0109, item 10).
-- canais_de_contato.mostrar_central: opção por canal, só no balão do site. A busca só aparece quando a central da
-- empresa está no ar; só os artigos publicados aparecem. Explicado em docs/banco/decisoes.md, seção 112.

-- Up Migration

ALTER TABLE public.canais_de_contato
  ADD COLUMN mostrar_central boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT canais_de_contato_mostrar_central_so_no_site CHECK (NOT mostrar_central OR provedor = 'site');
COMMENT ON COLUMN public.canais_de_contato.mostrar_central IS
  '[empresa] M11-06: o balão do site mostra a busca da central de ajuda antes da conversa (só com a central no ar).';

-- Down Migration

ALTER TABLE public.canais_de_contato
  DROP CONSTRAINT canais_de_contato_mostrar_central_so_no_site,
  DROP COLUMN mostrar_central;
