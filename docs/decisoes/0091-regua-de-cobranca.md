# 0091 Financeiro: régua de cobrança

- **Data:** 11/12/2026
- **Situação:** proposta (aguarda o "ok" do Sandro no PR; as quatro escolhas abaixo marcadas com "recomendado" foram
  levadas a ele no mesmo dia)
- **Tarefa:** M10-08, cartão #334

## Contexto

Oitava e última tarefa do M10 (spec `docs/spec/M10-financeiro.md`). Com a cobrança no Asaas (M10-05), o aceite
(M10-06) e os contratos (M10-07), as contas a receber já têm o link de pagamento. Falta lembrar o cliente antes e
depois do vencimento sem uma pessoa mandar cada mensagem. As notificações do próprio Asaas ficam desligadas (decisão
C da spec): quem fala com o cliente é o Mago OS, pela conversa.

## Decisão

1. **Réguas da empresa com passos por dia em relação ao vencimento** (negativo antes, 0 no dia, positivo depois, de
   -30 a 60), até 10 passos, um por dia, cada um com texto pronto ou orientação para o agente escrever (como as
   cadências, M9-09). O texto pronto aceita `{nome}`, `{valor}`, `{vencimento}` e `{link}`; se faltar `{link}`, o link
   vai no fim. Cada lembrete sai na hora do envio da régua (9h por padrão), no fuso da empresa.
2. **Uma régua padrão** (a primeira criada) e **régua própria por contrato** (`contratos_financeiros.regua_id`), que
   vale para todos os períodos dele. A tela oferece criar a régua sugerida (3 dias antes, no dia, 3 e 7 dias depois).
3. **Nasce desligada** (recomendado): ela manda mensagem para fora sem uma pessoa a cada vez, então quem configura o
   financeiro ("aprovar") confere os textos e liga.
4. **Quem entra** (recomendado): só a conta a receber em aberto, com contato e com a cobrança em andamento no Asaas
   (gerada, vista ou vencida, com link). Sem o Asaas, não há régua. Os passos anteriores à cobrança não saem (ela já
   foi ao cliente). Se a régua ficou para trás (silêncio, limite ou a rotina parada), sai só o passo mais recente, e
   os outros ficam registrados como "de fora".
5. **Mesmo limite das cadências** (recomendado): a régua respeita o horário de silêncio e o limite por contato por
   semana das cadências (Vendas > Configurações), e os lembretes e os passos das cadências somam no mesmo limite.
   Quem pediu para sair não recebe nada.
6. **Para sozinha:** quando o pagamento chega (a conta deixa de estar em aberto, pela baixa manual ou do Asaas) e
   quando o contato responde depois do primeiro lembrete (recomendado): o responsável recebe o aviso `regua_parada`
   e pode retomar na ficha da conta (as respostas de antes da retomada não contam). Também para, com aviso, quando o
   contato não tem conversa num canal ligado ou o canal não tem agente para escrever o passo. Uma pessoa pode parar
   a régua de uma conta.
7. **Quem cuida (regra 13):** o aviso vai ao responsável da conta; sem ele ativo, ao responsável do contrato; sem os
   dois, a quem cuida do financeiro (o gestor da área e, sem ele, os administradores).
8. **O agente que escreve** é o da conversa (o especialista que atende, se ligado; senão, o do canal), numa execução
   própria (`tipo_de_atendimento = 'regua'`) que só lê a ficha e responde. Ele recebe o valor, o vencimento e o link;
   se esquecer o link, ele vai no fim da mensagem. Não pode oferecer desconto, parcelamento nem prazo fora da
   orientação.
9. **Na ficha da conta a receber:** a régua que vale, em que passo está, o que saiu e quando sai o próximo, o motivo
   de estar fora ou parada, e os botões de parar e retomar ("editar" no financeiro, no alcance).

## Alternativas descartadas

- **Reaproveitar as tabelas das cadências:** a inscrição é presa a um negócio e a espera é contada do passo anterior;
  a régua é presa à conta e contada do vencimento, que pode mudar na segunda via.
- **Ligar as notificações do Asaas:** o cliente receberia mensagens de duas origens, sem parar quando ele responde na
  conversa, e a empresa perderia o histórico na conversa.

## Consequências

- O e-mail entra com o canal de e-mail do M13, como nas cadências e na cobrança dos contratos.
- A verificação roda na mesma volta das cadências, a cada minuto (`empresas_com_regua()` devolve só ids).
- Ainda sem teste contra o sandbox de verdade do Asaas: os testes usam o Asaas falso.
