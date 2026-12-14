-- M11-06: a central de ajuda pública (contrato em contratos/src/atendimento/central.ts, decisão 0109).
-- 1. centrais_de_ajuda: a configuração de cada empresa (endereço público único, ligada ou não, título, cor e a
--    categoria e a fila dos chamados do "não achei").
-- 2. categorias_da_ajuda, artigos_de_ajuda (artigos e perguntas frequentes, rascunho ou publicado, com os números de
--    leitura e do "isto ajudou?") e imagens_de_artigo (no depósito, conferidas pelo antivírus).
-- 3. trechos_de_artigo: os trechos só dos artigos publicados (rascunho nunca entra), com a mesma busca da base de
--    conhecimento, para a página pública e para os agentes.
-- 4. pedidos_da_central: os votos e os "não achei" de cada endereço de internet (resumo), para os limites.
-- 5. central_do_endereco: a página pública acha a empresa pelo endereço (só o id, e só com a central ligada).
-- 6. Aviso novo artigo_sugerido: um agente sugeriu um artigo a partir de um chamado (rascunho para uma pessoa).
-- Explicado em docs/banco/decisoes.md, seção 111.

-- Up Migration

CREATE TABLE public.centrais_de_ajuda (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas (id) ON DELETE CASCADE,
  endereco text NOT NULL CHECK (endereco ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' AND endereco !~ '--'),
  ligada boolean NOT NULL DEFAULT false,
  titulo text NOT NULL DEFAULT 'Central de ajuda' CHECK (length(trim(titulo)) BETWEEN 1 AND 80),
  boas_vindas text CHECK (length(boas_vindas) <= 300),
  cor text NOT NULL DEFAULT '#4f46e5' CHECK (cor ~ '^#[0-9a-f]{6}$'),
  categoria_do_chamado_id uuid,
  fila_do_chamado_id uuid,
  atualizada_por uuid,
  atualizada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT centrais_de_ajuda_endereco_unico UNIQUE (endereco),
  CONSTRAINT centrais_de_ajuda_categoria FOREIGN KEY (empresa_id, categoria_do_chamado_id)
    REFERENCES public.categorias_de_chamado (empresa_id, id) ON DELETE SET NULL (categoria_do_chamado_id),
  CONSTRAINT centrais_de_ajuda_fila FOREIGN KEY (empresa_id, fila_do_chamado_id)
    REFERENCES public.filas_de_atendimento (empresa_id, id) ON DELETE SET NULL (fila_do_chamado_id),
  CONSTRAINT centrais_de_ajuda_atualizada_por FOREIGN KEY (empresa_id, atualizada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id)
);
COMMENT ON TABLE public.centrais_de_ajuda IS
  'A central de ajuda pública de cada empresa (M11-06): o endereço, se está no ar, o título, a cor e o destino do "não achei".';
COMMENT ON COLUMN public.centrais_de_ajuda.empresa_id IS '[sistema] Empresa (uma central por empresa).';
COMMENT ON COLUMN public.centrais_de_ajuda.endereco IS
  '[empresa] O endereço público (letras minúsculas, números e hífen; único entre todas as empresas).';
COMMENT ON COLUMN public.centrais_de_ajuda.ligada IS '[empresa] Se a página pública está no ar.';
COMMENT ON COLUMN public.centrais_de_ajuda.titulo IS '[empresa] O título da página pública.';
COMMENT ON COLUMN public.centrais_de_ajuda.boas_vindas IS '[empresa] O texto de boas-vindas da página pública.';
COMMENT ON COLUMN public.centrais_de_ajuda.cor IS '[empresa] A cor da marca na página pública (#rrggbb).';
COMMENT ON COLUMN public.centrais_de_ajuda.categoria_do_chamado_id IS
  '[empresa] A categoria dos chamados do "não achei" (nula: sem categoria).';
COMMENT ON COLUMN public.centrais_de_ajuda.fila_do_chamado_id IS
  '[empresa] A fila dos chamados do "não achei" (nula: a da categoria, ou a padrão).';
COMMENT ON COLUMN public.centrais_de_ajuda.atualizada_por IS
  '[sistema] A pessoa da última mudança (cadastra o contato novo que chega pelo "não achei").';
COMMENT ON COLUMN public.centrais_de_ajuda.atualizada_em IS '[sistema] Última mudança.';

CREATE TABLE public.categorias_da_ajuda (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 80),
  descricao text CHECK (length(descricao) <= 200),
  ordem integer NOT NULL DEFAULT 0 CHECK (ordem BETWEEN 0 AND 9999),
  criada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT categorias_da_ajuda_id_da_empresa UNIQUE (empresa_id, id)
);
CREATE UNIQUE INDEX categorias_da_ajuda_nome ON public.categorias_da_ajuda (empresa_id, lower(trim(nome)));
COMMENT ON TABLE public.categorias_da_ajuda IS 'As categorias da central de ajuda (M11-06), na ordem escolhida.';
COMMENT ON COLUMN public.categorias_da_ajuda.id IS '[sistema] Identificador da categoria.';
COMMENT ON COLUMN public.categorias_da_ajuda.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.categorias_da_ajuda.nome IS '[empresa] Nome da categoria.';
COMMENT ON COLUMN public.categorias_da_ajuda.descricao IS '[empresa] Uma frase sobre o que a categoria cobre.';
COMMENT ON COLUMN public.categorias_da_ajuda.ordem IS '[empresa] A posição na página (menor primeiro).';
COMMENT ON COLUMN public.categorias_da_ajuda.criada_em IS '[sistema] Quando foi criada.';

CREATE TABLE public.artigos_de_ajuda (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  categoria_id uuid,
  tipo text NOT NULL CHECK (tipo IN ('artigo', 'pergunta')),
  titulo text NOT NULL CHECK (length(trim(titulo)) BETWEEN 1 AND 200),
  texto text NOT NULL CHECK (length(trim(texto)) >= 1 AND length(texto) <= 100000),
  situacao text NOT NULL DEFAULT 'rascunho' CHECK (situacao IN ('rascunho', 'publicado')),
  ordem integer NOT NULL DEFAULT 0 CHECK (ordem BETWEEN 0 AND 9999),
  escrito_por uuid,
  escrito_por_agente_id uuid,
  sugerido_do_chamado_id uuid,
  publicado_por uuid,
  publicado_em timestamptz,
  leituras integer NOT NULL DEFAULT 0 CHECK (leituras >= 0),
  ajudou integer NOT NULL DEFAULT 0 CHECK (ajudou >= 0),
  nao_ajudou integer NOT NULL DEFAULT 0 CHECK (nao_ajudou >= 0),
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT artigos_de_ajuda_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT artigos_de_ajuda_categoria FOREIGN KEY (empresa_id, categoria_id)
    REFERENCES public.categorias_da_ajuda (empresa_id, id) ON DELETE SET NULL (categoria_id),
  CONSTRAINT artigos_de_ajuda_escrito_por FOREIGN KEY (empresa_id, escrito_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT artigos_de_ajuda_agente FOREIGN KEY (empresa_id, escrito_por_agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (escrito_por_agente_id),
  CONSTRAINT artigos_de_ajuda_chamado FOREIGN KEY (empresa_id, sugerido_do_chamado_id)
    REFERENCES public.chamados (empresa_id, id),
  CONSTRAINT artigos_de_ajuda_publicado_por FOREIGN KEY (empresa_id, publicado_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT artigos_de_ajuda_publicado CHECK ((situacao = 'publicado') = (publicado_em IS NOT NULL))
);
CREATE INDEX artigos_de_ajuda_da_empresa ON public.artigos_de_ajuda (empresa_id, situacao, categoria_id, ordem);
COMMENT ON TABLE public.artigos_de_ajuda IS
  'Os artigos e as perguntas frequentes da central de ajuda (M11-06). Só o publicado aparece na página pública.';
COMMENT ON COLUMN public.artigos_de_ajuda.id IS '[sistema] Identificador do artigo.';
COMMENT ON COLUMN public.artigos_de_ajuda.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.artigos_de_ajuda.categoria_id IS '[empresa] Categoria (nula: sem categoria).';
COMMENT ON COLUMN public.artigos_de_ajuda.tipo IS '[empresa] artigo (página própria) ou pergunta (pergunta frequente, abre na lista).';
COMMENT ON COLUMN public.artigos_de_ajuda.titulo IS '[empresa] Título (ou a pergunta).';
COMMENT ON COLUMN public.artigos_de_ajuda.texto IS '[empresa] O texto (Markdown simples, com imagens da própria central).';
COMMENT ON COLUMN public.artigos_de_ajuda.situacao IS '[empresa] rascunho (só a equipe vê) ou publicado.';
COMMENT ON COLUMN public.artigos_de_ajuda.ordem IS '[empresa] A posição dentro da categoria (menor primeiro).';
COMMENT ON COLUMN public.artigos_de_ajuda.escrito_por IS '[sistema] A pessoa que escreveu.';
COMMENT ON COLUMN public.artigos_de_ajuda.escrito_por_agente_id IS '[sistema] O agente que sugeriu (sugerir_artigo).';
COMMENT ON COLUMN public.artigos_de_ajuda.sugerido_do_chamado_id IS '[sistema] O chamado resolvido de onde veio a sugestão.';
COMMENT ON COLUMN public.artigos_de_ajuda.publicado_por IS '[sistema] A pessoa que publicou.';
COMMENT ON COLUMN public.artigos_de_ajuda.publicado_em IS '[sistema] Quando foi publicado (nulo no rascunho).';
COMMENT ON COLUMN public.artigos_de_ajuda.leituras IS '[sistema] Quantas vezes a página pública do artigo foi aberta.';
COMMENT ON COLUMN public.artigos_de_ajuda.ajudou IS '[sistema] Quantos responderam "isto ajudou? sim".';
COMMENT ON COLUMN public.artigos_de_ajuda.nao_ajudou IS '[sistema] Quantos responderam "isto ajudou? não".';
COMMENT ON COLUMN public.artigos_de_ajuda.criado_em IS '[sistema] Quando foi criado.';
COMMENT ON COLUMN public.artigos_de_ajuda.atualizado_em IS '[sistema] Última mudança no texto.';

CREATE TABLE public.imagens_de_artigo (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  artigo_id uuid NOT NULL,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 200),
  tipo text NOT NULL CHECK (tipo IN ('image/jpeg', 'image/png', 'image/webp')),
  tamanho bigint NOT NULL CHECK (tamanho BETWEEN 1 AND 5242880),
  caminho text NOT NULL CHECK (length(caminho) BETWEEN 1 AND 300),
  enviada_por uuid,
  enviada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT imagens_de_artigo_artigo FOREIGN KEY (empresa_id, artigo_id)
    REFERENCES public.artigos_de_ajuda (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT imagens_de_artigo_pessoa FOREIGN KEY (empresa_id, enviada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id)
);
CREATE INDEX imagens_de_artigo_do_artigo ON public.imagens_de_artigo (empresa_id, artigo_id);
COMMENT ON TABLE public.imagens_de_artigo IS
  'As imagens dos artigos da central (M11-06): PNG, JPG ou WebP até 5 MB, no depósito, conferidas pelo antivírus.';
COMMENT ON COLUMN public.imagens_de_artigo.id IS '[sistema] Identificador da imagem (vai no texto do artigo).';
COMMENT ON COLUMN public.imagens_de_artigo.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.imagens_de_artigo.artigo_id IS '[sistema] Artigo.';
COMMENT ON COLUMN public.imagens_de_artigo.nome IS '[empresa] Nome do arquivo.';
COMMENT ON COLUMN public.imagens_de_artigo.tipo IS '[sistema] Formato: image/jpeg, image/png ou image/webp.';
COMMENT ON COLUMN public.imagens_de_artigo.tamanho IS '[sistema] Tamanho em bytes (até 5 MB).';
COMMENT ON COLUMN public.imagens_de_artigo.caminho IS '[sistema] Onde a imagem está no depósito.';
COMMENT ON COLUMN public.imagens_de_artigo.enviada_por IS '[sistema] A pessoa que enviou.';
COMMENT ON COLUMN public.imagens_de_artigo.enviada_em IS '[sistema] Quando foi enviada.';

CREATE TABLE public.trechos_de_artigo (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  artigo_id uuid NOT NULL,
  ordem integer NOT NULL CHECK (ordem >= 1),
  secao text CHECK (length(secao) <= 200),
  texto text NOT NULL CHECK (length(trim(texto)) >= 1 AND length(texto) <= 4000),
  busca tsvector NOT NULL GENERATED ALWAYS AS (
    setweight(to_tsvector('public.portugues_sem_acento'::regconfig, coalesce(secao, '')), 'A')
    || setweight(to_tsvector('public.portugues_sem_acento'::regconfig, texto), 'B')
  ) STORED,
  CONSTRAINT trechos_de_artigo_artigo FOREIGN KEY (empresa_id, artigo_id)
    REFERENCES public.artigos_de_ajuda (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT trechos_de_artigo_ordem UNIQUE (artigo_id, ordem)
);
CREATE INDEX trechos_de_artigo_busca ON public.trechos_de_artigo USING gin (busca);
CREATE INDEX trechos_de_artigo_da_empresa ON public.trechos_de_artigo (empresa_id, artigo_id);
COMMENT ON TABLE public.trechos_de_artigo IS
  'Os trechos dos artigos publicados da central (M11-06), que a busca pública e a dos agentes procuram. Rascunho não tem trecho.';
COMMENT ON COLUMN public.trechos_de_artigo.id IS '[sistema] Identificador do trecho.';
COMMENT ON COLUMN public.trechos_de_artigo.empresa_id IS '[sistema] Empresa (a mesma do artigo).';
COMMENT ON COLUMN public.trechos_de_artigo.artigo_id IS '[sistema] Artigo de onde veio.';
COMMENT ON COLUMN public.trechos_de_artigo.ordem IS '[sistema] Posição do trecho no artigo.';
COMMENT ON COLUMN public.trechos_de_artigo.secao IS '[empresa] O título do artigo ou da seção em que o trecho está.';
COMMENT ON COLUMN public.trechos_de_artigo.texto IS '[empresa] O texto do trecho.';
COMMENT ON COLUMN public.trechos_de_artigo.busca IS '[sistema] As palavras do trecho para a busca (gerada pelo banco).';

CREATE TABLE public.pedidos_da_central (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('voto', 'nao_achei')),
  artigo_id uuid,
  ip_hash text NOT NULL CHECK (length(ip_hash) = 64),
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pedidos_da_central_artigo FOREIGN KEY (empresa_id, artigo_id)
    REFERENCES public.artigos_de_ajuda (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX pedidos_da_central_por_ip ON public.pedidos_da_central (empresa_id, tipo, ip_hash, criado_em);
COMMENT ON TABLE public.pedidos_da_central IS
  'Os votos e os "não achei" da página pública da central (M11-06), para os limites; saem depois de um dia.';
COMMENT ON COLUMN public.pedidos_da_central.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.pedidos_da_central.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.pedidos_da_central.tipo IS '[sistema] voto ("isto ajudou?") ou nao_achei (abriu chamado).';
COMMENT ON COLUMN public.pedidos_da_central.artigo_id IS '[sistema] O artigo votado.';
COMMENT ON COLUMN public.pedidos_da_central.ip_hash IS '[sensivel] Resumo (SHA-256 com sal) do endereço de internet; o endereço não é guardado.';
COMMENT ON COLUMN public.pedidos_da_central.criado_em IS '[sistema] Quando.';

ALTER TABLE public.centrais_de_ajuda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.centrais_de_ajuda FORCE ROW LEVEL SECURITY;
ALTER TABLE public.categorias_da_ajuda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categorias_da_ajuda FORCE ROW LEVEL SECURITY;
ALTER TABLE public.artigos_de_ajuda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artigos_de_ajuda FORCE ROW LEVEL SECURITY;
ALTER TABLE public.imagens_de_artigo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.imagens_de_artigo FORCE ROW LEVEL SECURITY;
ALTER TABLE public.trechos_de_artigo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trechos_de_artigo FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pedidos_da_central ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedidos_da_central FORCE ROW LEVEL SECURITY;
CREATE POLICY centrais_de_ajuda_da_empresa_ativa ON public.centrais_de_ajuda
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY categorias_da_ajuda_da_empresa_ativa ON public.categorias_da_ajuda
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY artigos_de_ajuda_da_empresa_ativa ON public.artigos_de_ajuda
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY imagens_de_artigo_da_empresa_ativa ON public.imagens_de_artigo
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY trechos_de_artigo_da_empresa_ativa ON public.trechos_de_artigo
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY pedidos_da_central_da_empresa_ativa ON public.pedidos_da_central
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A página pública: a empresa pelo endereço, só com a central ligada e a empresa ativa (só o id).
CREATE FUNCTION public.central_do_endereco(p_endereco text)
  RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT ca.empresa_id FROM public.centrais_de_ajuda ca
      JOIN public.empresas e ON e.id = ca.empresa_id
     WHERE ca.endereco = p_endereco AND ca.ligada AND e.situacao = 'ativa'
  $$;
COMMENT ON FUNCTION public.central_do_endereco(text) IS
  'Para a página pública da central de ajuda (M11-06): a empresa do endereço, com a central ligada. Só o id.';
REVOKE EXECUTE ON FUNCTION public.central_do_endereco(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.central_do_endereco(text) TO mago_app;

-- O endereço é único entre as empresas: quem escolhe sabe se está livre, sem ver de quem é.
CREATE FUNCTION public.endereco_da_central_livre(p_endereco text)
  RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT NOT EXISTS (
      SELECT 1 FROM public.centrais_de_ajuda
       WHERE endereco = p_endereco AND empresa_id IS DISTINCT FROM public.empresa_ativa())
  $$;
COMMENT ON FUNCTION public.endereco_da_central_livre(text) IS
  'Se o endereço da central de ajuda está livre para a empresa ativa (M11-06). Só sim ou não.';
REVOKE EXECUTE ON FUNCTION public.endereco_da_central_livre(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.endereco_da_central_livre(text) TO mago_app;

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
  'mensagem_no_chamado', 'sugestao_no_chamado', 'artigo_sugerido'));

-- Down Migration

DELETE FROM public.avisos WHERE tipo = 'artigo_sugerido';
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
  'mensagem_no_chamado', 'sugestao_no_chamado'));

DROP FUNCTION public.endereco_da_central_livre(text);
DROP FUNCTION public.central_do_endereco(text);
DROP TABLE public.pedidos_da_central;
DROP TABLE public.trechos_de_artigo;
DROP TABLE public.imagens_de_artigo;
DROP TABLE public.artigos_de_ajuda;
DROP TABLE public.categorias_da_ajuda;
DROP TABLE public.centrais_de_ajuda;
