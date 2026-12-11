# 0087 Financeiro: camada de pagamentos e conector Asaas

- **Data:** 11/12/2026
- **Situação:** aceita a parte 1 (PR #345, 11/12/2026); a parte 2 aguarda o "ok" do Sandro no PR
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

## Parte 2: baixa automática (respostas do Sandro em 11/12/2026)

9. **A cobrança leva o id do lançamento** como referência (`externalReference`, gerada na M10-05). Confirmada ou paga,
   o lançamento a receber ganha a baixa na carteira do gateway, no dia em que o cliente pagou, sem pessoa: a baixa
   guarda o aviso que a fez e aparece como "baixa automática pelo Asaas". O valor acima do que faltava entra como
   juros; abaixo, como desconto.
10. **Cartão: baixa na confirmação** (resposta A), sem esperar os cerca de 30 dias até o dinheiro ficar disponível.
    O "recebido" que vem depois acha o lançamento pago e é ignorado: uma baixa só.
11. **Tarifa lançada sozinha** (resposta B): o valor menos o líquido vira uma despesa paga na carteira, na categoria
    de tarifas quando o plano tem uma ("Tarifas bancárias e de pagamento" nos modelos). O saldo da carteira bate com o
    do Asaas.
12. **Estorno ou chargeback no Asaas** não estorna sozinho (o estorno pede motivo e uma pessoa): avisa quem cuida do
    financeiro e os administradores.
13. **Nada sem dono:** o pagamento avisa o responsável pelo lançamento (sem ele ativo, quem cuida do financeiro). O
    que não dá para baixar sozinho (lançamento cancelado, não é a receber, outra moeda, erro) fica "falhou", com o
    motivo na tela de Pagamentos, e avisa quem cuida do financeiro e os administradores. O aviso nunca volta com erro
    ao Asaas (já foi guardado), para a fila do Asaas não parar.
14. **Conferência de 6 em 6 horas** de cada conta ligada: a chave ainda funciona e o endereço dos avisos continua
    ligado no Asaas (a fila do Asaas para depois de muitas falhas). Na primeira falha a conta passa a "com falha" e
    avisa uma vez; quando volta, a falha some.

## Consequências

- Nenhuma tela ou módulo depende do formato do Asaas; trocar ou somar gateways não muda as telas.
- O teste de tela simula as respostas no navegador (os testes de tela não usam a internet); a API de verdade com o
  Asaas falso fica em `testes/src/financeiro-pagamentos.test.ts`.
