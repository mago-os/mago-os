# 0115 Atendimento: o painel do atendimento

- **Data:** 15/12/2026
- **Situação:** proposta (M11-12 iniciada pelo Sandro em 15/12/2026)
- **Tarefa:** M11-12, cartão #392

## Contexto

A spec da M11-12 pede, em Atendimento > Painel, os chamados abertos por situação e fila, os que estão vencendo e os
estourados, o tempo médio da primeira resposta e da solução, os chamados por categoria e a satisfação média, por
pessoa, agente e período, com a exportação em CSV respeitando as permissões de quem vê.

## Decisão

1. **Uma rota só de leitura**, `GET /atendimento/painel` (atendimento: ver), com o período (padrão 30 dias, até 365),
   a fila, a pessoa e o agente. O alcance é o mesmo da lista de chamados: quem vê "meus" vê só os chamados que são
   dele (responsável, quem abriu ou da fila dele) e as notas que ele ou o agente dele recebeu.
2. **Sem mudança no banco.** A consulta traz os chamados em andamento e os abertos ou resolvidos no período, e a conta é
   feita em funções puras (`contasDoPainel`), com teste de unidade.
3. **Os tempos são em horário de atendimento.** A primeira resposta conta do momento em que o chamado foi aberto até a
   primeira resposta, só no horário e fora dos feriados da empresa (o mesmo calendário do prazo). A solução usa o
   relógio do prazo (`minutos_contados`), que só anda em "novo" e "aberto": a espera pelo cliente ou por terceiros (a
   pausa) não conta.
4. **"Perto do prazo"** é o chamado em andamento que já passou do momento do aviso e ainda não estourou; **"estourado"**
   é o que passou do prazo da resposta ou da solução.
5. **Por quem:** uma linha por pessoa responsável e uma por agente. A nota dada a um atendimento do agente conta para o
   agente; as outras, para a pessoa que atendeu.
6. **O CSV sai na tela**, do mesmo painel que a pessoa vê (`painelEmCsv`, separado por ponto e vírgula, com a vírgula
   decimal): uma linha por pessoa ou agente e a linha do total. Como os dados vêm da rota com o alcance, a exportação
   nunca leva mais do que a pessoa pode ver.
7. **Sem ferramenta nova para os agentes:** eles já têm `listar_chamados`, `ver_filas_do_atendimento` e
   `ver_satisfacao`. Fica para quando alguém pedir.

## Consequências

- O painel não pesa no banco além de uma consulta por abertura (até 20 mil chamados no período).
- Nada muda no banco nem nos contratos que outros módulos usam.
