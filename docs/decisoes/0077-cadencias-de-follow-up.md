# 0077 Cadências de follow-up

- **Data:** 03/12/2026
- **Situação:** aceita (contratos e esta nota aprovados pelo Sandro em 03/12/2026)
- **Tarefa:** M9-09, cartão #296

## Contexto

O lead que para de responder esfria. Falta a sequência de lembretes que sai sozinha pela conversa, com regras que
protegem o cliente e o número da empresa. A decisão 1 da spec do M9 tirou o e-mail desta tarefa (vai para o M13).

## Decisão

1. **Cadências da empresa** (Vendas > Cadências, só o administrador cria e muda): até 30 cadências, cada uma com até
   10 passos. Cada passo tem a espera em dias depois do anterior (0 a 60; no primeiro, depois de entrar) e o modo:
   **texto** (sai como está) ou **agente** (o agente do canal escreve a partir da orientação, com o contexto da
   conversa). Desligar a cadência para as inscrições dela.
2. **O canal é o da conversa do contato:** a conversa mais recente dele num canal conectado (WhatsApp) ou no chat do
   site. A mensagem entra na fila de envio de sempre, que respeita o ritmo de envio do número (M8-03). Sem conversa
   possível, a inscrição para com o motivo.
3. **Entrar na cadência:** à mão na ficha do negócio; pelo agente (o de atendimento põe o cliente da própria conversa;
   os agentes internos, com aprovação por padrão); ou ao chegar numa etapa do funil (campo novo por etapa no editor do
   funil). Um negócio fica em uma cadência ativa por vez; entrar em outra para a anterior.
4. **Regras automáticas** (verificação a cada minuto):
   - o contato **respondeu** por qualquer canal depois de entrar: a cadência para e o responsável pelo negócio (ou o
     vendedor padrão) recebe o aviso novo `cadencia_respondida`;
   - o contato **pediu para sair** ("sair", "parar", "não quero mais mensagens" e parecidos): a cadência para, e ele
     fica marcado para não receber mais nenhuma mensagem automática (cadência nenhuma);
   - **horário de silêncio** (padrão das 21h às 8h, no fuso da empresa): o passo espera o fim do silêncio;
   - **limite por contato por semana** (padrão 3 mensagens automáticas em 7 dias): o passo espera o dia seguinte;
   - negócio ganho ou perdido: a cadência para.
   As regras ficam em Vendas > Configurações (só o administrador).
5. **WhatsApp oficial (M9-10):** quando existir, fora da janela de 24 horas só saem modelos aprovados pela Meta, e a
   tela avisa. Até lá, a cadência sai pelos números da Evolution e pelo chat do site.
6. **Na ficha do negócio:** a cadência em que está, o passo, o que saiu e quando sai o próximo, com "Parar". **Em
   Vendas > Cadências:** quantos entraram, estão ativos, responderam, saíram e concluíram.
7. **Ferramentas:** `listar_cadencias` (executa), `colocar_na_cadencia` (agentes internos, pede aprovação por padrão) e
   `colocar_cliente_na_cadencia` (atendimento, só o cliente da conversa, executa).
8. **Segurança:** o passo "agente" usa o mesmo motor do atendimento (o texto do cliente continua "texto de outros"; o
   agente só alcança a conversa); os tetos de gasto e a parada dos agentes valem; com os agentes parados, o passo
   "agente" espera e o passo "texto" sai normalmente.

## Contratos

`contratos/src/vendas/cadencias.ts` (`Cadencia`, `PassoDaCadencia`, `PedidoDeCadencia`, `RegrasDeCadencia`,
`InscricaoNaCadencia`, os limites e as entradas das ferramentas); `Etapa.cadenciaId` (e no pedido do funil); o aviso
`cadencia_respondida`; as três ferramentas com as regras.

## Ajustes ao construir

- **Responder** é qualquer mensagem do contato que o Mago OS gravou depois de ele entrar na cadência, em qualquer
  conversa dele (pela hora em que chegou ao Mago OS, não a do provedor). As palavras de sair são a mensagem inteira
  ("sair", "parar", "stop", "cancelar"...) ou uma frase clara ("não quero mais receber", "parem de me mandar", "me
  tire da lista"); "vou sair agora" não conta. Pedir para sair depois de já ter respondido também vale, nos 30 dias
  seguintes à resposta (a inscrição respondida passa a "saiu").
- **O passo "agente"** é uma execução do agente que atende a conversa (o especialista ativo, senão o agente do canal),
  com o tipo novo `cadencia`: ele lê a conversa, recebe a orientação como instrução da empresa e só tem as ferramentas
  de leitura e `responder_ao_cliente`. A mensagem sai direto, em qualquer modo do canal (a empresa ligou a cadência e
  escreveu a orientação). Se a execução falhar, a conversa não muda de mãos, o envio fica sem mensagem e não conta
  para o limite por semana. Se a cadência parar antes de o agente escrever (uma pessoa parou, o negócio fechou, o
  contato respondeu ou pediu para sair), nada sai e o modelo nem é chamado.
- **O cliente escreve com o passo do agente na fila:** a execução vira o atendimento normal da mensagem dele (e a
  orientação da cadência sai dela); a cadência para como "respondeu" na verificação seguinte. Com uma execução já na
  fila para a conversa, o passo espera uma hora.
- **Sem agente ligado no canal**, o passo "agente" para a inscrição com o motivo; com os agentes parados, ele espera
  uma hora e o passo "texto" sai normalmente.
- **A etapa do funil** põe o negócio na cadência ao criar o negócio nela, ao mover e ao reabrir; ganho ou perdido para
  a cadência na hora (e a verificação a cada minuto também confere). Uma recusa (contato que pediu para sair,
  cadência desligada) nunca impede mover o negócio.
- **A conversa** do passo que sai fica "esperando o cliente", como num envio da equipe.
- **A cadência de uma etapa** precisa estar ligada quando é escolhida; a que já estava na etapa e foi desligada depois
  continua lá (a tela mostra "Cadência desligada"), mas ninguém entra nela.
- **Mudar os passos** de uma cadência vale para quem já está nela, a partir do passo seguinte; quem já passou do último
  passo da lista nova termina como concluída.
- **Rotas:** `GET` e `POST /vendas/cadencias` (e `/vendas/cadencias/:id`), `GET` e `POST /vendas/regras-das-cadencias`,
  `GET` e `POST /vendas/negocios/:id/cadencias` e `POST /vendas/negocios/:id/cadencias/parar`. A tela fica em Vendas >
  Cadências; as regras, em Vendas > Configurações; o cartão, na ficha do negócio; a cadência da etapa, no editor do
  funil.

## O que fica de fora

- E-mail na cadência (M13) e modelos da Meta (M9-10).
- Teste A/B de textos e horário "inteligente" de envio.
