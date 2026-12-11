# 0093 Arquivos pelo WhatsApp da equipe

- **Data:** 11/12/2026
- **Situação:** proposta (aguarda o "ok" do Sandro no PR: muda o contrato da mensagem da Meta e as respostas fixas)
- **Tarefa:** M10-10, cartão #341

## Contexto

O WhatsApp da equipe (M8-09, decisão 0059; M8-13, decisão 0062) só entendia texto: foto, documento e áudio recebiam
"Por aqui, por enquanto, só texto". A caixa única de arquivos recebidos (M10-09, decisão 0092) deixou pronto o caminho
para guardar o arquivo de qualquer canal por 24 horas. Faltava receber a foto e o documento nos dois caminhos: o
número do Mago OS (a API oficial da Meta) e o número de equipe da empresa (a Evolution).

Na Meta, a mensagem traz só o id da mídia. Com ele, a API devolve um endereço que vence em 5 minutos e que só baixa
com o token. Na Evolution, que não guarda as mensagens no banco dela (decisão 0053), o arquivo é pedido com a mensagem
como chegou no aviso.

## Decisão

1. **Entram foto e documento**, nos dois caminhos. Áudio, vídeo, figurinha e o resto continuam recusados, com a
   resposta nova "Por aqui entendo texto, fotos e documentos. Esse tipo de mensagem ainda não."
2. **Baixar na hora, dentro da mesma mensagem:** pela Meta, o Mago OS pede o endereço pelo id (com o
   `phone_number_id`, para a Meta conferir que a mídia é deste número) e baixa logo em seguida, com o token. O token só
   vai para um endereço `https`, e o erro registrado leva o código, nunca o token. Pela Evolution, o arquivo vem pelo
   cliente da Evolution que a caixa de clientes já usa.
3. **Limites conferidos antes de baixar, quando dá:** o documento com nome ou tipo de programa é recusado sem baixar;
   acima de 25 MB (pelo tamanho que a Meta informa, pelo tamanho declarado do download ou durante a leitura) o Mago OS
   para de ler. O resto (arquivo vazio, o tipo de programa que só aparece depois) é conferido de novo pela caixa.
4. **Guardar na caixa única** (`guardarArquivoRecebido`, canal `whatsapp`), no depósito da empresa, por 24 horas, e
   passar ao coordenador a legenda com os dados do arquivo (nome, tipo, tamanho e id, nunca o conteúdo), como no
   Telegram. Daí em diante valem as regras da decisão 0092: só quem mandou usa, um uso por arquivo, antivírus e tipo
   real no uso (anexo da tarefa ou comprovante de reembolso).
5. **Nome e tipo:** o tipo vem da mensagem (sem os parâmetros) e, sem ele, do provedor. A foto ganha o nome com a data
   e a hora (`foto-AAAAMMDD-HHMMSS.jpg`, com a extensão do tipo), como no Telegram; o documento fica com o nome que
   veio, sem caminho nem caracteres estranhos.
6. **Avisos claros, na hora:** a resposta sai enquanto a janela de 24 horas está aberta (a própria mensagem da pessoa
   a abriu): tipo não aceito, acima de 25 MB, "Não consegui receber o arquivo. Mande de novo, por favor." quando o
   provedor não entrega, e "Receber arquivos pelo WhatsApp ainda não está ligado neste ambiente." sem depósito. Com o
   agente ainda respondendo, o arquivo espera e a pessoa recebe a mesma resposta do Telegram ("Recebi ... Ele fica
   esperando por 24 horas").
7. **Só para quem é da equipe:** antes de baixar, valem o vínculo, as travas por minuto e a permissão de conversar com
   os agentes. Número sem vínculo recebe a resposta fixa, e nada é baixado. No número de clientes e equipe, a foto de
   um cliente continua indo para a caixa de clientes (M8-03), sem passar pela caixa de arquivos da equipe.

## Alternativas descartadas

- **Guardar só o id da mídia, como no Telegram, e baixar no uso:** o endereço da Meta vence em minutos e a Evolution
  não guarda a mensagem; o arquivo se perderia antes de o agente usar.
- **Aceitar também áudio e vídeo:** a spec pede foto e documento; o áudio da equipe tem outra conversa (transcrição) e
  fica para quando for pedido.
- **Conferir o hash que a Meta manda:** o formato do hash não é o mesmo em todo lugar da documentação, e o antivírus e o
  tipo real já são conferidos no uso.

## Consequências

- O contrato `MensagemDaMeta` ganhou `image` e `document` (id, tipo, legenda e nome), e `RESPOSTAS_DO_WHATSAPP` mudou
  `soTexto` e ganhou `arquivoNaoChegou` e `arquivosDesligados`.
- O carteiro da Meta ganhou `baixarMidia` (e o falso, as `midias`); o aviso da Evolution para a equipe passa também os
  dados do arquivo.
- As recusas da caixa (`RECUSAS_DA_CAIXA`) têm um lugar só, usado pela caixa e pelo WhatsApp.
- Nada mudou no banco: a caixa da M10-09 já aceitava o canal `whatsapp`.
