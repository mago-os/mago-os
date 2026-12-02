-- M9-05: biblioteca de mídias comercial (contrato em contratos/src/vendas/midias.ts, decisão 0073).
-- 1. midias_comerciais: o registro de cada arquivo (no depósito dos anexos, já conferido pelo antivírus), com a
--    descrição para o agente, a validade e se está arquivada. Nada se apaga de vez.
-- 2. itens_da_midia e etiquetas_da_midia: os itens do catálogo e as etiquetas da empresa ligados.
-- 3. sugestoes_de_resposta.midia_id: a sugestão do agente pode levar uma mídia (o texto vira a legenda).
-- 4. midias_vencendo(): as mídias que vencem em até 7 dias e ainda não avisaram (só ids). Aviso novo midia_vencendo.
-- Explicado em docs/banco/decisoes.md, seção 74.

-- Up Migration

CREATE TABLE public.midias_comerciais (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 200),
  descricao text NOT NULL CHECK (length(trim(descricao)) BETWEEN 1 AND 1000),
  tipo text NOT NULL CHECK (tipo IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'video/mp4',
    'audio/mpeg', 'audio/ogg')),
  tamanho bigint NOT NULL CHECK (tamanho BETWEEN 1 AND 26214400),
  caminho text NOT NULL CHECK (length(caminho) BETWEEN 1 AND 300),
  valida_ate date,
  arquivada boolean NOT NULL DEFAULT false,
  avisou_vencimento_em timestamptz,
  criada_por uuid,
  criada_em timestamptz NOT NULL DEFAULT now(),
  atualizada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT midias_comerciais_id_da_empresa UNIQUE (empresa_id, id)
);
CREATE INDEX midias_comerciais_da_empresa ON public.midias_comerciais (empresa_id, arquivada, lower(nome));
COMMENT ON TABLE public.midias_comerciais IS
  'Mídias comerciais (M9-05) que o agente manda nas conversas: fotos, PDFs, vídeos e áudios, com a descrição de quando mandar.';
COMMENT ON COLUMN public.midias_comerciais.id IS '[sistema] Identificador da mídia.';
COMMENT ON COLUMN public.midias_comerciais.empresa_id IS '[sistema] Empresa dona da mídia.';
COMMENT ON COLUMN public.midias_comerciais.nome IS '[empresa] Nome do arquivo.';
COMMENT ON COLUMN public.midias_comerciais.descricao IS '[empresa] Para o agente: o que é e quando mandar.';
COMMENT ON COLUMN public.midias_comerciais.tipo IS '[empresa] Formato do arquivo.';
COMMENT ON COLUMN public.midias_comerciais.tamanho IS '[sistema] Tamanho em bytes.';
COMMENT ON COLUMN public.midias_comerciais.caminho IS '[sistema] Onde o arquivo está no depósito (separado por empresa).';
COMMENT ON COLUMN public.midias_comerciais.valida_ate IS '[empresa] Último dia em que vale; depois, o agente não manda.';
COMMENT ON COLUMN public.midias_comerciais.arquivada IS '[empresa] Arquivada: escondida, sem apagar.';
COMMENT ON COLUMN public.midias_comerciais.avisou_vencimento_em IS '[sistema] Quando os administradores foram avisados da validade.';
COMMENT ON COLUMN public.midias_comerciais.criada_por IS '[sistema] Quem enviou.';
COMMENT ON COLUMN public.midias_comerciais.criada_em IS '[sistema] Quando foi enviada.';
COMMENT ON COLUMN public.midias_comerciais.atualizada_em IS '[sistema] Última mudança.';

CREATE TABLE public.itens_da_midia (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  midia_id uuid NOT NULL,
  item_id uuid NOT NULL,
  PRIMARY KEY (midia_id, item_id),
  CONSTRAINT itens_da_midia_midia FOREIGN KEY (empresa_id, midia_id)
    REFERENCES public.midias_comerciais (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT itens_da_midia_item FOREIGN KEY (empresa_id, item_id)
    REFERENCES public.itens_do_catalogo (empresa_id, id)
);
CREATE INDEX itens_da_midia_por_item ON public.itens_da_midia (empresa_id, item_id);
COMMENT ON TABLE public.itens_da_midia IS 'Os itens do catálogo ligados a cada mídia comercial.';
COMMENT ON COLUMN public.itens_da_midia.empresa_id IS '[sistema] Empresa (a mesma da mídia e do item).';
COMMENT ON COLUMN public.itens_da_midia.midia_id IS '[sistema] Mídia.';
COMMENT ON COLUMN public.itens_da_midia.item_id IS '[sistema] Item do catálogo.';

CREATE TABLE public.etiquetas_da_midia (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  midia_id uuid NOT NULL,
  etiqueta_id uuid NOT NULL,
  PRIMARY KEY (midia_id, etiqueta_id),
  CONSTRAINT etiquetas_da_midia_midia FOREIGN KEY (empresa_id, midia_id)
    REFERENCES public.midias_comerciais (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT etiquetas_da_midia_etiqueta FOREIGN KEY (empresa_id, etiqueta_id)
    REFERENCES public.etiquetas (empresa_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE public.etiquetas_da_midia IS 'Quais etiquetas da empresa cada mídia comercial tem.';
COMMENT ON COLUMN public.etiquetas_da_midia.empresa_id IS '[sistema] Empresa (a mesma da mídia e da etiqueta).';
COMMENT ON COLUMN public.etiquetas_da_midia.midia_id IS '[sistema] Mídia.';
COMMENT ON COLUMN public.etiquetas_da_midia.etiqueta_id IS '[sistema] Etiqueta.';

ALTER TABLE public.midias_comerciais ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.midias_comerciais FORCE ROW LEVEL SECURITY;
ALTER TABLE public.itens_da_midia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.itens_da_midia FORCE ROW LEVEL SECURITY;
ALTER TABLE public.etiquetas_da_midia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.etiquetas_da_midia FORCE ROW LEVEL SECURITY;
-- Sem DELETE nas mídias (arquivar é UPDATE).
CREATE POLICY midias_comerciais_ler ON public.midias_comerciais
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY midias_comerciais_criar ON public.midias_comerciais
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY midias_comerciais_mudar ON public.midias_comerciais
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY itens_da_midia_da_empresa_ativa ON public.itens_da_midia
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY etiquetas_da_midia_da_empresa_ativa ON public.etiquetas_da_midia
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A sugestão do agente pode levar uma mídia; aí o texto (a legenda) pode ficar vazio.
ALTER TABLE public.sugestoes_de_resposta
  ADD COLUMN midia_id uuid,
  ADD CONSTRAINT sugestoes_da_midia FOREIGN KEY (empresa_id, midia_id)
    REFERENCES public.midias_comerciais (empresa_id, id) ON DELETE SET NULL (midia_id);
ALTER TABLE public.sugestoes_de_resposta DROP CONSTRAINT sugestoes_de_resposta_texto_check;
ALTER TABLE public.sugestoes_de_resposta ADD CONSTRAINT sugestoes_de_resposta_texto_check
  CHECK (length(texto) <= 4096 AND (midia_id IS NOT NULL OR length(trim(texto)) >= 1));
COMMENT ON COLUMN public.sugestoes_de_resposta.midia_id IS
  '[empresa] A mídia comercial sugerida junto (M9-05); o texto vira a legenda.';

-- As mídias que vencem em até 7 dias e ainda não avisaram (a verificação de cada minuto avisa os administradores).
CREATE FUNCTION public.midias_vencendo() RETURNS TABLE (empresa_id uuid, midia_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT m.empresa_id, m.id FROM public.midias_comerciais m
     WHERE NOT m.arquivada AND m.avisou_vencimento_em IS NULL AND m.valida_ate IS NOT NULL
       AND m.valida_ate BETWEEN current_date AND current_date + 7
  $$;
REVOKE EXECUTE ON FUNCTION public.midias_vencendo() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.midias_vencendo() TO mago_app;

ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa',
  'mencao_em_conversa', 'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo',
  'whatsapp_desvinculado', 'midia_vencendo'));

-- Down Migration

DELETE FROM public.avisos WHERE tipo = 'midia_vencendo';
ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa',
  'mencao_em_conversa', 'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo',
  'whatsapp_desvinculado'));
DROP FUNCTION public.midias_vencendo();
DELETE FROM public.sugestoes_de_resposta WHERE midia_id IS NOT NULL AND length(trim(texto)) = 0;
ALTER TABLE public.sugestoes_de_resposta DROP CONSTRAINT sugestoes_de_resposta_texto_check;
ALTER TABLE public.sugestoes_de_resposta ADD CONSTRAINT sugestoes_de_resposta_texto_check
  CHECK (length(trim(texto)) BETWEEN 1 AND 4096);
ALTER TABLE public.sugestoes_de_resposta DROP CONSTRAINT sugestoes_da_midia;
ALTER TABLE public.sugestoes_de_resposta DROP COLUMN midia_id;
DROP TABLE public.etiquetas_da_midia;
DROP TABLE public.itens_da_midia;
DROP TABLE public.midias_comerciais;
