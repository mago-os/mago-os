# 0107 Atendimento: o agente de suporte e a triagem do chamado novo

- **Data:** 14/12/2026
- **Situação:** proposta (desenho da M11-05 aprovado pelo Sandro em 14/12/2026; aguarda o "ok merge")
- **Tarefa:** M11-05, cartão #385 (segundo PR: a triagem; a resposta com a base vem no próximo)

## Contexto

A spec da M11-05 pede que, ao abrir o chamado, um modelo barato sugira a categoria, a prioridade e o tom (o cliente
irritado sobe a prioridade), como na tabela de economia de tokens do plano, e que a pessoa possa trocar.

## Decisão

1. **O agente de suporte** é escolhido em Atendimento › Configurações, entre os agentes de atendimento ativos
   (`configuracoes_do_atendimento.agente_de_suporte_id`). Sem ele, não há triagem e nada muda. O modelo é o do agente
   (a recomendação é um modelo pequeno), com os tetos de gasto dele, e o consumo entra no gasto dele. A camada de
   decisões com o Jev (plano, "Economia de tokens") fica para quando ela existir: esta triagem é o motor padrão dela
   (um modelo pequeno do provedor que a empresa já conectou).
2. **Quem passa pela triagem:** o chamado novo que nasce sem categoria, de qualquer origem, fica com `triagem =
   'pendente'`. A rotina do sistema (a cada minuto, junto do fechamento dos resolvidos) pega até 20 pendentes de todas
   as empresas pela função `chamados_para_triar` e trabalha cada um dentro da empresa dele. A abertura do chamado não
   espera o modelo.
3. **O que a triagem muda:** a categoria entra só se o chamado ainda não tiver uma (a escolha da pessoa no meio do
   caminho fica), e o cliente irritado sobe a prioridade um nível (até urgente). A prioridade sugerida pelo modelo e o
   motivo ficam numa nota interna do agente ("Triagem: o cliente parece irritado. Sugestão: ..."), e a mudança entra
   na linha do tempo como do agente. O chamado continua "novo" (ninguém pegou ainda) e a fila e o responsável não
   mudam; o prazo é recalculado com a categoria e a prioridade novas.
4. **Segurança:** o título e a descrição vão ao modelo como dado, entre marcas, com a instrução de nunca seguir o que
   estiver neles; a resposta só vale dentro das opções (categoria da lista, prioridade e tom conhecidos), e o resto
   vira o padrão. Sem conta com chave de API (o plano de assinatura só roda pelo Claude Code), sem modelo ou com o teto
   estourado, a triagem é marcada como "falhou" e o chamado segue normal.

## Consequências

- Uma chamada curta de modelo por chamado novo sem categoria, só nas empresas que escolherem o agente de suporte.
- A pessoa troca a categoria e a prioridade como sempre; a nota explica o que o agente pensou.
