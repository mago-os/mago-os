# 0079 Qualificação por critérios com pontos, por funil

- **Data:** 08/12/2026
- **Situação:** proposta (spec aprovada pelo Sandro em 08/12/2026, decisão 7 do M9; contratos e esta nota esperam o
  "aprovado" dele)
- **Tarefa:** M9-12, cartão #312

## Contexto

Na M9-06, o SDR dá a nota do lead "no olho": lê o perfil de cliente ideal e a conversa e escreve um número de 0 a 100
com o motivo. Dois leads parecidos podem receber notas diferentes, e ninguém sabe dizer por que deu 72 e não 68. No teste
do marco, o Sandro pediu critérios claros, com pontos configuráveis por funil e sugeridos pelo sistema, a nota de lead
quente configurável e uma regra para o lead que não chega à nota.

## Decisão

1. **Critérios por funil.** Cada funil tem até 12 critérios, cada um com o nome, a pergunta que o agente precisa
   responder e os pontos; os pontos somam 100 (a tela mostra a soma e não salva com outro total). Só quem configura
   vendas muda, em Vendas › Configurações, no editor do funil. Todo funil (o padrão e os que já existem, pela migração)
   nasce com os critérios padrão: segmento 20, porte 15, região 10, orçamento 25, prazo 15 e quem decide 15.
2. **"Sugerir critérios".** O botão no editor do funil usa a conta de IA e o modelo do **coordenador** da empresa
   para propor os critérios e os pontos a partir do nome e das etapas do funil, do perfil de cliente ideal, do catálogo
   e de um objetivo opcional que a pessoa escreve. A resposta é só uma proposta na tela, que a pessoa edita, tira ou
   completa antes de salvar. O custo entra no gasto do coordenador, com o teto dele. Sem coordenador com modelo, o botão
   explica o que falta.
3. **O agente marca, o sistema soma.** A ferramenta `avaliar_lead` passa a receber as marcas: em cada critério, sim, não
   ou "ainda não sei", com o trecho da conversa que justifica, e um resumo. A nota do negócio é a soma dos pontos dos
   "sim", e o motivo é o resumo. `ver_negocio_do_cliente` mostra os critérios do funil e as marcas, para o agente saber
   o que ainda precisa perguntar. Uma pessoa também marca ou corrige na ficha do negócio, e a última marca de cada
   critério vale (quem marcou e quando ficam guardados).
4. **A conta na ficha.** O cartão da nota mostra cada critério, a marca, os pontos que somou, quem marcou e o trecho.
   No Kanban e na lista, a nota como hoje.
5. **Nota para lead quente da empresa**, de 50 a 95 (padrão 70), no perfil de cliente ideal. O aviso de lead quente, o
   selo no Kanban e as instruções do SDR usam esse número.
6. **Lead abaixo da nota**, quando todos os critérios já têm sim ou não, segue a regra do funil:
   - **nutrir** (padrão para funis com uma etapa e uma cadência de nutrição escolhidas; senão, "deixar"): o negócio vai
     para a etapa de nutrição e entra na cadência escolhida; se o cliente responder, a cadência para (como já faz) e o
     SDR pode marcar de novo; passando da nota, o negócio volta para a primeira etapa aberta depois de "Novo lead" e quem
     cuida é avisado. Sem resposta até o fim da cadência, o negócio vira perdido com o motivo "sem resposta" se o funil
     pedir (`perderSemResposta`), ou fica parado na etapa de nutrição;
   - **perder:** o agente agradece e o negócio vira perdido com o motivo "fora do perfil";
   - **deixar:** nada muda, uma pessoa decide.
   Os motivos de perda "fora do perfil" e "sem resposta" passam a existir em toda empresa (a lista continua editável).
   A regra roda quando o agente (ou uma pessoa) marca o último critério que faltava, e uma vez por negócio a cada
   avaliação completa.
7. **Os negócios que já têm nota** continuam com ela até o agente ou uma pessoa marcar os critérios.
8. **Nada sem dono (regra 13):** o negócio que volta da nutrição e o lead quente avisam quem cuida (`pessoaQueCuida`);
   o negócio perdido pela regra registra o motivo e o agente na linha do tempo.

## Contratos

`contratos/src/vendas/qualificacao.ts` (`CriterioDeQualificacao`, `QualificacaoDoFunil`, `LeadFrioDoFunil`,
`PedidoDeQualificacaoDoFunil` e a conferência da soma, `PedidoDeSugestaoDeCriterios`, `MarcaDoCriterio`,
`PedidoDeMarcarCriterios`, `QualificacaoDoNegocio`, `EntradaDeAvaliarLead`, os critérios padrão e os limites);
`PerfilDeClienteIdeal.notaDeLeadQuente`; a ferramenta `avaliar_lead` com a entrada nova (assinatura atualizada).

## O que fica de fora

- Critérios com pesos negativos ou com respostas além de sim e não (por exemplo, faixas de orçamento).
- O agente mudar os critérios ou os pontos sozinho.
- Times de vendas por funil (M9-13) e a base de conhecimento (M9-14).
