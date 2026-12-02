-- M9-04: funis e negócios, o CRM (contrato em contratos/src/vendas/negocios.ts, decisão 0072).
-- 1. funis e etapas_de_funil: cada etapa com tipo fixo (aberta, ganho, perdido); um funil padrão por empresa.
-- 2. motivos_de_perda: a lista da empresa.
-- 3. negocios: a oportunidade ligada a um contato, numa etapa; a situação e a data de fechamento vêm da etapa.
-- 4. itens_do_negocio: os itens do catálogo no negócio, com o preço do momento e o desconto.
-- 5. acontecimentos_de_negocio: a linha do tempo (criou, mudou, moveu, ganhou, perdeu).
-- 6. canais_de_contato ganha a opção "criar negócio para contato novo" e o funil dela.
-- 7. Avisos de webhook do negócio (criado, mudou de etapa, ganho, perdido), só com os ids.
-- Nada se apaga de vez. Explicado em docs/banco/decisoes.md, seção 73.

-- Up Migration

CREATE TABLE public.funis (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 80),
  padrao boolean NOT NULL DEFAULT false,
  arquivado boolean NOT NULL DEFAULT false,
  ordem smallint NOT NULL DEFAULT 0,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT funis_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT funis_padrao_ativo CHECK (NOT (padrao AND arquivado))
);
CREATE UNIQUE INDEX funis_um_padrao ON public.funis (empresa_id) WHERE padrao;
COMMENT ON TABLE public.funis IS 'Os funis de vendas da empresa (M9-04). Um é o padrão.';
COMMENT ON COLUMN public.funis.id IS '[sistema] Identificador do funil.';
COMMENT ON COLUMN public.funis.empresa_id IS '[sistema] Empresa do funil.';
COMMENT ON COLUMN public.funis.nome IS '[empresa] Nome do funil.';
COMMENT ON COLUMN public.funis.padrao IS '[empresa] O funil usado quando ninguém escolhe outro.';
COMMENT ON COLUMN public.funis.arquivado IS '[empresa] Arquivado: some das escolhas, os negócios ficam.';
COMMENT ON COLUMN public.funis.ordem IS '[empresa] Ordem na lista de funis.';
COMMENT ON COLUMN public.funis.criado_em IS '[sistema] Quando foi criado.';
COMMENT ON COLUMN public.funis.atualizado_em IS '[sistema] Última mudança.';

CREATE TABLE public.etapas_de_funil (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  funil_id uuid NOT NULL,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 60),
  tipo text NOT NULL CHECK (tipo IN ('aberta', 'ganho', 'perdido')),
  ordem smallint NOT NULL DEFAULT 0,
  CONSTRAINT etapas_de_funil_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT etapas_de_funil_do_funil UNIQUE (funil_id, id),
  CONSTRAINT etapas_de_funil_funil FOREIGN KEY (empresa_id, funil_id)
    REFERENCES public.funis (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX etapas_de_funil_por_funil ON public.etapas_de_funil (empresa_id, funil_id, ordem);
COMMENT ON TABLE public.etapas_de_funil IS 'As etapas de cada funil, em ordem, cada uma com um tipo fixo.';
COMMENT ON COLUMN public.etapas_de_funil.id IS '[sistema] Identificador da etapa.';
COMMENT ON COLUMN public.etapas_de_funil.empresa_id IS '[sistema] Empresa (a mesma do funil).';
COMMENT ON COLUMN public.etapas_de_funil.funil_id IS '[sistema] Funil da etapa.';
COMMENT ON COLUMN public.etapas_de_funil.nome IS '[empresa] Nome da etapa.';
COMMENT ON COLUMN public.etapas_de_funil.tipo IS '[empresa] aberta, ganho ou perdido (não muda depois de criada).';
COMMENT ON COLUMN public.etapas_de_funil.ordem IS '[empresa] Posição da etapa no funil.';

CREATE TABLE public.motivos_de_perda (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 80),
  arquivado boolean NOT NULL DEFAULT false,
  ordem smallint NOT NULL DEFAULT 0,
  CONSTRAINT motivos_de_perda_id_da_empresa UNIQUE (empresa_id, id)
);
COMMENT ON TABLE public.motivos_de_perda IS 'Os motivos de perda de negócio da empresa.';
COMMENT ON COLUMN public.motivos_de_perda.id IS '[sistema] Identificador do motivo.';
COMMENT ON COLUMN public.motivos_de_perda.empresa_id IS '[sistema] Empresa do motivo.';
COMMENT ON COLUMN public.motivos_de_perda.nome IS '[empresa] O motivo (ex.: Preço).';
COMMENT ON COLUMN public.motivos_de_perda.arquivado IS '[empresa] Arquivado: some das escolhas, os negócios ficam com ele.';
COMMENT ON COLUMN public.motivos_de_perda.ordem IS '[empresa] Ordem na lista.';

CREATE TABLE public.negocios (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  titulo text NOT NULL CHECK (length(trim(titulo)) BETWEEN 1 AND 200),
  contato_id uuid NOT NULL,
  funil_id uuid NOT NULL,
  etapa_id uuid NOT NULL,
  situacao text NOT NULL DEFAULT 'aberto' CHECK (situacao IN ('aberto', 'ganho', 'perdido')),
  valor_centavos bigint CHECK (valor_centavos BETWEEN 0 AND 100000000000),
  moeda text NOT NULL DEFAULT 'BRL' CHECK (moeda IN ('BRL', 'USD', 'EUR')),
  responsavel_pessoa_id uuid,
  responsavel_agente_id uuid,
  origem text NOT NULL CHECK (origem IN ('canal', 'manual', 'api', 'agente')),
  canal_id uuid,
  previsao_de_fechamento date,
  motivo_da_perda_id uuid,
  observacao_da_perda text CHECK (length(observacao_da_perda) <= 1000),
  criado_por uuid,
  criado_por_agente_id uuid,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  fechado_em timestamptz,
  CONSTRAINT negocios_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT negocios_um_responsavel CHECK (responsavel_pessoa_id IS NULL OR responsavel_agente_id IS NULL),
  CONSTRAINT negocios_contato FOREIGN KEY (empresa_id, contato_id) REFERENCES public.contatos (empresa_id, id),
  CONSTRAINT negocios_funil FOREIGN KEY (empresa_id, funil_id) REFERENCES public.funis (empresa_id, id),
  CONSTRAINT negocios_etapa_do_funil FOREIGN KEY (funil_id, etapa_id) REFERENCES public.etapas_de_funil (funil_id, id),
  CONSTRAINT negocios_agente FOREIGN KEY (empresa_id, responsavel_agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE SET NULL (responsavel_agente_id),
  CONSTRAINT negocios_canal FOREIGN KEY (empresa_id, canal_id)
    REFERENCES public.canais_de_contato (empresa_id, id) ON DELETE SET NULL (canal_id),
  CONSTRAINT negocios_motivo FOREIGN KEY (empresa_id, motivo_da_perda_id)
    REFERENCES public.motivos_de_perda (empresa_id, id),
  CONSTRAINT negocios_perdido_tem_motivo CHECK ((situacao = 'perdido') = (motivo_da_perda_id IS NOT NULL)),
  CONSTRAINT negocios_fechado_tem_data CHECK ((situacao <> 'aberto') = (fechado_em IS NOT NULL))
);
CREATE INDEX negocios_por_etapa ON public.negocios (empresa_id, funil_id, etapa_id, atualizado_em DESC);
CREATE INDEX negocios_por_contato ON public.negocios (empresa_id, contato_id);
CREATE INDEX negocios_por_responsavel ON public.negocios (empresa_id, responsavel_pessoa_id) WHERE situacao = 'aberto';
COMMENT ON TABLE public.negocios IS 'Oportunidades de venda (M9-04), cada uma ligada a um contato e numa etapa de um funil.';
COMMENT ON COLUMN public.negocios.id IS '[sistema] Identificador do negócio.';
COMMENT ON COLUMN public.negocios.empresa_id IS '[sistema] Empresa do negócio.';
COMMENT ON COLUMN public.negocios.titulo IS '[empresa] O que se está vendendo.';
COMMENT ON COLUMN public.negocios.contato_id IS '[empresa] Contato (pessoa ou organização).';
COMMENT ON COLUMN public.negocios.funil_id IS '[empresa] Funil.';
COMMENT ON COLUMN public.negocios.etapa_id IS '[empresa] Etapa atual.';
COMMENT ON COLUMN public.negocios.situacao IS '[sistema] aberto, ganho ou perdido (vem do tipo da etapa).';
COMMENT ON COLUMN public.negocios.valor_centavos IS '[empresa] Valor previsto em centavos.';
COMMENT ON COLUMN public.negocios.moeda IS '[empresa] Moeda do valor.';
COMMENT ON COLUMN public.negocios.responsavel_pessoa_id IS '[empresa] Pessoa responsável (ou nulo).';
COMMENT ON COLUMN public.negocios.responsavel_agente_id IS '[empresa] Agente responsável (ou nulo).';
COMMENT ON COLUMN public.negocios.origem IS '[sistema] canal, manual, api ou agente.';
COMMENT ON COLUMN public.negocios.canal_id IS '[sistema] Canal de onde veio, quando veio de um.';
COMMENT ON COLUMN public.negocios.previsao_de_fechamento IS '[empresa] Quando se espera fechar.';
COMMENT ON COLUMN public.negocios.motivo_da_perda_id IS '[empresa] Motivo, quando perdido.';
COMMENT ON COLUMN public.negocios.observacao_da_perda IS '[empresa] Observação sobre a perda.';
COMMENT ON COLUMN public.negocios.criado_por IS '[sistema] Pessoa que cadastrou (ou em nome de quem o agente agiu).';
COMMENT ON COLUMN public.negocios.criado_por_agente_id IS '[sistema] Agente que cadastrou, se foi um agente.';
COMMENT ON COLUMN public.negocios.criado_em IS '[sistema] Quando foi cadastrado.';
COMMENT ON COLUMN public.negocios.atualizado_em IS '[sistema] Última mudança.';
COMMENT ON COLUMN public.negocios.fechado_em IS '[sistema] Quando foi ganho ou perdido.';

-- A situação e a data de fechamento vêm do tipo da etapa (o núcleo não precisa lembrar).
CREATE FUNCTION public.situacao_do_negocio() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  DECLARE
    tipo_da_etapa text;
  BEGIN
    SELECT e.tipo INTO tipo_da_etapa FROM public.etapas_de_funil e WHERE e.id = NEW.etapa_id AND e.funil_id = NEW.funil_id;
    NEW.situacao := CASE tipo_da_etapa WHEN 'ganho' THEN 'ganho' WHEN 'perdido' THEN 'perdido' ELSE 'aberto' END;
    IF NEW.situacao = 'aberto' THEN
      NEW.fechado_em := NULL;
      NEW.motivo_da_perda_id := NULL;
      NEW.observacao_da_perda := NULL;
    ELSIF TG_OP = 'INSERT' OR OLD.situacao IS DISTINCT FROM NEW.situacao THEN
      NEW.fechado_em := now();
    END IF;
    IF NEW.situacao = 'ganho' THEN
      NEW.motivo_da_perda_id := NULL;
      NEW.observacao_da_perda := NULL;
    END IF;
    RETURN NEW;
  END
  $$;
COMMENT ON FUNCTION public.situacao_do_negocio() IS 'A situação do negócio vem do tipo da etapa; fechar grava a data.';
CREATE TRIGGER situacao_do_negocio BEFORE INSERT OR UPDATE OF etapa_id, funil_id, motivo_da_perda_id ON public.negocios
  FOR EACH ROW EXECUTE FUNCTION public.situacao_do_negocio();

CREATE TABLE public.itens_do_negocio (
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  negocio_id uuid NOT NULL,
  item_id uuid NOT NULL,
  nome text NOT NULL CHECK (length(nome) BETWEEN 1 AND 200),
  quantidade numeric(10, 2) NOT NULL CHECK (quantidade > 0 AND quantidade <= 100000),
  preco_centavos bigint NOT NULL CHECK (preco_centavos BETWEEN 0 AND 100000000000),
  desconto_porcento numeric(5, 2) NOT NULL DEFAULT 0 CHECK (desconto_porcento BETWEEN 0 AND 100),
  ordem smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (negocio_id, item_id),
  CONSTRAINT itens_do_negocio_negocio FOREIGN KEY (empresa_id, negocio_id)
    REFERENCES public.negocios (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT itens_do_negocio_item FOREIGN KEY (empresa_id, item_id)
    REFERENCES public.itens_do_catalogo (empresa_id, id)
);
COMMENT ON TABLE public.itens_do_negocio IS 'Os itens do catálogo em cada negócio, com o preço do momento.';
COMMENT ON COLUMN public.itens_do_negocio.empresa_id IS '[sistema] Empresa (a mesma do negócio e do item).';
COMMENT ON COLUMN public.itens_do_negocio.negocio_id IS '[sistema] Negócio.';
COMMENT ON COLUMN public.itens_do_negocio.item_id IS '[sistema] Item do catálogo.';
COMMENT ON COLUMN public.itens_do_negocio.nome IS '[empresa] Nome do item quando entrou no negócio.';
COMMENT ON COLUMN public.itens_do_negocio.quantidade IS '[empresa] Quantidade.';
COMMENT ON COLUMN public.itens_do_negocio.preco_centavos IS '[empresa] Preço unitário quando entrou no negócio.';
COMMENT ON COLUMN public.itens_do_negocio.desconto_porcento IS '[empresa] Desconto em porcentagem.';
COMMENT ON COLUMN public.itens_do_negocio.ordem IS '[empresa] Ordem do item.';

CREATE TABLE public.acontecimentos_de_negocio (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  negocio_id uuid NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('criou', 'mudou', 'moveu', 'ganhou', 'perdeu', 'reabriu')),
  pessoa_id uuid,
  agente_id uuid,
  de_etapa_id uuid,
  para_etapa_id uuid,
  detalhes jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(detalhes) = 'object'),
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT acontecimentos_de_negocio_negocio FOREIGN KEY (empresa_id, negocio_id)
    REFERENCES public.negocios (empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX acontecimentos_de_negocio_por_negocio ON public.acontecimentos_de_negocio (empresa_id, negocio_id, criado_em);
COMMENT ON TABLE public.acontecimentos_de_negocio IS 'A linha do tempo de cada negócio: criou, mudou, moveu, ganhou, perdeu, reabriu.';
COMMENT ON COLUMN public.acontecimentos_de_negocio.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.acontecimentos_de_negocio.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.acontecimentos_de_negocio.negocio_id IS '[sistema] Negócio.';
COMMENT ON COLUMN public.acontecimentos_de_negocio.tipo IS '[sistema] O que aconteceu.';
COMMENT ON COLUMN public.acontecimentos_de_negocio.pessoa_id IS '[sistema] Quem fez (pessoa), ou em nome de quem o agente agiu.';
COMMENT ON COLUMN public.acontecimentos_de_negocio.agente_id IS '[sistema] Agente que fez, se foi um agente.';
COMMENT ON COLUMN public.acontecimentos_de_negocio.de_etapa_id IS '[sistema] Etapa de antes (ao mover).';
COMMENT ON COLUMN public.acontecimentos_de_negocio.para_etapa_id IS '[sistema] Etapa de depois (ao mover).';
COMMENT ON COLUMN public.acontecimentos_de_negocio.detalhes IS '[empresa] Campos que mudaram, motivo da perda (sem texto livre).';
COMMENT ON COLUMN public.acontecimentos_de_negocio.criado_em IS '[sistema] Quando aconteceu.';

ALTER TABLE public.canais_de_contato
  ADD COLUMN negocio_para_contato_novo boolean NOT NULL DEFAULT false,
  ADD COLUMN funil_para_contato_novo uuid,
  ADD CONSTRAINT canais_de_contato_funil FOREIGN KEY (empresa_id, funil_para_contato_novo)
    REFERENCES public.funis (empresa_id, id) ON DELETE SET NULL (funil_para_contato_novo);
COMMENT ON COLUMN public.canais_de_contato.negocio_para_contato_novo IS
  '[empresa] O primeiro contato de alguém novo neste canal já cria um negócio (M9-04).';
COMMENT ON COLUMN public.canais_de_contato.funil_para_contato_novo IS
  '[empresa] O funil desse negócio (vazio: o padrão).';

ALTER TABLE public.funis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.funis FORCE ROW LEVEL SECURITY;
ALTER TABLE public.etapas_de_funil ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.etapas_de_funil FORCE ROW LEVEL SECURITY;
ALTER TABLE public.motivos_de_perda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.motivos_de_perda FORCE ROW LEVEL SECURITY;
ALTER TABLE public.negocios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.negocios FORCE ROW LEVEL SECURITY;
ALTER TABLE public.itens_do_negocio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.itens_do_negocio FORCE ROW LEVEL SECURITY;
ALTER TABLE public.acontecimentos_de_negocio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.acontecimentos_de_negocio FORCE ROW LEVEL SECURITY;
CREATE POLICY funis_da_empresa_ativa ON public.funis
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY etapas_de_funil_da_empresa_ativa ON public.etapas_de_funil
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY motivos_de_perda_da_empresa_ativa ON public.motivos_de_perda
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
-- Negócios: sem DELETE (nada se apaga de vez).
CREATE POLICY negocios_ler ON public.negocios
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY negocios_criar ON public.negocios
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY negocios_mudar ON public.negocios
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY itens_do_negocio_da_empresa_ativa ON public.itens_do_negocio
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());
-- A linha do tempo só acrescenta.
CREATE POLICY acontecimentos_de_negocio_ler ON public.acontecimentos_de_negocio
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY acontecimentos_de_negocio_acrescentar ON public.acontecimentos_de_negocio
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());

-- Webhooks: os eventos novos entram na lista aceita; o gatilho grava o aviso na mesma transação.
ALTER TABLE public.webhooks DROP CONSTRAINT webhooks_eventos_check;
ALTER TABLE public.webhooks ADD CONSTRAINT webhooks_eventos_check CHECK (
  cardinality(eventos) >= 1 AND (
    (agente_id IS NULL AND eventos <@ ARRAY['tarefa.criada', 'tarefa.atualizada', 'tarefa.concluida',
      'tarefa.comentada', 'contato.criado', 'contato.atualizado', 'aprovacao.pedida', 'aprovacao.respondida',
      'conversa.aberta', 'conversa.mensagem_recebida', 'conversa.passada_para_pessoa', 'conversa.resolvida',
      'negocio.criado', 'negocio.mudou_de_etapa', 'negocio.ganho', 'negocio.perdido']::text[])
    OR (agente_id IS NOT NULL AND eventos <@ ARRAY['agente.tarefa_recebida', 'agente.mencionado',
      'agente.aprovacao_respondida']::text[])));

CREATE FUNCTION public.avisos_de_webhook_do_negocio() RETURNS trigger
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
  DECLARE
    dados jsonb;
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.webhooks w WHERE w.empresa_id = NEW.empresa_id AND w.situacao = 'ligado') THEN
      RETURN NULL;
    END IF;
    dados := jsonb_build_object('tipo', 'negocio', 'id', NEW.id, 'contatoId', NEW.contato_id, 'funilId', NEW.funil_id,
      'etapaId', NEW.etapa_id, 'situacao', NEW.situacao);
    IF TG_OP = 'INSERT' THEN
      PERFORM public.gravar_aviso_de_webhook(NEW.empresa_id, 'negocio.criado', dados);
      RETURN NULL;
    END IF;
    IF NEW.etapa_id IS DISTINCT FROM OLD.etapa_id THEN
      PERFORM public.gravar_aviso_de_webhook(NEW.empresa_id, 'negocio.mudou_de_etapa',
        dados || jsonb_build_object('etapaAnteriorId', OLD.etapa_id));
    END IF;
    IF NEW.situacao = 'ganho' AND OLD.situacao IS DISTINCT FROM 'ganho' THEN
      PERFORM public.gravar_aviso_de_webhook(NEW.empresa_id, 'negocio.ganho', dados);
    ELSIF NEW.situacao = 'perdido' AND OLD.situacao IS DISTINCT FROM 'perdido' THEN
      PERFORM public.gravar_aviso_de_webhook(NEW.empresa_id, 'negocio.perdido',
        dados || jsonb_build_object('motivoDaPerdaId', NEW.motivo_da_perda_id));
    END IF;
    RETURN NULL;
  END
  $$;
COMMENT ON FUNCTION public.avisos_de_webhook_do_negocio() IS 'Avisos de webhook do negócio, só com os ids.';
CREATE TRIGGER avisos_de_webhook_do_negocio AFTER INSERT OR UPDATE OF etapa_id ON public.negocios
  FOR EACH ROW EXECUTE FUNCTION public.avisos_de_webhook_do_negocio();

-- Down Migration

DROP TRIGGER avisos_de_webhook_do_negocio ON public.negocios;
DROP FUNCTION public.avisos_de_webhook_do_negocio();
DELETE FROM public.entregas_de_webhook WHERE evento LIKE 'negocio.%';
UPDATE public.webhooks SET eventos = array(SELECT e FROM unnest(eventos) e WHERE e NOT LIKE 'negocio.%')
  WHERE eventos && ARRAY['negocio.criado', 'negocio.mudou_de_etapa', 'negocio.ganho', 'negocio.perdido']::text[];
DELETE FROM public.webhooks WHERE cardinality(eventos) = 0;
ALTER TABLE public.webhooks DROP CONSTRAINT webhooks_eventos_check;
ALTER TABLE public.webhooks ADD CONSTRAINT webhooks_eventos_check CHECK (
  cardinality(eventos) >= 1 AND (
    (agente_id IS NULL AND eventos <@ ARRAY['tarefa.criada', 'tarefa.atualizada', 'tarefa.concluida',
      'tarefa.comentada', 'contato.criado', 'contato.atualizado', 'aprovacao.pedida', 'aprovacao.respondida',
      'conversa.aberta', 'conversa.mensagem_recebida', 'conversa.passada_para_pessoa', 'conversa.resolvida']::text[])
    OR (agente_id IS NOT NULL AND eventos <@ ARRAY['agente.tarefa_recebida', 'agente.mencionado',
      'agente.aprovacao_respondida']::text[])));
ALTER TABLE public.canais_de_contato DROP CONSTRAINT canais_de_contato_funil;
ALTER TABLE public.canais_de_contato DROP COLUMN funil_para_contato_novo, DROP COLUMN negocio_para_contato_novo;
DROP TABLE public.acontecimentos_de_negocio;
DROP TABLE public.itens_do_negocio;
DROP TABLE public.negocios;
DROP FUNCTION public.situacao_do_negocio();
DROP TABLE public.motivos_de_perda;
DROP TABLE public.etapas_de_funil;
DROP TABLE public.funis;
