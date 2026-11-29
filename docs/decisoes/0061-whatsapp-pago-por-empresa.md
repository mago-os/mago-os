# 0061 Contagem das mensagens pagas do WhatsApp da plataforma

- **Data:** 29/11/2026
- **Situação:** aceita (aprovada pelo Sandro no chat em 29/11/2026, com os 5 pontos como propostos)
- **Tarefa:** M8-12

## Contexto

O WhatsApp oficial da plataforma (M8-09, [decisão 0059](0059-whatsapp-da-plataforma.md)) manda os avisos fora da janela de 24 horas por modelos da Meta, que a Nolask paga. A Meta cobra por mensagem, não por número. O Sandro quer acompanhar quanto cada empresa gera, para decidir limites ou cobrança com base no uso real.

## Decisão

1. **Onde aparece:** na tela Empresas, só para o Dono da plataforma. Cada empresa mostra "WhatsApp pago" com o mês atual e o anterior, e uma estimativa em dólar a US$ 0,0068 por mensagem (Utilidade, Brasil). A tela avisa que é uma referência e que o valor certo vem na fatura da Meta; a constante `PRECO_ESTIMADO_DO_MODELO_EM_DOLAR` muda quando a Meta publicar a tabela em reais.
2. **O que conta:** só os modelos que a Meta aceitou (tarefa nova, prazo, menção e aprovação). O texto dentro da janela de 24 horas é de graça e não conta.
3. **Onde guarda:** `modelos_pagos_do_whatsapp` (empresa, mês em UTC, quantidade), com isolamento por empresa como as outras tabelas. O núcleo soma 1 a cada modelo enviado. Só a função `acesso.whatsapp_pago_da_plataforma()`, que confere se quem pede é o Dono, lê as contagens de todas as empresas, e só as contagens.
4. **Por quanto tempo:** 24 meses; a contagem mais antiga é apagada a cada envio da empresa.
5. **O administrador da empresa não vê**, porque quem paga é a Nolask. Se o WhatsApp entrar num plano pago, mostramos para ele também.

## O que foi descartado

- **Contar pelo `modelos_no_dia` do vínculo:** ele é por pessoa e zera todo dia, sem histórico.
- **Buscar o custo na API de faturamento da Meta:** a fatura vem por conta, não por empresa do Mago OS, e pede outra permissão.

## Consequências

- Banco: migração 0062 (tabela e função), `docs/banco/decisoes.md` seção 66.
- Contrato: `PRECO_ESTIMADO_DO_MODELO_EM_DOLAR` e `MESES_DA_CONTAGEM_DO_WHATSAPP` em `contratos/src/canais/whatsapp.ts`. A rota `/plataforma/empresas` ganha `whatsappPago`.
- Testes: a contagem no envio dos modelos (`whatsapp.test.ts`) e a lista só para o Dono (`contas.test.ts`).
