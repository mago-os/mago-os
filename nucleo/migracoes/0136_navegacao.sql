-- M12-17 (decisão 0135): a navegação pelo coordenador.
-- 1. mensagens_de_conversa ganha destino: o lugar que o agente abriu (caminho interno e o nome). A tela muda sozinha
--    no pedido do momento ou mostra o cartão "Abrir"; no WhatsApp e no Telegram, o link vai junto do texto.
-- 2. rascunhos_de_formulario: os campos que o agente sugeriu para um formulário de cadastro, presos a quem pediu e
--    válidos por 1 hora. Nada é salvo: a tela abre o formulário preenchido e só salva no toque em Salvar.
-- Ver docs/banco/decisoes.md, seção 139.

-- Up Migration

ALTER TABLE public.mensagens_de_conversa ADD COLUMN destino jsonb
  CHECK (destino IS NULL OR (jsonb_typeof(destino) = 'object' AND octet_length(destino::text) <= 1000
    AND (destino ->> 'caminho') ~ '^/[^/\s\\][^\s\\]*$|^/$'));
COMMENT ON COLUMN public.mensagens_de_conversa.destino IS
  '[sistema] O lugar do Mago OS que o agente abriu na resposta (M12-17): o caminho interno e o nome.';

CREATE TABLE public.rascunhos_de_formulario (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  pessoa_id uuid NOT NULL,
  agente_id uuid NOT NULL,
  execucao_id uuid,
  formulario text NOT NULL
    CHECK (formulario IN ('tarefa', 'contato', 'negocio', 'conta_a_pagar', 'conta_a_receber')),
  campos jsonb NOT NULL CHECK (jsonb_typeof(campos) = 'object' AND octet_length(campos::text) <= 10000),
  criado_em timestamptz NOT NULL DEFAULT now(),
  vence_em timestamptz NOT NULL DEFAULT now() + interval '1 hour',
  CONSTRAINT rascunhos_de_formulario_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT rascunhos_de_formulario_da_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE,
  CONSTRAINT rascunhos_de_formulario_do_agente FOREIGN KEY (empresa_id, agente_id)
    REFERENCES public.agentes (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT rascunhos_de_formulario_da_execucao FOREIGN KEY (empresa_id, execucao_id)
    REFERENCES public.execucoes_de_agente (empresa_id, id) ON DELETE SET NULL (execucao_id)
);
CREATE INDEX rascunhos_de_formulario_vencidos ON public.rascunhos_de_formulario (vence_em);
COMMENT ON TABLE public.rascunhos_de_formulario IS
  'Campos que o agente sugeriu para um formulário de cadastro (M12-17): só quem pediu abre, por 1 hora, e nada é salvo sem o toque da pessoa.';
COMMENT ON COLUMN public.rascunhos_de_formulario.id IS '[sistema] Identificador do rascunho (vai no endereço da tela).';
COMMENT ON COLUMN public.rascunhos_de_formulario.empresa_id IS '[sistema] A empresa.';
COMMENT ON COLUMN public.rascunhos_de_formulario.pessoa_id IS '[sistema] Quem pediu: só ela abre o rascunho.';
COMMENT ON COLUMN public.rascunhos_de_formulario.agente_id IS '[sistema] O agente que preencheu.';
COMMENT ON COLUMN public.rascunhos_de_formulario.execucao_id IS '[sistema] A execução do agente que preencheu.';
COMMENT ON COLUMN public.rascunhos_de_formulario.formulario IS
  '[sistema] Qual formulário: tarefa, contato, negocio, conta_a_pagar ou conta_a_receber.';
COMMENT ON COLUMN public.rascunhos_de_formulario.campos IS
  '[pessoal] Os campos sugeridos (título, nome, e-mail, telefone, valor, vencimento...), para a pessoa conferir.';
COMMENT ON COLUMN public.rascunhos_de_formulario.criado_em IS '[sistema] Quando o agente preencheu.';
COMMENT ON COLUMN public.rascunhos_de_formulario.vence_em IS '[sistema] Até quando abre (1 hora); depois é apagado.';

ALTER TABLE public.rascunhos_de_formulario ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rascunhos_de_formulario FORCE ROW LEVEL SECURITY;
CREATE POLICY rascunhos_de_formulario_da_empresa ON public.rascunhos_de_formulario FOR ALL TO mago_app
  USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

-- Down Migration

DROP TABLE public.rascunhos_de_formulario;
ALTER TABLE public.mensagens_de_conversa DROP COLUMN destino;
