-- Up Migration
-- M13-01 (decisão 0152): a base das integrações ligadas direto ao núcleo. Explicado em docs/banco/decisoes.md, seção 143.
--
-- 1. conexoes: a ligação com um provedor (agenda, caixa de e-mail), da empresa ou de uma pessoa. O token e a senha
--    ficam só cifrados pelo cofre da empresa (decisão 0021) e nunca saem pela API. A conexão da pessoa só aparece,
--    também no banco, para ela, para os administradores e para o trabalho do sistema.
-- 2. pedidos_de_conexao: o login na página do provedor em andamento (state e PKCE), de uso único, por 10 minutos.
-- 3. esperas_de_conexao: o trabalho que depende de uma conexão caída espera aqui (só ids) e volta para a fila quando
--    ela volta.
-- 4. A pessoa sai da empresa: as conexões dela param na hora (a fila cancela a autorização no provedor, apaga o
--    segredo e avisa os administradores com a lista do que dependia delas); as da empresa que estavam com ela passam
--    aos administradores.

CREATE TABLE public.conexoes (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  provedor text NOT NULL CHECK (provedor ~ '^[a-z][a-z0-9_]{1,39}$'),
  tipo text NOT NULL CHECK (tipo IN ('empresa', 'pessoa')),
  dona_id uuid,
  responsavel_id uuid,
  conectada_por uuid,
  forma text NOT NULL CHECK (forma IN ('login', 'senha')),
  via text NOT NULL DEFAULT 'direto' CHECK (via IN ('direto')),
  conta text NOT NULL CHECK (length(trim(conta)) BETWEEN 1 AND 320),
  permissoes text[] NOT NULL DEFAULT '{}' CHECK (cardinality(permissoes) <= 20),
  configuracao jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(configuracao) = 'object' AND octet_length(configuracao::text) <= 2000),
  segredo_cifrado bytea CHECK (octet_length(segredo_cifrado) BETWEEN 29 AND 20000),
  estado text NOT NULL DEFAULT 'funcionando'
    CHECK (estado IN ('funcionando', 'autorizacao_vencida', 'provedor_fora', 'parada', 'desligada')),
  ultimo_erro text CHECK (length(ultimo_erro) BETWEEN 1 AND 300),
  falhas_seguidas integer NOT NULL DEFAULT 0 CHECK (falhas_seguidas >= 0),
  fora_desde timestamptz,
  avisada_em timestamptz,
  testada_em timestamptz,
  proximo_teste_em timestamptz,
  saida_de uuid,
  conectada_em timestamptz NOT NULL DEFAULT now(),
  atualizada_em timestamptz NOT NULL DEFAULT now(),
  desligada_em timestamptz,
  desligada_por uuid,
  CONSTRAINT conexoes_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT conexoes_da_dona FOREIGN KEY (empresa_id, dona_id) REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT conexoes_do_responsavel FOREIGN KEY (empresa_id, responsavel_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT conexoes_de_quem_conectou FOREIGN KEY (empresa_id, conectada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT conexoes_de_quem_desligou FOREIGN KEY (empresa_id, desligada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT conexoes_dona_so_da_pessoa CHECK ((tipo = 'pessoa') = (dona_id IS NOT NULL)),
  CONSTRAINT conexoes_a_pessoa_cuida_da_sua CHECK (tipo = 'empresa' OR responsavel_id = dona_id),
  CONSTRAINT conexoes_funcionando_com_segredo CHECK (estado IN ('parada', 'desligada') OR segredo_cifrado IS NOT NULL),
  CONSTRAINT conexoes_desligada_sem_segredo CHECK (estado <> 'desligada' OR segredo_cifrado IS NULL),
  CONSTRAINT conexoes_erro_explicado CHECK (estado IN ('funcionando', 'desligada') OR ultimo_erro IS NOT NULL)
);
-- A mesma conta do mesmo provedor não entra duas vezes para a mesma dona (ou para a empresa): reconectar reaproveita.
CREATE UNIQUE INDEX conexoes_uma_por_conta ON public.conexoes
  (empresa_id, provedor, tipo, coalesce(dona_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(conta))
  WHERE estado <> 'desligada';
CREATE INDEX conexoes_a_cuidar ON public.conexoes (proximo_teste_em) WHERE estado IN ('funcionando', 'provedor_fora');
CREATE INDEX conexoes_da_dona_idx ON public.conexoes (empresa_id, dona_id) WHERE dona_id IS NOT NULL;
COMMENT ON TABLE public.conexoes IS
  'Conexões com provedores de fora (agendas, caixas de e-mail), da empresa ou de uma pessoa (decisão 0152). O token e a senha ficam só cifrados.';
COMMENT ON COLUMN public.conexoes.id IS '[sistema] Identificador da conexão (UUID v7).';
COMMENT ON COLUMN public.conexoes.empresa_id IS '[sistema] Empresa da conexão.';
COMMENT ON COLUMN public.conexoes.provedor IS '[empresa] Provedor no catálogo do núcleo (ex.: google_agenda).';
COMMENT ON COLUMN public.conexoes.tipo IS '[empresa] empresa: serve a empresa toda. pessoa: só a dona conecta e usa.';
COMMENT ON COLUMN public.conexoes.dona_id IS '[sistema] A pessoa dona, só nas conexões do tipo pessoa.';
COMMENT ON COLUMN public.conexoes.responsavel_id IS '[sistema] Quem recebe os avisos da conexão. Nulo numa conexão da empresa cujo responsável saiu: os administradores recebem.';
COMMENT ON COLUMN public.conexoes.conectada_por IS '[sistema] Quem conectou.';
COMMENT ON COLUMN public.conexoes.forma IS '[sistema] login (página do provedor, OAuth) ou senha (guardada no cofre).';
COMMENT ON COLUMN public.conexoes.via IS '[sistema] Por onde fala com o provedor. Hoje sempre direto; um intermediário pode entrar depois.';
COMMENT ON COLUMN public.conexoes.conta IS '[pessoal] A conta no provedor (ex.: o e-mail), para a pessoa reconhecer.';
COMMENT ON COLUMN public.conexoes.permissoes IS '[sistema] As permissões que o provedor de fato concedeu (ex.: os escopos do OAuth).';
COMMENT ON COLUMN public.conexoes.configuracao IS '[empresa] Dados da conexão que não são segredo (ex.: o servidor e a porta do IMAP).';
COMMENT ON COLUMN public.conexoes.segredo_cifrado IS '[sensivel] Os tokens ou a senha, cifrados pelo cofre da empresa (AES-256-GCM). Nunca sai pela API.';
COMMENT ON COLUMN public.conexoes.estado IS '[sistema] funcionando, autorizacao_vencida, provedor_fora, parada (a pessoa saiu) ou desligada.';
COMMENT ON COLUMN public.conexoes.ultimo_erro IS '[sistema] O que deu errado, em texto curto e sem segredo.';
COMMENT ON COLUMN public.conexoes.falhas_seguidas IS '[sistema] Falhas seguidas desde o último uso que deu certo.';
COMMENT ON COLUMN public.conexoes.fora_desde IS '[sistema] Desde quando a conexão não está funcionando (nulo: funcionando).';
COMMENT ON COLUMN public.conexoes.avisada_em IS '[sistema] O último aviso de que a conexão caiu (volta a cada 3 dias enquanto ela estiver caída).';
COMMENT ON COLUMN public.conexoes.testada_em IS '[sistema] O último teste ou uso.';
COMMENT ON COLUMN public.conexoes.proximo_teste_em IS '[sistema] Quando a fila testa de novo (a cada hora; com o provedor fora, a cada 15 minutos).';
COMMENT ON COLUMN public.conexoes.saida_de IS '[sistema] A pessoa ligada à conexão que saiu da empresa; a fila cancela a autorização (se a conexão era dela) e avisa os administradores, e limpa a marca.';
COMMENT ON COLUMN public.conexoes.conectada_em IS '[sistema] Quando a conexão foi feita.';
COMMENT ON COLUMN public.conexoes.atualizada_em IS '[sistema] Última mudança.';
COMMENT ON COLUMN public.conexoes.desligada_em IS '[sistema] Quando foi desligada.';
COMMENT ON COLUMN public.conexoes.desligada_por IS '[sistema] Quem desligou.';

ALTER TABLE public.conexoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conexoes FORCE ROW LEVEL SECURITY;
-- A conexão da pessoa só aparece para ela, para os administradores e para o trabalho do sistema (sem pessoa ativa).
CREATE POLICY conexoes_da_empresa_ativa ON public.conexoes FOR ALL TO mago_app
  USING (
    empresa_id = public.empresa_ativa()
    AND (tipo = 'empresa' OR public.pessoa_ativa() IS NULL OR dona_id = public.pessoa_ativa()
         OR EXISTS (SELECT 1 FROM public.vinculos v
                     WHERE v.empresa_id = public.empresa_ativa() AND v.pessoa_id = public.pessoa_ativa()
                       AND v.perfil = 'administrador' AND v.situacao = 'ativo')))
  WITH CHECK (
    empresa_id = public.empresa_ativa()
    AND (tipo = 'empresa' OR public.pessoa_ativa() IS NULL OR dona_id = public.pessoa_ativa()
         OR EXISTS (SELECT 1 FROM public.vinculos v
                     WHERE v.empresa_id = public.empresa_ativa() AND v.pessoa_id = public.pessoa_ativa()
                       AND v.perfil = 'administrador' AND v.situacao = 'ativo')));

CREATE TABLE public.pedidos_de_conexao (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  pessoa_id uuid NOT NULL,
  provedor text NOT NULL CHECK (provedor ~ '^[a-z][a-z0-9_]{1,39}$'),
  tipo text NOT NULL CHECK (tipo IN ('empresa', 'pessoa')),
  conexao_id uuid,
  resumo_do_estado text NOT NULL UNIQUE CHECK (resumo_do_estado ~ '^[0-9a-f]{64}$'),
  verificador_cifrado bytea NOT NULL CHECK (octet_length(verificador_cifrado) BETWEEN 29 AND 500),
  vence_em timestamptz NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pedidos_de_conexao_de_quem_pediu FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE,
  CONSTRAINT pedidos_de_conexao_da_conexao FOREIGN KEY (empresa_id, conexao_id)
    REFERENCES public.conexoes (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX pedidos_de_conexao_vencidos ON public.pedidos_de_conexao (vence_em);
COMMENT ON TABLE public.pedidos_de_conexao IS
  'O login na página do provedor em andamento (state e PKCE do OAuth), de uso único e por 10 minutos (decisão 0152).';
COMMENT ON COLUMN public.pedidos_de_conexao.id IS '[sistema] Identificador do pedido (UUID v7).';
COMMENT ON COLUMN public.pedidos_de_conexao.empresa_id IS '[sistema] Empresa do pedido.';
COMMENT ON COLUMN public.pedidos_de_conexao.pessoa_id IS '[sistema] Quem abriu o login (só ela conclui).';
COMMENT ON COLUMN public.pedidos_de_conexao.provedor IS '[sistema] Provedor do login.';
COMMENT ON COLUMN public.pedidos_de_conexao.tipo IS '[sistema] Tipo da conexão que vai nascer (empresa ou pessoa).';
COMMENT ON COLUMN public.pedidos_de_conexao.conexao_id IS '[sistema] A conexão que está sendo reconectada (nulo: conexão nova).';
COMMENT ON COLUMN public.pedidos_de_conexao.resumo_do_estado IS '[sistema] SHA-256 do state enviado ao provedor (o state em si não fica guardado).';
COMMENT ON COLUMN public.pedidos_de_conexao.verificador_cifrado IS '[sensivel] O verificador do PKCE, cifrado pelo cofre da empresa.';
COMMENT ON COLUMN public.pedidos_de_conexao.vence_em IS '[sistema] Depois disso o login não é mais aceito.';
COMMENT ON COLUMN public.pedidos_de_conexao.criado_em IS '[sistema] Quando o login foi aberto.';

ALTER TABLE public.pedidos_de_conexao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedidos_de_conexao FORCE ROW LEVEL SECURITY;
CREATE POLICY pedidos_de_conexao_de_quem_pediu ON public.pedidos_de_conexao FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa() AND (public.pessoa_ativa() IS NULL OR pessoa_id = public.pessoa_ativa()))
  WITH CHECK (empresa_id = public.empresa_ativa() AND (public.pessoa_ativa() IS NULL OR pessoa_id = public.pessoa_ativa()));

CREATE TABLE public.esperas_de_conexao (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  conexao_id uuid NOT NULL,
  fila text NOT NULL CHECK (fila ~ '^[a-z][a-z0-9_-]{1,63}$'),
  dados jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(dados) = 'object' AND octet_length(dados::text) <= 2000),
  criada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT esperas_de_conexao_da_conexao FOREIGN KEY (empresa_id, conexao_id)
    REFERENCES public.conexoes (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX esperas_de_conexao_por_conexao ON public.esperas_de_conexao (conexao_id, id);
COMMENT ON TABLE public.esperas_de_conexao IS
  'Trabalho que depende de uma conexão caída: espera aqui e volta para a fila, na ordem, quando ela volta (decisão 0152).';
COMMENT ON COLUMN public.esperas_de_conexao.id IS '[sistema] Identificador da espera (UUID v7, também a ordem de chegada).';
COMMENT ON COLUMN public.esperas_de_conexao.empresa_id IS '[sistema] Empresa do trabalho.';
COMMENT ON COLUMN public.esperas_de_conexao.conexao_id IS '[sistema] A conexão de que o trabalho depende.';
COMMENT ON COLUMN public.esperas_de_conexao.fila IS '[sistema] A fila para onde o trabalho volta.';
COMMENT ON COLUMN public.esperas_de_conexao.dados IS '[sistema] Os dados do trabalho, só com ids (nunca conteúdo de e-mail ou evento).';
COMMENT ON COLUMN public.esperas_de_conexao.criada_em IS '[sistema] Quando o trabalho começou a esperar.';

ALTER TABLE public.esperas_de_conexao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.esperas_de_conexao FORCE ROW LEVEL SECURITY;
CREATE POLICY esperas_de_conexao_da_empresa_ativa ON public.esperas_de_conexao FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A pessoa saiu da empresa: as conexões dela param na hora (nada mais usa), e as da empresa que estavam com ela ficam
-- sem responsável (os administradores recebem). A fila cancela a autorização no provedor, apaga o segredo e avisa.
CREATE FUNCTION public.parar_conexoes_do_vinculo() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  BEGIN
    UPDATE public.conexoes
       SET estado = 'parada', ultimo_erro = 'A pessoa saiu da empresa.', fora_desde = coalesce(fora_desde, now()),
           saida_de = NEW.pessoa_id, proximo_teste_em = NULL, atualizada_em = now()
     WHERE empresa_id = NEW.empresa_id AND dona_id = NEW.pessoa_id AND estado <> 'desligada';
    UPDATE public.conexoes SET responsavel_id = NULL, saida_de = NEW.pessoa_id, atualizada_em = now()
     WHERE empresa_id = NEW.empresa_id AND tipo = 'empresa' AND responsavel_id = NEW.pessoa_id
       AND estado <> 'desligada';
    DELETE FROM public.pedidos_de_conexao WHERE empresa_id = NEW.empresa_id AND pessoa_id = NEW.pessoa_id;
    RETURN NEW;
  END
  $$;
REVOKE EXECUTE ON FUNCTION public.parar_conexoes_do_vinculo() FROM PUBLIC;
CREATE TRIGGER parar_conexoes AFTER UPDATE OF situacao ON public.vinculos
  FOR EACH ROW WHEN (NEW.situacao <> 'ativo' AND OLD.situacao = 'ativo')
  EXECUTE FUNCTION public.parar_conexoes_do_vinculo();

-- Empresas com algo das integrações a cuidar (só ids): teste na hora, pessoa que saiu, trabalho esperando uma conexão
-- que voltou, aviso a dar e login vencido para limpar.
CREATE FUNCTION public.empresas_com_integracoes_a_cuidar() RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT c.empresa_id FROM public.conexoes c
     WHERE (c.estado IN ('funcionando', 'provedor_fora') AND c.proximo_teste_em <= now())
        OR c.saida_de IS NOT NULL
        OR (c.estado IN ('autorizacao_vencida', 'provedor_fora')
            AND (c.avisada_em IS NULL OR c.avisada_em < now() - interval '3 days'))
    UNION
    SELECT e.empresa_id FROM public.esperas_de_conexao e
      JOIN public.conexoes c ON c.id = e.conexao_id AND c.estado = 'funcionando'
    UNION
    SELECT p.empresa_id FROM public.pedidos_de_conexao p WHERE p.vence_em < now()
  $$;
REVOKE EXECUTE ON FUNCTION public.empresas_com_integracoes_a_cuidar() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.empresas_com_integracoes_a_cuidar() TO mago_app;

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

-- Down Migration
DELETE FROM public.avisos WHERE tipo IN ('conexao_caiu', 'conexoes_paradas');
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
  'rotina_sem_etiqueta', 'voz_reserva_entrou'));
DROP FUNCTION public.empresas_com_integracoes_a_cuidar();
DROP TRIGGER parar_conexoes ON public.vinculos;
DROP FUNCTION public.parar_conexoes_do_vinculo();
DROP TABLE public.esperas_de_conexao;
DROP TABLE public.pedidos_de_conexao;
DROP TABLE public.conexoes;
