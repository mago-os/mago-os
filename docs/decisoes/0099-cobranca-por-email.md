# 0099 Financeiro: mandar a cobrança ao contato por e-mail pela ficha da conta

- **Data:** 12/12/2026
- **Situação:** proposta (aguarda o "ok merge" do Sandro, que pediu o ajuste em 12/12/2026)
- **Tarefa:** M10-05 (ajuste), cartão #372

## Contexto

O "Enviar ao contato" da cobrança (M10-05, segunda parte) mandava o link só pela conversa do contato (WhatsApp ou
chat do site). Com os canais da cobrança (decisão 0097), a empresa pode cobrar só por e-mail, e no teste da M10-13 e
da M10-14 (12/12/2026) não havia como mandar à mão o link por e-mail, por exemplo depois de uma segunda via. O Sandro
pediu que o envio perguntasse o canal, com os canais da cobrança já marcados, e que o e-mail ficasse na ficha.

## Decisão

1. **O envio pergunta por onde:** "WhatsApp ou chat do site", "E-mail" ou os dois. Vêm marcados os canais da
   cobrança da conta (contrato, funil ou empresa, como na régua) entre os que servem: a conversa só se o contato tem
   conversa aberta, o e-mail só se ele tem e-mail. Se nenhum dos canais da cobrança serve, vem marcado o que serve. A
   lista das cobranças da conta passa a trazer os canais e se o contato tem e-mail.
2. **O mesmo texto nos dois canais**, com o link de pagamento obrigatório (a tela e o servidor conferem). O e-mail
   tem o assunto fixo "Cobrança de R$ X, vence em DD/MM/AAAA" (o vencimento da cobrança, que a segunda via muda) e
   sai como os outros e-mails ao cliente (decisão 0096): pela fila, em até um minuto, com o nome e o logo da empresa,
   o texto, o botão de pagar e a resposta para o e-mail da empresa.
3. **O e-mail é um tipo novo na fila:** `envio_da_cobranca` em `emails_aos_contatos`, com o assunto e o texto prontos,
   como o lembrete da régua (migração 0100). Aparece em "E-mails ao cliente" na ficha da conta como "Cobrança enviada
   por uma pessoa", com a situação.
4. **Regras do envio:** só a cobrança em andamento (gerada, vista ou vencida), com link, no alcance de "editar" do
   financeiro (o mesmo do envio pela conversa, sem o segundo fator, porque não mexe no Asaas). Sem e-mail no contato,
   o servidor recusa e diz para pôr o e-mail na ficha ou mandar pela conversa. A cobrança fica marcada como mandada e
   vira o evento `financeiro.enviou_cobranca`, com `meio: "email"`.
5. **Fora do silêncio e do limite da régua:** o envio é de uma pessoa, na hora em que ela decide, como o envio pela
   conversa. As regras da cobrança (silêncio, dias, limite semanal) continuam valendo só para a régua.
6. **Um envio por vez na tela:** o botão "Enviar" fica travado enquanto os pedidos andam; se nada sair, o formulário
   fica aberto com o texto; se um canal sair e o outro não, o aviso diz qual saiu e por que o outro não.

## O que fica de fora

- Ferramenta dos agentes para mandar a cobrança por e-mail (o agente usa a conversa ou a régua).
- Escolher o assunto do e-mail ou mandar para outro endereço que não o e-mail principal do contato.
