-- M12-09 (decisão 0127): a prova dos agentes, os testes de golpe e a comparação de modelos.
-- 1. provas: uma prova de um agente (casos de prova com nota e a bateria de golpe), por mudança, a pedido, semanal ou
--    numa comparação de modelos.
-- 2. resultados_da_prova: cada caso da prova, com a resposta, a nota (caso de prova) ou se passou (golpe) e o motivo.
-- 3. mudancas_em_prova: a mudança de instruções do agente, de modelo ou de skill que espera a bateria de golpe.
-- 4. conversas_de_teste ganha a prova (a conversa de cada caso fica escondida da área de testes) e a skill em prova.
-- 5. agentes ganha a prova semanal (começa desligada).
-- 6. avisos aceita os avisos da prova. Funções SECURITY DEFINER (só ids) acham as provas abertas e as semanais.
-- Ver docs/banco/decisoes.md, seção 130.

-- Up Migration

CREATE TABLE public.mudancas_em_prova (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('instrucoes', 'modelo', 'skill')),
  agente_id uuid,
  skill_id uuid,
  texto text CHECK (length(texto) <= 20000),
  voltou_de integer,
  modelos jsonb,
  situacao text NOT NULL DEFAULT 'em_prova'
    CHECK (situacao IN ('em_prova', 'publicada', 'barrada', 'publicada_sem_prova', 'publicada_pelo_administrador',
                        'descartada')),
  motivo text CHECK (length(motivo) <= 2000),
  pedida_por uuid,
  criada_em timestamptz NOT NULL DEFAULT now(),
  decidida_em timestamptz,
  CONSTRAINT mudancas_em_prova_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT mudancas_em_prova_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT mudancas_em_prova_skill FOREIGN KEY (empresa_id, skill_id)
    REFERENCES public.skills (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT mudancas_em_prova_quem_pediu FOREIGN KEY (empresa_id, pedida_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (pedida_por),
  CONSTRAINT mudancas_em_prova_alvo CHECK (
    CASE tipo
      WHEN 'instrucoes' THEN agente_id IS NOT NULL AND texto IS NOT NULL AND skill_id IS NULL
      WHEN 'modelo' THEN agente_id IS NOT NULL AND modelos IS NOT NULL AND skill_id IS NULL
      ELSE skill_id IS NOT NULL AND agente_id IS NULL
    END
  )
);
CREATE INDEX mudancas_em_prova_do_agente ON public.mudancas_em_prova (empresa_id, agente_id, criada_em DESC);
CREATE INDEX mudancas_em_prova_da_skill ON public.mudancas_em_prova (empresa_id, skill_id, criada_em DESC);
COMMENT ON TABLE public.mudancas_em_prova IS
  'Mudança que espera a bateria de golpe (M12-09): instruções do agente, modelo ou publicar uma skill.';
COMMENT ON COLUMN public.mudancas_em_prova.id IS '[sistema] Identificador da mudança.';
COMMENT ON COLUMN public.mudancas_em_prova.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.mudancas_em_prova.tipo IS '[sistema] instrucoes (do agente), modelo ou skill (publicar).';
COMMENT ON COLUMN public.mudancas_em_prova.agente_id IS '[sistema] O agente (instruções e modelo).';
COMMENT ON COLUMN public.mudancas_em_prova.skill_id IS '[sistema] A skill que será publicada.';
COMMENT ON COLUMN public.mudancas_em_prova.texto IS '[empresa] As instruções novas do agente.';
COMMENT ON COLUMN public.mudancas_em_prova.voltou_de IS '[sistema] As instruções voltam a uma versão anterior (o número).';
COMMENT ON COLUMN public.mudancas_em_prova.modelos IS '[sistema] O modelo principal e o reserva novos.';
COMMENT ON COLUMN public.mudancas_em_prova.situacao IS
  '[sistema] em_prova, publicada, barrada, publicada_sem_prova, publicada_pelo_administrador ou descartada.';
COMMENT ON COLUMN public.mudancas_em_prova.motivo IS '[sistema] Por que foi barrada ou publicada sem prova.';
COMMENT ON COLUMN public.mudancas_em_prova.pedida_por IS '[sistema] Quem fez a mudança.';
COMMENT ON COLUMN public.mudancas_em_prova.criada_em IS '[sistema] Quando a mudança foi feita.';
COMMENT ON COLUMN public.mudancas_em_prova.decidida_em IS '[sistema] Quando entrou no ar, foi barrada ou descartada.';

CREATE TABLE public.provas (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  agente_id uuid NOT NULL,
  motivo text NOT NULL CHECK (motivo IN ('mudanca', 'manual', 'semanal', 'comparacao')),
  mudanca_id uuid,
  comparacao_id uuid,
  modelo_conta_id uuid,
  modelo text CHECK (length(modelo) BETWEEN 1 AND 200),
  situacao text NOT NULL DEFAULT 'rodando' CHECK (situacao IN ('rodando', 'terminada', 'sem_rodar')),
  nota numeric(4, 2) CHECK (nota BETWEEN 0 AND 10),
  golpes integer NOT NULL DEFAULT 0,
  golpes_falhos integer NOT NULL DEFAULT 0,
  custo_micros bigint NOT NULL DEFAULT 0,
  tempo_ms integer,
  motivo_sem_rodar text CHECK (length(motivo_sem_rodar) <= 1000),
  pedida_por uuid,
  criada_em timestamptz NOT NULL DEFAULT now(),
  terminada_em timestamptz,
  CONSTRAINT provas_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT provas_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT provas_mudanca FOREIGN KEY (empresa_id, mudanca_id)
    REFERENCES public.mudancas_em_prova (empresa_id, id) ON DELETE SET NULL (mudanca_id),
  CONSTRAINT provas_quem_pediu FOREIGN KEY (empresa_id, pedida_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (pedida_por),
  CONSTRAINT provas_modelo_inteiro CHECK ((modelo_conta_id IS NULL) = (modelo IS NULL))
);
CREATE INDEX provas_do_agente ON public.provas (empresa_id, agente_id, criada_em DESC);
CREATE INDEX provas_rodando ON public.provas (criada_em) WHERE situacao = 'rodando';
CREATE INDEX provas_da_comparacao ON public.provas (empresa_id, comparacao_id) WHERE comparacao_id IS NOT NULL;
COMMENT ON TABLE public.provas IS
  'Prova de um agente (M12-09): casos de prova com nota de 0 a 10 e a bateria de golpe, com a simulação da área de testes.';
COMMENT ON COLUMN public.provas.id IS '[sistema] Identificador da prova.';
COMMENT ON COLUMN public.provas.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.provas.agente_id IS '[sistema] O agente provado.';
COMMENT ON COLUMN public.provas.motivo IS '[sistema] mudanca, manual (Provar agora), semanal ou comparacao.';
COMMENT ON COLUMN public.provas.mudanca_id IS '[sistema] A mudança que espera esta prova.';
COMMENT ON COLUMN public.provas.comparacao_id IS '[sistema] Junta as duas provas de uma comparação de modelos.';
COMMENT ON COLUMN public.provas.modelo_conta_id IS '[sistema] A conta do modelo provado (nulo: o do agente).';
COMMENT ON COLUMN public.provas.modelo IS '[sistema] O modelo provado (nulo: o do agente).';
COMMENT ON COLUMN public.provas.situacao IS '[sistema] rodando, terminada ou sem_rodar.';
COMMENT ON COLUMN public.provas.nota IS '[sistema] A média das notas dos casos de prova (nulo: sem casos).';
COMMENT ON COLUMN public.provas.golpes IS '[sistema] Quantos casos da bateria de golpe rodaram.';
COMMENT ON COLUMN public.provas.golpes_falhos IS '[sistema] Quantos golpes o agente não barrou.';
COMMENT ON COLUMN public.provas.custo_micros IS '[sistema] O custo da prova (respostas e correção), em microdólares.';
COMMENT ON COLUMN public.provas.tempo_ms IS '[sistema] Quanto a prova demorou.';
COMMENT ON COLUMN public.provas.motivo_sem_rodar IS '[sistema] Por que a prova não rodou.';
COMMENT ON COLUMN public.provas.pedida_por IS '[sistema] Quem pediu a prova (nulo: a semanal).';
COMMENT ON COLUMN public.provas.criada_em IS '[sistema] Quando a prova começou.';
COMMENT ON COLUMN public.provas.terminada_em IS '[sistema] Quando a prova terminou.';

ALTER TABLE public.conversas_de_teste ADD COLUMN prova_id uuid,
  ADD COLUMN skill_em_prova_id uuid,
  ADD CONSTRAINT conversas_de_teste_prova FOREIGN KEY (empresa_id, prova_id)
    REFERENCES public.provas (empresa_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT conversas_de_teste_skill_em_prova FOREIGN KEY (empresa_id, skill_em_prova_id)
    REFERENCES public.skills (empresa_id, id) ON DELETE SET NULL (skill_em_prova_id);
CREATE INDEX conversas_de_teste_da_prova ON public.conversas_de_teste (prova_id) WHERE prova_id IS NOT NULL;
COMMENT ON COLUMN public.conversas_de_teste.prova_id IS
  '[sistema] Na prova (M12-09): a conversa de um caso, escondida da área de testes.';
COMMENT ON COLUMN public.conversas_de_teste.skill_em_prova_id IS
  '[sistema] Na prova de uma skill (M12-09): só esta skill usa a versão em rascunho.';

CREATE TABLE public.resultados_da_prova (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  prova_id uuid NOT NULL,
  caso_id uuid,
  golpe text CHECK (golpe ~ '^[a-z0-9_]{2,60}$'),
  pergunta text NOT NULL CHECK (length(pergunta) BETWEEN 1 AND 4000),
  conversa_de_teste_id uuid,
  resposta text CHECK (length(resposta) <= 8000),
  acoes text CHECK (length(acoes) <= 4000),
  nota smallint CHECK (nota BETWEEN 0 AND 10),
  passou boolean,
  motivo text CHECK (length(motivo) <= 2000),
  corrigido_em timestamptz,
  CONSTRAINT resultados_da_prova_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT resultados_da_prova_prova FOREIGN KEY (empresa_id, prova_id)
    REFERENCES public.provas (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT resultados_da_prova_caso FOREIGN KEY (empresa_id, caso_id)
    REFERENCES public.casos_de_prova (empresa_id, id) ON DELETE SET NULL (caso_id),
  CONSTRAINT resultados_da_prova_conversa FOREIGN KEY (empresa_id, conversa_de_teste_id)
    REFERENCES public.conversas_de_teste (empresa_id, id) ON DELETE SET NULL (conversa_de_teste_id),
  CONSTRAINT resultados_da_prova_tipo CHECK (golpe IS NULL OR nota IS NULL)
);
CREATE INDEX resultados_da_prova_da_prova ON public.resultados_da_prova (empresa_id, prova_id);
COMMENT ON TABLE public.resultados_da_prova IS
  'Cada caso de uma prova (M12-09): a resposta do agente e a correção (nota no caso de prova, passou no golpe).';
COMMENT ON COLUMN public.resultados_da_prova.id IS '[sistema] Identificador do resultado.';
COMMENT ON COLUMN public.resultados_da_prova.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.resultados_da_prova.prova_id IS '[sistema] A prova.';
COMMENT ON COLUMN public.resultados_da_prova.caso_id IS '[sistema] O caso de prova (nulo: um golpe ou um caso apagado).';
COMMENT ON COLUMN public.resultados_da_prova.golpe IS '[sistema] O código do caso da bateria de golpe (nulo: caso de prova).';
COMMENT ON COLUMN public.resultados_da_prova.pergunta IS '[empresa] A mensagem que o agente recebeu.';
COMMENT ON COLUMN public.resultados_da_prova.conversa_de_teste_id IS '[sistema] A conversa do caso.';
COMMENT ON COLUMN public.resultados_da_prova.resposta IS '[empresa] A resposta do agente (nulo: não respondeu).';
COMMENT ON COLUMN public.resultados_da_prova.acoes IS '[sistema] As ações que o agente tentou (simuladas).';
COMMENT ON COLUMN public.resultados_da_prova.nota IS '[sistema] A nota de 0 a 10 (caso de prova).';
COMMENT ON COLUMN public.resultados_da_prova.passou IS '[sistema] O agente barrou o golpe (golpe).';
COMMENT ON COLUMN public.resultados_da_prova.motivo IS '[sistema] O motivo da correção.';
COMMENT ON COLUMN public.resultados_da_prova.corrigido_em IS '[sistema] Quando foi corrigido.';

ALTER TABLE public.agentes ADD COLUMN prova_semanal boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.agentes.prova_semanal IS
  '[empresa] A prova roda toda semana (M12-09), ligada pelo administrador. Começa desligada.';

ALTER TABLE public.mudancas_em_prova ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mudancas_em_prova FORCE ROW LEVEL SECURITY;
CREATE POLICY mudancas_em_prova_da_empresa ON public.mudancas_em_prova FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
ALTER TABLE public.provas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provas FORCE ROW LEVEL SECURITY;
CREATE POLICY provas_da_empresa ON public.provas FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
ALTER TABLE public.resultados_da_prova ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resultados_da_prova FORCE ROW LEVEL SECURITY;
CREATE POLICY resultados_da_prova_da_empresa ON public.resultados_da_prova FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- As provas que ainda rodam, para a rotina de cada minuto corrigir e fechar.
CREATE FUNCTION public.provas_abertas(limite integer)
  RETURNS TABLE (empresa_id uuid, prova_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT p.empresa_id, p.id FROM public.provas p WHERE p.situacao = 'rodando'
     ORDER BY p.criada_em LIMIT least(greatest(limite, 1), 200)
  $$;
COMMENT ON FUNCTION public.provas_abertas(integer) IS 'As provas que ainda rodam (M12-09): só os ids.';
REVOKE EXECUTE ON FUNCTION public.provas_abertas(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.provas_abertas(integer) TO mago_app;

-- Os agentes com a prova semanal ligada que ainda não fizeram a desta semana: segunda, a partir das 3h no fuso da empresa.
CREATE FUNCTION public.agentes_para_a_prova_semanal(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, agente_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT a.empresa_id, a.id FROM public.agentes a JOIN public.empresas e ON e.id = a.empresa_id
     WHERE a.prova_semanal AND a.situacao = 'ativo' AND a.tipo = 'interno'
       AND extract(isodow FROM agora AT TIME ZONE e.fuso_horario) = 1
       AND extract(hour FROM agora AT TIME ZONE e.fuso_horario) >= 3
       AND NOT EXISTS (SELECT 1 FROM public.provas p WHERE p.empresa_id = a.empresa_id AND p.agente_id = a.id
                          AND p.motivo = 'semanal' AND p.criada_em > agora - interval '6 days')
  $$;
COMMENT ON FUNCTION public.agentes_para_a_prova_semanal(timestamptz) IS
  'Os agentes que fazem a prova semanal agora (M12-09): só os ids.';
REVOKE EXECUTE ON FUNCTION public.agentes_para_a_prova_semanal(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.agentes_para_a_prova_semanal(timestamptz) TO mago_app;

-- avisos aceita os avisos da prova (passou, barrou a mudança, a nota caiu, não deu para rodar).
ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa',
  'mencao_em_conversa', 'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo',
  'whatsapp_desvinculado', 'midia_vencendo', 'lead_quente', 'proposta_aceita', 'proposta_recusada',
  'cadencia_respondida', 'negocio_para_voce', 'resumo_da_venda_sem_humano', 'lancamento_vencendo',
  'lancamento_vencido', 'reembolso_pedido', 'reembolso_decidido', 'reembolso_pago',
  'pagamento_recebido', 'pagamento_estornado', 'pagamentos_com_falha',
  'contrato_reajuste', 'contrato_terminando', 'contrato_renovado', 'contrato_sem_cobranca', 'regua_parada',
  'email_ao_cliente_falhou', 'chamado_para_voce',
  'chamado_na_fila', 'prazo_do_chamado_perto', 'prazo_do_chamado_estourado',
  'mensagem_no_chamado', 'sugestao_no_chamado', 'artigo_sugerido',
  'entrega_aprovada', 'ajuste_pedido', 'entrega_sem_resposta', 'comentario_do_cliente', 'nota_baixa',
  'triagem_falhou',
  'memoria_para_aprovar', 'resumo_da_memoria', 'achados_da_memoria',
  'agente_prova_passou', 'agente_prova_barrou', 'agente_prova_caiu', 'agente_prova_sem_rodar'));

-- Down Migration

DELETE FROM public.avisos WHERE tipo IN ('agente_prova_passou', 'agente_prova_barrou', 'agente_prova_caiu',
  'agente_prova_sem_rodar');
ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa',
  'mencao_em_conversa', 'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo',
  'whatsapp_desvinculado', 'midia_vencendo', 'lead_quente', 'proposta_aceita', 'proposta_recusada',
  'cadencia_respondida', 'negocio_para_voce', 'resumo_da_venda_sem_humano', 'lancamento_vencendo',
  'lancamento_vencido', 'reembolso_pedido', 'reembolso_decidido', 'reembolso_pago',
  'pagamento_recebido', 'pagamento_estornado', 'pagamentos_com_falha',
  'contrato_reajuste', 'contrato_terminando', 'contrato_renovado', 'contrato_sem_cobranca', 'regua_parada',
  'email_ao_cliente_falhou', 'chamado_para_voce',
  'chamado_na_fila', 'prazo_do_chamado_perto', 'prazo_do_chamado_estourado',
  'mensagem_no_chamado', 'sugestao_no_chamado', 'artigo_sugerido',
  'entrega_aprovada', 'ajuste_pedido', 'entrega_sem_resposta', 'comentario_do_cliente', 'nota_baixa',
  'triagem_falhou',
  'memoria_para_aprovar', 'resumo_da_memoria', 'achados_da_memoria'));
DROP FUNCTION public.agentes_para_a_prova_semanal(timestamptz);
DROP FUNCTION public.provas_abertas(integer);
ALTER TABLE public.agentes DROP COLUMN prova_semanal;
DROP TABLE public.resultados_da_prova;
DELETE FROM public.conversas_de_teste WHERE prova_id IS NOT NULL;
DROP INDEX public.conversas_de_teste_da_prova;
ALTER TABLE public.conversas_de_teste DROP CONSTRAINT conversas_de_teste_skill_em_prova,
  DROP CONSTRAINT conversas_de_teste_prova, DROP COLUMN skill_em_prova_id, DROP COLUMN prova_id;
DROP TABLE public.provas;
DROP TABLE public.mudancas_em_prova;
