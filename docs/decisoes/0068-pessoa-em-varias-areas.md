# 0068 Pessoa em mais de uma área, com o papel em cada uma

- **Data:** 02/12/2026
- **Situação:** proposta (decisões do Sandro no chat em 02/12/2026: "permitir escolher área por área" e "Não pode ter limite"; muda o contrato das permissões, então o merge espera o ok escrito dele)
- **Tarefa:** ajuste da M1-10, cartão #287 (segue a [decisão 0067](0067-permissoes-da-pessoa-e-troca-de-perfil.md))

## Contexto

A equipe de uma pessoa era a área do vínculo (`vinculos.area`): uma só por empresa. O Sandro lembrou que, em empresa pequena, a mesma pessoa costuma atender, vender e cuidar do financeiro. Com uma área só, para ela trabalhar nas três, o administrador acabava dando "Tudo" em vários módulos, e isso libera mais do que devia.

## Decisão

1. **Várias áreas, sem limite.** A tabela nova `areas_do_vinculo` guarda as áreas de cada pessoa e o papel em cada uma: `gestor` ou `membro`. O Sandro pediu que não houvesse limite, porque uma empresa muito pequena pode ter muitas áreas.
2. **Perfil:** "Administrador", que continua sem área e pode tudo, ou "Por área".
3. **O papel conta área por área.** Na área em que é gestora, a pessoa vale como o gestor de antes. Na área em que é membro, vale como o funcionário de antes. Sem área nenhuma, vale como funcionário.
4. **Como o cálculo junta os papéis** (`padraoDoPerfil`, em `nucleo/src/permissoes/calcular.ts`): em cada ação, fica o maior alcance que os papéis dão. Quando esse alcance é "equipe", ele cobre só as áreas do papel que o deu (`areasDaEquipe`). Exemplo: a gestora do comercial que é membro do financeiro vê as tarefas da equipe do comercial e só as próprias no financeiro. Um ajuste manual em "equipe" vale para todas as áreas da pessoa.
5. **O filtro "equipe" passa a ter uma lista de áreas** (`Filtro.areas`) em todos os módulos que filtram pela equipe: pessoas, tarefas (e anexos), contatos, conversas, agenda, rotinas, agentes, busca, avisos e ferramentas dos agentes internos. Quem recebe os avisos de um número com área é quem está naquela área. O gestor que recebe a conversa escalada é quem é gestor daquela área.
6. **Contrato:** `PermissaoNoModulo` ganha o campo opcional `areasDaEquipe`. `GET /empresa/pessoas`, `GET /empresa/pessoas/:id/permissoes` e `GET /empresa/minhas-permissoes` trazem `areas`. `PUT /empresa/pessoas/:id/perfil` passa a receber `{ administrador, areas: [{ area, papel }] }`. Essa rota entrou na 0067, no mesmo dia, e ainda não estava na produção.
7. **Resumo no vínculo:** `vinculos.perfil` e `vinculos.area` continuam e são mantidos pelo banco. O perfil fica "gestor_area" quando a pessoa é gestora de alguma área, e a área do resumo é a primeira (as de gestora antes). O convite continua com uma área só: o gatilho `areas_do_vinculo_pelo_vinculo` transforma essa área na lista. Assim, o que só lia as duas colunas (o menu, o seletor de empresas, o convite) segue funcionando.
8. **Segurança:** o app só lê `areas_do_vinculo`, isolada por empresa. Mudar a lista é só pela função `trocar_perfil_e_areas()`, que confere as mesmas regras da 0067: só o administrador, ninguém o próprio perfil, nunca sem administrador. A troca vai para a auditoria (`vinculo.mudou_perfil`, com as áreas de antes e de depois). A função antiga, de uma área só, continua no banco para a versão anterior da API poder rodar sobre ele; sai numa migração futura.
9. **Tela:** no bloco "Equipe e perfil", o perfil é Administrador ou "Por área". Cada área aparece numa linha, com os botões Gestor e Membro e "Remover". "Adicionar área" mostra as áreas que já existem ou deixa digitar uma nova. Na tela de permissões, a explicação de "Da equipe" mostra quais áreas ela cobre naquela ação.

## O que fica de fora

- **Convite com várias áreas:** o convite continua com uma área. As outras se acrescentam depois, na tela da pessoa.
