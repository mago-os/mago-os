# 0123 Ficha viva do contato, cartão curto e "o que está faltando"

- **Data:** 18/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 18/12/2026, com as opções recomendadas nas perguntas A a F)
- **Tarefa:** M12-04, cartão #441

## Contexto

A M12-03 (decisão 0122) já tira os fatos de cada cliente das conversas, dos chamados e dos negócios, com a frase de
onde saiu cada um, e manda ao agente os compromissos em aberto e os fatos que valem, até 2 mil caracteres. Faltam
três coisas da spec do M12 (e da ideia 8 da decisão I): **um resumo atual de cada contato** em vez de uma lista solta
de fatos; **a equipe ver e corrigir** o que os agentes aprenderam; e **apontar o que está velho, fraco ou
contraditório**. Também falta a tela dos fatos e o recibo de quais fatos cada execução usou (adiado na M12-03).

## Decisão

1. **Ficha viva:** para cada contato (pessoa ou organização) com fatos, um texto curto "o que sabemos hoje", feito
   pelo modelo a partir dos fatos que valem, com os pontos de atenção que ele achar (por exemplo, dois fatos que se
   contradizem). Refeita pela fila quando um fato entra, muda, é corrigido ou apagado (pergunta F).
2. **Cartão curto** (ideia do Honcho): até 5 linhas e 600 caracteres, feito junto com a ficha: quem é, em que pé está,
   os compromissos em aberto e o que mais importa.
3. **Modelo** (pergunta A): o do agente do canal do último episódio do contato, com os tetos dele; sem ele, o
   coordenador, pelo `pedirComFerramenta` (regra 14). **Sem conta de IA, nada para:** a ficha e o cartão saem prontos,
   sem IA, montados com os compromissos e os fatos de mais provas.
4. **O que vai para o agente** (pergunta B): antes de responder um cliente, ou numa tarefa sobre um contato, o agente
   recebe **sempre** o cartão, os compromissos em aberto e "o que está faltando", em vez da lista de até 2 mil
   caracteres da M12-03. A ficha completa, com cada fato, só quando ele pede, pela ferramenta `ver_ficha_do_contato`.
   Gasta menos e responde mais rápido. Enquanto o contato não tem cartão, vale a lista da M12-03. O que o cliente disse
   continua indo como dado (`<conteudo_externo>`). O recibo da execução guarda os fatos que estavam no cartão.
5. **Na tela do contato**, uma seção "O que sabemos" com o cartão, a ficha e a lista dos fatos que valem: cada um com
   de onde veio (link para a conversa, o chamado ou o negócio), a frase citada, desde quando vale, quantas vezes foi
   dito e quem confirmou. Os fatos que mudaram ficam numa linha do tempo abaixo, com a data de fim.
6. **Correção pela equipe** (pergunta C): quem pode editar o contato corrige o texto de um fato, apaga um fato ou
   acrescenta um fato à mão. O fato corrigido ou acrescentado vira **da equipe**: verificado, confiança alta, com quem
   corrigiu e quando, e a extração não o encerra mais. Se o cliente disser depois algo diferente, o fato novo entra
   como não verificado, os dois valem, e a ficha aponta a contradição em "o que está faltando". Apagar um fato apaga as
   provas dele e a tarefa aberta do compromisso, como na M12-03.
7. **"O que está faltando"** (pergunta D), junto da ficha e no que vai para o agente, por regras (sem IA), mais os
   pontos de atenção da ficha:
   - nada novo sobre o contato há 6 semanas ou mais, com uma conversa, um chamado ou um negócio ainda aberto;
   - compromisso com o prazo vencido e a tarefa ainda aberta;
   - fato dito uma vez só, há mais de 90 dias, com confiança baixa ("pode estar velho");
   - contradição apontada pela ficha.
8. **Ferramenta `ver_ficha_do_contato`** (leitura), para os agentes internos (coordenador, especialista e o atendente,
   só para o cliente da conversa) e para os agentes externos pelo MCP: devolve o cartão, a ficha, os fatos que valem
   com a origem e "o que está faltando". Segue a permissão de ver o contato de quem pediu e nunca passa do responsável
   pelo agente (regra 12). Descrição congelada por teste.
9. **Quem vê e quem mexe** (pergunta E): os fatos seguem quem pode ver o contato (o mesmo alcance de `contatos.ver`);
   corrigir, acrescentar e apagar pedem `contatos.editar` naquele contato. Cada mudança vira evento de auditoria
   (`fato.corrigiu`, `fato.acrescentou`, `fato.apagou`), sem o texto do fato nos detalhes.
10. **O recibo nos passos:** na execução de um agente, ao lado das memórias que foram (M12-01), os fatos do contato
    que foram, só para quem pode ver aquele contato.

## Banco (migração 0123)

- `fichas_de_contato` (contato, empresa, cartão até 600 caracteres, ficha até 4 mil, pontos de atenção, os fatos que
  entraram no cartão, até quando cobre, quando foi feita, se saiu sem IA e a última tentativa sem modelo), com a
  empresa e a RLS de sempre. Cai com o contato.
- `fatos_de_contato` ganha `corrigido_por` e `corrigido_em`. O fato acrescentado pela equipe é `dito_por = 'pessoa'`
  sem prova; o fato corrigido deixa de ser não verificado.
- `fichas_para_refazer(limite)` (SECURITY DEFINER, só ids, na lista conferida de `regras-do-banco.test.ts`).

## Perguntas para o Sandro (com a minha recomendação)

- **A. Quem escreve a ficha:** (recomendada) o modelo do agente do canal do último episódio, ou o coordenador; sem
  conta, a ficha sai pronta, sem IA. Outra opção: só a ficha pronta, sem IA nunca (mais barato, menos útil).
- **B. O que vai sempre ao agente:** (recomendada) o cartão de 5 linhas, os compromissos e "o que está faltando"; a
  ficha completa pela ferramenta. Outra opção: manter a lista de 2 mil caracteres da M12-03.
- **C. A correção da equipe:** (recomendada) vale mais que a extração e não é encerrada por ela; o que o cliente disser
  de diferente entra como não verificado e aparece como contradição. Outra opção: a fala nova do cliente encerra a
  correção.
- **D. "O que está faltando":** (recomendada) as quatro regras do item 7. Pode tirar ou mudar os prazos (6 semanas e
  90 dias).
- **E. Quem mexe:** (recomendada) quem pode editar o contato corrige, acrescenta e apaga fatos. Outra opção: só o
  administrador e o gestor da área.
- **F. Quando a ficha é refeita:** (recomendada) na próxima volta da fila depois de um fato entrar, mudar ou ser
  corrigido. Outra opção: no máximo uma vez por dia por contato (mais barato, menos atual).

## Contratos

- `contratos/src/agentes/relacionamento.ts`: `FichaDoContato`, `FatoNaFicha`, `PontoQueFalta` e as entradas da
  correção.
- Ferramenta nova `ver_ficha_do_contato` no catálogo dos agentes internos e no MCP.
- Rotas: `GET /contatos/:id/ficha`, `POST /contatos/:id/fatos` (acrescentar), `POST /contatos/:id/fatos/:fatoId`
  (corrigir), `DELETE /contatos/:id/fatos/:fatoId` e `GET /execucoes/:id/fatos` (o recibo).

## Fora desta tarefa

A manutenção de madrugada (juntar fatos repetidos e reavaliar os velhos) é a M12-05.
