# 0108 Atendimento: o agente no canal de suporte responde com a base

- **Data:** 14/12/2026
- **Situação:** proposta (desenho da M11-05 aprovado pelo Sandro em 14/12/2026; aguarda o "ok merge")
- **Tarefa:** M11-05, cartão #385 (terceiro PR, que fecha o cartão)

## Contexto

A spec da M11-05 pede que o agente de suporte responda com a base de conhecimento (M9-14) e, mais tarde, com a central
de ajuda (M11-06), e passe para uma pessoa, com o chamado aberto, quando não souber.

## Decisão

1. **Onde vale:** no canal de suporte (o canal com "abrir chamado" ligado, M11-04, decisão 0105), quando o agente
   atende a conversa. As instruções do agente ganham a seção "Este é um canal de suporte": consultar a base antes de
   responder a uma dúvida, responder só com o que ela diz e, sem resposta lá (ou quando a resposta não resolve, o caso
   pede acesso à conta ou ao pagamento, ou o cliente diz que não funcionou), passar para uma pessoa com o resumo do
   problema e do que já foi tentado.
2. **O chamado:** a passagem já abre o chamado com o resumo, no canal de suporte (M11-04). O prazo só começa a contar aí:
   enquanto o agente resolve sozinho, não há chamado.
3. **Sem mudança no banco nem nas ferramentas:** o agente usa as ferramentas que já tem (a consulta à base e a
   passagem). A base que ele consulta segue as etiquetas do agente (M9-14). A central de ajuda entra na mesma consulta
   quando a M11-06 chegar.

## Consequências

- O agente deixa de improvisar respostas de suporte: o que não está na base vira chamado para uma pessoa.
- A empresa melhora o suporte do agente escrevendo na base de conhecimento.
