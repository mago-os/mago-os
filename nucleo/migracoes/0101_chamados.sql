-- M11-01: chamados do atendimento (contrato em contratos/src/atendimento/chamados.ts, decisão 0102).
-- 1. chamados: o pedido do cliente, com número por empresa, contato, prioridade, situação, a pessoa responsável (nunca
--    vazia, regra 13), o agente que atende, a origem, os itens ligados (negócio, projeto, contrato e conta a receber) e
--    as datas que o prazo do M11-02 vai usar.
-- 2. conversas_de_chamado: as conversas (M8) ligadas a cada chamado.
-- 3. acontecimentos_de_chamado: a linha do tempo, que só acrescenta (respostas, notas, mensagens do cliente, mudanças).
-- 4. configuracoes_do_atendimento: por empresa, os dias para o chamado resolvido fechar sozinho.
-- 5. chamados_para_fechar(agora): o que a rotina do sistema fecha em todas as empresas (só ids).
-- 6. Aviso novo chamado_para_voce e webhooks chamado.criado, chamado.mudou_de_situacao e chamado.resolvido (só ids).
-- Nada se apaga de vez. Explicado em docs/banco/decisoes.md, seção 104.

-- Up Migration

CREATE TABLE public.configuracoes_do_atendimento (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas (id) ON DELETE CASCADE,
  dias_para_fechar smallint NOT NULL DEFAULT 3 CHECK (dias_para_fechar BETWEEN 1 AND 30),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.configuracoes_do_atendimento IS
  'Configurações do atendimento de cada empresa (M11-01). Sem linha, valem os padrões.';
COMMENT ON COLUMN public.configuracoes_do_atendimento.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.configuracoes_do_atendimento.dias_para_fechar IS
  '[empresa] Dias que o chamado resolvido espera a resposta do cliente antes de fechar sozinho.';
COMMENT ON COLUMN public.configuracoes_do_atendimento.atualizado_em IS '[sistema] Última mudança.';

CREATE TABLE public.chamados (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  numero integer NOT NULL CHECK (numero >= 1),
  titulo text NOT NULL CHECK (length(trim(titulo)) BETWEEN 1 AND 200),
  descricao text NOT NULL DEFAULT '' CHECK (length(descricao) <= 10000),
  contato_id uuid NOT NULL,
  organizacao_id uuid,
  prioridade text NOT NULL DEFAULT 'normal' CHECK (prioridade IN ('baixa', 'normal', 'alta', 'urgente')),
  situacao text NOT NULL DEFAULT 'novo'
    CHECK (situacao IN ('novo', 'aberto', 'esperando_cliente', 'esperando_terceiros', 'resolvido', 'fechado')),
  responsavel_pessoa_id uuid NOT NULL,
  agente_id uuid,
  origem text NOT NULL CHECK (origem IN ('equipe', 'conversa', 'portal', 'central', 'agente', 'api')),
  negocio_id uuid,
  projeto_id uuid,
  contrato_id uuid,
  lancamento_id uuid,
  chamado_anterior_id uuid,
  criado_por uuid,
  criado_por_agente_id uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  primeira_resposta_em timestamptz,
  resolvido_em timestamptz,
  fechado_em timestamptz,
  CONSTRAINT chamados_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT chamados_numero UNIQUE (empresa_id, numero),
  CONSTRAINT chamados_contato FOREIGN KEY (empresa_id, contato_id) REFERENCES public.contatos (empresa_id, id),
  CONSTRAINT chamados_organizacao FOREIGN KEY (empresa_id, organizacao_id) REFERENCES public.contatos (empresa_id, id),
  CONSTRAINT chamados_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (agente_id),
  CONSTRAINT chamados_criado_por_agente FOREIGN KEY (empresa_id, criado_por_agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (criado_por_agente_id),
  CONSTRAINT chamados_negocio FOREIGN KEY (empresa_id, negocio_id)
    REFERENCES public.negocios (empresa_id, id) ON DELETE SET NULL (negocio_id),
  CONSTRAINT chamados_projeto FOREIGN KEY (empresa_id, projeto_id)
    REFERENCES public.projetos (empresa_id, id) ON DELETE SET NULL (projeto_id),
  CONSTRAINT chamados_contrato FOREIGN KEY (empresa_id, contrato_id)
    REFERENCES public.contratos_financeiros (empresa_id, id) ON DELETE SET NULL (contrato_id),
  CONSTRAINT chamados_lancamento FOREIGN KEY (empresa_id, lancamento_id)
    REFERENCES public.lancamentos_financeiros (empresa_id, id) ON DELETE SET NULL (lancamento_id),
  CONSTRAINT chamados_anterior FOREIGN KEY (empresa_id, chamado_anterior_id)
    REFERENCES public.chamados (empresa_id, id),
  CONSTRAINT chamados_resolvido_tem_data CHECK ((situacao IN ('resolvido', 'fechado')) = (resolvido_em IS NOT NULL)),
  CONSTRAINT chamados_fechado_tem_data CHECK ((situacao = 'fechado') = (fechado_em IS NOT NULL)),
  CONSTRAINT chamados_organizacao_outra CHECK (organizacao_id IS NULL OR organizacao_id <> contato_id)
);
CREATE INDEX chamados_em_andamento ON public.chamados (empresa_id, situacao, atualizado_em DESC);
CREATE INDEX chamados_por_responsavel ON public.chamados (empresa_id, responsavel_pessoa_id)
  WHERE situacao NOT IN ('resolvido', 'fechado');
CREATE INDEX chamados_por_contato ON public.chamados (empresa_id, contato_id);
CREATE INDEX chamados_por_organizacao ON public.chamados (empresa_id, organizacao_id) WHERE organizacao_id IS NOT NULL;
CREATE INDEX chamados_resolvidos ON public.chamados (resolvido_em) WHERE situacao = 'resolvido';
COMMENT ON TABLE public.chamados IS
  'Chamados do atendimento (M11-01): o pedido do cliente, com número, dono, prioridade, situação e itens ligados.';
COMMENT ON COLUMN public.chamados.id IS '[sistema] Identificador do chamado.';
COMMENT ON COLUMN public.chamados.empresa_id IS '[sistema] Empresa do chamado.';
COMMENT ON COLUMN public.chamados.numero IS '[sistema] Número do chamado na empresa (#1, #2...), que nunca se repete.';
COMMENT ON COLUMN public.chamados.titulo IS '[pessoal] Do que se trata.';
COMMENT ON COLUMN public.chamados.descricao IS '[pessoal] O pedido do cliente, como chegou ou como a equipe escreveu.';
COMMENT ON COLUMN public.chamados.contato_id IS '[empresa] Contato que pediu.';
COMMENT ON COLUMN public.chamados.organizacao_id IS '[empresa] Organização do contato, quando o chamado é dela.';
COMMENT ON COLUMN public.chamados.prioridade IS '[empresa] baixa, normal, alta ou urgente.';
COMMENT ON COLUMN public.chamados.situacao IS
  '[empresa] novo, aberto, esperando_cliente, esperando_terceiros, resolvido ou fechado.';
COMMENT ON COLUMN public.chamados.responsavel_pessoa_id IS
  '[empresa] A pessoa responsável, sempre ativa na empresa (quando um agente atende, quem responde por ele).';
COMMENT ON COLUMN public.chamados.agente_id IS '[empresa] Agente que atende o chamado, se houver.';
COMMENT ON COLUMN public.chamados.origem IS '[sistema] equipe, conversa, portal, central (de ajuda), agente ou api.';
COMMENT ON COLUMN public.chamados.negocio_id IS '[empresa] Negócio ligado.';
COMMENT ON COLUMN public.chamados.projeto_id IS '[empresa] Projeto ligado.';
COMMENT ON COLUMN public.chamados.contrato_id IS '[empresa] Contrato ligado.';
COMMENT ON COLUMN public.chamados.lancamento_id IS '[empresa] Conta a receber (ou a pagar) ligada.';
COMMENT ON COLUMN public.chamados.chamado_anterior_id IS
  '[sistema] O chamado fechado de que este nasceu (o cliente respondeu depois de fechado).';
COMMENT ON COLUMN public.chamados.criado_por IS '[sistema] Pessoa que abriu (ou em nome de quem o agente agiu).';
COMMENT ON COLUMN public.chamados.criado_por_agente_id IS '[sistema] Agente que abriu, se foi um agente.';
COMMENT ON COLUMN public.chamados.criado_em IS '[sistema] Quando foi aberto.';
COMMENT ON COLUMN public.chamados.atualizado_em IS '[sistema] Última mudança ou mensagem.';
COMMENT ON COLUMN public.chamados.primeira_resposta_em IS '[sistema] Primeira resposta da equipe ou do agente ao cliente.';
COMMENT ON COLUMN public.chamados.resolvido_em IS '[sistema] Quando foi resolvido (vazio se foi reaberto).';
COMMENT ON COLUMN public.chamados.fechado_em IS '[sistema] Quando foi fechado.';

-- Nada sem dono (regra 13): a pessoa responsável precisa estar ativa na empresa quando o chamado nasce ou muda de mãos.
CREATE FUNCTION public.chamado_com_dono() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.vinculos v WHERE v.empresa_id = NEW.empresa_id
                     AND v.pessoa_id = NEW.responsavel_pessoa_id AND v.situacao = 'ativo') THEN
      RAISE EXCEPTION 'o responsável pelo chamado precisa estar ativo na empresa' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END
  $$;
COMMENT ON FUNCTION public.chamado_com_dono() IS 'O chamado nasce e muda de mãos sempre para uma pessoa ativa (regra 13).';
CREATE TRIGGER chamado_com_dono BEFORE INSERT OR UPDATE OF responsavel_pessoa_id ON public.chamados
  FOR EACH ROW EXECUTE FUNCTION public.chamado_com_dono();

CREATE TABLE public.conversas_de_chamado (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  chamado_id uuid NOT NULL,
  conversa_id uuid NOT NULL,
  ligada_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chamado_id, conversa_id),
  CONSTRAINT conversas_de_chamado_chamado FOREIGN KEY (empresa_id, chamado_id)
    REFERENCES public.chamados (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT conversas_de_chamado_conversa FOREIGN KEY (empresa_id, conversa_id)
    REFERENCES public.conversas_com_contatos (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX conversas_de_chamado_por_conversa ON public.conversas_de_chamado (empresa_id, conversa_id);
COMMENT ON TABLE public.conversas_de_chamado IS 'As conversas com contatos (M8) ligadas a cada chamado (M11-01).';
COMMENT ON COLUMN public.conversas_de_chamado.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.conversas_de_chamado.chamado_id IS '[sistema] Chamado.';
COMMENT ON COLUMN public.conversas_de_chamado.conversa_id IS '[sistema] Conversa ligada.';
COMMENT ON COLUMN public.conversas_de_chamado.ligada_em IS '[sistema] Quando foi ligada.';

CREATE TABLE public.acontecimentos_de_chamado (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  chamado_id uuid NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('criou', 'resposta', 'nota', 'mensagem_do_cliente', 'mudou', 'ligou', 'desligou',
                                     'reabriu', 'fechou_sozinho')),
  contato_id uuid,
  pessoa_id uuid,
  agente_id uuid,
  texto text CHECK (length(texto) <= 10000),
  detalhes jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(detalhes) = 'object'),
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT acontecimentos_de_chamado_chamado FOREIGN KEY (empresa_id, chamado_id)
    REFERENCES public.chamados (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT acontecimentos_de_chamado_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE SET NULL (contato_id),
  CONSTRAINT acontecimentos_de_chamado_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (agente_id),
  CONSTRAINT acontecimentos_de_chamado_texto CHECK (
    (tipo IN ('resposta', 'nota', 'mensagem_do_cliente')) = (texto IS NOT NULL)),
  CONSTRAINT acontecimentos_de_chamado_um_autor CHECK (num_nonnulls(contato_id, pessoa_id) <= 1)
);
CREATE INDEX acontecimentos_de_chamado_por_chamado ON public.acontecimentos_de_chamado (empresa_id, chamado_id, criado_em);
COMMENT ON TABLE public.acontecimentos_de_chamado IS
  'A linha do tempo de cada chamado (M11-01): abertura, respostas, notas internas, mensagens do cliente e mudanças.';
COMMENT ON COLUMN public.acontecimentos_de_chamado.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.acontecimentos_de_chamado.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.acontecimentos_de_chamado.chamado_id IS '[sistema] Chamado.';
COMMENT ON COLUMN public.acontecimentos_de_chamado.tipo IS
  '[sistema] criou, resposta, nota (interna), mensagem_do_cliente, mudou, ligou, desligou, reabriu ou fechou_sozinho.';
COMMENT ON COLUMN public.acontecimentos_de_chamado.contato_id IS '[sistema] O contato, quando foi ele quem escreveu.';
COMMENT ON COLUMN public.acontecimentos_de_chamado.pessoa_id IS
  '[sistema] Pessoa da equipe que fez, ou em nome de quem o agente agiu.';
COMMENT ON COLUMN public.acontecimentos_de_chamado.agente_id IS '[sistema] Agente que fez, se foi um agente.';
COMMENT ON COLUMN public.acontecimentos_de_chamado.texto IS '[pessoal] O texto da resposta, da nota ou da mensagem.';
COMMENT ON COLUMN public.acontecimentos_de_chamado.detalhes IS
  '[empresa] O que mudou (campos com antes e depois), o item ligado ou desligado, sem texto livre.';
COMMENT ON COLUMN public.acontecimentos_de_chamado.criado_em IS '[sistema] Quando aconteceu.';

ALTER TABLE public.configuracoes_do_atendimento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracoes_do_atendimento FORCE ROW LEVEL SECURITY;
ALTER TABLE public.chamados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chamados FORCE ROW LEVEL SECURITY;
ALTER TABLE public.conversas_de_chamado ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversas_de_chamado FORCE ROW LEVEL SECURITY;
ALTER TABLE public.acontecimentos_de_chamado ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.acontecimentos_de_chamado FORCE ROW LEVEL SECURITY;
CREATE POLICY configuracoes_do_atendimento_da_empresa_ativa ON public.configuracoes_do_atendimento
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
-- Chamados: sem DELETE (nada se apaga de vez).
CREATE POLICY chamados_ler ON public.chamados
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY chamados_criar ON public.chamados
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY chamados_mudar ON public.chamados
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY conversas_de_chamado_da_empresa_ativa ON public.conversas_de_chamado
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
-- A linha do tempo só acrescenta.
CREATE POLICY acontecimentos_de_chamado_ler ON public.acontecimentos_de_chamado
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY acontecimentos_de_chamado_acrescentar ON public.acontecimentos_de_chamado
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());

-- A rotina do sistema: os chamados resolvidos que passaram dos dias da empresa sem resposta do cliente (só ids).
CREATE FUNCTION public.chamados_para_fechar(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, chamado_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT ch.empresa_id, ch.id
      FROM public.chamados ch
      LEFT JOIN public.configuracoes_do_atendimento ca ON ca.empresa_id = ch.empresa_id
     WHERE ch.situacao = 'resolvido'
       AND ch.resolvido_em <= agora - make_interval(days => coalesce(ca.dias_para_fechar, 3))
     LIMIT 500
  $$;
REVOKE EXECUTE ON FUNCTION public.chamados_para_fechar(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chamados_para_fechar(timestamptz) TO mago_app;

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
  'email_ao_cliente_falhou', 'chamado_para_voce'));

-- Webhooks: os eventos novos entram na lista aceita; o gatilho grava o aviso na mesma transação.
ALTER TABLE public.webhooks DROP CONSTRAINT webhooks_eventos_check;
ALTER TABLE public.webhooks ADD CONSTRAINT webhooks_eventos_check CHECK (
  cardinality(eventos) >= 1 AND (
    (agente_id IS NULL AND eventos <@ ARRAY['tarefa.criada', 'tarefa.atualizada', 'tarefa.concluida',
      'tarefa.comentada', 'contato.criado', 'contato.atualizado', 'aprovacao.pedida', 'aprovacao.respondida',
      'conversa.aberta', 'conversa.mensagem_recebida', 'conversa.passada_para_pessoa', 'conversa.resolvida',
      'negocio.criado', 'negocio.mudou_de_etapa', 'negocio.ganho', 'negocio.perdido',
      'proposta.enviada', 'proposta.aceita', 'proposta.recusada',
      'lancamento.criado', 'lancamento.pago', 'lancamento.cancelado',
      'chamado.criado', 'chamado.mudou_de_situacao', 'chamado.resolvido']::text[])
    OR (agente_id IS NOT NULL AND eventos <@ ARRAY['agente.tarefa_recebida', 'agente.mencionado',
      'agente.aprovacao_respondida']::text[])));

CREATE FUNCTION public.avisos_de_webhook_do_chamado() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  DECLARE
    dados jsonb;
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.webhooks w WHERE w.empresa_id = NEW.empresa_id AND w.situacao = 'ligado') THEN
      RETURN NULL;
    END IF;
    dados := jsonb_build_object('tipo', 'chamado', 'id', NEW.id, 'numero', NEW.numero, 'contatoId', NEW.contato_id,
      'situacao', NEW.situacao, 'prioridade', NEW.prioridade);
    IF TG_OP = 'INSERT' THEN
      PERFORM public.gravar_aviso_de_webhook(NEW.empresa_id, 'chamado.criado', dados);
      RETURN NULL;
    END IF;
    IF NEW.situacao IS DISTINCT FROM OLD.situacao THEN
      PERFORM public.gravar_aviso_de_webhook(NEW.empresa_id, 'chamado.mudou_de_situacao',
        dados || jsonb_build_object('situacaoAnterior', OLD.situacao));
      IF NEW.situacao = 'resolvido' THEN
        PERFORM public.gravar_aviso_de_webhook(NEW.empresa_id, 'chamado.resolvido', dados);
      END IF;
    END IF;
    RETURN NULL;
  END
  $$;
COMMENT ON FUNCTION public.avisos_de_webhook_do_chamado() IS 'Avisos de webhook do chamado, só com os ids.';
CREATE TRIGGER avisos_de_webhook_do_chamado AFTER INSERT OR UPDATE OF situacao ON public.chamados
  FOR EACH ROW EXECUTE FUNCTION public.avisos_de_webhook_do_chamado();

-- Down Migration

DROP TRIGGER avisos_de_webhook_do_chamado ON public.chamados;
DROP FUNCTION public.avisos_de_webhook_do_chamado();
DELETE FROM public.entregas_de_webhook WHERE evento LIKE 'chamado.%';
UPDATE public.webhooks SET eventos = array(SELECT e FROM unnest(eventos) e WHERE e NOT LIKE 'chamado.%')
  WHERE eventos && ARRAY['chamado.criado', 'chamado.mudou_de_situacao', 'chamado.resolvido']::text[];
DELETE FROM public.webhooks WHERE cardinality(eventos) = 0;
ALTER TABLE public.webhooks DROP CONSTRAINT webhooks_eventos_check;
ALTER TABLE public.webhooks ADD CONSTRAINT webhooks_eventos_check CHECK (
  cardinality(eventos) >= 1 AND (
    (agente_id IS NULL AND eventos <@ ARRAY['tarefa.criada', 'tarefa.atualizada', 'tarefa.concluida',
      'tarefa.comentada', 'contato.criado', 'contato.atualizado', 'aprovacao.pedida', 'aprovacao.respondida',
      'conversa.aberta', 'conversa.mensagem_recebida', 'conversa.passada_para_pessoa', 'conversa.resolvida',
      'negocio.criado', 'negocio.mudou_de_etapa', 'negocio.ganho', 'negocio.perdido',
      'proposta.enviada', 'proposta.aceita', 'proposta.recusada',
      'lancamento.criado', 'lancamento.pago', 'lancamento.cancelado']::text[])
    OR (agente_id IS NOT NULL AND eventos <@ ARRAY['agente.tarefa_recebida', 'agente.mencionado',
      'agente.aprovacao_respondida']::text[])));
DELETE FROM public.avisos WHERE tipo = 'chamado_para_voce';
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
  'email_ao_cliente_falhou'));
DROP FUNCTION public.chamados_para_fechar(timestamptz);
DROP TABLE public.acontecimentos_de_chamado;
DROP TABLE public.conversas_de_chamado;
DROP TABLE public.chamados;
DROP FUNCTION public.chamado_com_dono();
DROP TABLE public.configuracoes_do_atendimento;
