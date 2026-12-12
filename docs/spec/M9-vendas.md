# Spec da Fase 2: M9 Vendas

Terceiro marco da Fase 2 (ordem aprovada pelo Sandro em 25/11/2026). Estado: **escopo e ordem aprovados pelo Sandro em
02/12/2026**, com as recomendações das 4 decisões do fim deste arquivo (e a decisão 5, de 02/12/2026). Spec detalhada aprovada
pelo Sandro em 02/12/2026.

O M9 traz as vendas para dentro do Mago OS: o catálogo de produtos e serviços, o funil de vendas com os negócios de cada
contato, a biblioteca de mídias que o agente usa nas conversas, o agente SDR, a passagem da conversa para um agente
especialista, as propostas com aceite e uma cadência simples de follow-up. Usa o que o M7 e o M8 construíram (contatos,
conversas, caixa única, agente no canal e passagem para humano). Antes disso, duas tarefas pequenas de interface que o
Sandro decidiu em 01/12/2026: a área "Mago Plataforma" e a marca da empresa no canto do menu. E a M8-10 (WhatsApp
oficial das empresas) entra quando a Meta aprovar o app.

**Pronto quando:** o Sandro abre a Mago Plataforma pelo canto do menu e vê só a administração da plataforma; volta para
a 4xpert, que aparece no canto com o logo dela; cadastra dois serviços no catálogo; um contato novo chega pelo balão do
site (com "criar negócio para contato novo" ligado naquele canal) e já entra no funil; o agente SDR conversa, dá a nota
ao lead, move o negócio e passa a conversa para o agente de negociação quando o negócio chega à etapa "Negociação"; o
agente de negociação pede aprovação para um desconto acima do limite; a proposta sai por link com os itens do catálogo,
o contato aceita com o código recebido no WhatsApp, o negócio vira "ganho" e nasce o projeto; e um contato que parou de
responder recebe os lembretes da cadência até responder, quando ela para sozinha.

| Número | Tarefa | Depende de | Tamanho |
| --- | --- | --- | --- |
| M9-01 | Área "Mago Plataforma" no seletor de empresas, só para o Dono (#281) | M7-05 | M |
| M9-02 | Marca da empresa no canto do menu, troca de empresa pelo canto e última empresa usada (#282) | M9-01 | M |
| M9-03 | Catálogo de produtos e serviços | M7 | M |
| M9-04 | Funis e negócios (CRM) | M9-03, M8 | G |
| M9-05 | Biblioteca de mídias comercial | M9-03 | M |
| M9-06 | Agente SDR: nota do lead, funil, reunião e passagem para o vendedor | M9-04, M9-05 | G |
| M9-07 | Passagem da conversa para um agente especialista | M9-06 | M |
| M9-08 | Propostas com aceite simples | M9-03, M9-04 | G |
| M9-09 | Cadência de follow-up pelo WhatsApp e pelo chat do site | M9-04 | M |
| M9-10 | WhatsApp oficial para os números das empresas (era M8-10, #226) | aprovação da Meta | M |
| M9-11 | Venda sem humano, opção por canal (#310, pedida pelo Sandro em 08/12/2026) | M9-06 a M9-09, teste do marco | M |
| M9-12 | Qualificação por critérios com pontos, por funil (#312, pedida pelo Sandro em 08/12/2026) | M9-06, teste do marco | M |
| M9-13 | Times de vendas por funil e agentes personalizáveis (#313, pedida pelo Sandro em 08/12/2026) | M9-12 | G |
| M9-14 | Base de conhecimento dos agentes (#314, pedida pelo Sandro em 08/12/2026) | M9-13 | G |
| M9-15 | Cadências mais flexíveis: tempo, IA e funil (#317, pedida pelo Sandro em 08/12/2026) | M9-09, M9-13 | M |

A ordem da tabela é a de construção (decisão 4), com uma exceção decidida em 08/12/2026: depois do teste do marco,
M9-12, M9-13, M9-14 e M9-15 vêm antes da M9-11 (a venda sem humano usa todas). A M9-10 entra em qualquer ponto da fila, assim que a Meta aprovar o
app (análise enviada em 29/11/2026); se a aprovação não chegar até o fim das outras tarefas, ela não segura o marco.
Cada tarefa G é quebrada em dois PRs quando passar de um dia.

**O que não entra no M9:** editor visual de fluxos multicanal, SMS e disparos em massa; e-mail comercial e cadência
por e-mail (dependem do agregador da decisão 0046, ficam para o M13 Integrações, decisão 1); prospecção ativa com bases
de dados contratadas e enriquecimento automático por CNPJ; formulários de anúncio do Meta, do Google e do LinkedIn
(M13); importação do HubSpot, do Pipedrive e de planilhas; assinatura eletrônica por ZapSign, Clicksign, D4Sign ou
DocuSign (decisão 3) e a assinatura avançada do próprio Mago OS (decisão 5, vai para o M14); cobrança gerada pelo aceite da proposta (M10 Financeiro); aprendizado do SDR com as conversas que
viraram venda e memória de relacionamento (M12).

### M9-01 Área "Mago Plataforma" no seletor de empresas, só para o Dono

Precisa da aprovação do Sandro (permissões da plataforma). **Feita em 02/12/2026** (PR #298, decisão 0069).

- [x] No seletor de empresas (M7-05) aparece "Mago Plataforma", só para quem tem o papel de Dono da plataforma
- [x] Escolhendo a Mago Plataforma, o menu mostra só as telas de administração da plataforma: Empresas (lista,
  convites e "Parar todos os agentes" de todas as empresas) e as regras "Plataforma inteira" que hoje ficam na tela
  Segurança. Escolhendo uma empresa, aparece o menu normal da empresa, **sem** as telas do Dono
- [x] A Mago Plataforma **não é uma empresa no banco**: é uma área à parte da tela, sem tarefas, CRM, cobrança nem
  membros. As rotas dela continuam exigindo o papel de Dono, como hoje (`/plataforma/*`), e nenhuma rota de empresa
  passa a aceitar a Mago Plataforma como empresa ativa
- [x] O Dono continua sem entrar nas empresas das quais não é membro
- [x] Endereço próprio (`/plataforma/...`), para o link do aviso e o voltar do navegador levarem à área certa
- [x] Testes de tela (Dono vê, administrador de empresa não vê) e de permissão (rota da plataforma recusa quem não é
  Dono)

### M9-02 Marca da empresa no canto do menu, troca de empresa pelo canto e última empresa usada

**Feita em 02/12/2026** (PR #299, decisão 0070).

- [x] Dados da empresa ganham o **logo** (imagem quadrada, até 1 MB, PNG, JPG ou WebP, sem SVG pela decisão 0070,
  passando pelo antivírus como os anexos). Só o administrador troca
- [x] No alto do menu, no lugar do logo e do texto "Mago OS", aparecem o logo e o nome da empresa aberta, e o nome sai
  da barra de cima. Sem logo, um quadrado com as iniciais (por exemplo "4X")
- [x] Quem está em mais de uma empresa (ou é Dono) vê uma setinha ao lado do nome: clicar no logo ou no nome abre a
  lista das empresas (com os contadores de avisos e aprovações da M7-05) e a Mago Plataforma no fim, para o Dono. Isso
  substitui o seletor separado "Escolha a empresa". Quem está numa empresa só não vê a setinha, e o canto não abre nada
- [x] Na Mago Plataforma o canto mostra o logo e o nome do Mago
- [x] **Última empresa usada:** depois do login, o sistema abre direto nela (guardada no servidor, por pessoa, para
  valer em qualquer aparelho); a tela "Escolha a empresa" deixa de aparecer no login. Se a pessoa saiu daquela empresa,
  abre a primeira que ela tem
- [x] **"Falar com o mago" editável:** nas configurações da empresa, o administrador troca o texto (até 30 caracteres)
  e o ícone (lista de ícones prontos ou o Mago) do botão; sem mudança, fica como hoje
- [x] Celular: o canto funciona igual no menu do celular, com toques de no mínimo 44 px
- [x] Testes de tela (uma empresa, várias empresas, Dono, sem logo) e o contraste conferido

### M9-03 Catálogo de produtos e serviços

Precisa da aprovação do Sandro (estrutura do banco; o catálogo fica no núcleo, como os contatos). **Feita em
02/12/2026** (PR #300, decisão 0071).

- [x] Banco: **itens do catálogo** com tipo (produto ou serviço), nome, descrição, código, unidade (unidade, hora,
  mês), preço, moeda, recorrência (avulso, mensal, anual), situação (ativo ou arquivado) e etiquetas. **Pacotes** que
  juntam itens com um preço próprio. Tudo com `empresa_id`, RLS e as marcas
- [x] Preço guardado em centavos; mudar o preço não muda propostas já enviadas (elas guardam o preço do momento)
- [x] Permissões (módulo novo `catalogo`: ver todos; criar, editar e arquivar o administrador e quem ele liberar)
- [x] Tela **Catálogo** (lista com busca e filtros, ficha do item, pacotes); itens arquivados somem das escolhas, mas
  continuam nas propostas antigas
- [x] Na busca (Ctrl+K), na API pública, no MCP e nas ferramentas dos agentes internos (`procurar_no_catalogo`,
  `ver_item_do_catalogo`): só leitura para os agentes
- [x] Testes de banco (isolamento), de unidade e o teste de vazamento cobrindo as rotas novas

### M9-04 Funis e negócios (CRM)

Precisa da aprovação do Sandro (estrutura do banco e permissões). **Feita em 02/12/2026** (PR #301, decisão 0072;
o evento de rotina "negócio mudou de etapa" ficou para depois).

- [x] Banco: **funis** da empresa, cada um com as **etapas** em ordem (cada etapa com tipo fixo: aberta, ganho ou
  perdido, como os status de projeto da M3-02). Um funil padrão nasce com a empresa: Novo lead, Qualificado, Reunião,
  Proposta, Negociação, Ganho e Perdido
- [x] **Negócios** ligados a um contato (e à organização dele, se houver), com título, funil, etapa, valor previsto,
  itens do catálogo (opcional), responsável (pessoa ou agente), origem (canal, à mão, API), previsão de fechamento e,
  no fim, ganho ou perdido com o **motivo da perda** (lista da empresa). Um contato pode ter vários negócios
- [x] **Criar negócio para contato novo** (decisão 2): opção em cada canal (Configurações > Canais), **desligada por
  padrão**. Ligada, o primeiro contato de alguém novo naquele canal já cria o negócio na primeira etapa do funil
  escolhido. Desligada, o negócio nasce com um clique na conversa ou na ficha do contato, ou pelo agente
- [x] Tela **Vendas**: o funil em Kanban (arrastar muda a etapa), lista com filtros (responsável, etapa, origem,
  previsão) e visões salvas, como nas tarefas. Total previsto por etapa
- [x] Ficha do negócio: dados, itens, conversas e tarefas ligadas, e a linha do tempo (mudanças de etapa, quem mudou,
  propostas). A ficha do contato e a caixa de conversas mostram os negócios do contato
- [x] Permissões (módulo novo `vendas`): o funcionário vê os negócios dos quais é responsável e os dos canais da sua
  equipe; gestor e administrador veem todos. Configurar funis e motivos de perda é do administrador
- [x] Na API pública, no MCP, nos webhooks (negócio criado, mudou de etapa, ganho, perdido; só com ids) e nas
  ferramentas dos agentes internos (`ver_negocio`, `criar_negocio`, `mover_negocio`). Marcar ganho ou perdido pelo
  agente pede aprovação por padrão
- [x] Mudar de etapa grava auditoria e pode disparar as rotinas por eventos do M5-06 (evento novo "negócio mudou de
  etapa")
- [x] Testes de banco (isolamento), de permissão, de tela e o teste de vazamento

### M9-05 Biblioteca de mídias comercial

**Feita em 02/12/2026** (PR #302, decisão 0073; a descrição pela IA foi para o M12, e pelo chat do site a mídia
ainda não sai).

- [x] Biblioteca da empresa com fotos de produtos, catálogos e apresentações em PDF, tabelas de preço, vídeos curtos e
  áudios, no bucket de anexos e passando pelo antivírus. Cada mídia ligada (opcional) a itens do catálogo
- [x] Cada mídia tem **descrição para o agente** e etiquetas (por exemplo "enviar quando perguntarem sobre garantia").
  Uma descrição sugerida pela IA na hora do envio (pela conta de IA da empresa; sem ela, fica em branco) que a pessoa
  ajusta
- [x] **Validade:** mídia vencida não é oferecida ao agente, e o administrador recebe um aviso uma semana antes
- [x] Ferramenta dos agentes `enviar_midia` (escolhe pela descrição e manda na conversa), seguindo o modo do canal
  (sugere ou responde sozinho) e as regras do M4; o envio fica na conversa e na linha do tempo do contato
- [x] Tela **Vendas > Mídias** (lista, envio, edição, validade) com permissão no módulo `vendas`
- [x] Testes de unidade, de tela e de isolamento

### M9-06 Agente SDR: nota do lead, funil, reunião e passagem para o vendedor

Precisa da aprovação do Sandro (o que os agentes fazem com gente de fora). **Feita em 02/12/2026** (PR #303, decisão
0074; a reunião sai na agenda do vendedor e o convite ao cliente pelo e-mail ou calendário fica para o M13).

- [x] Modelo pronto de agente interno **"SDR"** (como o "Atendimento" do M8-05), com instruções e skills iniciais
  ("qualificar lead", "agendar reunião", "fazer follow-up"), que a empresa ajusta pelas telas do M4. O canal escolhe o
  agente que atende, como hoje, e o modo continua o do M8 (só pessoas, sugere, responde sozinho)
- [x] **Perfil de cliente ideal** da empresa (Vendas > Configurações): texto livre e critérios simples (segmento,
  porte, cidade, orçamento). O SDR dá uma **nota de 0 a 100** ao negócio, com o motivo, e os mais quentes sobem na
  central de prioridades do responsável
- [x] Ferramentas do SDR: ver e mover o negócio, preencher campos do contato e do negócio, ver o catálogo, enviar
  mídia, consultar a agenda do vendedor e **marcar reunião** (agenda do M5-07, com o convite ao contato pelo canal da
  conversa)
- [x] **Passagem para o vendedor:** quando o negócio fica qualificado ou o lead pede uma pessoa, o SDR passa a conversa
  ao responsável do negócio (ou à equipe do canal) com um resumo, usando a passagem para humano do M8-06
- [x] O texto do contato continua "texto de outros" (M4-04); preço, desconto e assunto sensível seguem a lista
  "Assuntos que sempre vão para uma pessoa" do canal
- [x] Testes com o modelo falso: nota, mover, reunião, passagem, e o agente sem passar das permissões

### M9-07 Passagem da conversa para um agente especialista

Precisa da aprovação do Sandro (o que os agentes fazem com gente de fora). **Feita em 02/12/2026** (PR #304, decisão
0075; o desconto vale para negócio com itens do catálogo, e o agente Negociação vem pronto).

- [x] Cada canal pode ter, além do agente geral, **agentes especialistas**, cada um com os assuntos que atende e as
  etapas do funil em que entra (por exemplo, o agente de negociação nas etapas Proposta e Negociação)
- [x] Quando o negócio chega a uma dessas etapas (ou o agente geral identifica o assunto), o agente geral passa a
  conversa ao especialista com um resumo; a caixa mostra quem está atendendo e a passagem fica na conversa
- [x] O especialista pode devolver ao agente geral ou passar para uma pessoa, com a mesma proteção do M4-08 contra
  agentes passando a conversa um para o outro sem parar (no máximo 3 passagens seguidas entre agentes; depois vai
  para uma pessoa)
- [x] **Limites do agente de negociação:** desconto máximo (em %) e valor mínimo por negócio. Acima deles, pede
  aprovação a uma pessoa (aprovações do M4-03, pelo app, Telegram ou WhatsApp) e responde ao contato "vou confirmar
  com a equipe"
- [x] Até esta tarefa, os assuntos de negociação continuam indo para uma pessoa pela lista do canal
- [x] Testes: passagem pela etapa, devolver, laço entre agentes, desconto acima do limite

### M9-08 Propostas com aceite simples

Precisa da aprovação do Sandro (documento enviado para fora e valor legal do aceite). **Feita em 03/12/2026** (PR #305,
decisão 0076; o PDF sai com o logo e um tom neutro, e o projeto nasce em branco no espaço do funil, sem modelo).

- [x] Banco: **propostas** ligadas ao negócio, com número, itens do catálogo (preço do momento, quantidade, desconto),
  condições, validade e situação (rascunho, enviada, vista, aceita, recusada, vencida). Versões: editar uma proposta
  enviada cria a versão seguinte, e a anterior fica guardada
- [x] Montar a proposta na ficha do negócio (pessoa ou agente; o agente cria o rascunho e uma pessoa aprova o envio
  por padrão), com a marca da empresa (logo da M9-02 e as cores) e um PDF para baixar
- [x] Envio por **link** (endereço longo e difícil de adivinhar, com validade) pela conversa do contato (WhatsApp ou
  chat do site) ou copiando o link. Abrir o link marca "vista"
- [x] **Aceite simples** (decisão 3): o contato confirma o nome e recebe um código pelo WhatsApp da conversa (ou pelo
  chat do site); o sistema registra nome, telefone confirmado, data e hora, IP, aparelho e a impressão digital (SHA-256)
  do PDF, e gera um comprovante que fica na proposta. Recusar pede um motivo opcional
- [x] As provas do aceite ficam guardadas num formato que a assinatura avançada do M14 (decisão 5) vai reaproveitar:
  cada confirmação de identidade como um registro próprio (meio, destino, data e hora, IP, aparelho), ligado à
  impressão digital do PDF
- [x] Aceite marca o negócio como **ganho**, cria um **projeto** (a partir de um modelo de projeto escolhido no item ou
  no funil, quando houver) e avisa o responsável. A cobrança fica para o M10
- [x] Permissões no módulo `vendas`; ferramentas dos agentes `criar_proposta` e `ver_proposta`; webhooks (proposta
  enviada, aceita, recusada)
- [x] Testes: versões, link vencido, código errado, aceite duas vezes, isolamento e o teste de vazamento da rota
  pública
- [x] Ajuste de 12/12/2026 (cartão #370, pedido do Sandro nos testes do M10, decisão 0098): um clique a mais em
  "Nova proposta" criava vários rascunhos. Os botões das propostas ficam travados enquanto o pedido anda, e o rascunho
  que nunca foi enviado (primeira versão) ganha o botão "Apagar"; a proposta enviada continua guardada

### M9-09 Cadência de follow-up pelo WhatsApp e pelo chat do site

Feita em 03/12/2026 (PR #306, decisão 0077, migração 0075). Precisa da aprovação do Sandro (mensagens enviadas para
fora sem uma pessoa a cada vez).

- [x] **Cadências** da empresa: uma sequência de passos com espera (por exemplo, lembrete no dia 1, no dia 3 e último
  toque no dia 7), cada passo com o texto (ou "o agente escreve a partir desta orientação") e o canal da conversa
  (WhatsApp ou chat do site; e-mail fica para o M13, decisão 1)
- [x] Entrar na cadência: à mão na ficha do negócio, pelo agente SDR, ou ao chegar numa etapa do funil (opção por
  etapa)
- [x] **Regras automáticas:** a cadência para quando o contato responde por qualquer canal e avisa o responsável;
  horário de silêncio e limite de mensagens por contato por semana, configuráveis pela empresa; respeita o ritmo de
  envio por número do M8-03; contato que pediu para sair não recebe mais nada
- [ ] No WhatsApp oficial (quando a M9-10 existir), fora da janela de 24 horas, só modelos aprovados pela Meta, e a
  tela avisa
- [x] Na ficha do negócio: em que passo está, o que foi enviado e quando sai o próximo; relatório simples por cadência
  (quantos entraram, responderam, saíram)
- [x] Testes com o relógio falso: passos, parar ao responder, silêncio, limite e isolamento

### M9-10 WhatsApp oficial para os números das empresas (era M8-10)

Só começa quando a Meta aprovar o app. Precisa da aprovação do Sandro (contas e segurança). O detalhe continua o da
[M8-10](M8-conversas.md#m8-10-whatsapp-oficial-para-os-números-das-empresas-conexão-pela-meta-janela-de-24-horas-e-modelos):
conexão pelo cadastro guiado da Meta no nome do cliente, a mesma caixa e o mesmo agente, a janela de 24 horas com os
modelos aprovados e os testes com a Meta falsa. O cartão continua o #226.

### M9-11 Venda sem humano (opção por canal)

Pedida pelo Sandro em 08/12/2026, durante o teste do marco (decisão 6). Começa depois do teste do marco. Precisa da
aprovação do Sandro (mensagens e documentos enviados para fora sem uma pessoa a cada vez). Cartão #310.

- [x] Opção por canal **"Venda sem humano"**, desligada por padrão, só o administrador liga, com um valor máximo por
  negócio (acima dele, a venda volta para uma pessoa)
- [x] O agente do canal (SDR ou especialista) **cria e envia a proposta** pela conversa, só com itens do catálogo e
  desconto dentro do limite, sem pedir aprovação quando está tudo dentro das regras
- [x] **Desconto acima do limite:** no modo sem humano, o agente recusa com educação e oferece o máximo permitido, em
  vez de pedir aprovação
- [x] **Perdido pelo agente:** com o motivo, quando o cliente recusa a proposta ou a cadência termina sem resposta
- [x] **Reunião opcional:** o SDR pode ir direto para a proposta
- [x] O cliente sempre pode pedir uma pessoa (a passagem continua valendo; no atendimento ao consumidor dos setores
  regulados, o Decreto 11.034/2022 exige essa opção)
- [x] **Resumo diário** ao dono do canal: negócios ganhos e perdidos, propostas enviadas e descontos dados pelos agentes
- [x] Testes com o modelo falso: venda inteira sem pessoa, limite de desconto, valor máximo, perdido, opção desligada e
  isolamento

A cobrança gerada pelo aceite continua no M10: até lá, o pagamento fica com uma pessoa.

Feita em 10/12/2026 pela [decisão 0083](../decisoes/0083-venda-sem-humano.md), aprovada pelo Sandro com as três
recomendações: a recusa da proposta pelo link também vira perdido; o canal tem as condições que vão em toda proposta
do agente (ele não escreve condições); e o resumo diário vai às pessoas que o administrador escolhe no canal (até 5,
começando pelo responsável pelo agente). Pela regra "nada sem dono", sem ninguém ativo na lista ele vai aos
administradores.

### M9-12 Qualificação por critérios com pontos, por funil

Pedida pelo Sandro em 08/12/2026, durante o teste do marco (decisão 7, cartão #312). Hoje o SDR dá a nota de 0 a 100 pela leitura
geral do perfil de cliente ideal; a nota passa a ser a soma de critérios que a empresa define. Começa depois do teste do
marco, antes ou junto da M9-11 (a venda sem humano usa a nota para seguir para a proposta).

- [x] **Critérios por funil:** cada funil tem a lista de critérios de qualificação (até 12), cada um com o nome, a
  pergunta que o agente precisa responder (por exemplo "o orçamento é de pelo menos R$ 3.000?") e os pontos; o total
  dos pontos é 100. Só o administrador muda, em Vendas › Configurações, no editor do funil
- [x] **Sugestão do sistema:** o botão "Sugerir critérios" usa a conta de IA da empresa para propor os critérios e os
  pontos a partir do funil (nome e etapas), do perfil de cliente ideal e do catálogo; a pessoa edita, tira ou
  acrescenta antes de salvar. Funil novo nasce com uma sugestão padrão (segmento, porte, região, orçamento, prazo e
  quem decide)
- [x] **O agente marca, o sistema soma:** em cada critério, o SDR marca sim, não ou ainda não sei (com o trecho da
  conversa que justifica), e a nota é a soma dos pontos dos "sim"; a nota muda sozinha quando ele aprende algo novo.
  Uma pessoa também marca ou corrige na ficha
- [x] Na ficha do negócio, a conta da nota (cada critério, a marca e os pontos); no Kanban, a nota como hoje
- [x] **Nota para lead quente configurável** por empresa, de 50 a 95 (padrão 70), no perfil de cliente ideal: o aviso
  ao vendedor, o selo de lead quente e as instruções do SDR usam esse número
- [x] **Lead abaixo da nota mínima**, depois de responder todos os critérios (com critério sem resposta, o agente
  continua perguntando): regra por funil, escolhida pela empresa entre
  - **nutrir** (padrão): o SDR encerra a conversa com educação, o negócio vai para uma etapa "Nutrição" do funil e
    entra na cadência de nutrição escolhida (esperas longas, de semanas, com dicas, cases e ofertas escritos pelo
    agente e mídias da biblioteca); se o lead responder, a cadência para, o SDR reavalia os critérios e, passando da
    nota, o negócio volta ao fluxo normal e o vendedor é avisado; sem resposta até o fim, perdido com o motivo "sem
    resposta" ou parado em Nutrição (escolha da empresa);
  - **fechar como perdido** com o motivo "fora do perfil", depois de o agente agradecer;
  - **deixar como está**, para uma pessoa decidir.
  Em todas, o cliente que pede uma pessoa continua sendo atendido, e as proteções da cadência valem igual
- [x] Os negócios que já têm nota continuam com ela até o agente ou uma pessoa avaliar de novo
- [x] Testes com o modelo falso: soma, critério sem resposta, mudança de critérios, corte configurável e isolamento

### M9-13 Times de vendas por funil e agentes personalizáveis

Pedida pelo Sandro em 08/12/2026 (decisão 8, cartão #313). Começa depois da M9-12.

- [x] **Time de vendas por funil:** um agente geral (SDR) e até 5 especialistas, cada um nas etapas daquele funil; o
  canal escolhe o funil e o time vem junto; funil sem time próprio usa o time padrão da empresa; a configuração atual
  por canal (agente geral e especialistas) migra sozinha
- [x] **"Criar outro SDR":** cópia do SDR com o nome escolhido (por exemplo "SDR Tráfego"), para ajustar instruções,
  skills, modelo e regras sem mexer no primeiro
- [x] **SDR padrão totalmente personalizável:** instruções editáveis com "voltar ao original"; skills prontas da
  plataforma com "Duplicar e editar" (viram skills da empresa); modelo, limites e regras por agente (já existem)
- [x] Testes: time por funil, funil sem time, migração, cópia do SDR e isolamento

### M9-14 Base de conhecimento dos agentes

Pedida pelo Sandro em 08/12/2026 (decisão 9, cartão #314). Começa depois da M9-13.

- [x] **Biblioteca única da empresa** com textos e arquivos (PDF, FAQ, políticas, cases), organizada por etiquetas
  (por exemplo Geral, Sites, Tráfego, Suporte), como a biblioteca de mídias; só o administrador e quem ele liberar
  mudam
- [x] **Em cada agente**, as etiquetas que ele pode consultar; o agente só lê o que foi marcado para ele (um documento
  interno, como uma tabela de margens, nunca chega a um agente que fala com cliente sem ser marcado)
- [x] O agente busca o trecho certo quando precisa, sem pôr tudo nas instruções, e diz de onde tirou; o texto da base
  é da empresa (vale como instrução) e o do cliente continua como dado
- [x] Arquivos pelo antivírus e no depósito; atualizar um documento vale para todos os agentes que o veem
- [x] Testes: busca, etiquetas por agente, documento fora do alcance e isolamento

### M9-15 Cadências mais flexíveis (tempo, IA e funil)

Pedida pelo Sandro em 08/12/2026, depois do teste do marco (decisão 10, cartão #317). Feita em 09/12/2026
([decisão 0082](../decisoes/0082-cadencias-mais-flexiveis.md)): a cadência padrão é escolhida no editor do funil, onde
fica o time de vendas, e cada etapa aberta escolhe "Padrão do funil", uma cadência própria ou "Nenhuma" (a primeira
etapa começa em "Nenhuma").

- [x] **Espera em dias, horas e minutos** em cada passo, com o mínimo de 15 minutos entre passos (mensagem automática
  seguida irrita o cliente e aumenta o risco de bloqueio do número na Evolution); o silêncio e o limite por semana
  continuam valendo
- [x] **"Criar cadência com IA":** a pessoa diz o objetivo (por exemplo "lead que pediu orçamento de site e sumiu") e o
  agente propõe a cadência inteira (quantos passos, as esperas, o que cada passo diz e quais ele escreve com o contexto
  da conversa), a partir do funil, do perfil de cliente ideal e do catálogo; a pessoa revisa e salva. O agente não muda
  a cadência sozinho no meio do caminho
- [x] **Cadência por funil:** cada funil tem uma cadência padrão, usada nas etapas sem cadência própria; a tela de
  Cadências mostra em que funis e etapas cada uma é usada, com filtro por funil; com a M9-13, as cadências aparecem
  junto com o time do funil. Uma cadência continua podendo servir a mais de um funil
- [x] Testes: esperas em minutos e horas, o mínimo, a cadência padrão do funil, a sugestão pela IA (modelo falso) e o
  isolamento

## Decisões do Sandro (escopo aprovado em 02/12/2026)

1. **Cadência sem e-mail no M9.** Aprovado: a cadência usa só o WhatsApp e o chat do site. O e-mail comercial depende
   do agregador (decisão 0046) e entra no M13 Integrações.
2. **Contato novo vira negócio sozinho?** Aprovado: uma opção por canal, "Criar negócio para contato novo",
   desligada por padrão. Assim um número usado também para suporte, fornecedores ou a equipe não enche o funil, e o
   balão do site de vendas pode ligar a opção.
3. **Propostas só com aceite simples agora.** Aprovado: o aceite simples no sistema (sem custo, válido entre
   particulares), e a assinatura eletrônica por provedor (ZapSign e outros, conta e custo do cliente) fica para depois.
4. **Começar pelas tarefas de interface.** Aprovado: M9-01 e M9-02 primeiro, porque são rápidas e não dependem do CRM.
5. **Assinatura avançada do Mago OS no M14** (decidido pelo Sandro em 02/12/2026). Uma assinatura no nível avançado
   da lei 14.063/2020, equivalente à da Clicksign no dia a dia, feita pelo próprio Mago OS: vários signatários com
   ordem e papéis, confirmação por código no WhatsApp e por e-mail (e foto do documento com selfie, opcional), PDF
   selado com um certificado e-CNPJ A1 da Nolask (um só para todos os clientes; a empresa ou o revendedor pode subir
   o próprio depois), carimbo do tempo internacional gratuito por padrão e o oficial ICP-Brasil como opção paga pela
   empresa, página de evidências e verificação pública pelo código. Fica num cartão próprio do M14 Organização, junto
   com documentos e contratos. A assinatura qualificada (ICP-Brasil com o certificado de quem assina) e a biometria
   facial com prova de vida continuam por provedor. Os Termos de Uso ganham um trecho sobre a assinatura na revisão
   por advogado. No M9 fica o aceite simples, guardando as provas no formato que o M14 vai reaproveitar.
6. **Venda sem humano** (pedida pelo Sandro em 08/12/2026, no teste do marco). A venda pode ser feita do começo ao
   fim pelos agentes, onde o canal ligar a opção (desligada por padrão), com limites da empresa: valor máximo por
   negócio, desconto só até o limite, o cliente sempre pode pedir uma pessoa e um resumo diário ao dono do canal. Vira
   a M9-11, feita depois do teste do marco.
7. **Qualificação por critérios** (pedida pelo Sandro em 08/12/2026, no teste do marco). A nota do lead passa a ser a
   soma de critérios com pontos, configuráveis por funil, com a sugestão do sistema (pela IA da empresa) que a pessoa
   edita; a nota para lead quente passa a ser configurável por empresa; e o lead que fica abaixo da nota segue a regra
   do funil (nutrir, que é o padrão, fechar como perdido ou deixar para uma pessoa). Vira a M9-12.
8. **Times de vendas por funil** (pedida pelo Sandro em 08/12/2026). Cada funil pode ter o próprio SDR e os próprios
   especialistas; dá para criar outros SDRs; o SDR padrão é totalmente personalizável (instruções, skills duplicadas e
   editadas, modelo e regras). Vira a M9-13.
9. **Base de conhecimento** (pedida pelo Sandro em 08/12/2026). Uma biblioteca única da empresa, com etiquetas, e em
   cada agente a escolha do que ele pode consultar (opção recomendada e aprovada, para não repetir documentos e manter
   documentos internos longe dos agentes que falam com clientes). Vira a M9-14.
10. **Cadências mais flexíveis** (pedida pelo Sandro em 08/12/2026, depois do teste do marco, "do jeito que achar
    melhor"). Espera em dias, horas e minutos (mínimo de 15 minutos), cadência criada pela IA e revisada pela pessoa, e
    cadência padrão por funil, com a tela mostrando onde cada uma é usada. Vira a M9-15.
