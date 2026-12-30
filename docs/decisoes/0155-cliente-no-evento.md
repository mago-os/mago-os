# 0155 Cliente no evento: convite, resposta e lembretes

- **Data:** 30/12/2026
- **Situação:** aceita (o Sandro aprovou as recomendações das perguntas A a F em 30/12/2026)
- **Tarefa:** M13-04, cartão #539
- **Usa:** a [0041](0041-agenda-simples.md) (agenda simples), a [0153](0153-google-agenda.md) (Google Agenda), a
  [0154](0154-expediente-feriados-e-sugestao.md) (expediente e feriados), os e-mails ao contato (M10-13) e a régua de
  cobrança (M10-14), que já manda lembretes por WhatsApp e e-mail

## Contexto

Hoje só pessoas da empresa entram num evento. Uma reunião com cliente fica fora da agenda dele: ele não recebe convite,
não é lembrado e, se não puder ir, avisa por fora (ou não avisa). O vendedor descobre na hora que ninguém entrou. O
WhatsApp que as empresas usam hoje (Evolution) não manda botões, e o oficial (Meta) ainda espera a aprovação.

## Decisão

1. **Contatos como participantes.** Além das pessoas da empresa, o evento recebe até 20 contatos. Cada contato tem o
   fuso (o campo já existe na ficha) e um **horário comercial** (dias e horas, no mesmo formato do expediente). Os dois
   nascem **estimados**: o fuso pelo DDI do telefone principal (no Brasil, pelo DDD) ou, sem telefone, o da empresa; o
   horário comercial, de segunda a sexta, das 9h às 18h. A ficha mostra "estimado" até alguém ajustar. Ao marcar, o
   aviso de "fora do horário" da M13-03 passa a valer também para os contatos (pergunta A).
2. **Convite por e-mail, com o arquivo de agenda.** Ao salvar um evento com contato, ele recebe um e-mail "<empresa> via
   Mago OS" com o dia e a hora no fuso dele, o local ou o link da reunião, os botões **Confirmar**, **Remarcar** e
   **Cancelar** e um arquivo `.ics` (iCalendar), que cai em qualquer agenda (Google, Outlook, Apple). Mudou o horário:
   sai um convite atualizado; cancelou: sai o cancelamento, no mesmo arquivo. Contato sem e-mail não recebe convite, e
   quem marcou vê isso na hora (pergunta B).
3. **A resposta volta pela página do link.** Os botões do e-mail e dos lembretes abrem uma página do Mago OS, sem
   cadastro, com a marca da empresa, o evento no fuso do cliente e as três escolhas. A resposta grava no participante e
   aparece no evento e no histórico do contato. O "Sim / Não" que o Gmail e o Outlook mostram no próprio convite manda
   a resposta por e-mail ao organizador; o Mago OS só passa a ler essa resposta quando a caixa da empresa entrar
   (M13-06). Até lá, o convite e os lembretes pedem a resposta pelo botão (pergunta C).
4. **Remarcar.** Nesta tarefa, "Remarcar" abre um campo para o cliente dizer quando pode, e o evento fica marcado como
   "pediu para remarcar". Quem cuida do evento decide o novo horário. Na M13-05 (link de agendamento), a mesma página
   passa a mostrar os horários livres para o próprio cliente escolher (pergunta D).
5. **O link.** Um código aleatório para cada contato de cada evento, guardado só como resumo (como o da proposta). Ele
   abre só aquele convite, vence 24 horas depois do fim da reunião e deixa de valer se o contato sair do evento. Na
   repetição, o link vale para a próxima vez do evento. Responder de novo troca a resposta (a última vale), e a página
   tem limite de tentativas por endereço.
6. **Lembretes.** Cada evento com contato tem lembretes para o cliente: por **WhatsApp**, **e-mail** ou os dois, nas
   horas escolhidas (até 3, de 15 minutos a 7 dias antes). O padrão da empresa nasce com **1 dia e 1 hora antes, pelos
   dois**, e cada evento pode mudar. O WhatsApp sai como texto na conversa mais recente do contato num canal ligado,
   como a régua de cobrança; sem conversa, sai só o e-mail. O contato que pediu para não receber mensagens automáticas
   não recebe lembrete, só o convite. Evento cancelado, contato que cancelou ou lembrete que perdeu a hora (o sistema
   estava fora) não sai (pergunta E).
7. **Avisos ao responsável (nada sem dono).** O responsável do evento é quem marcou; se ele sair da empresa, quem
   cuida do contato (`pessoaQueCuida`). Ele é avisado **na hora** quando o cliente cancela ou pede para remarcar, e
   **2 horas antes** da reunião se o cliente ainda não confirmou (só para eventos marcados com mais de 2 horas de
   antecedência). O convite ou o lembrete que não saiu (sem e-mail, sem conversa, falha) também avisa (pergunta F).
8. **Ligado ao trabalho.** O evento nasce ligado a um **negócio**, **chamado** ou **projeto** (o projeto já existia), e
   aparece no histórico do contato: marcado, confirmado, pediu para remarcar, cancelado. As ferramentas dos agentes
   (criar evento, SDR) passam a aceitar contatos e a ligação.
9. **Google.** O evento com cliente continua indo para o Google de quem participa (M13-02), com o cliente só na
   descrição, nunca como convidado no Google: assim o cliente não recebe dois convites.

## Consequências

- Banco: participantes de contato com resposta e código do link, lembretes ao contato, o horário comercial do contato,
  a ligação com negócio e chamado, e os novos tipos no histórico. Migração 0151.
- A Política de Privacidade já cobre e-mail e WhatsApp ao contato pela empresa; nada novo de dado pessoal sai do
  Mago OS.
- Quando o WhatsApp oficial (Meta) entrar, o lembrete fora da janela de 24 horas vai pelo modelo aprovado
  "lembrete de reunião", que entra na lista de modelos a pedir.

## Perguntas para o Sandro

- **A.** Fuso e horário comercial do contato estimados pelo telefone, com o padrão de 9h às 18h em dias úteis?
  Recomendo sim.
- **B.** Convite por e-mail com o arquivo `.ics` e os três botões, e quem marca vê na hora o contato sem e-mail?
  Recomendo sim.
- **C.** A resposta volta pela página do link, e o "Sim / Não" do Gmail e do Outlook só passa a ser lido com a M13-06?
  Recomendo sim.
- **D.** "Remarcar" nesta tarefa é um pedido com o texto do cliente, e a escolha de horário livre vem na M13-05?
  Recomendo sim.
- **E.** Lembretes padrão de 1 dia e 1 hora antes, por WhatsApp e e-mail, mudáveis por evento? Recomendo sim.
- **F.** O responsável é avisado na hora do cancelamento ou do pedido de remarcar, e 2 horas antes se o cliente não
  confirmou? Recomendo sim.
