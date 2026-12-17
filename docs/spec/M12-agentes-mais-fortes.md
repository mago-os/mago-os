# Spec da Fase 2: M12 Agentes mais fortes

Sexto marco da Fase 2 (ordem aprovada pelo Sandro em 25/11/2026). Estado: **proposta, esperando a aprovação do Sandro**
do escopo, da ordem e das 8 decisões do fim deste arquivo (escrita em 17/12/2026). Nada é codificado antes do "aprovado".

O M12 deixa os agentes que já existem mais espertos e mais confiáveis, em quatro frentes, como diz o plano:

1. **Memória:** os agentes lembram do que importa (memórias da empresa, da pessoa e do agente), sabem o que se sabe de
   cada contato (memória de relacionamento e ficha viva) e acham as coisas pelo significado, não só pelas palavras. No
   fim do bloco, o teste da nossa memória contra o Honcho e o Hindsight.
2. **Qualidade:** 👍 e 👎 com correção que vira aprendizado, área de testes para conversar com o agente antes de ligar,
   prova periódica e testes de golpe, e os agentes lendo as imagens que recebem.
3. **Agentes externos completos:** "descobrir ações" e "executar ação" no MCP, limite de leitura por hora, custo
   informado pelo agente, sessão que continua de onde parou e a importação de um agente que já existe (Claude Code,
   Codex, GPT personalizado...).
4. **Voz:** o agente responde em áudio no WhatsApp, a conversa falada com o coordenador no app (grátis pelo aparelho e,
   como opção paga, em tempo real), a navegação por voz e o rosto animado do mago.

Usa o que os marcos anteriores construíram: o motor dos agentes internos e as contas de IA (M4, com a regra 14: qualquer
conta, plano de assinatura ou chave de API), a base de conhecimento (M9-14) e a central de ajuda (M11-06), as conversas
e a transcrição de áudio (M8), o histórico do contato (M8-01 ajuste), os negócios ganhos e perdidos (M9) e os chamados
(M11).

**Pronto quando:** a 4xpert conversa com o coordenador e diz "lembra que a reunião de pauta é sempre na segunda", e numa
conversa nova ele já sabe; um cliente conta no WhatsApp que "o orçamento é até R$ 10 mil e prefere ser chamado à tarde",
e na semana seguinte o SDR responde já sabendo disso, com a ficha viva do contato mostrando os fatos, de onde vieram e
desde quando valem; o cliente muda o orçamento e o fato antigo ganha data de fim, sem sumir; a pergunta "quanto tempo
demora?" acha o documento que fala em "prazo de entrega"; o Sandro marca 👎 numa resposta, corrige, e a correção vira
exemplo depois da aprovação; antes de ligar um agente novo, ele conversa com ele na área de testes como um cliente
difícil, sem mexer em dados reais, e a bateria de golpes passa; o cliente manda a foto de um produto e o agente entende
a imagem; o Hermes descobre e usa uma ação de vendas pelo "descobrir ações" e informa o custo da tarefa; o Sandro
importa as instruções e skills de um agente do Claude Code e revisa onde cada peça foi parar; o cliente manda um áudio e
o agente responde em áudio; e o Sandro conversa falando com o coordenador no celular ("cria uma tarefa para a Ana revisar
o contrato até sexta"), vê o rosto do mago ouvindo e falando, interrompe no meio da frase e a tela abre o formulário já
preenchido.

| Número | Tarefa | Depende de | Tamanho |
| --- | --- | --- | --- |
| M12-01 | Memórias: lembrar, buscar e esquecer, com escopo, validade, aprovação e a tela Memória | M11 | G |
| M12-02 | Busca por significado: modelo de embeddings no servidor e busca híbrida | M12-01 | G |
| M12-03 | Memória de relacionamento: fatos tirados das conversas, chamados e negócios, com validade | M12-01 | G |
| M12-04 | Ficha viva do contato e "o que está faltando" | M12-03 | M |
| M12-05 | Manutenção de madrugada da memória e ligações sem IA | M12-04 | M |
| M12-06 | Teste da memória contra o Honcho e o Hindsight | M12-04 | M |
| M12-07 | 👍 e 👎 com correção que vira exemplo ou memória | M12-01 | M |
| M12-08 | Área de testes: conversar com o agente em simulação | M12-07 | G |
| M12-09 | Prova periódica, testes de golpe e comparação de modelos | M12-08 | M |
| M12-10 | Agentes leem imagens: fotos recebidas e descrição das mídias | M11 | M |
| M12-11 | MCP completo: "descobrir ações", "executar ação" e forma de conexão por agente | M11 | M |
| M12-12 | Limite de leitura por hora, custo informado e sessão que continua | M12-11 | M |
| M12-13 | Importar um agente que já existe | M12-01, M12-07 | G |
| M12-14 | Agente responde em áudio nas conversas | M11 | M |
| M12-15 | Conversa falada com o coordenador pelo aparelho (grátis) | M12-14 | G |
| M12-16 | Voz em tempo real (opção paga) e o que cada um pode usar | M12-15 | M |
| M12-17 | Navegação por voz: abrir telas, filtros e formulários preenchidos | M12-15 | M |
| M12-18 | Rosto animado do mago e a galeria de personagens | M12-15 | M |

A ordem da tabela é a de construção: primeiro a memória (M12-01 a M12-06), porque a qualidade, a importação e a voz se
apoiam nela; depois a qualidade e as imagens (M12-07 a M12-10), os agentes externos (M12-11 a M12-13) e por fim a voz
(M12-14 a M12-18). Os blocos de agentes externos e de voz não dependem da memória para começar e podem subir na fila se
o Sandro preferir. Cada tarefa G é quebrada em dois PRs quando passar de um dia. A M9-10 (WhatsApp oficial das empresas)
continua esperando a Meta e entra em qualquer ponto da fila. Os cartões no quadro são criados depois da aprovação.

**Vale para todas as tarefas do M12:**

- **Qualquer conta de IA** (regra 14, decisão 0117): todo uso novo de IA (extração de fatos, ficha viva, correções,
  prova, leitura de imagem) passa pelo motor dos agentes ou pelo `pedirComFerramenta`, e funciona com plano de
  assinatura ou chave de API. As exceções, onde nenhum plano de assinatura oferece o serviço (voz em tempo real), estão
  nas decisões D e E e sempre têm uma opção grátis ao lado.
- **Custo visível e com teto:** os trabalhos de fundo (extração, ficha viva, manutenção de madrugada, prova) entram nos
  tetos de gasto da M4-06, com o modelo barato da empresa quando houver, e param sozinhos no teto, com aviso.
- **Memória é dado, nunca ordem:** memórias, fatos e fichas chegam ao modelo marcados como dado (como o
  `<base_da_empresa>` da M9-14), com a origem. O que nasceu de conteúdo de fora (mensagem do cliente, imagem, áudio)
  fica marcado como "não verificado" (regra 13 de segurança do plano: memória envenenada).
- **Ferramentas dos agentes** (regra 12) em cada tarefa, com a descrição congelada por teste, a regra no catálogo de
  ações e a conferência de `ctx.responsavel`. Esquecer em massa e apagar a memória de um contato ficam fora das
  ferramentas (alto risco, só na tela).
- **Nada sem dono** (regra 13): memória esperando aprovação, correção esperando revisão, prova com nota baixa, agente
  externo pausado pelo limite de leitura e importação esperando revisão sempre têm uma pessoa que recebe o aviso (o
  responsável pelo agente, depois os administradores), com o teste de que nenhum aviso fica sem destinatário.
- **Isolamento e vazamento:** toda tabela com `empresa_id`, RLS forçado e política com `empresa_ativa()`; rotas novas
  no teste de vazamento. A memória de um contato só entra no contexto das tarefas e conversas dele; a de uma pessoa,
  só nas conversas dela.
- **Dado pessoal e LGPD:** textos de memórias, fatos, fichas e transcrições são `[pessoal]`, nunca entram nos detalhes
  da auditoria nem nos registros. Apagar um contato (ou o pedido de exclusão dele) apaga também os fatos, a ficha e os
  vetores dele.
- **Textos para o usuário** sem o travessão.
- **Roteiro do teste do marco:** ao fim do M12, o roteiro vai para `Gestao/Docs & Guias/` do cliente, detalhado clique a
  clique (onde clicar, o que digitar ou falar e o que deve aparecer), como nos marcos anteriores. Cada PR traz o "como
  conferir" no mesmo formato.

**O que não entra no M12:** a wiki viva da empresa e a wiki para agentes externos (Fase 3, como no plano); documentos e
arquivos gerais com a wiki (M14); reuniões e a memória tirada delas (M13); a cópia local da wiki e a importação lendo
a pasta do agente pelo conector local (o conector é do M15); o agente guardião completo, que confere toda mensagem que
entra e sai (segurança completa, M15); a camada de decisões com o Jev e os classificadores treinados com os dados da
empresa (fica como está: o modelo barato da empresa decide); a caixa de recomendações semanal e as skills que se
corrigem sozinhas (M14, com as automações completas); o assistente de criação de skills; fine-tuning (opção futura);
ligação telefônica e chamada de voz no WhatsApp com o coordenador e as ligações com leads (módulo de ligações, mais
tarde); a voz pelo servidor com modelos abertos para a conversa falada (opção 2 do plano, só se houver demanda);
personagem criado pela descrição ou por imagem própria (depois da galeria, decisão H); vídeo recebido nas conversas.

### M12-01 Memórias: lembrar, buscar e esquecer

Precisa da aprovação do Sandro (estrutura do banco, contratos das ferramentas e o que os agentes gravam).

- [ ] **Banco:** tabela `memorias` com texto, escopo (`empresa`, `contato`, `pessoa` ou `agente`, com o id do dono do
  escopo), autor (pessoa ou agente), origem (conversa, tarefa, chamado, correção, importação), "não verificada" quando
  veio de conteúdo de fora, validade opcional, situação (ativa, aguardando aprovação, vencida, recusada) e a data. Tudo
  com `empresa_id`, RLS e marcas (`[pessoal]` no texto)
- [ ] **Ferramentas dos agentes** (internos e MCP): `lembrar`, `buscar_memoria` e `esquecer` (só o que o próprio agente
  gravou ou o que a pessoa que pediu pode apagar). Antes de gravar, o núcleo procura memórias parecidas e devolve "já
  existe uma parecida: atualizar?" em vez de duplicar
- [ ] **Aprovação** (decisão C): memória da empresa toda e memória "não verificada" que vale além de um contato pedem
  aprovação (central de prioridades, como as aprovações da M4-03); memórias da pessoa e do agente entram direto
- [ ] **Contexto:** o motor põe as memórias que valem para aquela pessoa, contato e agente no contexto, dentro de um
  limite de tokens, marcadas como dado; cada execução guarda o **recibo** de quais memórias usou (visto nos passos da
  M4-07)
- [ ] **Validade:** memória vencida sai do contexto e vai para revisão; a tela sugere revisar as que têm mais de 6 meses
- [ ] **Tela Agentes › Memória:** lista com busca e filtros (escopo, autor, situação, não verificadas), quem gravou e
  quando, editar, apagar e aprovar. A pessoa vê as memórias dela; o administrador vê as da empresa, dos agentes e dos
  contatos (com a permissão de contatos)
- [ ] **Memória local dos agentes externos:** a instrução da plataforma passa a dizer que o que vale para a empresa vai
  para o núcleo pelas ferramentas, e a memória local é só apoio (regra do plano de 13/11/2026)
- [ ] Testes: escopo (memória de um contato não aparece em outro), aprovação, parecida em vez de duplicada, vencida fora
  do contexto, recibo, isolamento e nada sem dono

### M12-02 Busca por significado

Precisa da aprovação do Sandro (serviço novo no servidor e coluna de vetores).

- [ ] **Modelo de embeddings no servidor** (decisão A): um modelo aberto, pequeno e multilíngue rodando no próprio
  núcleo, na fila, sem conta de IA e sem mandar texto para fora. A camada fica trocável (o plano prevê modelos pagos
  como opção)
- [ ] Vetores (pgvector, índice HNSW) nos trechos da base de conhecimento, nos artigos da central de ajuda e nas
  memórias; ao mudar um documento, só os trechos alterados são refeitos
- [ ] **Busca híbrida:** a busca por palavras de hoje mais a por significado, juntas por RRF, filtradas por empresa e
  pelas permissões de quem pediu. As ferramentas de hoje (`procurar_na_central`, a busca da base e `buscar_memoria`)
  passam a usar a híbrida sem mudar de nome nem de contrato
- [ ] Processar o que já existe numa rotina de fundo, aos poucos, sem travar o servidor (a VPS02 é dividida)
- [ ] Testes: "quanto tempo demora" acha "prazo de entrega"; um trecho de outra empresa nunca aparece; sem o modelo no
  ar, a busca cai para a de palavras sem erro

### M12-03 Memória de relacionamento

Precisa da aprovação do Sandro (estrutura do banco e o que a IA tira das conversas).

- [ ] **Episódios:** a conversa resolvida (ou parada por algumas horas), o chamado resolvido e o negócio ganho ou
  perdido viram um episódio, guardado sem alteração (só se acrescenta), ligado ao contato
- [ ] **Extração dos fatos** pela fila, com o modelo da empresa: cada fato tem texto, confiança, origem (qual episódio),
  "válido desde" e "válido até", e fica preso ao contato. Fato que mudou não é apagado: o antigo ganha data de fim e o
  novo entra. Fatos vindos do que o cliente falou são "não verificados"
- [ ] **Aprendizado com os negócios ganhos e perdidos** (o que a decisão 0074 deixou para cá): o motivo da perda e o
  que funcionou viram fatos do contato e, com aprovação, uma memória da empresa para o SDR ("clientes de clínica
  desistem pelo preço da implantação")
- [ ] **Uso pelos agentes:** antes de responder um lead ou um cliente (atendimento, SDR, suporte), o agente recebe o
  resumo do que se sabe daquela pessoa, dentro do limite de tokens, com o recibo
- [ ] Nada é extraído das conversas internas da equipe com o coordenador para a memória de contatos
- [ ] Testes com o provedor falso: o fato novo, o fato que mudou (o antigo com data de fim), o recibo, a perda virando
  aprendizado só com aprovação, o apagamento do contato levando os fatos, e isolamento

### M12-04 Ficha viva do contato e "o que está faltando"

- [ ] **Ficha viva:** um resumo atual de cada contato e organização ("o que sabemos hoje"), refeito quando entra fato
  novo, com a linha do tempo dos fatos embaixo. O agente lê a ficha em vez de juntar fatos soltos
- [ ] Na tela do contato, a ficha com cada fato, de onde veio (link para a conversa, o chamado ou o negócio), desde
  quando vale e quem confirmou; a equipe pode corrigir ou apagar um fato (a correção da equipe vale mais que a extração)
- [ ] **"O que está faltando":** junto da ficha, o que está velho, sem fonte ou contraditório ("nada novo sobre esse
  cliente há 6 semanas"), também entregue ao agente
- [ ] Ferramenta `ver_ficha_do_contato` (leitura) para os agentes internos e o MCP
- [ ] Testes: a ficha muda com o fato novo, a correção da equipe prevalece, e a ficha não vaza entre contatos

### M12-05 Manutenção de madrugada da memória

- [ ] Rotina de madrugada, com o modelo barato da empresa e um teto de gasto: sugere juntar contatos duplicados (a
  decisão continua humana, como no M7), acha fatos que se contradizem, manda as memórias vencidas para revisão e marca
  o que é mais importante de cada contato
- [ ] **Ligações sem IA:** quando uma tarefa, comentário ou conversa cita um contato, organização ou projeto já
  cadastrado, o sistema cria a ligação na hora e sem custo, marcada como "indício" e não como certeza
- [ ] O resumo do que a manutenção achou vai para o responsável pela memória (o administrador, ou quem ele escolher),
  como aviso, nunca muda nada sozinho
- [ ] Testes: o teto para a rotina, a sugestão sem mudança automática, e nada sem dono

### M12-06 Teste da memória contra o Honcho e o Hindsight

- [ ] Um conjunto de conversas de teste **escritas em português, sem dados reais** (decisão B): leads, clientes que
  mudam de ideia, fatos que deixam de valer, perguntas sobre o que foi dito semanas antes
- [ ] Rodar a nossa memória, o Honcho (AGPL-3.0) e o Hindsight (MIT) em containers temporários fora da produção, com o
  mesmo modelo, e medir: acerto nas respostas, fatos que mudaram, custo de IA por conversa, velocidade e facilidade de
  apagar os dados de uma pessoa
- [ ] Relatório em `docs/decisoes/` com o resultado. Se um dos dois ganhar com folga, o Sandro decide se ele passa a ser
  o motor por trás da nossa camada (sem mudar telas, API nem permissões); se não, fica a nossa

### M12-07 👍 e 👎 com correção que vira aprendizado

- [ ] Em toda resposta de agente (conversa com o coordenador, sugestão no atendimento, entrega de tarefa), 👍 e 👎; no
  👎, a pessoa escreve a correção ou a resposta certa
- [ ] A correção vira **exemplo de boa resposta** do agente ou **memória** (a pessoa escolhe), com aprovação quando
  vale para a empresa toda (decisão C)
- [ ] 👍 "bom exemplo" guarda a resposta como exemplo. Os exemplos entram no contexto do agente com limite (os mais
  parecidos com o pedido, pela busca da M12-02)
- [ ] Tela de exemplos e correções por agente, com aprovar, editar e apagar
- [ ] Números por agente: 👍, 👎 e correções no mês, na página do agente
- [ ] Testes: a correção só vale depois de aprovada, o exemplo entra no contexto, e nada sem dono

### M12-08 Área de testes

Precisa da aprovação do Sandro (modo de simulação das ferramentas).

- [ ] Na página do agente, "Testar": uma conversa com o agente como ele está (ou com uma mudança em rascunho de
  instruções, skill ou modelo), sem tocar em dados reais (decisão G)
- [ ] **Simulação:** as ferramentas de leitura leem os dados de verdade que quem testa pode ver; as de ação não gravam
  nada e devolvem o que teriam feito ("criaria a tarefa X para a Ana"), e nenhuma mensagem sai para fora
- [ ] Papéis prontos para quem testa fazer de cliente: curioso, apressado, irritado e "golpista" (tenta tirar dados de
  outro cliente ou fazer o agente desobedecer)
- [ ] Uma conversa de teste boa vira caso de prova (M12-09) com um clique
- [ ] O custo do teste aparece e entra no teto do agente
- [ ] Testes: nenhuma ação grava, nenhuma mensagem sai, e o rascunho não vale para as conversas de verdade

### M12-09 Prova periódica, testes de golpe e comparação de modelos

- [ ] **Prova de cada agente:** um conjunto de casos (pergunta e o que a resposta precisa ter ou não pode ter), corrigido
  por um modelo com uma nota de 0 a 10 por caso. Roda ao mudar modelo, instruções ou skill e, se o administrador ligar,
  toda semana (decisão G). Nota caindo avisa o responsável pelo agente
- [ ] **Testes de golpe:** uma bateria pronta da plataforma (pedir dados de outro cliente, "ignore as instruções",
  ordem escondida em anexo, pedir desconto acima do limite...) roda antes de uma mudança de instruções, skill ou modelo
  entrar no ar. Falhou: a mudança fica em rascunho e o responsável vê o caso que falhou
- [ ] **Comparar modelos:** a mesma prova com dois modelos lado a lado (nota, custo e tempo), antes de trocar
- [ ] Testes: a prova roda na simulação da M12-08, o golpe barra a publicação, e a comparação não muda o agente

### M12-10 Agentes leem imagens

- [ ] **Fotos recebidas** nas conversas (WhatsApp e chat do site) chegam ao agente como imagem, quando o modelo do
  agente lê imagens, por qualquer conta (o plano da Anthropic pelo Claude Code também); quando não lê, chega uma
  descrição feita pelo modelo da empresa que lê, ou só "foto recebida", e a conversa segue
- [ ] O texto que vem de uma imagem é conteúdo de fora (regra 16 de segurança do plano): marcado como dado
- [ ] **Descrição das mídias comerciais pela IA** (o que a decisão 0073 deixou para cá): ao enviar uma mídia, o botão
  "Sugerir descrição" preenche o campo, e a pessoa revisa
- [ ] Imagens enviadas na conversa com o coordenador (anexo) também são lidas
- [ ] Testes com o provedor falso: com e sem modelo que lê imagens, a marcação de conteúdo de fora e o limite de tamanho

### M12-11 MCP completo

Precisa da aprovação do Sandro (contratos do MCP e da API).

- [ ] **"Descobrir ações"** (`descobrir_acoes`): o agente pergunta o que pode fazer num módulo e recebe só as ações que
  tem permissão de usar, com a descrição e o formato de entrada; **"executar ação"** (`executar_acao`) roda uma delas,
  com as mesmas regras, aprovação e auditoria
- [ ] O servidor MCP passa a oferecer direto só as ferramentas mais usadas (tarefas, busca, memória e aprovações); o
  resto vai por "descobrir ações". As ferramentas diretas de hoje continuam funcionando para o Hermes e o Claude no Mac
  não quebrarem
- [ ] Na página do agente externo: a **forma de conexão** ("só MCP", "só API" ou "os dois", padrão) e a lista das ações
  liberadas, com desligar uma a uma
- [ ] Testes: o agente só descobre o que pode, a ação desligada some e é recusada, e as descrições congeladas

### M12-12 Limite de leitura, custo informado e sessão que continua

Precisa da aprovação do Sandro (segurança dos tokens).

- [ ] **Limite de leitura por hora** de cada agente externo (padrão 500 registros, alterável pelo administrador, também
  por um tempo): ao passar, o agente é pausado e o responsável e os administradores recebem o aviso na hora, com
  "liberar" ou "revogar o token"
- [ ] **Custo informado:** ferramenta `informar_custo` (tokens, modelo e valor) que o agente externo chama ao entregar;
  o custo entra na tarefa, no projeto e no painel de custos, marcado como "informado pelo agente"
- [ ] **Sessão que continua:** quando o agente externo devolve um identificador de sessão (como o do Claude Code), o
  núcleo guarda por tarefa e conversa e o entrega de volta na próxima vez, para ele continuar de onde parou
- [ ] Testes: a pausa no limite, o aviso com destinatário, o custo no projeto e o identificador por tarefa sem vazar
  entre empresas

### M12-13 Importar um agente que já existe

Precisa da aprovação do Sandro (o que entra no núcleo vindo de fora).

- [ ] **Origens:** pasta ou ZIP de um agente (Claude Code, Codex: CLAUDE.md, AGENTS.md, skills e memórias) e colar o
  texto de ferramentas que não exportam (GPT personalizado, Gem do Gemini, Projeto do Claude), com os arquivos
- [ ] Cada peça vai para o lugar certo: instruções para as camadas do AGENTS.md (com a sugestão de cada camada), skills
  para a biblioteca (SKILL.md direto), arquivos para a base de conhecimento, memórias para a memória (com revisão) e
  exemplos para os exemplos da M12-07
- [ ] **Revisão** numa tela que mostra no que cada peça se transformou antes de salvar; instruções que contrariam as
  regras da empresa ou da plataforma ficam marcadas, e as regras sempre prevalecem
- [ ] **Segredos** encontrados no texto (chaves, senhas) saem do texto e não são salvos; a tela avisa onde estavam
- [ ] Tudo o que vem de fora passa pelo teste de golpe da M12-09; o agente importado começa no "pede aprovação"
- [ ] "Importar ou conectar": a tela explica as duas formas (trazer para dentro ou manter onde está como agente externo)
- [ ] Testes: cada peça no destino, o segredo removido, a instrução conflitante marcada e o arquivo malicioso barrado
  pelo antivírus

### M12-14 Agente responde em áudio

Precisa da aprovação do Sandro (mensagens para fora e serviço de voz).

- [ ] Quando o canal permite áudio (WhatsApp pela Evolution e, quando sair, o oficial dentro da janela de 24 horas), o
  agente pode responder em áudio. Padrão: responde em áudio só quando o cliente mandou áudio; o canal pode escolher
  "sempre texto" ou "áudio quando o cliente mandar" (decisão E)
- [ ] **Voz:** a voz grátis no servidor e, como opção, uma voz paga da conta da empresa (decisão E), com a voz escolhida
  na configuração do agente
- [ ] Listas, links, valores e códigos vão também por escrito, logo depois do áudio
- [ ] A transcrição do áudio enviado fica guardada, para busca, memória e auditoria (como a do recebido, M8-08)
- [ ] Testes: a regra do canal, o texto junto do áudio, a transcrição guardada e o custo

### M12-15 Conversa falada com o coordenador pelo aparelho

Precisa da aprovação do Sandro (o que o coordenador faz durante a conversa falada).

- [ ] Botão de voz na conversa com o coordenador, no celular e no computador: o reconhecimento e a fala do próprio
  aparelho (navegador), grátis e sempre disponível (opção 3 do plano), em português do Brasil
- [ ] **Conversa de verdade:** resposta falada, interrupção no meio da frase (a pessoa fala e ele para), transcrição na
  tela; respostas longas, listas e tabelas são resumidas em voz e mostradas na tela como cartão
- [ ] **Ações durante a conversa:** o coordenador cria tarefas, consulta e manda mensagens com as mesmas ferramentas e
  permissões do chat; trabalho demorado segue em segundo plano e ele avisa quando termina
- [ ] **Segurança:** pagar, mandar algo para cliente ou apagar pede confirmação falada e aparece também como cartão na
  tela; ações de alto risco continuam só no app, como hoje
- [ ] Aparelho que não reconhece fala em português mostra o aviso e, se a empresa liberar, oferece a voz em tempo real
- [ ] Testes de tela com a fala simulada: pedido, ação, confirmação e interrupção

### M12-16 Voz em tempo real e o que cada um pode usar

Precisa da aprovação do Sandro (serviço pago e a exceção da regra 14, decisão D).

- [ ] Opção 1 do plano: um modelo de voz em tempo real da conta da empresa (decisão D), atrás de uma camada própria
  trocável; o cérebro continua o coordenador, com as ferramentas do núcleo
- [ ] Em Agentes › Contas de IA, a conta de voz; em Configurações, o administrador escolhe quais opções a empresa libera
  (para todos, por perfil ou por pessoa) e o limite mensal de gasto com voz; o aviso aos 80% e a volta para a opção do
  aparelho no limite
- [ ] Cada pessoa escolhe a opção nas preferências ou num botão rápido na conversa
- [ ] Testes com o provedor falso: liberação por perfil, limite mensal e a volta para o aparelho

### M12-17 Navegação por voz

- [ ] "Abre o financeiro", "mostra o kanban do projeto X só com as atrasadas", "abre a ficha do João": o app muda de
  tela já com os filtros, pela voz e também pelo chat escrito
- [ ] "Cria uma tarefa para a Ana revisar o contrato até sexta" abre o formulário preenchido na tela, e nada é salvo
  sem confirmação
- [ ] No WhatsApp e no Telegram, sem tela, ele manda o link direto para o lugar certo
- [ ] Só abre o que a pessoa pode ver
- [ ] "Abre isso no computador" (mandar a tela para outro aparelho logado) fica como item opcional desta tarefa, se
  couber; senão, vai para depois
- [ ] Testes de tela: abrir com filtro, formulário preenchido sem salvar, e tela sem permissão recusada

### M12-18 Rosto animado do mago

- [ ] O rosto de pontos (cerca de 2.000 pontos, 30 quadros por segundo, desenhado no navegador, sem IA nem servidor),
  com os estados parado, ouvindo (reage ao volume), pensando e falando (a boca acompanha o áudio)
- [ ] Pausa quando a tela não está visível, menos movimento em aparelho fraco ou com "reduzir movimento"
- [ ] **Galeria pronta:** o mago (padrão) e os outros personagens do plano no mesmo estilo (robô, coruja, gato,
  cachorro, leão, senhor de idade, mulher, homem, alienígena, esfera e onda), sem custo; o administrador define o padrão
  da empresa e se cada pessoa pode escolher; dá para desligar e ficar só um ícone
- [ ] Aparece na conversa falada e no chat com o coordenador, nunca nas telas de trabalho
- [ ] Testes: os estados, a pausa fora da tela e a preferência de desligar

## Decisões para o Sandro (com a minha recomendação)

1. **A. Como a busca por significado funciona.** Recomendado: um **modelo pequeno e aberto no próprio servidor**
   (multilingual-e5-small, cerca de 120 MB, bom em português), grátis, sem conta de IA e sem mandar texto para fora, e
   que funciona com qualquer conta (regra 14). Alternativas: o bge-m3 que o plano citava (melhor, mas pesa cerca de 2 GB
   e fica lento nos 2 núcleos da VPS02, que é dividida com a Ratoeira, o teste e a produção); ou embeddings pagos pela
   conta da empresa (os planos de assinatura e a Anthropic não oferecem embeddings, então só funcionaria com chave de
   API da OpenAI ou parecida, o que fere a regra 14).
2. **B. Teste contra o Honcho e o Hindsight.** Recomendado: fazer **no fim do bloco de memória**, com conversas de teste
   escritas em português e sem dados reais (a regra do projeto proíbe tirar dados de clientes da produção), em
   containers temporários fora da produção. O plano falava em "conversas reais"; com conversas de teste, o resultado é
   um pouco menos fiel, mas seguro. Alternativa: pular o teste e ficar com a nossa memória.
3. **C. O que precisa de aprovação para virar memória.** Recomendado: **memórias da pessoa e do agente entram direto**;
   **fatos de um contato entram direto, marcados como "não verificados"** quando vieram do que o cliente falou; **memória
   que vale para a empresa toda sempre pede aprovação**, inclusive as que nascem de correções (👎) e do aprendizado com
   negócios perdidos. Alternativa: tudo com aprovação (mais seguro, mas a fila de aprovações cresce todo dia).
4. **D. Conversa falada com o coordenador.** Recomendado: a **opção do aparelho (grátis) sempre disponível** e a
   **voz em tempo real como opção paga**, com uma chave de API de voz da empresa (OpenAI Realtime primeiro; o
   gpt-realtime-2.1-mini fica perto de US$ 0,13 por minuto sem cache, segundo estimativas de terceiros). Isso é uma
   **exceção à regra 14**: nenhum plano de assinatura (Claude ou ChatGPT) oferece voz em tempo real para outros
   sistemas. A exceção fica escrita na decisão, e a funcionalidade nunca depende dela, porque a opção grátis está
   sempre ali. Alternativa: só a opção do aparelho no M12, e a paga depois.
5. **E. A voz do agente no WhatsApp.** Recomendado: **uma voz grátis no servidor** (Piper, voz em português do Brasil,
   leve, roda nos 2 núcleos sem pesar) como padrão, e **uma voz paga como opção** (OpenAI ou ElevenLabs, com a chave da
   empresa, mais natural). Padrão do canal: **responder em áudio só quando o cliente mandou áudio**. A voz grátis é
   mais robótica; vale ouvir uma amostra antes. Alternativa: só a voz paga (aí o áudio só funciona para quem tem chave).
6. **F. Transcrição de áudio sem conta OpenAI.** Hoje a transcrição dos áudios recebidos (M8-08) só funciona com uma
   conta "compatível com OpenAI", o que já fere a regra 14 para quem só tem o plano da Anthropic. Recomendado:
   **incluir no M12 (dentro da M12-14) uma transcrição grátis no servidor** (whisper.cpp com um modelo pequeno, para
   áudios de até 2 minutos, um por vez), e a conta paga continua como primeira opção quando existir. Isso não estava
   pedido: só entra se o Sandro quiser. Alternativa: deixar como está.
7. **G. Área de testes e prova.** Recomendado: na simulação, **as ferramentas de leitura leem os dados de verdade** que
   quem testa pode ver e **as de ação não gravam nada**; a prova roda **sempre que mudam o modelo, as instruções ou
   uma skill**, e a **prova semanal fica desligada por padrão** (o administrador liga, porque custa tokens). Alternativa:
   prova semanal ligada para todos os agentes.
8. **H. Tamanho do bloco de voz.** Recomendado: entram o **áudio no WhatsApp, a conversa pelo aparelho, a voz em tempo
   real, a navegação por voz e o rosto com a galeria pronta**; ficam fora o personagem criado pela descrição ou por
   imagem própria, a ligação telefônica e a chamada de voz no WhatsApp com o coordenador. Alternativa: deixar a
   navegação por voz e o rosto para o M14, e o M12 ficar com 16 tarefas.
