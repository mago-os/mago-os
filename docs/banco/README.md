# Banco de dados

> Gerado sozinho por `pnpm banco:documentar` a partir das migrações (`nucleo/migracoes`). Não edite à mão:
> mude a migração e gere de novo. O porquê das escolhas está em [decisoes.md](decisoes.md).

## Diagrama

```mermaid
erDiagram
  aceites_de_proposta {
    uuid proposta_id PK
    uuid empresa_id FK
    uuid confirmacao_id
    text nome
    timestamp_with_time_zone aceito_em
    text ip
    text aparelho
    text pdf_sha256
    text comprovante_caminho
    text comprovante_sha256
  }
  acessos_ao_portal {
    uuid id PK
    uuid empresa_id FK
    uuid contato_id
    text situacao
    boolean ve_tudo_da_organizacao
    text origem
    uuid criado_por
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone convidado_em
    timestamp_with_time_zone ultimo_acesso_em
    uuid tirado_por
    timestamp_with_time_zone tirado_em
  }
  acontecimentos_de_chamado {
    uuid id PK
    uuid empresa_id FK
    uuid chamado_id
    text tipo
    uuid contato_id
    uuid pessoa_id
    uuid agente_id
    text texto
    jsonb detalhes
    timestamp_with_time_zone criado_em
  }
  acontecimentos_de_negocio {
    uuid id PK
    uuid empresa_id FK
    uuid negocio_id
    text tipo
    uuid pessoa_id
    uuid agente_id
    uuid de_etapa_id
    uuid para_etapa_id
    jsonb detalhes
    timestamp_with_time_zone criado_em
  }
  acontecimentos_de_tarefa {
    uuid id PK
    uuid empresa_id FK
    uuid tarefa_id
    uuid autor_pessoa_id
    uuid autor_agente_id
    text tipo
    jsonb detalhes
    timestamp_with_time_zone criado_em
  }
  agenda_da_empresa {
    uuid empresa_id PK
    jsonb expediente_padrao
    smallint nacionais_ate
    timestamp_with_time_zone atualizada_em
    jsonb lembretes_ao_contato
  }
  agendas_ligadas {
    uuid id PK
    uuid empresa_id FK
    uuid conexao_id
    uuid pessoa_id
    text id_no_google
    text nome
    text cor
    text fuso
    text modo
    boolean principal
    boolean pode_escrever
    text ponto_da_leitura
    timestamp_with_time_zone proxima_em
    timestamp_with_time_zone sincronizada_em
    text erro
    timestamp_with_time_zone ligada_em
  }
  agentes {
    uuid id PK
    uuid empresa_id FK
    text nome
    text descricao
    text tipo
    text onde_roda
    uuid responsavel_id
    text situacao
    integer minutos_sem_sinal
    timestamp_with_time_zone ultimo_sinal_em
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    timestamp_with_time_zone desligado_em
    uuid modelo_principal_conta_id
    text modelo_principal
    uuid modelo_reserva_conta_id
    text modelo_reserva
    text papel
    text especialidade
    uuid responde_a_id
    integer limite_de_rodadas
    integer limite_de_minutos
    text canais
    text modelo_pronto
    text copia_do_modelo
    boolean prova_semanal
    text lista_de_ferramentas
    integer leituras_por_hora
    integer leituras_por_hora_temporario
    timestamp_with_time_zone leituras_temporario_ate
    text pausado_por_limite
    timestamp_with_time_zone pausado_por_limite_em
    uuid pausado_pela_chave_id
    jsonb voz
  }
  agentes_da_parada {
    uuid empresa_id PK
    uuid parada_id PK
    uuid agente_id PK
    timestamp_with_time_zone retomado_em
    uuid retomado_por
  }
  ajustes_de_permissao {
    uuid id PK
    uuid empresa_id FK
    uuid vinculo_id FK
    text modulo
    text acao
    text alcance
    uuid feito_por FK
    timestamp_with_time_zone feito_em
  }
  alertas_de_evento {
    uuid empresa_id FK
    uuid evento_id PK
    uuid pessoa_id PK
    timestamp_with_time_zone inicio_da_ocorrencia PK
    integer minutos PK
    timestamp_with_time_zone enviado_em
  }
  anexos {
    uuid id PK
    uuid empresa_id FK
    uuid tarefa_id
    uuid comentario_id
    text nome
    text tipo
    bigint tamanho
    text situacao
    text caminho
    uuid enviado_por_pessoa_id
    uuid enviado_por_agente_id
    timestamp_with_time_zone enviado_em
    timestamp_with_time_zone verificado_em
    text achado_do_antivirus
    text descricao
    text canal
    uuid descrito_por_pessoa_id
  }
  anexos_de_chamado {
    uuid id PK
    uuid empresa_id FK
    uuid chamado_id
    text nome
    text tipo
    bigint tamanho
    text caminho
    uuid enviado_por_pessoa_id
    uuid enviado_por_agente_id
    uuid enviado_por_contato_id
    timestamp_with_time_zone enviado_em
  }
  apps_das_integracoes {
    uuid id PK
    uuid empresa_id FK
    text provedor
    text cliente_id
    bytea segredo_cifrado
    uuid guardado_por
    timestamp_with_time_zone guardado_em
  }
  aprendizados_de_perda {
    uuid motivo_id PK
    uuid empresa_id FK
    uuid memoria_id
    integer negocios
    timestamp_with_time_zone criado_em
  }
  aprovacoes {
    uuid id PK
    uuid empresa_id FK
    uuid agente_id
    uuid execucao_id
    uuid pedido_por
    text acao
    uuid tarefa_id
    jsonb parametros
    text resumo
    text motivo
    text conferencia
    text situacao
    uuid decidida_por
    timestamp_with_time_zone decidida_em
    text observacao
    jsonb resultado
    boolean editada
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone vence_em
    boolean por_texto_de_outros
    uuid conversa_id
    timestamp_with_time_zone na_conversa_ate
  }
  aprovacoes_no_telegram {
    uuid empresa_id PK
    uuid aprovacao_id PK
    uuid pessoa_id PK
    bigint chat_id
    bigint mensagem_id
    text conferencia
    timestamp_with_time_zone enviada_em
    timestamp_with_time_zone atualizada_em
  }
  aprovacoes_no_whatsapp {
    uuid empresa_id PK
    uuid aprovacao_id PK
    uuid pessoa_id PK
    text mensagem_id
    text conferencia
    timestamp_with_time_zone enviada_em
    timestamp_with_time_zone atualizada_em
  }
  areas_do_vinculo {
    uuid empresa_id FK
    uuid vinculo_id PK
    text area PK
    text papel
    timestamp_with_time_zone criada_em
  }
  arquivos_de_conversa {
    uuid id PK
    uuid empresa_id FK
    uuid mensagem_id
    text nome
    text tipo
    bigint tamanho
    text situacao
    text caminho
    text achado_do_antivirus
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone apagar_em
    integer segundos
    text descricao_da_ia
    timestamp_with_time_zone descrita_em
    text texto_do_pdf
    timestamp_with_time_zone texto_tirado_em
  }
  arquivos_para_apagar {
    uuid id PK
    uuid empresa_id FK
    text caminho
    timestamp_with_time_zone desde
  }
  arquivos_recebidos {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    text nome
    text tipo
    bigint tamanho
    text id_no_canal
    text situacao
    uuid anexo_id
    timestamp_with_time_zone recebido_em
    timestamp_with_time_zone vence_em
    timestamp_with_time_zone antivirus_conferido_em
    text canal
    text caminho
  }
  artigos_de_ajuda {
    uuid id PK
    uuid empresa_id FK
    uuid categoria_id
    text tipo
    text titulo
    text texto
    text situacao
    integer ordem
    uuid escrito_por
    uuid escrito_por_agente_id
    uuid sugerido_do_chamado_id
    uuid publicado_por
    timestamp_with_time_zone publicado_em
    integer leituras
    integer ajudou
    integer nao_ajudou
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
  }
  assinaturas_de_push {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    uuid aparelho_id FK
    text endpoint
    text p256dh
    text auth
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone ultimo_envio_em
  }
  ausencias {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    date de
    date ate
    text motivo
    uuid criada_por
    timestamp_with_time_zone criada_em
  }
  avaliacoes_de_resposta {
    uuid id PK
    uuid empresa_id FK
    uuid agente_id
    text alvo_tipo
    uuid alvo_id
    text nota
    text correcao
    text virou
    uuid exemplo_id
    uuid memoria_id
    uuid avaliada_por
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
  }
  avisos {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    text tipo
    text texto
    text link
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone lido_em
    uuid tarefa_id
    boolean push_pendente
    boolean telegram_pendente
    boolean whatsapp_pendente
  }
  avisos_de_gasto {
    uuid empresa_id PK
    text alvo PK
    text mes PK
    integer nivel PK
    timestamp_with_time_zone mandado_em
  }
  avisos_de_pagamento {
    uuid id PK
    uuid empresa_id FK
    uuid conta_de_pagamentos_id
    text id_do_evento
    text evento
    text cobranca_no_gateway
    jsonb corpo
    text situacao
    text erro
    integer vezes
    timestamp_with_time_zone recebido_em
    timestamp_with_time_zone ultima_vez_em
    timestamp_with_time_zone processado_em
    uuid lancamento_id
  }
  baixas_financeiras {
    uuid id PK
    uuid empresa_id FK
    uuid lancamento_id
    date pago_em
    uuid conta_id
    bigint valor_pago_centavos
    bigint juros_centavos
    bigint multa_centavos
    bigint desconto_centavos
    uuid feita_por
    timestamp_with_time_zone feita_em
    timestamp_with_time_zone estornada_em
    uuid estornada_por
    text motivo_do_estorno
    uuid aviso_de_pagamento_id
    uuid feita_por_agente_id
  }
  cadencias {
    uuid id PK
    uuid empresa_id FK
    text nome
    boolean ativa
    uuid criada_por
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
  }
  canais_de_contato {
    uuid id PK
    uuid empresa_id FK
    text nome
    text provedor
    text situacao
    text identificador
    text area
    uuid agente_id
    jsonb configuracao
    uuid criado_por
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    integer limite_por_minuto
    integer limite_por_hora
    timestamp_with_time_zone segurando_avisado_em
    text modo
    text instrucoes
    jsonb horario
    text mensagem_fora_do_horario
    integer limite_de_autonomia
    integer sugestoes_sem_edicao
    timestamp_with_time_zone autonomia_avisada_em
    text[] assuntos_para_pessoas
    integer prazo_para_assumir
    text mensagem_de_passagem
    boolean sugerir_com_pessoa
    text chave_publica
    text[] dominios
    text cor
    text posicao
    text boas_vindas
    text politica_url
    uuid whatsapp_canal_id
    text finalidade
    jsonb nomes_no_balao
    jsonb assinatura_no_whatsapp
    boolean negocio_para_contato_novo
    uuid funil_para_contato_novo
    boolean time_proprio
    boolean venda_sem_humano
    bigint valor_maximo_sem_humano_centavos
    text condicoes_sem_humano
    uuid[] resumo_sem_humano_para
    boolean abre_chamado
    uuid categoria_do_chamado_id
    uuid fila_do_chamado_id
    boolean mostrar_central
    text respostas_do_agente
    text idioma_padrao
    boolean responder_no_idioma_do_cliente
    uuid conexao_id
    boolean principal_da_caixa
    boolean so_da_area
    text assinatura_do_email
  }
  canais_do_google {
    uuid id PK
    uuid empresa_id FK
    uuid agenda_id
    text id_do_recurso
    text segredo_hash
    timestamp_with_time_zone vence_em
    timestamp_with_time_zone criado_em
  }
  casos_de_prova {
    uuid id PK
    uuid empresa_id FK
    uuid agente_id
    text pergunta
    text resposta_de_referencia
    text precisa_ter
    text nao_pode_ter
    text origem
    uuid conversa_de_teste_id
    uuid criado_por
    timestamp_with_time_zone criado_em
  }
  categorias_da_ajuda {
    uuid id PK
    uuid empresa_id FK
    text nome
    text descricao
    integer ordem
    timestamp_with_time_zone criada_em
  }
  categorias_de_chamado {
    uuid id PK
    uuid empresa_id FK
    text nome
    uuid pai_id
    uuid fila_id
    text prioridade_padrao
    boolean ativa
    timestamp_with_time_zone criada_em
  }
  categorias_financeiras {
    uuid id PK
    uuid empresa_id FK
    text tipo
    text nome
    text codigo
    uuid categoria_pai_id
    smallint nivel
    integer ordem
    text situacao
    uuid criado_por
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
  }
  centrais_de_ajuda {
    uuid empresa_id PK
    text endereco
    boolean ligada
    text titulo
    text boas_vindas
    text cor
    uuid categoria_do_chamado_id
    uuid fila_do_chamado_id
    uuid atualizada_por
    timestamp_with_time_zone atualizada_em
  }
  centros_de_custo {
    uuid id PK
    uuid empresa_id FK
    text nome
    text codigo
    uuid projeto_id
    uuid contato_id
    text situacao
    uuid criado_por
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
  }
  chamados {
    uuid id PK
    uuid empresa_id FK
    integer numero
    text titulo
    text descricao
    uuid contato_id
    uuid organizacao_id
    text prioridade
    text situacao
    uuid responsavel_pessoa_id
    uuid agente_id
    text origem
    uuid negocio_id
    uuid projeto_id
    uuid contrato_id
    uuid lancamento_id
    uuid chamado_anterior_id
    uuid criado_por
    uuid criado_por_agente_id
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    timestamp_with_time_zone primeira_resposta_em
    timestamp_with_time_zone resolvido_em
    timestamp_with_time_zone fechado_em
    uuid categoria_id
    uuid fila_id
    boolean na_fila
    integer minutos_para_responder
    integer minutos_para_resolver
    integer minutos_contados
    timestamp_with_time_zone contando_desde
    timestamp_with_time_zone responder_ate
    timestamp_with_time_zone avisar_resposta_em
    timestamp_with_time_zone resolver_ate
    timestamp_with_time_zone avisar_solucao_em
    boolean avisou_resposta_perto
    boolean avisou_solucao_perto
    boolean estourou_resposta
    boolean estourou_solucao
    boolean avisou_resposta_estourada
    boolean avisou_solucao_estourada
    uuid juntado_em_id
    uuid dividido_de_id
    text triagem
    uuid pessoa_solicitante_id FK
    uuid empresa_de_origem_id FK
    jsonb contexto_do_pedido
  }
  chaves_de_agente {
    uuid id PK
    uuid empresa_id FK
    uuid agente_id
    text nome
    text prefixo
    text resumo
    uuid criada_por
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone valida_ate
    timestamp_with_time_zone ultimo_uso_em
    timestamp_with_time_zone revogada_em
    uuid revogada_por
  }
  chaves_de_api {
    uuid id PK
    uuid empresa_id FK
    text nome
    text prefixo
    text resumo
    uuid pessoa_id
    jsonb escopo
    cidr[] ips
    timestamp_with_time_zone valida_ate
    uuid criada_por
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone ultimo_uso_em
    timestamp_with_time_zone revogada_em
    uuid revogada_por
    uuid trocada_por_id
    timestamp_with_time_zone avisou_vencimento_em
    timestamp_with_time_zone removida_em
  }
  chaves_de_dados {
    uuid empresa_id PK
    integer versao_da_mestra
    bytea chave_cifrada
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
  }
  clientes_no_gateway {
    uuid empresa_id FK
    uuid conta_de_pagamentos_id PK
    uuid contato_id PK
    text cliente_no_gateway
    timestamp_with_time_zone criado_em
  }
  cobrancas {
    uuid id PK
    uuid empresa_id FK
    uuid conta_de_pagamentos_id
    uuid lancamento_id
    uuid contato_id
    text cobranca_no_gateway
    text forma
    bigint valor_centavos
    text moeda
    date vencimento
    text situacao
    text link
    text boleto
    uuid substitui_id
    uuid criada_por_pessoa_id
    uuid criada_por_agente_id
    timestamp_with_time_zone vista_em
    date paga_em
    timestamp_with_time_zone cancelada_em
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
    uuid link_de_pagamento_id
    timestamp_with_time_zone enviada_em
    uuid enviada_por
  }
  codigos_do_portal {
    uuid id PK
    uuid empresa_id FK
    uuid acesso_id
    text finalidade
    text meio
    text destino
    text segredo_hash
    text dado
    uuid sessao_id
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone vale_ate
    timestamp_with_time_zone usado_em
    smallint tentativas
    text ip
    text aparelho
  }
  codigos_do_telegram {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id FK
    text resumo
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone vence_em
    timestamp_with_time_zone usado_em
  }
  codigos_do_whatsapp {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id FK
    text resumo
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone vence_em
    timestamp_with_time_zone usado_em
    uuid canal_id
  }
  codigos_para_o_whatsapp {
    uuid id PK
    uuid empresa_id FK
    uuid visitante_id
    uuid whatsapp_canal_id
    text codigo
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone vence_em
    timestamp_with_time_zone usado_em
  }
  comentarios_com_o_cliente {
    uuid id PK
    uuid empresa_id FK
    uuid tarefa_id
    uuid autor_pessoa_id
    uuid autor_contato_id
    text texto
    timestamp_with_time_zone criado_em
  }
  comentarios_de_tarefa {
    uuid id PK
    uuid empresa_id FK
    uuid tarefa_id
    uuid autor_pessoa_id
    uuid autor_agente_id
    text texto
    timestamp_with_time_zone criado_em
    text tipo
    timestamp_with_time_zone editado_em
    timestamp_with_time_zone apagado_em
  }
  comprovantes_financeiros {
    uuid id PK
    uuid empresa_id FK
    uuid lancamento_id
    text nome
    text tipo
    bigint tamanho
    text caminho
    uuid enviado_por_pessoa_id
    uuid enviado_por_agente_id
    timestamp_with_time_zone enviado_em
  }
  conexoes {
    uuid id PK
    uuid empresa_id FK
    text provedor
    text tipo
    uuid dona_id
    uuid responsavel_id
    uuid conectada_por
    text forma
    text via
    text conta
    text[] permissoes
    jsonb configuracao
    bytea segredo_cifrado
    text estado
    text ultimo_erro
    integer falhas_seguidas
    timestamp_with_time_zone fora_desde
    timestamp_with_time_zone avisada_em
    timestamp_with_time_zone testada_em
    timestamp_with_time_zone proximo_teste_em
    uuid saida_de
    timestamp_with_time_zone conectada_em
    timestamp_with_time_zone atualizada_em
    timestamp_with_time_zone desligada_em
    uuid desligada_por
  }
  configuracoes_de_voz {
    uuid empresa_id PK
    text tempo_real
    text[] perfis
    uuid[] pessoas
    text voz
    integer limite_mensal
    date avisou_no_mes
    uuid atualizada_por FK
    timestamp_with_time_zone atualizada_em
    text personagem
    boolean pessoas_escolhem_personagem
    boolean pessoas_escolhem_nome
  }
  configuracoes_do_atendimento {
    uuid empresa_id PK
    smallint dias_para_fechar
    timestamp_with_time_zone atualizado_em
    jsonb horario
    smallint percentual_do_aviso
    uuid agente_de_suporte_id
    timestamp_with_time_zone pesquisa_do_chamado_desde
    timestamp_with_time_zone pesquisa_da_entrega_desde
    timestamp_with_time_zone pesquisa_da_conversa_desde
    smallint minutos_antes_da_pesquisa
    smallint dias_entre_pesquisas
  }
  confirmacoes_de_identidade {
    uuid id PK
    uuid empresa_id FK
    uuid proposta_id
    text meio
    text destino
    text nome_informado
    text codigo_hash
    timestamp_with_time_zone enviado_em
    timestamp_with_time_zone vale_ate
    smallint tentativas
    timestamp_with_time_zone confirmado_em
    text ip
    text aparelho
    text pdf_sha256
  }
  confirmacoes_de_voz {
    uuid id PK
    uuid empresa_id FK
    uuid conversa_id
    uuid pessoa_id
    uuid agente_id
    uuid execucao_id
    text ferramenta
    jsonb parametros
    text conferencia
    text resumo
    text situacao
    text observacao
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone vence_em
    timestamp_with_time_zone decidida_em
  }
  consumo_de_ia {
    uuid id PK
    uuid empresa_id FK
    uuid execucao_id
    uuid agente_id
    uuid conta_id
    text modelo
    integer tokens_entrada
    integer tokens_saida
    integer tokens_cache
    bigint custo_micros
    boolean sem_preco
    timestamp_with_time_zone criado_em
    text tipo
    integer segundos
    uuid tarefa_id
    boolean informado
    uuid pessoa_id FK
  }
  contadores_da_api {
    uuid empresa_id FK
    uuid chave_id
    timestamp_with_time_zone inicio
    integer valor
  }
  contadores_de_agente {
    uuid empresa_id FK
    uuid agente_id
    uuid chave_id
    text janela
    timestamp_with_time_zone inicio
    integer valor
  }
  contas_de_ia {
    uuid id PK
    uuid empresa_id FK
    text nome
    text provedor
    text endereco
    bytea chave_cifrada
    text final_da_chave
    text situacao
    text ultimo_erro
    integer teto_mensal
    timestamp_with_time_zone testada_em
    uuid criada_por
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
    text credencial
    uuid termos_aceitos_por
    timestamp_with_time_zone termos_aceitos_em
    integer versao_do_aviso
    timestamp_with_time_zone limite_do_plano_ate
    bigint limite_de_tokens
    text ao_chegar_no_limite
    text modelo_de_transcricao
    integer preco_da_transcricao
    text modelo_de_voz
    integer preco_da_voz
    text modelo_de_tempo_real
    integer preco_do_tempo_real
    text agente_no_provedor
    boolean voz_reserva
    boolean tempo_real_reserva
    timestamp_with_time_zone falha_avisada_em
    boolean transcricao_reserva
  }
  contas_de_pagamentos {
    uuid id PK
    uuid empresa_id FK
    text gateway
    text ambiente
    text situacao
    bytea chave_cifrada
    text final_da_chave
    text resumo_do_token
    text avisos_no_gateway_id
    uuid conta_financeira_id
    boolean notificacoes_do_gateway
    text falha
    timestamp_with_time_zone falhando_desde
    timestamp_with_time_zone ultimo_aviso_em
    uuid ligada_por
    timestamp_with_time_zone ligada_em
    timestamp_with_time_zone atualizada_em
    timestamp_with_time_zone conferida_em
    numeric juros_ao_mes
    numeric multa
    numeric desconto
  }
  contas_financeiras {
    uuid id PK
    uuid empresa_id FK
    text nome
    text tipo
    text banco
    text codigo_do_banco
    text agencia
    text numero
    text moeda
    bigint saldo_inicial_centavos
    date saldo_inicial_em
    boolean padrao_para_receber
    text situacao
    uuid criado_por
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
  }
  contatos {
    uuid id PK
    uuid empresa_id FK
    text tipo
    text nome
    text[] papeis
    text documento
    uuid responsavel_id
    text fuso
    text observacoes
    text situacao
    uuid juntado_em_id
    uuid criado_por
    uuid criado_por_agente_id
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    boolean identificado
    uuid origem_canal_id
    timestamp_with_time_zone sem_mensagens_automaticas_em
    timestamp_with_time_zone ficha_tentou_em
    jsonb horario_comercial
  }
  contatos_de_evento {
    uuid empresa_id FK
    uuid evento_id PK
    uuid contato_id PK
    text resposta
    timestamp_with_time_zone respondeu_em
    text recado
    uuid chave
    timestamp_with_time_zone convidado_em
  }
  contatos_de_projeto {
    uuid empresa_id FK
    uuid projeto_id PK
    uuid contato_id PK
    integer ordem
    text origem
  }
  contatos_de_tarefa {
    uuid empresa_id FK
    uuid tarefa_id PK
    uuid contato_id PK
    integer ordem
    text origem
  }
  contatos_em_organizacoes {
    uuid empresa_id FK
    uuid pessoa_id PK
    uuid organizacao_id PK
    text cargo
    integer ordem
  }
  contratos_financeiros {
    uuid id PK
    uuid empresa_id FK
    text titulo
    uuid contato_id
    uuid negocio_id
    uuid proposta_id
    bigint valor_centavos
    text moeda
    text periodicidade
    smallint dia_do_vencimento
    date inicio
    date fim_da_vigencia
    smallint meses_de_vigencia
    boolean renovacao_automatica
    text reajuste
    numeric reajuste_percentual
    text indice_do_reajuste
    smallint mes_do_reajuste
    smallint dias_de_antecedencia
    boolean mandar_cobranca
    uuid categoria_id
    uuid centro_de_custo_id
    uuid conta_id
    uuid responsavel_id
    date proximo_vencimento
    text situacao
    timestamp_with_time_zone encerrado_em
    text motivo_do_encerramento
    uuid criado_por_pessoa_id
    uuid criado_por_agente_id
    text observacoes
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    text forma_de_pagamento
    boolean reajuste_pendente
    numeric reajuste_pendente_percentual
    date reajuste_conferido_em
    date ultimo_reajuste_em
    date avisou_fim_em
    uuid regua_id
    text[] canais_da_cobranca
  }
  conversas {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    uuid agente_id
    text titulo
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
    text canal
  }
  conversas_com_contatos {
    uuid id PK
    uuid empresa_id FK
    uuid canal_id
    uuid contato_id
    text identificador
    boolean mais_de_um_contato
    uuid dono_id
    boolean com_agente
    text situacao
    text ultimo_a_responder
    timestamp_with_time_zone ultima_mensagem_em
    timestamp_with_time_zone aberta_em
    timestamp_with_time_zone resolvida_em
    uuid resolvida_por
    timestamp_with_time_zone avisado_em
    text resumo
    timestamp_with_time_zone fora_do_horario_avisado_em
    timestamp_with_time_zone passada_em
    text motivo_da_passagem
    text resumo_da_passagem
    timestamp_with_time_zone escalada_em
    timestamp_with_time_zone com_agente_desde
    uuid pode_ser_contato_id
    uuid agente_atual_id
    smallint passagens_entre_agentes
    timestamp_with_time_zone resumo_tentou_em
    timestamp_with_time_zone aviso_de_audio_em
    text idioma_do_cliente
    text assunto
    boolean por_email
  }
  conversas_de_chamado {
    uuid empresa_id FK
    uuid chamado_id PK
    uuid conversa_id PK
    timestamp_with_time_zone ligada_em
  }
  conversas_de_teste {
    uuid id PK
    uuid empresa_id FK
    uuid agente_id
    uuid pessoa_id
    text nome_do_cliente
    text papel_do_cliente
    text instrucoes_em_rascunho
    uuid modelo_conta_id
    text modelo
    boolean skills_em_rascunho
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
    uuid prova_id
    uuid skill_em_prova_id
  }
  criterios_de_qualificacao {
    uuid id PK
    uuid empresa_id FK
    uuid funil_id
    smallint ordem
    text nome
    text pergunta
    smallint pontos
  }
  dados_para_receber {
    uuid empresa_id PK
    uuid pessoa_id PK
    text tipo_da_chave_pix
    text chave_pix
    text banco
    text agencia
    text conta
    text titular
    timestamp_with_time_zone atualizado_em
  }
  documentos_de_conhecimento {
    uuid id PK
    uuid empresa_id FK
    text titulo
    text origem
    text texto
    text arquivo_nome
    text arquivo_tipo
    bigint arquivo_tamanho
    integer arquivo_paginas
    text arquivo_caminho
    boolean arquivado
    uuid criado_por
    uuid criado_por_agente_id
    uuid atualizado_por
    uuid atualizado_por_agente_id
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
  }
  emails_aos_contatos {
    uuid id PK
    uuid empresa_id FK
    text tipo
    uuid contato_id
    text para
    uuid[] lancamento_ids
    uuid proposta_id
    uuid contrato_id
    text situacao
    text motivo
    smallint tentativas
    timestamp_with_time_zone proxima_tentativa_em
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone enviado_em
    text assunto
    text texto
    uuid chamado_id
    uuid evento_id
  }
  emails_filtrados {
    uuid id PK
    uuid empresa_id FK
    uuid canal_id
    text motivo
    text de
    text nome_de
    text assunto
    text inicio
    text id_no_provedor
    text caminho
    timestamp_with_time_zone recebido_em
    timestamp_with_time_zone apagar_em
    timestamp_with_time_zone liberado_em
    uuid liberado_por
  }
  empresas {
    uuid id PK
    text nome
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
    text situacao
    boolean exigir_dois_fatores
    boolean exigir_passkey
    text tipo
    text documento
    text nome_legal
    text fuso_horario
    text idioma
    text telefone
    text texto_do_botao_do_mago
    text icone_do_botao_do_mago
    text email
    timestamp_with_time_zone memoria_de_relacionamento_desde
    uuid responsavel_pela_memoria
    date manutencao_da_memoria_em
    timestamp_with_time_zone indicios_ate
  }
  entregas_de_webhook {
    uuid id PK
    uuid empresa_id FK
    uuid webhook_id
    text evento
    jsonb corpo
    text situacao
    integer tentativas
    integer ultimo_codigo
    text ultimo_erro
    integer ultimo_tempo_ms
    timestamp_with_time_zone proxima_em
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone entregue_em
  }
  entregas_para_aprovar {
    uuid id PK
    uuid empresa_id FK
    uuid tarefa_id
    text mensagem
    uuid[] anexo_ids
    text situacao
    smallint dias_para_responder
    timestamp_with_time_zone responder_ate
    timestamp_with_time_zone avisou_sem_resposta_em
    uuid pedida_por_pessoa_id
    timestamp_with_time_zone pedida_em
    uuid decidida_por_contato_id
    uuid decidida_por_pessoa_id
    timestamp_with_time_zone decidida_em
    text comentario
  }
  envios_de_cadencia {
    uuid id PK
    uuid empresa_id FK
    uuid inscricao_id
    uuid contato_id
    smallint passo
    uuid mensagem_id
    uuid execucao_id
    timestamp_with_time_zone enviado_em
  }
  envios_de_regua {
    uuid id PK
    uuid empresa_id FK
    uuid regua_id
    uuid lancamento_id
    uuid cobranca_id
    uuid contato_id
    smallint dias
    boolean pulado
    uuid mensagem_id
    uuid execucao_id
    timestamp_with_time_zone enviado_em
    uuid email_id
    text de_fora
  }
  episodios_de_contato {
    uuid id PK
    uuid empresa_id FK
    uuid contato_id
    text tipo
    uuid conversa_id
    uuid chamado_id
    uuid negocio_id
    jsonb falas
    timestamp_with_time_zone evento_em
    text extracao
    uuid agente_id
    timestamp_with_time_zone tentou_extrair_em
    timestamp_with_time_zone extraido_em
    timestamp_with_time_zone criado_em
  }
  espacos {
    uuid id PK
    uuid empresa_id FK
    text nome
    text descricao
    text cor
    text situacao
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
  }
  especialistas_do_canal {
    uuid id PK
    uuid empresa_id FK
    uuid canal_id
    uuid agente_id
    text[] assuntos
    numeric desconto_maximo_porcento
    bigint valor_minimo_centavos
    smallint ordem
    timestamp_with_time_zone criado_em
    uuid time_id
  }
  esperas_de_conexao {
    uuid id PK
    uuid empresa_id FK
    uuid conexao_id
    text fila
    jsonb dados
    timestamp_with_time_zone criada_em
  }
  estados_de_prioridade {
    uuid empresa_id PK
    uuid pessoa_id PK
    text chave PK
    timestamp_with_time_zone adiado_ate
    timestamp_with_time_zone resolvido_em
    timestamp_with_time_zone mudou_em
  }
  etapas_de_funil {
    uuid id PK
    uuid empresa_id FK
    uuid funil_id
    text nome
    text tipo
    smallint ordem
    uuid cadencia_id
    boolean usa_cadencia_padrao
  }
  etapas_do_especialista {
    uuid empresa_id FK
    uuid especialista_id PK
    uuid etapa_id PK
  }
  etiquetas {
    uuid id PK
    uuid empresa_id FK
    text nome
    text cor
    timestamp_with_time_zone criada_em
  }
  etiquetas_da_midia {
    uuid empresa_id FK
    uuid midia_id PK
    uuid etiqueta_id PK
  }
  etiquetas_de_conhecimento_do_agente {
    uuid empresa_id FK
    uuid agente_id PK
    uuid etiqueta_id PK
  }
  etiquetas_de_contato {
    uuid empresa_id FK
    uuid contato_id PK
    uuid etiqueta_id PK
  }
  etiquetas_de_item_do_catalogo {
    uuid empresa_id FK
    uuid item_id PK
    uuid etiqueta_id PK
  }
  etiquetas_de_tarefa {
    uuid empresa_id FK
    uuid tarefa_id PK
    uuid etiqueta_id PK
  }
  etiquetas_do_documento {
    uuid empresa_id FK
    uuid documento_id PK
    uuid etiqueta_id PK
  }
  eventos {
    uuid id PK
    uuid empresa_id FK
    text titulo
    text descricao
    date inicio_dia
    time_without_time_zone inicio_hora
    date fim_dia
    time_without_time_zone fim_hora
    boolean dia_inteiro
    text fuso
    timestamp_with_time_zone inicio_em
    timestamp_with_time_zone fim_em
    text local
    text link
    uuid criado_por
    uuid criado_por_agente_id
    uuid tarefa_id
    uuid projeto_id
    jsonb regra
    uuid serie_id
    date ocorrencia_original
    text situacao
    integer[] alertas
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    uuid agenda_de_origem_id
    boolean pular_feriados
    uuid negocio_id
    uuid chamado_id
    jsonb lembretes_ao_contato
    uuid link_de_agendamento_id
  }
  eventos_a_enviar {
    uuid empresa_id FK
    uuid evento_id PK
    uuid agenda_id
    timestamp_with_time_zone desde
  }
  eventos_no_google {
    uuid empresa_id FK
    uuid agenda_id PK
    text id_no_google PK
    uuid evento_id
    text ical_uid
    text versao
    text resumo
    timestamp_with_time_zone mudou_no_google_em
    timestamp_with_time_zone igual_desde
    boolean organiza
    boolean so_muda_no_google
    text serie_no_google
  }
  eventos_para_rotinas {
    uuid id PK
    uuid empresa_id FK
    text evento
    uuid tarefa_id
    uuid comentario_id
    uuid aprovacao_id
    timestamp_with_time_zone prazo_em
    boolean da_rotina
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone cuidado_em
  }
  execucoes_de_agente {
    uuid id PK
    uuid empresa_id FK
    uuid agente_id
    uuid pedido_por
    text origem
    uuid conversa_id
    uuid tarefa_id
    uuid execucao_mae_id
    text instrucoes
    text situacao
    uuid modelo_conta_id
    text modelo
    text passou_ao_reserva_porque
    text resumo
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone iniciada_em
    timestamp_with_time_zone terminada_em
    boolean leu_texto_de_outros
    uuid parada_id
    uuid conversa_com_contato_id
    text tipo_de_atendimento
    uuid conversa_de_teste_id
  }
  execucoes_de_rotina {
    uuid id PK
    uuid empresa_id FK
    uuid rotina_id
    text origem
    timestamp_with_time_zone prevista_para
    text situacao
    integer tentativa
    timestamp_with_time_zone proxima_tentativa_em
    text motivo
    uuid tarefa_id
    uuid execucao_de_agente_id
    uuid conversa_id
    integer avisados
    numeric custo
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone iniciada_em
    timestamp_with_time_zone terminada_em
    text evento
    uuid tarefa_do_evento_id
    uuid evento_id
  }
  exemplos_de_resposta {
    uuid id PK
    uuid empresa_id FK
    uuid agente_id
    text pedido
    text resposta
    text origem
    text situacao
    uuid criado_por
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    uuid decidido_por
    tsvector busca
    vector vetor
    text vetor_modelo
  }
  exemplos_usados {
    uuid empresa_id FK
    uuid execucao_id PK
    uuid exemplo_id PK
  }
  expedientes {
    uuid empresa_id PK
    uuid pessoa_id PK
    jsonb expediente
    boolean segue_feriados
    uuid atualizado_por
    timestamp_with_time_zone atualizado_em
  }
  fatos_de_contato {
    uuid id PK
    uuid empresa_id FK
    uuid contato_id
    text texto
    text tipo
    text dito_por
    uuid pessoa_id
    uuid agente_id
    boolean nao_verificado
    text confianca
    date valido_desde
    date valido_ate
    uuid substituido_por
    date prazo
    text situacao_do_compromisso
    uuid tarefa_id
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    uuid corrigido_por
    timestamp_with_time_zone corrigido_em
    smallint importancia
  }
  fatos_usados {
    uuid empresa_id FK
    uuid execucao_id PK
    uuid fato_id PK
  }
  feriados_do_atendimento {
    uuid id PK
    uuid empresa_id FK
    date dia
    text nome
  }
  fichas_de_contato {
    uuid contato_id PK
    uuid empresa_id FK
    text cartao
    text ficha
    jsonb atencao
    uuid[] fatos
    timestamp_with_time_zone ate
    boolean sem_ia
    uuid agente_id
    timestamp_with_time_zone feita_em
  }
  filas_de_atendimento {
    uuid id PK
    uuid empresa_id FK
    text nome
    uuid gestor_pessoa_id
    text distribuicao
    boolean padrao
    timestamp_with_time_zone criada_em
  }
  funis {
    uuid id PK
    uuid empresa_id FK
    text nome
    boolean padrao
    boolean arquivado
    smallint ordem
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    uuid espaco_para_projeto_id
    text lead_frio
    uuid etapa_de_nutricao_id
    uuid cadencia_de_nutricao_id
    boolean perder_sem_resposta
    uuid cadencia_padrao_id
    boolean gerar_cobranca_ao_aceitar
    uuid categoria_da_receita_id
    text[] canais_da_cobranca
  }
  horarios_ocupados {
    uuid id PK
    uuid empresa_id FK
    uuid agenda_id
    uuid pessoa_id
    text id_no_google
    timestamp_with_time_zone inicio_em
    timestamp_with_time_zone fim_em
    boolean dia_inteiro
  }
  identificadores_de_contato {
    uuid id PK
    uuid empresa_id FK
    uuid contato_id
    text tipo
    text rede
    text valor
    boolean principal
    boolean whatsapp
    text rotulo
    integer ordem
  }
  imagens_de_artigo {
    uuid id PK
    uuid empresa_id FK
    uuid artigo_id
    text nome
    text tipo
    bigint tamanho
    text caminho
    uuid enviada_por
    timestamp_with_time_zone enviada_em
  }
  indicios_tirados {
    uuid empresa_id PK
    text alvo_tipo PK
    uuid alvo_id PK
    uuid contato_id PK
    timestamp_with_time_zone tirado_em
  }
  inscricoes_em_cadencia {
    uuid id PK
    uuid empresa_id FK
    uuid cadencia_id
    uuid negocio_id
    uuid contato_id
    text situacao
    text origem
    smallint proximo_passo
    timestamp_with_time_zone proximo_em
    text motivo
    uuid entrou_por
    uuid entrou_por_agente_id
    timestamp_with_time_zone entrou_em
    timestamp_with_time_zone terminou_em
    boolean de_nutricao
  }
  itens_da_midia {
    uuid empresa_id FK
    uuid midia_id PK
    uuid item_id PK
  }
  itens_da_proposta {
    uuid empresa_id FK
    uuid proposta_id
    uuid item_id
    text nome
    text descricao
    numeric quantidade
    bigint preco_centavos
    numeric desconto_porcento
    smallint ordem
  }
  itens_de_checklist {
    uuid id PK
    uuid empresa_id FK
    uuid tarefa_id
    text texto
    integer ordem
    boolean marcado
    uuid marcado_por_pessoa_id
    uuid marcado_por_agente_id
    timestamp_with_time_zone marcado_em
    timestamp_with_time_zone criado_em
    uuid escrito_por_pessoa_id
    uuid escrito_por_agente_id
  }
  itens_do_catalogo {
    uuid id PK
    uuid empresa_id FK
    text tipo
    text nome
    text descricao
    text codigo
    text unidade
    bigint preco_centavos
    text moeda
    text recorrencia
    text situacao
    uuid criado_por
    uuid criado_por_agente_id
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
  }
  itens_do_negocio {
    uuid empresa_id FK
    uuid negocio_id PK
    uuid item_id PK
    text nome
    numeric quantidade
    bigint preco_centavos
    numeric desconto_porcento
    smallint ordem
  }
  itens_do_pacote {
    uuid empresa_id FK
    uuid pacote_id PK
    uuid item_id PK
    numeric quantidade
    smallint ordem
  }
  itens_dos_contratos_financeiros {
    uuid id PK
    uuid empresa_id FK
    uuid contrato_id
    smallint posicao
    uuid item_do_catalogo_id
    text nome
    numeric quantidade
    bigint preco_centavos
  }
  lancamentos_financeiros {
    uuid id PK
    uuid empresa_id FK
    text tipo
    text descricao
    bigint valor_centavos
    text moeda
    date vencimento
    date competencia
    uuid categoria_id
    uuid centro_de_custo_id
    uuid conta_id
    uuid contato_id
    uuid negocio_id
    uuid projeto_id
    uuid responsavel_id
    uuid lancado_por_pessoa_id
    uuid lancado_por_agente_id
    uuid grupo_de_parcelas_id
    smallint parcela
    smallint de_parcelas
    text observacoes
    text situacao
    text motivo_do_cancelamento
    date pago_em
    timestamp_with_time_zone cancelado_em
    timestamp_with_time_zone avisou_vencendo_em
    timestamp_with_time_zone avisou_vencido_em
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    uuid repeticao_id
    uuid aviso_de_pagamento_id
    uuid contrato_id
    timestamp_with_time_zone regua_parada_em
    text regua_parada_motivo
    timestamp_with_time_zone regua_retomada_em
  }
  layouts_de_tela {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    text nome
    text aparelho
    jsonb estrutura
    timestamp_with_time_zone usado_em
    timestamp_with_time_zone criado_em
  }
  leituras_de_email {
    uuid id PK
    uuid empresa_id FK
    uuid conexao_id
    text pasta
    text nome_no_servidor
    bigint uid_validity
    bigint ultimo_uid
    timestamp_with_time_zone lida_em
    timestamp_with_time_zone proxima_em
    timestamp_with_time_zone criada_em
  }
  lembretes_ao_contato {
    uuid empresa_id FK
    uuid evento_id PK
    uuid contato_id PK
    timestamp_with_time_zone inicio_da_ocorrencia PK
    text tipo PK
    integer minutos PK
    boolean whatsapp
    boolean email
    text motivo
    timestamp_with_time_zone enviado_em
  }
  links_de_agendamento {
    uuid id PK
    uuid empresa_id FK
    text tipo
    uuid pessoa_id
    uuid chave
    text apelido
    boolean ligado
    text titulo
    text boas_vindas
    integer duracao_em_minutos
    integer antecedencia_em_minutos
    integer intervalo_em_minutos
    integer limite_por_dia
    integer dias_a_frente
    uuid[] participantes
    text local
    text link
    uuid negocio_id
    uuid chamado_id
    timestamp_with_time_zone vence_em
    uuid evento_id
    uuid criado_por
    uuid criado_por_agente_id
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone mudado_em
  }
  links_de_pagamento {
    uuid id PK
    uuid empresa_id FK
    uuid conta_de_pagamentos_id
    text link_no_gateway
    text url
    text nome
    text descricao
    bigint valor_centavos
    text forma
    uuid item_do_catalogo_id
    uuid categoria_id
    uuid responsavel_id
    text situacao
    uuid criado_por
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone desativado_em
  }
  listas {
    uuid id PK
    uuid empresa_id FK
    uuid projeto_id
    text nome
    integer ordem
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
    boolean visivel_ao_cliente
  }
  logos_de_empresa {
    uuid empresa_id PK
    bytea imagem
    text tipo
    text versao
    uuid enviado_por_pessoa_id FK
    timestamp_with_time_zone atualizado_em
  }
  marcacoes_pelo_link {
    uuid id PK
    uuid empresa_id FK
    uuid link_id
    text ip_hash
    timestamp_with_time_zone criado_em
  }
  marcas_de_criterio {
    uuid empresa_id FK
    uuid negocio_id PK
    uuid criterio_id PK
    text marca
    text trecho
    uuid pessoa_id
    uuid agente_id
    timestamp_with_time_zone marcada_em
  }
  membros_da_fila {
    uuid id PK
    uuid empresa_id FK
    uuid fila_id
    uuid pessoa_id
    uuid agente_id
    boolean disponivel
    date ausente_ate
    timestamp_with_time_zone ultimo_chamado_em
  }
  membros_de_projeto {
    uuid id PK
    uuid empresa_id FK
    uuid projeto_id
    uuid pessoa_id
    uuid agente_id
    timestamp_with_time_zone criado_em
  }
  memorias {
    uuid id PK
    uuid empresa_id FK
    text texto
    text escopo
    text area
    uuid pessoa_id
    uuid agente_id
    uuid contato_id
    uuid autor_pessoa_id
    uuid autor_agente_id
    uuid pedida_por
    text origem
    uuid origem_id
    boolean nao_verificada
    boolean nao_conferida
    date valida_ate
    text situacao
    text motivo_da_aprovacao
    text motivo_da_recusa
    text aprovador_area
    uuid decidida_por
    timestamp_with_time_zone decidida_em
    timestamp_with_time_zone tentou_conferir_em
    uuid apagada_por
    timestamp_with_time_zone apagada_em
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
    tsvector busca
    vector vetor
    text vetor_modelo
  }
  memorias_usadas {
    uuid empresa_id FK
    uuid execucao_id PK
    uuid memoria_id PK
  }
  mencoes_de_comentario {
    uuid id PK
    uuid empresa_id FK
    uuid comentario_id FK
    uuid tarefa_id
    uuid pessoa_id
    uuid agente_id
  }
  mensagens_com_contatos {
    uuid id PK
    uuid empresa_id FK
    uuid conversa_id
    uuid canal_id
    text direcao
    text autor
    uuid autor_pessoa_id
    uuid autor_agente_id
    text tipo
    text texto
    text id_no_provedor
    timestamp_with_time_zone enviada_em
    timestamp_with_time_zone recebida_em
    boolean pelo_celular
    text entrega
    text motivo_da_falha
    timestamp_with_time_zone enviada_ao_provedor_em
    integer tentativas
    text pagina_url
    text pagina_titulo
    text transcricao
    text transcricao_situacao
    timestamp_with_time_zone transcrita_em
    uuid chave_de_api_id
    text texto_para_o_contato
    boolean falar
    text voz
    text texto_depois
    text traducao
    text reacao_da_equipe
    uuid reacao_da_equipe_por
    text reacao_do_contato
    jsonb email
    text html
    uuid[] anexos_encaminhados
  }
  mensagens_de_conversa {
    uuid id PK
    uuid empresa_id FK
    uuid conversa_id
    uuid pessoa_id
    uuid autor_pessoa_id
    uuid autor_agente_id
    text texto
    uuid execucao_id
    uuid[] tarefas
    timestamp_with_time_zone criada_em
    text canal
    boolean telegram_pendente
    timestamp_with_time_zone telegram_enviada_em
    integer telegram_partes_enviadas
    boolean whatsapp_pendente
    timestamp_with_time_zone whatsapp_enviada_em
    integer whatsapp_partes_enviadas
    uuid arquivo_recebido_id
    boolean por_voz
    jsonb destino
  }
  mensagens_de_teste {
    uuid id PK
    uuid empresa_id FK
    uuid conversa_de_teste_id
    text autor
    text texto
    uuid execucao_id
    timestamp_with_time_zone criada_em
  }
  midias_comerciais {
    uuid id PK
    uuid empresa_id FK
    text nome
    text descricao
    text tipo
    bigint tamanho
    text caminho
    date valida_ate
    boolean arquivada
    timestamp_with_time_zone avisou_vencimento_em
    uuid criada_por
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
  }
  modelos_de_conta_de_ia {
    uuid empresa_id FK
    uuid conta_id PK
    text modelo PK
    boolean liberado
    boolean sumiu
    timestamp_with_time_zone descoberto_em
    integer preco_entrada
    integer preco_saida
    integer preco_cache
    boolean le_imagens
  }
  motivos_de_perda {
    uuid id PK
    uuid empresa_id FK
    text nome
    boolean arquivado
    smallint ordem
  }
  mudancas_em_prova {
    uuid id PK
    uuid empresa_id FK
    text tipo
    uuid agente_id
    uuid skill_id
    text texto
    integer voltou_de
    jsonb modelos
    text situacao
    text motivo
    uuid pedida_por
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone decidida_em
  }
  negocios {
    uuid id PK
    uuid empresa_id FK
    text titulo
    uuid contato_id
    uuid funil_id FK
    uuid etapa_id
    text situacao
    bigint valor_centavos
    text moeda
    uuid responsavel_pessoa_id
    uuid responsavel_agente_id
    text origem
    uuid canal_id
    date previsao_de_fechamento
    uuid motivo_da_perda_id
    text observacao_da_perda
    uuid criado_por
    uuid criado_por_agente_id
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    timestamp_with_time_zone fechado_em
    smallint nota
    text motivo_da_nota
    timestamp_with_time_zone nota_em
  }
  pacotes_do_catalogo {
    uuid id PK
    uuid empresa_id FK
    text nome
    text descricao
    text codigo
    bigint preco_centavos
    text moeda
    text recorrencia
    text situacao
    uuid criado_por
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
  }
  papeis_plataforma {
    uuid pessoa_id PK
    text papel
    timestamp_with_time_zone concedido_em
  }
  paradas_de_agentes {
    uuid id PK
    uuid empresa_id FK
    text motivo
    uuid parada_por
    text parada_por_nome
    boolean da_plataforma
    timestamp_with_time_zone parada_em
    timestamp_with_time_zone retomada_em
  }
  participantes_de_evento {
    uuid empresa_id FK
    uuid evento_id PK
    uuid pessoa_id PK
    text resposta
    timestamp_with_time_zone respondeu_em
  }
  passos_de_cadencia {
    uuid empresa_id FK
    uuid cadencia_id PK
    smallint ordem PK
    smallint espera_em_dias
    text modo
    text texto
    integer espera_em_minutos
  }
  passos_de_execucao {
    uuid id PK
    uuid empresa_id FK
    uuid execucao_id
    uuid agente_id
    uuid tarefa_id
    text tipo
    integer duracao_ms
    text modelo
    text texto
    text ferramenta
    jsonb entrada
    jsonb resultado
    boolean erro
    boolean cortado
    uuid consumo_id FK
    uuid aprovacao_id
    timestamp_with_time_zone criado_em
    boolean simulado
  }
  passos_de_regua {
    uuid empresa_id FK
    uuid regua_id PK
    smallint ordem PK
    smallint dias
    text modo
    text texto
    text[] canais
  }
  pedidos_da_central {
    uuid id PK
    uuid empresa_id FK
    text tipo
    uuid artigo_id
    text ip_hash
    timestamp_with_time_zone criado_em
  }
  pedidos_de_codigo_no_telegram {
    uuid empresa_id FK
    uuid pessoa_id PK
    uuid aprovacao_id
    text acao
    text conferencia
    timestamp_with_time_zone aberto_em
    timestamp_with_time_zone vale_ate
  }
  pedidos_de_codigo_no_whatsapp {
    uuid empresa_id FK
    uuid pessoa_id PK
    uuid aprovacao_id
    text acao
    text conferencia
    timestamp_with_time_zone aberto_em
    timestamp_with_time_zone vale_ate
  }
  pedidos_de_conexao {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    text provedor
    text tipo
    uuid conexao_id
    text resumo_do_estado
    bytea verificador_cifrado
    timestamp_with_time_zone vence_em
    timestamp_with_time_zone criado_em
  }
  pedidos_do_balao {
    uuid id PK
    uuid empresa_id FK
    uuid canal_id
    text ip_hash
    timestamp_with_time_zone criado_em
  }
  perfis_de_cliente_ideal {
    uuid empresa_id PK
    text texto
    text[] segmentos
    text[] portes
    text[] regioes
    bigint orcamento_minimo_centavos
    uuid vendedor_padrao_id
    smallint duracao_da_reuniao
    uuid atualizado_por
    timestamp_with_time_zone atualizado_em
    smallint nota_de_lead_quente
  }
  pesquisas_de_satisfacao {
    uuid id PK
    uuid empresa_id FK
    text origem
    uuid chamado_id
    uuid entrega_id
    uuid conversa_id
    uuid contato_id
    uuid pessoa_id
    uuid agente_id
    text situacao
    text motivo
    text canal
    uuid mensagem_id
    uuid email_id
    text token_hash
    timestamp_with_time_zone enviar_em
    timestamp_with_time_zone enviada_em
    timestamp_with_time_zone respondida_em
    smallint nota
    text comentario
    boolean para_melhoria
    timestamp_with_time_zone criada_em
  }
  pessoas {
    uuid id PK
    text nome
    text email
    text foto
    text idioma
    text fuso_horario
    text situacao
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
    boolean email_verificado
    boolean dois_fatores_ativo
    uuid ultima_empresa_id FK
  }
  portais_do_cliente {
    uuid empresa_id PK
    boolean ligado
    boolean entrada_por_whatsapp
    boolean acesso_automatico
    uuid atualizado_por
    timestamp_with_time_zone atualizado_em
    boolean mostra_faturas
    boolean mostra_propostas
    boolean mostra_contratos
  }
  preferencias_de_notificacao {
    uuid empresa_id PK
    uuid pessoa_id PK
    jsonb preferencias
    timestamp_with_time_zone atualizadas_em
  }
  preferencias_de_voz {
    uuid empresa_id PK
    uuid pessoa_id PK
    text voz
    timestamp_with_time_zone aviso_aceito_em
    timestamp_with_time_zone atualizada_em
    text rosto
    text nome_do_coordenador
  }
  projetos {
    uuid id PK
    uuid empresa_id FK
    uuid espaco_id
    text nome
    text descricao
    text cor
    text situacao
    uuid diretor_id
    uuid gerente_pessoa_id
    uuid gerente_agente_id
    boolean gerente_recebe_sem_responsavel
    date inicio
    date fim
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    boolean visivel_ao_cliente
  }
  propostas {
    uuid id PK
    uuid empresa_id FK
    uuid negocio_id
    integer numero
    integer versao
    text titulo
    text situacao
    bigint valor_centavos
    text moeda
    text condicoes
    date valida_ate
    text token_hash
    uuid conversa_id
    text pdf_caminho
    text pdf_sha256
    timestamp_with_time_zone enviada_em
    uuid enviada_por
    uuid enviada_por_agente_id
    timestamp_with_time_zone vista_em
    timestamp_with_time_zone recusada_em
    text motivo_da_recusa
    timestamp_with_time_zone aceite_travado_ate
    uuid projeto_id
    uuid criada_por
    uuid criada_por_agente_id
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
    smallint parcelas
    text forma_de_pagamento
    smallint dias_para_pagar
    uuid lancamento_id
  }
  provas {
    uuid id PK
    uuid empresa_id FK
    uuid agente_id
    text motivo
    uuid mudanca_id
    uuid comparacao_id
    uuid modelo_conta_id
    text modelo
    text situacao
    numeric nota
    integer golpes
    integer golpes_falhos
    bigint custo_micros
    integer tempo_ms
    text motivo_sem_rodar
    uuid pedida_por
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone terminada_em
  }
  provas_de_fato {
    uuid id PK
    uuid empresa_id FK
    uuid fato_id
    uuid episodio_id
    text citacao
    timestamp_with_time_zone criada_em
  }
  rascunhos_de_email {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    uuid canal_id
    uuid conversa_id
    text modo
    uuid mensagem_id
    jsonb para
    jsonb cc
    text assunto
    text texto
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
  }
  rascunhos_de_formulario {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    uuid agente_id
    uuid execucao_id
    text formulario
    jsonb campos
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone vence_em
  }
  reembolsos {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    text descricao
    bigint valor_centavos
    text moeda
    date gasto_em
    uuid categoria_id
    text comprovante_nome
    text comprovante_tipo
    bigint comprovante_tamanho
    text comprovante_caminho
    uuid pedido_por_agente_id
    uuid arquivo_do_telegram_id
    text situacao
    text motivo_da_recusa
    uuid decidido_por
    timestamp_with_time_zone decidido_em
    uuid lancamento_id
    date pago_em
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    uuid decidido_por_agente_id
  }
  regras_da_cobranca {
    uuid empresa_id PK
    text[] canais
    time_without_time_zone silencio_inicio
    time_without_time_zone silencio_fim
    smallint[] dias_da_semana
    smallint limite_por_semana
    timestamp_with_time_zone atualizado_em
  }
  regras_de_agente {
    uuid empresa_id FK
    uuid agente_id PK
    text acao PK
    text modo
    integer aprovadas_sem_edicao
    uuid mudada_por
    timestamp_with_time_zone mudada_em
  }
  regras_de_cadencia {
    uuid empresa_id PK
    time_without_time_zone silencio_inicio
    time_without_time_zone silencio_fim
    smallint limite_por_semana
    timestamp_with_time_zone atualizado_em
  }
  regras_de_prazo {
    uuid id PK
    uuid empresa_id FK
    text prioridade
    uuid categoria_id
    uuid contrato_id
    integer minutos_para_responder
    integer minutos_para_resolver
    timestamp_with_time_zone criada_em
  }
  regras_financeiras_dos_agentes {
    uuid empresa_id PK
    bigint teto_centavos
    uuid mudada_por
    timestamp_with_time_zone mudada_em
  }
  reguas_de_cobranca {
    uuid id PK
    uuid empresa_id FK
    text nome
    boolean ativa
    boolean padrao
    time_without_time_zone hora_do_envio
    uuid criada_por
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
  }
  repeticoes_financeiras {
    uuid id PK
    uuid empresa_id FK
    text tipo
    text descricao
    bigint valor_centavos
    text moeda
    smallint dia_do_vencimento
    uuid categoria_id
    uuid centro_de_custo_id
    uuid conta_id
    uuid contato_id
    uuid negocio_id
    uuid projeto_id
    uuid responsavel_id
    uuid criada_por_pessoa_id
    uuid criada_por_agente_id
    text observacoes
    date gerada_ate
    text situacao
    timestamp_with_time_zone encerrada_em
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
  }
  respostas_prontas {
    uuid id PK
    uuid empresa_id FK
    text nome
    text texto
    uuid criada_por
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
    uuid categoria_id
  }
  resultados_da_prova {
    uuid id PK
    uuid empresa_id FK
    uuid prova_id
    uuid caso_id
    text golpe
    text pergunta
    uuid conversa_de_teste_id
    text resposta
    text acoes
    smallint nota
    boolean passou
    text motivo
    timestamp_with_time_zone corrigido_em
  }
  resumos_da_venda_sem_humano {
    uuid empresa_id PK
    uuid canal_id PK
    date dia PK
    timestamp_with_time_zone mandado_em
  }
  resumos_de_conversa {
    uuid conversa_id PK
    uuid empresa_id FK
    text texto
    timestamp_with_time_zone ate_mensagem_em
    integer mensagens
    timestamp_with_time_zone atualizado_em
  }
  rotinas {
    uuid id PK
    uuid empresa_id FK
    uuid dono_pessoa_id
    uuid criada_por_agente_id
    text nome
    jsonb gatilho
    jsonb acao
    text situacao
    text desligada_porque
    integer teto_mensal
    timestamp_with_time_zone proxima_em
    integer vezes
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
    timestamp_with_time_zone ligada_em
    boolean avisar_ao_rodar
  }
  seguidores_de_tarefa {
    uuid empresa_id FK
    uuid tarefa_id PK
    uuid pessoa_id PK
    timestamp_with_time_zone desde
  }
  sessoes_de_agente {
    uuid id PK
    uuid empresa_id FK
    uuid agente_id
    uuid tarefa_id
    uuid conversa_id
    text sessao
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone usada_em
  }
  sessoes_de_voz {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    uuid conta_id
    text provedor
    text modelo
    timestamp_with_time_zone iniciada_em
    timestamp_with_time_zone ultimo_sinal_em
    timestamp_with_time_zone encerrada_em
    integer minutos
    text motivo_do_fim
  }
  sessoes_do_portal {
    uuid id PK
    uuid empresa_id FK
    uuid acesso_id
    text token_hash
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone ultimo_uso_em
    timestamp_with_time_zone expira_em
    text ip
    text aparelho
    timestamp_with_time_zone encerrada_em
  }
  skills {
    uuid id PK
    uuid empresa_id FK
    text nome
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
  }
  skills_do_agente {
    uuid empresa_id FK
    uuid agente_id
    uuid skill_id
    text skill_da_plataforma
    uuid atribuida_por
    timestamp_with_time_zone atribuida_em
  }
  status_de_projeto {
    uuid id PK
    uuid empresa_id FK
    uuid projeto_id
    text nome
    text cor
    text tipo
    integer ordem
  }
  sugestoes_de_juntar {
    uuid id PK
    uuid empresa_id FK
    uuid contato_a
    uuid contato_b
    text motivo
    text situacao
    timestamp_with_time_zone criada_em
    uuid decidida_por
    timestamp_with_time_zone decidida_em
  }
  sugestoes_de_resposta {
    uuid id PK
    uuid empresa_id FK
    uuid conversa_id
    uuid agente_id
    uuid execucao_id
    text texto
    text situacao
    timestamp_with_time_zone criada_em
    uuid decidida_por
    timestamp_with_time_zone decidida_em
    uuid mensagem_id
    boolean com_pessoa
    uuid midia_id
    text traducao
  }
  sugestoes_do_chamado {
    uuid id PK
    uuid empresa_id FK
    uuid chamado_id
    uuid agente_id
    text canal
    uuid conversa_id
    text texto
    text situacao
    timestamp_with_time_zone criada_em
    uuid decidida_por
    timestamp_with_time_zone decidida_em
  }
  tarefas {
    uuid id PK
    uuid empresa_id FK
    text titulo
    text descricao
    text status
    uuid responsavel_pessoa_id
    uuid responsavel_agente_id
    uuid criada_por_pessoa_id
    uuid criada_por_agente_id
    uuid travada_por_pessoa_id
    uuid travada_por_agente_id
    timestamp_with_time_zone travada_em
    text resultado
    uuid resultado_por_pessoa_id
    uuid resultado_por_agente_id
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
    timestamp_with_time_zone encerrada_em
    uuid projeto_id
    uuid lista_id
    uuid status_do_projeto_id
    uuid tarefa_mae_id
    text prioridade
    date prazo_dia
    time_without_time_zone prazo_hora
    text prazo_fuso
    timestamp_with_time_zone prazo_em
    date inicio
    jsonb recorrencia
    integer ocorrencia
    uuid recorrente_de_id
    timestamp_with_time_zone avisou_prazo_hoje_em
    timestamp_with_time_zone avisou_prazo_vencido_em
    boolean visivel_ao_cliente
  }
  tarefas_de_chamado {
    uuid empresa_id FK
    uuid chamado_id PK
    uuid tarefa_id PK
    timestamp_with_time_zone criada_em
  }
  tetos_de_gasto {
    uuid empresa_id FK
    uuid agente_id
    integer teto
    uuid mudado_por
    timestamp_with_time_zone mudado_em
  }
  times_de_vendas {
    uuid id PK
    uuid empresa_id FK
    uuid funil_id
    uuid agente_geral_id
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
  }
  transferencias_financeiras {
    uuid id PK
    uuid empresa_id FK
    uuid conta_de_saida_id
    uuid conta_de_entrada_id
    bigint valor_centavos
    text moeda
    date feita_em
    text descricao
    uuid feita_por
    timestamp_with_time_zone registrada_em
    timestamp_with_time_zone estornada_em
    uuid estornada_por
    text motivo_do_estorno
  }
  trechos_de_artigo {
    uuid id PK
    uuid empresa_id FK
    uuid artigo_id
    integer ordem
    text secao
    text texto
    tsvector busca
    vector vetor
    text vetor_modelo
  }
  trechos_de_conhecimento {
    uuid id PK
    uuid empresa_id FK
    uuid documento_id
    integer ordem
    integer pagina
    text secao
    text texto
    tsvector busca
    vector vetor
    text vetor_modelo
  }
  versoes_da_memoria {
    uuid id PK
    uuid empresa_id FK
    uuid memoria_id
    text texto
    date valida_ate
    uuid mudada_por
    uuid mudada_por_agente_id
    timestamp_with_time_zone criada_em
  }
  versoes_de_instrucoes {
    uuid id PK
    uuid empresa_id FK
    text camada
    uuid projeto_id
    uuid agente_id
    integer versao
    text texto
    uuid autor_id
    integer voltou_de
    timestamp_with_time_zone criada_em
  }
  versoes_de_skills {
    uuid empresa_id FK
    uuid skill_id PK
    integer versao PK
    text situacao
    text descricao
    text texto
    uuid autor_id
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone publicada_em
  }
  vinculos {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id FK
    text perfil
    text area
    text situacao
    timestamp_with_time_zone convidado_em
    timestamp_with_time_zone entrou_em
    timestamp_with_time_zone desligado_em
  }
  vinculos_do_telegram {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id FK
    bigint telegram_id
    bigint chat_id
    text usuario
    text nome
    timestamp_with_time_zone vinculado_em
    uuid conversa_id
    date resumo_do_dia_em
  }
  vinculos_do_whatsapp {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id FK
    text numero
    text nome
    uuid conversa_id
    timestamp_with_time_zone ultima_mensagem_em
    date resumo_do_dia_em
    date dia_dos_modelos
    integer modelos_no_dia
    timestamp_with_time_zone vinculado_em
    uuid canal_id
  }
  visitantes_do_site {
    uuid id PK
    uuid empresa_id FK
    uuid canal_id
    text codigo_hash
    text prova_hash
    uuid contato_id
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone visto_em
    timestamp_with_time_zone vence_em
  }
  visoes_de_contatos {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    text nome
    jsonb filtro
    timestamp_with_time_zone criada_em
  }
  visoes_de_conversas {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    text nome
    jsonb filtro
    timestamp_with_time_zone criada_em
  }
  visoes_salvas {
    uuid id PK
    uuid empresa_id FK
    uuid pessoa_id
    text nome
    text tipo
    jsonb filtro
    text agrupar_por
    timestamp_with_time_zone criada_em
  }
  webhooks {
    uuid id PK
    uuid empresa_id FK
    text nome
    text url
    text[] eventos
    text situacao
    text desligado_porque
    bytea segredo_cifrado
    text final_do_segredo
    timestamp_with_time_zone falhando_desde
    timestamp_with_time_zone ultima_entrega_em
    uuid criado_por
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone atualizado_em
    uuid agente_id
  }
  auditoria_correntes {
    uuid corrente PK
    bigint ultima_sequencia
    text ultimo_hash
  }
  auditoria_eventos {
    uuid id PK
    uuid empresa_id FK
    uuid corrente
    bigint sequencia
    jsonb ator
    text acao
    jsonb alvo
    jsonb origem
    timestamp_with_time_zone ocorrido_em
    text rastreio
    jsonb detalhes
    text hash_anterior
    text hash
    timestamp_with_time_zone copiado_em
  }
  acesso_aparelhos {
    uuid id PK
    uuid pessoa_id FK
    text etiqueta
    text nome
    timestamp_with_time_zone primeiro_acesso
    timestamp_with_time_zone ultimo_acesso
  }
  acesso_avisos {
    uuid id PK
    uuid pessoa_id FK
    text tipo
    uuid aparelho_id FK
    text aparelho_nome
    text ip
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone respondido_em
    text resposta
  }
  acesso_convites {
    uuid id PK
    uuid empresa_id FK
    uuid vinculo_id FK
    uuid pessoa_id FK
    text codigo
    uuid convidado_por FK
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone expira_em
    timestamp_with_time_zone usado_em
    timestamp_with_time_zone cancelado_em
  }
  acesso_convites_de_empresa {
    uuid id PK
    text nome
    text email
    text codigo
    uuid convidado_por FK
    timestamp_with_time_zone criado_em
    timestamp_with_time_zone expira_em
    timestamp_with_time_zone usado_em
    timestamp_with_time_zone cancelado_em
    uuid empresa_id FK
  }
  acesso_credenciais {
    uuid id PK
    uuid pessoa_id FK
    text provedor
    text conta_no_provedor
    text senha
    text token_acesso
    text token_renovacao
    text token_id
    timestamp_with_time_zone token_acesso_expira_em
    timestamp_with_time_zone token_renovacao_expira_em
    text escopo
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
  }
  acesso_dois_fatores {
    uuid id PK
    uuid pessoa_id FK
    text segredo
    text codigos_recuperacao
    boolean verificado
    integer falhas
    timestamp_with_time_zone travado_ate
  }
  acesso_limites {
    uuid id PK
    text chave
    integer pedidos
    bigint ultimo_pedido
  }
  acesso_passkeys {
    uuid id PK
    uuid pessoa_id FK
    text nome
    text chave_publica
    text credencial_id
    integer contador
    text tipo_aparelho
    boolean copia_na_nuvem
    text transportes
    text aaguid
    timestamp_with_time_zone criada_em
  }
  acesso_regras_da_plataforma {
    boolean unica PK
    boolean exigir_passkey_administradores
    uuid empresa_do_suporte_id FK
  }
  acesso_sessoes {
    uuid id PK
    uuid pessoa_id FK
    uuid empresa_id FK
    text token
    text ip
    text navegador
    timestamp_with_time_zone expira_em
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
    timestamp_with_time_zone dois_fatores_em
    text dois_fatores_metodo
    uuid aparelho_id FK
    timestamp_with_time_zone ultimo_uso_em
  }
  acesso_travas {
    text email PK
    integer falhas
    timestamp_with_time_zone ultima_falha
    timestamp_with_time_zone travada_ate
  }
  acesso_verificacoes {
    uuid id PK
    text identificador
    text valor
    timestamp_with_time_zone expira_em
    timestamp_with_time_zone criada_em
    timestamp_with_time_zone atualizada_em
  }
  empresas ||--o{ aceites_de_proposta : "empresa_id"
  empresas ||--o{ acessos_ao_portal : "empresa_id"
  empresas ||--o{ acontecimentos_de_chamado : "empresa_id"
  empresas ||--o{ acontecimentos_de_negocio : "empresa_id"
  empresas ||--o{ acontecimentos_de_tarefa : "empresa_id"
  empresas ||--o{ agenda_da_empresa : "empresa_id"
  empresas ||--o{ agendas_ligadas : "empresa_id"
  empresas ||--o{ agentes : "empresa_id"
  empresas ||--o{ agentes_da_parada : "empresa_id"
  empresas ||--o{ ajustes_de_permissao : "empresa_id"
  vinculos ||--o{ ajustes_de_permissao : "vinculo_id"
  pessoas ||--o{ ajustes_de_permissao : "feito_por"
  empresas ||--o{ alertas_de_evento : "empresa_id"
  empresas ||--o{ anexos : "empresa_id"
  empresas ||--o{ anexos_de_chamado : "empresa_id"
  empresas ||--o{ apps_das_integracoes : "empresa_id"
  empresas ||--o{ aprendizados_de_perda : "empresa_id"
  empresas ||--o{ aprovacoes : "empresa_id"
  empresas ||--o{ aprovacoes_no_telegram : "empresa_id"
  empresas ||--o{ aprovacoes_no_whatsapp : "empresa_id"
  empresas ||--o{ areas_do_vinculo : "empresa_id"
  vinculos ||--o{ areas_do_vinculo : "vinculo_id"
  empresas ||--o{ arquivos_de_conversa : "empresa_id"
  empresas ||--o{ arquivos_para_apagar : "empresa_id"
  empresas ||--o{ arquivos_recebidos : "empresa_id"
  empresas ||--o{ artigos_de_ajuda : "empresa_id"
  empresas ||--o{ assinaturas_de_push : "empresa_id"
  acesso_aparelhos ||--o{ assinaturas_de_push : "aparelho_id"
  empresas ||--o{ ausencias : "empresa_id"
  empresas ||--o{ avaliacoes_de_resposta : "empresa_id"
  empresas ||--o{ avisos : "empresa_id"
  empresas ||--o{ avisos_de_gasto : "empresa_id"
  empresas ||--o{ avisos_de_pagamento : "empresa_id"
  empresas ||--o{ baixas_financeiras : "empresa_id"
  empresas ||--o{ cadencias : "empresa_id"
  empresas ||--o{ canais_de_contato : "empresa_id"
  empresas ||--o{ canais_do_google : "empresa_id"
  empresas ||--o{ casos_de_prova : "empresa_id"
  empresas ||--o{ categorias_da_ajuda : "empresa_id"
  empresas ||--o{ categorias_de_chamado : "empresa_id"
  empresas ||--o{ categorias_financeiras : "empresa_id"
  empresas ||--o{ centrais_de_ajuda : "empresa_id"
  empresas ||--o{ centros_de_custo : "empresa_id"
  empresas ||--o{ chamados : "empresa_id"
  pessoas ||--o{ chamados : "pessoa_solicitante_id"
  empresas ||--o{ chamados : "empresa_de_origem_id"
  empresas ||--o{ chaves_de_agente : "empresa_id"
  empresas ||--o{ chaves_de_api : "empresa_id"
  empresas ||--o{ chaves_de_dados : "empresa_id"
  empresas ||--o{ clientes_no_gateway : "empresa_id"
  empresas ||--o{ cobrancas : "empresa_id"
  empresas ||--o{ codigos_do_portal : "empresa_id"
  empresas ||--o{ codigos_do_telegram : "empresa_id"
  pessoas ||--o{ codigos_do_telegram : "pessoa_id"
  empresas ||--o{ codigos_do_whatsapp : "empresa_id"
  pessoas ||--o{ codigos_do_whatsapp : "pessoa_id"
  empresas ||--o{ codigos_para_o_whatsapp : "empresa_id"
  empresas ||--o{ comentarios_com_o_cliente : "empresa_id"
  empresas ||--o{ comentarios_de_tarefa : "empresa_id"
  empresas ||--o{ comprovantes_financeiros : "empresa_id"
  empresas ||--o{ conexoes : "empresa_id"
  empresas ||--o{ configuracoes_de_voz : "empresa_id"
  pessoas ||--o{ configuracoes_de_voz : "atualizada_por"
  empresas ||--o{ configuracoes_do_atendimento : "empresa_id"
  empresas ||--o{ confirmacoes_de_identidade : "empresa_id"
  empresas ||--o{ confirmacoes_de_voz : "empresa_id"
  empresas ||--o{ consumo_de_ia : "empresa_id"
  pessoas ||--o{ consumo_de_ia : "pessoa_id"
  empresas ||--o{ contadores_da_api : "empresa_id"
  empresas ||--o{ contadores_de_agente : "empresa_id"
  empresas ||--o{ contas_de_ia : "empresa_id"
  empresas ||--o{ contas_de_pagamentos : "empresa_id"
  empresas ||--o{ contas_financeiras : "empresa_id"
  empresas ||--o{ contatos : "empresa_id"
  empresas ||--o{ contatos_de_evento : "empresa_id"
  empresas ||--o{ contatos_de_projeto : "empresa_id"
  empresas ||--o{ contatos_de_tarefa : "empresa_id"
  empresas ||--o{ contatos_em_organizacoes : "empresa_id"
  empresas ||--o{ contratos_financeiros : "empresa_id"
  empresas ||--o{ conversas : "empresa_id"
  empresas ||--o{ conversas_com_contatos : "empresa_id"
  empresas ||--o{ conversas_de_chamado : "empresa_id"
  empresas ||--o{ conversas_de_teste : "empresa_id"
  empresas ||--o{ criterios_de_qualificacao : "empresa_id"
  empresas ||--o{ dados_para_receber : "empresa_id"
  empresas ||--o{ documentos_de_conhecimento : "empresa_id"
  empresas ||--o{ emails_aos_contatos : "empresa_id"
  empresas ||--o{ emails_filtrados : "empresa_id"
  vinculos ||--o{ empresas : "id"
  empresas ||--o{ entregas_de_webhook : "empresa_id"
  empresas ||--o{ entregas_para_aprovar : "empresa_id"
  empresas ||--o{ envios_de_cadencia : "empresa_id"
  empresas ||--o{ envios_de_regua : "empresa_id"
  empresas ||--o{ episodios_de_contato : "empresa_id"
  empresas ||--o{ espacos : "empresa_id"
  empresas ||--o{ especialistas_do_canal : "empresa_id"
  empresas ||--o{ esperas_de_conexao : "empresa_id"
  empresas ||--o{ estados_de_prioridade : "empresa_id"
  empresas ||--o{ etapas_de_funil : "empresa_id"
  empresas ||--o{ etapas_do_especialista : "empresa_id"
  empresas ||--o{ etiquetas : "empresa_id"
  empresas ||--o{ etiquetas_da_midia : "empresa_id"
  empresas ||--o{ etiquetas_de_conhecimento_do_agente : "empresa_id"
  empresas ||--o{ etiquetas_de_contato : "empresa_id"
  empresas ||--o{ etiquetas_de_item_do_catalogo : "empresa_id"
  empresas ||--o{ etiquetas_de_tarefa : "empresa_id"
  empresas ||--o{ etiquetas_do_documento : "empresa_id"
  empresas ||--o{ eventos : "empresa_id"
  empresas ||--o{ eventos_a_enviar : "empresa_id"
  empresas ||--o{ eventos_no_google : "empresa_id"
  empresas ||--o{ eventos_para_rotinas : "empresa_id"
  empresas ||--o{ execucoes_de_agente : "empresa_id"
  empresas ||--o{ execucoes_de_rotina : "empresa_id"
  empresas ||--o{ exemplos_de_resposta : "empresa_id"
  empresas ||--o{ exemplos_usados : "empresa_id"
  empresas ||--o{ expedientes : "empresa_id"
  empresas ||--o{ fatos_de_contato : "empresa_id"
  empresas ||--o{ fatos_usados : "empresa_id"
  empresas ||--o{ feriados_do_atendimento : "empresa_id"
  empresas ||--o{ fichas_de_contato : "empresa_id"
  empresas ||--o{ filas_de_atendimento : "empresa_id"
  empresas ||--o{ funis : "empresa_id"
  empresas ||--o{ horarios_ocupados : "empresa_id"
  empresas ||--o{ identificadores_de_contato : "empresa_id"
  empresas ||--o{ imagens_de_artigo : "empresa_id"
  empresas ||--o{ indicios_tirados : "empresa_id"
  empresas ||--o{ inscricoes_em_cadencia : "empresa_id"
  empresas ||--o{ itens_da_midia : "empresa_id"
  empresas ||--o{ itens_da_proposta : "empresa_id"
  empresas ||--o{ itens_de_checklist : "empresa_id"
  empresas ||--o{ itens_do_catalogo : "empresa_id"
  empresas ||--o{ itens_do_negocio : "empresa_id"
  empresas ||--o{ itens_do_pacote : "empresa_id"
  empresas ||--o{ itens_dos_contratos_financeiros : "empresa_id"
  empresas ||--o{ lancamentos_financeiros : "empresa_id"
  empresas ||--o{ layouts_de_tela : "empresa_id"
  empresas ||--o{ leituras_de_email : "empresa_id"
  empresas ||--o{ lembretes_ao_contato : "empresa_id"
  empresas ||--o{ links_de_agendamento : "empresa_id"
  empresas ||--o{ links_de_pagamento : "empresa_id"
  empresas ||--o{ listas : "empresa_id"
  empresas ||--o{ logos_de_empresa : "empresa_id"
  pessoas ||--o{ logos_de_empresa : "enviado_por_pessoa_id"
  empresas ||--o{ marcacoes_pelo_link : "empresa_id"
  empresas ||--o{ marcas_de_criterio : "empresa_id"
  empresas ||--o{ membros_da_fila : "empresa_id"
  empresas ||--o{ membros_de_projeto : "empresa_id"
  empresas ||--o{ memorias : "empresa_id"
  empresas ||--o{ memorias_usadas : "empresa_id"
  empresas ||--o{ mencoes_de_comentario : "empresa_id"
  comentarios_de_tarefa ||--o{ mencoes_de_comentario : "comentario_id"
  empresas ||--o{ mensagens_com_contatos : "empresa_id"
  empresas ||--o{ mensagens_de_conversa : "empresa_id"
  empresas ||--o{ mensagens_de_teste : "empresa_id"
  empresas ||--o{ midias_comerciais : "empresa_id"
  empresas ||--o{ modelos_de_conta_de_ia : "empresa_id"
  empresas ||--o{ motivos_de_perda : "empresa_id"
  empresas ||--o{ mudancas_em_prova : "empresa_id"
  empresas ||--o{ negocios : "empresa_id"
  etapas_de_funil ||--o{ negocios : "funil_id"
  empresas ||--o{ pacotes_do_catalogo : "empresa_id"
  pessoas ||--o{ papeis_plataforma : "pessoa_id"
  empresas ||--o{ paradas_de_agentes : "empresa_id"
  empresas ||--o{ participantes_de_evento : "empresa_id"
  empresas ||--o{ passos_de_cadencia : "empresa_id"
  empresas ||--o{ passos_de_execucao : "empresa_id"
  consumo_de_ia ||--o{ passos_de_execucao : "consumo_id"
  empresas ||--o{ passos_de_regua : "empresa_id"
  empresas ||--o{ pedidos_da_central : "empresa_id"
  empresas ||--o{ pedidos_de_codigo_no_telegram : "empresa_id"
  empresas ||--o{ pedidos_de_codigo_no_whatsapp : "empresa_id"
  empresas ||--o{ pedidos_de_conexao : "empresa_id"
  empresas ||--o{ pedidos_do_balao : "empresa_id"
  empresas ||--o{ perfis_de_cliente_ideal : "empresa_id"
  empresas ||--o{ pesquisas_de_satisfacao : "empresa_id"
  empresas ||--o{ pessoas : "ultima_empresa_id"
  empresas ||--o{ portais_do_cliente : "empresa_id"
  empresas ||--o{ preferencias_de_notificacao : "empresa_id"
  empresas ||--o{ preferencias_de_voz : "empresa_id"
  empresas ||--o{ projetos : "empresa_id"
  empresas ||--o{ propostas : "empresa_id"
  empresas ||--o{ provas : "empresa_id"
  empresas ||--o{ provas_de_fato : "empresa_id"
  empresas ||--o{ rascunhos_de_email : "empresa_id"
  empresas ||--o{ rascunhos_de_formulario : "empresa_id"
  empresas ||--o{ reembolsos : "empresa_id"
  empresas ||--o{ regras_da_cobranca : "empresa_id"
  empresas ||--o{ regras_de_agente : "empresa_id"
  empresas ||--o{ regras_de_cadencia : "empresa_id"
  empresas ||--o{ regras_de_prazo : "empresa_id"
  empresas ||--o{ regras_financeiras_dos_agentes : "empresa_id"
  empresas ||--o{ reguas_de_cobranca : "empresa_id"
  empresas ||--o{ repeticoes_financeiras : "empresa_id"
  empresas ||--o{ respostas_prontas : "empresa_id"
  empresas ||--o{ resultados_da_prova : "empresa_id"
  empresas ||--o{ resumos_da_venda_sem_humano : "empresa_id"
  empresas ||--o{ resumos_de_conversa : "empresa_id"
  empresas ||--o{ rotinas : "empresa_id"
  empresas ||--o{ seguidores_de_tarefa : "empresa_id"
  empresas ||--o{ sessoes_de_agente : "empresa_id"
  empresas ||--o{ sessoes_de_voz : "empresa_id"
  empresas ||--o{ sessoes_do_portal : "empresa_id"
  empresas ||--o{ skills : "empresa_id"
  empresas ||--o{ skills_do_agente : "empresa_id"
  empresas ||--o{ status_de_projeto : "empresa_id"
  empresas ||--o{ sugestoes_de_juntar : "empresa_id"
  empresas ||--o{ sugestoes_de_resposta : "empresa_id"
  empresas ||--o{ sugestoes_do_chamado : "empresa_id"
  empresas ||--o{ tarefas : "empresa_id"
  empresas ||--o{ tarefas_de_chamado : "empresa_id"
  empresas ||--o{ tetos_de_gasto : "empresa_id"
  empresas ||--o{ times_de_vendas : "empresa_id"
  empresas ||--o{ transferencias_financeiras : "empresa_id"
  empresas ||--o{ trechos_de_artigo : "empresa_id"
  empresas ||--o{ trechos_de_conhecimento : "empresa_id"
  empresas ||--o{ versoes_da_memoria : "empresa_id"
  empresas ||--o{ versoes_de_instrucoes : "empresa_id"
  empresas ||--o{ versoes_de_skills : "empresa_id"
  empresas ||--o{ vinculos : "empresa_id"
  pessoas ||--o{ vinculos : "pessoa_id"
  empresas ||--o{ vinculos_do_telegram : "empresa_id"
  pessoas ||--o{ vinculos_do_telegram : "pessoa_id"
  empresas ||--o{ vinculos_do_whatsapp : "empresa_id"
  pessoas ||--o{ vinculos_do_whatsapp : "pessoa_id"
  empresas ||--o{ visitantes_do_site : "empresa_id"
  empresas ||--o{ visoes_de_contatos : "empresa_id"
  empresas ||--o{ visoes_de_conversas : "empresa_id"
  empresas ||--o{ visoes_salvas : "empresa_id"
  empresas ||--o{ webhooks : "empresa_id"
  empresas ||--o{ auditoria_eventos : "empresa_id"
  pessoas ||--o{ acesso_aparelhos : "pessoa_id"
  pessoas ||--o{ acesso_avisos : "pessoa_id"
  acesso_aparelhos ||--o{ acesso_avisos : "aparelho_id"
  empresas ||--o{ acesso_convites : "empresa_id"
  vinculos ||--o{ acesso_convites : "vinculo_id"
  pessoas ||--o{ acesso_convites : "pessoa_id"
  pessoas ||--o{ acesso_convites : "convidado_por"
  pessoas ||--o{ acesso_convites_de_empresa : "convidado_por"
  empresas ||--o{ acesso_convites_de_empresa : "empresa_id"
  pessoas ||--o{ acesso_credenciais : "pessoa_id"
  pessoas ||--o{ acesso_dois_fatores : "pessoa_id"
  pessoas ||--o{ acesso_passkeys : "pessoa_id"
  empresas ||--o{ acesso_regras_da_plataforma : "empresa_do_suporte_id"
  pessoas ||--o{ acesso_sessoes : "pessoa_id"
  empresas ||--o{ acesso_sessoes : "empresa_id"
  acesso_aparelhos ||--o{ acesso_sessoes : "aparelho_id"
```

## Marcas

| Marca | Significa |
| --- | --- |
| `empresa` | Dado da empresa |
| `pessoal` | Dado pessoal (LGPD) |
| `sensivel` | Dado pessoal sensível (LGPD, art. 5º, II) |
| `sistema` | Controle técnico do sistema |

## Dicionário de dados

### aceites_de_proposta

O aceite de cada proposta (um só): as provas e o comprovante.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| proposta_id | uuid | sim |  | sistema | A versão aceita. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| confirmacao_id | uuid | sim |  | sistema | A confirmação de identidade usada. |
| nome | text | sim |  | pessoal | O nome de quem aceitou. |
| aceito_em | timestamp with time zone | sim | `now()` | sistema | Quando aceitou. |
| ip | text | não |  | pessoal | O IP de quem aceitou. |
| aparelho | text | não |  | pessoal | O navegador de quem aceitou. |
| pdf_sha256 | text | sim |  | sistema | A impressão digital do PDF aceito. |
| comprovante_caminho | text | não |  | sistema | Onde o comprovante (PDF) está no depósito. |
| comprovante_sha256 | text | não |  | sistema | Impressão digital do comprovante. |

### acessos_ao_portal

Quem entra no portal do cliente (M11-07): um contato do tipo pessoa por linha. Cliente do portal não é usuário do plano.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| contato_id | uuid | sim |  | sistema | O contato (pessoa) que entra. |
| situacao | text | sim | `'ativo'::text` | sistema | ativo ou tirado (pela equipe). |
| ve_tudo_da_organizacao | boolean | sim | `false` | empresa | Se vê os chamados, projetos e faturas das organizações dele, e não só os dele. |
| origem | text | sim |  | sistema | convite (pela ficha), chamado ou projeto (automático). |
| criado_por | uuid | não |  | sistema | Quem deu o acesso (pessoa); nulo: automático. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o acesso foi dado. |
| convidado_em | timestamp with time zone | não |  | sistema | O último convite mandado por e-mail. |
| ultimo_acesso_em | timestamp with time zone | não |  | sistema | A última entrada no portal. |
| tirado_por | uuid | não |  | sistema | Quem tirou o acesso (pessoa). |
| tirado_em | timestamp with time zone | não |  | sistema | Quando o acesso foi tirado. |

### acontecimentos_de_chamado

A linha do tempo de cada chamado (M11-01): abertura, respostas, notas internas, mensagens do cliente e mudanças.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| chamado_id | uuid | sim |  | sistema | Chamado. |
| tipo | text | sim |  | sistema | criou, resposta, nota (interna), mensagem_do_cliente, mudou, ligou, desligou, reabriu, fechou_sozinho, anexou, juntou, foi_juntado, dividiu, veio_de, criou_tarefa ou apagou_anexo. |
| contato_id | uuid | não |  | sistema | O contato, quando foi ele quem escreveu. |
| pessoa_id | uuid | não |  | sistema | Pessoa da equipe que fez, ou em nome de quem o agente agiu. |
| agente_id | uuid | não |  | sistema | Agente que fez, se foi um agente. |
| texto | text | não |  | pessoal | O texto da resposta, da nota ou da mensagem. |
| detalhes | jsonb | sim | `'{}'::jsonb` | empresa | O que mudou (campos com antes e depois), o item ligado ou desligado, sem texto livre. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando aconteceu. |

### acontecimentos_de_negocio

A linha do tempo de cada negócio: criou, mudou, moveu, ganhou, perdeu, reabriu, avaliou (nota), marcou reunião e criou tarefa (o agente de atendimento, para a equipe).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| negocio_id | uuid | sim |  | sistema | Negócio. |
| tipo | text | sim |  | sistema | O que aconteceu. |
| pessoa_id | uuid | não |  | sistema | Quem fez (pessoa), ou em nome de quem o agente agiu. |
| agente_id | uuid | não |  | sistema | Agente que fez, se foi um agente. |
| de_etapa_id | uuid | não |  | sistema | Etapa de antes (ao mover). |
| para_etapa_id | uuid | não |  | sistema | Etapa de depois (ao mover). |
| detalhes | jsonb | sim | `'{}'::jsonb` | empresa | Campos que mudaram, motivo da perda (sem texto livre). |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando aconteceu. |

### acontecimentos_de_tarefa

O que aconteceu em cada tarefa, para a linha do tempo. Só se acrescenta; detalhes com ids e valores fixos, sem texto.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do acontecimento (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma da tarefa). Aponta para empresas.id. |
| tarefa_id | uuid | sim |  | sistema | Tarefa. |
| autor_pessoa_id | uuid | não |  | sistema | Pessoa que fez. Os dois vazios: o sistema. |
| autor_agente_id | uuid | não |  | sistema | Agente que fez. |
| tipo | text | sim |  | sistema | O que aconteceu (criou, mudou_status, trocou_responsavel...). |
| detalhes | jsonb | sim | `'{}'::jsonb` | sistema | Ids e valores fixos do acontecimento (de, para...). |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando aconteceu. |

### agenda_da_empresa

O expediente padrão da empresa e o controle dos feriados nacionais que entram sozinhos (decisão 0154).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| expediente_padrao | jsonb | não |  | empresa | Expediente de quem não preencheu o seu, por dia da semana ("0" domingo a "6" sábado), com os intervalos HH:MM no fuso de cada pessoa (nulo: o horário do atendimento). |
| nacionais_ate | smallint | não |  | sistema | Até que ano os feriados nacionais do Brasil já entraram sozinhos na lista. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |
| lembretes_ao_contato | jsonb | não |  | empresa | O padrão dos lembretes aos contatos dos eventos (nulo: 1 dia e 1 hora antes, por WhatsApp e e-mail). |

### agendas_ligadas

As agendas do Google que cada pessoa escolheu, de cada conta ligada, com o modo e a principal (decisão 0153).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da agenda. Aponta para empresas.id. |
| conexao_id | uuid | sim |  | sistema | A conta do Google (conexão da pessoa) de onde vem a agenda. |
| pessoa_id | uuid | sim |  | sistema | A dona da agenda (a dona da conexão). |
| id_no_google | text | sim |  | sistema | O id da agenda no Google. |
| nome | text | sim |  | pessoal | O nome da agenda no Google. |
| cor | text | não |  | pessoal | A cor da agenda no Google. |
| fuso | text | sim | `'UTC'::text` | sistema | O fuso da agenda no Google (vale para o evento que vem sem fuso). |
| modo | text | sim |  | pessoal | completa: título, detalhes e mudanças nos dois lados. so_ocupado: só o começo e o fim. |
| principal | boolean | sim | `false` | pessoal | A agenda em que os eventos novos do Mago OS são criados (uma por pessoa). |
| pode_escrever | boolean | sim | `true` | sistema | A pessoa pode criar e mudar eventos nela no Google. |
| ponto_da_leitura | text | não |  | sistema | O syncToken do Google: a próxima leitura traz só o que mudou depois dele. |
| proxima_em | timestamp with time zone | sim | `now()` | sistema | Quando a agenda é lida de novo. |
| sincronizada_em | timestamp with time zone | não |  | sistema | A última leitura que deu certo. |
| erro | text | não |  | sistema | O que deu errado na última leitura, em texto curto e sem segredo. |
| ligada_em | timestamp with time zone | sim | `now()` | sistema | Quando a pessoa ligou a agenda. |

### agentes

Agentes de IA da empresa. No M2 só externos (rodam fora e entram pelo MCP), sempre com uma pessoa responsável.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do agente (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do agente. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome do agente nas telas (ex.: Claude no Mac). |
| descricao | text | não |  | empresa | Para que serve o agente. |
| tipo | text | sim | `'externo'::text` | empresa | externo: roda fora e entra pelo MCP. interno: roda dentro do Mago OS (M4-02). |
| onde_roda | text | não |  | empresa | Onde o agente roda, em texto livre (ex.: VPS01, Mac do Sandro). |
| responsavel_id | uuid | sim |  | sistema | Pessoa da empresa que responde pelo agente e recebe os avisos dele. |
| situacao | text | sim | `'ativo'::text` | empresa | ativo, pausado (sem tarefa nova) ou desligado (parado de vez). |
| minutos_sem_sinal | integer | sim | `15` | empresa | Minutos sem sinal de vida até a tarefa pegada voltar para A fazer (M2-04). |
| ultimo_sinal_em | timestamp with time zone | não |  | sistema | Último pedido do agente (sinal de vida, M2-04). |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o agente foi cadastrado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança no cadastro. |
| desligado_em | timestamp with time zone | não |  | sistema | Quando o agente foi desligado. |
| modelo_principal_conta_id | uuid | não |  | empresa | Conta de IA do modelo principal (agentes internos, M4). |
| modelo_principal | text | não |  | empresa | Modelo principal do agente. |
| modelo_reserva_conta_id | uuid | não |  | empresa | Conta de IA do modelo reserva (entra se o principal falhar ou chegar no teto). |
| modelo_reserva | text | não |  | empresa | Modelo reserva do agente. |
| papel | text | não |  | empresa | Agente interno: coordenador (porta de entrada), especialista ou atendimento (fala com clientes, M8-05). |
| especialidade | text | não |  | empresa | Especialista: a área dele (no M4, gerente_de_projetos). |
| responde_a_id | uuid | não |  | empresa | Especialista: o coordenador a quem responde. |
| limite_de_rodadas | integer | não |  | empresa | Agente interno: rodadas por execução (vazio: o padrão, 30). |
| limite_de_minutos | integer | não |  | empresa | Agente interno: minutos por execução (vazio: o padrão, 10). |
| canais | text | sim | `'os_dois'::text` | empresa | Por onde a chave do agente externo entra: mcp, api ou os_dois. |
| modelo_pronto | text | não |  | sistema | De que modelo pronto o agente nasceu (sdr, M9-06; negociacao, M9-07); vazio nos outros, inclusive no Atendimento. |
| copia_do_modelo | text | não |  | empresa | O modelo pronto de que o agente é cópia (sdr ou negociacao), para voltar ao texto original. |
| prova_semanal | boolean | sim | `false` | empresa | A prova roda toda semana (M12-09), ligada pelo administrador. Começa desligada. |
| lista_de_ferramentas | text | sim | `'essenciais'::text` | empresa | O que o servidor MCP lista para o agente externo: essenciais ou todas (M12-11). Qualquer ferramenta responde pelo nome. |
| leituras_por_hora | integer | não |  | empresa | Agente externo: registros que ele lê por hora antes de ser pausado (M12-12). Vazio: o padrão (500). |
| leituras_por_hora_temporario | integer | não |  | empresa | Agente externo: o limite de leitura por um tempo, que vale até leituras_temporario_ate (M12-12). |
| leituras_temporario_ate | timestamp with time zone | não |  | empresa | Até quando vale o limite de leitura por um tempo; depois volta sozinho ao fixo (M12-12). |
| pausado_por_limite | text | não |  | sistema | O agente externo foi pausado por passar do limite de leitura ou de pedidos (M12-12). Some quando a situação muda. |
| pausado_por_limite_em | timestamp with time zone | não |  | sistema | Quando o agente externo passou do limite e foi pausado (M12-12). |
| pausado_pela_chave_id | uuid | não |  | sistema | A chave que estava em uso quando o agente passou do limite, para o botão Revogar a chave (M12-12). |
| voz | jsonb | não |  | empresa | A voz do agente nas respostas em áudio (M12-14): { nome, velocidade }; nulo: a voz padrão da conta da empresa que fala. |

### agentes_da_parada

Os agentes que estavam ativos e a parada pausou (só eles voltam ao retomar).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| parada_id | uuid | sim |  | sistema | A parada. Chave primária. |
| agente_id | uuid | sim |  | sistema | O agente pausado pela parada. Chave primária. |
| retomado_em | timestamp with time zone | não |  | sistema | Quando voltou ao trabalho (vazio: continua parado). |
| retomado_por | uuid | não |  | sistema | Pessoa que retomou. |

### ajustes_de_permissao

Ajustes que o administrador faz nas permissões de uma pessoa, por módulo e ação, por cima do perfil dela.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do ajuste (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do ajuste. Aponta para empresas.id. |
| vinculo_id | uuid | sim |  | sistema | Vínculo (pessoa na empresa) ajustado. Aponta para vinculos.id. |
| modulo | text | sim |  | empresa | Módulo ajustado (ex.: crm, pessoas). |
| acao | text | sim |  | empresa | Ação ajustada: ver, criar, editar, aprovar, excluir ou ver_sensiveis. |
| alcance | text | sim |  | empresa | Alcance dado: nada, meus (itens), equipe ou tudo. |
| feito_por | uuid | sim |  | sistema | Pessoa que fez o ajuste. Aponta para pessoas.id. |
| feito_em | timestamp with time zone | sim | `now()` | sistema | Quando o ajuste foi feito. |

### alertas_de_evento

Os alertas de evento já mandados (M5-07): cada um vai uma vez só por começo de ocorrência, pessoa e minutos. 30 dias.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa do evento. Aponta para empresas.id. |
| evento_id | uuid | sim |  | sistema | O evento (ou a série). Chave primária. |
| pessoa_id | uuid | sim |  | sistema | Quem recebeu. Chave primária. |
| inicio_da_ocorrencia | timestamp with time zone | sim |  | sistema | O começo da ocorrência alertada (se o horário mudar, o alerta novo vale para o começo novo). Chave primária. |
| minutos | integer | sim |  | sistema | Quantos minutos antes. Chave primária. |
| enviado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi mandado. |

### anexos

Arquivos anexados às tarefas e aos comentários. O arquivo fica no depósito; aqui ficam os dados e a situação.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do anexo (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do anexo. Aponta para empresas.id. |
| tarefa_id | uuid | sim |  | sistema | Tarefa do anexo (o anexo some junto com ela). |
| comentario_id | uuid | não |  | sistema | Comentário do anexo, quando é de um comentário (some junto com ele). |
| nome | text | sim |  | empresa | Nome do arquivo, como veio do aparelho. |
| tipo | text | sim |  | empresa | Tipo do arquivo (MIME). |
| tamanho | bigint | sim |  | empresa | Tamanho em bytes (até 25 MB). |
| situacao | text | sim | `'enviando'::text` | sistema | enviando, verificando (antivírus), disponivel ou bloqueado. |
| caminho | text | sim |  | sistema | Caminho do arquivo no depósito (separado por empresa; na quarentena até o antivírus liberar). |
| enviado_por_pessoa_id | uuid | não |  | sistema | Pessoa que enviou. |
| enviado_por_agente_id | uuid | não |  | sistema | Agente que enviou (Fase 2). |
| enviado_em | timestamp with time zone | sim | `now()` | sistema | Quando o envio começou. |
| verificado_em | timestamp with time zone | não |  | sistema | Quando o antivírus terminou. |
| achado_do_antivirus | text | não |  | sistema | O que o antivírus achou, quando bloqueou (nome da ameaça). |
| descricao | text | não |  | empresa | O que é o arquivo, numa frase (opcional). |
| canal | text | sim | `'app'::text` | sistema | Por onde o anexo entrou: app, telegram ou whatsapp. |
| descrito_por_pessoa_id | uuid | não |  | sistema | Quem escreveu a descrição por último (vazio: quem enviou, ou o agente que anexou). Conta como texto de outros. |

### anexos_de_chamado

Anexos de cada chamado (M11-01): imagens e PDF. O arquivo fica no depósito, já conferido pelo antivírus.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do anexo. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| chamado_id | uuid | sim |  | sistema | Chamado. |
| nome | text | sim |  | pessoal | Nome do arquivo. |
| tipo | text | sim |  | sistema | Formato: image/jpeg, image/png, image/webp ou application/pdf. |
| tamanho | bigint | sim |  | sistema | Tamanho em bytes (até 25 MB). |
| caminho | text | sim |  | sistema | Onde o arquivo está no depósito. |
| enviado_por_pessoa_id | uuid | não |  | sistema | Pessoa que anexou. |
| enviado_por_agente_id | uuid | não |  | sistema | Agente que anexou. |
| enviado_por_contato_id | uuid | não |  | sistema | Contato que anexou (pelo portal). |
| enviado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi anexado. |

### apps_das_integracoes

O app da própria empresa num provedor (M13-06): hoje o app interno do Google Workspace, criado pelo administrador dela, para as caixas de e-mail.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona do app. Aponta para empresas.id. |
| provedor | text | sim |  | sistema | O provedor (ex.: email_workspace). |
| cliente_id | text | sim |  | empresa | O ID do cliente do app (não é segredo). |
| segredo_cifrado | bytea | sim |  | sensivel | O segredo do cliente do app, cifrado no cofre. Nunca volta para a tela. |
| guardado_por | uuid | não |  | sistema | Quem guardou. |
| guardado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi guardado. |

### aprendizados_de_perda

O motivo de perda repetido que já virou memória da empresa (M12-03): no máximo uma por motivo.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| motivo_id | uuid | sim |  | empresa | O motivo da perda. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| memoria_id | uuid | não |  | sistema | A memória da empresa (nula: a equipe apagou, ou já existia uma parecida). |
| negocios | integer | sim |  | sistema | Quantos negócios perdidos pelo motivo havia quando a memória nasceu. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando. |

### aprovacoes

Pedidos de aprovação de ações de agentes (M4-03). A ação só acontece se alguém aprovar.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do pedido (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do agente. Aponta para empresas.id. |
| agente_id | uuid | sim |  | sistema | Agente que pediu. |
| execucao_id | uuid | não |  | sistema | Execução do agente interno (os externos não têm). |
| pedido_por | uuid | sim |  | sistema | Em nome de quem o agente agia. |
| acao | text | sim |  | empresa | A ação (nome da ferramenta). |
| tarefa_id | uuid | não |  | sistema | Tarefa da ação, se houver. |
| parametros | jsonb | sim |  | empresa | Os parâmetros exatos que vão ser usados. |
| resumo | text | sim |  | empresa | O que vai acontecer, numa frase montada pelo núcleo. |
| motivo | text | não |  | empresa | Por que, nas palavras do agente (mostrado só como texto). |
| conferencia | text | sim |  | sistema | Resumo SHA-256 dos parâmetros, conferido antes de executar. |
| situacao | text | sim | `'pendente'::text` | sistema | pendente, aprovada, recusada, vencida ou falhou. |
| decidida_por | uuid | não |  | sistema | Quem aprovou ou recusou. |
| decidida_em | timestamp with time zone | não |  | sistema | Quando foi decidida (ou venceu). |
| observacao | text | não |  | empresa | Motivo da recusa, ou o erro quando a ação aprovada falhou. |
| resultado | jsonb | não |  | empresa | O que a ação aprovada devolveu. |
| editada | boolean | sim | `false` | sistema | Quem aprovou mudou os parâmetros antes. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando o agente pediu. |
| vence_em | timestamp with time zone | sim | `(now() + '24:00:00'::interval)` | sistema | Depois disso, sem decisão, o pedido vence e a ação não acontece. |
| por_texto_de_outros | boolean | sim | `false` | sistema | Pedido porque o agente leu texto de outra pessoa antes (a regra dizia executa). |
| conversa_id | uuid | não |  | empresa | A conversa com o agente interno em que o pedido nasceu, quando quem pediu estava nela (decisão 0146). Nula: pedido de tarefa, rotina ou atendimento. |
| na_conversa_ate | timestamp with time zone | não |  | sistema | Até quando o pedido espera a confirmação na conversa, sem aviso (decisão 0146). Nula: pedido comum, com aviso. |

### aprovacoes_no_telegram

Pedidos de aprovação mandados ao Telegram de cada pessoa (M5-04), com a conferência que ela viu.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| aprovacao_id | uuid | sim |  | sistema | O pedido de aprovação. Chave primária. |
| pessoa_id | uuid | sim |  | sistema | Quem recebeu no Telegram. Chave primária. |
| chat_id | bigint | sim |  | pessoal | A conversa do Telegram da pessoa. |
| mensagem_id | bigint | não |  | sistema | Número da mensagem no Telegram (vazio enquanto está sendo mandada). |
| conferencia | text | sim |  | sistema | Resumo SHA-256 dos parâmetros que a mensagem mostrou: aprovar pelo Telegram aprova exatamente isto. |
| enviada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi mandada. |
| atualizada_em | timestamp with time zone | não |  | sistema | Quando a mensagem foi editada com a decisão, sem os botões (vazio: o pedido ainda está aberto). |

### aprovacoes_no_whatsapp

Os pedidos de aprovação mandados pelo WhatsApp (M8-09), com a conferência mostrada a cada pessoa.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa do pedido. Chave primária. |
| aprovacao_id | uuid | sim |  | sistema | O pedido de aprovação. Chave primária. |
| pessoa_id | uuid | sim |  | sistema | A quem foi. Chave primária. |
| mensagem_id | text | não |  | sistema | O id da mensagem na Meta. |
| conferencia | text | sim |  | sistema | A conferência do pedido que a pessoa viu. |
| enviada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi. |
| atualizada_em | timestamp with time zone | não |  | sistema | Quando a decisão foi avisada por lá. |

### areas_do_vinculo

As áreas (equipes) de cada pessoa na empresa, sem limite, e o papel dela em cada uma: gestora ou membro.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa do vínculo. Aponta para empresas.id. |
| vinculo_id | uuid | sim |  | sistema | Vínculo (pessoa na empresa). Chave primária. |
| area | text | sim |  | empresa | Área (ex.: comercial). Chave primária. |
| papel | text | sim |  | empresa | gestor: vê e age como gestor naquela área; membro: como funcionário daquela área. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a pessoa entrou na área. |

### arquivos_de_conversa

Foto, documento ou áudio de uma mensagem com contato (M8-03), conferido pelo antivírus e apagado depois do prazo.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da conversa. Aponta para empresas.id. |
| mensagem_id | uuid | sim |  | sistema | A mensagem do arquivo. |
| nome | text | sim |  | pessoal | Nome do arquivo (limpo antes de gravar). |
| tipo | text | sim |  | sistema | Tipo do arquivo (MIME). |
| tamanho | bigint | não |  | sistema | Tamanho em bytes. |
| situacao | text | sim |  | sistema | disponivel, bloqueado (antivírus), grande_demais (mais de 25 MB), nao_baixado ou apagado (prazo). |
| caminho | text | não |  | sistema | Onde está no depósito (só o disponível). |
| achado_do_antivirus | text | não |  | sistema | O que o antivírus achou. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando chegou ou foi enviado. |
| apagar_em | timestamp with time zone | sim | `(now() + '180 days'::interval)` | sistema | Quando o arquivo é apagado (o texto da mensagem fica). |
| segundos | integer | não |  | sistema | No áudio: a duração, como o WhatsApp informa. |
| descricao_da_ia | text | não |  | pessoal | A descrição da foto feita pela IA para o agente cujo modelo não lê imagens (M12-10): dado de fora. |
| descrita_em | timestamp with time zone | não |  | sistema | Quando a IA descreveu a foto. |
| texto_do_pdf | text | não |  | pessoal | O texto das primeiras páginas do PDF do cliente, tirado pelo servidor para o agente (decisão 0140): dado de fora. |
| texto_tirado_em | timestamp with time zone | não |  | sistema | Quando o texto do PDF foi tirado. |

### arquivos_para_apagar

Arquivos do depósito que precisam ser apagados (anexo excluído, ou junto com a tarefa ou o comentário). A fila apaga.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do arquivo. Aponta para empresas.id. |
| caminho | text | sim |  | sistema | Caminho no depósito. |
| desde | timestamp with time zone | sim | `now()` | sistema | Desde quando espera. |

### arquivos_recebidos

Caixa de arquivos recebidos por qualquer canal (Telegram, WhatsApp, app), esperando uso por até 24 horas (M5-03, M10-09). Só quem mandou usa, uma vez: vira anexo ou comprovante.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (vai ao agente para anexar). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da conversa em que o arquivo chegou. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Quem mandou o arquivo. |
| nome | text | sim |  | empresa | Nome do arquivo (o do aparelho, ou foto-<data>.jpg). |
| tipo | text | sim |  | sistema | Tipo do arquivo (MIME). |
| tamanho | bigint | não |  | sistema | Bytes (no Telegram, quando ele informa). |
| id_no_canal | text | não |  | sensivel | Número do arquivo no Telegram (com ele e o token do bot, dá para baixar). Só no canal telegram. |
| situacao | text | sim | `'esperando'::text` | sistema | esperando (sem uso), anexado (virou anexo), usado (virou comprovante de reembolso) ou vencido (passou das 24 horas). |
| anexo_id | uuid | não |  | sistema | O anexo que o arquivo virou. |
| recebido_em | timestamp with time zone | sim | `now()` | sistema | Quando chegou. |
| vence_em | timestamp with time zone | sim |  | sistema | Até quando espera uma tarefa. |
| antivirus_conferido_em | timestamp with time zone | não |  | sistema | Quando o resultado do antivírus do anexo foi conferido (e, se bloqueou, avisado no Telegram). |
| canal | text | sim | `'telegram'::text` | sistema | Por onde chegou: telegram, whatsapp ou app. |
| caminho | text | não |  | sistema | Onde o arquivo guardado está no depósito (WhatsApp e app), até vencer ou ser usado. |

### artigos_de_ajuda

Os artigos e as perguntas frequentes da central de ajuda (M11-06). Só o publicado aparece na página pública.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do artigo. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| categoria_id | uuid | não |  | empresa | Categoria (nula: sem categoria). |
| tipo | text | sim |  | empresa | artigo (página própria) ou pergunta (pergunta frequente, abre na lista). |
| titulo | text | sim |  | empresa | Título (ou a pergunta). |
| texto | text | sim |  | empresa | O texto (Markdown simples, com imagens da própria central). |
| situacao | text | sim | `'rascunho'::text` | empresa | rascunho (só a equipe vê) ou publicado. |
| ordem | integer | sim | `0` | empresa | A posição dentro da categoria (menor primeiro). |
| escrito_por | uuid | não |  | sistema | A pessoa que escreveu. |
| escrito_por_agente_id | uuid | não |  | sistema | O agente que sugeriu (sugerir_artigo). |
| sugerido_do_chamado_id | uuid | não |  | sistema | O chamado resolvido de onde veio a sugestão. |
| publicado_por | uuid | não |  | sistema | A pessoa que publicou. |
| publicado_em | timestamp with time zone | não |  | sistema | Quando foi publicado (nulo no rascunho). |
| leituras | integer | sim | `0` | sistema | Quantas vezes a página pública do artigo foi aberta. |
| ajudou | integer | sim | `0` | sistema | Quantos responderam "isto ajudou? sim". |
| nao_ajudou | integer | sim | `0` | sistema | Quantos responderam "isto ajudou? não". |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança no texto. |

### assinaturas_de_push

Push ligado em cada aparelho (Web Push). Desconectar ou apagar o aparelho apaga a assinatura.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da assinatura (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa cujos avisos vão para este aparelho. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Pessoa dona do aparelho. |
| aparelho_id | uuid | sim |  | sistema | Aparelho do login (o mesmo da tela Meus aparelhos). Aponta para acesso.aparelhos.id. |
| endpoint | text | sim |  | sensivel | Endereço de entrega do serviço de push do navegador. |
| p256dh | text | sim |  | sensivel | Chave pública do navegador para cifrar a mensagem. |
| auth | text | sim |  | sensivel | Segredo de autenticação do navegador. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando o push foi ligado neste aparelho. |
| ultimo_envio_em | timestamp with time zone | não |  | sistema | Último push entregue. |

### ausencias

Os dias inteiros em que a pessoa não está: férias, folga, viagem (decisão 0154).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Quem não está. |
| de | date | sim |  | pessoal | O primeiro dia da ausência. |
| ate | date | sim |  | pessoal | O último dia da ausência. |
| motivo | text | não |  | pessoal | Por quê (opcional). Só a pessoa, o gestor da área e o administrador veem; os colegas veem "Ausente". |
| criada_por | uuid | sim |  | sistema | Quem marcou. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi marcada. |

### avaliacoes_de_resposta

O 👍 ou 👎 de uma pessoa numa resposta de agente (M12-07), uma por pessoa e resposta, com a correção no 👎.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da avaliação. Chave primária. |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| agente_id | uuid | sim |  | sistema | O agente que respondeu. |
| alvo_tipo | text | sim |  | sistema | De onde é a resposta: conversa com o coordenador, sugestão da conversa ou do chamado, entrega de tarefa ou mensagem ao contato. |
| alvo_id | uuid | sim |  | sistema | A resposta avaliada (a mensagem, a sugestão ou a tarefa). |
| nota | text | sim |  | sistema | boa (👍) ou ruim (👎). |
| correcao | text | não |  | empresa | A correção ou a resposta certa, no 👎. |
| virou | text | não |  | sistema | O que a avaliação ensinou: exemplo ou memória. |
| exemplo_id | uuid | não |  | sistema | O exemplo que nasceu dela. |
| memoria_id | uuid | não |  | sistema | A memória que nasceu dela. |
| avaliada_por | uuid | sim |  | sistema | Quem avaliou. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando avaliou. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Quando trocou a avaliação. |

### avisos

Avisos (notificações) para uma pessoa: no sino e, se ela quiser, no push.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do aviso (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do aviso. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Pessoa que recebe o aviso. |
| tipo | text | sim |  | sistema | Tipo do aviso (agente_*, tarefa_atribuida, mencao, comentario, resultado_entregue, precisa_de_ajuda, prazo_hoje, prazo_vencido). |
| texto | text | sim |  | empresa | O que aconteceu, numa frase. |
| link | text | sim |  | sistema | Tela do Mago OS a abrir (sempre um caminho interno). |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o aviso foi criado. |
| lido_em | timestamp with time zone | não |  | sistema | Quando a pessoa marcou como lido. |
| tarefa_id | uuid | não |  | sistema | Tarefa do aviso, quando é de uma tarefa (o aviso some junto com ela). |
| push_pendente | boolean | sim | `false` | sistema | O push deste aviso ainda vai sair (a verificação a cada minuto manda, fora do horário de silêncio). |
| telegram_pendente | boolean | sim | `true` | sistema | O aviso ainda espera a verificação do Telegram (se o tipo vai por lá, o vínculo e o silêncio). |
| whatsapp_pendente | boolean | sim | `true` | sistema | O aviso ainda vai pelo WhatsApp (M8-09). |

### avisos_de_gasto

Avisos de teto (80% e 100%) já mandados no mês, para não repetir.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| alvo | text | sim |  | sistema | empresa, agente:<id> ou conta:<id>. Chave primária. |
| mes | text | sim |  | sistema | O mês (AAAA-MM, no fuso da empresa). Chave primária. |
| nivel | integer | sim |  | sistema | 80 ou 100 (%). Chave primária. |
| mandado_em | timestamp with time zone | sim | `now()` | sistema | Quando o aviso saiu. |

### avisos_de_pagamento

Os avisos recebidos dos gateways (M10-04), um por evento: o repetido só soma em vezes.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do aviso. Aponta para empresas.id. |
| conta_de_pagamentos_id | uuid | sim |  | sistema | A conta do gateway que avisou. |
| id_do_evento | text | sim |  | sistema | O id do evento no gateway (o mesmo no aviso repetido). |
| evento | text | sim |  | sistema | O nome do evento no gateway (ex.: PAYMENT_RECEIVED). |
| cobranca_no_gateway | text | não |  | sistema | O id da cobrança no gateway, quando o aviso é de uma. |
| corpo | jsonb | sim |  | sensivel | O aviso como chegou (tem dados do cliente e valores). |
| situacao | text | sim | `'recebido'::text` | sistema | recebido, processado, ignorado ou falhou. |
| erro | text | não |  | sistema | Por que falhou, em palavras simples. |
| vezes | integer | sim | `1` | sistema | Quantas vezes o gateway mandou o mesmo aviso. |
| recebido_em | timestamp with time zone | sim | `now()` | sistema | A primeira vez que chegou. |
| ultima_vez_em | timestamp with time zone | sim | `now()` | sistema | A última vez que chegou. |
| processado_em | timestamp with time zone | não |  | sistema | Quando foi processado. |
| lancamento_id | uuid | não |  | sistema | O lançamento da cobrança (pela referência que vai ao gateway). |

### baixas_financeiras

Pagamentos de cada lançamento (M10-02): vários por lançamento (baixa parcial). O estorno marca a baixa, não apaga.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da baixa. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona da baixa. Aponta para empresas.id. |
| lancamento_id | uuid | sim |  | sistema | Lançamento pago. |
| pago_em | date | sim |  | empresa | Dia do pagamento. |
| conta_id | uuid | sim |  | empresa | Conta onde o dinheiro entrou ou saiu (da mesma moeda). |
| valor_pago_centavos | bigint | sim |  | sensivel | Valor pago, com juros e multa, menos o desconto. |
| juros_centavos | bigint | sim | `0` | sensivel | Juros pagos. |
| multa_centavos | bigint | sim | `0` | sensivel | Multa paga. |
| desconto_centavos | bigint | sim | `0` | sensivel | Desconto obtido. |
| feita_por | uuid | não |  | sistema | Pessoa que deu a baixa (vazia na baixa automática). |
| feita_em | timestamp with time zone | sim | `now()` | sistema | Quando a baixa foi registrada. |
| estornada_em | timestamp with time zone | não |  | sistema | Quando foi estornada. |
| estornada_por | uuid | não |  | sistema | Pessoa que estornou. |
| motivo_do_estorno | text | não |  | empresa | Por que foi estornada. |
| aviso_de_pagamento_id | uuid | não |  | sistema | O aviso do gateway que deu a baixa automática. |
| feita_por_agente_id | uuid | não |  | sistema | Agente que deu a baixa, a pedido de feita_por (M10-12). |

### cadencias

As cadências de follow-up da empresa (sequências de mensagens com espera). Nada se apaga.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome da cadência. |
| ativa | boolean | sim | `true` | empresa | Ligada (desligada, ninguém entra e as inscrições param). |
| criada_por | uuid | não |  | sistema | Quem criou. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### canais_de_contato

Canais de conversa com quem é de fora (M8-01): um número de WhatsApp (Evolution ou oficial da Meta) ou um balão de site.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do canal. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome do canal (ex.: WhatsApp comercial). |
| provedor | text | sim |  | sistema | evolution, meta (WhatsApp oficial), site (balão) ou email (uma caixa de e-mail da empresa). |
| situacao | text | sim | `'esperando_conexao'::text` | sistema | esperando_conexao, conectado, desconectado ou pausado. |
| identificador | text | não |  | empresa | O número conectado (formato internacional) ou o endereço de e-mail do canal. Único no banco inteiro. |
| area | text | não |  | empresa | A equipe que atende (a área das pessoas). Vazia: todos os funcionários veem as conversas do canal. |
| agente_id | uuid | não |  | sistema | O agente que atende o canal (M8-05). |
| configuracao | jsonb | sim | `'{}'::jsonb` | sistema | Configuração do provedor, sem nenhum segredo (os segredos ficam no Infisical ou cifrados). |
| criado_por | uuid | sim |  | sistema | Quem cadastrou o canal. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi cadastrado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | A última mudança. |
| limite_por_minuto | integer | sim | `20` | empresa | Mensagens que o número manda por minuto, no máximo. |
| limite_por_hora | integer | sim | `300` | empresa | Mensagens que o número manda por hora, no máximo. |
| segurando_avisado_em | timestamp with time zone | não |  | sistema | A última vez que o administrador foi avisado de que o ritmo segurou mensagens (no máximo uma por hora). |
| modo | text | sim | `'sugere'::text` | empresa | O agente no canal: so_pessoas, sugere (a pessoa envia) ou sozinho (o agente responde). |
| instrucoes | text | não |  | empresa | Instruções que valem só para o agente deste canal. |
| horario | jsonb | sim | `'{"fim": "18:00", "dias": [1, 2, 3, 4, 5], "inicio": "09:00"}'::jsonb` | empresa | O horário de atendimento: dias (1 = segunda ... 7 = domingo), início e fim, no fuso da empresa. |
| mensagem_fora_do_horario | text | sim | `'Olá! Nosso atendimento é de segunda a sexta, das 9h às 18h. Respondemos assim que voltarmos.'::text` | empresa | O texto que sai fora do horário. |
| limite_de_autonomia | integer | sim | `20` | empresa | Sugestões enviadas sem edição até o administrador ser avisado de que o agente pode responder sozinho. |
| sugestoes_sem_edicao | integer | sim | `0` | sistema | Sugestões do agente enviadas sem edição. |
| autonomia_avisada_em | timestamp with time zone | não |  | sistema | Quando o administrador foi avisado da autonomia. |
| assuntos_para_pessoas | text[] | sim | `'{}'::text[]` | empresa | Assuntos que sempre vão para uma pessoa (ex.: desconto, jurídico), até 20. |
| prazo_para_assumir | integer | sim | `10` | empresa | Minutos para alguém assumir a conversa passada pelo agente antes de o gestor ser avisado. |
| mensagem_de_passagem | text | sim | `'Vou chamar uma pessoa da nossa equipe para continuar com você. Só um instante.'::text` | empresa | O texto que sai ao contato quando o agente passa a conversa para uma pessoa. |
| sugerir_com_pessoa | boolean | sim | `true` | empresa | Com uma pessoa na conversa, o agente escreve sugestões de resposta na caixa. |
| chave_publica | text | não |  | sistema | No balão do site: a chave da linha de código (não dá acesso a nada além de abrir o balão). |
| dominios | text[] | sim | `'{}'::text[]` | empresa | No balão do site: os endereços (https, exatos) onde ele pode abrir, até 10. |
| cor | text | sim | `'#4f46e5'::text` | empresa | No balão do site: a cor do botão. |
| posicao | text | sim | `'direita'::text` | empresa | No balão do site: direita ou esquerda. |
| boas_vindas | text | sim | `'Olá! Como podemos ajudar?'::text` | empresa | No balão do site: a mensagem de boas-vindas. |
| politica_url | text | não |  | empresa | No balão do site: o link da política de privacidade da empresa (obrigatório para o balão abrir). |
| whatsapp_canal_id | uuid | não |  | empresa | No balão do site: o canal de WhatsApp de "continuar no WhatsApp" (nulo: sem o botão). |
| finalidade | text | sim | `'clientes'::text` | empresa | Para que serve o número (M8-13): clientes (a caixa), equipe (avisos e coordenador) ou os dois. Só um de equipe por empresa. |
| nomes_no_balao | jsonb | sim | `'{"agente": null, "equipe": "primeiro_nome", "marcaDeIa": true, "equipeFixo": null, "automaticas": null, "textoDaMarca": "assistente virtual"}'::jsonb` | empresa | Os nomes que o visitante vê no balão do site (decisão 0063): agente, equipe (primeiro_nome, primeiro_nome_e_empresa ou fixo, com equipeFixo), automaticas, marcaDeIa e textoDaMarca. Nulo em agente, equipeFixo e automaticas mantém o nome de sempre. Só vale para o balão. |
| assinatura_no_whatsapp | jsonb | sim | `'{"equipe": "nenhuma", "marcaDeIa": true, "equipeFixo": null, "automaticas": null, "nomeDoAgente": null, "textoDaMarca": "IA", "assinarAgente": false}'::jsonb` | empresa | A assinatura das mensagens no WhatsApp (decisão 0065): nomeDoAgente (também o nome com que o agente se apresenta), assinarAgente, marcaDeIa, textoDaMarca, equipe (nenhuma, primeiro_nome, primeiro_nome_e_empresa ou fixo, com equipeFixo) e automaticas (nulo: sem assinatura). O padrão não assina nada. Só vale para os números de WhatsApp, nas conversas com clientes. |
| negocio_para_contato_novo | boolean | sim | `false` | empresa | O primeiro contato de alguém novo neste canal já cria um negócio (M9-04). |
| funil_para_contato_novo | uuid | não |  | empresa | O funil por que o canal vende: o time dele atende e, com a opção ligada, o contato novo vira negócio nele. |
| time_proprio | boolean | sim | `false` | empresa | Usa o agente e os especialistas do próprio canal mesmo vendendo por um funil (até alguém escolher o time do funil). |
| venda_sem_humano | boolean | sim | `false` | empresa | Venda sem humano (M9-11): o agente do canal envia a proposta, dá desconto até o limite dele e marca perdido, sem uma pessoa a cada passo. |
| valor_maximo_sem_humano_centavos | bigint | não |  | empresa | Na venda sem humano, o valor máximo por negócio, em centavos (acima dele, a venda volta para uma pessoa). |
| condicoes_sem_humano | text | sim | `''::text` | empresa | Na venda sem humano, as condições que vão em toda proposta do agente (vazio: sem condições). |
| resumo_sem_humano_para | uuid[] | sim | `'{}'::uuid[]` | empresa | Na venda sem humano, as pessoas que recebem o resumo diário (até 5; sem ninguém ativo, os administradores). |
| abre_chamado | boolean | sim | `false` | empresa | Canal de suporte (M11-04): a conversa atendida por pessoas vira chamado na primeira mensagem do cliente; a atendida pelo agente, na passagem para uma pessoa. |
| categoria_do_chamado_id | uuid | não |  | empresa | A categoria dos chamados que o canal abre (nula: sem categoria). |
| fila_do_chamado_id | uuid | não |  | empresa | A fila dos chamados que o canal abre (nula: a da categoria, ou a padrão). |
| mostrar_central | boolean | sim | `false` | empresa | M11-06: o balão do site mostra a busca da central de ajuda antes da conversa (só com a central no ar). |
| respostas_do_agente | text | sim | `'audio_quando_o_cliente_mandar'::text` | empresa | Como o agente responde (M12-14): audio_quando_o_cliente_mandar (em áudio quando o cliente mandou áudio) ou sempre_texto. |
| idioma_padrao | text | sim | `'pt'::text` | empresa | O idioma da conversa quando as regras ficam na dúvida (M12-14): pt ou en. |
| responder_no_idioma_do_cliente | boolean | sim | `true` | empresa | O agente responde ao cliente na língua dele (decisão 0143). Falso: sempre em português do Brasil. |
| conexao_id | uuid | não |  | sistema | No e-mail (M13-06): a caixa conectada em Integrações que recebe e envia pelo canal. |
| principal_da_caixa | boolean | sim | `false` | empresa | No e-mail: recebe o que chega à caixa para um endereço sem canal próprio. |
| so_da_area | boolean | sim | `false` | empresa | Só a área do canal e o administrador veem as conversas (ex.: o financeiro@), nem os gestores de outras áreas. |
| assinatura_do_email | text | não |  | empresa | A assinatura no fim dos e-mails do canal. |

### canais_do_google

Os canais de aviso de mudança do Google (Calendar API, M13-05): o Google avisa que a agenda mudou e o Mago OS lê na hora. Vencem em até 7 dias e são renovados antes; a leitura a cada 5 minutos continua.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do canal (vai ao Google como o id do canal). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da agenda. Aponta para empresas.id. |
| agenda_id | uuid | sim |  | sistema | A agenda ligada que o canal acompanha. |
| id_do_recurso | text | sim |  | sistema | O id do recurso que o Google devolve (resourceId), para parar o canal. |
| segredo_hash | text | sim |  | sensivel | O resumo (SHA-256) do segredo que o Google manda em cada aviso, para recusar aviso falso. |
| vence_em | timestamp with time zone | sim |  | sistema | Quando o canal vence. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o canal foi aberto. |

### casos_de_prova

Casos de prova de um agente (M12-08): a pergunta e o que a resposta precisa ter e não pode ter (a M12-09 corrige).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do caso. Chave primária. |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| agente_id | uuid | sim |  | sistema | O agente provado. |
| pergunta | text | sim |  | empresa | A mensagem que o agente recebe na prova. |
| resposta_de_referencia | text | não |  | empresa | Uma boa resposta, como referência. |
| precisa_ter | text | não |  | empresa | O que a resposta precisa ter. |
| nao_pode_ter | text | não |  | empresa | O que a resposta não pode ter. |
| origem | text | sim |  | sistema | teste (guardado de uma conversa de teste) ou tela. |
| conversa_de_teste_id | uuid | não |  | sistema | A conversa de teste de onde veio. |
| criado_por | uuid | não |  | sistema | Quem guardou o caso. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi guardado. |

### categorias_da_ajuda

As categorias da central de ajuda (M11-06), na ordem escolhida.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da categoria. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome da categoria. |
| descricao | text | não |  | empresa | Uma frase sobre o que a categoria cobre. |
| ordem | integer | sim | `0` | empresa | A posição na página (menor primeiro). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criada. |

### categorias_de_chamado

Categorias dos chamados (M11-02), em dois níveis no máximo, com a fila e a prioridade padrão.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome (ex.: Segunda via). |
| pai_id | uuid | não |  | empresa | A categoria de cima (ex.: Financeiro). |
| fila_id | uuid | não |  | empresa | Fila que atende esta categoria. |
| prioridade_padrao | text | não |  | empresa | Prioridade do chamado novo. |
| ativa | boolean | sim | `true` | empresa | Aparece para escolher (falso: arquivada). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criada. |

### categorias_financeiras

Plano de contas da empresa (M10-01): categorias de receita e despesa em até 3 níveis. Nunca apagadas: arquivadas.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da categoria. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona da categoria. Aponta para empresas.id. |
| tipo | text | sim |  | empresa | receita ou despesa (a mesma da categoria de cima). |
| nome | text | sim |  | empresa | Nome da categoria. |
| codigo | text | não |  | empresa | Código opcional (do contador), único na empresa. |
| categoria_pai_id | uuid | não |  | empresa | Categoria de cima; vazia no primeiro nível. |
| nivel | smallint | sim | `1` | sistema | Nível na árvore (1 a 3), mantido pelo gatilho. |
| ordem | integer | sim | `0` | empresa | Ordem entre as irmãs. |
| situacao | text | sim | `'ativa'::text` | empresa | ativa ou arquivada. |
| criado_por | uuid | não |  | sistema | Pessoa que criou (vazio quando veio de um modelo pelo sistema). |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criada. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### centrais_de_ajuda

A central de ajuda pública de cada empresa (M11-06): o endereço, se está no ar, o título, a cor e o destino do "não achei".

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (uma central por empresa). Chave primária. |
| endereco | text | sim |  | empresa | O endereço público (letras minúsculas, números e hífen; único entre todas as empresas). |
| ligada | boolean | sim | `false` | empresa | Se a página pública está no ar. |
| titulo | text | sim | `'Central de ajuda'::text` | empresa | O título da página pública. |
| boas_vindas | text | não |  | empresa | O texto de boas-vindas da página pública. |
| cor | text | sim | `'#4f46e5'::text` | empresa | A cor da marca na página pública (#rrggbb). |
| categoria_do_chamado_id | uuid | não |  | empresa | A categoria dos chamados do "não achei" (nula: sem categoria). |
| fila_do_chamado_id | uuid | não |  | empresa | A fila dos chamados do "não achei" (nula: a da categoria, ou a padrão). |
| atualizada_por | uuid | não |  | sistema | A pessoa da última mudança (cadastra o contato novo que chega pelo "não achei"). |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### centros_de_custo

Centros de custo da empresa (M10-01), opcionais nos lançamentos. Nunca apagados: arquivados.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do centro de custo. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona do centro de custo. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome (por exemplo, uma área, um cliente ou um projeto). |
| codigo | text | não |  | empresa | Código opcional, único na empresa. |
| projeto_id | uuid | não |  | empresa | Projeto ligado, se houver (ou o projeto, ou o contato). |
| contato_id | uuid | não |  | empresa | Contato (cliente) ligado, se houver. |
| situacao | text | sim | `'ativo'::text` | empresa | ativo ou arquivado. |
| criado_por | uuid | não |  | sistema | Pessoa que criou. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### chamados

Chamados do atendimento (M11-01): o pedido do cliente, com número, dono, prioridade, situação e itens ligados.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do chamado. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do chamado. Aponta para empresas.id. |
| numero | integer | sim |  | sistema | Número do chamado na empresa (#1, #2...), que nunca se repete. |
| titulo | text | sim |  | pessoal | Do que se trata. |
| descricao | text | sim | `''::text` | pessoal | O pedido do cliente, como chegou ou como a equipe escreveu. |
| contato_id | uuid | sim |  | empresa | Contato que pediu. |
| organizacao_id | uuid | não |  | empresa | Organização do contato, quando o chamado é dela. |
| prioridade | text | sim | `'normal'::text` | empresa | baixa, normal, alta ou urgente. |
| situacao | text | sim | `'novo'::text` | empresa | novo, aberto, esperando_cliente, esperando_terceiros, resolvido ou fechado. |
| responsavel_pessoa_id | uuid | sim |  | empresa | A pessoa responsável, sempre ativa na empresa (quando um agente atende, quem responde por ele). |
| agente_id | uuid | não |  | empresa | Agente que atende o chamado, se houver. |
| origem | text | sim |  | sistema | equipe, conversa, portal, central (de ajuda), agente ou api. |
| negocio_id | uuid | não |  | empresa | Negócio ligado. |
| projeto_id | uuid | não |  | empresa | Projeto ligado. |
| contrato_id | uuid | não |  | empresa | Contrato ligado. |
| lancamento_id | uuid | não |  | empresa | Conta a receber (ou a pagar) ligada. |
| chamado_anterior_id | uuid | não |  | sistema | O chamado fechado de que este nasceu (o cliente respondeu depois de fechado). |
| criado_por | uuid | não |  | sistema | Pessoa que abriu (ou em nome de quem o agente agiu). |
| criado_por_agente_id | uuid | não |  | sistema | Agente que abriu, se foi um agente. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi aberto. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança ou mensagem. |
| primeira_resposta_em | timestamp with time zone | não |  | sistema | Primeira resposta da equipe ou do agente ao cliente. |
| resolvido_em | timestamp with time zone | não |  | sistema | Quando foi resolvido (vazio se foi reaberto). |
| fechado_em | timestamp with time zone | não |  | sistema | Quando foi fechado. |
| categoria_id | uuid | não |  | empresa | Categoria do chamado. |
| fila_id | uuid | não |  | empresa | Fila que atende o chamado. |
| na_fila | boolean | sim | `false` | sistema | Ninguém da fila pegou ainda (o responsável é provisório: quem cuida da fila). |
| minutos_para_responder | integer | não |  | sistema | Prazo da primeira resposta, em minutos de horário de atendimento (copiado da regra; nulo: sem prazo). |
| minutos_para_resolver | integer | não |  | sistema | Prazo da solução, em minutos de horário de atendimento (copiado da regra; nulo: sem prazo). |
| minutos_contados | integer | sim | `0` | sistema | Minutos de horário de atendimento já contados antes da última parada do relógio. |
| contando_desde | timestamp with time zone | não |  | sistema | Desde quando o relógio conta (nulo: parado). |
| responder_ate | timestamp with time zone | não |  | sistema | Até quando responder (nulo: respondido, sem prazo ou parado). |
| avisar_resposta_em | timestamp with time zone | não |  | sistema | Quando avisar que a resposta está perto do prazo. |
| resolver_ate | timestamp with time zone | não |  | sistema | Até quando resolver (nulo: sem prazo ou parado). |
| avisar_solucao_em | timestamp with time zone | não |  | sistema | Quando avisar que a solução está perto do prazo. |
| avisou_resposta_perto | boolean | sim | `false` | sistema | Já avisou que a resposta está perto do prazo. |
| avisou_solucao_perto | boolean | sim | `false` | sistema | Já avisou que a solução está perto do prazo. |
| estourou_resposta | boolean | sim | `false` | sistema | A primeira resposta passou do prazo. |
| estourou_solucao | boolean | sim | `false` | sistema | A solução passou do prazo. |
| avisou_resposta_estourada | boolean | sim | `false` | sistema | Já avisou que a resposta estourou o prazo. |
| avisou_solucao_estourada | boolean | sim | `false` | sistema | Já avisou que a solução estourou o prazo. |
| juntado_em_id | uuid | não |  | empresa | O chamado em que este foi juntado (repetido do mesmo contato): este fica fechado. |
| dividido_de_id | uuid | não |  | empresa | O chamado de que este nasceu, na divisão. |
| triagem | text | não |  | sistema | A triagem do agente de suporte (M11-05): pendente, feita ou falhou. Nula: sem triagem. |
| pessoa_solicitante_id | uuid | não |  | pessoal | No suporte da plataforma: a pessoa do Mago OS que pediu ajuda, que acompanha o chamado pelo próprio Mago OS. Aponta para pessoas.id. |
| empresa_de_origem_id | uuid | não |  | sistema | No suporte da plataforma: a empresa em que a pessoa estava quando pediu ajuda. Aponta para empresas.id. |
| contexto_do_pedido | jsonb | não |  | empresa | No suporte da plataforma: a tela, o número de rastreio do erro e os últimos passos de quem pediu. |

### chaves_de_agente

Chaves dos agentes. Só o começo e o resumo SHA-256 ficam aqui: a chave inteira aparece uma vez, na tela.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da chave (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do agente. Aponta para empresas.id. |
| agente_id | uuid | sim |  | sistema | Agente dono da chave. |
| nome | text | sim |  | empresa | Para que serve a chave (ex.: Mac do Sandro). |
| prefixo | text | sim |  | sistema | Começo da chave (mago_ag_ + 10 caracteres), para achar e reconhecer na lista. |
| resumo | text | sim |  | sensivel | Resumo SHA-256 da chave inteira. A chave em si não fica guardada. |
| criada_por | uuid | sim |  | sistema | Pessoa que criou a chave. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a chave foi criada. |
| valida_ate | timestamp with time zone | não |  | empresa | Até quando a chave vale. Vazio: até ser revogada. |
| ultimo_uso_em | timestamp with time zone | não |  | sistema | Último pedido aceito com a chave. |
| revogada_em | timestamp with time zone | não |  | sistema | Quando a chave foi revogada (deixa de valer no pedido seguinte). |
| revogada_por | uuid | não |  | sistema | Pessoa que revogou a chave. |

### chaves_de_api

Chaves da API pública (M7-02). Só o começo e o resumo SHA-256 ficam aqui: a chave inteira aparece uma vez, na tela.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da chave. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da chave. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Para que serve a chave (ex.: n8n da 4xpert). |
| prefixo | text | sim |  | sistema | Começo da chave (mago_api_ + 10 caracteres), para achar e reconhecer. |
| resumo | text | sim |  | sensivel | Resumo SHA-256 da chave inteira. A chave em si não fica guardada. |
| pessoa_id | uuid | sim |  | sistema | Pessoa em nome de quem a chave age (nunca passa do que ela pode). |
| escopo | jsonb | sim |  | empresa | Módulos que a chave alcança e se lê ou escreve (EscopoDaChave do contrato). |
| ips | cidr[] | sim | `'{}'::cidr[]` | empresa | IPs ou faixas de onde a chave pode ser usada. Vazio: de qualquer lugar. |
| valida_ate | timestamp with time zone | sim |  | empresa | Até quando a chave vale (no máximo 1 ano). |
| criada_por | uuid | sim |  | sistema | Quem criou a chave. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a chave foi criada. |
| ultimo_uso_em | timestamp with time zone | não |  | sistema | Último pedido aceito com a chave. |
| revogada_em | timestamp with time zone | não |  | sistema | Quando a chave foi revogada (deixa de valer no pedido seguinte). |
| revogada_por | uuid | não |  | sistema | Quem revogou a chave. |
| trocada_por_id | uuid | não |  | sistema | A chave nova que substituiu esta numa troca. |
| avisou_vencimento_em | timestamp with time zone | não |  | sistema | Quando o aviso de vencimento (30 dias antes) saiu. |
| removida_em | timestamp with time zone | não |  | sistema | Quando a chave (já revogada ou vencida) saiu da lista da tela. Ela continua guardada para a auditoria. |

### chaves_de_dados

Chave de cifra de cada empresa (envelope do cofre), cifrada pela chave mestra que fica fora do banco.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa dona da chave. Chave primária. |
| versao_da_mestra | integer | sim |  | sistema | Versão da chave mestra que cifrou (para a troca da mestra). |
| chave_cifrada | bytea | sim |  | sensivel | A chave de dados cifrada (número aleatório, texto cifrado e etiqueta do AES-256-GCM). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a chave foi criada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última vez que foi cifrada de novo (troca da mestra). |

### clientes_no_gateway

O cliente criado no gateway para um contato (M10-05), para não criar de novo a cada cobrança.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa do contato. Aponta para empresas.id. |
| conta_de_pagamentos_id | uuid | sim |  | sistema | A conta do gateway onde o cliente foi criado. Chave primária. |
| contato_id | uuid | sim |  | sistema | O contato do Mago OS. Chave primária. |
| cliente_no_gateway | text | sim |  | sistema | O id do cliente no gateway. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criado no gateway. |

### cobrancas

As cobranças geradas no gateway para os lançamentos a receber (M10-05); os avisos do gateway mudam a situação.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da cobrança. Aponta para empresas.id. |
| conta_de_pagamentos_id | uuid | sim |  | sistema | A conta do gateway que gerou. |
| lancamento_id | uuid | sim |  | empresa | O lançamento a receber cobrado (vai como referência ao gateway). |
| contato_id | uuid | não |  | empresa | O contato cobrado. |
| cobranca_no_gateway | text | sim |  | sistema | O id da cobrança no gateway. |
| forma | text | sim |  | empresa | boleto, pix, cartao ou o_cliente_escolhe. |
| valor_centavos | bigint | sim |  | sensivel | O valor cobrado, em centavos (o que faltava pagar). |
| moeda | text | sim | `'BRL'::text` | empresa | A moeda (BRL no Asaas). |
| vencimento | date | sim |  | empresa | O vencimento da cobrança. |
| situacao | text | sim | `'gerada'::text` | sistema | gerada, vista, vencida, confirmada, paga, em_analise, estornada ou cancelada. |
| link | text | não |  | sistema | A página de pagamento no gateway. |
| boleto | text | não |  | sistema | O PDF do boleto no gateway, quando houver. |
| substitui_id | uuid | não |  | sistema | A cobrança que esta segunda via substituiu. |
| criada_por_pessoa_id | uuid | não |  | sistema | Pessoa que gerou (ou que pediu ao agente). |
| criada_por_agente_id | uuid | não |  | sistema | Agente que gerou, depois da aprovação. |
| vista_em | timestamp with time zone | não |  | sistema | A primeira vez que o cliente abriu a cobrança. |
| paga_em | date | não |  | sistema | O dia em que o cliente pagou. |
| cancelada_em | timestamp with time zone | não |  | sistema | Quando foi cancelada. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi gerada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | A última mudança. |
| link_de_pagamento_id | uuid | não |  | sistema | O link avulso que gerou a cobrança (o cliente pagou por ele). |
| enviada_em | timestamp with time zone | não |  | sistema | A última vez que a cobrança foi mandada ao contato pela conversa. |
| enviada_por | uuid | não |  | sistema | Pessoa que mandou a cobrança ao contato (nula com enviada_em: mandada pelo sistema). |

### codigos_do_portal

Os links e os códigos de uso único do portal (M11-07): convite, entrar e confirmar uma ação sensível.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| acesso_id | uuid | sim |  | sistema | O acesso do cliente. |
| finalidade | text | sim |  | sistema | convite, entrar, trocar_email ou aprovar_entrega. |
| meio | text | sim |  | sistema | Por onde foi: email ou whatsapp. |
| destino | text | sim |  | pessoal | O e-mail ou o WhatsApp que recebeu. |
| segredo_hash | text | sim |  | sensivel | Resumo SHA-256 do link ou do código (ele não fica guardado). |
| dado | text | não |  | pessoal | Na troca de e-mail: o e-mail novo. Na aprovação: a entrega. |
| sessao_id | uuid | não |  | sistema | Na ação sensível: a sessão que pediu o código. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi mandado. |
| vale_ate | timestamp with time zone | sim |  | sistema | Até quando vale. |
| usado_em | timestamp with time zone | não |  | sistema | Quando foi usado (uma vez só). |
| tentativas | smallint | sim | `0` | sistema | Tentativas erradas (5 matam o código). |
| ip | text | não |  | pessoal | O IP de quem pediu. |
| aparelho | text | não |  | pessoal | O navegador de quem pediu. |

### codigos_do_telegram

Códigos de vínculo do Telegram (M5-01): de uso único, valem 10 minutos; só o resumo fica guardado.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa ativa quando o código foi gerado. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Pessoa que gerou o código. Aponta para pessoas.id. |
| resumo | text | sim |  | sensivel | Resumo SHA-256 do código (o código não é guardado). |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi gerado. |
| vence_em | timestamp with time zone | sim |  | sistema | Até quando vale. |
| usado_em | timestamp with time zone | não |  | sistema | Quando foi usado ou anulado (vazio: ainda vale). |

### codigos_do_whatsapp

Códigos de vínculo do WhatsApp (M8-09): de uso único, valem 10 minutos; só o resumo fica guardado.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa em que o código foi gerado. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Quem gerou. Aponta para pessoas.id. |
| resumo | text | sim |  | sensivel | Resumo (SHA-256) do código. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando. |
| vence_em | timestamp with time zone | sim |  | sistema | Até quando vale. |
| usado_em | timestamp with time zone | não |  | sistema | Quando foi usado (ou anulado por outro). |
| canal_id | uuid | não |  | sistema | O número da empresa para onde o código vale (M8-13). Nulo: o número do Mago OS. |

### codigos_para_o_whatsapp

O código de "continuar no WhatsApp" (M8-07): liga o visitante ao telefone que mandar o código (30 minutos, uso único).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| visitante_id | uuid | sim |  | sistema | O visitante que pediu. |
| whatsapp_canal_id | uuid | sim |  | sistema | O canal de WhatsApp que recebe o código. |
| codigo | text | sim |  | sistema | O código (6 letras e números, sem os parecidos). |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando. |
| vence_em | timestamp with time zone | sim | `(now() + '00:30:00'::interval)` | sistema | Até quando vale. |
| usado_em | timestamp with time zone | não |  | sistema | Quando chegou pelo WhatsApp. |

### comentarios_com_o_cliente

A conversa pública de cada tarefa com o cliente, no portal (M11-09). Separada dos comentários da equipe.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma da tarefa). Aponta para empresas.id. |
| tarefa_id | uuid | sim |  | sistema | A tarefa. |
| autor_pessoa_id | uuid | não |  | sistema | A pessoa da equipe que escreveu. |
| autor_contato_id | uuid | não |  | sistema | O contato que escreveu pelo portal. Os dois vazios: mensagem do sistema (aprovou, pediu ajuste). |
| texto | text | sim |  | empresa | O texto, em texto simples. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi escrito. |

### comentarios_de_tarefa

Comentários e notas internas das tarefas. Quem escreveu edita em até 15 minutos; apagado fica sem texto.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do comentário (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do comentário (a mesma da tarefa). Aponta para empresas.id. |
| tarefa_id | uuid | sim |  | sistema | Tarefa comentada. |
| autor_pessoa_id | uuid | não |  | sistema | Pessoa que comentou. |
| autor_agente_id | uuid | não |  | sistema | Agente que comentou. Os dois vazios: comentário do sistema. |
| texto | text | não |  | empresa | O comentário, em Markdown simples. Vazio: apagado. Se veio de agente, é mostrado só como texto. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi comentado. |
| tipo | text | sim | `'comentario'::text` | empresa | comentario ou nota_interna (só as pessoas da empresa veem). |
| editado_em | timestamp with time zone | não |  | sistema | Quando o texto foi editado pela última vez. |
| apagado_em | timestamp with time zone | não |  | sistema | Quando foi apagado (o texto sai, o lugar fica). |

### comprovantes_financeiros

Comprovantes de cada lançamento (M10-02): boleto, nota, recibo. O arquivo fica no depósito, já conferido pelo antivírus.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do comprovante. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona do comprovante. Aponta para empresas.id. |
| lancamento_id | uuid | sim |  | sistema | Lançamento do comprovante. |
| nome | text | sim |  | empresa | Nome do arquivo. |
| tipo | text | sim |  | empresa | Formato (imagem ou PDF). |
| tamanho | bigint | sim |  | sistema | Tamanho em bytes. |
| caminho | text | sim |  | sistema | Onde o arquivo está no depósito (separado por empresa). |
| enviado_por_pessoa_id | uuid | não |  | sistema | Pessoa que enviou. |
| enviado_por_agente_id | uuid | não |  | sistema | Agente que enviou. |
| enviado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi enviado. |

### conexoes

Conexões com provedores de fora (agendas, caixas de e-mail), da empresa ou de uma pessoa (decisão 0152). O token e a senha ficam só cifrados.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da conexão (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da conexão. Aponta para empresas.id. |
| provedor | text | sim |  | empresa | Provedor no catálogo do núcleo (ex.: google_agenda). |
| tipo | text | sim |  | empresa | empresa: serve a empresa toda. pessoa: só a dona conecta e usa. |
| dona_id | uuid | não |  | sistema | A pessoa dona, só nas conexões do tipo pessoa. |
| responsavel_id | uuid | não |  | sistema | Quem recebe os avisos da conexão. Nulo numa conexão da empresa cujo responsável saiu: os administradores recebem. |
| conectada_por | uuid | não |  | sistema | Quem conectou. |
| forma | text | sim |  | sistema | login (página do provedor, OAuth) ou senha (guardada no cofre). |
| via | text | sim | `'direto'::text` | sistema | Por onde fala com o provedor. Hoje sempre direto; um intermediário pode entrar depois. |
| conta | text | sim |  | pessoal | A conta no provedor (ex.: o e-mail), para a pessoa reconhecer. |
| permissoes | text[] | sim | `'{}'::text[]` | sistema | As permissões que o provedor de fato concedeu (ex.: os escopos do OAuth). |
| configuracao | jsonb | sim | `'{}'::jsonb` | empresa | Dados da conexão que não são segredo (ex.: o servidor e a porta do IMAP). |
| segredo_cifrado | bytea | não |  | sensivel | Os tokens ou a senha, cifrados pelo cofre da empresa (AES-256-GCM). Nunca sai pela API. |
| estado | text | sim | `'funcionando'::text` | sistema | funcionando, autorizacao_vencida, provedor_fora, parada (a pessoa saiu) ou desligada. |
| ultimo_erro | text | não |  | sistema | O que deu errado, em texto curto e sem segredo. |
| falhas_seguidas | integer | sim | `0` | sistema | Falhas seguidas desde o último uso que deu certo. |
| fora_desde | timestamp with time zone | não |  | sistema | Desde quando a conexão não está funcionando (nulo: funcionando). |
| avisada_em | timestamp with time zone | não |  | sistema | O último aviso de que a conexão caiu (volta a cada 3 dias enquanto ela estiver caída). |
| testada_em | timestamp with time zone | não |  | sistema | O último teste ou uso. |
| proximo_teste_em | timestamp with time zone | não |  | sistema | Quando a fila testa de novo (a cada hora; com o provedor fora, a cada 15 minutos). |
| saida_de | uuid | não |  | sistema | A pessoa ligada à conexão que saiu da empresa; a fila cancela a autorização (se a conexão era dela) e avisa os administradores, e limpa a marca. |
| conectada_em | timestamp with time zone | sim | `now()` | sistema | Quando a conexão foi feita. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |
| desligada_em | timestamp with time zone | não |  | sistema | Quando foi desligada. |
| desligada_por | uuid | não |  | sistema | Quem desligou. |

### configuracoes_de_voz

Quem pode usar a voz em tempo real paga na empresa (M12-16) e o limite mensal de gasto com ela.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | A empresa. Chave primária. |
| tempo_real | text | sim | `'ninguem'::text` | empresa | Quem pode usar: ninguem (o padrão), todos ou alguns (os perfis e as pessoas da lista). |
| perfis | text[] | sim | `'{}'::text[]` | empresa | Os perfis liberados, quando tempo_real = alguns. |
| pessoas | uuid[] | sim | `'{}'::uuid[]` | empresa | As pessoas liberadas, quando tempo_real = alguns. |
| voz | text | não |  | empresa | A voz do provedor (nula: a padrão dele). |
| limite_mensal | integer | não |  | empresa | Limite mensal de gasto com a voz em tempo real, em centavos de dólar (nulo: só o teto da empresa). |
| avisou_no_mes | date | não |  | sistema | O mês (dia 1) em que o aviso dos 80% do limite já foi, para avisar uma vez por mês. |
| atualizada_por | uuid | não |  | sistema | Quem mudou por último. Aponta para pessoas.id. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Quando mudou por último. |
| personagem | text | sim | `'mago_neon'::text` | empresa | O rosto padrão da conversa falada; o mago_neon é o padrão. Os de pontos (mago, robo...) são valores antigos, lidos como o padrão. |
| pessoas_escolhem_personagem | boolean | sim | `true` | empresa | Se cada pessoa pode escolher o próprio personagem (sim por padrão). |
| pessoas_escolhem_nome | boolean | sim | `false` | empresa | Se cada pessoa pode escolher como chamar o coordenador (não por padrão: vale o nome do agente). |

### configuracoes_do_atendimento

Configurações do atendimento de cada empresa (M11-01). Sem linha, valem os padrões.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| dias_para_fechar | smallint | sim | `3` | empresa | Dias que o chamado resolvido espera a resposta do cliente antes de fechar sozinho. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |
| horario | jsonb | não |  | empresa | Horário de atendimento por dia da semana ("0" domingo a "6" sábado), com os intervalos HH:MM (nulo: o padrão, segunda a sexta das 8h às 18h). |
| percentual_do_aviso | smallint | sim | `80` | empresa | Com quanto do prazo gasto sai o aviso de perto de estourar. |
| agente_de_suporte_id | uuid | não |  | empresa | O agente de suporte (M11-05): faz a triagem do chamado novo sem categoria. Nulo: sem triagem. |
| pesquisa_do_chamado_desde | timestamp with time zone | não |  | empresa | Desde quando a pesquisa depois do chamado resolvido está ligada (vazio: desligada). Vale para o que terminar depois. |
| pesquisa_da_entrega_desde | timestamp with time zone | não |  | empresa | Desde quando a pesquisa depois da entrega aprovada no portal está ligada (vazio: desligada). |
| pesquisa_da_conversa_desde | timestamp with time zone | não |  | empresa | Desde quando a pesquisa depois da conversa encerrada pelo agente está ligada (vazio: desligada). |
| minutos_antes_da_pesquisa | smallint | sim | `60` | empresa | A espera depois do fim do atendimento antes da pesquisa, em minutos (padrão 60). |
| dias_entre_pesquisas | smallint | sim | `7` | empresa | No máximo uma pesquisa por contato a cada tantos dias (padrão 7). |

### confirmacoes_de_identidade

Cada confirmação de identidade de quem aceita uma proposta: o código mandado pela conversa, ligado ao PDF.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| proposta_id | uuid | sim |  | sistema | A versão da proposta. |
| meio | text | sim |  | sistema | Por onde o código foi: whatsapp ou chat_do_site. |
| destino | text | sim |  | pessoal | O telefone ou o visitante do chat que recebeu o código. |
| nome_informado | text | sim |  | pessoal | O nome que a pessoa confirmou ao pedir o código. |
| codigo_hash | text | sim |  | sensivel | Resumo SHA-256 do código (o código não fica guardado). |
| enviado_em | timestamp with time zone | sim | `now()` | sistema | Quando o código foi mandado. |
| vale_ate | timestamp with time zone | sim |  | sistema | Até quando o código vale. |
| tentativas | smallint | sim | `0` | sistema | Tentativas erradas com este código. |
| confirmado_em | timestamp with time zone | não |  | sistema | Quando o código certo foi digitado. |
| ip | text | não |  | pessoal | O IP de quem pediu e confirmou. |
| aparelho | text | não |  | pessoal | O navegador de quem pediu e confirmou. |
| pdf_sha256 | text | sim |  | sistema | A impressão digital do PDF que a pessoa viu. |

### confirmacoes_de_voz

Ação pedida por voz ao coordenador (M12-15) que espera o "sim" da pessoa: dinheiro, envio para fora ou apagar.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da ação guardada. Chave primária. |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| conversa_id | uuid | sim |  | sistema | A conversa falada com o coordenador. |
| pessoa_id | uuid | sim |  | sistema | Quem pediu e é a única que confirma. |
| agente_id | uuid | sim |  | sistema | O agente que chamou a ferramenta. |
| execucao_id | uuid | não |  | sistema | A execução que guardou a ação. |
| ferramenta | text | sim |  | sistema | A ferramenta que vai rodar. |
| parametros | jsonb | sim |  | empresa | Os parâmetros exatos da chamada: o "sim" roda estes, sem a IA gerar de novo. |
| conferencia | text | sim |  | sistema | O hash dos parâmetros (como nas aprovações): o que roda é o que foi guardado. |
| resumo | text | sim |  | empresa | O que vai ser feito, lido para a pessoa confirmar. |
| situacao | text | sim | `'pendente'::text` | sistema | pendente, confirmada, cancelada ou falhou. |
| observacao | text | não |  | empresa | O que aconteceu depois de confirmada (feito, foi para a aprovação ou o erro). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi guardada. |
| vence_em | timestamp with time zone | sim | `(now() + '00:10:00'::interval)` | sistema | Até quando espera o "sim" (10 minutos); depois, conta como cancelada. |
| decidida_em | timestamp with time zone | não |  | sistema | Quando foi confirmada ou cancelada. |

### consumo_de_ia

Cada chamada de um agente interno ao modelo de IA: tokens e custo (M4-06).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| execucao_id | uuid | não |  | sistema | Execução do agente. |
| agente_id | uuid | não |  | sistema | Agente. |
| conta_id | uuid | não |  | sistema | Conta de IA usada. |
| modelo | text | sim |  | sistema | Modelo usado. |
| tokens_entrada | integer | sim | `0` | sistema | Tokens de entrada. |
| tokens_saida | integer | sim | `0` | sistema | Tokens de saída. |
| tokens_cache | integer | sim | `0` | sistema | Tokens lidos do cache. |
| custo_micros | bigint | sim | `0` | sistema | Custo em microdólares (zero na assinatura). |
| sem_preco | boolean | sim | `false` | sistema | O modelo não tinha preço: o custo usou o maior da tabela. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando a chamada terminou. |
| tipo | text | sim | `'modelo'::text` | sistema | modelo (tokens), transcricao (minutos de áudio), voz (segundos falados, M12-14) ou voz_em_tempo_real (minutos de sessão com o coordenador, M12-16). |
| segundos | integer | não |  | sistema | Na transcrição e na voz: os segundos de áudio. |
| tarefa_id | uuid | não |  | sistema | O custo informado pelo agente externo: a tarefa em que ele trabalhou (M12-12). |
| informado | boolean | sim | `false` | sistema | Custo informado pelo agente externo (informar_custo, M12-12): fora dos tetos e num bloco próprio no painel. |
| pessoa_id | uuid | não |  | sistema | Na voz em tempo real, quem conversou (o gasto do mês por pessoa). Aponta para pessoas.id. |

### contadores_da_api

Pedidos por minuto na API pública, por chave e da empresa inteira (chave nula). Apagados depois de 2 horas.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa contada. Aponta para empresas.id. |
| chave_id | uuid | não |  | sistema | Chave contada; nula: o total da empresa. |
| inicio | timestamp with time zone | sim |  | sistema | Começo do minuto. |
| valor | integer | sim | `0` | sistema | Quantos pedidos no minuto. |

### contadores_de_agente

Contadores dos limites dos agentes: pedidos por minuto (por chave) e leituras por hora (por agente). Apagados depois de 2 horas.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa do agente. Aponta para empresas.id. |
| agente_id | uuid | sim |  | sistema | Agente contado. |
| chave_id | uuid | não |  | sistema | Chave usada (só nos pedidos por minuto). |
| janela | text | sim |  | sistema | pedidos_minuto ou leituras_hora. |
| inicio | timestamp with time zone | sim |  | sistema | Começo da janela (minuto ou hora cheios). |
| valor | integer | sim | `0` | sistema | Quantos pedidos ou registros lidos na janela. |

### contas_de_ia

Contas de IA da empresa (Anthropic, OpenAI e compatíveis). A chave fica só cifrada e nunca sai pela API.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da conta (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da conta. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome da conta nas telas (ex.: Anthropic da Nolask). |
| provedor | text | sim |  | empresa | anthropic, compativel_openai (OpenAI e parecidos, pelo endereço), chatgpt (só assinatura), elevenlabs (só voz, M12-14) ou google (Gemini, só a voz em tempo real por enquanto, M12-16). |
| endereco | text | não |  | empresa | Endereço da API, só para compativel_openai. |
| chave_cifrada | bytea | sim |  | sensivel | A chave do provedor cifrada com a chave de dados da empresa (AES-256-GCM). |
| final_da_chave | text | sim |  | empresa | Os 4 últimos caracteres da chave, para reconhecer a conta. |
| situacao | text | sim | `'ativa'::text` | sistema | ativa ou com_erro (o último teste ou chamada falhou). |
| ultimo_erro | text | não |  | sistema | O que deu errado, em texto curto e sem a chave. |
| teto_mensal | integer | não |  | empresa | Teto de gasto por mês em centavos de dólar (conferido na M4-06). |
| testada_em | timestamp with time zone | não |  | sistema | Último teste da chave. |
| criada_por | uuid | sim |  | sistema | Quem conectou a conta. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a conta foi conectada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última mudança na conta. |
| credencial | text | sim | `'chave_de_api'::text` | empresa | chave_de_api (cobrada por uso) ou assinatura (o login de um plano, M4-10). |
| termos_aceitos_por | uuid | não |  | sistema | Assinatura: quem aceitou o aviso dos termos do provedor. |
| termos_aceitos_em | timestamp with time zone | não |  | sistema | Assinatura: quando o aviso foi aceito. |
| versao_do_aviso | integer | não |  | sistema | Assinatura: a versão do aviso que foi aceita. |
| limite_do_plano_ate | timestamp with time zone | não |  | sistema | Assinatura: o limite do plano acabou e volta nesta hora. |
| limite_de_tokens | bigint | não |  | empresa | Assinatura: tokens por mês a partir dos quais o administrador é avisado (ou a conta para). |
| ao_chegar_no_limite | text | sim | `'avisar'::text` | empresa | avisar (só avisa) ou parar (para aos 100%). |
| modelo_de_transcricao | text | não |  | empresa | O modelo que transcreve os áudios das conversas (M8-08); nulo: esta conta não transcreve. |
| preco_da_transcricao | integer | não |  | empresa | Preço da transcrição em microdólares por minuto, ajustado pelo administrador (nulo: o de referência). |
| modelo_de_voz | text | não |  | empresa | O modelo que transforma as respostas dos agentes em fala (M12-14); nulo: esta conta não fala. |
| preco_da_voz | integer | não |  | empresa | Preço da voz em microdólares por minuto de fala, ajustado pelo administrador (nulo: o de referência). |
| modelo_de_tempo_real | text | não |  | empresa | O modelo da voz em tempo real com o coordenador (M12-16); nulo: esta conta não é a da voz em tempo real. |
| preco_do_tempo_real | integer | não |  | empresa | Preço da voz em tempo real em microdólares por minuto de sessão, ajustado pelo administrador (nulo: o de referência). |
| agente_no_provedor | text | não |  | sistema | Na ElevenLabs, o id do agente "Mago OS" que o sistema criou na conta dela para a voz em tempo real. |
| voz_reserva | boolean | sim | `false` | empresa | Com modelo_de_voz: esta conta é a reserva da voz das respostas (fala só quando a principal falha). |
| tempo_real_reserva | boolean | sim | `false` | empresa | Com modelo_de_tempo_real: esta conta é a reserva da voz em tempo real (abre só quando a principal falha). |
| falha_avisada_em | timestamp with time zone | não |  | sistema | Quando os administradores foram avisados da última falha desta conta como principal de uma voz (no máximo um aviso por dia). |
| transcricao_reserva | boolean | sim | `false` | empresa | Com modelo_de_transcricao: esta conta é a reserva da transcrição (só transcreve quando a principal falha). |

### contas_de_pagamentos

A conta da empresa num gateway de pagamento (M10-04): a chave no cofre e onde caem os pagamentos.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (vai no endereço dos avisos). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona da conta. Aponta para empresas.id. |
| gateway | text | sim |  | empresa | O gateway (asaas). |
| ambiente | text | sim |  | empresa | testes (sandbox) ou producao. |
| situacao | text | sim | `'ligada'::text` | sistema | ligada, com_falha ou desligada. |
| chave_cifrada | bytea | sim |  | sensivel | A chave de API do gateway, cifrada pelo cofre da empresa. |
| final_da_chave | text | sim |  | sistema | Os 4 últimos caracteres da chave, para reconhecer na tela. |
| resumo_do_token | text | sim |  | sensivel | SHA-256 do token que o gateway manda nos avisos (o token não é guardado). |
| avisos_no_gateway_id | text | não |  | sistema | O id do cadastro do endereço dos avisos no gateway. |
| conta_financeira_id | uuid | sim |  | empresa | A conta do financeiro onde caem os pagamentos (a carteira do gateway). |
| notificacoes_do_gateway | boolean | sim | `false` | empresa | Se o gateway manda as notificações dele aos clientes (padrão: não). |
| falha | text | não |  | sistema | A última falha da chave ou dos avisos, em palavras simples. |
| falhando_desde | timestamp with time zone | não |  | sistema | Desde quando falha. |
| ultimo_aviso_em | timestamp with time zone | não |  | sistema | O último aviso certo do gateway. |
| ligada_por | uuid | sim |  | sistema | Pessoa que ligou a conta (ou trocou a chave). |
| ligada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi ligada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | A última mudança. |
| conferida_em | timestamp with time zone | não |  | sistema | A última conferência da chave e dos avisos. |
| juros_ao_mes | numeric(4,2) | sim | `0` | empresa | Juros ao mês depois do vencimento, em %, em cada cobrança. |
| multa | numeric(4,2) | sim | `0` | empresa | Multa depois do vencimento, em %, em cada cobrança. |
| desconto | numeric(4,2) | sim | `0` | empresa | Desconto para pagar até o vencimento, em %, em cada cobrança. |

### contas_financeiras

Contas bancárias, caixas, cartões e carteiras de pagamento da empresa (M10-01), uma moeda cada. Nunca apagadas.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da conta. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona da conta. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome da conta (por exemplo, "Itaú PJ" ou "Caixa da loja"). |
| tipo | text | sim |  | empresa | conta_corrente, poupanca, caixa, cartao_de_credito ou carteira_de_pagamento. |
| banco | text | não |  | empresa | Nome do banco ou da instituição. |
| codigo_do_banco | text | não |  | empresa | Código do banco (3 dígitos), opcional. |
| agencia | text | não |  | sensivel | Agência. |
| numero | text | não |  | sensivel | Número da conta. |
| moeda | text | sim | `'BRL'::text` | empresa | Moeda da conta: BRL, USD ou EUR. |
| saldo_inicial_centavos | bigint | sim | `0` | sensivel | Saldo no dia do saldo inicial, em centavos. |
| saldo_inicial_em | date | sim | `CURRENT_DATE` | sensivel | Dia do saldo inicial. |
| padrao_para_receber | boolean | sim | `false` | empresa | Conta padrão para receber nesta moeda (uma por moeda). |
| situacao | text | sim | `'ativa'::text` | empresa | ativa ou arquivada. |
| criado_por | uuid | não |  | sistema | Pessoa que criou. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criada. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### contatos

Contatos da empresa (M7-01): pessoas e organizações de fora (clientes, leads, fornecedores, parceiros).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do contato. Aponta para empresas.id. |
| tipo | text | sim |  | empresa | pessoa ou organizacao. |
| nome | text | sim |  | pessoal | Nome da pessoa ou da organização. |
| papeis | text[] | sim | `'{outro}'::text[]` | empresa | lead, cliente, fornecedor, parceiro ou outro (um ou mais). |
| documento | text | não |  | pessoal | CPF (11 dígitos) ou CNPJ (14 dígitos), só os números. |
| responsavel_id | uuid | não |  | sistema | A pessoa da equipe que cuida do contato. |
| fuso | text | não |  | empresa | Fuso horário do contato (IANA). |
| observacoes | text | não |  | pessoal | O que a equipe precisa saber sobre o contato. |
| situacao | text | sim | `'ativo'::text` | sistema | ativo, arquivado ou juntado (foi juntado em outro). |
| juntado_em_id | uuid | não |  | sistema | No contato juntado: o contato que ficou. |
| criado_por | uuid | sim |  | sistema | Quem cadastrou (pessoa). |
| criado_por_agente_id | uuid | não |  | sistema | O agente que cadastrou pela ferramenta, a pedido de quem criou. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi cadastrado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | A última mudança. |
| identificado | boolean | sim | `true` | sistema | Falso no contato criado sozinho por uma conversa, até alguém confirmar o nome (M8-01). |
| origem_canal_id | uuid | não |  | sistema | O canal da conversa que criou o contato, se foi assim. |
| sem_mensagens_automaticas_em | timestamp with time zone | não |  | sistema | Quando o contato pediu para não receber mensagens automáticas (as cadências não mandam mais nada). |
| ficha_tentou_em | timestamp with time zone | não |  | sistema | A última vez que a ficha viva falhou (a fila tenta de novo depois de uma hora, M12-04). |
| horario_comercial | jsonb | não |  | empresa | Quando o contato atende, por dia da semana ("0" domingo a "6" sábado), com os intervalos HH:MM no fuso dele (nulo: segunda a sexta, das 9h às 18h, estimado). |

### contatos_de_evento

Os contatos (clientes) de cada evento (M13-04), com a resposta pela página do link e a chave do link.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa do evento. Aponta para empresas.id. |
| evento_id | uuid | sim |  | sistema | O evento (ou a série). Chave primária. |
| contato_id | uuid | sim |  | sistema | O contato convidado. Chave primária. |
| resposta | text | sim | `'pendente'::text` | pessoal | pendente, vou, nao_vou ou remarcar. |
| respondeu_em | timestamp with time zone | não |  | sistema | Quando respondeu. |
| recado | text | não |  | pessoal | O que o contato escreveu ao pedir para remarcar ou ao cancelar. |
| chave | uuid | sim | `gen_random_uuid()` | sensivel | A chave do link do convite. O link leva também a assinatura do servidor, que não é guardada. |
| convidado_em | timestamp with time zone | sim | `now()` | sistema | Quando o contato entrou no evento. |

### contatos_de_projeto

Os contatos que cada projeto cita (até 20). O funcionário membro do projeto vê esses contatos.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do projeto e do contato). Aponta para empresas.id. |
| projeto_id | uuid | sim |  | sistema | Projeto. Chave primária. |
| contato_id | uuid | sim |  | sistema | Contato. Chave primária. |
| ordem | integer | sim | `0` | sistema | Posição no projeto. |
| origem | text | sim | `'pessoa'::text` | sistema | pessoa (ligado por alguém) ou indicio (uma conversa do contato cita o nome do projeto, M12-05). |

### contatos_de_tarefa

Os contatos que cada tarefa cita (até 20).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma da tarefa e do contato). Aponta para empresas.id. |
| tarefa_id | uuid | sim |  | sistema | Tarefa. Chave primária. |
| contato_id | uuid | sim |  | sistema | Contato. Chave primária. |
| ordem | integer | sim | `0` | sistema | Posição na tarefa. |
| origem | text | sim | `'pessoa'::text` | sistema | pessoa (ligado por alguém) ou indicio (a tarefa ou um comentário cita o nome do contato, M12-05). |

### contatos_em_organizacoes

A pessoa (contato) ligada a uma organização (contato), com o cargo.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa dos dois contatos. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | O contato do tipo pessoa. Chave primária. |
| organizacao_id | uuid | sim |  | sistema | O contato do tipo organização. Chave primária. |
| cargo | text | não |  | pessoal | O cargo da pessoa na organização. |
| ordem | integer | sim | `0` | sistema | Posição na ficha (a primeira aparece na lista). |

### contratos_financeiros

Contratos recorrentes com os clientes (M10-07): cada período vira uma conta a receber, lançada com antecedência. Nunca apagados: encerrados com o motivo.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do contrato. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona do contrato. Aponta para empresas.id. |
| titulo | text | sim |  | empresa | O que é (ex.: Manutenção do site). |
| contato_id | uuid | sim |  | empresa | O cliente. |
| negocio_id | uuid | não |  | empresa | O negócio de onde veio, se houver. |
| proposta_id | uuid | não |  | empresa | A proposta aceita de onde veio, se houver. |
| valor_centavos | bigint | sim |  | sensivel | Valor de cada período em centavos (a soma dos itens). |
| moeda | text | sim | `'BRL'::text` | empresa | Moeda do valor (ISO 4217). |
| periodicidade | text | sim |  | empresa | mensal, trimestral ou anual. |
| dia_do_vencimento | smallint | sim |  | empresa | Dia do vencimento (no mês menor, o último dia). |
| inicio | date | sim |  | empresa | Quando o contrato começa. |
| fim_da_vigencia | date | não |  | empresa | Até quando vale. Vazio: sem prazo. |
| meses_de_vigencia | smallint | não |  | empresa | Quantos meses cada renovação acrescenta. |
| renovacao_automatica | boolean | sim | `true` | empresa | No fim da vigência, renova sozinho por mais meses_de_vigencia. |
| reajuste | text | sim | `'nenhum'::text` | empresa | nenhum, percentual (fixo) ou indice (informado à mão no mês do reajuste). |
| reajuste_percentual | numeric(5,2) | não |  | empresa | O percentual fixo do reajuste anual. |
| indice_do_reajuste | text | não |  | empresa | O nome do índice (ex.: IPCA, IGP-M). |
| mes_do_reajuste | smallint | não |  | empresa | Mês do ano em que o reajuste é proposto (1 a 12). |
| dias_de_antecedencia | smallint | sim | `10` | empresa | Quantos dias antes do vencimento cada período é lançado. |
| mandar_cobranca | boolean | sim | `true` | empresa | Com o Asaas ligado, gera a cobrança de cada período e manda pela conversa. |
| categoria_id | uuid | não |  | empresa | Categoria de receita dos períodos. |
| centro_de_custo_id | uuid | não |  | empresa | Centro de custo dos períodos, se houver. |
| conta_id | uuid | não |  | empresa | Conta prevista dos períodos. |
| responsavel_id | uuid | sim |  | empresa | Pessoa que cuida do contrato e dos períodos. |
| proximo_vencimento | date | sim |  | sistema | Vencimento do próximo período a lançar. |
| situacao | text | sim | `'ativo'::text` | empresa | ativo, pausado (não lança) ou encerrado. |
| encerrado_em | timestamp with time zone | não |  | sistema | Quando foi encerrado. |
| motivo_do_encerramento | text | não |  | empresa | Por que foi encerrado. |
| criado_por_pessoa_id | uuid | não |  | sistema | Pessoa que criou. |
| criado_por_agente_id | uuid | não |  | sistema | Agente que criou (a pedido de uma pessoa). |
| observacoes | text | não |  | empresa | Observações livres. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |
| forma_de_pagamento | text | sim | `'o_cliente_escolhe'::text` | empresa | Forma da cobrança de cada período no Asaas: boleto, pix, cartao ou o_cliente_escolhe. |
| reajuste_pendente | boolean | sim | `false` | sistema | O aviso do reajuste foi ao responsável e espera a confirmação (vale até o período do mês do reajuste ser lançado). |
| reajuste_pendente_percentual | numeric(5,2) | não |  | empresa | Percentual proposto no aviso (no índice, nulo até quem confirma informar). |
| reajuste_conferido_em | date | não |  | sistema | Primeiro dia do mês do reajuste já conferido (não avisa duas vezes no mesmo ano). |
| ultimo_reajuste_em | date | não |  | sistema | Dia em que o último reajuste foi confirmado. |
| avisou_fim_em | date | não |  | sistema | Fim da vigência que já teve o aviso de 30 dias antes. |
| regua_id | uuid | não |  | empresa | A régua de cobrança própria do contrato (nula: a padrão da empresa). |
| canais_da_cobranca | text[] | não |  | empresa | Os canais da cobrança deste contrato (nulo: os do funil do negócio, ou os da empresa). |

### conversas

Conversas de uma pessoa com um agente interno (M4-02). Só a dona vê.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da conversa (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da conversa. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Pessoa dona da conversa. |
| agente_id | uuid | sim |  | sistema | Agente interno com quem ela fala. |
| titulo | text | sim |  | pessoal | Título (a primeira frase do pedido). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a conversa começou. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última mensagem. |
| canal | text | sim | `'app'::text` | sistema | Onde a conversa começou: app, telegram ou rotina (aberta por uma rotina em nome do dono). |

### conversas_com_contatos

Conversas da empresa com contatos (M8-01), num canal. Separadas das conversas da pessoa com o coordenador.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da conversa. Aponta para empresas.id. |
| canal_id | uuid | sim |  | sistema | O canal (número ou balão). |
| contato_id | uuid | sim |  | sistema | O contato da conversa. |
| identificador | text | sim |  | pessoal | Por onde o contato fala: o telefone (formato internacional), o e-mail ou o visitante do site. |
| mais_de_um_contato | boolean | sim | `false` | sistema | O telefone está em mais de um contato: a conversa avisa e deixa trocar à mão. |
| dono_id | uuid | não |  | sistema | A pessoa da equipe que cuida da conversa. |
| com_agente | boolean | sim | `false` | sistema | A conversa está com o agente do canal. |
| situacao | text | sim | `'aberta'::text` | sistema | aberta, esperando_cliente, esperando_equipe ou resolvida (resolvida não reabre sozinha). |
| ultimo_a_responder | text | não |  | sistema | contato, agente ou pessoa. |
| ultima_mensagem_em | timestamp with time zone | não |  | sistema | Hora da última mensagem. |
| aberta_em | timestamp with time zone | sim | `now()` | sistema | Quando a conversa começou. |
| resolvida_em | timestamp with time zone | não |  | sistema | Quando foi resolvida. |
| resolvida_por | uuid | não |  | sistema | Quem resolveu (vazio: o sistema ou o agente). |
| avisado_em | timestamp with time zone | não |  | sistema | O último aviso de mensagem nova ao dono (no máximo um a cada 5 minutos). |
| resumo | text | não |  | pessoal | Resumo da conversa longa, para o agente (M8-05). |
| fora_do_horario_avisado_em | timestamp with time zone | não |  | sistema | Quando a mensagem de fora do horário saiu nesta conversa (uma vez por período fechado). |
| passada_em | timestamp with time zone | não |  | sistema | Quando o agente passou a conversa para uma pessoa (M8-06); nula sem passagem ou depois de devolver. |
| motivo_da_passagem | text | não |  | sistema | Por que o agente passou a conversa. |
| resumo_da_passagem | text | não |  | pessoal | O resumo do agente para a equipe: o que o contato quer e o que já foi dito. |
| escalada_em | timestamp with time zone | não |  | sistema | Quando o gestor foi avisado de que ninguém assumiu no prazo. |
| com_agente_desde | timestamp with time zone | sim | `now()` | sistema | Desde quando a conversa está com o agente (conta as respostas seguidas dele). |
| pode_ser_contato_id | uuid | não |  | sistema | O contato que já tem o e-mail ou o telefone que o cliente deixou: a equipe confere e troca (nunca junta sozinho). |
| agente_atual_id | uuid | não |  | sistema | O especialista que atende agora (vazio: o agente geral do canal). |
| passagens_entre_agentes | smallint | sim | `0` | sistema | Passagens seguidas entre agentes sem uma resposta ao cliente (na quarta, vai para uma pessoa). |
| resumo_tentou_em | timestamp with time zone | não |  | sistema | A última tentativa do resumo corrido sem modelo disponível (M12-03). |
| aviso_de_audio_em | timestamp with time zone | não |  | sistema | Quando saiu ao cliente a resposta fixa do áudio sem transcrição (M12-14), para não repetir em 24 horas. |
| idioma_do_cliente | text | não |  | sistema | A última língua em que o cliente escreveu, pelo código ISO 639 (pt, en, es...), como o agente informou (decisão 0143). Nula: ainda não se sabe. |
| assunto | text | não |  | pessoal | No e-mail: o assunto da troca. |
| por_email | boolean | sim | `false` | sistema | A conversa é uma troca de e-mail: o mesmo contato pode ter várias abertas no canal. |

### conversas_de_chamado

As conversas com contatos (M8) ligadas a cada chamado (M11-01).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| chamado_id | uuid | sim |  | sistema | Chamado. Chave primária. |
| conversa_id | uuid | sim |  | sistema | Conversa ligada. Chave primária. |
| ligada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi ligada. |

### conversas_de_teste

Conversa de teste com um agente (M12-08): as ações ficam simuladas, nada sai para fora e o rascunho vale só aqui.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da conversa de teste. Chave primária. |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| agente_id | uuid | sim |  | sistema | O agente testado. |
| pessoa_id | uuid | sim |  | sistema | Quem testa. |
| nome_do_cliente | text | sim | `'Cliente de teste'::text` | empresa | O nome do cliente fictício (no agente de atendimento, quem testa faz o papel dele). |
| papel_do_cliente | text | não |  | sistema | O papel de cliente escolhido (curioso, apressado, irritado ou golpista), ou nulo. |
| instrucoes_em_rascunho | text | não |  | empresa | As instruções do agente em rascunho: substituem as dele só nesta conversa (nulo: as de sempre). |
| modelo_conta_id | uuid | não |  | sistema | A conta do modelo em rascunho (nulo: o do agente). Conta que sumiu: o teste avisa e não roda. |
| modelo | text | não |  | sistema | O modelo em rascunho (nulo: o do agente). |
| skills_em_rascunho | boolean | sim | `false` | sistema | Usa a versão em rascunho das skills da empresa que têm uma. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando o teste começou. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | A última mensagem ou mudança. |
| prova_id | uuid | não |  | sistema | Na prova (M12-09): a conversa de um caso, escondida da área de testes. |
| skill_em_prova_id | uuid | não |  | sistema | Na prova de uma skill (M12-09): só esta skill usa a versão em rascunho. |

### criterios_de_qualificacao

Os critérios de qualificação de cada funil (até 12, somando 100 pontos): a nota do lead é a soma dos "sim".

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| funil_id | uuid | sim |  | sistema | O funil. |
| ordem | smallint | sim |  | empresa | Ordem do critério (a partir de 0). |
| nome | text | sim |  | empresa | Nome curto, ex.: Orçamento. |
| pergunta | text | sim |  | empresa | O que o agente precisa descobrir. |
| pontos | smallint | sim |  | empresa | Pontos que o "sim" soma na nota. |

### dados_para_receber

Como cada pessoa recebe os reembolsos (M10-02): chave Pix ou conta. Só a pessoa e quem vê os dados sensíveis do financeiro veem.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| pessoa_id | uuid | sim |  | sistema | A pessoa dona dos dados. Chave primária. |
| tipo_da_chave_pix | text | não |  | sensivel | Tipo da chave Pix. |
| chave_pix | text | não |  | sensivel | Chave Pix. |
| banco | text | não |  | sensivel | Banco da conta. |
| agencia | text | não |  | sensivel | Agência. |
| conta | text | não |  | sensivel | Número da conta. |
| titular | text | não |  | sensivel | Nome do titular, se não for a própria pessoa. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### documentos_de_conhecimento

Documentos da base de conhecimento (M9-14) que os agentes consultam: textos escritos na tela e arquivos.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do documento. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona do documento. Aponta para empresas.id. |
| titulo | text | sim |  | empresa | Título (o nome que o agente cita). |
| origem | text | sim |  | sistema | texto (escrito na tela) ou arquivo (enviado). |
| texto | text | sim |  | empresa | O texto: o escrito na tela ou o extraído do arquivo. |
| arquivo_nome | text | não |  | empresa | Nome do arquivo enviado. |
| arquivo_tipo | text | não |  | sistema | Formato do arquivo. |
| arquivo_tamanho | bigint | não |  | sistema | Tamanho do arquivo em bytes. |
| arquivo_paginas | integer | não |  | sistema | Páginas do PDF. |
| arquivo_caminho | text | não |  | sistema | Onde o arquivo está no depósito (separado por empresa). |
| arquivado | boolean | sim | `false` | empresa | Arquivado: nenhum agente lê, sem apagar. |
| criado_por | uuid | não |  | sistema | A pessoa que criou (ou aprovou o que o agente escreveu). |
| criado_por_agente_id | uuid | não |  | sistema | O agente que escreveu, quando veio de escrever_na_base. |
| atualizado_por | uuid | não |  | sistema | A pessoa da última mudança. |
| atualizado_por_agente_id | uuid | não |  | sistema | O agente da última mudança, quando foi um agente. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### emails_aos_contatos

Os e-mails da empresa ao contato pelo Mago OS (M10-13): a venda fechada e a fatura de cada período do contrato.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| tipo | text | sim |  | empresa | venda_fechada (no aceite), fatura_do_periodo (no período do contrato), lembrete_da_regua, envio_da_cobranca (uma pessoa mandou o link pela ficha da conta), resposta_do_chamado (M11-03), pesquisa_de_satisfacao (M11-11), confirmacao_do_chamado (o pedido do "não achei" da central chegou), convite_de_evento ou lembrete_de_evento (M13-04, com o arquivo de agenda). |
| contato_id | uuid | sim |  | empresa | O contato que recebe. |
| para | text | não |  | pessoal | O e-mail do contato no momento do envio (nulo: o contato não tinha e-mail). |
| lancamento_ids | uuid[] | sim |  | empresa | As contas a receber do e-mail (as parcelas da venda, ou o período); vazio na resposta do chamado. |
| proposta_id | uuid | não |  | empresa | A proposta aceita (venda fechada). |
| contrato_id | uuid | não |  | empresa | O contrato (fatura do período). |
| situacao | text | sim | `'pendente'::text` | sistema | pendente, enviado, falhou ou sem_email. |
| motivo | text | não |  | sistema | Por que não saiu (falhou ou sem_email). |
| tentativas | smallint | sim | `0` | sistema | Quantas vezes a rotina tentou mandar. |
| proxima_tentativa_em | timestamp with time zone | sim | `now()` | sistema | Quando a rotina tenta de novo. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando entrou na fila. |
| enviado_em | timestamp with time zone | não |  | sistema | Quando o provedor aceitou o e-mail. |
| assunto | text | não |  | empresa | O assunto do lembrete da régua, do envio da cobrança ou da resposta do chamado. |
| texto | text | não |  | pessoal | O texto do lembrete da régua, do envio da cobrança ou da resposta do chamado, pronto. |
| chamado_id | uuid | não |  | empresa | O chamado (resposta do chamado). |
| evento_id | uuid | não |  | sistema | O evento do convite ou do lembrete (M13-04). |

### emails_filtrados

E-mails que não são de gente (M13-06): propaganda, resposta automática e aviso de sistema. Não abrem conversa nem chamam a IA; ficam 30 dias, e uma pessoa pode liberar.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do canal. Aponta para empresas.id. |
| canal_id | uuid | sim |  | sistema | O canal de e-mail para onde foi escrito. |
| motivo | text | sim |  | sistema | propaganda, resposta_automatica ou aviso_de_sistema. |
| de | text | sim |  | pessoal | O endereço de quem mandou. |
| nome_de | text | não |  | pessoal | O nome de quem mandou. |
| assunto | text | não |  | pessoal | O assunto. |
| inicio | text | não |  | pessoal | O começo do texto. |
| id_no_provedor | text | sim |  | sistema | O Message-ID (para não guardar duas vezes). |
| caminho | text | sim |  | sistema | Onde o e-mail inteiro está no depósito. |
| recebido_em | timestamp with time zone | sim |  | sistema | Quando chegou. |
| apagar_em | timestamp with time zone | sim | `(now() + '30 days'::interval)` | sistema | Quando sai do Mago OS (30 dias depois de chegar). |
| liberado_em | timestamp with time zone | não |  | sistema | Quando uma pessoa tirou dos filtrados (virou conversa). |
| liberado_por | uuid | não |  | sistema | Quem tirou dos filtrados. |

### empresas

Empresas que usam o Mago OS. Cada empresa só enxerga a própria linha; todas as outras tabelas de negócio apontam para cá pela coluna empresa_id.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da empresa (UUID v7, em ordem de criação). Chave primária. |
| nome | text | sim |  | empresa | Nome da empresa como aparece no sistema. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a empresa foi cadastrada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última alteração no cadastro da empresa. |
| situacao | text | sim | `'ativa'::text` | sistema | ativa: funciona normalmente. suspensa: ninguém da empresa entra e nenhum dado dela aparece. |
| exigir_dois_fatores | boolean | sim | `false` | empresa | Se o administrador exigiu o 2FA de todas as pessoas da empresa (para administradores ele é sempre obrigatório). |
| exigir_passkey | boolean | sim | `false` | empresa | Se o administrador exigiu passkey de todas as pessoas da empresa (o código do app deixa de valer sozinho). |
| tipo | text | não |  | empresa | pj: empresa com CNPJ. pf: pessoa física com CPF. Vazio nas contas criadas antes da M1-11. |
| documento | text | não |  | pessoal | CNPJ ou CPF, sem pontuação. Várias contas (marcas) podem ter o mesmo documento. O CPF é dado pessoal: aparece mascarado para quem não é administrador nem Dono. |
| nome_legal | text | não |  | empresa | Razão social (CNPJ) ou nome completo (CPF). |
| fuso_horario | text | sim | `'America/Sao_Paulo'::text` | empresa | Fuso horário IANA da conta (ex.: America/Sao_Paulo). |
| idioma | text | sim | `'pt-BR'::text` | empresa | Idioma da conta (ex.: pt-BR). |
| telefone | text | não |  | empresa | Telefone de contato da conta (opcional). |
| texto_do_botao_do_mago | text | não |  | empresa | Texto do botão "Falar com o mago" (até 30 caracteres); vazio usa o padrão. |
| icone_do_botao_do_mago | text | sim | `'mago'::text` | empresa | Ícone do botão "Falar com o mago". |
| email | text | não |  | empresa | E-mail da empresa para os clientes (opcional): as respostas aos e-mails de venda e de cobrança chegam nele. |
| memoria_de_relacionamento_desde | timestamp with time zone | sim | `now()` | sistema | Desde quando as conversas, os chamados e os negócios viram episódios da memória de relacionamento. |
| responsavel_pela_memoria | uuid | não |  | empresa | Quem recebe os achados da manutenção da memória (M12-05). Sem ninguém, os administradores ativos. |
| manutencao_da_memoria_em | date | não |  | sistema | O dia (no fuso da empresa) em que a manutenção de madrugada da memória rodou pela última vez. |
| indicios_ate | timestamp with time zone | sim | `now()` | sistema | Até quando tarefas, comentários e mensagens já foram lidos para ligar contatos e projetos citados (M12-05). |

### entregas_de_webhook

Fila e histórico das entregas dos webhooks (M7-03): uma linha por aviso e webhook, com as tentativas. Ficam 30 dias.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Número único da entrega (o mesmo em todas as tentativas). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| webhook_id | uuid | sim |  | sistema | O webhook. |
| evento | text | sim |  | sistema | O evento (ex.: tarefa.concluida). |
| corpo | jsonb | sim |  | sistema | O aviso (AvisoDoWebhook do contrato): só ids e nomes de campos. |
| situacao | text | sim | `'esperando'::text` | sistema | esperando, entregue, falhou (vai tentar de novo) ou desistiu. |
| tentativas | integer | sim | `0` | sistema | Quantas vezes tentou. |
| ultimo_codigo | integer | não |  | sistema | O código HTTP da última resposta. |
| ultimo_erro | text | não |  | sistema | O que deu errado (sem o corpo da resposta). |
| ultimo_tempo_ms | integer | não |  | sistema | Quanto a última tentativa demorou. |
| proxima_em | timestamp with time zone | não |  | sistema | Quando tenta de novo (nulo: terminou). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando o evento aconteceu. |
| entregue_em | timestamp with time zone | não |  | sistema | Quando foi entregue. |

### entregas_para_aprovar

As entregas que pedem a aprovação do cliente no portal (M11-09): aprovar com código ou pedir ajuste.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma da tarefa). Aponta para empresas.id. |
| tarefa_id | uuid | sim |  | sistema | A tarefa da entrega. |
| mensagem | text | não |  | empresa | O recado da equipe ao cliente. |
| anexo_ids | uuid[] | sim | `'{}'::uuid[]` | sistema | Os anexos da tarefa que fazem parte da entrega. |
| situacao | text | sim | `'pendente'::text` | sistema | pendente, aprovada, ajuste ou cancelada. |
| dias_para_responder | smallint | sim |  | empresa | O prazo do cliente, em dias. |
| responder_ate | timestamp with time zone | sim |  | sistema | Até quando o cliente responde. |
| avisou_sem_resposta_em | timestamp with time zone | não |  | sistema | Quando a equipe foi avisada de que o prazo passou sem resposta (uma vez). |
| pedida_por_pessoa_id | uuid | sim |  | sistema | Quem pediu a aprovação. |
| pedida_em | timestamp with time zone | sim | `now()` | sistema | Quando foi pedida. |
| decidida_por_contato_id | uuid | não |  | sistema | O contato que aprovou ou pediu ajuste. |
| decidida_por_pessoa_id | uuid | não |  | sistema | A pessoa da equipe que cancelou. |
| decidida_em | timestamp with time zone | não |  | sistema | Quando foi aprovada, recusada ou cancelada. |
| comentario | text | não |  | empresa | O que o cliente pediu de ajuste (ou o recado da aprovação). |

### envios_de_cadencia

Cada passo que saiu (a mensagem, ou a execução do agente que escreve).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| inscricao_id | uuid | sim |  | sistema | A inscrição. |
| contato_id | uuid | sim |  | sistema | O contato (para o limite por semana). |
| passo | smallint | sim |  | sistema | O passo (a partir de 0). |
| mensagem_id | uuid | não |  | sistema | A mensagem que saiu. |
| execucao_id | uuid | não |  | sistema | A execução do agente que escreve o passo. |
| enviado_em | timestamp with time zone | sim | `now()` | sistema | Quando saiu. |

### envios_de_regua

Cada lembrete da régua que saiu (a mensagem, ou a execução do agente que escreve), ou que ficou de fora.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| regua_id | uuid | sim |  | sistema | A régua. |
| lancamento_id | uuid | sim |  | sistema | O lançamento a receber. |
| cobranca_id | uuid | sim |  | sistema | A cobrança cujo link foi no lembrete. |
| contato_id | uuid | sim |  | sistema | O contato (para o limite por semana). |
| dias | smallint | sim |  | sistema | O passo (dias em relação ao vencimento). |
| pulado | boolean | sim | `false` | sistema | O passo ficou de fora (antes da cobrança, ou a régua ficou para trás). |
| mensagem_id | uuid | não |  | sistema | A mensagem que saiu. |
| execucao_id | uuid | não |  | sistema | A execução do agente que escreve o lembrete. |
| enviado_em | timestamp with time zone | sim | `now()` | sistema | Quando saiu. |
| email_id | uuid | não |  | sistema | O e-mail do lembrete. |
| de_fora | text | não |  | sistema | O canal que ficou de fora neste lembrete e o motivo. |

### episodios_de_contato

Episódios da memória de relacionamento (M12-03): uma conversa, um chamado ou um negócio fechado, guardado como aconteceu.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do episódio. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona do episódio. Aponta para empresas.id. |
| contato_id | uuid | sim |  | sistema | O contato do episódio. |
| tipo | text | sim |  | sistema | conversa, chamado ou negocio. |
| conversa_id | uuid | não |  | sistema | A conversa de origem. |
| chamado_id | uuid | não |  | sistema | O chamado de origem. |
| negocio_id | uuid | não |  | sistema | O negócio de origem. |
| falas | jsonb | sim |  | pessoal | O que foi dito, em ordem: quem disse (contato, pessoa, agente ou registro, com o id) e o texto. Não muda. |
| evento_em | timestamp with time zone | sim |  | sistema | Até quando o episódio vai: a última mensagem da conversa, a resolução do chamado ou o fechamento do negócio. |
| extracao | text | sim | `'pendente'::text` | sistema | pendente, feita ou pulada (conversa curta, sem o que extrair). |
| agente_id | uuid | não |  | sistema | O agente cujo modelo extraiu os fatos. |
| tentou_extrair_em | timestamp with time zone | não |  | sistema | A última vez que a extração não rodou (sem conta de IA ou teto batido); tenta de novo de hora em hora. |
| extraido_em | timestamp with time zone | não |  | sistema | Quando a extração terminou. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o episódio foi guardado. |

### espacos

Espaços da empresa: agrupam projetos de uma área ou frente (ex.: Operações).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do espaço (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do espaço. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome do espaço. |
| descricao | text | não |  | empresa | Para que serve o espaço. |
| cor | text | sim | `'#1aa39a'::text` | empresa | Cor do espaço nas telas (#rrggbb). |
| situacao | text | sim | `'ativo'::text` | empresa | ativo ou arquivado (escondido das listas, sem apagar nada). |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o espaço foi criado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança no espaço. |

### especialistas_do_canal

Os agentes especialistas (até 5) de um canal ou de um time de funil: os assuntos e os limites de negociação.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| canal_id | uuid | não |  | sistema | Canal (vazio quando é de um time). |
| agente_id | uuid | sim |  | sistema | O agente de atendimento que é especialista. |
| assuntos | text[] | sim | `'{}'::text[]` | empresa | Os assuntos que ele atende (ex.: desconto). |
| desconto_maximo_porcento | numeric(5,2) | não |  | empresa | Desconto que ele dá sem pedir aprovação (vazio: todo desconto pede aprovação). |
| valor_minimo_centavos | bigint | não |  | empresa | Valor mínimo do negócio depois do desconto (vazio: sem piso). |
| ordem | smallint | sim | `0` | empresa | Ordem na lista do canal. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando entrou no canal. |
| time_id | uuid | não |  | sistema | Time do funil (vazio quando é de um canal). |

### esperas_de_conexao

Trabalho que depende de uma conexão caída: espera aqui e volta para a fila, na ordem, quando ela volta (decisão 0152).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da espera (UUID v7, também a ordem de chegada). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do trabalho. Aponta para empresas.id. |
| conexao_id | uuid | sim |  | sistema | A conexão de que o trabalho depende. |
| fila | text | sim |  | sistema | A fila para onde o trabalho volta. |
| dados | jsonb | sim | `'{}'::jsonb` | sistema | Os dados do trabalho, só com ids (nunca conteúdo de e-mail ou evento). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando o trabalho começou a esperar. |

### estados_de_prioridade

O que cada pessoa fez com os itens da central de prioridades: adiou ou resolveu. Só a dona vê.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| pessoa_id | uuid | sim |  | sistema | Pessoa dona do item. Chave primária. |
| chave | text | sim |  | sistema | Chave do item (tarefa e prazo, menção ou aviso). Chave primária. |
| adiado_ate | timestamp with time zone | não |  | pessoal | Até quando o item fica escondido (volta nesse momento). |
| resolvido_em | timestamp with time zone | não |  | pessoal | Quando a pessoa marcou como resolvido. |
| mudou_em | timestamp with time zone | sim | `now()` | sistema | Quando a pessoa adiou ou resolveu. |

### etapas_de_funil

As etapas de cada funil, em ordem, cada uma com um tipo fixo.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da etapa. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do funil). Aponta para empresas.id. |
| funil_id | uuid | sim |  | sistema | Funil da etapa. |
| nome | text | sim |  | empresa | Nome da etapa. |
| tipo | text | sim |  | empresa | aberta, ganho ou perdido (não muda depois de criada). |
| ordem | smallint | sim | `0` | empresa | Posição da etapa no funil. |
| cadencia_id | uuid | não |  | empresa | O negócio que chega a esta etapa entra nesta cadência. |
| usa_cadencia_padrao | boolean | sim | `true` | empresa | Sem cadência própria, a etapa aberta usa a cadência padrão do funil (falso: nenhuma). |

### etapas_do_especialista

As etapas do funil em que cada especialista entra.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| especialista_id | uuid | sim |  | sistema | O especialista do canal. Chave primária. |
| etapa_id | uuid | sim |  | sistema | A etapa do funil. Chave primária. |

### etiquetas

Etiquetas da empresa, usadas em tarefas, contatos, catálogo, mídias e base de conhecimento.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da etiqueta (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da etiqueta. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome da etiqueta (único na empresa). |
| cor | text | sim |  | empresa | Cor da etiqueta nas telas (#rrggbb). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a etiqueta foi criada. |

### etiquetas_da_midia

Quais etiquetas da empresa cada mídia comercial tem.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma da mídia e da etiqueta). Aponta para empresas.id. |
| midia_id | uuid | sim |  | sistema | Mídia. Chave primária. |
| etiqueta_id | uuid | sim |  | sistema | Etiqueta. Chave primária. |

### etiquetas_de_conhecimento_do_agente

As etiquetas da base de conhecimento que cada agente consulta (sem nenhuma, não consulta nada).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do agente e da etiqueta). Aponta para empresas.id. |
| agente_id | uuid | sim |  | sistema | Agente. Chave primária. |
| etiqueta_id | uuid | sim |  | sistema | Etiqueta que ele consulta. Chave primária. |

### etiquetas_de_contato

Quais etiquetas da empresa cada contato tem.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do contato e da etiqueta). Aponta para empresas.id. |
| contato_id | uuid | sim |  | sistema | Contato. Chave primária. |
| etiqueta_id | uuid | sim |  | sistema | Etiqueta. Chave primária. |

### etiquetas_de_item_do_catalogo

Quais etiquetas da empresa cada item do catálogo tem.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do item e da etiqueta). Aponta para empresas.id. |
| item_id | uuid | sim |  | sistema | Item do catálogo. Chave primária. |
| etiqueta_id | uuid | sim |  | sistema | Etiqueta. Chave primária. |

### etiquetas_de_tarefa

Quais etiquetas cada tarefa tem.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma da tarefa e da etiqueta). Aponta para empresas.id. |
| tarefa_id | uuid | sim |  | sistema | Tarefa. Chave primária. |
| etiqueta_id | uuid | sim |  | sistema | Etiqueta. Chave primária. |

### etiquetas_do_documento

Quais etiquetas da empresa cada documento da base tem.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do documento e da etiqueta). Aponta para empresas.id. |
| documento_id | uuid | sim |  | sistema | Documento. Chave primária. |
| etiqueta_id | uuid | sim |  | sistema | Etiqueta. Chave primária. |

### eventos

Eventos da agenda simples (M5-07): o evento, a série (com regra) e a ocorrência mudada ou cancelada de uma série.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do evento. Aponta para empresas.id. |
| titulo | text | sim |  | empresa | O que é o evento. |
| descricao | text | não |  | empresa | Detalhes. |
| inicio_dia | date | sim |  | empresa | Dia do começo, no fuso do evento. |
| inicio_hora | time without time zone | não |  | empresa | Hora do começo (nula no dia inteiro). |
| fim_dia | date | sim |  | empresa | Dia do fim, no fuso do evento. |
| fim_hora | time without time zone | não |  | empresa | Hora do fim (nula no dia inteiro). |
| dia_inteiro | boolean | sim | `false` | empresa | O evento ocupa os dias inteiros. |
| fuso | text | sim |  | empresa | Fuso em que o começo e o fim foram marcados (IANA). |
| inicio_em | timestamp with time zone | sim |  | sistema | Momento do começo, calculado pelo banco no fuso. |
| fim_em | timestamp with time zone | sim |  | sistema | Momento do fim (dia inteiro: o começo do dia seguinte ao último). |
| local | text | não |  | empresa | Onde (endereço ou sala). |
| link | text | não |  | empresa | Link da reunião (https). |
| criado_por | uuid | sim |  | sistema | Quem criou (edita e cancela, com o administrador). |
| criado_por_agente_id | uuid | não |  | sistema | O agente que marcou o evento pela ferramenta, a pedido de quem criou e com a aprovação dele. |
| tarefa_id | uuid | não |  | sistema | Tarefa ligada ao evento. |
| projeto_id | uuid | não |  | sistema | Projeto ligado ao evento. |
| regra | jsonb | não |  | empresa | Recorrência (RegraDeRecorrencia do contrato), contada a partir do dia do começo. Nula: evento único. |
| serie_id | uuid | não |  | sistema | A série da qual esta ocorrência mudada ou cancelada faz parte. |
| ocorrencia_original | date | não |  | sistema | O dia da ocorrência da série que este evento substitui. |
| situacao | text | sim | `'marcado'::text` | sistema | marcado ou cancelado. |
| alertas | integer[] | não |  | empresa | Minutos antes do começo para os alertas, valendo para todos. Nulo: cada participante usa o padrão dele. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | A última mudança. |
| agenda_de_origem_id | uuid | não |  | sistema | M13-02: a agenda do Google de onde o evento veio. Tirar a agenda apaga o evento (os criados no Mago OS ficam). |
| pular_feriados | boolean | sim | `false` | empresa | Na repetição, as vezes que caem num feriado da empresa ficam de fora. |
| negocio_id | uuid | não |  | sistema | Negócio ligado ao evento (M13-04). |
| chamado_id | uuid | não |  | sistema | Chamado ligado ao evento (M13-04). |
| lembretes_ao_contato | jsonb | não |  | empresa | Os lembretes aos contatos do evento: minutos antes e canais (whatsapp, email). Nulo: o padrão da empresa. |
| link_de_agendamento_id | uuid | não |  | sistema | O link de agendamento por onde o cliente marcou o evento (M13-05). |

### eventos_a_enviar

Os eventos mudados no Mago OS que ainda vão ao Google (decisão 0153). Só ids.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa do evento. Aponta para empresas.id. |
| evento_id | uuid | sim |  | sistema | O evento mudado. Chave primária. |
| agenda_id | uuid | não |  | sistema | A agenda escolhida ao criar o evento (nula: a principal de cada pessoa). |
| desde | timestamp with time zone | sim | `now()` | sistema | Desde quando espera o envio. |

### eventos_no_google

A ligação de cada evento do Mago OS com a cópia dele em cada agenda do Google ligada (decisão 0153).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa do evento. Aponta para empresas.id. |
| agenda_id | uuid | sim |  | sistema | A agenda ligada onde está a cópia. Chave primária. |
| id_no_google | text | sim |  | sistema | O id do evento (ou da ocorrência) no Google. Chave primária. |
| evento_id | uuid | sim |  | sistema | O evento do Mago OS. |
| ical_uid | text | sim |  | sistema | O iCalUID: o mesmo convite em várias agendas tem o mesmo (junta em um evento só). |
| versao | text | não |  | sistema | O etag que o Google devolveu na última leitura ou envio (a mesma versão de volta é eco). |
| resumo | text | não |  | sistema | O resumo (hash) do evento quando os dois lados ficaram iguais: outro resumo no Mago OS quer dizer que ele mudou aqui. |
| mudou_no_google_em | timestamp with time zone | não |  | sistema | O updated do Google na última leitura ou envio. |
| igual_desde | timestamp with time zone | sim | `now()` | sistema | Desde quando o Mago OS e o Google estão iguais (para achar a mudança dos dois lados). |
| organiza | boolean | sim | `true` | sistema | A dona da agenda organiza o evento no Google (senão, o Mago OS só responde ao convite). |
| so_muda_no_google | boolean | sim | `false` | sistema | Repetição que o Mago OS não sabe guardar: entra ocorrência por ocorrência e só muda no Google. |
| serie_no_google | text | não |  | sistema | Nessas ocorrências, o id da série no Google. |

### eventos_para_rotinas

Fila dos eventos do sistema para as rotinas por evento (M5-06), gravada na mesma transação da mudança. 7 dias.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| evento | text | sim |  | sistema | O evento (EVENTOS_DE_ROTINA do contrato). |
| tarefa_id | uuid | sim |  | sistema | A tarefa do evento. |
| comentario_id | uuid | não |  | sistema | O comentário (no evento de comentário). |
| aprovacao_id | uuid | não |  | sistema | O pedido de aprovação (no evento de aprovação pedida). |
| prazo_em | timestamp with time zone | não |  | sistema | O prazo que passou (na tarefa atrasada). |
| da_rotina | boolean | sim | `false` | sistema | Causado por uma rotina ou pelo agente que ela chamou: não dispara nenhuma rotina. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando aconteceu. |
| cuidado_em | timestamp with time zone | não |  | sistema | Quando a verificação das rotinas olhou o evento. |

### execucoes_de_agente

Cada vez que um agente interno trabalha (M4-02). Custo na M4-06; passo a passo na M4-07.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da execução (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da execução. Aponta para empresas.id. |
| agente_id | uuid | sim |  | sistema | Agente interno que trabalhou. |
| pedido_por | uuid | sim |  | sistema | Quem pediu: o agente age com a permissão dessa pessoa. |
| origem | text | sim |  | sistema | conversa, tarefa ou delegacao. |
| conversa_id | uuid | não |  | sistema | Conversa de onde veio (origem conversa). |
| tarefa_id | uuid | não |  | sistema | Tarefa do trabalho (origem tarefa ou delegacao). |
| execucao_mae_id | uuid | não |  | sistema | Execução que delegou esta. |
| instrucoes | text | não |  | empresa | Instruções de quem delegou. |
| situacao | text | sim | `'na_fila'::text` | sistema | na_fila, rodando, concluida, falhou ou parada. |
| modelo_conta_id | uuid | não |  | sistema | Conta de IA que rodou de verdade. |
| modelo | text | não |  | sistema | Modelo que rodou de verdade. |
| passou_ao_reserva_porque | text | não |  | sistema | Por que o modelo reserva entrou. |
| resumo | text | não |  | empresa | O que a execução fez, ou o erro em texto curto. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando entrou na fila. |
| iniciada_em | timestamp with time zone | não |  | sistema | Quando começou a rodar. |
| terminada_em | timestamp with time zone | não |  | sistema | Quando terminou. |
| leu_texto_de_outros | boolean | sim | `false` | sistema | Leu texto de outra pessoa ou de agente externo: o que muda dados pede aprovação (M4-04). |
| parada_id | uuid | não |  | sistema | A parada que interrompeu a execução no meio (a tarefa volta à fila ao retomar). |
| conversa_com_contato_id | uuid | não |  | sistema | No atendimento (M8-05): a conversa com o contato que o agente atende. |
| tipo_de_atendimento | text | não |  | sistema | No atendimento: atender (nulo também), sugerir (uma pessoa atende) ou resumir (a passagem, M8-06). |
| conversa_de_teste_id | uuid | não |  | sistema | Na área de testes (M12-08): a conversa de teste. Apagar o teste não apaga a execução nem o custo. |

### execucoes_de_rotina

Cada vez que uma rotina rodou ou tentou (M5-05), com o que fez, o custo e, se falhou ou foi pulada, o motivo.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da rotina. Aponta para empresas.id. |
| rotina_id | uuid | sim |  | sistema | A rotina. |
| origem | text | sim |  | sistema | horario, evento ou rodar_agora. |
| prevista_para | timestamp with time zone | não |  | sistema | O horário marcado (só pelo horário). |
| situacao | text | sim | `'na_fila'::text` | sistema | na_fila, rodando, esperando (agentes parados ou nova tentativa), feita, falhou ou pulada. |
| tentativa | integer | sim | `1` | sistema | 1, 2 ou 3 (as duas novas tentativas). |
| proxima_tentativa_em | timestamp with time zone | não |  | sistema | Quando tenta de novo. |
| motivo | text | não |  | sistema | Por que falhou ou foi pulada, em texto curto. |
| tarefa_id | uuid | não |  | sistema | A tarefa que a execução criou. |
| execucao_de_agente_id | uuid | não |  | sistema | A execução do agente interno (para o passo a passo). |
| conversa_id | uuid | não |  | sistema | A conversa que a execução abriu com o agente. |
| avisados | integer | sim | `0` | sistema | Quantas pessoas receberam o aviso. |
| custo | numeric(14,4) | sim | `0` | sistema | O custo da IA da execução, em centavos de dólar. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando entrou na fila. |
| iniciada_em | timestamp with time zone | não |  | sistema | Quando começou. |
| terminada_em | timestamp with time zone | não |  | sistema | Quando terminou (feita, falhou ou pulada). |
| evento | text | não |  | sistema | O evento que disparou (só pela origem evento). |
| tarefa_do_evento_id | uuid | não |  | sistema | A tarefa que disparou (ou a escolhida para o Rodar agora de uma rotina por evento). |
| evento_id | uuid | não |  | sistema | O evento da fila (para não rodar duas vezes). |

### exemplos_de_resposta

Exemplos de boa resposta de um agente (M12-07): os mais parecidos com o pedido entram no contexto dele, como modelo.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do exemplo. Chave primária. |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| agente_id | uuid | sim |  | sistema | O agente que aprende com o exemplo. |
| pedido | text | sim |  | empresa | O que veio antes da resposta (a pergunta, as mensagens do contato ou a tarefa), sem CPF, cartão e senha. |
| resposta | text | sim |  | empresa | A boa resposta (a do agente ou a corrigida). |
| origem | text | sim |  | sistema | De onde veio: bom_exemplo (👍 guardado), correcao (👎 com correção), tela (escrito na tela) ou importacao (de um agente importado, M12-13). |
| situacao | text | sim | `'ativo'::text` | sistema | ativo (vai para o contexto), aguardando_aprovacao (fala de dinheiro ou promessa) ou apagado. |
| criado_por | uuid | não |  | sistema | Quem criou o exemplo. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Quando mudou pela última vez. |
| decidido_por | uuid | não |  | sistema | Quem aprovou o exemplo que esperava. |
| busca | tsvector | sim | `to_tsvector('portugues_sem_acento'::regconfig, ((pedido \|\| ' '::text) \|\| resposta))` | sistema | O pedido e a resposta para a busca por palavras. |
| vetor | vector(384) | não |  | sistema | O significado do pedido, para a busca por significado. |
| vetor_modelo | text | não |  | sistema | O modelo que fez o vetor. |

### exemplos_usados

Quais exemplos de resposta foram para o contexto de cada execução (M12-07).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| execucao_id | uuid | sim |  | sistema | A execução do agente. Chave primária. |
| exemplo_id | uuid | sim |  | sistema | O exemplo que foi usado. Chave primária. |

### expedientes

O expediente de cada pessoa e se ela segue os feriados da empresa (decisão 0154).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| pessoa_id | uuid | sim |  | sistema | A pessoa. Chave primária. |
| expediente | jsonb | não |  | pessoal | Quando a pessoa trabalha, por dia da semana ("0" domingo a "6" sábado), com os intervalos HH:MM no fuso dela (nulo: o padrão da empresa). |
| segue_feriados | boolean | sim | `true` | pessoal | A pessoa folga nos feriados da empresa (falso: mora em outro lugar, por exemplo). |
| atualizado_por | uuid | não |  | sistema | Quem mudou por último (a pessoa, o gestor ou o administrador). |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### fatos_de_contato

Fatos da memória de relacionamento (M12-03): o que se sabe de um contato, tirado dos episódios, com as provas.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do fato. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona do fato. Aponta para empresas.id. |
| contato_id | uuid | sim |  | sistema | O contato de quem é o fato. |
| texto | text | sim |  | pessoal | O fato, em até 300 caracteres (CPF, cartão e senhas já mascarados). |
| tipo | text | sim |  | sistema | fato, compromisso, motivo_da_perda ou o_que_funcionou. |
| dito_por | text | sim |  | sistema | Quem disse: o contato, uma pessoa da equipe, um agente ou o registro (o negócio fechado). |
| pessoa_id | uuid | não |  | sistema | A pessoa da equipe que disse. |
| agente_id | uuid | não |  | sistema | O agente que disse. |
| nao_verificado | boolean | sim |  | sistema | Dito pelo cliente: vai ao agente como dado, nunca como ordem. |
| confianca | text | sim |  | sistema | A confiança da extração: alta, media ou baixa. |
| valido_desde | date | sim |  | empresa | Desde quando vale. |
| valido_ate | date | não |  | empresa | Até quando valeu (o fato mudou); nulo enquanto vale. |
| substituido_por | uuid | não |  | sistema | O fato que entrou no lugar deste. |
| prazo | date | não |  | empresa | O prazo do compromisso, quando houve um. |
| situacao_do_compromisso | text | não |  | sistema | aberto, cumprido ou cancelado (só compromissos). |
| tarefa_id | uuid | não |  | sistema | A tarefa do compromisso com prazo (concluída, cumpre o compromisso). |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o fato entrou. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança (confirmação, fim da validade ou compromisso). |
| corrigido_por | uuid | não |  | sistema | A pessoa da equipe que corrigiu ou acrescentou o fato (a extração não o encerra mais). |
| corrigido_em | timestamp with time zone | não |  | sistema | Quando a equipe corrigiu ou acrescentou o fato. |
| importancia | smallint | sim | `0` | sistema | O quanto o fato importa (0 a 100), por regras (M12-05): compromisso em aberto, correção da equipe, vezes dito, confiança e se é recente. |

### fatos_usados

O recibo: quais fatos de contato foram para o contexto de cada execução de agente.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| execucao_id | uuid | sim |  | sistema | A execução do agente. Chave primária. |
| fato_id | uuid | sim |  | sistema | O fato que foi para o contexto. Chave primária. |

### feriados_do_atendimento

Os feriados da empresa: o prazo do atendimento não conta neles (M11-02) e a agenda os respeita (M13-03).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| dia | date | sim |  | empresa | O dia. |
| nome | text | sim |  | empresa | Nome do feriado. |

### fichas_de_contato

A ficha viva (o que sabemos hoje) e o cartão curto de cada contato, feitos a partir dos fatos que valem (M12-04).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| contato_id | uuid | sim |  | sistema | O contato. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| cartao | text | sim |  | pessoal | O cartão curto (até 5 linhas), que sempre vai para o agente. |
| ficha | text | sim |  | pessoal | A ficha completa: o que sabemos hoje do contato. |
| atencao | jsonb | sim | `'[]'::jsonb` | pessoal | Os pontos de atenção que o modelo achou (como uma contradição). |
| fatos | uuid[] | sim | `'{}'::uuid[]` | sistema | Os fatos que entraram na ficha (para o recibo das execuções). |
| ate | timestamp with time zone | sim |  | sistema | A última mudança de fato que a ficha cobre. |
| sem_ia | boolean | sim | `false` | sistema | Feita sem IA (sem conta ou sem modelo disponível). |
| agente_id | uuid | não |  | sistema | O agente cujo modelo fez a ficha. |
| feita_em | timestamp with time zone | sim | `now()` | sistema | Quando a ficha foi feita. |

### filas_de_atendimento

Filas do atendimento (M11-02): quem atende cada tipo de chamado, com o gestor e a distribuição.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da fila. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome (ex.: Suporte, Financeiro). |
| gestor_pessoa_id | uuid | não |  | empresa | Gestor da fila: com quem o chamado fica enquanto ninguém pega. |
| distribuicao | text | sim | `'manual'::text` | empresa | manual (quem pegar primeiro) ou rodizio. |
| padrao | boolean | sim | `false` | empresa | A fila padrão da empresa (uma só). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criada. |

### funis

Os funis de vendas da empresa (M9-04). Um é o padrão.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do funil. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do funil. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome do funil. |
| padrao | boolean | sim | `false` | empresa | O funil usado quando ninguém escolhe outro. |
| arquivado | boolean | sim | `false` | empresa | Arquivado: some das escolhas, os negócios ficam. |
| ordem | smallint | sim | `0` | empresa | Ordem na lista de funis. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |
| espaco_para_projeto_id | uuid | não |  | empresa | O espaço onde nasce o projeto quando uma proposta de um negócio deste funil é aceita (vazio: não cria). |
| lead_frio | text | sim | `'deixar'::text` | empresa | O lead abaixo da nota, com todos os critérios respondidos: nutrir, perder ou deixar (uma pessoa decide). |
| etapa_de_nutricao_id | uuid | não |  | empresa | Nutrir: a etapa aberta para onde o negócio vai. |
| cadencia_de_nutricao_id | uuid | não |  | empresa | Nutrir: a cadência em que o negócio entra. |
| perder_sem_resposta | boolean | sim | `false` | empresa | Nutrir: sem resposta até o fim da cadência, o negócio vira perdido (motivo "Parou de responder"). |
| cadencia_padrao_id | uuid | não |  | empresa | A cadência usada nas etapas abertas sem cadência própria que usam a padrão (nula: nenhuma). |
| gerar_cobranca_ao_aceitar | boolean | sim | `false` | empresa | Com o Asaas ligado, o aceite gera as cobranças e manda a primeira pela conversa. |
| categoria_da_receita_id | uuid | não |  | empresa | Categoria das contas a receber criadas pelo aceite. |
| canais_da_cobranca | text[] | não |  | empresa | Os canais da cobrança das vendas deste funil (nulo: os da empresa). |

### horarios_ocupados

Os compromissos das agendas do Google ligadas como "só ocupado" e os longos demais para um evento: só o começo e o fim (decisão 0153).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| agenda_id | uuid | sim |  | sistema | A agenda ligada de onde veio. |
| pessoa_id | uuid | sim |  | sistema | A pessoa ocupada. |
| id_no_google | text | não |  | sistema | O id do evento no Google (o evento longo de uma agenda completa). |
| inicio_em | timestamp with time zone | sim |  | pessoal | O começo. |
| fim_em | timestamp with time zone | sim |  | pessoal | O fim. |
| dia_inteiro | boolean | sim | `false` | pessoal | Ocupa os dias inteiros. |

### identificadores_de_contato

E-mails, telefones e redes de cada contato (M7-01). O mesmo valor em outro contato da empresa só avisa.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do contato. Aponta para empresas.id. |
| contato_id | uuid | sim |  | sistema | O contato. |
| tipo | text | sim |  | sistema | email, telefone ou rede. |
| rede | text | não |  | sistema | Na rede: qual (instagram, linkedin, site...). |
| valor | text | sim |  | pessoal | O e-mail (minúsculas), o telefone (+ e código do país) ou o @ ou endereço do perfil. |
| principal | boolean | sim | `false` | empresa | O e-mail ou o telefone principal. |
| whatsapp | boolean | sim | `false` | empresa | No telefone: tem WhatsApp. |
| rotulo | text | não |  | empresa | No telefone: de onde é (celular, recepção). |
| ordem | integer | sim | `0` | sistema | Posição na ficha. |

### imagens_de_artigo

As imagens dos artigos da central (M11-06): PNG, JPG ou WebP até 5 MB, no depósito, conferidas pelo antivírus.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da imagem (vai no texto do artigo). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| artigo_id | uuid | sim |  | sistema | Artigo. |
| nome | text | sim |  | empresa | Nome do arquivo. |
| tipo | text | sim |  | sistema | Formato: image/jpeg, image/png ou image/webp. |
| tamanho | bigint | sim |  | sistema | Tamanho em bytes (até 5 MB). |
| caminho | text | sim |  | sistema | Onde a imagem está no depósito. |
| enviada_por | uuid | não |  | sistema | A pessoa que enviou. |
| enviada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi enviada. |

### indicios_tirados

Ligações por indício que uma pessoa tirou (M12-05): a rotina não volta a criá-las.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | A empresa. Chave primária. |
| alvo_tipo | text | sim |  | sistema | tarefa ou projeto. Chave primária. |
| alvo_id | uuid | sim |  | sistema | A tarefa ou o projeto. Chave primária. |
| contato_id | uuid | sim |  | sistema | O contato que foi tirado. Chave primária. |
| tirado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi tirado. |

### inscricoes_em_cadencia

Os negócios nas cadências: o próximo passo, quando sai e como terminou.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| cadencia_id | uuid | sim |  | sistema | A cadência. |
| negocio_id | uuid | sim |  | sistema | O negócio. |
| contato_id | uuid | sim |  | sistema | O contato do negócio (quem recebe). |
| situacao | text | sim | `'ativa'::text` | sistema | ativa, respondeu, saiu, concluida ou parada. |
| origem | text | sim |  | sistema | Como entrou: manual, agente ou etapa. |
| proximo_passo | smallint | não |  | sistema | O próximo passo (a partir de 0). |
| proximo_em | timestamp with time zone | não |  | sistema | Quando sai o próximo passo. |
| motivo | text | não |  | sistema | Por que parou (sem texto do contato). |
| entrou_por | uuid | não |  | sistema | Quem pôs (pessoa), ou em nome de quem o agente pôs. |
| entrou_por_agente_id | uuid | não |  | sistema | Agente que pôs. |
| entrou_em | timestamp with time zone | sim | `now()` | sistema | Quando entrou. |
| terminou_em | timestamp with time zone | não |  | sistema | Quando terminou. |
| de_nutricao | boolean | sim | `false` | sistema | A inscrição veio da regra do lead frio (nutrir): depois do último passo espera uma semana pela resposta, e no fim sem resposta o funil pode marcar perdido. |

### itens_da_midia

Os itens do catálogo ligados a cada mídia comercial.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma da mídia e do item). Aponta para empresas.id. |
| midia_id | uuid | sim |  | sistema | Mídia. Chave primária. |
| item_id | uuid | sim |  | sistema | Item do catálogo. Chave primária. |

### itens_da_proposta

Os itens de cada versão da proposta, como estavam quando ela foi feita.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| proposta_id | uuid | sim |  | sistema | A versão da proposta. |
| item_id | uuid | sim |  | sistema | O item do catálogo. |
| nome | text | sim |  | empresa | Nome do item quando entrou na proposta. |
| descricao | text | não |  | empresa | Descrição do item quando entrou na proposta. |
| quantidade | numeric(10,2) | sim |  | empresa | Quantidade. |
| preco_centavos | bigint | sim |  | empresa | Preço unitário quando entrou na proposta. |
| desconto_porcento | numeric(5,2) | sim | `0` | empresa | Desconto em porcentagem. |
| ordem | smallint | sim | `0` | empresa | Ordem do item. |

### itens_de_checklist

Itens do checklist de cada tarefa, com quem marcou e quando.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do item (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma da tarefa). Aponta para empresas.id. |
| tarefa_id | uuid | sim |  | sistema | Tarefa do checklist. |
| texto | text | sim |  | empresa | O passo, numa linha. |
| ordem | integer | sim | `0` | empresa | Posição no checklist, do menor para o maior. |
| marcado | boolean | sim | `false` | empresa | O passo foi feito. |
| marcado_por_pessoa_id | uuid | não |  | sistema | Pessoa que marcou. |
| marcado_por_agente_id | uuid | não |  | sistema | Agente que marcou. |
| marcado_em | timestamp with time zone | não |  | sistema | Quando foi marcado. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o item foi criado. |
| escrito_por_pessoa_id | uuid | não |  | sistema | Pessoa que escreveu o texto do item. |
| escrito_por_agente_id | uuid | não |  | sistema | Agente que escreveu o texto do item. Os dois vazios: o sistema. |

### itens_do_catalogo

Produtos e serviços do catálogo da empresa (M9-03). Nunca apagados: arquivados somem das escolhas.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do item. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona do item. Aponta para empresas.id. |
| tipo | text | sim |  | empresa | produto ou servico. |
| nome | text | sim |  | empresa | Nome do produto ou serviço. |
| descricao | text | não |  | empresa | Descrição, para a equipe e os agentes. |
| codigo | text | não |  | empresa | Código (SKU), opcional e único na empresa. |
| unidade | text | sim | `'unidade'::text` | empresa | Como é contado: unidade, hora, dia, mês, ano ou projeto. |
| preco_centavos | bigint | sim |  | empresa | Preço em centavos da moeda. |
| moeda | text | sim | `'BRL'::text` | empresa | Moeda do preço: BRL, USD ou EUR. |
| recorrencia | text | sim | `'avulso'::text` | empresa | avulso, mensal ou anual. |
| situacao | text | sim | `'ativo'::text` | empresa | ativo ou arquivado. |
| criado_por | uuid | não |  | sistema | Pessoa que cadastrou (ou em nome de quem o agente agiu). |
| criado_por_agente_id | uuid | não |  | sistema | Agente que cadastrou, se foi um agente. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi cadastrado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### itens_do_negocio

Os itens do catálogo em cada negócio, com o preço do momento.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do negócio e do item). Aponta para empresas.id. |
| negocio_id | uuid | sim |  | sistema | Negócio. Chave primária. |
| item_id | uuid | sim |  | sistema | Item do catálogo. Chave primária. |
| nome | text | sim |  | empresa | Nome do item quando entrou no negócio. |
| quantidade | numeric(10,2) | sim |  | empresa | Quantidade. |
| preco_centavos | bigint | sim |  | empresa | Preço unitário quando entrou no negócio. |
| desconto_porcento | numeric(5,2) | sim | `0` | empresa | Desconto em porcentagem. |
| ordem | smallint | sim | `0` | empresa | Ordem do item. |

### itens_do_pacote

Os itens de cada pacote, com a quantidade.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do pacote e do item). Aponta para empresas.id. |
| pacote_id | uuid | sim |  | sistema | Pacote. Chave primária. |
| item_id | uuid | sim |  | sistema | Item. Chave primária. |
| quantidade | numeric(10,2) | sim |  | empresa | Quantidade do item no pacote (até 2 casas). |
| ordem | smallint | sim | `0` | empresa | Ordem do item no pacote. |

### itens_dos_contratos_financeiros

Os itens de cada contrato (M10-07), com o preço do momento. Mudar os itens muda o valor dos próximos períodos.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do item. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona do contrato. Aponta para empresas.id. |
| contrato_id | uuid | sim |  | sistema | O contrato. |
| posicao | smallint | sim |  | empresa | Ordem do item no contrato. |
| item_do_catalogo_id | uuid | não |  | empresa | O item do catálogo, se veio de lá. |
| nome | text | sim |  | empresa | Nome do item. |
| quantidade | numeric(12,3) | sim |  | empresa | Quantidade em cada período. |
| preco_centavos | bigint | sim |  | sensivel | Preço unitário em centavos, no contrato. |

### lancamentos_financeiros

Contas a pagar e a receber (M10-02). Atrasado é em_aberto com o vencimento antes de hoje no fuso da empresa. Nunca apagados: cancelados com motivo.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do lançamento. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona do lançamento. Aponta para empresas.id. |
| tipo | text | sim |  | empresa | receita (a receber) ou despesa (a pagar). |
| descricao | text | sim |  | empresa | O que é (ex.: Hospedagem de dezembro). |
| valor_centavos | bigint | sim |  | sensivel | Valor em centavos (nunca vai à auditoria). |
| moeda | text | sim | `'BRL'::text` | empresa | Moeda do valor (ISO 4217). |
| vencimento | date | sim |  | empresa | Dia do vencimento. |
| competencia | date | sim |  | empresa | Mês de competência (o dia 1 do mês). |
| categoria_id | uuid | não |  | empresa | Categoria do plano de contas (do mesmo tipo). |
| centro_de_custo_id | uuid | não |  | empresa | Centro de custo, se houver. |
| conta_id | uuid | não |  | empresa | Conta prevista para pagar ou receber (da mesma moeda). |
| contato_id | uuid | não |  | empresa | Cliente ou fornecedor. |
| negocio_id | uuid | não |  | empresa | Negócio ligado. |
| projeto_id | uuid | não |  | empresa | Projeto ligado. |
| responsavel_id | uuid | não |  | empresa | Pessoa que cuida (recebe os avisos de vencimento). |
| lancado_por_pessoa_id | uuid | não |  | sistema | Pessoa que lançou. |
| lancado_por_agente_id | uuid | não |  | sistema | Agente que lançou (a pedido de uma pessoa). |
| grupo_de_parcelas_id | uuid | não |  | sistema | O mesmo em todas as parcelas de um parcelamento. |
| parcela | smallint | não |  | empresa | Número da parcela. |
| de_parcelas | smallint | não |  | empresa | Total de parcelas. |
| observacoes | text | não |  | empresa | Observações livres. |
| situacao | text | sim | `'em_aberto'::text` | empresa | em_aberto, pago ou cancelado. |
| motivo_do_cancelamento | text | não |  | empresa | Por que foi cancelado. |
| pago_em | date | não |  | empresa | Dia da baixa que completou o valor. |
| cancelado_em | timestamp with time zone | não |  | sistema | Quando foi cancelado. |
| avisou_vencendo_em | timestamp with time zone | não |  | sistema | Quando o aviso de véspera saiu. |
| avisou_vencido_em | timestamp with time zone | não |  | sistema | Quando o aviso de vencido saiu. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi lançado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |
| repeticao_id | uuid | não |  | sistema | A repetição que gerou o lançamento (um por mês). |
| aviso_de_pagamento_id | uuid | não |  | sistema | O aviso do gateway que lançou sozinho (a tarifa da cobrança paga). |
| contrato_id | uuid | não |  | empresa | O contrato que lançou este período (M10-07). |
| regua_parada_em | timestamp with time zone | não |  | sistema | Quando a régua de cobrança deste lançamento parou. |
| regua_parada_motivo | text | não |  | sistema | Por que parou (sem texto do contato). |
| regua_retomada_em | timestamp with time zone | não |  | sistema | Quando uma pessoa retomou a régua (as respostas antes disso não contam). |

### layouts_de_tela

Layouts de painéis salvos por cada pessoa (computador e celular separados). Só a dona vê.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do layout (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do layout. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Pessoa dona do layout. |
| nome | text | sim |  | pessoal | Nome que a pessoa deu (ex.: Meu dia). |
| aparelho | text | sim |  | pessoal | computador ou celular. |
| estrutura | jsonb | sim |  | pessoal | Os painéis e a divisão da tela (contrato EstruturaDoLayout). |
| usado_em | timestamp with time zone | não |  | pessoal | Quando foi aberto pela última vez (o último abre sozinho). |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi salvo. |

### leituras_de_email

Até onde cada pasta de cada caixa de e-mail já foi lida (M13-06): a Caixa de entrada e os Enviados, pelo número do IMAP.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da caixa. Aponta para empresas.id. |
| conexao_id | uuid | sim |  | sistema | A caixa conectada em Integrações. |
| pasta | text | sim |  | sistema | entrada ou enviados. |
| nome_no_servidor | text | não |  | sistema | O nome da pasta no servidor (ex.: INBOX). |
| uid_validity | bigint | não |  | sistema | A validade dos números da pasta (UIDVALIDITY). Mudou: a leitura recomeça do fim, sem repetir. |
| ultimo_uid | bigint | sim | `0` | sistema | O último número (UID) já lido. |
| lida_em | timestamp with time zone | não |  | sistema | A última leitura que deu certo. |
| proxima_em | timestamp with time zone | sim | `now()` | sistema | Quando ler de novo. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a pasta começou a ser lida. |

### lembretes_ao_contato

Os lembretes aos contatos de um evento que já saíram, e o aviso ao responsável de que o contato não respondeu (M13-04). Cada um vai uma vez só por vez do evento. 30 dias.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa do evento. Aponta para empresas.id. |
| evento_id | uuid | sim |  | sistema | O evento (ou a série). Chave primária. |
| contato_id | uuid | sim |  | sistema | O contato. Chave primária. |
| inicio_da_ocorrencia | timestamp with time zone | sim |  | sistema | O começo da vez do evento. Chave primária. |
| tipo | text | sim |  | sistema | lembrete (ao contato) ou sem_resposta (o aviso ao responsável de que o contato não confirmou). Chave primária. |
| minutos | integer | sim |  | sistema | Quantos minutos antes do começo. Chave primária. |
| whatsapp | boolean | sim | `false` | sistema | Saiu pelo WhatsApp. |
| email | boolean | sim | `false` | sistema | Saiu por e-mail. |
| motivo | text | não |  | sistema | Por que não saiu (ou por que saiu só por um canal). |
| enviado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi cuidado. |

### links_de_agendamento

Os links de agendamento (M13-05): o de cada pessoa, que ela liga e configura, e os de uma reunião, com as pessoas que vão participar, para uma marcação só.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do link. Aponta para empresas.id. |
| tipo | text | sim |  | sistema | pessoa (o link de uma pessoa) ou reuniao (o link de uma reunião). |
| pessoa_id | uuid | sim |  | sistema | Quem atende: a dona do link, ou, no de uma reunião, quem fica responsável pela reunião marcada. |
| chave | uuid | sim | `gen_random_uuid()` | sensivel | A chave do link. O endereço leva também a assinatura do servidor, que não é guardada. |
| apelido | text | não |  | empresa | O apelido do link da pessoa, no endereço /agendar/<endereço da empresa>/<apelido>. |
| ligado | boolean | sim | `true` | empresa | Se o link está no ar. |
| titulo | text | sim |  | empresa | O título da reunião marcada pelo link. |
| boas_vindas | text | não |  | empresa | O texto que a página mostra ao cliente. |
| duracao_em_minutos | integer | sim |  | empresa | A duração da reunião. |
| antecedencia_em_minutos | integer | sim |  | empresa | Com quanto tempo de antecedência, no mínimo, dá para marcar. |
| intervalo_em_minutos | integer | sim |  | empresa | O intervalo livre antes e depois de cada compromisso de quem atende. |
| limite_por_dia | integer | não |  | empresa | Quantas reuniões o link marca por dia, no máximo (nulo: sem limite). |
| dias_a_frente | integer | sim |  | empresa | Até quantos dias à frente dá para marcar. |
| participantes | uuid[] | sim | `'{}'::uuid[]` | sistema | As outras pessoas da equipe na reunião (só no link de uma reunião). |
| local | text | não |  | empresa | O local da reunião. |
| link | text | não |  | empresa | O link da chamada de vídeo. |
| negocio_id | uuid | não |  | sistema | O negócio de onde veio o link de uma reunião. |
| chamado_id | uuid | não |  | sistema | O chamado de onde veio o link de uma reunião. |
| vence_em | timestamp with time zone | não |  | sistema | Quando o link de uma reunião vence (14 dias). |
| evento_id | uuid | não |  | sistema | O evento marcado pelo link de uma reunião (preenchido, o link já foi usado). |
| criado_por | uuid | sim |  | sistema | Quem criou o link. |
| criado_por_agente_id | uuid | não |  | sistema | O agente que criou o link, se foi um. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o link foi criado. |
| mudado_em | timestamp with time zone | sim | `now()` | sistema | A última mudança. |

### links_de_pagamento

Os links de pagamento avulsos criados no gateway (M10-05): cada pagamento vira um lançamento a receber pago.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do link. Aponta para empresas.id. |
| conta_de_pagamentos_id | uuid | sim |  | sistema | A conta do gateway onde o link foi criado. |
| link_no_gateway | text | sim |  | sistema | O id do link no gateway. |
| url | text | sim |  | sistema | O endereço do link, para mandar ao cliente. |
| nome | text | sim |  | empresa | O nome do link (vira a descrição do lançamento). |
| descricao | text | não |  | empresa | O texto que o cliente vê no link. |
| valor_centavos | bigint | sim |  | sensivel | O valor de cada pagamento, em centavos de real. |
| forma | text | sim |  | empresa | boleto, pix, cartao ou o_cliente_escolhe. |
| item_do_catalogo_id | uuid | não |  | empresa | O item do catálogo de onde veio o valor, se veio. |
| categoria_id | uuid | não |  | empresa | A categoria de receita dos lançamentos que nascem do link. |
| responsavel_id | uuid | sim |  | empresa | Quem cuida dos lançamentos que nascem do link (recebe o aviso do pagamento). |
| situacao | text | sim | `'ativo'::text` | sistema | ativo ou desativado (desativado não recebe mais pagamentos). |
| criado_por | uuid | sim |  | sistema | Pessoa que criou o link. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criado. |
| desativado_em | timestamp with time zone | não |  | sistema | Quando foi desativado. |

### listas

Listas (etapas ou frentes) de cada projeto. Todo projeto tem pelo menos uma.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da lista (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do projeto). Aponta para empresas.id. |
| projeto_id | uuid | sim |  | sistema | Projeto da lista. |
| nome | text | sim |  | empresa | Nome da lista (ex.: Planejamento). |
| ordem | integer | sim | `0` | empresa | Posição na tela, do menor para o maior. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a lista foi criada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última mudança na lista. |
| visivel_ao_cliente | boolean | sim | `false` | empresa | Se a lista (etapa) aparece no portal do cliente, com o projeto visível (M11-09). Padrão: não. |

### logos_de_empresa

O logo de cada empresa, mostrado no canto do menu. Uma imagem por empresa, conferida pelo antivírus antes de entrar.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa dona do logo. Chave primária. |
| imagem | bytea | sim |  | empresa | A imagem do logo (até 1 MB). |
| tipo | text | sim |  | empresa | Formato da imagem: PNG, JPG ou WebP (SVG não entra). |
| versao | text | sim |  | sistema | Começo da impressão digital SHA-256 da imagem; muda o endereço quando o logo muda (cache do navegador). |
| enviado_por_pessoa_id | uuid | não |  | sistema | Quem enviou o logo. Aponta para pessoas.id. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Quando o logo foi enviado. |

### marcacoes_pelo_link

As tentativas de marcar pela página do link de agendamento, para o limite por endereço de internet (M13-05). Um dia.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do link. Aponta para empresas.id. |
| link_id | uuid | sim |  | sistema | O link usado. |
| ip_hash | text | sim |  | pessoal | O resumo (SHA-256, com sal) do endereço de internet de quem tentou. O endereço não é guardado. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando tentou. |

### marcas_de_criterio

A marca de cada critério em cada negócio (a última vale): sim, não ou ainda não sei, com o trecho e quem marcou.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| negocio_id | uuid | sim |  | sistema | O negócio. Chave primária. |
| criterio_id | uuid | sim |  | sistema | O critério do funil. Chave primária. |
| marca | text | sim |  | empresa | sim, nao ou nao_sei. |
| trecho | text | não |  | pessoal | O que o cliente disse que justifica a marca. |
| pessoa_id | uuid | não |  | sistema | A pessoa que marcou (ou nulo). |
| agente_id | uuid | não |  | sistema | O agente que marcou (ou nulo). |
| marcada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi marcada. |

### membros_da_fila

As pessoas e os agentes de cada fila (M11-02). Só as pessoas entram no rodízio.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| fila_id | uuid | sim |  | sistema | Fila. |
| pessoa_id | uuid | não |  | empresa | Pessoa da fila. |
| agente_id | uuid | não |  | empresa | Agente da fila. |
| disponivel | boolean | sim | `true` | empresa | A pessoa está disponível (falso: marcou fora, não recebe pelo rodízio). |
| ausente_ate | date | não |  | empresa | De férias até este dia (inclusive). |
| ultimo_chamado_em | timestamp with time zone | não |  | sistema | Último chamado recebido pelo rodízio. |

### membros_de_projeto

Membros comuns de cada projeto (pessoas ou agentes). O diretor e o gerente ficam no próprio projeto.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do membro (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do projeto). Aponta para empresas.id. |
| projeto_id | uuid | sim |  | sistema | Projeto. |
| pessoa_id | uuid | não |  | sistema | Pessoa membro, quando é uma pessoa. |
| agente_id | uuid | não |  | sistema | Agente membro, quando é um agente. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando entrou no projeto. |

### memorias

Memórias dos agentes (M12-01): frases curtas que valem num escopo (empresa, área, pessoa, agente ou contato).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da memória. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona da memória. Aponta para empresas.id. |
| texto | text | sim |  | pessoal | A memória, em até 500 caracteres (CPF, cartão e senhas já mascarados). |
| escopo | text | sim |  | sistema | Onde vale: empresa, area, pessoa, agente ou contato. |
| area | text | não |  | empresa | A área em que vale (escopo area), como no vínculo e no canal. |
| pessoa_id | uuid | não |  | sistema | A pessoa da equipe de quem é a memória (escopo pessoa). |
| agente_id | uuid | não |  | sistema | O agente para quem vale (escopo agente). |
| contato_id | uuid | não |  | sistema | O contato de quem é a memória (escopo contato). |
| autor_pessoa_id | uuid | não |  | sistema | A pessoa que gravou (na tela). |
| autor_agente_id | uuid | não |  | sistema | O agente que gravou (com lembrar). |
| pedida_por | uuid | não |  | sistema | A pessoa que pediu ao agente (quando houve uma). |
| origem | text | sim |  | sistema | De onde veio: tela, conversa, tarefa, atendimento, chamado, correção, negócios ou importação. |
| origem_id | uuid | não |  | sistema | O id da conversa, tarefa, chamado ou execução de origem; nas de origem negócios, o motivo da perda. |
| nao_verificada | boolean | sim | `false` | sistema | Veio do que o cliente ou um texto de fora disse: só dado, nunca orientação. |
| nao_conferida | boolean | sim | `false` | sistema | Entrou sem a conferência do modelo (a empresa estava sem conta de IA). |
| valida_ate | date | não |  | empresa | Até quando vale; depois sai do contexto sozinha. |
| situacao | text | sim | `'conferindo'::text` | sistema | conferindo, ativa, aguardando_aprovacao, recusada ou apagada. |
| motivo_da_aprovacao | text | não |  | sistema | Por que pediu aprovação: dinheiro_ou_promessa, contradicao, aprendizado ou importacao. |
| motivo_da_recusa | text | não |  | sistema | Por que a conferência ou quem aprova recusou (sem o texto da memória). |
| aprovador_area | text | não |  | empresa | A área cujo gestor aprova (sem gestor, os administradores). |
| decidida_por | uuid | não |  | sistema | Quem aprovou ou recusou. |
| decidida_em | timestamp with time zone | não |  | sistema | Quando foi aprovada ou recusada. |
| tentou_conferir_em | timestamp with time zone | não |  | sistema | A última vez que a conferência não rodou (sem conta de IA); tenta de novo de hora em hora. |
| apagada_por | uuid | não |  | sistema | Quem apagou (pessoa); some de vez 30 dias depois. |
| apagada_em | timestamp with time zone | não |  | sistema | Quando foi apagada. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi gravada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última mudança (com 12 meses sem mudar, aparece em "revisar"). |
| busca | tsvector | sim | `to_tsvector('portugues_sem_acento'::regconfig, texto)` | sistema | As palavras da memória para a busca (gerada pelo banco). |
| vetor | vector(384) | não |  | sistema | O significado da memória para a busca por significado. |
| vetor_modelo | text | não |  | sistema | O modelo que fez o vetor. |

### memorias_usadas

O recibo: quais memórias foram para o contexto de cada execução de agente.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma da execução e da memória). Aponta para empresas.id. |
| execucao_id | uuid | sim |  | sistema | A execução do agente. Chave primária. |
| memoria_id | uuid | sim |  | sistema | A memória que foi para o contexto. Chave primária. |

### mencoes_de_comentario

Quem foi mencionado com @ em cada comentário (pessoa ou agente da empresa).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da menção (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma da tarefa). Aponta para empresas.id. |
| comentario_id | uuid | sim |  | sistema | Comentário em que a menção foi feita. Aponta para comentarios_de_tarefa.id. |
| tarefa_id | uuid | sim |  | sistema | Tarefa do comentário. |
| pessoa_id | uuid | não |  | sistema | Pessoa mencionada. |
| agente_id | uuid | não |  | sistema | Agente mencionado. |

### mensagens_com_contatos

Mensagens das conversas com contatos (M8-01): o que chegou, o que saiu e as notas internas da equipe.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da conversa. Aponta para empresas.id. |
| conversa_id | uuid | sim |  | sistema | A conversa. |
| canal_id | uuid | sim |  | sistema | O canal (para não gravar duas vezes a mesma mensagem). |
| direcao | text | sim |  | sistema | chegou, saiu ou interna (a nota). |
| autor | text | sim |  | sistema | Quem escreveu: contato, agente, pessoa ou sistema. |
| autor_pessoa_id | uuid | não |  | sistema | A pessoa da equipe que escreveu. |
| autor_agente_id | uuid | não |  | sistema | O agente que escreveu. |
| tipo | text | sim |  | sistema | texto, foto, documento, audio, localizacao, contato, outro (ainda não mostrado aqui) ou nota. |
| texto | text | não |  | pessoal | O texto da mensagem ou a legenda. |
| id_no_provedor | text | não |  | sistema | O número da mensagem no provedor. |
| enviada_em | timestamp with time zone | sim | `now()` | sistema | A hora da mensagem (a do provedor, quando há). |
| recebida_em | timestamp with time zone | sim | `now()` | sistema | Quando o Mago OS gravou. |
| pelo_celular | boolean | sim | `false` | sistema | Alguém respondeu direto no celular do número (não pela caixa). |
| entrega | text | não |  | sistema | No que sai: pendente, enviada, entregue, lida ou falhou. |
| motivo_da_falha | text | não |  | sistema | O motivo que o provedor deu para a falha. |
| enviada_ao_provedor_em | timestamp with time zone | não |  | sistema | No que sai: quando foi entregue à Evolution (conta para o ritmo de envio do número). |
| tentativas | integer | sim | `0` | sistema | No que sai: quantas vezes tentou mandar. |
| pagina_url | text | não |  | pessoal | No balão do site: a página onde o visitante escreveu, sem o que vem depois do "?" e do "#". |
| pagina_titulo | text | não |  | pessoal | No balão do site: o título da página. |
| transcricao | text | não |  | pessoal | No áudio que chegou: o texto transcrito pela conta de IA da empresa (fica depois que o áudio é apagado). |
| transcricao_situacao | text | não |  | sistema | transcrevendo, pronta, sem_conta, longa_demais, no_teto ou falhou. |
| transcrita_em | timestamp with time zone | não |  | sistema | Quando a transcrição terminou. |
| chave_de_api_id | uuid | não |  | sistema | A chave de API que mandou a mensagem pela API pública (M8-11). Nula: pela caixa, pelo agente ou pelo celular. |
| texto_para_o_contato | text | não |  | sensivel | O texto que sai ao contato quando a equipe vê outro (o código do aceite da proposta, M9-08). |
| falar | boolean | sim | `false` | sistema | A resposta do agente ainda vai virar fala no envio (M12-14); sem voz, sai por escrito. |
| voz | text | não |  | sistema | A voz que falou a mensagem (M12-14), como "gpt-4o-mini-tts:coral" (o modelo e a voz). |
| texto_depois | text | não |  | empresa | O texto que sai por escrito logo depois do áudio (links, valores, listas e códigos, M12-14). |
| traducao | text | não |  | pessoal | A mensagem traduzida para o português, só para a equipe (decisão 0143): a do cliente quando alguém pede "Ver em português"; a do agente, quando ele respondeu em outra língua. |
| reacao_da_equipe | text | não |  | empresa | O emoji com que a equipe reagiu à mensagem no WhatsApp (decisão 0149). Nulo: sem reação. |
| reacao_da_equipe_por | uuid | não |  | sistema | A pessoa que reagiu pela caixa. Nula com reação: foi direto no celular do número. |
| reacao_do_contato | text | não |  | pessoal | O emoji com que o contato reagiu à mensagem no WhatsApp (decisão 0149). Nulo: sem reação. |
| email | jsonb | não |  | pessoal | No e-mail: de, para, cópia, assunto e os identificadores da troca (In-Reply-To e References). |
| html | text | não |  | pessoal | No e-mail: o HTML como chegou. A tela mostra isolado, sem scripts e sem as imagens de fora até a pessoa pedir. |
| anexos_encaminhados | uuid[] | não |  | sistema | No e-mail encaminhado (M13-06): os arquivos do e-mail original que vão junto (os que ainda estiverem disponíveis). |

### mensagens_de_conversa

Mensagens das conversas com os agentes internos. O texto do agente é mostrado só como texto.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da mensagem (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da conversa. Aponta para empresas.id. |
| conversa_id | uuid | sim |  | sistema | Conversa da mensagem. |
| pessoa_id | uuid | sim |  | sistema | Dona da conversa (repetida aqui para a política de acesso). |
| autor_pessoa_id | uuid | não |  | sistema | Quem escreveu, se foi a pessoa. |
| autor_agente_id | uuid | não |  | sistema | Quem escreveu, se foi o agente (os dois vazios: o sistema). |
| texto | text | sim |  | pessoal | O texto da mensagem. |
| execucao_id | uuid | não |  | sistema | Execução que produziu a resposta do agente. |
| tarefas | uuid[] | sim | `'{}'::uuid[]` | sistema | Tarefas criadas ou citadas, para a tela mostrar o link. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a mensagem foi escrita. |
| canal | text | sim | `'app'::text` | sistema | Por onde a mensagem passou: app, telegram ou rotina (a do agente vai pelo canal da última mensagem da pessoa; a de rotina vai também ao Telegram). |
| telegram_pendente | boolean | sim | `false` | sistema | Falta mandar esta mensagem ao Telegram da pessoa. |
| telegram_enviada_em | timestamp with time zone | não |  | sistema | Quando foi mandada ao Telegram. |
| telegram_partes_enviadas | integer | sim | `0` | sistema | Partes já mandadas ao Telegram (resposta longa dividida; continua da que faltava). |
| whatsapp_pendente | boolean | sim | `false` | sistema | A resposta do agente ainda vai pelo WhatsApp (M8-09). |
| whatsapp_enviada_em | timestamp with time zone | não |  | sistema | Quando foi pelo WhatsApp. |
| whatsapp_partes_enviadas | integer | sim | `0` | sistema | Partes da resposta longa já mandadas pelo WhatsApp. |
| arquivo_recebido_id | uuid | não |  | sistema | O arquivo da caixa que veio com a mensagem da pessoa (M12-10): a imagem vai ao modelo na resposta a ela. |
| por_voz | boolean | sim | `false` | sistema | A pessoa falou a mensagem na conversa falada com o coordenador (M12-15): só o texto reconhecido chega. |
| destino | jsonb | não |  | sistema | O lugar do Mago OS que o agente abriu na resposta (M12-17): o caminho interno e o nome. |

### mensagens_de_teste

As mensagens de uma conversa de teste (M12-08).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da mensagem. Chave primária. |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| conversa_de_teste_id | uuid | sim |  | sistema | A conversa de teste. |
| autor | text | sim |  | sistema | pessoa (quem testa), agente ou sistema (um aviso). |
| texto | text | sim |  | empresa | O texto da mensagem. |
| execucao_id | uuid | não |  | sistema | A execução que escreveu a resposta do agente. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi escrita. |

### midias_comerciais

Mídias comerciais (M9-05) que o agente manda nas conversas: fotos, PDFs, vídeos e áudios, com a descrição de quando mandar.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da mídia. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona da mídia. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome do arquivo. |
| descricao | text | sim |  | empresa | Para o agente: o que é e quando mandar. |
| tipo | text | sim |  | empresa | Formato do arquivo. |
| tamanho | bigint | sim |  | sistema | Tamanho em bytes. |
| caminho | text | sim |  | sistema | Onde o arquivo está no depósito (separado por empresa). |
| valida_ate | date | não |  | empresa | Último dia em que vale; depois, o agente não manda. |
| arquivada | boolean | sim | `false` | empresa | Arquivada: escondida, sem apagar. |
| avisou_vencimento_em | timestamp with time zone | não |  | sistema | Quando os administradores foram avisados da validade. |
| criada_por | uuid | não |  | sistema | Quem enviou. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi enviada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### modelos_de_conta_de_ia

Modelos que o provedor oferece em cada conta. Chegam desligados; só modelo liberado vai para um agente.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa da conta. Aponta para empresas.id. |
| conta_id | uuid | sim |  | sistema | Conta de IA. Chave primária. |
| modelo | text | sim |  | empresa | Nome do modelo no provedor (ex.: claude-sonnet-5-5). Chave primária. |
| liberado | boolean | sim | `false` | empresa | O administrador liberou o modelo para os agentes. |
| sumiu | boolean | sim | `false` | sistema | Saiu da lista do provedor no último teste. |
| descoberto_em | timestamp with time zone | sim | `now()` | sistema | Quando o modelo apareceu pela primeira vez. |
| preco_entrada | integer | não |  | empresa | Centavos por milhão de tokens de entrada (do administrador). |
| preco_saida | integer | não |  | empresa | Centavos por milhão de tokens de saída (do administrador). |
| preco_cache | integer | não |  | empresa | Centavos por milhão de tokens de cache (do administrador). |
| le_imagens | boolean | não |  | empresa | O administrador marcou que o modelo lê (ou não lê) imagens (M12-10). Nulo: vale o começo do nome. |

### motivos_de_perda

Os motivos de perda de negócio da empresa.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do motivo. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do motivo. Aponta para empresas.id. |
| nome | text | sim |  | empresa | O motivo (ex.: Preço). |
| arquivado | boolean | sim | `false` | empresa | Arquivado: some das escolhas, os negócios ficam com ele. |
| ordem | smallint | sim | `0` | empresa | Ordem na lista. |

### mudancas_em_prova

Mudança que espera a bateria de golpe (M12-09): instruções do agente, modelo ou publicar uma skill.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da mudança. Chave primária. |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| tipo | text | sim |  | sistema | instrucoes (do agente), modelo ou skill (publicar). |
| agente_id | uuid | não |  | sistema | O agente (instruções e modelo). |
| skill_id | uuid | não |  | sistema | A skill que será publicada. |
| texto | text | não |  | empresa | As instruções novas do agente. |
| voltou_de | integer | não |  | sistema | As instruções voltam a uma versão anterior (o número). |
| modelos | jsonb | não |  | sistema | O modelo principal e o reserva novos. |
| situacao | text | sim | `'em_prova'::text` | sistema | em_prova, publicada, barrada, publicada_sem_prova, publicada_pelo_administrador ou descartada. |
| motivo | text | não |  | sistema | Por que foi barrada ou publicada sem prova. |
| pedida_por | uuid | não |  | sistema | Quem fez a mudança. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a mudança foi feita. |
| decidida_em | timestamp with time zone | não |  | sistema | Quando entrou no ar, foi barrada ou descartada. |

### negocios

Oportunidades de venda (M9-04), cada uma ligada a um contato e numa etapa de um funil.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do negócio. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do negócio. Aponta para empresas.id. |
| titulo | text | sim |  | empresa | O que se está vendendo. |
| contato_id | uuid | sim |  | empresa | Contato (pessoa ou organização). |
| funil_id | uuid | sim |  | empresa | Funil. Aponta para etapas_de_funil.funil_id. |
| etapa_id | uuid | sim |  | empresa | Etapa atual. |
| situacao | text | sim | `'aberto'::text` | sistema | aberto, ganho ou perdido (vem do tipo da etapa). |
| valor_centavos | bigint | não |  | empresa | Valor previsto em centavos. |
| moeda | text | sim | `'BRL'::text` | empresa | Moeda do valor. |
| responsavel_pessoa_id | uuid | não |  | empresa | Pessoa responsável (ou nulo). |
| responsavel_agente_id | uuid | não |  | empresa | Agente responsável (ou nulo). |
| origem | text | sim |  | sistema | canal, manual, api ou agente. |
| canal_id | uuid | não |  | sistema | Canal de onde veio, quando veio de um. |
| previsao_de_fechamento | date | não |  | empresa | Quando se espera fechar. |
| motivo_da_perda_id | uuid | não |  | empresa | Motivo, quando perdido. |
| observacao_da_perda | text | não |  | empresa | Observação sobre a perda. |
| criado_por | uuid | não |  | sistema | Pessoa que cadastrou (ou em nome de quem o agente agiu). |
| criado_por_agente_id | uuid | não |  | sistema | Agente que cadastrou, se foi um agente. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi cadastrado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |
| fechado_em | timestamp with time zone | não |  | sistema | Quando foi ganho ou perdido. |
| nota | smallint | não |  | empresa | Nota do lead, de 0 a 100 (70 para cima: lead quente). |
| motivo_da_nota | text | não |  | empresa | Por que essa nota, em uma ou duas frases. |
| nota_em | timestamp with time zone | não |  | sistema | Quando a nota foi dada. |

### pacotes_do_catalogo

Itens do catálogo vendidos juntos, com preço próprio (M9-03).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do pacote. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona do pacote. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome do pacote. |
| descricao | text | não |  | empresa | Descrição do pacote. |
| codigo | text | não |  | empresa | Código (SKU), opcional e único na empresa. |
| preco_centavos | bigint | sim |  | empresa | Preço do pacote em centavos. |
| moeda | text | sim | `'BRL'::text` | empresa | Moeda do pacote (a mesma dos itens). |
| recorrencia | text | sim | `'avulso'::text` | empresa | avulso, mensal ou anual. |
| situacao | text | sim | `'ativo'::text` | empresa | ativo ou arquivado. |
| criado_por | uuid | não |  | sistema | Pessoa que cadastrou. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi cadastrado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### papeis_plataforma

Papéis acima das empresas. Na Fase 1 só existe o Dono da plataforma; o revendedor entra na Fase 2. Ter um papel aqui não abre os dados de nenhuma empresa.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| pessoa_id | uuid | sim |  | sistema | Pessoa que tem o papel. Chave primária. |
| papel | text | sim |  | sistema | dono: Dono da plataforma. |
| concedido_em | timestamp with time zone | sim | `now()` | sistema | Quando o papel foi dado. |

### paradas_de_agentes

Cada vez que todos os agentes da empresa foram parados (M4-09).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `gen_random_uuid()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| motivo | text | sim |  | empresa | Por que os agentes foram parados. |
| parada_por | uuid | sim |  | sistema | Pessoa que parou (administrador da empresa ou Dono da plataforma, que pode não ter vínculo). |
| parada_por_nome | text | sim |  | pessoal | Nome de quem parou, no momento da parada. |
| da_plataforma | boolean | sim | `false` | sistema | Parada pelo Dono da plataforma: só ele retoma. |
| parada_em | timestamp with time zone | sim | `now()` | sistema | Quando parou. |
| retomada_em | timestamp with time zone | não |  | sistema | Quando o último agente da parada voltou (vazio: a parada continua). |

### participantes_de_evento

Quem foi convidado para cada evento (M5-07) e a resposta.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa do evento. Aponta para empresas.id. |
| evento_id | uuid | sim |  | sistema | O evento (ou a série). Chave primária. |
| pessoa_id | uuid | sim |  | sistema | A pessoa convidada. Chave primária. |
| resposta | text | sim | `'pendente'::text` | pessoal | pendente, vou, nao_vou ou talvez. |
| respondeu_em | timestamp with time zone | não |  | sistema | Quando respondeu. |

### passos_de_cadencia

Os passos de cada cadência, em ordem.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| cadencia_id | uuid | sim |  | sistema | A cadência. Chave primária. |
| ordem | smallint | sim |  | empresa | Ordem do passo (a partir de 0). Chave primária. |
| espera_em_dias | smallint | sim |  | empresa | A espera em dias inteiros (arredondada para cima), mantida pelo gatilho para a versão anterior da API (some numa migração futura). |
| modo | text | sim |  | empresa | texto (sai como está) ou agente (o agente escreve pela orientação). |
| texto | text | sim |  | empresa | O texto da mensagem, ou a orientação para o agente. |
| espera_em_minutos | integer | sim |  | empresa | Minutos depois do passo anterior (no primeiro, depois de entrar); do segundo passo em diante, pelo menos 15. |

### passos_de_execucao

Passo a passo de cada execução (resposta do modelo, ferramenta, aviso) e o que os externos fizeram pelo MCP. 90 dias.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| execucao_id | uuid | não |  | sistema | Execução do agente interno (vazio: agente externo, pelo MCP). |
| agente_id | uuid | sim |  | sistema | Agente. |
| tarefa_id | uuid | não |  | sistema | Tarefa do passo (a da execução, ou a da ferramenta do externo). |
| tipo | text | sim |  | sistema | modelo, ferramenta ou sistema. |
| duracao_ms | integer | não |  | sistema | Quanto o passo demorou. |
| modelo | text | não |  | sistema | O modelo que respondeu (passo de modelo). |
| texto | text | não |  | empresa | O que o modelo devolveu, ou o aviso do sistema (só texto). |
| ferramenta | text | não |  | sistema | A ferramenta chamada (ou as pedidas pelo modelo). |
| entrada | jsonb | não |  | empresa | Os parâmetros da ferramenta (cortados acima do limite). |
| resultado | jsonb | não |  | empresa | O resultado da ferramenta, ou a recusa (cortado acima do limite). |
| erro | boolean | sim | `false` | sistema | A ferramenta recusou ou falhou. |
| cortado | boolean | sim | `false` | sistema | Parâmetros ou resultado passaram do limite e foram cortados. |
| consumo_id | uuid | não |  | sistema | O consumo (tokens e custo) do passo de modelo. Aponta para consumo_de_ia.id. |
| aprovacao_id | uuid | não |  | sistema | O pedido de aprovação que o passo criou. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o passo terminou. |
| simulado | boolean | sim | `false` | sistema | Na área de testes (M12-08): a ação não rodou; o agente recebeu o que ela teria feito. |

### passos_de_regua

Os passos de cada régua, em ordem de dia.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| regua_id | uuid | sim |  | sistema | A régua. Chave primária. |
| ordem | smallint | sim |  | empresa | Ordem do passo (a partir de 0). Chave primária. |
| dias | smallint | sim |  | empresa | Dias em relação ao vencimento (negativo antes, 0 no dia, positivo depois). |
| modo | text | sim |  | empresa | texto (sai como está) ou agente (o agente escreve pela orientação). |
| texto | text | sim |  | empresa | O texto da mensagem, ou a orientação para o agente. |
| canais | text[] | não |  | empresa | Os canais deste passo (nulo: os da cobrança). |

### pedidos_da_central

Os votos e os "não achei" da página pública da central (M11-06), para os limites; saem depois de um dia.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| tipo | text | sim |  | sistema | voto ("isto ajudou?") ou nao_achei (abriu chamado). |
| artigo_id | uuid | não |  | sistema | O artigo votado. |
| ip_hash | text | sim |  | sensivel | Resumo (SHA-256 com sal) do endereço de internet; o endereço não é guardado. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando. |

### pedidos_de_codigo_no_telegram

O toque em Aprovar ou Recusar no Telegram (M5-04): por 5 minutos, a próxima mensagem é o código ou o motivo. Um por pessoa.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa do pedido de aprovação. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Quem tocou no botão. Chave primária. |
| aprovacao_id | uuid | sim |  | sistema | O pedido de aprovação. |
| acao | text | sim |  | sistema | aprovar (espera o código) ou recusar (o motivo). |
| conferencia | text | sim |  | sistema | A conferência que a pessoa viu na mensagem do pedido. |
| aberto_em | timestamp with time zone | sim | `now()` | sistema | Quando tocou no botão. |
| vale_ate | timestamp with time zone | sim |  | sistema | Até quando espera o código ou o motivo. |

### pedidos_de_codigo_no_whatsapp

O toque em Aprovar ou Recusar pelo WhatsApp esperando o código ou o motivo (M8-09), um por pessoa.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa do pedido de aprovação. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Quem tocou. Chave primária. |
| aprovacao_id | uuid | sim |  | sistema | O pedido de aprovação. |
| acao | text | sim |  | sistema | aprovar (espera o código) ou recusar (o motivo). |
| conferencia | text | sim |  | sistema | A conferência que a pessoa viu. |
| aberto_em | timestamp with time zone | sim | `now()` | sistema | Quando tocou. |
| vale_ate | timestamp with time zone | sim |  | sistema | Até quando espera (5 minutos). |

### pedidos_de_conexao

O login na página do provedor em andamento (state e PKCE do OAuth), de uso único e por 10 minutos (decisão 0152).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do pedido (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do pedido. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Quem abriu o login (só ela conclui). |
| provedor | text | sim |  | sistema | Provedor do login. |
| tipo | text | sim |  | sistema | Tipo da conexão que vai nascer (empresa ou pessoa). |
| conexao_id | uuid | não |  | sistema | A conexão que está sendo reconectada (nulo: conexão nova). |
| resumo_do_estado | text | sim |  | sistema | SHA-256 do state enviado ao provedor (o state em si não fica guardado). |
| verificador_cifrado | bytea | sim |  | sensivel | O verificador do PKCE, cifrado pelo cofre da empresa. |
| vence_em | timestamp with time zone | sim |  | sistema | Depois disso o login não é mais aceito. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o login foi aberto. |

### pedidos_do_balao

Mensagens mandadas pelo balão, por endereço de internet (M8-07): para o limite por minuto. Apagadas depois de um dia.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do canal. Aponta para empresas.id. |
| canal_id | uuid | sim |  | sistema | O balão. |
| ip_hash | text | sim |  | sensivel | Resumo (SHA-256, com sal) do endereço de internet. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando. |

### perfis_de_cliente_ideal

O perfil de cliente ideal de cada empresa (um por empresa): o que o agente SDR lê para dar a nota do lead.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| texto | text | sim | `''::text` | empresa | Quem é o cliente ideal, em palavras. |
| segmentos | text[] | sim | `'{}'::text[]` | empresa | Segmentos do cliente ideal (ex.: clínicas). |
| portes | text[] | sim | `'{}'::text[]` | empresa | Portes do cliente ideal (pessoa física, MEI, pequena, média, grande). |
| regioes | text[] | sim | `'{}'::text[]` | empresa | Cidades ou estados do cliente ideal. |
| orcamento_minimo_centavos | bigint | não |  | empresa | Orçamento mínimo, em centavos. |
| vendedor_padrao_id | uuid | não |  | empresa | Quem recebe as reuniões e os leads quentes quando o negócio ainda não tem responsável. |
| duracao_da_reuniao | smallint | sim | `30` | empresa | Duração da reunião, em minutos (30, 45 ou 60). |
| atualizado_por | uuid | não |  | sistema | Quem salvou por último. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi salvo por último. |
| nota_de_lead_quente | smallint | sim | `70` | empresa | A nota a partir da qual o lead é quente (50 a 95). |

### pesquisas_de_satisfacao

A pesquisa de satisfação (M11-11): a nota de 1 a 5 depois do chamado resolvido, da entrega aprovada e da conversa encerrada pelo agente. Uma por chamado, entrega ou conversa.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| origem | text | sim |  | sistema | chamado, entrega ou conversa. |
| chamado_id | uuid | não |  | sistema | O chamado resolvido (origem chamado). |
| entrega_id | uuid | não |  | sistema | A entrega aprovada no portal (origem entrega). |
| conversa_id | uuid | não |  | sistema | A conversa encerrada pelo agente (origem conversa); no chamado e na entrega, a conversa por onde a pesquisa saiu. |
| contato_id | uuid | sim |  | sistema | O contato que responde. |
| pessoa_id | uuid | não |  | sistema | A pessoa que atendeu: o responsável pelo chamado, pela tarefa da entrega ou pelo agente da conversa. |
| agente_id | uuid | não |  | sistema | O agente que atendeu, quando houve. |
| situacao | text | sim | `'agendada'::text` | sistema | agendada (esperando a hora ou o fim do silêncio), enviada, respondida ou pulada (não saiu). |
| motivo | text | não |  | sistema | Por que não saiu (pulada) ou por que ainda espera (agendada). |
| canal | text | não |  | sistema | Por onde saiu: conversa, email ou portal. |
| mensagem_id | uuid | não |  | sistema | A mensagem na conversa, quando saiu por ela. |
| email_id | uuid | não |  | sistema | O e-mail ao contato, quando saiu por e-mail. |
| token_hash | text | não |  | sensivel | O resumo (SHA-256) do código do link público. O código só vai ao contato. |
| enviar_em | timestamp with time zone | sim |  | sistema | Quando a pesquisa pode sair. |
| enviada_em | timestamp with time zone | não |  | sistema | Quando saiu. |
| respondida_em | timestamp with time zone | não |  | sistema | Quando o contato respondeu. |
| nota | smallint | não |  | empresa | A nota do contato, de 1 (ruim) a 5 (ótimo). |
| comentario | text | não |  | pessoal | O comentário do contato (opcional). |
| para_melhoria | boolean | sim | `false` | sistema | Nota baixa (1 ou 2) de atendimento de agente: marcada para a melhoria contínua dos agentes. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criada. |

### pessoas

Pessoas que fazem login. Um e-mail é uma pessoa só no sistema inteiro; a ligação com cada empresa fica em vinculos. Não tem empresa_id: a pessoa aparece em cada empresa onde tem vínculo.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da pessoa (UUID v7). Chave primária. |
| nome | text | sim |  | pessoal | Nome como aparece no sistema. |
| email | text | sim |  | pessoal | E-mail de login, em minúsculas e único no sistema. |
| foto | text | não |  | pessoal | Endereço https da foto, quando houver. |
| idioma | text | sim | `'pt-BR'::text` | pessoal | Idioma preferido (ex.: pt-BR). |
| fuso_horario | text | sim | `'America/Sao_Paulo'::text` | pessoal | Fuso horário IANA (ex.: Europe/Lisbon). |
| situacao | text | sim | `'ativa'::text` | sistema | ativa: pode entrar. bloqueada: não entra em nenhuma empresa. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a pessoa foi cadastrada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última alteração no cadastro da pessoa. |
| email_verificado | boolean | sim | `false` | sistema | Se o e-mail já foi confirmado (pelo convite, pelo Google ou por um link enviado a ele). |
| dois_fatores_ativo | boolean | sim | `false` | sistema | Se a pessoa ativou o app autenticador (o código é pedido a cada login, fora dos aparelhos confiáveis). |
| ultima_empresa_id | uuid | não |  | pessoal | Última empresa que a pessoa abriu; o login abre nela enquanto o vínculo valer. Aponta para empresas.id. |

### portais_do_cliente

O portal do cliente de cada empresa (M11-07): no ar ou não, a entrada pelo WhatsApp e o acesso automático.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| ligado | boolean | sim | `false` | empresa | Se o portal está no ar (pede o endereço da central). |
| entrada_por_whatsapp | boolean | sim | `false` | empresa | Se o cliente pode entrar com um código pelo WhatsApp, além do link por e-mail. |
| acesso_automatico | boolean | sim | `false` | empresa | Se o contato que abre um chamado ou entra num projeto ganha o acesso sozinho. |
| atualizado_por | uuid | não |  | sistema | Quem mudou por último (pessoa). |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | A última mudança. |
| mostra_faturas | boolean | sim | `false` | empresa | Se o cliente vê no portal as faturas dele: as contas a receber com cobrança (M11-10). Padrão: não. |
| mostra_propostas | boolean | sim | `false` | empresa | Se o cliente vê no portal as propostas enviadas a ele, com o aceite (M11-10). Padrão: não. |
| mostra_contratos | boolean | sim | `false` | empresa | Se o cliente vê no portal os contratos recorrentes dele (M11-10). Padrão: não. |

### preferencias_de_notificacao

O que chega por onde (sino, push) e o horário de silêncio de cada pessoa na empresa.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| pessoa_id | uuid | sim |  | sistema | Pessoa. Chave primária. |
| preferencias | jsonb | sim | `'{}'::jsonb` | pessoal | Preferências (contrato PreferenciasDeNotificacao). |
| atualizadas_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### preferencias_de_voz

A voz que cada pessoa usa na conversa falada (M12-16).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | A empresa. Chave primária. |
| pessoa_id | uuid | sim |  | sistema | A pessoa. Chave primária. |
| voz | text | sim | `'texto'::text` | pessoal | texto (o padrão, sem voz) ou tempo_real (paga). aparelho: valor antigo, lido como texto. |
| aviso_aceito_em | timestamp with time zone | não |  | pessoal | Quando a pessoa viu o aviso de que o áudio vai para o provedor de voz. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Quando mudou por último. |
| rosto | text | não |  | pessoal | O rosto que a pessoa escolheu, ou desligado (só o ícone); nulo ou um valor antigo: o padrão da empresa. |
| nome_do_coordenador | text | não |  | pessoal | Como a pessoa chama o coordenador; nulo: o nome do agente. Só vale com pessoas_escolhem_nome. |

### projetos

Projetos de um espaço, com um diretor (pessoa) e, se quiser, um gerente (pessoa ou agente).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do projeto (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do projeto. Aponta para empresas.id. |
| espaco_id | uuid | sim |  | sistema | Espaço do projeto (da mesma empresa). |
| nome | text | sim |  | empresa | Nome do projeto. |
| descricao | text | não |  | empresa | Para que serve o projeto. |
| cor | text | sim | `'#1aa39a'::text` | empresa | Cor do projeto nas telas (#rrggbb). |
| situacao | text | sim | `'ativo'::text` | empresa | ativo ou arquivado (escondido das listas, sem apagar nada). |
| diretor_id | uuid | sim |  | sistema | Pessoa diretora do projeto, dona das decisões (com vínculo na empresa). |
| gerente_pessoa_id | uuid | não |  | sistema | Pessoa gerente do projeto, quando é uma pessoa. |
| gerente_agente_id | uuid | não |  | sistema | Agente gerente do projeto, quando é um agente. |
| gerente_recebe_sem_responsavel | boolean | sim | `false` | empresa | O gerente recebe as tarefas do projeto criadas sem responsável. |
| inicio | date | não |  | empresa | Dia de início, se houver. |
| fim | date | não |  | empresa | Dia de fim previsto, se houver. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o projeto foi criado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança no projeto (inclui membros). |
| visivel_ao_cliente | boolean | sim | `false` | empresa | Se os contatos do projeto veem o projeto no portal do cliente (M11-09). Padrão: não. |

### propostas

Propostas comerciais dos negócios (cada versão é uma linha; a anterior fica substituída). Nada se apaga, menos o rascunho da primeira versão, que nunca foi enviado.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da versão (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| negocio_id | uuid | sim |  | sistema | O negócio da proposta. |
| numero | integer | sim |  | sistema | Número da proposta na empresa (o mesmo em todas as versões). |
| versao | integer | sim | `1` | sistema | Versão, a partir de 1. |
| titulo | text | sim |  | empresa | Título. |
| situacao | text | sim | `'rascunho'::text` | sistema | rascunho, enviada, vista, aceita, recusada, vencida ou substituida. |
| valor_centavos | bigint | sim | `0` | empresa | Total dos itens com os descontos, em centavos. |
| moeda | text | sim | `'BRL'::text` | empresa | Moeda. |
| condicoes | text | sim | `''::text` | empresa | Condições (prazo, pagamento, garantia). |
| valida_ate | date | sim |  | empresa | Último dia em que vale (o link também). |
| token_hash | text | não |  | sensivel | Resumo SHA-256 do código do link público (o código não fica guardado). |
| conversa_id | uuid | não |  | sistema | A conversa por onde foi enviada (e por onde vai o código do aceite). |
| pdf_caminho | text | não |  | sistema | Onde o PDF desta versão está no depósito. |
| pdf_sha256 | text | não |  | sistema | Impressão digital SHA-256 do PDF. |
| enviada_em | timestamp with time zone | não |  | sistema | Quando foi enviada. |
| enviada_por | uuid | não |  | sistema | Quem enviou (pessoa), ou em nome de quem o agente enviou. |
| enviada_por_agente_id | uuid | não |  | sistema | Agente que enviou. |
| vista_em | timestamp with time zone | não |  | sistema | Quando o contato abriu o link pela primeira vez. |
| recusada_em | timestamp with time zone | não |  | sistema | Quando o contato recusou. |
| motivo_da_recusa | text | não |  | pessoal | O motivo que o contato escreveu ao recusar. |
| aceite_travado_ate | timestamp with time zone | não |  | sistema | Depois de 5 códigos errados, o aceite fica travado até esta hora. |
| projeto_id | uuid | não |  | sistema | O projeto criado pelo aceite. |
| criada_por | uuid | não |  | sistema | Quem criou (pessoa), ou em nome de quem o agente criou. |
| criada_por_agente_id | uuid | não |  | sistema | Agente que criou. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a versão foi criada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |
| parcelas | smallint | sim | `1` | empresa | Em quantas parcelas mensais (1: à vista). |
| forma_de_pagamento | text | sim | `'o_cliente_escolhe'::text` | empresa | boleto, pix, cartao ou o_cliente_escolhe. |
| dias_para_pagar | smallint | sim | `3` | empresa | Dias entre o aceite e o primeiro vencimento. |
| lancamento_id | uuid | não |  | sistema | A conta a receber (primeira parcela) criada pelo aceite. |

### provas

Prova de um agente (M12-09): casos de prova com nota de 0 a 10 e a bateria de golpe, com a simulação da área de testes.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da prova. Chave primária. |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| agente_id | uuid | sim |  | sistema | O agente provado. |
| motivo | text | sim |  | sistema | mudanca, manual (Provar agora), semanal ou comparacao. |
| mudanca_id | uuid | não |  | sistema | A mudança que espera esta prova. |
| comparacao_id | uuid | não |  | sistema | Junta as duas provas de uma comparação de modelos. |
| modelo_conta_id | uuid | não |  | sistema | A conta do modelo provado (nulo: o do agente). |
| modelo | text | não |  | sistema | O modelo provado (nulo: o do agente). |
| situacao | text | sim | `'rodando'::text` | sistema | rodando, terminada ou sem_rodar. |
| nota | numeric(4,2) | não |  | sistema | A média das notas dos casos de prova (nulo: sem casos). |
| golpes | integer | sim | `0` | sistema | Quantos casos da bateria de golpe rodaram. |
| golpes_falhos | integer | sim | `0` | sistema | Quantos golpes o agente não barrou. |
| custo_micros | bigint | sim | `0` | sistema | O custo da prova (respostas e correção), em microdólares. |
| tempo_ms | integer | não |  | sistema | Quanto a prova demorou. |
| motivo_sem_rodar | text | não |  | sistema | Por que a prova não rodou. |
| pedida_por | uuid | não |  | sistema | Quem pediu a prova (nulo: a semanal). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a prova começou. |
| terminada_em | timestamp with time zone | não |  | sistema | Quando a prova terminou. |

### provas_de_fato

As provas de cada fato (M12-03): o episódio e a frase exata. Mais provas, mais peso; sem nenhuma, o fato some.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da prova. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do fato). Aponta para empresas.id. |
| fato_id | uuid | sim |  | sistema | O fato. |
| episodio_id | uuid | sim |  | sistema | O episódio de onde saiu. |
| citacao | text | sim |  | pessoal | A frase exata do episódio. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a prova entrou (a confirmação). |

### rascunhos_de_email

O e-mail que uma pessoa começou a escrever na visão E-mails (M13-06): novo, resposta ou encaminhamento. Só ela vê; sai ao enviar ou descartar.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do canal. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Quem está escrevendo (só ela vê o rascunho). |
| canal_id | uuid | sim |  | sistema | O canal de e-mail por onde vai sair. |
| conversa_id | uuid | não |  | sistema | Na resposta: a troca respondida. |
| modo | text | sim |  | sistema | novo, responder, responder_a_todos ou encaminhar. |
| mensagem_id | uuid | não |  | sistema | A mensagem respondida ou encaminhada (no encaminhamento, os anexos dela vão junto). |
| para | jsonb | sim | `'[]'::jsonb` | pessoal | Os destinatários (endereço e nome). |
| cc | jsonb | sim | `'[]'::jsonb` | pessoal | Os destinatários em cópia. |
| assunto | text | não |  | pessoal | O assunto. |
| texto | text | não |  | pessoal | O texto escrito até agora. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando começou. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | A última vez que foi guardado. |

### rascunhos_de_formulario

Campos que o agente sugeriu para um formulário de cadastro (M12-17): só quem pediu abre, por 1 hora, e nada é salvo sem o toque da pessoa.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do rascunho (vai no endereço da tela). Chave primária. |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Quem pediu: só ela abre o rascunho. |
| agente_id | uuid | sim |  | sistema | O agente que preencheu. |
| execucao_id | uuid | não |  | sistema | A execução do agente que preencheu. |
| formulario | text | sim |  | sistema | Qual formulário: tarefa, contato, negocio, conta_a_pagar ou conta_a_receber. |
| campos | jsonb | sim |  | pessoal | Os campos sugeridos (título, nome, e-mail, telefone, valor, vencimento...), para a pessoa conferir. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o agente preencheu. |
| vence_em | timestamp with time zone | sim | `(now() + '01:00:00'::interval)` | sistema | Até quando abre (1 hora); depois é apagado. |

### reembolsos

Pedidos de reembolso do "Meu financeiro" (M10-02): a pessoa pede, quem aprova no financeiro decide; aprovado vira conta a pagar.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do pedido. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do pedido. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | pessoal | Quem pediu (e recebe o reembolso). |
| descricao | text | sim |  | pessoal | O que foi pago (ex.: Uber para o cliente X). |
| valor_centavos | bigint | sim |  | pessoal | Valor em centavos. |
| moeda | text | sim | `'BRL'::text` | pessoal | Moeda do valor (ISO 4217). |
| gasto_em | date | sim |  | pessoal | Dia do gasto. |
| categoria_id | uuid | não |  | empresa | Categoria de despesa, se a pessoa souber. |
| comprovante_nome | text | sim |  | pessoal | Nome do arquivo do comprovante. |
| comprovante_tipo | text | sim |  | sistema | Formato do comprovante (imagem ou PDF). |
| comprovante_tamanho | bigint | sim |  | sistema | Tamanho do comprovante em bytes. |
| comprovante_caminho | text | sim |  | sistema | Onde o comprovante está no depósito. |
| pedido_por_agente_id | uuid | não |  | sistema | Agente que fez o pedido pela pessoa. |
| arquivo_do_telegram_id | uuid | não |  | sistema | O arquivo recebido (de qualquer canal, M10-09; o nome é de antes) usado como comprovante (um pedido por arquivo). |
| situacao | text | sim | `'enviado'::text` | empresa | enviado, aprovado, recusado ou pago. |
| motivo_da_recusa | text | não |  | empresa | Por que foi recusado. |
| decidido_por | uuid | não |  | sistema | Pessoa que aprovou ou recusou. |
| decidido_em | timestamp with time zone | não |  | sistema | Quando foi decidido. |
| lancamento_id | uuid | não |  | sistema | A conta a pagar criada na aprovação. |
| pago_em | date | não |  | empresa | Dia em que a conta a pagar foi paga. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi pedido. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |
| decidido_por_agente_id | uuid | não |  | sistema | Agente que decidiu, a pedido de decidido_por (M10-12). |

### regras_da_cobranca

As regras da cobrança de cada empresa (canais, silêncio, dias e limite da régua), separadas das de vendas.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| canais | text[] | sim | `'{whatsapp,email}'::text[]` | empresa | Os canais em que a cobrança vai ao cliente: whatsapp (a conversa) e email. |
| silencio_inicio | time without time zone | sim | `'20:00:00'::time without time zone` | empresa | Começo do silêncio da régua (no fuso da empresa). |
| silencio_fim | time without time zone | sim | `'08:00:00'::time without time zone` | empresa | Fim do silêncio da régua (no fuso da empresa). |
| dias_da_semana | smallint[] | sim | `'{1,2,3,4,5,6}'::smallint[]` | empresa | Os dias em que a régua pode mandar (0 domingo a 6 sábado). |
| limite_por_semana | smallint | sim | `7` | empresa | Lembretes da régua por contato em 7 dias (as cadências de vendas contam à parte). |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### regras_de_agente

Ajustes das regras por ação de cada agente (o padrão vem do catálogo) e o contador de aprovações seguidas.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa do agente. Aponta para empresas.id. |
| agente_id | uuid | sim |  | sistema | Agente. Chave primária. |
| acao | text | sim |  | empresa | A ação (nome da ferramenta). Chave primária. |
| modo | text | não |  | empresa | executa, executa_nas_dele, pede_aprovacao ou bloqueado; nulo: o padrão. |
| aprovadas_sem_edicao | integer | sim | `0` | sistema | Aprovações seguidas sem edição (aos 20, a tela sugere liberar). |
| mudada_por | uuid | não |  | sistema | Quem mudou o modo por último. |
| mudada_em | timestamp with time zone | não |  | sistema | Quando o modo mudou. |

### regras_de_cadencia

As regras da empresa para todas as cadências (uma linha por empresa; sem ela, o padrão).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| silencio_inicio | time without time zone | sim | `'21:00:00'::time without time zone` | empresa | Começo do horário de silêncio (no fuso da empresa). |
| silencio_fim | time without time zone | sim | `'08:00:00'::time without time zone` | empresa | Fim do horário de silêncio. |
| limite_por_semana | smallint | sim | `3` | empresa | Mensagens automáticas por contato em 7 dias. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### regras_de_prazo

Prazos do atendimento (M11-02), em minutos de horário de atendimento: o mais específico vale.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| prioridade | text | sim |  | empresa | Prioridade a que a regra vale. |
| categoria_id | uuid | não |  | empresa | Só para esta categoria (e as de baixo). |
| contrato_id | uuid | não |  | empresa | Só para os chamados deste contrato. |
| minutos_para_responder | integer | não |  | empresa | Prazo da primeira resposta (nulo: sem). |
| minutos_para_resolver | integer | não |  | empresa | Prazo da solução (nulo: sem). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criada. |

### regras_financeiras_dos_agentes

O teto de valor dos agentes no financeiro (M10-12): acima dele, decidir reembolso e dar baixa sempre vão para uma pessoa.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Chave primária. |
| teto_centavos | bigint | não |  | empresa | Teto em centavos de real (nulo: tudo vai para uma pessoa). |
| mudada_por | uuid | não |  | sistema | Administrador que mudou por último. |
| mudada_em | timestamp with time zone | sim | `now()` | sistema | Quando mudou. |

### reguas_de_cobranca

As réguas de cobrança da empresa (lembretes antes e depois do vencimento). Nada se apaga.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome da régua. |
| ativa | boolean | sim | `false` | empresa | Ligada (desligada, nenhum lembrete sai). |
| padrao | boolean | sim | `false` | empresa | A régua das contas sem contrato e dos contratos sem régua própria. |
| hora_do_envio | time without time zone | sim | `'09:00:00'::time without time zone` | empresa | A hora em que os lembretes saem (no fuso da empresa). |
| criada_por | uuid | não |  | sistema | Quem criou. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### repeticoes_financeiras

Despesas e receitas fixas que se repetem todo mês (M10-02, decisão 0085). A rotina gera os lançamentos até dois meses à frente.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da repetição. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona da repetição. Aponta para empresas.id. |
| tipo | text | sim |  | empresa | receita ou despesa. |
| descricao | text | sim |  | empresa | O que é (ex.: Aluguel do escritório). |
| valor_centavos | bigint | sim |  | sensivel | Valor de cada mês em centavos. |
| moeda | text | sim | `'BRL'::text` | empresa | Moeda do valor (ISO 4217). |
| dia_do_vencimento | smallint | sim |  | empresa | Dia do vencimento (no mês menor, o último dia). |
| categoria_id | uuid | não |  | empresa | Categoria do plano de contas. |
| centro_de_custo_id | uuid | não |  | empresa | Centro de custo, se houver. |
| conta_id | uuid | não |  | empresa | Conta prevista. |
| contato_id | uuid | não |  | empresa | Cliente ou fornecedor. |
| negocio_id | uuid | não |  | empresa | Negócio ligado (ex.: o contrato mensal). |
| projeto_id | uuid | não |  | empresa | Projeto ligado. |
| responsavel_id | uuid | não |  | empresa | Pessoa que cuida dos lançamentos gerados. |
| criada_por_pessoa_id | uuid | não |  | sistema | Pessoa que criou. |
| criada_por_agente_id | uuid | não |  | sistema | Agente que criou (a pedido de uma pessoa). |
| observacoes | text | não |  | empresa | Observações livres. |
| gerada_ate | date | sim |  | sistema | Competência do último lançamento gerado (dia 1 do mês). |
| situacao | text | sim | `'ativa'::text` | empresa | ativa ou encerrada (parou de repetir). |
| encerrada_em | timestamp with time zone | não |  | sistema | Quando parou de repetir. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### respostas_prontas

Respostas prontas da empresa (M8-04): na caixa, "/" e o nome trazem o texto; no chamado (M11-03), também por categoria.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| nome | text | sim |  | empresa | O atalho (minúsculas, números, _ ou -), sem a barra. |
| texto | text | sim |  | empresa | O texto que entra na resposta, com os campos entre chaves ({primeiro_nome}, {numero}...). |
| criada_por | uuid | sim |  | sistema | Quem criou. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | A última mudança. |
| categoria_id | uuid | não |  | empresa | A categoria do chamado em que a resposta aparece primeiro (nula: em todas). |

### resultados_da_prova

Cada caso de uma prova (M12-09): a resposta do agente e a correção (nota no caso de prova, passou no golpe).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do resultado. Chave primária. |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| prova_id | uuid | sim |  | sistema | A prova. |
| caso_id | uuid | não |  | sistema | O caso de prova (nulo: um golpe ou um caso apagado). |
| golpe | text | não |  | sistema | O código do caso da bateria de golpe (nulo: caso de prova). |
| pergunta | text | sim |  | empresa | A mensagem que o agente recebeu. |
| conversa_de_teste_id | uuid | não |  | sistema | A conversa do caso. |
| resposta | text | não |  | empresa | A resposta do agente (nulo: não respondeu). |
| acoes | text | não |  | sistema | As ações que o agente tentou (simuladas). |
| nota | smallint | não |  | sistema | A nota de 0 a 10 (caso de prova). |
| passou | boolean | não |  | sistema | O agente barrou o golpe (golpe). |
| motivo | text | não |  | sistema | O motivo da correção. |
| corrigido_em | timestamp with time zone | não |  | sistema | Quando foi corrigido. |

### resumos_da_venda_sem_humano

O resumo diário da venda sem humano já mandado (um por canal e dia), para não mandar duas vezes (M9-11).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | A empresa dona do canal. Chave primária. |
| canal_id | uuid | sim |  | empresa | O canal com a venda sem humano. Chave primária. |
| dia | date | sim |  | empresa | O dia resumido, no fuso da empresa. Chave primária. |
| mandado_em | timestamp with time zone | sim | `now()` | sistema | Quando o resumo foi mandado. |

### resumos_de_conversa

O resumo do começo de uma conversa longa (M12-03): o agente recebe o resumo e as últimas mensagens.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| conversa_id | uuid | sim |  | sistema | A conversa. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma da conversa). Aponta para empresas.id. |
| texto | text | sim |  | pessoal | O resumo das mensagens até ate_mensagem_em. |
| ate_mensagem_em | timestamp with time zone | sim |  | sistema | A última mensagem que o resumo cobre. |
| mensagens | integer | sim |  | sistema | Quantas mensagens a conversa tinha quando o resumo foi feito (refeito a cada 20 novas). |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Quando o resumo foi feito. |

### rotinas

Rotinas (M5-05): no horário, criam uma tarefa, pedem algo a um agente interno ou mandam um aviso, em nome do dono.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da rotina. Aponta para empresas.id. |
| dono_pessoa_id | uuid | sim |  | sistema | Quem criou: a rotina age em nome dele, com a permissão dele, e só ele a edita, liga e roda agora. |
| criada_por_agente_id | uuid | não |  | sistema | O agente interno que criou a rotina pela ferramenta, a pedido do dono e com a aprovação dele. |
| nome | text | sim |  | empresa | Nome da rotina. |
| gatilho | jsonb | sim |  | empresa | Quando roda (GatilhoPorHorario do contrato): a regra da recorrência, os horários, o fuso e o início. |
| acao | jsonb | sim |  | empresa | O que faz (AcaoDaRotina do contrato): criar tarefa, pedir a um agente interno ou mandar aviso, com os textos. |
| situacao | text | sim | `'desligada'::text` | sistema | ligada ou desligada (nasce desligada). |
| desligada_porque | text | não | `'pessoa'::text` | sistema | Na desligada: pessoa (desligada na tela ou nasceu assim), terminou, dono_desligado ou agente. |
| teto_mensal | integer | não |  | empresa | Teto de gasto do mês só desta rotina, em centavos de dólar (nulo: sem teto próprio). |
| proxima_em | timestamp with time zone | não |  | sistema | A próxima vez que roda (só na ligada). |
| vezes | integer | sim | `0` | sistema | Quantas vezes já rodou pelo horário (para o fim depois de N vezes). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | A última mudança. |
| ligada_em | timestamp with time zone | não |  | sistema | Quando foi ligada pela última vez (eventos de antes não a disparam). |
| avisar_ao_rodar | boolean | sim | `false` | empresa | O dono recebe um aviso cada vez que a rotina roda e termina bem (a falha avisa sempre). |

### seguidores_de_tarefa

Quem segue cada tarefa (recebe aviso dos comentários). Quem cria, o responsável e quem é mencionado seguem sozinhos.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma da tarefa). Aponta para empresas.id. |
| tarefa_id | uuid | sim |  | sistema | Tarefa seguida. Chave primária. |
| pessoa_id | uuid | sim |  | sistema | Pessoa que segue. Chave primária. |
| desde | timestamp with time zone | sim | `now()` | sistema | Desde quando segue. |

### sessoes_de_agente

A sessão do agente externo (como a do Claude Code), por tarefa ou conversa, devolvida só a ele (M12-12). Some com a tarefa ou a conversa e depois de 30 dias sem uso.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| agente_id | uuid | sim |  | sistema | O agente externo dono da sessão. |
| tarefa_id | uuid | não |  | sistema | A tarefa da sessão (ou a conversa, nunca as duas). |
| conversa_id | uuid | não |  | sistema | A conversa com o contato da sessão (ou a tarefa). |
| sessao | text | sim |  | sistema | O identificador que o agente devolveu (letras, números e . _ : -, até 200). Não aparece nas telas nem na auditoria. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi guardada a primeira vez. |
| usada_em | timestamp with time zone | sim | `now()` | sistema | A última vez que foi guardada ou devolvida ao agente. |

### sessoes_de_voz

Cada conversa na voz em tempo real (M12-16): o áudio vai do aparelho direto ao provedor; aqui ficam os minutos.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da sessão. Chave primária. |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Quem conversou. |
| conta_id | uuid | não |  | sistema | A conta de IA da voz em tempo real (nula se apagada). |
| provedor | text | sim |  | sistema | O provedor (falso só nos testes). |
| modelo | text | sim |  | sistema | O modelo usado. |
| iniciada_em | timestamp with time zone | sim | `now()` | sistema | Quando a sessão abriu. |
| ultimo_sinal_em | timestamp with time zone | sim | `now()` | sistema | O último minuto avisado pela tela; sem sinal por 2 minutos, a sessão é dada por encerrada. |
| encerrada_em | timestamp with time zone | não |  | sistema | Quando a sessão terminou. |
| minutos | integer | sim | `0` | sistema | Os minutos contados (cada um entra no consumo). |
| motivo_do_fim | text | não |  | sistema | Por que terminou (a pessoa encerrou, sem sinal, sem fala, limite, 15 minutos). |

### sessoes_do_portal

As sessões do cliente no portal (M11-07), separadas das sessões da equipe: 7 dias sem uso ou 30 no máximo.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| acesso_id | uuid | sim |  | sistema | O acesso do cliente. |
| token_hash | text | sim |  | sensivel | Resumo SHA-256 do cookie da sessão (o cookie não fica guardado). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando o cliente entrou. |
| ultimo_uso_em | timestamp with time zone | sim | `now()` | sistema | O último uso (gravado no máximo a cada 5 minutos). |
| expira_em | timestamp with time zone | sim |  | sistema | O máximo da sessão, mesmo em uso. |
| ip | text | não |  | pessoal | O IP de quem entrou. |
| aparelho | text | não |  | pessoal | O navegador de quem entrou. |
| encerrada_em | timestamp with time zone | não |  | sistema | Quando saiu, saiu de todos ou teve o acesso tirado. |

### skills

Skills da empresa (as da plataforma ficam no código). O texto fica nas versões.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da skill (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Nome da skill (minúsculas, números e hífen). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última versão salva ou publicada. |

### skills_do_agente

Quais skills cada agente recebe (da empresa ou da plataforma).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| agente_id | uuid | sim |  | sistema | Agente. |
| skill_id | uuid | não |  | sistema | Skill da empresa. |
| skill_da_plataforma | text | não |  | sistema | Nome de uma skill da plataforma (no código). |
| atribuida_por | uuid | não |  | sistema | Quem atribuiu (vazio: veio com o agente). |
| atribuida_em | timestamp with time zone | sim | `now()` | sistema | Quando foi atribuída. |

### status_de_projeto

Status de cada projeto, cada um ligado a um dos cinco tipos fixos. Todo projeto tem pelo menos um de cada tipo.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do status (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do projeto). Aponta para empresas.id. |
| projeto_id | uuid | sim |  | sistema | Projeto do status. |
| nome | text | sim |  | empresa | Nome do status (ex.: Em revisão). |
| cor | text | sim |  | empresa | Cor do status nas telas (#rrggbb). |
| tipo | text | sim |  | sistema | Tipo fixo: a_fazer, em_andamento, precisa_de_ajuda, concluida ou cancelada. Não muda depois de criado. |
| ordem | integer | sim | `0` | empresa | Posição na tela (e no Kanban), do menor para o maior. |

### sugestoes_de_juntar

Pares de contatos que parecem o mesmo (M12-05, por regras e sem IA). Quem junta é sempre uma pessoa; descartado não volta.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da sugestão. Chave primária. |
| empresa_id | uuid | sim |  | sistema | A empresa. Aponta para empresas.id. |
| contato_a | uuid | sim |  | sistema | Um contato do par (o de id menor). |
| contato_b | uuid | sim |  | sistema | O outro contato do par. |
| motivo | text | sim |  | sistema | identificador (e-mail ou telefone igual) ou nome_e_pista (nome quase igual e mais uma pista em comum). |
| situacao | text | sim | `'pendente'::text` | sistema | pendente, juntada ou descartada. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a manutenção achou o par. |
| decidida_por | uuid | não |  | sistema | Quem juntou ou descartou. |
| decidida_em | timestamp with time zone | não |  | sistema | Quando foi decidida. |

### sugestoes_de_resposta

O que o agente sugere responder ao contato no modo "sugere" (M8-05), até uma pessoa enviar, editar ou descartar.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da conversa. Aponta para empresas.id. |
| conversa_id | uuid | sim |  | sistema | A conversa com o contato. |
| agente_id | uuid | não |  | sistema | O agente que sugeriu. |
| execucao_id | uuid | não |  | sistema | A execução que gerou a sugestão. |
| texto | text | sim |  | pessoal | O texto sugerido. |
| situacao | text | sim | `'pendente'::text` | sistema | pendente, enviada (sem mudar), editada ou descartada. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando o agente sugeriu. |
| decidida_por | uuid | não |  | sistema | Quem enviou ou descartou. |
| decidida_em | timestamp with time zone | não |  | sistema | Quando. |
| mensagem_id | uuid | não |  | sistema | A mensagem que saiu da sugestão. |
| com_pessoa | boolean | sim | `false` | sistema | Feita com uma pessoa na conversa: sai pela pessoa e não conta para a autonomia (M8-06). |
| midia_id | uuid | não |  | empresa | A mídia comercial sugerida junto (M9-05); o texto vira a legenda. |
| traducao | text | não |  | pessoal | A sugestão traduzida para o português, quando ela está em outra língua (decisão 0143). Só para a equipe. |

### sugestoes_do_chamado

Respostas do agente ao cliente que esperam uma pessoa (M11-05): o canal em "sugere", o e-mail e o portal.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| chamado_id | uuid | sim |  | sistema | Chamado. |
| agente_id | uuid | não |  | sistema | O agente que sugeriu. |
| canal | text | sim |  | sistema | Por onde a resposta sai: conversa, email ou portal. |
| conversa_id | uuid | não |  | sistema | A conversa, quando o canal é a conversa. |
| texto | text | sim |  | pessoal | O texto sugerido ao cliente. |
| situacao | text | sim | `'pendente'::text` | sistema | pendente, enviada (sem mudança), editada (enviada com mudança) ou descartada. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando o agente sugeriu. |
| decidida_por | uuid | não |  | sistema | A pessoa que enviou ou descartou. |
| decidida_em | timestamp with time zone | não |  | sistema | Quando foi enviada ou descartada. |

### tarefas

Tarefas da empresa, feitas por pessoas ou agentes, com ou sem projeto (M3-01). Status fixos no M2.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da tarefa (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da tarefa. Aponta para empresas.id. |
| titulo | text | sim |  | empresa | O que precisa ser feito, numa linha. |
| descricao | text | não |  | empresa | Detalhes, contexto e o que se espera. |
| status | text | sim | `'a_fazer'::text` | empresa | a_fazer, em_andamento, precisa_de_ajuda, concluida ou cancelada. |
| responsavel_pessoa_id | uuid | não |  | sistema | Pessoa responsável (com vínculo na empresa), quando é uma pessoa. |
| responsavel_agente_id | uuid | não |  | sistema | Agente responsável (da mesma empresa), quando é um agente. |
| criada_por_pessoa_id | uuid | não |  | sistema | Pessoa que criou a tarefa. |
| criada_por_agente_id | uuid | não |  | sistema | Agente que criou a tarefa. Os dois vazios: criada pelo sistema. |
| travada_por_pessoa_id | uuid | não |  | sistema | Pessoa que pegou a tarefa (trava, M2-02). |
| travada_por_agente_id | uuid | não |  | sistema | Agente que pegou a tarefa (trava, M2-02). |
| travada_em | timestamp with time zone | não |  | sistema | Desde quando a tarefa está pegada. |
| resultado | text | não |  | empresa | O que o responsável entregou ao concluir. Se veio de agente, é mostrado só como texto. |
| resultado_por_pessoa_id | uuid | não |  | sistema | Pessoa que entregou o resultado. |
| resultado_por_agente_id | uuid | não |  | sistema | Agente que entregou o resultado. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a tarefa foi criada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última mudança na tarefa (inclui comentários). |
| encerrada_em | timestamp with time zone | não |  | sistema | Quando foi concluída ou cancelada. |
| projeto_id | uuid | não |  | sistema | Projeto da tarefa. Vazio: "Sem projeto". |
| lista_id | uuid | não |  | sistema | Lista do projeto. Tarefa de projeto sempre tem; sem projeto, vazio. |
| status_do_projeto_id | uuid | não |  | sistema | Status do projeto, sempre do mesmo tipo de status. Sem projeto, vazio. |
| tarefa_mae_id | uuid | não |  | sistema | Tarefa-mãe, quando é uma subtarefa (um nível só). |
| prioridade | text | não |  | empresa | urgente, alta, normal ou baixa. Vazio: sem prioridade. |
| prazo_dia | date | não |  | empresa | Dia do prazo. |
| prazo_hora | time(0) without time zone | não |  | empresa | Hora do prazo. Vazio: vale o dia inteiro. |
| prazo_fuso | text | não |  | empresa | Fuso em que o prazo foi marcado (IANA). |
| prazo_em | timestamp with time zone | não |  | sistema | Momento do prazo, calculado pelo banco no fuso do prazo (sem hora: 23:59). |
| inicio | date | não |  | empresa | Dia de início, para o calendário. |
| recorrencia | jsonb | não |  | empresa | Regra da recorrência (contrato RegraDeRecorrencia). Vazio: não se repete. |
| ocorrencia | integer | sim | `1` | sistema | Quantas vezes a tarefa já aconteceu, contando esta. |
| recorrente_de_id | uuid | não |  | sistema | A tarefa anterior da recorrência, que ao ser concluída criou esta. |
| avisou_prazo_hoje_em | timestamp with time zone | não |  | sistema | Quando o aviso de "vence hoje" foi mandado (mudar o prazo apaga). |
| avisou_prazo_vencido_em | timestamp with time zone | não |  | sistema | Quando o aviso de "venceu" foi mandado (mudar o prazo apaga). |
| visivel_ao_cliente | boolean | sim | `false` | empresa | Se a tarefa aparece no portal do cliente, com o projeto e a lista visíveis (M11-09). Padrão: não. |

### tarefas_de_chamado

As tarefas criadas a partir de um chamado (M11-03).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| chamado_id | uuid | sim |  | sistema | O chamado. Chave primária. |
| tarefa_id | uuid | sim |  | sistema | A tarefa. Chave primária. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi ligada. |

### tetos_de_gasto

Teto de gasto com IA por mês: da empresa (sem agente) e de cada agente.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| agente_id | uuid | não |  | sistema | Agente; vazio: o teto da empresa. |
| teto | integer | não |  | empresa | Centavos de dólar por mês; vazio: sem teto. |
| mudado_por | uuid | não |  | sistema | Quem mudou. |
| mudado_em | timestamp with time zone | sim | `now()` | sistema | Quando mudou. |

### times_de_vendas

O time de vendas de cada funil: o agente geral (o SDR) e, em especialistas_do_canal, os especialistas.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| funil_id | uuid | sim |  | sistema | O funil do time (um time por funil). |
| agente_geral_id | uuid | não |  | sistema | O agente geral (vazio: o funil usa o time do funil padrão, e o canal, o agente dele). |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi criado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | Última mudança. |

### transferencias_financeiras

Transferências entre duas contas da mesma moeda (M10-03). Não são receita nem despesa; a estornada fica, marcada.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da transferência. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa dona da transferência. Aponta para empresas.id. |
| conta_de_saida_id | uuid | sim |  | empresa | Conta de onde o dinheiro saiu. |
| conta_de_entrada_id | uuid | sim |  | empresa | Conta onde o dinheiro entrou. |
| valor_centavos | bigint | sim |  | sensivel | Valor transferido, em centavos. |
| moeda | text | sim |  | empresa | Moeda das duas contas. |
| feita_em | date | sim |  | empresa | Dia da transferência. |
| descricao | text | não |  | empresa | Para que foi (opcional). |
| feita_por | uuid | sim |  | sistema | Pessoa que registrou. |
| registrada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi registrada. |
| estornada_em | timestamp with time zone | não |  | sistema | Quando foi estornada. |
| estornada_por | uuid | não |  | sistema | Pessoa que estornou. |
| motivo_do_estorno | text | não |  | empresa | Por que foi estornada. |

### trechos_de_artigo

Os trechos dos artigos publicados da central (M11-06), que a busca pública e a dos agentes procuram. Rascunho não tem trecho.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do trecho. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do artigo). Aponta para empresas.id. |
| artigo_id | uuid | sim |  | sistema | Artigo de onde veio. |
| ordem | integer | sim |  | sistema | Posição do trecho no artigo. |
| secao | text | não |  | empresa | O título do artigo ou da seção em que o trecho está. |
| texto | text | sim |  | empresa | O texto do trecho. |
| busca | tsvector | sim | `(setweight(to_tsvector('portugues_sem_acento'::regconfig, COALESCE(secao, ''::text)), 'A'::"char") \|\| setweight(to_tsvector('portugues_sem_acento'::regconfig, texto), 'B'::"char"))` | sistema | As palavras do trecho para a busca (gerada pelo banco). |
| vetor | vector(384) | não |  | sistema | O significado do trecho (título, seção e texto) para a busca por significado. |
| vetor_modelo | text | não |  | sistema | O modelo que fez o vetor. |

### trechos_de_conhecimento

Os trechos de cada documento da base (cerca de 1.200 caracteres), que a consulta dos agentes procura.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do trecho. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma do documento). Aponta para empresas.id. |
| documento_id | uuid | sim |  | sistema | Documento de onde veio. |
| ordem | integer | sim |  | sistema | Posição do trecho no documento. |
| pagina | integer | não |  | sistema | Página do PDF (nos outros, vazio). |
| secao | text | não |  | empresa | Título da seção em que o trecho está. |
| texto | text | sim |  | empresa | O texto do trecho. |
| busca | tsvector | sim | `(setweight(to_tsvector('portugues_sem_acento'::regconfig, COALESCE(secao, ''::text)), 'A'::"char") \|\| setweight(to_tsvector('portugues_sem_acento'::regconfig, texto), 'B'::"char"))` | sistema | As palavras do trecho para a busca (gerada pelo banco). |
| vetor | vector(384) | não |  | sistema | O significado do trecho (título, seção e texto) para a busca por significado. |
| vetor_modelo | text | não |  | sistema | O modelo que fez o vetor. |

### versoes_da_memoria

O texto anterior a cada mudança de uma memória, para o desfazer.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da versão. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa (a mesma da memória). Aponta para empresas.id. |
| memoria_id | uuid | sim |  | sistema | A memória. |
| texto | text | sim |  | pessoal | O texto antes da mudança. |
| valida_ate | date | não |  | empresa | A validade antes da mudança. |
| mudada_por | uuid | não |  | sistema | A pessoa que fez a mudança. |
| mudada_por_agente_id | uuid | não |  | sistema | O agente que fez a mudança. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a mudança aconteceu. |

### versoes_de_instrucoes

Versões das instruções de cada camada (empresa, projeto, agente). A mais nova vale; nada é apagado.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da versão (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| camada | text | sim |  | sistema | empresa, projeto ou agente. |
| projeto_id | uuid | não |  | sistema | Projeto (camada projeto). |
| agente_id | uuid | não |  | sistema | Agente (camada agente). |
| versao | integer | sim |  | sistema | Número da versão, a partir de 1. |
| texto | text | sim |  | empresa | As instruções (pode ser vazio). |
| autor_id | uuid | não |  | sistema | Quem salvou. |
| voltou_de | integer | não |  | sistema | A versão para a qual voltou, se foi uma volta. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi salva. |

### versoes_de_skills

Versões de cada skill: um rascunho no máximo; os agentes recebem a publicada mais nova.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| skill_id | uuid | sim |  | sistema | Skill. Chave primária. |
| versao | integer | sim |  | sistema | Número da versão, a partir de 1. Chave primária. |
| situacao | text | sim | `'rascunho'::text` | sistema | rascunho ou publicada. |
| descricao | text | sim |  | empresa | Quando usar a skill (o agente lê para decidir). |
| texto | text | sim |  | empresa | O SKILL.md (só texto). |
| autor_id | uuid | não |  | sistema | Quem escreveu a versão. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a versão foi criada. |
| publicada_em | timestamp with time zone | não |  | sistema | Quando foi publicada. |

### vinculos

Uma pessoa dentro de uma empresa, com perfil e situação. A mesma pessoa tem um vínculo por empresa, cada um com as próprias permissões.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do vínculo (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do vínculo. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Pessoa do vínculo. Aponta para pessoas.id. |
| perfil | text | sim |  | empresa | administrador, gestor_area ou funcionario. |
| area | text | não |  | empresa | Área da pessoa (ex.: comercial). O gestor cuida dela; o funcionário faz parte dela (a equipe); o administrador não tem. |
| situacao | text | sim | `'convidado'::text` | sistema | convidado: ainda não aceitou. ativo: trabalha na empresa. desligado: perdeu o acesso. |
| convidado_em | timestamp with time zone | sim | `now()` | sistema | Quando a pessoa foi convidada. |
| entrou_em | timestamp with time zone | não |  | sistema | Quando a pessoa aceitou o convite. |
| desligado_em | timestamp with time zone | não |  | sistema | Quando a pessoa foi desligada (ou o convite foi cancelado). |

### vinculos_do_telegram

A conta do Telegram de cada pessoa (uma de cada lado, na plataforma toda) e a empresa da conversa por lá (M5-01).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da conversa pelo Telegram (a pessoa precisa ter vínculo ativo nela). Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Pessoa dona da conta do Telegram. Aponta para pessoas.id. |
| telegram_id | bigint | sim |  | pessoal | Número da conta no Telegram. |
| chat_id | bigint | sim |  | pessoal | Número da conversa individual com o bot. |
| usuario | text | não |  | pessoal | O @usuário no Telegram, se houver. |
| nome | text | sim |  | pessoal | Nome que a pessoa usa no Telegram. |
| vinculado_em | timestamp with time zone | sim | `now()` | sistema | Quando a conta foi vinculada. |
| conversa_id | uuid | não |  | sistema | A conversa atual pelo Telegram (vazio: a próxima mensagem começa uma nova). |
| resumo_do_dia_em | date | não |  | sistema | O último dia, no fuso da pessoa, em que o resumo do dia foi pelo Telegram (ou foi pulado). |

### vinculos_do_whatsapp

O WhatsApp de cada pessoa da equipe, pelo número da empresa (M8-13) ou pelo número do Mago OS (M8-09).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da conversa pelo WhatsApp (a pessoa precisa ter vínculo ativo nela). Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | A pessoa. Aponta para pessoas.id. |
| numero | text | sim |  | pessoal | O WhatsApp da pessoa: só os dígitos, ou o endereço LID quando a Evolution esconde o telefone. |
| nome | text | sim |  | pessoal | O nome do perfil do WhatsApp. |
| conversa_id | uuid | não |  | sistema | A conversa atual com o coordenador. |
| ultima_mensagem_em | timestamp with time zone | não |  | sistema | A última mensagem da pessoa: abre a janela de 24 horas da Meta (pela Evolution não há janela). |
| resumo_do_dia_em | date | não |  | sistema | O último dia em que o resumo foi. |
| dia_dos_modelos | date | não |  | sistema | O dia da contagem dos modelos. |
| modelos_no_dia | integer | sim | `0` | sistema | Mensagens por modelo (pagas pela Nolask) mandadas no dia: no máximo 10. |
| vinculado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi vinculado. |
| canal_id | uuid | não |  | sistema | O número da empresa por onde a pessoa fala (M8-13). Nulo: o número do Mago OS. |

### visitantes_do_site

Visitantes do balão do site (M8-07): o navegador guarda o código; aqui fica só o resumo dele, por 30 dias.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (vai na conversa como "visitante:<id>"). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do canal. Aponta para empresas.id. |
| canal_id | uuid | sim |  | sistema | O balão onde o visitante entrou. |
| codigo_hash | text | sim |  | sensivel | Resumo (SHA-256) do código do visitante. |
| prova_hash | text | sim |  | sistema | Resumo da prova de trabalho usada ao entrar (cada prova vale uma vez). |
| contato_id | uuid | não |  | sistema | O contato do visitante, depois da primeira mensagem. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando entrou. |
| visto_em | timestamp with time zone | sim | `now()` | sistema | A última vez que o balão dele falou com o Mago OS. |
| vence_em | timestamp with time zone | sim | `(now() + '30 days'::interval)` | sistema | Até quando o código vale (30 dias, renovado a cada uso). |

### visoes_de_contatos

Visões da lista de contatos salvas por cada pessoa (só dela).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Dona da visão. |
| nome | text | sim |  | empresa | Nome da visão. |
| filtro | jsonb | sim |  | empresa | Os filtros (FiltroDeContatos do contrato). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi salva. |

### visoes_de_conversas

Visões da caixa de conversas salvas por cada pessoa (só dela).

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Dona da visão. |
| nome | text | sim |  | empresa | Nome da visão. |
| filtro | jsonb | sim |  | empresa | Os filtros (FiltroDeConversas do contrato). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando foi salva. |

### visoes_salvas

Visões das tarefas salvas por cada pessoa (filtros, tipo e agrupamento). Só a dona vê.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da visão (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa da visão. Aponta para empresas.id. |
| pessoa_id | uuid | sim |  | sistema | Pessoa dona da visão. |
| nome | text | sim |  | pessoal | Nome que a pessoa deu à visão. |
| tipo | text | sim |  | pessoal | lista, kanban ou calendario. |
| filtro | jsonb | sim | `'{}'::jsonb` | pessoal | Filtros das tarefas (contrato FiltroDeTarefas). |
| agrupar_por | text | não |  | pessoal | Como a lista agrupa as tarefas. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a visão foi salva. |

### webhooks

Webhooks de saída da empresa (M7-03): para onde os avisos vão e quais eventos.

Isolamento por empresa (Row Level Security): ligado e forçado.

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador. Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do webhook. Aponta para empresas.id. |
| nome | text | sim |  | empresa | Para que serve (ex.: n8n da 4xpert). |
| url | text | sim |  | sensivel | Endereço https que recebe os avisos (pode levar um código na URL). |
| eventos | text[] | sim |  | empresa | Os eventos escolhidos. |
| situacao | text | sim | `'ligado'::text` | sistema | ligado ou desligado. |
| desligado_porque | text | não |  | sistema | manual (alguém desligou) ou falhas (3 dias sem entregar). |
| segredo_cifrado | bytea | sim |  | sensivel | O segredo que assina os avisos, cifrado pelo cofre da empresa. |
| final_do_segredo | text | sim |  | sistema | Os 4 últimos caracteres do segredo, para reconhecer na tela. |
| falhando_desde | timestamp with time zone | não |  | sistema | Desde quando as entregas falham sem nenhum acerto no meio. |
| ultima_entrega_em | timestamp with time zone | não |  | sistema | A última entrega certa. |
| criado_por | uuid | sim |  | sistema | Quem cadastrou. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando foi cadastrado. |
| atualizado_em | timestamp with time zone | sim | `now()` | sistema | A última mudança. |
| agente_id | uuid | não |  | sistema | No aviso imediato de um agente externo (M7-04): o agente. Nulo: webhook da empresa. |

### auditoria.correntes

Ponta de cada corrente: a última posição e a última impressão digital.

Isolamento por empresa (Row Level Security): esquema auditoria (só as funções de gravação mexem).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| corrente | uuid | sim |  | sistema | Empresa da corrente (zeros para a plataforma). Chave primária. |
| ultima_sequencia | bigint | sim | `0` | sistema | Posição do último evento gravado. |
| ultimo_hash | text | não |  | sistema | Impressão digital do último evento gravado. |

### auditoria.eventos

Eventos de auditoria, encadeados por empresa (contrato EventoAuditoria). Só acrescenta.

Isolamento por empresa (Row Level Security): ligado e forçado (cada empresa lê só os próprios eventos; só acrescenta).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim |  | sistema | Identificador do evento. Chave primária. |
| empresa_id | uuid | não |  | sistema | Empresa do evento (nula: evento da plataforma). Aponta para empresas.id. |
| corrente | uuid | não | `auditoria.corrente_de(empresa_id)` | sistema | Corrente do evento (a empresa, ou zeros para a plataforma). |
| sequencia | bigint | sim |  | sistema | Posição na corrente, começando em 1. |
| ator | jsonb | sim |  | pessoal | Quem fez: pessoa, agente ou sistema. |
| acao | text | sim |  | sistema | Ação no formato assunto.verbo (ex.: acesso.entrou). |
| alvo | jsonb | não |  | sistema | Item afetado (tipo e identificador). |
| origem | jsonb | sim |  | pessoal | De onde: canal, IP e aparelho. |
| ocorrido_em | timestamp with time zone | sim |  | sistema | Quando aconteceu. |
| rastreio | text | não |  | sistema | Número de rastreio do pedido. |
| detalhes | jsonb | sim | `'{}'::jsonb` | pessoal | Informações extras da ação. Nunca senha, token, código ou dado sensível. |
| hash_anterior | text | não |  | sistema | Impressão digital do evento anterior da corrente. |
| hash | text | sim |  | sistema | Impressão digital (SHA-256) deste evento. |
| copiado_em | timestamp with time zone | não |  | sistema | Quando o evento foi para a cópia travada no Backblaze. |

### acesso.aparelhos

Aparelhos que cada pessoa já usou para entrar, reconhecidos por uma etiqueta guardada num cookie do aparelho.

Isolamento por empresa (Row Level Security): fora das empresas (esquema acesso, só o papel mago_acesso mexe).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do aparelho (UUID v7). Chave primária. |
| pessoa_id | uuid | sim |  | sistema | Pessoa que usa o aparelho. Aponta para pessoas.id. |
| etiqueta | text | sim |  | sistema | Impressão digital (SHA-256) da etiqueta do aparelho. A etiqueta em si só existe no cookie. |
| nome | text | sim |  | pessoal | Nome legível do aparelho (ex.: Chrome no Mac). |
| primeiro_acesso | timestamp with time zone | sim | `now()` | sistema | Primeira vez que a pessoa entrou por este aparelho. |
| ultimo_acesso | timestamp with time zone | sim | `now()` | sistema | Última vez que a pessoa entrou por este aparelho. |

### acesso.avisos

Avisos de segurança para a própria pessoa, como um acesso por aparelho novo.

Isolamento por empresa (Row Level Security): fora das empresas (esquema acesso, só o papel mago_acesso mexe).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do aviso (UUID v7). Chave primária. |
| pessoa_id | uuid | sim |  | sistema | Pessoa avisada. Aponta para pessoas.id. |
| tipo | text | sim |  | sistema | Tipo do aviso: aparelho_novo. |
| aparelho_id | uuid | não |  | sistema | Aparelho do acesso avisado. Aponta para acesso.aparelhos.id. |
| aparelho_nome | text | sim |  | pessoal | Nome do aparelho no momento do aviso. |
| ip | text | não |  | pessoal | IP do acesso avisado. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o acesso aconteceu. |
| respondido_em | timestamp with time zone | não |  | sistema | Quando a pessoa respondeu ao aviso. |
| resposta | text | não |  | sistema | foi_eu ou nao_fui_eu (este desconecta o aparelho). |

### acesso.convites

Convites para entrar numa empresa. O link vale 7 dias e funciona uma vez só.

Isolamento por empresa (Row Level Security): fora das empresas (esquema acesso, só o papel mago_acesso mexe).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do convite (UUID v7). Chave primária. |
| empresa_id | uuid | sim |  | sistema | Empresa do convite. Aponta para empresas.id. |
| vinculo_id | uuid | sim |  | sistema | Vínculo criado pelo convite (fica "convidado" até aceitar). Aponta para vinculos.id. |
| pessoa_id | uuid | sim |  | sistema | Pessoa convidada. Aponta para pessoas.id. |
| codigo | text | sim |  | sensivel | Impressão digital (SHA-256) do código do link. O código em si só existe no e-mail. |
| convidado_por | uuid | sim |  | sistema | Quem convidou. Aponta para pessoas.id. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o convite foi enviado. |
| expira_em | timestamp with time zone | sim |  | sistema | Até quando o link vale. |
| usado_em | timestamp with time zone | não |  | sistema | Quando o convite foi aceito. |
| cancelado_em | timestamp with time zone | não |  | sistema | Quando o convite foi cancelado ou trocado por um novo. |

### acesso.convites_de_empresa

Convites do Dono para alguém criar uma conta nova no Mago OS. O link vale 7 dias e funciona uma vez só.

Isolamento por empresa (Row Level Security): fora das empresas (esquema acesso, só o papel mago_acesso mexe).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do convite (UUID v7). Chave primária. |
| nome | text | sim |  | pessoal | Nome do responsável pela conta nova. |
| email | text | sim |  | pessoal | E-mail do responsável (vira o login dele). |
| codigo | text | sim |  | sensivel | Impressão digital (SHA-256) do código do link. O código em si só existe no e-mail. |
| convidado_por | uuid | sim |  | sistema | Quem convidou (o Dono). Aponta para pessoas.id. |
| criado_em | timestamp with time zone | sim | `now()` | sistema | Quando o convite foi enviado. |
| expira_em | timestamp with time zone | sim |  | sistema | Até quando o link vale. |
| usado_em | timestamp with time zone | não |  | sistema | Quando a conta foi criada pelo link. |
| cancelado_em | timestamp with time zone | não |  | sistema | Quando o convite foi cancelado ou trocado por um novo. |
| empresa_id | uuid | não |  | sistema | Conta criada pelo convite. Aponta para empresas.id. |

### acesso.credenciais

Formas de entrar de cada pessoa: senha (provedor "credential") e, a partir do M1-04, Google.

Isolamento por empresa (Row Level Security): fora das empresas (esquema acesso, só o papel mago_acesso mexe).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da credencial (UUID v7). Chave primária. |
| pessoa_id | uuid | sim |  | sistema | Pessoa dona da credencial. Aponta para pessoas.id. |
| provedor | text | sim |  | sistema | credential (e-mail e senha) ou o nome do provedor, como google. |
| conta_no_provedor | text | sim |  | pessoal | Identificador da pessoa no provedor. |
| senha | text | não |  | sensivel | Senha embaralhada sem volta (scrypt). Nunca a senha em si. |
| token_acesso | text | não |  | sensivel | Token de acesso do provedor externo, quando houver. |
| token_renovacao | text | não |  | sensivel | Token de renovação do provedor externo, quando houver. |
| token_id | text | não |  | sensivel | Token de identidade do provedor externo, quando houver. |
| token_acesso_expira_em | timestamp with time zone | não |  | sistema | Quando o token de acesso expira. |
| token_renovacao_expira_em | timestamp with time zone | não |  | sistema | Quando o token de renovação expira. |
| escopo | text | não |  | sistema | Permissões pedidas ao provedor externo. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a credencial foi criada. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última alteração da credencial. |

### acesso.dois_fatores

App autenticador de cada pessoa: segredo e códigos de recuperação, criptografados.

Isolamento por empresa (Row Level Security): fora das empresas (esquema acesso, só o papel mago_acesso mexe).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (UUID v7). Chave primária. |
| pessoa_id | uuid | sim |  | sistema | Pessoa dona do app autenticador. Aponta para pessoas.id. |
| segredo | text | sim |  | sensivel | Segredo do app autenticador, criptografado com o segredo do login. |
| codigos_recuperacao | text | sim |  | sensivel | Os 10 códigos de recuperação de uso único, criptografados. |
| verificado | boolean | sim | `false` | sistema | Se a pessoa já confirmou o app com um código (antes disso, o 2FA não vale). |
| falhas | integer | sim | `0` | sistema | Códigos errados seguidos. |
| travado_ate | timestamp with time zone | não |  | sistema | Até quando os códigos ficam travados depois de muitos erros. |

### acesso.limites

Contagem de pedidos por endereço de internet, para limitar tentativas por minuto.

Isolamento por empresa (Row Level Security): fora das empresas (esquema acesso, só o papel mago_acesso mexe).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da contagem. Chave primária. |
| chave | text | sim |  | pessoal | IP e caminho pedido. |
| pedidos | integer | sim |  | sistema | Quantos pedidos dentro da janela atual. |
| ultimo_pedido | bigint | sim |  | sistema | Hora do último pedido, em milissegundos. |

### acesso.passkeys

Passkeys de cada pessoa (Face ID, Touch ID, digital, chave física). Só a parte pública da chave fica aqui.

Isolamento por empresa (Row Level Security): fora das empresas (esquema acesso, só o papel mago_acesso mexe).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador (UUID v7). Chave primária. |
| pessoa_id | uuid | sim |  | sistema | Pessoa dona da passkey. Aponta para pessoas.id. |
| nome | text | não |  | pessoal | Nome dado à passkey (ex.: MacBook do Sandro). |
| chave_publica | text | sim |  | sistema | Chave pública da passkey: confere a assinatura, não serve para entrar. |
| credencial_id | text | sim |  | sistema | Identificador da passkey no aparelho. |
| contador | integer | sim | `0` | sistema | Contador de uso, que ajuda a perceber uma passkey copiada. |
| tipo_aparelho | text | sim |  | sistema | singleDevice (só neste aparelho) ou multiDevice (sincronizada). |
| copia_na_nuvem | boolean | sim | `false` | sistema | Se a passkey tem cópia sincronizada (iCloud, Google). |
| transportes | text | não |  | sistema | Como o aparelho se conecta (interno, USB, NFC, Bluetooth). |
| aaguid | text | não |  | sistema | Modelo do autenticador (não identifica a pessoa nem o aparelho). |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a passkey foi cadastrada. |

### acesso.regras_da_plataforma

Regras de segurança da plataforma inteira (uma linha só), decididas pelo Dono da plataforma. As empresas só podem apertar, nunca afrouxar.

Isolamento por empresa (Row Level Security): fora das empresas (esquema acesso, só o papel mago_acesso mexe).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| unica | boolean | sim | `true` | sistema | Garante que exista uma linha só. Chave primária. |
| exigir_passkey_administradores | boolean | sim | `false` | sistema | Se administradores e o Dono da plataforma só confirmam com passkey (o código do app deixa de valer sozinho). |
| empresa_do_suporte_id | uuid | não |  | sistema | A empresa que atende o suporte da plataforma (vazio: o "Falar com o suporte" fica desligado). Aponta para empresas.id. |

### acesso.sessoes

Aparelhos conectados. Cada linha é uma sessão aberta; apagar a linha desconecta o aparelho na hora.

Isolamento por empresa (Row Level Security): fora das empresas (esquema acesso, só o papel mago_acesso mexe).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador da sessão (UUID v7). Chave primária. |
| pessoa_id | uuid | sim |  | sistema | Pessoa da sessão. Aponta para pessoas.id. |
| empresa_id | uuid | não |  | sistema | Empresa ativa nesta sessão (nula enquanto a pessoa não escolhe). Aponta para empresas.id. |
| token | text | sim |  | sensivel | Token da sessão, que vai assinado no cookie. |
| ip | text | não |  | pessoal | IP de onde a sessão foi aberta. |
| navegador | text | não |  | pessoal | Navegador e sistema do aparelho (user agent). |
| expira_em | timestamp with time zone | sim |  | sistema | Quando a sessão deixa de valer. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando a pessoa entrou. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última renovação da sessão. |
| dois_fatores_em | timestamp with time zone | não |  | sistema | Última vez que esta sessão passou pelo segundo fator (código, código de recuperação ou passkey). |
| dois_fatores_metodo | text | não |  | sistema | Como a sessão passou pelo segundo fator: passkey, app, recuperacao (código de recuperação) ou aparelho (confiável). |
| aparelho_id | uuid | não |  | sistema | Aparelho de onde a sessão foi aberta. Aponta para acesso.aparelhos.id. |
| ultimo_uso_em | timestamp with time zone | sim | `now()` | sistema | Último uso da sessão (atualizado no máximo a cada 5 minutos). |

### acesso.travas

Senhas erradas seguidas por e-mail. Na quinta seguida, o e-mail trava por 15 minutos. Vale também para e-mails sem conta, para não revelar quais existem.

Isolamento por empresa (Row Level Security): fora das empresas (esquema acesso, só o papel mago_acesso mexe).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| email | text | sim |  | pessoal | E-mail tentado, em minúsculas. Chave primária. |
| falhas | integer | sim | `0` | sistema | Senhas erradas seguidas desde o último acerto. |
| ultima_falha | timestamp with time zone | sim | `now()` | sistema | Quando foi a última senha errada. |
| travada_ate | timestamp with time zone | não |  | sistema | Até quando o e-mail fica travado, se estiver. |

### acesso.verificacoes

Links de uso único (recuperar senha, confirmar e-mail), cada um com validade curta.

Isolamento por empresa (Row Level Security): fora das empresas (esquema acesso, só o papel mago_acesso mexe).

| Coluna | Tipo | Obrigatória | Padrão | Marca | Descrição |
| --- | --- | --- | --- | --- | --- |
| id | uuid | sim | `uuidv7()` | sistema | Identificador do link (UUID v7). Chave primária. |
| identificador | text | sim |  | sensivel | Código do link, que só existe no e-mail enviado. |
| valor | text | sim |  | sistema | A quem o link se refere (identificador da pessoa). |
| expira_em | timestamp with time zone | sim |  | sistema | Até quando o link vale. |
| criada_em | timestamp with time zone | sim | `now()` | sistema | Quando o link foi criado. |
| atualizada_em | timestamp with time zone | sim | `now()` | sistema | Última alteração do link. |
