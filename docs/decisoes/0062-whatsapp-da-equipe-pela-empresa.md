# 0062 WhatsApp da equipe pelo número da própria empresa

- **Data:** 29/11/2026
- **Situação:** aceita (aprovada pelo Sandro no chat em 29/11/2026, com os pontos como propostos)
- **Tarefa:** M8-13

## Contexto

Na M8-09 ([decisão 0059](0059-whatsapp-da-plataforma.md)), a equipe de todas as empresas recebe avisos, aprovações e a conversa com o coordenador pelo número oficial do Mago OS. A Nolask paga os modelos fora da janela de 24 horas. Em 29/11/2026, o Sandro decidiu mudar:

- cada empresa usa o próprio número de WhatsApp (pela Evolution ou, depois da M8-10, oficial da Meta) também para a equipe;
- o custo e o controle ficam com a empresa;
- o número do Mago OS fica só para a Nolask, que usa o Mago OS como empresa, com clientes e funcionários.

Escolhas já aprovadas no chat:

1. Só um número de equipe por empresa, que pode ser o mesmo dos clientes.
2. Empresa sem número de equipe recebe os avisos só pelo app, pelo push e pelo Telegram. O número do Mago OS não é reserva.
3. Pela Evolution, a aprovação vai por enquete ("Aprovar" e "Recusar"), com a resposta numerada (1 ou 2) como reserva, e depois o código do autenticador. Pela Meta, continuam os botões.
4. A M8-12 (contagem das mensagens pagas por empresa) não é feita: só a Nolask usa o número pago. A branch fica guardada.

## Decisão

### 1. A finalidade de cada número (pede o seu olho)

- Cada número de WhatsApp em Canais ganha a **finalidade**, que o administrador escolhe:
  - **Clientes:** o padrão, como hoje;
  - **Equipe:** avisos, aprovações e coordenador, sem caixa de clientes;
  - **Clientes e equipe:** os dois no mesmo número.
- Só um número por empresa pode ter a finalidade Equipe ou Clientes e equipe. O banco garante isso.
- Trocar o número da equipe desfaz os vínculos do número antigo. Os funcionários são avisados no app e vinculam de novo pelo número novo.

### 2. O vínculo passa a ser com o número da empresa (mexe no banco e no isolamento)

- `vinculos_do_whatsapp` e `codigos_do_whatsapp` ganham o canal (o número da empresa).
- Hoje o celular é de uma pessoa só na plataforma toda. Passa a ser único **por número da empresa**: a Joana pode estar vinculada na 4xpert e em outra empresa, cada uma pelo número dela.
- Continua um vínculo por pessoa **por empresa**.
- A regra de isolamento continua a mesma: a empresa vê só os vínculos dela, e a pessoa vê só os próprios.
- Meu perfil › WhatsApp mostra o número da equipe da empresa ativa e gera o link com o código. Sem número de equipe, mostra: "A empresa ainda não tem um número de WhatsApp para a equipe. Os avisos chegam pelo app, pelo push e pelo Telegram."

### 3. Separar funcionário e cliente num mesmo número

Quando chega mensagem num número com a finalidade de equipe:

- **O celular está vinculado à equipe nesse número:** vai para a equipe (comandos, coordenador, aprovações). Não abre conversa de cliente nem gera evento de webhook de conversa.
- **A mensagem é só um código de vínculo** (o formato do código): tenta vincular e não vira conversa de cliente. Código errado conta para a trava, como hoje.
- **Qualquer outro caso:**
  - no número "Clientes e equipe", vai para a caixa como cliente, como hoje;
  - no número só de "Equipe", recebe a resposta fixa "Este número é só para a equipe da empresa." e nada é gravado.

### 4. O envio pela Evolution

- **Sem janela de 24 horas:** pela Evolution, avisos, aprovações e o resumo do dia saem sempre como texto, sem modelo e sem custo da Meta.
- **Aprovação:** vai como enquete com "Aprovar" e "Recusar", mais a frase "ou responda 1 para aprovar, 2 para recusar". O voto da enquete chega decifrado pela Evolution 2.3.8 (conferido no código dela: `pollUpdateMessage.vote.selectedOptions`). Antes do merge, confiro com um número conectado no teste.
- **Ritmo de envio:** as mensagens da equipe usam o mesmo ritmo por número que as mensagens aos clientes, para não ir rápido demais.
- **Número desconectado:** os avisos ficam no app, no push e no Telegram, e o administrador já é avisado de que o número caiu (M8-02).

### 5. O número do Mago OS fica só para a Nolask (pede o seu olho)

- Até a M8-10, o número oficial do Mago OS (Meta) continua funcionando como hoje, mas só para **uma empresa**, a da Nolask.
- A empresa é escolhida por um segredo novo, `MAGO_META_EMPRESA`, com o id da empresa no Infisical. Sem ele, o número do Mago OS não vincula ninguém.
- Na M8-10, ele vira um canal oficial comum da Nolask, como o de qualquer cliente.
- Os vínculos que existem hoje com o número do Mago OS, em outras empresas, são desfeitos na migração, com o aviso `whatsapp_desvinculado`. No teste é só o seu, na Empresa B. Na produção não há nenhum.

### 6. O que não muda

- O Telegram, as preferências de aviso por tipo e os comandos (nova, tarefas, empresa, sair, ajuda) continuam iguais.
- O comando `empresa` passa a trocar só entre as empresas cujo número de equipe é aquele mesmo número. Na prática, com um número por empresa, ele só lista a própria empresa, e por isso some da ajuda quando não há outra.
- As aprovações continuam pedindo o código do autenticador e valendo uma vez só.

## Ajustes ao construir (29/11/2026)

- **Ritmo de envio:** as mensagens da equipe pela Evolution saem direto pelo cliente da Evolution, e não pela fila de envio das mensagens aos clientes. São respostas a quem escreveu e avisos de pouco volume. A trava de mensagens por minuto por celular continua valendo.
- **O código vale só no número para onde foi gerado:** mandado ao número do Mago OS, um código do número da empresa responde "Esse código não vale" (e vice-versa).
- **O número da pessoa é guardado só com os dígitos** (sem o +), ou como `lid:...` quando a Evolution esconde o telefone (o envio volta ao endereço LID).
- **A aprovação pela Evolution é só por texto (mudança de 29/11/2026, escolhida pelo Sandro no teste do marco):** o pedido termina com "Responda 1 para aprovar ou 2 para recusar.", sem enquete. No teste, o voto na enquete não chegou: a Evolution só decifra o voto se guardar as mensagens no banco dela (`DATABASE_SAVE_DATA_NEW_MESSAGE`), o que fica desligado de propósito, para as conversas dos clientes não ficarem copiadas fora do isolamento do Mago OS. O "1" ou "2" vale para o pedido mais recente ainda aberto, e não vale enquanto um toque espera o código ou o motivo. O voto de uma enquete antiga, de alguém da equipe, recebe "Para decidir, responda 1 para aprovar ou 2 para recusar.".
- **O lembrete de prazo passou a ser o modelo `lembrete_de_tarefa_v3`:** a Meta reclassificou o `_v2` como Marketing. O Sandro criou o `_v3` em 29/11/2026 ("Olá, {{1}}. A tarefa "{{2}}", atribuída a você no Mago OS, vence hoje. Abra o Mago OS para ver os detalhes.").

## O que foi descartado

- **Vários números de equipe por empresa:** complica o vínculo, por onde sai cada aviso e as aprovações, sem ganho hoje. Dá para abrir depois sem refazer nada.
- **O número do Mago OS como reserva para quem não tem número:** traria de volta o custo da Nolask.
- **Botões pela Evolution:** o WhatsApp não mostra direito botões mandados por conexão não oficial, e isso aumenta o risco de bloqueio.

## Consequências

- **Banco:** migração 0063.
  - `canais_de_contato.finalidade`, com o índice único parcial por empresa.
  - `vinculos_do_whatsapp.canal_id` e `codigos_do_whatsapp.canal_id`, que podem ser nulos para o número do Mago OS.
  - As restrições de unicidade passam a ser por canal e por empresa.
  - As funções `reconhecer_whatsapp()` e `vincular_whatsapp()` passam a receber o canal.
  - Os vínculos de outras empresas com o número do Mago OS são desfeitos.
  - Explicado em `docs/banco/decisoes.md`, seção 66. Precisa da sua aprovação, porque mexe no isolamento.
- **Contratos:**
  - `FinalidadeDoCanal` no canal e no `PedidoDeEditarCanal`;
  - `SituacaoDoWhatsapp` com o número da equipe da empresa;
  - a resposta fixa do número só de equipe.
- **Núcleo:** o tratamento da equipe da M8-09 passa a receber a mensagem de dois lugares: da Meta (número do Mago OS) e da Evolution (número da empresa). O "carteiro" ganha a versão Evolution (texto e enquete).
- **Telas:** a finalidade em Canais, e Meu perfil › WhatsApp com o número da empresa.
- **Testes:** a separação funcionário e cliente, o código no número da empresa, a enquete e a resposta 1 ou 2, a finalidade única por empresa, o número só de equipe, o número do Mago OS só para a empresa escolhida, e o vazamento entre empresas.
- **Documentação:** o manual `docs/operacao/whatsapp-da-plataforma.md` e a spec do M8, com a M8-13 nova e a M8-12 não feita.
