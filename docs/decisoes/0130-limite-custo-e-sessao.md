# 0130 Agentes externos: limite de leitura por agente, custo informado e sessão que continua

- **Data:** 18/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 18/12/2026, com as opções recomendadas nas perguntas A a G)
- **Tarefa:** M12-12, cartão #449

## Contexto

A spec do M12 pede (M12-12, com aprovação do Sandro por mexer na segurança das chaves):

- **Limite de leitura por hora** de cada agente externo (padrão 500 registros, alterável pelo administrador, também
  por um tempo): ao passar, o agente é pausado e o responsável e os administradores recebem o aviso na hora, com
  "liberar" ou "revogar o token".
- **Custo informado:** a ferramenta `informar_custo` (tokens, modelo e valor), que o agente externo chama ao entregar.
  O custo entra na tarefa, no projeto e no painel de custos, marcado como "informado pelo agente".
- **Sessão que continua:** quando o agente externo devolve um identificador de sessão (como o do Claude Code), o
  núcleo guarda por tarefa e conversa e o entrega de volta na próxima vez.

O que já existe:

- O limite de leitura (500 registros por hora) e o de pedidos (60 por minuto) valem igual para todos os agentes
  externos. Ao passar, o agente é pausado, a auditoria registra e **só a pessoa responsável** recebe o aviso (no sino
  e por e-mail). Para voltar, alguém com permissão de editar agentes clica Retomar; mas a contagem da hora continua, e
  a próxima leitura pausa de novo até a hora virar.
- Os custos (M4-06) ficam em `consumo_de_ia`, em microdólares, só dos agentes internos: cada linha é de uma execução,
  e conta para os tetos da empresa e do agente. Não existe custo por tarefa nem por projeto na tela; o painel de
  custos lista só os agentes internos.
- Não existe lugar para a sessão do agente externo.

## Decisão

### 1. Limite de leitura por agente

O agente externo ganha o próprio limite de leitura por hora: vazio vale o padrão (500); o administrador põe de 50 a
50.000. Ele também pode pôr um **limite por um tempo**, com data e hora de fim (até 7 dias): enquanto vale, ele manda;
depois, volta sozinho ao limite fixo. Fica num quadro "Limites" na página do agente externo, com a auditoria
(`agente.mudou_limites`, que já existe).

### 2. Ao passar do limite

- O agente é pausado, como hoje, e o núcleo guarda o motivo (leitura ou pedidos) e a chave que estava em uso.
- O aviso vai **na hora** para a pessoa responsável **e os administradores** (sino, push e central de prioridades); o
  e-mail continua indo para a responsável. O mesmo vale para o limite de pedidos por minuto.
  Desde 26/12/2026 (pedido do Sandro no teste do marco), o aviso também é urgente no WhatsApp e no Telegram: chega
  na hora, e não no resumo do dia (cada pessoa ainda pode desligar em Notificações).
- Na página do agente aparece o quadro "Pausado por passar do limite", com a hora, o limite e dois botões:
  - **Liberar:** retoma o agente e zera a contagem da hora (para ele não ser pausado de novo na leitura seguinte).
  - **Revogar a chave:** revoga a chave que estava em uso; o agente continua pausado.
- Quem pode: quem edita agentes e a pessoa responsável pelo agente (pergunta B).

### 3. Custo informado

`informar_custo` recebe a tarefa, o modelo, os tokens (entrada, saída e cache) e, se o agente souber, o valor em
dólar. Sem o valor, o núcleo calcula pelo preço de referência do modelo; sem preço conhecido, fica "sem preço", como já
acontece com os internos. Só numa tarefa do próprio agente, até US$ 100 e 50 milhões de tokens por chamada (um número
fora disso é recusado, para um erro não virar um gasto absurdo). Cada chamada soma; ele pode informar mais de uma vez.

O custo vira uma linha de `consumo_de_ia` marcada "informado pelo agente", com a tarefa.

### 4. O custo informado fora dos tetos

O custo informado **não conta para os tetos** (da empresa e do agente): ele não saiu das contas de IA do Mago OS (o
agente externo usa a conta dele) e o número é o que o agente diz. No painel de custos ele aparece num bloco próprio,
"Informado pelos agentes externos", por agente, fora do total que conta para os tetos.

### 5. Custo na tarefa e no projeto

A tarefa e o projeto ganham a linha **"Custo de IA"**: o dos agentes internos que trabalharam nela (pelas execuções)
mais o informado pelos externos, com o informado separado. No projeto, a soma das tarefas dele. Aparece só para quem
vê os custos (Contas de IA › ver), como o painel.

### 6. Sessão que continua

- `guardar_sessao` recebe a tarefa ou a conversa e o identificador da sessão (até 200 caracteres: letras, números e
  `. _ : -`). Guarda um por agente e por tarefa (ou conversa); um novo substitui o anterior.
- O identificador volta para o agente em `ver_tarefa` e em `ver_conversa` (campo novo `sessaoDoAgente`), só para o
  próprio agente: outro agente na mesma tarefa não vê.
- Some junto com a tarefa ou a conversa e depois de 30 dias sem uso. Não aparece nas telas nem na auditoria.

### 7. As ferramentas novas

`informar_custo` e `guardar_sessao` entram na lista essencial (que passa a ter 22), com a descrição congelada e a
regra "executa" no catálogo de ações (área Tarefas). Não pedem permissão de módulo: só alcançam as tarefas e as
conversas que o agente já alcança.

### Contratos e banco

- Contratos: as duas ferramentas novas; `sessaoDoAgente` opcional na saída de `ver_tarefa` e `ver_conversa`; os
  limites do agente externo e a pausa por limite no contrato do agente; o bloco "informado" no resumo de custos; o
  custo da tarefa e do projeto; o aviso de limite com destinatários novos.
- Banco (migração 0130, compatível com a versão anterior da API):
  - `agentes`: `leituras_por_hora`, `leituras_por_hora_temporario`, `temporario_ate`, `pausado_por_limite` e
    `pausado_pela_chave_id`.
  - `consumo_de_ia`: `tarefa_id` e `informado`.
  - Tabela nova `sessoes_de_agente` (empresa, agente, tarefa ou conversa, a sessão e quando foi usada), com a política
    de isolamento por empresa.

## O que não entra

- Limite de pedidos por minuto por agente (continua 60 para todos).
- O custo informado pausar o agente externo ou contar para o teto.
- Guardar a sessão dos agentes internos (o motor já monta o contexto de cada execução).

## Testes

A pausa no limite próprio e no temporário (e a volta ao fixo depois do fim); o aviso para a responsável e os
administradores; Liberar (retoma e zera a hora) e Revogar a chave; o custo informado na tarefa, no projeto e no painel,
fora dos tetos, e os valores recusados; a sessão por tarefa e por conversa, só para o próprio agente e sem vazar entre
empresas; as descrições congeladas; e a tela (limites, quadro da pausa e custo na tarefa).

## Perguntas para o Sandro

- **A.** Limite de leitura por agente: padrão 500, o administrador põe de 50 a 50.000, e pode pôr um limite por um
  tempo (até 7 dias) que volta sozinho ao fixo. Concorda?
- **B.** Ao passar: aviso para a responsável e os administradores, e o quadro da pausa com Liberar (retoma e zera a
  hora) e Revogar a chave. A pessoa responsável pelo agente também pode Liberar e Revogar, mesmo sem a permissão de
  editar agentes (hoje só quem edita agentes retoma). Concorda?
- **C.** `informar_custo` com valor opcional (sem ele, o preço de referência), só na tarefa dele, até US$ 100 e 50
  milhões de tokens por chamada. Concorda?
- **D.** O custo informado fica fora dos tetos e aparece num bloco próprio no painel. Concorda?
- **E.** "Custo de IA" na tarefa e no projeto (internos mais o informado, com o informado separado), só para quem vê
  os custos. Concorda?
- **F.** `guardar_sessao` por tarefa ou conversa, devolvida em `ver_tarefa` e `ver_conversa` só ao próprio agente,
  apagada com a tarefa ou a conversa e depois de 30 dias sem uso. Concorda?
- **G.** As duas ferramentas novas na lista essencial (22). Concorda?

## Ajustes feitos na codificação

- **Quem muda o limite:** quem pode editar o agente (`agentes.editar`, o administrador por padrão), como pedia o item A.
  A pessoa responsável sem essa permissão vê o limite, mas não muda; Liberar e Revogar a chave ela usa (item B).
- **Liberar zera as duas contagens** (a de pedidos por minuto e a de leituras da hora), para o agente não voltar a cair
  na pausa no pedido seguinte. Com uma parada geral ligada (Parar todos os agentes), Liberar é recusado, como o Retomar.
- **A pausa some em qualquer saída dela:** Liberar, Retomar ou Retomar todos limpam o motivo, a hora e a chave da pausa.
- **"Custo de IA" no projeto:** a rota segue o alcance da permissão de ver projetos (todos, ou só os de que a pessoa é
  membro), além de exigir ver os custos (Contas de IA › ver). Sem ver o projeto, dá 404.
- **O custo de um agente interno numa tarefa** é o das execuções ligadas à tarefa. O informado é o que o agente externo
  ligou à tarefa com `informar_custo`. Apagada a tarefa, o informado continua no painel, sem a tarefa.
- **A sessão numa conversa** só é guardada se a pessoa responsável pelo agente puder ver a conversa (a mesma conta do
  `ver_conversa`); numa tarefa, se o agente alcança a tarefa (a dele ou a de um projeto que ele gerencia).
- **A limpeza das sessões sem uso** roda junto com a dos contadores, a cada minuto.
