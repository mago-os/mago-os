# 0090 Financeiro: contratos recorrentes (mensalidades, vigência e reajuste)

- **Data:** 11/12/2026
- **Situação:** primeira parte proposta (aguarda o "ok" do Sandro no PR)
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
7. **Reajuste anual guardado desde já** (nenhum, percentual fixo ou índice com o nome informado à mão, e o mês). A
   aplicação, com o aviso ao responsável para confirmar o valor novo, vem na segunda parte; sem confirmação, segue o
   valor anterior.
8. **Ferramentas dos agentes só de leitura** (`listar_contratos` e `ver_contrato`), com o alcance de quem pediram;
   criar e mudar contratos fica com as pessoas.
9. **Quem cuida (regra 13):** o responsável é obrigatório e é quem recebe os períodos lançados.

## Alternativas descartadas

- **Ampliar as repetições da M10-02:** elas são da despesa fixa e não têm cliente, itens, vigência nem reajuste; somar
  tudo isso lá misturaria duas coisas diferentes.
- **Gerar todos os períodos da vigência de uma vez:** a mudança de valor, o reajuste e o encerramento obrigariam a
  mexer em dezenas de lançamentos futuros; gerando com antecedência, só os próximos existem.

## Consequências

- `lancamentos_financeiros` ganhou `contrato_id`, que aparece no formato do lançamento (as ferramentas de lançamento
  mudaram de assinatura por isso).
- A segunda parte acrescenta a cobrança de cada período, o reajuste, os avisos e o contrato criado pelo aceite.
