# 0105 Atendimento: o chamado a partir das conversas

- **Data:** 14/12/2026
- **Situação:** proposta (aguarda o "ok merge" do Sandro, que aprovou a spec do M11 em 13/12/2026)
- **Tarefa:** M11-04, cartão #384 (primeiro PR: o banco e as regras; as telas vêm no segundo)

## Contexto

A spec da M11-04 pede o botão "Abrir chamado" na caixa única, o canal de suporte ("toda conversa nova vira chamado")
com a categoria e a fila padrão, as mensagens novas da conversa (do cliente e da equipe) na linha do tempo do chamado
enquanto ele está aberto, e a passagem para humano (M8-06) num canal de suporte abrindo o chamado com o resumo do
agente. Até a M11-03, a conversa só se ligava ao chamado à mão, e o que se falava nela não chegava ao chamado.

## Decisão

1. **Uma conversa, um chamado em andamento.** "Em andamento" é qualquer situação menos fechado (o resolvido reabre
   quando o cliente escreve, como na M11-01). Abrir um chamado para uma conversa que já tem um em andamento não abre
   outro: o botão devolve o que existe (`novo: false`), a rota comum recusa com o número dele, e a mensagem que chega
   entra nele. Uma trava por conversa no banco evita dois chamados quando duas mensagens chegam juntas.
2. **O botão "Abrir chamado"** (`POST /atendimento/conversas/:id/chamado`) pede "criar" no atendimento e que a pessoa
   veja a conversa (quem não vê recebe 404, como se não existisse). O título vem do pedido ou da última mensagem do
   cliente (a primeira linha, até 120 letras). A descrição leva as últimas 10 mensagens, sem as notas internas da
   caixa, com quem escreveu e a hora no fuso da empresa. Quem vê a conversa abre o chamado mesmo sem ver o contato
   pela regra dos contatos: ver a conversa já mostra o cliente.
3. **As mensagens novas no chamado.** A do cliente entra como "mensagem do cliente" (dentro da mesma transação em que
   a mensagem chega); a da equipe ou do agente que sai pela conversa (a caixa, a API ou a ferramenta do agente) entra
   como "resposta", marcada "pela caixa", e a primeira conta como primeira resposta do prazo. A resposta escrita no
   próprio chamado (M11-03) não entra duas vezes. Foto, áudio e documento entram com o nome do que são. Um índice
   único pela mensagem impede a mesma mensagem duas vezes no mesmo chamado (o provedor às vezes repete o aviso).
4. **O canal de suporte** (`chamados` no canal, só para canais de clientes, nunca o número da equipe):
   - A conversa atendida por pessoas vira chamado na primeira mensagem do cliente, com a categoria e a fila do canal; a
     própria mensagem vira o título e a descrição e não se repete na linha do tempo.
   - A conversa que o agente atende só vira chamado na passagem para uma pessoa (item 5). Assim o prazo não corre
     enquanto o agente resolve sozinho; o agente de suporte da M11-05 parte daqui.
   - O mesmo contato com um chamado em andamento que veio deste canal: a conversa nova (depois de resolvida a anterior)
     fica ligada a ele, até o limite de conversas por chamado, em vez de abrir outro. Fechado o chamado, a próxima
     mensagem abre outro, ligado ao anterior.
   - Resolver a conversa não muda o chamado.
   - O chamado aberto pelo sistema que não ficou "na fila" passa a conversa sem dono para o responsável pelo chamado,
     para a caixa e o chamado terem a mesma pessoa.
5. **A passagem para uma pessoa num canal de suporte** abre o chamado com "Resumo do agente: ..." e as últimas
   mensagens na descrição, e o prazo começa a contar. Os avisos do chamado (o responsável ou as pessoas da fila)
   substituem os da passagem, e o prazo do chamado substitui o de alguém assumir (a passagem fica marcada como
   escalada, para não avisar o gestor duas vezes). Se o sistema passou a conversa e o resumo chega depois, ele entra
   como nota interna. Com um chamado já em andamento, o resumo entra nele como nota.
6. **Nada sem dono (regra 13).** O chamado sempre nasce com responsável pela fila (M11-02). Quando o cliente escreve
   num chamado cujo responsável não é o dono da conversa (que já recebe o aviso da caixa), o responsável recebe o aviso
   novo `mensagem_no_chamado`, no máximo um a cada 5 minutos por chamado, sem o texto do cliente.
7. **Auditoria:** `chamado.criou` com a origem `conversa` quando uma pessoa abre pelo botão, e `canal.mudou_chamados`
   quando o canal de suporte liga, desliga ou muda de categoria ou fila.

8. **As telas (segundo PR):** na conversa aberta da caixa, quem vê chamados tem o link "Chamado #N" quando a conversa
   tem um em andamento e, se pode abrir chamados, o botão "Abrir chamado" quando não tem. Em Canais, cada canal de
   clientes ganha "Canal de suporte", com a categoria e a fila. Na ficha do chamado, a linha do tempo diz "abriu o
   chamado a partir da conversa" e "respondeu ao cliente pela caixa de conversas".

## Consequências

- O que se fala na conversa chega ao chamado sem ninguém copiar, e o prazo de primeira resposta vale também para a
  resposta dada pela caixa.
- Ligar o canal de suporte num canal com agente não muda nada enquanto o agente resolve: só a passagem abre chamado.
- `criarMensagemQueSai` ganhou a opção `semChamado` (usada pela resposta do próprio chamado).
- As mensagens enviadas direto do celular (M8-03) não entram no chamado: não se sabe quem da equipe escreveu.
- Banco: decisão 108 em `docs/banco/decisoes.md` (migração 0105).
