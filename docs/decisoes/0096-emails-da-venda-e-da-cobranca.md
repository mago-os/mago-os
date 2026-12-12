# 0096 Financeiro: e-mails da venda fechada e de cada período do contrato

- **Data:** 12/12/2026
- **Situação:** aceita (o Sandro aprovou as escolhas e o PR #361 em 12/12/2026)
- **Tarefa:** M10-13

## Contexto

No teste do marco do M10 (12/12/2026), o Sandro notou que o link de pagamento só foi pela conversa (WhatsApp) e pediu
que o Mago OS mande sempre um e-mail que formalize a venda, com o link de pagamento (ou os links das parcelas), e um
e-mail a cada período de um contrato recorrente. Para um cliente empresa, o e-mail é o registro formal da venda.

Hoje o Mago OS manda e-mail só para as pessoas da equipe (convite, senha, aparelho novo), pelo Resend, como
"Mago OS <nao-responda@osmago.com>" (`nucleo/src/acesso/carteiro.ts`). O canal de e-mail com os clientes (ler e
responder a caixa da empresa) continua no M13, pelo agregador (decisão 0046). As notificações do próprio Asaas seguem
desligadas (decisão C da spec do M10): quem fala com o cliente é o Mago OS.

## Decisão

1. **E-mail de venda fechada.** Quando a proposta é aceita e a conta a receber nasce (M10-06), sai um e-mail para o
   contato com: o número e o título da proposta, os itens, o total, as condições de pagamento, o link da página da
   proposta aceita, o PDF da proposta anexado e o link de pagamento. Se for parcelado, a lista de todas as parcelas,
   cada uma com o vencimento, o valor e o link da cobrança dela. Sem cobrança no Asaas (Asaas desligado ou recusou),
   o e-mail sai sem os links e diz que a cobrança vem depois.
2. **E-mail de cada período do contrato.** Quando o contrato lança o período e a cobrança é gerada (M10-07), sai o
   e-mail da fatura do período: o contrato, o período, os itens, o valor, o vencimento e o link de pagamento.
3. **Remetente (recomendado):** o e-mail sai pelo Resend do Mago OS com o nome da empresa, como
   "4xpert via Mago OS <cobranca@osmago.com>", com o logo e as cores da marca da empresa, e com o **responder para**
   no e-mail da empresa (Dados da empresa). Assim a resposta do cliente chega na caixa da empresa. O domínio próprio da
   empresa no remetente fica para o M13, com o canal de e-mail.
4. **Para quem vai:** o e-mail principal do contato (Contatos). Sem e-mail, o e-mail não sai, e a ficha da conta
   mostra o motivo; a cobrança continua pelos outros canais escolhidos (decisão 0097). O contato que pediu para sair
   não recebe e-mail de régua, mas recebe o de venda fechada e o da fatura do período, que são da venda que ele fez.
5. **Registro:** cada e-mail fica na ficha da conta a receber (enviado, para quem, quando, ou o motivo de não ter
   saído) e na linha do tempo do contato. Se o Resend recusar, o responsável da conta recebe um aviso (regra 13:
   o responsável da conta, o do contrato ou quem cuida do financeiro).
6. **Os textos são fixos nesta tarefa**, curtos e sem o travessão. Personalizar o texto do e-mail fica para depois.

## Alternativas descartadas

- **Ligar as notificações do Asaas para ter o e-mail:** o cliente recebe a cobrança duas vezes, de duas origens, e o
  e-mail do Asaas não formaliza a venda (não tem os itens nem a proposta).
- **Esperar o canal de e-mail do M13:** o pedido do Sandro é para já, e só enviar não precisa do agregador.

## Consequências

- O carteiro ganha um remetente da cobrança e o anexo do PDF; o Resend cobra por e-mail enviado (cabe no plano atual
  nesta fase).
- `cobranca@osmago.com` precisa estar no domínio verificado do Resend (o mesmo de `nao-responda@`).
- Os testes usam um carteiro falso, como hoje.
- Na implementação (12/12/2026), Dados da empresa ganhou o campo "E-mail para os clientes", que não existia. Vazio, a
  resposta vai para o e-mail de quem cuida da conta. A empresa ainda não tem cores da marca (só o logo), então o
  e-mail usa o visual neutro do Mago OS; e, como o contato ainda não tem linha do tempo, o registro fica na ficha da
  conta a receber.
