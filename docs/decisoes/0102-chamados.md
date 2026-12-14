# 0102 Atendimento: os chamados

- **Data:** 13/12/2026
- **Situação:** proposta (aguarda o "ok merge" do Sandro, que aprovou a spec do M11 em 13/12/2026)
- **Tarefa:** M11-01, cartão #381

## Contexto

A spec do M11 (decisão A) separa o chamado da conversa: a conversa é o canal, o chamado é o pedido do cliente, com
número, dono, prioridade, situação e prazo. Um chamado pode juntar várias conversas e existir sem nenhuma (aberto pela
equipe, pelo portal ou pela API). Até aqui, o pedido de suporte vivia só na conversa, sem número nem dono.

## Decisão

1. **Tabela `chamados`**, com número sequencial por empresa (sob trava, como a proposta), título, descrição, contato e
   organização, prioridade (baixa, normal, alta, urgente), situação (novo, aberto, esperando o cliente, esperando
   terceiros, resolvido, fechado), origem (equipe, conversa, portal, central, agente, api), o agente que atende, os
   itens ligados (negócio, projeto, contrato e conta) e as datas (primeira resposta, resolvido, fechado) que o prazo do
   M11-02 vai usar. As conversas ligadas ficam em `conversas_de_chamado` (até 20 por chamado).
2. **Nada sem dono (regra 13) no próprio banco:** `responsavel_pessoa_id` é obrigatório e um gatilho recusa pessoa
   que não esteja ativa na empresa. Sem responsável escolhido, o chamado fica com quem responde pelo agente escolhido,
   com quem abriu ou, aberto pelo sistema, com o responsável pelo contato, o gestor da área atendimento e um
   administrador, nessa ordem. Quem recebe um chamado que não escolheu ganha o aviso `chamado_para_voce`. O M11-02
   afrouxa para "responsável ou fila", com o gestor da fila avisado.
3. **Situações e datas:** "novo" vira "aberto" na primeira ação da equipe; a primeira resposta guarda a data;
   resolvido guarda a data e sair dele limpa; fechado não muda mais (só aceita nota). A mensagem do cliente traz
   "esperando o cliente" de volta a "aberto", reabre o resolvido e, no fechado, abre outro chamado ligado ao anterior
   (`chamado_anterior_id`), com o mesmo responsável se ele seguir ativo.
4. **Fecha sozinho:** o resolvido sem resposta do cliente fecha depois dos dias da empresa (padrão 3, de 1 a 30, em
   `configuracoes_do_atendimento`), pela rotina de cada minuto; `chamados_para_fechar(agora)` devolve só ids, como
   as outras rotinas do sistema.
5. **Linha do tempo** em `acontecimentos_de_chamado`, que só acrescenta: abertura, resposta, nota interna, mensagem do
   cliente, mudança (campos com antes e depois, nunca o texto livre), ligar e desligar conversa, reabertura e
   fechamento sozinho, cada uma com o autor (contato, pessoa, agente ou o sistema).
6. **Permissão:** módulo `atendimento` no catálogo, com a área "atendimento" e as ações ver, criar (abrir, responder,
   anotar), editar (situação, prioridade, responsável, itens ligados) e aprovar (configurar). O administrador e o
   gestor da área veem todos; o membro vê os seus (responsável ou quem abriu) e não abre chamado para outra pessoa;
   quem é de outra área não vê. Não há apagar: o chamado é fechado.
7. **Webhooks** `chamado.criado`, `chamado.mudou_de_situacao` e `chamado.resolvido`, gravados por gatilho na mesma
   transação, só com ids, número, situação e prioridade.
8. **Histórico do contato (decisão 0101):** o grupo novo "Atendimento" traz o chamado aberto e o resolvido, só dos
   chamados que quem olha vê. A descrição da ferramenta `ver_historico_do_contato` muda junto.
9. **Auditoria** `chamado.criou`, `chamado.mudou` (só os nomes dos campos e a situação), `chamado.respondeu`,
   `chamado.anotou`, `chamado.ligou`, `chamado.desligou` e `atendimento.configurou`, sem o texto do chamado.

10. **Anexos** (segunda parte, migração 0102): imagens e PDF até 25 MB, conferidos pelo formato e pelo antivírus e
    guardados no depósito, até 20 por chamado; o acontecimento "anexou" entra na linha do tempo; o chamado fechado não
    recebe anexo. Baixar é um link curto do depósito, só para quem vê o chamado.
11. **API pública:** o módulo `atendimento` na chave, com `listarChamados`, `verChamado`, `criarChamado` (origem
    api), `mudarChamado` e `escreverNoChamado`. Com a chave de agente, mudar é só a situação e escrever é só a nota.
12. **Ferramentas dos agentes (regra 12)**, nos internos e no MCP: `listar_chamados`, `ver_chamado`,
    `abrir_chamado`, `escrever_nota_no_chamado` e `mudar_situacao_do_chamado`, todas executam (área "Conversas e
    atendimento" no quadro de regras). Valem o alcance de quem pediu e o do responsável pelo agente (o menor); o
    chamado aberto pelo agente fica com quem pediu, que é avisado. O texto do chamado conta como texto de fora da
    empresa (marca de texto de outros). Responder ao cliente (`responder_chamado`) fica para o M11-05, porque segue o
    modo do canal.
13. **Contatos:** o chamado só nasce para um contato que quem abre vê. O membro da área vê os próprios contatos
    (decisão 0045); para abrir chamado de qualquer cliente, o administrador ajusta o "ver" de contatos dele.

## O que fica para depois

- A tela dos chamados (M11-03), a resposta que sai pelo canal da conversa (M11-04), o agente de suporte com
  `responder_chamado` (M11-05) e o portal (M11-08).

## Consequências

- Compatível com a versão anterior da API (decisão 0044): só tabelas novas, um aviso a mais e CHECKs mais largos.
- Ver `docs/banco/decisoes.md`, seções 104 e 105.
