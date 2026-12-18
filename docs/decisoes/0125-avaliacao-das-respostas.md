# 0125 👍 e 👎 nas respostas dos agentes, com correção que vira aprendizado

- **Data:** 18/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 18/12/2026, com as opções recomendadas nas perguntas A a F)
- **Tarefa:** M12-07, cartão #444

## Contexto

Hoje a equipe só ensina um agente escrevendo instruções ou memórias. A spec do M12 pede um caminho mais curto: em
toda resposta de agente, 👍 e 👎; no 👎, a pessoa escreve a correção ou a resposta certa, e ela vira **exemplo de boa
resposta** do agente ou **memória** (a pessoa escolhe), automaticamente e com as travas da decisão C. O 👍 "bom
exemplo" guarda a resposta como exemplo. Os exemplos entram no contexto do agente com limite, os mais parecidos com o
pedido, pela busca da M12-02. Há também uma tela de exemplos e correções por agente e os números do mês na página do
agente.

As respostas de agente já ficam guardadas em quatro lugares: as mensagens da conversa com o coordenador e os
especialistas (`mensagens_de_conversa`), as sugestões de resposta no atendimento (`sugestoes_de_resposta`, M8-05), as
sugestões no chamado (`sugestoes_do_chamado`, M11-05) e o resultado entregue numa tarefa (`tarefas.resultado`). No
modo "responde sozinho", a mensagem do agente ao contato fica em `mensagens_com_contatos`.

## Decisão

1. **Onde aparecem o 👍 e o 👎** (pergunta A): nas respostas do agente na conversa com o coordenador e os
   especialistas, nas sugestões de resposta da conversa e do chamado, no resultado que um agente entregou numa tarefa
   e nas mensagens que o agente mandou sozinho ao contato (na tela Conversas). Quem avalia é quem vê a resposta; cada
   pessoa tem uma avaliação por resposta e pode trocar.

2. **O que acontece no 👎** (pergunta B): a pessoa pode só marcar 👎 ou escrever a correção. Com a correção, ela
   escolhe:
   - **exemplo** (o padrão): o pedido e a resposta certa viram um exemplo do agente;
   - **memória**: a correção vira uma memória do agente (escopo "agente"), pelo mesmo caminho da M12-01, com as
     mesmas travas.
   O 👍 tem a opção "guardar como bom exemplo", que guarda o pedido e a própria resposta.

3. **As travas da decisão C valem para os exemplos** (pergunta C): CPF, cartão e senha são tirados do pedido e da
   resposta antes de guardar. O exemplo que fala de dinheiro ou de promessa ao cliente (as mesmas palavras da M12-01)
   e que veio de quem não é administrador nem gestor da área do agente espera aprovação, sem vencer, com o aviso
   `memoria_para_aprovar` para quem aprova (o administrador e o gestor da área, nunca sem dono). Até alguém decidir,
   o agente segue sem ele. A correção que vira memória passa pela conferência da M12-01 como qualquer outra.

4. **O pedido de cada exemplo** sai do que veio antes da resposta, sem IA: na conversa com o coordenador, a mensagem
   da pessoa logo antes; no atendimento, as últimas mensagens do contato (até 1.000 caracteres); na tarefa, o título e
   a descrição. Pedido até 2.000 caracteres; resposta até 4.000.

5. **Os exemplos no contexto do agente** (pergunta D): a cada execução, até 3 exemplos ativos do agente, os mais
   parecidos com o pedido atual pela busca da M12-02 (palavras e significado; sem o serviço de vetores, só palavras),
   num total de até 3.000 caracteres, numa seção "Exemplos de boas respostas", apresentados como modelo de tom e de
   conteúdo, nunca como ordem. Os exemplos usados ficam no recibo da execução, como as memórias.

6. **Quem vê e mexe nos exemplos** (pergunta E): a tela Agentes › o agente › Exemplos e correções lista os exemplos e
   as avaliações com correção, com editar, apagar e aprovar. Vê e mexe quem já cuida da memória do agente: o
   responsável pelo agente, o gestor da área dele e o administrador. Apagar tira o exemplo do contexto na hora.

7. **Os números** na página do agente: 👍, 👎 e correções no mês (no fuso da empresa).

8. **O 👎 sem correção** (pergunta F): só conta nos números, sem aviso, para não sobrecarregar ninguém.

9. **Banco:** `avaliacoes_de_resposta` (a resposta avaliada por tipo e id, o agente, a nota, a correção, quem e quando,
   o exemplo ou a memória que nasceu dela) e `exemplos_de_resposta` (o agente, o pedido, a resposta, a origem, a
   situação, o vetor como na M12-02), as duas com a empresa e RLS. Apagar o agente apaga os exemplos; apagar a
   resposta de origem não apaga o exemplo (ele já foi revisto por uma pessoa). Auditoria (só ids) ao avaliar, criar,
   mudar, aprovar e apagar exemplo.

10. **Ferramentas dos agentes (regra 12):** nenhuma nova. O agente não avalia a si mesmo nem cria exemplo; ele só
    recebe os exemplos no contexto.

## Consequências

- Uma migração, compatível com a versão anterior da API, e contratos novos (avaliação, exemplo, números).
- O contexto do agente cresce no máximo 3.000 caracteres.
- A busca dos exemplos reaproveita a busca híbrida e o serviço de vetores da M12-02.

## Perguntas para o Sandro

- **A.** O 👍 e o 👎 aparecem também nas mensagens que o agente mandou sozinho ao contato? (Recomendo que sim.)
- **B.** A correção vira exemplo por padrão, com a opção de virar memória? (Recomendo que sim.)
- **C.** O exemplo com dinheiro ou promessa, vindo de quem não é administrador nem gestor, espera aprovação sem vencer?
  (Recomendo que sim, como as memórias.)
- **D.** Até 3 exemplos e 3.000 caracteres por execução? (Recomendo que sim.)
- **E.** A tela de exemplos fica com o responsável pelo agente, o gestor da área e o administrador? (Recomendo que sim.)
- **F.** O 👎 sem correção só conta nos números, sem aviso? (Recomendo que sim.)
