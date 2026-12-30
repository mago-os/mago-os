-- Up Migration
-- M13-02 (decisão 0153): o Google Agenda nos dois sentidos, com várias contas. Explicado em docs/banco/decisoes.md,
-- seção 144.
--
-- 1. agendas_ligadas: as agendas do Google que a pessoa escolheu, de cada conta ligada (conexoes do provedor
--    google_agenda), com o modo (completa ou só ocupado), a principal e o ponto da leitura (syncToken).
-- 2. eventos.agenda_de_origem_id: o evento que veio de uma agenda do Google. Tirar a agenda apaga esses eventos.
-- 3. eventos_no_google: a ligação de cada evento do Mago OS com a cópia dele em cada agenda (id, iCalUID e versão),
--    para não repetir nem ecoar.
-- 4. horarios_ocupados: só o começo e o fim dos compromissos das agendas "só ocupado".
-- 5. eventos_a_enviar: os eventos mudados no Mago OS que ainda vão ao Google (um gatilho marca; a fila envia). A
--    mudança que veio do próprio Google (mago.vindo_do_google = 'sim' na transação) não volta para ele.
-- 6. A conexão desligada ou parada (a pessoa saiu) tira as agendas dela.

CREATE TABLE public.agendas_ligadas (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  conexao_id uuid NOT NULL,
  pessoa_id uuid NOT NULL,
  id_no_google text NOT NULL CHECK (length(id_no_google) BETWEEN 1 AND 300),
  nome text NOT NULL CHECK (length(nome) BETWEEN 1 AND 300),
  cor text CHECK (cor ~ '^#[0-9a-fA-F]{6}$'),
  fuso text NOT NULL DEFAULT 'UTC' CHECK (length(fuso) BETWEEN 1 AND 64),
  modo text NOT NULL CHECK (modo IN ('completa', 'so_ocupado')),
  principal boolean NOT NULL DEFAULT false,
  pode_escrever boolean NOT NULL DEFAULT true,
  ponto_da_leitura text CHECK (length(ponto_da_leitura) <= 2000),
  proxima_em timestamptz NOT NULL DEFAULT now(),
  sincronizada_em timestamptz,
  erro text CHECK (length(erro) BETWEEN 1 AND 300),
  ligada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agendas_ligadas_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT agendas_ligadas_uma_vez UNIQUE (conexao_id, id_no_google),
  CONSTRAINT agendas_ligadas_da_conexao FOREIGN KEY (empresa_id, conexao_id)
    REFERENCES public.conexoes (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT agendas_ligadas_da_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE,
  CONSTRAINT agendas_ligadas_principal_completa CHECK (NOT principal OR (modo = 'completa' AND pode_escrever))
);
CREATE UNIQUE INDEX agendas_ligadas_uma_principal ON public.agendas_ligadas (empresa_id, pessoa_id) WHERE principal;
CREATE INDEX agendas_ligadas_a_ler ON public.agendas_ligadas (proxima_em);
CREATE INDEX agendas_ligadas_da_pessoa_idx ON public.agendas_ligadas (empresa_id, pessoa_id);
COMMENT ON TABLE public.agendas_ligadas IS
  'As agendas do Google que cada pessoa escolheu, de cada conta ligada, com o modo e a principal (decisão 0153).';
COMMENT ON COLUMN public.agendas_ligadas.id IS '[sistema] Identificador (UUID v7).';
COMMENT ON COLUMN public.agendas_ligadas.empresa_id IS '[sistema] Empresa da agenda.';
COMMENT ON COLUMN public.agendas_ligadas.conexao_id IS '[sistema] A conta do Google (conexão da pessoa) de onde vem a agenda.';
COMMENT ON COLUMN public.agendas_ligadas.pessoa_id IS '[sistema] A dona da agenda (a dona da conexão).';
COMMENT ON COLUMN public.agendas_ligadas.id_no_google IS '[sistema] O id da agenda no Google.';
COMMENT ON COLUMN public.agendas_ligadas.nome IS '[pessoal] O nome da agenda no Google.';
COMMENT ON COLUMN public.agendas_ligadas.cor IS '[pessoal] A cor da agenda no Google.';
COMMENT ON COLUMN public.agendas_ligadas.fuso IS '[sistema] O fuso da agenda no Google (vale para o evento que vem sem fuso).';
COMMENT ON COLUMN public.agendas_ligadas.modo IS '[pessoal] completa: título, detalhes e mudanças nos dois lados. so_ocupado: só o começo e o fim.';
COMMENT ON COLUMN public.agendas_ligadas.principal IS '[pessoal] A agenda em que os eventos novos do Mago OS são criados (uma por pessoa).';
COMMENT ON COLUMN public.agendas_ligadas.pode_escrever IS '[sistema] A pessoa pode criar e mudar eventos nela no Google.';
COMMENT ON COLUMN public.agendas_ligadas.ponto_da_leitura IS '[sistema] O syncToken do Google: a próxima leitura traz só o que mudou depois dele.';
COMMENT ON COLUMN public.agendas_ligadas.proxima_em IS '[sistema] Quando a agenda é lida de novo.';
COMMENT ON COLUMN public.agendas_ligadas.sincronizada_em IS '[sistema] A última leitura que deu certo.';
COMMENT ON COLUMN public.agendas_ligadas.erro IS '[sistema] O que deu errado na última leitura, em texto curto e sem segredo.';
COMMENT ON COLUMN public.agendas_ligadas.ligada_em IS '[sistema] Quando a pessoa ligou a agenda.';
ALTER TABLE public.agendas_ligadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agendas_ligadas FORCE ROW LEVEL SECURITY;
-- Como a conexão da pessoa: a dona, os administradores e o trabalho do sistema.
CREATE POLICY agendas_ligadas_da_empresa_ativa ON public.agendas_ligadas FOR ALL TO mago_app
  USING (
    empresa_id = public.empresa_ativa()
    AND (public.pessoa_ativa() IS NULL OR pessoa_id = public.pessoa_ativa()
         OR EXISTS (SELECT 1 FROM public.vinculos v
                     WHERE v.empresa_id = public.empresa_ativa() AND v.pessoa_id = public.pessoa_ativa()
                       AND v.perfil = 'administrador' AND v.situacao = 'ativo')))
  WITH CHECK (
    empresa_id = public.empresa_ativa()
    AND (public.pessoa_ativa() IS NULL OR pessoa_id = public.pessoa_ativa()
         OR EXISTS (SELECT 1 FROM public.vinculos v
                     WHERE v.empresa_id = public.empresa_ativa() AND v.pessoa_id = public.pessoa_ativa()
                       AND v.perfil = 'administrador' AND v.situacao = 'ativo')));

ALTER TABLE public.eventos ADD COLUMN agenda_de_origem_id uuid;
ALTER TABLE public.eventos ADD CONSTRAINT eventos_da_agenda_de_origem FOREIGN KEY (empresa_id, agenda_de_origem_id)
  REFERENCES public.agendas_ligadas (empresa_id, id) ON DELETE CASCADE;
CREATE INDEX eventos_da_agenda_de_origem_idx ON public.eventos (agenda_de_origem_id) WHERE agenda_de_origem_id IS NOT NULL;
COMMENT ON COLUMN public.eventos.agenda_de_origem_id IS
  '[sistema] M13-02: a agenda do Google de onde o evento veio. Tirar a agenda apaga o evento (os criados no Mago OS ficam).';

CREATE TABLE public.eventos_no_google (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  agenda_id uuid NOT NULL,
  id_no_google text NOT NULL CHECK (length(id_no_google) BETWEEN 1 AND 1024),
  evento_id uuid NOT NULL,
  ical_uid text NOT NULL CHECK (length(ical_uid) BETWEEN 1 AND 1024),
  versao text CHECK (length(versao) <= 200),
  resumo text CHECK (resumo ~ '^[0-9a-f]{32}$'),
  mudou_no_google_em timestamptz,
  igual_desde timestamptz NOT NULL DEFAULT now(),
  organiza boolean NOT NULL DEFAULT true,
  so_muda_no_google boolean NOT NULL DEFAULT false,
  serie_no_google text CHECK (length(serie_no_google) BETWEEN 1 AND 1024),
  PRIMARY KEY (agenda_id, id_no_google),
  CONSTRAINT eventos_no_google_um_por_agenda UNIQUE (agenda_id, evento_id),
  CONSTRAINT eventos_no_google_da_agenda FOREIGN KEY (empresa_id, agenda_id)
    REFERENCES public.agendas_ligadas (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT eventos_no_google_do_evento FOREIGN KEY (empresa_id, evento_id)
    REFERENCES public.eventos (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX eventos_no_google_por_uid ON public.eventos_no_google (empresa_id, ical_uid);
CREATE INDEX eventos_no_google_do_evento_idx ON public.eventos_no_google (empresa_id, evento_id);
CREATE INDEX eventos_no_google_da_serie ON public.eventos_no_google (agenda_id, serie_no_google)
  WHERE serie_no_google IS NOT NULL;
COMMENT ON TABLE public.eventos_no_google IS
  'A ligação de cada evento do Mago OS com a cópia dele em cada agenda do Google ligada (decisão 0153).';
COMMENT ON COLUMN public.eventos_no_google.empresa_id IS '[sistema] Empresa do evento.';
COMMENT ON COLUMN public.eventos_no_google.agenda_id IS '[sistema] A agenda ligada onde está a cópia.';
COMMENT ON COLUMN public.eventos_no_google.id_no_google IS '[sistema] O id do evento (ou da ocorrência) no Google.';
COMMENT ON COLUMN public.eventos_no_google.evento_id IS '[sistema] O evento do Mago OS.';
COMMENT ON COLUMN public.eventos_no_google.ical_uid IS '[sistema] O iCalUID: o mesmo convite em várias agendas tem o mesmo (junta em um evento só).';
COMMENT ON COLUMN public.eventos_no_google.versao IS '[sistema] O etag que o Google devolveu na última leitura ou envio (a mesma versão de volta é eco).';
COMMENT ON COLUMN public.eventos_no_google.resumo IS '[sistema] O resumo (hash) do evento quando os dois lados ficaram iguais: outro resumo no Mago OS quer dizer que ele mudou aqui.';
COMMENT ON COLUMN public.eventos_no_google.mudou_no_google_em IS '[sistema] O updated do Google na última leitura ou envio.';
COMMENT ON COLUMN public.eventos_no_google.igual_desde IS '[sistema] Desde quando o Mago OS e o Google estão iguais (para achar a mudança dos dois lados).';
COMMENT ON COLUMN public.eventos_no_google.organiza IS '[sistema] A dona da agenda organiza o evento no Google (senão, o Mago OS só responde ao convite).';
COMMENT ON COLUMN public.eventos_no_google.so_muda_no_google IS '[sistema] Repetição que o Mago OS não sabe guardar: entra ocorrência por ocorrência e só muda no Google.';
COMMENT ON COLUMN public.eventos_no_google.serie_no_google IS '[sistema] Nessas ocorrências, o id da série no Google.';
ALTER TABLE public.eventos_no_google ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eventos_no_google FORCE ROW LEVEL SECURITY;
CREATE POLICY eventos_no_google_da_empresa_ativa ON public.eventos_no_google
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.horarios_ocupados (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  agenda_id uuid NOT NULL,
  pessoa_id uuid NOT NULL,
  id_no_google text CHECK (length(id_no_google) BETWEEN 1 AND 1024),
  inicio_em timestamptz NOT NULL,
  fim_em timestamptz NOT NULL,
  dia_inteiro boolean NOT NULL DEFAULT false,
  CONSTRAINT horarios_ocupados_fim_depois CHECK (fim_em > inicio_em),
  CONSTRAINT horarios_ocupados_da_agenda FOREIGN KEY (empresa_id, agenda_id)
    REFERENCES public.agendas_ligadas (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT horarios_ocupados_da_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE
);
CREATE INDEX horarios_ocupados_por_pessoa ON public.horarios_ocupados (empresa_id, pessoa_id, inicio_em);
CREATE INDEX horarios_ocupados_da_agenda_idx ON public.horarios_ocupados (agenda_id);
COMMENT ON TABLE public.horarios_ocupados IS
  'Os compromissos das agendas do Google ligadas como "só ocupado" e os longos demais para um evento: só o começo e o fim (decisão 0153).';
COMMENT ON COLUMN public.horarios_ocupados.id IS '[sistema] Identificador (UUID v7).';
COMMENT ON COLUMN public.horarios_ocupados.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.horarios_ocupados.agenda_id IS '[sistema] A agenda ligada de onde veio.';
COMMENT ON COLUMN public.horarios_ocupados.pessoa_id IS '[sistema] A pessoa ocupada.';
COMMENT ON COLUMN public.horarios_ocupados.id_no_google IS '[sistema] O id do evento no Google (o evento longo de uma agenda completa).';
COMMENT ON COLUMN public.horarios_ocupados.inicio_em IS '[pessoal] O começo.';
COMMENT ON COLUMN public.horarios_ocupados.fim_em IS '[pessoal] O fim.';
COMMENT ON COLUMN public.horarios_ocupados.dia_inteiro IS '[pessoal] Ocupa os dias inteiros.';
ALTER TABLE public.horarios_ocupados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.horarios_ocupados FORCE ROW LEVEL SECURITY;
CREATE POLICY horarios_ocupados_da_empresa_ativa ON public.horarios_ocupados
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.eventos_a_enviar (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  evento_id uuid NOT NULL,
  agenda_id uuid,
  desde timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (evento_id),
  CONSTRAINT eventos_a_enviar_para_a_agenda FOREIGN KEY (empresa_id, agenda_id)
    REFERENCES public.agendas_ligadas (empresa_id, id) ON DELETE SET NULL (agenda_id),
  CONSTRAINT eventos_a_enviar_do_evento FOREIGN KEY (empresa_id, evento_id)
    REFERENCES public.eventos (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX eventos_a_enviar_por_empresa ON public.eventos_a_enviar (empresa_id);
COMMENT ON TABLE public.eventos_a_enviar IS
  'Os eventos mudados no Mago OS que ainda vão ao Google (decisão 0153). Só ids.';
COMMENT ON COLUMN public.eventos_a_enviar.empresa_id IS '[sistema] Empresa do evento.';
COMMENT ON COLUMN public.eventos_a_enviar.evento_id IS '[sistema] O evento mudado.';
COMMENT ON COLUMN public.eventos_a_enviar.agenda_id IS '[sistema] A agenda escolhida ao criar o evento (nula: a principal de cada pessoa).';
COMMENT ON COLUMN public.eventos_a_enviar.desde IS '[sistema] Desde quando espera o envio.';
ALTER TABLE public.eventos_a_enviar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eventos_a_enviar FORCE ROW LEVEL SECURITY;
CREATE POLICY eventos_a_enviar_da_empresa_ativa ON public.eventos_a_enviar
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- Marca o evento para ir ao Google, se a empresa tem alguma agenda ligada e a mudança não veio do próprio Google.
-- Dona da tabela: a política das agendas esconde as agendas dos colegas de quem mexe no evento.
CREATE FUNCTION public.marcar_evento_a_enviar() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_empresa uuid;
    v_evento uuid;
  BEGIN
    IF coalesce(current_setting('mago.vindo_do_google', true), '') = 'sim' THEN RETURN NULL; END IF;
    IF TG_TABLE_NAME = 'eventos' THEN
      v_empresa := NEW.empresa_id; v_evento := NEW.id;
    ELSIF TG_OP = 'DELETE' THEN
      v_empresa := OLD.empresa_id; v_evento := OLD.evento_id;
    ELSE
      v_empresa := NEW.empresa_id; v_evento := NEW.evento_id;
    END IF;
    IF EXISTS (SELECT 1 FROM agendas_ligadas a WHERE a.empresa_id = v_empresa)
       AND EXISTS (SELECT 1 FROM eventos e WHERE e.id = v_evento) THEN
      INSERT INTO eventos_a_enviar (empresa_id, evento_id) VALUES (v_empresa, v_evento)
        ON CONFLICT (evento_id) DO UPDATE SET desde = now();
    END IF;
    RETURN NULL;
  END
  $$;
CREATE TRIGGER eventos_vao_ao_google AFTER INSERT OR UPDATE ON public.eventos
  FOR EACH ROW EXECUTE FUNCTION public.marcar_evento_a_enviar();
CREATE TRIGGER participantes_vao_ao_google AFTER INSERT OR UPDATE OR DELETE ON public.participantes_de_evento
  FOR EACH ROW EXECUTE FUNCTION public.marcar_evento_a_enviar();

-- A conexão desligada ou parada tira as agendas dela (e, com elas, os eventos que vieram delas e os horários).
CREATE FUNCTION public.tirar_agendas_da_conexao() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF NEW.estado IN ('desligada', 'parada') AND OLD.estado IS DISTINCT FROM NEW.estado THEN
      DELETE FROM agendas_ligadas WHERE empresa_id = NEW.empresa_id AND conexao_id = NEW.id;
    END IF;
    RETURN NULL;
  END
  $$;
CREATE TRIGGER conexoes_tiram_agendas AFTER UPDATE OF estado ON public.conexoes
  FOR EACH ROW EXECUTE FUNCTION public.tirar_agendas_da_conexao();

-- As empresas com agenda a ler ou evento a enviar (só ids), para a fila.
CREATE FUNCTION public.empresas_com_agendas_a_cuidar() RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT a.empresa_id FROM public.agendas_ligadas a
      JOIN public.conexoes c ON c.id = a.conexao_id AND c.estado = 'funcionando'
     WHERE a.proxima_em <= now()
    UNION
    SELECT e.empresa_id FROM public.eventos_a_enviar e
  $$;
REVOKE EXECUTE ON FUNCTION public.empresas_com_agendas_a_cuidar() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.empresas_com_agendas_a_cuidar() TO mago_app;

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
  'agente_prova_passou', 'agente_prova_barrou', 'agente_prova_caiu', 'agente_prova_sem_rodar',
  'voz_em_tempo_real_perto_do_limite',
  'rotina_sem_etiqueta', 'voz_reserva_entrou',
  'conexao_caiu', 'conexoes_paradas', 'agenda_mudou_nos_dois_lados'));

-- Down Migration
DELETE FROM public.avisos WHERE tipo = 'agenda_mudou_nos_dois_lados';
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
  'agente_prova_passou', 'agente_prova_barrou', 'agente_prova_caiu', 'agente_prova_sem_rodar',
  'voz_em_tempo_real_perto_do_limite',
  'rotina_sem_etiqueta', 'voz_reserva_entrou',
  'conexao_caiu', 'conexoes_paradas'));
DROP FUNCTION public.empresas_com_agendas_a_cuidar();
DROP TRIGGER conexoes_tiram_agendas ON public.conexoes;
DROP FUNCTION public.tirar_agendas_da_conexao();
DROP TRIGGER participantes_vao_ao_google ON public.participantes_de_evento;
DROP TRIGGER eventos_vao_ao_google ON public.eventos;
DROP FUNCTION public.marcar_evento_a_enviar();
DROP TABLE public.eventos_a_enviar;
DROP TABLE public.horarios_ocupados;
DROP TABLE public.eventos_no_google;
DELETE FROM public.eventos WHERE agenda_de_origem_id IS NOT NULL;
ALTER TABLE public.eventos DROP COLUMN agenda_de_origem_id;
DROP TABLE public.agendas_ligadas;
