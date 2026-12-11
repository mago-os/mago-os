# 0087 Financeiro: camada de pagamentos e conector Asaas

- **Data:** 11/12/2026
- **Situação:** proposta (aguarda o "ok" do Sandro no PR)
- **Tarefa:** M10-04, cartão #330

## Contexto

Quarta tarefa do M10 (spec `docs/spec/M10-financeiro.md`). As cobranças (M10-05), a cobrança no aceite da proposta
(M10-06), os contratos recorrentes (M10-07) e a régua (M10-08) dependem de falar com um gateway de pagamento. O plano
diz que a conta e as tarifas são do cliente: cada empresa liga a própria conta. É uma tarefa G, em dois PRs: o
primeiro com a camada, a conta e os avisos; o segundo com a baixa automática e os avisos de falha.

## Decisão

1. **Camada própria** (`contratos/src/financeiro/pagamentos.ts`): o resto do sistema fala com
   `ConectorDePagamentos` (criar cliente, criar, consultar e cancelar cobrança, criar assinatura, cadastrar avisos e
   ler um aviso), sempre em centavos e com as situações em português. O Asaas é o primeiro conector
   (`nucleo/src/financeiro/asaas.ts`); o Stripe e outros entram depois com o mesmo contrato.
2. **Asaas, API v3:** sandbox `https://api-sandbox.asaas.com/v3` (ambiente "testes") e `https://api.asaas.com/v3`
   (produção). A chave vai no cabeçalho `access_token` (não é Bearer), com um User-Agent próprio. Juros, multa e
   desconto só vão quando a empresa configura, porque mandar vazio apaga os da conta no Asaas.
3. **Conta de pagamentos da empresa:** uma por gateway. Ligar testa a chave (o saldo do Asaas), cadastra no Asaas o
   endereço dos avisos com um token novo e só então grava. A chave vai para o cofre do núcleo (o mesmo das contas de
   IA) e nunca volta: a tela vê os 4 últimos caracteres. Trocar a chave tira o cadastro antigo (com a chave antiga);
   desligar tira o cadastro e para de receber. Testar marca a falha na conta e a limpa quando volta. Configurar pede
   "aprovar" no financeiro, "ver dados sensíveis" e o segundo fator; vira auditoria só com o gateway e o ambiente.
4. **Carteira do gateway:** ao ligar pela primeira vez nasce no financeiro a conta "Carteira Asaas" (carteira de
   pagamento, em reais, saldo zero de hoje). É onde as baixas automáticas vão cair.
5. **Avisos (webhook):** rota pública `POST /api/publico/pagamentos/asaas/<id da conta>`, com o token no cabeçalho
   `asaas-access-token`, nunca a chave da API. Do token o banco guarda só o SHA-256, comparado em tempo constante.
   Token errado responde 401; conta desconhecida ou desligada, 404; corpo sem id ou sem evento, 400; nada disso é
   guardado. O aviso certo é guardado uma vez pelo id do evento: o Asaas entrega "pelo menos uma vez", e o repetido
   só soma em "vezes", sem ser processado de novo. Os campos desconhecidos são ignorados (o Asaas avisa que pode
   acrescentar campos).
6. **Notificações do Asaas desligadas por padrão** nos clientes criados pelo Mago OS (`notificationDisabled`), para a
   régua ser a do Mago OS, sem mensagem em dobro. A empresa pode ligar.
7. **Sem ferramenta de agente** nesta parte: ligar e trocar a chave é configuração sensível (como as contas de IA). As
   ferramentas de cobrança entram na M10-05.
8. **Testes sem rede:** o Asaas falso (`gatewayFalso`) imita as respostas e guarda o token cadastrado, para o teste
   mandar avisos à rota pública. O conector de verdade é testado com um `fetch` falso.

## Em aberto para o segundo PR (perguntas ao Sandro)

- **A. Cartão:** dar baixa na confirmação (o dinheiro fica disponível uns 30 dias depois) ou só no recebimento.
- **B. Tarifa do Asaas:** lançar a tarifa sozinha como despesa paga na carteira, para o saldo bater com o do Asaas.

## Consequências

- Nenhuma tela ou módulo depende do formato do Asaas; trocar ou somar gateways não muda as telas.
- O teste de tela simula as respostas no navegador (os testes de tela não usam a internet); a API de verdade com o
  Asaas falso fica em `testes/src/financeiro-pagamentos.test.ts`.
