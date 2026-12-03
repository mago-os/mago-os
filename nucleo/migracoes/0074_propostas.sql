-- M9-08: propostas com aceite simples (decisão 0076). A proposta do negócio (número, versões, itens com o preço do
-- momento, condições, validade, o link e o PDF com a impressão digital), as confirmações de identidade (cada código
-- mandado ao contato, no formato que a assinatura avançada do M14 vai reaproveitar), o aceite com as provas e o
-- comprovante, o espaço do funil para o projeto nascer no aceite, os avisos e os webhooks novos. Contrato em
-- contratos/src/vendas/propostas.ts. Explicado em docs/banco/decisoes.md, seção 77.

-- Up Migration

CREATE TABLE public.propostas (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  negocio_id uuid NOT NULL,
  numero integer NOT NULL CHECK (numero >= 1),
  versao integer NOT NULL DEFAULT 1 CHECK (versao >= 1),
  titulo text NOT NULL CHECK (length(trim(titulo)) BETWEEN 1 AND 200),
  situacao text NOT NULL DEFAULT 'rascunho'
    CHECK (situacao IN ('rascunho', 'enviada', 'vista', 'aceita', 'recusada', 'vencida', 'substituida')),
  valor_centavos bigint NOT NULL DEFAULT 0 CHECK (valor_centavos BETWEEN 0 AND 100000000000),
  moeda text NOT NULL DEFAULT 'BRL' CHECK (moeda IN ('BRL', 'USD', 'EUR')),
  condicoes text NOT NULL DEFAULT '' CHECK (length(condicoes) <= 5000),
  valida_ate date NOT NULL,
  token_hash text UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  conversa_id uuid,
  pdf_caminho text CHECK (length(pdf_caminho) <= 300),
  pdf_sha256 text CHECK (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  enviada_em timestamptz,
  enviada_por uuid,
  enviada_por_agente_id uuid,
  vista_em timestamptz,
  recusada_em timestamptz,
  motivo_da_recusa text CHECK (length(motivo_da_recusa) <= 1000),
  aceite_travado_ate timestamptz,
  projeto_id uuid,
  criada_por uuid,
  criada_por_agente_id uuid,
  criada_em timestamptz NOT NULL DEFAULT now(),
  atualizada_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT propostas_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT propostas_numero_e_versao UNIQUE (empresa_id, numero, versao),
  CONSTRAINT propostas_negocio FOREIGN KEY (empresa_id, negocio_id) REFERENCES public.negocios (empresa_id, id),
  CONSTRAINT propostas_conversa FOREIGN KEY (empresa_id, conversa_id)
    REFERENCES public.conversas_com_contatos (empresa_id, id) ON DELETE SET NULL (conversa_id),
  CONSTRAINT propostas_projeto FOREIGN KEY (empresa_id, projeto_id)
    REFERENCES public.projetos (empresa_id, id) ON DELETE SET NULL (projeto_id),
  CONSTRAINT propostas_criada_por FOREIGN KEY (empresa_id, criada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (criada_por),
  CONSTRAINT propostas_enviada_por FOREIGN KEY (empresa_id, enviada_por)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE SET NULL (enviada_por),
  CONSTRAINT propostas_criada_por_agente FOREIGN KEY (empresa_id, criada_por_agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (criada_por_agente_id),
  CONSTRAINT propostas_enviada_por_agente FOREIGN KEY (empresa_id, enviada_por_agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (enviada_por_agente_id),
  -- Depois de enviada, a proposta tem o PDF, a impressão digital e a data do envio.
  CONSTRAINT propostas_enviada_tem_pdf CHECK (
    situacao = 'rascunho' OR (enviada_em IS NOT NULL AND pdf_caminho IS NOT NULL AND pdf_sha256 IS NOT NULL))
);
CREATE INDEX propostas_por_negocio ON public.propostas (empresa_id, negocio_id, numero, versao);
COMMENT ON TABLE public.propostas IS
  'Propostas comerciais dos negócios (cada versão é uma linha; a anterior fica substituída). Nada se apaga.';
COMMENT ON COLUMN public.propostas.id IS '[sistema] Identificador da versão (UUID v7).';
COMMENT ON COLUMN public.propostas.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.propostas.negocio_id IS '[sistema] O negócio da proposta.';
COMMENT ON COLUMN public.propostas.numero IS '[sistema] Número da proposta na empresa (o mesmo em todas as versões).';
COMMENT ON COLUMN public.propostas.versao IS '[sistema] Versão, a partir de 1.';
COMMENT ON COLUMN public.propostas.titulo IS '[empresa] Título.';
COMMENT ON COLUMN public.propostas.situacao IS
  '[sistema] rascunho, enviada, vista, aceita, recusada, vencida ou substituida.';
COMMENT ON COLUMN public.propostas.valor_centavos IS '[empresa] Total dos itens com os descontos, em centavos.';
COMMENT ON COLUMN public.propostas.moeda IS '[empresa] Moeda.';
COMMENT ON COLUMN public.propostas.condicoes IS '[empresa] Condições (prazo, pagamento, garantia).';
COMMENT ON COLUMN public.propostas.valida_ate IS '[empresa] Último dia em que vale (o link também).';
COMMENT ON COLUMN public.propostas.token_hash IS '[sensivel] Resumo SHA-256 do código do link público (o código não fica guardado).';
COMMENT ON COLUMN public.propostas.conversa_id IS '[sistema] A conversa por onde foi enviada (e por onde vai o código do aceite).';
COMMENT ON COLUMN public.propostas.pdf_caminho IS '[sistema] Onde o PDF desta versão está no depósito.';
COMMENT ON COLUMN public.propostas.pdf_sha256 IS '[sistema] Impressão digital SHA-256 do PDF.';
COMMENT ON COLUMN public.propostas.enviada_em IS '[sistema] Quando foi enviada.';
COMMENT ON COLUMN public.propostas.enviada_por IS '[sistema] Quem enviou (pessoa), ou em nome de quem o agente enviou.';
COMMENT ON COLUMN public.propostas.enviada_por_agente_id IS '[sistema] Agente que enviou.';
COMMENT ON COLUMN public.propostas.vista_em IS '[sistema] Quando o contato abriu o link pela primeira vez.';
COMMENT ON COLUMN public.propostas.recusada_em IS '[sistema] Quando o contato recusou.';
COMMENT ON COLUMN public.propostas.motivo_da_recusa IS '[pessoal] O motivo que o contato escreveu ao recusar.';
COMMENT ON COLUMN public.propostas.aceite_travado_ate IS '[sistema] Depois de 5 códigos errados, o aceite fica travado até esta hora.';
COMMENT ON COLUMN public.propostas.projeto_id IS '[sistema] O projeto criado pelo aceite.';
COMMENT ON COLUMN public.propostas.criada_por IS '[sistema] Quem criou (pessoa), ou em nome de quem o agente criou.';
COMMENT ON COLUMN public.propostas.criada_por_agente_id IS '[sistema] Agente que criou.';
COMMENT ON COLUMN public.propostas.criada_em IS '[sistema] Quando a versão foi criada.';
COMMENT ON COLUMN public.propostas.atualizada_em IS '[sistema] Última mudança.';

CREATE TABLE public.itens_da_proposta (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  proposta_id uuid NOT NULL,
  item_id uuid NOT NULL,
  nome text NOT NULL CHECK (length(nome) BETWEEN 1 AND 200),
  descricao text CHECK (length(descricao) <= 2000),
  quantidade numeric(10, 2) NOT NULL CHECK (quantidade > 0 AND quantidade <= 100000),
  preco_centavos bigint NOT NULL CHECK (preco_centavos BETWEEN 0 AND 100000000000),
  desconto_porcento numeric(5, 2) NOT NULL DEFAULT 0 CHECK (desconto_porcento BETWEEN 0 AND 100),
  ordem smallint NOT NULL DEFAULT 0,
  CONSTRAINT itens_da_proposta_proposta FOREIGN KEY (empresa_id, proposta_id)
    REFERENCES public.propostas (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT itens_da_proposta_item FOREIGN KEY (empresa_id, item_id)
    REFERENCES public.itens_do_catalogo (empresa_id, id)
);
CREATE INDEX itens_da_proposta_por_proposta ON public.itens_da_proposta (empresa_id, proposta_id, ordem);
COMMENT ON TABLE public.itens_da_proposta IS 'Os itens de cada versão da proposta, como estavam quando ela foi feita.';
COMMENT ON COLUMN public.itens_da_proposta.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.itens_da_proposta.proposta_id IS '[sistema] A versão da proposta.';
COMMENT ON COLUMN public.itens_da_proposta.item_id IS '[sistema] O item do catálogo.';
COMMENT ON COLUMN public.itens_da_proposta.nome IS '[empresa] Nome do item quando entrou na proposta.';
COMMENT ON COLUMN public.itens_da_proposta.descricao IS '[empresa] Descrição do item quando entrou na proposta.';
COMMENT ON COLUMN public.itens_da_proposta.quantidade IS '[empresa] Quantidade.';
COMMENT ON COLUMN public.itens_da_proposta.preco_centavos IS '[empresa] Preço unitário quando entrou na proposta.';
COMMENT ON COLUMN public.itens_da_proposta.desconto_porcento IS '[empresa] Desconto em porcentagem.';
COMMENT ON COLUMN public.itens_da_proposta.ordem IS '[empresa] Ordem do item.';

-- Cada código mandado ao contato é uma confirmação de identidade própria (o M14 vai acrescentar outros meios).
CREATE TABLE public.confirmacoes_de_identidade (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  proposta_id uuid NOT NULL,
  meio text NOT NULL CHECK (meio IN ('whatsapp', 'chat_do_site')),
  destino text NOT NULL CHECK (length(destino) BETWEEN 1 AND 120),
  nome_informado text NOT NULL CHECK (length(trim(nome_informado)) BETWEEN 1 AND 200),
  codigo_hash text NOT NULL CHECK (codigo_hash ~ '^[0-9a-f]{64}$'),
  enviado_em timestamptz NOT NULL DEFAULT now(),
  vale_ate timestamptz NOT NULL,
  tentativas smallint NOT NULL DEFAULT 0 CHECK (tentativas BETWEEN 0 AND 100),
  confirmado_em timestamptz,
  ip text CHECK (length(ip) <= 100),
  aparelho text CHECK (length(aparelho) <= 500),
  pdf_sha256 text NOT NULL CHECK (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT confirmacoes_de_identidade_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT confirmacoes_de_identidade_proposta FOREIGN KEY (empresa_id, proposta_id)
    REFERENCES public.propostas (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX confirmacoes_de_identidade_por_proposta
  ON public.confirmacoes_de_identidade (empresa_id, proposta_id, enviado_em);
COMMENT ON TABLE public.confirmacoes_de_identidade IS
  'Cada confirmação de identidade de quem aceita uma proposta: o código mandado pela conversa, ligado ao PDF.';
COMMENT ON COLUMN public.confirmacoes_de_identidade.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.confirmacoes_de_identidade.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.confirmacoes_de_identidade.proposta_id IS '[sistema] A versão da proposta.';
COMMENT ON COLUMN public.confirmacoes_de_identidade.meio IS '[sistema] Por onde o código foi: whatsapp ou chat_do_site.';
COMMENT ON COLUMN public.confirmacoes_de_identidade.destino IS '[pessoal] O telefone ou o visitante do chat que recebeu o código.';
COMMENT ON COLUMN public.confirmacoes_de_identidade.nome_informado IS '[pessoal] O nome que a pessoa confirmou ao pedir o código.';
COMMENT ON COLUMN public.confirmacoes_de_identidade.codigo_hash IS '[sensivel] Resumo SHA-256 do código (o código não fica guardado).';
COMMENT ON COLUMN public.confirmacoes_de_identidade.enviado_em IS '[sistema] Quando o código foi mandado.';
COMMENT ON COLUMN public.confirmacoes_de_identidade.vale_ate IS '[sistema] Até quando o código vale.';
COMMENT ON COLUMN public.confirmacoes_de_identidade.tentativas IS '[sistema] Tentativas erradas com este código.';
COMMENT ON COLUMN public.confirmacoes_de_identidade.confirmado_em IS '[sistema] Quando o código certo foi digitado.';
COMMENT ON COLUMN public.confirmacoes_de_identidade.ip IS '[pessoal] O IP de quem pediu e confirmou.';
COMMENT ON COLUMN public.confirmacoes_de_identidade.aparelho IS '[pessoal] O navegador de quem pediu e confirmou.';
COMMENT ON COLUMN public.confirmacoes_de_identidade.pdf_sha256 IS '[sistema] A impressão digital do PDF que a pessoa viu.';

CREATE TABLE public.aceites_de_proposta (
  proposta_id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  confirmacao_id uuid NOT NULL,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 200),
  aceito_em timestamptz NOT NULL DEFAULT now(),
  ip text CHECK (length(ip) <= 100),
  aparelho text CHECK (length(aparelho) <= 500),
  pdf_sha256 text NOT NULL CHECK (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  comprovante_caminho text CHECK (length(comprovante_caminho) <= 300),
  comprovante_sha256 text CHECK (comprovante_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT aceites_de_proposta_proposta FOREIGN KEY (empresa_id, proposta_id)
    REFERENCES public.propostas (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT aceites_de_proposta_confirmacao FOREIGN KEY (empresa_id, confirmacao_id)
    REFERENCES public.confirmacoes_de_identidade (empresa_id, id)
);
COMMENT ON TABLE public.aceites_de_proposta IS 'O aceite de cada proposta (um só): as provas e o comprovante.';
COMMENT ON COLUMN public.aceites_de_proposta.proposta_id IS '[sistema] A versão aceita.';
COMMENT ON COLUMN public.aceites_de_proposta.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.aceites_de_proposta.confirmacao_id IS '[sistema] A confirmação de identidade usada.';
COMMENT ON COLUMN public.aceites_de_proposta.nome IS '[pessoal] O nome de quem aceitou.';
COMMENT ON COLUMN public.aceites_de_proposta.aceito_em IS '[sistema] Quando aceitou.';
COMMENT ON COLUMN public.aceites_de_proposta.ip IS '[pessoal] O IP de quem aceitou.';
COMMENT ON COLUMN public.aceites_de_proposta.aparelho IS '[pessoal] O navegador de quem aceitou.';
COMMENT ON COLUMN public.aceites_de_proposta.pdf_sha256 IS '[sistema] A impressão digital do PDF aceito.';
COMMENT ON COLUMN public.aceites_de_proposta.comprovante_caminho IS '[sistema] Onde o comprovante (PDF) está no depósito.';
COMMENT ON COLUMN public.aceites_de_proposta.comprovante_sha256 IS '[sistema] Impressão digital do comprovante.';

ALTER TABLE public.propostas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.propostas FORCE ROW LEVEL SECURITY;
ALTER TABLE public.itens_da_proposta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.itens_da_proposta FORCE ROW LEVEL SECURITY;
ALTER TABLE public.confirmacoes_de_identidade ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.confirmacoes_de_identidade FORCE ROW LEVEL SECURITY;
ALTER TABLE public.aceites_de_proposta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aceites_de_proposta FORCE ROW LEVEL SECURITY;
-- Propostas: sem DELETE (nada se apaga). Itens: o rascunho troca a lista.
CREATE POLICY propostas_ler ON public.propostas
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY propostas_criar ON public.propostas
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY propostas_mudar ON public.propostas
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY itens_da_proposta_da_empresa_ativa ON public.itens_da_proposta
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
-- As provas só acrescentam (a tentativa errada e a confirmação mudam a linha do código).
CREATE POLICY confirmacoes_de_identidade_ler ON public.confirmacoes_de_identidade
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY confirmacoes_de_identidade_criar ON public.confirmacoes_de_identidade
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY confirmacoes_de_identidade_mudar ON public.confirmacoes_de_identidade
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY aceites_de_proposta_ler ON public.aceites_de_proposta
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY aceites_de_proposta_criar ON public.aceites_de_proposta
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY aceites_de_proposta_mudar ON public.aceites_de_proposta
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- A página pública da proposta: a empresa e a proposta pelo resumo do código do link (só ids; nulo sem ele).
CREATE FUNCTION public.proposta_do_link(resumo text)
  RETURNS TABLE (empresa_id uuid, proposta_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT p.empresa_id, p.id FROM public.propostas p WHERE p.token_hash = resumo
  $$;
COMMENT ON FUNCTION public.proposta_do_link(text) IS 'Para a página pública da proposta: a empresa e a proposta do link. Só ids.';
REVOKE EXECUTE ON FUNCTION public.proposta_do_link(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.proposta_do_link(text) TO mago_app;

-- O texto que vai ao contato quando difere do que a equipe vê: o código do aceite sai inteiro ao contato, mas a caixa
-- (e a API) mostram o código escondido, para ninguém da equipe aceitar no lugar do contato.
ALTER TABLE public.mensagens_com_contatos
  ADD COLUMN texto_para_o_contato text CHECK (length(texto_para_o_contato) <= 20000);
COMMENT ON COLUMN public.mensagens_com_contatos.texto_para_o_contato IS
  '[sensivel] O texto que sai ao contato quando a equipe vê outro (o código do aceite da proposta, M9-08).';

-- O espaço do funil onde nasce o projeto no aceite.
ALTER TABLE public.funis
  ADD COLUMN espaco_para_projeto_id uuid,
  ADD CONSTRAINT funis_espaco_para_projeto FOREIGN KEY (empresa_id, espaco_para_projeto_id)
    REFERENCES public.espacos (empresa_id, id) ON DELETE SET NULL (espaco_para_projeto_id);
COMMENT ON COLUMN public.funis.espaco_para_projeto_id IS
  '[empresa] O espaço onde nasce o projeto quando uma proposta de um negócio deste funil é aceita (vazio: não cria).';

ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa',
  'mencao_em_conversa', 'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo',
  'whatsapp_desvinculado', 'midia_vencendo', 'lead_quente', 'proposta_aceita', 'proposta_recusada'));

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

-- Webhooks da proposta: enviada, aceita e recusada (só os ids), gravados na mesma transação.
CREATE FUNCTION public.avisos_de_webhook_da_proposta() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  DECLARE
    dados jsonb;
    evento text;
  BEGIN
    IF NEW.situacao IS NOT DISTINCT FROM OLD.situacao THEN
      RETURN NULL;
    END IF;
    evento := CASE
      WHEN NEW.situacao = 'enviada' AND OLD.situacao = 'rascunho' THEN 'proposta.enviada'
      WHEN NEW.situacao = 'aceita' THEN 'proposta.aceita'
      WHEN NEW.situacao = 'recusada' THEN 'proposta.recusada'
    END;
    IF evento IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.webhooks w WHERE w.empresa_id = NEW.empresa_id AND w.situacao = 'ligado') THEN
      RETURN NULL;
    END IF;
    dados := jsonb_build_object('tipo', 'proposta', 'id', NEW.id, 'negocioId', NEW.negocio_id, 'numero', NEW.numero,
      'versao', NEW.versao, 'situacao', NEW.situacao);
    PERFORM public.gravar_aviso_de_webhook(NEW.empresa_id, evento, dados);
    RETURN NULL;
  END
  $$;
COMMENT ON FUNCTION public.avisos_de_webhook_da_proposta() IS 'Avisos de webhook da proposta, só com os ids.';
CREATE TRIGGER avisos_de_webhook_da_proposta AFTER UPDATE OF situacao ON public.propostas
  FOR EACH ROW EXECUTE FUNCTION public.avisos_de_webhook_da_proposta();

-- Down Migration

DROP TRIGGER avisos_de_webhook_da_proposta ON public.propostas;
DROP FUNCTION public.avisos_de_webhook_da_proposta();
DELETE FROM public.entregas_de_webhook WHERE evento LIKE 'proposta.%';
UPDATE public.webhooks SET eventos = array(SELECT e FROM unnest(eventos) e WHERE e NOT LIKE 'proposta.%')
  WHERE eventos && ARRAY['proposta.enviada', 'proposta.aceita', 'proposta.recusada']::text[];
DELETE FROM public.webhooks WHERE cardinality(eventos) = 0;
ALTER TABLE public.webhooks DROP CONSTRAINT webhooks_eventos_check;
ALTER TABLE public.webhooks ADD CONSTRAINT webhooks_eventos_check CHECK (
  cardinality(eventos) >= 1 AND (
    (agente_id IS NULL AND eventos <@ ARRAY['tarefa.criada', 'tarefa.atualizada', 'tarefa.concluida',
      'tarefa.comentada', 'contato.criado', 'contato.atualizado', 'aprovacao.pedida', 'aprovacao.respondida',
      'conversa.aberta', 'conversa.mensagem_recebida', 'conversa.passada_para_pessoa', 'conversa.resolvida',
      'negocio.criado', 'negocio.mudou_de_etapa', 'negocio.ganho', 'negocio.perdido']::text[])
    OR (agente_id IS NOT NULL AND eventos <@ ARRAY['agente.tarefa_recebida', 'agente.mencionado',
      'agente.aprovacao_respondida']::text[])));
DELETE FROM public.avisos WHERE tipo IN ('proposta_aceita', 'proposta_recusada');
ALTER TABLE public.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE public.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN (
  'agente_sem_sinal', 'agente_passou_do_limite', 'agente_desligado', 'tarefa_atribuida', 'mencao', 'comentario',
  'resultado_entregue', 'precisa_de_ajuda', 'prazo_hoje', 'prazo_vencido', 'anexo_bloqueado', 'aprovacao_pedida',
  'aprovacao_decidida', 'teto_de_gasto', 'agentes_parados', 'agentes_retomados', 'telegram_desvinculado',
  'telegram_aprovacoes_travadas', 'aviso_de_rotina', 'rotina_falhou', 'rotina_desligada', 'rotina_rodou',
  'convite_de_evento', 'evento_mudou', 'alerta_de_evento', 'chave_de_api_vencendo', 'webhook_desligado',
  'canal_desconectado', 'canal_segurando_mensagens', 'conversa_nova', 'mensagem_na_conversa',
  'mencao_em_conversa', 'agente_pronto_para_responder', 'conversa_precisa_de_pessoa', 'conversa_passou_do_prazo',
  'whatsapp_desvinculado', 'midia_vencendo', 'lead_quente'));
ALTER TABLE public.funis DROP CONSTRAINT funis_espaco_para_projeto, DROP COLUMN espaco_para_projeto_id;
ALTER TABLE public.mensagens_com_contatos DROP COLUMN texto_para_o_contato;
DROP FUNCTION public.proposta_do_link(text);
DROP TABLE public.aceites_de_proposta;
DROP TABLE public.confirmacoes_de_identidade;
DROP TABLE public.itens_da_proposta;
DROP TABLE public.propostas;
