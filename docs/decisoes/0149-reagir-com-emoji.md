# 0149 Reagir com emoji a uma mensagem do cliente

- **Data:** 29/12/2026
- **Situação:** proposta (pedido do Sandro em 29/12/2026; vale com o "pode" dele no PR)
- **Completa:** a [0053](0053-mensagens-pela-evolution.md) (a reação era ignorada) e a [0054](0054-caixa-unica.md)

## Contexto

Uma conversa do teste ficou em "Esperando a equipe" porque a última mensagem era do cliente, uma despedida ("Beleza,
vou te mandar um oi por lá"). Não havia o que escrever, e a única saída era resolver a conversa. O Sandro perguntou se
dava para responder a uma mensagem com um emoji, como no WhatsApp. Na mesma conversa, o quadro laranja da passagem
continuava no alto, dias depois de a equipe já ter respondido.

## Decisão

1. **A equipe reage a uma mensagem do cliente** pela caixa, com um de nove emojis (👍 ❤️ 😂 😮 😢 🙏 👏 🎉 ✅). Tocar no
   mesmo emoji tira a reação. Só nos canais de WhatsApp, com o número conectado, e para quem pode responder.
2. **Reagir à última mensagem do cliente conta como resposta:** a conversa passa a "Esperando o cliente". Tirar a reação
   desfaz. Numa mensagem mais antiga nada muda, porque a última continua sem resposta.
3. **"Devolver ao agente" respeita a reação:** com a última mensagem já reagida, o agente não é chamado para responder.
4. **A reação do cliente aparece na nossa mensagem,** sem virar mensagem, sem aviso e sem mudar a situação. O agente não
   lê as reações.
5. **A reação feita direto no celular do número** aparece como "Pelo celular" e vale como a da caixa.
6. **O quadro da passagem sai** quando alguém da equipe escreve ao cliente depois da passagem. A reação não o tira nem
   para o prazo de alguém assumir: esses dois pedem que alguém cuide da conversa. A passagem continua na linha do tempo.

## Como é feito

- O WhatsApp guarda uma reação de cada lado por mensagem; por isso são colunas de `mensagens_com_contatos` (migração
  0147): `reacao_da_equipe`, `reacao_da_equipe_por` e `reacao_do_contato`.
- Rota `POST /conversas-com-contatos/:id/mensagens/:mensagemId/reacao`, com a permissão de responder. A Evolution 2.3.8
  recebe em `/message/sendReaction` a chave da mensagem e o emoji (vazio tira). A reação só é guardada depois de ela
  aceitar, e sai na hora, sem passar pela fila nem pelo ritmo de envio.
- O aviso `messages.upsert` traz a reação do cliente, a do celular e o eco da que saiu pela caixa. O eco, com o mesmo
  emoji, não apaga quem reagiu.
- O emoji que vem de fora só entra se parecer um emoji (sem letras, espaços nem sinais de HTML, até 32 caracteres).
- Auditoria: `conversa.reagiu` e `conversa.tirou_reacao`, só com os ids.

## Fica de fora

Reagir às nossas próprias mensagens, reagir pelo balão do site e pela API pública, e o agente reagir ou entender uma
reação.
