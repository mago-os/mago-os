# 0079 Qualificação por critérios com pontos, por funil

- **Data:** 08/12/2026
- **Situação:** aceita (contratos e esta nota aprovados pelo Sandro em 08/12/2026, com a opção A: a nutrição só vale
  depois de escolhidas a etapa e a cadência; até lá, o funil fica em "deixar")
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

## Ajustes ao construir

- **Os motivos de perda** são os padrões que já existiam: "Não era o perfil" (fora do perfil) e "Parou de responder"
  (sem resposta). Se a empresa tirou ou arquivou um deles, a regra cria ou desarquiva.
- **A sugestão da IA** usa a conta e o modelo do coordenador da empresa (com os tetos de gasto e o consumo
  registrado). Sem coordenador ligado, ou com a assinatura da Anthropic (que só roda pelo Claude Code), a tela explica.
  Os pontos que a IA devolve são ajustados para somar 100; a sugestão só entra no funil quando a pessoa salva.
- **A nutrição** espera uma semana depois do último passo da cadência antes de concluir, para dar tempo de o cliente
  responder; só então o negócio vira perdido (se o funil pedir). "Em nutrição" é ter a inscrição de nutrição ativa, e
  não só estar na etapa: a etapa de nutrição pode ser a primeira do funil. Esquentando, a nutrição para (motivo "o lead
  esquentou") e, se o negócio ainda está na etapa de nutrição, ele volta para a primeira etapa aberta depois de
  "Novo lead".
- **A regra do lead frio vale uma vez**, na revisão automática: só na primeira etapa aberta do funil (a da
  qualificação), quando o lead acaba de ficar abaixo da nota com tudo respondido e nunca passou pela nutrição. Um
  negócio já adiante (por exemplo na Proposta) que esfria, ou um lead que respondeu à nutrição e continua frio, fica
  com uma pessoa. "Voltou da nutrição" vale com a nutrição ativa ou, depois de o cliente responder, enquanto o negócio
  está na etapa de nutrição.
- **Nada sem dono no lead frio:** com "deixar" (ou se a nutrição não começa, por exemplo porque o contato pediu para
  não receber mensagens automáticas, e aí o negócio fica onde estava), quem cuida do negócio (`pessoaQueCuida`)
  recebe o aviso `negocio_para_voce` para decidir o próximo passo. Sem tipo de aviso novo, para não mexer no contrato
  das notificações.
- **A nutrição que termina sem resposta** fecha o negócio dentro de um ponto de salvamento: uma recusa ao fechar não
  segura as cadências das outras inscrições da empresa. Só fecha se o funil ainda está em "nutrir".
- **O trecho** de uma marca fica quando uma pessoa confirma a mesma marca sem trecho novo; mudando a marca, o trecho
  de antes sai.
- **Quem marcou:** quando um agente marca, a ficha mostra o agente (a pessoa responsável por ele fica gravada junto).
  A marca de uma pessoa sem resumo deixa o resumo da nota como "Soma dos critérios marcados na ficha.".
- **A rota antiga da nota** (`POST /vendas/negocios/:id/nota`) continua para a API; a ficha passou a usar as marcas.
- **O link do aviso de lead quente** passou a abrir a ficha do negócio (`/vendas/<id>`), como os outros avisos de
  vendas.

## O que fica de fora

- Critérios com pesos negativos ou com respostas além de sim e não (por exemplo, faixas de orçamento).
- O agente mudar os critérios ou os pontos sozinho.
- Times de vendas por funil (M9-13) e a base de conhecimento (M9-14).
