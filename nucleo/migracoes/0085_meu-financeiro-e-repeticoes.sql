-- M10-02, segunda parte (contrato em contratos/src/financeiro/, decisão 0085):
-- 1. repeticoes_financeiras: "repetir todo mês" de despesas e receitas fixas. A rotina gera os lançamentos dos
--    meses até dois à frente; cada lançamento gerado aponta para a repetição (repeticao_id), um por competência.
-- 2. reembolsos: o "Meu financeiro" de cada pessoa. O pedido (descrição, valor, data do gasto, categoria e o
--    comprovante) passa por enviado, aprovado (vira conta a pagar), recusado (com motivo) e pago.
-- 3. dados_para_receber: a chave Pix ou a conta da pessoa, para o reembolso. [sensivel].
-- 4. lancamentos_para_avisar(agora) e repeticoes_para_gerar(agora): o que a rotina do sistema cuida em todas as
--    empresas (só ids), às 8h no fuso de cada uma. Avisos novos: lancamento_vencendo, lancamento_vencido,
--    reembolso_pedido, reembolso_decidido e reembolso_pago.
-- 5. Webhooks lancamento.criado, lancamento.pago e lancamento.cancelado (gatilho, só os ids).
-- Nada se apaga de vez. Explicado em docs/banco/decisoes.md, seção 88.

-- Up Migration

CREATE TABLE public.repeticoes_financeiras (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('receita', 'despesa')),
  descricao text NOT NULL CHECK (length(trim(descricao)) BETWEEN 1 AND 300),
  valor_centavos bigint NOT NULL CHECK (valor_centavos BETWEEN 1 AND 1000000000000),
  moeda text NOT NULL DEFAULT 'BRL' CHECK (moeda ~ '^[A-Z]{3}$'),
  dia_do_vencimento smallint NOT NULL CHECK (dia_do_vencimento BETWEEN 1 AND 31),
  categoria_id uuid,
  centro_de_custo_id uuid,
  conta_id uuid,
  contato_id uuid,
  negocio_id uuid,
  projeto_id uuid,
  responsavel_id uuid,
  criada_por_pessoa_id uuid,
  criada_por_agente_id uuid,
  observacoes text CHECK (length(observacoes) <= 2000),
  gerada_ate date NOT NULL CHECK (extract(day FROM gerada_ate) = 1),
  situacao text NOT NULL DEFAULT 'ativa' CHECK (situacao IN ('ativa', 'encerrada')),
  encerrada_em timestamptz,
  criada_em timestamptz NOT NULL DEFAULT now(),
  atualizada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT repeticoes_financeiras_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT repeticoes_financeiras_categoria FOREIGN KEY (empresa_id, categoria_id)
    REFERENCES public.categorias_financeiras (empresa_id, id),
  CONSTRAINT repeticoes_financeiras_centro FOREIGN KEY (empresa_id, centro_de_custo_id)
    REFERENCES public.centros_de_custo (empresa_id, id),
  CONSTRAINT repeticoes_financeiras_conta FOREIGN KEY (empresa_id, conta_id)
    REFERENCES public.contas_financeiras (empresa_id, id),
  CONSTRAINT repeticoes_financeiras_contato FOREIGN KEY (empresa_id, contato_id)
    REFERENCES public.contatos (empresa_id, id) ON DELETE SET NULL (contato_id),
  CONSTRAINT repeticoes_financeiras_negocio FOREIGN KEY (empresa_id, negocio_id)
    REFERENCES public.negocios (empresa_id, id) ON DELETE SET NULL (negocio_id),
  CONSTRAINT repeticoes_financeiras_projeto FOREIGN KEY (empresa_id, projeto_id)
    REFERENCES public.projetos (empresa_id, id) ON DELETE SET NULL (projeto_id),
  CONSTRAINT repeticoes_financeiras_responsavel FOREIGN KEY (empresa_id, responsavel_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT repeticoes_financeiras_pessoa FOREIGN KEY (empresa_id, criada_por_pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT repeticoes_financeiras_agente FOREIGN KEY (empresa_id, criada_por_agente_id)
    REFERENCES public.agentes (empresa_id, id),
  CONSTRAINT repeticoes_financeiras_um_autor CHECK (num_nonnulls(criada_por_pessoa_id, criada_por_agente_id) <= 1),
  CONSTRAINT repeticoes_financeiras_encerrada CHECK ((situacao = 'encerrada') = (encerrada_em IS NOT NULL))
);
CREATE INDEX repeticoes_financeiras_ativas ON public.repeticoes_financeiras (empresa_id, gerada_ate) WHERE situacao = 'ativa';
COMMENT ON TABLE public.repeticoes_financeiras IS
  'Despesas e receitas fixas que se repetem todo mês (M10-02, decisão 0085). A rotina gera os lançamentos até dois meses à frente.';
COMMENT ON COLUMN public.repeticoes_financeiras.id IS '[sistema] Identificador da repetição.';
COMMENT ON COLUMN public.repeticoes_financeiras.empresa_id IS '[sistema] Empresa dona da repetição.';
COMMENT ON COLUMN public.repeticoes_financeiras.tipo IS '[empresa] receita ou despesa.';
COMMENT ON COLUMN public.repeticoes_financeiras.descricao IS '[empresa] O que é (ex.: Aluguel do escritório).';
COMMENT ON COLUMN public.repeticoes_financeiras.valor_centavos IS '[sensivel] Valor de cada mês em centavos.';
COMMENT ON COLUMN public.repeticoes_financeiras.moeda IS '[empresa] Moeda do valor (ISO 4217).';
COMMENT ON COLUMN public.repeticoes_financeiras.dia_do_vencimento IS '[empresa] Dia do vencimento (no mês menor, o último dia).';
COMMENT ON COLUMN public.repeticoes_financeiras.categoria_id IS '[empresa] Categoria do plano de contas.';
COMMENT ON COLUMN public.repeticoes_financeiras.centro_de_custo_id IS '[empresa] Centro de custo, se houver.';
COMMENT ON COLUMN public.repeticoes_financeiras.conta_id IS '[empresa] Conta prevista.';
COMMENT ON COLUMN public.repeticoes_financeiras.contato_id IS '[empresa] Cliente ou fornecedor.';
COMMENT ON COLUMN public.repeticoes_financeiras.negocio_id IS '[empresa] Negócio ligado (ex.: o contrato mensal).';
COMMENT ON COLUMN public.repeticoes_financeiras.projeto_id IS '[empresa] Projeto ligado.';
COMMENT ON COLUMN public.repeticoes_financeiras.responsavel_id IS '[empresa] Pessoa que cuida dos lançamentos gerados.';
COMMENT ON COLUMN public.repeticoes_financeiras.criada_por_pessoa_id IS '[sistema] Pessoa que criou.';
COMMENT ON COLUMN public.repeticoes_financeiras.criada_por_agente_id IS '[sistema] Agente que criou (a pedido de uma pessoa).';
COMMENT ON COLUMN public.repeticoes_financeiras.observacoes IS '[empresa] Observações livres.';
COMMENT ON COLUMN public.repeticoes_financeiras.gerada_ate IS '[sistema] Competência do último lançamento gerado (dia 1 do mês).';
COMMENT ON COLUMN public.repeticoes_financeiras.situacao IS '[empresa] ativa ou encerrada (parou de repetir).';
COMMENT ON COLUMN public.repeticoes_financeiras.encerrada_em IS '[sistema] Quando parou de repetir.';
COMMENT ON COLUMN public.repeticoes_financeiras.criada_em IS '[sistema] Quando foi criada.';
COMMENT ON COLUMN public.repeticoes_financeiras.atualizada_em IS '[sistema] Última mudança.';

ALTER TABLE public.lancamentos_financeiros
  ADD COLUMN repeticao_id uuid,
  ADD CONSTRAINT lancamentos_financeiros_repeticao FOREIGN KEY (empresa_id, repeticao_id)
    REFERENCES public.repeticoes_financeiras (empresa_id, id),
  ADD CONSTRAINT lancamentos_financeiros_repetido_sem_parcelas
    CHECK (repeticao_id IS NULL OR grupo_de_parcelas_id IS NULL);
CREATE UNIQUE INDEX lancamentos_financeiros_um_por_mes
  ON public.lancamentos_financeiros (empresa_id, repeticao_id, competencia) WHERE repeticao_id IS NOT NULL;
COMMENT ON COLUMN public.lancamentos_financeiros.repeticao_id IS '[sistema] A repetição que gerou o lançamento (um por mês).';

CREATE TABLE public.reembolsos (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  pessoa_id uuid NOT NULL,
  descricao text NOT NULL CHECK (length(trim(descricao)) BETWEEN 1 AND 300),
  valor_centavos bigint NOT NULL CHECK (valor_centavos BETWEEN 1 AND 100000000000),
  moeda text NOT NULL DEFAULT 'BRL' CHECK (moeda ~ '^[A-Z]{3}$'),
  gasto_em date NOT NULL,
  categoria_id uuid,
  comprovante_nome text NOT NULL CHECK (length(trim(comprovante_nome)) BETWEEN 1 AND 200),
  comprovante_tipo text NOT NULL CHECK (comprovante_tipo IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  comprovante_tamanho bigint NOT NULL CHECK (comprovante_tamanho BETWEEN 1 AND 26214400),
  comprovante_caminho text NOT NULL CHECK (length(comprovante_caminho) BETWEEN 1 AND 300),
  pedido_por_agente_id uuid,
  arquivo_do_telegram_id uuid,
  situacao text NOT NULL DEFAULT 'enviado' CHECK (situacao IN ('enviado', 'aprovado', 'recusado', 'pago')),
  motivo_da_recusa text CHECK (length(trim(motivo_da_recusa)) BETWEEN 1 AND 500),
  decidido_por uuid,
  decidido_em timestamptz,
  lancamento_id uuid,
  pago_em date,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reembolsos_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT reembolsos_pessoa FOREIGN KEY (empresa_id, pessoa_id) REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT reembolsos_categoria FOREIGN KEY (empresa_id, categoria_id)
    REFERENCES public.categorias_financeiras (empresa_id, id),
  CONSTRAINT reembolsos_agente FOREIGN KEY (empresa_id, pedido_por_agente_id) REFERENCES public.agentes (empresa_id, id),
  CONSTRAINT reembolsos_decidido_por FOREIGN KEY (empresa_id, decidido_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT reembolsos_lancamento FOREIGN KEY (empresa_id, lancamento_id)
    REFERENCES public.lancamentos_financeiros (empresa_id, id),
  CONSTRAINT reembolsos_decisao CHECK (
    (situacao = 'enviado') = (decidido_em IS NULL) AND (decidido_em IS NULL) = (decidido_por IS NULL)
  ),
  CONSTRAINT reembolsos_recusa CHECK ((situacao = 'recusado') = (motivo_da_recusa IS NOT NULL)),
  CONSTRAINT reembolsos_conta_a_pagar CHECK ((situacao IN ('aprovado', 'pago')) = (lancamento_id IS NOT NULL)),
  CONSTRAINT reembolsos_pago CHECK ((situacao = 'pago') = (pago_em IS NOT NULL))
);
CREATE INDEX reembolsos_da_pessoa ON public.reembolsos (empresa_id, pessoa_id, criado_em DESC);
CREATE INDEX reembolsos_por_situacao ON public.reembolsos (empresa_id, situacao, criado_em);
CREATE UNIQUE INDEX reembolsos_do_arquivo_do_telegram
  ON public.reembolsos (empresa_id, arquivo_do_telegram_id) WHERE arquivo_do_telegram_id IS NOT NULL;
CREATE UNIQUE INDEX reembolsos_do_lancamento ON public.reembolsos (empresa_id, lancamento_id) WHERE lancamento_id IS NOT NULL;
COMMENT ON TABLE public.reembolsos IS
  'Pedidos de reembolso do "Meu financeiro" (M10-02): a pessoa pede, quem aprova no financeiro decide; aprovado vira conta a pagar.';
COMMENT ON COLUMN public.reembolsos.id IS '[sistema] Identificador do pedido.';
COMMENT ON COLUMN public.reembolsos.empresa_id IS '[sistema] Empresa do pedido.';
COMMENT ON COLUMN public.reembolsos.pessoa_id IS '[pessoal] Quem pediu (e recebe o reembolso).';
COMMENT ON COLUMN public.reembolsos.descricao IS '[pessoal] O que foi pago (ex.: Uber para o cliente X).';
COMMENT ON COLUMN public.reembolsos.valor_centavos IS '[pessoal] Valor em centavos.';
COMMENT ON COLUMN public.reembolsos.moeda IS '[pessoal] Moeda do valor (ISO 4217).';
COMMENT ON COLUMN public.reembolsos.gasto_em IS '[pessoal] Dia do gasto.';
COMMENT ON COLUMN public.reembolsos.categoria_id IS '[empresa] Categoria de despesa, se a pessoa souber.';
COMMENT ON COLUMN public.reembolsos.comprovante_nome IS '[pessoal] Nome do arquivo do comprovante.';
COMMENT ON COLUMN public.reembolsos.comprovante_tipo IS '[sistema] Formato do comprovante (imagem ou PDF).';
COMMENT ON COLUMN public.reembolsos.comprovante_tamanho IS '[sistema] Tamanho do comprovante em bytes.';
COMMENT ON COLUMN public.reembolsos.comprovante_caminho IS '[sistema] Onde o comprovante está no depósito.';
COMMENT ON COLUMN public.reembolsos.pedido_por_agente_id IS '[sistema] Agente que fez o pedido pela pessoa.';
COMMENT ON COLUMN public.reembolsos.arquivo_do_telegram_id IS '[sistema] O arquivo do Telegram usado como comprovante (um pedido por arquivo).';
COMMENT ON COLUMN public.reembolsos.situacao IS '[empresa] enviado, aprovado, recusado ou pago.';
COMMENT ON COLUMN public.reembolsos.motivo_da_recusa IS '[empresa] Por que foi recusado.';
COMMENT ON COLUMN public.reembolsos.decidido_por IS '[sistema] Pessoa que aprovou ou recusou.';
COMMENT ON COLUMN public.reembolsos.decidido_em IS '[sistema] Quando foi decidido.';
COMMENT ON COLUMN public.reembolsos.lancamento_id IS '[sistema] A conta a pagar criada na aprovação.';
COMMENT ON COLUMN public.reembolsos.pago_em IS '[empresa] Dia em que a conta a pagar foi paga.';
COMMENT ON COLUMN public.reembolsos.criado_em IS '[sistema] Quando foi pedido.';
COMMENT ON COLUMN public.reembolsos.atualizado_em IS '[sistema] Última mudança.';

CREATE TABLE public.dados_para_receber (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  pessoa_id uuid NOT NULL,
  tipo_da_chave_pix text CHECK (tipo_da_chave_pix IN ('cpf', 'cnpj', 'email', 'telefone', 'aleatoria')),
  chave_pix text CHECK (length(trim(chave_pix)) BETWEEN 1 AND 140),
  banco text CHECK (length(trim(banco)) BETWEEN 1 AND 100),
  agencia text CHECK (length(trim(agencia)) BETWEEN 1 AND 20),
  conta text CHECK (length(trim(conta)) BETWEEN 1 AND 30),
  titular text CHECK (length(trim(titular)) BETWEEN 1 AND 200),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, pessoa_id),
  CONSTRAINT dados_para_receber_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE,
  CONSTRAINT dados_para_receber_pix CHECK ((tipo_da_chave_pix IS NULL) = (chave_pix IS NULL)),
  CONSTRAINT dados_para_receber_algum CHECK (chave_pix IS NOT NULL OR conta IS NOT NULL)
);
COMMENT ON TABLE public.dados_para_receber IS
  'Como cada pessoa recebe os reembolsos (M10-02): chave Pix ou conta. Só a pessoa e quem vê os dados sensíveis do financeiro veem.';
COMMENT ON COLUMN public.dados_para_receber.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.dados_para_receber.pessoa_id IS '[sistema] A pessoa dona dos dados.';
COMMENT ON COLUMN public.dados_para_receber.tipo_da_chave_pix IS '[sensivel] Tipo da chave Pix.';
COMMENT ON COLUMN public.dados_para_receber.chave_pix IS '[sensivel] Chave Pix.';
COMMENT ON COLUMN public.dados_para_receber.banco IS '[sensivel] Banco da conta.';
COMMENT ON COLUMN public.dados_para_receber.agencia IS '[sensivel] Agência.';
COMMENT ON COLUMN public.dados_para_receber.conta IS '[sensivel] Número da conta.';
COMMENT ON COLUMN public.dados_para_receber.titular IS '[sensivel] Nome do titular, se não for a própria pessoa.';
COMMENT ON COLUMN public.dados_para_receber.atualizado_em IS '[sistema] Última mudança.';

ALTER TABLE public.repeticoes_financeiras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.repeticoes_financeiras FORCE ROW LEVEL SECURITY;
ALTER TABLE public.reembolsos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reembolsos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.dados_para_receber ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dados_para_receber FORCE ROW LEVEL SECURITY;
-- Sem DELETE nas repetições e nos reembolsos (encerra e recusa); os dados para receber a pessoa pode apagar.
CREATE POLICY repeticoes_financeiras_ler ON public.repeticoes_financeiras
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY repeticoes_financeiras_criar ON public.repeticoes_financeiras
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY repeticoes_financeiras_mudar ON public.repeticoes_financeiras
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY reembolsos_ler ON public.reembolsos
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY reembolsos_criar ON public.reembolsos
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY reembolsos_mudar ON public.reembolsos
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY dados_para_receber_ler ON public.dados_para_receber
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY dados_para_receber_criar ON public.dados_para_receber
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY dados_para_receber_mudar ON public.dados_para_receber
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY dados_para_receber_apagar ON public.dados_para_receber
  FOR DELETE TO mago_app USING (empresa_id = public.empresa_ativa());

-- O que a rotina cuida, em todas as empresas (só ids): às 8h no fuso de cada empresa, o aviso de véspera (vence hoje
-- ou amanhã e ainda não avisou) e o de vencido (venceu antes de hoje e ainda não avisou).
CREATE FUNCTION public.lancamentos_para_avisar(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, lancamento_id uuid, aviso text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT l.empresa_id, l.id, CASE WHEN l.vencimento < (agora AT TIME ZONE coalesce(e.fuso_horario, 'UTC'))::date
                                    THEN 'vencido' ELSE 'vencendo' END
      FROM public.lancamentos_financeiros l
      JOIN public.empresas e ON e.id = l.empresa_id
     WHERE l.situacao = 'em_aberto'
       AND extract(hour FROM agora AT TIME ZONE coalesce(e.fuso_horario, 'UTC')) >= 8
       AND (
         (l.avisou_vencido_em IS NULL AND l.vencimento < (agora AT TIME ZONE coalesce(e.fuso_horario, 'UTC'))::date)
         OR (l.avisou_vencendo_em IS NULL
             AND l.vencimento BETWEEN (agora AT TIME ZONE coalesce(e.fuso_horario, 'UTC'))::date
                                  AND (agora AT TIME ZONE coalesce(e.fuso_horario, 'UTC'))::date + 1)
       )
     LIMIT 500
  $$;
REVOKE EXECUTE ON FUNCTION public.lancamentos_para_avisar(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lancamentos_para_avisar(timestamptz) TO mago_app;

-- As repetições ativas que ainda não geraram até dois meses à frente (no fuso de cada empresa).
CREATE FUNCTION public.repeticoes_para_gerar(agora timestamptz)
  RETURNS TABLE (empresa_id uuid, repeticao_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT r.empresa_id, r.id
      FROM public.repeticoes_financeiras r
      JOIN public.empresas e ON e.id = r.empresa_id
     WHERE r.situacao = 'ativa'
       AND r.gerada_ate < (date_trunc('month', agora AT TIME ZONE coalesce(e.fuso_horario, 'UTC')) + interval '2 months')::date
     LIMIT 500
  $$;
REVOKE EXECUTE ON FUNCTION public.repeticoes_para_gerar(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.repeticoes_para_gerar(timestamptz) TO mago_app;

ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa',
  'mencao_em_conversa', 'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo',
  'whatsapp_desvinculado', 'midia_vencendo', 'lead_quente', 'proposta_aceita', 'proposta_recusada',
  'cadencia_respondida', 'negocio_para_voce', 'resumo_da_venda_sem_humano', 'lancamento_vencendo',
  'lancamento_vencido', 'reembolso_pedido', 'reembolso_decidido', 'reembolso_pago'));

ALTER TABLE public.webhooks DROP CONSTRAINT webhooks_eventos_check;
ALTER TABLE public.webhooks ADD CONSTRAINT webhooks_eventos_check CHECK (
  cardinality(eventos) >= 1 AND (
    (agente_id IS NULL AND eventos <@ ARRAY['tarefa.criada', 'tarefa.atualizada', 'tarefa.concluida',
      'tarefa.comentada', 'contato.criado', 'contato.atualizado', 'aprovacao.pedida', 'aprovacao.respondida',
      'conversa.aberta', 'conversa.mensagem_recebida', 'conversa.passada_para_pessoa', 'conversa.resolvida',
      'negocio.criado', 'negocio.mudou_de_etapa', 'negocio.ganho', 'negocio.perdido',
      'proposta.enviada', 'proposta.aceita', 'proposta.recusada',
      'lancamento.criado', 'lancamento.pago', 'lancamento.cancelado']::text[])
    OR (agente_id IS NOT NULL AND eventos <@ ARRAY['agente.tarefa_recebida', 'agente.mencionado',
      'agente.aprovacao_respondida']::text[])));

-- Webhooks do lançamento: criado, pago (por completo) e cancelado. Só os ids, nunca o valor.
CREATE FUNCTION public.avisos_de_webhook_do_lancamento() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  DECLARE
    evento text;
  BEGIN
    IF TG_OP = 'INSERT' THEN
      evento := 'lancamento.criado';
    ELSIF NEW.situacao IS DISTINCT FROM OLD.situacao AND NEW.situacao = 'pago' THEN
      evento := 'lancamento.pago';
    ELSIF NEW.situacao IS DISTINCT FROM OLD.situacao AND NEW.situacao = 'cancelado' THEN
      evento := 'lancamento.cancelado';
    END IF;
    IF evento IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.webhooks w WHERE w.empresa_id = NEW.empresa_id AND w.situacao = 'ligado') THEN
      RETURN NULL;
    END IF;
    PERFORM public.gravar_aviso_de_webhook(NEW.empresa_id, evento, jsonb_build_object('tipo', 'lancamento',
      'id', NEW.id, 'tipoDoLancamento', NEW.tipo, 'situacao', NEW.situacao, 'contatoId', NEW.contato_id,
      'negocioId', NEW.negocio_id, 'grupoDeParcelasId', NEW.grupo_de_parcelas_id, 'repeticaoId', NEW.repeticao_id));
    RETURN NULL;
  END
  $$;
COMMENT ON FUNCTION public.avisos_de_webhook_do_lancamento() IS 'Avisos de webhook do lançamento, só com os ids.';
CREATE TRIGGER avisos_de_webhook_do_lancamento AFTER INSERT OR UPDATE OF situacao ON public.lancamentos_financeiros
  FOR EACH ROW EXECUTE FUNCTION public.avisos_de_webhook_do_lancamento();

-- Down Migration

DROP TRIGGER avisos_de_webhook_do_lancamento ON public.lancamentos_financeiros;
DROP FUNCTION public.avisos_de_webhook_do_lancamento();
DELETE FROM public.entregas_de_webhook WHERE evento LIKE 'lancamento.%';
UPDATE public.webhooks SET eventos = array(SELECT e FROM unnest(eventos) e WHERE e NOT LIKE 'lancamento.%')
  WHERE eventos && ARRAY['lancamento.criado', 'lancamento.pago', 'lancamento.cancelado']::text[];
DELETE FROM public.webhooks WHERE cardinality(eventos) = 0;
ALTER TABLE public.webhooks DROP CONSTRAINT webhooks_eventos_check;
ALTER TABLE public.webhooks ADD CONSTRAINT webhooks_eventos_check CHECK (
  cardinality(eventos) >= 1 AND (
    (agente_id IS NULL AND eventos <@ ARRAY['tarefa.criada', 'tarefa.atualizada', 'tarefa.concluida',
      'tarefa.comentada', 'contato.criado', 'contato.atualizado', 'aprovacao.pedida', 'aprovacao.respondida',
      'conversa.aberta', 'conversa.mensagem_recebida', 'conversa.passada_para_pessoa', 'conversa.resolvida',
      'negocio.criado', 'negocio.mudou_de_etapa', 'negocio.ganho', 'negocio.perdido',
      'proposta.enviada', 'proposta.aceita', 'proposta.recusada']::text[])
    OR (agente_id IS NOT NULL AND eventos <@ ARRAY['agente.tarefa_recebida', 'agente.mencionado',
      'agente.aprovacao_respondida']::text[])));

DELETE FROM public.avisos
 WHERE tipo IN ('lancamento_vencendo', 'lancamento_vencido', 'reembolso_pedido', 'reembolso_decidido', 'reembolso_pago');
ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa',
  'mencao_em_conversa', 'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo',
  'whatsapp_desvinculado', 'midia_vencendo', 'lead_quente', 'proposta_aceita', 'proposta_recusada',
  'cadencia_respondida', 'negocio_para_voce', 'resumo_da_venda_sem_humano'));
DROP FUNCTION public.repeticoes_para_gerar(timestamptz);
DROP FUNCTION public.lancamentos_para_avisar(timestamptz);
DROP TABLE public.dados_para_receber;
DROP TABLE public.reembolsos;
DROP INDEX public.lancamentos_financeiros_um_por_mes;
ALTER TABLE public.lancamentos_financeiros
  DROP CONSTRAINT lancamentos_financeiros_repetido_sem_parcelas,
  DROP CONSTRAINT lancamentos_financeiros_repeticao,
  DROP COLUMN repeticao_id;
DROP TABLE public.repeticoes_financeiras;
