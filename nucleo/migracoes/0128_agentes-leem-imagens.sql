-- M12-10 (decisão 0128): os agentes leem imagens.
-- 1. modelos_de_conta_de_ia ganha "lê imagens", marcado pelo administrador (nulo: vale o começo do nome do modelo).
-- 2. arquivos_de_conversa ganha a descrição da foto feita pela IA (para o agente cujo modelo não lê imagens), feita
--    uma vez e apagada junto com o arquivo.
-- 3. mensagens_de_conversa ganha o arquivo da caixa que veio com a mensagem da pessoa (a imagem anexada ao
--    coordenador). arquivos_recebidos ganha a chave (empresa, id) para a referência ficar na mesma empresa.
-- Ver docs/banco/decisoes.md, seção 131.

-- Up Migration

ALTER TABLE public.modelos_de_conta_de_ia ADD COLUMN le_imagens boolean;
COMMENT ON COLUMN public.modelos_de_conta_de_ia.le_imagens IS
  '[empresa] O administrador marcou que o modelo lê (ou não lê) imagens (M12-10). Nulo: vale o começo do nome.';

ALTER TABLE public.arquivos_de_conversa
  ADD COLUMN descricao_da_ia text CHECK (length(descricao_da_ia) BETWEEN 1 AND 2000),
  ADD COLUMN descrita_em timestamptz,
  -- A descrição só existe enquanto o arquivo existe, e sempre com a hora.
  ADD CONSTRAINT arquivos_de_conversa_descricao CHECK (
    (descricao_da_ia IS NULL OR situacao = 'disponivel') AND ((descricao_da_ia IS NULL) = (descrita_em IS NULL))
  );
COMMENT ON COLUMN public.arquivos_de_conversa.descricao_da_ia IS
  '[pessoal] A descrição da foto feita pela IA para o agente cujo modelo não lê imagens (M12-10): dado de fora.';
COMMENT ON COLUMN public.arquivos_de_conversa.descrita_em IS '[sistema] Quando a IA descreveu a foto.';

ALTER TABLE public.arquivos_recebidos
  ADD CONSTRAINT arquivos_recebidos_id_da_empresa UNIQUE (empresa_id, id);

ALTER TABLE public.mensagens_de_conversa
  ADD COLUMN arquivo_recebido_id uuid,
  ADD CONSTRAINT mensagens_de_conversa_arquivo FOREIGN KEY (empresa_id, arquivo_recebido_id)
    REFERENCES public.arquivos_recebidos (empresa_id, id) ON DELETE SET NULL (arquivo_recebido_id);
COMMENT ON COLUMN public.mensagens_de_conversa.arquivo_recebido_id IS
  '[sistema] O arquivo da caixa que veio com a mensagem da pessoa (M12-10): a imagem vai ao modelo na resposta a ela.';

-- Down Migration

ALTER TABLE public.mensagens_de_conversa DROP CONSTRAINT mensagens_de_conversa_arquivo;
ALTER TABLE public.mensagens_de_conversa DROP COLUMN arquivo_recebido_id;
ALTER TABLE public.arquivos_recebidos DROP CONSTRAINT arquivos_recebidos_id_da_empresa;
ALTER TABLE public.arquivos_de_conversa DROP CONSTRAINT arquivos_de_conversa_descricao;
ALTER TABLE public.arquivos_de_conversa DROP COLUMN descrita_em;
ALTER TABLE public.arquivos_de_conversa DROP COLUMN descricao_da_ia;
ALTER TABLE public.modelos_de_conta_de_ia DROP COLUMN le_imagens;
