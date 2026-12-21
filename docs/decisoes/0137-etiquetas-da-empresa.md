# 0137 Etiquetas da empresa, criadas e cuidadas fora das tarefas

- **Data:** 21/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 21/12/2026, com as opções recomendadas nas perguntas A a F)
- **Tarefa:** correção achada no teste do marco do M12 (passo 1.6 do plano de teste)

## Contexto

No teste do marco do M12, para dar uma etiqueta a um documento da base de conhecimento, o Sandro precisou abrir uma
tarefa, tocar em "Editar" no cartão Planejamento e criar a etiqueta ali, porque a tela da base dizia "A empresa ainda
não tem etiquetas. Crie em Tarefas e volte aqui". Ele achou confuso: a etiqueta é da empresa e vale em várias partes do
sistema, não só nas tarefas.

## O que encontrei no código (21/12/2026)

- A tabela `etiquetas` (migração 0019) já é da empresa toda, com nome único e cor. Ela é usada por seis ligações:
  tarefas (`etiquetas_de_tarefa`), contatos, itens do catálogo, mídias comerciais, documentos da base e as etiquetas
  que cada agente lê na base (`etiquetas_de_conhecimento_do_agente`). As rotinas e os filtros de contatos também
  filtram por etiqueta.
- As rotas `/etiquetas` moram em `nucleo/src/tarefas/rotas.ts` e pedem a permissão de **tarefas**: ver a lista pede
  "ver tarefas", criar pede "editar tarefas" e apagar pede "excluir tarefas" com alcance total. Quem não vê tarefas não
  consegue nem listar as etiquetas na base de conhecimento, no catálogo ou nos contatos.
- O botão "Nova etiqueta" só existe no cartão Planejamento da tarefa. As outras telas só escolhem das que já existem.
- Não há como renomear, trocar a cor ou juntar duas etiquetas repetidas. Apagar existe só pela rota, sem tela.
- O contrato `Etiqueta` está em `contratos/src/tarefas/prazos.ts`, com a descrição "Etiqueta da empresa, para marcar
  tarefas".

## Decisão proposta

1. **Um módulo próprio, `etiquetas`.** As rotas saem de `tarefas/` para `nucleo/src/etiquetas/`, e o contrato vai para
   `contratos/src/etiquetas.ts` (com a descrição "Etiqueta da empresa, usada em tarefas, contatos, catálogo, mídias e
   base de conhecimento"). O que importa `Etiqueta` de `tarefas/prazos.ts` passa a importar do lugar novo.
2. **Quem pode o quê (pergunta A).** Sem um módulo novo no quadro de permissões, para não criar mais uma caixa que o
   administrador precisa lembrar de marcar:
   - **ver a lista:** quem vê pelo menos um dos módulos que usam etiqueta (tarefas, contatos, vendas, catálogo ou base
     de conhecimento);
   - **criar:** quem edita pelo menos um desses módulos;
   - **renomear, trocar a cor, juntar e apagar:** só o administrador, porque mexe em todos os módulos de uma vez.
3. **"Nova etiqueta" em toda escolha de etiqueta (pergunta B).** Um componente só, `EscolhaDeEtiquetas`, usado nas
   tarefas, nos contatos, no catálogo, nas mídias, nos documentos da base e na página do agente. Ele ganha o botão
   "Nova etiqueta", que abre um campo de nome e a escolha entre 8 cores; a etiqueta nova já fica marcada. Sai o
   `window.prompt` do Planejamento. A frase "Crie em Tarefas e volte aqui" vira "A empresa ainda não tem etiquetas.
   Crie a primeira aqui."
4. **A página Etiquetas (pergunta C).** No menu do administrador, ao lado de "Dados da empresa", a página `/etiquetas`:
   a lista com o nome, a cor e onde cada uma é usada ("12 tarefas, 3 contatos, 2 documentos, 1 agente"), e para cada
   uma Renomear, Trocar a cor, Juntar com outra e Apagar.
   - **Juntar (pergunta D):** passa todas as ligações da etiqueta escolhida para a outra (sem repetir onde as duas já
     estavam) e apaga a escolhida, numa transação. Rotinas que filtram pela etiqueta apagada passam a filtrar pela que
     ficou.
   - **Apagar:** com a etiqueta em uso, a tela mostra onde está e pede confirmação; as ligações somem junto (como hoje).
     Uma rotina que filtra por ela fica sem o filtro e ganha um aviso para o responsável pela rotina (regra 13).
5. **Auditoria (regra 11).** `etiqueta.criou` (já existe), `etiqueta.mudou` (nome ou cor, com o antes e o depois),
   `etiqueta.juntou` (as duas) e `etiqueta.excluiu` (já existe, agora com onde era usada).
6. **Agentes (regra 12, pergunta E).** As ferramentas que já recebem etiqueta continuam iguais. Entra só
   `listar_etiquetas` (leitura), para o agente descobrir o id pelo nome. Criar, renomear, juntar e apagar ficam fora
   das ferramentas: são tarefas de organização da empresa, feitas pela pessoa.
7. **Banco (pergunta F).** Nenhuma tabela nova. Uma migração só troca a descrição da tabela `etiquetas` ("Etiquetas da
   empresa, para marcar tarefas" vira a descrição nova). Juntar e contar onde é usada são consultas nas seis ligações,
   que já isolam as empresas.

## Perguntas para o Sandro

- **A. Permissões:** (recomendada) como no item 2, sem caixa nova no quadro. Ou um módulo "Etiquetas" no quadro de
  permissões, com ver, criar e editar, que o administrador libera por perfil.
- **B. Criar em qualquer tela:** (recomendada) sim, em toda escolha de etiqueta. Ou só na página Etiquetas, com um
  link nas telas.
- **C. Onde fica a página:** (recomendada) no menu do administrador, ao lado de "Dados da empresa". Ou dentro de
  "Dados da empresa", como uma seção.
- **D. Juntar:** (recomendada) sim, já nesta tarefa, porque etiqueta repetida ("cliente" e "Clientes") aparece rápido
  quando várias telas criam. Ou depois.
- **E. Agentes:** (recomendada) só `listar_etiquetas`. Ou também `criar_etiqueta`, para o agente criar uma ao
  organizar documentos ou contatos.
- **F. Banco:** (recomendada) sem tabela nova, só a descrição. Nenhuma mudança no isolamento entre empresas.

## Testes

- Permissões: quem só vê contatos lista as etiquetas; quem só edita o catálogo cria; o funcionário não renomeia, não
  junta e não apaga; o administrador faz tudo.
- Juntar: as ligações das seis tabelas passam para a etiqueta que fica, sem repetir, e a rotina que filtrava passa a
  filtrar pela que ficou; tudo ou nada.
- Apagar em uso: as ligações somem, a rotina perde o filtro e o responsável recebe o aviso.
- Isolamento: uma empresa não vê, não junta e não apaga etiqueta de outra (teste de vazamento).
- Telas: criar uma etiqueta na base de conhecimento sem nunca abrir Tarefas, com um funcionário que não vê tarefas; a
  página Etiquetas renomeia, junta e apaga com a confirmação.

## Como ficou na codificação (21/12/2026)

- Rotas em `nucleo/src/etiquetas/`: `GET /etiquetas`, `POST /etiquetas`, `GET /etiquetas/uso`, `POST /etiquetas/:id`
  (renomear e trocar a cor; o projeto não usa PATCH), `POST /etiquetas/:id/juntar` e `DELETE /etiquetas/:id`. O
  verificador ganhou `exigirEmAlgum(modulos, acao)`, que passa se a pessoa pode a ação em pelo menos um dos módulos.
- Juntar e apagar também cuidam das visões salvas (tarefas e contatos), que guardam ids de etiqueta no filtro: juntar
  troca o id, apagar tira (e some com o filtro de etiqueta se era o único).
- O aviso da rotina que perdeu o filtro é um tipo novo, `rotina_sem_etiqueta` (migração 0138, com a descrição nova da
  tabela). Se o dono da rotina não estiver mais ativo, o aviso vai para quem apagou.
- As telas dividem a mesma lista de etiquetas (`telas/src/componentes/NovaEtiqueta.tsx`): a criada numa tela aparece
  nas outras sem recarregar. O `window.prompt` do Planejamento saiu.
- Mídias comerciais não têm escolha de etiqueta na tela hoje, então o "Nova etiqueta" entrou em tarefas, contatos,
  catálogo, documentos da base e página do agente.
