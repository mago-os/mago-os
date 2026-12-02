# 0067 Tela de permissões da pessoa mais clara e troca de perfil e área

- **Data:** 01/12/2026
- **Situação:** proposta (esboço aprovado pelo Sandro no chat em 01/12/2026: "pode ser assim"; a troca de perfil mexe em permissões e segurança, então o merge espera o ok escrito dele)
- **Tarefa:** ajuste da M1-10 (telas de acesso), cartão #285

## Contexto

O Sandro quis deixar o funcionário EngExpose, da 4xpert, com as Conversas em "Só os meus". Na tela Pessoas > a pessoa, cada módulo era um cartão com uma lista suspensa por ação (Ver, Criar, Editar, Aprovar, Excluir). Ele achou a tela confusa e demorou a entender: nada dizia que, em Conversas, "Criar" é responder e escrever nota, e "Editar" é assumir, passar e resolver. Com 17 módulos, também não dava para achar uma ação nem ver de relance o que a pessoa podia. Ele pediu pesquisa e filtros no topo.

Na mesma conversa, perguntou onde se criam e configuram as equipes. A "equipe" é a área do vínculo (`vinculos.area`), e ela só era escolhida no convite. O perfil também não mudava depois. Para pôr alguém numa equipe, só desligando e convidando de novo. No cartão, ele escolheu "Trocar equipe e perfil" na tela da pessoa, e não uma tela de Equipes separada.

## Decisão

### A tela de permissões

1. **No topo, uma pesquisa** pelo nome do módulo, pelo nome da ação ou pelo que ela faz. Ela ignora acento e maiúscula, então "responder" acha "Responder e escrever nota interna". Com pesquisa, aparecem só as ações que batem.
2. **Filtros:** Todos, Só ajustados, Pode alguma coisa e Não pode nada, e também por alcance (Só os meus, Da equipe, Tudo). Com pesquisa ou filtro, os módulos que sobram já vêm abertos.
3. **Cada módulo numa linha** com o resumo do que a pessoa pode (ex.: "Ver: Da equipe · Criar: Só os meus") ou "Não pode nada", e quantos ajustes tem. Clicar abre o módulo.
4. **Cada ação diz o que faz naquele módulo**, com o nome técnico pequeno ao lado (ex.: "Assumir, passar, devolver, resolver e reabrir (Editar)"). Abaixo, uma linha explica o que "Só os meus" ou "Da equipe" quer dizer ali (em Conversas, "as conversas de que é dona").
5. **O alcance vira quatro botões lado a lado** (rádios de verdade, para leitor de tela e teclado), no lugar da lista suspensa.
6. **O cabeçalho conta os ajustes** em relação ao perfil.
7. Os textos ficam só na tela (`telas/src/permissoes-da-pessoa.ts`). O contrato dos módulos não muda. Um módulo novo sem texto mostra o nome da ação, como antes.

### Troca de perfil e área

1. **Rota nova:** `PUT /empresa/pessoas/:vinculoId/perfil`, com `{ perfil, area }`. Exige `permissoes.editar` e, além disso, que quem pede seja **administrador**. Assim, um ajuste que dê `permissoes.editar` a outra pessoa não deixa ela se promover a administrador.
2. **O banco confere de novo**, na função `trocar_perfil_e_area()` (com os direitos do dono, porque o papel do app só lê `vinculos`). Quem pede precisa ser administrador ativo da empresa ativa. Ninguém troca o próprio perfil. A empresa nunca fica sem administrador. Quem foi desligado não muda. O administrador fica sem área, e o gestor precisa de uma: as regras da tabela já garantiam isso.
3. **Os ajustes de permissão continuam valendo** quando o perfil muda (escolha do Sandro). Para o administrador, eles não contam, como antes.
4. **Auditoria:** `vinculo.mudou_perfil`, já previsto no contrato, com o perfil e a área de antes e de depois. A auditoria mostra "Trocou o perfil ou a área de uma pessoa".
5. **Na tela,** o bloco "Equipe e perfil" aparece só para o administrador, nunca para ele mesmo. A área é escolhida numa lista com as que já existem, ou "Nova área..." para digitar uma nova (escolha do Sandro).
6. As permissões são calculadas a cada pedido, então a troca vale na hora, sem sair e entrar. Quem vira administrador passa a precisar de passkey: o 2FA obrigatório é calculado pelo perfil e cobrado no próximo pedido.

## O que fica de fora

- **Mais de uma área por pessoa:** cada pessoa tem uma área por empresa. Mudar isso exige mexer no banco e na forma como as permissões contam "da equipe". Fica como item à parte, se o Sandro quiser.
- **"Voltar ao padrão do perfil" em cada ajuste:** proposto, mas fica de fora até o Sandro pedir.
