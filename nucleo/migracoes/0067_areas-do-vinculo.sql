-- Pessoa em mais de uma área (decisão 0068, pedido do Sandro em 02/12/2026). Cada pessoa da empresa (que não é
-- administradora) pode estar em quantas áreas quiser, sem limite, e em cada uma é gestora ou membro. O "Da equipe"
-- passa a valer para as áreas dela (núcleo, nucleo/src/permissoes). As colunas vinculos.perfil e vinculos.area
-- continuam como resumo, mantidas pelo banco: perfil "gestor_area" quando é gestora de alguma área, e a área é a
-- primeira (as gestoras antes). Assim o convite e o que já lia as duas colunas seguem funcionando.
-- Explicado em docs/banco/decisoes.md, seção 70.

-- Up Migration

CREATE TABLE public.areas_do_vinculo (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  vinculo_id uuid NOT NULL REFERENCES public.vinculos (id) ON DELETE CASCADE,
  area text NOT NULL CHECK (area ~ '^[a-z][a-z0-9_]{1,39}$'),
  papel text NOT NULL CHECK (papel IN ('gestor', 'membro')),
  criada_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (vinculo_id, area)
);
CREATE INDEX areas_do_vinculo_da_empresa ON public.areas_do_vinculo (empresa_id, area);
COMMENT ON TABLE public.areas_do_vinculo IS
  'As áreas (equipes) de cada pessoa na empresa, sem limite, e o papel dela em cada uma: gestora ou membro.';
COMMENT ON COLUMN public.areas_do_vinculo.empresa_id IS '[sistema] Empresa do vínculo.';
COMMENT ON COLUMN public.areas_do_vinculo.vinculo_id IS '[sistema] Vínculo (pessoa na empresa).';
COMMENT ON COLUMN public.areas_do_vinculo.area IS '[empresa] Área (ex.: comercial).';
COMMENT ON COLUMN public.areas_do_vinculo.papel IS
  '[empresa] gestor: vê e age como gestor naquela área; membro: como funcionário daquela área.';
COMMENT ON COLUMN public.areas_do_vinculo.criada_em IS '[sistema] Quando a pessoa entrou na área.';

ALTER TABLE public.areas_do_vinculo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.areas_do_vinculo FORCE ROW LEVEL SECURITY;
-- Só leitura para o app, isolada por empresa. Mudar é pela função trocar_perfil_e_areas() ou pelo gatilho abaixo.
CREATE POLICY areas_do_vinculo_da_empresa_ativa ON public.areas_do_vinculo
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());

-- As áreas que já existem viram a primeira (e única) área de cada pessoa.
INSERT INTO public.areas_do_vinculo (empresa_id, vinculo_id, area, papel)
  SELECT empresa_id, id, area, CASE WHEN perfil = 'gestor_area' THEN 'gestor' ELSE 'membro' END
    FROM public.vinculos WHERE area IS NOT NULL AND perfil <> 'administrador';

-- Quem grava perfil e área direto no vínculo (o convite, o reconvite, os testes) ganha a lista com essa área só.
-- A função de troca avisa (mago.areas_do_vinculo) para o gatilho não desfazer a lista que ela acabou de gravar.
CREATE FUNCTION public.areas_do_vinculo_pelo_vinculo() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF current_setting('mago.areas_do_vinculo', true) = '1' THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND NEW.perfil IS NOT DISTINCT FROM OLD.perfil AND NEW.area IS NOT DISTINCT FROM OLD.area THEN
      RETURN NEW;
    END IF;
    DELETE FROM public.areas_do_vinculo WHERE vinculo_id = NEW.id;
    IF NEW.area IS NOT NULL AND NEW.perfil <> 'administrador' THEN
      INSERT INTO public.areas_do_vinculo (empresa_id, vinculo_id, area, papel)
        VALUES (NEW.empresa_id, NEW.id, NEW.area, CASE WHEN NEW.perfil = 'gestor_area' THEN 'gestor' ELSE 'membro' END);
    END IF;
    RETURN NEW;
  END
  $$;
COMMENT ON FUNCTION public.areas_do_vinculo_pelo_vinculo() IS
  'Mantém areas_do_vinculo quando o perfil ou a área são gravados direto no vínculo (convite, reconvite).';
CREATE TRIGGER areas_do_vinculo_pelo_vinculo AFTER INSERT OR UPDATE OF perfil, area ON public.vinculos
  FOR EACH ROW EXECUTE FUNCTION public.areas_do_vinculo_pelo_vinculo();

-- A troca (decisão 0067) passa a receber a lista: administrador, ou as áreas com o papel em cada uma.
DROP FUNCTION public.trocar_perfil_e_area(uuid, text, text, uuid);
CREATE FUNCTION public.trocar_perfil_e_areas(vinculo uuid, administrador boolean, novas_areas jsonb, quem uuid)
  RETURNS TABLE (perfil_antes text, areas_antes jsonb)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE
    alvo public.vinculos;
    antes jsonb;
    novo_perfil text;
    nova_area text;
  BEGIN
    IF public.empresa_ativa() IS NULL THEN RAISE EXCEPTION 'Trocar perfil: sem empresa ativa'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.vinculos v WHERE v.empresa_id = public.empresa_ativa()
                    AND v.pessoa_id = quem AND v.perfil = 'administrador' AND v.situacao = 'ativo') THEN
      RAISE EXCEPTION 'Trocar perfil: só o administrador troca o perfil e as áreas';
    END IF;
    SELECT * INTO alvo FROM public.vinculos
     WHERE id = vinculo AND empresa_id = public.empresa_ativa() FOR UPDATE;
    IF alvo.id IS NULL OR alvo.situacao = 'desligado' THEN
      RAISE EXCEPTION 'Trocar perfil: essa pessoa não está nesta empresa';
    END IF;
    IF alvo.pessoa_id = quem THEN RAISE EXCEPTION 'Trocar perfil: ninguém troca o próprio perfil'; END IF;
    IF alvo.perfil = 'administrador' AND NOT administrador AND NOT EXISTS (
         SELECT 1 FROM public.vinculos v WHERE v.empresa_id = alvo.empresa_id AND v.id <> alvo.id
            AND v.perfil = 'administrador' AND v.situacao = 'ativo') THEN
      RAISE EXCEPTION 'Trocar perfil: a empresa não pode ficar sem administrador';
    END IF;
    IF jsonb_typeof(novas_areas) <> 'array' THEN RAISE EXCEPTION 'Trocar perfil: áreas inválidas'; END IF;

    SELECT coalesce(jsonb_agg(jsonb_build_object('area', a.area, 'papel', a.papel) ORDER BY a.area), '[]'::jsonb)
      INTO antes FROM public.areas_do_vinculo a WHERE a.vinculo_id = alvo.id;

    PERFORM set_config('mago.areas_do_vinculo', '1', true);
    DELETE FROM public.areas_do_vinculo WHERE vinculo_id = alvo.id;
    IF administrador THEN
      novo_perfil := 'administrador';
      nova_area := NULL;
    ELSE
      -- As regras da tabela conferem o nome da área e o papel; a mesma área duas vezes é recusada pela chave.
      INSERT INTO public.areas_do_vinculo (empresa_id, vinculo_id, area, papel)
        SELECT alvo.empresa_id, alvo.id, x->>'area', x->>'papel' FROM jsonb_array_elements(novas_areas) x;
      SELECT CASE WHEN bool_or(papel = 'gestor') THEN 'gestor_area' ELSE 'funcionario' END,
             (array_agg(area ORDER BY papel = 'gestor' DESC, area))[1]
        INTO novo_perfil, nova_area FROM public.areas_do_vinculo WHERE vinculo_id = alvo.id;
      novo_perfil := coalesce(novo_perfil, 'funcionario');
    END IF;
    UPDATE public.vinculos SET perfil = novo_perfil, area = nova_area WHERE id = alvo.id;
    PERFORM set_config('mago.areas_do_vinculo', '', true);
    RETURN QUERY SELECT alvo.perfil, antes;
  END
  $$;
COMMENT ON FUNCTION public.trocar_perfil_e_areas(uuid, boolean, jsonb, uuid) IS
  'Troca o perfil e as áreas (com o papel em cada uma) de uma pessoa da empresa ativa: só o administrador, ninguém o próprio, nunca sem administrador. Devolve como era antes.';
REVOKE EXECUTE ON FUNCTION public.trocar_perfil_e_areas(uuid, boolean, jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.trocar_perfil_e_areas(uuid, boolean, jsonb, uuid) TO mago_app;

-- Down Migration

DROP FUNCTION public.trocar_perfil_e_areas(uuid, boolean, jsonb, uuid);
DROP TRIGGER areas_do_vinculo_pelo_vinculo ON public.vinculos;
DROP FUNCTION public.areas_do_vinculo_pelo_vinculo();
DROP TABLE public.areas_do_vinculo;

CREATE FUNCTION public.trocar_perfil_e_area(vinculo uuid, novo_perfil text, nova_area text, quem uuid)
  RETURNS TABLE (perfil_antes text, area_antes text)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  DECLARE
    alvo public.vinculos;
  BEGIN
    IF public.empresa_ativa() IS NULL THEN RAISE EXCEPTION 'Trocar perfil: sem empresa ativa'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.vinculos v WHERE v.empresa_id = public.empresa_ativa()
                    AND v.pessoa_id = quem AND v.perfil = 'administrador' AND v.situacao = 'ativo') THEN
      RAISE EXCEPTION 'Trocar perfil: só o administrador troca o perfil e a área';
    END IF;
    SELECT * INTO alvo FROM public.vinculos
     WHERE id = vinculo AND empresa_id = public.empresa_ativa() FOR UPDATE;
    IF alvo.id IS NULL OR alvo.situacao = 'desligado' THEN
      RAISE EXCEPTION 'Trocar perfil: essa pessoa não está nesta empresa';
    END IF;
    IF alvo.pessoa_id = quem THEN RAISE EXCEPTION 'Trocar perfil: ninguém troca o próprio perfil'; END IF;
    IF alvo.perfil = 'administrador' AND novo_perfil <> 'administrador' AND NOT EXISTS (
         SELECT 1 FROM public.vinculos v WHERE v.empresa_id = alvo.empresa_id AND v.id <> alvo.id
            AND v.perfil = 'administrador' AND v.situacao = 'ativo') THEN
      RAISE EXCEPTION 'Trocar perfil: a empresa não pode ficar sem administrador';
    END IF;
    UPDATE public.vinculos
       SET perfil = novo_perfil, area = CASE WHEN novo_perfil = 'administrador' THEN NULL ELSE nova_area END
     WHERE id = alvo.id;
    RETURN QUERY SELECT alvo.perfil, alvo.area;
  END
  $$;
COMMENT ON FUNCTION public.trocar_perfil_e_area(uuid, text, text, uuid) IS
  'Troca o perfil e a área de uma pessoa da empresa ativa (só o administrador; ninguém o próprio; a empresa nunca fica sem administrador). Devolve como era antes.';
REVOKE EXECUTE ON FUNCTION public.trocar_perfil_e_area(uuid, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.trocar_perfil_e_area(uuid, text, text, uuid) TO mago_app;
