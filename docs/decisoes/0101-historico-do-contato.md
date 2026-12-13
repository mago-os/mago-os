# 0101 Contatos: o histórico do contato numa linha do tempo só

- **Data:** 13/12/2026
- **Situação:** proposta (aguarda o "ok merge" do Sandro, que pediu o histórico em 13/12/2026)
- **Tarefa:** M8-01 (ajuste), cartão #378

## Contexto

O Sandro perguntou onde ver todo o histórico de interações de um contato com a empresa, os agentes e as pessoas.
A ficha do contato mostrava conversas, tarefas, negócios, contas e contratos em seções separadas, e parte do
histórico ficava fora dela: os e-mails ao cliente só na ficha de cada conta, as propostas enviadas e aceitas só dentro
do negócio, as cobranças só na conta.

## Decisão

1. **Só leitura, sem tabela nova.** `GET /contatos/:id/historico` junta, a partir do que já está guardado: a conversa
   (um item por conversa, com quantas mensagens teve, sem as notas internas), o negócio criado, ganho e perdido, a
   proposta enviada, aberta, aceita e recusada, a conta lançada e paga, a cobrança gerada, enviada e aberta, os e-mails
   ao cliente (menos os lembretes da régua, que já entram como lembrete), os lembretes da régua enviados, o contrato
   criado e encerrado e a tarefa criada e encerrada.
2. **A permissão de cada módulo.** Primeiro saem os ids que quem olha alcança, com as mesmas regras das listas de cada
   módulo (`condicaoDasConversas`, `condicaoDosNegocios`, o alcance dos lançamentos e dos contratos e as tarefas da
   ficha); só deles saem os acontecimentos. Quem não vê o financeiro não vê contas, cobranças, e-mails nem lembretes.
   O contato em si segue o "ver" dos contatos (404 para quem não o vê).
3. **Quem fez cada coisa:** o contato (aceite, cobrança aberta, pagamento), uma pessoa da equipe, um agente ou o
   Mago OS sozinho (rotina, régua, e-mails). O nome vem da pessoa ou do agente da empresa.
4. **Páginas de 30**, do mais novo ao mais antigo, com `antes` para a próxima; filtro por grupo (conversas, vendas,
   financeiro, tarefas).
5. **Ferramenta dos agentes (regra 12):** `ver_historico_do_contato`, nos internos com a permissão de quem pediu e a
   do responsável (vale o menor), e no MCP com a do responsável. Executa sem aprovação (só lê). Não traz o texto das
   mensagens nem das observações; os títulos das tarefas, escritos por outras pessoas, contam como texto de outros.

## Consequências

- Um acontecimento novo num módulo (por exemplo, a M11) entra no histórico com mais um trecho da consulta, sempre
  sobre os ids que quem olha alcança.
- As seções antigas da ficha continuam; o histórico é a visão de tudo junto.
