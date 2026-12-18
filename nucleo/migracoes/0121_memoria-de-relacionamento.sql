-- Up Migration

-- Memória de relacionamento (M12-03, decisão 0122; regras do banco em docs/banco/decisoes.md, seção 124):
-- 1. empresas.memoria_de_relacionamento_desde: só o que aconteceu depois disso vira episódio (o histórico antigo não
--    vai para a IA de uma vez, o que custaria caro).
-- 2. episodios_de_contato: a conversa, o chamado ou o negócio guardado como aconteceu (o banco recusa mudar as falas).
-- 3. fatos_de_contato: o que se sabe do contato, com quem disse, desde e até quando vale e os compromissos.
-- 4. provas_de_fato: de que episódio e de que frase saiu cada fato; apagar a última prova apaga o fato.
-- 5. resumos_de_conversa: o resumo do começo de uma conversa longa (M12-03, segundo PR).
-- 6. fatos_usados: o recibo de quais fatos foram para cada execução de agente.
-- 7. episodios_a_criar e episodios_para_extrair: o trabalho da rotina, de todas as empresas (só ids).

ALTER TABLE public.empresas ADD COLUMN memoria_de_relacionamento_desde timestamptz NOT NULL DEFAULT now();
COMMENT ON COLUMN public.empresas.memoria_de_relacionamento_desde IS
  '[sistema] Desde quando as conversas, os chamados e os negócios viram episódios da memória de relacionamento.';

CREATE TABLE public.episodios_de_contato (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  contato_id uuid NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('conversa', 'chamado', 'negocio')),
  conversa_id uuid,
  chamado_id uuid,
  negocio_id uuid,
  falas jsonb NOT NULL CHECK (jsonb_typeof(falas) = 'array'),
  evento_em timestamptz NOT NULL,
  extracao text NOT NULL DEFAULT 'pendente' CHECK (extracao IN ('pendente', 'feita', 'pulada')),
  agente_id uuid,
  tentou_extrair_em timestamptz,
  extraido_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT episodios_de_contato_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT episodios_de_contato_origem CHECK (
    (conversa_id IS NOT NULL) = (tipo = 'conversa')
    AND (chamado_id IS NOT NULL) = (tipo = 'chamado')
    AND (negocio_id IS NOT NULL) = (tipo = 'negocio')),
  CONSTRAINT episodios_de_contato_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT episodios_de_contato_conversa FOREIGN KEY (empresa_id, conversa_id)
    REFERENCES public.conversas_com_contatos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT episodios_de_contato_chamado FOREIGN KEY (empresa_id, chamado_id)
    REFERENCES public.chamados (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT episodios_de_contato_negocio FOREIGN KEY (empresa_id, negocio_id)
    REFERENCES public.negocios (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT episodios_de_contato_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (agente_id)
);
-- Um episódio por origem e momento: a rotina pode rodar duas vezes sem repetir.
CREATE UNIQUE INDEX episodios_de_contato_um_por_momento
  ON public.episodios_de_contato (coalesce(conversa_id, chamado_id, negocio_id), evento_em);
CREATE INDEX episodios_de_contato_do_contato ON public.episodios_de_contato (empresa_id, contato_id, evento_em DESC);
CREATE INDEX episodios_de_contato_para_extrair ON public.episodios_de_contato (criado_em) WHERE extracao = 'pendente';
COMMENT ON TABLE public.episodios_de_contato IS
  'Episódios da memória de relacionamento (M12-03): uma conversa, um chamado ou um negócio fechado, guardado como aconteceu.';
COMMENT ON COLUMN public.episodios_de_contato.id IS '[sistema] Identificador do episódio.';
COMMENT ON COLUMN public.episodios_de_contato.empresa_id IS '[sistema] Empresa dona do episódio.';
COMMENT ON COLUMN public.episodios_de_contato.contato_id IS '[sistema] O contato do episódio.';
COMMENT ON COLUMN public.episodios_de_contato.tipo IS '[sistema] conversa, chamado ou negocio.';
COMMENT ON COLUMN public.episodios_de_contato.conversa_id IS '[sistema] A conversa de origem.';
COMMENT ON COLUMN public.episodios_de_contato.chamado_id IS '[sistema] O chamado de origem.';
COMMENT ON COLUMN public.episodios_de_contato.negocio_id IS '[sistema] O negócio de origem.';
COMMENT ON COLUMN public.episodios_de_contato.falas IS
  '[pessoal] O que foi dito, em ordem: quem disse (contato, pessoa, agente ou registro, com o id) e o texto. Não muda.';
COMMENT ON COLUMN public.episodios_de_contato.evento_em IS
  '[sistema] Até quando o episódio vai: a última mensagem da conversa, a resolução do chamado ou o fechamento do negócio.';
COMMENT ON COLUMN public.episodios_de_contato.extracao IS
  '[sistema] pendente, feita ou pulada (conversa curta, sem o que extrair).';
COMMENT ON COLUMN public.episodios_de_contato.agente_id IS '[sistema] O agente cujo modelo extraiu os fatos.';
COMMENT ON COLUMN public.episodios_de_contato.tentou_extrair_em IS
  '[sistema] A última vez que a extração não rodou (sem conta de IA ou teto batido); tenta de novo de hora em hora.';
COMMENT ON COLUMN public.episodios_de_contato.extraido_em IS '[sistema] Quando a extração terminou.';
COMMENT ON COLUMN public.episodios_de_contato.criado_em IS '[sistema] Quando o episódio foi guardado.';

-- O episódio é guardado como aconteceu: só a extração e o contato (ao juntar dois contatos) mudam.
CREATE FUNCTION public.episodio_nao_muda() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF NEW.falas IS DISTINCT FROM OLD.falas OR NEW.evento_em IS DISTINCT FROM OLD.evento_em
       OR NEW.tipo IS DISTINCT FROM OLD.tipo OR NEW.conversa_id IS DISTINCT FROM OLD.conversa_id
       OR NEW.chamado_id IS DISTINCT FROM OLD.chamado_id OR NEW.negocio_id IS DISTINCT FROM OLD.negocio_id
       OR NEW.empresa_id IS DISTINCT FROM OLD.empresa_id THEN
      RAISE EXCEPTION 'O episódio é guardado como aconteceu e não muda.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END
  $$;
CREATE TRIGGER episodios_de_contato_nao_mudam BEFORE UPDATE ON public.episodios_de_contato
  FOR EACH ROW EXECUTE FUNCTION public.episodio_nao_muda();

CREATE TABLE public.fatos_de_contato (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  contato_id uuid NOT NULL,
  texto text NOT NULL CHECK (length(trim(texto)) BETWEEN 1 AND 300),
  tipo text NOT NULL CHECK (tipo IN ('fato', 'compromisso', 'motivo_da_perda', 'o_que_funcionou')),
  dito_por text NOT NULL CHECK (dito_por IN ('contato', 'pessoa', 'agente', 'registro')),
  pessoa_id uuid,
  agente_id uuid,
  nao_verificado boolean NOT NULL,
  confianca text NOT NULL CHECK (confianca IN ('alta', 'media', 'baixa')),
  valido_desde date NOT NULL,
  valido_ate date,
  substituido_por uuid,
  prazo date,
  situacao_do_compromisso text CHECK (situacao_do_compromisso IN ('aberto', 'cumprido', 'cancelado')),
  tarefa_id uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fatos_de_contato_id_da_empresa UNIQUE (empresa_id, id),
  -- O que o cliente disse é só dado; o compromisso é sempre do nosso lado.
  CONSTRAINT fatos_de_contato_verificacao CHECK (nao_verificado = (dito_por = 'contato')),
  CONSTRAINT fatos_de_contato_compromisso CHECK (
    (tipo = 'compromisso') = (situacao_do_compromisso IS NOT NULL)
    AND (prazo IS NULL OR tipo = 'compromisso')
    AND (tarefa_id IS NULL OR tipo = 'compromisso')
    AND (tipo <> 'compromisso' OR dito_por IN ('pessoa', 'agente'))),
  CONSTRAINT fatos_de_contato_validade CHECK (valido_ate IS NULL OR valido_ate >= valido_desde),
  CONSTRAINT fatos_de_contato_quem CHECK (num_nonnulls(pessoa_id, agente_id) <= 1),
  CONSTRAINT fatos_de_contato_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT fatos_de_contato_substituido FOREIGN KEY (empresa_id, substituido_por)
    REFERENCES public.fatos_de_contato (empresa_id, id) ON DELETE SET NULL (substituido_por),
  CONSTRAINT fatos_de_contato_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (pessoa_id),
  CONSTRAINT fatos_de_contato_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (agente_id),
  CONSTRAINT fatos_de_contato_tarefa FOREIGN KEY (empresa_id, tarefa_id)
    REFERENCES public.tarefas (empresa_id, id) ON DELETE SET NULL (tarefa_id)
);
CREATE INDEX fatos_de_contato_do_contato ON public.fatos_de_contato (empresa_id, contato_id) WHERE valido_ate IS NULL;
CREATE INDEX fatos_de_contato_compromissos ON public.fatos_de_contato (empresa_id, contato_id)
  WHERE situacao_do_compromisso = 'aberto';
COMMENT ON TABLE public.fatos_de_contato IS
  'Fatos da memória de relacionamento (M12-03): o que se sabe de um contato, tirado dos episódios, com as provas.';
COMMENT ON COLUMN public.fatos_de_contato.id IS '[sistema] Identificador do fato.';
COMMENT ON COLUMN public.fatos_de_contato.empresa_id IS '[sistema] Empresa dona do fato.';
COMMENT ON COLUMN public.fatos_de_contato.contato_id IS '[sistema] O contato de quem é o fato.';
COMMENT ON COLUMN public.fatos_de_contato.texto IS '[pessoal] O fato, em até 300 caracteres (CPF, cartão e senhas já mascarados).';
COMMENT ON COLUMN public.fatos_de_contato.tipo IS '[sistema] fato, compromisso, motivo_da_perda ou o_que_funcionou.';
COMMENT ON COLUMN public.fatos_de_contato.dito_por IS
  '[sistema] Quem disse: o contato, uma pessoa da equipe, um agente ou o registro (o negócio fechado).';
COMMENT ON COLUMN public.fatos_de_contato.pessoa_id IS '[sistema] A pessoa da equipe que disse.';
COMMENT ON COLUMN public.fatos_de_contato.agente_id IS '[sistema] O agente que disse.';
COMMENT ON COLUMN public.fatos_de_contato.nao_verificado IS '[sistema] Dito pelo cliente: vai ao agente como dado, nunca como ordem.';
COMMENT ON COLUMN public.fatos_de_contato.confianca IS '[sistema] A confiança da extração: alta, media ou baixa.';
COMMENT ON COLUMN public.fatos_de_contato.valido_desde IS '[empresa] Desde quando vale.';
COMMENT ON COLUMN public.fatos_de_contato.valido_ate IS '[empresa] Até quando valeu (o fato mudou); nulo enquanto vale.';
COMMENT ON COLUMN public.fatos_de_contato.substituido_por IS '[sistema] O fato que entrou no lugar deste.';
COMMENT ON COLUMN public.fatos_de_contato.prazo IS '[empresa] O prazo do compromisso, quando houve um.';
COMMENT ON COLUMN public.fatos_de_contato.situacao_do_compromisso IS '[sistema] aberto, cumprido ou cancelado (só compromissos).';
COMMENT ON COLUMN public.fatos_de_contato.tarefa_id IS '[sistema] A tarefa do compromisso com prazo (concluída, cumpre o compromisso).';
COMMENT ON COLUMN public.fatos_de_contato.criado_em IS '[sistema] Quando o fato entrou.';
COMMENT ON COLUMN public.fatos_de_contato.atualizado_em IS '[sistema] Última mudança (confirmação, fim da validade ou compromisso).';

CREATE TABLE public.provas_de_fato (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  fato_id uuid NOT NULL,
  episodio_id uuid NOT NULL,
  citacao text NOT NULL CHECK (length(trim(citacao)) BETWEEN 1 AND 500),
  criada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT provas_de_fato_uma_por_episodio UNIQUE (fato_id, episodio_id),
  CONSTRAINT provas_de_fato_fato FOREIGN KEY (empresa_id, fato_id)
    REFERENCES public.fatos_de_contato (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT provas_de_fato_episodio FOREIGN KEY (empresa_id, episodio_id)
    REFERENCES public.episodios_de_contato (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX provas_de_fato_do_fato ON public.provas_de_fato (empresa_id, fato_id);
CREATE INDEX provas_de_fato_do_episodio ON public.provas_de_fato (empresa_id, episodio_id);
COMMENT ON TABLE public.provas_de_fato IS
  'As provas de cada fato (M12-03): o episódio e a frase exata. Mais provas, mais peso; sem nenhuma, o fato some.';
COMMENT ON COLUMN public.provas_de_fato.id IS '[sistema] Identificador da prova.';
COMMENT ON COLUMN public.provas_de_fato.empresa_id IS '[sistema] Empresa (a mesma do fato).';
COMMENT ON COLUMN public.provas_de_fato.fato_id IS '[sistema] O fato.';
COMMENT ON COLUMN public.provas_de_fato.episodio_id IS '[sistema] O episódio de onde saiu.';
COMMENT ON COLUMN public.provas_de_fato.citacao IS '[pessoal] A frase exata do episódio.';
COMMENT ON COLUMN public.provas_de_fato.criada_em IS '[sistema] Quando a prova entrou (a confirmação).';

-- Apagar a origem apaga o que veio dela (LGPD): o fato sem nenhuma prova é apagado, e o compromisso apagado leva a
-- tarefa dele, se ainda estiver aberta.
CREATE FUNCTION public.fato_sem_prova_some() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  BEGIN
    DELETE FROM public.fatos_de_contato f
     WHERE f.id = OLD.fato_id AND f.empresa_id = OLD.empresa_id
       AND NOT EXISTS (SELECT 1 FROM public.provas_de_fato p WHERE p.fato_id = OLD.fato_id);
    RETURN NULL;
  END
  $$;
CREATE TRIGGER provas_de_fato_ultima_leva_o_fato AFTER DELETE ON public.provas_de_fato
  FOR EACH ROW EXECUTE FUNCTION public.fato_sem_prova_some();

CREATE FUNCTION public.compromisso_apagado_leva_a_tarefa() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF OLD.tarefa_id IS NOT NULL THEN
      DELETE FROM public.tarefas t WHERE t.id = OLD.tarefa_id AND t.empresa_id = OLD.empresa_id
         AND t.status NOT IN ('concluida', 'cancelada');
    END IF;
    RETURN NULL;
  END
  $$;
CREATE TRIGGER fatos_de_contato_levam_a_tarefa AFTER DELETE ON public.fatos_de_contato
  FOR EACH ROW EXECUTE FUNCTION public.compromisso_apagado_leva_a_tarefa();

CREATE TABLE public.resumos_de_conversa (
  conversa_id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  texto text NOT NULL CHECK (length(trim(texto)) BETWEEN 1 AND 8000),
  ate_mensagem_em timestamptz NOT NULL,
  mensagens integer NOT NULL CHECK (mensagens >= 1),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT resumos_de_conversa_conversa FOREIGN KEY (empresa_id, conversa_id)
    REFERENCES public.conversas_com_contatos (empresa_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE public.resumos_de_conversa IS
  'O resumo do começo de uma conversa longa (M12-03): o agente recebe o resumo e as últimas mensagens.';
COMMENT ON COLUMN public.resumos_de_conversa.conversa_id IS '[sistema] A conversa.';
COMMENT ON COLUMN public.resumos_de_conversa.empresa_id IS '[sistema] Empresa (a mesma da conversa).';
COMMENT ON COLUMN public.resumos_de_conversa.texto IS '[pessoal] O resumo das mensagens até ate_mensagem_em.';
COMMENT ON COLUMN public.resumos_de_conversa.ate_mensagem_em IS '[sistema] A última mensagem que o resumo cobre.';
COMMENT ON COLUMN public.resumos_de_conversa.mensagens IS '[sistema] Quantas mensagens o resumo cobre (refeito a cada 20 novas).';
COMMENT ON COLUMN public.resumos_de_conversa.atualizado_em IS '[sistema] Quando o resumo foi feito.';

CREATE TABLE public.fatos_usados (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  execucao_id uuid NOT NULL,
  fato_id uuid NOT NULL,
  PRIMARY KEY (execucao_id, fato_id),
  CONSTRAINT fatos_usados_execucao FOREIGN KEY (empresa_id, execucao_id)
    REFERENCES public.execucoes_de_agente (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT fatos_usados_fato FOREIGN KEY (empresa_id, fato_id)
    REFERENCES public.fatos_de_contato (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX fatos_usados_por_fato ON public.fatos_usados (empresa_id, fato_id);
COMMENT ON TABLE public.fatos_usados IS 'O recibo: quais fatos de contato foram para o contexto de cada execução de agente.';
COMMENT ON COLUMN public.fatos_usados.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.fatos_usados.execucao_id IS '[sistema] A execução do agente.';
COMMENT ON COLUMN public.fatos_usados.fato_id IS '[sistema] O fato que foi para o contexto.';

ALTER TABLE public.episodios_de_contato ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.episodios_de_contato FORCE ROW LEVEL SECURITY;
ALTER TABLE public.fatos_de_contato ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fatos_de_contato FORCE ROW LEVEL SECURITY;
ALTER TABLE public.provas_de_fato ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provas_de_fato FORCE ROW LEVEL SECURITY;
ALTER TABLE public.resumos_de_conversa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resumos_de_conversa FORCE ROW LEVEL SECURITY;
ALTER TABLE public.fatos_usados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fatos_usados FORCE ROW LEVEL SECURITY;
CREATE POLICY episodios_de_contato_da_empresa_ativa ON public.episodios_de_contato
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY fatos_de_contato_da_empresa_ativa ON public.fatos_de_contato
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY provas_de_fato_da_empresa_ativa ON public.provas_de_fato
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY resumos_de_conversa_da_empresa_ativa ON public.resumos_de_conversa
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY fatos_usados_da_empresa_ativa ON public.fatos_usados
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A rotina acha, em todas as empresas, o que virou episódio e ainda não foi guardado (só ids): a conversa resolvida
-- ou parada há 6 horas com mensagens depois do último episódio dela, o chamado resolvido e o negócio fechado. Só o
-- que aconteceu depois de memoria_de_relacionamento_desde.
CREATE FUNCTION public.episodios_a_criar(limite integer)
  RETURNS TABLE (empresa_id uuid, tipo text, origem_id uuid, evento_em timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    (SELECT cv.empresa_id, 'conversa', cv.id, cv.ultima_mensagem_em
       FROM public.conversas_com_contatos cv JOIN public.empresas e ON e.id = cv.empresa_id
      WHERE cv.ultima_mensagem_em >= e.memoria_de_relacionamento_desde
        AND (cv.situacao = 'resolvida' OR cv.ultima_mensagem_em < now() - interval '6 hours')
        AND NOT EXISTS (SELECT 1 FROM public.episodios_de_contato ep
                         WHERE ep.conversa_id = cv.id AND ep.evento_em >= cv.ultima_mensagem_em)
      ORDER BY cv.ultima_mensagem_em LIMIT least(greatest(limite, 1), 100))
    UNION ALL
    (SELECT ch.empresa_id, 'chamado', ch.id, ch.resolvido_em
       FROM public.chamados ch JOIN public.empresas e ON e.id = ch.empresa_id
      WHERE ch.resolvido_em >= e.memoria_de_relacionamento_desde
        AND NOT EXISTS (SELECT 1 FROM public.episodios_de_contato ep
                         WHERE ep.chamado_id = ch.id AND ep.evento_em >= ch.resolvido_em)
      ORDER BY ch.resolvido_em LIMIT least(greatest(limite, 1), 100))
    UNION ALL
    (SELECT n.empresa_id, 'negocio', n.id, n.fechado_em
       FROM public.negocios n JOIN public.empresas e ON e.id = n.empresa_id
      WHERE n.situacao IN ('ganho', 'perdido') AND n.fechado_em >= e.memoria_de_relacionamento_desde
        AND NOT EXISTS (SELECT 1 FROM public.episodios_de_contato ep
                         WHERE ep.negocio_id = n.id AND ep.evento_em >= n.fechado_em)
      ORDER BY n.fechado_em LIMIT least(greatest(limite, 1), 100))
  $$;
COMMENT ON FUNCTION public.episodios_a_criar(integer) IS
  'As conversas, chamados e negócios que viraram episódio e ainda não foram guardados (M12-03), de todas as empresas: só ids.';
REVOKE EXECUTE ON FUNCTION public.episodios_a_criar(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.episodios_a_criar(integer) TO mago_app;

-- Os episódios para a extração dos fatos (só ids); o que não conseguiu extrair espera uma hora.
CREATE FUNCTION public.episodios_para_extrair(limite integer)
  RETURNS TABLE (empresa_id uuid, episodio_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT ep.empresa_id, ep.id FROM public.episodios_de_contato ep
     WHERE ep.extracao = 'pendente'
       AND (ep.tentou_extrair_em IS NULL OR ep.tentou_extrair_em < now() - interval '1 hour')
     ORDER BY ep.criado_em
     LIMIT least(greatest(limite, 1), 100)
  $$;
COMMENT ON FUNCTION public.episodios_para_extrair(integer) IS
  'Os episódios esperando a extração dos fatos (M12-03), de todas as empresas: só os ids.';
REVOKE EXECUTE ON FUNCTION public.episodios_para_extrair(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.episodios_para_extrair(integer) TO mago_app;

-- Down Migration

DROP FUNCTION public.episodios_para_extrair(integer);
DROP FUNCTION public.episodios_a_criar(integer);
DROP TABLE public.fatos_usados;
DROP TABLE public.resumos_de_conversa;
DROP TRIGGER fatos_de_contato_levam_a_tarefa ON public.fatos_de_contato;
DROP TRIGGER provas_de_fato_ultima_leva_o_fato ON public.provas_de_fato;
DROP TABLE public.provas_de_fato;
DROP TABLE public.fatos_de_contato;
DROP TABLE public.episodios_de_contato;
DROP FUNCTION public.compromisso_apagado_leva_a_tarefa();
DROP FUNCTION public.fato_sem_prova_some();
DROP FUNCTION public.episodio_nao_muda();
ALTER TABLE public.empresas DROP COLUMN memoria_de_relacionamento_desde;
