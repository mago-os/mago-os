-- Up Migration
-- M13-06 (decisão 0157): o e-mail da empresa em Conversas. Explicado em docs/banco/decisoes.md, seção 148.
--
-- 1. canais_de_contato: o provedor "email", a caixa conectada (conexao_id), o canal principal da caixa, o canal
--    restrito à área ("só a área do canal e o administrador") e a assinatura dos e-mails.
-- 2. conversas_com_contatos: o assunto e a marca "por e-mail"; no e-mail, o mesmo contato pode ter várias trocas
--    abertas no mesmo canal (cada troca é uma conversa).
-- 3. mensagens_com_contatos: os cabeçalhos do e-mail (de, para, cópia, assunto, a troca) e o HTML.
-- 4. leituras_de_email: até onde cada pasta de cada caixa já foi lida (o número do IMAP).
-- 5. emails_filtrados: propaganda, resposta automática e aviso de sistema, guardados 30 dias sem abrir conversa.
-- 6. apps_das_integracoes: o app interno do Google Workspace de cada empresa (o ID e o segredo, no cofre).
-- 7. A função que dá as empresas com caixas a ler e filtrados a apagar (só os ids).

ALTER TABLE public.canais_de_contato DROP CONSTRAINT canais_de_contato_provedor_check;
ALTER TABLE public.canais_de_contato ADD CONSTRAINT canais_de_contato_provedor_check
  CHECK (provedor IN ('evolution', 'meta', 'site', 'email'));
ALTER TABLE public.canais_de_contato DROP CONSTRAINT canais_de_contato_identificador;
ALTER TABLE public.canais_de_contato ADD CONSTRAINT canais_de_contato_identificador CHECK (
  (provedor = 'site' AND identificador IS NULL)
  OR (provedor = 'email' AND identificador ~ '^[^@\sA-Z]{1,64}@[a-z0-9.-]{3,253}$')
  OR (provedor IN ('evolution', 'meta') AND (identificador IS NULL OR identificador ~ '^\+[1-9][0-9]{7,14}$'))
);
ALTER TABLE public.canais_de_contato
  ADD COLUMN conexao_id uuid,
  ADD COLUMN principal_da_caixa boolean NOT NULL DEFAULT false,
  ADD COLUMN so_da_area boolean NOT NULL DEFAULT false,
  ADD COLUMN assinatura_do_email text CHECK (length(assinatura_do_email) <= 2000),
  ADD CONSTRAINT canais_de_contato_caixa FOREIGN KEY (empresa_id, conexao_id)
    REFERENCES public.conexoes (empresa_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT canais_de_contato_email_com_caixa CHECK ((provedor = 'email') = (conexao_id IS NOT NULL)),
  ADD CONSTRAINT canais_de_contato_principal_so_no_email CHECK (NOT principal_da_caixa OR provedor = 'email'),
  ADD CONSTRAINT canais_de_contato_restrito_com_area CHECK (NOT so_da_area OR area IS NOT NULL);
CREATE UNIQUE INDEX canais_de_contato_um_principal_por_caixa ON public.canais_de_contato (conexao_id)
  WHERE principal_da_caixa;
CREATE INDEX canais_de_contato_da_caixa ON public.canais_de_contato (empresa_id, conexao_id)
  WHERE conexao_id IS NOT NULL;
COMMENT ON COLUMN public.canais_de_contato.provedor IS
  '[sistema] evolution, meta (WhatsApp oficial), site (balão) ou email (uma caixa de e-mail da empresa).';
COMMENT ON COLUMN public.canais_de_contato.identificador IS
  '[empresa] O número conectado (formato internacional) ou o endereço de e-mail do canal. Único no banco inteiro.';
COMMENT ON COLUMN public.canais_de_contato.conexao_id IS
  '[sistema] No e-mail (M13-06): a caixa conectada em Integrações que recebe e envia pelo canal.';
COMMENT ON COLUMN public.canais_de_contato.principal_da_caixa IS
  '[empresa] No e-mail: recebe o que chega à caixa para um endereço sem canal próprio.';
COMMENT ON COLUMN public.canais_de_contato.so_da_area IS
  '[empresa] Só a área do canal e o administrador veem as conversas (ex.: o financeiro@), nem os gestores de outras áreas.';
COMMENT ON COLUMN public.canais_de_contato.assinatura_do_email IS '[empresa] A assinatura no fim dos e-mails do canal.';

ALTER TABLE public.conversas_com_contatos
  ADD COLUMN assunto text CHECK (length(assunto) <= 300),
  ADD COLUMN por_email boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.conversas_com_contatos.assunto IS '[pessoal] No e-mail: o assunto da troca.';
COMMENT ON COLUMN public.conversas_com_contatos.por_email IS
  '[sistema] A conversa é uma troca de e-mail: o mesmo contato pode ter várias abertas no canal.';
COMMENT ON COLUMN public.conversas_com_contatos.identificador IS
  '[pessoal] Por onde o contato fala: o telefone (formato internacional), o e-mail ou o visitante do site.';
DROP INDEX public.conversas_com_contatos_uma_aberta;
-- Uma só conversa não resolvida por contato em cada canal, menos no e-mail, em que cada troca é uma conversa.
CREATE UNIQUE INDEX conversas_com_contatos_uma_aberta ON public.conversas_com_contatos (canal_id, contato_id)
  WHERE situacao <> 'resolvida' AND NOT por_email;

ALTER TABLE public.mensagens_com_contatos
  ADD COLUMN email jsonb CHECK (jsonb_typeof(email) = 'object'),
  ADD COLUMN html text CHECK (length(html) <= 500000);
COMMENT ON COLUMN public.mensagens_com_contatos.email IS
  '[pessoal] No e-mail: de, para, cópia, assunto e os identificadores da troca (In-Reply-To e References).';
COMMENT ON COLUMN public.mensagens_com_contatos.html IS
  '[pessoal] No e-mail: o HTML como chegou. A tela mostra isolado, sem scripts e sem as imagens de fora até a pessoa pedir.';
-- Achar a troca de uma resposta pelo Message-ID de um e-mail anterior.
CREATE INDEX mensagens_com_contatos_pelo_id_no_provedor ON public.mensagens_com_contatos (empresa_id, id_no_provedor)
  WHERE id_no_provedor IS NOT NULL;

CREATE TABLE public.leituras_de_email (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  conexao_id uuid NOT NULL,
  pasta text NOT NULL CHECK (pasta IN ('entrada', 'enviados')),
  nome_no_servidor text CHECK (length(nome_no_servidor) BETWEEN 1 AND 300),
  uid_validity bigint,
  ultimo_uid bigint NOT NULL DEFAULT 0 CHECK (ultimo_uid >= 0),
  lida_em timestamptz,
  proxima_em timestamptz NOT NULL DEFAULT now(),
  criada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT leituras_de_email_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT leituras_de_email_uma_por_pasta UNIQUE (conexao_id, pasta),
  CONSTRAINT leituras_de_email_caixa FOREIGN KEY (empresa_id, conexao_id)
    REFERENCES public.conexoes (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX leituras_de_email_a_ler ON public.leituras_de_email (empresa_id, proxima_em);
COMMENT ON TABLE public.leituras_de_email IS
  'Até onde cada pasta de cada caixa de e-mail já foi lida (M13-06): a Caixa de entrada e os Enviados, pelo número do IMAP.';
COMMENT ON COLUMN public.leituras_de_email.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.leituras_de_email.empresa_id IS '[sistema] Empresa da caixa.';
COMMENT ON COLUMN public.leituras_de_email.conexao_id IS '[sistema] A caixa conectada em Integrações.';
COMMENT ON COLUMN public.leituras_de_email.pasta IS '[sistema] entrada ou enviados.';
COMMENT ON COLUMN public.leituras_de_email.nome_no_servidor IS '[sistema] O nome da pasta no servidor (ex.: INBOX).';
COMMENT ON COLUMN public.leituras_de_email.uid_validity IS
  '[sistema] A validade dos números da pasta (UIDVALIDITY). Mudou: a leitura recomeça do fim, sem repetir.';
COMMENT ON COLUMN public.leituras_de_email.ultimo_uid IS '[sistema] O último número (UID) já lido.';
COMMENT ON COLUMN public.leituras_de_email.lida_em IS '[sistema] A última leitura que deu certo.';
COMMENT ON COLUMN public.leituras_de_email.proxima_em IS '[sistema] Quando ler de novo.';
COMMENT ON COLUMN public.leituras_de_email.criada_em IS '[sistema] Quando a pasta começou a ser lida.';
ALTER TABLE public.leituras_de_email ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leituras_de_email FORCE ROW LEVEL SECURITY;
CREATE POLICY leituras_de_email_da_empresa_ativa ON public.leituras_de_email
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.emails_filtrados (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  canal_id uuid NOT NULL,
  motivo text NOT NULL CHECK (motivo IN ('propaganda', 'resposta_automatica', 'aviso_de_sistema')),
  de text NOT NULL CHECK (length(de) BETWEEN 1 AND 320),
  nome_de text CHECK (length(nome_de) <= 200),
  assunto text CHECK (length(assunto) <= 300),
  inicio text CHECK (length(inicio) <= 300),
  id_no_provedor text NOT NULL CHECK (length(id_no_provedor) BETWEEN 1 AND 200),
  caminho text NOT NULL CHECK (length(caminho) BETWEEN 1 AND 500),
  recebido_em timestamptz NOT NULL,
  apagar_em timestamptz NOT NULL DEFAULT now() + interval '30 days',
  liberado_em timestamptz,
  liberado_por uuid,
  CONSTRAINT emails_filtrados_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT emails_filtrados_uma_vez UNIQUE (canal_id, id_no_provedor),
  CONSTRAINT emails_filtrados_canal FOREIGN KEY (empresa_id, canal_id)
    REFERENCES public.canais_de_contato (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT emails_filtrados_quem_liberou FOREIGN KEY (empresa_id, liberado_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (liberado_por)
);
CREATE INDEX emails_filtrados_do_canal ON public.emails_filtrados (empresa_id, canal_id, recebido_em DESC)
  WHERE liberado_em IS NULL;
CREATE INDEX emails_filtrados_a_apagar ON public.emails_filtrados (empresa_id, apagar_em);
COMMENT ON TABLE public.emails_filtrados IS
  'E-mails que não são de gente (M13-06): propaganda, resposta automática e aviso de sistema. Não abrem conversa nem chamam a IA; ficam 30 dias, e uma pessoa pode liberar.';
COMMENT ON COLUMN public.emails_filtrados.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.emails_filtrados.empresa_id IS '[sistema] Empresa do canal.';
COMMENT ON COLUMN public.emails_filtrados.canal_id IS '[sistema] O canal de e-mail para onde foi escrito.';
COMMENT ON COLUMN public.emails_filtrados.motivo IS '[sistema] propaganda, resposta_automatica ou aviso_de_sistema.';
COMMENT ON COLUMN public.emails_filtrados.de IS '[pessoal] O endereço de quem mandou.';
COMMENT ON COLUMN public.emails_filtrados.nome_de IS '[pessoal] O nome de quem mandou.';
COMMENT ON COLUMN public.emails_filtrados.assunto IS '[pessoal] O assunto.';
COMMENT ON COLUMN public.emails_filtrados.inicio IS '[pessoal] O começo do texto.';
COMMENT ON COLUMN public.emails_filtrados.id_no_provedor IS '[sistema] O Message-ID (para não guardar duas vezes).';
COMMENT ON COLUMN public.emails_filtrados.caminho IS '[sistema] Onde o e-mail inteiro está no depósito.';
COMMENT ON COLUMN public.emails_filtrados.recebido_em IS '[sistema] Quando chegou.';
COMMENT ON COLUMN public.emails_filtrados.apagar_em IS '[sistema] Quando sai do Mago OS (30 dias depois de chegar).';
COMMENT ON COLUMN public.emails_filtrados.liberado_em IS '[sistema] Quando uma pessoa tirou dos filtrados (virou conversa).';
COMMENT ON COLUMN public.emails_filtrados.liberado_por IS '[sistema] Quem tirou dos filtrados.';
ALTER TABLE public.emails_filtrados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emails_filtrados FORCE ROW LEVEL SECURITY;
CREATE POLICY emails_filtrados_da_empresa_ativa ON public.emails_filtrados
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.apps_das_integracoes (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  provedor text NOT NULL CHECK (provedor ~ '^[a-z][a-z0-9_]{1,39}$'),
  cliente_id text NOT NULL CHECK (length(cliente_id) BETWEEN 10 AND 300),
  segredo_cifrado bytea NOT NULL,
  guardado_por uuid,
  guardado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT apps_das_integracoes_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT apps_das_integracoes_um_por_provedor UNIQUE (empresa_id, provedor),
  CONSTRAINT apps_das_integracoes_quem_guardou FOREIGN KEY (empresa_id, guardado_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (guardado_por)
);
COMMENT ON TABLE public.apps_das_integracoes IS
  'O app da própria empresa num provedor (M13-06): hoje o app interno do Google Workspace, criado pelo administrador dela, para as caixas de e-mail.';
COMMENT ON COLUMN public.apps_das_integracoes.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.apps_das_integracoes.empresa_id IS '[sistema] Empresa dona do app.';
COMMENT ON COLUMN public.apps_das_integracoes.provedor IS '[sistema] O provedor (ex.: email_workspace).';
COMMENT ON COLUMN public.apps_das_integracoes.cliente_id IS '[empresa] O ID do cliente do app (não é segredo).';
COMMENT ON COLUMN public.apps_das_integracoes.segredo_cifrado IS
  '[sensivel] O segredo do cliente do app, cifrado no cofre. Nunca volta para a tela.';
COMMENT ON COLUMN public.apps_das_integracoes.guardado_por IS '[sistema] Quem guardou.';
COMMENT ON COLUMN public.apps_das_integracoes.guardado_em IS '[sistema] Quando foi guardado.';
ALTER TABLE public.apps_das_integracoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apps_das_integracoes FORCE ROW LEVEL SECURITY;
CREATE POLICY apps_das_integracoes_da_empresa_ativa ON public.apps_das_integracoes
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- As empresas com alguma caixa de e-mail a ler agora (o trabalho de cada minuto), sem ver nada delas.
CREATE FUNCTION public.empresas_com_caixas_de_email_a_ler()
  RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT DISTINCT l.empresa_id FROM public.leituras_de_email l
      JOIN public.conexoes c ON c.id = l.conexao_id AND c.estado = 'funcionando'
     WHERE l.proxima_em <= now()
    UNION
    SELECT f.empresa_id FROM public.emails_filtrados f WHERE f.apagar_em <= now()
  $$;
COMMENT ON FUNCTION public.empresas_com_caixas_de_email_a_ler() IS
  'Para o trabalho que lê as caixas de e-mail e apaga os filtrados vencidos (M13-06): só os ids das empresas.';
REVOKE EXECUTE ON FUNCTION public.empresas_com_caixas_de_email_a_ler() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.empresas_com_caixas_de_email_a_ler() TO mago_app;

-- Down Migration
DROP FUNCTION public.empresas_com_caixas_de_email_a_ler();
DROP TABLE public.apps_das_integracoes;
DROP TABLE public.emails_filtrados;
DROP TABLE public.leituras_de_email;
DROP INDEX public.mensagens_com_contatos_pelo_id_no_provedor;
ALTER TABLE public.mensagens_com_contatos DROP COLUMN html, DROP COLUMN email;
-- Voltar exige que não haja troca de e-mail: as conversas dos canais de e-mail saem antes (com as mensagens).
DELETE FROM public.conversas_com_contatos cv USING public.canais_de_contato cn
 WHERE cn.id = cv.canal_id AND cn.provedor = 'email';
DROP INDEX public.conversas_com_contatos_uma_aberta;
CREATE UNIQUE INDEX conversas_com_contatos_uma_aberta ON public.conversas_com_contatos (canal_id, contato_id)
  WHERE situacao <> 'resolvida';
ALTER TABLE public.conversas_com_contatos DROP COLUMN por_email, DROP COLUMN assunto;
DELETE FROM public.canais_de_contato WHERE provedor = 'email';
DROP INDEX public.canais_de_contato_da_caixa;
DROP INDEX public.canais_de_contato_um_principal_por_caixa;
ALTER TABLE public.canais_de_contato DROP CONSTRAINT canais_de_contato_restrito_com_area,
  DROP CONSTRAINT canais_de_contato_principal_so_no_email, DROP CONSTRAINT canais_de_contato_email_com_caixa,
  DROP CONSTRAINT canais_de_contato_caixa, DROP COLUMN assinatura_do_email, DROP COLUMN so_da_area,
  DROP COLUMN principal_da_caixa, DROP COLUMN conexao_id;
ALTER TABLE public.canais_de_contato DROP CONSTRAINT canais_de_contato_identificador;
ALTER TABLE public.canais_de_contato ADD CONSTRAINT canais_de_contato_identificador CHECK (
  (provedor = 'site' AND identificador IS NULL)
  OR (provedor <> 'site' AND (identificador IS NULL OR identificador ~ '^\+[1-9][0-9]{7,14}$'))
);
ALTER TABLE public.canais_de_contato DROP CONSTRAINT canais_de_contato_provedor_check;
ALTER TABLE public.canais_de_contato ADD CONSTRAINT canais_de_contato_provedor_check
  CHECK (provedor IN ('evolution', 'meta', 'site'));
