-- M11-03: a resposta ao cliente pelo canal certo, as respostas prontas, juntar e dividir chamados e a tarefa do chamado
-- (contrato em contratos/src/atendimento/chamados.ts e respostas-prontas.ts, decisão 0104).
-- 1. respostas_prontas (as da caixa única, M8-04): a categoria do chamado (nula: todas).
-- 2. chamados: juntado_em_id (fechado e juntado a outro do mesmo contato) e dividido_de_id (nasceu da divisão de outro).
-- 3. tarefas_de_chamado: as tarefas criadas a partir do chamado.
-- 4. acontecimentos_de_chamado: os tipos juntou, foi_juntado, dividiu, veio_de e criou_tarefa.
-- 5. emails_aos_contatos: o tipo resposta_do_chamado (sem contas a receber, com o chamado, o assunto e o texto).
-- 6. Tempo real: o chamado e a linha do tempo dele avisam a tela (tipo "chamado", só o id), como as conversas.
-- Explicado em docs/banco/decisoes.md, seção 107.

-- Up Migration

ALTER TABLE public.respostas_prontas
  ADD COLUMN categoria_id uuid,
  ADD CONSTRAINT respostas_prontas_categoria FOREIGN KEY (empresa_id, categoria_id)
    REFERENCES public.categorias_de_chamado (empresa_id, id);
COMMENT ON TABLE public.respostas_prontas IS
  'Respostas prontas da empresa (M8-04): na caixa, "/" e o nome trazem o texto; no chamado (M11-03), também por categoria.';
COMMENT ON COLUMN public.respostas_prontas.categoria_id IS
  '[empresa] A categoria do chamado em que a resposta aparece primeiro (nula: em todas).';
COMMENT ON COLUMN public.respostas_prontas.texto IS
  '[empresa] O texto que entra na resposta, com os campos entre chaves ({primeiro_nome}, {numero}...).';

ALTER TABLE public.chamados
  ADD COLUMN juntado_em_id uuid,
  ADD COLUMN dividido_de_id uuid,
  ADD CONSTRAINT chamados_juntado_em FOREIGN KEY (empresa_id, juntado_em_id) REFERENCES public.chamados (empresa_id, id),
  ADD CONSTRAINT chamados_dividido_de FOREIGN KEY (empresa_id, dividido_de_id) REFERENCES public.chamados (empresa_id, id),
  ADD CONSTRAINT chamados_juntado_fechado CHECK (juntado_em_id IS NULL OR (situacao = 'fechado' AND juntado_em_id <> id)),
  ADD CONSTRAINT chamados_dividido_de_outro CHECK (dividido_de_id IS NULL OR dividido_de_id <> id);
COMMENT ON COLUMN public.chamados.juntado_em_id IS
  '[empresa] O chamado em que este foi juntado (repetido do mesmo contato): este fica fechado.';
COMMENT ON COLUMN public.chamados.dividido_de_id IS '[empresa] O chamado de que este nasceu, na divisão.';

CREATE TABLE public.tarefas_de_chamado (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  chamado_id uuid NOT NULL,
  tarefa_id uuid NOT NULL,
  criada_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chamado_id, tarefa_id),
  CONSTRAINT tarefas_de_chamado_chamado FOREIGN KEY (empresa_id, chamado_id)
    REFERENCES public.chamados (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT tarefas_de_chamado_tarefa FOREIGN KEY (empresa_id, tarefa_id)
    REFERENCES public.tarefas (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX tarefas_de_chamado_tarefa ON public.tarefas_de_chamado (empresa_id, tarefa_id);
COMMENT ON TABLE public.tarefas_de_chamado IS 'As tarefas criadas a partir de um chamado (M11-03).';
COMMENT ON COLUMN public.tarefas_de_chamado.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.tarefas_de_chamado.chamado_id IS '[sistema] O chamado.';
COMMENT ON COLUMN public.tarefas_de_chamado.tarefa_id IS '[sistema] A tarefa.';
COMMENT ON COLUMN public.tarefas_de_chamado.criada_em IS '[sistema] Quando foi ligada.';
ALTER TABLE public.tarefas_de_chamado ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tarefas_de_chamado FORCE ROW LEVEL SECURITY;
CREATE POLICY tarefas_de_chamado_da_empresa_ativa ON public.tarefas_de_chamado
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

ALTER TABLE public.acontecimentos_de_chamado DROP CONSTRAINT acontecimentos_de_chamado_tipo_check;
ALTER TABLE public.acontecimentos_de_chamado ADD CONSTRAINT acontecimentos_de_chamado_tipo_check CHECK (
  tipo IN ('criou', 'resposta', 'nota', 'mensagem_do_cliente', 'mudou', 'ligou', 'desligou', 'reabriu', 'fechou_sozinho',
           'anexou', 'juntou', 'foi_juntado', 'dividiu', 'veio_de', 'criou_tarefa'));
COMMENT ON COLUMN public.acontecimentos_de_chamado.tipo IS
  '[sistema] criou, resposta, nota (interna), mensagem_do_cliente, mudou, ligou, desligou, reabriu, fechou_sozinho, '
  'anexou, juntou, foi_juntado, dividiu, veio_de ou criou_tarefa.';

ALTER TABLE public.emails_aos_contatos
  ADD COLUMN chamado_id uuid,
  ADD CONSTRAINT emails_aos_contatos_chamado FOREIGN KEY (empresa_id, chamado_id)
    REFERENCES public.chamados (empresa_id, id) ON DELETE CASCADE,
  DROP CONSTRAINT emails_aos_contatos_lancamento_ids_check,
  ADD CONSTRAINT emails_aos_contatos_lancamento_ids_check CHECK (
    cardinality(lancamento_ids) <= 60 AND (tipo = 'resposta_do_chamado' OR cardinality(lancamento_ids) >= 1)),
  -- A resposta do chamado vai até 10 mil caracteres (o lembrete e a cobrança continuam até 4 mil, pelo código).
  DROP CONSTRAINT emails_aos_contatos_texto_check,
  ADD CONSTRAINT emails_aos_contatos_texto_check CHECK (texto IS NULL OR length(texto) BETWEEN 1 AND 10000),
  DROP CONSTRAINT emails_aos_contatos_tipo_check,
  ADD CONSTRAINT emails_aos_contatos_tipo_check CHECK (
    tipo IN ('venda_fechada', 'fatura_do_periodo', 'lembrete_da_regua', 'envio_da_cobranca', 'resposta_do_chamado')),
  DROP CONSTRAINT emails_aos_contatos_de_onde,
  ADD CONSTRAINT emails_aos_contatos_de_onde CHECK (
    (tipo = 'venda_fechada' AND proposta_id IS NOT NULL) OR (tipo = 'fatura_do_periodo' AND contrato_id IS NOT NULL)
    OR (tipo IN ('lembrete_da_regua', 'envio_da_cobranca') AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR (tipo = 'resposta_do_chamado' AND chamado_id IS NOT NULL AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR situacao <> 'pendente'
  );
CREATE INDEX emails_aos_contatos_chamado ON public.emails_aos_contatos (empresa_id, chamado_id) WHERE chamado_id IS NOT NULL;
COMMENT ON COLUMN public.emails_aos_contatos.tipo IS
  '[empresa] venda_fechada (no aceite), fatura_do_periodo (no período do contrato), lembrete_da_regua, '
  'envio_da_cobranca (uma pessoa mandou o link pela ficha da conta) ou resposta_do_chamado (M11-03).';
COMMENT ON COLUMN public.emails_aos_contatos.lancamento_ids IS
  '[empresa] As contas a receber do e-mail (as parcelas da venda, ou o período); vazio na resposta do chamado.';
COMMENT ON COLUMN public.emails_aos_contatos.chamado_id IS '[empresa] O chamado (resposta do chamado).';
COMMENT ON COLUMN public.emails_aos_contatos.assunto IS
  '[empresa] O assunto do lembrete da régua, do envio da cobrança ou da resposta do chamado.';
COMMENT ON COLUMN public.emails_aos_contatos.texto IS
  '[pessoal] O texto do lembrete da régua, do envio da cobrança ou da resposta do chamado, pronto.';

-- Tempo real (como nas conversas): só o tipo e o id do chamado; a tela busca pela rota, que confere a permissão.
CREATE FUNCTION public.avisar_mudanca_de_chamado() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
  DECLARE
    linha record := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    id uuid;
  BEGIN
    IF TG_TABLE_NAME = 'chamados' THEN
      id := linha.id;
    ELSE
      id := linha.chamado_id;
    END IF;
    PERFORM pg_notify('mago_mudancas',
      json_build_object('empresaId', linha.empresa_id, 'tipo', 'chamado', 'id', id, 'operacao', lower(TG_OP))::text);
    RETURN NULL;
  END
  $$;
CREATE TRIGGER chamados_avisam AFTER INSERT OR UPDATE ON public.chamados
  FOR EACH ROW EXECUTE FUNCTION public.avisar_mudanca_de_chamado();
CREATE TRIGGER acontecimentos_de_chamado_avisam AFTER INSERT ON public.acontecimentos_de_chamado
  FOR EACH ROW EXECUTE FUNCTION public.avisar_mudanca_de_chamado();
CREATE TRIGGER conversas_de_chamado_avisam AFTER INSERT OR DELETE ON public.conversas_de_chamado
  FOR EACH ROW EXECUTE FUNCTION public.avisar_mudanca_de_chamado();

-- Down Migration

DROP TRIGGER conversas_de_chamado_avisam ON public.conversas_de_chamado;
DROP TRIGGER acontecimentos_de_chamado_avisam ON public.acontecimentos_de_chamado;
DROP TRIGGER chamados_avisam ON public.chamados;
DROP FUNCTION public.avisar_mudanca_de_chamado();

DELETE FROM public.emails_aos_contatos WHERE tipo = 'resposta_do_chamado';
COMMENT ON COLUMN public.emails_aos_contatos.texto IS
  '[pessoal] O texto do lembrete da régua ou do envio da cobrança, pronto (com o nome do contato).';
COMMENT ON COLUMN public.emails_aos_contatos.assunto IS '[empresa] O assunto do lembrete da régua ou do envio da cobrança.';
COMMENT ON COLUMN public.emails_aos_contatos.lancamento_ids IS
  '[empresa] As contas a receber do e-mail (as parcelas da venda, ou o período).';
COMMENT ON COLUMN public.emails_aos_contatos.tipo IS
  '[empresa] venda_fechada (no aceite), fatura_do_periodo (no período do contrato), lembrete_da_regua ou '
  'envio_da_cobranca (uma pessoa mandou o link pela ficha da conta).';
DROP INDEX public.emails_aos_contatos_chamado;
ALTER TABLE public.emails_aos_contatos
  DROP CONSTRAINT emails_aos_contatos_de_onde,
  ADD CONSTRAINT emails_aos_contatos_de_onde CHECK (
    (tipo = 'venda_fechada' AND proposta_id IS NOT NULL) OR (tipo = 'fatura_do_periodo' AND contrato_id IS NOT NULL)
    OR (tipo IN ('lembrete_da_regua', 'envio_da_cobranca') AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR situacao <> 'pendente'
  ),
  DROP CONSTRAINT emails_aos_contatos_tipo_check,
  ADD CONSTRAINT emails_aos_contatos_tipo_check
    CHECK (tipo IN ('venda_fechada', 'fatura_do_periodo', 'lembrete_da_regua', 'envio_da_cobranca')),
  DROP CONSTRAINT emails_aos_contatos_texto_check,
  ADD CONSTRAINT emails_aos_contatos_texto_check CHECK (texto IS NULL OR length(texto) BETWEEN 1 AND 4000),
  DROP CONSTRAINT emails_aos_contatos_lancamento_ids_check,
  ADD CONSTRAINT emails_aos_contatos_lancamento_ids_check CHECK (cardinality(lancamento_ids) BETWEEN 1 AND 60),
  DROP CONSTRAINT emails_aos_contatos_chamado,
  DROP COLUMN chamado_id;

DELETE FROM public.acontecimentos_de_chamado WHERE tipo IN ('juntou', 'foi_juntado', 'dividiu', 'veio_de', 'criou_tarefa');
ALTER TABLE public.acontecimentos_de_chamado DROP CONSTRAINT acontecimentos_de_chamado_tipo_check;
ALTER TABLE public.acontecimentos_de_chamado ADD CONSTRAINT acontecimentos_de_chamado_tipo_check CHECK (
  tipo IN ('criou', 'resposta', 'nota', 'mensagem_do_cliente', 'mudou', 'ligou', 'desligou', 'reabriu', 'fechou_sozinho',
           'anexou'));
COMMENT ON COLUMN public.acontecimentos_de_chamado.tipo IS
  '[sistema] criou, resposta, nota (interna), mensagem_do_cliente, mudou, ligou, desligou, reabriu, fechou_sozinho ou anexou.';

DROP TABLE public.tarefas_de_chamado;

ALTER TABLE public.chamados
  DROP CONSTRAINT chamados_dividido_de_outro,
  DROP CONSTRAINT chamados_juntado_fechado,
  DROP CONSTRAINT chamados_dividido_de,
  DROP CONSTRAINT chamados_juntado_em,
  DROP COLUMN dividido_de_id,
  DROP COLUMN juntado_em_id;

COMMENT ON COLUMN public.respostas_prontas.texto IS '[empresa] O texto que entra na resposta.';
COMMENT ON TABLE public.respostas_prontas IS 'Respostas prontas da empresa (M8-04): na caixa, "/" e o nome trazem o texto.';
ALTER TABLE public.respostas_prontas DROP CONSTRAINT respostas_prontas_categoria, DROP COLUMN categoria_id;
