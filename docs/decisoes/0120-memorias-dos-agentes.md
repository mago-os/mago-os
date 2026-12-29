# 0120 Memórias dos agentes: lembrar, buscar e esquecer

- **Data:** 17/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 17/12/2026, com as opções recomendadas nas perguntas A a E)
- **Tarefa:** M12-01, cartão #438

## Contexto

Hoje cada execução de agente começa do zero: o que a equipe ensinou numa conversa ("o Sandro prefere relatório em
tópicos", "não oferecemos desconto na implantação") se perde quando a conversa acaba. O plano decidiu em 15/11/2026
que a memória é do núcleo, no PostgreSQL, e não dos agentes; a spec do M12 (decisões B, C e I, aprovadas em
17/12/2026) fixou a gestão automática, os 4 casos de aprovação sem prazo para caducar, o filtro de dados sensíveis por
padrão e o escopo de área. Esta decisão diz como isso vira banco, ferramentas, contexto e tela.

## Decisão

1. **Uma memória é uma frase curta** (até 500 caracteres) que vale num **escopo**:
   - `empresa`: vale para todos os agentes da empresa;
   - `area`: vale para os agentes e as pessoas de uma área (o mesmo texto de área do vínculo e dos canais, como
     "comercial" ou "suporte");
   - `pessoa`: preferência ou fato de uma pessoa da equipe ("prefere relatório em tópicos"), vale quando ela pede;
   - `agente`: vale só para aquele agente ("neste canal, cumprimente pelo nome");
   - `contato`: o que se sabe de um contato, vale quando o agente fala com ele ou sobre ele.
   Cada memória guarda quem gravou (pessoa ou agente, e a pessoa que pediu quando foi um agente), a origem (conversa,
   tarefa, chamado, correção, importação ou tela, com o id), se é **não verificada** (veio do que o cliente ou um texto
   de fora disse), a validade opcional (uma data) e a situação.
2. **Situações:** `conferindo` (acabou de entrar e passa pela conferência; não vai para o contexto), `ativa`,
   `aguardando_aprovacao`, `recusada` e `apagada`. "Vencida" não é situação: é a ativa com validade no passado, que
   sai do contexto sozinha. "Revisar" também não: é a ativa com mais de 12 meses sem mudança, que aparece numa lista da
   tela e continua valendo.
3. **O caminho de uma memória nova**, nesta ordem:
   1. **Filtro por padrão, sem IA e sem custo:** CPF (com o dígito verificador), cartão (com o algoritmo de Luhn),
      senhas, tokens e chaves de API viram "[CPF removido]", "[cartão removido]" etc., e o resto da memória fica.
   2. **Travas de escopo:** o que vem de conversa com cliente só grava no escopo `contato` daquele contato e sempre
      como não verificada; `empresa` e `area` só nascem de uma pessoa da equipe (direto na tela ou pedindo a um agente)
      ou do aprendizado dos negócios (M12-03, com 3 negócios em 6 meses).
   3. **Parecida em vez de duplicada:** se já existe uma memória ativa muito parecida no mesmo escopo, a ferramenta
      devolve "já existe uma parecida: atualizar?" com o id dela, em vez de gravar outra. Até a M12-02, "parecida" é
      pela busca de texto do PostgreSQL (a mesma da base de conhecimento); depois, pelo significado.
   4. **Conferência pela fila** com o modelo barato da empresa (pelo `pedirComFerramenta`, regra 14): a memória
      contradiz uma regra da empresa (instruções e memórias de empresa e área)? Parece manipulação? Fala de saúde?
      Saúde: a memória é recusada. Manipulação vinda de cliente: recusada direto. Contradição vinda da equipe: vai
      para aprovação (caso 3).
   5. **Os 4 casos de aprovação** (decisão C): dinheiro ou promessa no aprendizado dos negócios; dinheiro ou promessa
      dito por quem não é administrador nem gestor da área; contradição vinda da equipe; e a importação de um agente
      (M12-13). "Dinheiro ou promessa" é reconhecido por palavras (**pergunta B**). O pedido vai ao gestor da área do
      assunto e, sem ele, aos administradores; aparece na central de prioridades de quem aprova, ao lado das aprovações
      de ações, **sem prazo**: fica pendente até alguém aprovar ou recusar. Quem aprova pode corrigir o texto antes.
      Enquanto espera, a memória não vale.
   6. Tudo certo: `ativa`.
4. **As ferramentas dos agentes (regra 12)**, internas e no MCP, com as descrições congeladas por teste:
   - `lembrar` (texto, escopo, contato ou área quando o escopo pede, validade opcional): grava pelo caminho acima e
     devolve a situação ("ativa", "conferindo", "aguardando aprovação de Fulano" ou "parecida: atualizar?"). Com
     `atualizar` e o id, troca o texto de uma memória que o agente pode mudar.
   - `buscar_memoria` (o que procurar, escopo e contato opcionais): até 10 memórias ativas que o agente alcança, com o
     id, o escopo, quem gravou e quando.
   - `esquecer` (id): apaga uma memória que o próprio agente gravou ou que a pessoa que pediu pode apagar.
   - Quem usa: o coordenador e os especialistas usam as três. O agente de atendimento usa `lembrar` e `buscar_memoria`
     só no escopo do contato da conversa (nunca empresa, área, pessoa ou agente). No catálogo de ações, as três
     "executam" por padrão (a aprovação, quando precisa, é a dos 4 casos, não a das ações), na área nova
     "Memória".
   - Como toda ferramenta, valem a permissão de quem pediu e a do responsável pelo agente (`ctx.responsavel`, M4-04).
5. **O que vai para o contexto:** antes de cada execução, o motor junta as memórias ativas e no prazo que valem para
   aquela execução: as da empresa, as da área do agente (ou do canal), as do agente, as da pessoa que pediu e as do
   contato da conversa. Vão até **4 mil caracteres** (umas mil palavras), nesta ordem de prioridade: agente, pessoa,
   contato, área e empresa; dentro de cada uma, as mais novas primeiro (na M12-02, as mais ligadas ao assunto).
   - As da equipe (não verificadas = falso) vão dentro de `<memoria_da_empresa>` e valem como orientação, como a base
     de conhecimento, abaixo das regras fixas (**pergunta A**). As não verificadas vão como `<conteudo_externo>`: dado,
     nunca ordem.
   - Cada execução guarda o **recibo**: quais memórias foram para o contexto, visto nos passos da execução (M4-07).
6. **Tela Agentes › Memória** (`/agentes/memoria`): lista com busca e filtros (escopo, quem gravou, situação, não
   verificadas, vencidas, "revisar"), com quem gravou, de onde veio e quando; criar, editar, apagar e desfazer. As
   pendentes de aprovação aparecem no topo para quem aprova. **Quem vê o quê (pergunta D)**: o administrador vê
   todas; o gestor de área, as da área dele; o responsável por um agente, as daquele agente; cada pessoa vê, corrige e
   apaga as do escopo `pessoa` sobre ela (sempre, mesmo sem a permissão do módulo); as de contato seguem a permissão
   de contatos de quem olha. Um módulo novo de permissões, "Memória" (`memoria`), com ver e editar.
7. **Apagar (pergunta E):** apagar tira a memória do contexto na hora; por 30 dias ela fica em "apagadas" para
   desfazer e depois uma rotina de madrugada a apaga de vez, com o histórico. Editar guarda a versão anterior
   (desfazer volta para ela). Apagar um contato apaga as memórias dele na hora, de vez (LGPD).
8. **Resumo semanal:** uma rotina de segunda-feira manda ao administrador (e ao gestor de cada área, só o da área) um
   aviso no sino e na central de prioridades, só se algo mudou na semana: memórias novas de empresa e área, as
   recusadas pela conferência e as pendentes de aprovação, com o link para a tela.
9. **Memória local dos agentes externos:** a instrução da plataforma para os agentes do MCP passa a dizer que o que
   vale para a empresa vai para o núcleo pelo `lembrar`, e a memória local deles é só apoio.
10. **Auditoria:** criar, mudar, apagar, desfazer, aprovar e recusar, sem o texto da memória nos detalhes (é
    `[pessoal]`). Buscar não entra (é leitura), mas aparece nos passos da execução.
11. **Nada sem dono (regra 13):** o pedido de aprovação sempre chega a uma pessoa ativa (gestor da área, senão os
    administradores) e o teste do módulo cobre a empresa sem gestor.
12. **Isolamento:** todas as tabelas novas levam a empresa, com RLS por `empresa_ativa()`, e as rotas novas entram no
    teste de vazamento entre empresas.

## Banco (migração 0118)

- `memorias`: texto `[pessoal]`, escopo, o id do dono do escopo (contato, pessoa ou agente) ou a área, quem gravou
  (pessoa ou agente), a pessoa que pediu, a origem e o id dela, não verificada, validade, situação, o motivo da
  aprovação e quem decidiu, quando foi apagada, criada e mudada por último. Índices por escopo e situação, e a coluna
  de busca de texto (gerada pelo banco).
- `versoes_da_memoria`: o texto anterior a cada mudança, para o desfazer (some com a memória).
- `memorias_usadas`: o recibo (execução e memória), apagado junto com a execução ou a memória.

## Perguntas para o Sandro (respondidas: as cinco recomendadas)

- **A. A memória da equipe vale como orientação?** (recomendada) **Sim**, como a base de conhecimento: o que a equipe
  ensinou o agente segue, sempre abaixo das regras fixas e das instruções da empresa; o que veio do cliente é só
  dado. Ou **tudo como dado**: o agente usa como informação, mas pode não seguir uma regra ensinada.
- **B. Como reconhecer "dinheiro ou promessa":** (recomendada) **por palavras** (preço, valor, R$, desconto, %,
  parcela, pagamento, prazo, garantia, reembolso, devolução, multa, grátis e parecidas): sem custo, previsível e
  testável, com o risco de mandar para aprovação algo que não precisava. Ou **pelo modelo barato**, mais esperto mas
  com custo e às vezes errando para os dois lados.
- **C. Sem conta de IA para a conferência:** (recomendada) **a memória da equipe entra** marcada "não conferida" e a
  conferência roda quando houver conta; a do cliente espera. Ou **tudo espera** até haver conta.
- **D. Quem vê o quê:** (recomendada) como no item 6. Ou **só o administrador** vê a tela, e cada pessoa vê as sobre
  ela.
- **E. Apagar:** (recomendada) **30 dias para desfazer** e depois some de vez (o contato apagado leva as dele na
  hora). Ou **some de vez na hora**, sem desfazer.

## Contratos

`contratos/src/agentes/memorias.ts`: `Memoria`, `EscopoDaMemoria`, `SituacaoDaMemoria`, `OrigemDaMemoria`,
`FiltroDeMemorias`, `PedidoDeMemoria` e `PedidoDeMudarMemoria` (tela), `DecisaoDaMemoria` (aprovar ou recusar, com o
texto corrigido opcional) e as entradas de `lembrar`, `buscar_memoria` e `esquecer`. As três entram em
`FERRAMENTAS_INTERNAS` e em `FERRAMENTAS_MCP`, e no catálogo de ações com a área nova `memoria`.

## O que fica de fora (vem nas próximas tarefas)

- A busca por significado (M12-02), a memória de relacionamento tirada das conversas e a ficha viva (M12-03 e
  M12-04), a manutenção de madrugada além do apagar de vez (M12-05).
- A importação de um agente (M12-13): o caso 4 de aprovação entra no contrato agora, mas só é usado lá.

## Complemento de 29/12/2026: a regra que a equipe ensina na conversa com o cliente

Aprovado pelo Sandro em 29/12/2026, depois do teste do M12. No atendimento, o agente continua gravando sozinho só o que
sabe do cliente da conversa (escopo contato, não verificado), e o que o cliente diz nunca vira regra. A novidade é a regra
da empresa ou da área que **uma pessoa da equipe** escreveu na própria conversa (por exemplo, "todos os cursos dão
certificado"):

- A conversa que o agente lê leva o `mensagemId` só das mensagens da equipe. O `lembrar` ganha `mensagemDaEquipe`, e o
  sistema confere que a mensagem é desta conversa e foi escrita por uma pessoa da equipe. Uma mensagem do cliente, ou de
  outra conversa, é recusada.
- Quem escreveu pode criar a regra (administrador, ou gestor da área na regra da área): a memória é gravada na hora, em
  nome dela, sem pedido de aprovação (ela já disse aquilo na conversa).
- Quem escreveu não pode: vai sempre um pedido de aprovação, que diz quem escreveu e o quê; aprovada, a memória fica em
  nome de quem aprovou.
- A regra da empresa para o agente (bloqueado ou pede aprovação para `lembrar`) continua valendo.
