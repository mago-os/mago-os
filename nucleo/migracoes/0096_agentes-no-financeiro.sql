-- M10-12: o agente aprova reembolsos e dá baixa (decisão 0095), opcional e bloqueado por padrão nas regras do agente.
-- 1. regras_financeiras_dos_agentes: o teto de valor da empresa (em reais) acima do qual a decisão ou a baixa pedida a
--    um agente sempre vai para uma pessoa. Sem teto, tudo vai para uma pessoa.
-- 2. reembolsos.decidido_por_agente_id e baixas_financeiras.feita_por_agente_id: o agente que decidiu ou deu a baixa
--    (a pessoa por trás continua em decidido_por e feita_por).
-- 3. tem_segundo_fator(pessoa): a baixa pelo agente exige, como na tela, a verificação em duas etapas de quem comanda
--    o agente. Só responde sobre quem tem vínculo ativo na empresa ativa; devolve só sim ou não.
-- Explicado em docs/banco/decisoes.md, seção 99.

-- Up Migration

CREATE TABLE public.regras_financeiras_dos_agentes (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas (id) ON DELETE CASCADE,
  teto_centavos bigint CHECK (teto_centavos BETWEEN 1 AND 1000000000000),
  mudada_por uuid,
  mudada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT regras_financeiras_dos_agentes_mudada_por FOREIGN KEY (empresa_id, mudada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (mudada_por)
);
COMMENT ON TABLE public.regras_financeiras_dos_agentes IS
  'O teto de valor dos agentes no financeiro (M10-12): acima dele, decidir reembolso e dar baixa sempre vão para uma pessoa.';
COMMENT ON COLUMN public.regras_financeiras_dos_agentes.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.regras_financeiras_dos_agentes.teto_centavos IS '[empresa] Teto em centavos de real (nulo: tudo vai para uma pessoa).';
COMMENT ON COLUMN public.regras_financeiras_dos_agentes.mudada_por IS '[sistema] Administrador que mudou por último.';
COMMENT ON COLUMN public.regras_financeiras_dos_agentes.mudada_em IS '[sistema] Quando mudou.';

ALTER TABLE public.regras_financeiras_dos_agentes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.regras_financeiras_dos_agentes FORCE ROW LEVEL SECURITY;
-- Sem DELETE: tirar o teto é deixar nulo.
CREATE POLICY regras_financeiras_dos_agentes_ler ON public.regras_financeiras_dos_agentes
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY regras_financeiras_dos_agentes_criar ON public.regras_financeiras_dos_agentes
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY regras_financeiras_dos_agentes_mudar ON public.regras_financeiras_dos_agentes
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

ALTER TABLE public.reembolsos
  ADD COLUMN decidido_por_agente_id uuid,
  ADD CONSTRAINT reembolsos_decidido_por_agente FOREIGN KEY (empresa_id, decidido_por_agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (decidido_por_agente_id);
COMMENT ON COLUMN public.reembolsos.decidido_por_agente_id IS '[sistema] Agente que decidiu, a pedido de decidido_por (M10-12).';

ALTER TABLE public.baixas_financeiras
  ADD COLUMN feita_por_agente_id uuid,
  ADD CONSTRAINT baixas_financeiras_feita_por_agente FOREIGN KEY (empresa_id, feita_por_agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (feita_por_agente_id),
  ADD CONSTRAINT baixas_financeiras_agente_com_pessoa CHECK (feita_por_agente_id IS NULL OR feita_por IS NOT NULL);
COMMENT ON COLUMN public.baixas_financeiras.feita_por_agente_id IS '[sistema] Agente que deu a baixa, a pedido de feita_por (M10-12).';

-- A verificação em duas etapas de quem comanda o agente, como a tela de baixa exige (só sim ou não).
CREATE FUNCTION public.tem_segundo_fator(pessoa uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, acesso, pg_temp
  AS $$
    SELECT EXISTS (
             SELECT 1 FROM public.vinculos v
              WHERE v.pessoa_id = pessoa AND v.empresa_id = public.empresa_ativa() AND v.situacao = 'ativo'
           )
       AND (
             EXISTS (SELECT 1 FROM acesso.passkeys k WHERE k.pessoa_id = pessoa)
             OR (
               NOT acesso.exige_passkey(pessoa)
               AND EXISTS (
                 SELECT 1 FROM acesso.dois_fatores d JOIN public.pessoas p ON p.id = d.pessoa_id
                  WHERE d.pessoa_id = pessoa AND d.verificado AND p.dois_fatores_ativo
               )
             )
           )
  $$;
COMMENT ON FUNCTION public.tem_segundo_fator(uuid) IS
  'Se a pessoa, com vínculo ativo na empresa ativa, tem a verificação em duas etapas pronta (como a tela de baixa exige).';
REVOKE EXECUTE ON FUNCTION public.tem_segundo_fator(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tem_segundo_fator(uuid) TO mago_app;

-- Down Migration

DROP FUNCTION public.tem_segundo_fator(uuid);
ALTER TABLE public.baixas_financeiras
  DROP CONSTRAINT baixas_financeiras_agente_com_pessoa,
  DROP CONSTRAINT baixas_financeiras_feita_por_agente,
  DROP COLUMN feita_por_agente_id;
ALTER TABLE public.reembolsos
  DROP CONSTRAINT reembolsos_decidido_por_agente,
  DROP COLUMN decidido_por_agente_id;
DROP TABLE public.regras_financeiras_dos_agentes;
