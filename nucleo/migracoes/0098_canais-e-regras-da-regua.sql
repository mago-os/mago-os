-- M10-14: canais da cobrança e regras próprias da régua (decisão 0097).
-- 1. regras_da_cobranca: uma linha por empresa, com os canais da cobrança (WhatsApp e e-mail), o horário de silêncio,
--    os dias da semana em que a régua pode mandar e o limite de lembretes por contato por semana. Sem linha, valem os
--    valores iniciais (todos os canais, silêncio das 20h às 8h, sem domingo, 7 por semana), sem ligação com vendas.
-- 2. Os canais próprios do funil (funis.canais_da_cobranca), do contrato (contratos_financeiros.canais_da_cobranca) e
--    do passo da régua (passos_de_regua.canais); nulos, vale o de cima (passo, contrato, funil, empresa).
-- 3. envios_de_regua: o e-mail do lembrete (email_id) e o canal que ficou de fora, com o motivo (de_fora).
-- 4. emails_aos_contatos: o lembrete da régua por e-mail (tipo lembrete_da_regua, com o assunto e o texto prontos).
-- Explicado em docs/banco/decisoes.md, seção 101.

-- Up Migration

CREATE TABLE public.regras_da_cobranca (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas (id) ON DELETE CASCADE,
  canais text[] NOT NULL DEFAULT '{whatsapp,email}'
    CHECK (cardinality(canais) BETWEEN 1 AND 2 AND canais <@ '{whatsapp,email}'::text[]),
  silencio_inicio time NOT NULL DEFAULT '20:00',
  silencio_fim time NOT NULL DEFAULT '08:00',
  dias_da_semana smallint[] NOT NULL DEFAULT '{1,2,3,4,5,6}'
    CHECK (cardinality(dias_da_semana) BETWEEN 1 AND 7 AND dias_da_semana <@ '{0,1,2,3,4,5,6}'::smallint[]),
  limite_por_semana smallint NOT NULL DEFAULT 7 CHECK (limite_por_semana BETWEEN 1 AND 30),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.regras_da_cobranca IS
  'As regras da cobrança de cada empresa (canais, silêncio, dias e limite da régua), separadas das de vendas.';
COMMENT ON COLUMN public.regras_da_cobranca.empresa_id IS '[sistema] Empresa.';
COMMENT ON COLUMN public.regras_da_cobranca.canais IS '[empresa] Os canais em que a cobrança vai ao cliente: whatsapp (a conversa) e email.';
COMMENT ON COLUMN public.regras_da_cobranca.silencio_inicio IS '[empresa] Começo do silêncio da régua (no fuso da empresa).';
COMMENT ON COLUMN public.regras_da_cobranca.silencio_fim IS '[empresa] Fim do silêncio da régua (no fuso da empresa).';
COMMENT ON COLUMN public.regras_da_cobranca.dias_da_semana IS '[empresa] Os dias em que a régua pode mandar (0 domingo a 6 sábado).';
COMMENT ON COLUMN public.regras_da_cobranca.limite_por_semana IS '[empresa] Lembretes da régua por contato em 7 dias (as cadências de vendas contam à parte).';
COMMENT ON COLUMN public.regras_da_cobranca.atualizado_em IS '[sistema] Última mudança.';
ALTER TABLE public.regras_da_cobranca ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.regras_da_cobranca FORCE ROW LEVEL SECURITY;
-- Sem DELETE: voltar aos valores iniciais é salvar de novo.
CREATE POLICY regras_da_cobranca_ler ON public.regras_da_cobranca
  FOR SELECT TO mago_app USING (empresa_id = public.empresa_ativa());
CREATE POLICY regras_da_cobranca_criar ON public.regras_da_cobranca
  FOR INSERT TO mago_app WITH CHECK (empresa_id = public.empresa_ativa());
CREATE POLICY regras_da_cobranca_mudar ON public.regras_da_cobranca
  FOR UPDATE TO mago_app USING (empresa_id = public.empresa_ativa()) WITH CHECK (empresa_id = public.empresa_ativa());

ALTER TABLE public.funis
  ADD COLUMN canais_da_cobranca text[]
    CHECK (canais_da_cobranca IS NULL OR (cardinality(canais_da_cobranca) BETWEEN 1 AND 2
      AND canais_da_cobranca <@ '{whatsapp,email}'::text[]));
COMMENT ON COLUMN public.funis.canais_da_cobranca IS '[empresa] Os canais da cobrança das vendas deste funil (nulo: os da empresa).';
ALTER TABLE public.contratos_financeiros
  ADD COLUMN canais_da_cobranca text[]
    CHECK (canais_da_cobranca IS NULL OR (cardinality(canais_da_cobranca) BETWEEN 1 AND 2
      AND canais_da_cobranca <@ '{whatsapp,email}'::text[]));
COMMENT ON COLUMN public.contratos_financeiros.canais_da_cobranca IS '[empresa] Os canais da cobrança deste contrato (nulo: os do funil do negócio, ou os da empresa).';
ALTER TABLE public.passos_de_regua
  ADD COLUMN canais text[]
    CHECK (canais IS NULL OR (cardinality(canais) BETWEEN 1 AND 2 AND canais <@ '{whatsapp,email}'::text[]));
COMMENT ON COLUMN public.passos_de_regua.canais IS '[empresa] Os canais deste passo (nulo: os da cobrança).';

-- O lembrete da régua por e-mail entra na mesma fila dos e-mails ao cliente (M10-13).
ALTER TABLE public.emails_aos_contatos
  ADD CONSTRAINT emails_aos_contatos_id_da_empresa UNIQUE (empresa_id, id),
  ADD COLUMN assunto text CHECK (assunto IS NULL OR length(assunto) BETWEEN 1 AND 200),
  ADD COLUMN texto text CHECK (texto IS NULL OR length(texto) BETWEEN 1 AND 4000),
  DROP CONSTRAINT emails_aos_contatos_tipo_check,
  ADD CONSTRAINT emails_aos_contatos_tipo_check CHECK (tipo IN ('venda_fechada', 'fatura_do_periodo', 'lembrete_da_regua')),
  DROP CONSTRAINT emails_aos_contatos_de_onde,
  ADD CONSTRAINT emails_aos_contatos_de_onde CHECK (
    (tipo = 'venda_fechada' AND proposta_id IS NOT NULL) OR (tipo = 'fatura_do_periodo' AND contrato_id IS NOT NULL)
    OR (tipo = 'lembrete_da_regua' AND assunto IS NOT NULL AND texto IS NOT NULL)
    OR situacao <> 'pendente'
  );
COMMENT ON COLUMN public.emails_aos_contatos.assunto IS '[empresa] O assunto do lembrete da régua.';
COMMENT ON COLUMN public.emails_aos_contatos.texto IS '[pessoal] O texto do lembrete da régua, pronto (com o nome do contato).';
COMMENT ON COLUMN public.emails_aos_contatos.tipo IS '[empresa] venda_fechada (no aceite), fatura_do_periodo (no período do contrato) ou lembrete_da_regua.';

ALTER TABLE public.envios_de_regua
  ADD COLUMN email_id uuid,
  ADD COLUMN de_fora text CHECK (de_fora IS NULL OR length(de_fora) <= 300),
  ADD CONSTRAINT envios_de_regua_email FOREIGN KEY (empresa_id, email_id)
    REFERENCES public.emails_aos_contatos (empresa_id, id) ON DELETE SET NULL (email_id),
  DROP CONSTRAINT envios_de_regua_pulado_sem_mensagem,
  ADD CONSTRAINT envios_de_regua_pulado_sem_mensagem
    CHECK (NOT pulado OR (mensagem_id IS NULL AND execucao_id IS NULL AND email_id IS NULL));
COMMENT ON COLUMN public.envios_de_regua.email_id IS '[sistema] O e-mail do lembrete.';
COMMENT ON COLUMN public.envios_de_regua.de_fora IS '[sistema] O canal que ficou de fora neste lembrete e o motivo.';

-- Down Migration

ALTER TABLE public.envios_de_regua
  DROP CONSTRAINT envios_de_regua_pulado_sem_mensagem,
  ADD CONSTRAINT envios_de_regua_pulado_sem_mensagem CHECK (NOT pulado OR (mensagem_id IS NULL AND execucao_id IS NULL)),
  DROP CONSTRAINT envios_de_regua_email,
  DROP COLUMN de_fora,
  DROP COLUMN email_id;
DELETE FROM public.emails_aos_contatos WHERE tipo = 'lembrete_da_regua';
ALTER TABLE public.emails_aos_contatos
  DROP CONSTRAINT emails_aos_contatos_de_onde,
  ADD CONSTRAINT emails_aos_contatos_de_onde CHECK (
    (tipo = 'venda_fechada' AND proposta_id IS NOT NULL) OR (tipo = 'fatura_do_periodo' AND contrato_id IS NOT NULL)
    OR situacao <> 'pendente'
  ),
  DROP CONSTRAINT emails_aos_contatos_tipo_check,
  ADD CONSTRAINT emails_aos_contatos_tipo_check CHECK (tipo IN ('venda_fechada', 'fatura_do_periodo')),
  DROP COLUMN texto,
  DROP COLUMN assunto,
  DROP CONSTRAINT emails_aos_contatos_id_da_empresa;
COMMENT ON COLUMN public.emails_aos_contatos.tipo IS '[empresa] venda_fechada (no aceite) ou fatura_do_periodo (no período do contrato).';
ALTER TABLE public.passos_de_regua DROP COLUMN canais;
ALTER TABLE public.contratos_financeiros DROP COLUMN canais_da_cobranca;
ALTER TABLE public.funis DROP COLUMN canais_da_cobranca;
DROP TABLE public.regras_da_cobranca;
