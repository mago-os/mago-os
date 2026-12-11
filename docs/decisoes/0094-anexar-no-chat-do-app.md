# 0094 Botão de anexar no chat do app

- **Data:** 11/12/2026
- **Situação:** proposta (aguarda o "ok" do Sandro no PR: muda o contrato da mensagem da conversa)
- **Tarefa:** M10-11, cartão #340

## Contexto

Quem não usa o Telegram nem o WhatsApp não tinha como mandar um arquivo ao agente: o chat do app (M4-02) só aceitava
texto. A caixa única de arquivos recebidos (M10-09, decisão 0092) já aceitava o canal `app`, e as ferramentas dos
agentes (`pedir_reembolso`, `anexar_arquivo`) já usavam o arquivo de qualquer canal. Faltavam a rota e o botão.

## Decisão

1. **A mesma rota da mensagem:** `POST /conversas/mensagens` aceita um `arquivo` opcional (nome, tipo e o conteúdo em
   base64, até 25 MB; a rota aceita até 36 MB, como o pedido de reembolso). Com o arquivo, o texto é opcional; sem os
   dois, o pedido é recusado. Um arquivo por mensagem.
2. **As mesmas conferências da caixa:** vazio, acima de 25 MB e tipo que roda programa são recusados antes de guardar
   (400, com a mesma frase dos outros canais); o antivírus e o tipo real são conferidos no uso, como na decisão 0092. A
   tela confere o tamanho e a extensão antes de ler o arquivo, e a API confere de novo.
3. **Tudo ou nada:** o arquivo é gravado no depósito e registrado na caixa (canal `app`) na mesma transação da
   mensagem. Se a mensagem não for aceita (agente ocupado, pausado ou parado, conversa que não existe), o registro
   volta e o arquivo sai do depósito. No app a pessoa vê o erro na hora e o arquivo continua na tela para mandar de
   novo; por isso, diferente do Telegram e do WhatsApp, o arquivo não fica esperando escondido.
4. **O agente usa como nos outros canais:** recebe a legenda e os dados do arquivo (nome, tipo, tamanho e id, nunca o
   conteúdo), com "pelo chat do app". Daí valem as regras da decisão 0092: só quem mandou usa, um uso por arquivo, e o
   anexo feito dele conta como do painel.
5. **Na tela:** o botão de clipe escolhe o arquivo (no computador e no celular) e, no celular, o botão da câmera tira a
   foto. Antes de enviar aparecem a prévia (imagem) ou o ícone, com o nome e o tamanho, e o X para tirar. Na conversa,
   a mensagem mostra a legenda e o arquivo (nome e tamanho), sem os dados para o agente; isso vale também para os
   arquivos que chegaram pelo Telegram e pelo WhatsApp e aparecem no app.
6. **O título da conversa nova** é a legenda ou, sem ela, o nome do arquivo; nunca os dados para o agente.
7. **Sem depósito** (fora do Mac, com os anexos desligados), a rota responde que os arquivos não estão ligados (503).

## Alternativas descartadas

- **Uma rota de envio do arquivo e depois a mensagem com o id:** dois passos, e um arquivo enviado sem a mensagem
  ficaria perdido no depósito. O pedido de reembolso e a base de conhecimento já mandam o arquivo em base64 no JSON.
- **Envio em partes (multipart):** a API inteira fala JSON, conferido pelo contrato; o base64 custa um terço a mais,
  mas mantém um contrato só.
- **Deixar o arquivo esperando quando o agente está ocupado, como no Telegram:** lá a pessoa não tem como reenviar
  com facilidade; no app ela vê o erro e reenvia, sem arquivo escondido na caixa.

## Consequências

- O contrato `PedidoDeMensagem` ganhou `arquivo` e o texto ficou opcional (`conferirPedidoDeMensagem` exige um dos
  dois). O contrato dos arquivos recebidos ganhou `arquivoNoTextoDaMensagem`, que a tela usa para mostrar o arquivo à
  parte.
- A caixa (`nucleo/src/anexos/caixa.ts`) passou a ter `prepararArquivoRecebido` (confere e grava no depósito) e
  `registrarArquivoRecebido` (registra na transação de quem chamou); `guardarArquivoRecebido` usa os dois.
- A rota da conversa recebe o depósito dos anexos. Nada mudou no banco.
