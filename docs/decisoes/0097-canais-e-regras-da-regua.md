# 0097 Financeiro: canais e regras próprias da régua de cobrança

- **Data:** 12/12/2026
- **Situação:** aceita (o Sandro aprovou as escolhas e o PR #361 em 12/12/2026)
- **Tarefa:** M10-14

## Contexto

Pela decisão 0091 (M10-08), a régua de cobrança manda os lembretes só pela conversa (WhatsApp ou chat do site) e
respeita o horário de silêncio e o limite por contato por semana das cadências de vendas, somando no mesmo limite. No
teste do marco do M10 (12/12/2026), o Sandro pediu duas mudanças:

- escolher por quais canais a cobrança vai: e-mail, WhatsApp, outro canal, um, vários ou todos;
- regras separadas para o financeiro e para vendas, porque em vendas nem sempre se pode mandar muitas mensagens, mas na
  cobrança às vezes é preciso.

## Decisão

1. **Canais da cobrança.** Em Financeiro > Configurações > Régua de cobrança, a empresa marca os canais em que a
   cobrança vai ao cliente: **WhatsApp** (a conversa num canal ligado ou o chat do site, como hoje) e **e-mail** (o
   carteiro da decisão 0096). Vale para a cobrança enviada no aceite, para a do período do contrato e para cada passo
   da régua. Um canal novo (Telegram, SMS) entra na mesma lista quando existir.
2. **Padrão: todos os canais ligados** (recomendado). Cada contrato e cada funil podem trocar os canais (como a
   régua própria do contrato); sem escolha, vale o da empresa.
3. **Cada passo da régua pode ter os próprios canais** (por exemplo: 3 dias antes só e-mail; no dia, e-mail e
   WhatsApp; depois, só WhatsApp). Sem escolha no passo, vale o da cobrança. No e-mail, o texto pronto do passo vira
   o corpo e o assunto é fixo ("Lembrete: cobrança de {valor} vence em {vencimento}"); a orientação para o agente
   escreve o texto, como no WhatsApp.
4. **Se um canal não serve** (contato sem e-mail ou sem conversa num canal ligado), o lembrete sai pelos outros, e a
   ficha da conta mostra o canal que ficou de fora e o motivo. Só se nenhum canal serve a régua para, com o aviso
   `regua_parada` (como hoje).
5. **Regras próprias da cobrança.** Um cartão "Regras da cobrança" na mesma aba, com o horário de silêncio, os dias da
   semana em que pode mandar e o limite de mensagens por contato por semana. As regras das cadências (Vendas >
   Cadências > Regras das cadências) passam a valer só para vendas.
6. **Limites contados em separado:** as mensagens da régua não gastam o limite de vendas, e as das cadências não
   gastam o da cobrança. As mensagens da venda fechada e da fatura do período (decisão 0096) não contam em nenhum
   limite, mas respeitam o horário de silêncio no WhatsApp.
7. **Trava fixa:** no máximo **um lembrete por cobrança por dia**, por mais alto que seja o limite.
8. **Valores iniciais, independentes de vendas** (pedido do Sandro em 12/12/2026): silêncio das **20h às 8h** (no
   fuso da empresa), todos os dias da semana menos domingo, e o limite de **7 mensagens por contato por semana**.
   Mudar as regras de vendas não muda as da cobrança, e vice-versa.
9. **Continua como na 0091:** a régua para quando o pagamento chega ou quando o contato responde por qualquer canal
   depois do primeiro lembrete; quem pediu para sair não recebe lembrete; a régua nasce desligada.

## Alternativas descartadas

- **Manter o limite único com vendas:** a cobrança de quem já comprou disputaria espaço com a prospecção, e a empresa
  teria de escolher entre insistir na venda ou na cobrança.
- **Sem limite na cobrança:** um erro de configuração viraria spam no cliente; a trava de um por dia e o limite
  semanal protegem.

## Consequências

- Migração nova: os canais na empresa, no contrato, no funil e no passo da régua, e a tabela das regras da cobrança
  (com RLS e a marca de cada coluna).
- A tela das cadências passa a dizer que as regras valem para vendas, e a da régua ganha o cartão das regras e os
  canais.
- Os testes cobrem cada canal, a queda para os outros canais, os limites separados e a trava de um por dia.
- Na construção (12/12/2026, migração 0098): os canais herdam na ordem passo, contrato, funil do negócio e empresa.
  O lembrete por e-mail usa a fila dos e-mails ao cliente (decisão 0096). Duas diferenças do item 3, avisadas no PR:
  depois do vencimento o assunto diz "venceu em" (em vez de "vence em"), e no passo escrito pelo agente o agente
  escreve só na conversa, enquanto o e-mail leva o texto da régua sugerida para o mesmo momento (antes, no dia ou
  depois do vencimento), porque o agente responde dentro da conversa e não tem como escrever um e-mail.
