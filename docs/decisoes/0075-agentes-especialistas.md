# 0075 Agentes especialistas no canal

- **Data:** 02/12/2026
- **Situação:** aceita (contratos e esta nota aprovados pelo Sandro em 02/12/2026)
- **Tarefa:** M9-07, cartão #294

## Contexto

Com o SDR (M9-06), o canal tem um agente geral que qualifica e marca reunião. Falta o agente que cuida de uma parte
da venda (por exemplo, a negociação de preço) e a passagem da conversa entre os agentes, sem que eles fiquem passando
a conversa um para o outro sem parar.

## Decisão

1. **Especialistas do canal:** além do agente geral (Atendimento ou SDR), cada canal tem até 5 agentes especialistas,
   cada um com os **assuntos** que atende (até 20) e as **etapas do funil** em que entra (até 15). Só agentes de
   atendimento podem ser especialistas, e o agente geral do canal não pode ser especialista no mesmo canal. Só o
   administrador configura (Canais > Configurar o agente > Agentes especialistas).
2. **Criar o especialista:** botão "Adicionar o agente Negociação" (modelo pronto, uma vez por empresa, pausado, com as
   instruções de negociação e a skill nova `negociar`, já nas etapas Proposta e Negociação do funil padrão) e
   "Novo especialista" com um nome (em branco: a empresa escreve as instruções em Agentes). Os dois começam pausados,
   como os outros.
3. **Quem atende:** a conversa guarda o agente que atende agora (`agenteAtual`, nulo: o agente geral do canal). A caixa
   mostra "Atendendo: Negociação (especialista)". Cada mensagem do cliente acorda o agente que atende agora.
4. **Passar ao especialista:** o agente geral recebe nas instruções a lista dos especialistas do canal (assuntos e
   etapas) e, quando o negócio aberto do cliente está numa etapa de um deles, o aviso de que deve passar. Ele passa com
   `passar_para_especialista` e um resumo, sem responder ao cliente; o especialista é acordado na hora e responde. A
   passagem fica na conversa como nota interna do agente ("Passei a conversa para Negociação: resumo").
5. **Devolver ou passar para uma pessoa:** o especialista devolve ao agente geral com `devolver_ao_agente_geral` (com
   resumo, também como nota interna) ou passa para uma pessoa com a ferramenta de sempre.
6. **Contra o laço:** no máximo 3 passagens seguidas entre agentes sem uma resposta ao cliente no meio. Na quarta, a
   conversa vai para uma pessoa (motivo "a conversa não anda"). A contagem zera quando um agente responde ao cliente
   ou uma pessoa assume.
7. **Limites do agente de negociação:** cada especialista pode ter **desconto máximo (%)** e **valor mínimo** por
   negócio. Ferramentas novas: `itens_do_negocio_do_cliente` (põe os itens do catálogo no negócio, com o preço do
   catálogo) e `oferecer_desconto` (o mesmo % em todos os itens). Dentro dos limites, o desconto vale na hora; acima
   (ou num agente sem limites, como o geral), vira **pedido de aprovação** a uma pessoa (aprovações do M4-03, pelo app,
   Telegram ou WhatsApp), e o agente diz ao cliente que vai confirmar com a equipe. Quando a pessoa decide, a decisão
   entra na conversa como nota interna e o agente é acordado para avisar o cliente.
8. **Assuntos da lista "sempre vão para uma pessoa":** um assunto que um especialista do canal atende deixa de ir
   sozinho para uma pessoa (vai ao especialista). Os outros continuam como antes.
9. **Pessoa devolve ao agente:** volta para o agente geral (a conversa recomeça por ele). Resolver a conversa também
   volta ao geral.
10. **Segurança:** o texto do cliente continua "texto de outros"; as ferramentas só alcançam o cliente da conversa e o
    negócio aberto dele, com o alcance de vendas de quem responde pelo agente; ganho e perdido continuam com as pessoas;
    os tetos e a parada dos agentes valem igual.

## Contratos

`contratos/src/conversas/especialistas.ts` (`EspecialistaDoCanal`, `PedidoDeEspecialistas`, `PedidoDeNovoEspecialista`,
`AgenteAtual`, os limites e as entradas das ferramentas); `ConversaComContato.agenteAtual`; as quatro ferramentas em
`agentes/internos.ts` com as regras (executam; o desconto acima dos limites vira aprovação pelo núcleo); a skill
`negociar` em `agentes/instrucoes.ts`.

## Ajustes ao construir

- **Quem atende recebe a próxima mensagem:** a execução que já esperava na fila troca de agente quando a conversa
  passa de um para outro, e a execução de um agente que não atende mais a conversa para sem fazer nada.
- **A passagem é conferida pela ferramenta** (o especialista existe no canal e está ligado; quem passa é quem atende)
  e feita no fim da execução. Especialista pausado: a passagem é recusada e o agente geral segue ou passa a uma pessoa.
- **Mover o negócio para a etapa de um especialista** devolve ao agente o aviso para passar a conversa.
- **O desconto** vale para negócio com itens do catálogo (o agente põe os itens antes). O pedido de aprovação mostra o
  cliente, o negócio e os valores de antes e de depois; aprovado, vale mesmo acima dos limites.
- **Trocar o agente geral do canal** tira esse agente da lista de especialistas do canal.
- **Especialista pausado ou desligado com a conversa:** a próxima mensagem do cliente vai ao agente geral, e os
  assuntos dele voltam a seguir a lista "sempre vão para uma pessoa". Desligado, sai da lista do canal.
- **A passagem que deixou de valer no fim da execução** (uma pessoa assumiu, o especialista foi pausado) só não
  acontece; a execução termina sem erro. Devolver num canal sem agente geral é recusado.
- **Um pedido de desconto por vez** na conversa: enquanto a equipe não decide, o agente não abre outro.
- O aviso da etapa compara a etapa pelo id (dois funis podem ter etapas com o mesmo nome).
- Na caixa, a nota do sistema aparece como "Nota automática".
- Os valores em reais nas notas e nos pedidos usam espaço comum (o Telegram e o WhatsApp mostram igual).

## O que fica de fora

- Proposta em documento e aceite (M9-08).
- Desconto diferente por item, e condição de pagamento pelo agente (ficam com as pessoas).
- Mais de um funil por canal na escolha das etapas: a tela mostra as etapas de todos os funis.
