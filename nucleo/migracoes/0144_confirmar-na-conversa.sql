-- Up Migration
-- Decisão 0146: o pedido de aprovação de quem está na conversa vira confirmação na própria conversa (botões Fazer e
-- Não fazer, ou "sim" pela voz). Sem aviso por 15 minutos; depois vira pedido comum.

ALTER TABLE public.aprovacoes
  ADD COLUMN conversa_id uuid,
  ADD COLUMN na_conversa_ate timestamptz,
  ADD CONSTRAINT aprovacoes_da_conversa FOREIGN KEY (empresa_id, conversa_id)
    REFERENCES public.conversas (empresa_id, id) ON DELETE SET NULL (conversa_id);
COMMENT ON COLUMN public.aprovacoes.conversa_id IS
  '[empresa] A conversa com o agente interno em que o pedido nasceu, quando quem pediu estava nela (decisão 0146). Nula: pedido de tarefa, rotina ou atendimento.';
COMMENT ON COLUMN public.aprovacoes.na_conversa_ate IS
  '[sistema] Até quando o pedido espera a confirmação na conversa, sem aviso (decisão 0146). Nula: pedido comum, com aviso.';
CREATE INDEX aprovacoes_na_conversa ON public.aprovacoes (empresa_id, conversa_id)
  WHERE situacao = 'pendente' AND na_conversa_ate IS NOT NULL;

-- Confirmações na conversa que passaram do prazo, de todas as empresas (a verificação a cada minuto solta os avisos).
CREATE FUNCTION public.aprovacoes_na_conversa_vencidas()
  RETURNS TABLE (empresa_id uuid, aprovacao_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT a.empresa_id, a.id FROM public.aprovacoes a
     WHERE a.situacao = 'pendente' AND a.na_conversa_ate IS NOT NULL AND a.na_conversa_ate <= now()
     LIMIT 500
  $$;
COMMENT ON FUNCTION public.aprovacoes_na_conversa_vencidas() IS
  'Para a verificação a cada minuto: confirmações na conversa que passaram do prazo (decisão 0146). Só ids.';
REVOKE EXECUTE ON FUNCTION public.aprovacoes_na_conversa_vencidas() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.aprovacoes_na_conversa_vencidas() TO mago_app;

-- Down Migration
DROP FUNCTION public.aprovacoes_na_conversa_vencidas();
DROP INDEX public.aprovacoes_na_conversa;
ALTER TABLE public.aprovacoes DROP CONSTRAINT aprovacoes_da_conversa;
ALTER TABLE public.aprovacoes DROP COLUMN na_conversa_ate, DROP COLUMN conversa_id;
