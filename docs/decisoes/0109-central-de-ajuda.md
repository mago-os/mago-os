# 0109 Atendimento: a central de ajuda pública

- **Data:** 14/12/2026
- **Situação:** proposta (M11-06 iniciada pelo Sandro em 14/12/2026; aguarda o "ok merge")
- **Tarefa:** M11-06, cartão #386 (primeiro PR: banco, contratos, serviço, rotas e ferramentas; segundo PR: as telas,
  a página pública e a busca no balão do site)

## Contexto

A spec da M11-06 pede uma página pública de ajuda por empresa (com o logo e a cor dela), com artigos e perguntas
frequentes, a busca, o "isto ajudou?" e o "não achei, falar com a equipe", que abre um chamado. Os artigos publicados
entram na busca dos agentes; o rascunho nunca. A decisão 3 da spec deixou o endereço `ajuda.osmago.com/<empresa>`
para quando houver DNS, que só muda com a aprovação escrita do Sandro.

## Decisão

1. **O endereço.** Cada empresa escolhe um endereço único entre todas (letras minúsculas, números e hífen, de 3 a 40,
   sem `--` e fora de uma lista reservada como `admin`, `api` e `ajuda`). Enquanto não houver o DNS do
   `ajuda.osmago.com`, a página mora no próprio Mago OS, em `/ajuda/<endereço>`, e os dados vêm de
   `/publico/ajuda/<endereço>`. A central só existe para o público quando está ligada; ligar pede o endereço.
2. **O que é público.** Só o artigo publicado, da empresa do endereço. A empresa é achada pela função
   `central_do_endereco` (`SECURITY DEFINER`, só o id e só com a central ligada e a empresa ativa), e todo o resto roda
   dentro da empresa (`comEmpresa`, com a RLS). Rascunho, imagem de rascunho e o que é de outra empresa dão 404.
3. **A busca.** Publicar divide o artigo em trechos (`trechos_de_artigo`) com a mesma divisão e a mesma busca da base
   de conhecimento (M9-14); voltar para rascunho apaga os trechos. A página pública mostra o melhor trecho de cada
   artigo. Os agentes acham os artigos publicados pela mesma `consultar_base_de_conhecimento` (o artigo vem como
   "Central de ajuda: <título>") e leem o inteiro pela `ver_documento_da_base`: é texto que a empresa publicou para os
   clientes, então vale para todos os agentes dela.
4. **Quem faz o quê.** Módulo "atendimento": ver (a configuração e todos os artigos, inclusive rascunho), criar
   (escrever rascunho), editar (mudar o rascunho e pôr imagem nele) e aprovar (configurar a central e as categorias,
   publicar, voltar para rascunho, apagar e mudar o artigo que já está no ar). Cada mudança vira evento de auditoria,
   sem o texto.
5. **Imagens.** PNG, JPG ou WebP até 5 MB (o formato pelos primeiros bytes), com o antivírus, no depósito em
   `central/<empresa>/<id>`, até 30 por artigo. O texto do artigo é o Markdown simples da tela e usa o endereço da
   imagem; a página pública só entrega a imagem de artigo publicado.
6. **"Isto ajudou?".** Sem login, um voto por endereço de internet e artigo por dia, até 30 votos por endereço por
   hora. O endereço de internet não é guardado: só o resumo com sal (`pedidos_da_central`), apagado depois de um dia.
7. **"Não achei".** Nome, e-mail ou WhatsApp (um dos dois), a mensagem e a busca feita. Abre o chamado com origem
   `central`, na categoria e na fila escolhidas na configuração (ou na distribuição de sempre), para o contato que já
   tem esse e-mail ou WhatsApp; sem ele, um contato novo, cadastrado em nome de quem configurou a central (ou de quem
   cuida do atendimento). O chamado nasce com dono, como todo chamado (regra 13). Limites: 3 por endereço de internet
   por hora e 30 por empresa por hora (429), e um campo escondido que o robô preenche (responde como se desse certo,
   sem abrir nada).
8. **O agente sugere artigo.** A ferramenta `sugerir_artigo` só vale para um chamado resolvido ou fechado que o agente
   alcança. O artigo fica em rascunho, marcado como do agente e do chamado de origem, e quem cuida do chamado recebe o
   aviso `artigo_sugerido` para revisar e publicar (sem o responsável ativo, os administradores). A
   `procurar_na_central` lê só o publicado e devolve o link público quando a central está ligada.
9. **As telas.** Atendimento › Central de ajuda (`/atendimento/central`) junta a configuração da página, as
   categorias, a lista de artigos (com os rascunhos sugeridos pelo agente), os mais lidos e os com mais "não ajudou", e
   o editor do artigo, com a prévia e as imagens. A imagem entra no texto numa linha só dela, `![nome](imagem:<id>)`: o
   leitor de Markdown simples das telas só aceita esse formato (nunca um endereço de fora), e a equipe e a página
   pública montam cada uma o endereço dela. A página pública (`/ajuda/<endereço>`) não pede login e não usa a casca do
   sistema.
10. **A busca no balão do site.** Cada balão tem a opção "mostrar a busca da central antes da conversa"
    (`canais_de_contato.mostrar_central`, só no balão). Com ela e com a central no ar, a configuração do balão traz o
    endereço e o título da central, e o quadro mostra a busca, que pergunta pela rota do próprio balão
    (`/balao/<chave>/central`, só do quadro, só o publicado, até 5 artigos). O artigo abre na página pública, numa aba
    nova. A busca some quando a conversa começa.

## Consequências

- Uma página pública por empresa sem depender de DNS; quando o `ajuda.osmago.com` existir, o endereço já escolhido
  passa a valer lá também (decisão própria, com a aprovação do Sandro).
- O balão do site (M8-07) mostra a busca da central antes da conversa quando o canal quer, sem mudar nada para quem
  não ligou a opção.
