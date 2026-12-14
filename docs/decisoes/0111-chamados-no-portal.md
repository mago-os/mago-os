# 0111 Atendimento: os chamados do cliente no portal

- **Data:** 14/12/2026
- **Situação:** proposta (M11-08 iniciada pelo Sandro em 14/12/2026; aguarda o "ok merge": rotas públicas e o que o
  cliente vê)
- **Tarefa:** M11-08, cartão #388 (primeiro PR: contratos, serviço, rotas, aviso e testes; segundo PR: as telas)

## Contexto

A spec da M11-08 pede o início do portal (o que pede a atenção do cliente) e os chamados: abrir com assunto, título,
texto e anexo (com a busca na central antes de mandar), acompanhar a situação, responder, anexar e confirmar que
resolveu. O cliente vê as respostas públicas e nunca as notas internas. Quando a equipe responde, o cliente recebe o
aviso por e-mail e pelo WhatsApp, sem mensagem em dobro com a conversa.

## Decisão

1. **O alcance.** Toda rota do cliente filtra no banco pelo alcance da decisão 0110: o contato dele e, com "vê tudo da
   organização", as organizações dele. O chamado juntado a outro some (o cliente segue no que ficou). O chamado fora do
   alcance responde 404, igual ao que não existe.
2. **O que o cliente vê.** Da ficha: número, título, situação (com palavras do cliente: "Recebido", "Em atendimento",
   "Esperando você", "Resolvido", "Encerrado"), quem abriu, o assunto e as datas. Da linha do tempo, só: a abertura,
   as respostas da equipe (com o nome de quem respondeu), as mensagens do cliente, os anexos e as mudanças de situação.
   Nunca: as notas, a prioridade, a fila, o responsável, os prazos, as conversas ligadas, as sugestões do agente e os
   detalhes de envio. A descrição aparece só quando foi o cliente que escreveu (aberto pelo portal ou pela central).
3. **Abrir.** Título e texto, e o assunto (as categorias ativas da empresa). Sem assunto, vale a categoria e a fila da
   central de ajuda (o mesmo caminho do pedido pela central). O chamado entra com origem `portal`, na organização do
   contato quando ele está em uma só, e segue a distribuição da fila e os prazos de sempre: o dono vem da regra 13 do
   M11-02. Limite: 10 chamados por hora por cliente.
4. **Responder.** A mensagem entra como `mensagem_do_cliente` (canal portal), com o nome de quem escreveu (com "vê tudo
   da organização", pode ser outra pessoa da organização). No resolvido, reabre; no encerrado, abre outro chamado ligado
   ao anterior (como na conversa, M11-04), e a página vai para ele. O responsável recebe o aviso "escreveu pelo portal",
   sem repetir dentro de 5 minutos. Limite: 60 mensagens por hora por cliente.
5. **Confirmar que resolveu.** O cliente encerra o chamado (de qualquer situação que não seja encerrado): o relógio
   para, e a equipe vê a mudança na linha do tempo, com o cliente como autor.
6. **Anexos.** Os mesmos formatos e o mesmo limite da equipe (imagem ou PDF até 25 MB, com antivírus), fora da
   transação do banco; o anexo guarda o contato que mandou e não tira o chamado de "novo". O encerrado não recebe anexo.
   Limites: 20 anexos por hora por cliente e 40 envios por endereço de internet por hora. O download é um link curto do
   depósito (5 minutos), só do chamado no alcance.
7. **O aviso ao cliente.** A resposta da equipe que fica no chamado (sem canal, ou canal "portal", também pela sugestão
   do agente) avisa o cliente que tem acesso ativo ao portal no ar: um e-mail pela fila dos e-mails ao contato, com a
   resposta e o link do chamado no portal, e, se ele tiver conversa num WhatsApp conectado da empresa, uma mensagem curta
   com o link (no máximo uma por chamado a cada 30 minutos). A resposta pela conversa ou por e-mail já chega ao cliente
   por ali e não manda aviso: nada em dobro. Sem acesso ao portal, a resposta fica só no chamado, como antes.
8. **Auditoria.** O cliente: `portal.abriu_chamado`, `portal.encerrou_chamado` e `portal.anexou` (ator: o sistema,
   serviço `portal`, com o contato como alvo e o chamado nos detalhes). A mensagem fica na linha do tempo do chamado.
9. **O início.** Os chamados que esperam o cliente (responder ou confirmar que resolveu) e quantos estão em andamento.
   As entregas para aprovar e as faturas em aberto entram com a M11-09 e a M11-10.
10. **Agentes.** Nada muda: o agente já responde pelo canal portal (decisão 0106), e agora essa resposta, quando sai,
    avisa o cliente.

## Telas

- **Início**: o cartão "Meus chamados" com os que esperam o cliente (responder ou confirmar que resolveu), quantos estão
  em andamento, "Abrir chamado" e "Ver todos".
- **`/portal/<endereço>/chamados`**: a lista, com a situação nas palavras do cliente e o que espera por ele.
- **`/portal/<endereço>/chamados/novo`**: assunto (se a empresa tiver), "do que se trata", o texto e um anexo. Com a
  central no ar, a busca nela aparece enquanto o cliente escreve o título ("Talvez isto ajude antes de mandar").
- **`/portal/<endereço>/chamados/<id>`**: o que o cliente escreveu ao abrir, a conversa (a equipe de um lado, o cliente
  do outro), os anexos e as mudanças de situação; responder, anexar, "Já resolveu, pode encerrar" e, no resolvido,
  "Sim, resolveu". No encerrado, escrever abre um chamado novo, e a página vai para ele.
- Sem sessão, qualquer desses endereços pede a entrada e, depois dela, mostra o que foi pedido (o link do aviso ao
  cliente leva direto ao chamado).
