-- M11-13: "Falar com o suporte" vira chamado na Mago Plataforma (decisão 0116).
-- 1. regras_da_plataforma ganha a empresa que atende o suporte da plataforma, escolhida pelo Dono entre as empresas em
--    que ele é administrador. Os chamados do suporte ficam nessa empresa, com fila, dono, prazo e painel.
-- 2. chamados aceita a origem plataforma e guarda quem pediu (a pessoa do Mago OS), a empresa de onde pediu e o
--    contexto (a tela, o número de rastreio e os últimos passos).
-- 3. empresa_do_suporte() diz qual é a empresa (só o id); mudar_empresa_do_suporte(pessoa, empresa) só pelo Dono.
-- Explicado em docs/banco/decisoes.md, seção 117.

-- Up Migration

ALTER TABLE acesso.regras_da_plataforma
  ADD COLUMN empresa_do_suporte_id uuid REFERENCES public.empresas (id) ON DELETE SET NULL;
COMMENT ON COLUMN acesso.regras_da_plataforma.empresa_do_suporte_id IS
  '[sistema] A empresa que atende o suporte da plataforma (vazio: o "Falar com o suporte" fica desligado).';

ALTER TABLE public.chamados DROP CONSTRAINT chamados_origem_check;
ALTER TABLE public.chamados ADD CONSTRAINT chamados_origem_check
  CHECK (origem IN ('equipe', 'conversa', 'portal', 'central', 'agente', 'api', 'plataforma'));
ALTER TABLE public.chamados
  ADD COLUMN pessoa_solicitante_id uuid REFERENCES public.pessoas (id) ON DELETE SET NULL,
  ADD COLUMN empresa_de_origem_id uuid REFERENCES public.empresas (id) ON DELETE SET NULL,
  ADD COLUMN contexto_do_pedido jsonb;
COMMENT ON COLUMN public.chamados.pessoa_solicitante_id IS
  '[pessoal] No suporte da plataforma: a pessoa do Mago OS que pediu ajuda, que acompanha o chamado pelo próprio Mago OS.';
COMMENT ON COLUMN public.chamados.empresa_de_origem_id IS
  '[sistema] No suporte da plataforma: a empresa em que a pessoa estava quando pediu ajuda.';
COMMENT ON COLUMN public.chamados.contexto_do_pedido IS
  '[empresa] No suporte da plataforma: a tela, o número de rastreio do erro e os últimos passos de quem pediu.';
CREATE INDEX chamados_da_pessoa_solicitante ON public.chamados (empresa_id, pessoa_solicitante_id)
  WHERE pessoa_solicitante_id IS NOT NULL;

CREATE FUNCTION acesso.empresa_do_suporte() RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = acesso, pg_temp
  AS $$ SELECT empresa_do_suporte_id FROM acesso.regras_da_plataforma LIMIT 1 $$;
COMMENT ON FUNCTION acesso.empresa_do_suporte() IS 'A empresa que atende o suporte da plataforma (só o id).';

CREATE FUNCTION acesso.mudar_empresa_do_suporte(pessoa uuid, empresa uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = acesso, public, pg_temp
  AS $$
  BEGIN
    IF NOT acesso.e_dono_da_plataforma(pessoa) THEN
      RAISE EXCEPTION 'Só o Dono da plataforma escolhe a empresa do suporte';
    END IF;
    IF empresa IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.vinculos v
       WHERE v.pessoa_id = pessoa AND v.empresa_id = empresa AND v.situacao = 'ativo' AND v.perfil = 'administrador'
    ) THEN
      RAISE EXCEPTION 'A empresa do suporte precisa ser uma em que o Dono é administrador';
    END IF;
    UPDATE acesso.regras_da_plataforma SET empresa_do_suporte_id = empresa;
  END
  $$;
COMMENT ON FUNCTION acesso.mudar_empresa_do_suporte(uuid, uuid) IS
  'Escolhe a empresa que atende o suporte da plataforma, só pelo Dono e entre as empresas em que ele é administrador.';

REVOKE EXECUTE ON FUNCTION acesso.empresa_do_suporte(), acesso.mudar_empresa_do_suporte(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION acesso.empresa_do_suporte(), acesso.mudar_empresa_do_suporte(uuid, uuid) TO mago_acesso;

-- Down Migration

DROP FUNCTION acesso.mudar_empresa_do_suporte(uuid, uuid);
DROP FUNCTION acesso.empresa_do_suporte();
DROP INDEX public.chamados_da_pessoa_solicitante;
ALTER TABLE public.chamados DROP COLUMN contexto_do_pedido, DROP COLUMN empresa_de_origem_id,
  DROP COLUMN pessoa_solicitante_id;
DELETE FROM public.chamados WHERE origem = 'plataforma';
ALTER TABLE public.chamados DROP CONSTRAINT chamados_origem_check;
ALTER TABLE public.chamados ADD CONSTRAINT chamados_origem_check
  CHECK (origem IN ('equipe', 'conversa', 'portal', 'central', 'agente', 'api'));
ALTER TABLE acesso.regras_da_plataforma DROP COLUMN empresa_do_suporte_id;
