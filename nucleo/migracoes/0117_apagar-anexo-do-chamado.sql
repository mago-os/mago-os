-- Apagar o anexo do chamado (decisão 0119): quem anexou apaga o próprio arquivo, e o administrador e o gestor do
-- atendimento apagam qualquer um (por exemplo, um print que mostrou dado de cliente por engano). O registro sai do
-- banco, o arquivo entra na fila que apaga do depósito (a mesma dos anexos das tarefas) e a linha do tempo ganha o
-- acontecimento "apagou_anexo" (só o id e o formato nos detalhes). Quem pode apagar a API confere; o banco só deixa
-- apagar na empresa ativa.
-- Explicado em docs/banco/decisoes.md, seção 120.

-- Up Migration

CREATE POLICY anexos_de_chamado_apagar ON public.anexos_de_chamado
  FOR DELETE TO mago_app USING (empresa_id = public.empresa_ativa());

-- O anexo que sai do banco deixa o arquivo para a fila apagar (a mesma função dos anexos das tarefas, 0024).
CREATE TRIGGER anexos_de_chamado_deixam_arquivo AFTER DELETE ON public.anexos_de_chamado
  FOR EACH ROW EXECUTE FUNCTION public.anexo_deixa_arquivo();

ALTER TABLE public.acontecimentos_de_chamado DROP CONSTRAINT acontecimentos_de_chamado_tipo_check;
ALTER TABLE public.acontecimentos_de_chamado ADD CONSTRAINT acontecimentos_de_chamado_tipo_check CHECK (
  tipo IN ('criou', 'resposta', 'nota', 'mensagem_do_cliente', 'mudou', 'ligou', 'desligou', 'reabriu', 'fechou_sozinho',
           'anexou', 'juntou', 'foi_juntado', 'dividiu', 'veio_de', 'criou_tarefa', 'apagou_anexo'));
COMMENT ON COLUMN public.acontecimentos_de_chamado.tipo IS
  '[sistema] criou, resposta, nota (interna), mensagem_do_cliente, mudou, ligou, desligou, reabriu, fechou_sozinho, '
  'anexou, juntou, foi_juntado, dividiu, veio_de, criou_tarefa ou apagou_anexo.';

-- Down Migration

DELETE FROM public.acontecimentos_de_chamado WHERE tipo = 'apagou_anexo';
ALTER TABLE public.acontecimentos_de_chamado DROP CONSTRAINT acontecimentos_de_chamado_tipo_check;
ALTER TABLE public.acontecimentos_de_chamado ADD CONSTRAINT acontecimentos_de_chamado_tipo_check CHECK (
  tipo IN ('criou', 'resposta', 'nota', 'mensagem_do_cliente', 'mudou', 'ligou', 'desligou', 'reabriu', 'fechou_sozinho',
           'anexou', 'juntou', 'foi_juntado', 'dividiu', 'veio_de', 'criou_tarefa'));
COMMENT ON COLUMN public.acontecimentos_de_chamado.tipo IS
  '[sistema] criou, resposta, nota (interna), mensagem_do_cliente, mudou, ligou, desligou, reabriu, fechou_sozinho, '
  'anexou, juntou, foi_juntado, dividiu, veio_de ou criou_tarefa.';
DROP TRIGGER anexos_de_chamado_deixam_arquivo ON public.anexos_de_chamado;
DROP POLICY anexos_de_chamado_apagar ON public.anexos_de_chamado;
