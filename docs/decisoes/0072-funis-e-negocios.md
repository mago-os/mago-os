# 0072 Funis e negócios (CRM)

- **Data:** 02/12/2026
- **Situação:** proposta (spec do M9 aprovada pelo Sandro em 02/12/2026; contratos e esta nota esperam o "aprovado" dele)
- **Tarefa:** M9-04, cartão #291

## Contexto

O M9 traz o CRM: o funil de vendas de cada empresa e os negócios (oportunidades) de cada contato. É a base do agente
SDR (M9-06), da passagem para o especialista pela etapa (M9-07), das propostas (M9-08) e da cadência (M9-09).

## Decisão

1. **Funis e etapas:** cada empresa nasce com o funil padrão "Vendas" (Novo lead, Qualificado, Reunião, Proposta,
   Negociação, Ganho e Perdido) e pode ter até 20 funis, cada um com até 15 etapas. Cada etapa tem um tipo fixo:
   aberta, ganho ou perdido; todo funil tem pelo menos uma aberta, exatamente uma de ganho e uma de perdido. Renomear
   e reordenar pode; tirar uma etapa só se ela estiver vazia; o tipo de uma etapa não muda. Funil com negócios não
   se apaga: é arquivado.
2. **Negócio:** título, contato (e a organização dele, se houver), funil, etapa, valor em centavos e moeda, itens do
   catálogo (preço do momento, quantidade e desconto em %; com itens, o valor é a soma, a não ser que se informe
   outro), responsável (pessoa ou agente), origem (canal, à mão, API ou agente), canal de onde veio e previsão de
   fechamento. A situação (aberto, ganho, perdido) vem do tipo da etapa. Um contato pode ter vários negócios.
3. **Ganho e perdido:** ir para a etapa de perdido pede o **motivo** (lista da empresa, que nasce com Preço,
   Escolheu um concorrente, Sem orçamento agora, Parou de responder, Não era o perfil e Outro) e aceita uma
   observação. O negócio fechado guarda a data e pode ser reaberto (voltando a uma etapa aberta).
4. **Nada se apaga de vez:** o negócio perdido fica na linha do tempo do contato. Apagar negócio fica de fora do M9.
5. **"Criar negócio para contato novo"** (decisão 2 da spec): opção em cada canal, desligada por padrão, com o funil
   escolhido. Ligada, o primeiro contato de alguém novo naquele canal cria o negócio na primeira etapa aberta, com o
   título "Contato pelo <nome do canal>", origem "canal" e sem responsável (o agente ou uma pessoa assume).
6. **Permissões (módulo novo `vendas`):** ver, criar e editar (inclui mover e fechar); o administrador e o gestor
   veem e mexem em todos; o funcionário vê e mexe nos de que é responsável e nos dos canais da área dele.
   Configurar funis e motivos de perda é a ação `aprovar` do módulo (padrão: só o administrador).
7. **Ferramentas dos agentes (regra 12):** `listar_negocios`, `ver_negocio`, `criar_negocio`, `atualizar_negocio` e
   `mover_negocio` (só entre etapas abertas) executam com a permissão de quem pediu e a do responsável pelo agente;
   **`fechar_negocio` (ganho ou perdido) pede aprovação por padrão**, como a spec pede. Separei o fechar do mover
   porque a regra de aprovação é por ferramenta.
8. **Webhooks:** eventos novos `negocio.criado`, `negocio.mudou_de_etapa`, `negocio.ganho` e `negocio.perdido` (só
   os ids). **Ajuste ao construir:** o evento de rotina "Negócio mudou de etapa", proposto aqui, ficou de fora desta
   tarefa, porque o motor das rotinas por evento é todo feito em volta de uma tarefa (filtros, quem vê, o título da
   tarefa no texto); entra numa tarefa própria, se fizer falta.
9. **Auditoria:** `negocio.criou`, `negocio.mudou` (campos), `negocio.moveu` (etapa de antes e de depois),
   `negocio.ganhou`, `negocio.perdeu` (motivo) e `funil.mudou`.
10. **Telas:** Vendas no menu, com o funil em **Kanban** (arrastar muda a etapa; ao soltar em Perdido, pergunta o
    motivo), a lista com filtros e o total previsto por etapa; a ficha do negócio (dados, itens, contato, conversas e
    a linha do tempo das mudanças); os negócios na ficha do contato e na caixa de conversas, com "Criar negócio"; a
    opção do canal em Canais; Vendas > Configurações com os funis e os motivos de perda.

## Contratos

`contratos/src/vendas/negocios.ts`: `Funil`, `Etapa`, `PedidoDeFunil` (com a conferência das etapas), `FUNIL_PADRAO`,
`MotivoDePerda`, `MOTIVOS_DE_PERDA_PADRAO`, `Negocio`, `PedidoDeNegocio`, `PedidoDeMudarNegocio`,
`PedidoDeMoverNegocio`, `FiltroDeNegocios`, `ResumoDoNegocio` e `NegocioNoCanal`. As seis ferramentas em
`agentes/internos.ts` e `mcp/ferramentas.ts` com as regras em `agentes/regras.ts`; os eventos em `api/webhooks.ts`.

## O que fica de fora

- A nota do lead pelo perfil de cliente ideal (M9-06) e a passagem ao especialista pela etapa (M9-07).
- Negócios na API pública (entram junto com as propostas, se fizer falta) e relatórios de conversão.
- Apagar negócio e campos personalizados no negócio.
