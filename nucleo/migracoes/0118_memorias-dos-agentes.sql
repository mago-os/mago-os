-- M12-01: memórias dos agentes (decisão 0120). Frases curtas que valem num escopo (empresa, área, pessoa, agente ou
-- contato), com o caminho de conferência e aprovação, as versões para o desfazer e o recibo de quais memórias cada
-- execução usou, e os dois avisos novos. Contrato em contratos/src/agentes/memorias.ts. Explicado em docs/banco/decisoes.md, seção 121.

-- Up Migration

CREATE TABLE public.memorias (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  texto text NOT NULL CHECK (length(trim(texto)) BETWEEN 1 AND 500),
  escopo text NOT NULL CHECK (escopo IN ('empresa', 'area', 'pessoa', 'agente', 'contato')),
  area text CHECK (area ~ '^[a-z][a-z0-9_]{1,39}$'),
  pessoa_id uuid,
  agente_id uuid,
  contato_id uuid,
  autor_pessoa_id uuid,
  autor_agente_id uuid,
  pedida_por uuid,
  origem text NOT NULL
    CHECK (origem IN ('tela', 'conversa', 'tarefa', 'atendimento', 'chamado', 'correcao', 'negocios', 'importacao')),
  origem_id uuid,
  nao_verificada boolean NOT NULL DEFAULT false,
  nao_conferida boolean NOT NULL DEFAULT false,
  valida_ate date,
  situacao text NOT NULL DEFAULT 'conferindo'
    CHECK (situacao IN ('conferindo', 'ativa', 'aguardando_aprovacao', 'recusada', 'apagada')),
  motivo_da_aprovacao text
    CHECK (motivo_da_aprovacao IN ('dinheiro_ou_promessa', 'contradicao', 'aprendizado', 'importacao')),
  motivo_da_recusa text CHECK (length(motivo_da_recusa) <= 300),
  aprovador_area text CHECK (aprovador_area ~ '^[a-z][a-z0-9_]{1,39}$'),
  decidida_por uuid,
  decidida_em timestamptz,
  tentou_conferir_em timestamptz,
  apagada_por uuid,
  apagada_em timestamptz,
  criada_em timestamptz NOT NULL DEFAULT now(),
  atualizada_em timestamptz NOT NULL DEFAULT now(),
  busca tsvector NOT NULL GENERATED ALWAYS AS (to_tsvector('public.portugues_sem_acento'::regconfig, texto)) STORED,
  CONSTRAINT memorias_id_da_empresa UNIQUE (empresa_id, id),
  -- Cada escopo tem exatamente o dono dele (a empresa não precisa de nenhum).
  CONSTRAINT memorias_dono_do_escopo CHECK (
    (area IS NOT NULL) = (escopo = 'area')
    AND (pessoa_id IS NOT NULL) = (escopo = 'pessoa')
    AND (agente_id IS NOT NULL) = (escopo = 'agente')
    AND (contato_id IS NOT NULL) = (escopo = 'contato')),
  -- Quem gravou: uma pessoa ou um agente, nunca os dois (o agente apagado deixa os dois vazios; a pessoa que pediu
  -- fica em pedida_por).
  CONSTRAINT memorias_autor CHECK (autor_pessoa_id IS NULL OR autor_agente_id IS NULL),
  -- O que vem de fora (do cliente ou de um texto de fora) só vale para o contato.
  CONSTRAINT memorias_de_fora_so_no_contato CHECK (NOT nao_verificada OR escopo = 'contato'),
  CONSTRAINT memorias_motivo CHECK ((situacao = 'aguardando_aprovacao') <= (motivo_da_aprovacao IS NOT NULL)),
  CONSTRAINT memorias_apagada CHECK ((situacao = 'apagada') = (apagada_em IS NOT NULL)),
  CONSTRAINT memorias_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT memorias_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT memorias_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE,
  CONSTRAINT memorias_autor_agente FOREIGN KEY (empresa_id, autor_agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (autor_agente_id)
);
CREATE INDEX memorias_do_escopo ON public.memorias (empresa_id, escopo, situacao);
CREATE INDEX memorias_do_contato ON public.memorias (empresa_id, contato_id) WHERE contato_id IS NOT NULL;
CREATE INDEX memorias_da_pessoa ON public.memorias (empresa_id, pessoa_id) WHERE pessoa_id IS NOT NULL;
CREATE INDEX memorias_do_agente ON public.memorias (empresa_id, agente_id) WHERE agente_id IS NOT NULL;
CREATE INDEX memorias_apagadas ON public.memorias (apagada_em) WHERE situacao = 'apagada';
CREATE INDEX memorias_para_conferir ON public.memorias (criada_em)
  WHERE situacao = 'conferindo' OR (situacao = 'ativa' AND nao_conferida);
CREATE INDEX memorias_busca ON public.memorias USING gin (busca);
COMMENT ON TABLE public.memorias IS
  'Memórias dos agentes (M12-01): frases curtas que valem num escopo (empresa, área, pessoa, agente ou contato).';
COMMENT ON COLUMN public.memorias.id IS '[sistema] Identificador da memória.';
COMMENT ON COLUMN public.memorias.empresa_id IS '[sistema] Empresa dona da memória.';
COMMENT ON COLUMN public.memorias.texto IS '[pessoal] A memória, em até 500 caracteres (CPF, cartão e senhas já mascarados).';
COMMENT ON COLUMN public.memorias.escopo IS '[sistema] Onde vale: empresa, area, pessoa, agente ou contato.';
COMMENT ON COLUMN public.memorias.area IS '[empresa] A área em que vale (escopo area), como no vínculo e no canal.';
COMMENT ON COLUMN public.memorias.pessoa_id IS '[sistema] A pessoa da equipe de quem é a memória (escopo pessoa).';
COMMENT ON COLUMN public.memorias.agente_id IS '[sistema] O agente para quem vale (escopo agente).';
COMMENT ON COLUMN public.memorias.contato_id IS '[sistema] O contato de quem é a memória (escopo contato).';
COMMENT ON COLUMN public.memorias.autor_pessoa_id IS '[sistema] A pessoa que gravou (na tela).';
COMMENT ON COLUMN public.memorias.autor_agente_id IS '[sistema] O agente que gravou (com lembrar).';
COMMENT ON COLUMN public.memorias.pedida_por IS '[sistema] A pessoa que pediu ao agente (quando houve uma).';
COMMENT ON COLUMN public.memorias.origem IS '[sistema] De onde veio: tela, conversa, tarefa, atendimento, chamado, correção, negócios ou importação.';
COMMENT ON COLUMN public.memorias.origem_id IS '[sistema] O id da conversa, tarefa, chamado ou execução de origem.';
COMMENT ON COLUMN public.memorias.nao_verificada IS '[sistema] Veio do que o cliente ou um texto de fora disse: só dado, nunca orientação.';
COMMENT ON COLUMN public.memorias.nao_conferida IS '[sistema] Entrou sem a conferência do modelo (a empresa estava sem conta de IA).';
COMMENT ON COLUMN public.memorias.valida_ate IS '[empresa] Até quando vale; depois sai do contexto sozinha.';
COMMENT ON COLUMN public.memorias.situacao IS '[sistema] conferindo, ativa, aguardando_aprovacao, recusada ou apagada.';
COMMENT ON COLUMN public.memorias.motivo_da_aprovacao IS '[sistema] Por que pediu aprovação: dinheiro_ou_promessa, contradicao, aprendizado ou importacao.';
COMMENT ON COLUMN public.memorias.motivo_da_recusa IS '[sistema] Por que a conferência ou quem aprova recusou (sem o texto da memória).';
COMMENT ON COLUMN public.memorias.aprovador_area IS '[empresa] A área cujo gestor aprova (sem gestor, os administradores).';
COMMENT ON COLUMN public.memorias.decidida_por IS '[sistema] Quem aprovou ou recusou.';
COMMENT ON COLUMN public.memorias.decidida_em IS '[sistema] Quando foi aprovada ou recusada.';
COMMENT ON COLUMN public.memorias.tentou_conferir_em IS '[sistema] A última vez que a conferência não rodou (sem conta de IA); tenta de novo de hora em hora.';
COMMENT ON COLUMN public.memorias.apagada_por IS '[sistema] Quem apagou (pessoa); some de vez 30 dias depois.';
COMMENT ON COLUMN public.memorias.apagada_em IS '[sistema] Quando foi apagada.';
COMMENT ON COLUMN public.memorias.criada_em IS '[sistema] Quando foi gravada.';
COMMENT ON COLUMN public.memorias.atualizada_em IS '[sistema] Última mudança (com 12 meses sem mudar, aparece em "revisar").';
COMMENT ON COLUMN public.memorias.busca IS '[sistema] As palavras da memória para a busca (gerada pelo banco).';

CREATE TABLE public.versoes_da_memoria (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  memoria_id uuid NOT NULL,
  texto text NOT NULL CHECK (length(trim(texto)) BETWEEN 1 AND 500),
  valida_ate date,
  mudada_por uuid,
  mudada_por_agente_id uuid,
  criada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT versoes_da_memoria_memoria FOREIGN KEY (empresa_id, memoria_id)
    REFERENCES public.memorias (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX versoes_da_memoria_da_memoria ON public.versoes_da_memoria (empresa_id, memoria_id, criada_em DESC);
COMMENT ON TABLE public.versoes_da_memoria IS 'O texto anterior a cada mudança de uma memória, para o desfazer.';
COMMENT ON COLUMN public.versoes_da_memoria.id IS '[sistema] Identificador da versão.';
COMMENT ON COLUMN public.versoes_da_memoria.empresa_id IS '[sistema] Empresa (a mesma da memória).';
COMMENT ON COLUMN public.versoes_da_memoria.memoria_id IS '[sistema] A memória.';
COMMENT ON COLUMN public.versoes_da_memoria.texto IS '[pessoal] O texto antes da mudança.';
COMMENT ON COLUMN public.versoes_da_memoria.valida_ate IS '[empresa] A validade antes da mudança.';
COMMENT ON COLUMN public.versoes_da_memoria.mudada_por IS '[sistema] A pessoa que fez a mudança.';
COMMENT ON COLUMN public.versoes_da_memoria.mudada_por_agente_id IS '[sistema] O agente que fez a mudança.';
COMMENT ON COLUMN public.versoes_da_memoria.criada_em IS '[sistema] Quando a mudança aconteceu.';

CREATE TABLE public.memorias_usadas (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  execucao_id uuid NOT NULL,
  memoria_id uuid NOT NULL,
  PRIMARY KEY (execucao_id, memoria_id),
  CONSTRAINT memorias_usadas_execucao FOREIGN KEY (empresa_id, execucao_id)
    REFERENCES public.execucoes_de_agente (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT memorias_usadas_memoria FOREIGN KEY (empresa_id, memoria_id)
    REFERENCES public.memorias (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX memorias_usadas_por_memoria ON public.memorias_usadas (empresa_id, memoria_id);
COMMENT ON TABLE public.memorias_usadas IS 'O recibo: quais memórias foram para o contexto de cada execução de agente.';
COMMENT ON COLUMN public.memorias_usadas.empresa_id IS '[sistema] Empresa (a mesma da execução e da memória).';
COMMENT ON COLUMN public.memorias_usadas.execucao_id IS '[sistema] A execução do agente.';
COMMENT ON COLUMN public.memorias_usadas.memoria_id IS '[sistema] A memória que foi para o contexto.';

ALTER TABLE public.memorias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memorias FORCE ROW LEVEL SECURITY;
ALTER TABLE public.versoes_da_memoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.versoes_da_memoria FORCE ROW LEVEL SECURITY;
ALTER TABLE public.memorias_usadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memorias_usadas FORCE ROW LEVEL SECURITY;
CREATE POLICY memorias_da_empresa_ativa ON public.memorias
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY versoes_da_memoria_da_empresa_ativa ON public.versoes_da_memoria
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY memorias_usadas_da_empresa_ativa ON public.memorias_usadas
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A rotina do sistema acha as memórias para conferir de todas as empresas (só ids): as que acabaram de entrar e as
-- que entraram sem conferência; a que não conseguiu conferir espera uma hora para tentar de novo.
CREATE FUNCTION public.memorias_para_conferir(limite integer)
  RETURNS TABLE (empresa_id uuid, memoria_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT m.empresa_id, m.id FROM public.memorias m
     WHERE (m.situacao = 'conferindo' OR (m.situacao = 'ativa' AND m.nao_conferida))
       AND (m.tentou_conferir_em IS NULL OR m.tentou_conferir_em < now() - interval '1 hour')
     ORDER BY m.criada_em
     LIMIT least(greatest(limite, 1), 100)
  $$;
COMMENT ON FUNCTION public.memorias_para_conferir(integer) IS
  'As memórias para a conferência do modelo (M12-01), de todas as empresas: só os ids.';
REVOKE EXECUTE ON FUNCTION public.memorias_para_conferir(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.memorias_para_conferir(integer) TO mago_app;

-- As memórias apagadas há mais de 30 dias somem de vez, com as versões e o recibo (LGPD). Devolve quantas.
CREATE FUNCTION public.apagar_memorias_de_vez()
  RETURNS integer
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    WITH apagadas AS (
      DELETE FROM public.memorias WHERE situacao = 'apagada' AND apagada_em < now() - interval '30 days' RETURNING 1)
    SELECT count(*)::integer FROM apagadas
  $$;
COMMENT ON FUNCTION public.apagar_memorias_de_vez() IS
  'Apaga de vez as memórias apagadas há mais de 30 dias (M12-01), de todas as empresas.';
REVOKE EXECUTE ON FUNCTION public.apagar_memorias_de_vez() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.apagar_memorias_de_vez() TO mago_app;

-- avisos aceita memoria_para_aprovar (a memória espera quem aprova, sem prazo) e resumo_da_memoria (o resumo semanal).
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

-- Down Migration

DELETE FROM public.avisos WHERE tipo IN ('memoria_para_aprovar', 'resumo_da_memoria');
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
  'triagem_falhou'));

DROP FUNCTION public.apagar_memorias_de_vez();
DROP FUNCTION public.memorias_para_conferir(integer);

DROP TABLE public.memorias_usadas;
DROP TABLE public.versoes_da_memoria;
DROP TABLE public.memorias;
