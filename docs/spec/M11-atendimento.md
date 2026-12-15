# Spec da Fase 2: M11 Atendimento

Quinto marco da Fase 2 (ordem aprovada pelo Sandro em 25/11/2026). Estado: **escopo, ordem e as 7 decisões do fim deste
arquivo aprovados pelo Sandro em 13/12/2026**, com o NPS no M14 e a M11-13 antecipada do M15 (respostas dele no mesmo
dia). As subtarefas abaixo detalham o escopo aprovado; mudança de escopo continua precisando da aprovação dele.

O M11 traz o atendimento ao cliente para dentro do Mago OS: o **service desk** (chamados com fila, prioridade e prazo),
a **central de ajuda** pública de cada empresa, o **portal do cliente** (chamados, projetos e entregas, faturas,
propostas e contratos) e a **pesquisa de satisfação**. São as linhas "Service desk", "Portal do cliente" e "Pesquisa de
satisfação" da tabela de módulos do plano, mais as faturas no portal que o M10 deixou para cá. Usa o que o M7 ao M10
construíram: contatos e organizações, conversas e caixa única, o agente no canal e a passagem para humano, a base de
conhecimento, propostas com aceite, a fila dos e-mails ao cliente, cobranças e contratos.

**Pronto quando:** a 4xpert liga o módulo Atendimento, cria duas categorias e a regra de prazo; um cliente escreve no
WhatsApp de suporte, o agente acha a resposta num artigo da central de ajuda e responde; outro pedido o agente não sabe
responder, então ele abre o chamado com categoria e prioridade e passa para a fila, e a pessoa de plantão é avisada;
o prazo perto de estourar avisa o responsável e, estourado, o gestor da área atendimento; o cliente entra no portal pelo
link do e-mail, sem senha, vê o chamado, responde com um anexo, aprova uma entrega do projeto e paga a fatura em aberto
pelo Pix; o chamado é resolvido, o cliente dá nota 2 na pesquisa e o responsável recebe o aviso da nota baixa; e o
painel do atendimento mostra o tempo de primeira resposta, o de solução e a satisfação do mês.

| Número | Tarefa | Depende de | Tamanho |
| --- | --- | --- | --- |
| M11-01 | Módulo Atendimento e chamados: banco, situações, vínculos e linha do tempo | M10 | G |
| M11-02 | Categorias, filas, distribuição e prazos de atendimento (SLA) com avisos | M11-01 | G |
| M11-03 | Tela Atendimento > Chamados: lista, ficha, resposta pelo canal certo e nota interna | M11-02 | G |
| M11-04 | Chamado a partir das conversas: botão na caixa única, canal de suporte e passagem para humano | M11-03 | M |
| M11-05 | Agente de suporte: triagem, ferramentas dos agentes e resposta com a base | M11-04 | M |
| M11-06 | Central de ajuda pública: artigos, perguntas frequentes, busca e "não achei" | M11-01 | G |
| M11-07 | Acesso do cliente ao portal: perfil Cliente, entrada por link sem senha e quem vê o quê | M11-01 | G |
| M11-08 | Portal: início e chamados (abrir, acompanhar, responder e anexar) | M11-03, M11-07 | M |
| M11-09 | Portal: projetos, tarefas visíveis e aprovação de entregas | M11-07 | G |
| M11-10 | Portal: faturas, propostas e contratos | M11-07 | M |
| M11-11 | Pesquisa de satisfação depois do chamado, da entrega e da conversa com o agente | M11-08, M11-09 | M |
| M11-12 | Painel do atendimento: prazos, tempos e satisfação | M11-11 | M |
| M11-13 | "Falar com o suporte" do Mago OS vira chamado na Mago Plataforma (decisão G) | M11-03 | M |

A ordem da tabela é a de construção: primeiro o service desk por dentro (M11-01 a M11-05), depois o que o cliente vê
(M11-06 a M11-10) e por fim a satisfação e os números. Cada tarefa G é quebrada em dois PRs quando passar de um dia. A
M9-10 (WhatsApp oficial das empresas) continua esperando a aprovação da Meta e entra em qualquer ponto da fila. Cartões no
quadro: issues #381 (M11-01) a #393 (M11-13).

**Vale para todas as tarefas do M11:**

- **Módulo novo `atendimento`**, com a área "atendimento" no catálogo de módulos e as ações do núcleo (ver, responder,
  atribuir, configurar e apagar). O administrador e o gestor da área atendimento veem tudo; o funcionário vê os
  chamados das filas em que está e os que são dele. O portal e a central de ajuda são do núcleo (como diz o plano):
  cada módulo acrescenta a sua parte (chamados com o Atendimento, faturas com o Financeiro, propostas com Vendas).
- **Chamado e conversa são coisas diferentes** (decisão A): a conversa é o fio de mensagens de um canal (M8); o chamado
  é o pedido do cliente, com dono, prazo e situação, que pode juntar mais de uma conversa e mensagens do portal e do
  e-mail. Uma conversa sem chamado continua funcionando como hoje.
- **Ferramentas dos agentes** (regra 12) em cada tarefa: de leitura e de ação, com a permissão de quem pediu e o teto
  do responsável. Apagar chamado e mexer no acesso do cliente ao portal ficam fora das ferramentas (alto risco).
- **Nada sem dono** (regra 13): todo chamado nasce com um responsável ou numa fila que tem uma pessoa ativa, e todo
  aviso do atendimento (chamado novo, prazo perto de estourar, estourado, resposta do cliente, nota baixa, entrega
  recusada) segue a ordem: o responsável pelo chamado, as pessoas da fila, o gestor da área atendimento e os
  administradores. Cada tarefa tem o teste de que nenhum aviso fica sem destinatário.
- **Isolamento e vazamento:** toda tabela com `empresa_id`, RLS forçado e política com `empresa_ativa()`; rotas novas no
  teste de vazamento, inclusive as públicas (central de ajuda e portal). No portal, além da empresa, o cliente só
  alcança o que é dele (decisão D), conferido no banco e não só na tela.
- **Dado pessoal:** o texto dos chamados, dos comentários e das respostas da pesquisa é `[pessoal]`, nunca entra nos
  detalhes da auditoria nem nos registros.
- **Textos para o cliente** (portal, central de ajuda, e-mails e mensagens) com a marca da empresa (logo e cores) e
  sem o travessão.
- **Roteiro do teste do marco:** ao fim do M11, o roteiro do teste vai para `Gestao/Docs & Guias/` do cliente,
  detalhado clique a clique (onde clicar, o que digitar e o que deve aparecer), como nos marcos anteriores. Cada PR traz
  o "como conferir" no mesmo formato.

**O que não entra no M11:** abrir chamado por e-mail recebido em suporte@ e caixas de e-mail compartilhadas (dependem do
agregador de e-mail, M13, decisão B); chamado pelo Telegram do cliente (o Telegram segue só para a equipe); domínio
próprio do portal e da central de ajuda (portal.empresa.com.br, vai com o domínio próprio dos e-mails no M13, decisão
C); reuniões ligadas ao chamado (M13); memória de relacionamento tirada dos chamados (M12); chamados encerrados virando
base de soluções na wiki (M14); painel do cliente montável por conversa e os painéis de indicadores completos (M14);
NPS (M14 Organização, com os indicadores, decidido pelo Sandro em 13/12/2026) e pesquisas avulsas (decisão E); assinatura eletrônica avançada no portal (M14); indicações pelo portal (CRM, mais
tarde); o revendedor recebendo os chamados de suporte dos clientes dele (quando a revenda existir).

### M11-01 Módulo Atendimento e chamados

Precisa da aprovação do Sandro (estrutura do banco de um módulo novo e contratos).

- [ ] Banco: **chamados** com número sequencial por empresa (#1, #2...), título, descrição, contato (pessoa) e
  organização, categoria, prioridade (baixa, normal, alta, urgente), situação (novo, aberto, esperando o cliente,
  esperando terceiros, resolvido, fechado), responsável (pessoa ou agente, com a pessoa que responde pelo agente), fila,
  origem (equipe, conversa, portal, central de ajuda, agente, API) e as datas que o prazo usa (aberto, primeira
  resposta, resolvido, fechado)
- [ ] **Vínculos:** cada chamado pode ser ligado a conversas (M8), a um negócio, a um projeto, a um contrato e a uma
  conta a receber; aparece na ficha de cada um e no histórico do contato (decisão 0101)
- [ ] **Linha do tempo do chamado:** respostas ao cliente, notas internas, mudanças (situação, prioridade, responsável,
  fila), anexos pelos anexos do núcleo e quem fez cada coisa (contato, pessoa, agente ou o sistema)
- [ ] "Resolvido" vira "fechado" sozinho depois de N dias sem resposta do cliente (padrão 3 dias, configurável); a
  resposta do cliente num chamado resolvido o reabre; num fechado, abre outro ligado ao anterior
- [ ] Módulo `atendimento` no catálogo, com a área, as ações e o alcance descritos acima
- [ ] API pública, MCP e webhooks (chamado criado, mudou de situação, resolvido; só os ids)
- [ ] Testes de banco (isolamento), de permissão (funcionário fora da fila não vê) e de unidade das situações

### M11-02 Categorias, filas, distribuição e prazos

- [ ] **Categorias** em árvore curta (ex.: Financeiro > Segunda via), cada uma com a fila e a prioridade padrão
- [ ] **Filas** (ex.: Suporte, Financeiro, Técnico), com as pessoas e os agentes de cada uma e o gestor; uma fila
  padrão por empresa, que nunca fica sem pessoa ativa (a tela não deixa tirar a última)
- [ ] **Distribuição:** manual (quem pega primeiro) ou por rodízio entre as pessoas disponíveis da fila; quem está de
  férias ou fora do horário fica de fora do rodízio
- [ ] **Prazos (SLA)** por prioridade e, se quiser, por categoria ou contrato: prazo da primeira resposta e prazo da
  solução, contados no **horário de atendimento** da empresa (dias, horas e feriados, decisão F). O relógio para em
  "esperando o cliente" e "esperando terceiros"
- [ ] **Avisos:** chamado novo para a fila (ou o responsável), prazo perto de estourar (padrão 80%) ao responsável e
  prazo estourado ao responsável e ao gestor da área atendimento, conforme as preferências da pessoa (app, Telegram ou
  WhatsApp), com a ordem de "nada sem dono"
- [ ] Chamados perto de estourar entram na central de prioridades do coordenador, como diz o plano
- [ ] Telas em **Atendimento > Configurações**: categorias, filas, prazos e horário de atendimento
- [ ] Testes com o relógio falso: prazo em horário útil, pausa, feriado, aviso a 80%, estouro, rodízio e "nada sem
  dono" com a fila sem ninguém disponível

### M11-03 Tela Atendimento > Chamados

- [ ] **Lista** com visões prontas (meus, da minha fila, sem responsável, vencendo hoje, estourados) e filtros
  (situação, prioridade, categoria, fila, contato, organização, período), com o prazo de cada um em cor
- [ ] **Ficha do chamado:** dados à esquerda, linha do tempo no centro e o contato, os vínculos e o histórico do contato
  ao lado; tempo real (M8-04), para duas pessoas não responderem a mesma coisa
- [ ] **Responder ao cliente pelo canal certo:** pela conversa de origem (WhatsApp ou chat do site), por e-mail (pela
  fila dos e-mails ao cliente do M10-13, com o link para responder no portal) ou só no portal. A nota interna fica bem
  diferente da resposta ao cliente na hora de escrever, como diz o plano
- [ ] **Respostas prontas** (texto salvo por categoria, com campos como o nome do contato)
- [ ] **Juntar chamados** repetidos do mesmo contato e **dividir** um chamado em dois
- [ ] Criar **tarefa** a partir do chamado (fica ligada e aparece na linha do tempo), com responsável e prazo
- [ ] Na ficha do contato, da organização, do negócio e do projeto: os chamados ligados
- [ ] Testes de tela (celular e computador), de permissão e de "a resposta vai pelo canal escolhido"

### M11-04 Chamado a partir das conversas

- [ ] Botão **"Abrir chamado"** na conversa da caixa única, que leva as últimas mensagens e liga a conversa
- [ ] **Canal de suporte:** opção no canal "toda conversa nova vira chamado" (para um número de WhatsApp ou balão só
  de suporte), com a categoria e a fila padrão do canal
- [ ] Enquanto o chamado está aberto, as mensagens novas daquela conversa entram na linha do tempo dele; a resposta da
  equipe pela caixa única também
- [ ] A **passagem para humano** (M8-06) num canal de suporte abre o chamado com o resumo do agente, em vez de só
  avisar, e o prazo começa a contar
- [ ] Testes: conversa vira chamado uma vez só, mensagem nova entra no chamado certo, conversa resolvida e chamado
  aberto, isolamento

### M11-05 Agente de suporte

Precisa da aprovação do Sandro (contratos das ferramentas e mensagens para fora).

- [ ] **Triagem:** ao abrir, um modelo barato sugere a categoria, a prioridade e o tom (cliente irritado sobe a
  prioridade), como na tabela de economia de tokens do plano; a pessoa pode trocar
- [ ] **Ferramentas dos agentes:** `listar_chamados`, `ver_chamado`, `abrir_chamado`, `responder_chamado`,
  `escrever_nota_no_chamado` e `mudar_situacao_do_chamado`, com a regra no catálogo de ações. Responder ao cliente segue
  o modo do canal (só pessoas, sugere ou sozinho) e, no portal, começa em "sugere" (decisão G)
- [ ] O agente responde com a **base de conhecimento** (M9-14) e os artigos publicados da central de ajuda (M11-06);
  quando não acha ou a confiança é baixa, passa para a fila (nunca inventa, como diz o plano)
- [ ] O agente só marca "resolvido" depois que o cliente confirma ("isso resolveu?"); sem confirmação, fica com uma
  pessoa
- [ ] Testes: triagem, cada modo, a passagem quando não sabe, a trava do "resolvido" e "nada sem dono"

### M11-06 Central de ajuda pública

- [ ] Banco: **artigos** (título, texto com imagens, categoria, situação rascunho ou publicado, quem escreveu, data) e
  **perguntas frequentes**, com a ordem dentro de cada categoria
- [ ] **Página pública** por empresa, com o logo e as cores dela: início com a busca e as categorias, página de cada
  artigo, "isto ajudou?" (sim ou não, sem login) e "não achei, falar com a equipe" (abre chamado com nome, e-mail ou
  WhatsApp, e a busca que a pessoa fez)
- [ ] O balão do site (M8-07) pode mostrar a busca da central antes da conversa, por opção no canal
- [ ] Os artigos publicados entram na busca do agente pelos mesmos trechos da base de conhecimento; rascunho nunca
- [ ] Um agente pode **sugerir um artigo** a partir de um chamado resolvido (fica em rascunho para uma pessoa
  publicar)
- [ ] Tela **Atendimento > Central de ajuda**: editar, publicar, ver os mais lidos e os com mais "não ajudou"
- [ ] Ferramentas dos agentes: `procurar_na_central` (leitura) e `sugerir_artigo` (cria rascunho)
- [ ] Testes: só publicado aparece, isolamento e vazamento da página pública, limite de pedidos no "não achei"

### M11-07 Acesso do cliente ao portal

Precisa da aprovação do Sandro (login, segurança e isolamento).

- [ ] **Perfil Cliente**, separado da equipe: o contato (pessoa) é convidado pela ficha dele, ou sozinho quando abre um
  chamado ou entra num projeto, se a empresa ligar essa opção. Não conta como usuário no plano
- [ ] **Entrada sem senha** (decisão D): link de uso único por e-mail, com validade curta, ou código pelo WhatsApp;
  sessão própria do portal, separada da sessão da equipe, com saída em todos os aparelhos
- [ ] **Ações sensíveis** (aprovar entrega, aceitar proposta, trocar o e-mail) pedem um código na hora, como diz o plano
- [ ] **Quem vê o quê:** a pessoa vê o que é dela; na organização, quem tem "vê tudo da organização" marcado na ficha vê
  os chamados, projetos e faturas da organização inteira
- [ ] Tela de **acesso ao portal** na ficha do contato: convidar, ver o último acesso, tirar o acesso
- [ ] Endereço do portal conforme a decisão C, com a marca da empresa
- [ ] Testes: link vencido e usado duas vezes recusados, cliente de uma organização não vê outra, cliente sem acesso
  depois de tirado, isolamento entre empresas e vazamento de todas as rotas do portal

### M11-08 Portal: início e chamados

- [ ] **Início** do portal: o que pede a atenção do cliente (resposta da equipe, entrega para aprovar, fatura em aberto)
- [ ] **Chamados:** abrir (categoria, título, texto e anexo, com a busca na central de ajuda antes de enviar),
  acompanhar a situação, responder, anexar e confirmar que resolveu
- [ ] O cliente vê as respostas e os comentários públicos; as notas internas nunca
- [ ] Aviso ao cliente quando a equipe responde (e-mail, e WhatsApp se ele tiver), sem mensagem em dobro com a
  conversa
- [ ] Testes de tela (celular primeiro), do que o cliente vê e não vê e de vazamento

### M11-09 Portal: projetos e entregas

- [ ] Nos projetos, a equipe marca o que é **visível ao cliente** (o projeto, as listas e as tarefas); o padrão é
  nada visível
- [ ] **Entrega para aprovação:** uma tarefa pode pedir a aprovação do cliente, com os anexos da entrega; o cliente
  aprova (com código) ou pede ajuste com o comentário, e a tarefa volta para o responsável com o aviso
- [ ] O cliente vê os projetos em que é contato (`contatos_de_projeto`), as etapas e as tarefas visíveis e comenta nelas
  (comentário público)
- [ ] Prazo da aprovação: sem resposta em N dias, o responsável pela tarefa é avisado (regra 13)
- [ ] Testes: o que não foi marcado não aparece, aprovação com código, ajuste volta para o responsável, isolamento

### M11-10 Portal: faturas, propostas e contratos

- [ ] **Faturas:** as contas a receber do cliente com cobrança (M10-05), com a situação, o link de pagamento, a segunda
  via e o recibo das pagas
- [ ] **Propostas:** as propostas enviadas a ele, com o aceite (M9-08) pelo portal
- [ ] **Contratos:** os contratos do M10-07, com a vigência e o valor do período
- [ ] Cada aba só aparece quando o módulo está ligado na empresa
- [ ] Testes: só as faturas, propostas e contratos do cliente (ou da organização, decisão D), isolamento e vazamento

### M11-11 Pesquisa de satisfação

Precisa da aprovação do Sandro (mensagens enviadas para fora sem uma pessoa a cada vez).

- [ ] **Quando pergunta:** chamado resolvido, entrega aprovada e conversa encerrada com o agente, cada um ligado ou
  desligado pela empresa
- [ ] **Como:** nota de 1 a 5 e um comentário opcional (decisão E), pelo canal do atendimento (WhatsApp, chat do site,
  e-mail ou portal), uma vez só por chamado e respeitando o horário de silêncio, o limite por contato e quem pediu
  para sair
- [ ] **Nota baixa** (1 ou 2) avisa o responsável e o gestor da área atendimento, com a opção de reabrir o chamado
- [ ] As notas ficam ligadas à pessoa ou ao agente que atendeu; nota baixa de agente fica marcada para a melhoria
  contínua dos agentes
- [ ] Ferramenta dos agentes: `ver_satisfacao` (leitura)
- [ ] Testes com o relógio falso: envio, silêncio, uma vez só, nota baixa com aviso, isolamento

### M11-12 Painel do atendimento

- [ ] Em **Atendimento > Painel**: abertos por situação e fila, vencendo e estourados, tempo médio da primeira resposta
  e da solução, chamados por categoria e satisfação média, por pessoa, agente e período
- [ ] Exportação em CSV, com as permissões de quem vê
- [ ] Testes de unidade dos cálculos (horário útil, pausa) e de permissão

### M11-13 "Falar com o suporte" vira chamado na Mago Plataforma

Antecipada do M15 Plataforma, aprovada pelo Sandro em 13/12/2026 (decisão G). **Feita em 15/12/2026** (decisão 0116):
a Mago Plataforma não é empresa no banco, então o Dono escolhe uma empresa dele para atender o suporte.

- [x] Botão novo **"Falar com o suporte"** no menu de ajuda e no aviso de erro (que hoje só mostra o número de rastreio
  para copiar), que abre um chamado no service desk da **Mago Plataforma** (M9-01), com a tela, o erro, o número de
  rastreio e os últimos passos, como diz o plano
- [x] O Dono da plataforma (e quem ele colocar na fila) atende pela mesma tela de chamados; quem abriu acompanha pelo
  próprio Mago OS
- [x] Testes: o chamado vai para a plataforma e não para a empresa, a empresa não vê os chamados das outras, "nada sem
  dono"

## Decisões do Sandro (escopo aprovado em 13/12/2026)

1. **Chamado separado da conversa (A).** Aprovado: o chamado é uma coisa nova, ligada a uma ou mais conversas, e não
   uma conversa com prazo. Assim ele junta WhatsApp, portal e e-mail, existe sem conversa (aberto pela equipe ou pelo
   portal) e a conversa de vendas segue como está.
2. **Chamado por e-mail recebido (B).** Aprovado: deixar para o M13, com o agregador de e-mail: no M11 a equipe já
   responde por e-mail, e o e-mail leva o link para o cliente responder no portal.
3. **Endereço do portal e da central de ajuda (C).** Aprovado: `portal.osmago.com/<empresa>` e
   `ajuda.osmago.com/<empresa>`, com a marca da empresa, e o domínio próprio (portal.empresa.com.br) no M13, junto com
   o domínio próprio dos e-mails. Os dois endereços novos pedem registros no DNS da Cloudflare, criados só com a
   aprovação escrita do Sandro na hora (regra de DNS do projeto).
4. **Entrada do cliente e organização (D).** Aprovado: link por e-mail e, como opção, código pelo WhatsApp, sem
   senha; e "vê tudo da organização" desligado por padrão, marcado pela equipe só para quem pode ver tudo (ex.: o
   sócio ou o financeiro do cliente).
5. **Tipo de pesquisa (E).** Aprovado: só a nota de 1 a 5 depois de cada atendimento (CSAT) no M11. O NPS ("de 0 a 10,
   indicaria?") vai para o M14 Organização, junto com os indicadores (decidido pelo Sandro em 13/12/2026); as
   pesquisas avulsas ficam para depois.
6. **Horário do prazo (F).** Aprovado: contar o prazo no horário de atendimento da empresa, com os feriados
   cadastrados à mão (com um botão para trazer os nacionais do ano), e não 24 horas por dia.
7. **Agente no portal e suporte da plataforma (G).** Aprovado: o agente responde no portal em "sugere" por padrão (a
   empresa pode mudar para "sozinho"), e a M11-13 entra neste marco, antecipada do M15 Plataforma: é pequena, usa o
   mesmo service desk e põe a Nolask para usar os chamados de verdade.
