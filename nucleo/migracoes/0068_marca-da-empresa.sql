-- M9-02: marca da empresa no canto do menu (decisão 0070, aprovada pelo Sandro em 02/12/2026).
-- 1. logos_de_empresa: o logo de cada empresa (PNG, JPG ou WebP até 1 MB, já conferido pelo antivírus), no banco
--    porque é pequeno e aparece em toda tela. Isolado por empresa: quem lê é a empresa ativa (a lista do canto lê o
--    logo de cada empresa da pessoa abrindo aquela empresa, e empresa_ativa() confere o vínculo).
-- 2. pessoas.ultima_empresa_id: a última empresa que a pessoa abriu, para o login abrir nela.
-- 3. empresas.texto_do_botao_do_mago e icone_do_botao_do_mago: o botão "Falar com o mago" de cada empresa.
-- 4. acesso.empresa_inicial(): a única empresa; senão a última usada (se o vínculo ainda vale); senão a primeira em
--    ordem alfabética. Toda sessão nova nasce com empresa.

-- Up Migration

CREATE TABLE public.logos_de_empresa (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas (id) ON DELETE CASCADE,
  imagem bytea NOT NULL CHECK (octet_length(imagem) BETWEEN 1 AND 1048576),
  tipo text NOT NULL CHECK (tipo IN ('image/png', 'image/jpeg', 'image/webp')),
  versao text NOT NULL CHECK (versao ~ '^[0-9a-f]{16}$'),
  enviado_por_pessoa_id uuid REFERENCES public.pessoas (id) ON DELETE SET NULL,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.logos_de_empresa IS
  'O logo de cada empresa, mostrado no canto do menu. Uma imagem por empresa, conferida pelo antivírus antes de entrar.';
COMMENT ON COLUMN public.logos_de_empresa.empresa_id IS '[sistema] Empresa dona do logo.';
COMMENT ON COLUMN public.logos_de_empresa.imagem IS '[empresa] A imagem do logo (até 1 MB).';
COMMENT ON COLUMN public.logos_de_empresa.tipo IS '[empresa] Formato da imagem: PNG, JPG ou WebP (SVG não entra).';
COMMENT ON COLUMN public.logos_de_empresa.versao IS
  '[sistema] Começo da impressão digital SHA-256 da imagem; muda o endereço quando o logo muda (cache do navegador).';
COMMENT ON COLUMN public.logos_de_empresa.enviado_por_pessoa_id IS '[sistema] Quem enviou o logo.';
COMMENT ON COLUMN public.logos_de_empresa.atualizado_em IS '[sistema] Quando o logo foi enviado.';

ALTER TABLE public.logos_de_empresa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logos_de_empresa FORCE ROW LEVEL SECURITY;
CREATE POLICY logos_de_empresa_da_empresa_ativa ON public.logos_de_empresa
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

ALTER TABLE public.pessoas
  ADD COLUMN ultima_empresa_id uuid REFERENCES public.empresas (id) ON DELETE SET NULL;
COMMENT ON COLUMN public.pessoas.ultima_empresa_id IS
  '[pessoal] Última empresa que a pessoa abriu; o login abre nela enquanto o vínculo valer.';
GRANT UPDATE (ultima_empresa_id) ON public.pessoas TO mago_acesso;

ALTER TABLE public.empresas
  ADD COLUMN texto_do_botao_do_mago text CHECK (char_length(texto_do_botao_do_mago) BETWEEN 1 AND 30),
  ADD COLUMN icone_do_botao_do_mago text NOT NULL DEFAULT 'mago'
    CHECK (icone_do_botao_do_mago IN ('mago', 'brilho', 'conversa', 'robo', 'varinha', 'fone', 'lampada'));
COMMENT ON COLUMN public.empresas.texto_do_botao_do_mago IS
  '[empresa] Texto do botão "Falar com o mago" (até 30 caracteres); vazio usa o padrão.';
COMMENT ON COLUMN public.empresas.icone_do_botao_do_mago IS '[empresa] Ícone do botão "Falar com o mago".';

CREATE OR REPLACE FUNCTION acesso.empresa_inicial(pessoa uuid) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    WITH minhas AS (
      SELECT e.id, e.nome FROM public.vinculos v JOIN public.empresas e ON e.id = v.empresa_id
       WHERE v.pessoa_id = pessoa AND v.situacao = 'ativo' AND e.situacao = 'ativa'
    )
    SELECT COALESCE(
      (SELECT m.id FROM minhas m JOIN public.pessoas p ON p.id = pessoa AND p.ultima_empresa_id = m.id),
      (SELECT m.id FROM minhas m ORDER BY lower(m.nome), m.id LIMIT 1)
    )
  $$;
COMMENT ON FUNCTION acesso.empresa_inicial(uuid) IS
  'Empresa ativa de uma sessão nova: a última que a pessoa abriu, se o vínculo vale; senão a primeira em ordem alfabética.';

-- Down Migration

CREATE OR REPLACE FUNCTION acesso.empresa_inicial(pessoa uuid) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT CASE WHEN count(*) = 1 THEN min(v.empresa_id::text)::uuid END
      FROM public.vinculos v JOIN public.empresas e ON e.id = v.empresa_id
     WHERE v.pessoa_id = pessoa AND v.situacao = 'ativo' AND e.situacao = 'ativa'
  $$;
COMMENT ON FUNCTION acesso.empresa_inicial(uuid) IS
  'Empresa ativa de uma sessão nova: a única com vínculo ativo da pessoa, ou nula se houver mais de uma.';
ALTER TABLE public.empresas DROP COLUMN icone_do_botao_do_mago, DROP COLUMN texto_do_botao_do_mago;
REVOKE UPDATE (ultima_empresa_id) ON public.pessoas FROM mago_acesso;
ALTER TABLE public.pessoas DROP COLUMN ultima_empresa_id;
DROP TABLE public.logos_de_empresa;
