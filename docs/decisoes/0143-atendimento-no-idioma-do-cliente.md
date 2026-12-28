# 0143 O atendimento responde ao cliente na língua dele

- **Data:** 28/12/2026
- **Situação:** proposta (espera o "aprovado" do Sandro, com as perguntas A a E)
- **Tarefa:** pedido do Sandro no fim do teste do marco do M12, depois de o coordenador passar a responder na língua de
  quem pergunta (complemento de 28/12/2026 na decisão 0141)

## Contexto

O coordenador e os agentes internos já respondem na língua da última mensagem da pessoa. O atendimento aos clientes
ainda não: as instruções do agente de atendimento (`nucleo/src/conversas/atendimento.ts`) mandam escrever "em português
do Brasil" em todos os casos:

- **responder:** a resposta direta ao cliente, quando o agente atende sozinho;
- **sugerir:** a sugestão de resposta que aparece na caixa para a pessoa da equipe;
- **resumir:** o resumo para a equipe, quando a conversa passa para uma pessoa;
- **cadência:** a mensagem de retomada (follow-up);
- **régua:** o lembrete de cobrança.

Um cliente que escreve em inglês ou espanhol recebe a resposta em português.

As partes de áudio já acompanham a língua: a resposta em áudio escolhe o idioma pelo texto (`idiomaDoTexto`, português
ou inglês), e a transcrição não fixa a língua.

## Decisão proposta

### A. A regra: a resposta ao cliente vai na língua dele

Nas instruções de **responder**, **sugerir**, **cadência** e **régua**, "em português do Brasil" passa a ser: "na língua
da última mensagem do cliente; se não der para saber (só emoji, um "ok", nenhuma mensagem dele ainda), em português do
Brasil". Vale para qualquer língua que o modelo escreva, não só inglês e espanhol.

O **resumir** continua sempre em português, porque é para a equipe.

**Recomendo: sim.**

### B. A empresa escolhe, por canal

Cada canal ganha a opção **"Responder no idioma do cliente"**, em **Canais**, **ligada por padrão**. Desligada, vale
sempre o português, como hoje. Serve para quem só atende em português, ou não quer que a IA escreva em outra língua sem
ninguém da equipe conferir.

Por canal, e não para a empresa toda, porque a empresa pode ter um WhatsApp para o Brasil e outro para fora. É uma
coluna nova na tabela dos canais (migração com caminho de volta), com o rótulo `[empresa]`.

**Recomendo: sim, por canal e ligada por padrão.**

### C. A equipe entende a conversa em outra língua

Quando a conversa está em outra língua, a equipe precisa entender o que o cliente disse e o que vai ser enviado:

1. **A sugestão de resposta** vem com a tradução em português logo abaixo, só para a equipe. A tradução sai na mesma
   chamada do modelo que escreve a sugestão (um campo a mais na ferramenta `responder_ao_cliente`), sem custo à parte.
2. **As mensagens do cliente** ganham, na caixa de conversas, o botão **"Ver em português"**. A tradução é pedida só
   quando alguém toca no botão (pelo `pedirComFerramenta`, com qualquer conta da empresa, regra 14), fica guardada na
   mensagem e não é pedida de novo. Assim, quem não precisa não gasta.
3. **O resumo** para a equipe já é em português (A).

**Recomendo: sim, as três.**

### D. O que não muda

- **Modelos aprovados pela Meta** (WhatsApp): saem no idioma em que foram cadastrados, porque a Meta não deixa mudar o
  texto. Uma empresa que quiser atender em outra língua fora da janela de 24 horas cadastra o modelo também nessa língua.
- **Respostas prontas e textos fixos** que a empresa escreveu: saem como estão.
- **A ficha do cliente e a memória de relacionamento** continuam em português, porque são para a equipe.

### E. A língua fica registrada na conversa

A conversa guarda a última língua que o cliente usou (uma coluna nova, `[sistema]`). Serve para a **cadência** e a
**régua**, que escrevem sem uma mensagem nova do cliente, e para a caixa de conversas mostrar uma etiqueta com a língua
("Inglês") ao lado do nome do cliente.

**Recomendo: sim.**

## Consequências

- Muda o contrato da ferramenta `responder_ao_cliente` (o campo da tradução para a equipe): pede a aprovação do Sandro.
- Duas migrações pequenas (a opção do canal e a língua da conversa), com caminho de volta.
- A prova dos agentes (golpes) ganha um caso em inglês, para conferir que as regras de segurança valem em qualquer
  língua.
- A tradução sob demanda gasta uma chamada pequena por mensagem traduzida, só quando alguém pede.
