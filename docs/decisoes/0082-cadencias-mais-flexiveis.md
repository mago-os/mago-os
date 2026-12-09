# 0082 Cadências mais flexíveis (tempo, IA e funil)

- **Data:** 09/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 09/12/2026, com as opções recomendadas nas perguntas A e B)
- **Tarefa:** M9-15, cartão #317

## Contexto

No teste do marco do M9, a cadência só tinha espera em dias. Isso não serve para um lembrete no mesmo dia, como
"daqui a 2 horas, se ele não respondeu, mande o link da agenda". Montar uma cadência boa também dá trabalho: quantos
passos, quanto esperar e o que dizer em cada um. E cada etapa do funil precisa receber a sua cadência, uma por uma.
O Sandro pediu as três mudanças em 08/12/2026 (decisão 10 da spec do M9).

## Decisão

1. **Espera em dias, horas e minutos.** Cada passo guarda a espera em minutos, e a tela mostra e edita em dias, horas e
   minutos (no máximo 60 dias, como hoje). Do segundo passo em diante, a espera mínima é de 15 minutos depois do passo
   anterior: mensagem automática em seguida irrita o cliente e aumenta o risco de bloqueio do número na Evolution. O
   primeiro passo pode sair logo que o negócio entra (0), como hoje (pergunta A). O silêncio, o limite por contato por
   semana e o ritmo de envio do número continuam valendo do mesmo jeito: um passo que cai no silêncio espera o fim
   dele. As cadências que já existem viram minutos (1 dia = 1.440 minutos); um passo depois do primeiro que estava com
   0 dias passa a 15 minutos.
2. **"Criar cadência com IA"** em Vendas › Cadências (quem cria cadências, o administrador). A pessoa escreve o
   objetivo (por exemplo "lead que pediu orçamento de site e sumiu") e, se quiser, escolhe o funil. A IA do coordenador
   propõe a cadência inteira: o nome, quantos passos, as esperas, o que cada passo diz e quais o agente escreve na hora
   com o contexto da conversa. A proposta usa o funil (nome e etapas), o perfil de cliente ideal e o catálogo. Ela
   abre no editor de sempre, para a pessoa revisar, mudar e salvar; nada é salvo antes. É o mesmo caminho do "Sugerir
   critérios" (M9-12): a conta de IA e os tetos de gasto do coordenador, o consumo registrado no gasto dele, e o plano
   de assinatura da Anthropic recusado com a explicação (ele só roda pelo Claude Code). A proposta passa pelas mesmas
   regras do contrato: até 10 passos, a espera mínima e a máxima e o texto de cada passo. O agente nunca muda uma
   cadência sozinho depois.
3. **Cadência padrão do funil.** Cada funil pode ter uma cadência padrão, escolhida no editor do funil, junto do time
   de vendas (M9-13). Cada etapa aberta escolhe entre três opções: "Padrão do funil", uma cadência própria ou
   "Nenhuma". O negócio que chega a uma etapa com "Padrão do funil" entra na cadência padrão, pelas mesmas regras de
   hoje: um negócio fica em uma cadência ativa por vez, e quem já está nela não recomeça ao passar de uma etapa para
   outra que também usa a padrão. Pela padrão, o negócio também não recomeça a cadência por que já passou (o cliente
   respondeu ou ela terminou) e não troca a cadência que uma pessoa ou um agente escolheu à mão; a cadência própria da
   etapa troca, como hoje. Uma etapa com cadência própria desligada não cai na padrão: ninguém entra, como hoje. As etapas de ganho e de perdido nunca têm cadência. A etapa de nutrição do lead frio
   (M9-12) não usa a padrão, porque a regra do lead frio já põe o negócio na cadência de nutrição. A cadência padrão
   precisa estar ligada quando é escolhida; se for desligada depois, continua escolhida, mas ninguém entra nela, como
   na etapa. Uma cadência continua podendo servir a mais de um funil.
4. **Onde cada cadência é usada.** Em Vendas › Cadências, cada cadência mostra onde é usada: "padrão do funil X",
   "etapa Y do funil X" ou "nutrição do funil X". Há também um filtro por funil, que mostra só as usadas nele.
5. **Quem já está numa cadência** continua do passo em que está. Mudar as esperas vale a partir do passo seguinte,
   como já acontece ao mudar os passos (decisão 0077).

## Banco (migração 0081)

- `passos_de_cadencia.espera_em_minutos` (0 a 86.400; do segundo passo em diante, pelo menos 15), preenchida a
  partir de `espera_em_dias`. A coluna antiga fica, mantida por um gatilho, porque a versão anterior da API (que
  roda contra o banco novo durante a publicação) ainda lê e grava em dias. Os dias são arredondados para cima: nessa
  janela curta, um passo de 2 horas espera 1 dia na versão antiga (atrasa, mas não sai colado no anterior). Ela some
  numa migração futura.
- `funis.cadencia_padrao_id` (a cadência padrão, com a chave da empresa) e `etapas_de_funil.usa_cadencia_padrao`
  (verdadeiro por padrão). Nada muda para quem já usa cadências até um funil ganhar a cadência padrão.

## Perguntas para o Sandro (respondidas: as duas recomendadas)

- **A. O primeiro passo pode sair logo que o negócio entra?** Recomendo **sim**, como hoje. Uma etapa como "Proposta
  enviada" pode mandar a primeira mensagem na hora, e os 15 minutos valem entre um passo e o seguinte. A outra opção é
  exigir os 15 minutos também no primeiro passo.
- **B. Em quais etapas a cadência padrão vale no começo?** Recomendo **todas as etapas abertas começam com "Padrão do
  funil", menos a primeira, que começa com "Nenhuma"**. Na primeira etapa ("Novo lead") o SDR ainda está conversando
  com o cliente: a cadência começaria junto e pararia na primeira resposta dele, sem servir para nada. O administrador
  muda qualquer etapa depois. A outra opção é todas as etapas abertas, inclusive a primeira, começarem com "Padrão do
  funil".

## Contratos

- `contratos/src/vendas/cadencias.ts`:
  - `PassoDaCadencia.esperaEmMinutos` substitui `esperaEmDias`.
  - `ESPERA_MINIMA_ENTRE_PASSOS` (15), `ESPERA_MAXIMA_DO_PASSO` (86.400) e `partesDaEspera` (dias, horas e minutos).
  - A conferência da espera mínima.
  - `UsoDaCadencia` e `Cadencia.usos`.
  - `FiltroDeCadencias` (o funil).
  - `PedidoDeSugestaoDeCadencia` (o objetivo e o funil) e `SugestaoDeCadencia` (o nome e os passos).
- `contratos/src/vendas/negocios.ts`: `Funil.cadenciaPadraoId` e `Etapa.usaCadenciaPadrao`, também no pedido do funil.
- `contratos/src/agentes/internos.ts`: na descrição de `colocar_na_cadencia`, "nos dias da cadência" vira "no tempo
  de cada passo da cadência". A assinatura congelada foi refeita.
- Rotas novas:
  - `POST /vendas/cadencias/sugerir` (quem aprova vendas). Devolve a sugestão, não salva.
  - `GET /vendas/cadencias?funilId=` (o filtro).

## O que fica de fora

- A cadência que começa sozinha quando o cliente para de responder (sem mudar de etapa). Hoje o agente de atendimento
  já põe o cliente da conversa numa cadência (`colocar_cliente_na_cadencia`).
- O agente mudar a cadência no meio do caminho, teste A/B de textos e horário "inteligente" de envio.
- E-mail na cadência (M13) e modelos da Meta (M9-10).
