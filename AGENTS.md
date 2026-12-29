# Mago OS: regras do projeto

Leia este arquivo inteiro antes de mexer em qualquer coisa. Vale para qualquer agente (Claude, Hermes ou outro) e para qualquer pessoa desenvolvedora. Existe um `CLAUDE.md` com o mesmo conteúdo: ao editar um, atualize o outro no mesmo PR.

## O que é

O Mago OS é um sistema operacional de agentes para empresas: pessoas e agentes de IA trabalhando juntos em tarefas, projetos e rotinas, com login, permissões, auditoria e isolamento total entre empresas. Este repositório é o núcleo (um dia vira código aberto). A parte fechada (multiempresa, revenda e cobrança) fica no repositório `mago-os-cloud`.

- **O que o sistema faz:** plano "Agentic OS: funcionalidades e arquitetura".
- **Em que ordem construir:** [docs/spec](docs/spec/README.md). Cada tarefa tem um número (M0-01, M1-03...) igual ao do cartão no quadro.
- **Quadro de tarefas:** [GitHub Projects "Mago OS"](https://github.com/orgs/mago-os/projects/1). Cada cartão é uma issue com o modelo "Tarefa".
- **Por que as escolhas técnicas:** [docs/decisoes](docs/decisoes/README.md).

## Pastas

| Pasta | O que guarda | Quem pode mexer |
| --- | --- | --- |
| `nucleo/` | API (Fastify), login, permissões, tarefas, agentes, fila e auditoria | Uma tarefa por vez, com aprovação do Sandro nas partes sensíveis |
| `contratos/` | Formatos de dados e ações que cada módulo declara | Sempre antes das outras mudanças, com aprovação do Sandro |
| `modulos/<nome>/` | Um pacote por módulo (CRM, financeiro etc.) | Só a tarefa daquele módulo |
| `telas/` | Frontend React com os painéis encaixáveis | Tarefas de tela |
| `testes/` | Testes que cruzam pacotes: banco real, isolamento entre empresas, telas (Playwright) | Tarefas de teste e de infraestrutura |
| `infra/` | Containers, publicação e a cópia da configuração da VPS02 | Tarefas de infraestrutura |
| `docs/` | Spec, decisões técnicas, operação e (gerados) banco e histórico de versões | Junto com a tarefa que muda o assunto |

## Regras de código

1. **Um módulo só conversa com outro pelos contratos** (`@mago-os/contratos`), nunca importando o código do outro.
2. **Todo dado leva a empresa**, e o banco isola as empresas com Row Level Security desde a primeira tabela. Toda tabela nova tem `empresa_id`, `ENABLE` e `FORCE ROW LEVEL SECURITY` e uma política com `empresa_ativa()`; os testes de `testes/` barram o que faltar. No código, todo acesso a dados de negócio passa por `comEmpresa` (trabalho do sistema) ou `comPessoa` (pedido de uma pessoa), em `nucleo/src/empresa.ts`. Ver [docs/banco/decisoes.md](docs/banco/decisoes.md).
3. **Mudanças no banco são migrações numeradas e versionadas, sempre com o caminho de volta** (`nucleo/migracoes/NNNN_nome.sql`, com `-- Up Migration` e `-- Down Migration`). Cada tabela e coluna tem descrição em português, e cada coluna começa por uma marca: `[empresa]`, `[pessoal]`, `[sensivel]` ou `[sistema]`. Depois de mudar o banco, rode `pnpm banco:documentar` e inclua `docs/banco/README.md` no mesmo PR.
4. **Código e testes juntos.** Teste de unidade ao lado do código (`arquivo.test.ts`); teste que cruza pacotes em `testes/`.
5. **Versões só no catálogo** do `pnpm-workspace.yaml`. Nos pacotes, escreva `"catalog:"`, nunca o número. Mudar versão é tarefa própria.
6. **TypeScript que o Node roda direto:** importe com a extensão `.ts` e não use `enum` nem `namespace` (a verificação de tipos barra).
7. **Português** nos nomes de pastas, comandos, regras de negócio e textos. Nomes de bibliotecas e termos técnicos consagrados ficam em inglês.
8. **Textos que o usuário final vê** (telas, mensagens, e-mails) não usam o travessão (—).
9. **Sem estado no servidor:** a API pode ser reiniciada ou duplicada a qualquer momento. Sessão, fila e arquivos ficam no banco ou no depósito.
10. **Toda rota de dados passa pela verificação central de permissões** (`verificador.exigir(modulo, acao)`, em `nucleo/src/permissoes`), e todo módulo novo declara as próprias ações e a área no catálogo (`modulos.ts`). O alcance que ela devolve vira o filtro da consulta. Ver [decisão 0012](docs/decisoes/0012-permissoes.md).
11. **Ação importante vira evento de auditoria** (`auditar`, em `nucleo/src/auditoria`), no formato do contrato e sem dado sensível nos detalhes. Ver [decisão 0014](docs/decisoes/0014-auditoria.md).
12. **Todo módulo novo entra com ferramentas para os agentes internos: de leitura (listar e ver) e de ação**, declaradas no contrato com a descrição congelada por teste e com a regra no catálogo de ações (M4-03). O agente age com a permissão de quem pediu e nunca passa do responsável por ele: toda ferramenta nova confere também `ctx.responsavel` (M4-04). Ação de alto risco (`ACOES_DE_ALTO_RISCO`) não vira ferramenta. Regra criada em 21/11/2026, depois de os agentes não conseguirem listar as tarefas no teste do Sandro.
13. **Nada sem dono.** Tudo o que um agente, uma rotina, um canal ou o sistema cria e que pede uma ação de pessoa (tarefa, negócio, conversa passada, pedido, aviso) nasce com uma pessoa responsável ativa ou com um aviso que chega a alguém, com prazo quando houver. Sem o dono natural, vale uma ordem de quem cuida que termina sempre numa pessoa (em vendas, `pessoaQueCuida`: o responsável, o vendedor padrão e o administrador; nas tarefas do atendimento, o gestor da área do canal entra antes do vendedor). Um aviso que pode ficar sem destinatário é defeito, e cada módulo novo tem um teste disso. Regra criada em 08/12/2026, depois de uma tarefa de ligação combinada com o cliente ficar sem responsável no teste do marco do M9.
14. **Todo uso de IA aceita qualquer conta que o administrador cadastrou**, plano de assinatura ou chave de API, de qualquer provedor. Nenhuma funcionalidade pede um tipo de conta: um uso novo de IA passa pelo motor dos agentes ou pelo `pedirComFerramenta` (`nucleo/src/contas-de-ia`), que roda o plano da Anthropic pelo Claude Code, nunca chamando o provedor direto. Ver [decisão 0117](docs/decisoes/0117-ia-com-qualquer-conta.md). Regra criada em 15/12/2026, depois de a triagem dos chamados não rodar com o plano da Anthropic no teste do marco do M11. **Exceções (decididas pelo Sandro em 17/12/2026 e 19/12/2026, M12):** a voz em tempo real com o coordenador, a transcrição de áudio e a voz das respostas em áudio dos agentes pedem uma chave de API de um provedor que ofereça o serviço, porque nenhum plano de assinatura o oferece para outros sistemas. Nas três, a funcionalidade nunca para sem a chave: sem a voz em tempo real, a conversa com o coordenador fica em texto (a voz do aparelho saiu em 27/12/2026, [decisão 0141](docs/decisoes/0141-voz-so-paga.md)), o áudio sem transcrição vai para uma pessoa, com aviso, e a resposta sem conta que fala sai por escrito.

## Segredos e segurança

- **Nunca** escreva senha, token ou chave em arquivo versionado, em commit ou em PR. Segredos ficam no Infisical (projeto `mago-os`), separados por ambiente. Arquivos `.env` estão no `.gitignore`; só os modelos `*.env.example`, sem valor, entram no Git.
- Dados reais de clientes nunca saem da produção. Local e teste usam só dados falsos.
- Mudança de DNS só com aprovação escrita do Sandro.
- A VPS02 é dividida com a Ratoeira (que roda fora de container). Nunca derrube, reinicie ou altere nada dela. Ver [docs/operacao](docs/operacao/README.md).

## Como trabalhar uma tarefa

1. Pegue a próxima tarefa de "Pronto para começar" no quadro e mova para "Em andamento".
2. Crie uma branch só para ela a partir da `main` atualizada, com o nome `<numero>-<assunto>` (ex.: `m0-04-api`). Com mais de um agente ao mesmo tempo, cada um trabalha na sua cópia (git worktree), com banco de teste próprio.
3. Escreva o código e os testes juntos, mexendo só nas pastas da tarefa.
4. Rode `pnpm verificar` antes de abrir o PR.
5. Abra um PR por tarefa, ligado ao cartão (escreva `Closes #<número da issue>` no texto do PR: o GitHub só reconhece a palavra em inglês), com um resumo simples do que mudou e como conferir. O modelo de PR já traz essa estrutura.
6. Os testes automáticos rodam; se algo falhar, corrija e volte ao passo 4. **Nenhum merge na main sem a verificação toda verde** e nada é enviado direto para a main sem PR. Desde 22/11/2026 o próprio GitHub trava isso (só por PR, verificação verde e em dia com a main, [decisão 0038](docs/decisoes/0038-main-protegida-pelo-github.md)); o "ok" do Sandro no chat continua sendo a aprovação. Se a verificação da main ficar vermelha depois de um merge, a correção vem antes de qualquer outra tarefa. Desde 29/12/2026, a publicação no teste não espera a verificação da main, e ao abrir um PR que não muda o banco o agente publica uma prévia dele no teste para o Sandro conferir ([decisão 0145](docs/decisoes/0145-publicacao-mais-rapida.md)).
7. Uma revisão automática separada olha a mudança; corrija o que ela encontrar.
8. O Sandro aprova o que é sensível. Ninguém aprova a própria mudança nem publica em produção.

**Precisa da aprovação do Sandro:** contratos entre módulos, estrutura do banco que mexe no isolamento entre empresas, segurança e login, pagamentos, publicação em produção e qualquer mudança de escopo. Todo o resto entra com testes verdes e revisão automática.

**Commits:** no formato `Data: DD/MM/AAAA - Hora PT: HH:MM - Descrição: <número da tarefa>: <o que mudou>`, com a hora de Lisboa (`TZ=Europe/Lisbon date`) e a descrição em português simples. Ex.: `Data: 16/11/2026 - Hora PT: 14:30 - Descrição: M0-04: rota de saúde da API e do banco`.

**Spec:** correção pequena (detalhe, situação, texto) entra junto com a tarefa e é avisada. Mudança de escopo só com aprovação do Sandro. Decisão técnica importante vira uma nota nova em `docs/decisoes/`.

**Plano:** toda mudança no plano ou funcionalidade nova que aparecer durante a codificação (decisão do Sandro, troca de tecnologia, regra nova, item que entrou ou saiu) é registrada também no plano "Agentic OS: funcionalidades e arquitetura" (documento no claude.ai, na seção do tema, com a data), no mesmo dia, e a cópia em `Gestao/Docs & Guias/Docs/` do cliente ganha uma revisão nova. Pedido do Sandro em 17/11/2026.

## Comandos

| Comando | O que faz |
| --- | --- |
| `pnpm install` | Instala tudo (Node 26 e pnpm 11) |
| `pnpm verificar` | Tipos, estilo e testes, na ordem |
| `pnpm tipos` | Confere os tipos de todos os pacotes (TypeScript 7) |
| `pnpm estilo` | Confere estilo e erros comuns (Biome); `pnpm estilo:corrigir` arruma sozinho |
| `pnpm testes` | Roda os testes (Vitest). Os testes com banco real precisam do ambiente local no ar (`pnpm local:subir`); sem ele, são pulados com aviso |
| `pnpm dev` | Sobe o ambiente local e abre a tela em http://127.0.0.1:5173 |
| `pnpm local:subir` | Sobe o ambiente local em containers (Docker) com dados falsos |
| `pnpm local:zerar` | Apaga o banco local e sobe de novo |
| `pnpm local:parar` | Para os containers locais |
| `pnpm migrar` | Roda as migrações pendentes (precisa de `DATABASE_URL_DONO`) |
| `pnpm banco:documentar` | Gera de novo a documentação do banco em `docs/banco` |
| `pnpm plataforma:iniciar --nome "..." --email "..." --empresa "..."` | Cria o Dono da plataforma e uma empresa onde ele é administrador (plano B: o caminho normal para contas novas é o convite pela tela Empresas, M1-11). Precisa de `DATABASE_URL_DONO` |
| `pnpm plataforma:senha --email "..."` | Gera o link para a pessoa definir a senha (primeiro acesso). Roda com a configuração da API e mostra o link só no terminal |
| `pnpm plataforma:desligar-2fa --email "..."` | Desliga o 2FA de quem perdeu o celular e os códigos (apaga app, passkeys, aparelhos confiáveis e sessões). Roda com a configuração da API |
| `pnpm icones` | Gera de novo os ícones do app a partir do desenho do mago |
