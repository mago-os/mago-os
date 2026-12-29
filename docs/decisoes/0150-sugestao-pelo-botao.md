# 0150 A sugestão do agente pedida por um botão

- **Data:** 29/12/2026
- **Situação:** proposta (pedido do Sandro em 29/12/2026; vale com o "pode" dele no PR)
- **Completa:** a [0056](0056-passagem-para-humano.md) (a sugestão automática com uma pessoa na conversa)

## Contexto

Com a conversa na equipe, o agente escrevia uma sugestão a cada mensagem do cliente, ou nenhuma, conforme a opção do
canal. No teste, das 70 sugestões de 60 dias, 26 foram enviadas: as outras gastaram a conta de IA sem uso. O Sandro
pediu um botão para ver a sugestão só quando quisesse, disponível apenas quando o agente não sugere sozinho.

## Decisão

1. **Cada canal escolhe um jeito:** com a opção "Sugerir respostas sozinho" ligada (o padrão, sem mudança nos canais que
   existem), o agente sugere a cada mensagem e não há botão. Desligada, ele não sugere sozinho, e a conversa mostra o
   botão **Sugerir resposta** no campo de resposta.
2. **Um botão só, no campo de resposta**, e não um por mensagem: o agente lê a conversa inteira. Com uma sugestão na
   tela, ele vira "Sugerir outra", e a nova substitui a anterior.
3. **O botão aparece** para quem pode responder, com a conversa na equipe, sem estar resolvida, e com o agente do canal
   no ar. Com o agente atendendo, ele já responde.
4. **Desligada vale também para a passagem:** o resumo continua, mas a sugestão que vinha junto com ele deixa de aparecer.
5. **O agente age com a permissão de quem pediu**, e o pedido fica na auditoria (`sugestao.pediu`). Um segundo clique
   com um pedido em andamento não gasta de novo.
6. **O fim sem sugestão aparece na tela**, com o motivo quando foi uma falha (sem modelo, teto de gasto, provedor fora).

## Como funciona

- `POST /conversas-com-contatos/:id/sugestoes` (`conversas.criar`) põe na fila a mesma execução "sugerir" da sugestão
  automática. Não muda o banco. As regras ficam em `nucleo/src/conversas/sugestao-pedida.ts`.
- A conversa devolve `sugestaoPedida` (se o botão aparece, se o agente está escrevendo e se o último pedido terminou sem
  sugestão). A sugestão chega em tempo real; enquanto espera, a tela confere a cada 3 segundos, porque o fim sem
  sugestão não gera aviso.

## Alternativas

- **Botão ao lado de cada mensagem:** repete o mesmo pedido em vários lugares e enche a tela.
- **Botão também com a sugestão automática ligada:** as duas formas juntas confundem e gastam em dobro.
