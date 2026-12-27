# Spec da Fase 2: M12 Agentes mais fortes

Sexto marco da Fase 2 (ordem aprovada pelo Sandro em 25/11/2026). Estado: escrita em 17/12/2026; no mesmo dia o Sandro
aprovou as decisões A, B, D, E, F e G (E com voz em inglês, F só com a transcrição paga) e a regra 14 ganhou as exceções
da voz em tempo real e da transcrição. Depois aprovou a H e, por fim, a C (memória automática, com aprovação só em 4 casos e
sem prazo para caducar). **Escopo, ordem e as 9 decisões aprovados pelo Sandro em 17/12/2026.** As subtarefas detalham o
escopo aprovado; mudança de escopo continua precisando da aprovação dele.

O M12 deixa os agentes que já existem mais espertos e mais confiáveis, em quatro frentes, como diz o plano:

1. **Memória:** os agentes lembram do que importa (memórias da empresa, da pessoa e do agente), sabem o que se sabe de
   cada contato (memória de relacionamento e ficha viva) e acham as coisas pelo significado, não só pelas palavras. O teste
   contra o Hindsight fica adiado: primeiro a nossa memória roda por um tempo (decisão do Sandro em 17/12/2026).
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
| M12-06 | Teste da memória contra o Hindsight (**adiada**: só quando o Sandro pedir) | M12-04 | M |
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

A ordem da tabela é a de construção: primeiro a memória (M12-01 a M12-05; a M12-06 está adiada), porque a qualidade, a importação e a voz se
apoiam nela; depois a qualidade e as imagens (M12-07 a M12-10), os agentes externos (M12-11 a M12-13) e por fim a voz
(M12-14 a M12-18). Os blocos de agentes externos e de voz não dependem da memória para começar e podem subir na fila se
o Sandro preferir. Cada tarefa G é quebrada em dois PRs quando passar de um dia. A M9-10 (WhatsApp oficial das empresas)
continua esperando a Meta e entra em qualquer ponto da fila. Cartões no quadro: issues #438 (M12-01) a #455 (M12-18).

**Vale para todas as tarefas do M12:**

- **Qualquer conta de IA** (regra 14, decisão 0117): todo uso novo de IA (extração de fatos, ficha viva, correções,
  prova, leitura de imagem) passa pelo motor dos agentes ou pelo `pedirComFerramenta`, e funciona com plano de
  assinatura ou chave de API. As exceções, onde nenhum plano de assinatura oferece o serviço (voz em tempo real e
  transcrição), estão nas decisões D e F e na regra 14; nelas a funcionalidade nunca para sem a chave.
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
  escopo, mais `area` para a memória de uma área como vendas, suporte ou financeiro, que só chega aos agentes e às
  pessoas daquela área), autor (pessoa ou agente), origem (conversa, tarefa, chamado, correção, importação), "não verificada" quando
  veio de conteúdo de fora, validade opcional, situação (ativa, aguardando aprovação, vencida, recusada) e a data. Tudo
  com `empresa_id`, RLS e marcas (`[pessoal]` no texto)
- [ ] **Ferramentas dos agentes** (internos e MCP): `lembrar`, `buscar_memoria` e `esquecer` (só o que o próprio agente
  gravou ou o que a pessoa que pediu pode apagar). Antes de gravar, o núcleo procura memórias parecidas e devolve "já
  existe uma parecida: atualizar?" em vez de duplicar
- [ ] **Gestão automática** (decisão C), com as travas: o que o cliente fala só vale para aquele contato e nunca vira
  memória da empresa sozinho; memória da empresa toda só nasce do que a equipe diz ou corrige, ou de um motivo que se
  repete em pelo menos 3 negócios nos últimos 6 meses; antes de gravar, um modelo barato confere se a memória contradiz
  as regras da empresa ou parece manipulação; CPF, cartão, senhas e dados de saúde nunca viram memória (o agente pode
  usar o dado na hora, sem gravar)
- [ ] **Filtro de dados sensíveis por padrão** (ideia do Hindsight), antes de qualquer IA e sem custo: CPF (com o dígito
  verificador), cartão (com o algoritmo de Luhn), senhas, tokens e chaves de API são reconhecidos e só aquele trecho é
  mascarado ("[CPF removido]"), sem descartar o resto da memória. Dado de saúde continua com a conferência do modelo
  barato. Vale para memórias, fatos e episódios
- [ ] **Aprovação só em 4 casos** (decisão C): (1) aprendizado dos negócios que fala de dinheiro ou promessa ao cliente
  (preço, desconto, prazo, forma de pagamento, garantia ou reembolso); (2) regra de dinheiro ou promessa dita por quem
  não é administrador nem gestor da área; (3) memória vinda da equipe que contradiz uma regra da empresa (a manipulação
  vinda de cliente é descartada direto); (4) a importação de um agente, numa revisão só (M12-13). O pedido vai ao
  gestor da área do assunto e, sem ele, aos administradores (nada sem dono), aparece na central de prioridades com a
  origem e **não caduca**: fica pendente até alguém tratar, e o resumo semanal lembra as pendentes. Enquanto espera, os
  agentes seguem sem a regra nova. (Diferente das aprovações de ações da M4-03, que vencem em 24 horas.)
- [ ] **Resumo semanal** no sino e na central de prioridades, só na semana em que algo mudou (memórias novas, as da
  empresa toda e as pendentes), com o link para a tela Memória; e "desfazer" na tela
- [ ] **Contexto:** o motor põe as memórias que valem para aquela pessoa, contato e agente no contexto, dentro de um
  limite de tokens, marcadas como dado; cada execução guarda o **recibo** de quais memórias usou (visto nos passos da
  M4-07)
- [ ] **Validade:** a memória vale até alguém mudar; a que traz uma data ("de férias até 10/01") vence sozinha nessa data
  e sai do contexto; depois de 12 meses, a memória aparece na lista "revisar" da tela, mas continua valendo
- [ ] **Tela Agentes › Memória:** lista com busca e filtros (escopo, autor, situação, não verificadas), quem gravou e
  quando, editar, apagar e desfazer. Cada pessoa vê, corrige e apaga as memórias sobre ela (preferências e o que os
  agentes anotaram dela); o administrador vê as da empresa, dos agentes e dos
  contatos (com a permissão de contatos)
- [ ] **Memória local dos agentes externos:** a instrução da plataforma passa a dizer que o que vale para a empresa vai
  para o núcleo pelas ferramentas, e a memória local é só apoio (regra do plano de 13/11/2026)
- [ ] Testes: escopo (memória de um contato não aparece em outro, memória de vendas não chega ao agente do suporte),
  o filtro por padrão (CPF válido mascarado, número parecido que não é CPF mantido), cada trava e cada caso de aprovação da decisão C (inclusive a pendência
  sem prazo), parecida em vez de duplicada, vencida fora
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
- [ ] **Busca por data e por ligações** (ideia do Hindsight): quando a pergunta traz um período ("o que aconteceu com
  a Clínica Sorriso em junho?"), a busca filtra pela data; e ela segue as ligações que já existem no banco (contato,
  organização, negócio, chamado, conversa) para trazer o que está ligado ao que foi achado, sem IA e sem banco de grafo
- [ ] Processar o que já existe numa rotina de fundo, aos poucos, sem travar o servidor (a VPS02 é dividida)
- [ ] Testes: "quanto tempo demora" acha "prazo de entrega"; "em junho" só traz o que é de junho; a busca pela
  organização traz os negócios e chamados ligados a ela; um trecho de outra empresa nunca aparece; sem o modelo no
  ar, a busca cai para a de palavras sem erro

### M12-03 Memória de relacionamento

Precisa da aprovação do Sandro (estrutura do banco e o que a IA tira das conversas).

- [ ] **Episódios:** a conversa resolvida (ou parada por algumas horas), o chamado resolvido e o negócio ganho ou
  perdido viram um episódio, guardado sem alteração (só se acrescenta), ligado ao contato
- [ ] **Extração dos fatos** pela fila, com o modelo da empresa: cada fato tem texto, confiança, origem (qual episódio),
  "válido desde" e "válido até", e fica preso ao contato. Fato que mudou não é apagado: o antigo ganha data de fim e o
  novo entra. Fatos vindos do que o cliente falou são "não verificados"
- [ ] **Citação e contagem de provas** (ideia do Hindsight): cada fato guarda a frase exata de onde saiu e quantas vezes
  foi confirmado, com a data da última confirmação ("orçamento de R$ 12 mil, dito 3 vezes, última em 10/12"). Fato
  confirmado de novo não vira outro fato: a contagem sobe. Mais provas, mais peso no resumo e na ficha
- [ ] **Quem disse e compromissos** (ideia do Honcho): cada fato diz quem falou, o contato ou o nosso lado (pessoa ou
  agente). Promessa do nosso lado ("retorno até sexta", "10% de desconto na implantação") vira **compromisso**, visto na
  ficha; compromisso com prazo vira tarefa com responsável (o dono da conversa, pela ordem de quem cuida, regra 13).
  Antes de responder, o agente recebe os compromissos em aberto com aquele contato, para não desdizer o colega
- [ ] **Resumo corrido de conversas longas** (ideia do Honcho): numa conversa com mais de 40 mensagens, o agente recebe
  um resumo do começo e as últimas mensagens, em vez de tudo. O resumo é refeito pela fila a cada 20 mensagens novas,
  com o modelo barato da empresa e dentro do teto de gasto
- [ ] **Apagar a origem apaga o que veio dela** (ideia do Hindsight e lição de um defeito do Honcho): apagar uma
  conversa, um chamado, um negócio ou um contato apaga os episódios, os fatos, os compromissos e os resumos tirados
  dele, e a ficha é refeita. Nada tirado de um dado apagado continua aparecendo em busca nenhuma (LGPD)
- [ ] **Aprendizado com os negócios ganhos e perdidos** (o que a decisão 0074 deixou para cá): o motivo da perda e o
  que funcionou viram fatos do contato e, quando o mesmo motivo se repete em pelo menos 3 negócios, uma memória da
  empresa para o SDR ("clientes de clínica desistem pelo preço da implantação")
- [ ] **Uso pelos agentes:** antes de responder um lead ou um cliente (atendimento, SDR, suporte), o agente recebe o
  resumo do que se sabe daquela pessoa, dentro do limite de tokens, com o recibo
- [ ] Nada é extraído das conversas internas da equipe com o coordenador para a memória de contatos
- [ ] Testes com o provedor falso: o fato novo, o fato que mudou (o antigo com data de fim), a contagem de provas, o
  compromisso que vira tarefa com responsável, o resumo corrido, o apagamento da origem levando tudo o que veio dela,
  o recibo, a perda virando
  aprendizado só a partir de 3 negócios, o apagamento do contato levando os fatos, e isolamento

### M12-04 Ficha viva do contato e "o que está faltando"

- [ ] **Ficha viva:** um resumo atual de cada contato e organização ("o que sabemos hoje"), refeito quando entra fato
  novo, com a linha do tempo dos fatos embaixo. O agente lê a ficha em vez de juntar fatos soltos
- [ ] **Cartão curto do contato** (ideia do Honcho): umas 5 linhas (quem é, em que pé está, compromissos em aberto e o
  que mais importa) que sempre vão para o agente; a ficha completa só quando ele pede, pela ferramenta. Gasta menos e
  responde mais rápido. O cartão é refeito junto com a ficha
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

### M12-06 Teste da memória contra o Hindsight (adiada)

**Adiada por decisão do Sandro em 17/12/2026:** primeiro a nossa memória roda por um tempo de verdade; depois, se ele
achar necessário, este teste é feito. Não entra na ordem do M12. Quando voltar, entra também a reordenação local dos
resultados e o modelo de busca do Hindsight (ideia 9 da revisão), medidos contra os nossos.

- [ ] Um conjunto de conversas de teste **escritas em português, sem dados reais** (decisão B): leads, clientes que
  mudam de ideia, fatos que deixam de valer, perguntas sobre o que foi dito semanas antes
- [ ] Rodar a nossa memória e o Hindsight (MIT) em containers temporários fora da produção, com o mesmo modelo, e medir: acerto nas respostas, fatos que mudaram, custo de IA por conversa, velocidade e facilidade de
  apagar os dados de uma pessoa
- [ ] Só o Hindsight entra (decidido pelo Sandro em 17/12/2026): o Honcho encaixa bem em conversas e isola as empresas
  com RLS como o nosso, mas hoje não apaga um participante (pedidos abertos #997 e #998 no projeto dele), o que falha na
  LGPD. Fica para uma comparação futura, se precisar
- [ ] Relatório em `docs/decisoes/` com o resultado. Se o Hindsight ganhar com folga, o Sandro decide se ele passa a ser
  o motor por trás da nossa camada (sem mudar telas, API nem permissões); se não, fica a nossa

### M12-07 👍 e 👎 com correção que vira aprendizado

- [ ] Em toda resposta de agente (conversa com o coordenador, sugestão no atendimento, entrega de tarefa), 👍 e 👎; no
  👎, a pessoa escreve a correção ou a resposta certa
- [ ] A correção vira **exemplo de boa resposta** do agente ou **memória** (a pessoa escolhe), automaticamente, com as
  travas da decisão C
- [ ] 👍 "bom exemplo" guarda a resposta como exemplo. Os exemplos entram no contexto do agente com limite (os mais
  parecidos com o pedido, pela busca da M12-02)
- [ ] Tela de exemplos e correções por agente, com editar e apagar
- [ ] Números por agente: 👍, 👎 e correções no mês, na página do agente
- [ ] Testes: a correção passa pelas travas, o exemplo entra no contexto, e nada sem dono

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
- [ ] **Voz grátis no servidor** (Piper), com vozes em português do Brasil e em inglês, escolhida pelo idioma da
  conversa (decisão E)
- [ ] **Voz paga, opcional:** conta de voz em Agentes › Contas de IA (OpenAI gpt-4o-mini-tts ou ElevenLabs); na página
  do agente, a voz (com "ouvir amostra") e a velocidade; o custo entra na execução e no teto do agente; se a chave
  falhar ou o teto acabar, responde por escrito (19/12/2026: a voz grátis saiu, decisão 0132)
- [ ] **Transcrição só pela conta paga** (decisão F): sem conta de transcrição, o áudio fica na conversa, ela passa para
  uma pessoa com a nota "áudio sem transcrição", o agente responde ao cliente que recebeu o áudio sem inventar o
  conteúdo, quem cuida recebe o aviso e Contas de IA mostra "cadastre uma conta de transcrição" (exceção da regra 14)
- [ ] Listas, links, valores e códigos vão também por escrito, logo depois do áudio
- [ ] A transcrição do áudio enviado fica guardada, para busca, memória e auditoria (como a do recebido, M8-08)
- [ ] Testes: a regra do canal, o texto junto do áudio, a transcrição guardada e o custo

### M12-15 Conversa falada com o coordenador pelo aparelho

> **Mudou em 27/12/2026 ([decisão 0141](../decisoes/0141-voz-so-paga.md)):** a voz do aparelho saiu, a pedido do Sandro
> (qualidade ruim). A conversa falada é só pela voz em tempo real paga (M12-16); sem ela, a conversa fica em texto.

Precisa da aprovação do Sandro (o que o coordenador faz durante a conversa falada).

- [x] Botão de voz na conversa com o coordenador, no celular e no computador: o reconhecimento e a fala do próprio
  aparelho (navegador), grátis e sempre disponível (opção 3 do plano), em português do Brasil
- [x] **Conversa de verdade:** resposta falada, interrupção no meio da frase (a pessoa fala e ele para), transcrição na
  tela; respostas longas, listas e tabelas são resumidas em voz e mostradas na tela como cartão
- [x] **Ações durante a conversa:** o coordenador cria tarefas, consulta e manda mensagens com as mesmas ferramentas e
  permissões do chat; trabalho demorado segue em segundo plano e ele avisa quando termina
- [x] **Segurança:** pagar, mandar algo para cliente ou apagar pede confirmação falada e aparece também como cartão na
  tela; ações de alto risco continuam só no app, como hoje
- [x] Aparelho que não reconhece fala em português mostra o aviso (a oferta da voz em tempo real entra com a M12-16)
- [x] Testes de tela com a fala simulada: pedido, ação, confirmação e interrupção

### M12-16 Voz em tempo real e o que cada um pode usar

Precisa da aprovação do Sandro (serviço pago e a exceção da regra 14, decisão D).

- [x] Opção 1 do plano: um modelo de voz em tempo real da conta da empresa (decisão D), atrás de uma camada própria
  trocável; o cérebro continua o coordenador, com as ferramentas do núcleo
- [x] Em Agentes › Contas de IA, a conta de voz; em Agentes › Voz (decisão 0134), o administrador escolhe quais opções a empresa libera
  (para todos, por perfil ou por pessoa) e o limite mensal de gasto com voz; o aviso aos 80% e a volta para a opção do
  aparelho no limite
- [x] Cada pessoa escolhe a opção nas preferências ou num botão rápido na conversa
- [x] Testes com o provedor falso: liberação por perfil, limite mensal e a volta para o aparelho

### M12-17 Navegação por voz

- [x] "Abre o financeiro", "mostra o kanban do projeto X só com as atrasadas", "abre a ficha do João": o app muda de
  tela já com os filtros, pela voz e também pelo chat escrito
- [x] "Cria uma tarefa para a Ana revisar o contrato até sexta" abre o formulário preenchido na tela, e nada é salvo
  sem confirmação
- [x] No WhatsApp e no Telegram, sem tela, ele manda o link direto para o lugar certo
- [x] Só abre o que a pessoa pode ver
- [ ] (depois, decisão 0135) "Abre isso no computador" (mandar a tela para outro aparelho logado) fica como item opcional desta tarefa, se
  couber; senão, vai para depois
- [x] Testes de tela: abrir com filtro, formulário preenchido sem salvar, e tela sem permissão recusada

### M12-18 Rosto animado do mago

- [x] O rosto de pontos (cerca de 2.000 pontos, 30 quadros por segundo, desenhado no navegador, sem IA nem servidor),
  com os estados parado, ouvindo (reage ao volume), pensando e falando (a boca acompanha o áudio)
- [x] Pausa quando a tela não está visível, menos movimento em aparelho fraco ou com "reduzir movimento"
- [x] **Galeria pronta:** o mago (padrão) e os outros personagens do plano no mesmo estilo (robô, coruja, gato,
  cachorro, leão, senhor de idade, mulher, homem, alienígena, esfera e onda), sem custo; o administrador define o padrão
  da empresa e se cada pessoa pode escolher; dá para desligar e ficar só um ícone
- [x] Aparece na conversa falada e no chat com o coordenador, nunca nas telas de trabalho
- [x] Testes: os estados, a pausa fora da tela e a preferência de desligar

## Decisões do Sandro (17/12/2026)

1. **A. Busca por significado:** aprovado o modelo pequeno e aberto no servidor (multilingual-e5-small), grátis, sem
   conta de IA e sem mandar texto para fora. O bge-m3 pesa demais para a VPS02 e os embeddings pagos ferem a regra 14.
   A camada fica trocável.
2. **B. Nossa memória e o teste:** a memória é a nossa, no PostgreSQL do núcleo (decisão do plano de 15/11/2026):
   episódios que não mudam, fatos com origem e validade, ficha viva por cima. Só o Hindsight será comparado (escolha
   do Sandro em 17/12/2026; o Honcho fica para depois, se precisar), com conversas de teste escritas em português, sem
   dados reais, e só depois de a nossa memória rodar por um tempo (decisão I). Se ele ganhar com folga, o Sandro decide se vira o motor por trás das nossas
   telas.
3. **C. Memória automática:** aprovado, para não sobrecarregar quem aprova. Tudo entra sozinho, com as travas da
   M12-01, e só 4 casos pedem aprovação (aprendizado dos negócios sobre dinheiro ou promessa; regra de dinheiro ou
   promessa dita por quem não é gestor; memória da equipe que contradiz uma regra; importação de agente). O pedido não
   caduca: fica pendente até o responsável tratar. Também aprovado: 3 negócios em 6 meses para virar aprendizado;
   resumo semanal só no sino, quando algo mudar; memória vale até mudar, com revisão aos 12 meses, e a que traz data
   vence nela; cada pessoa vê e corrige as memórias sobre ela.
4. **D. Conversa falada:** aprovado. A voz do aparelho é grátis e sempre disponível; a voz em tempo real é opção paga,
   com chave de API. A regra 14 ganhou essa exceção por escrito.
5. **E. Voz do agente no WhatsApp:** aprovado, com a voz grátis no servidor (Piper) em português do Brasil **e em
   inglês**, e a voz paga opcional (OpenAI ou ElevenLabs). Responde em áudio só quando o cliente mandou áudio.
6. **F. Transcrição:** só a paga, sem a opção grátis no servidor. Sem conta de transcrição, o áudio vai para uma pessoa,
   com aviso (segunda exceção da regra 14).
7. **G. Área de testes e prova:** aprovado. Na simulação, a leitura usa dados de verdade e as ações não gravam; a prova
   roda ao mudar modelo, instruções ou skill, e a semanal começa desligada.
8. **H. Bloco de voz (aprovado):** entram áudio no WhatsApp, conversa pelo aparelho, tempo real, navegação por
   voz e o rosto com a galeria. Ficam fora, com destino proposto: personagem por descrição ou imagem própria (M14, com o
   kit de marca); ligação telefônica e chamada de voz no WhatsApp com o coordenador (Fase 3, com o módulo de ligações,
   ou M15 se o Sandro quiser antes).
9. **I. Ideias do Hindsight e do Honcho (17/12/2026):** depois de comparar os dois, o Sandro aprovou 8 ideias para a
   nossa memória: citação e contagem de provas nos fatos, filtro de dados sensíveis por padrão, apagar a origem apaga o
   que veio dela, cartão curto do contato, escopo de área, quem disse e compromissos (que viram tarefa com
   responsável), busca por data e por ligações e o resumo corrido de conversas longas. Ficaram de fora as
   "experiências" do agente (já vêm pelo 👍 e 👎), os perfis de personalidade da memória e as páginas livres de
   conhecimento (wiki viva, Fase 3). O teste contra o Hindsight (M12-06) fica **adiado**: a nossa memória roda por um
   tempo e só depois, se o Sandro achar necessário, compara-se com ele, junto com a reordenação local dos resultados.
