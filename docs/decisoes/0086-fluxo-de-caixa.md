# 0086 Financeiro: transferências, saldo consolidado e fluxo de caixa

- **Data:** 11/12/2026
- **Situação:** aceita (o Sandro aprovou o PR #344 em 11/12/2026)
- **Tarefa:** M10-03, cartão #329

## Contexto

Terceira tarefa do M10 (spec `docs/spec/M10-financeiro.md`), sobre as contas (decisão 0084) e os lançamentos e
baixas (decisão 0085). Responde "quanto dinheiro temos hoje e quanto vamos ter", por conta e por moeda.

## Decisão

1. **Transferência** (tabela `transferencias_financeiras`): sai de uma conta e entra em outra **ativa e da mesma
   moeda**, num dia (até amanhã, por causa dos fusos), com descrição opcional. Não é receita nem despesa: muda o saldo
   das duas contas e se anula no consolidado. A errada é estornada com motivo e fica marcada. Registrar e estornar são
   `editar` no financeiro, pedem o 2FA ligado (mexem no dinheiro das contas) e viram auditoria sem o valor. Não viram
   ferramenta dos agentes, como dar baixa.
2. **Saldo de uma conta**: o saldo inicial, no começo do dia dele, mais as baixas (receita soma, despesa tira) e as
   transferências desse dia até hoje no fuso da empresa, sem as estornadas. O que vem antes do dia do saldo inicial já
   está nele. O **consolidado** soma as contas ativas por moeda, sem converter.
3. **Fluxo de caixa**, por dia, semana (segunda a domingo) ou mês, no período pedido (padrão: do começo do mês passado
   ao fim do mês que vem, por semana; até 400 períodos):
   - **realizado**: as baixas e as transferências;
   - **previsto**: o que falta pagar dos lançamentos em aberto, no vencimento, de hoje em diante. **O atrasado conta
     como previsto para hoje**, para o saldo projetado não ignorar o que ainda vai sair;
   - **saldo no fim de cada período**, com o período em que fica negativo destacado e o primeiro dia negativo avisado.
   - As mensalidades futuras entram no previsto quando a M10-07 existir.
4. **Filtros**: por conta, o fluxo usa o saldo e as transferências dessa conta e os lançamentos previstos nela (os
   lançamentos sem conta prevista só aparecem no consolidado). Por centro de custo, mostra só as entradas e as saídas
   do centro, sem saldo, porque as contas não pertencem a um centro.
5. **Quem vê**: saldos, fluxo e transferências são dados sensíveis do financeiro (decisão 0084): só quem tem "ver
   dados sensíveis" (o administrador, o gestor da área e quem o administrador liberar). O membro da área que só lança
   não vê.
6. **Ferramenta dos agentes** `ver_fluxo_de_caixa` (só leitura, também no MCP e na API pública como
   `GET /v1/financeiro/fluxo-de-caixa`): responde só se todos que limitam o agente veem os dados sensíveis.
7. **Exportação em CSV** feita na tela, com ponto e vírgula e vírgula nos centavos (abre direto nas planilhas em
   português), uma linha por período e moeda.

## Consequências

- Nada de saldo gravado: um estorno ou uma baixa com data antiga muda o saldo na hora, sem rotina de recálculo. As
  consultas somam por dia com índices por empresa e dia; se um dia ficar lento, um saldo diário materializado entra
  sem mudar o contrato.
- A conta criada sem o dia do saldo inicial passou a usar hoje no fuso da empresa (antes, o dia do servidor).
