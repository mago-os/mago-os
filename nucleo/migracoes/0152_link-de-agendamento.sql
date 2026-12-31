-- Up Migration
-- M13-05 (decisão 0156): o link de agendamento e o aviso rápido do Google. Explicado em docs/banco/decisoes.md,
-- seção 147.
--
-- 1. links_de_agendamento: o link de cada pessoa (um por pessoa) e os links de uma reunião, com as regras.
-- 2. eventos.link_de_agendamento_id: de que link veio o evento.
-- 3. marcacoes_pelo_link: os pedidos à página pública, por endereço de internet (só o resumo), para o limite.
-- 4. canais_do_google: o canal de aviso de mudança de cada agenda completa, com o vencimento e o segredo.
-- 5. Funções para as páginas públicas: o link pela chave ou pelo endereço e apelido, e a agenda pelo canal (só ids).
-- 6. Um tipo de aviso novo: cliente_marcou_pelo_link.

CREATE TABLE public.links_de_agendamento (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('pessoa', 'reuniao')),
  pessoa_id uuid NOT NULL,
  chave uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  apelido text CHECK (apelido ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  ligado boolean NOT NULL DEFAULT true,
  titulo text NOT NULL CHECK (length(titulo) BETWEEN 1 AND 200),
  boas_vindas text CHECK (length(boas_vindas) <= 1000),
  duracao_em_minutos integer NOT NULL CHECK (duracao_em_minutos BETWEEN 5 AND 480),
  antecedencia_em_minutos integer NOT NULL CHECK (antecedencia_em_minutos BETWEEN 0 AND 43200),
  intervalo_em_minutos integer NOT NULL CHECK (intervalo_em_minutos BETWEEN 0 AND 240),
  limite_por_dia integer CHECK (limite_por_dia BETWEEN 1 AND 48),
  dias_a_frente integer NOT NULL CHECK (dias_a_frente BETWEEN 1 AND 90),
  participantes uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(participantes) <= 20),
  local text CHECK (length(local) <= 500),
  link text CHECK (length(link) <= 2000),
  negocio_id uuid,
  chamado_id uuid,
  vence_em timestamptz,
  evento_id uuid,
  criado_por uuid NOT NULL,
  criado_por_agente_id uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  mudado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT links_de_agendamento_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT links_de_agendamento_da_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE,
  CONSTRAINT links_de_agendamento_de_quem_criou FOREIGN KEY (empresa_id, criado_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE,
  CONSTRAINT links_de_agendamento_do_agente FOREIGN KEY (empresa_id, criado_por_agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (criado_por_agente_id),
  CONSTRAINT links_de_agendamento_negocio FOREIGN KEY (empresa_id, negocio_id)
    REFERENCES public.negocios (empresa_id, id) ON DELETE SET NULL (negocio_id),
  CONSTRAINT links_de_agendamento_chamado FOREIGN KEY (empresa_id, chamado_id)
    REFERENCES public.chamados (empresa_id, id) ON DELETE SET NULL (chamado_id),
  CONSTRAINT links_de_agendamento_evento FOREIGN KEY (empresa_id, evento_id)
    REFERENCES public.eventos (empresa_id, id) ON DELETE SET NULL (evento_id),
  -- O link da pessoa tem apelido e não vence; o de uma reunião vence e não tem apelido.
  CONSTRAINT links_de_agendamento_formato CHECK (
    (tipo = 'pessoa' AND apelido IS NOT NULL AND vence_em IS NULL AND evento_id IS NULL)
    OR (tipo = 'reuniao' AND apelido IS NULL AND vence_em IS NOT NULL))
);
CREATE UNIQUE INDEX links_de_agendamento_um_por_pessoa ON public.links_de_agendamento (empresa_id, pessoa_id)
  WHERE tipo = 'pessoa';
CREATE UNIQUE INDEX links_de_agendamento_apelido ON public.links_de_agendamento (empresa_id, apelido)
  WHERE tipo = 'pessoa';
CREATE INDEX links_de_agendamento_do_negocio ON public.links_de_agendamento (empresa_id, negocio_id)
  WHERE negocio_id IS NOT NULL;
CREATE INDEX links_de_agendamento_do_chamado ON public.links_de_agendamento (empresa_id, chamado_id)
  WHERE chamado_id IS NOT NULL;
COMMENT ON TABLE public.links_de_agendamento IS
  'Os links de agendamento (M13-05): o de cada pessoa, que ela liga e configura, e os de uma reunião, com as pessoas que vão participar, para uma marcação só.';
COMMENT ON COLUMN public.links_de_agendamento.id IS '[sistema] Identificador (UUID v7).';
COMMENT ON COLUMN public.links_de_agendamento.empresa_id IS '[sistema] Empresa do link.';
COMMENT ON COLUMN public.links_de_agendamento.tipo IS '[sistema] pessoa (o link de uma pessoa) ou reuniao (o link de uma reunião).';
COMMENT ON COLUMN public.links_de_agendamento.pessoa_id IS
  '[sistema] Quem atende: a dona do link, ou, no de uma reunião, quem fica responsável pela reunião marcada.';
COMMENT ON COLUMN public.links_de_agendamento.chave IS
  '[sensivel] A chave do link. O endereço leva também a assinatura do servidor, que não é guardada.';
COMMENT ON COLUMN public.links_de_agendamento.apelido IS
  '[empresa] O apelido do link da pessoa, no endereço /agendar/<endereço da empresa>/<apelido>.';
COMMENT ON COLUMN public.links_de_agendamento.ligado IS '[empresa] Se o link está no ar.';
COMMENT ON COLUMN public.links_de_agendamento.titulo IS '[empresa] O título da reunião marcada pelo link.';
COMMENT ON COLUMN public.links_de_agendamento.boas_vindas IS '[empresa] O texto que a página mostra ao cliente.';
COMMENT ON COLUMN public.links_de_agendamento.duracao_em_minutos IS '[empresa] A duração da reunião.';
COMMENT ON COLUMN public.links_de_agendamento.antecedencia_em_minutos IS
  '[empresa] Com quanto tempo de antecedência, no mínimo, dá para marcar.';
COMMENT ON COLUMN public.links_de_agendamento.intervalo_em_minutos IS
  '[empresa] O intervalo livre antes e depois de cada compromisso de quem atende.';
COMMENT ON COLUMN public.links_de_agendamento.limite_por_dia IS
  '[empresa] Quantas reuniões o link marca por dia, no máximo (nulo: sem limite).';
COMMENT ON COLUMN public.links_de_agendamento.dias_a_frente IS '[empresa] Até quantos dias à frente dá para marcar.';
COMMENT ON COLUMN public.links_de_agendamento.participantes IS
  '[sistema] As outras pessoas da equipe na reunião (só no link de uma reunião).';
COMMENT ON COLUMN public.links_de_agendamento.local IS '[empresa] O local da reunião.';
COMMENT ON COLUMN public.links_de_agendamento.link IS '[empresa] O link da chamada de vídeo.';
COMMENT ON COLUMN public.links_de_agendamento.negocio_id IS '[sistema] O negócio de onde veio o link de uma reunião.';
COMMENT ON COLUMN public.links_de_agendamento.chamado_id IS '[sistema] O chamado de onde veio o link de uma reunião.';
COMMENT ON COLUMN public.links_de_agendamento.vence_em IS '[sistema] Quando o link de uma reunião vence (14 dias).';
COMMENT ON COLUMN public.links_de_agendamento.evento_id IS
  '[sistema] O evento marcado pelo link de uma reunião (preenchido, o link já foi usado).';
COMMENT ON COLUMN public.links_de_agendamento.criado_por IS '[sistema] Quem criou o link.';
COMMENT ON COLUMN public.links_de_agendamento.criado_por_agente_id IS '[sistema] O agente que criou o link, se foi um.';
COMMENT ON COLUMN public.links_de_agendamento.criado_em IS '[sistema] Quando o link foi criado.';
COMMENT ON COLUMN public.links_de_agendamento.mudado_em IS '[sistema] A última mudança.';
ALTER TABLE public.links_de_agendamento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.links_de_agendamento FORCE ROW LEVEL SECURITY;
CREATE POLICY links_de_agendamento_da_empresa_ativa ON public.links_de_agendamento
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

ALTER TABLE public.eventos
  ADD COLUMN link_de_agendamento_id uuid,
  ADD CONSTRAINT eventos_link_de_agendamento FOREIGN KEY (empresa_id, link_de_agendamento_id)
    REFERENCES public.links_de_agendamento (empresa_id, id) ON DELETE SET NULL (link_de_agendamento_id);
CREATE INDEX eventos_do_link ON public.eventos (empresa_id, link_de_agendamento_id)
  WHERE link_de_agendamento_id IS NOT NULL;
COMMENT ON COLUMN public.eventos.link_de_agendamento_id IS
  '[sistema] O link de agendamento por onde o cliente marcou o evento (M13-05).';

CREATE TABLE public.marcacoes_pelo_link (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  link_id uuid NOT NULL,
  ip_hash text NOT NULL CHECK (length(ip_hash) = 64),
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT marcacoes_pelo_link_do_link FOREIGN KEY (empresa_id, link_id)
    REFERENCES public.links_de_agendamento (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX marcacoes_pelo_link_por_endereco ON public.marcacoes_pelo_link (empresa_id, ip_hash, criado_em);
COMMENT ON TABLE public.marcacoes_pelo_link IS
  'As tentativas de marcar pela página do link de agendamento, para o limite por endereço de internet (M13-05). Um dia.';
COMMENT ON COLUMN public.marcacoes_pelo_link.id IS '[sistema] Identificador (UUID v7).';
COMMENT ON COLUMN public.marcacoes_pelo_link.empresa_id IS '[sistema] Empresa do link.';
COMMENT ON COLUMN public.marcacoes_pelo_link.link_id IS '[sistema] O link usado.';
COMMENT ON COLUMN public.marcacoes_pelo_link.ip_hash IS
  '[pessoal] O resumo (SHA-256, com sal) do endereço de internet de quem tentou. O endereço não é guardado.';
COMMENT ON COLUMN public.marcacoes_pelo_link.criado_em IS '[sistema] Quando tentou.';
ALTER TABLE public.marcacoes_pelo_link ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marcacoes_pelo_link FORCE ROW LEVEL SECURITY;
CREATE POLICY marcacoes_pelo_link_da_empresa_ativa ON public.marcacoes_pelo_link
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.canais_do_google (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  agenda_id uuid NOT NULL,
  id_do_recurso text NOT NULL CHECK (length(id_do_recurso) BETWEEN 1 AND 300),
  segredo_hash text NOT NULL CHECK (length(segredo_hash) = 64),
  vence_em timestamptz NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT canais_do_google_da_agenda FOREIGN KEY (empresa_id, agenda_id)
    REFERENCES public.agendas_ligadas (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX canais_do_google_da_agenda_idx ON public.canais_do_google (empresa_id, agenda_id);
CREATE INDEX canais_do_google_a_renovar ON public.canais_do_google (vence_em);
COMMENT ON TABLE public.canais_do_google IS
  'Os canais de aviso de mudança do Google (Calendar API, M13-05): o Google avisa que a agenda mudou e o Mago OS lê na hora. Vencem em até 7 dias e são renovados antes; a leitura a cada 5 minutos continua.';
COMMENT ON COLUMN public.canais_do_google.id IS '[sistema] Identificador do canal (vai ao Google como o id do canal).';
COMMENT ON COLUMN public.canais_do_google.empresa_id IS '[sistema] Empresa da agenda.';
COMMENT ON COLUMN public.canais_do_google.agenda_id IS '[sistema] A agenda ligada que o canal acompanha.';
COMMENT ON COLUMN public.canais_do_google.id_do_recurso IS
  '[sistema] O id do recurso que o Google devolve (resourceId), para parar o canal.';
COMMENT ON COLUMN public.canais_do_google.segredo_hash IS
  '[sensivel] O resumo (SHA-256) do segredo que o Google manda em cada aviso, para recusar aviso falso.';
COMMENT ON COLUMN public.canais_do_google.vence_em IS '[sistema] Quando o canal vence.';
COMMENT ON COLUMN public.canais_do_google.criado_em IS '[sistema] Quando o canal foi aberto.';
ALTER TABLE public.canais_do_google ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canais_do_google FORCE ROW LEVEL SECURITY;
CREATE POLICY canais_do_google_da_empresa_ativa ON public.canais_do_google
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- Para a página pública: a empresa e o link da chave (só ids), com a empresa ativa.
CREATE FUNCTION public.link_de_agendamento_da_chave(chave_do_link uuid)
  RETURNS TABLE (empresa_id uuid, link_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT l.empresa_id, l.id FROM public.links_de_agendamento l
      JOIN public.empresas e ON e.id = l.empresa_id
     WHERE l.chave = chave_do_link AND e.situacao = 'ativa'
  $$;
COMMENT ON FUNCTION public.link_de_agendamento_da_chave(uuid) IS
  'Para a página pública do link de agendamento (M13-05): a empresa e o link da chave. Só ids.';
REVOKE EXECUTE ON FUNCTION public.link_de_agendamento_da_chave(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.link_de_agendamento_da_chave(uuid) TO mago_app;

-- O link da pessoa pelo endereço da empresa (o da central de ajuda) e o apelido, só ids.
CREATE FUNCTION public.link_de_agendamento_do_endereco(p_endereco text, p_apelido text)
  RETURNS TABLE (empresa_id uuid, link_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT l.empresa_id, l.id FROM public.links_de_agendamento l
      JOIN public.centrais_de_ajuda ca ON ca.empresa_id = l.empresa_id
      JOIN public.empresas e ON e.id = l.empresa_id
     WHERE ca.endereco = p_endereco AND l.tipo = 'pessoa' AND l.apelido = p_apelido AND e.situacao = 'ativa'
  $$;
COMMENT ON FUNCTION public.link_de_agendamento_do_endereco(text, text) IS
  'Para a página pública do link de uma pessoa (M13-05): a empresa e o link do endereço e do apelido. Só ids.';
REVOKE EXECUTE ON FUNCTION public.link_de_agendamento_do_endereco(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.link_de_agendamento_do_endereco(text, text) TO mago_app;

-- Para o aviso do Google, que chega sem login: a empresa e a agenda do canal, só ids.
CREATE FUNCTION public.agenda_do_canal_do_google(p_canal uuid)
  RETURNS TABLE (empresa_id uuid, agenda_id uuid, segredo_hash text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT c.empresa_id, c.agenda_id, c.segredo_hash FROM public.canais_do_google c
     WHERE c.id = p_canal AND c.vence_em > now()
  $$;
COMMENT ON FUNCTION public.agenda_do_canal_do_google(uuid) IS
  'Para o aviso de mudança do Google (M13-05): a empresa, a agenda e o resumo do segredo do canal. Só ids e o resumo.';
REVOKE EXECUTE ON FUNCTION public.agenda_do_canal_do_google(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.agenda_do_canal_do_google(uuid) TO mago_app;

-- As empresas com canais a abrir ou renovar (o trabalho de cada hora), sem ver nada delas.
CREATE FUNCTION public.empresas_com_canais_do_google_a_cuidar()
  RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT DISTINCT a.empresa_id FROM public.agendas_ligadas a
      JOIN public.conexoes c ON c.id = a.conexao_id AND c.estado = 'funcionando'
     WHERE a.modo = 'completa'
       AND NOT EXISTS (SELECT 1 FROM public.canais_do_google g
                        WHERE g.agenda_id = a.id AND g.vence_em > now() + interval '1 day')
    UNION
    SELECT g.empresa_id FROM public.canais_do_google g WHERE g.vence_em <= now()
  $$;
COMMENT ON FUNCTION public.empresas_com_canais_do_google_a_cuidar() IS
  'Para o trabalho que abre, renova e fecha os canais de aviso do Google (M13-05): só os ids das empresas.';
REVOKE EXECUTE ON FUNCTION public.empresas_com_canais_do_google_a_cuidar() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.empresas_com_canais_do_google_a_cuidar() TO mago_app;

ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa', 'mencao_em_conversa',
  'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo', 'whatsapp_desvinculado',
  'midia_vencendo', 'lead_quente', 'proposta_aceita', 'proposta_recusada', 'cadencia_respondida',
  'negocio_para_voce', 'resumo_da_venda_sem_humano', 'lancamento_vencendo', 'lancamento_vencido', 'reembolso_pedido',
  'reembolso_decidido', 'reembolso_pago', 'pagamento_recebido', 'pagamento_estornado', 'pagamentos_com_falha',
  'contrato_reajuste', 'contrato_terminando', 'contrato_renovado', 'contrato_sem_cobranca', 'regua_parada',
  'email_ao_cliente_falhou', 'chamado_para_voce', 'chamado_na_fila', 'prazo_do_chamado_perto',
  'prazo_do_chamado_estourado', 'mensagem_no_chamado', 'sugestao_no_chamado', 'artigo_sugerido', 'entrega_aprovada',
  'ajuste_pedido', 'entrega_sem_resposta', 'comentario_do_cliente', 'nota_baixa', 'triagem_falhou',
  'memoria_para_aprovar', 'resumo_da_memoria', 'achados_da_memoria', 'agente_prova_passou', 'agente_prova_barrou',
  'agente_prova_caiu', 'agente_prova_sem_rodar', 'voz_em_tempo_real_perto_do_limite', 'rotina_sem_etiqueta',
  'voz_reserva_entrou', 'conexao_caiu', 'conexoes_paradas', 'agenda_mudou_nos_dois_lados',
  'cliente_respondeu_ao_evento', 'cliente_sem_resposta_ao_evento', 'lembrete_ao_cliente_falhou',
  'cliente_marcou_pelo_link'));

-- Down Migration
DELETE FROM public.avisos WHERE tipo = 'cliente_marcou_pelo_link';
ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa', 'mencao_em_conversa',
  'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo', 'whatsapp_desvinculado',
  'midia_vencendo', 'lead_quente', 'proposta_aceita', 'proposta_recusada', 'cadencia_respondida',
  'negocio_para_voce', 'resumo_da_venda_sem_humano', 'lancamento_vencendo', 'lancamento_vencido', 'reembolso_pedido',
  'reembolso_decidido', 'reembolso_pago', 'pagamento_recebido', 'pagamento_estornado', 'pagamentos_com_falha',
  'contrato_reajuste', 'contrato_terminando', 'contrato_renovado', 'contrato_sem_cobranca', 'regua_parada',
  'email_ao_cliente_falhou', 'chamado_para_voce', 'chamado_na_fila', 'prazo_do_chamado_perto',
  'prazo_do_chamado_estourado', 'mensagem_no_chamado', 'sugestao_no_chamado', 'artigo_sugerido', 'entrega_aprovada',
  'ajuste_pedido', 'entrega_sem_resposta', 'comentario_do_cliente', 'nota_baixa', 'triagem_falhou',
  'memoria_para_aprovar', 'resumo_da_memoria', 'achados_da_memoria', 'agente_prova_passou', 'agente_prova_barrou',
  'agente_prova_caiu', 'agente_prova_sem_rodar', 'voz_em_tempo_real_perto_do_limite', 'rotina_sem_etiqueta',
  'voz_reserva_entrou', 'conexao_caiu', 'conexoes_paradas', 'agenda_mudou_nos_dois_lados',
  'cliente_respondeu_ao_evento', 'cliente_sem_resposta_ao_evento', 'lembrete_ao_cliente_falhou'));
DROP FUNCTION public.empresas_com_canais_do_google_a_cuidar();
DROP FUNCTION public.agenda_do_canal_do_google(uuid);
DROP FUNCTION public.link_de_agendamento_do_endereco(text, text);
DROP FUNCTION public.link_de_agendamento_da_chave(uuid);
DROP TABLE public.canais_do_google;
DROP TABLE public.marcacoes_pelo_link;
ALTER TABLE public.eventos DROP COLUMN link_de_agendamento_id;
DROP TABLE public.links_de_agendamento;
