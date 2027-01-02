-- Up Migration
-- M13-06, segunda parte (decisão 0157, item 10): a visão "E-mails" em Conversas. Explicado em docs/banco/decisoes.md,
-- seção 149.
--
-- 1. rascunhos_de_email: o e-mail que a pessoa começou a escrever (novo, resposta ou encaminhamento) fica guardado, só
--    dela, até enviar ou descartar.
-- 2. mensagens_com_contatos.anexos_encaminhados: no e-mail encaminhado, os arquivos do e-mail original que vão junto
--    (cada mensagem tem um arquivo próprio; o encaminhamento leva os do original sem copiar).

CREATE TABLE public.rascunhos_de_email (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
  pessoa_id uuid NOT NULL,
  canal_id uuid NOT NULL,
  conversa_id uuid,
  modo text NOT NULL CHECK (modo IN ('novo', 'responder', 'responder_a_todos', 'encaminhar')),
  mensagem_id uuid,
  para jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(para) = 'array' AND jsonb_array_length(para) <= 100),
  cc jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(cc) = 'array' AND jsonb_array_length(cc) <= 100),
  assunto text CHECK (length(assunto) <= 300),
  texto text CHECK (length(texto) <= 20000),
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rascunhos_de_email_id_da_empresa UNIQUE (empresa_id, id),
  CONSTRAINT rascunhos_de_email_pessoa FOREIGN KEY (empresa_id, pessoa_id)
    REFERENCES public.vinculos (empresa_id, pessoa_id) ON DELETE CASCADE,
  CONSTRAINT rascunhos_de_email_canal FOREIGN KEY (empresa_id, canal_id)
    REFERENCES public.canais_de_contato (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT rascunhos_de_email_conversa FOREIGN KEY (empresa_id, conversa_id)
    REFERENCES public.conversas_com_contatos (empresa_id, id) ON DELETE CASCADE,
  CONSTRAINT rascunhos_de_email_mensagem FOREIGN KEY (empresa_id, mensagem_id)
    REFERENCES public.mensagens_com_contatos (empresa_id, id) ON DELETE SET NULL (mensagem_id),
  -- O novo não tem troca; a resposta tem. O encaminhamento abre uma troca nova, mas lembra a mensagem de origem.
  CONSTRAINT rascunhos_de_email_troca CHECK ((modo IN ('novo', 'encaminhar')) = (conversa_id IS NULL))
);
-- Um rascunho de resposta por pessoa em cada troca.
CREATE UNIQUE INDEX rascunhos_de_email_um_por_troca ON public.rascunhos_de_email (pessoa_id, conversa_id)
  WHERE conversa_id IS NOT NULL;
CREATE INDEX rascunhos_de_email_da_pessoa ON public.rascunhos_de_email (empresa_id, pessoa_id, atualizado_em DESC);
COMMENT ON TABLE public.rascunhos_de_email IS
  'O e-mail que uma pessoa começou a escrever na visão E-mails (M13-06): novo, resposta ou encaminhamento. Só ela vê; sai ao enviar ou descartar.';
COMMENT ON COLUMN public.rascunhos_de_email.id IS '[sistema] Identificador.';
COMMENT ON COLUMN public.rascunhos_de_email.empresa_id IS '[sistema] Empresa do canal.';
COMMENT ON COLUMN public.rascunhos_de_email.pessoa_id IS '[sistema] Quem está escrevendo (só ela vê o rascunho).';
COMMENT ON COLUMN public.rascunhos_de_email.canal_id IS '[sistema] O canal de e-mail por onde vai sair.';
COMMENT ON COLUMN public.rascunhos_de_email.conversa_id IS '[sistema] Na resposta: a troca respondida.';
COMMENT ON COLUMN public.rascunhos_de_email.modo IS '[sistema] novo, responder, responder_a_todos ou encaminhar.';
COMMENT ON COLUMN public.rascunhos_de_email.mensagem_id IS
  '[sistema] A mensagem respondida ou encaminhada (no encaminhamento, os anexos dela vão junto).';
COMMENT ON COLUMN public.rascunhos_de_email.para IS '[pessoal] Os destinatários (endereço e nome).';
COMMENT ON COLUMN public.rascunhos_de_email.cc IS '[pessoal] Os destinatários em cópia.';
COMMENT ON COLUMN public.rascunhos_de_email.assunto IS '[pessoal] O assunto.';
COMMENT ON COLUMN public.rascunhos_de_email.texto IS '[pessoal] O texto escrito até agora.';
COMMENT ON COLUMN public.rascunhos_de_email.criado_em IS '[sistema] Quando começou.';
COMMENT ON COLUMN public.rascunhos_de_email.atualizado_em IS '[sistema] A última vez que foi guardado.';
ALTER TABLE public.rascunhos_de_email ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rascunhos_de_email FORCE ROW LEVEL SECURITY;
CREATE POLICY rascunhos_de_email_da_empresa_ativa ON public.rascunhos_de_email
  FOR ALL TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

ALTER TABLE public.mensagens_com_contatos
  ADD COLUMN anexos_encaminhados uuid[] CHECK (cardinality(anexos_encaminhados) BETWEEN 1 AND 20);
COMMENT ON COLUMN public.mensagens_com_contatos.anexos_encaminhados IS
  '[sistema] No e-mail encaminhado (M13-06): os arquivos do e-mail original que vão junto (os que ainda estiverem disponíveis).';

-- Down Migration
ALTER TABLE public.mensagens_com_contatos DROP COLUMN anexos_encaminhados;
DROP TABLE public.rascunhos_de_email;
