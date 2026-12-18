-- Up Migration
-- M12-03, parte 2 (decisão 0122, itens 4, 7 e 8; docs/banco/decisoes.md seção 125):
-- 1. Concluir a tarefa de um compromisso cumpre o compromisso; cancelar a tarefa cancela o compromisso.
-- 2. conversas_para_resumir: as conversas longas (mais de 40 mensagens) sem resumo ou com 20 mensagens novas desde ele.
-- 3. motivos_para_aprender: o motivo da perda que apareceu em 3 ou mais negócios perdidos nos últimos 6 meses e ainda
--    não virou memória da empresa (aprendizados_de_perda guarda qual memória nasceu de cada motivo).
-- As duas funções olham todas as empresas e devolvem só ids (lista conferida em regras-do-banco.test.ts).

CREATE FUNCTION public.tarefa_cumpre_o_compromisso() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF NEW.status IN ('concluida', 'cancelada') AND OLD.status IS DISTINCT FROM NEW.status THEN
      UPDATE public.fatos_de_contato
         SET situacao_do_compromisso = CASE WHEN NEW.status = 'concluida' THEN 'cumprido' ELSE 'cancelado' END,
             atualizado_em = now()
       WHERE empresa_id = NEW.empresa_id AND tarefa_id = NEW.id AND situacao_do_compromisso = 'aberto';
    END IF;
    RETURN NEW;
  END
  $$;
CREATE TRIGGER tarefas_cumprem_compromissos AFTER UPDATE OF status ON public.tarefas
  FOR EACH ROW EXECUTE FUNCTION public.tarefa_cumpre_o_compromisso();

-- O resumo que não saiu (sem conta de IA ou teto batido): a rotina tenta de novo depois de uma hora.
ALTER TABLE public.conversas_com_contatos ADD COLUMN resumo_tentou_em timestamptz;
COMMENT ON COLUMN public.conversas_com_contatos.resumo_tentou_em IS
  '[sistema] A última tentativa do resumo corrido sem modelo disponível (M12-03).';
COMMENT ON COLUMN public.resumos_de_conversa.mensagens IS
  '[sistema] Quantas mensagens a conversa tinha quando o resumo foi feito (refeito a cada 20 novas).';

CREATE FUNCTION public.conversas_para_resumir(limite integer)
  RETURNS TABLE (empresa_id uuid, conversa_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT cv.empresa_id, cv.id
      FROM public.conversas_com_contatos cv
      LEFT JOIN public.resumos_de_conversa r ON r.conversa_id = cv.id AND r.empresa_id = cv.empresa_id
      CROSS JOIN LATERAL (
        SELECT count(*) AS n FROM public.mensagens_com_contatos m
         WHERE m.empresa_id = cv.empresa_id AND m.conversa_id = cv.id AND m.direcao <> 'interna'
      ) q
     WHERE q.n > 40
       AND (r.conversa_id IS NULL OR q.n - r.mensagens >= 20)
       AND (cv.resumo_tentou_em IS NULL OR cv.resumo_tentou_em < now() - interval '1 hour')
     ORDER BY cv.ultima_mensagem_em DESC
     LIMIT least(greatest(limite, 1), 100)
  $$;
COMMENT ON FUNCTION public.conversas_para_resumir(integer) IS
  'As conversas longas que pedem o resumo corrido (M12-03), de todas as empresas: só os ids.';
REVOKE EXECUTE ON FUNCTION public.conversas_para_resumir(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.conversas_para_resumir(integer) TO mago_app;

-- O aprendizado de cada motivo de perda: no máximo uma memória por motivo. Se a equipe apagar a memória, o
-- registro fica e o motivo não volta a gerar outra.
CREATE TABLE public.aprendizados_de_perda (
  motivo_id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  memoria_id uuid,
  negocios integer NOT NULL CHECK (negocios >= 1),
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT aprendizados_de_perda_motivo FOREIGN KEY (empresa_id, motivo_id)
    REFERENCES public.motivos_de_perda (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT aprendizados_de_perda_memoria FOREIGN KEY (empresa_id, memoria_id)
    REFERENCES public.memorias (empresa_id, id) ON DELETE SET NULL (memoria_id)
);
COMMENT ON TABLE public.aprendizados_de_perda IS
  'O motivo de perda repetido que já virou memória da empresa (M12-03): no máximo uma por motivo.';
COMMENT ON COLUMN public.aprendizados_de_perda.motivo_id IS '[empresa] O motivo da perda.';
COMMENT ON COLUMN public.aprendizados_de_perda.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.aprendizados_de_perda.memoria_id IS '[sistema] A memória da empresa (nula: a equipe apagou, ou já existia uma parecida).';
COMMENT ON COLUMN public.aprendizados_de_perda.negocios IS '[sistema] Quantos negócios perdidos pelo motivo havia quando a memória nasceu.';
COMMENT ON COLUMN public.aprendizados_de_perda.criado_em IS '[sistema] Quando.';
ALTER TABLE public.aprendizados_de_perda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aprendizados_de_perda FORCE ROW LEVEL SECURITY;
CREATE POLICY aprendizados_de_perda_da_empresa_ativa ON public.aprendizados_de_perda
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

CREATE FUNCTION public.motivos_para_aprender(limite integer)
  RETURNS TABLE (empresa_id uuid, motivo_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT n.empresa_id, n.motivo_da_perda_id
      FROM public.negocios n
     WHERE n.situacao = 'perdido' AND n.fechado_em >= now() - interval '6 months'
       AND NOT EXISTS (SELECT 1 FROM public.aprendizados_de_perda a WHERE a.motivo_id = n.motivo_da_perda_id)
     GROUP BY n.empresa_id, n.motivo_da_perda_id
    HAVING count(*) >= 3
     ORDER BY max(n.fechado_em) DESC
     LIMIT least(greatest(limite, 1), 50)
  $$;
COMMENT ON FUNCTION public.motivos_para_aprender(integer) IS
  'Os motivos de perda repetidos (3 ou mais em 6 meses) que ainda não viraram memória da empresa (M12-03), de todas as empresas: só os ids.';
REVOKE EXECUTE ON FUNCTION public.motivos_para_aprender(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.motivos_para_aprender(integer) TO mago_app;

COMMENT ON COLUMN public.memorias.origem_id IS
  '[sistema] O id da conversa, tarefa, chamado ou execução de origem; nas de origem negócios, o motivo da perda.';

-- Down Migration

COMMENT ON COLUMN public.memorias.origem_id IS '[sistema] O id da conversa, tarefa, chamado ou execução de origem.';
DROP FUNCTION public.motivos_para_aprender(integer);
DROP TABLE public.aprendizados_de_perda;
COMMENT ON COLUMN public.resumos_de_conversa.mensagens IS '[sistema] Quantas mensagens o resumo cobre (refeito a cada 20 novas).';
ALTER TABLE public.conversas_com_contatos DROP COLUMN resumo_tentou_em;
DROP FUNCTION public.conversas_para_resumir(integer);
DROP TRIGGER tarefas_cumprem_compromissos ON public.tarefas;
DROP FUNCTION public.tarefa_cumpre_o_compromisso();
