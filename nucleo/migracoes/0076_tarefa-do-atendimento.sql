-- Up Migration

-- A tarefa que o agente de atendimento cria para a equipe entra na linha do tempo do negócio do cliente (08/12/2026,
-- achado no teste do marco do M9: a tarefa nascia sem responsável e sem prazo, e ninguém ficava sabendo).
ALTER TABLE public.acontecimentos_de_negocio DROP CONSTRAINT acontecimentos_de_negocio_tipo_check,
  ADD CONSTRAINT acontecimentos_de_negocio_tipo_check
    CHECK (tipo IN ('criou', 'mudou', 'moveu', 'ganhou', 'perdeu', 'reabriu', 'avaliou', 'marcou_reuniao',
                    'criou_tarefa'));
COMMENT ON TABLE public.acontecimentos_de_negocio IS
  'A linha do tempo de cada negócio: criou, mudou, moveu, ganhou, perdeu, reabriu, avaliou (nota), marcou reunião e criou tarefa (o agente de atendimento, para a equipe).';

-- Down Migration

DELETE FROM public.acontecimentos_de_negocio WHERE tipo = 'criou_tarefa';
ALTER TABLE public.acontecimentos_de_negocio DROP CONSTRAINT acontecimentos_de_negocio_tipo_check,
  ADD CONSTRAINT acontecimentos_de_negocio_tipo_check
    CHECK (tipo IN ('criou', 'mudou', 'moveu', 'ganhou', 'perdeu', 'reabriu', 'avaliou', 'marcou_reuniao'));
COMMENT ON TABLE public.acontecimentos_de_negocio IS
  'A linha do tempo de cada negócio: criou, mudou, moveu, ganhou, perdeu, reabriu, avaliou (nota) e marcou reunião.';
