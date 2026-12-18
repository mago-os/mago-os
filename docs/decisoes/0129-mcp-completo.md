# 0129 MCP completo: descobrir e executar ações, lista enxuta de ferramentas e ações liberadas na página do agente externo

- **Data:** 18/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 18/12/2026, com as opções recomendadas nas perguntas A a F)
- **Tarefa:** M12-11, cartão #448

## Contexto

A spec do M12 pede (M12-11):

- **"Descobrir ações"** (`descobrir_acoes`): o agente pergunta o que pode fazer num módulo e recebe só as ações que tem
  permissão de usar, com a descrição e o formato de entrada. **"Executar ação"** (`executar_acao`) roda uma delas, com
  as mesmas regras, aprovação e auditoria.
- O servidor MCP passa a oferecer direto só as ferramentas mais usadas (tarefas, busca, memória e aprovações); o resto
  vai por "descobrir ações". As ferramentas diretas de hoje continuam funcionando, para o Hermes e o Claude no Mac não
  quebrarem.
- Na página do agente externo: a forma de conexão ("só MCP", "só API" ou "os dois", padrão) e a lista das ações
  liberadas, com desligar uma a uma.

O que já existe:

- O servidor MCP (decisão 0019) lista as 63 ferramentas do contrato de uma vez. Cada chamada passa pela regra da ação
  do agente (M4-03: executa, sozinho só nas dele, pede aprovação ou bloqueado), vira passo na tarefa e auditoria, e
  cada ferramenta confere por dentro a permissão da pessoa responsável pelo agente (ver contatos, vendas, financeiro...).
- A forma de conexão já existe (`agentes.canais`, M7-02): a chave entra só pelo MCP, só pela API pública ou pelos dois.
  Hoje ela aparece só no formulário de editar o agente.
- O quadro de regras do agente (M4-03, cartão #366) já lista todas as ações por área, com busca e filtros, e deixa pôr
  cada uma em "Bloqueado". O administrador muda tudo; o responsável só deixa mais restrito.
- O agente externo não tem como ver os próprios pedidos de aprovação: ele recebe "precisa de aprovação" e não sabe
  depois se foi aprovado.

O problema de hoje: as 63 ferramentas (e as que vierem) ocupam o contexto do agente externo a cada pedido, mesmo as que
ele nunca usa ou não tem permissão de usar.

## Decisão

### 1. Descobrir ações

`descobrir_acoes` recebe a área (opcional), as mesmas áreas do quadro de regras: tarefas, conversas e atendimento,
contatos, vendas, financeiro, agenda, rotinas, base de conhecimento, memória e geral.

- **Sem área:** devolve as áreas com quantas ações o agente pode usar em cada uma.
- **Com área:** devolve as ações dessa área que o agente pode usar: o nome, a descrição (a mesma, congelada), o modo
  (executa sozinho, sozinho só nas tarefas dele ou pede aprovação) e o formato de entrada.

"Pode usar" é: a regra da ação para o agente não está em "Bloqueado" **e** a pessoa responsável pelo agente tem a
permissão do módulo que a ação pede (pergunta B).

### 2. Executar ação

`executar_acao` recebe o nome da ação e a entrada. Ela passa pelo mesmo caminho da chamada direta: confere a entrada
contra o contrato, aplica a regra (executa, pede aprovação ou recusa), registra o passo na tarefa e a auditoria com o
nome da ação de verdade (com "pelo executar_acao" nos detalhes) e conta para os limites. Uma ação que não apareceria
em "descobrir ações" é recusada ("Essa ação não está liberada para você"). `executar_acao` não executa a si mesma nem
`descobrir_acoes`.

### 3. A permissão que cada ação pede

Cada ferramenta do contrato do MCP ganha o campo `precisa`: o módulo e a ação de permissão da pessoa responsável (ex.:
`listar_contatos` pede contatos/ver, `criar_negocio` pede vendas/criar, `lancar_despesa` pede financeiro/criar). As de
tarefas, instruções, skills, memória e aprovações não pedem nada a mais: elas só alcançam as tarefas e a memória do
próprio agente. O campo serve só para a descoberta; a conferência que cada ferramenta já faz por dentro continua igual.
Um teste confere que toda ferramenta declara o campo e que o módulo existe no catálogo. Sem responsável ativo, o agente
só descobre as de tarefas.

### 4. A lista enxuta e o que não quebra

O servidor passa a listar só as **essenciais**:

- **Tarefas:** minhas_tarefas, ver_tarefa, pegar_tarefa, soltar_tarefa, comentar, mudar_status, entregar_resultado,
  criar_subtarefa, marcar_checklist, baixar_anexo e estou_vivo.
- **Instruções:** pegar_instrucoes, listar_skills e pegar_skill.
- **Memória e busca:** lembrar, buscar_memoria e esquecer.
- **Aprovações:** minhas_aprovacoes (nova, pergunta D).
- **O resto:** descobrir_acoes e executar_acao.

Cada agente externo ganha a opção **"Ferramentas na lista"**: "Só as essenciais" ou "Todas". A migração põe os agentes
externos que já existem (o Hermes e o Claude no Mac) em "Todas", para nada mudar para eles; os novos nascem com "Só as
essenciais". Nos dois casos, qualquer ferramenta continua podendo ser chamada direto pelo nome, mesmo fora da lista.

### 5. Ver os pedidos de aprovação

`minhas_aprovacoes` (nova, só leitura) devolve os pedidos de aprovação do próprio agente dos últimos 7 dias: a ação, o
resumo, a situação (esperando, aprovado, recusado, vencido ou falhou), a observação de quem decidiu e, quando aprovado, o
resultado. Assim o agente sabe se o que pediu aconteceu.

### 6. Na página do agente externo

- **Forma de conexão** e **Ferramentas na lista** aparecem na página, com uma linha explicando cada uma (hoje a forma
  de conexão só aparece no formulário de editar). Quem pode editar o agente muda.
- **Ações liberadas:** o quadro de regras que já existe, com um botão "Desligar" ou "Ligar" em cada ação. Desligar põe
  a regra em "Bloqueado"; ligar volta ao padrão da ação. A ação desligada some de "descobrir ações" e é recusada na
  chamada. O administrador liga e desliga; o responsável só desliga (a regra de hoje).

### Contratos e banco

- Contrato do MCP: três ferramentas novas (`descobrir_acoes`, `executar_acao` e `minhas_aprovacoes`), com a descrição
  congelada, e o campo `precisa` em todas. As três entram no catálogo de ações (regra 12), executando sozinhas.
- Contrato do agente: `listaDeFerramentas` ("essenciais" ou "todas").
- Banco: `agentes.lista_de_ferramentas` (só nos externos), com os externos de hoje em "todas". Migração 0129,
  compatível com a versão anterior da API.

### 7. Ajustes feitos na codificação

- O passo da tarefa não tem detalhes: pelo executar_acao, ele leva o nome da ação de verdade e o texto "Pelo
  executar_acao.". A auditoria leva `"via": "executar_acao"` nos detalhes, inclusive a das recusas.
- Sem responsável ativo, o agente descobre as ações que não pedem permissão de módulo: as das tarefas, as instruções e
  skills, a memória e as aprovações (todas só alcançam o que é do próprio agente).
- `executar_acao` com ela mesma ou com `descobrir_acoes` responde "Chame ... direto", e uma ação que não existe
  responde "Ação desconhecida".
- As instruções do servidor MCP ganharam uma frase: o que não estiver na lista, procure com descobrir_acoes e rode com
  executar_acao.
- As três ferramentas novas entram no catálogo de ações na área "Geral", executando sozinhas (só leem; a ação que o
  executar_acao roda segue a regra dela).
- A migração deixa em "Todas" todos os agentes que já existiam (o interno não usa a opção). O guia
  `docs/operacao/agentes.md` explica a lista, as ações liberadas e os pedidos de aprovação.

## O que não entra

- Agentes internos: continuam com as ferramentas do papel deles (o motor não usa o servidor MCP).
- Um endereço da API pública por ação: a API pública continua chegando às ferramentas pela ponte para o MCP (M7-02).
- Desligar uma ação para todos os agentes de uma vez.

## Testes

O agente só descobre o que pode (regra bloqueada e falta de permissão do responsável somem); executar uma ação
liberada faz o mesmo que a chamada direta (passo, auditoria, aprovação); a ação desligada some e é recusada; a lista
enxuta e a "Todas"; a ferramenta fora da lista continua respondendo pelo nome; minhas_aprovacoes só mostra as do próprio
agente e da empresa dele; as descrições congeladas; e a tela (as duas opções e o "Desligar").

## Perguntas para o Sandro

- **A.** "Descobrir ações" por área (as mesmas do quadro de regras), e "executar ação" pelo mesmo caminho da chamada
  direta, recusando o que não seria descoberto. Concorda?
- **B.** "Pode usar" = a regra não está em "Bloqueado" e o responsável tem a permissão do módulo, declarada em cada
  ferramenta do contrato. Concorda?
- **C.** A lista enxuta com 20 ferramentas (tarefas, instruções, memória, aprovações, descobrir e executar), com a opção
  "Ferramentas na lista" por agente: os externos de hoje ficam em "Todas" e os novos nascem em "Só as essenciais".
  Qualquer ferramenta continua respondendo pelo nome. Concorda?
- **D.** A ferramenta nova `minhas_aprovacoes`, para o agente ver o que pediu nos últimos 7 dias e como terminou.
  Concorda?
- **E.** Na página do agente externo, a forma de conexão e a opção da lista aparecem na página, e as ações liberadas
  são o quadro de regras com "Desligar" e "Ligar" (desligar = "Bloqueado"). Concorda?
- **F.** A auditoria e o passo registram a ação de verdade, com "pelo executar_acao" nos detalhes. Concorda?
