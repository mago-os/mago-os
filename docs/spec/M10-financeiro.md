# Spec da Fase 2: M10 Financeiro do dia a dia

Quarto marco da Fase 2 (ordem aprovada pelo Sandro em 25/11/2026). Estado: **escopo, ordem e as 4 recomendações do fim
deste arquivo aprovados pelo Sandro em 10/12/2026**, com o Stripe fora do M10 (resposta dele no mesmo dia). As
subtarefas abaixo detalham o escopo aprovado; mudança de escopo continua precisando da aprovação dele. **Concluído em
12/12/2026**: o Sandro fez o teste do marco em teste.osmago.com nos dias 11 e 12/12, com o Asaas de testes (Sandbox):
contas e plano de contas, despesa e receita parcelada no fluxo de caixa, o Asaas ligado, a proposta aceita virando
cobrança Pix paga com baixa automática e tarifa, o contrato recorrente gerando a cobrança do mês, a régua lembrando a
cobrança atrasada até o pagamento e o reembolso com recibo decidido pelo agente dentro do teto. Deu o M10 por testado.
Os únicos ajustes foram no roteiro do teste (a lista de contas mostra o saldo inicial; o saldo de hoje fica no fluxo de
caixa).

O M10 traz o dinheiro da empresa para dentro do Mago OS: as contas bancárias e o plano de contas, as contas a pagar e
a receber, o fluxo de caixa, as cobranças por boleto, Pix, cartão e link pelo Asaas da própria empresa, a cobrança que
nasce do aceite da proposta (pendente desde o M9), as mensalidades e contratos e a régua de cobrança. São as 7
funcionalidades da Fase 2 do "Módulo de gestão financeira" do plano, mais a cobrança do aceite. Usa o que o M7, o M8 e
o M9 construíram (contatos, conversas, cadências, catálogo, negócios e propostas).

**Pronto quando:** a 4xpert cadastra as contas bancárias e o plano de contas, lança uma despesa e uma receita parcelada
e vê o fluxo de caixa previsto; liga a conta Asaas dela (no ambiente de testes do Asaas); uma proposta aceita gera a
cobrança Pix, enviada pelo WhatsApp da conversa, e o pagamento simulado dá baixa sozinho e avisa o responsável; uma
mensalidade recorrente gera a cobrança do mês; e uma cobrança atrasada recebe os lembretes da régua até ser paga,
quando eles param sozinhos.

| Número | Tarefa | Depende de | Tamanho |
| --- | --- | --- | --- |
| M10-01 | Plano de contas, centros de custo, contas bancárias e caixas | M9 | M |
| M10-02 | Contas a pagar e a receber: vencimentos, parcelas, comprovantes e baixa manual | M10-01 | G |
| M10-03 | Transferências, saldo consolidado e fluxo de caixa realizado e previsto | M10-02 | M |
| M10-04 | Camada de pagamentos e conector Asaas, com baixa automática | M10-02 | G |
| M10-05 | Cobranças por boleto, Pix, cartão e link de pagamento, enviadas ao contato | M10-04 | M |
| M10-06 | Cobrança gerada pelo aceite da proposta, inclusive na venda sem humano | M10-05 | M |
| M10-07 | Recorrência e contratos: mensalidades, vigência e reajuste anual | M10-05 | G |
| M10-08 | Régua de cobrança enviada por agente, que para sozinha quando o pagamento chega | M10-05 | M |
| M10-09 | Caixa única de arquivos recebidos, para qualquer canal | M10-02 | M |
| M10-10 | WhatsApp da equipe recebe fotos e documentos (Meta e Evolution) | M10-09 | M |
| M10-11 | Botão de anexar no chat do app com o agente | M10-09 | M |
| M10-12 | Agente aprova reembolsos e dá baixa, opcional e desligado por padrão | M10-02 | M |
| M10-13 | E-mails da venda fechada e de cada período do contrato | M10-06, M10-07 | M |
| M10-14 | Canais da cobrança e regras próprias da régua | M10-08, M10-13 | M |

Cartões no quadro: issues #327 (M10-01) a #334 (M10-08), #339 (M10-09), #341 (M10-10), #340 (M10-11) e #342
(M10-12). As quatro últimas foram aprovadas pelo Sandro em 11/12/2026, depois da M10-02, e não mudam a ordem das
outras. A M10-13 (#359) e a M10-14 (#360) foram pedidas pelo Sandro em 12/12/2026, no teste do
marco, e aprovadas por ele no mesmo dia (decisões 0096 e 0097).

A ordem da tabela é a de construção. Cada tarefa G é quebrada em dois PRs quando passar de um dia. A M9-10 (WhatsApp
oficial das empresas) continua esperando a aprovação da Meta e entra em qualquer ponto da fila.

**Vale para todas as tarefas do M10:**

- **Módulo novo `financeiro`**, com a área "financeiro" no catálogo de módulos e as ações do núcleo (decisão 0084:
  "aprovar" é configurar, "ver dados sensíveis" é ver saldos, extratos, fluxo de caixa e dados bancários). O
  administrador e o gestor da área financeiro, quando houver, veem tudo, inclusive os dados sensíveis; os outros só
  com a liberação do administrador. Toda pessoa da empresa tem o "Meu financeiro", com as próprias despesas e
  reembolsos, sem ver o resto (Sandro, 10/12/2026).
- **Dado sensível:** valores, saldos e dados bancários são marcados `[sensivel]` no banco, nunca entram nos detalhes
  da auditoria nem nos registros, e só aparecem para quem tem a permissão de ver.
- **Dinheiro em centavos, com a moeda em cada valor** (lançamento, cobrança, conta), mesmo que o M10 só cobre em real.
  Assim o Stripe (dólar e euro) entra depois sem refazer nada. Uma conta bancária tem uma moeda só, e o fluxo de caixa
  e o saldo consolidado somam por moeda, sem converter.
- **Ferramentas dos agentes** (regra 12) em cada tarefa: de leitura e de ação, com a permissão de quem pediu e o teto
  do responsável. Apagar e mudar dados bancários ficam fora das ferramentas (alto risco); criar cobrança avulsa pede
  aprovação (decisão D). Dar baixa e decidir reembolso entraram na M10-12, bloqueados por padrão e com travas
  (decisão 0095).
- **Nada sem dono** (regra 13): todo aviso do financeiro (vencendo, vencido, pago, falha do Asaas, contrato vencendo)
  tem uma pessoa ativa, com a ordem: o responsável pelo lançamento ou contrato, o gestor da área financeiro e os
  administradores. Cada tarefa tem o teste de que nenhum aviso fica sem destinatário.
- **Isolamento e vazamento:** toda tabela com `empresa_id`, RLS forçado e política com `empresa_ativa()`; rotas novas
  no teste de vazamento, inclusive as públicas (página de pagamento e o webhook do Asaas).
- **2FA:** quem aprova pagamentos ou cobranças e quem configura o Asaas precisa do 2FA ligado, como diz o plano.

**O que não entra no M10:** o Stripe e as outras moedas na cobrança (decisão A), os outros gateways (Mercado Pago,
Pagar.me, Efí, Iugu, Appmax); Hotmart, Kiwify e Eduzz (decisão B, vão para o M13 Integrações); a régua por e-mail
(decisão C, M13); conciliação bancária com OFX ou Open Finance, notas fiscais, relatórios gerenciais (DRE e
inadimplência), orçamento, comissões, custos de IA rateados e o agente financeiro (Fase 3, como está no plano); os
agentes de pagamento (pagar fornecedor sozinho); as faturas do cliente no portal (M11); horas faturáveis dos projetos;
pagar contas pela API de um banco.

### M10-01 Plano de contas, centros de custo, contas bancárias e caixas

Precisa da aprovação do Sandro (estrutura do banco de um módulo novo e dados sensíveis). **Feita em 10/12/2026** (PR #336, decisão 0084).

- [x] Banco: **plano de contas** em árvore (receitas e despesas, com grupos e subcategorias, código opcional).
  Começa vazio, com "Usar um modelo" (serviços, comércio e produtos, autônomo e MEI) ou "Começar do zero", e a
  empresa edita à vontade (Sandro, 10/12/2026); categoria em uso não é apagada, é arquivada. Depois: "Trocar de modelo"
  (sem lançamentos) ou "Trazer categorias de outro modelo" (com lançamentos, só as que faltam)
- [x] **Centros de custo** (por área, cliente ou projeto), opcionais em cada lançamento; um centro pode ser ligado a um
  projeto ou a um contato
- [x] **Contas bancárias e caixas**: nome, tipo (conta corrente, poupança, caixa, cartão de crédito, carteira do
  gateway), banco, moeda, saldo inicial com a data e situação (ativa ou arquivada). Agência, número e saldo inicial são `[sensivel]`
- [x] Módulo `financeiro` no catálogo, com a área, as ações e o alcance descritos acima
- [x] Telas em **Financeiro > Configurações**: plano de contas, centros de custo e contas
- [x] Ferramentas dos agentes: `listar_contas_financeiras` e `listar_categorias_financeiras` (só leitura), também pelo MCP e pela API pública
- [x] Testes de banco (isolamento), de permissão (funcionário que só lança não vê as contas com saldo) e de unidade

### M10-02 Contas a pagar e a receber

**Feita em 11/12/2026** (PRs #337 e #338, decisão 0085).

- [x] Banco: **lançamentos** de receita ou despesa, com descrição, valor, moeda, vencimento, competência, categoria,
  centro de custo, conta prevista, contato (cliente ou fornecedor), negócio e projeto ligados, responsável e situação
  (em aberto, pago, atrasado, cancelado). O valor pago, a data do pagamento e a conta onde caiu ficam na baixa
- [x] **Parcelas**: dividir em N parcelas (iguais ou com valores próprios), cada uma com o próprio vencimento e baixa;
  editar ou cancelar "esta e as seguintes"
- [x] **Repetir todo mês** (Sandro, 10/12/2026, decisão 0085): despesa ou receita fixa (aluguel, internet,
  assinatura) lançada uma vez e gerada sozinha todo mês, dois meses à frente, até parar de repetir. Contratos com
  clientes, com cobrança, seguem na M10-07
- [x] **Comprovantes e anexos** (boleto, nota, recibo) pelos anexos do núcleo, guardados no depósito
- [x] **Baixa manual** total ou parcial (com juros, multa e desconto), estorno da baixa com motivo, tudo auditado
- [x] "Atrasado" calculado pelo vencimento no fuso da empresa; aviso de vencendo (na véspera) e de vencido ao
  responsável, conforme as preferências da pessoa (app, Telegram ou WhatsApp)
- [x] Telas **Financeiro > A pagar** e **A receber**: lista com filtros (período, situação, categoria, contato,
  centro de custo), totais do filtro e a ficha do lançamento. Na ficha do contato e do negócio, os lançamentos ligados
- [x] Ferramentas dos agentes: `listar_lancamentos`, `ver_lancamento` e `lancar_despesa`/`lancar_receita` (criam em
  aberto; dar baixa fica com as pessoas). Assim "lança uma despesa de 120 reais de Hostinger no projeto X" pelo
  Telegram funciona, como está no plano
- [x] **Meu financeiro, para todos** (Sandro, 10/12/2026): toda pessoa ativa da empresa, mesmo sem acesso ao
  módulo, lança as próprias despesas para reembolso com o comprovante, acompanha cada pedido (enviado, aprovado,
  recusado com o motivo, pago) e guarda os próprios dados para receber (chave Pix ou conta, `[sensivel]`). Não vê
  nada de mais ninguém. Quem tem "aprovar" no financeiro aprova ou recusa (o gestor da área financeiro e, sem ele,
  os administradores); aprovado vira conta a pagar para a pessoa e, pago, avisa a pessoa. Ferramenta dos agentes
  `pedir_reembolso` (o agente age pela pessoa que pediu, por exemplo pelo Telegram)
- [x] API pública, MCP e webhooks (lançamento criado, pago e cancelado, só os ids)
- [x] Testes com o relógio falso (atrasado, véspera), parcelas, baixa parcial, estorno, reembolso (pedido, aprovação,
  recusa, quem não é da área não vê o resto), isolamento e vazamento

### M10-03 Transferências, saldo consolidado e fluxo de caixa

**Feita em 11/12/2026** (decisão 0086). O atrasado entra no previsto como de hoje; por centro de custo, o fluxo mostra
só entradas e saídas, sem saldo; transferir pede o 2FA e não vira ferramenta dos agentes.

- [x] **Transferência entre contas** (sai de uma, entra na outra, mesma moeda), sem virar receita nem despesa
- [x] **Saldo** de cada conta (saldo inicial mais baixas e transferências) e **saldo consolidado** por moeda
- [x] **Fluxo de caixa realizado e previsto** por dia, semana e mês: o realizado vem das baixas, o previsto dos
  lançamentos em aberto (e, depois da M10-07, das mensalidades futuras), com o saldo projetado e o destaque dos dias em
  que fica negativo
- [x] Tela **Financeiro > Fluxo de caixa** com o gráfico e a tabela, filtro por conta e centro de custo, e exportação
  em CSV
- [x] Ferramenta dos agentes: `ver_fluxo_de_caixa` (só leitura, só para quem pode ver saldos)
- [x] Testes de unidade dos cálculos (moedas separadas, transferência, estorno) e de permissão

### M10-04 Camada de pagamentos e conector Asaas

Precisa da aprovação do Sandro (pagamentos e chaves de terceiros).

**Feita em 11/12/2026** (decisão 0087), em dois PRs: a camada, a conta Asaas, o webhook e a tela; depois a baixa
automática (cartão na confirmação, tarifa lançada sozinha como despesa paga) e os avisos de falha.

- [x] **Camada de pagamentos** própria (contrato em `@mago-os/contratos`): criar cliente no gateway, criar cobrança,
  consultar, cancelar, criar assinatura e receber avisos. O Asaas é o primeiro conector; o Stripe e os outros entram
  depois pela mesma camada
- [x] **Conta Asaas da empresa** (conta e tarifas do cliente, como no plano): a chave de API guardada no cofre do
  núcleo (o mesmo das contas de IA), ambiente de testes ou produção, passo a passo na tela e um teste de conexão
- [x] **Webhook do Asaas** em rota pública por empresa, com o token próprio de autenticação (nunca a chave da API),
  tratando o aviso repetido sem baixa em dobro (o Asaas entrega "pelo menos uma vez")
- [x] **Baixa automática**: cobrança paga dá baixa no lançamento, na conta "carteira Asaas", e avisa o responsável;
  falha do webhook ou da chave avisa os administradores (nada sem dono)
- [x] As notificações do próprio Asaas ficam desligadas por padrão para os clientes criados pelo Mago OS (a régua é a
  do Mago OS, sem mensagem em dobro), com a opção de ligar
- [x] Tela **Financeiro > Configurações > Pagamentos**
- [x] Testes com um Asaas falso (pago, repetido, cancelado, token errado), isolamento e vazamento da rota pública

### M10-05 Cobranças por boleto, Pix, cartão e link de pagamento

- [x] A partir de um lançamento a receber: **gerar a cobrança** no Asaas (boleto, Pix, cartão ou o cliente escolhe),
  com juros, multa e desconto até o vencimento configuráveis por empresa
- [x] **Link de pagamento** avulso (valor fixo ou do item do catálogo), que gera o lançamento quando pago
- [x] **Enviar ao contato** pela conversa dele (WhatsApp ou chat do site), com o texto e o link, ou copiar o link
- [x] Na ficha do lançamento: situação da cobrança (gerada, vista, paga, vencida, cancelada), segunda via e
  cancelamento
- [x] Ferramentas dos agentes: `ver_cobranca` e `criar_cobranca` (a avulsa pede aprovação de uma pessoa, decisão D)
- [x] Testes: cobrança gerada, enviada, paga, cancelada; e a aprovação da cobrança avulsa criada por agente

**Primeira parte em 11/12/2026** (decisão 0088): gerar, segunda via e cancelar a partir do lançamento, a situação
pelos avisos, juros, multa e desconto da empresa e as ferramentas dos agentes. **Segunda parte em 11/12/2026:** o
link avulso (o pagamento vira um lançamento a receber pago, ligado ao contato pelo CPF ou e-mail de quem pagou) e o
envio ao contato pela conversa, com o texto e o link. **Ajuste em 12/12/2026** (decisão 0099, pedido do Sandro no
teste da M10-13 e da M10-14): o "Enviar ao contato" pergunta o canal (conversa, e-mail ou os dois), com os canais da
cobrança da conta já marcados, e o e-mail sai pela fila dos e-mails ao cliente, com o link, e fica na ficha da conta.

### M10-06 Cobrança gerada pelo aceite da proposta

- [x] Ao aceitar a proposta (M9-08), nasce o **lançamento a receber** com os itens, o contato, o negócio e o
  projeto, nas condições da proposta (à vista ou parcelado, forma de pagamento)
- [x] Opção no funil: **"Gerar cobrança ao aceitar"** (com o Asaas ligado), que gera e envia a cobrança sozinha pela
  conversa (decisão D: o cliente já aceitou o valor). Itens recorrentes do catálogo viram mensalidade (M10-07)
- [x] Na venda sem humano (M9-11), o agente informa o link de pagamento na conversa e o resumo diário passa a mostrar
  as cobranças geradas e pagas
- [x] Sem o Asaas ligado: o lançamento nasce em aberto e o responsável pelo negócio é avisado para cobrar
- [x] Testes: aceite gera o lançamento uma vez só (aceite repetido não duplica), parcelas, item recorrente e o caminho
  sem o Asaas

### M10-07 Recorrência e contratos

- [x] Banco: **contratos** com o contato, itens (do catálogo, com preço do momento), valor, periodicidade (mensal,
  trimestral, anual), dia de vencimento, início, vigência (com renovação automática ou não), índice e mês do
  **reajuste anual** (percentual fixo ou índice informado à mão) e situação (ativo, pausado, encerrado)
- [x] Geração automática dos **lançamentos de cada período** (e da cobrança, quando o Asaas está ligado, decisão D),
  com antecedência configurável, sem gerar em dobro
- [x] **Reajuste:** no mês do reajuste, o responsável recebe o aviso com o valor novo para confirmar; sem confirmação,
  segue o valor anterior
- [x] Avisos de contrato vencendo (30 dias antes) e de renovação ao responsável
- [x] Tela **Financeiro > Contratos** e na ficha do contato
- [x] Ferramentas dos agentes: `listar_contratos` e `ver_contrato` (só leitura)
- [x] Testes com o relógio falso: geração do mês, fim da vigência, renovação, reajuste e sem duplicar

### M10-08 Régua de cobrança

Precisa da aprovação do Sandro (mensagens enviadas para fora sem uma pessoa a cada vez).

- [x] **Régua** da empresa: passos antes e depois do vencimento (por exemplo, 3 dias antes, no dia, 3 e 7 dias
  depois), cada um com o texto ou "o agente escreve a partir desta orientação", reaproveitando o motor das cadências
  (M9-09 e M9-15)
- [x] Canais: WhatsApp e chat do site (decisão C; e-mail no M13), com o link da cobrança em cada passo
- [x] **Para sozinha** quando o pagamento chega (baixa manual ou do Asaas) e quando o contato responde, avisando o
  responsável; respeita o horário de silêncio, o limite por contato e quem pediu para sair
- [x] Régua padrão por empresa e opção de régua própria por contrato
- [x] Na ficha do lançamento: em que passo está e o que foi enviado
- [x] Testes com o relógio falso: passos, parar ao pagar, parar ao responder, silêncio e isolamento

Feito em 11/12/2026 (decisão 0091): a régua nasce desligada; só entram as contas com cobrança no Asaas (cada passo
leva o link); a régua e as cadências somam no mesmo limite por semana; quando o contato responde, a régua daquela
conta para, o responsável é avisado e pode retomar na ficha. O passo escrito pelo agente usa uma execução própria
(`regua`), que só lê a ficha e responde. **Ajuste em 13/12/2026** (pedido do Sandro depois do teste da M10-13 e da
M10-14, em que o lembrete não saiu por falta de régua padrão e pela hora pensada noutro fuso): a hora do envio mostra
o fuso da empresa ("horário de Brasília" no fuso de São Paulo), na ficha e na lista das réguas, e a lista avisa quando
nenhuma régua é a padrão ou quando a padrão está desligada.

### M10-09 Caixa única de arquivos recebidos

Aprovada pelo Sandro em 11/12/2026. Precisa da aprovação dele (banco com isolamento e contratos das ferramentas).

- [x] O que hoje vale só para o Telegram (`arquivos_do_telegram`) passa a valer para qualquer canal (telegram,
  whatsapp, app), com a migração dos dados
- [x] Mesmas regras: guarda por 24 horas, antivírus e tipo real conferidos, só quem mandou usa, um uso por arquivo
- [x] `pedir_reembolso` e `anexar_arquivo` aceitam arquivo de qualquer canal
- [x] Testes: isolamento, vazamento, uso por outra pessoa e uso duplo recusados, limpeza depois de 24 horas

Feito em 11/12/2026 (decisão 0092): a tabela do Telegram virou a caixa `arquivos_recebidos`, com os mesmos ids. O
Telegram guarda só o número; WhatsApp e app guardam no depósito, apagado ao usar ou vencer. O comprovante de
reembolso ganhou a situação `usado` (antes o arquivo continuava esperando). O caminho para a M10-10 e a M10-11 porem
um arquivo na caixa é `guardarArquivoRecebido`.

### M10-10 WhatsApp da equipe recebe fotos e documentos

Aprovada pelo Sandro em 11/12/2026, nos dois caminhos do WhatsApp da equipe.

- [x] Meta (API oficial): ler imagem e documento, pedir o endereço da mídia pelo id e baixar na hora (vence em minutos)
- [x] Evolution: baixar a mídia pela API da Evolution
- [x] Guardar na caixa da M10-09, com aviso claro quando o tipo não é aceito; resposta dentro da janela de 24 horas
- [x] Testes com o carteiro falso dos dois caminhos: reembolso pelo WhatsApp, arquivo recusado, isolamento

Feito em 11/12/2026 (decisão 0093): foto e documento entram nos dois caminhos; áudio e vídeo continuam recusados. O
tipo de programa e os 25 MB são conferidos antes de baixar quando dá; a legenda e os dados do arquivo vão ao
coordenador, como no Telegram. Sem mudança no banco.

### M10-11 Botão de anexar no chat do app

Aprovada pelo Sandro em 11/12/2026, para quem não usa Telegram nem WhatsApp.

- [x] Rota de envio pelo chat do app, com as mesmas conferências
- [x] Botão de anexar (câmera no celular, arquivo no computador), com prévia e remoção antes de enviar
- [x] O agente usa o arquivo como nos outros canais (reembolso, anexar a uma tarefa)
- [x] Testes de rota (isolamento e vazamento) e de tela (celular e computador)

Feito em 11/12/2026 (decisão 0094): a própria rota da mensagem aceita um arquivo (base64, até 25 MB, texto
opcional), guardado na caixa na mesma transação da mensagem; se a mensagem não for aceita, o arquivo não fica. O clipe
escolhe o arquivo nos dois tamanhos de tela, e a câmera aparece no celular. A conversa mostra o arquivo (nome e
tamanho) sem os dados para o agente, também para os que chegaram pelo Telegram e pelo WhatsApp. Sem mudança no banco.

### M10-12 Agente aprova reembolsos e dá baixa

Aprovada pelo Sandro em 11/12/2026 como mudança de escopo (até aqui, dar baixa ficava só com as pessoas). Precisa da
aprovação dele (contratos, pagamentos e escopo). Dar baixa é registrar o pagamento; enviar dinheiro de verdade fica
fora.

- [x] Ferramentas `decidir_reembolso` e `dar_baixa`, com a regra no catálogo de ações e padrão **bloqueado**; cada
  empresa pode mudar para "pede aprovação" ou "executa"
- [x] Travas em qualquer modo: nunca passa da permissão de quem comanda o agente, ninguém aprova o próprio pedido nem
  por meio de um agente, e um teto de valor por empresa acima do qual sempre vai para uma pessoa
- [x] Auditoria de cada decisão e baixa feita por agente
- [x] Testes de cada modo, das travas, de isolamento e de "nada sem dono" do pedido de aprovação

Feito em 11/12/2026 (decisão 0095): entrou também `listar_reembolsos` (leitura), para o agente achar o pedido. Só os
agentes internos têm as três. O teto vale em reais, em Financeiro > Configurações > Agentes, e só o administrador
muda; sem teto, tudo vai para uma pessoa. Na baixa, quem pede, o responsável pelo agente e quem aprova precisam da
verificação em duas etapas, como na tela. Quem é dono do reembolso não decide o pedido de aprovação do agente sobre
ele. A descrição do reembolso de outra pessoa conta como texto de outros (M4-04). Migração 0096.

### M10-13 E-mails da venda fechada e de cada período do contrato

Pedida pelo Sandro em 12/12/2026, no teste do marco: o link de pagamento só ia pela conversa, e a venda precisa de um
registro formal por e-mail. Precisa da aprovação dele (escopo e pagamentos). Ver a decisão 0096.

- [x] Carteiro da cobrança: "<empresa> via Mago OS <cobranca@osmago.com>", responder para o e-mail da empresa, com o
  logo e as cores dela e o PDF da proposta anexado
- [x] E-mail de venda fechada no aceite: itens, total, condições, link da proposta e o link de pagamento, ou a lista das
  parcelas com o vencimento e o link de cada uma
- [x] E-mail da fatura de cada período do contrato, com o link
- [x] Registro na ficha da conta e na linha do tempo do contato; aviso ao responsável se o envio falhar (regra 13)
- [x] Testes: à vista, parcelado, contrato, contato sem e-mail, falha do envio e isolamento

Feito em 12/12/2026 (decisão 0096, PR #362): os e-mails entram numa fila no banco na mesma transação do aceite ou do
período e saem pela rotina de minuto em minuto, com 3 tentativas. O campo "E-mail para os clientes" entrou em Dados da
empresa (a resposta do cliente vai para ele; vazio, para quem cuida da conta). Ficaram para depois, avisados no PR: as
cores da marca (o e-mail leva só o logo) e a linha do tempo do contato (o registro fica na ficha da conta). Migração
0097.

### M10-14 Canais da cobrança e regras próprias da régua

Pedida pelo Sandro em 12/12/2026, no teste do marco: escolher os canais da cobrança e separar as regras do financeiro
das de vendas. Muda o item 5 da decisão 0091 e o canal da régua. Precisa da aprovação dele (escopo). Ver a decisão
0097.

- [x] Canais da cobrança (WhatsApp e e-mail, e os próximos que existirem): padrão da empresa com todos ligados, troca
  por contrato, por funil e por passo da régua; se um canal não serve, vai pelos outros e a ficha mostra o motivo
- [x] Cartão "Regras da cobrança" na aba da régua: horário de silêncio, dias da semana e limite por contato por semana
  (começa com silêncio das 20h às 8h, sem domingo e 7 por semana, sem ligação com as regras de vendas)
- [x] Limites contados em separado de vendas e trava de um lembrete por cobrança por dia
- [x] As regras das cadências passam a valer só para vendas, e a tela diz isso
- [x] Testes: cada canal, queda de canal, limites separados, trava diária, isolamento e "nada sem dono"

Feito em 12/12/2026 (decisão 0097): os canais herdam na ordem passo, contrato, funil do negócio e empresa. O lembrete
por e-mail entra na fila dos e-mails ao cliente (M10-13), com o assunto fixo e o texto do passo; depois do vencimento
o assunto diz "venceu em". No passo escrito pelo agente, o agente escreve só na conversa, e o e-mail leva o texto da
régua sugerida para o mesmo momento (antes, no dia ou depois do vencimento). A mensagem com o link do aceite e a da
fatura do período esperam o fim do silêncio da cobrança para sair pelo WhatsApp; o e-mail sai na hora. O aceite e a
fatura também seguem os canais: sem o WhatsApp, nada vai pela conversa; sem o e-mail, nenhum e-mail sai; se a
cobrança não tem por onde ir, o aviso chega a quem cuida. Migração 0098.

## Decisões do Sandro (escopo aprovado em 10/12/2026)

1. **Gateways (A).** Aprovado: só o Asaas no M10, que cobra em real. O Stripe (dólar e euro) entra depois pela mesma
   camada de pagamentos. O Sandro confirmou em 10/12/2026 que não quer o Stripe no M10; a moeda em cada valor entra
   desde já, para não refazer.
2. **Plataformas de venda (B).** Aprovado: Hotmart, Kiwify e Eduzz ficam para o M13 Integrações.
3. **Canais da régua (C).** Aprovado: WhatsApp e chat do site agora; o e-mail vem com o M13, como nas cadências do M9.
   Em 11/12/2026 o Sandro confirmou que as cobranças dos contratos recorrentes (M10-07) também vão por e-mail quando o
   M13 trouxer o canal, pelo próprio Mago OS (não pelas notificações do Asaas, que seguem desligadas). Em 12/12/2026 o
   e-mail da cobrança veio antes, com a M10-13 e a M10-14 (decisões 0096 e 0097).
4. **Quando a cobrança sai sozinha (D).** Aprovado: a cobrança do aceite da proposta e a da mensalidade saem sozinhas,
   porque o cliente já aceitou o valor. A cobrança avulsa que um agente cria pede aprovação de uma pessoa.
