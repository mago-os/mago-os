# 0104 Atendimento: a resposta pelo canal certo, as respostas prontas, juntar, dividir e a tarefa do chamado

- **Data:** 14/12/2026
- **Situação:** proposta (aguarda o "ok merge" do Sandro, que aprovou a spec do M11 em 13/12/2026)
- **Tarefa:** M11-03, cartão #383 (primeiro PR: o banco e as regras; as telas vêm no segundo)

## Contexto

A spec da M11-03 pede que a ficha do chamado responda ao cliente pelo canal certo (a conversa de origem, o e-mail ou só
o portal), com a nota interna bem diferente, respostas prontas por categoria com campos, juntar e dividir chamados,
criar tarefa a partir do chamado e as visões prontas da lista. No M11-01 a resposta só ficava registrada no chamado.

## Decisão

1. **Canal da resposta:** o pedido de escrever ganha `canal` (`conversa`, `email` ou `portal`) e, na conversa,
   `conversaId`. Sem canal, a resposta fica no chamado, como antes (compatível com a API publicada); `portal` diz o
   mesmo de forma explícita: o cliente lê no portal (M11-08). A nota interna recusa canal.
   - **Conversa:** só uma das conversas ligadas ao chamado (sem escolher, a aberta mais recente) e só aberta; a
     mensagem sai pela mesma fila de envio das conversas (WhatsApp ou balão do site). Quem atende o chamado responde
     pela conversa ligada mesmo sem a permissão do módulo conversas: ligar a conversa ao chamado já é dar esse caminho.
   - **E-mail:** pela fila dos e-mails ao cliente (M10-13), tipo novo `resposta_do_chamado`, para o e-mail principal
     do contato, com o nome e o logo da empresa, o assunto `Empresa: Chamado Nº N: título` e a resposta do cliente
     indo para o e-mail da empresa (ou o do responsável pelo chamado). Sem e-mail no contato, recusa. Se o provedor
     recusar 3 vezes, o aviso `email_ao_cliente_falhou` vai ao responsável pelo chamado e, sem ele ativo, aos
     administradores (regra 13). O link do portal no e-mail entra com o portal (M11-08).
   - A linha do tempo guarda o canal e o id da mensagem ou do e-mail, e mostra como saiu (pendente, enviada, falhou).
   - A ficha recebe `ondeResponder`: as conversas ligadas (canal, provedor, aberta) e o e-mail do contato mascarado.
2. **Respostas prontas:** a lista é a mesma da caixa única (M8-04), uma só por empresa; ganha a categoria do chamado
   (nula: todas). Na ficha, vêm as da categoria do chamado, as da categoria mãe e as de todas, com os campos entre
   chaves já trocados (`{nome}`, `{primeiro_nome}`, `{numero}`, `{titulo}`, `{empresa}`, `{responsavel}`); campo
   desconhecido fica como está, e a pessoa confere antes de mandar. Quem cuida delas no atendimento é quem tem
   "aprovar" (administrador e gestor da área); a caixa continua cuidando também.
3. **Juntar:** só chamados do mesmo contato, nenhum fechado. Os repetidos fecham com `juntado_em_id`, as conversas
   deles passam para o principal (até o limite de conversas do chamado) e os dois ganham o acontecimento (`juntou` e
   `foi_juntado`). Os anexos e a linha do tempo ficam em cada um.
4. **Dividir:** nasce um chamado do mesmo contato, com a organização, a prioridade (se não escolher outra), a categoria
   e os itens ligados do original, e `dividido_de_id`; sem fila nem responsável escolhidos, a fila distribui (a da
   categoria nova ou a do original). Quem só alcança "os meus" divide só para si.
5. **Tarefa do chamado:** pede "criar" no atendimento e nas tarefas. Fica ligada ao chamado (`tarefas_de_chamado`) e
   ao contato, com o link do chamado na descrição; sem responsável escolhido, vai para o responsável pelo chamado, que
   recebe o aviso de tarefa passada para ele (regra 13). O prazo é um dia, no fuso da empresa, e não pode ter passado.
   A ficha lista as tarefas do chamado.
6. **Lista:** os filtros novos são `prazo=hoje` (o prazo de responder ou de resolver vence hoje, no fuso da empresa),
   `minhasFilas` (as filas em que quem olha está) e o período de abertura (`criadoDe`, `criadoAte`). As visões prontas
   da tela (meus, da minha fila, sem responsável, vencendo hoje, estourados) são combinações desses filtros.
   O prazo do chamado ganha `perto` (passou do momento do aviso da empresa e ainda não venceu), para a cor da lista
   ser a mesma do aviso.
7. **Tempo real:** o chamado, a linha do tempo dele e as conversas ligadas avisam a tela (tipo `chamado`, só o id, como
   as conversas no M8-04); a ficha e a lista buscam de novo pela rota.
8. **Ferramentas dos agentes:** `listar_chamados` aceita os filtros novos e `ver_chamado` devolve por onde responder e
   as tarefas. Responder ao cliente pelos agentes fica no M11-05 (agente de suporte), como a spec pede.
9. **A tela (segundo PR):** o item Atendimento do menu leva à lista (`/atendimento/chamados`), que abre na visão
   "Meus"; a visão fica no endereço (`?visao=`). A ficha tem a caixa de escrever no alto e a linha do tempo do mais novo
   para o mais antigo, para quem chega ver logo o que aconteceu por último. O canal da resposta já vem escolhido na ordem
   conversa aberta, e-mail e portal; o e-mail aparece mascarado. A nota interna é amarela e tracejada, como na caixa de
   conversas. As respostas prontas são cuidadas em Atendimento > Configurações. Os chamados aparecem nas fichas do
   contato (na organização, os dela e os das pessoas dela), do negócio e do projeto; para quem não vê o atendimento, a
   seção não aparece. Os anexos do chamado ganham a lista e o botão de anexar na ficha.

## Consequências

- Compatível com a versão anterior da API (decisão 0044): campos novos opcionais no pedido e colunas novas com nulo.
- Ver `docs/banco/decisoes.md`, seção 107.
