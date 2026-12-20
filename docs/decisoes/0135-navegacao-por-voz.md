# 0135 Navegação por voz e pelo chat

- **Data:** 19/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 19/12/2026, com as opções recomendadas nas perguntas A a G)
- **Tarefa:** M12-17

## Contexto

A spec do M12 pede que o coordenador mude de tela por um pedido falado ou escrito ("abre o financeiro", "mostra o
kanban do projeto X só com as atrasadas", "abre a ficha do João"), que um pedido de cadastro abra o formulário
preenchido sem salvar nada, que no WhatsApp e no Telegram ele mande o link direto, e que só abra o que a pessoa pode
ver. "Abre isso no computador" é opcional.

## O que encontrei no código (19/12/2026)

- As telas são escolhidas pelo caminho (`/tarefas`, `/financeiro/a-pagar`, `/contatos`...) em `telas/src/App.tsx`, cada
  uma com a permissão que já confere. Algumas já leem o endereço: `?nova` em Tarefas, `?novo` em Projetos, `?id=` em
  contas a pagar e a receber, `?visao=` nos chamados, `?dia=` na agenda, `?juntar=` em contatos. A maioria dos filtros,
  porém, fica só na memória da tela.
- O coordenador não tem ferramenta que leve a pessoa a uma tela. A resposta dele é só texto.
- O núcleo já conhece o endereço público do site (`MAGO_URL_PUBLICA`), usado nos links de pagamento.

## Decisão proposta

### A. Uma lista fechada de destinos, nos contratos

Um catálogo `DESTINOS_DA_NAVEGACAO` diz, para cada lugar: o caminho, a permissão que a pessoa precisa (módulo e ação,
as mesmas que a tela confere) e os filtros aceitos, cada um com o tipo (texto, data, id ou uma lista de valores). O
coordenador só escolhe um destino da lista e filtros que ela aceita; qualquer outro filtro é descartado. Assim, ele
nunca monta um endereço livre.

**Primeira lista (recomendada):** Tarefas (projeto, responsável, situação, só atrasadas, texto), o kanban de um projeto
(o projeto e só atrasadas), Agenda (dia), Contatos (a ficha de um contato ou a busca), Vendas (a etapa ou um negócio),
contas a pagar e a receber (situação, só vencidas, período ou um lançamento), Fluxo de caixa (período), Chamados
(visão ou um chamado), Caixa de conversas, Catálogo (busca), Aprovações, Prioridades, Painéis e as páginas dos
agentes. As outras telas entram sem filtro.

### B. A ferramenta `abrir_tela`, de leitura

Ela recebe o destino e os filtros, confere a permissão da pessoa que pediu (e o limite do responsável pelo agente,
regra 12) e devolve o caminho. Não muda dado nenhum. Sem permissão, devolve "Você não tem acesso a essa tela" e o
coordenador explica. Para "a ficha do João", ele procura o contato antes (com as ferramentas de hoje) e abre pelo id;
com mais de um João, pergunta qual.

### C. Como a tela abre

A resposta do coordenador leva o destino junto da mensagem. Na tela Conversa:

- Se a resposta chegou do pedido que a pessoa acabou de fazer nesta tela (escrito ou falado), o app **muda de tela
  sozinho**, já com os filtros. A conversa falada continua ligada (ela fica no topo, fora da tela Conversa).
- Se chegou depois (tarefa demorada) ou é de uma conversa antiga, aparece o cartão "Abrir: Tarefas atrasadas do
  projeto X", e nada muda sem o toque.

As telas da primeira lista passam a ler os filtros do endereço e a mantê-lo em dia, o que também permite guardar e
mandar o link de uma tela filtrada.

### D. Formulário preenchido, sem salvar

A ferramenta `abrir_formulario` abre o formulário de cadastro preenchido. **Primeira lista (recomendada):** tarefa
nova (título, responsável, prazo, projeto e descrição), contato novo, negócio novo e conta a pagar ou a receber nova.
A tela abre o formulário com os campos preenchidos e marcados "sugerido pelo coordenador", e só salva quando a pessoa
toca em Salvar. Os dados vão no endereço apenas como um código curto: o núcleo guarda o rascunho por 1 hora, preso à
pessoa, para que nome, valor e descrição não fiquem no histórico do navegador.

### E. WhatsApp e Telegram

Sem tela, o coordenador responde com o link completo (`MAGO_URL_PUBLICA` + caminho). Quem abre o link precisa estar
logado, e a tela confere a permissão de novo. O formulário preenchido também vai por link (o rascunho de 1 hora).

### F. "Abre isso no computador"

**Recomendo deixar para depois.** Pede saber quais aparelhos estão abertos agora e empurrar a tela para eles, um
pedaço novo (aviso em tempo real por aparelho) que cabe melhor junto do rosto animado ou numa tarefa própria. Hoje dá
para resolver com o link do WhatsApp ou do Telegram.

### G. Testes

- Núcleo: a ferramenta recusa destino sem permissão, descarta filtro fora da lista e não deixa um agente passar do
  responsável; o rascunho do formulário só abre para quem pediu e vence em 1 hora.
- Telas: abrir Tarefas com filtro pela conversa (escrita e falada), o formulário de tarefa preenchido sem salvar, o
  cartão "Abrir" numa resposta antiga e a tela sem permissão recusada.

## Perguntas ao Sandro

- **A.** A primeira lista de destinos e filtros está boa?
- **B.** A ferramenta só de leitura, conferindo a permissão, está boa?
- **C.** O app muda de tela sozinho quando a resposta é do pedido que você acabou de fazer, e mostra o cartão "Abrir"
  nos outros casos?
- **D.** Os quatro formulários (tarefa, contato, negócio e conta a pagar ou a receber), com o rascunho de 1 hora?
- **E.** O link completo no WhatsApp e no Telegram?
- **F.** "Abre isso no computador" fica para depois?
- **G.** Os testes acima?

## Ajustes feitos na codificação (19/12/2026)

- **Filtros que entraram:** Tarefas e o projeto (visão, prazo, só as minhas, responsável e texto), Agenda (dia),
  Contatos (texto), contas a pagar e a receber (visão e um lançamento) e Chamados (visão, que já existia). Vendas pela
  etapa, o período do fluxo de caixa e a busca no catálogo ficaram de fora: essas telas abrem sem filtro. A ficha de um
  contato, um negócio, uma tarefa, um projeto e um chamado abrem pelo id.
- **A conversa falada encerra ao mudar de tela.** O app troca de tela recarregando a página, e a conversa falada vive
  na tela Conversa. Manter a voz ligada em qualquer tela pede tirar a conversa falada da tela Conversa; fica para
  depois (junto do rosto animado da M12-18 ou numa tarefa própria).
- **O link no WhatsApp, no Telegram e na rotina** é posto pelo núcleo no fim do texto da resposta (o nome do lugar e o
  endereço completo), sem depender do modelo.
- **O formulário preenchido** mostra o aviso "Preenchido pelo coordenador. Confira e toque em salvar: nada foi salvo
  ainda." O código do rascunho sai do endereço depois de lido; vencido, a tela avisa e não abre o formulário. O
  contato sugerido no negócio e na conta é buscado pela ficha, com a permissão de quem olha.
- As duas ferramentas entraram no catálogo de ações como leitura (`mudaDados: false`, o agente interno executa).
