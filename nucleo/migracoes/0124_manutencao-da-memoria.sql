-- M12-05 (decisão 0124): a manutenção de madrugada da memória e as ligações sem IA, marcadas como indício.
-- 1. empresas: o responsável pela memória, quando a manutenção rodou e até onde os indícios já foram procurados.
-- 2. sugestoes_de_juntar: pares de contatos que parecem a mesma pessoa; quem junta é sempre uma pessoa.
-- 3. fatos_de_contato.importancia: o que mais importa de cada contato, por regras.
-- 4. contatos_de_tarefa e contatos_de_projeto ganham a origem (pessoa ou indício); indicios_tirados guarda o que uma
--    pessoa tirou, para não voltar.
-- 5. avisos aceita achados_da_memoria. Funções SECURITY DEFINER (só ids) acham as empresas para a rotina.
-- Ver docs/banco/decisoes.md, seção 127.

-- Up Migration

ALTER TABLE public.empresas
  ADD COLUMN responsavel_pela_memoria uuid,
  ADD COLUMN manutencao_da_memoria_em date,
  ADD COLUMN indicios_ate timestamptz NOT NULL DEFAULT now(),
  ADD CONSTRAINT empresas_responsavel_pela_memoria FOREIGN KEY (id, responsavel_pela_memoria)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (responsavel_pela_memoria);
COMMENT ON COLUMN public.empresas.responsavel_pela_memoria IS
  '[empresa] Quem recebe os achados da manutenção da memória (M12-05). Sem ninguém, os administradores ativos.';
COMMENT ON COLUMN public.empresas.manutencao_da_memoria_em IS
  '[sistema] O dia (no fuso da empresa) em que a manutenção de madrugada da memória rodou pela última vez.';
COMMENT ON COLUMN public.empresas.indicios_ate IS
  '[sistema] Até quando tarefas, comentários e mensagens já foram lidos para ligar contatos e projetos citados (M12-05).';

CREATE TABLE public.sugestoes_de_juntar (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  contato_a uuid NOT NULL,
  contato_b uuid NOT NULL,
  motivo text NOT NULL CHECK (motivo IN ('identificador', 'nome_e_pista')),
  situacao text NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'juntada', 'descartada')),
  criada_em timestamptz NOT NULL DEFAULT now(),
  decidida_por uuid,
  decidida_em timestamptz,
  CONSTRAINT sugestoes_de_juntar_ordem CHECK (contato_a < contato_b),
  CONSTRAINT sugestoes_de_juntar_par UNIQUE (empresa_id, contato_a, contato_b),
  CONSTRAINT sugestoes_de_juntar_a FOREIGN KEY (empresa_id, contato_a)
    REFERENCES public.contatos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT sugestoes_de_juntar_b FOREIGN KEY (empresa_id, contato_b)
    REFERENCES public.contatos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT sugestoes_de_juntar_quem FOREIGN KEY (empresa_id, decidida_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (decidida_por),
  CONSTRAINT sugestoes_de_juntar_decisao CHECK ((situacao = 'pendente') = (decidida_em IS NULL))
);
CREATE INDEX sugestoes_de_juntar_pendentes ON public.sugestoes_de_juntar (empresa_id) WHERE situacao = 'pendente';
COMMENT ON TABLE public.sugestoes_de_juntar IS
  'Pares de contatos que parecem o mesmo (M12-05, por regras e sem IA). Quem junta é sempre uma pessoa; descartado não volta.';
COMMENT ON COLUMN public.sugestoes_de_juntar.id IS '[sistema] Identificador da sugestão.';
COMMENT ON COLUMN public.sugestoes_de_juntar.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.sugestoes_de_juntar.contato_a IS '[sistema] Um contato do par (o de id menor).';
COMMENT ON COLUMN public.sugestoes_de_juntar.contato_b IS '[sistema] O outro contato do par.';
COMMENT ON COLUMN public.sugestoes_de_juntar.motivo IS
  '[sistema] identificador (e-mail ou telefone igual) ou nome_e_pista (nome quase igual e mais uma pista em comum).';
COMMENT ON COLUMN public.sugestoes_de_juntar.situacao IS '[sistema] pendente, juntada ou descartada.';
COMMENT ON COLUMN public.sugestoes_de_juntar.criada_em IS '[sistema] Quando a manutenção achou o par.';
COMMENT ON COLUMN public.sugestoes_de_juntar.decidida_por IS '[sistema] Quem juntou ou descartou.';
COMMENT ON COLUMN public.sugestoes_de_juntar.decidida_em IS '[sistema] Quando foi decidida.';

ALTER TABLE public.fatos_de_contato
  ADD COLUMN importancia smallint NOT NULL DEFAULT 0 CHECK (importancia BETWEEN 0 AND 100);
COMMENT ON COLUMN public.fatos_de_contato.importancia IS
  '[sistema] O quanto o fato importa (0 a 100), por regras (M12-05): compromisso em aberto, correção da equipe, vezes dito, confiança e se é recente.';

ALTER TABLE public.contatos_de_tarefa
  ADD COLUMN origem text NOT NULL DEFAULT 'pessoa' CHECK (origem IN ('pessoa', 'indicio'));
COMMENT ON COLUMN public.contatos_de_tarefa.origem IS
  '[sistema] pessoa (ligado por alguém) ou indicio (a tarefa ou um comentário cita o nome do contato, M12-05).';
ALTER TABLE public.contatos_de_projeto
  ADD COLUMN origem text NOT NULL DEFAULT 'pessoa' CHECK (origem IN ('pessoa', 'indicio'));
COMMENT ON COLUMN public.contatos_de_projeto.origem IS
  '[sistema] pessoa (ligado por alguém) ou indicio (uma conversa do contato cita o nome do projeto, M12-05).';

CREATE TABLE public.indicios_tirados (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  alvo_tipo text NOT NULL CHECK (alvo_tipo IN ('tarefa', 'projeto')),
  alvo_id uuid NOT NULL,
  contato_id uuid NOT NULL,
  tirado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, alvo_tipo, alvo_id, contato_id),
  CONSTRAINT indicios_tirados_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE public.indicios_tirados IS
  'Ligações por indício que uma pessoa tirou (M12-05): a rotina não volta a criá-las.';
COMMENT ON COLUMN public.indicios_tirados.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.indicios_tirados.alvo_tipo IS '[sistema] tarefa ou projeto.';
COMMENT ON COLUMN public.indicios_tirados.alvo_id IS '[sistema] A tarefa ou o projeto.';
COMMENT ON COLUMN public.indicios_tirados.contato_id IS '[sistema] O contato que foi tirado.';
COMMENT ON COLUMN public.indicios_tirados.tirado_em IS '[sistema] Quando foi tirado.';

ALTER TABLE public.sugestoes_de_juntar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sugestoes_de_juntar FORCE ROW LEVEL SECURITY;
CREATE POLICY sugestoes_de_juntar_da_empresa ON public.sugestoes_de_juntar FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
ALTER TABLE public.indicios_tirados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.indicios_tirados FORCE ROW LEVEL SECURITY;
CREATE POLICY indicios_tirados_da_empresa ON public.indicios_tirados FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- As empresas em que a manutenção de madrugada roda agora: a partir das 3h no fuso dela, uma vez por dia.
CREATE FUNCTION public.empresas_para_a_manutencao(agora timestamptz)
  RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT e.id FROM public.empresas e
     WHERE extract(hour FROM agora AT TIME ZONE e.fuso_horario) >= 3
       AND (e.manutencao_da_memoria_em IS NULL
            OR e.manutencao_da_memoria_em < (agora AT TIME ZONE e.fuso_horario)::date)
  $$;
COMMENT ON FUNCTION public.empresas_para_a_manutencao(timestamptz) IS
  'As empresas em que a manutenção de madrugada da memória roda agora (M12-05): só os ids.';
REVOKE EXECUTE ON FUNCTION public.empresas_para_a_manutencao(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.empresas_para_a_manutencao(timestamptz) TO mago_app;

-- As empresas com tarefa, comentário ou mensagem nova desde a última procura de indícios.
CREATE FUNCTION public.empresas_com_indicios(limite integer)
  RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT e.id FROM public.empresas e
     WHERE EXISTS (SELECT 1 FROM public.tarefas t WHERE t.empresa_id = e.id AND t.criada_em > e.indicios_ate)
        OR EXISTS (SELECT 1 FROM public.comentarios_de_tarefa m WHERE m.empresa_id = e.id AND m.criado_em > e.indicios_ate)
        OR EXISTS (SELECT 1 FROM public.mensagens_com_contatos m
                    WHERE m.empresa_id = e.id AND m.recebida_em > e.indicios_ate AND m.direcao <> 'interna')
     ORDER BY e.indicios_ate
     LIMIT least(greatest(limite, 1), 100)
  $$;
COMMENT ON FUNCTION public.empresas_com_indicios(integer) IS
  'As empresas com tarefa, comentário ou mensagem nova para procurar contatos e projetos citados (M12-05): só os ids.';
REVOKE EXECUTE ON FUNCTION public.empresas_com_indicios(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.empresas_com_indicios(integer) TO mago_app;

-- avisos aceita achados_da_memoria (o relatório da manutenção, só nas noites em que achou algo).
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

-- Down Migration

DELETE FROM public.avisos WHERE tipo = 'achados_da_memoria';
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
  'memoria_para_aprovar', 'resumo_da_memoria'));
DROP FUNCTION public.empresas_com_indicios(integer);
DROP FUNCTION public.empresas_para_a_manutencao(timestamptz);
DROP TABLE public.indicios_tirados;
ALTER TABLE public.contatos_de_projeto DROP COLUMN origem;
ALTER TABLE public.contatos_de_tarefa DROP COLUMN origem;
ALTER TABLE public.fatos_de_contato DROP COLUMN importancia;
DROP TABLE public.sugestoes_de_juntar;
ALTER TABLE public.empresas
  DROP CONSTRAINT empresas_responsavel_pela_memoria,
  DROP COLUMN indicios_ate,
  DROP COLUMN manutencao_da_memoria_em,
  DROP COLUMN responsavel_pela_memoria;
