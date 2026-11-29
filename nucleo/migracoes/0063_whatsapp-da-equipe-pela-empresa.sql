-- M8-13: o WhatsApp da equipe pelo número da própria empresa (decisão 0062).
-- 1. canais_de_contato.finalidade: clientes, equipe ou clientes_e_equipe; só um de equipe por empresa.
-- 2. vinculos_do_whatsapp e codigos_do_whatsapp ganham o canal (o número da empresa; nulo: o número do Mago OS). O
--    celular é único por número da empresa (não mais na plataforma toda) e continua um vínculo por pessoa por empresa.
--    O identificador pode ser o endereço LID (a Evolution esconde o telefone de alguns contatos).
-- 3. reconhecer_whatsapp() e vincular_whatsapp() passam a receber o canal.
-- 4. Os vínculos que existem hoje (todos com o número do Mago OS) são desfeitos, com o aviso whatsapp_desvinculado: o
--    número do Mago OS fica só para a empresa da Nolask (escolhida pela configuração da API).
-- Explicado em docs/banco/decisoes.md, seção 66.

-- Up Migration

ALTER TABLE public.canais_de_contato
  ADD COLUMN finalidade text NOT NULL DEFAULT 'clientes'
    CHECK (finalidade IN ('clientes', 'equipe', 'clientes_e_equipe')),
  ADD CONSTRAINT canais_de_contato_equipe_no_whatsapp CHECK (finalidade = 'clientes' OR provedor IN ('evolution', 'meta'));
CREATE UNIQUE INDEX canais_de_contato_um_da_equipe ON public.canais_de_contato (empresa_id)
  WHERE finalidade <> 'clientes';
COMMENT ON COLUMN public.canais_de_contato.finalidade IS
  '[empresa] Para que serve o número (M8-13): clientes (a caixa), equipe (avisos e coordenador) ou os dois. Só um de equipe por empresa.';

-- Os vínculos de hoje (número do Mago OS) são desfeitos e avisados.
INSERT INTO public.avisos (empresa_id, pessoa_id, tipo, texto, link)
SELECT w.empresa_id, w.pessoa_id, 'whatsapp_desvinculado',
       'O WhatsApp da equipe agora é pelo número da própria empresa. Vincule de novo em Meu perfil quando a empresa tiver um número para a equipe.',
       '/perfil'
  FROM public.vinculos_do_whatsapp w;
DELETE FROM public.vinculos_do_whatsapp;
UPDATE public.codigos_do_whatsapp SET usado_em = now() WHERE usado_em IS NULL;

ALTER TABLE public.vinculos_do_whatsapp
  ADD COLUMN canal_id uuid,
  ADD CONSTRAINT vinculos_do_whatsapp_canal FOREIGN KEY (empresa_id, canal_id)
    REFERENCES public.canais_de_contato (empresa_id, id) ON DELETE CASCADE,
  DROP CONSTRAINT vinculos_do_whatsapp_um_por_pessoa,
  DROP CONSTRAINT vinculos_do_whatsapp_uma_pessoa_por_numero,
  ADD CONSTRAINT vinculos_do_whatsapp_um_por_pessoa_na_empresa UNIQUE (empresa_id, pessoa_id),
  ADD CONSTRAINT vinculos_do_whatsapp_uma_pessoa_por_numero UNIQUE NULLS NOT DISTINCT (canal_id, numero),
  DROP CONSTRAINT vinculos_do_whatsapp_numero_check,
  ADD CONSTRAINT vinculos_do_whatsapp_numero_check CHECK (numero ~ '^([0-9]{8,15}|lid:[0-9]{5,40})$');
COMMENT ON TABLE public.vinculos_do_whatsapp IS
  'O WhatsApp de cada pessoa da equipe, pelo número da empresa (M8-13) ou pelo número do Mago OS (M8-09).';
COMMENT ON COLUMN public.vinculos_do_whatsapp.canal_id IS
  '[sistema] O número da empresa por onde a pessoa fala (M8-13). Nulo: o número do Mago OS.';
COMMENT ON COLUMN public.vinculos_do_whatsapp.numero IS
  '[pessoal] O WhatsApp da pessoa: só os dígitos, ou o endereço LID quando a Evolution esconde o telefone.';
COMMENT ON COLUMN public.vinculos_do_whatsapp.ultima_mensagem_em IS
  '[sistema] A última mensagem da pessoa: abre a janela de 24 horas da Meta (pela Evolution não há janela).';

ALTER TABLE public.codigos_do_whatsapp
  ADD COLUMN canal_id uuid,
  ADD CONSTRAINT codigos_do_whatsapp_canal FOREIGN KEY (empresa_id, canal_id)
    REFERENCES public.canais_de_contato (empresa_id, id) ON DELETE CASCADE;
COMMENT ON COLUMN public.codigos_do_whatsapp.canal_id IS
  '[sistema] O número da empresa para onde o código vale (M8-13). Nulo: o número do Mago OS.';

CREATE FUNCTION public.reconhecer_whatsapp(numero_wa text, canal uuid)
  RETURNS TABLE (pessoa_id uuid, empresa_id uuid, pessoa_nome text, empresa_nome text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT w.pessoa_id, w.empresa_id, p.nome, e.nome
      FROM public.vinculos_do_whatsapp w
      JOIN public.pessoas p ON p.id = w.pessoa_id AND p.situacao = 'ativa'
      JOIN public.vinculos v ON v.empresa_id = w.empresa_id AND v.pessoa_id = w.pessoa_id AND v.situacao = 'ativo'
      JOIN public.empresas e ON e.id = w.empresa_id AND e.situacao = 'ativa'
     WHERE w.numero = numero_wa AND w.canal_id IS NOT DISTINCT FROM canal
  $$;
COMMENT ON FUNCTION public.reconhecer_whatsapp(text, uuid) IS
  'Acha a pessoa e a empresa de um WhatsApp num número (o da empresa ou, nulo, o do Mago OS). Só vínculos ativos.';

CREATE FUNCTION public.vincular_whatsapp(resumo_do_codigo text, numero_wa text, nome_wa text, canal uuid)
  RETURNS TABLE (pessoa_id uuid, empresa_id uuid, pessoa_nome text, empresa_nome text,
                 tirada_de uuid, tirada_de_empresa uuid, trocou_numero boolean)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE
    c public.codigos_do_whatsapp;
    antes public.vinculos_do_whatsapp;
    da_pessoa boolean := false;
  BEGIN
    UPDATE public.codigos_do_whatsapp k SET usado_em = now()
     WHERE k.resumo = resumo_do_codigo AND k.usado_em IS NULL AND k.vence_em > now()
       AND k.canal_id IS NOT DISTINCT FROM canal
       AND EXISTS (SELECT 1 FROM public.vinculos v JOIN public.empresas e ON e.id = v.empresa_id
                     JOIN public.pessoas p ON p.id = v.pessoa_id
                    WHERE v.empresa_id = k.empresa_id AND v.pessoa_id = k.pessoa_id AND v.situacao = 'ativo'
                      AND e.situacao = 'ativa' AND p.situacao = 'ativa')
    RETURNING * INTO c;
    IF c.id IS NULL THEN RETURN; END IF;
    -- O mesmo celular, neste número, com outra pessoa: sai dela.
    SELECT * INTO antes FROM public.vinculos_do_whatsapp w
     WHERE w.canal_id IS NOT DISTINCT FROM canal AND w.numero = numero_wa AND w.pessoa_id <> c.pessoa_id;
    DELETE FROM public.vinculos_do_whatsapp w
     WHERE w.canal_id IS NOT DISTINCT FROM canal AND w.numero = numero_wa AND w.pessoa_id <> c.pessoa_id;
    -- A pessoa, nesta empresa, com outro celular ou por outro número: troca.
    DELETE FROM public.vinculos_do_whatsapp w
     WHERE w.empresa_id = c.empresa_id AND w.pessoa_id = c.pessoa_id
       AND (w.numero <> numero_wa OR w.canal_id IS DISTINCT FROM canal);
    da_pessoa := FOUND;
    INSERT INTO public.vinculos_do_whatsapp AS w (empresa_id, pessoa_id, canal_id, numero, nome, ultima_mensagem_em)
    VALUES (c.empresa_id, c.pessoa_id, canal, numero_wa, nome_wa, now())
    ON CONFLICT ON CONSTRAINT vinculos_do_whatsapp_um_por_pessoa_na_empresa DO UPDATE
      SET nome = EXCLUDED.nome, vinculado_em = now(), conversa_id = NULL, ultima_mensagem_em = now();
    RETURN QUERY
      SELECT c.pessoa_id, c.empresa_id, p.nome, e.nome, antes.pessoa_id, antes.empresa_id, da_pessoa
        FROM public.pessoas p, public.empresas e WHERE p.id = c.pessoa_id AND e.id = c.empresa_id;
  END
  $$;
COMMENT ON FUNCTION public.vincular_whatsapp(text, text, text, uuid) IS
  'Usa o código de vínculo do WhatsApp no número (da empresa ou, nulo, do Mago OS): liga o celular à pessoa.';

-- A versão anterior da API (durante a publicação) continua chamando as funções sem o canal: elas valem para o número do
-- Mago OS (canal nulo), pelas funções novas.
CREATE OR REPLACE FUNCTION public.reconhecer_whatsapp(numero_wa text)
  RETURNS TABLE (pessoa_id uuid, empresa_id uuid, pessoa_nome text, empresa_nome text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$ SELECT * FROM public.reconhecer_whatsapp(numero_wa, NULL::uuid) $$;
COMMENT ON FUNCTION public.reconhecer_whatsapp(text) IS
  'Como reconhecer_whatsapp(numero, canal), no número do Mago OS (para a versão anterior da API).';
CREATE OR REPLACE FUNCTION public.vincular_whatsapp(resumo_do_codigo text, numero_wa text, nome_wa text)
  RETURNS TABLE (pessoa_id uuid, empresa_id uuid, pessoa_nome text, empresa_nome text,
                 tirada_de uuid, tirada_de_empresa uuid, trocou_numero boolean)
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$ SELECT * FROM public.vincular_whatsapp(resumo_do_codigo, numero_wa, nome_wa, NULL::uuid) $$;
COMMENT ON FUNCTION public.vincular_whatsapp(text, text, text) IS
  'Como vincular_whatsapp(código, número, nome, canal), no número do Mago OS (para a versão anterior da API).';

REVOKE EXECUTE ON FUNCTION public.reconhecer_whatsapp(text, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.vincular_whatsapp(text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reconhecer_whatsapp(text, uuid) TO mago_app;
GRANT EXECUTE ON FUNCTION public.vincular_whatsapp(text, text, text, uuid) TO mago_app;

-- Down Migration

DROP FUNCTION public.vincular_whatsapp(text, text, text);
DROP FUNCTION public.reconhecer_whatsapp(text);
DROP FUNCTION public.vincular_whatsapp(text, text, text, uuid);
DROP FUNCTION public.reconhecer_whatsapp(text, uuid);
DELETE FROM public.vinculos_do_whatsapp;
UPDATE public.codigos_do_whatsapp SET usado_em = now() WHERE usado_em IS NULL;
ALTER TABLE public.codigos_do_whatsapp DROP CONSTRAINT codigos_do_whatsapp_canal, DROP COLUMN canal_id;
ALTER TABLE public.vinculos_do_whatsapp
  DROP CONSTRAINT vinculos_do_whatsapp_numero_check,
  ADD CONSTRAINT vinculos_do_whatsapp_numero_check CHECK (numero ~ '^[0-9]{8,15}$'),
  DROP CONSTRAINT vinculos_do_whatsapp_uma_pessoa_por_numero,
  DROP CONSTRAINT vinculos_do_whatsapp_um_por_pessoa_na_empresa,
  ADD CONSTRAINT vinculos_do_whatsapp_um_por_pessoa UNIQUE (pessoa_id),
  ADD CONSTRAINT vinculos_do_whatsapp_uma_pessoa_por_numero UNIQUE (numero),
  DROP CONSTRAINT vinculos_do_whatsapp_canal,
  DROP COLUMN canal_id;
COMMENT ON TABLE public.vinculos_do_whatsapp IS
  'O WhatsApp de cada pessoa (um de cada lado, na plataforma toda) e a empresa da conversa por lá (M8-09).';
COMMENT ON COLUMN public.vinculos_do_whatsapp.numero IS '[pessoal] O número do WhatsApp da pessoa, só os dígitos.';
COMMENT ON COLUMN public.vinculos_do_whatsapp.ultima_mensagem_em IS
  '[sistema] A última mensagem da pessoa: abre a janela de 24 horas da Meta.';
CREATE FUNCTION public.reconhecer_whatsapp(numero_wa text)
  RETURNS TABLE (pessoa_id uuid, empresa_id uuid, pessoa_nome text, empresa_nome text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT w.pessoa_id, w.empresa_id, p.nome, e.nome
      FROM public.vinculos_do_whatsapp w
      JOIN public.pessoas p ON p.id = w.pessoa_id AND p.situacao = 'ativa'
      JOIN public.vinculos v ON v.empresa_id = w.empresa_id AND v.pessoa_id = w.pessoa_id AND v.situacao = 'ativo'
      JOIN public.empresas e ON e.id = w.empresa_id AND e.situacao = 'ativa'
     WHERE w.numero = numero_wa
  $$;
COMMENT ON FUNCTION public.reconhecer_whatsapp(text) IS
  'Acha a pessoa e a empresa de um número de WhatsApp (a mensagem ainda não tem empresa). Só vínculos ativos.';
CREATE FUNCTION public.vincular_whatsapp(resumo_do_codigo text, numero_wa text, nome_wa text)
  RETURNS TABLE (pessoa_id uuid, empresa_id uuid, pessoa_nome text, empresa_nome text,
                 tirada_de uuid, tirada_de_empresa uuid, trocou_numero boolean)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE
    c public.codigos_do_whatsapp;
    antes public.vinculos_do_whatsapp;
    da_pessoa boolean := false;
  BEGIN
    UPDATE public.codigos_do_whatsapp k SET usado_em = now()
     WHERE k.resumo = resumo_do_codigo AND k.usado_em IS NULL AND k.vence_em > now()
       AND EXISTS (SELECT 1 FROM public.vinculos v JOIN public.empresas e ON e.id = v.empresa_id
                     JOIN public.pessoas p ON p.id = v.pessoa_id
                    WHERE v.empresa_id = k.empresa_id AND v.pessoa_id = k.pessoa_id AND v.situacao = 'ativo'
                      AND e.situacao = 'ativa' AND p.situacao = 'ativa')
    RETURNING * INTO c;
    IF c.id IS NULL THEN RETURN; END IF;
    SELECT * INTO antes FROM public.vinculos_do_whatsapp w WHERE w.numero = numero_wa AND w.pessoa_id <> c.pessoa_id;
    DELETE FROM public.vinculos_do_whatsapp w WHERE w.numero = numero_wa AND w.pessoa_id <> c.pessoa_id;
    DELETE FROM public.vinculos_do_whatsapp w WHERE w.pessoa_id = c.pessoa_id AND w.numero <> numero_wa;
    da_pessoa := FOUND;
    INSERT INTO public.vinculos_do_whatsapp AS w (empresa_id, pessoa_id, numero, nome, ultima_mensagem_em)
    VALUES (c.empresa_id, c.pessoa_id, numero_wa, nome_wa, now())
    ON CONFLICT ON CONSTRAINT vinculos_do_whatsapp_um_por_pessoa DO UPDATE
      SET empresa_id = EXCLUDED.empresa_id, nome = EXCLUDED.nome, vinculado_em = now(), conversa_id = NULL,
          ultima_mensagem_em = now();
    RETURN QUERY
      SELECT c.pessoa_id, c.empresa_id, p.nome, e.nome, antes.pessoa_id, antes.empresa_id, da_pessoa
        FROM public.pessoas p, public.empresas e WHERE p.id = c.pessoa_id AND e.id = c.empresa_id;
  END
  $$;
COMMENT ON FUNCTION public.vincular_whatsapp(text, text, text) IS
  'Usa o código de vínculo do WhatsApp: liga o número à pessoa, tirando-o de quem o tinha.';
REVOKE EXECUTE ON FUNCTION public.reconhecer_whatsapp(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.vincular_whatsapp(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reconhecer_whatsapp(text) TO mago_app;
GRANT EXECUTE ON FUNCTION public.vincular_whatsapp(text, text, text) TO mago_app;
DROP INDEX public.canais_de_contato_um_da_equipe;
ALTER TABLE public.canais_de_contato DROP CONSTRAINT canais_de_contato_equipe_no_whatsapp, DROP COLUMN finalidade;
