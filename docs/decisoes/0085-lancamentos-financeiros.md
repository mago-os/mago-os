# 0085 Financeiro: contas a pagar e a receber, parcelas, baixa e reembolsos

- **Data:** 10/12/2026
- **Situação:** aceita (respostas do Sandro às perguntas A e B em 10/12/2026)
- **Tarefa:** M10-02, cartão #328

## Contexto

Segunda tarefa do M10 (spec `docs/spec/M10-financeiro.md`), sobre a base da decisão 0084 (plano de contas, centros de
custo e contas). É uma tarefa G: entra em dois PRs, o primeiro com os lançamentos e o segundo com o "Meu financeiro"
(reembolsos), avisos e webhooks.

## Decisão

1. **Lançamento** (tabela `lancamentos_financeiros`): tipo (receita ou despesa), descrição, valor em centavos e moeda,
   vencimento (dia), competência (mês, padrão o do vencimento), categoria (do mesmo tipo, ativa), centro de custo,
   conta prevista (da mesma moeda), contato, negócio e projeto ligados (opcionais), responsável (pessoa ativa, padrão
   quem lançou), quem lançou (pessoa ou agente), situação gravada (`em_aberto`, `pago`, `cancelado`) e o motivo do
   cancelamento. **"Atrasado" não é gravado:** é `em_aberto` com o vencimento antes de hoje no fuso da empresa,
   calculado na consulta. Assim nada precisa de uma rotina para "virar" atrasado. Nada se apaga de vez: cancelar
   guarda o motivo. Valor, juros, multa e desconto são `[sensivel]` só no sentido da auditoria (nunca vão aos
   detalhes nem aos registros); quem vê o lançamento vê o valor dele.
2. **Parcelas:** um lançamento parcelado vira N lançamentos ligados por um `grupo_de_parcelas_id`, com `parcela` e
   `de_parcelas` (1/3, 2/3, 3/3). Iguais (o resto dos centavos vai na primeira) ou com valores e vencimentos próprios.
   Cada parcela tem a própria baixa. "Esta e as seguintes" muda ou cancela a parcela escolhida e as de número maior
   ainda em aberto; as já pagas ficam como estão.
3. **Baixa** (tabela `baixas_financeiras`): várias por lançamento (baixa parcial), cada uma com data, conta onde caiu
   (da mesma moeda), valor pago, juros, multa e desconto. O lançamento vira `pago` quando o que foi pago menos juros
   e multa, mais o desconto, cobre o valor. **Estorno** com motivo marca a baixa como estornada (não apaga) e o
   lançamento volta a `em_aberto`. Dar baixa e estornar são `editar` no financeiro (decisão 0084), exigem o 2FA
   ligado e viram evento de auditoria sem os valores. Não são ferramentas dos agentes (alto risco).
4. **Comprovantes:** tabela própria `comprovantes_financeiros`, no mesmo depósito e com a mesma conferência do
   antivírus dos anexos, como as mídias comerciais (M9-05). Os anexos do núcleo são presos às tarefas; mudar isso
   mexeria nas tarefas, então fica separado. Até 10 arquivos por lançamento, de 25 MB cada.
5. **Quem vê e muda:** pelas permissões da decisão 0084. "Meus" são os lançamentos que a pessoa lançou ou de que é
   responsável; "equipe" e "tudo" são todos os da empresa.
6. **Avisos** (regra 13): vencendo (na véspera) e vencido (no dia seguinte ao vencimento), às 8h no fuso da empresa,
   ao responsável pelo lançamento; sem ele ativo, ao gestor da área financeiro e aos administradores. Seguem as
   preferências de aviso da pessoa (app, Telegram ou WhatsApp), um por lançamento e por tipo.
7. **Meu financeiro (reembolsos)** (tabela `reembolsos`): toda pessoa ativa pede reembolso de uma despesa sua, com
   descrição, valor, data, categoria opcional e o comprovante; acompanha a situação (`enviado`, `aprovado`,
   `recusado` com o motivo, `pago`). Os dados para receber (chave Pix, ou banco, agência e conta) ficam em
   `dados_para_receber`, `[sensivel]`, vistos só pela pessoa e por quem vê os dados sensíveis do financeiro. Quem
   tem `aprovar` no financeiro aprova ou recusa; o aviso do pedido vai ao gestor da área financeiro e, sem ele, aos
   administradores. Aprovado, vira uma conta a pagar ligada ao pedido, com a data de pagamento que quem aprova escolhe (sugestão: daqui
   a 7 dias) e quem aprova como responsável, para receber o aviso de vencimento (pergunta A); quando essa conta é paga, o
   pedido fica `pago` e a pessoa é avisada.
8. **Ferramentas dos agentes:** `listar_lancamentos` e `ver_lancamento` (executam); `lancar_despesa` e
   `lancar_receita` (criam em aberto, executam com a permissão de quem pediu); `pedir_reembolso` (qualquer pessoa,
   o agente age por ela). Dar baixa, estornar e cancelar ficam com as pessoas.
9. **API pública, MCP e webhooks:** módulo `financeiro` com listar, ver e criar lançamentos; eventos
   `lancamento.criado`, `lancamento.pago` e `lancamento.cancelado`, só com os ids.
10. **Telas:** Financeiro > A pagar e A receber (filtros por período, situação, categoria, contato e centro de custo,
    totais do filtro por moeda, ficha do lançamento com parcelas, baixas e comprovantes); "Meu financeiro" no menu de
    todas as pessoas; os lançamentos ligados na ficha do contato e do negócio.

11. **Repetir todo mês** (pergunta B; tabela `repeticoes_financeiras`): ao lançar uma despesa ou receita fixa (aluguel,
    internet, assinatura), a pessoa marca "repetir todo mês". A repetição guarda o modelo (descrição, valor, moeda,
    dia do vencimento, categoria, centro de custo, conta, contato e responsável) e cada lançamento gerado aponta para
    ela (`repeticao_id`). A rotina diária dos avisos mantém lançados os meses até dois à frente, no mesmo dia (ou no
    último dia do mês, se ele for menor), sem gerar duas vezes o mesmo mês. Mudar "esta e as seguintes" num lançamento
    repetido muda também o modelo; "parar de repetir" encerra a repetição e pode cancelar os meses já gerados em
    aberto. Contratos com clientes, com cobrança, continuam na M10-07. Entra no segundo PR, junto da rotina diária.

## Detalhes da segunda parte (11/12/2026)

- `pedir_reembolso` é só dos agentes internos: o comprovante é um arquivo que a própria pessoa mandou pelo Telegram
  (de `arquivos_recebidos`), e cada arquivo vira um pedido só. Agentes externos não têm por onde mandar o recibo.
- Ninguém decide o próprio pedido de reembolso (outra pessoa com `aprovar` decide), e quem pede não recebe o aviso do
  próprio pedido.
- A conta a pagar de um reembolso aprovado, se cancelada, deixa o pedido `recusado` com o motivo do cancelamento, e a
  pessoa é avisada. O estorno do pagamento volta o pedido de `pago` para `aprovado`.
- O aviso "vencendo" sai na véspera, ou no próprio dia quando o lançamento foi feito tarde (vence hoje e ainda não
  avisou). Os textos dos avisos não levam o valor.
- A data do gasto (reembolso) e a do pagamento (baixa) aceitam até um dia depois de hoje no fuso da empresa: quem
  está noutro fuso, ou perto da meia-noite, já pode estar no dia seguinte.
- "Parar de repetir" fica no lançamento repetido; cancelar "este e os seguintes" num mês repetido também para a
  repetição.

## Perguntas ao Sandro (respondidas em 10/12/2026)

- **A. Reembolso aprovado:** quem aprova escolhe a data de pagamento (sugestão: daqui a 7 dias) e fica como
  responsável pela conta a pagar. Resposta: "pode ser assim".
- **B. Despesas fixas que se repetem:** incluir um "repetir todo mês" já na M10-02. Resposta: "pode incluir"
  (item 11).

## Consequências

- A situação "atrasado" sempre bate com o relógio, sem rotina, e os testes usam o relógio falso.
- O fluxo de caixa (M10-03) soma as baixas por conta e moeda, e o previsto pelos lançamentos em aberto.
- As cobranças (M10-05) ligam a cobrança ao lançamento a receber; a baixa automática do Asaas usa a mesma tabela de
  baixas.
