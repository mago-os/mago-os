# Decisões do banco

Escrito à mão. Explica o porquê das escolhas importantes do banco de dados. O que o banco tem (tabelas e colunas) está em [README.md](README.md), gerado sozinho. Uma decisão nova entra como seção nova, com data; uma decisão trocada fica marcada como substituída, sem apagar.

## 1. Isolamento por empresa dentro do próprio banco (16/11/2026, M0-05)

**Decisão:** o isolamento entre empresas é feito pelo PostgreSQL (Row Level Security), não só pelo código da API.

**Por quê:** se um dia uma consulta esquecer o filtro da empresa, o banco continua escondendo os dados das outras. Um erro de código não vira vazamento.

**Como funciona:**

1. A API se conecta com o papel `mago_app`. Ele não é dono de nenhuma tabela, não é superusuário e não pode ignorar o Row Level Security (`NOBYPASSRLS`).
2. Cada pedido roda numa transação que começa informando a empresa ativa: `set_config('mago.empresa_id', '<id>', true)`. No código, isso é a função `comEmpresa` (`nucleo/src/empresa.ts`). O `true` faz a informação valer só até o fim da transação, então a conexão volta limpa para o pool.
3. A função `empresa_ativa()` devolve a empresa informada, ou nulo.
4. Toda tabela tem `ENABLE` e `FORCE ROW LEVEL SECURITY` e uma política que compara `empresa_id` com `empresa_ativa()`. Sem empresa informada, nenhuma linha aparece.

**Descartado:**

- *Um banco ou um esquema por empresa:* isola mais, mas multiplica migrações, backups e conexões. Fica como opção para um cliente grande que exija, na parte fechada (mago-os-cloud).
- *Só filtrar no código:* um esquecimento vira vazamento.

## 2. Dois papéis: dono e API (16/11/2026, M0-05)

- `mago` (dono): cria e altera as tabelas. Usado só pelas migrações, pelos dados falsos e pela manutenção.
- `mago_app` (API): só lê e grava dados, sempre sujeito ao isolamento. Não cria tabelas no esquema `public`.

O papel `mago_app` é criado pela migração 0001 se ainda não existir; a senha dele em teste e produção é definida fora das migrações, a partir do Infisical (M0-08 e M0-10). No ambiente local não há senha, porque o banco só aceita conexões do próprio computador.

## 3. Tabela de empresas sem coluna empresa_id (16/11/2026, M0-05)

A tabela `empresas` é a única sem `empresa_id`: a política dela compara o próprio `id` com a empresa ativa. A API pode ver e alterar só a própria empresa; criar e apagar empresas fica com o dono do banco até o M1-02 definir como a plataforma faz isso.

## 4. Marcas de cada coluna (16/11/2026, M0-05)

Toda coluna tem descrição em português (`COMMENT ON COLUMN`), começando por uma marca:

| Marca | Quando usar |
| --- | --- |
| `[empresa]` | Dado de negócio da empresa, que não identifica uma pessoa (nome da empresa, valor de um contrato) |
| `[pessoal]` | Dado que identifica ou pode identificar uma pessoa (nome, e-mail, telefone, IP) |
| `[sensivel]` | Dado pessoal sensível da LGPD, art. 5º, II (saúde, religião, biometria, origem racial, opinião política...) |
| `[sistema]` | Controle técnico, sem dado de negócio (identificadores, datas de criação) |

Toda tabela também tem descrição (`COMMENT ON TABLE`). Um teste barra tabela ou coluna sem descrição ou sem marca. Na dúvida entre `[empresa]` e `[pessoal]`, use `[pessoal]`. As marcas alimentam a documentação gerada e, mais tarde, os pedidos de dados e exclusão da LGPD.

## 5. Identificadores em UUID v7 (16/11/2026, M0-05)

Chaves primárias são `uuid` com `uuidv7()`, nativo do PostgreSQL 18. São difíceis de adivinhar (não dá para "chutar" o próximo número) e, por serem em ordem de criação, não prejudicam os índices como o UUID v4.

## 6. Migrações em SQL puro, sempre com volta (16/11/2026, M0-05)

Ferramenta: node-pg-migrate, com arquivos `.sql` numerados em `nucleo/migracoes`, cada um com `-- Up Migration` e `-- Down Migration`. SQL puro deixa as políticas de isolamento e as descrições legíveis, sem tradução. Cada execução roda numa transação só: se uma migração falhar, nada fica pela metade. O controle de quais já rodaram fica no esquema `mago_controle`, fora do `public`. Um teste sobe todas, volta todas e sobe de novo.

## 7. Fila no esquema pgboss (16/11/2026, M0-05)

O pg-boss guarda a fila no esquema `pgboss`, criado pela migração 0001 com o `mago_app` como dono. A fila não tem dados de empresa por enquanto; quando um trabalho levar dados de uma empresa, ele leva o `empresa_id` e o trabalho roda dentro de `comEmpresa`.

## 8. Pessoas em várias empresas e a pessoa do pedido (17/11/2026, M1-02)

**Decisão:** além da empresa ativa, a API informa ao banco a pessoa do pedido (`set_config('mago.pessoa_id', '<id>', true)`, função `pessoa_ativa()`). No código, isso é `comPessoa` (`nucleo/src/empresa.ts`); trabalhos do próprio sistema continuam com `comEmpresa`, sem pessoa.

**Como funciona:**

1. `pessoas` e `papeis_plataforma` não têm `empresa_id`: uma pessoa vale para o sistema inteiro (um e-mail, um login) e a ligação com cada empresa fica em `vinculos`, que tem `empresa_id` como as outras tabelas. A lista de tabelas sem `empresa_id` é fechada no teste `regras-do-banco` e só cresce com aprovação do Sandro.
2. Com uma pessoa no pedido, `empresa_ativa()` só devolve a empresa se a pessoa tiver vínculo **ativo** nela, a pessoa estiver ativa e a empresa não estiver suspensa. Se o código errar a empresa, ou se a pessoa tiver sido desligada no meio do caminho, o banco não mostra nada daquela empresa. A função roda como dono do banco (`SECURITY DEFINER`, com `search_path` fixo) para poder olhar vínculos sem cair nas políticas que dependem dela.
3. O que cada pessoa vê:
   - `pessoas`: ela mesma e quem tem vínculo com a empresa ativa.
   - `vinculos`: os da empresa ativa e os dela mesma (para saber em que empresas está).
   - `empresas`: a ativa e aquelas onde ela tem vínculo ativo (é o que permite escolher a empresa).
   - `papeis_plataforma`: só o próprio papel. Uma empresa nunca vê quem são os donos da plataforma.
4. Ser Dono da plataforma **não** abre os dados de nenhuma empresa: o Sandro vê os dados de uma empresa porque tem vínculo nela, como qualquer pessoa. Entrar numa empresa para dar suporte fica para a Fase 2, com registro na auditoria.
5. Nesta tarefa a API só lê pessoas, vínculos e papéis. Criar e alterar chega com o login (M1-03) e os convites (M1-07). Até lá, só o dono do banco grava, pelo comando `pnpm plataforma:iniciar`, que cria o Dono da plataforma e uma empresa onde ele é administrador, e pode rodar de novo para cada empresa nova. Nome e e-mail reais entram só pelo comando, nunca no código.

**Descartado:**

- *Copiar a pessoa em cada empresa (uma linha por empresa):* o mesmo login viraria vários cadastros, com senha e 2FA separados.
- *Confiar só no código para conferir o vínculo:* um esquecimento abriria a empresa errada. O banco confere de novo.
- *Dono da plataforma enxergar todas as empresas:* abriria dados de clientes sem registro nem motivo.

## 9. Esquema do login e o papel mago_acesso (17/11/2026, M1-03)

**Decisão:** senhas, sessões, links de uso único, limites por minuto e travas ficam no esquema `acesso`, fora do isolamento por empresa, e só o papel `mago_acesso` (usado pelo Better Auth) mexe nele. Detalhes na [decisão 0009](../decisoes/0009-login-com-better-auth.md).

**Como funciona:**

1. `mago_acesso` não é dono, não é superusuário e não ignora o Row Level Security. Ele lê todas as pessoas (o login precisa achar a pessoa pelo e-mail antes de saber quem ela é) e altera só nome, foto, e-mail verificado e data de alteração. Não cria nem apaga pessoas, e não vê empresas nem vínculos.
2. `mago_app` (a API das empresas) não tem acesso ao esquema `acesso`: nenhum pedido de empresa consegue ler senha ou sessão.
3. A empresa ativa de uma sessão nova vem de `acesso.empresa_inicial(pessoa)`, que roda como dono e devolve só o identificador da única empresa onde a pessoa tem vínculo ativo (ou nulo se houver várias).
4. A documentação gerada e o teste de descrições e marcas passam a cobrir também o esquema `acesso` (tabelas aparecem como `acesso.nome`). As regras de `empresa_id` e Row Level Security continuam valendo só para o esquema `public`; um teste próprio confere a separação entre os dois papéis.

## 10. Segundo fator na sessão (17/11/2026, M1-05)

**Decisão:** cada sessão guarda quando passou pelo segundo fator (`acesso.sessoes.dois_fatores_em`), e a API só libera os dados para quem precisa de 2FA depois disso. Detalhes na [decisão 0011](../decisoes/0011-dois-fatores.md).

- `acesso.dois_fatores` (segredo do app e códigos de recuperação, criptografados) e `acesso.passkeys` (só a chave pública) ficam no esquema do login, como as senhas.
- `pessoas.dois_fatores_ativo` marca quem ativou o app; `empresas.exigir_dois_fatores` marca a empresa que exige de todos. O papel `mago_acesso` altera só a primeira.
- Quem tem o 2FA obrigatório vem de `acesso.dois_fatores_obrigatorio(pessoa)`, que roda como dono e devolve só sim ou não: o login continua sem enxergar empresas nem vínculos. Do mesmo jeito, `acesso.exige_passkey(pessoa)` diz se só a passkey vale.
- O piso da plataforma fica em `acesso.regras_da_plataforma` (uma linha só, decidida pelo Dono); as empresas só apertam (`exigir_dois_fatores`, `exigir_passkey`). Cada sessão guarda também o método do segundo fator (`dois_fatores_metodo`).

## 11. Permissões por cima do isolamento (17/11/2026, M1-06)

**Decisão:** as permissões (perfil, ajustes e dados sensíveis) são calculadas e conferidas no núcleo, numa verificação central; o banco continua cuidando do isolamento entre empresas. Detalhes na [decisão 0012](../decisoes/0012-permissoes.md).

- `ajustes_de_permissao` guarda os ajustes que o administrador faz para cada pessoa, por módulo e ação, isolada por empresa como as outras tabelas. Quem pode mudar (o administrador, por padrão) é conferido pelo núcleo.
- `vinculos.area` passa a valer também para o funcionário (a equipe dele); o administrador nunca tem área.

## 12. Aparelhos e avisos (17/11/2026, M1-08)

**Decisão:** o login reconhece cada aparelho por uma etiqueta guardada num cookie, e o banco guarda só a impressão digital dela (`acesso.aparelhos`). Cada sessão aponta para o aparelho e registra o último uso; acessos por aparelho novo viram avisos (`acesso.avisos`). Tudo no esquema `acesso`, só com o papel `mago_acesso`. Detalhes na [decisão 0013](../decisoes/0013-sessoes-e-aparelhos.md).

## 13. Esquema da auditoria (17/11/2026, M1-09)

**Decisão:** os eventos de auditoria ficam no esquema `auditoria`, que só acrescenta. Detalhes na [decisão 0014](../decisoes/0014-auditoria.md).

- `auditoria.eventos` (uma corrente por empresa, mais a da plataforma) e `auditoria.correntes` (a ponta de cada uma). Ninguém escreve direto: só as funções `auditoria.reservar` e `auditoria.gravar`, que rodam como dono e mantêm a ordem.
- Um gatilho barra alteração e exclusão até para o dono; a única mudança aceita é marcar `copiado_em` (cópia travada no Backblaze), uma vez.
- A API das empresas lê só os eventos da empresa ativa (Row Level Security); a corrente da plataforma não aparece para nenhuma empresa.
- A documentação gerada e o teste de descrições e marcas cobrem também o esquema `auditoria`.

## 14. Regras e papéis pelo app (17/11/2026, M1-10)

O login (`mago_acesso`) não lê papéis nem as regras da plataforma direto. As telas usam funções que rodam como dono e conferem quem pede: `acesso.e_dono_da_plataforma`, `acesso.regras_da_plataforma_para` e `acesso.mudar_regras_da_plataforma` (só o Dono). A pessoa também passa a mudar idioma e fuso do próprio perfil. A segurança da empresa (`exigir_dois_fatores`, `exigir_passkey`) é mudada pela API das empresas, só com a permissão `seguranca.editar` (padrão: o administrador).

## 15. Convites e desligamento (17/11/2026, M1-07)

- `acesso.convites` guarda os convites (só a impressão digital do código, validade de 7 dias, uso único). Só o login (`mago_acesso`) lê e grava.
- A API das empresas não grava direto em pessoas e vínculos: `convidar`, `cancelar_convite` e `desligar_vinculo` rodam como dono e só agem na empresa ativa do pedido. Quem pode chamar cada uma é conferido pelo núcleo (`pessoas.criar` e `pessoas.excluir`).
- `desligar_vinculo` recusa desligar a si mesmo e o último administrador ativo, e devolve se a pessoa ainda tem outra empresa (para o núcleo decidir entre apagar as sessões e só tirar a empresa delas).
- Aceitar passa por `acesso.abrir_convite`, `acesso.aceitar_convite` e `acesso.pessoa_do_convite`, que conferem código, validade e pessoa. Ver [decisão 0015](../decisoes/0015-convites.md).

## 16. Conta com CNPJ ou CPF e convite para criar empresa (17/11/2026, M1-11)

- `empresas` ganha `tipo` (pj ou pf), `documento` (sem pontuação; várias contas, uma por marca, podem ter o mesmo documento desde a migração 0012), `nome_legal`, `fuso_horario`, `idioma` e `telefone`. As contas antigas ficam sem documento; uma regra garante que tipo e documento andam juntos e com o tamanho certo.
- `acesso.convites_de_empresa` guarda os convites do Dono (só a impressão digital do código). Só o login (`mago_acesso`) lê e grava.
- Funções que rodam como dono: `acesso.empresas_da_plataforma` (lista só o cadastro, só para o Dono), `acesso.abrir_convite_de_empresa`, `acesso.pessoa_do_convite_de_empresa` (cria a pessoa se ainda não existe) e `acesso.criar_empresa_pelo_convite` (cria a conta e o vínculo de administrador, só para o e-mail do convite). Ver [decisão 0016](../decisoes/0016-convite-para-criar-empresa.md).

## 17. Tarefas e comentários (18/11/2026, M2-01)

- `tarefas` e `comentarios_de_tarefa` seguem o contrato de `contratos/src/tarefas/tarefa.ts`, com `empresa_id`, RLS forçado e a política de `empresa_ativa()`.
- Responsável, quem criou, quem pegou (a trava da M2-02) e quem entregou o resultado são uma pessoa ou um agente: duas colunas para cada um, no máximo uma preenchida (as duas vazias, nos autores, quer dizer o sistema). A pessoa precisa ter vínculo na mesma empresa (chave composta com `vinculos`), então não dá para pôr alguém de outra empresa numa tarefa nem por erro do código. A referência para `agentes` entra na M2-03.
- As regras do contrato estão também no banco: tarefa encerrada (concluída ou cancelada) tem data, resultado só em tarefa concluída e sempre com quem entregou, trava só em andamento ou precisando de ajuda.
- Comentários só se acrescentam: a API (`mago_app`) não tem UPDATE nem DELETE neles. Saem junto só quando a tarefa é excluída.

## 18. Agentes (18/11/2026, M2-03)

- `agentes` segue o contrato de `contratos/src/agentes/agente.ts`, com `empresa_id`, RLS forçado e a política de `empresa_ativa()`. A pessoa responsável precisa ter vínculo na mesma empresa (chave composta com `vinculos`).
- Agente não se apaga (a API não tem DELETE): desliga-se, com data. Dois agentes vivos da mesma empresa não podem ter o mesmo nome.
- As colunas de agente de `tarefas` e `comentarios_de_tarefa` passam a apontar para `agentes` da mesma empresa (chave composta), então uma tarefa nunca fica com um agente de outra empresa.

## 19. Tempo real pelo próprio banco (18/11/2026, M2-06)

- A função `avisar_mudanca()` e os gatilhos em `tarefas`, `comentarios_de_tarefa` e `agentes` mandam um aviso no canal `mago_mudancas` (LISTEN/NOTIFY) a cada mudança. O aviso leva só a empresa, o tipo (tarefa ou agente), o id e a operação: nada de título, texto ou nome.
- Cada cópia da API escuta o canal com uma conexão própria e repassa o aviso só às telas da mesma empresa. A tela busca de novo pela rota normal, então a permissão continua valendo. Funciona com mais de uma cópia e na troca azul e verde.

## 20. Chaves, limites e avisos dos agentes (18/11/2026, M2-04)

- `chaves_de_agente` guarda só o começo da chave (único) e o resumo SHA-256 da chave inteira, nunca a chave. A API não apaga chaves: revoga. Ver [decisão 0017](../decisoes/0017-chave-do-agente.md).
- Antes de saber a empresa, o pedido do agente acha a chave pelo começo com `reconhecer_chave` (dono): devolve uma linha só, com o começo exato. A conferência do resumo é feita na API, em tempo constante.
- `contadores_de_agente`: pedidos por minuto (por chave) e leituras por hora (por agente), no banco, para valer com várias cópias da API. `limpar_contadores_de_agente` apaga os com mais de 2 horas.
- `avisos`: avisos para uma pessoa dentro do Mago OS, só para quem tem vínculo na empresa, com link sempre interno.
- `agentes_sem_sinal` (dono): para a verificação a cada minuto, devolve só os ids dos agentes com tarefa pegada e sem sinal; o trabalho em cada empresa roda com a empresa dela.

## 21. Espaços e projetos (19/11/2026, M3-01)

- `espacos`, `projetos` e `membros_de_projeto` seguem o contrato de `contratos/src/projetos/projeto.ts`, com `empresa_id`, RLS forçado e a política de `empresa_ativa()`. Espaço não se apaga (a API não tem DELETE): arquiva-se.
- O diretor fica no próprio projeto e é sempre uma pessoa com vínculo na mesma empresa; o gerente é uma pessoa ou um agente da mesma empresa, ou ninguém (chaves compostas). O banco recusa o diretor como gerente, e "o gerente recebe as tarefas sem responsável" sem gerente.
- `membros_de_projeto` guarda só os membros comuns (pessoa ou agente, sem repetir). A função `membro_do_projeto(projeto, pessoa)` diz se a pessoa é diretora, gerente ou membro, e roda com a permissão de quem chama, então o RLS continua valendo.
- A tarefa ganha `projeto_id`, opcional ("Sem projeto"), sempre de um projeto da mesma empresa. Projeto com tarefas não se exclui: arquiva-se.
- Os gatilhos do tempo real (seção 19) passam a avisar também espaços, projetos e membros, com o tipo "projeto".

## 22. Listas, status do projeto, subtarefas e checklist (19/11/2026, M3-02)

- `listas`, `status_de_projeto` e `itens_de_checklist` seguem os contratos de `contratos/src/projetos/lista.ts` e `contratos/src/tarefas/checklist.ts`, com `empresa_id`, RLS forçado e a política de `empresa_ativa()`.
- Cada status do projeto pertence a um dos cinco tipos fixos, que continua em `tarefas.status`. O tipo não muda depois de criado (a API só atualiza nome, cor e ordem), e a chave composta `(empresa_id, projeto_id, status_do_projeto_id, status)` garante que a tarefa está sempre num status do mesmo tipo.
- O gatilho `acertar_tarefa`, antes de gravar a tarefa, escolhe a primeira lista do projeto e o primeiro status do tipo quando faltam ou não servem. Assim nenhum caminho (tela, MCP, agente sem sinal, desligamento) precisa lembrar disso. Tarefa de projeto sempre tem lista e status; sem projeto, nenhum dos dois (regra conferida pelo banco).
- Subtarefa: um nível só e sempre no projeto e na lista da mãe (gatilho `acertar_tarefa`). Quando a mãe muda de projeto ou de lista, o gatilho `levar_subtarefas` leva as subtarefas junto. Excluir a mãe exclui as subtarefas.
- Projetos que já existiam ganharam a lista "Geral" e os cinco status padrão na própria migração.
- Os gatilhos do tempo real avisam listas e status como "projeto" e o checklist como "tarefa".

## 23. Prioridade, prazo, etiquetas e recorrência (19/11/2026, M3-03)

- O prazo é guardado como dia (`prazo_dia`), hora opcional (`prazo_hora`) e o fuso em que foi marcado (`prazo_fuso`). O gatilho `calcular_prazo` calcula `prazo_em` no próprio banco, no fuso do prazo (sem hora, 23:59), então a mudança de horário de verão de cada lugar já entra na conta. `prazo_em` serve para ordenar e para os avisos de prazo (M3-06).
- `etiquetas` (nome único na empresa, sem diferença de maiúsculas) e `etiquetas_de_tarefa` têm `empresa_id`, RLS forçado e a política de `empresa_ativa()`, com chaves compostas: a tarefa só recebe etiqueta da própria empresa.
- A regra da recorrência fica na tarefa (`recorrencia`, jsonb conferido pelo contrato na API). Ao concluir, a próxima nasce com `recorrente_de_id` apontando para a anterior; o índice único em `recorrente_de_id` garante uma próxima só, mesmo com conclusão repetida ou dois pedidos ao mesmo tempo. Apagar a anterior só limpa a referência (`ON DELETE SET NULL` só nessa coluna).
- O banco confere: prazo completo (dia, fuso e momento juntos; hora só com dia), recorrência só com prazo e início antes do prazo.

## 24. Visões salvas (19/11/2026, M3-04)

- `visoes_salvas` é pessoal (decisão 9 do Sandro): além do isolamento por empresa, a política usa `pessoa_ativa()`, então o próprio banco só mostra e só deixa mexer nas visões de quem está pedindo. A pessoa precisa ter vínculo com a empresa (chave composta com `vinculos`), e a visão some se o vínculo for apagado.
- Os filtros ficam em jsonb, conferidos pelo contrato `FiltroDeTarefas` na API. O "hoje" e o calendário usam o fuso da pessoa.

## 25. Linha do tempo: notas internas, menções e acontecimentos (19/11/2026, M3-05)

- `comentarios_de_tarefa` ganha o tipo (comentário ou nota interna). A nota interna só vai para pessoas: a API não a entrega aos agentes pelo MCP (decisão 10 do Sandro). Editar e apagar passam a existir, mas a API só muda o texto e as datas de edição e exclusão (permissão por coluna); apagado fica sem texto, no mesmo lugar.
- `mencoes_de_comentario` guarda quem foi mencionado (pessoa ou agente da mesma empresa, por chave composta). O agente mencionado num comentário (não nota) passa a ver aquela tarefa e a poder comentar nela, sem poder pegá-la nem mudá-la. A menção a uma pessoa não abre a tarefa para quem não a vê.
- `acontecimentos_de_tarefa` guarda o que aconteceu (status, responsável, prazo, prioridade, projeto, lista, entrega, pegou, soltou), com ids e valores fixos, só acrescentando. É gravado junto com a auditoria, mas é da tarefa: quem vê a tarefa vê a linha do tempo, sem precisar ver a auditoria.

## 26. Notificações (19/11/2026, M3-06)

- `avisos` (da M2-04) passa a valer para as tarefas: novos tipos, a tarefa do aviso (some junto com ela) e `push_pendente`. Aviso novo avisa só as telas da própria pessoa pelo tempo real (tipo "aviso").
- `seguidores_de_tarefa`: quem cria, o responsável e quem é mencionado seguem sozinhos; dá para seguir e deixar de seguir.
- `assinaturas_de_push`: uma por aparelho do login, com as chaves do navegador marcadas como sensíveis. O push só sai para aparelho com sessão aberta (`aparelho_conectado`, dono, porque a API não lê `acesso.sessoes`); assinatura que o serviço diz não existir mais é apagada.
- `preferencias_de_notificacao`: o que chega por onde e o horário de silêncio. No silêncio, o push espera; o sino recebe na hora.
- Verificação a cada minuto (pg-boss): `empresas_com_prazo_para_avisar` e `empresas_com_push_pendente` (dono, só ids) acham o trabalho; cada empresa roda com a empresa dela. `tarefas.avisou_prazo_hoje_em` e `avisou_prazo_vencido_em` garantem um aviso por prazo; mudar o prazo apaga as marcas.
- O aviso de tarefa só vai, e só aparece no sino, para quem vê a tarefa, pela permissão real da pessoa (perfil, ajustes e alcance, a mesma consulta das rotas). Seguir não dá acesso, e quem não vê não vira seguidor. O texto do push é genérico, sem dado da tarefa.
- O envio do push marca os avisos numa transação curta (por pessoa, fora do silêncio dela) e chama o serviço de push fora da transação: o banco não fica preso esperando a internet, e um erro no meio não manda o mesmo push duas vezes.

## 27. Central de prioridades (19/11/2026, M3-07)

- A central é calculada na hora a partir das tarefas, menções e avisos, sem tabela própria. `estados_de_prioridade` guarda só o que a pessoa fez com cada item (adiou até um momento, ou resolveu), e é pessoal: a política usa `empresa_ativa()` e `pessoa_ativa()`, como as visões salvas.
- A chave do item muda quando a situação muda: a tarefa atrasada e a que vence hoje levam o prazo na chave (com prefixos diferentes, para o "vence hoje" resolvido não esconder a tarefa quando ela atrasar), e o "precisa de ajuda" leva o momento em que a tarefa entrou nesse status. Mudar o prazo ou pedir ajuda de novo traz o item de volta.
- Aviso lido (no sino ou na central) também avisa as telas da pessoa pelo tempo real (gatilho `avisos_lidos_avisam`), para o sino e a central ficarem iguais.

## 28. Anexos (20/11/2026, M3-08)

- `anexos` tem `empresa_id`, RLS forçado e a política de `empresa_ativa()`, com chaves compostas para a tarefa, o comentário (nova restrição única `comentarios_id_da_tarefa`), a pessoa e o agente da mesma empresa. O anexo some junto com a tarefa ou o comentário. A API só muda a situação, o caminho, a data da verificação e o achado do antivírus (permissão por coluna).
- O caminho no depósito é separado por empresa: `quarentena/<empresa>/<sorteado>` até o antivírus, `empresas/<empresa>/anexos/<anexo>` depois.
- `arquivos_para_apagar`: todo anexo que sai do banco, até em cascata, deixa o caminho ali (gatilho `anexos_deixam_arquivo`, dono), e a fila apaga do depósito. Assim nenhum arquivo fica perdido no bucket.
- `empresas_com_anexos_para_cuidar()` e `espaco_total_dos_anexos()` (dono, só ids e números) acham o trabalho da fila e o espaço total para o aviso de 5 GB.
- O aviso `anexo_bloqueado` entrou na lista de tipos de `avisos`. Anexo novo ou que mudou de situação avisa as telas da tarefa pelo tempo real.

## 29. Busca (20/11/2026, M3-09)

- As extensões `unaccent` e `pg_trgm`, do próprio PostgreSQL, e a função imutável `para_busca` (minúsculas e sem acento) permitem buscar sem acento e com erro de digitação ("bakup" acha "backup", por semelhança de palavras a partir de 0,4).
- Índices de trigramas em `para_busca` dos títulos e descrições das tarefas, do texto dos comentários e dos nomes de projetos, espaços, pessoas e agentes.
- Nenhuma tabela nova: a busca usa as tabelas de sempre, com o RLS e o mesmo alcance das listas.

## 30. Layouts de painéis (20/11/2026, M3-10)

- `layouts_de_tela` é pessoal, como as visões salvas: a política usa `empresa_ativa()` e `pessoa_ativa()`, e a pessoa precisa ter vínculo com a empresa (o layout some com o vínculo). Nome único por pessoa e aparelho, sem diferença de maiúsculas.
- A estrutura fica em jsonb (até cerca de 64 KB), conferida pelo contrato `EstruturaDoLayout` na API: só painéis declarados, e a divisão do dockview só pode citar esses painéis.
- `usado_em` marca o último aberto em cada aparelho, que abre sozinho da próxima vez.

## 31. Dados da empresa (20/11/2026, M3-11)

- Nenhuma mudança de estrutura: a tela muda as colunas que `empresas` já tinha (nome, tipo, documento, nome legal, fuso, idioma e telefone), pela política de sempre (só a empresa ativa). A troca é feita numa transação com a linha travada, e o documento continua único entre as contas.
- O fuso novo vale para os prazos e recorrências marcados depois: cada prazo guarda o fuso em que foi marcado (seção 23) e não muda de hora.

## 32. Contas de IA e cofre (20/11/2026, M4-01)

- O cofre usa envelope ([decisão 0021](../decisoes/0021-cofre-e-contas-de-ia.md)): `chaves_de_dados` guarda uma chave por empresa, cifrada pela chave mestra (que fica no Infisical, nunca no banco), com a versão da mestra para a troca. `contas_de_ia.chave_cifrada` é a chave do provedor cifrada com a chave da empresa. As duas colunas são `[sensivel]`, e nenhuma rota as devolve.
- O texto cifrado leva a empresa e a conta como dado autenticado: copiado para outra linha, ele não decifra.
- `modelos_de_conta_de_ia` repete a `empresa_id` para a política de sempre e para a chave estrangeira dos agentes. Os modelos chegam desligados.
- `agentes` ganha o modelo principal e o reserva como pares (conta, modelo) que apontam para um modelo da mesma empresa. Apagar a conta apaga os modelos, e a escolha do agente fica vazia (`ON DELETE SET NULL` só nas duas colunas do par).

## 33. Plano de assinatura nas contas de IA (20/11/2026, M4-10)

- `contas_de_ia.credencial` diz se a conta é por chave de API ou por assinatura ([decisão 0022](../decisoes/0022-assinatura-nas-contas-de-ia.md)). Uma regra no banco amarra o provedor ao tipo: `chatgpt` só por assinatura, `compativel_openai` só por chave, Anthropic pelos dois.
- A assinatura guarda o aceite do aviso dos termos (quem, quando e a versão) e não tem teto em dólar; a chave de API não tem aceite nem limite do plano. Quem aceitou precisa ter vínculo com a empresa.
- `limite_do_plano_ate` marca até quando o plano está sem uso (o provedor avisou que acabou).
- O texto cifrado aceita o arquivo de login do Codex (até 20 mil caracteres no pedido, com folga para caracteres de vários bytes).

## 34. Agentes internos, conversas e execuções (20/11/2026, M4-02)

- `agentes` ganha o tipo `interno`, o papel (coordenador ou especialista), a especialidade e a quem responde ([decisão 0023](../decisoes/0023-motor-dos-agentes-internos.md)). Uma regra no banco amarra o papel ao tipo, e índices garantem um coordenador e um especialista de cada área por empresa (fora os desligados).
- `conversas` e `mensagens_de_conversa` são de uma pessoa: a política usa `empresa_ativa()` e, quando há pessoa no pedido, `pessoa_ativa()`. O motor dos agentes roda como trabalho do sistema (sem pessoa) e responde em qualquer conversa da empresa. A mensagem repete a dona da conversa para a política não precisar de junção.
- `execucoes_de_agente` registra cada execução com quem pediu (vínculo na empresa), a origem e o modelo que rodou. A regra das horas (início e fim) bate com a situação.
- As empresas que já existiam ganharam o Coordenador e o Gerente de projetos na migração, pausados e com o administrador mais antigo como responsável; as novas ganham no primeiro uso, pelo núcleo.

## 35. Regras por ação e aprovações (21/11/2026, M4-03)

- `regras_de_agente` guarda só os ajustes ([decisão 0025](../decisoes/0025-regras-e-aprovacoes.md)): o padrão de cada ação vem do catálogo no código, e modo nulo quer dizer "vale o padrão". A linha também conta as aprovações seguidas sem edição, para a tela sugerir liberar aos 20. A chave é (agente, ação), e quem mudou precisa ter vínculo com a empresa.
- `aprovacoes` guarda o pedido com os parâmetros exatos e a conferência (SHA-256 do JSON canônico), conferida de novo antes de executar. Quem pediu é um vínculo na empresa. A regra da decisão bate com a situação (pendente sem decisão; vencida sem quem decidiu; recusada sempre com motivo), e o pedido vence 24 horas depois de criado.
- O app não apaga pedidos (`REVOKE DELETE`): eles ficam como histórico, como a auditoria. Apagar o agente apaga os pedidos dele.
- `aprovacoes_vencidas()` roda como dona do banco, de todas as empresas, e devolve só ids, para a verificação a cada minuto marcar e avisar (dentro de cada empresa, pela política de sempre).
- Os avisos ganham os tipos `aprovacao_pedida` e `aprovacao_decidida`.

## 36. Texto de outros e a tarefa atribuída ao agente (21/11/2026, M4-04)

- `execucoes_de_agente.leu_texto_de_outros` marca a execução que leu texto de outra pessoa (que não quem pediu) ou de um agente externo ([decisão 0026](../decisoes/0026-permissao-de-quem-pediu-e-alto-risco.md)); daí em diante, o que muda dados pede aprovação. A marca não volta atrás, e a delegação herda.
- `aprovacoes.por_texto_de_outros` diz que o pedido saiu por causa dessa marca; esses pedidos não mexem no contador da sugestão de liberar.
- `itens_de_checklist` ganha quem escreveu o texto (pessoa ou agente; os dois vazios, o sistema), trocado quando o texto muda. Os itens que já existiam ficaram com quem criou a tarefa, e a cópia da recorrente leva o autor junto.
- `execucoes_esquecidas()` só acorda as execuções na fila de agentes ativos: a tarefa atribuída a um agente que foi pausado antes de rodar espera ele voltar.

## 37. Instruções em camadas e skills (21/11/2026, M4-05)

- `versoes_de_instrucoes` guarda cada versão das camadas da empresa, de um projeto ou de um agente ([decisão 0027](../decisoes/0027-instrucoes-em-camadas-e-skills.md)); a mais nova vale. A camada diz qual alvo pode ter (regra no banco), e a numeração é única por camada e alvo. O app só insere: não muda nem apaga versões (voltar cria uma versão nova igual à antiga). A camada da plataforma fica no código.
- `skills` e `versoes_de_skills`: o nome é único na empresa; uma skill tem no máximo um rascunho (índice parcial), e os agentes recebem a versão publicada mais nova. O app não apaga versões. As skills da plataforma ficam no código.
- `skills_do_agente` diz quais skills cada agente recebe: uma skill da empresa (chave estrangeira) ou o nome de uma da plataforma, nunca as duas. O Gerente de projetos que já existia ganhou a "planejar-tarefas" na migração; os novos ganham ao nascer.

## 38. Custo de cada chamada e tetos de gasto (21/11/2026, M4-06)

- `consumo_de_ia` guarda cada chamada de um agente interno ao modelo ([decisão 0028](../decisoes/0028-custo-e-teto-de-gasto.md)): tokens e custo em microdólares (zero na assinatura), e se o modelo estava sem preço. O app só insere (não muda nem apaga), e os índices por mês, agente e conta servem ao painel e à conferência dos tetos.
- `tetos_de_gasto`: o teto da empresa (sem agente) e o de cada agente. Sem linha, vale o padrão (US$ 50 e US$ 20); com o teto vazio, não há teto. Um por alvo (índice único).
- `avisos_de_gasto` registra os avisos de 80% e 100% já mandados em cada mês, para cada um sair uma vez.
- `contas_de_ia` ganha o limite em tokens (só na assinatura, regra no banco) e o que fazer ao chegar nele (avisar ou parar). `modelos_de_conta_de_ia` ganha o preço do administrador (os três valores juntos, ou nenhum).
- Os avisos ganham o tipo `teto_de_gasto`.

## 39. Passo a passo das execuções (22/11/2026, M4-07)

- `passos_de_execucao` guarda cada passo de uma execução de agente interno (resposta do modelo, ferramenta, aviso do sistema) e cada ferramenta que um agente externo chamou numa tarefa pelo MCP (sem execução) ([decisão 0029](../decisoes/0029-passo-a-passo-das-execucoes.md)). Os tokens e o custo do passo de modelo vêm do registro de consumo ligado (M4-06), sem repetir.
- Parâmetros e resultados guardam até 20 mil caracteres cada (acima disso, o começo e a marca "cortado"); o banco ainda limita o tamanho de cada um.
- O app só insere: não muda nem apaga passos. A função `apagar_passos_antigos()` roda como dona do banco, uma vez por dia, e apaga os passos com mais de 90 dias de todas as empresas. O resumo da execução continua (o custo vem do consumo, que fica).

## 40. Limites de cada execução por agente (22/11/2026, M4-08)

- `agentes` ganha os limites de rodadas e de minutos de cada execução, ajustados pelo administrador ([decisão 0030](../decisoes/0030-limites-e-agente-em-circulo.md)); vazio vale o padrão (30 rodadas e 10 minutos), e o banco limita a 100 rodadas e 60 minutos. A repetição e o vai e volta são conferidos pelo motor, sem tabela nova: o vai e volta olha as execuções da tarefa nas últimas 24 horas.


## 41. Parar todos os agentes (22/11/2026, M4-09)

- `paradas_de_agentes` guarda cada parada da empresa ([decisão 0031](../decisoes/0031-parar-todos-os-agentes.md)): o motivo, quem parou (o nome fica guardado, porque o Dono da plataforma pode não ter vínculo com a empresa), se foi o Dono e quando terminou. Um índice único parcial garante uma parada ativa por empresa, e a trava por empresa evita duas ao mesmo tempo.
- `agentes_da_parada` guarda os agentes que estavam ativos e a parada pausou: só eles voltam ao retomar, e quem já estava pausado continua pausado. O agente cadastrado durante a parada entra nela.
- `execucoes_de_agente.parada_id` marca a execução que a parada interrompeu no meio; ao retomar, a tarefa dela volta à fila do agente numa execução nova, com os mesmos dados (quem pediu, origem, passada de onde veio e a marca de texto de outros).
- `execucoes_esquecidas()` não acorda a fila de um agente parado: ela espera a retomada, que acorda tudo de uma vez.

## 42. Telegram: vínculo da conta e controle do webhook (22/11/2026, M5-01)

- `vinculos_do_telegram` liga uma conta do Telegram a uma pessoa ([decisão 0032](../decisoes/0032-bot-do-telegram-e-vinculo.md)), uma de cada lado na plataforma toda (dois índices únicos). O `empresa_id` é a empresa da conversa por lá, e a chave estrangeira composta com `vinculos` mais um gatilho garantem que a pessoa está ativa nela. A política deixa a empresa ver os vínculos dela e a pessoa ver e mexer no próprio de qualquer empresa (Meu perfil, /empresa e /sair). A API não cria vínculo direto: só `vincular_telegram()`, depois de conferir o código.
- `codigos_do_telegram` guarda só o resumo SHA-256 do código de vínculo, com a pessoa e a empresa em que foi gerado. Um código aberto por pessoa (índice único parcial); gerar outro marca o anterior como usado. Não se apaga.
- O esquema `telegram` guarda o que o webhook precisa antes de saber a empresa: os números das atualizações já tratadas (cada uma uma vez só, por 7 dias), os códigos errados e as mensagens por minuto de cada conta. Nenhum dado de negócio, e a API não tem acesso direto: só pelas funções `atualizacao_nova_do_telegram()`, `contar_mensagem_do_telegram()` e `codigos_errados_do_telegram()`.
- `reconhecer_telegram()` acha a pessoa e a empresa de uma conta do Telegram só quando a pessoa, o vínculo dela e a empresa estão ativos. Daí em diante tudo roda com `comPessoa` nessa empresa, como numa sessão.
- Desligar a pessoa da empresa do Telegram apaga o vínculo do Telegram (gatilho em `vinculos`).

## 43. Conversa pelo Telegram (22/11/2026, M5-02)

- `conversas.canal` diz onde a conversa começou e `mensagens_de_conversa.canal` por onde cada mensagem passou ([decisão 0033](../decisoes/0033-conversa-pelo-telegram.md)). A mensagem do agente e a do sistema tomam o canal da última mensagem da pessoa na conversa, na própria gravação.
- `mensagens_de_conversa.telegram_pendente` marca o que falta mandar ao Telegram (só pode ser verdade com o canal telegram), `telegram_enviada_em` guarda quando foi e `telegram_partes_enviadas` quantas partes de uma resposta longa já foram. Um índice parcial acha as pendentes; `empresas_com_telegram_pendente()` dá à verificação a cada minuto só os ids das empresas.
- `vinculos_do_telegram.conversa_id` é a conversa atual pelo Telegram, com chave estrangeira composta (a conversa é da mesma empresa). Apagar a conversa no app zera o campo; trocar de empresa e vincular de novo também.

## 44. Arquivos pelo Telegram (22/11/2026, M5-03)

- `arquivos_do_telegram` guarda o arquivo mandado pelo Telegram enquanto ele espera uma tarefa, por até 24 horas ([decisão 0034](../decisoes/0034-arquivos-pelo-telegram.md)): nome, tipo, tamanho e o número do arquivo no Telegram (`[sensivel]`, porque com ele e o token do bot dá para baixar). Nada é baixado nessa hora.
- Ao anexar, o arquivo vira um anexo comum (`anexos`, M3-08), em nome da pessoa que mandou, e passa pelo antivírus. A situação "anexado" exige o anexo; se o anexo for apagado (a tarefa foi excluída), um gatilho deixa o arquivo como "vencido".
- `antivirus_conferido_em` marca que o resultado do antivírus do anexo já foi conferido, uma vez só (o bloqueado é avisado no Telegram). `empresas_com_telegram_pendente()` passa a achar também os arquivos vencidos (menos os que têm pedido de aprovação para anexar esperando decisão) e os anexos a conferir.

## 45. Aprovar pelo Telegram (22/11/2026, M5-04)

- `aprovacoes_no_telegram` guarda cada pedido de aprovação mandado ao Telegram de cada pessoa ([decisão 0035](../decisoes/0035-aprovar-pelo-telegram.md)), com a conferência que a mensagem mostrou: aprovar pelo Telegram aprova exatamente isso. A linha é criada antes de mandar (dois cuidados ao mesmo tempo não mandam duas vezes) e apagada se o envio falhar. `atualizada_em` marca que a mensagem já foi editada com a decisão.
- `pedidos_de_codigo_no_telegram` é o toque em Aprovar ou Recusar: um por pessoa, na empresa do pedido de aprovação, por 5 minutos, com a conferência vista. Ele e `aprovacoes_no_telegram` deixam a pessoa ver os próprios de qualquer empresa (o botão vale mesmo depois de ela trocar a empresa do Telegram).
- No esquema `telegram`, `erros_de_codigo` conta os códigos errados por pessoa e `travas_de_aprovacao` guarda a trava de 15 minutos a contar do terceiro erro (`aprovacoes_travadas_no_telegram()` também respeita a trava do 2FA do login) e `passos_do_autenticador` guarda o último passo de 30 segundos aceito por pessoa: `usar_passo_do_autenticador()` só aceita um passo mais novo, e o mesmo código não vale duas vezes.
- O segredo do app autenticador continua só em `acesso.dois_fatores`: o núcleo lê pelo papel do login e abre com a função do Better Auth, na hora de conferir.
- `empresas_com_telegram_pendente()` acha também os pedidos a mandar e as mensagens a atualizar. Aviso novo `telegram_aprovacoes_travadas`.

## 46. Descrição e canal do anexo (22/11/2026, M5-03b)

- `anexos.descricao` (opcional, até 500 caracteres) diz o que é o arquivo ([decisão 0036](../decisoes/0036-descricao-do-anexo.md)); a API só pode mudar essa coluna, além das da M3-08. `anexos.canal` diz se o anexo entrou pelo app ou pelo Telegram (os que vieram do Telegram antes da migração foram acertados por `arquivos_do_telegram`). `anexos.descrito_por_pessoa_id` guarda quem escreveu a descrição, que para os agentes conta como texto de outros quando não é de quem pediu.
- Índices de trigramas no nome e na descrição, para o Ctrl+K achar anexos.

## 47. Avisos e resumo do dia pelo Telegram (22/11/2026, M5-08)

- `avisos.telegram_pendente` marca o aviso novo para a verificação do Telegram ([decisão 0037](../decisoes/0037-avisos-e-resumo-pelo-telegram.md)): o padrão da coluna é verdadeiro só para os avisos criados depois da migração (os antigos não vão). A verificação confere o tipo nas preferências, o vínculo do Telegram na empresa e o silêncio, desmarca e só então manda; depois de 12 horas, desiste.
- `vinculos_do_telegram.resumo_do_dia_em` guarda o último dia (no fuso da pessoa) em que o resumo foi, ou foi pulado por estar desligado. A verificação do sistema não tem pessoa no pedido, e a política do vínculo é da pessoa: por isso marca pelo `marcar_resumo_do_dia_no_telegram()`.
- `empresas_com_telegram_pendente()` acha também os avisos esperando; o resumo do dia percorre `empresas_com_telegram()`, num laço próprio. `marcar_resumo_do_dia_no_telegram()` só funciona sem pessoa no pedido (a verificação do sistema).

## 48. Rotinas por horário (23/11/2026, M5-05)

- `rotinas` guarda o nome, o gatilho e a ação como JSON no formato do contrato ([decisão 0039](../decisoes/0039-rotinas-por-horario.md)), conferidos pela API; o banco só confere o tipo do gatilho e o da ação. A rotina nasce desligada; ligada, tem `proxima_em`, que a verificação a cada minuto usa (índice só nas ligadas). `vezes` conta as vezes pelo horário, para o fim depois de N vezes.
- O dono é um vínculo da empresa (chave composta): a rotina age em nome dele e só existe enquanto o vínculo existe. Quando o vínculo deixa de estar ativo, `desligar_rotinas_do_vinculo()` desliga as rotinas dele ("dono_desligado") e avisa os administradores ativos (aviso `rotina_desligada`).
- `execucoes_de_rotina` guarda cada vez que a rotina rodou ou tentou, com a origem (horário ou "Rodar agora"), a tentativa (até 3), o motivo da falha ou do pulo, a tarefa, a conversa e a execução do agente (que ficam nulas se forem apagadas) e o custo em centavos de dólar. Apagar a rotina apaga o histórico.
- `empresas_com_rotinas_a_cuidar()` dá à verificação do sistema só os ids das empresas com rotina na hora ou execução aberta, sem abrir os dados.
- A conversa aberta por uma rotina tem o canal `rotina`; a resposta do agente nela fica marcada para o Telegram, como as do canal `telegram`. Avisos novos `aviso_de_rotina` e `rotina_falhou`.

## 49. Rotinas por eventos (23/11/2026, M5-06)

- `eventos_para_rotinas` é a fila dos eventos ([decisão 0040](../decisoes/0040-rotinas-por-eventos.md)): gatilhos em `tarefas` (criada, mudou de status, concluída, precisa de ajuda), em `comentarios_de_tarefa` (só comentário, não nota interna) e em `aprovacoes` (com tarefa) gravam o evento na mesma transação da mudança, e só quando a empresa tem uma rotina ligada para ele. A tarefa atrasada entra pela verificação a cada minuto, uma vez por prazo (índice único). Os eventos olhados há mais de 7 dias são apagados.
- `da_rotina` marca o evento causado por uma rotina ou pelo agente que ela chamou: o núcleo informa `mago.da_rotina` na transação (pelo `comoRotina`), e o evento só sai da fila, sem disparar rotina.
- `rotinas.ligada_em` separa os eventos de antes (não contam). A próxima vez (`proxima_em`) é só da rotina por horário.
- `execucoes_de_rotina` ganhou a origem `evento`, o evento, a tarefa que disparou e o evento da fila (índice único por rotina e evento: nada roda duas vezes).

## 50. Aviso da rotina (24/11/2026, pedido do Sandro)

- `rotinas.avisar_ao_rodar` (desligado por padrão): o dono recebe o aviso `rotina_rodou` cada vez que a rotina roda e termina bem. A falha avisa sempre (`rotina_falhou`).
- A tarefa que a rotina cria para o próprio dono passa a avisar o dono (`tarefa_atribuida`, com o nome da rotina): quem fez foi a rotina, não ele na tela.

## 51. Agenda simples (24/11/2026, M5-07)

- `eventos` guarda o evento ou a série (com `regra`), com o começo e o fim como dia e hora no fuso do evento; `calcular_momentos_do_evento()` calcula `inicio_em` e `fim_em` (dia inteiro: do começo do primeiro dia ao começo do dia seguinte ao último), como o prazo das tarefas ([decisão 0041](../decisoes/0041-agenda-simples.md)). A vez mudada ou cancelada de uma série é um evento próprio, ligado a ela (`serie_id`) e à vez que substitui (`ocorrencia_original`), uma por vez; apagar a série apaga as vezes mudadas.
- `participantes_de_evento` guarda quem foi convidado e a resposta (pendente, vou, nao_vou, talvez), da pessoa (marca `[pessoal]`).
- `alertas_de_evento` guarda cada alerta mandado por começo de vez, pessoa e minutos: nada vai duas vezes, e um horário novo vale como começo novo. Fica 30 dias.
- Quem vê o evento inteiro é decidido no núcleo, pelo alcance de "agenda.ver" (tudo, equipe ou só os em que a pessoa está); o banco isola as empresas. `empresas_com_agenda()` dá à verificação dos alertas só os ids das empresas com evento a alertar.

## 52. Contatos (25/11/2026, M7-01)

- `contatos` guarda pessoas e organizações de fora da empresa ([decisão 0045](../decisoes/0045-contatos.md)), com os papéis num array (lead, cliente, fornecedor, parceiro, outro), o responsável (pessoa da equipe; sai da empresa, fica sem responsável) e a situação. Quem cadastrou não é chave estrangeira: o contato é da empresa e fica quando a pessoa sai.
- `identificadores_de_contato` guarda e-mails (minúsculas), telefones (formato internacional) e redes. O mesmo valor não se repete no mesmo contato e só um e-mail e um telefone são principais (índices únicos); repetido em outro contato da empresa é permitido e o núcleo avisa (índice `identificadores_repetidos`).
- Juntar não apaga: o contato que sai vira `juntado`, com `juntado_em_id` apontando para o que ficou (apagar o que ficou apaga também os juntados nele). Os identificadores, as organizações, as etiquetas e os vínculos com tarefas e projetos passam para o que ficou na mesma transação.
- `contatos_em_organizacoes` liga uma pessoa a uma organização (o gatilho `conferir_contato_em_organizacao()` confere os tipos). `etiquetas_de_contato` usa as etiquetas da empresa. `contatos_de_tarefa` e `contatos_de_projeto` guardam quem a tarefa ou o projeto cita; o projeto também dá ao funcionário membro o acesso aos contatos dele. Quem vê o quê é decidido no núcleo, pelo alcance de "contatos.ver"; o banco isola as empresas.
- `visoes_de_contatos` guarda os filtros da lista de cada pessoa, como `visoes_salvas` faz com as tarefas.

## 53. API pública (25/11/2026, M7-02)

- `chaves_de_api` guarda as chaves da API pública ([decisão 0047](../decisoes/0047-api-publica.md)) como `chaves_de_agente`: só o começo (`mago_api_` + 10 caracteres) e o resumo SHA-256, nunca a chave. Cada chave age em nome de uma pessoa (`pessoa_id`, com vínculo na empresa), com o escopo por módulo, os IPs ou faixas permitidos (`cidr[]`) e a validade de no máximo 1 ano. Não se apaga: revoga-se. Na troca, a antiga aponta para a nova (`trocada_por_id`) e vale mais 24 horas.
- `reconhecer_chave_de_api()` acha a chave pelo começo antes de saber a empresa e devolve também a situação do vínculo da pessoa (desligada, a chave para) e da empresa. `reconhecer_chave()` passou a devolver `agentes.canais` (só MCP, só API ou os dois).
- `contadores_da_api` conta os pedidos por minuto por chave e da empresa inteira (chave nula), apagados com os dos agentes depois de 2 horas. `chaves_de_api_vencendo()` dá à verificação a cada minuto só os ids das chaves que vencem em até 30 dias, para o aviso `chave_de_api_vencendo` sair uma vez.
- Ajuste de 26/11/2026 (pedido do Sandro): `chaves_de_api.removida_em` tira da lista da tela a chave já revogada ou vencida. A linha não se apaga (a auditoria guarda o começo dela); o banco só aceita a data numa chave parada.

## 54. Webhooks de saída (26/11/2026, M7-03)

- `webhooks` guarda o endereço, os eventos e a situação ([decisão 0048](../decisoes/0048-webhooks-de-saida.md)), com o segredo cifrado pelo cofre da empresa (decisão 0021, contexto amarrado ao webhook) e só os 4 últimos caracteres às claras, para a tela.
- `entregas_de_webhook` é a fila e o histórico: uma linha por aviso e webhook, com o número único (o mesmo em todas as tentativas), o corpo (só ids e nomes de campos), as tentativas e a próxima vez. Ficam 30 dias.
- Os gatilhos em `tarefas`, `comentarios_de_tarefa` (só comentário), `contatos` e `aprovacoes` gravam a entrega na mesma transação da mudança, pela função `gravar_aviso_de_webhook()`, que roda com quem mudou (RLS da empresa ativa): só os webhooks ligados da própria empresa que escolheram o evento recebem. "tarefa.atualizada" só conta título, descrição, status, responsável, prazo, prioridade e projeto.
- `empresas_com_entregas_de_webhook()` dá ao trabalho de entrega só os ids das empresas com entrega na hora ou com webhook a desligar (3 dias falhando).

## 55. Aviso imediato aos agentes externos (26/11/2026, M7-04)

- `webhooks.agente_id` marca o webhook de aviso de um agente externo ([decisão 0049](../decisoes/0049-aviso-imediato-aos-agentes.md)), um por agente, com só os eventos `agente.*`; os webhooks da empresa nunca recebem esses eventos (e o do agente nunca recebe os da empresa).
- `gravar_aviso_ao_agente()` grava a entrega para o webhook ligado do agente, a partir dos gatilhos em `tarefas` (o agente virou responsável), `mencoes_de_comentario` (menção num comentário, não em nota interna) e `aprovacoes` (uma ação que ele pediu foi respondida), na mesma transação da mudança, com o RLS da empresa ativa.

## 56. Conversas com contatos (27/11/2026, M8-01)

- `canais_de_contato` guarda os canais da empresa ([decisão 0051](../decisoes/0051-conversas-com-contatos.md)): um número de WhatsApp (Evolution ou oficial da Meta) ou um balão de site, com a equipe que atende (`area`, vazia: todos os funcionários veem) e o agente. O número tem um índice único no banco inteiro, não só na empresa: um número fica preso a uma empresa só. A configuração do provedor nunca guarda segredo.
- `conversas_com_contatos` fica separada de `conversas` (a pessoa com o coordenador, que só a dona vê). Um índice único parcial garante uma só conversa não resolvida por contato em cada canal. O telefone (ou o visitante do site) fica na conversa, para a mensagem seguinte achar a mesma conversa mesmo depois de alguém trocar o contato à mão. Apagar o contato apaga as conversas (LGPD); apagar um canal com conversas é recusado.
- `mensagens_com_contatos` guarda o que chegou, o que saiu e as notas internas (`direcao = 'interna'`), com as regras no próprio banco (só o contato escreve o que chega, a entrega só existe no que sai). O índice único por canal e número da mensagem no provedor impede gravar duas vezes; a ordem é a hora que o provedor informa. Os arquivos (foto, documento e áudio) entram na M8-03.
- `contatos.identificado` (falso no contato criado sozinho pela conversa, até alguém dar o nome) e `contatos.origem_canal_id`. Juntar dois contatos leva as conversas para o que fica.
- Quem vê o quê é decidido no núcleo, pelo alcance de "conversas.ver" (tudo; equipe: os canais da área da pessoa, os sem equipe e as conversas de que ela é dona; meus: só as dela); o banco isola as empresas.

## 57. Canal desconectado (27/11/2026, M8-02)

- Aviso novo `canal_desconectado` em `avisos` ([decisão 0052](../decisoes/0052-evolution-api.md)): o número de WhatsApp que estava conectado caiu, ou o número lido já está noutro canal. Vai para os administradores e para a equipe do canal (as pessoas da área do canal).
- O banco da Evolution API (`evolution`, usuário `evolution`) fica no mesmo PostgreSQL de cada ambiente, separado do `mago`, sem nenhuma permissão nas tabelas do Mago OS. Não é migração do Mago OS: é criado pelo `bin/evolution-banco.sh`.

## 58. Mensagens pela Evolution (27/11/2026, M8-03)

- `arquivos_de_conversa` guarda a foto, o documento ou o áudio de uma mensagem ([decisão 0053](../decisoes/0053-mensagens-pela-evolution.md)), um por mensagem, com a situação (disponivel, bloqueado, grande_demais, nao_baixado ou apagado). Só o disponível tem caminho no depósito (`conversas/<empresa>/<arquivo>`, no bucket dos anexos). `apagar_em` (180 dias) é o prazo: a verificação diária apaga o arquivo e deixa o registro como "apagado"; `empresas_com_arquivos_de_conversa_vencidos()` dá a ela só os ids das empresas.
- `mensagens_com_contatos.enviada_ao_provedor_em` e `tentativas` contam o ritmo de envio de cada número e as tentativas; `canais_de_contato.limite_por_minuto` (20) e `limite_por_hora` (300) são o ritmo, e `segurando_avisado_em` limita o aviso `canal_segurando_mensagens` a um por hora.

## 59. Caixa única (27/11/2026, M8-04)

- `visoes_de_conversas` guarda os filtros da caixa de cada pessoa ([decisão 0054](../decisoes/0054-caixa-unica.md)), como `visoes_de_contatos`: a política deixa cada pessoa ver só as dela.
- `respostas_prontas` guarda os textos da empresa usados com "/" na caixa, com o atalho único por empresa. Quem cria, muda e apaga é decidido no núcleo (administrador e gestor).
- `mensagens_com_contatos_busca` (trigramas sobre `para_busca(texto)`) deixa a busca no texto das mensagens rápida e sem acento.
- `conversas_com_contatos.avisado_em` limita o aviso de mensagem nova ao dono a um a cada 5 minutos por conversa.
- O gatilho `avisar_mudanca_de_conversa()` avisa o tempo real quando a conversa muda ou ganha mensagem, só com o tipo e o id, como os das tarefas. Avisos novos: `conversa_nova`, `mensagem_na_conversa` e `mencao_em_conversa`.

## 60. Agente na conversa (28/11/2026, M8-05)

- `agentes.papel` ganha "atendimento" ([decisão 0055](../decisoes/0055-agente-na-conversa.md)): agente interno sem especialidade e sem hierarquia, que fala com os clientes. `execucoes_de_agente` ganha a origem "atendimento", ligada a `conversa_com_contato_id`; um índice único deixa no máximo uma execução na fila por conversa (as mensagens seguidas viram uma só).
- `canais_de_contato` guarda o modo do agente (so_pessoas, sugere, sozinho), as instruções do canal, o horário (dias, início e fim, no fuso da empresa), a mensagem de fora do horário e a autonomia gradual (o limite, a contagem e quando o administrador foi avisado).
- `conversas_com_contatos.resumo` guarda o resumo da conversa longa (escrito pelo agente) e `fora_do_horario_avisado_em` limita a mensagem de fora do horário a uma por período.
- `sugestoes_de_resposta` guarda o que o agente sugere no modo "sugere", até uma pessoa enviar (sem ou com edição) ou descartar, com o gatilho do tempo real das conversas. Aviso novo: `agente_pronto_para_responder`.


## 61. Passagem para uma pessoa (28/11/2026, M8-06)

- `canais_de_contato` guarda os assuntos que sempre vão para uma pessoa (até 20), o prazo para assumir (padrão 10 minutos), a mensagem de passagem ao contato e se o agente sugere respostas quando uma pessoa atende ([decisão 0056](../decisoes/0056-passagem-para-humano.md)).
- `conversas_com_contatos` guarda a passagem: quando, o motivo (da lista fixa) e o resumo do agente para a equipe (`[pessoal]`, nasce do texto do cliente e nunca vai no aviso), quando escalou ao gestor e `com_agente_desde`, que conta as respostas seguidas do agente (15 passam a conversa). Devolver ao agente limpa a passagem.
- `execucoes_de_agente.tipo_de_atendimento` diz o que a execução faz: atender (nulo nas antigas), sugerir (uma pessoa atende) ou resumir (o sistema já passou a conversa). A que esperava na fila vira o tipo novo, menos quando é para atender.
- `sugestoes_de_resposta.com_pessoa` marca a sugestão feita com uma pessoa na conversa: sai pela pessoa e não conta para a autonomia.
- `empresas_com_passagens_vencidas()` (definer, só ids) alimenta a verificação a cada minuto do prazo. Avisos novos: `conversa_precisa_de_pessoa` e `conversa_passou_do_prazo`.

## 62. Chat no site (28/11/2026, M8-07)

- `canais_de_contato` guarda, no balão do site, a chave pública da linha de código (única no banco inteiro, não é o id), os domínios onde ele abre (até 10), a cor, a posição, a boas-vindas, o link da política de privacidade (sem ele o balão não abre) e o canal de WhatsApp de "continuar no WhatsApp" ([decisão 0057](../decisoes/0057-chat-no-site.md)). Só o balão tem chave; o balão sem chave (de antes desta versão) não abre até o administrador trocar a chave.
- `visitantes_do_site` guarda só o resumo (SHA-256) do código que o navegador do visitante guarda, e o da prova de trabalho usada (cada prova vale uma vez). O código vence em 30 dias sem uso.
- `pedidos_do_balao` guarda o resumo (com sal) do endereço de internet de cada pedido, para o limite por minuto; sai depois de um dia.
- `codigos_para_o_whatsapp` guarda o código de "continuar no WhatsApp" (30 minutos, uso único): quando chega pelo WhatsApp, as conversas do visitante passam para o contato daquele telefone.
- `mensagens_com_contatos.pagina_url` e `pagina_titulo` guardam a página do site sem o que vem depois do "?" e do "#". `conversas_com_contatos.pode_ser_contato_id` marca o contato que já tem o e-mail ou o telefone que o cliente deixou: a equipe confere e troca (nunca junta sozinho).
- `canal_do_balao(chave)` (definer, só ids) dá a empresa e o canal às rotas públicas do balão; `empresas_com_visitantes_vencidos()` alimenta a verificação diária, que apaga os visitantes vencidos, os pedidos antigos e as conversas de visitante sem contato de 90 dias (decisão 9 da spec do M8).

## 63. Áudio nas conversas (28/11/2026, M8-08)

- `contas_de_ia.modelo_de_transcricao` diz qual conta transcreve os áudios das conversas ([decisão 0058](../decisoes/0058-audio-nas-conversas.md)): uma por empresa (índice único parcial), só "compatível com OpenAI" por chave de API (o núcleo confere). `preco_da_transcricao` é o preço por minuto, em microdólares, ajustado pelo administrador (nulo: o de referência).
- `mensagens_com_contatos.transcricao` (`[pessoal]`) guarda o texto transcrito do áudio que chegou e fica depois que o arquivo é apagado (180 dias); `transcricao_situacao` diz se está transcrevendo, pronta, sem conta, longa demais (mais de 10 minutos ou 25 MB), no teto ou se falhou. `arquivos_de_conversa.segundos` guarda a duração que o WhatsApp informa.
- `consumo_de_ia` ganha o tipo (`modelo` ou `transcricao`) e os segundos: a transcrição entra no gasto do mês e no teto da empresa e da conta. Ela pode não ter agente (o canal sem agente), por isso `agente_id` só é obrigatório nas chamadas de modelo.

## 64. WhatsApp oficial da plataforma (28/11/2026, M8-09)

- `vinculos_do_whatsapp` e `codigos_do_whatsapp` seguem os do Telegram ([decisão 0059](../decisoes/0059-whatsapp-da-plataforma.md)): o número (`[pessoal]`, só dígitos) é de uma pessoa só na plataforma toda, criar é só pela função `vincular_whatsapp()` com o código conferido, e a empresa da conversa precisa de vínculo ativo (o mesmo gatilho do Telegram). `ultima_mensagem_em` abre a janela de 24 horas da Meta; `modelos_no_dia` conta as mensagens por modelo (pagas pela Nolask), até 10 por pessoa por dia, só pela função `reservar_modelo_do_whatsapp()`.
- O esquema `whatsapp` guarda, sem dado de negócio, as mensagens da Meta já tratadas (7 dias), os códigos errados e as mensagens por minuto de cada número.
- As conversas e as mensagens com o coordenador ganham o canal `whatsapp`; `mensagens_de_conversa.whatsapp_pendente` marca a resposta que vai por lá, e `avisos.whatsapp_pendente` o aviso (só os criados daqui em diante). `aprovacoes_no_whatsapp` e `pedidos_de_codigo_no_whatsapp` seguem os do Telegram; as travas dos códigos errados das aprovações são as do Telegram, por pessoa (errar num trava os dois).
- Aviso novo: `whatsapp_desvinculado`.

## 65. Conversas na API pública e nos webhooks (28/11/2026, M8-11)

- `mensagens_com_contatos.chave_de_api_id` (`[sistema]`) marca a mensagem que saiu pela API pública ([decisão 0060](../decisoes/0060-conversas-na-api.md)): a caixa mostra "pela API" e a rota conta as da última hora por chave (até 60), pelo índice parcial `mensagens_com_contatos_pela_api`. Sem chave estrangeira: a chave removida da lista não apaga a marca.
- Os webhooks da empresa podem escolher os 4 eventos das conversas. Os gatilhos `avisos_de_webhook_da_conversa` (aberta, passada para uma pessoa, resolvida) e `avisos_de_webhook_da_mensagem_com_contato` (só a que chegou) gravam a entrega na mesma transação, como os do M7 (seção 54), só com os ids e o motivo da passagem (código fixo). O texto do cliente e o resumo da passagem nunca vão no aviso.
- "Passada para uma pessoa" vale quando o agente ou o sistema passa (`passada_em` deixa de ser nula, com o motivo) e quando alguém da equipe ou um agente põe um dono (motivo `atribuida`).

## 66. WhatsApp da equipe pelo número da própria empresa (29/11/2026, M8-13)

- `canais_de_contato.finalidade` (`clientes`, `equipe` ou `clientes_e_equipe`, [decisão 0062](../decisoes/0062-whatsapp-da-equipe-pela-empresa.md)): só o WhatsApp pode ser de equipe, e o índice único parcial `canais_de_contato_um_da_equipe` garante um número de equipe por empresa.
- `vinculos_do_whatsapp` e `codigos_do_whatsapp` ganham o `canal_id` (o número da empresa; nulo: o número do Mago OS), com chave estrangeira por empresa (`ON DELETE CASCADE`). O celular deixou de ser único na plataforma toda: passa a ser único por número (`UNIQUE NULLS NOT DISTINCT (canal_id, numero)`), e continua um vínculo por pessoa por empresa (`UNIQUE (empresa_id, pessoa_id)`). O número aceita o endereço LID (`lid:...`). A política de isolamento não muda.
- `reconhecer_whatsapp()` e `vincular_whatsapp()` passam a receber o canal: o código só vale no número para onde foi gerado.
- Os vínculos que existiam (todos pelo número do Mago OS) foram desfeitos na migração, com o aviso `whatsapp_desvinculado`, porque o número do Mago OS ficou só para a empresa da Nolask.

## 67. Nomes que o visitante vê no balão (30/11/2026, ajuste do teste do marco M8)

- `canais_de_contato.nomes_no_balao` (jsonb, [decisão 0063](../decisoes/0063-nomes-no-balao.md)): o nome do agente, como saem as mensagens da equipe (`primeiro_nome`, `primeiro_nome_e_empresa` ou `fixo`, com `equipeFixo`), o nome das mensagens automáticas e a marca de IA (`marcaDeIa`, ligada por padrão, e `textoDaMarca`, padrão "assistente virtual"), além do `titulo` do topo do balão (opcional, vazio usa o nome do canal). Um `CHECK` confere a forma (o contrato `NomesNoBalao` confere o resto). Nulo mantém o nome de sempre. Só o balão usa; a caixa da equipe continua mostrando quem escreveu.

## 68. Assinatura das mensagens no WhatsApp (01/12/2026, ajuste do M8)

- `canais_de_contato.assinatura_no_whatsapp` (jsonb, [decisão 0065](../decisoes/0065-assinatura-no-whatsapp.md)): o nome do agente (também o nome com que ele se apresenta no número), se assina o agente, a marca de IA (`marcaDeIa`, `textoDaMarca`, padrão "IA"), a assinatura da equipe (`nenhuma`, `primeiro_nome`, `primeiro_nome_e_empresa` ou `fixo`, com `equipeFixo`) e o nome das automáticas (nulo: sem assinatura), além dos emojis opcionais por origem (`emojiDoAgente`, `emojiDaEquipe`, `emojiDasAutomaticas`). O padrão não assina nada. Um `CHECK` confere a forma; o contrato `AssinaturaNoWhatsapp` confere o resto. Só o envio pelo WhatsApp usa: o texto guardado não muda.

## 69. Trocar o perfil e a área de quem já está na empresa (01/12/2026, ajuste da M1-10)

- `trocar_perfil_e_area(vinculo, novo_perfil, nova_area, quem)` ([decisão 0067](../decisoes/0067-permissoes-da-pessoa-e-troca-de-perfil.md)), com `SECURITY DEFINER`, porque o papel do app só lê `vinculos`. Ela confere que quem pede é administrador ativo da empresa ativa, que ninguém troca o próprio perfil, que a empresa não fica sem administrador e que a pessoa não foi desligada. O administrador fica sem área; as regras da tabela (`vinculos_area_do_perfil`) cuidam do gestor. Devolve o perfil e a área de antes, para a auditoria. Os ajustes de permissão não mudam. A política de isolamento não muda.

## 70. Pessoa em mais de uma área (02/12/2026, ajuste da M1-10)

- `areas_do_vinculo` ([decisão 0068](../decisoes/0068-pessoa-em-varias-areas.md)): as áreas de cada vínculo, sem limite, com o `papel` em cada uma (`gestor` ou `membro`). A chave é `(vinculo_id, area)`. O app só lê, isolado por `empresa_ativa()`. As áreas que existiam viraram a primeira área de cada pessoa.
- `vinculos.perfil` e `vinculos.area` viram um resumo mantido pelo banco: "gestor_area" quando a pessoa é gestora de alguma área, e a primeira área (as de gestora antes). O gatilho `areas_do_vinculo_pelo_vinculo` refaz a lista quando o convite ou o reconvite gravam perfil e área direto no vínculo. A função de troca avisa por `mago.areas_do_vinculo` para o gatilho não desfazer a lista que ela gravou.
- A troca nova é `trocar_perfil_e_areas(vinculo, administrador, novas_areas jsonb, quem)`, com as mesmas regras (seção 69) e devolvendo as áreas de antes. A `trocar_perfil_e_area()` de uma área só continua, porque a versão anterior da API ainda pode rodar sobre este banco (a verificação "Banco novo com a versão anterior" confere isso); o gatilho refaz a lista quando ela grava. Sai numa migração futura.

## 71. Marca da empresa no canto do menu (02/12/2026, M9-02)

- `logos_de_empresa` ([decisão 0070](../decisoes/0070-marca-da-empresa-no-canto.md)): uma imagem por empresa (PNG, JPG ou WebP até 1 MB, conferida pelo antivírus antes de entrar), no banco porque é pequena e aparece em toda tela. A política usa `empresa_ativa()`: a lista do canto lê o logo de cada empresa da pessoa abrindo aquela empresa, e `empresa_ativa()` confere o vínculo. `versao` são os 16 primeiros caracteres da impressão digital SHA-256 e vai no endereço da imagem (cache de um ano no navegador).
- `pessoas.ultima_empresa_id` (marca `[pessoal]`): gravada pela troca de empresa, com `UPDATE` só nessa coluna para o papel do login. A função nova `acesso.empresa_da_sessao_nova()` devolve a última empresa usada (se o vínculo vale) ou a primeira em ordem alfabética: toda sessão nova nasce com empresa. A `acesso.empresa_inicial()` antiga fica como estava, para a versão anterior da API.
- `empresas.texto_do_botao_do_mago` (até 30 caracteres; nulo = o padrão) e `empresas.icone_do_botao_do_mago` (lista fechada, padrão "mago").

## 72. Catálogo de produtos e serviços (02/12/2026, M9-03)

- `itens_do_catalogo` e `pacotes_do_catalogo` ([decisão 0071](../decisoes/0071-catalogo.md)): preço em centavos (`bigint`), moeda, recorrência e situação. Não há política de `DELETE`: nada se apaga de vez, arquivar é `UPDATE` da situação. O item de um pacote ativo não arquiva (conferido no núcleo), e `itens_do_pacote` aponta para o item com `ON DELETE RESTRICT`.
- O código (SKU) é único na empresa sem diferença de maiúscula: um índice único em cada tabela e o gatilho `codigo_do_catalogo_livre()` conferindo a outra (erro 23505, como o índice).
- `etiquetas_de_item_do_catalogo`: as mesmas etiquetas das tarefas e dos contatos.

## 73. Funis e negócios (02/12/2026, M9-04)

- `funis`, `etapas_de_funil` e `motivos_de_perda` ([decisão 0072](../decisoes/0072-funis-e-negocios.md)): um funil padrão por empresa (índice único parcial), criado pelo núcleo na primeira vez que a empresa usa vendas, com trava por empresa. A etapa tem tipo fixo (aberta, ganho, perdido); a chave `(funil_id, id)` garante que o negócio aponte para uma etapa do próprio funil.
- `negocios`: sem política de `DELETE`. O gatilho `situacao_do_negocio()` deriva a situação do tipo da etapa, grava `fechado_em` ao fechar e limpa o motivo ao reabrir; o banco exige o motivo no perdido e a data no fechado.
- `itens_do_negocio` guarda o nome e o preço do momento (o catálogo pode mudar depois). `acontecimentos_de_negocio` só acrescenta (a linha do tempo).
- `canais_de_contato.negocio_para_contato_novo` e `funil_para_contato_novo`: a opção do canal, usada na mesma transação que cria o contato não identificado.
- O gatilho `avisos_de_webhook_do_negocio()` grava os avisos `negocio.*` com os ids, como os outros webhooks.

## 74. Mídias comerciais (02/12/2026, M9-05)

- `midias_comerciais` ([decisão 0073](../decisoes/0073-midias-comerciais.md)): o registro do arquivo (no depósito dos anexos, caminho `midias/<empresa>/<id>`, já conferido pelo antivírus na hora do envio), a descrição obrigatória para o agente, a validade e o arquivamento. Sem política de `DELETE`.
- `itens_da_midia` e `etiquetas_da_midia`: os itens do catálogo e as etiquetas ligados.
- `sugestoes_de_resposta.midia_id`: a sugestão do agente pode levar uma mídia; com ela, o texto (a legenda) pode ficar vazio.
- `midias_vencendo()` (dono, só ids) alimenta o aviso `midia_vencendo` aos administradores, uma vez por validade (mudar a validade zera o aviso).

## 75. Agente SDR (02/12/2026, M9-06)

- `perfis_de_cliente_ideal` ([decisão 0074](../decisoes/0074-agente-sdr.md)): um por empresa (a chave é a própria
  `empresa_id`), com o texto, os critérios, o vendedor padrão (vínculo da empresa; sai sozinho se a pessoa sair) e a
  duração da reunião.
- `negocios.nota`, `motivo_da_nota` e `nota_em`: os três juntos ou nenhum. A linha do tempo ganhou `avaliou` (só o
  número da nota nos detalhes) e `marcou_reuniao` (o id do evento, o dia e a hora).
- `agentes.modelo_pronto`: o agente que nasceu do modelo pronto "SDR", só com papel `atendimento`, um por empresa
  (fora os desligados).
- `conversas_com_contatos.motivo_da_passagem` aceita `lead_qualificado`, e `avisos.tipo` aceita `lead_quente`.

## 76. Agentes especialistas no canal (02/12/2026, M9-07)

- `especialistas_do_canal` ([decisão 0075](../decisoes/0075-agentes-especialistas.md)): até 5 por canal, um por
  agente, com os assuntos e os limites de negociação (desconto máximo e valor mínimo; vazios, todo desconto pede
  aprovação). Some com o canal ou com o agente.
- `etapas_do_especialista`: as etapas do funil em que cada especialista entra (somem com a etapa).
- `conversas_com_contatos.agente_atual_id`: o especialista que atende agora (vazio: o agente geral do canal); volta a
  vazio quando uma pessoa devolve a conversa, quando ela é resolvida e quando o especialista sai do canal.
  `passagens_entre_agentes` conta as passagens seguidas sem resposta ao cliente (na quarta, vai para uma pessoa).
- `agentes.modelo_pronto` aceita `negociacao` (o agente Negociação, um por empresa).

## 77. Propostas com aceite simples (02/12/2026, M9-08)

- `propostas` ([decisão 0076](../decisoes/0076-propostas-com-aceite-simples.md)): cada versão é uma linha (o mesmo
  número; a anterior fica `substituida` e perde o resumo do link). Sem política de `DELETE`. Enviada, tem o PDF no
  depósito e a impressão digital. O código do link não fica no banco: é derivado do segredo do servidor, e o banco
  guarda só o resumo SHA-256 (`token_hash`), que a função `proposta_do_link` (dono, só ids) usa na página pública.
- `itens_da_proposta`: os itens como estavam quando a proposta foi feita (nome, descrição, preço).
- `confirmacoes_de_identidade`: cada código mandado pela conversa (meio, destino, nome informado, resumo do código,
  validade, tentativas, confirmado em, IP, aparelho e a impressão digital do PDF). É o formato que a assinatura
  avançada do M14 vai reaproveitar com outros meios.
- `aceites_de_proposta`: um por proposta, com a confirmação usada, as provas e o comprovante (PDF e impressão digital).
- `mensagens_com_contatos.texto_para_o_contato`: o texto que sai ao contato quando a equipe vê outro (o código do
  aceite fica escondido na caixa e na API; o envio pelo WhatsApp e o balão do site usam esta coluna).
- `funis.espaco_para_projeto_id`: o espaço onde nasce o projeto no aceite. Os webhooks `proposta.*` saem por gatilho
  (só ids) e os avisos `proposta_aceita` e `proposta_recusada` entram na lista.

## 78. Cadências de follow-up (03/12/2026, M9-09)

- `cadencias` ([decisão 0077](../decisoes/0077-cadencias-de-follow-up.md)): até 30 por empresa, nome único (sem
  diferença de maiúsculas). Sem política de `DELETE`: desligar para as inscrições e guarda os números.
- `passos_de_cadencia`: até 10 por cadência (ordem 0 a 9), com a espera em dias (0 a 60), o modo (`texto` ou `agente`)
  e o texto (a mensagem pronta ou a orientação para o agente). Salvar a cadência troca a lista inteira.
- `regras_de_cadencia`: uma linha por empresa (silêncio e limite por contato por semana); sem a linha, vale o padrão
  (21h às 8h, 3 por semana).
- `inscricoes_em_cadencia`: o negócio numa cadência (manual, agente ou etapa), com o próximo passo e quando ele sai.
  Uma ativa por negócio (índice parcial); ativa tem o próximo passo e não tem fim, e as outras têm o fim e não têm
  próximo. Guarda o contato para a verificação achar as respostas por qualquer canal.
- `envios_de_cadencia`: cada passo que saiu, com a mensagem (texto pronto, ou a que o agente escreveu) e a execução do
  agente; é o que conta o limite por semana.
- `etapas_de_funil.cadencia_id`: a cadência em que o negócio entra ao chegar à etapa (some se a cadência sumir).
  `contatos.sem_mensagens_automaticas_em`: o contato pediu para sair e não recebe mais nenhuma mensagem automática.
- `execucoes_de_agente.tipo_de_atendimento` aceita `cadencia`, e `avisos.tipo` aceita `cadencia_respondida`. A função
  `empresas_com_cadencias()` (dono, só ids) dá a lista das empresas com inscrição ativa ou respondida nos últimos 30
  dias (o pedido de sair que vem depois da resposta) para a verificação a cada minuto.

## 79. Tarefa do atendimento na linha do tempo do negócio (08/12/2026)

- `acontecimentos_de_negocio.tipo` aceita `criou_tarefa`: a tarefa que o agente de atendimento cria para a equipe
  (`criar_tarefa_para_a_equipe`) entra na linha do tempo do negócio aberto do cliente, com o título e o prazo nos
  detalhes. Achado no teste do marco do M9: a tarefa nascia sem responsável e sem prazo, e ninguém era avisado. Agora
  ela vai ao responsável pelo negócio (ou o vendedor padrão, o gestor da área do canal ou o administrador), com o
  prazo combinado e o aviso.

## 80. Nada sem dono em vendas (08/12/2026)

- `avisos.tipo` aceita `negocio_para_voce`: o negócio novo do canal ("Criar negócio para contato novo") ou de um agente
  nasce com uma pessoa responsável (o vendedor padrão ou o administrador, pela função `pessoaQueCuida` do
  núcleo), que recebe este aviso. O aviso de lead quente e o da resposta à cadência seguem a mesma
  ordem, e o resumo do dia de quem configura vendas conta os negócios abertos sem responsável. Regra 13 do CLAUDE.md.

## 81. Qualificação por critérios (08/12/2026)

- `criterios_de_qualificacao`: os critérios de cada funil (até 12, ordem 0 a 11), com o nome (único no funil, sem
  diferença de maiúsculas), a pergunta de sim ou não e os pontos. A soma de 100 é conferida no contrato e no núcleo
  (salvar troca a lista inteira, mantendo os ids). Todo funil nasce com os seis critérios padrão; a migração 0078
  põe os padrões nos funis que já existiam.
- `marcas_de_criterio`: a marca de cada critério no negócio (`sim`, `nao` ou `nao_sei`), uma por negócio e critério
  (a última vale), com o trecho da conversa que justifica, quem marcou (a pessoa e, quando foi um agente, o agente) e
  quando. Sai junto com o critério ou com o negócio. A nota de `negocios.nota` é a soma dos pontos dos "sim".
- `funis.lead_frio` (`nutrir`, `perder` ou `deixar`, padrão `deixar`), `etapa_de_nutricao_id`,
  `cadencia_de_nutricao_id` e `perder_sem_resposta`: o que o funil faz com o lead abaixo da nota de lead quente que
  respondeu todos os critérios. Nutrir pede a etapa e a cadência (somem se elas sumirem; sem as duas, o funil não nutre).
- `inscricoes_em_cadencia.de_nutricao`: a inscrição foi pela regra do lead frio; depois do último passo, ela espera
  uma semana pela resposta (o próximo passo pode ir até 10) e, sem resposta, o negócio vira perdido se o funil pedir.
- `perfis_de_cliente_ideal.nota_de_lead_quente` (50 a 95, padrão 70): a nota a partir da qual o lead é quente.

## 82. Times de vendas por funil (08/12/2026)

- `times_de_vendas`: o time de cada funil (um por funil), com o agente geral. O agente apagado deixa o time sem geral;
  o time sem geral não atende. Sai junto com o funil.
- `especialistas_do_canal` passa a ser de um canal **ou** de um time (`time_id`, conferido por `num_nonnulls`), com
  um agente só uma vez em cada time. O canal sem funil (ou com o time próprio) continua com a lista dele.
- `canais_de_contato.funil_para_contato_novo` passa a ser "o funil por que o canal vende", mesmo com a criação de
  negócio desligada. `time_proprio`: o canal que a migração deixou com o próprio time (outro canal do mesmo funil já
  tinha um time diferente), até alguém escolher "Usar o time do funil".
- `agentes.copia_do_modelo` (`sdr` ou `negociacao`, só agentes de atendimento): a cópia de um agente pronto, para
  "Voltar ao original". O modelo pronto continua um por empresa; as cópias não contam.
- As funções `time_do_canal` e `agente_geral_do_canal` (SQL, estáveis, com a empresa ativa) e a visão
  `especialistas_por_canal` (com a permissão de quem consulta) dão quem atende cada canal: o time do funil do canal,
  senão o do funil padrão (só os não arquivados), senão o agente e a lista do canal.
- A migração 0079 leva a configuração de hoje para os times: cada canal de vendas (com o SDR ou com especialistas
  que têm etapas), do mais antigo para o mais novo, dá o time dele ao funil (o de contato novo ou o padrão) que ainda
  não tem; o canal igual passa a usar o time, e o diferente fica com o time próprio. A volta devolve a cada canal os
  especialistas, as etapas e o agente geral do time que ele usava.

## 83. Base de conhecimento dos agentes (09/12/2026)

- `documentos_de_conhecimento`: a biblioteca da empresa. Cada documento é escrito na tela (`origem = 'texto'`) ou
  enviado como arquivo (PDF, .txt ou .md, pelo antivírus e no depósito, com o texto extraído na hora). O texto vai
  até 300 mil caracteres. Não há DELETE: o documento é arquivado, e o arquivado sai do alcance de todos os agentes.
  Quem criou e quem mudou por último ficam marcados (a pessoa e, quando veio de `escrever_na_base`, o agente).
- `etiquetas_do_documento` e `etiquetas_de_conhecimento_do_agente`: as etiquetas da empresa (as mesmas das tarefas)
  ligam o documento ao agente. O agente só alcança os documentos com uma etiqueta dele; sem etiqueta, nada. A função
  `documento_ao_alcance_do_agente` (SQL, estável, com a permissão de quem consulta) diz isso em um lugar só.
- `trechos_de_conhecimento`: o texto cortado em trechos de cerca de 1.200 caracteres (nos títulos `#`, nos
  parágrafos e nas páginas do PDF), com a página e a seção para a fonte que o agente cita. A coluna `busca` é um
  `tsvector` gerado (seção com peso A, texto com peso B) com a configuração `portugues_sem_acento` (português com
  `unaccent`) e índice GIN. Trocar o texto refaz os trechos na mesma transação.

## 84. Cadências mais flexíveis (09/12/2026)

- `passos_de_cadencia.espera_em_minutos`: a espera de cada passo em minutos (0 a 86.400, ou seja, até 60 dias). Do
  segundo passo em diante, pelo menos 15 minutos (`passos_de_cadencia_espera_minima`), para a mensagem automática não
  sair colada na anterior. Os passos que já existiam viraram minutos (1 dia = 1.440), e um passo depois do primeiro
  com 0 dias passou a 15 minutos.
- `espera_em_dias` fica, mantida pelo gatilho `espera_do_passo_de_cadencia`: quem grava só os dias (a versão anterior
  da API, que roda contra o banco novo durante a publicação) ganha os minutos, e quem grava os minutos ganha os dias
  arredondados para cima. Nessa janela, um passo de 2 horas espera 1 dia na versão anterior: atrasa, mas nunca sai
  colado no anterior. A coluna some numa migração futura, junto com o gatilho.
- `funis.cadencia_padrao_id`: a cadência padrão do funil, com a chave composta da empresa (a cadência de outra empresa
  não cabe). `etapas_de_funil.usa_cadencia_padrao` diz se a etapa aberta sem cadência própria usa a padrão. Começa
  verdadeiro nas etapas abertas, menos na primeira de cada funil, e falso no ganho e no perdido. A etapa de nutrição
  do lead frio não usa a padrão (a regra do lead frio já põe o negócio na cadência de nutrição); isso fica no código.

## 85. Venda sem humano (10/12/2026)

- `canais_de_contato.venda_sem_humano` liga a opção no canal (desligada por padrão). Ligada, o canal precisa do valor
  máximo por negócio (`canais_de_contato_venda_sem_humano_tem_valor`). As condições (`condicoes_sem_humano`, até 2.000
  caracteres) vão em toda proposta do agente, e `resumo_sem_humano_para` guarda até 5 pessoas que recebem o resumo
  diário. É um array de ids sem chave estrangeira, como os outros arrays de pessoas: quem sai da empresa só deixa de
  receber (o código cruza com os vínculos ativos), e sem ninguém ativo o resumo vai aos administradores.
- `resumos_da_venda_sem_humano` marca o resumo já mandado (um por canal e dia, na chave primária), com RLS pela
  empresa ativa e chave composta para o canal. `empresas_com_venda_sem_humano()` (SECURITY DEFINER, só ids) diz à
  verificação de 15 em 15 minutos quais empresas olhar, como `empresas_com_cadencias()`.
- O motivo `acima_do_valor_maximo` entrou na passagem da conversa, e o tipo `resumo_da_venda_sem_humano` nos avisos.

## 86. Base do financeiro: plano de contas, centros de custo e contas (10/12/2026)

- Três tabelas novas (`categorias_financeiras`, `centros_de_custo` e `contas_financeiras`), todas com `empresa_id`,
  RLS forçado pela empresa ativa e sem política de DELETE: nada se apaga, só arquiva (decisão 0084).
- O plano de contas é uma árvore de até 3 níveis. A categoria de cima é da mesma empresa (chave composta
  `(empresa_id, categoria_pai_id)`), e o gatilho `categoria_financeira_na_arvore` calcula o nível, exige o mesmo tipo
  da mãe, barra o 4º nível (contando as filhas de quem muda de lugar) e barra ciclos. O gatilho
  `categoria_financeira_leva_as_filhas` leva o tipo e o nível às filhas quando a mãe muda. Código opcional, único
  na empresa.
- O centro de custo liga a um projeto ou a um contato, nunca aos dois (CHECK), com chaves compostas que viram nulo se
  o projeto ou o contato sumir.
- A conta guarda agência, número, saldo inicial e a data dele como `[sensivel]`: o servidor só os manda para quem
  tem `ver_sensiveis` no financeiro (administrador e gestor da área, decisão 0084). Uma conta padrão para receber por
  moeda (índice único parcial), e arquivar tira a marca.

## 87. Contas a pagar e a receber: lançamentos, baixas e comprovantes (10/12/2026)

- Três tabelas novas (`lancamentos_financeiros`, `baixas_financeiras` e `comprovantes_financeiros`), todas com
  `empresa_id`, RLS forçado pela empresa ativa e sem política de DELETE: o lançamento é cancelado com motivo e a baixa
  é estornada com motivo; o comprovante não muda nem sai (decisão 0085).
- "Atrasado" não é gravado: é a situação `em_aberto` com o vencimento antes de hoje, no fuso da empresa. Assim o
  relógio não precisa de rotina para virar a situação, e os testes usam datas passadas e futuras.
- As parcelas de um parcelamento são lançamentos ligados pelo `grupo_de_parcelas_id`, com o número da parcela único
  no grupo (índice único parcial). Mudar ou cancelar "esta e as seguintes" alcança as parcelas do mesmo grupo, do
  número para a frente, ainda em aberto.
- O lançamento aceita várias baixas (pagamento parcial). O que foi pago é a soma das baixas não estornadas, do valor
  pago menos juros e multa mais desconto; a situação vira `pago` quando cobre o valor, e volta a `em_aberto` no
  estorno. O CHECK amarra `pago` à data do pagamento e `cancelado` à data e ao motivo; o da baixa amarra o estorno à
  data, a quem estornou e ao motivo.
- Categoria, centro de custo, conta e o contato, o negócio e o projeto ligados são da mesma empresa (chaves compostas
  `(empresa_id, ...)`); contato, negócio e projeto viram nulo se sumirem. Responsável, quem lançou e quem deu baixa são
  vínculos da empresa (chave composta com `vinculos`).
- O valor do lançamento é `[sensivel]` e nunca entra na auditoria. O comprovante guarda só o caminho no depósito
  (`financeiro/<empresa>/<id>`), o tipo (JPEG, PNG, WebP ou PDF) e o tamanho (até 25 MB).
- `avisou_vencendo_em` e `avisou_vencido_em` ficam para os avisos de vencimento (segunda parte da M10-02), para não
  avisar duas vezes.
- Com estas três tabelas o banco passou de 600 objetos, e subir ou voltar todas as migrações numa transação só
  (seção 6) estourou as 64 travas por transação do padrão do PostgreSQL ("out of shared memory"). O banco local e o
  da verificação do GitHub passam a ter `max_locks_per_transaction = 256`. A produção sobe só as migrações novas e
  não precisa; uma instalação nova do zero precisa do mesmo ajuste.

## 88. Meu financeiro, repetir todo mês e avisos de vencimento (11/12/2026)

- Três tabelas novas (`repeticoes_financeiras`, `reembolsos` e `dados_para_receber`), todas com `empresa_id` e RLS
  forçado pela empresa ativa. Repetições e reembolsos não têm DELETE (a repetição é encerrada, o pedido é recusado);
  os dados para receber a pessoa pode apagar, e saem junto com o vínculo.
- O lançamento ganhou `repeticao_id`, com um lançamento por repetição e competência (índice único parcial). Assim a
  rotina pode rodar de novo sem gerar o mesmo mês duas vezes (`on conflict do nothing`), e a repetição guarda até onde
  já gerou (`gerada_ate`). Um lançamento não é ao mesmo tempo parcela e repetição (CHECK).
- O pedido de reembolso guarda o próprio comprovante (caminho no depósito, tipo e tamanho), a decisão (quem e quando,
  amarrados à situação por CHECK), o motivo da recusa e a conta a pagar criada na aprovação (uma por pedido). Quando
  vem de um agente, guarda o arquivo do Telegram usado, único por empresa, para o mesmo recibo não virar dois pedidos.
- Os dados para receber (chave Pix, banco, agência, conta e titular) são `[sensivel]`: só a pessoa e quem vê os dados
  sensíveis do financeiro os leem. Valores e chaves nunca entram na auditoria nem nos webhooks.
- Duas funções como dono do banco, só com ids, para a rotina que roda a cada minuto em todas as empresas:
  `lancamentos_para_avisar(agora)` (em aberto, a partir das 8h no fuso de cada empresa, que vencem hoje ou amanhã ou já
  venceram e ainda não avisaram) e `repeticoes_para_gerar(agora)` (ativas com meses a gerar até dois à frente). O
  `avisou_*_em` é marcado no mesmo UPDATE que escolhe quem avisar, para dois processos não avisarem duas vezes.
- Gatilho `avisos_de_webhook_do_lancamento`, como o das propostas (seção 76): `lancamento.criado` no INSERT e
  `lancamento.pago` e `lancamento.cancelado` na troca de situação, gravados na mesma transação e só com os ids.
- Avisos novos: `lancamento_vencendo`, `lancamento_vencido`, `reembolso_pedido`, `reembolso_decidido` e
  `reembolso_pago`.


## 89. Transferências entre contas, saldo e fluxo de caixa (11/12/2026)

- Uma tabela nova, `transferencias_financeiras`, com `empresa_id` e RLS forçado pela empresa ativa, sem DELETE: a
  transferência errada é estornada com motivo (quem e quando, amarrados por CHECK), como as baixas (seção 87).
- As duas contas são da mesma empresa (chaves estrangeiras compostas), diferentes (CHECK) e da mesma moeda: o gatilho
  `transferencias_financeiras_moeda` recusa a moeda diferente, porque uma conta tem uma moeda só e o saldo soma por
  moeda, sem converter. A tela e a API já recusam antes, com uma mensagem clara.
- Saldo e fluxo de caixa **não são gravados**: saem na consulta, do saldo inicial de cada conta (no começo do dia dele),
  das baixas e das transferências desse dia em diante (sem as estornadas) e, no previsto, do que falta dos lançamentos
  em aberto. Assim não há total para ficar fora de sincronia quando uma baixa é estornada.
- A conta criada sem o dia do saldo inicial passa a usar hoje no fuso da empresa, e não o dia do servidor (que no fim da
  tarde do Brasil já é amanhã e deixava de fora as baixas do dia).
- O valor é `[sensivel]`: nunca vai à auditoria, que guarda só as duas contas.

## 90. Conta de pagamentos e avisos do gateway (11/12/2026)

- Duas tabelas novas, `contas_de_pagamentos` e `avisos_de_pagamento`, com `empresa_id` e RLS forçado pela empresa
  ativa, sem DELETE: a conta desligada fica (os avisos já recebidos continuam presos a ela).
- Uma conta por gateway por empresa (UNIQUE). A chave de API vai cifrada pelo cofre da empresa (decisão 0021), com o
  rótulo amarrado ao id da conta: copiada para outra conta ou outra empresa, não abre. Do token dos avisos só fica o
  SHA-256; o token sai uma vez, no cadastro do endereço no gateway.
- A conta aponta para uma conta do financeiro (a carteira do gateway, tipo `carteira_de_pagamento`), criada ao ligar,
  onde vão cair as baixas automáticas.
- Os avisos são únicos por conta e id do evento: o repetido faz `on conflict do update` só em `vezes` e
  `ultima_vez_em`, e a resposta diz que é repetido. O corpo é `[sensivel]` (tem dados do cliente e valores) e nunca
  sai para a tela, que vê só o evento, a cobrança e a situação.
- A rota pública acha a empresa pela função `conta_de_pagamentos_do_aviso(conta)` (dono do banco, só a empresa, o
  gateway, a situação e o resumo do token), como a página pública da proposta (seção 76). A comparação do token é em
  tempo constante; com o token errado nada é guardado.

## 91. Baixa automática pelos avisos do gateway (11/12/2026)

- A baixa e o lançamento podem vir de um aviso do gateway, sem pessoa: `baixas_financeiras.aviso_de_pagamento_id` (com
  `feita_por` vazia; CHECK de que só um dos dois existe) e `lancamentos_financeiros.aviso_de_pagamento_id` (a tarifa do
  gateway). Índices únicos parciais garantem uma baixa por aviso e lançamento e uma tarifa por aviso, mesmo com dois
  processos ao mesmo tempo.
- `avisos_de_pagamento` ganhou o lançamento da cobrança (pela referência que vai ao gateway).
- `contas_de_pagamentos.conferida_em` e a função `contas_de_pagamentos_para_conferir(agora)` (dono do banco, só ids):
  escolhe as contas ligadas a conferir de 6 em 6 horas e marca a hora no mesmo UPDATE, para duas cópias da API não
  conferirem duas vezes.
- Avisos novos: `pagamento_recebido`, `pagamento_estornado` e `pagamentos_com_falha`.

## 92. Cobranças no gateway (11/12/2026)

- `cobrancas`: a cobrança gerada no gateway para um lançamento a receber, com a situação que os avisos atualizam. Um
  índice único parcial deixa uma só em andamento por lançamento (as canceladas e estornadas ficam no histórico); a
  segunda via aponta para a que substituiu (`substitui_id`). Sem DELETE: cancelar é UPDATE.
- `clientes_no_gateway`: o cliente criado no gateway para um contato, uma vez por conta de pagamentos.
- `contas_de_pagamentos` ganhou juros ao mês, multa e desconto até o vencimento, que vão em cada cobrança.

## 93. Links de pagamento avulsos e envio da cobrança (11/12/2026)

- `links_de_pagamento`: o link avulso criado no gateway, com valor fixo ou o preço do item do catálogo, a categoria e
  o responsável dos lançamentos que nascem dele. Sem DELETE: desativar é UPDATE (as cobranças que vieram dele apontam
  para ele).
- `cobrancas` ganhou `link_de_pagamento_id` (o pagamento que chegou por um link vira um lançamento a receber com a
  cobrança dele, e a baixa segue a de sempre) e `enviada_em`/`enviada_por` (a última vez que uma pessoa mandou a
  cobrança ao contato pela conversa).

## 94. Cobrança gerada pelo aceite da proposta (11/12/2026)

- `propostas` ganhou as condições de pagamento (`parcelas`, `forma_de_pagamento`, `dias_para_pagar`) e
  `lancamento_id`, a conta a receber que o aceite criou (a primeira parcela). Com a linha travada no aceite, ela
  garante que o aceite repetido não duplica. Se o lançamento for apagado, só `lancamento_id` volta a nulo.
- `funis` ganhou `gerar_cobranca_ao_aceitar` e `categoria_da_receita_id`.
- `cobrancas`: a regra `cobrancas_enviada_diz_quem` virou `cobrancas_enviada_diz_quando`, que aceita o envio feito
  pelo sistema (com `enviada_em` e sem `enviada_por`). Ver decisão 0089.

## 95. Contratos recorrentes (11/12/2026)

- `contratos_financeiros`: o contrato com o cliente, com a periodicidade, o dia do vencimento, a vigência
  (`fim_da_vigencia` nulo é sem prazo), a renovação, o reajuste anual, a antecedência e o `proximo_vencimento`, que a
  rotina avança. Não tem política de apagar: encerrado fica para o histórico.
- `itens_dos_contratos_financeiros`: os itens com o nome e o preço do momento (a posição é única e adiável, para
  reordenar numa transação).
- `lancamentos_financeiros.contrato_id`, com o índice único `(empresa_id, contrato_id, competencia)`: um período por
  competência, nunca em dobro.
- `contratos_para_gerar(agora)`: `SECURITY DEFINER`, devolve só os ids dos contratos ativos com período a lançar, para
  a rotina atravessar as empresas. Ver decisão 0090.

## 96. Contratos: cobrança, reajuste e avisos (11/12/2026)

- `contratos_financeiros` ganhou `forma_de_pagamento` (a da cobrança de cada período), o reajuste que espera
  confirmação (`reajuste_pendente` e `reajuste_pendente_percentual`, com a regra de só existir com reajuste),
  `reajuste_conferido_em` (o mês do reajuste já conferido, para avisar uma vez por ano), `ultimo_reajuste_em` e
  `avisou_fim_em` (o fim da vigência que já teve o aviso de 30 dias).
- `contratos_para_gerar` passou a trazer também o contrato com o reajuste a conferir; `contratos_para_avisar` traz o
  fim da vigência a 30 dias. As duas são `SECURITY DEFINER` e devolvem só ids.
- `avisos` ganhou os tipos `contrato_reajuste`, `contrato_terminando`, `contrato_renovado` e `contrato_sem_cobranca`.
  Ver decisão 0090.

## 97. Régua de cobrança (11/12/2026)

- `reguas_de_cobranca` (a régua da empresa: nome, ligada, padrão, hora do envio) e `passos_de_regua` (dias em
  relação ao vencimento, texto pronto ou orientação, um passo por dia). Uma régua padrão por empresa (índice único
  parcial). Sem DELETE: desligar é a situação; os passos são trocados inteiros.
- `envios_de_regua`: cada lembrete que saiu (a mensagem, ou a execução do agente que escreve) ou que ficou de fora
  (`pulado`), um por passo de cada cobrança (índice único), com o contato para o limite por semana.
- `lancamentos_financeiros` ganhou `regua_parada_em`, `regua_parada_motivo` (juntos) e `regua_retomada_em`;
  `contratos_financeiros` ganhou `regua_id` (a régua própria).
- `execucoes_de_agente.tipo_de_atendimento` aceita `regua`; `avisos` ganhou o tipo `regua_parada`.
- `empresas_com_regua()` é `SECURITY DEFINER` e devolve só ids. Ver decisão 0091.

## 98. Caixa única de arquivos recebidos (11/12/2026)

- `arquivos_do_telegram` virou `arquivos_recebidos` (os dados e os ids ficam), com `canal` (telegram, whatsapp ou
  app). `id_no_telegram` virou `id_no_canal` (`[sensivel]`, só no canal telegram) e entrou `caminho` (o arquivo
  guardado no depósito pelo WhatsApp e pelo app). O banco confere: o caminho é sempre `caixa/<empresa>/<arquivo>`,
  nunca há número e caminho juntos, e o arquivo esperando tem de onde vir. O limite subiu para 25 MB (o dos anexos).
- A situação nova `usado` marca o arquivo que virou comprovante de reembolso (um uso por arquivo); os comprovantes que
  já existiam passaram a `usado` na migração. O guardado sai do depósito pela fila `arquivos_para_apagar` quando é
  usado ou vence.
- `anexos.canal` aceita `whatsapp`. `reembolsos.arquivo_do_telegram_id` fica com o nome, mas vale para qualquer canal.
- Compatível com a versão anterior da API (decisão 0044): a visão `arquivos_do_telegram` (`security_invoker`, sem
  DELETE, `WITH CHECK OPTION`) mostra só os do Telegram com os nomes antigos, e `canal` tem o padrão `telegram` para o
  que a versão anterior grava por ela. A visão e o padrão saem numa migração futura, depois que a produção passar
  desta versão.
- `empresas_com_telegram_pendente()` lê a tabela nova (o aviso pelo Telegram só para o que veio pelo Telegram) e
  `empresas_com_anexos_para_cuidar()` acha também os guardados vencidos. As duas continuam `SECURITY DEFINER` e
  devolvem só ids. Ver decisão 0092.

## 99. O agente aprova reembolsos e dá baixa (11/12/2026)

- `regras_financeiras_dos_agentes`: uma linha por empresa com o teto de valor (em centavos de real) acima do qual a
  decisão de reembolso e a baixa pedidas a um agente sempre vão para uma pessoa. Teto nulo (ou sem linha): tudo vai
  para uma pessoa. Só o administrador muda, pela tela do financeiro. Sem DELETE: tirar o teto é deixar nulo.
- `reembolsos.decidido_por_agente_id` e `baixas_financeiras.feita_por_agente_id`: o agente que decidiu ou deu a baixa.
  A pessoa por trás continua em `decidido_por` e `feita_por` (quem pediu ao agente, ou quem aprovou o pedido), e a
  baixa com agente sempre tem a pessoa (CHECK).
- `tem_segundo_fator(pessoa)` é `SECURITY DEFINER` e devolve só sim ou não, e só para quem tem vínculo ativo na
  empresa ativa: a baixa pelo agente exige, como a tela, que quem pede e o responsável pelo agente tenham a
  verificação em duas etapas ligada. Compatível com a versão anterior da API (decisão 0044): tabela nova, colunas
  novas que aceitam nulo e uma função nova. Ver decisão 0095.

## 100. Os e-mails ao cliente da venda e da fatura (12/12/2026)

- `emails_aos_contatos`: a fila e o registro dos e-mails que a empresa manda ao contato pelo Mago OS, a venda fechada
  (no aceite da proposta) e a fatura de cada período do contrato. Nasce na mesma transação do aceite ou do período,
  "pendente" com o e-mail principal do contato, ou "sem_email" (com o motivo) quando o contato não tem e-mail. A
  rotina manda e marca "enviado"; depois de 3 tentativas, "falhou", e o aviso `email_ao_cliente_falhou` vai ao
  responsável pela conta (sem ele ativo, a quem cuida do financeiro).
- `lancamento_ids` guarda as contas do e-mail (as parcelas da venda, ou o período), com índice GIN para a ficha da
  conta achar os e-mails dela. `para` é `[pessoal]`: o e-mail do contato no momento do envio. Sem DELETE: o registro
  sai com o contato ou a empresa.
- `empresas.email`: o e-mail da empresa para os clientes, preenchido em Dados da empresa. A resposta dos e-mails ao
  cliente vai para ele; vazio, para o e-mail de quem cuida da conta. Na auditoria fica só que mudou.
- `emails_para_enviar(agora)` é `SECURITY DEFINER` e devolve só ids, como as outras rotinas. Compatível com a versão
  anterior da API (decisão 0044): tabela, função e coluna novas (que aceita nulo, e a versão anterior não manda) e um
  tipo de aviso a mais. Ver decisão 0096.

## 101. Os canais da cobrança e as regras próprias da régua (12/12/2026)

- `regras_da_cobranca`: uma linha por empresa, com os canais em que a cobrança vai ao cliente (`whatsapp`, a conversa
  no WhatsApp ou no chat do site, e `email`), o horário de silêncio, os dias da semana em que a régua pode mandar
  (0 domingo a 6 sábado) e o limite de lembretes por contato por semana. Sem linha, valem os valores iniciais (todos
  os canais, silêncio das 20h às 8h, sem domingo, 7 por semana). Separada de `regras_de_cadencia`: as cadências de
  vendas deixam de contar os lembretes da régua, e a régua deixa de usar as regras delas. Sem DELETE.
- `funis.canais_da_cobranca`, `contratos_financeiros.canais_da_cobranca` e `passos_de_regua.canais`: a troca dos
  canais no funil (o aceite das vendas dele), no contrato (a fatura e a régua das contas dele) e no passo da régua.
  Nulo herda: passo, contrato, funil do negócio e empresa. O CHECK aceita só os canais conhecidos, de 1 a 2.
- `emails_aos_contatos` ganha o tipo `lembrete_da_regua`, com `assunto` (`[empresa]`) e `texto` (`[pessoal]`, já com
  o nome do contato) prontos, e a chave única `(empresa_id, id)` para a chave composta de `envios_de_regua.email_id`.
- `envios_de_regua.email_id` aponta o e-mail do lembrete, e `de_fora` guarda o canal que ficou de fora e o motivo
  (sem conversa, sem e-mail, sem agente ligado). O passo pulado continua sem mensagem, execução nem e-mail.
- Compatível com a versão anterior da API (decisão 0044): tabela e colunas novas que aceitam nulo, um tipo a mais e
  CHECKs só mais largos. Ver decisão 0097.

## 102. Apagar o rascunho da proposta que nunca foi enviado (12/12/2026)

- `propostas` ganha a política `propostas_apagar_rascunho`: DELETE só da linha da empresa ativa com
  `situacao = 'rascunho'` e `versao = 1`. As outras situações e o rascunho de versão nova continuam sem DELETE (a
  enviada é o histórico do que foi ao cliente). Os itens saem junto pelo ON DELETE CASCADE de `itens_da_proposta`; o
  rascunho nunca tem aceite, confirmação, contrato nem e-mail ligados.
- Compatível com a versão anterior da API (decisão 0044): só uma política a mais. Ver decisão 0098.

## 103. Mandar a cobrança por e-mail pela ficha da conta (12/12/2026)

- `emails_aos_contatos.tipo` aceita `envio_da_cobranca`: uma pessoa manda o link da cobrança por e-mail pela ficha
  da conta. Como o lembrete da régua, o e-mail pendente desse tipo precisa do assunto e do texto prontos (a regra
  `emails_aos_contatos_de_onde` passa a valer para os dois); os comentários do tipo, do assunto e do texto mudam junto.
- Compatível com a versão anterior da API (decisão 0044): só um valor a mais no CHECK. O caminho de volta apaga os
  e-mails desse tipo antes de voltar o CHECK. Ver decisão 0099.

## 104. Os chamados do atendimento (13/12/2026)

- `chamados`: o pedido do cliente, com `numero` único por empresa, o contato e a organização (chaves compostas para
  `contatos`), prioridade, situação, origem, o agente que atende, os itens ligados (negócio, projeto, contrato, conta) e
  o chamado anterior. `responsavel_pessoa_id` é obrigatório e o gatilho `chamado_com_dono` recusa pessoa que não esteja
  ativa na empresa (regra 13). CHECKs amarram a situação às datas (resolvido e fechado). Sem DELETE.
- `conversas_de_chamado`: as conversas ligadas, com chaves compostas para os dois lados.
- `acontecimentos_de_chamado`: a linha do tempo, só SELECT e INSERT; o texto (`[pessoal]`) só nas respostas, notas e
  mensagens do cliente; os detalhes nunca levam texto livre.
- `configuracoes_do_atendimento`: uma linha por empresa, com os dias para fechar sozinho (padrão 3, de 1 a 30).
- `chamados_para_fechar(agora)`: SECURITY DEFINER, devolve só ids dos resolvidos vencidos, até 500 por vez.
- `avisos.tipo` aceita `chamado_para_voce`, e `webhooks.eventos` aceita `chamado.criado`,
  `chamado.mudou_de_situacao` e `chamado.resolvido`, gravados pelo gatilho `avisos_de_webhook_do_chamado` só com ids.
- Compatível com a versão anterior da API (decisão 0044): tabelas novas e CHECKs só mais largos. O caminho de volta
  tira os eventos dos webhooks e os avisos antes de voltar os CHECKs. Ver decisão 0102.

## 105. Os anexos dos chamados (14/12/2026)

- `anexos_de_chamado`: imagens e PDF de cada chamado (até 25 MB), com o caminho no depósito e quem mandou (pessoa,
  agente ou contato, no máximo um). Só SELECT e INSERT, como os comprovantes do financeiro; o arquivo já chega
  conferido pelo antivírus.
- `acontecimentos_de_chamado.tipo` aceita `anexou` (os detalhes levam só o id do anexo e o formato).
- Compatível com a versão anterior da API (decisão 0044): tabela nova e CHECK só mais largo. O caminho de volta apaga
  os acontecimentos `anexou` antes de voltar o CHECK. Ver decisão 0102.

## 106. Filas, categorias e prazos do atendimento (14/12/2026)

- `filas_de_atendimento` (uma padrão por empresa, por índice único parcial) e `membros_da_fila` (pessoa ou agente, com
  a disponibilidade e a vez do rodízio). A FK das pessoas aponta para `vinculos (empresa_id, pessoa_id)`: ninguém de
  outra empresa entra numa fila.
- `categorias_de_chamado` em dois níveis (o gatilho `categoria_de_dois_niveis` confere), sem DELETE.
- `regras_de_prazo`, única por prioridade, categoria e contrato (`NULLS NOT DISTINCT`), e `feriados_do_atendimento`.
- `configuracoes_do_atendimento` ganha o horário (jsonb, nulo é o padrão) e o percentual do aviso.
- `chamados` ganha a categoria, a fila, `na_fila` e o relógio do prazo: os minutos copiados da regra, os minutos já
  contados, desde quando conta, os prazos, os momentos dos avisos, as marcas de aviso dado e de estouro.
- `chamados_com_prazo_para_avisar(agora)` é SECURITY DEFINER e devolve só ids, como `chamados_para_fechar`.
- Avisos novos: `chamado_na_fila`, `prazo_do_chamado_perto` e `prazo_do_chamado_estourado`.
- Compatível com a versão anterior da API (decisão 0044): tabelas novas e colunas com padrão. Ver decisão 0103.

## 107. A ficha do chamado: canal da resposta, respostas prontas, juntar, dividir e tarefa (14/12/2026)

- `respostas_prontas` (as da caixa, M8-04) ganha `categoria_id` (FK composta com a empresa; nula: todas).
- `chamados` ganha `juntado_em_id` (só fechado, e nunca ele mesmo) e `dividido_de_id`, as duas com FK composta.
- `tarefas_de_chamado` liga as tarefas criadas a partir do chamado (RLS pela empresa, apaga junto com qualquer lado).
- `acontecimentos_de_chamado` aceita `juntou`, `foi_juntado`, `dividiu`, `veio_de` e `criou_tarefa`.
- `emails_aos_contatos` aceita o tipo `resposta_do_chamado`, com `chamado_id`, o assunto e o texto (até 10 mil
  caracteres) e sem contas a receber (`lancamento_ids` vazio só nesse tipo).
- Tempo real: `chamados`, `acontecimentos_de_chamado` e `conversas_de_chamado` avisam a tela pelo canal
  `mago_mudancas` com o tipo `chamado` e só o id (a tela busca pela rota, que confere a permissão).
- Compatível com a versão anterior da API (decisão 0044): colunas novas com nulo e tipos a mais. Ver decisão 0104.

## 108. O chamado a partir das conversas (14/12/2026)

- `canais_de_contato` ganha `abre_chamado` (o canal de suporte), `categoria_do_chamado_id` e `fila_do_chamado_id`, com
  FK composta com a empresa e `ON DELETE SET NULL` só da coluna. O número da equipe nunca abre chamado (CHECK).
- `acontecimentos_de_chamado` ganha um índice único parcial pela mensagem da conversa (`detalhes ->> 'mensagemId'`),
  nos tipos `resposta` e `mensagem_do_cliente`: a mesma mensagem entra uma vez só no mesmo chamado, mesmo quando o
  provedor manda o aviso de novo.
- Nenhuma tabela nova; a RLS das duas tabelas segue a mesma.
- Compatível com a versão anterior da API (decisão 0044): colunas novas com padrão e um índice que a versão anterior
  não viola. Ver decisão 0105.

## 109. As respostas do agente que esperam uma pessoa no chamado (14/12/2026)

- Tabela nova `sugestoes_do_chamado`: a resposta do agente ao cliente quando o canal da conversa está em "sugere", e
  sempre no e-mail e no portal. Fica pendente até uma pessoa enviar (com ou sem mudança) ou descartar; uma pendente
  por chamado (índice único parcial), e a nova substitui a anterior.
- `empresa_id` com FK composta para o chamado, o agente, a conversa e quem decidiu; RLS com `ENABLE`, `FORCE` e a
  política pela `empresa_ativa()`.
- Aviso novo `sugestao_no_chamado`: o responsável pelo chamado tem uma resposta do agente para conferir (regra 13).
- Compatível com a versão anterior da API (decisão 0044): tabela nova e um tipo de aviso a mais. Ver decisão 0106.

## 110. O agente de suporte e a triagem do chamado novo (14/12/2026)

- `configuracoes_do_atendimento` ganha `agente_de_suporte_id`, com FK composta com a empresa e `ON DELETE SET NULL` só
  da coluna: apagar o agente desliga a triagem, sem apagar a configuração.
- `chamados` ganha `triagem` (pendente, feita ou falhou; nula sem triagem) e um índice parcial dos pendentes.
- Função `chamados_para_triar(limite)`, `SECURITY DEFINER` e só com ids, como a `chamados_para_fechar`: a rotina do
  sistema acha os pendentes de todas as empresas e trabalha cada um dentro da empresa dele (`comEmpresa`).
- Nenhuma tabela nova; a RLS segue a mesma. Compatível com a versão anterior da API (decisão 0044): colunas novas
  nulas. Ver decisão 0107.

## 111. A central de ajuda pública (14/12/2026)

- Tabelas novas, todas com `empresa_id`, `ENABLE` e `FORCE ROW LEVEL SECURITY` e a política com `empresa_ativa()`:
  `centrais_de_ajuda` (uma por empresa, com o endereço único entre todas), `categorias_da_ajuda`, `artigos_de_ajuda`,
  `imagens_de_artigo`, `trechos_de_artigo` (só dos publicados, com a mesma busca gerada da base de conhecimento) e
  `pedidos_da_central` (os votos e os "não achei", com o resumo do endereço de internet, nunca o endereço).
- As ligações são FKs compostas com a empresa. Apagar a categoria deixa o artigo sem categoria (`SET NULL` só da
  coluna); apagar o agente tira a marca de quem escreveu. Um artigo publicado sempre tem a data (`CHECK`).
- Funções `central_do_endereco(endereco)` (a empresa da central ligada, só o id) e `endereco_da_central_livre(endereco)`
  (sim ou não), as duas `SECURITY DEFINER`: a página pública ainda não tem empresa ativa, e o endereço é único entre
  todas as empresas.
- `avisos.tipo` ganha `artigo_sugerido`. Compatível com a versão anterior da API (decisão 0044): só tabelas novas e um
  tipo de aviso a mais. Ver decisão 0109.

## 112. A busca da central de ajuda no balão do site (14/12/2026)

- `canais_de_contato.mostrar_central` (`boolean`, padrão `false`): o balão do site mostra a busca da central de ajuda
  antes da conversa. Um `CHECK` deixa a opção só no balão (`provedor = 'site'`).
- Compatível com a versão anterior da API (decisão 0044): uma coluna com padrão. Ver decisão 0109, item 10.

## 113. O acesso do cliente ao portal (14/12/2026)

- `portais_do_cliente` (uma linha por empresa): no ar ou não, a entrada pelo WhatsApp e o acesso automático. O
  endereço e a cor vêm da central de ajuda (`centrais_de_ajuda`): um endereço público por empresa, e ligar o portal
  pede esse endereço.
- `acessos_ao_portal` (um por contato, `UNIQUE (empresa_id, contato_id)`): ativo ou tirado, o "vê tudo da organização"
  (padrão `false`), a origem (convite, chamado ou projeto) e o último acesso. Cliente do portal não ganha linha em
  `pessoas` nem em `vinculos`: não é usuário do plano.
- `sessoes_do_portal`: a sessão do cliente, separada de `acesso.sessoes` (a da equipe). O banco guarda só o resumo
  SHA-256 do cookie (`token_hash`, único). A sessão vale 7 dias sem uso e 30 no máximo; tirar o acesso encerra todas.
- `codigos_do_portal`: os links (convite, 72 horas; entrar, 15 minutos) e os códigos (WhatsApp e ação sensível, 10
  minutos, 5 tentativas), só com o resumo SHA-256 (`segredo_hash`, único). O código de ação sensível pertence a uma
  sessão (`CHECK`).
- `portal_do_endereco(text)` (`SECURITY DEFINER`, só o id): a rota pública acha a empresa pelo endereço da central, com
  o portal no ar e a empresa ativa. Todo o resto roda dentro da empresa, com a RLS.
- Gatilhos `chamados_acesso_ao_portal` e `contatos_de_projeto_acesso_ao_portal` (função
  `acesso_automatico_ao_portal`, sem `SECURITY DEFINER`, com a RLS de quem insere): com o portal no ar e o acesso
  automático ligado, o contato ativo do tipo pessoa ganha o acesso. `ON CONFLICT DO NOTHING`: um acesso tirado continua
  tirado.
- Compatível com a versão anterior da API (decisão 0044): só tabelas, funções e gatilhos novos. Ver decisão 0110.

## 114. Os projetos do cliente no portal (14/12/2026)

- `visivel_ao_cliente` (`boolean`, padrão `false`) em `projetos`, `listas` e `tarefas`: a equipe marca o que o cliente
  vê no portal. O padrão é nada visível.
- `comentarios_com_o_cliente`: a conversa pública de cada tarefa, separada de `comentarios_de_tarefa`. O autor é a
  pessoa da equipe ou o contato (no máximo um; os dois vazios são do sistema).
- `entregas_para_aprovar`: o recado, os anexos da tarefa (`anexo_ids`, até 20), o prazo e a situação. Uma pendente por
  tarefa (índice único parcial); a decidida tem a data (`CHECK`) e o ajuste tem o comentário (`CHECK`).
- `codigos_do_portal.finalidade` ganha `aprovar_entrega`, também presa à sessão (`CHECK`), com a entrega em `dado`.
- `entregas_sem_resposta(timestamptz)` (`SECURITY DEFINER`, só ids): a rotina do sistema acha as pendentes vencidas sem
  aviso em todas as empresas. O aviso roda dentro da empresa, com a RLS.
- `avisos.tipo` ganha `entrega_aprovada`, `ajuste_pedido`, `entrega_sem_resposta` e `comentario_do_cliente`.
- Compatível com a versão anterior da API (decisão 0044). Ver decisão 0112.

## 115. Faturas, propostas e contratos no portal (15/12/2026)

- `portais_do_cliente` ganha `mostra_faturas`, `mostra_propostas` e `mostra_contratos` (`boolean`, padrão `false`): a
  empresa liga cada aba do financeiro no portal.
- Nada mais muda: o portal lê `lancamentos_financeiros`, `cobrancas`, `propostas` e `contratos_financeiros` com a RLS e
  o alcance do cliente. A segunda via vira um chamado (tabela `chamados`, origem `portal`).
- Compatível com a versão anterior da API (decisão 0044). Ver decisão 0113.

## 116. A pesquisa de satisfação (15/12/2026)

- `configuracoes_do_atendimento` ganha `pesquisa_do_chamado_desde`, `pesquisa_da_entrega_desde` e
  `pesquisa_da_conversa_desde` (`timestamptz`, nulo é desligada), `minutos_antes_da_pesquisa` (padrão 60, até 2880) e
  `dias_entre_pesquisas` (padrão 7, de 1 a 90).
- Tabela nova `pesquisas_de_satisfacao`, com `empresa_id`, RLS ligada e forçada: a origem (chamado, entrega ou conversa,
  com índice único por origem), o contato, quem atendeu (pessoa ou agente), a situação (agendada, enviada, respondida
  ou pulada, com o motivo), o canal, o resumo do código do link (`token_hash`), a nota, o comentário e a marca para a
  melhoria. As verificações garantem a coerência (enviada tem data, canal e código; respondida tem nota; pulada tem
  motivo; a marca só com agente).
- Funções `SECURITY DEFINER` para a rotina entre empresas (`pesquisas_a_criar`, `pesquisas_devidas`) e para o link
  público (`pesquisa_do_link`): devolvem só ids, e o trabalho segue em `comEmpresa`.
- `emails_aos_contatos` aceita o tipo `pesquisa_de_satisfacao`, e `avisos` aceita o tipo `nota_baixa`.
- Compatível com a versão anterior da API (decisão 0044). Ver decisão 0114.

## 117. O suporte da plataforma (15/12/2026)

- `acesso.regras_da_plataforma` ganha `empresa_do_suporte_id` (a empresa que atende o suporte da plataforma; vazio
  desliga o botão). Só muda por `acesso.mudar_empresa_do_suporte(pessoa, empresa)`, que confere o Dono e o vínculo de
  administrador; `acesso.empresa_do_suporte()` devolve só o id. As duas são `SECURITY DEFINER`, só para `mago_acesso`.
- `chamados` aceita a origem `plataforma` e ganha `pessoa_solicitante_id` (quem pediu, de qualquer empresa),
  `empresa_de_origem_id` e `contexto_do_pedido` (a tela, o rastreio e os últimos passos), com índice por pessoa. O
  chamado fica na empresa do suporte, com a RLS de sempre: a empresa de onde a pessoa pediu não vê nada.
- Compatível com a versão anterior da API (decisão 0044). Ver decisão 0116.

## 118. O aviso da triagem que falhou (15/12/2026)

- `avisos` aceita o tipo `triagem_falhou`: quando a triagem do chamado não roda (a conta de IA sem acesso, o limite do
  plano, o modelo fora do ar), a pessoa responsável pelo agente de suporte recebe um aviso, no máximo um por hora, e
  o chamado ganha uma nota com o motivo. Antes, a falha ficava em silêncio.
- Compatível com a versão anterior da API (decisão 0044). Ver decisão 0117.

## 119. A confirmação do "não achei" (16/12/2026)

- `emails_aos_contatos` aceita o tipo `confirmacao_do_chamado`: o e-mail que confirma ao cliente que o pedido feito
  pelo "não achei" da central de ajuda chegou. Como a resposta do chamado, exige `chamado_id`, assunto e texto e não
  leva contas. Migração 0116, sem mudar o isolamento entre empresas.
- Compatível com a versão anterior da API (decisão 0044). Ver decisão 0118.

## 120. Apagar o anexo do chamado (16/12/2026)

- `anexos_de_chamado` ganha a política de DELETE na empresa ativa e o gatilho `anexos_de_chamado_deixam_arquivo`, que
  põe o caminho do arquivo em `arquivos_para_apagar` (a mesma função dos anexos das tarefas, seção 28). Quem pode
  apagar (quem anexou, o administrador e o gestor do atendimento) a API confere.
- `acontecimentos_de_chamado` aceita o tipo `apagou_anexo`, com só o id e o formato do arquivo nos detalhes.
- Migração 0117, sem mudar o isolamento entre empresas. Compatível com a versão anterior da API (decisão 0044). Ver
  decisão 0119.

## 121. As memórias dos agentes (17/12/2026)

- `memorias`: frases de até 500 caracteres num escopo (`empresa`, `area`, `pessoa`, `agente` ou `contato`), com o dono
  do escopo conferido pelo banco (`memorias_dono_do_escopo`), quem gravou (pessoa ou agente), a pessoa que pediu, a
  origem, "não verificada" (só no escopo `contato`, `memorias_de_fora_so_no_contato`), "não conferida", a validade e a
  situação (`conferindo`, `ativa`, `aguardando_aprovacao`, `recusada` ou `apagada`). O texto é `[pessoal]` e chega ao
  banco já com CPF, cartão e senhas mascarados pela API. Uma coluna de busca de texto gerada pelo banco (a mesma
  configuração `portugues_sem_acento` da base de conhecimento, seção 83).
- A memória do contato, da pessoa (pelo vínculo) e do agente some junto com o dono (ON DELETE CASCADE): apagar um
  contato leva as memórias dele na hora (LGPD). A apagada pela tela fica 30 dias e depois uma rotina apaga de vez.
- `versoes_da_memoria`: o texto e a validade anteriores a cada mudança, para o desfazer.
- `memorias_usadas`: o recibo de quais memórias foram para o contexto de cada execução.
- Duas funções da rotina do sistema passam por cima do isolamento, como a da triagem (seção 118):
  `memorias_para_conferir` devolve só os ids das memórias que esperam a conferência do modelo (a que não conseguiu
  conferir espera uma hora, em `tentou_conferir_em`), e `apagar_memorias_de_vez` apaga as apagadas há mais de 30 dias.
  As duas estão na lista conferida de `regras-do-banco.test.ts`.
- `avisos` aceita `memoria_para_aprovar` (a memória espera quem aprova, sem prazo) e `resumo_da_memoria`.
- As três tabelas levam a empresa, com RLS por `empresa_ativa()` (ENABLE e FORCE). Migração 0118, compatível com a
  versão anterior da API (decisão 0044): tabelas novas, duas funções e dois tipos de aviso. Ver decisão 0120.

## 122. O resumo semanal da memória dos agentes (17/12/2026)

- `empresas_para_o_resumo_da_memoria(agora)` (SECURITY DEFINER, só ids) acha as empresas em que é segunda-feira a
  partir das 8h no fuso da empresa, a memória mudou nos últimos 7 dias ou há memória esperando aprovação, e ninguém
  recebeu o aviso `resumo_da_memoria` nos últimos 6 dias. O próprio aviso marca o envio: nenhuma coluna nova.
- A rotina do sistema manda o resumo da empresa aos administradores e o de cada área ao gestor dela; os dois tipos de
  aviso da memória entram também na central de prioridades. Está na lista conferida de `regras-do-banco.test.ts`.
- Migração 0119, compatível com a versão anterior da API (decisão 0044): só uma função nova. Ver decisão 0120.

## 123. A busca por significado (17/12/2026)

- A extensão `vector` (pgvector, que já vinha na imagem do banco) e, em `trechos_de_conhecimento`,
  `trechos_de_artigo` e `memorias`, as colunas `vetor vector(384)` e `vetor_modelo` (as duas juntas ou nenhuma), com
  índice HNSW por distância de cosseno. Nenhuma tabela nova: as linhas continuam com a empresa e a mesma RLS.
- Ao refazer os trechos de um documento ou artigo, o trecho igual ao de antes (mesma seção e texto) herda o vetor;
  mudar o texto de uma memória limpa o vetor dela (gatilho `memorias_limpar_vetor`).
- `vetores_pendentes(modelo, limite)` (SECURITY DEFINER, só ids) acha, em todas as empresas, o que não tem vetor do
  modelo atual; a rotina do sistema grava os vetores pelo serviço vetores. Está na lista conferida de
  `regras-do-banco.test.ts`.
- Migração 0120, compatível com a versão anterior da API (decisão 0044): colunas que aceitam nulo, uma função e um
  gatilho. Ver decisão 0121.

## 124. A memória de relacionamento (18/12/2026)

- `episodios_de_contato`, `fatos_de_contato`, `provas_de_fato`, `resumos_de_conversa` e `fatos_usados`, todas com a
  empresa e a mesma RLS. Os episódios, as provas e os fatos caem em cascata com o contato (LGPD); o episódio também
  cai com a conversa, o chamado ou o negócio de origem.
- O episódio não muda depois de gravado (gatilho `episodios_de_contato_nao_mudam`; só a extração e o contato, ao
  juntar dois contatos, mudam). Um episódio por origem e momento (índice único), para a rotina não repetir.
- Apagar a última prova apaga o fato (gatilho `provas_de_fato_ultima_leva_o_fato`), e o compromisso apagado leva a
  tarefa dele, se ainda estiver aberta (gatilho `fatos_de_contato_levam_a_tarefa`).
- `empresas.memoria_de_relacionamento_desde`: só o que aconteceu depois vira episódio.
- `episodios_a_criar(limite)` e `episodios_para_extrair(limite)` (SECURITY DEFINER, só ids) acham o trabalho da rotina
  em todas as empresas. Estão na lista conferida de `regras-do-banco.test.ts`.
- Migração 0121, compatível com a versão anterior da API (decisão 0044): tabelas novas, uma coluna com padrão e
  funções. Ver decisão 0122.

## 125. A memória de relacionamento, parte 2 (18/12/2026)

- O gatilho `tarefas_cumprem_compromissos`: concluir a tarefa de um compromisso o cumpre; cancelar, cancela.
- `aprendizados_de_perda` (com a empresa e a mesma RLS): no máximo uma memória da empresa por motivo de perda. Se a
  equipe apagar a memória, o registro fica e o motivo não volta a gerar outra. Apagar um contato não apaga o
  aprendizado (decisão 0122, pergunta E).
- `conversas_com_contatos.resumo_tentou_em`: o resumo corrido sem modelo espera uma hora.
- `conversas_para_resumir(limite)` e `motivos_para_aprender(limite)` (SECURITY DEFINER, só ids), na lista conferida de
  `regras-do-banco.test.ts`.
- Migração 0122, compatível com a versão anterior da API (decisão 0044).

## 126. A ficha viva do contato (18/12/2026)

- `fichas_de_contato` (com a empresa e a mesma RLS): uma por contato, com o cartão curto (até 600 caracteres), a ficha
  (até 4.000), os pontos de atenção e os fatos que entraram. Cai em cascata com o contato.
- `fatos_de_contato.corrigido_por` e `corrigido_em`: o fato que a equipe corrigiu ou acrescentou vale mais, e a extração
  não o encerra. Um fato corrigido nunca fica "não verificado".
- Apagar um fato deixa a ficha velha (gatilho `fatos_de_contato_envelhecem_a_ficha`); sem fato nenhum, a ficha some.
- `contatos.ficha_tentou_em`: a ficha que falhou espera uma hora.
- `fichas_para_refazer(limite)` (SECURITY DEFINER, só ids), na lista conferida de `regras-do-banco.test.ts`.
- Migração 0123, compatível com a versão anterior da API (decisão 0044). Ver decisão 0123.

## 127. A manutenção de madrugada da memória e as ligações por indício (18/12/2026)

- `sugestoes_de_juntar` (com a empresa e a mesma RLS): pares de contatos que parecem o mesmo (`identificador` ou
  `nome_e_pista`), com o par em ordem (`contato_a < contato_b`) e único. Pendente, juntada ou descartada; a descartada
  não volta. Cai em cascata com os contatos. Quem junta é sempre uma pessoa.
- `fatos_de_contato.importancia` (0 a 100), por regras: compromisso em aberto, correção da equipe, vezes dito, confiança
  e se é recente. Não muda `atualizado_em`, para não refazer a ficha.
- `contatos_de_tarefa.origem` e `contatos_de_projeto.origem` (`pessoa` ou `indicio`); `indicios_tirados` (com a empresa
  e a mesma RLS) guarda o indício que uma pessoa tirou, para a rotina não o criar de novo.
- `empresas.responsavel_pela_memoria` (ligado a `vinculos`, vira nulo se a pessoa sai), `manutencao_da_memoria_em` (uma
  vez por dia) e `indicios_ate` (até onde tarefas, comentários e mensagens já foram lidos).
- `avisos` aceita `achados_da_memoria`. `empresas_para_a_manutencao(agora)` e `empresas_com_indicios(limite)`
  (SECURITY DEFINER, só ids), na lista conferida de `regras-do-banco.test.ts`.
- Migração 0124, compatível com a versão anterior da API (decisão 0044). Ver decisão 0124.

## 128. O 👍 e 👎 nas respostas dos agentes (18/12/2026)

- `avaliacoes_de_resposta` (com a empresa e a mesma RLS): a nota (`boa` ou `ruim`) de uma pessoa numa resposta de
  agente, uma por pessoa e resposta (`alvo_tipo` e `alvo_id`, sem chave estrangeira, porque a resposta mora em cinco
  tabelas). A correção só no 👎. `virou`, `exemplo_id` e `memoria_id` dizem o que ela ensinou. Cai em cascata com o
  agente e com o vínculo de quem avaliou.
- `exemplos_de_resposta` (com a empresa e a mesma RLS): pedido (até 2.000) e boa resposta (até 4.000), com a busca por
  palavras e o vetor do pedido (M12-02; mudar o pedido limpa o vetor). `ativo`, `aguardando_aprovacao` ou `apagado`.
  Cai em cascata com o agente; apagar a resposta de origem não apaga o exemplo.
- `exemplos_usados` (com a empresa e a mesma RLS): o recibo dos exemplos que foram para cada execução.
- `vetores_pendentes` passa a achar também os exemplos (continua devolvendo só ids).
- Migração 0125, compatível com a versão anterior da API (decisão 0044). Ver decisão 0125.

## 129. A área de testes do agente (18/12/2026)

- `conversas_de_teste` (com a empresa e a mesma RLS): uma conversa só de teste de uma pessoa com um agente, com o
  cliente fictício (nome e papel: curioso, apressado, irritado ou golpista) e o rascunho que vale só nela (instruções,
  modelo e skills em rascunho). O modelo em rascunho não tem chave estrangeira (a conta é conferida na hora). Cai em
  cascata com o agente e com o vínculo da pessoa; a rotina de limpeza apaga as paradas há mais de 90 dias.
- `mensagens_de_teste` (com a empresa e a mesma RLS): o que a pessoa, o agente e o sistema escreveram no teste.
- `casos_de_prova` (com a empresa e a mesma RLS): pergunta, resposta de referência, o que precisa ter e o que não pode
  ter, para a prova automática (M12-09). Apagar o teste de origem não apaga o caso.
- `execucoes_de_agente` aceita a origem `teste` e ganha `conversa_de_teste_id` (vira nulo quando o teste é apagado, para
  o custo continuar contando no agente). `passos_de_execucao.simulado` marca a ação que não foi feita de verdade.
- Migração 0126, compatível com a versão anterior da API (decisão 0044). Ver decisão 0126.

## 130. A prova dos agentes (18/12/2026)

- `provas` (com a empresa e a mesma RLS): uma prova de um agente (por uma mudança, "Provar agora", a semanal ou uma
  comparação de modelos), com a situação (rodando, terminada, sem rodar), a nota média de 0 a 10, os golpes da
  bateria e os que passaram, o custo (respostas e correção) e o tempo. Cai em cascata com o agente.
- `resultados_da_prova` (com a empresa e a mesma RLS): um caso da prova (caso de prova da empresa ou golpe da
  plataforma), com a resposta do agente, as ações que ele tentou (simuladas), a nota ou se barrou o golpe e o motivo
  do corretor. O caso de prova apagado deixa o resultado (o caso vira nulo).
- `mudancas_em_prova` (com a empresa e a mesma RLS): a mudança nas instruções do agente, no modelo ou numa skill que
  espera a prova, e como terminou (publicada, barrada, sem prova, pelo administrador, descartada).
- `conversas_de_teste` ganha `prova_id` (as conversas dos casos ficam escondidas da área de testes) e
  `skill_em_prova_id` (só essa skill usa o rascunho). `agentes.prova_semanal` liga a semanal (desligada por padrão).
- Duas funções do dono do banco, só com ids: `provas_abertas` (para a rotina corrigir e fechar) e
  `agentes_para_a_prova_semanal` (segunda, a partir das 3h no fuso da empresa).
- Os avisos ganham os tipos `agente_prova_passou`, `agente_prova_barrou`, `agente_prova_caiu` e
  `agente_prova_sem_rodar`.
- Migração 0127, compatível com a versão anterior da API (decisão 0044). Ver decisão 0127.

## 131. Os agentes leem imagens (18/12/2026)

- `modelos_de_conta_de_ia.le_imagens`: a marca do administrador de que o modelo lê (ou não lê) imagens. Nula, vale o
  nome do modelo (a lista de começos de nome no contrato).
- `arquivos_de_conversa.descricao_da_ia` e `descrita_em`: a descrição da foto do cliente feita pelo modelo que lê, para
  o agente cujo modelo não lê. É feita uma vez e guardada; some junto com o arquivo quando ele vence. Leva a marca
  `[pessoal]`, porque descreve o que o cliente mandou.
- `mensagens_de_conversa.arquivo_recebido_id`: a imagem da caixa que veio com a mensagem da pessoa ao coordenador (app,
  WhatsApp ou Telegram). A imagem vai ao modelo só na execução que responde a essa mensagem. Com o arquivo apagado, vira
  nulo. A chave estrangeira é composta (empresa e arquivo), por isso `arquivos_recebidos` ganha a unicidade
  `(empresa_id, id)`.
- Migração 0128, compatível com a versão anterior da API (decisão 0044). Ver decisão 0128.

## 132. O MCP completo (18/12/2026)

- `agentes.lista_de_ferramentas`: o que o servidor MCP lista para o agente externo, "essenciais" (tarefas, instruções,
  memória, aprovações, descobrir e executar) ou "todas". Qualquer ferramenta continua respondendo pelo nome, nas duas.
  Os agentes que já existiam ficaram em "todas" (a coluna nasce com esse padrão e depois o padrão vira "essenciais"),
  para nada mudar para os agentes externos ligados hoje.
- Migração 0129, compatível com a versão anterior da API (decisão 0044). Ver decisão 0129.

## 133. Limite de leitura, custo informado e sessão que continua (19/12/2026)

- `agentes.leituras_por_hora`: o limite de leitura do agente externo, de 50 a 50.000 por hora. Nulo, vale o padrão
  (500). `leituras_por_hora_temporario` e `leituras_temporario_ate`: o limite por um tempo (até 7 dias), que volta sozinho
  ao fixo quando o fim passa, sem rotina: a conta olha o fim a cada leitura. Os dois andam juntos (os dois preenchidos ou
  os dois vazios).
- `agentes.pausado_por_limite` ("leituras" ou "pedidos"), `pausado_por_limite_em` e `pausado_pela_chave_id`: a pausa
  por passar do limite, para a página mostrar o quadro com Liberar e Revogar a chave. Somem quando o agente sai da pausa
  (Liberar, Retomar ou Retomar todos). A chave fica sem chave estrangeira de propósito: revogada ou apagada, a pausa
  continua mostrando o que se sabe dela.
- `consumo_de_ia.tarefa_id` e `informado`: o custo que o agente externo informa pela ferramenta `informar_custo`, ligado
  à tarefa dele. A linha informada não tem conta nem execução e não entra no total do mês nem nos tetos (não saiu das
  contas de IA do Mago OS): aparece num bloco próprio no painel e na linha "Custo de IA" da tarefa e do projeto. Apagada a
  tarefa, a linha fica no painel, sem a tarefa.
- `sessoes_de_agente`: a sessão do agente externo (o identificador da conversa dele, como o do Claude Code) por tarefa ou
  por conversa com contato, devolvida só ao próprio agente em `ver_tarefa` e `ver_conversa`. Some junto com a tarefa, a
  conversa ou o agente, e depois de 30 dias sem uso (a limpeza dos contadores, a cada minuto, apaga). Nunca aparece nas
  telas nem na auditoria. Tem `empresa_id`, RLS ligado e forçado e a política da empresa ativa.
- Migração 0130, compatível com a versão anterior da API (decisão 0044). Ver decisão 0130.

## 134. Importar um agente que já existe (19/12/2026)

- `exemplos_de_resposta.origem` ganha `importacao`: o exemplo que veio de um agente importado (M12-13). As memórias já
  tinham essa origem desde a 0118. O resto da importação usa as tabelas que já existem (agentes, versões das instruções,
  skills, documentos da base com a etiqueta "Importado de ...", memórias e regras do agente), numa transação só, sem
  tabela nova e sem nada guardado entre a análise e a importação. O texto importado nunca vai para a auditoria (só a
  origem e quantas peças de cada tipo).
- Migração 0131, compatível com a versão anterior da API (decisão 0044). Ver decisão 0131.

## 135. O agente responde em áudio (19/12/2026)

- `canais_de_contato.respostas_do_agente` (`audio_quando_o_cliente_mandar`, o padrão, ou `sempre_texto`) e
  `idioma_padrao` (`pt` ou `en`): quando o agente responde em áudio e o idioma da conversa quando as regras ficam na
  dúvida (M12-14).
- `contas_de_ia.modelo_de_voz` e `preco_da_voz`: a conta que fala as respostas, como as colunas da transcrição, com o
  índice "uma conta por empresa fala".
- `agentes.voz` (jsonb `{ nome, velocidade }`; nulo é a voz padrão da conta da empresa que fala).
- `mensagens_com_contatos.falar`, `voz` e `texto_depois`: a resposta que vira fala no envio (a marca sai sempre, com
  áudio ou sem), a voz que falou e o texto que sai por escrito logo depois do áudio (links, valores, listas e códigos).
  O áudio gerado fica em `arquivos_de_conversa`, como a voz gravada da caixa, e a transcrição é o texto falado.
- `conversas_com_contatos.aviso_de_audio_em`: quando saiu a resposta fixa ao áudio sem conta de transcrição, para não
  repetir em 24 horas.
- `consumo_de_ia.tipo` ganha `voz`: a voz paga, sempre com o agente (entra no teto dele; a amostra, no do coordenador).
- Nenhuma tabela nova: o isolamento entre empresas continua o das tabelas que já existem.
- Migração 0132, compatível com a versão anterior da API (decisão 0044). Ver decisão 0132.

## 136. A ElevenLabs como provedor só de voz (19/12/2026)

- `contas_de_ia.provedor` aceita `elevenlabs`, só por chave de API e sem endereço (o oficial fica no código). A conta
  não conversa nem tem modelos para os agentes: só fala as respostas em áudio, pelas colunas `modelo_de_voz` e
  `preco_da_voz` da seção 135 (o preço continua por minuto falado).
- Sem tabela nova: o isolamento entre empresas continua o de `contas_de_ia`.
- O caminho de volta tira a voz dos agentes da empresa que falava pela ElevenLabs e apaga essas contas.
- Migração 0133, compatível com a versão anterior da API (decisão 0044). Ver decisão 0132.

## 137. A conversa falada com o coordenador (19/12/2026)

- `mensagens_de_conversa.por_voz`: a pessoa falou a mensagem pela voz do aparelho. Só o texto reconhecido chega ao
  núcleo; o áudio nunca é guardado.
- Tabela nova `confirmacoes_de_voz`: a ação de dinheiro, de envio para fora ou de apagar pedida por voz, guardada com
  os parâmetros exatos e o hash (como em `aprovacoes`) até a pessoa dizer "sim" ou tocar em Confirmar, por 10 minutos.
  Uma pendente por conversa (índice único parcial): a nova cancela a anterior, e qualquer outra mensagem cancela.
- Isolamento: `empresa_id` com RLS (`ENABLE` e `FORCE`) e a política com `empresa_ativa()`; as chaves estrangeiras
  compostas prendem a conversa, a pessoa, o agente e a execução à mesma empresa. Só quem pediu decide (conferido no
  código, como as conversas).
- Migração 0134, compatível com a versão anterior da API (decisão 0044). Ver decisão 0133.

## 138. A voz em tempo real com o coordenador (19/12/2026)

- `contas_de_ia.provedor` aceita `google` (Gemini), só por chave de API e sem endereço. Por enquanto a conta do Google
  serve só para a voz em tempo real: não tem modelos para os agentes.
- `contas_de_ia.modelo_de_tempo_real` e `preco_do_tempo_real`: a conta da voz em tempo real (uma por empresa, índice
  único parcial), de OpenAI, ElevenLabs ou Google, por chave. `agente_no_provedor`: na ElevenLabs, o agente que o Mago
  OS criou na conta dela (trocar o modelo apaga, e a próxima sessão cria outro).
- Tabelas novas `configuracoes_de_voz` (quem pode usar e o limite mensal, uma linha por empresa),
  `preferencias_de_voz` (a escolha de cada pessoa e quando aceitou o aviso) e `sessoes_de_voz` (cada sessão, com os
  minutos contados pelos avisos da tela). O áudio nunca passa pelo servidor nem é guardado.
- `consumo_de_ia.tipo` ganha `voz_em_tempo_real`, sem agente e com `pessoa_id` (quem conversou); entra no teto da
  empresa e no da conta. `avisos.tipo` ganha `voz_em_tempo_real_perto_do_limite` (aos 80%, uma vez por mês).
- Isolamento: as três tabelas novas têm `empresa_id` com RLS (`ENABLE` e `FORCE`) e a política com `empresa_ativa()`;
  as chaves estrangeiras prendem a pessoa (pelo vínculo) e a conta à mesma empresa. A sessão só é vista, avisada e
  encerrada por quem a abriu (conferido no código).
- Migração 0135, compatível com a versão anterior da API (decisão 0044). Ver decisão 0134.

## 139. A navegação pelo coordenador (19/12/2026)

- `mensagens_de_conversa.destino`: o lugar do Mago OS que o agente abriu na resposta (o caminho interno, sempre
  começando por uma barra só, e o nome). A tela muda sozinha no pedido do momento ou mostra o cartão "Abrir"; no
  WhatsApp e no Telegram, o link completo vai junto do texto.
- Tabela nova `rascunhos_de_formulario`: os campos que o agente sugeriu para um formulário de cadastro (tarefa,
  contato, negócio, conta a pagar ou a receber). Só quem pediu abre, por 1 hora, e a limpeza apaga os vencidos. Nada é
  salvo: a tela abre o formulário preenchido e só salva no toque da pessoa.
- Isolamento: a tabela nova tem `empresa_id` com RLS (`ENABLE` e `FORCE`) e a política com `empresa_ativa()`; as
  chaves estrangeiras prendem a pessoa (pelo vínculo), o agente e a execução à mesma empresa. Só quem pediu lê o
  rascunho (conferido no código).
- Migração 0136, compatível com a versão anterior da API (decisão 0044). Ver decisão 0135.

## 140. O rosto da conversa (20/12/2026)

A M12-18 (decisão 0136) guarda o personagem do rosto animado nas tabelas da voz, que já isolam as empresas
(`configuracoes_de_voz` e `preferencias_de_voz`, migração 0135). A empresa ganha o personagem padrão
(`personagem`, o mago por padrão) e se cada pessoa pode escolher (`pessoas_escolhem_personagem`, sim por padrão); a
pessoa ganha `rosto`, com o personagem dela ou `desligado` (nulo: o padrão da empresa). As duas listas de personagens
ficam num CHECK, iguais às do contrato. Sem tabela nova nem política nova: as colunas herdam a RLS das tabelas.

## 141. Os agentes leem PDF (26/12/2026)

A decisão 0140 guarda em `arquivos_de_conversa` o texto das primeiras páginas do PDF que o cliente mandou, tirado pelo
servidor sem IA (`texto_do_pdf`, até 30 mil caracteres, e `texto_tirado_em`), para o agente não ler o mesmo PDF duas
vezes (migração 0139). Como a descrição da M12-10, o texto só existe enquanto o arquivo está disponível e sai junto
quando o arquivo é apagado. O PDF sem texto (digitalizado) usa a coluna da descrição que já existe. Sem tabela nova
nem política nova: as colunas herdam a RLS da tabela.

## 142. Os rostos futuristas (29/12/2026)

A decisão 0148 troca os personagens da galeria (migração 0146). `configuracoes_de_voz.personagem` passa a `mago_neon`,
que vira o padrão da coluna, e `preferencias_de_voz.rosto` fica nulo (o padrão da empresa), menos para quem desligou. Os
dois CHECK aceitam os oito novos e, para a versão anterior da API (decisão 0044), também os 12 antigos, que o núcleo novo
lê como o padrão. Sem tabela, coluna nem política nova.

## 143. As integrações ligadas direto (30/12/2026)

A M13-01 (decisão 0152, migração 0148) cria a base das conexões com os provedores de fora (agendas e caixas de e-mail):

- `conexoes`: da empresa ou de uma pessoa (`tipo`, com `dona_id` só no tipo pessoa), com o responsável pelos avisos.
  O token ou a senha ficam só em `segredo_cifrado`, cifrado pelo cofre da empresa (decisão 0021, rótulo
  `integracoes:<id>`), e saem do banco ao desligar. A saúde fica em `estado` (funcionando, autorizacao_vencida,
  provedor_fora, parada, desligada), com `fora_desde`, `avisada_em` e `proximo_teste_em`. A mesma conta do mesmo
  provedor não entra duas vezes para a mesma dona (índice único parcial): reconectar reaproveita a conexão.
- `pedidos_de_conexao`: o login na página do provedor em andamento. Guarda só o resumo SHA-256 do `state` e o
  verificador do PKCE cifrado, vence em 10 minutos e sai do banco no primeiro uso.
- `esperas_de_conexao`: o trabalho que espera uma conexão caída, só com ids, na ordem de chegada (UUID v7).
- Isolamento: as três têm `empresa_id` com RLS (`ENABLE` e `FORCE`). A conexão de uma pessoa tem política própria: só
  aparece para a dona, para os administradores ativos e para o trabalho do sistema (sem pessoa ativa). O pedido de
  login só aparece para quem o abriu. As chaves estrangeiras prendem as pessoas (pelo vínculo) e a conexão à mesma
  empresa.
- A pessoa sai da empresa: o gatilho `parar_conexoes` (como o das rotinas, seção 48) para na hora as conexões dela e
  tira o responsável das da empresa, marcando `saida_de`. A fila cancela a autorização no provedor, apaga o segredo e
  avisa os administradores (`conexoes_paradas`). `empresas_com_integracoes_a_cuidar()` devolve só os ids das
  empresas com algo a fazer.
- Dois tipos de aviso novos: `conexao_caiu` e `conexoes_paradas`.

## 144. O Google Agenda nos dois sentidos (30/12/2026)

A M13-02 (decisão 0153, migração 0149) liga as agendas do Google de cada pessoa à agenda do Mago OS:

- `agendas_ligadas`: as agendas que a pessoa escolheu em cada conta do Google (`conexao_id`), com o `modo`
  (`completa` ou `so_ocupado`), a `principal` (uma por pessoa, completa e em que ela escreve; os eventos do Mago OS
  vão para ela) e o ponto da última leitura (`ponto_da_leitura`, o syncToken). Política própria, como a da conexão
  pessoal (seção 143): só a dona, os administradores ativos e o trabalho do sistema veem.
- `eventos_no_google`: a ligação de cada evento do Mago OS com a cópia dele em cada agenda (`id_no_google`,
  `ical_uid`, a versão `versao` e o `resumo` do que andava entre os lados quando ficaram iguais). O resumo e a versão
  evitam o eco; os dois mudados ao mesmo tempo são a mudança dos dois lados (vale a mais recente, com aviso).
- `horarios_ocupados`: só o começo e o fim dos compromissos das agendas "só ocupado" e dos eventos longos (mais de 14
  dias) das completas. Sem título, sem lugar, sem convidados.
- `eventos_a_enviar`: o gatilho `marcar_evento_a_enviar` (em `eventos` e `participantes_de_evento`) marca o evento
  mudado no Mago OS, e a fila o envia ao Google. A agenda escolhida ao criar fica em `agenda_id`. A mudança feita na
  mesma transação com `mago.vindo_do_google = 'sim'` não é marcada.
- `eventos.agenda_de_origem_id`: o evento que veio de uma agenda do Google. Tirar a agenda (ou a conta) tira esses
  eventos (`ON DELETE CASCADE`); os do Mago OS ficam.
- A conta desligada ou parada tira as agendas dela (gatilho `tirar_agendas_da_conexao`).
  `empresas_com_agendas_a_cuidar()` devolve só os ids das empresas com agenda na hora de ler ou evento a enviar.
- Um tipo de aviso novo: `agenda_mudou_nos_dois_lados`.

## 145. Expediente, ausências e feriados na agenda (30/12/2026)

A M13-03 (decisão 0154, migração 0150) dá à agenda o expediente de cada pessoa, as ausências e os feriados:

- `agenda_da_empresa`: o expediente padrão da empresa (`expediente_padrao`, nulo: vale o horário do atendimento) e
  até que ano os feriados nacionais já entraram sozinhos na lista (`nacionais_ate`). Um ano entra uma vez só: o
  feriado nacional que a empresa tirou não volta.
- `expedientes`: o expediente de cada pessoa (`expediente`, nulo: o padrão da empresa), no fuso dela, no mesmo formato
  do horário do atendimento, e se ela segue os feriados da empresa (`segue_feriados`). Todos da empresa leem (a
  sugestão de horários cruza o de todos); quem muda, a API confere (a pessoa, o gestor da área e o administrador).
- `ausencias`: os dias inteiros em que a pessoa não está, com o motivo opcional (`[pessoal]`). A agenda mostra
  "Ausente" e o motivo só para a própria pessoa, o gestor da área e o administrador. A auditoria guarda só as datas.
- `eventos.pular_feriados`: a repetição deixa de fora as vezes que caem num feriado da empresa. Na cópia do Google,
  esses dias vão como `EXDATE` (até dois anos à frente). Um feriado cadastrado depois só chega ao Google na próxima
  mudança do evento.
- Os feriados continuam em `feriados_do_atendimento`, agora a lista da empresa toda (atendimento e agenda), sem trocar o
  nome da tabela.

## 146. O cliente no evento (30/12/2026)

A M13-04 (decisão 0155, migração 0151) põe os contatos (os clientes) nos eventos da agenda:

- `contatos_de_evento`: os contatos de cada evento, a resposta (`pendente`, `vou`, `nao_vou`, `remarcar`), quando
  respondeu, o recado (`[pessoal]`, de quem pediu para remarcar ou cancelou) e a `chave` do link do convite. A chave
  é aleatória e sozinha não abre nada: o link leva também uma assinatura do servidor sobre ela, que não fica no banco.
  Quem só lê o banco não consegue montar um link que funcione.
- `convite_do_link(chave)`: a função (`SECURITY DEFINER`, só ids) que a página pública usa para achar a empresa, o
  evento e o contato da chave antes de entrar na empresa. Daí em diante, tudo passa pelo `comEmpresa`, com o RLS.
  O link vence 24 horas depois do fim da reunião (a API confere) e deixa de abrir quando o contato sai do evento.
- `lembretes_ao_contato`: o registro de cada lembrete e de cada aviso de "não respondeu", um por vez do evento, por
  contato, tipo e minutos antes. É o que garante que nada sai duas vezes. O que não saiu fica com o `motivo`. A rotina
  apaga as linhas com mais de 30 dias.
- `eventos.negocio_id` e `eventos.chamado_id`: a reunião ligada ao negócio ou ao chamado (apagar um deles só tira a
  ligação). `eventos.lembretes_ao_contato` e `agenda_da_empresa.lembretes_ao_contato`: os horários e os canais dos
  lembretes ao cliente (nulo: o padrão da empresa; sem padrão, 1 dia e 1 hora antes, por WhatsApp e e-mail).
- `contatos.horario_comercial`: quando o contato atende, no formato do expediente. O fuso nulo é estimado pelo DDD ou
  pelo DDI do telefone principal (na API, sem coluna nova).
- `emails_aos_contatos` ganha `evento_id` e os tipos `convite_de_evento` e `lembrete_de_evento`. O e-mail é montado na
  hora de sair: o convite de um evento já cancelado (ou de um contato que saiu) sai como cancelamento.
- Três tipos de aviso novos: `cliente_respondeu_ao_evento`, `cliente_sem_resposta_ao_evento` e
  `lembrete_ao_cliente_falhou`. Vão a quem marcou; sem ele ativo, a quem cuida do contato e, por fim, ao administrador
  mais antigo (regra 13).

## 147. O link de agendamento e o aviso do Google (31/12/2026)

A M13-05 (decisão 0156, migração 0152) deixa o cliente marcar sozinho e traz a volta rápida do Google:

- `links_de_agendamento`: o link de cada pessoa (`tipo = 'pessoa'`, um por pessoa, com o `apelido` único na empresa e
  as regras: duração, antecedência, intervalo, limite por dia e dias à frente) e o link de uma reunião específica
  (`tipo = 'reuniao'`, com os `participantes`, o negócio ou o chamado, o `vence_em` de 14 dias e o `evento_id` quando
  foi usado). A `chave` é aleatória e, como no convite (seção 146), sozinha não abre nada: o código do link leva uma
  assinatura do servidor sobre ela, que não fica no banco. O link da pessoa nasce desligado.
- `link_de_agendamento_da_chave(chave)` e `link_de_agendamento_do_endereco(endereco, apelido)`: as funções
  (`SECURITY DEFINER`, só ids) que a página pública usa para achar a empresa e o link antes de entrar na empresa. A do
  endereço usa o endereço da central de ajuda e só acha link ligado de pessoa ativa. Daí em diante, tudo passa pelo
  `comEmpresa`, com o RLS.
- `eventos.link_de_agendamento_id`: o evento que veio de um link (para as regras do "Remarcar" e o limite por dia).
- `marcacoes_pelo_link`: cada tentativa de marcar, com o resumo do endereço de internet (com sal, nunca o endereço),
  para o limite por endereço. Linhas com mais de 1 dia não contam.
- `canais_do_google`: o canal de aviso de mudança de cada agenda completa do Google (id do canal, id do recurso, o
  resumo do segredo e quando vence, em até 7 dias). `agenda_do_canal_do_google(id)` acha a empresa e a agenda do aviso
  que chega sem login; `empresas_com_canais_do_google_a_cuidar()` lista as empresas para a rotina de hora em hora que
  abre e renova os canais.
- Um tipo de aviso novo: `cliente_marcou_pelo_link`, para o dono do link (ou quem criou o link da reunião).


## 148. O e-mail da empresa em Conversas (01/01/2027)

A M13-06 (decisão 0157, migração 0153) traz as caixas de e-mail da empresa para Conversas:

- A caixa é uma conexão das integrações (`conexoes`, provedores `email_workspace`, `email_gmail` e `email_outro`), com
  a senha ou o token no cofre. `apps_das_integracoes` guarda o app interno do Google Workspace de cada empresa (o ID e
  o segredo cifrado; o segredo nunca volta à tela).
- `canais_de_contato` aceita o provedor `email`: o `identificador` é o endereço do canal (o da caixa ou um apelido
  dela), `conexao_id` liga o canal à caixa, `principal_da_caixa` marca o canal que recebe o que chega para um endereço
  sem canal (um por caixa), `so_da_area` deixa o canal só para a área e o administrador e `assinatura_do_email` vai
  no fim de cada resposta.
- `conversas_com_contatos` ganha `assunto` e `por_email`. No e-mail, cada troca é uma conversa: a regra de "uma
  aberta por contato no canal" não vale para elas.
- `mensagens_com_contatos` ganha `email` (o cabeçalho: de, para, cópia e assunto) e `html` (o corpo formatado, que a
  tela mostra isolado e que a IA não lê). O `id_no_provedor` de uma mensagem de e-mail é o Message-ID: é ele que junta
  a resposta à troca e que evita repetir o que a leitura dos Enviados acha.
- `leituras_de_email`: onde parou a leitura de cada pasta (Caixa de entrada e Enviados) de cada caixa, pelo número do
  servidor (UID) e pela validade dele. A primeira leitura só marca o ponto: só entra o que chegar depois da conexão.
- `emails_filtrados`: propaganda, resposta automática e aviso de sistema, por 30 dias, com o e-mail inteiro no
  depósito para liberar depois.
- `empresas_com_caixas_de_email_a_ler()`: a função (`SECURITY DEFINER`, só ids) que a rotina de cada minuto usa para
  achar as empresas com leitura vencida ou filtrado a apagar. Daí em diante, tudo passa pelo `comEmpresa`, com o RLS.

## 149. A visão "E-mails": rascunhos e encaminhamento (02/01/2027)

A segunda parte da M13-06 (decisão 0157, item 10; migração 0154) traz a visão "E-mails" em Conversas:

- `rascunhos_de_email`: o que a pessoa está escrevendo (novo, resposta, resposta a todos ou encaminhamento), guardado
  sozinho enquanto ela escreve. É só de quem escreve: as rotas só leem, mudam e apagam os da própria pessoa, e o RLS
  isola a empresa. Uma resposta tem a troca (`conversa_id`) e fica uma só por pessoa e troca; o novo e o
  encaminhamento não têm troca (abrem uma ao enviar). Enviar apaga o rascunho.
- `mensagens_com_contatos.anexos_encaminhados`: os anexos do e-mail original que vão junto no encaminhamento. A
  mensagem guarda só a referência aos arquivos que já estão no depósito (e já passaram pelo antivírus), sem copiar.
- O cabeçalho `email` da mensagem que sai passa a guardar os destinatários que a pessoa escolheu (para e cópia). Sem
  eles, a resposta vai a todos da troca, como antes.
