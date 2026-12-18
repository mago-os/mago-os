-- M12-11 (decisão 0129): o MCP completo.
-- agentes.lista_de_ferramentas: o que o servidor MCP lista para o agente externo. "essenciais" (tarefas, instruções,
-- memória, aprovações, descobrir e executar) ou "todas". Os agentes que já existem ficam em "todas", para nada mudar
-- para o Hermes e o Claude no Mac; os novos nascem em "essenciais". O agente interno não usa (o motor não passa pelo
-- servidor MCP). Ver docs/banco/decisoes.md, seção 132.

-- Up Migration

-- Com o padrão "todas" na hora de criar a coluna, as linhas que já existem ficam com "todas"; depois o padrão vira
-- "essenciais" para os agentes novos.
ALTER TABLE public.agentes
  ADD COLUMN lista_de_ferramentas text NOT NULL DEFAULT 'todas'
    CHECK (lista_de_ferramentas IN ('essenciais', 'todas'));
ALTER TABLE public.agentes ALTER COLUMN lista_de_ferramentas SET DEFAULT 'essenciais';
COMMENT ON COLUMN public.agentes.lista_de_ferramentas IS
  '[empresa] O que o servidor MCP lista para o agente externo: essenciais ou todas (M12-11). Qualquer ferramenta responde pelo nome.';

-- Down Migration

ALTER TABLE public.agentes DROP COLUMN lista_de_ferramentas;
