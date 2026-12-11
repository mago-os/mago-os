-- M10-09: caixa única de arquivos recebidos (decisão 0092, docs/banco/decisoes.md seção 98).
-- 1. arquivos_do_telegram vira arquivos_recebidos, para qualquer canal (telegram, whatsapp, app). Os dados ficam
--    (é a mesma tabela, renomeada): os arquivos antigos passam a ser do canal telegram, com os mesmos ids.
--    O Telegram guarda só o número do arquivo no canal (id_no_canal), baixado na hora de usar. O WhatsApp e o app
--    guardam o arquivo no depósito (caminho caixa/<empresa>/<id>), apagado quando vence ou quando é usado.
-- 2. Situação nova "usado": o arquivo virou o comprovante de um pedido de reembolso (um uso por arquivo).
-- 3. Compatível com a versão anterior da API (decisão 0044), que roda sobre este banco durante a publicação: a visão
--    arquivos_do_telegram mostra só os do Telegram com os nomes antigos (com a permissão de quem consulta, sem
--    DELETE), o canal tem o padrão telegram e reembolsos.arquivo_do_telegram_id fica com o nome (agora vale para
--    qualquer canal). A visão e o padrão saem numa migração futura, depois que a produção passar desta versão.
-- 4. anexos.canal aceita whatsapp (o anexo que veio pelo WhatsApp da equipe).
-- 5. empresas_com_telegram_pendente() lê a tabela nova (só o canal telegram avisa pelo Telegram) e
--    empresas_com_anexos_para_cuidar() acha também os arquivos guardados que venceram (para apagar do depósito).

-- Up Migration

ALTER TABLE public.arquivos_do_telegram RENAME TO arquivos_recebidos;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_do_telegram_pkey TO arquivos_recebidos_pkey;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_do_telegram_vence_depois TO arquivos_recebidos_vence_depois;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_do_telegram_anexado TO arquivos_recebidos_anexado;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_do_telegram_da_pessoa TO arquivos_recebidos_da_pessoa;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_do_telegram_anexo TO arquivos_recebidos_anexo;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_do_telegram_empresa_id_fkey TO arquivos_recebidos_empresa_id_fkey;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_do_telegram_nome_check TO arquivos_recebidos_nome_check;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_do_telegram_tipo_check TO arquivos_recebidos_tipo_check;
ALTER INDEX public.arquivos_do_telegram_esperando RENAME TO arquivos_recebidos_esperando;
ALTER INDEX public.arquivos_do_telegram_a_avisar RENAME TO arquivos_recebidos_a_avisar;
ALTER POLICY arquivos_do_telegram_da_empresa_ativa ON public.arquivos_recebidos RENAME TO arquivos_recebidos_da_empresa_ativa;
ALTER FUNCTION public.arquivo_do_telegram_sem_anexo() RENAME TO arquivo_recebido_sem_anexo;
ALTER TRIGGER arquivo_do_telegram_sem_anexo ON public.arquivos_recebidos RENAME TO arquivo_recebido_sem_anexo;

-- O canal: os arquivos que já estavam aqui vieram todos pelo Telegram.
ALTER TABLE public.arquivos_recebidos ADD COLUMN canal text NOT NULL DEFAULT 'telegram'
  CONSTRAINT arquivos_recebidos_canal_check CHECK (canal IN ('telegram', 'whatsapp', 'app'));

-- O número no canal (só o Telegram) ou o arquivo guardado no depósito (WhatsApp e app).
ALTER TABLE public.arquivos_recebidos RENAME COLUMN id_no_telegram TO id_no_canal;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_do_telegram_id_no_telegram_check
  TO arquivos_recebidos_id_no_canal_check;
ALTER TABLE public.arquivos_recebidos ALTER COLUMN id_no_canal DROP NOT NULL;
ALTER TABLE public.arquivos_recebidos ADD COLUMN caminho text;
-- O caminho é sempre o da empresa e do próprio arquivo: nunca aponta para o arquivo de outra empresa.
ALTER TABLE public.arquivos_recebidos ADD CONSTRAINT arquivos_recebidos_caminho_da_empresa
  CHECK (caminho IS NULL OR caminho = 'caixa/' || empresa_id::text || '/' || id::text);
ALTER TABLE public.arquivos_recebidos ADD CONSTRAINT arquivos_recebidos_so_o_telegram_tem_numero
  CHECK (id_no_canal IS NULL OR canal = 'telegram');
ALTER TABLE public.arquivos_recebidos ADD CONSTRAINT arquivos_recebidos_numero_ou_caminho
  CHECK (id_no_canal IS NULL OR caminho IS NULL);
-- Esperando, o arquivo tem de onde vir (o número no Telegram ou o arquivo guardado).
ALTER TABLE public.arquivos_recebidos ADD CONSTRAINT arquivos_recebidos_esperando_tem_arquivo
  CHECK (situacao <> 'esperando' OR id_no_canal IS NOT NULL OR caminho IS NOT NULL);
ALTER TABLE public.arquivos_recebidos ADD CONSTRAINT arquivos_recebidos_guardado_tem_tamanho
  CHECK (caminho IS NULL OR tamanho IS NOT NULL);

-- Até 25 MB, o limite dos anexos (o Telegram continua limitado a 20 MB pelo próprio Telegram).
ALTER TABLE public.arquivos_recebidos DROP CONSTRAINT arquivos_do_telegram_tamanho_check;
ALTER TABLE public.arquivos_recebidos ADD CONSTRAINT arquivos_recebidos_tamanho_check
  CHECK (tamanho BETWEEN 0 AND 26214400);

-- "usado": virou o comprovante de um pedido de reembolso.
ALTER TABLE public.arquivos_recebidos DROP CONSTRAINT arquivos_do_telegram_situacao_check;
ALTER TABLE public.arquivos_recebidos ADD CONSTRAINT arquivos_recebidos_situacao_check
  CHECK (situacao IN ('esperando', 'anexado', 'usado', 'vencido'));
-- Os comprovantes que já existem: o arquivo deixa de esperar (um uso por arquivo).
UPDATE public.arquivos_recebidos a SET situacao = 'usado'
  FROM public.reembolsos r
 WHERE r.empresa_id = a.empresa_id AND r.arquivo_do_telegram_id = a.id AND a.situacao = 'esperando';

CREATE INDEX arquivos_recebidos_guardados_a_vencer ON public.arquivos_recebidos (vence_em)
  WHERE situacao = 'esperando' AND caminho IS NOT NULL;

COMMENT ON TABLE public.arquivos_recebidos IS
  'Caixa de arquivos recebidos por qualquer canal (Telegram, WhatsApp, app), esperando uso por até 24 horas (M5-03, M10-09). Só quem mandou usa, uma vez: vira anexo ou comprovante.';
COMMENT ON COLUMN public.arquivos_recebidos.empresa_id IS '[sistema] Empresa da conversa em que o arquivo chegou.';
COMMENT ON COLUMN public.arquivos_recebidos.tamanho IS '[sistema] Bytes (no Telegram, quando ele informa).';
COMMENT ON COLUMN public.arquivos_recebidos.canal IS '[sistema] Por onde chegou: telegram, whatsapp ou app.';
COMMENT ON COLUMN public.arquivos_recebidos.id_no_canal IS
  '[sensivel] Número do arquivo no Telegram (com ele e o token do bot, dá para baixar). Só no canal telegram.';
COMMENT ON COLUMN public.arquivos_recebidos.caminho IS
  '[sistema] Onde o arquivo guardado está no depósito (WhatsApp e app), até vencer ou ser usado.';
COMMENT ON COLUMN public.arquivos_recebidos.situacao IS
  '[sistema] esperando (sem uso), anexado (virou anexo), usado (virou comprovante de reembolso) ou vencido (passou das 24 horas).';
COMMENT ON COLUMN public.arquivos_recebidos.antivirus_conferido_em IS
  '[sistema] Quando o resultado do antivírus do anexo foi conferido (e, se bloqueou, avisado no Telegram).';

COMMENT ON COLUMN public.reembolsos.arquivo_do_telegram_id IS
  '[sistema] O arquivo recebido (de qualquer canal, M10-09; o nome é de antes) usado como comprovante (um pedido por arquivo).';

-- A versão anterior da API lê e grava pelo nome antigo: uma visão só com os do Telegram, com a permissão (e a RLS) de
-- quem consulta. Inserir por ela cai no canal telegram (o padrão da coluna).
CREATE VIEW public.arquivos_do_telegram WITH (security_invoker = true) AS
  SELECT id, empresa_id, pessoa_id, nome, tipo, tamanho, id_no_canal AS id_no_telegram, situacao, anexo_id,
         recebido_em, vence_em, antivirus_conferido_em
    FROM public.arquivos_recebidos
   WHERE canal = 'telegram'
  WITH CASCADED CHECK OPTION;
COMMENT ON VIEW public.arquivos_do_telegram IS
  'Compatibilidade com a versão anterior da API (M10-09): os arquivos do Telegram com os nomes antigos. Sai numa migração futura.';
REVOKE DELETE, TRUNCATE ON public.arquivos_do_telegram FROM mago_app;

ALTER TABLE public.anexos DROP CONSTRAINT anexos_canal_check;
ALTER TABLE public.anexos ADD CONSTRAINT anexos_canal_check CHECK (canal IN ('app', 'telegram', 'whatsapp'));
COMMENT ON COLUMN public.anexos.canal IS '[sistema] Por onde o anexo entrou: app, telegram ou whatsapp.';

CREATE OR REPLACE FUNCTION public.empresas_com_telegram_pendente() RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT m.empresa_id FROM public.mensagens_de_conversa m WHERE m.telegram_pendente
    UNION
    SELECT a.empresa_id FROM public.arquivos_recebidos a
     WHERE a.canal = 'telegram' AND a.situacao = 'esperando' AND a.vence_em < now()
       AND NOT EXISTS (SELECT 1 FROM public.aprovacoes p WHERE p.empresa_id = a.empresa_id
                        AND p.acao = 'anexar_arquivo' AND p.situacao = 'pendente'
                        AND p.parametros ->> 'arquivoId' = a.id::text)
    UNION
    SELECT a.empresa_id FROM public.arquivos_recebidos a JOIN public.anexos x
        ON x.id = a.anexo_id AND x.empresa_id = a.empresa_id
     WHERE a.canal = 'telegram' AND a.situacao = 'anexado' AND a.antivirus_conferido_em IS NULL
       AND x.situacao IN ('bloqueado', 'disponivel')
    UNION
    SELECT p.empresa_id FROM public.aprovacoes p
      JOIN public.agentes g ON g.id = p.agente_id AND g.empresa_id = p.empresa_id
      JOIN public.vinculos_do_telegram t ON t.empresa_id = p.empresa_id
       AND t.pessoa_id IN (p.pedido_por, g.responsavel_id)
     WHERE p.situacao = 'pendente' AND p.vence_em > now()
       AND NOT EXISTS (SELECT 1 FROM public.aprovacoes_no_telegram n WHERE n.empresa_id = p.empresa_id
                        AND n.aprovacao_id = p.id AND n.pessoa_id = t.pessoa_id)
    UNION
    SELECT n.empresa_id FROM public.aprovacoes_no_telegram n JOIN public.aprovacoes p
        ON p.id = n.aprovacao_id AND p.empresa_id = n.empresa_id
     WHERE n.atualizada_em IS NULL AND n.mensagem_id IS NOT NULL
       AND (p.situacao IN ('recusada', 'vencida', 'falhou') OR (p.situacao = 'aprovada' AND p.resultado IS NOT NULL)
            OR (p.situacao = 'pendente' AND p.vence_em <= now()))
    UNION
    SELECT n.empresa_id FROM public.aprovacoes_no_telegram n
     WHERE n.mensagem_id IS NULL AND n.enviada_em < now() - interval '5 minutes'
    UNION
    SELECT a.empresa_id FROM public.avisos a WHERE a.telegram_pendente
    LIMIT 100
  $$;

-- A fila dos anexos também vence os arquivos guardados na caixa (e apaga do depósito).
CREATE OR REPLACE FUNCTION public.empresas_com_anexos_para_cuidar()
  RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT a.empresa_id FROM public.anexos a
     WHERE a.situacao = 'verificando' OR (a.situacao = 'enviando' AND a.enviado_em < now() - interval '1 hour')
    UNION
    SELECT p.empresa_id FROM public.arquivos_para_apagar p
    UNION
    SELECT r.empresa_id FROM public.arquivos_recebidos r
     WHERE r.situacao = 'esperando' AND r.caminho IS NOT NULL AND r.vence_em < now()
  $$;
COMMENT ON FUNCTION public.empresas_com_anexos_para_cuidar() IS
  'Para a fila dos anexos: empresas com antivírus, envio parado, arquivo para apagar ou arquivo guardado na caixa que venceu. Só ids.';

-- Down Migration

DROP VIEW public.arquivos_do_telegram;

CREATE OR REPLACE FUNCTION public.empresas_com_anexos_para_cuidar()
  RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT a.empresa_id FROM public.anexos a
     WHERE a.situacao = 'verificando' OR (a.situacao = 'enviando' AND a.enviado_em < now() - interval '1 hour')
    UNION
    SELECT p.empresa_id FROM public.arquivos_para_apagar p
  $$;
COMMENT ON FUNCTION public.empresas_com_anexos_para_cuidar() IS 'Para a fila dos anexos: empresas com antivírus, envio parado ou arquivo para apagar. Só ids.';

-- Os anexos que vieram pelo WhatsApp voltam a ser do app (a coluna antiga só conhece app e telegram).
UPDATE public.anexos SET canal = 'app' WHERE canal = 'whatsapp';
ALTER TABLE public.anexos DROP CONSTRAINT anexos_canal_check;
ALTER TABLE public.anexos ADD CONSTRAINT anexos_canal_check CHECK (canal IN ('app', 'telegram'));
COMMENT ON COLUMN public.anexos.canal IS '[sistema] Por onde o anexo entrou: app ou telegram.';

COMMENT ON COLUMN public.reembolsos.arquivo_do_telegram_id IS '[sistema] O arquivo do Telegram usado como comprovante (um pedido por arquivo).';

-- Os arquivos que não vieram pelo Telegram saem (a tabela antiga só conhece o Telegram); os do depósito vão para a
-- fila de apagar. Os de reembolso voltam a esperar ou vencem, como antes.
INSERT INTO public.arquivos_para_apagar (empresa_id, caminho)
  SELECT empresa_id, caminho FROM public.arquivos_recebidos WHERE caminho IS NOT NULL;
DELETE FROM public.arquivos_recebidos WHERE canal <> 'telegram';
UPDATE public.arquivos_recebidos SET situacao = CASE WHEN vence_em > now() THEN 'esperando' ELSE 'vencido' END
 WHERE situacao = 'usado';
DROP INDEX public.arquivos_recebidos_guardados_a_vencer;
ALTER TABLE public.arquivos_recebidos DROP CONSTRAINT arquivos_recebidos_situacao_check;
ALTER TABLE public.arquivos_recebidos ADD CONSTRAINT arquivos_do_telegram_situacao_check
  CHECK (situacao IN ('esperando', 'anexado', 'vencido'));
ALTER TABLE public.arquivos_recebidos DROP CONSTRAINT arquivos_recebidos_tamanho_check;
ALTER TABLE public.arquivos_recebidos ADD CONSTRAINT arquivos_do_telegram_tamanho_check
  CHECK (tamanho BETWEEN 0 AND 20971520);
ALTER TABLE public.arquivos_recebidos DROP CONSTRAINT arquivos_recebidos_guardado_tem_tamanho;
ALTER TABLE public.arquivos_recebidos DROP CONSTRAINT arquivos_recebidos_esperando_tem_arquivo;
ALTER TABLE public.arquivos_recebidos DROP CONSTRAINT arquivos_recebidos_numero_ou_caminho;
ALTER TABLE public.arquivos_recebidos DROP CONSTRAINT arquivos_recebidos_so_o_telegram_tem_numero;
ALTER TABLE public.arquivos_recebidos DROP CONSTRAINT arquivos_recebidos_caminho_da_empresa;
ALTER TABLE public.arquivos_recebidos DROP COLUMN caminho;
ALTER TABLE public.arquivos_recebidos ALTER COLUMN id_no_canal SET NOT NULL;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_recebidos_id_no_canal_check
  TO arquivos_do_telegram_id_no_telegram_check;
ALTER TABLE public.arquivos_recebidos RENAME COLUMN id_no_canal TO id_no_telegram;
ALTER TABLE public.arquivos_recebidos DROP COLUMN canal;

ALTER TRIGGER arquivo_recebido_sem_anexo ON public.arquivos_recebidos RENAME TO arquivo_do_telegram_sem_anexo;
ALTER FUNCTION public.arquivo_recebido_sem_anexo() RENAME TO arquivo_do_telegram_sem_anexo;
ALTER POLICY arquivos_recebidos_da_empresa_ativa ON public.arquivos_recebidos RENAME TO arquivos_do_telegram_da_empresa_ativa;
ALTER INDEX public.arquivos_recebidos_a_avisar RENAME TO arquivos_do_telegram_a_avisar;
ALTER INDEX public.arquivos_recebidos_esperando RENAME TO arquivos_do_telegram_esperando;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_recebidos_tipo_check TO arquivos_do_telegram_tipo_check;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_recebidos_nome_check TO arquivos_do_telegram_nome_check;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_recebidos_empresa_id_fkey TO arquivos_do_telegram_empresa_id_fkey;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_recebidos_anexo TO arquivos_do_telegram_anexo;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_recebidos_da_pessoa TO arquivos_do_telegram_da_pessoa;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_recebidos_anexado TO arquivos_do_telegram_anexado;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_recebidos_vence_depois TO arquivos_do_telegram_vence_depois;
ALTER TABLE public.arquivos_recebidos RENAME CONSTRAINT arquivos_recebidos_pkey TO arquivos_do_telegram_pkey;
ALTER TABLE public.arquivos_recebidos RENAME TO arquivos_do_telegram;
COMMENT ON TABLE public.arquivos_do_telegram IS
  'Arquivos mandados pelo Telegram, esperando uma tarefa por até 24 horas (M5-03). Ao anexar, viram anexo comum.';
COMMENT ON COLUMN public.arquivos_do_telegram.empresa_id IS '[sistema] Empresa da conversa pelo Telegram.';
COMMENT ON COLUMN public.arquivos_do_telegram.tamanho IS '[sistema] Bytes, quando o Telegram informa.';
COMMENT ON COLUMN public.arquivos_do_telegram.id_no_telegram IS
  '[sensivel] Número do arquivo no Telegram (com ele e o token do bot, dá para baixar).';
COMMENT ON COLUMN public.arquivos_do_telegram.situacao IS
  '[sistema] esperando (sem tarefa), anexado (virou anexo) ou vencido (passou das 24 horas).';

-- Depois de a tabela voltar ao nome antigo (a função lê a tabela pelo nome).
CREATE OR REPLACE FUNCTION public.empresas_com_telegram_pendente() RETURNS TABLE (empresa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT m.empresa_id FROM public.mensagens_de_conversa m WHERE m.telegram_pendente
    UNION
    SELECT a.empresa_id FROM public.arquivos_do_telegram a
     WHERE a.situacao = 'esperando' AND a.vence_em < now()
       AND NOT EXISTS (SELECT 1 FROM public.aprovacoes p WHERE p.empresa_id = a.empresa_id
                        AND p.acao = 'anexar_arquivo' AND p.situacao = 'pendente'
                        AND p.parametros ->> 'arquivoId' = a.id::text)
    UNION
    SELECT a.empresa_id FROM public.arquivos_do_telegram a JOIN public.anexos x
        ON x.id = a.anexo_id AND x.empresa_id = a.empresa_id
     WHERE a.situacao = 'anexado' AND a.antivirus_conferido_em IS NULL AND x.situacao IN ('bloqueado', 'disponivel')
    UNION
    SELECT p.empresa_id FROM public.aprovacoes p
      JOIN public.agentes g ON g.id = p.agente_id AND g.empresa_id = p.empresa_id
      JOIN public.vinculos_do_telegram t ON t.empresa_id = p.empresa_id
       AND t.pessoa_id IN (p.pedido_por, g.responsavel_id)
     WHERE p.situacao = 'pendente' AND p.vence_em > now()
       AND NOT EXISTS (SELECT 1 FROM public.aprovacoes_no_telegram n WHERE n.empresa_id = p.empresa_id
                        AND n.aprovacao_id = p.id AND n.pessoa_id = t.pessoa_id)
    UNION
    SELECT n.empresa_id FROM public.aprovacoes_no_telegram n JOIN public.aprovacoes p
        ON p.id = n.aprovacao_id AND p.empresa_id = n.empresa_id
     WHERE n.atualizada_em IS NULL AND n.mensagem_id IS NOT NULL
       AND (p.situacao IN ('recusada', 'vencida', 'falhou') OR (p.situacao = 'aprovada' AND p.resultado IS NOT NULL)
            OR (p.situacao = 'pendente' AND p.vence_em <= now()))
    UNION
    SELECT n.empresa_id FROM public.aprovacoes_no_telegram n
     WHERE n.mensagem_id IS NULL AND n.enviada_em < now() - interval '5 minutes'
    UNION
    SELECT a.empresa_id FROM public.avisos a WHERE a.telegram_pendente
    LIMIT 100
  $$;
