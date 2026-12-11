# 0090 Financeiro: contratos recorrentes (mensalidades, vigência e reajuste)

- **Data:** 11/12/2026
- **Situação:** aceita (o Sandro deu o "ok" e as duas partes entraram na main em 11/12/2026, PRs #350 e #352)
- **Tarefa:** M10-07, cartão #333

## Contexto

Sétima tarefa do M10 (spec `docs/spec/M10-financeiro.md`). O "repetir todo mês" da M10-02 (decisão 0085) cobre a
despesa fixa da própria empresa, mas não tem cliente, itens, vigência nem reajuste. A empresa que vende mensalidade
precisa de um contrato com o cliente que lance cada período sozinho. A tarefa é grande e sai em duas partes: esta
(banco, telas, ferramentas de leitura e a geração dos lançamentos) e a segunda (cobrança no Asaas de cada período,
reajuste com confirmação, avisos de fim e renovação e o contrato nascido do aceite da proposta).

## Decisão

1. **Tabela própria `contratos_financeiros`**, com o contato (obrigatório), negócio e proposta de origem (opcionais),
   periodicidade (mensal, trimestral, anual), dia do vencimento (o último dia do mês quando o mês é menor), início,
   vigência e situação (ativo, pausado, encerrado). Os itens ficam em `itens_dos_contratos_financeiros`, com o nome e
   o preço do momento: mudar o catálogo depois não muda o contrato. O valor do período é a soma dos itens.
2. **Vigência:** por padrão 12 meses com renovação automática; sem prazo também vale. No fim, com renovação, ganha
   mais os mesmos meses e segue; sem renovação, encerra sozinho depois do último período.
3. **Geração dos períodos pela rotina de minuto a minuto**, como as repetições: cada período vira uma conta a receber
   com o contato, a categoria, o centro de custo, a conta e o responsável do contrato, `dias_de_antecedencia` antes
   do vencimento (10 por padrão, de 0 a 60). Um índice único (contrato e competência) garante que nunca lança em
   dobro, mesmo com duas cópias da API. A função do banco que atravessa as empresas devolve só os ids.
4. **Pausar e retomar:** pausado não lança; ao retomar, os vencimentos que passaram durante a pausa não são lançados.
5. **Encerrar** pede o motivo e pode cancelar os períodos já lançados e ainda sem pagamento. Contrato não se apaga:
   encerrado fica para o histórico.
6. **Mudar os itens ou o valor** vale para os próximos períodos; os já lançados ficam como estão.
7. **Reajuste anual com confirmação** (nenhum, percentual fixo ou índice com o nome informado à mão, e o mês). Uma
   semana antes de lançar o período do mês do reajuste, a partir de um ano de contrato, o responsável recebe o aviso.
   No percentual fixo, a tela mostra o valor novo pronto; no índice, ele informa o percentual e a tela calcula. Ele
   aplica (cada item sobe o percentual, arredondando o centavo) ou mantém o valor. Sem decisão até o período ser
   lançado, segue o valor anterior e o reajuste deixa de esperar. O texto do aviso não leva valores (como os outros
   avisos do financeiro, que podem chegar por push e pelo Telegram); o valor novo aparece na tela do contrato.
8. **Ferramentas dos agentes só de leitura** (`listar_contratos` e `ver_contrato`), com o alcance de quem pediram;
   criar e mudar contratos fica com as pessoas.
9. **Quem cuida (regra 13):** o responsável é obrigatório e é quem recebe os períodos lançados e os avisos; desligado,
   os avisos vão a quem cuida do financeiro (o gestor da área e, sem ele, os administradores).
10. **Cobrança de cada período (segunda parte):** com o Asaas ligado, `mandar_cobranca` (ligado por padrão) e o
    contrato em real, cada período lançado ganha a cobrança na forma do contrato (o cliente escolhe, por padrão), e o
    link vai pela conversa aberta mais recente do contato, como mensagem da empresa (decisão D da spec: o cliente já
    contratou o valor). Sem conversa aberta, ou com o Asaas recusando, o lançamento fica e o aviso ao responsável diz
    o que fazer.
11. **Avisos do fim:** 30 dias antes do fim da vigência, o responsável é avisado de que o contrato termina ou de que
    renova sozinho (para encerrar antes, se for o caso), uma vez por fim; ao renovar, outro aviso com o fim novo.
12. **Contrato a partir do aceite da proposta:** os itens do catálogo marcados como mensais ou anuais viram um contrato
    por periodicidade, no preço da proposta (com o desconto), na forma de pagamento dela, com a categoria do funil e
    quem cuida do negócio como responsável. O dia do vencimento é o do primeiro vencimento do aceite, e o contrato
    lança a partir do período seguinte, porque o primeiro já está na conta a receber do aceite. Se o contrato não puder
    ser criado (um item arquivado, por exemplo), o aceite segue e o aviso diz para criar à mão.

## Alternativas descartadas

- **Ampliar as repetições da M10-02:** elas são da despesa fixa e não têm cliente, itens, vigência nem reajuste; somar
  tudo isso lá misturaria duas coisas diferentes.
- **Gerar todos os períodos da vigência de uma vez:** a mudança de valor, o reajuste e o encerramento obrigariam a
  mexer em dezenas de lançamentos futuros; gerando com antecedência, só os próximos existem.

## Consequências

- `lancamentos_financeiros` ganhou `contrato_id`, que aparece no formato do lançamento (as ferramentas de lançamento
  mudaram de assinatura por isso).
- Por enquanto a cobrança do período vai só pela conversa. O e-mail entra com o canal de e-mail do M13, pelo próprio
  Mago OS, e não pelas notificações do Asaas (decisão do Sandro em 11/12/2026).
- O aceite com item recorrente deixou de pedir para lançar os períodos seguintes à mão (decisão 0089, item 7).
- Ainda sem teste contra o sandbox de verdade do Asaas: os testes usam o Asaas falso.
- M10-08 (decisão 0091): o contrato ganhou a régua de cobrança própria (`regua_id`).
