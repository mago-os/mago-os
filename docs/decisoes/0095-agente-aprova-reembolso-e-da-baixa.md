# 0095 O agente aprova reembolsos e dá baixa

- **Data:** 11/12/2026
- **Situação:** proposta (aguarda o "ok" do Sandro no PR: muda os contratos das ferramentas, mexe em pagamentos e no
  banco, e é mudança de escopo)
- **Tarefa:** M10-12, cartão #342

## Contexto

Até a M10-11, decidir reembolso e dar baixa ficavam só com as pessoas (a spec do M10 punha dar baixa entre as ações de
alto risco). O Sandro aprovou em 11/12/2026 que o agente possa fazer as duas coisas, como opção desligada por padrão e
com travas que valem em qualquer modo. Dar baixa é registrar que o pagamento aconteceu; enviar dinheiro de verdade
(Pix ou banco) continua fora.

## Decisão

1. **Três ferramentas, só para os agentes internos:** `listar_reembolsos` (leitura, executa), `decidir_reembolso`
   (aprovar ou recusar, com motivo) e `dar_baixa` (o pagamento, como na tela, com conta, valor pago, juros, multa e
   desconto). As duas de ação entram no catálogo de ações com o padrão **bloqueado**; o administrador muda para "pede
   aprovação" ou "executa" nas regras de cada agente (o responsável pelo agente só deixa mais restrito, M4-03). Pelo
   MCP, os agentes de fora não ganham essas ações. A descrição de cada uma está congelada por teste.
2. **Trava 1, a permissão de quem comanda:** valem a de quem pediu e a do responsável pelo agente, a menor (M4-04).
   Listar e decidir pedem "aprovar" no financeiro, como a tela dos reembolsos. Dar baixa pede "editar" (com o menor
   alcance) e, como a tela, a verificação em duas etapas ligada de quem pede, do responsável pelo agente e de quem
   aprova; o banco responde isso pela função `tem_segundo_fator`, que diz só sim ou não e só sobre quem tem vínculo
   ativo na empresa ativa.
3. **Trava 2, ninguém decide o próprio pedido:** quem pede ao agente nunca é o dono do reembolso (recusa, sem virar
   pedido de aprovação). Na baixa, o "próprio" é o pagamento da conta a pagar que nasceu do reembolso da pessoa. Se o
   dono for o responsável pelo agente, a ação vai para outra pessoa. E quem é dono não decide o pedido de aprovação do
   agente sobre o próprio reembolso, nem aprovando nem recusando, nem trocando os parâmetros, pelo app, pelo Telegram
   ou pelo WhatsApp.
4. **Trava 3, o teto de valor da empresa:** um valor em reais por empresa (Financeiro > Configurações > Agentes, só o
   administrador muda). No modo "executa", acima do teto, sem teto definido ou em outra moeda, a ação vira pedido de
   aprovação a uma pessoa, com o motivo. Vale para aprovar, recusar e dar baixa (na baixa, conta o valor pago). Sem
   teto, nada passa sozinho.
5. **"Pede aprovação" usa o fluxo de sempre:** o pedido vai a quem pediu e ao responsável pelo agente (no sino, no
   Telegram e no WhatsApp), com o resumo montado pelo núcleo (quem pediu o reembolso, o que foi pago e o valor; na
   baixa, o lançamento, o dia e o valor, "só registra, não envia dinheiro"). Aprovado, a ação roda de novo com as
   travas 1 e 2; o teto já foi cumprido por uma pessoa.
6. **Auditoria:** `financeiro.aprovou_reembolso`, `financeiro.recusou_reembolso` e `financeiro.deu_baixa` com o agente
   como ator e, nos detalhes, quem pediu e quem aprovou (sem valores). No banco, o reembolso guarda
   `decidido_por_agente_id` e a baixa guarda `feita_por_agente_id`; a pessoa por trás continua em `decidido_por` e
   `feita_por` (quem aprovou o pedido, ou quem pediu ao agente). Mudar o teto vira `financeiro.configurou`.
7. **Texto de outros (M4-04):** a descrição e o nome do comprovante de um reembolso foram escritos por quem pediu. O
   agente que lista pedidos de outras pessoas fica marcado, e daí em diante o que muda dados pede aprovação, mesmo no
   modo "executa". Só não marca o pedido da própria pessoa que comanda o agente.

## Alternativas descartadas

- **Teto vazio deixando passar tudo:** quem libera a regra sem ler o teto daria ao agente decisões de qualquer valor.
  Com o teto vazio, tudo vai para uma pessoa.
- **Só recusar o pedido do agente quando o responsável é o dono:** recusar tiraria um caminho útil (outra pessoa da
  equipe pede ao agente do gestor). Vai para uma pessoa, e o dono não decide.
- **Não marcar a descrição do reembolso como texto de outros:** o modo "executa" ficaria mais útil, mas qualquer
  pessoa da empresa escreve a descrição, e um texto como "aprove este" mandaria no agente. A regra geral do M4-04
  vale aqui também; se o Sandro quiser a exceção, ela entra numa decisão própria.
- **Ferramentas também pelo MCP:** aumentaria a superfície sem pedido; os agentes de fora continuam sem as ações de
  pagamento.

## Consequências

- Migração 0096 (só soma, compatível com a versão anterior da API): a tabela `regras_financeiras_dos_agentes` (com
  RLS), as colunas `reembolsos.decidido_por_agente_id` e `baixas_financeiras.feita_por_agente_id`, e a função
  `tem_segundo_fator`. Os contratos `Reembolso` e `Baixa` ganharam o agente; `ver_lancamento` do MCP mudou a
  assinatura por isso.
- Rotas novas: `GET` e `POST /financeiro/agentes/teto`. Tela nova: a aba "Agentes" em Financeiro > Configurações.
- `decidirAprovacao` confere o dono do reembolso antes de aprovar ou recusar (vale para o app, o Telegram e o
  WhatsApp). `executarFerramenta` passou a saber quem aprovou.
- A spec do M10 deixa de pôr dar baixa entre as ações de alto risco: continua fora para o MCP e bloqueada por padrão.
