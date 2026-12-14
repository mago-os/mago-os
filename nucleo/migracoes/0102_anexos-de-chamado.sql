-- M11-01 (segunda parte): os anexos dos chamados e o acontecimento "anexou" na linha do tempo (decisão 0102).
-- Imagens e PDF, até 25 MB, já conferidos pelo antivírus; o arquivo fica no depósito, como os comprovantes do
-- financeiro. Quem mandou: uma pessoa da equipe, um agente ou o contato (portal, M11-08). Sem DELETE.
-- Explicado em docs/banco/decisoes.md, seção 105.

-- Up Migration

CREATE TABLE public.anexos_de_chamado (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  chamado_id uuid NOT NULL,
  nome text NOT NULL CHECK (length(trim(nome)) BETWEEN 1 AND 200),
  tipo text NOT NULL CHECK (tipo IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  tamanho bigint NOT NULL CHECK (tamanho BETWEEN 1 AND 26214400),
  caminho text NOT NULL CHECK (length(caminho) BETWEEN 1 AND 300),
  enviado_por_pessoa_id uuid,
  enviado_por_agente_id uuid,
  enviado_por_contato_id uuid,
  enviado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT anexos_de_chamado_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT anexos_de_chamado_chamado FOREIGN KEY (empresa_id, chamado_id)
    REFERENCES public.chamados (empresa_id, id),
  CONSTRAINT anexos_de_chamado_pessoa FOREIGN KEY (empresa_id, enviado_por_pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id),
  CONSTRAINT anexos_de_chamado_agente FOREIGN KEY (empresa_id, enviado_por_agente_id)
    REFERENCES public.agentes (empresa_id, id),
  CONSTRAINT anexos_de_chamado_contato FOREIGN KEY (empresa_id, enviado_por_contato_id)
    REFERENCES public.contatos (empresa_id, id),
  CONSTRAINT anexos_de_chamado_um_autor
    CHECK (num_nonnulls(enviado_por_pessoa_id, enviado_por_agente_id, enviado_por_contato_id) <= 1)
);
CREATE INDEX anexos_de_chamado_do_chamado ON public.anexos_de_chamado (empresa_id, chamado_id, enviado_em);
COMMENT ON TABLE public.anexos_de_chamado IS
  'Anexos de cada chamado (M11-01): imagens e PDF. O arquivo fica no depósito, já conferido pelo antivírus.';
COMMENT ON COLUMN public.anexos_de_chamado.id IS '[sistema] Identificador do anexo.';
COMMENT ON COLUMN public.anexos_de_chamado.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.anexos_de_chamado.chamado_id IS '[sistema] Chamado.';
COMMENT ON COLUMN public.anexos_de_chamado.nome IS '[pessoal] Nome do arquivo.';
COMMENT ON COLUMN public.anexos_de_chamado.tipo IS '[sistema] Formato: image/jpeg, image/png, image/webp ou application/pdf.';
COMMENT ON COLUMN public.anexos_de_chamado.tamanho IS '[sistema] Tamanho em bytes (até 25 MB).';
COMMENT ON COLUMN public.anexos_de_chamado.caminho IS '[sistema] Onde o arquivo está no depósito.';
COMMENT ON COLUMN public.anexos_de_chamado.enviado_por_pessoa_id IS '[sistema] Pessoa que anexou.';
COMMENT ON COLUMN public.anexos_de_chamado.enviado_por_agente_id IS '[sistema] Agente que anexou.';
COMMENT ON COLUMN public.anexos_de_chamado.enviado_por_contato_id IS '[sistema] Contato que anexou (pelo portal).';
COMMENT ON COLUMN public.anexos_de_chamado.enviado_em IS '[sistema] Quando foi anexado.';

ALTER TABLE public.anexos_de_chamado ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anexos_de_chamado FORCE ROW LEVEL SECURITY;
CREATE POLICY anexos_de_chamado_ler ON public.anexos_de_chamado
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY anexos_de_chamado_acrescentar ON public.anexos_de_chamado
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());

ALTER TABLE public.acontecimentos_de_chamado DROP CONSTRAINT acontecimentos_de_chamado_tipo_check;
ALTER TABLE public.acontecimentos_de_chamado ADD CONSTRAINT acontecimentos_de_chamado_tipo_check CHECK (
  tipo IN ('criou', 'resposta', 'nota', 'mensagem_do_cliente', 'mudou', 'ligou', 'desligou', 'reabriu', 'fechou_sozinho',
           'anexou'));
COMMENT ON COLUMN public.acontecimentos_de_chamado.tipo IS
  '[sistema] criou, resposta, nota (interna), mensagem_do_cliente, mudou, ligou, desligou, reabriu, fechou_sozinho ou anexou.';

-- Down Migration

DELETE FROM public.acontecimentos_de_chamado WHERE tipo = 'anexou';
ALTER TABLE public.acontecimentos_de_chamado DROP CONSTRAINT acontecimentos_de_chamado_tipo_check;
ALTER TABLE public.acontecimentos_de_chamado ADD CONSTRAINT acontecimentos_de_chamado_tipo_check CHECK (
  tipo IN ('criou', 'resposta', 'nota', 'mensagem_do_cliente', 'mudou', 'ligou', 'desligou', 'reabriu', 'fechou_sozinho'));
COMMENT ON COLUMN public.acontecimentos_de_chamado.tipo IS
  '[sistema] criou, resposta, nota (interna), mensagem_do_cliente, mudou, ligou, desligou, reabriu ou fechou_sozinho.';
DROP TABLE public.anexos_de_chamado;
