-- M9-06: agente SDR (decisão 0074). O perfil de cliente ideal da empresa, a nota do lead no negócio, a reunião e a
-- nota na linha do tempo, o motivo de passagem "lead qualificado", o agente que nasceu do modelo pronto "SDR" e o
-- aviso de lead quente. Contrato em contratos/src/vendas/sdr.ts. Explicado em docs/banco/decisoes.md, seção 75.

-- Up Migration

CREATE TABLE public.perfis_de_cliente_ideal (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas (id) ON DELETE CASCADE,
  texto text NOT NULL DEFAULT '' CHECK (length(texto) <= 4000),
  segmentos text[] NOT NULL DEFAULT '{}' CHECK (cardinality(segmentos) <= 20),
  portes text[] NOT NULL DEFAULT '{}'
    CHECK (portes <@ ARRAY['pessoa_fisica', 'mei', 'pequena', 'media', 'grande']::text[]),
  regioes text[] NOT NULL DEFAULT '{}' CHECK (cardinality(regioes) <= 30),
  orcamento_minimo_centavos bigint CHECK (orcamento_minimo_centavos BETWEEN 0 AND 100000000000),
  vendedor_padrao_id uuid,
  duracao_da_reuniao smallint NOT NULL DEFAULT 30 CHECK (duracao_da_reuniao IN (30, 45, 60)),
  atualizado_por uuid,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT perfis_de_cliente_ideal_vendedor FOREIGN KEY (empresa_id, vendedor_padrao_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (vendedor_padrao_id),
  CONSTRAINT perfis_de_cliente_ideal_autor FOREIGN KEY (empresa_id, atualizado_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (atualizado_por)
);
COMMENT ON TABLE public.perfis_de_cliente_ideal IS
  'O perfil de cliente ideal de cada empresa (um por empresa): o que o agente SDR lê para dar a nota do lead.';
COMMENT ON COLUMN public.perfis_de_cliente_ideal.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.perfis_de_cliente_ideal.texto IS '[empresa] Quem é o cliente ideal, em palavras.';
COMMENT ON COLUMN public.perfis_de_cliente_ideal.segmentos IS '[empresa] Segmentos do cliente ideal (ex.: clínicas).';
COMMENT ON COLUMN public.perfis_de_cliente_ideal.portes IS '[empresa] Portes do cliente ideal (pessoa física, MEI, pequena, média, grande).';
COMMENT ON COLUMN public.perfis_de_cliente_ideal.regioes IS '[empresa] Cidades ou estados do cliente ideal.';
COMMENT ON COLUMN public.perfis_de_cliente_ideal.orcamento_minimo_centavos IS '[empresa] Orçamento mínimo, em centavos.';
COMMENT ON COLUMN public.perfis_de_cliente_ideal.vendedor_padrao_id IS
  '[empresa] Quem recebe as reuniões e os leads quentes quando o negócio ainda não tem responsável.';
COMMENT ON COLUMN public.perfis_de_cliente_ideal.duracao_da_reuniao IS '[empresa] Duração da reunião, em minutos (30, 45 ou 60).';
COMMENT ON COLUMN public.perfis_de_cliente_ideal.atualizado_por IS '[sistema] Quem salvou por último.';
COMMENT ON COLUMN public.perfis_de_cliente_ideal.atualizado_em IS '[sistema] Quando foi salvo por último.';
ALTER TABLE public.perfis_de_cliente_ideal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perfis_de_cliente_ideal FORCE ROW LEVEL SECURITY;
CREATE POLICY perfis_de_cliente_ideal_da_empresa_ativa ON public.perfis_de_cliente_ideal
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A nota do lead, no negócio (a linha do tempo guarda cada nota).
ALTER TABLE public.negocios
  ADD COLUMN nota smallint CHECK (nota BETWEEN 0 AND 100),
  ADD COLUMN motivo_da_nota text CHECK (length(motivo_da_nota) BETWEEN 1 AND 500),
  ADD COLUMN nota_em timestamptz,
  ADD CONSTRAINT negocios_nota_completa CHECK (
    (nota IS NULL) = (motivo_da_nota IS NULL) AND (nota IS NULL) = (nota_em IS NULL));
COMMENT ON COLUMN public.negocios.nota IS '[empresa] Nota do lead, de 0 a 100 (70 para cima: lead quente).';
COMMENT ON COLUMN public.negocios.motivo_da_nota IS '[empresa] Por que essa nota, em uma ou duas frases.';
COMMENT ON COLUMN public.negocios.nota_em IS '[sistema] Quando a nota foi dada.';
CREATE INDEX negocios_quentes ON public.negocios (empresa_id, nota) WHERE situacao = 'aberto' AND nota IS NOT NULL;

ALTER TABLE public.acontecimentos_de_negocio DROP CONSTRAINT acontecimentos_de_negocio_tipo_check,
  ADD CONSTRAINT acontecimentos_de_negocio_tipo_check
    CHECK (tipo IN ('criou', 'mudou', 'moveu', 'ganhou', 'perdeu', 'reabriu', 'avaliou', 'marcou_reuniao'));
COMMENT ON TABLE public.acontecimentos_de_negocio IS
  'A linha do tempo de cada negócio: criou, mudou, moveu, ganhou, perdeu, reabriu, avaliou (nota) e marcou reunião.';

ALTER TABLE public.conversas_com_contatos DROP CONSTRAINT conversas_com_contatos_motivo_da_passagem_check,
  ADD CONSTRAINT conversas_com_contatos_motivo_da_passagem_check CHECK (motivo_da_passagem IN (
    'pediu_pessoa', 'irritado', 'repetiu', 'em_circulos', 'nao_soube', 'assunto_do_canal', 'lead_qualificado'));

-- O agente que nasceu de um modelo pronto (o SDR): um por empresa, fora os desligados.
ALTER TABLE public.agentes
  ADD COLUMN modelo_pronto text CHECK (modelo_pronto IN ('sdr')),
  ADD CONSTRAINT agentes_modelo_pronto_do_atendimento CHECK (modelo_pronto IS NULL OR papel = 'atendimento');
COMMENT ON COLUMN public.agentes.modelo_pronto IS
  '[sistema] De que modelo pronto o agente nasceu (sdr, M9-06); vazio nos outros, inclusive no Atendimento.';
CREATE UNIQUE INDEX agentes_um_por_modelo_pronto ON public.agentes (empresa_id, modelo_pronto)
  WHERE modelo_pronto IS NOT NULL AND situacao <> 'desligado';

ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa',
  'mencao_em_conversa', 'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo',
  'whatsapp_desvinculado', 'midia_vencendo', 'lead_quente'));

-- Down Migration

DELETE FROM public.avisos WHERE tipo = 'lead_quente';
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
DROP INDEX public.agentes_um_por_modelo_pronto;
ALTER TABLE public.agentes DROP CONSTRAINT agentes_modelo_pronto_do_atendimento, DROP COLUMN modelo_pronto;
UPDATE public.conversas_com_contatos SET motivo_da_passagem = 'nao_soube' WHERE motivo_da_passagem = 'lead_qualificado';
ALTER TABLE public.conversas_com_contatos DROP CONSTRAINT conversas_com_contatos_motivo_da_passagem_check,
  ADD CONSTRAINT conversas_com_contatos_motivo_da_passagem_check CHECK (motivo_da_passagem IN (
    'pediu_pessoa', 'irritado', 'repetiu', 'em_circulos', 'nao_soube', 'assunto_do_canal'));
-- A linha do tempo só acrescenta: na volta, as notas e as reuniões saem dela (o papel do dono pode apagar).
DELETE FROM public.acontecimentos_de_negocio WHERE tipo IN ('avaliou', 'marcou_reuniao');
ALTER TABLE public.acontecimentos_de_negocio DROP CONSTRAINT acontecimentos_de_negocio_tipo_check,
  ADD CONSTRAINT acontecimentos_de_negocio_tipo_check
    CHECK (tipo IN ('criou', 'mudou', 'moveu', 'ganhou', 'perdeu', 'reabriu'));
COMMENT ON TABLE public.acontecimentos_de_negocio IS 'A linha do tempo de cada negócio: criou, mudou, moveu, ganhou, perdeu, reabriu.';
DROP INDEX public.negocios_quentes;
ALTER TABLE public.negocios DROP CONSTRAINT negocios_nota_completa,
  DROP COLUMN nota_em, DROP COLUMN motivo_da_nota, DROP COLUMN nota;
DROP TABLE public.perfis_de_cliente_ideal;
