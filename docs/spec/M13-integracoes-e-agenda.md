# Spec da Fase 2: M13 Integrações e agenda

Sétimo marco da Fase 2 (ordem aprovada pelo Sandro em 25/11/2026). Estado: **proposta de 29/12/2026, esperando a
aprovação do Sandro** (escopo, ordem e as decisões A a H, no fim). Nenhum código começa antes disso.

O M13 liga o Mago OS ao que a empresa já usa fora dele, em cinco frentes:

1. **Agenda completa:** o Google Agenda nos dois sentidos, o cliente como participante, os lembretes para ele e o link em
   que ele mesmo escolhe um horário.
2. **Reuniões:** cada reunião vira um registro com transcrição, resumo, decisões e tarefas com responsável.
3. **E-mail:** a caixa da empresa dentro de Conversas, com os agentes, e o e-mail que vira chamado, negócio ou tarefa.
4. **Vendas e dados de fora:** Hotmart, Kiwify e Eduzz, a importação de planilhas e os arquivos do Google Drive.
5. **Redes e Microsoft:** Instagram e Messenger na mesma caixa de Conversas, e o Outlook.

Usa o que já existe: a agenda simples (M5-07, decisão 0041), as conversas e a transcrição de áudio (M8), o SDR com
`horarios_livres` e `marcar_reuniao` (M9, decisão 0074), os e-mails da venda e da cobrança (decisões 0096, 0097 e 0099), o
service desk e o portal (M11), a memória de relacionamento (M12) e os webhooks de saída (M7).

**Pronto quando:** o Sandro conecta o Google Agenda dele e um evento criado num lado aparece no outro; o SDR manda um link,
o cliente escolhe um horário livre no fuso dele, recebe o convite por e-mail e um lembrete no WhatsApp, e toca em
"Remarcar" sem falar com ninguém; a reunião acaba e, minutos depois, o negócio mostra o resumo, as decisões e as tarefas
esperando a confirmação; um e-mail para suporte@ abre um chamado, e a resposta da equipe chega ao cliente pelo mesmo
e-mail; uma venda da plataforma escolhida cria o contato e lança a receita; uma planilha de contatos entra com as colunas
ligadas sozinhas, sem duplicar ninguém; e quando uma conexão cai, uma pessoa recebe o aviso e reconecta com um toque.

| Número | Tarefa | Depende de | Tamanho |
| --- | --- | --- | --- |
| M13-01 | Integrações: conexões da empresa e da pessoa, saúde e avisos | M12 | G |
| M13-02 | Google Agenda nos dois sentidos | M13-01 | G |
| M13-03 | Fusos, expediente, feriados e sugestão de horários | M12 | M |
| M13-04 | Cliente no evento: convite, resposta e lembretes | M13-03 | G |
| M13-05 | Link de agendamento | M13-03, M13-04 | G |
| M13-06 | Reuniões: registro, transcrição, resumo e tarefas | M12 | G |
| M13-07 | Transcrição automática do Google Meet | M13-02, M13-06 | M |
| M13-08 | Caixa de e-mail da empresa em Conversas | M13-01 | G |
| M13-09 | E-mail que vira chamado, negócio ou tarefa | M13-08 | M |
| M13-10 | E-mail da pessoa, só com contatos cadastrados | M13-08 | M |
| M13-11 | Domínio próprio da empresa e e-mail nas cadências | M13-08 | G |
| M13-12 | Hotmart, Kiwify e Eduzz | M13-01 | G |
| M13-13 | Importar planilhas de contatos, negócios e tarefas | M12 | G |
| M13-14 | Google Drive: escolher arquivos | M13-01 | M |
| M13-15 | Instagram e Messenger em Conversas | M13-01 | G |
| M13-16 | Outlook: agenda e e-mail | M13-02, M13-08 | M |

A ordem da tabela é a de construção. A agenda vem primeiro porque não tem custo por cliente e porque a verificação do
Google demora: o pedido sai logo no começo do marco. A M13-13 (planilhas) e a M13-12 (plataformas de venda) não dependem da
agenda nem do e-mail e podem subir na fila. Cada tarefa G é quebrada em dois PRs quando passar de um dia. A M9-10 (WhatsApp
oficial das empresas) continua esperando a Meta e entra em qualquer ponto.

**Vale para todas as tarefas do M13:**

- **Tudo passa pelo núcleo:** os agentes pedem a ação ao núcleo, nunca ao provedor. Cada provedor fica atrás de uma camada
  própria, para poder ser trocado, e tem uma versão falsa para os testes.
- **Conta no nome do cliente** (decisão de 10/11/2026): cada empresa cria e paga a própria conta no provedor, com um passo a
  passo guiado e o teste da conexão no fim. As exceções são o app do Google (decisão A) e o envio de e-mails (decisão F).
- **O mínimo de acesso:** cada conexão pede só o que a tarefa usa. Tokens e chaves ficam no cofre e nunca aparecem na tela,
  nos registros nem para a IA.
- **Conteúdo de fora é dado, nunca ordem:** e-mail, convite, transcrição, planilha e aviso de venda chegam ao modelo
  marcados como dado. E-mail para destinatário novo ou com anexo pede aprovação por padrão.
- **Nada sem dono** (regra 13): conexão que caiu, e-mail sem vínculo, evento que não sincronizou, reunião sem responsável e
  linha recusada da importação sempre chegam a uma pessoa.
- **Avisos de fora** (webhooks de entrada): origem conferida (assinatura ou token), resposta rápida, processamento pela fila
  e sem repetição quando o provedor manda o mesmo aviso duas vezes.
- **Ferramentas dos agentes** (regra 12), **qualquer conta de IA** (regra 14), **isolamento** com `empresa_id` e RLS e
  **textos sem o travessão**, como nos marcos anteriores.
- **LGPD:** o texto de e-mails e transcrições é `[pessoal]` e não entra na auditoria. A Política de Privacidade ganha os
  provedores novos antes de cada recurso ser ligado, com o texto aprovado pelo Sandro. Apagar o contato apaga o que veio dele.
- **Roteiro do teste do marco** clique a clique, em `Gestao/Docs & Guias/` do cliente.

**O que não entra no M13, com o destino proposto:**

- Já tinha sido deixado para o M13 e a proposta é **mudar de lugar**: formulários de anúncio do Meta, do Google e do
  LinkedIn (Fase 3, com o marketing digital); TikTok e SMS em Conversas (quando um cliente pedir); a ligação direta com
  HubSpot, Pipedrive, ClickUp, Trello e Asana (a planilha exportada deles entra pela M13-13).
- Robô que entra na reunião para gravar (decisão D) e o gravador no Mac (com o conector local, M15).
- Assistente de e-mail pessoal, com triagem, resumo diário e rascunhos (M14, com as automações completas).
- Agendamento avançado: rodízio entre vendedores, pagamento antecipado, formulário de qualificação e agenda de sala (os
  pacotes, depois do lançamento); enquete de horários; o cliente conectar a própria agenda no portal.
- Conector montado pela documentação de uma API, servidor MCP de terceiros, banco de dados externo e navegador automático
  (M14 e M15); Slack e Teams (Fase 3); e-mail marketing (Fase 3); nota fiscal das vendas de fora (Fase 3).

### M13-01 Integrações: conexões da empresa e da pessoa, saúde e avisos

Precisa da aprovação do Sandro (estrutura do banco, segurança e contratos).

- [ ] Módulo **Integrações** no menu: o catálogo, o que está conectado, por quem, desde quando e o que cada conexão acessa
- [ ] Dois tipos: **da empresa** (o administrador conecta uma vez) e **da pessoa** (só ela e os agentes que ela liberar usam)
- [ ] Conectar com login, sem senha, ou com chave, conforme o provedor; testar e desconectar com um toque, revogando também
  no provedor quando ele permite
- [ ] **Saúde:** funcionando, autorização vencida, provedor fora do ar e limite perto do fim. O que depende da conexão espera
  na fila e continua sozinho quando ela volta
- [ ] Pessoa desativada: as conexões dela param na hora, e o administrador recebe a lista do que dependia delas
- [ ] App do Google (decisão A): permissões pedidas uma a uma, vídeo e textos da verificação prontos para o Sandro enviar
- [ ] Testes: isolamento, token que nunca sai do cofre, conexão vencida com aviso e pessoa desativada

### M13-02 Google Agenda nos dois sentidos

- [ ] A pessoa conecta a conta e escolhe quais agendas entram e em qual delas os eventos do Mago OS são gravados
- [ ] Criar, mudar e cancelar valem nos dois lados, com recorrência ("só este", "este e os seguintes", "todos") e fuso
- [ ] Sem repetição nem eco: cada evento guarda o par dele no Google. Se os dois lados mudarem juntos, vale a última mudança,
  e a pessoa é avisada
- [ ] Evento que veio do Google ocupa o horário. Os colegas veem só "ocupado", como na decisão 0041
- [ ] A pessoa escolhe quem manda o alerta, para não receber em dobro
- [ ] Testes: série com exceção, mudança dos dois lados, fuso, conexão que cai no meio e isolamento

### M13-03 Fusos, expediente, feriados e sugestão de horários

- [ ] Expediente de cada pessoa por dia da semana, com intervalo, e ausências
- [ ] Feriados nacionais do Brasil prontos, com estaduais, municipais e os da empresa editáveis; opção de pular feriado nas
  repetições
- [ ] Faixa por participante ao marcar (no expediente, no limite, fora ou ocupado) e aviso antes de salvar fora do horário
- [ ] **Sugerir horários** em que todos podem, na tela e pelo coordenador ("marca 1 hora com o time do projeto X esta semana")
- [ ] `horarios_livres` do SDR passa a usar o expediente, os feriados e o Google Agenda

### M13-04 Cliente no evento: convite, resposta e lembretes

- [ ] Contatos como participantes, com o fuso deles e o horário comercial estimado, ajustável na ficha
- [ ] Convite por e-mail no padrão das agendas (iCalendar). Aceitar, recusar ou propor outro horário volta para o evento
- [ ] Lembretes por WhatsApp e e-mail com **Confirmar**, **Remarcar** e **Cancelar**, dentro das regras de envio de cada canal
- [ ] Sem confirmação até o prazo definido, o responsável é avisado
- [ ] O evento nasce ligado ao negócio, chamado ou projeto e aparece no histórico do contato

### M13-05 Link de agendamento

- [ ] Um link por pessoa, com durações, antecedência mínima, intervalo entre reuniões e limite por dia
- [ ] Um link só para uma reunião, com os horários em que todos os participantes da equipe estão livres
- [ ] A página mostra os horários no fuso do cliente, com a marca da empresa, sem cadastro e com proteção contra abuso
- [ ] Quem marca vira contato, sem duplicar, e o responsável é avisado. Dois clientes não pegam o mesmo horário
- [ ] O SDR e os outros agentes mandam o link na conversa

### M13-06 Reuniões: registro, transcrição, resumo e tarefas

Precisa da aprovação do Sandro (estrutura do banco e módulo novo). O módulo é opcional e nasce desligado em cada empresa.

- [ ] A reunião nasce do evento, já ligada aos participantes e ao item, ou é criada à mão
- [ ] Três entradas sem custo de robô: gravar pelo navegador (reunião presencial), enviar o áudio e colar ou enviar a
  transcrição de outra ferramenta. O áudio usa a conta de transcrição da empresa, como nas conversas (regra 14)
- [ ] Aviso de gravação antes de começar, com o registro de quem confirmou
- [ ] **Resumo, decisões e próximos passos** pelo agente. As tarefas são propostas com responsável e prazo, e uma pessoa
  confirma antes de nascerem (decisão E)
- [ ] Os fatos de cada contato vão para a memória de relacionamento (M12-03), com a citação da fala
- [ ] Quem vê segue o item ligado, com a opção "restrita". Prazo para apagar o áudio, com a transcrição guardada
- [ ] Testes: reunião restrita, áudio longo, áudio sem fala, transcrição com instrução escondida e isolamento

### M13-07 Transcrição automática do Google Meet

- [ ] Com a conta conectada, a transcrição entra sozinha quando a reunião acaba e é ligada ao evento certo
- [ ] A tela explica quando não dá: quem organiza precisa de um plano do Workspace com transcrição, ligada na reunião
- [ ] Lida pela API do Meet, sem pedir acesso ao Drive inteiro. O Google apaga essas falas em 30 dias, então o Mago OS busca
  logo e guarda a cópia

### M13-08 Caixa de e-mail da empresa em Conversas

Precisa da aprovação do Sandro (provedor, segurança e Política de Privacidade).

- [ ] **Começa com uma prova** do agregador (decisão B) com um Gmail de teste: receber em segundos, responder no mesmo fio,
  anexos e reconexão. Se não passar, troca de provedor antes de construir o resto
- [ ] Gmail pelo agregador e os outros provedores por IMAP e SMTP, sem custo de terceiros
- [ ] O e-mail é um canal da caixa de Conversas: fio inteiro, assunto, cópia, assinatura, anexos com antivírus e as mesmas
  regras de dono, situação e passagem para pessoas
- [ ] O agente sugere ou responde, conforme o modo do canal. O padrão do e-mail é "O agente sugere e a pessoa envia"
- [ ] Propaganda, resposta automática e e-mail de sistema não abrem conversa nem chamam a IA
- [ ] Testes: fio com várias pessoas, resposta automática em laço, instrução escondida, anexo com vírus e isolamento

### M13-09 E-mail que vira chamado, negócio ou tarefa

- [ ] Cada caixa tem uma finalidade: suporte@ abre chamado, comercial@ cria o negócio e as outras só conversam
- [ ] A resposta do cliente volta para o mesmo chamado, e a da equipe sai pela mesma caixa
- [ ] **Tarefa por e-mail:** cada pessoa tem um endereço próprio; encaminhar um e-mail para ele cria a tarefa, com os anexos.
  Só vale o que vem dos e-mails confirmados dela. O endereço pede um registro no DNS, com o ok escrito do Sandro na hora

### M13-10 E-mail da pessoa, só com contatos cadastrados

- [ ] A pessoa conecta a própria caixa, e entram só as trocas com contatos e domínios cadastrados. O resto não é gravado
- [ ] Marcar uma conversa como privada a tira do Mago OS
- [ ] Os e-mails aparecem no histórico do contato. O vínculo com um negócio ou chamado é sugerido, e uma pessoa confirma

### M13-11 Domínio próprio da empresa e e-mail nas cadências

Precisa da aprovação do Sandro (DNS e a configuração do Caddy na VPS02, que é dividida com a Ratoeira).

- [ ] A empresa cadastra o domínio, vê os registros para copiar no DNS dela, e o Mago OS confere e avisa quando está pronto
- [ ] Propostas, cobranças, convites e lembretes saem do endereço da empresa. Se o domínio falhar, saem pelo do Mago OS
- [ ] Portal e central de ajuda em endereços da empresa (portal.empresa.com.br), com certificado automático
- [ ] E-mail como canal das cadências de venda, com descadastro em um toque e parada na resposta

### M13-12 Hotmart, Kiwify e Eduzz

- [ ] Uma plataforma por PR, começando pela que o Sandro escolher (decisão G)
- [ ] Venda aprovada cria ou atualiza o contato e lança a receita, com a taxa separada; reembolso e contestação estornam
- [ ] Carrinho abandonado, Pix ou boleto não pago e assinatura atrasada podem criar o negócio ou começar uma cadência
- [ ] O produto de lá é ligado a um item do catálogo. Produto sem ligação avisa uma pessoa, e a venda não se perde
- [ ] Testes: aviso repetido, aviso fora de ordem, reembolso parcial, assinatura que renova e origem falsa

### M13-13 Importar planilhas de contatos, negócios e tarefas

- [ ] CSV e Excel, com as colunas ligadas sozinhas (inclusive as da exportação do HubSpot, Pipedrive, ClickUp e Trello), e a
  pessoa confere antes
- [ ] Prévia com o que será criado, atualizado, repetido ou recusado, e o motivo de cada recusa
- [ ] Contatos repetidos pelo telefone ou e-mail não duplicam. Todo registro nasce com responsável
- [ ] Importação grande roda na fila, com andamento, e pode ser **desfeita** enquanto ninguém mexeu nos registros
- [ ] Contato importado não recebe mensagem automática de cadência nem de régua sem uma pessoa ligar

### M13-14 Google Drive: escolher arquivos

- [ ] "Escolher do Drive" nos anexos de tarefas, chamados e conversas e na base de conhecimento
- [ ] O acesso é só aos arquivos escolhidos, nunca ao Drive inteiro
- [ ] Na base de conhecimento, "Atualizar do Drive" busca a versão nova do documento

### M13-15 Instagram e Messenger em Conversas

- [ ] Mensagens diretas pela Zernio, com a conta da empresa, na mesma caixa, com os agentes e a passagem para pessoas
- [ ] A janela de 24 horas aparece na tela, e fora dela o campo explica o que dá para fazer
- [ ] O contato chega sem telefone nem e-mail. O agente pede com naturalidade, e juntar contatos continua com uma pessoa

### M13-16 Outlook: agenda e e-mail

- [ ] A mesma M13-02 e a mesma M13-08 para contas Microsoft, pela camada que já existe
- [ ] Verificação do editor no portal da Microsoft, com o passo a passo para o Sandro

## Decisões para o Sandro

Cada uma traz a recomendação. "Aprovado" aceita todas; a G precisa também de uma resposta.

1. **A. Google Agenda, Meet e Drive pelo nosso próprio app do Google.** Recomendo. É grátis para nós e para o cliente, e a
   tela do Google mostra "Mago OS". As permissões da Agenda e do Meet são "sensíveis": pedem a verificação do Google, com
   vídeo e domínio, mas não a avaliação de segurança paga, que só vale para as "restritas", como ler o Gmail. A do Drive, só
   com os arquivos escolhidos, é a mais simples. Enquanto a verificação não sai, até 100 pessoas podem conectar, com um
   aviso do Google. A decisão 0046 continua valendo para o **e-mail**: só por agregador, com o nosso app completo no
   centésimo cliente pagante. A alternativa é a agenda também pelo agregador, com custo e limite por cliente.
2. **B. Agregador do e-mail: Composio, com uma prova antes.** Recomendo. A comparação está abaixo. O plano grátis dele dá
   20 mil chamadas e 10 mil avisos por mês pelo app verificado do Gmail, por empresa cliente, e os avisos chegam em segundos.
   Dois cuidados: o app dele pede acesso à caixa inteira do Gmail, e o conteúdo passa pelos servidores dele. O plano B é a
   Unipile.
3. **C. Ordem: agenda, reuniões, e-mail, vendas e dados, redes.** Recomendo. Se a 4xpert precisar antes das vendas da
   Hotmart ou da importação, esses dois blocos sobem sem atrapalhar os outros.
4. **D. Reuniões sem robô por enquanto.** Recomendo começar por gravar, enviar o áudio, colar a transcrição e o Meet. O robô
   que entra no Zoom e no Teams custa perto de US$ 0,65 por hora de reunião (Recall.ai, com a transcrição) e pode vir depois
   como opção paga pelo cliente.
5. **E. Tarefas da reunião com confirmação.** Recomendo que o agente proponha e uma pessoa confirme numa tela só, porque a
   transcrição erra nomes e prazos. Depois de um tempo de uso, a empresa pode ligar a criação automática.
6. **F. Domínio próprio pela nossa conta do Resend.** Recomendo, porque o cliente só copia os registros no DNS dele. O
   Resend dá 3 domínios no plano grátis e 10 no de US$ 20 por mês; cada 100 a mais custam US$ 20 por mês. A alternativa é
   cada empresa ter a própria conta de envio, sem custo para nós e com mais trabalho para ela.
7. **G. Qual plataforma de venda primeiro?** Preciso saber qual você ou a 4xpert usa hoje: Hotmart, Kiwify ou Eduzz. Sem
   preferência, começo pela Hotmart. Se nenhuma estiver em uso, a M13-12 vai para o fim da fila.
8. **H. O que sai do M13.** Recomendo os destinos da lista "O que não entra", principalmente os formulários de anúncio, o
   TikTok, o SMS e a ligação direta com outros CRMs, que antes estavam marcados para cá.

### Comparação dos agregadores de e-mail (páginas oficiais, conferidas em 29/12/2026)

| | Composio | Unipile | Nylas |
| --- | --- | --- | --- |
| App do Gmail já verificado | Incluído, serve em produção | Incluído, serve em produção | Só no plano Pro anual, com um extra de US$ 2.400 por ano |
| Custo por empresa cliente | Grátis até 20 mil chamadas e 10 mil avisos por mês pelo app deles; depois, US$ 29 por mês mais o uso | A partir de € 49 por mês, com até 10 contas; de 11 a 50, € 5 por conta | US$ 49 por mês (US$ 43 no anual) com 25 contas, mais o extra |
| Também liga | Mais de 2 mil apps | Outlook, IMAP, agenda, LinkedIn e redes | Outlook, IMAP e agenda |
| Ponto fraco | O acesso pedido é à caixa inteira | Caro para empresa pequena | O extra anual |

Fontes: [preços da Composio](https://composio.dev/pricing/platform), [Gmail na
Composio](https://docs.composio.dev/toolkits/gmail), [preços da Unipile](https://www.unipile.com/pricing-api/), [app do
Google na Unipile](https://developer.unipile.com/docs/google-oauth), [preços da Nylas](https://www.nylas.com/pricing/),
[permissões do Gmail](https://developers.google.com/workspace/gmail/api/auth/scopes), [do
Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [do
Meet](https://developers.google.com/workspace/meet/api/guides/authenticate-authorize) e [as
sensíveis](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification),
[limite de 100 pessoas](https://support.google.com/cloud/answer/15549945), [transcrição do
Meet](https://support.google.com/meet/answer/12849897), [Recall.ai](https://www.recall.ai/pricing),
[Resend](https://resend.com/pricing), [Zernio](https://zernio.com/pricing) (2 contas grátis, depois US$ 6 por conta por
mês), avisos de venda da [Hotmart](https://help.hotmart.com/pt-br/article/como-configurar-sua-api-atraves-do-webhook-postback-/360001491352),
da [Kiwify](https://docs.kiwify.com.br/api-reference/webhooks/create) e da
[Eduzz](https://developers.eduzz.com/docs/webhook). Preço muda: cada tarefa confere de novo antes de começar.
