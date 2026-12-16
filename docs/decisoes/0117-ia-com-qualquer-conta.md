# 0117 Todo uso de IA aceita qualquer conta cadastrada: plano de assinatura ou chave de API

- **Data:** 15/12/2026
- **Situação:** aprovada pelo Sandro em 15/12/2026 (merge do PR 422)
- **Origem:** teste do marco M11 (etapa 3). Com o agente de suporte no plano da Anthropic, a triagem não rodava e a
  falha ficava em silêncio. O Sandro pediu que os agentes possam usar os planos de assinatura ou as APIs, o que o
  administrador tiver cadastrado para a empresa.

## Contexto

Os agentes internos já rodavam o plano da Anthropic pelo Claude Code oficial (decisão 0024), como principal e como
reserva. Dois usos de IA fora do motor dos agentes chamavam o modelo direto pela API e recusavam o plano da Anthropic,
que só roda pelo Claude Code: a triagem do chamado novo (M11-05, decisão 0107) e as sugestões de vendas pela IA do
coordenador ("Sugerir critérios", M9-12, e "Criar cadência com IA", M9-15). Eles também não guardavam o login renovado
do ChatGPT nem marcavam o limite do plano, como o motor faz.

## Decisão

1. **Regra do projeto:** todo uso de IA no sistema funciona com qualquer conta que o administrador cadastrou, plano de
   assinatura ou chave de API, de qualquer provedor. Nenhuma tela pede um tipo de conta.
2. **Um caminho só para os pedidos curtos** (`pedirComFerramenta`, em `nucleo/src/contas-de-ia`): o modelo responde
   chamando uma ferramenta. O plano da Anthropic roda pelo Claude Code (no máximo 3 rodadas, 2 minutos, só a
   ferramenta do pedido); o resto vai pela conversa direta. O login renovado do ChatGPT volta ao cofre e o limite do
   plano marca a conta, como no motor. A triagem e as sugestões de vendas passam a usar esse caminho.
3. **A triagem que não roda avisa** (regra 13): o chamado ganha uma nota com o motivo e a pessoa responsável pelo agente
   de suporte recebe o aviso `triagem_falhou` (no máximo um por hora; sem ela ativa, os administradores).

## Consequências

- Os contratos mudam (o tipo de aviso novo) e o banco ganha a migração 0115 (o tipo no `avisos`).
- Um uso de IA novo nasce com o `pedirComFerramenta` ou com o motor dos agentes, nunca chamando o provedor direto.
- A transcrição de áudio (M8) fica de fora: é um serviço de transcrição, não um modelo de conversa, e nenhum plano de
  assinatura oferece.
