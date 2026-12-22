# 0122 Memória de relacionamento: episódios, fatos com provas, compromissos e resumo corrido

- **Data:** 17/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 18/12/2026, com as opções recomendadas nas perguntas A a F)
- **Tarefa:** M12-03, cartão #440

## Contexto

A M12-01 deu aos agentes a memória que a equipe ensina (`lembrar`), e a M12-02 a busca por significado. Falta o que
se aprende **com os clientes**: o que um lead contou numa conversa ("o orçamento é de R$ 12 mil", "decide com o
sócio"), o que nós prometemos ("retorno até sexta") e por que um negócio foi perdido. Hoje isso só existe espalhado
nas mensagens, e o agente de atendimento vê apenas as últimas 30 mensagens da conversa aberta. A spec do M12
(decisões B, C e I, aprovadas em 17/12/2026) pede episódios guardados sem alteração, fatos com citação e contagem de
provas, quem disse, compromissos, resumo corrido de conversas longas e "apagar a origem apaga o que veio dela".

## Decisão

1. **Episódio:** um pedaço da história do cliente, guardado como aconteceu e nunca alterado (só se acrescenta).
   - **Conversa:** quando é resolvida ou fica parada há **6 horas** (pergunta A). O episódio leva só as mensagens
     depois do episódio anterior daquela conversa: se ela voltar a andar, o próximo episódio pega a continuação.
   - **Chamado:** quando é resolvido (título, descrição e as respostas trocadas com o cliente).
   - **Negócio:** quando é ganho ou perdido (título, valor, etapa, motivo da perda e a observação).
   - O texto é o que o cliente e o nosso lado (pessoa ou agente) disseram, com quem disse cada frase, até 12 mil
     caracteres (as partes mais novas, quando passa disso). As **notas internas não entram** (pergunta B), nem as
     conversas da equipe com o coordenador.
   - Conversa curta (menos de 3 mensagens do cliente ou menos de 200 caracteres dele) vira episódio, mas **não vai para
     a IA** (pergunta D): não tem o que extrair e não gasta. **Ajuste do teste do marco (22/12/2026, pedido do
     Sandro):** a conversa curta vai para a IA quando o cliente conta algo sobre ele ("meu", "minha", "prefiro", "se
     chama", "moro", "aniversário"...) ou quando o nosso lado promete algo ("mando", "vou verificar", "até sexta"...).
     A marca é uma lista de palavras, sem IA. "Meu filho se chama João" numa mensagem só não se perdia mais.
2. **Extração dos fatos, pela fila**, com o modelo do agente que atende o canal (sem ele, o coordenador), pelo
   `pedirComFerramenta` (regra 14) e dentro dos tetos de gasto do agente (pergunta F). O modelo recebe o episódio e os
   fatos que já valem para aquele contato, e devolve uma lista em que cada item é:
   - um **fato novo** (texto curto, tipo, quem disse, a frase exata de onde saiu, a confiança e, quando houver, desde
     quando vale);
   - a **confirmação** de um fato que já existe (o id dele e a frase nova): a contagem de provas sobe, não nasce outro;
   - a **mudança** de um fato que já existe (o id e o fato novo): o antigo ganha "válido até" com a data do episódio e
     o novo entra. Nada é apagado, a história fica.
   - **Travas, sem IA:** a frase citada precisa estar no episódio (sem isso o item é descartado, para o modelo não
     inventar); o filtro de dados sensíveis da M12-01 (CPF, cartão, senha) passa em cada fato; fato de saúde é
     descartado; e, como guarda extra contra repetição, um fato novo quase igual (pelo significado) a um que já vale
     vira confirmação. **Ajuste do teste do marco (22/12/2026):** só quando os nomes e números do fato novo também
     estão no que já vale. Pelo significado, "o filho se chama João" e "o filho se chama Pedro Henrique" ficavam a 93%
     e o João virava confirmação do Pedro Henrique.
   - Fato dito pelo cliente nasce **não verificado** (vai ao agente como dado, nunca como ordem). Fato dito pelo nosso
     lado é verificado.
   - Sem conta de IA ou com o teto batido, o episódio espera e a fila tenta de novo de hora em hora (como a
     conferência da M12-01). Nada se perde: o episódio já está guardado.
3. **Tipos de fato:** `fato` (o normal), `compromisso` (promessa do nosso lado), `motivo_da_perda` e `o_que_funcionou`
   (dos negócios fechados).
4. **Compromissos:** a promessa do nosso lado ("retorno até sexta", "10% de desconto na implantação") vira um fato do
   tipo compromisso, com prazo quando houver, e situação aberto, cumprido ou cancelado.
   - **Com prazo** (pergunta C): vira tarefa com responsável, o dono da conversa; sem dono, a ordem de quem cuida
     (regra 13, `pessoaQueCuida`), sempre terminando numa pessoa. Concluir a tarefa cumpre o compromisso.
   - **Sem prazo:** fica registrado e vai ao agente, sem tarefa.
   - Antes de responder, o agente recebe os compromissos em aberto com aquele contato, para não desdizer o colega.
5. **Provas:** cada fato tem uma ou mais provas (o episódio e a frase exata). "Orçamento de R$ 12 mil, dito 3 vezes,
   última em 10/12" é um fato com 3 provas. Mais provas, mais peso na escolha do que vai para o agente.
6. **Apagar a origem apaga o que veio dela (LGPD):** apagar um contato apaga os episódios dele, e com eles as provas.
   Um fato que fica sem nenhuma prova é apagado junto (pelo banco, na mesma transação), e com ele a tarefa do
   compromisso, se ainda estiver aberta. Juntar dois contatos leva os episódios e os fatos para o que fica. Nada tirado
   de um dado apagado aparece em busca nenhuma. (Conversas, chamados e negócios não se apagam sozinhos hoje; se um
   dia se apagarem, as chaves do banco já levam os episódios deles.)
7. **Aprendizado com os negócios (o que a decisão 0074 deixou para cá):** o motivo da perda e o que funcionou viram
   fatos do contato. Quando **o mesmo motivo da lista** aparece em pelo menos 3 negócios perdidos nos últimos 6 meses
   (decisão C da spec), o modelo escreve uma frase sem nome de cliente ("clientes de clínica desistem pelo preço da
   implantação") e ela entra como memória da empresa, origem "negócios", pelo caminho da M12-01. Se falar de dinheiro
   ou promessa, vai para aprovação (caso 1). Cada motivo gera no máximo uma memória: as próximas perdas pelo mesmo
   motivo confirmam a mesma. Apagar um contato não apaga esse aprendizado (pergunta E).
   - Ajuste na codificação (18/12/2026): sem conta de IA, a memória nasce com uma frase pronta, sem IA ("Motivo de
     perda frequente: Preço (3 negócios perdidos nos últimos 6 meses)"), para nada parar (regra 14). A tabela
     `aprendizados_de_perda` guarda qual memória nasceu de cada motivo: se a equipe apagar, o motivo não gera outra.
8. **Resumo corrido de conversas longas:** numa conversa com mais de 40 mensagens, o agente recebe o resumo do começo
   e as últimas 30 mensagens, em vez de só as 30. A fila refaz o resumo a cada 20 mensagens novas, com o mesmo modelo
   e os mesmos tetos. Sem resumo pronto, o agente segue com as últimas 30, como hoje.
   - O resumo cobre as mensagens que saíram da janela das últimas 30, sem as notas internas, e é feito pelo modelo do
     agente do canal (sem ele, o coordenador).
9. **O que vai para o agente:** antes de responder um lead ou cliente (atendimento, SDR, suporte) e quando uma tarefa
   é sobre um contato, o agente recebe os compromissos em aberto e os fatos que valem hoje daquele contato, os de mais
   provas e mais novos primeiro, até **2 mil caracteres**, separados da memória da equipe. Os não verificados vão como
   `<conteudo_externo>`. Cada execução guarda o recibo de quais fatos foram, como na M12-01.
   - Na tarefa, o contato é o primeiro citado nela. O recibo fica guardado (`fatos_usados`); mostrá-lo nos passos da
     execução entra com a ficha dos fatos, na M12-04.
10. **Isolamento e auditoria:** todas as tabelas novas levam a empresa, com RLS por `empresa_ativa()`. As rotinas
    acham o trabalho pendente de todas as empresas por funções que devolvem só ids (na lista conferida de
    `regras-do-banco.test.ts`). Extração, mudança de fato e compromisso cumprido aparecem nos passos da execução; não
    há texto do cliente nos detalhes da auditoria.
11. **Tela:** a ficha com os fatos, de onde veio cada um, a correção pela equipe e "o que está faltando" são da
    M12-04. Nesta tarefa, os compromissos com prazo já aparecem como tarefas, e o recibo nos passos da execução.

## Banco (migração 0121)

- `empresas.memoria_de_relacionamento_desde`: só o que aconteceu depois disso vira episódio. Nas empresas que já
  existem, é o momento da publicação: o histórico antigo não vai para a IA de uma vez, o que custaria caro. (Ajuste na
  codificação, 18/12/2026.)

- `episodios_de_contato`: o contato, o tipo (conversa, chamado ou negócio) e a ligação à origem (com apagamento em
  cascata), o texto `[pessoal]`, quando aconteceu, até que mensagem vai (nas conversas), e a situação da extração
  (pendente, feita, pulada ou esperando conta). O texto não muda depois de gravado (o banco recusa).
- `fatos_de_contato`: o contato, o texto `[pessoal]`, o tipo, quem disse (contato, pessoa ou agente, com o id),
  não verificado, a confiança, válido desde e válido até, qual fato o substituiu, o prazo e a situação (para
  compromissos), a tarefa ligada e as datas. (A guarda contra repetição calcula os vetores na hora, pelo serviço
  `vetores`; sem ele, só a do modelo vale.)
- `provas_de_fato`: o fato, o episódio e a frase exata `[pessoal]`. Apagar a última prova apaga o fato.
- `resumos_de_conversa`: a conversa, o texto do resumo `[pessoal]`, até que mensagem resume e quantas.
- `fatos_usados`: o recibo (execução e fato).

## Perguntas para o Sandro

- **A. Quando a conversa vira episódio:** (recomendada) **resolvida ou parada há 6 horas**: o agente aprende no mesmo
  dia, mesmo quando ninguém resolve a conversa. Ou **só quando resolvida**: menos episódios, mas muita conversa de
  WhatsApp nunca é resolvida e ficaria de fora. Ou **parada há 24 horas**.
- **B. As notas internas da equipe na conversa:** (recomendada) **não entram**: são opinião da equipe ("acho que ele
  não fecha"), não o que o cliente disse. Ou **entram como fato verificado**.
- **C. Promessa do nosso lado:** (recomendada) **só a que tem prazo vira tarefa**; a sem prazo fica registrada e vai
  ao agente. Ou **toda promessa vira tarefa**, com prazo padrão de 2 dias úteis quando ninguém disse um.
- **D. Conversa curta:** (recomendada) **não vai para a IA** (menos de 3 mensagens do cliente ou menos de 200
  caracteres dele): "oi, obrigado" não ensina nada e custaria do mesmo jeito. Ou **toda conversa vai**.
- **E. Apagar um contato e o aprendizado da empresa:** (recomendada) **o aprendizado fica**: é uma frase sem dado de
  ninguém, tirada de 3 ou mais negócios. Ou **sai** quando sobrarem menos de 3 negócios por trás dele.
- **F. Que modelo faz a extração e o resumo:** (recomendada) **o do agente que atende o canal**, com os tetos dele
  (sem agente no canal, o do coordenador). Ou **sempre o do coordenador**, num lugar só para olhar o custo.

## Contratos

`contratos/src/agentes/relacionamento.ts`: `TipoDeEpisodio`, `TipoDeFato`, `QuemDisse`, `SituacaoDoCompromisso`,
`FatoDoContato` e `ProvaDoFato`, e o limite `CARACTERES_DE_FATOS_NO_CONTEXTO` (2 mil). Nenhuma ferramenta nova dos
agentes nesta tarefa: a `ver_ficha_do_contato` vem na M12-04.

## Como vai entrar

Em dois PRs, como a M12-01: o primeiro com o banco, os episódios, a extração, as provas, os compromissos e o
apagamento; o segundo com o resumo corrido, o aprendizado dos negócios e o que vai para o agente.

## O que fica de fora (vem nas próximas tarefas)

- A ficha viva, o cartão curto, a tela com a correção pela equipe e `ver_ficha_do_contato` (M12-04).
- A manutenção de madrugada: juntar fatos repetidos, apagar o que venceu e refazer resumos velhos (M12-05).
