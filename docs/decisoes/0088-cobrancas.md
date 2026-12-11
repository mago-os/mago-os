# 0088 Financeiro: cobranças por boleto, Pix e cartão

- **Data:** 11/12/2026
- **Situação:** proposta (aguarda o "ok" do Sandro no PR)
- **Tarefa:** M10-05, cartão #331

## Contexto

Quinta tarefa do M10 (spec `docs/spec/M10-financeiro.md`). Com a camada de pagamentos e a baixa automática prontas
(decisão 0087), falta gerar a cobrança no Asaas a partir de um lançamento a receber. É uma tarefa G, em dois PRs: o
primeiro com a cobrança do lançamento (gerar, segunda via, cancelar, situação, configuração e ferramentas dos
agentes); o segundo com o link de pagamento avulso e o envio ao contato pela conversa.

## Decisão

1. **Cobra o que falta pagar** do lançamento a receber em aberto, em real, do contato ligado a ele. O Asaas exige o
   CPF ou CNPJ do cliente: sem ele, o Mago OS recusa e diz o que cadastrar. O id do lançamento vai como referência
   (`externalReference`), e é ele que faz a baixa automática quando o cliente paga (decisão 0087).
2. **O cliente no Asaas é criado uma vez** por contato e conta de pagamentos (`clientes_no_gateway`), com o e-mail e o
   celular brasileiro principais e as notificações do Asaas como a empresa escolheu.
3. **Uma cobrança em andamento por lançamento** (índice único no banco, com o lançamento travado na transação). A
   **segunda via** cancela a anterior no Asaas e gera outra com o vencimento novo, apontando para a que substituiu;
   **cancelar** tira do Asaas. Só a que ainda não foi paga, confirmada ou está em análise pode ser cancelada. As
   antigas ficam no histórico do lançamento.
4. **Vencimento:** o do lançamento, ou hoje se já passou; nunca antes de hoje.
5. **Situação pelos avisos do Asaas:** gerada, vista (o cliente abriu a fatura ou o boleto, eventos
   `PAYMENT_CHECKOUT_VIEWED` e `PAYMENT_BANK_SLIP_VIEWED`, que entram no cadastro dos avisos), vencida, confirmada,
   paga, em análise, estornada e cancelada. O aviso atrasado nunca volta uma paga para trás. As contas ligadas antes
   desta mudança recebem os dois eventos novos ao trocar a chave.
6. **Juros, multa e desconto da empresa** ficam na conta de pagamentos (juros ao mês até 10%, multa até 10%, desconto
   até o vencimento até 50%) e vão em cada cobrança. Zero deixa de fora (vale o que estiver na conta do Asaas).
7. **Quem pode:** ver as cobranças com "ver" no financeiro (no alcance do lançamento); gerar, segunda via e cancelar
   com "editar" no alcance e o segundo fator ligado, como dar baixa. Cada ação vai para a auditoria, sem valores.
8. **Agentes (regra 12):** `ver_cobranca` executa; `criar_cobranca` pede a aprovação de uma pessoa (decisão D da spec)
   e, aprovada, gera com o menor alcance entre quem pediu e o responsável pelo agente. A aprovação mostra o lançamento,
   o contato, a forma e o vencimento.

## Alternativas descartadas

- **Gerar a cobrança fora da transação do lançamento:** duas pessoas ao mesmo tempo gerariam duas cobranças no Asaas.
  Com o lançamento travado, a segunda espera e recusa; se o banco falhar depois de o Asaas criar, o Mago OS cancela lá.
- **Mudar o vencimento da cobrança no Asaas em vez da segunda via:** o boleto já impresso ou o Pix já copiado pelo
  cliente continuaria valendo com o valor antigo. A segunda via deixa claro qual vale.

## Consequências

- O cancelamento do lançamento não cancela a cobrança sozinho: se o cliente pagar uma cobrança de um lançamento
  cancelado, a baixa automática falha e avisa quem cuida (decisão 0087).
- Ainda sem teste contra o sandbox de verdade do Asaas: os testes usam o Asaas falso.
