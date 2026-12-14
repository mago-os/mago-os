-- M11-07: o acesso do cliente ao portal (contrato em contratos/src/portal/acesso.ts, decisão 0110).
-- 1. portais_do_cliente: a configuração de cada empresa (no ar ou não, entrada pelo WhatsApp e acesso automático). O
--    endereço e a cor são os da central de ajuda (centrais_de_ajuda): um endereço público por empresa.
-- 2. acessos_ao_portal: o contato (pessoa) que entra no portal, com o "vê tudo da organização" e o último acesso.
-- 3. sessoes_do_portal: a sessão do cliente, separada da sessão da equipe (o banco guarda só o resumo do cookie).
-- 4. codigos_do_portal: os links e os códigos de uso único (convite, entrar pelo e-mail ou pelo WhatsApp e confirmar
--    uma ação sensível, como trocar o e-mail). O banco guarda só o resumo.
-- 5. portal_do_endereco: a página pública acha a empresa pelo endereço (só o id, e só com o portal no ar).
-- 6. Gatilhos do acesso automático: o contato (pessoa) que abre um chamado ou entra num projeto ganha o acesso, se a
--    empresa ligou essa opção. Um acesso tirado pela equipe não volta sozinho.
-- Explicado em docs/banco/decisoes.md, seção 113.

-- Up Migration

CREATE TABLE public.portais_do_cliente (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas (id) ON DELETE CASCADE,
  ligado boolean NOT NULL DEFAULT false,
  entrada_por_whatsapp boolean NOT NULL DEFAULT false,
  acesso_automatico boolean NOT NULL DEFAULT false,
  atualizado_por uuid,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.portais_do_cliente IS
  'O portal do cliente de cada empresa (M11-07): no ar ou não, a entrada pelo WhatsApp e o acesso automático.';
COMMENT ON COLUMN public.portais_do_cliente.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.portais_do_cliente.ligado IS '[empresa] Se o portal está no ar (pede o endereço da central).';
COMMENT ON COLUMN public.portais_do_cliente.entrada_por_whatsapp IS
  '[empresa] Se o cliente pode entrar com um código pelo WhatsApp, além do link por e-mail.';
COMMENT ON COLUMN public.portais_do_cliente.acesso_automatico IS
  '[empresa] Se o contato que abre um chamado ou entra num projeto ganha o acesso sozinho.';
COMMENT ON COLUMN public.portais_do_cliente.atualizado_por IS '[sistema] Quem mudou por último (pessoa).';
COMMENT ON COLUMN public.portais_do_cliente.atualizado_em IS '[sistema] A última mudança.';
ALTER TABLE public.portais_do_cliente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portais_do_cliente FORCE ROW LEVEL SECURITY;
CREATE POLICY portais_do_cliente_da_empresa_ativa ON public.portais_do_cliente
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.acessos_ao_portal (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  contato_id uuid NOT NULL,
  situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'tirado')),
  ve_tudo_da_organizacao boolean NOT NULL DEFAULT false,
  origem text NOT NULL CHECK (origem IN ('convite', 'chamado', 'projeto')),
  criado_por uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  convidado_em timestamptz,
  ultimo_acesso_em timestamptz,
  tirado_por uuid,
  tirado_em timestamptz,
  CONSTRAINT acessos_ao_portal_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT acessos_ao_portal_um_por_contato UNIQUE (empresa_id, contato_id),
  CONSTRAINT acessos_ao_portal_tirado CHECK ((situacao = 'tirado') = (tirado_em IS NOT NULL)),
  CONSTRAINT acessos_ao_portal_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE public.acessos_ao_portal IS
  'Quem entra no portal do cliente (M11-07): um contato do tipo pessoa por linha. Cliente do portal não é usuário do plano.';
COMMENT ON COLUMN public.acessos_ao_portal.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.acessos_ao_portal.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.acessos_ao_portal.contato_id IS '[sistema] O contato (pessoa) que entra.';
COMMENT ON COLUMN public.acessos_ao_portal.situacao IS '[sistema] ativo ou tirado (pela equipe).';
COMMENT ON COLUMN public.acessos_ao_portal.ve_tudo_da_organizacao IS
  '[empresa] Se vê os chamados, projetos e faturas das organizações dele, e não só os dele.';
COMMENT ON COLUMN public.acessos_ao_portal.origem IS '[sistema] convite (pela ficha), chamado ou projeto (automático).';
COMMENT ON COLUMN public.acessos_ao_portal.criado_por IS '[sistema] Quem deu o acesso (pessoa); nulo: automático.';
COMMENT ON COLUMN public.acessos_ao_portal.criado_em IS '[sistema] Quando o acesso foi dado.';
COMMENT ON COLUMN public.acessos_ao_portal.convidado_em IS '[sistema] O último convite mandado por e-mail.';
COMMENT ON COLUMN public.acessos_ao_portal.ultimo_acesso_em IS '[sistema] A última entrada no portal.';
COMMENT ON COLUMN public.acessos_ao_portal.tirado_por IS '[sistema] Quem tirou o acesso (pessoa).';
COMMENT ON COLUMN public.acessos_ao_portal.tirado_em IS '[sistema] Quando o acesso foi tirado.';
ALTER TABLE public.acessos_ao_portal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.acessos_ao_portal FORCE ROW LEVEL SECURITY;
CREATE POLICY acessos_ao_portal_da_empresa_ativa ON public.acessos_ao_portal
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.sessoes_do_portal (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  acesso_id uuid NOT NULL,
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  criada_em timestamptz NOT NULL DEFAULT now(),
  ultimo_uso_em timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL,
  ip text CHECK (length(ip) <= 100),
  aparelho text CHECK (length(aparelho) <= 500),
  encerrada_em timestamptz,
  CONSTRAINT sessoes_do_portal_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT sessoes_do_portal_acesso FOREIGN KEY (empresa_id, acesso_id)
    REFERENCES public.acessos_ao_portal (empresa_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX sessoes_do_portal_por_token ON public.sessoes_do_portal (token_hash);
CREATE INDEX sessoes_do_portal_abertas ON public.sessoes_do_portal (empresa_id, acesso_id) WHERE encerrada_em IS NULL;
COMMENT ON TABLE public.sessoes_do_portal IS
  'As sessões do cliente no portal (M11-07), separadas das sessões da equipe: 7 dias sem uso ou 30 no máximo.';
COMMENT ON COLUMN public.sessoes_do_portal.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.sessoes_do_portal.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.sessoes_do_portal.acesso_id IS '[sistema] O acesso do cliente.';
COMMENT ON COLUMN public.sessoes_do_portal.token_hash IS '[sensivel] Resumo SHA-256 do cookie da sessão (o cookie não fica guardado).';
COMMENT ON COLUMN public.sessoes_do_portal.criada_em IS '[sistema] Quando o cliente entrou.';
COMMENT ON COLUMN public.sessoes_do_portal.ultimo_uso_em IS '[sistema] O último uso (gravado no máximo a cada 5 minutos).';
COMMENT ON COLUMN public.sessoes_do_portal.expira_em IS '[sistema] O máximo da sessão, mesmo em uso.';
COMMENT ON COLUMN public.sessoes_do_portal.ip IS '[pessoal] O IP de quem entrou.';
COMMENT ON COLUMN public.sessoes_do_portal.aparelho IS '[pessoal] O navegador de quem entrou.';
COMMENT ON COLUMN public.sessoes_do_portal.encerrada_em IS '[sistema] Quando saiu, saiu de todos ou teve o acesso tirado.';
ALTER TABLE public.sessoes_do_portal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessoes_do_portal FORCE ROW LEVEL SECURITY;
CREATE POLICY sessoes_do_portal_da_empresa_ativa ON public.sessoes_do_portal
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE TABLE public.codigos_do_portal (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  acesso_id uuid NOT NULL,
  finalidade text NOT NULL CHECK (finalidade IN ('convite', 'entrar', 'trocar_email')),
  meio text NOT NULL CHECK (meio IN ('email', 'whatsapp')),
  destino text NOT NULL CHECK (length(destino) BETWEEN 3 AND 254),
  segredo_hash text NOT NULL CHECK (segredo_hash ~ '^[0-9a-f]{64}$'),
  dado text CHECK (length(dado) <= 254),
  sessao_id uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  vale_ate timestamptz NOT NULL,
  usado_em timestamptz,
  tentativas smallint NOT NULL DEFAULT 0 CHECK (tentativas BETWEEN 0 AND 100),
  ip text CHECK (length(ip) <= 100),
  aparelho text CHECK (length(aparelho) <= 500),
  CONSTRAINT codigos_do_portal_acesso FOREIGN KEY (empresa_id, acesso_id)
    REFERENCES public.acessos_ao_portal (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT codigos_do_portal_sessao FOREIGN KEY (empresa_id, sessao_id)
    REFERENCES public.sessoes_do_portal (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT codigos_do_portal_acao_na_sessao CHECK ((finalidade = 'trocar_email') = (sessao_id IS NOT NULL))
);
CREATE UNIQUE INDEX codigos_do_portal_por_segredo ON public.codigos_do_portal (segredo_hash);
CREATE INDEX codigos_do_portal_por_acesso ON public.codigos_do_portal (empresa_id, acesso_id, criado_em);
COMMENT ON TABLE public.codigos_do_portal IS
  'Os links e os códigos de uso único do portal (M11-07): convite, entrar e confirmar uma ação sensível.';
COMMENT ON COLUMN public.codigos_do_portal.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.codigos_do_portal.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.codigos_do_portal.acesso_id IS '[sistema] O acesso do cliente.';
COMMENT ON COLUMN public.codigos_do_portal.finalidade IS '[sistema] convite, entrar ou trocar_email.';
COMMENT ON COLUMN public.codigos_do_portal.meio IS '[sistema] Por onde foi: email ou whatsapp.';
COMMENT ON COLUMN public.codigos_do_portal.destino IS '[pessoal] O e-mail ou o WhatsApp que recebeu.';
COMMENT ON COLUMN public.codigos_do_portal.segredo_hash IS '[sensivel] Resumo SHA-256 do link ou do código (ele não fica guardado).';
COMMENT ON COLUMN public.codigos_do_portal.dado IS '[pessoal] Na troca de e-mail: o e-mail novo.';
COMMENT ON COLUMN public.codigos_do_portal.sessao_id IS '[sistema] Na ação sensível: a sessão que pediu o código.';
COMMENT ON COLUMN public.codigos_do_portal.criado_em IS '[sistema] Quando foi mandado.';
COMMENT ON COLUMN public.codigos_do_portal.vale_ate IS '[sistema] Até quando vale.';
COMMENT ON COLUMN public.codigos_do_portal.usado_em IS '[sistema] Quando foi usado (uma vez só).';
COMMENT ON COLUMN public.codigos_do_portal.tentativas IS '[sistema] Tentativas erradas (5 matam o código).';
COMMENT ON COLUMN public.codigos_do_portal.ip IS '[pessoal] O IP de quem pediu.';
COMMENT ON COLUMN public.codigos_do_portal.aparelho IS '[pessoal] O navegador de quem pediu.';
ALTER TABLE public.codigos_do_portal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.codigos_do_portal FORCE ROW LEVEL SECURITY;
CREATE POLICY codigos_do_portal_da_empresa_ativa ON public.codigos_do_portal
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A página pública: a empresa pelo endereço da central, só com o portal no ar e a empresa ativa (só o id).
CREATE FUNCTION public.portal_do_endereco(p_endereco text)
  RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT pc.empresa_id FROM public.portais_do_cliente pc
      JOIN public.centrais_de_ajuda ca ON ca.empresa_id = pc.empresa_id
      JOIN public.empresas e ON e.id = pc.empresa_id
     WHERE ca.endereco = p_endereco AND pc.ligado AND e.situacao = 'ativa'
  $$;
COMMENT ON FUNCTION public.portal_do_endereco(text) IS
  'Para as rotas públicas do portal do cliente (M11-07): a empresa do endereço, com o portal no ar. Só o id.';
REVOKE EXECUTE ON FUNCTION public.portal_do_endereco(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_do_endereco(text) TO mago_app;

-- O acesso automático (com o portal no ar e a opção ligada): só contato ativo do tipo pessoa, e nunca por cima de um
-- acesso que já existe (um acesso tirado continua tirado).
CREATE FUNCTION public.acesso_automatico_ao_portal()
  RETURNS trigger
  LANGUAGE plpgsql
  AS $$
  BEGIN
    IF EXISTS (SELECT 1 FROM public.portais_do_cliente p
                WHERE p.empresa_id = NEW.empresa_id AND p.ligado AND p.acesso_automatico)
       AND EXISTS (SELECT 1 FROM public.contatos k
                    WHERE k.empresa_id = NEW.empresa_id AND k.id = NEW.contato_id AND k.tipo = 'pessoa'
                      AND k.situacao = 'ativo') THEN
      INSERT INTO public.acessos_ao_portal (empresa_id, contato_id, origem)
        VALUES (NEW.empresa_id, NEW.contato_id, TG_ARGV[0])
        ON CONFLICT (empresa_id, contato_id) DO NOTHING;
    END IF;
    RETURN NEW;
  END
  $$;
COMMENT ON FUNCTION public.acesso_automatico_ao_portal() IS
  'Gatilho do acesso automático ao portal (M11-07): o contato do chamado novo ou do projeto ganha o acesso.';
CREATE TRIGGER chamados_acesso_ao_portal AFTER INSERT ON public.chamados
  FOR EACH ROW EXECUTE FUNCTION public.acesso_automatico_ao_portal('chamado');
CREATE TRIGGER contatos_de_projeto_acesso_ao_portal AFTER INSERT ON public.contatos_de_projeto
  FOR EACH ROW EXECUTE FUNCTION public.acesso_automatico_ao_portal('projeto');

-- Down Migration

DROP TRIGGER contatos_de_projeto_acesso_ao_portal ON public.contatos_de_projeto;
DROP TRIGGER chamados_acesso_ao_portal ON public.chamados;
DROP FUNCTION public.acesso_automatico_ao_portal();
DROP FUNCTION public.portal_do_endereco(text);
DROP TABLE public.codigos_do_portal;
DROP TABLE public.sessoes_do_portal;
DROP TABLE public.acessos_ao_portal;
DROP TABLE public.portais_do_cliente;
