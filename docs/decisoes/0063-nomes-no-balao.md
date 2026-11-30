# 0063 Nomes que o visitante vê no balão do site

- **Data:** 30/11/2026
- **Situação:** aceita (proposta do Sandro no teste do marco, detalhes aprovados no chat em 30/11/2026)
- **Tarefa:** ajuste da M8-07 (chat no site)

## Contexto

No teste do marco, o Sandro viu que o balão mostra um nome diferente em cada mensagem da empresa: o nome do agente ("Atendimento"), o primeiro nome de quem respondeu ("Sandro") ou o nome do canal ("Web-Chat-Teste-01") nas mensagens automáticas. Ele quer manter as três origens separadas, mas com o nome de cada uma configurável, para o administrador decidir caso a caso, podendo repetir o mesmo nome. A marca de IA deve ser opcional e editável, porque o Mago OS terá clientes em países onde a lei permite não avisar.

## Decisão

Em cada canal do site, um bloco "Nomes que o visitante vê" (tela Canais, cartão do balão):

1. **Nome do agente:** vazio usa o nome do agente.
2. **Mensagens da equipe:** primeiro nome de quem respondeu (o padrão de hoje), primeiro nome e empresa (ex.: "Sandro, da 4xpert") ou um nome fixo (ex.: "Equipe 4xpert").
3. **Nome das mensagens automáticas** (fora do horário, passagem para a equipe): vazio usa o nome do canal.
4. **Marca de IA:** o interruptor "Mostrar marca de IA nas mensagens do agente", ligado por padrão, com o texto editável (padrão "assistente virtual"). A tela lembra que em alguns países a lei exige avisar o visitante de que fala com uma IA, e que a escolha é responsabilidade do administrador.

- Guardado em `canais_de_contato.nomes_no_balao` (jsonb), conferido pelo contrato `NomesNoBalao` e por um `CHECK`. Canal que já existe fica com o padrão: nada muda até alguém mexer.
- A mensagem do balão ganha `marca` (só nas do agente, com a marca ligada); o quadro mostra a marca ao lado do nome.
- **Título do balão** (ajuste de 30/11/2026, escolhido pelo Sandro): o texto no topo do balão e no botão para leitores de tela ("Abrir a conversa com ..."). Vazio usa o nome do canal, que continua só para a equipe se organizar.
- **O agente se apresenta com o nome do balão** (mesmo ajuste): nas conversas do site, quando há "Nome do agente", as instruções do atendimento usam esse nome (no teste, o balão mostrava "Mago" e o agente dizia ser "o Atendimento"). No WhatsApp, continua o nome do agente.
- A caixa da equipe continua mostrando quem escreveu de verdade. O WhatsApp não muda (lá não aparece nome).

## O que foi descartado

- Um nome único para todas as mensagens da empresa: perde a distinção entre agente, pessoa e sistema, que o Sandro quer manter como opção.
- A marca de IA fixa: não serve aos países onde a lei permite outro jeito.
