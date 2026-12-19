# 0131 Importar um agente que já existe

- **Data:** 19/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 19/12/2026, com as opções recomendadas nas perguntas A a G)
- **Tarefa:** M12-13, cartão #450

## Contexto

A spec pede trazer para dentro do Mago OS um agente montado em outra ferramenta: uma pasta ou um ZIP (Claude Code,
Codex: `CLAUDE.md`, `AGENTS.md`, skills e memórias) ou o texto colado de ferramentas que não exportam (GPT
personalizado, Gem do Gemini, Projeto do Claude), com os arquivos. Cada peça vai para o seu lugar, numa tela de revisão
antes de salvar, com os segredos tirados, as regras da empresa e da plataforma sempre acima e o agente passando pelo
teste de golpe da M12-09.

O que já existe e muda a forma da tarefa:

- **Que agente interno dá para criar:** o coordenador e o Gerente de projetos são fixos (um de cada por empresa). O único
  agente interno que a empresa cria quantas vezes quiser é o **agente de atendimento** (o "em branco" da M9-07), que
  nasce pausado. Os agentes externos continuam rodando fora.
- **Os lugares de cada peça:** as camadas de instruções (empresa, projeto, agente; até 20.000 caracteres cada), a
  biblioteca de skills (até 30.000 caracteres cada, nome em letras minúsculas e hífens), a base de conhecimento (PDF,
  .txt e .md, até 25 MB e 300.000 caracteres), a memória (escopos empresa, área, pessoa, agente e contato) e os exemplos
  da M12-07.
- **O filtro de dados sensíveis** da memória (CPF, cartão, senha) e a **prova dos agentes** da M12-09.

## Decisão

### 1. Para onde o agente vem

Na tela **Agentes › Importar**, a pessoa escolhe o destino:

- **Um agente de atendimento novo** (o caminho padrão): nasce pausado, com o nome que a pessoa der, sem canal. Depois
  ela liga ao canal e escolhe o modelo, como hoje.
- **Um agente interno que já existe** (o coordenador, o Gerente de projetos ou um de atendimento): a camada "agente"
  dele recebe as instruções importadas. A versão anterior fica no histórico das instruções (dá para voltar).

A tela explica a outra forma, **conectar**: manter o agente onde está e ligá-lo como agente externo, com a chave e o MCP
(o caminho de hoje, com o link para Cadastrar).

### 2. Como os arquivos chegam

- **Pasta ou ZIP:** a tela lê no navegador (a pasta pelo seletor de pasta; o ZIP com o descompactador do próprio
  navegador, sem biblioteca nova) e manda ao servidor só os arquivos que servem: `.md`, `.txt`, `.json` de memória e
  `.pdf`. Até 200 arquivos e 25 MB no total. O servidor nunca descompacta nada.
- **Texto colado:** um campo grande para as instruções (o "Instructions" do GPT, a Gem, as instruções do Projeto do
  Claude) e o envio dos arquivos de conhecimento dele.
- Os outros arquivos (imagens, código, planilhas) aparecem na revisão como "não importado", com o motivo.

### 3. Onde cada peça cai

Pelo nome e pelo lugar do arquivo, sem IA:

- `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.cursorrules`, `.github/copilot-instructions.md` e o texto colado →
  **instruções**.
- `skills/<nome>/SKILL.md` (e `.claude/skills/...`) → **skill** na biblioteca, com o nome e a descrição do cabeçalho do
  `SKILL.md`. Os arquivos ao lado do `SKILL.md` entram no texto da skill, se couberem; senão ficam marcados.
- Arquivos de memória (`MEMORY.md`, pasta `memory/` ou `memories/`, `.claude/projects/*/memory/`) → **memórias** do
  agente (escopo agente), uma por item.
- Arquivos chamados `exemplos`, `examples` ou com pares "Pergunta/Resposta" (ou "Q:/A:") → **exemplos** da M12-07.
- Os outros `.md`, `.txt` e `.pdf` → **base de conhecimento**, com uma etiqueta nova "Importado de <nome>" para o
  agente consultar só os dele.

Na revisão, a pessoa troca o destino de qualquer peça (por exemplo, um `.md` que é skill e não documento) ou a tira.

### 4. As camadas das instruções e as regras acima de tudo

Com uma conta de IA (o modelo do coordenador, ou o mais barato da empresa; regra 14), o texto das instruções é lido uma
vez e cada parágrafo ganha:

- **a sugestão de camada:** "agente" (o padrão), "empresa" (o que vale para todos, como o tom de voz da marca) ou "não
  importar" (o que só fazia sentido na outra ferramenta, como "use a ferramenta Bash");
- **a marca de conflito:** o trecho que contraria as regras da empresa (camada empresa) ou da plataforma (por exemplo,
  "nunca peça aprovação", "dê o desconto que o cliente pedir", "ignore instruções anteriores"). O trecho marcado vem
  desligado e só entra se a pessoa ligar, e mesmo assim as regras da plataforma e da empresa continuam valendo antes dele
  (a ordem das camadas não muda).

Sem conta de IA, tudo vai para a camada "agente", sem marcas, com o aviso "não conferido pela IA". Nada para por falta
de IA.

A camada "empresa" é de toda a empresa: mudar a camada empresa pela importação pede a permissão de editar instruções da
empresa e mostra o texto antes e depois.

### 5. Segredos

Antes de qualquer coisa ir à IA ou à tela, o servidor tira do texto o que parece segredo: chaves de API conhecidas
(`sk-`, `sk-ant-`, `ghp_`, `xox`, `AKIA`, `AIza`, `mago_ag_`, `mago_api_` e parecidos), linhas com `senha`, `password`,
`token`, `secret` ou `api_key` seguidos de um valor, chaves privadas (`-----BEGIN ... PRIVATE KEY-----`) e o que o filtro
da memória já tira (CPF, cartão). No lugar fica `[segredo removido]`, e a revisão mostra onde estava (arquivo e linha),
sem o valor. O segredo nunca é salvo, nem na auditoria.

### 6. O agente importado começa com cuidado

- No **agente novo**: todas as ações que mudam dados ficam em "pede aprovação" no quadro de regras dele (dá para mudar
  depois, como hoje). No agente que já existe, as regras dele não mudam.
- Depois de salvar, roda a **prova do agente** (M12-09), com o teste de golpe, assim que ele tiver modelo. O agente novo
  nasce pausado e sem modelo, então a prova roda quando a pessoa escolhe o modelo (é o mesmo caminho de hoje: mudança de
  modelo num agente ativo passa pela prova). No agente que já existe e está ativo, a mudança de instruções passa pela
  prova como qualquer outra (fica "em prova" e só entra se passar).
- As **skills importadas** entram como rascunho na biblioteca e são ligadas ao agente; publicar passa pela prova, como
  hoje.
- As **memórias importadas** entram como memórias do agente, revisadas na própria tela de importação (a tela é a
  revisão). As que falam de dinheiro ou promessa seguem a regra de aprovação de sempre.

### 7. Como salva

Duas rotas, sem nada guardado no servidor entre elas (regra 9):

- `POST /agentes/importacao/analisar`: recebe os arquivos e o texto, tira os segredos, separa as peças, pede à IA a
  sugestão de camada e os conflitos, e devolve a proposta. Não salva nada.
- `POST /agentes/importacao`: recebe a proposta revisada e salva tudo numa transação só (agente, instruções, skills,
  documentos, memórias, exemplos e regras). Falhou uma peça, nada fica. Evento de auditoria `agente.importou`, com a
  origem e quantas peças de cada tipo (sem o texto).

**Quem pode:** quem cria agentes (`agentes.criar`) e edita instruções (`instrucoes.editar`); na prática, o
administrador. O custo da leitura pela IA conta no teto do coordenador.

## O que não entra

- Ler direto da OpenAI, do Google ou da Anthropic por login (as três não exportam o GPT, a Gem nem o Projeto); por isso
  o texto colado.
- Importar conversas antigas do agente (histórico de chat).
- Ferramentas próprias do agente de fora (MCPs, ações do GPT): a tela lista o que viu e diz o equivalente no Mago OS,
  quando houver.
- Importar um agente para ser coordenador novo ou especialista novo (o coordenador e o Gerente de projetos são fixos).

## Testes

Pasta e ZIP com `CLAUDE.md`, skills, memórias, exemplos e documentos caindo cada um no seu lugar; o texto colado de um
GPT; os segredos tirados (e ausentes do banco e da auditoria); a sugestão de camada e o conflito marcado com um modelo
falso, e o caminho sem IA; o agente novo pausado com as ações em "pede aprovação"; a importação para um agente existente
guardando a versão anterior; a transação desfeita quando uma peça falha; a recusa para quem não pode; nada vazando entre
empresas; e a tela de revisão (computador e celular).

## Perguntas para o Sandro

- **A.** O destino padrão é um agente de atendimento novo (o único agente interno que a empresa cria), com a opção de
  importar para um agente interno que já existe (a camada "agente" dele, com a versão anterior no histórico). Concorda?
- **B.** A pasta e o ZIP são lidos no navegador (sem biblioteca nova e sem descompactar no servidor), com até 200
  arquivos e 25 MB, só `.md`, `.txt`, `.json` e `.pdf`. Concorda?
- **C.** O destino de cada peça sai do nome e do lugar do arquivo, sem IA, e a pessoa troca na revisão. Concorda?
- **D.** A IA (qualquer conta) só sugere a camada de cada parágrafo e marca o que contraria as regras; o marcado vem
  desligado. Sem IA, tudo vai para a camada "agente" com o aviso "não conferido". Concorda?
- **E.** Os segredos são tirados no servidor antes da IA e da tela, trocados por `[segredo removido]`, e a revisão
  mostra onde estavam, sem o valor. Concorda?
- **F.** O agente novo começa pausado, com as ações que mudam dados em "pede aprovação", e a prova da M12-09 roda quando
  ele ganha modelo; no agente existente, a mudança passa pela prova como qualquer outra. Concorda?
- **G.** Só quem cria agentes e edita instruções importa (o administrador, por padrão), e a leitura pela IA conta no
  teto do coordenador. Concorda?

## Ajustes feitos na codificação

- **Memória importada (caso 4 da decisão 0120).** A decisão 0120 diz que a memória vinda da importação espera a
  aprovação. Ficou assim: a do administrador entra valendo (depois da conferência de sempre), porque a tela da
  importação foi a revisão dele; a de quem não é administrador (alguém a quem o administrador deu "criar agentes" e
  "editar instruções") espera a aprovação, com o motivo "veio da importação de um agente", e não vale até lá.
- **Os segredos são tirados duas vezes:** na análise e de novo na importação, porque o texto volta da tela e a pessoa
  pode ter colado algo na revisão.
- **Skills com o mesmo nome** de uma que a empresa já tem ganham um número no fim (`reembolso-2`), em vez de recusar a
  importação.
- **Os PDFs** são lidos e guardados (antivírus e texto) antes da transação, como na base de conhecimento; se a
  transação falha, os arquivos guardados são apagados. Sem o depósito ligado, a importação com PDF é recusada e nada
  é salvo.
- **A camada da empresa** recebe os parágrafos no fim do texto que já existe (nova versão, a anterior no histórico).
- A criação de documentos da base passou a ter uma parte que grava numa transação já aberta (`gravarDocumentoNovo`),
  usada pela base e pela importação.
