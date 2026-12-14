# 0106 Atendimento: a resposta do agente no chamado e a trava do "resolvido"

- **Data:** 14/12/2026
- **Situação:** proposta (aguarda o "ok" do Sandro ao desenho da M11-05 e o "ok merge")
- **Tarefa:** M11-05, cartão #385 (este PR: responder ao cliente e a trava do "resolvido"; a triagem e a resposta com
  a base vêm nos próximos)

## Contexto

A spec da M11-05 pede a ferramenta `responder_chamado`, seguindo o modo do canal (só pessoas, sugere ou sozinho), com
o portal começando em "sugere" (decisão G do M11), e que o agente só marque "resolvido" depois que o cliente confirma.
Até a M11-04, os agentes liam, abriam, anotavam e mudavam a situação dos chamados, mas não falavam com o cliente.

## Decisão

1. **`responder_chamado`** (agentes internos e MCP, com a regra no catálogo de ações, "executa": o "sugere" já é a
   aprovação de uma pessoa). Sem canal, vai pela conversa aberta ligada ao chamado, senão pelo portal.
   - **Pela conversa**, o modo do canal da conversa manda: "só pessoas" recusa (o agente deixa a ideia numa nota),
     "sugere" deixa a resposta esperando uma pessoa e "sozinho" manda na hora, como resposta do agente na linha do
     tempo.
   - **Pelo e-mail e pelo portal**, sempre espera uma pessoa por enquanto: o portal chega na M11-08, e a opção de a
     empresa deixar o agente responder sozinho no portal entra com ele.
   - **O agente de fora (MCP) nunca manda sozinho**, em nenhum canal; e, sem a fila de envio ligada, a resposta também
     espera uma pessoa.
2. **A sugestão do chamado** (tabela `sugestoes_do_chamado`): uma pendente por chamado, e a nova substitui a anterior.
   O responsável pelo chamado recebe o aviso `sugestao_no_chamado` (regra 13). Na ficha, quem responde no chamado
   envia como veio, muda e envia ("editada") ou descarta (`POST /atendimento/chamados/:id/sugestoes/:sid/enviar` e
   `.../descartar`). A resposta sai pelo canal guardado, como resposta da pessoa, e a linha do tempo diz que foi com a
   sugestão do agente. Separada das sugestões da caixa de conversas (M8-05), porque também vale para o e-mail e o
   portal, que não têm conversa.
3. **A trava do "resolvido".** O agente só muda o chamado para resolvido ou fechado quando a última coisa dita entre a
   equipe e o cliente é do cliente, depois de uma resposta (a confirmação ao "isso resolveu?"). Sem isso, a ferramenta
   recusa e o chamado fica com uma pessoa. O sistema garante que o cliente falou por último; se o que ele disse é uma
   confirmação, quem julga é o agente, como diz a descrição da ferramenta. A pessoa da equipe não tem a trava.

## Consequências

- O agente responde em todos os canais sem nunca passar do que a empresa escolheu para o canal.
- A sugestão é mais um item que pede ação de pessoa: o aviso ao responsável é obrigatório e está no teste.
- A descrição de `mudar_situacao_do_chamado` muda (a trava), e o teste das descrições congeladas acompanha.
