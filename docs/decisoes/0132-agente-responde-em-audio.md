# 0132 O agente responde em áudio: a voz da conta da empresa que fala e o texto junto

- **Data:** 19/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 19/12/2026, com as opções recomendadas nas perguntas A a G e o idioma padrão do canal na F)
- **Tarefa:** M12-14, cartão #451
- **Mudança depois da aprovação (19/12/2026):** o Sandro ouviu as vozes grátis e não gostou de nenhuma. Ficou só a
  voz paga: sai o ponto 1 (o serviço `voz` com o Piper) e a resposta sem conta que fala sai por escrito. Ver
  "Só voz paga", no fim. O resto do texto conta como a decisão foi aprovada.

## Contexto

Desde o M8-08 o áudio do cliente chega, vai para a transcrição (conta "compatível com OpenAI" que a empresa escolheu,
com o preço por minuto) e o agente do canal responde por escrito lendo a transcrição. Sem conta, longa demais, no teto
ou com falha, a conversa vai para as pessoas. A caixa já manda mensagem de voz gravada por uma pessoa: a Evolution
converte o arquivo para a voz do WhatsApp (`enviarVoz`).

A spec do M12 (decisões E e F, aprovadas em 17/12/2026) pede:

- o agente responder em áudio quando o canal permitir, por padrão só quando o cliente mandou áudio;
- a voz grátis no servidor (Piper), em português do Brasil e em inglês;
- a voz paga opcional (OpenAI ou ElevenLabs), com a voz e a velocidade na página do agente;
- a transcrição só pela conta paga (já é assim), com o que acontece sem ela;
- listas, links, valores e códigos também por escrito;
- a transcrição do áudio enviado guardada.

## O que pesquisei (19/12/2026)

- **Piper:** o projeto mudou para `OHF-Voice/piper1-gpl` (Open Home Foundation), com licença **GPL-3.0** por causa do
  espeak-ng que ele usa. Ele traz um servidor HTTP próprio (`python -m piper.http_server`). Rodando como um programa à
  parte, num container dele, falando por HTTP, a GPL não alcança o código do Mago OS (é o mesmo caso de usar o
  PostgreSQL ou o ClamAV). Não vamos copiar nem ligar código do Piper ao núcleo.
- **Vozes:** cada voz tem a licença do conjunto de gravações dela (o `MODEL_CARD`). As que servem para uso comercial:
  - português do Brasil: `pt_BR-faber-medium` (CC0), `pt_BR-cadu-medium` e `pt_BR-jeff-medium` (CC0);
  - inglês: `en_US-libritts_r-medium` (CC BY 4.0, pede crédito).

  Ficam de fora as que proíbem uso comercial ou são só para pesquisa: `en_US-ryan` e `en_US-hfc_*` (CC BY-NC-SA) e
  `en_US-lessac` (licença de pesquisa do Blizzard 2013).
- **OpenAI `gpt-4o-mini-tts`:** cobrado por tokens (US$ 0,60 por milhão de entrada, US$ 12 por milhão de áudio),
  cerca de US$ 0,015 por minuto de áudio. A rota é `/audio/speech`, que outros provedores "compatíveis com OpenAI"
  também têm.
- **ElevenLabs:** API própria (não compatível com OpenAI), cobrada por caracteres conforme o plano da pessoa.

## Decisão

1. **A voz grátis (pergunta A):** um serviço `voz` à parte, uma imagem pequena nossa (`infra/voz/Dockerfile`, Python
   com o `piper-tts` de versão fixa e as vozes já dentro da imagem, sem baixar nada na VPS), um por ambiente, só na
   rede interna, com limite de 512 MB e meia CPU, como o `vetores`.
   - **Vozes:** a voz padrão em português é a `pt_BR-faber-medium` (a mais natural das três de licença livre, a
     conferir no Mac no primeiro passo); em inglês, a `en_US-libritts_r-medium`.
   - **Crédito:** fica na página "Sobre" do Mago OS, como pede a CC BY 4.0.
   - **Se o serviço cair:** o agente responde por escrito, sem erro (como a busca sem o `vetores`).
2. **Quando responde em áudio (pergunta B):** uma escolha nova no canal, "Respostas do agente":
   - **"Áudio quando o cliente mandar áudio"**, o padrão: a resposta sai em áudio quando a última mensagem do
     cliente, a que o agente está respondendo, foi um áudio;
   - **"Sempre texto".**

   Só nos canais que mandam áudio: o WhatsApp pela Evolution hoje e, quando sair, o oficial, dentro da janela de 24
   horas. O balão do site continua só texto. O agente não escolhe: ele escreve a resposta como hoje, e o envio decide.
   Resposta com mais de 1.200 caracteres (cerca de 90 segundos falados) vai só por escrito.
3. **O texto junto (pergunta C):** quando a resposta tem link, e-mail, telefone, valor em dinheiro, número com 4
   dígitos ou mais (código, protocolo, CEP), lista (linhas começando com "-", "*" ou número) ou um bloco de código:
   - **o áudio:** fala a resposta sem esses pedaços e termina com "Mandei os detalhes por escrito";
   - **logo depois:** sai a resposta inteira por escrito.

   Sem nada disso, vai só o áudio. A detecção é por regras, sem IA.
4. **A voz paga (pergunta D):** opcional, na mesma tela de Contas de IA.
   - **OpenAI e compatíveis:** a conta "compatível com OpenAI" ganha o "modelo de voz" (como já tem o de
     transcrição), por exemplo `gpt-4o-mini-tts`, e o preço por minuto (o de referência, US$ 0,015, que o
     administrador pode ajustar). Uma conta por empresa fala.
   - **ElevenLabs:** um provedor novo, "ElevenLabs (voz)", que só serve para voz: a chave fica no cofre como as
     outras, e o preço de referência é por mil caracteres, ajustável.
   - **Na página do agente:** a voz (as grátis do servidor e, com conta paga, as vozes dela), a velocidade (de 0,75 a
     1,5) e "Ouvir amostra".
   - **O custo:** entra na execução, no painel de custos e no teto do agente.
   - **Se falhar:** com a chave falhando ou o teto acabando, usa a voz grátis e, sem ela, responde por escrito.

   A amostra conta no teto do coordenador.
5. **A transcrição sem conta (pergunta E):** continua só pela conta paga (exceção da regra 14). Sem conta de
   transcrição, além do que já acontece (a conversa vai para as pessoas e quem cuida recebe o aviso):
   - **para o cliente:** sai uma resposta fixa, sem IA, no idioma da conversa: "Recebi seu áudio. Vou pedir para uma
     pessoa da equipe ouvir e já te respondo." Ela vai uma vez por conversa a cada 24 horas, para não repetir a cada
     áudio, e nunca inventa o conteúdo;
   - **em Contas de IA:** aparece o aviso "Cadastre uma conta de transcrição para os agentes entenderem os áudios".

   Áudio longo demais, no teto ou com falha segue como hoje.
6. **O idioma (pergunta F):** por regras, sem IA: palavras comuns do português e do inglês nas últimas mensagens do
   cliente (a transcrição do áudio conta). Na dúvida, vale o **idioma padrão do canal**, uma escolha nova nas
   configurações do canal (português ou inglês; começa em português). A voz em inglês só sai quando o texto da
   resposta também está em inglês. Pedido do Sandro em 19/12/2026.
7. **O que fica guardado (pergunta G):** o áudio gerado vai para o depósito como a voz gravada da caixa, na mensagem do
   tipo áudio, com a transcrição igual ao texto que virou fala (situação "pronta"). Assim aparece na caixa, entra na
   busca, na memória de relacionamento e na auditoria, e segue o prazo de 180 dias dos arquivos das conversas. A
   mensagem guarda também a voz usada (grátis ou paga) e o custo.

## Banco (migração 0132)

- `canais_de_contato.respostas_do_agente`: `audio_quando_o_cliente_mandar` (padrão) ou `sempre_texto`.
- `canais_de_contato.idioma_padrao`: `pt` (padrão) ou `en`, usado quando as regras ficam na dúvida.
- `contas_de_ia.modelo_de_voz` e `preco_da_voz`, como as colunas da transcrição, com "uma conta por empresa fala";
  `provedor` aceita `elevenlabs`.
- `agentes.voz` (jsonb: a voz e a velocidade; nulo é a voz grátis padrão do idioma).
- `mensagens_com_contatos.voz`: qual voz gerou o áudio (para a caixa e o custo).
- Tudo compatível com a versão anterior da API (decisão 0044).

## Fora desta tarefa

- **Clonar voz:** criar uma voz a partir de gravação da pessoa.
- **Voz em tempo real e conversa falada com o coordenador:** ficam na M12-15.
- **Ligação telefônica:** fica para a Fase 3.
- **Transcrição grátis no servidor:** o Sandro decidiu que não (decisão F).

## Testes

Com o serviço de voz falso e a Evolution falsa:

- **quando sai áudio:** a regra do canal; a resposta curta em áudio, a longa por escrito;
- **o texto junto:** sai quando a resposta tem link, valor, lista ou código;
- **voz paga:** o custo dela entra na execução e no teto;
- **queda para a voz grátis:** com a chave paga falhando, e por escrito com o serviço `voz` fora do ar;
- **sem conta de transcrição:** a resposta fixa sai uma vez a cada 24 horas, e o aviso aparece em Contas de IA;
- **o que fica guardado:** a transcrição e a voz do áudio enviado;
- **idioma:** a voz em inglês numa conversa em inglês;
- **telas:** a escolha do canal e a voz na página do agente, no computador e no celular.

## Só voz paga (19/12/2026)

O Sandro ouviu as amostras das três vozes grátis em português (faber, cadu e jeff) e da inglesa e não gostou da
qualidade de nenhuma. Pediu para manter só a voz paga.

- **Sai o ponto 1:** não há serviço `voz`, imagem do Piper, rede interna nem crédito das vozes na página "Sobre". O
  servidor fica 768 MB mais leve e a licença GPL do Piper deixa de importar.
- **A voz:** a da conta "compatível com OpenAI" que a empresa escolheu em Contas de IA para falar (ex.:
  `gpt-4o-mini-tts`, cerca de US$ 0,015 por minuto). As vozes dela falam português e inglês. O agente escolhe a voz e a
  velocidade na página dele; sem escolha, vale a `coral`, na velocidade normal.
- **Sem conta que fala, com o teto no fim ou com a voz falhando:** a resposta sai por escrito, como sempre. É a mesma
  regra da transcrição: a funcionalidade não para, só não sai em áudio. A regra 14 ganhou essa exceção (a voz das
  respostas pede chave de API).
- **O idioma** continua decidido pelas regras, com o idioma padrão do canal na dúvida: ele escolhe o aviso "Mandei os
  detalhes por escrito" e a resposta fixa sem transcrição.
- **ElevenLabs (PR 2 da M12-14):** um provedor novo, "ElevenLabs (só voz)", por chave de API e sem endereço (o
  oficial fica no código). O teste da chave confere a lista de modelos dela e a conta não traz modelos para os agentes
  conversarem (a conversa com ela é recusada). A fala vai pelo `/v1/text-to-speech/{voz}` em opus, com o modelo
  sugerido `eleven_flash_v2_5`; as vozes são as da biblioteca da conta (`/v2/voices`), pelo id, e a primeira é a
  padrão. A velocidade na ElevenLabs vai de 0,7 a 1,2: acima, fala a 1,2.
- **O preço da ElevenLabs fica por minuto**, como nas outras contas que falam e na transcrição, em vez de por mil
  caracteres como a decisão dizia: a referência converte o preço dela (Flash US$ 0,05 e Multilingual e v3 US$ 0,10 por
  mil caracteres) pelos 14 caracteres por segundo que o Mago OS usa para estimar a fala (cerca de 840 por minuto):
  US$ 0,042 e US$ 0,084 por minuto. O administrador pode pôr o preço do plano dele. Sem referência, vale o mais caro
  da tabela (US$ 0,084).

## Ajustes feitos na codificação (19/12/2026)

- **A resposta fixa sem transcrição** sai só quando o agente atende sozinho no canal (no modo "sugere", quem fala com o
  cliente é a pessoa) e com a conversa com o agente.
- **O idioma do aviso** sai primeiro do texto da resposta; só na dúvida contam as últimas mensagens do cliente e,
  depois, o idioma padrão do canal.
- **A mensagem de áudio guarda** a voz usada (`voz`, como `gpt-4o-mini-tts:coral`), a transcrição igual ao texto falado
  e o texto que sai depois (`texto_depois`). O texto original da resposta fica na mensagem escrita que sai depois,
  quando há detalhes.
- **A amostra** conta no teto do coordenador.

## Perguntas para o Sandro

- **A.** A voz grátis roda num serviço `voz` à parte (Piper, GPL, num container dele, sem misturar com o nosso código),
  com `pt_BR-faber-medium` e `en_US-libritts_r-medium`, só vozes de licença comercial. Concorda?
- **B.** O padrão do canal é "áudio quando o cliente mandar áudio", com a opção "sempre texto", e a resposta com mais de
  1.200 caracteres vai por escrito. Concorda?
- **C.** Com link, e-mail, telefone, valor, código, lista ou bloco de código, o áudio avisa "mandei os detalhes por
  escrito" e a resposta inteira vai logo depois por escrito. Concorda?
- **D.** Voz paga pela conta "compatível com OpenAI" (modelo de voz, como a transcrição) e pelo provedor novo
  "ElevenLabs (voz)"; voz e velocidade na página do agente; custo no teto do agente; na falha, voz grátis e depois
  texto. Concorda?
- **E.** Sem conta de transcrição, o cliente recebe a resposta fixa "Recebi seu áudio..." (uma vez a cada 24 horas por
  conversa), além de a conversa ir para as pessoas, e Contas de IA mostra o aviso. Concorda?
- **F.** O idioma sai por regras e, na dúvida, vale o idioma padrão escolhido nas configurações do canal (começa em
  português). Concorda?
- **G.** O áudio enviado fica guardado com a transcrição e a voz, como a mensagem de voz da caixa. Concorda?
