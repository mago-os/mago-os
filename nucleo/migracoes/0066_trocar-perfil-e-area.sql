-- Trocar o perfil e a área de quem já está na empresa (decisão 0067). Antes, a área só era escolhida no convite e
-- o perfil não mudava: para pôr alguém numa equipe, só desligando e convidando de novo. A função roda com os
-- direitos do dono (o papel do app só lê os vínculos) e confere tudo: quem pede é administrador ativo da empresa,
-- ninguém muda o próprio perfil e a empresa nunca fica sem administrador. Os ajustes de permissão continuam
-- valendo. Explicado em docs/banco/decisoes.md, seção 69.

-- Up Migration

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
    -- O administrador não tem área; o gestor precisa de uma (as regras da tabela conferem).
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

-- Down Migration

DROP FUNCTION public.trocar_perfil_e_area(uuid, text, text, uuid);
