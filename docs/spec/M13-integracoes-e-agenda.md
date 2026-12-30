# Spec da Fase 2: M13 Integrações e agenda

Sétimo marco da Fase 2 (ordem aprovada pelo Sandro em 25/11/2026). Estado: **aprovado pelo Sandro em
30/12/2026**. A primeira versão, de 29/12/2026, tinha 16 tarefas, e o Sandro achou muita coisa para um marco só.
Esta tem 10, revistas com ele uma a uma. A construção começa depois da melhoria que ele pediu para fazer antes.

O M13 cuida só do que é **núcleo** e liga o Mago OS ao que a empresa já usa fora dele:

1. **Agenda completa:** Google e Microsoft nos dois sentidos, o cliente como participante, os lembretes para ele e o link em
   que ele mesmo escolhe um horário.
2. **E-mail:** as caixas da equipe dentro de Conversas, o e-mail que vira chamado, negócio ou tarefa, e os e-mails de cada
   funcionário com clientes registrados na ficha.
3. **Dados que a empresa já tem:** a importação por planilha e pela agenda do celular.

Usa o que já existe: a agenda simples (M5-07, decisão 0041), as conversas (M8, decisões 0051 e 0054), o SDR com
`horarios_livres` e `marcar_reuniao` (M9, decisão 0074), a base de conhecimento (decisão 0081), o service desk (M11) e a
memória de relacionamento (M12).

**Pronto quando:** o Sandro conecta duas contas do Google, e um evento criado num lado aparece no outro; o SDR manda um
link, o cliente escolhe um horário livre no fuso dele, recebe o convite e um lembrete no WhatsApp, e remarca sem falar com
ninguém; um e-mail para suporte@ abre um chamado, e a resposta da equipe chega ao cliente pelo mesmo e-mail; a troca de um
vendedor com um cliente, feita na caixa dele, aparece na ficha desse cliente, e nenhum outro e-mail dele é gravado; alguém
que usa a Microsoft faz tudo isso igual; uma planilha de contatos entra com as colunas ligadas sozinhas, sem duplicar
ninguém; e quando uma conexão cai, uma pessoa recebe o aviso e reconecta com um toque.

| Número | Tarefa | Depende de | Tamanho |
| --- | --- | --- | --- |
| M13-01 | Base das integrações: conexões da empresa e da pessoa, saúde e avisos | M12 | G |
| M13-02 | Google Agenda nos dois sentidos, com várias contas | M13-01 | G |
| M13-03 | Fusos, expediente, feriados e sugestão de horários | M12 | M |
| M13-04 | Cliente no evento: convite, resposta e lembretes | M13-03 | G |
| M13-05 | Link de agendamento | M13-03, M13-04 | G |
| M13-06 | E-mail da empresa em Conversas, com a visão "E-mails" | M13-01 | G |
| M13-07 | E-mail que vira chamado, negócio ou tarefa | M13-06 | M |
| M13-08 | E-mail de cada funcionário, só com clientes e leads | M13-06 | M |
| M13-09 | Microsoft: e-mail e agenda | M13-02, M13-08 | G |
| M13-10 | Importação de contatos, negócios, tarefas, catálogo e perguntas | M12 | G |

A ordem da tabela é a de construção. A agenda vem primeiro porque a verificação do Google demora: o pedido sai logo no
começo do marco. A M13-10 não depende das outras e pode subir na fila. Cada tarefa G é quebrada em dois ou mais PRs. A M9-10
(WhatsApp oficial das empresas) continua esperando a Meta e entra em qualquer ponto.

**Vale para todas as tarefas do M13:**

- **Ligação direta, sem intermediário** (decidido pelo Sandro em 30/12/2026): Google, Microsoft e os outros provedores de
  e-mail são ligados direto ao núcleo. Nenhum e-mail passa por outra empresa. Isso substitui a decisão 0046 (e-mail só por
  agregador), e a decisão técnica nova é escrita com a M13-01.
- **Tudo passa pelo núcleo:** os agentes pedem a ação ao núcleo, nunca ao provedor. Cada provedor fica atrás de uma camada
  própria, para poder ser trocado, e tem uma versão falsa para os testes.
- **O mínimo de acesso:** cada conexão pede só o que a tarefa usa. Tokens e senhas ficam no cofre e nunca aparecem na tela,
  nos registros nem para a IA.
- **Conteúdo de fora é dado, nunca ordem:** e-mail, convite e planilha chegam ao modelo marcados como dado. E-mail para
  destinatário novo ou com anexo, escrito por um agente, pede aprovação por padrão.
- **Nada sem dono** (regra 13): conexão que caiu, e-mail sem vínculo, evento que não sincronizou e linha recusada da
  importação sempre chegam a uma pessoa.
- **Ferramentas dos agentes** (regra 12), **qualquer conta de IA** (regra 14), **isolamento** com `empresa_id` e RLS e
  **textos sem o travessão**, como nos marcos anteriores.
- **LGPD:** o texto dos e-mails é `[pessoal]` e não entra na auditoria. A Política de Privacidade é atualizada antes de cada
  recurso ser ligado, com o texto aprovado pelo Sandro. Apagar o contato apaga o que veio dele.
- **Custo:** nenhum serviço novo pago. O que gasta é a conta de IA da empresa, quando um agente lê ou escreve.
- **Roteiro do teste do marco** clique a clique, em `Gestao/Docs & Guias/` do cliente.

**O que não entra no M13, com o destino:**

| Destino | O que vai para lá |
| --- | --- |
| **M14 Organização** | Google Drive, junto com os documentos; o Assistente de e-mail de cada pessoa (resumo do dia, rascunhos, quem não respondeu, rotinas), que só o dono da caixa liga e vê |
| **M15 Plataforma** | Domínio próprio da empresa no remetente, no portal e na central de ajuda; e-mail nas cadências de venda |
| **M16 Módulos opcionais (novo)** | Reuniões, com transcrição, resumo e tarefas; vendas da Hotmart, Kiwify e Eduzz; importação das contas em aberto e dos contratos mensais |
| **Quando um cliente pedir** | Instagram e Messenger em Conversas; TikTok e SMS; ligação direta com HubSpot, Pipedrive, ClickUp, Trello e Asana (a planilha deles entra pela M13-10); programas pouco comuns pela Composio, com a conta no nome do cliente |
| **Fase 3** | Formulários de anúncio do Meta, do Google e do LinkedIn; e-mail marketing; Slack e Teams |
| **Depois do lançamento, nos pacotes** | Agendamento avançado: rodízio entre vendedores, cobrar para agendar, perguntas antes da reunião |
| **Não fazer** | Importar conversas e chamados antigos; substituir o Gmail de cada pessoa (pastas, marcadores, spam, aplicativo) |

### M13-01 Base das integrações: conexões da empresa e da pessoa, saúde e avisos

Precisa da aprovação do Sandro (estrutura do banco, segurança e contratos).

- [x] Tela **Integrações**: o que dá para ligar, o que está ligado, por quem, desde quando e o que cada conexão acessa
- [x] Dois tipos: **da empresa** (o administrador conecta uma vez) e **da pessoa** (só ela conecta, pelo Perfil)
- [x] Conectar com login na página do provedor, ou com senha guardada no cofre; testar e desligar com um toque, cancelando a
  autorização também no provedor quando ele permite
- [x] **Saúde:** funcionando, autorização vencida ou provedor fora do ar. O que depende da conexão espera na fila e continua
  sozinho quando ela volta. O responsável recebe o aviso e reconecta com um toque
- [x] Pessoa desativada: as conexões dela param na hora, e o administrador recebe a lista do que dependia delas
- [ ] App do Google do Mago OS para a agenda: textos e vídeo da verificação prontos para o Sandro enviar. Textos, roteiro do
  vídeo e trecho da Política de Privacidade em `docs/operacao/google-agenda.md`; o vídeo é gravado depois da M13-02
  (pergunta F da decisão 0152)
- [x] A camada aceita um intermediário no futuro, sem mudar o resto. Nenhum é ligado agora
- [x] Decisão técnica nova (0152), no lugar da 0046
- [x] Testes (`testes/src/integracoes.test.ts`): isolamento, token que nunca sai do cofre, conexão vencida com aviso e pessoa desativada

### M13-02 Google Agenda nos dois sentidos, com várias contas

- [x] A pessoa conecta **uma ou mais contas do Google** e escolhe quais agendas de cada uma entram
- [x] Cada agenda entra **completa** (título, detalhes e mudanças nos dois lados) ou **só ocupado** (bloqueia o horário, sem
  dizer o que é)
- [x] Uma agenda principal recebe os eventos novos, e dá para trocar ao criar
- [x] Criar, mudar e cancelar valem nos dois lados, com repetição ("só este", "este e os seguintes", "todos") e fuso
- [x] Sem repetição nem eco: o mesmo convite em duas agendas aparece uma vez. Se os dois lados mudarem juntos, vale a última
  mudança, e a pessoa é avisada
- [x] Os colegas veem só "ocupado", como na decisão 0041, e o SDR não oferece esse horário
- [x] A pessoa escolhe quem manda o alerta, para não receber em dobro
- [x] Testes: duas contas, série com exceção, mudança dos dois lados, fuso, conexão que cai no meio e isolamento

### M13-03 Fusos, expediente, feriados e sugestão de horários

- [ ] Expediente de cada pessoa por dia da semana, com intervalo, e ausências
- [ ] Feriados nacionais do Brasil prontos; os estaduais, os municipais e os da empresa são acrescentados na tela. Opção de
  pular feriado nas repetições
- [ ] Ao marcar, o horário de cada participante no fuso dele, e aviso antes de salvar quando cai fora do expediente de alguém
- [ ] **Sugerir horários** em que todos podem, na tela e pelo coordenador ("marca 1 hora com o time do projeto X esta semana")
- [ ] `horarios_livres` do SDR passa a usar o expediente, os feriados e as agendas ligadas

### M13-04 Cliente no evento: convite, resposta e lembretes

- [ ] Contatos como participantes, com o fuso deles e o horário comercial estimado, ajustável na ficha
- [ ] Convite por e-mail que funciona em qualquer agenda (iCalendar). A resposta do cliente volta para o evento
- [ ] Lembretes por WhatsApp, e-mail ou os dois, com a hora escolhida (por exemplo, 1 dia e 1 hora antes)
- [ ] O lembrete leva um **link** para uma página com **Confirmar**, **Remarcar** e **Cancelar**, porque o WhatsApp de hoje
  não envia botões. O link é só daquele convite e vence depois da reunião
- [ ] Cancelou ou quer remarcar: o responsável é avisado na hora. Não respondeu até o prazo: ele é avisado antes da reunião
- [ ] O evento nasce ligado ao negócio, chamado ou projeto e aparece no histórico do contato
- [ ] Testes: link de outro cliente, link vencido, resposta repetida e lembrete de evento cancelado

### M13-05 Link de agendamento

- [ ] Um link por pessoa, com duração, antecedência mínima, intervalo entre reuniões e limite por dia
- [ ] Um link para uma reunião específica, com os horários em que todos da equipe que vão participar estão livres
- [ ] A página mostra os horários no fuso do cliente, com a marca da empresa, sem cadastro e com proteção contra abuso
- [ ] Quem marca vira contato, sem duplicar, e o responsável é avisado. Dois clientes não pegam o mesmo horário
- [ ] Remarcar e cancelar pela mesma página
- [ ] O SDR e os outros agentes mandam o link na conversa

### M13-06 E-mail da empresa em Conversas, com a visão "E-mails"

Precisa da aprovação do Sandro (segurança e Política de Privacidade).

- [ ] **Começa com uma prova** em caixas de teste sem dados reais (Google Workspace, @gmail.com e um provedor comum): receber
  em poucos minutos, responder na mesma troca, anexos e reconexão
- [ ] Cada e-mail da empresa (comercial@, suporte@, financeiro@) é um **canal**, com a sua equipe, o seu agente e o seu modo
- [ ] **Google Workspace:** o administrador da empresa cria um app interno na conta dele, com o nosso passo a passo, e depois
  cada caixa só autoriza. App interno não passa pela verificação do Google
- [ ] **@gmail.com:** senha de app de 16 dígitos, com a verificação em duas etapas ligada. **Outros provedores** (Hostinger,
  Locaweb e parecidos): e-mail e senha, com os dados do servidor preenchidos quando o provedor é conhecido
- [ ] Endereços que caem na mesma caixa (apelidos) são separados pelo endereço para o qual o cliente escreveu
- [ ] Opção do canal **"só a área do canal e o administrador"**, para o financeiro@. Hoje, os gestores veem as conversas de
  todas as áreas (decisão 0051)
- [ ] **Visão "E-mails"** na tela Conversas, só com as caixas da equipe: as caixas à esquerda com quantos esperam resposta; a
  lista com remetente, assunto, começo do texto, hora e responsável; a troca inteira ao abrir, com anexos e a sugestão do agente
- [ ] Escrever um novo, responder, responder a todos, encaminhar, guardar rascunho, passar para um colega, resolver e buscar
  por pessoa, assunto ou texto. Assinatura por caixa
- [ ] O agente começa só sugerindo, e uma pessoa envia. O administrador pode liberar o envio sozinho
- [ ] Propaganda, resposta automática e aviso de sistema não abrem conversa nem chamam a IA. Anexos passam pelo antivírus
- [ ] Testes: troca com várias pessoas, resposta automática em laço, instrução escondida, anexo com vírus, canal restrito à
  área e isolamento

### M13-07 E-mail que vira chamado, negócio ou tarefa

- [ ] Cada caixa tem uma finalidade, escolhida pelo administrador: **suporte@ abre chamado**, **comercial@ cria negócio** e as
  outras só conversam
- [ ] A resposta do cliente volta para o mesmo chamado. Quem já tem um negócio aberto não ganha outro
- [ ] **Tarefa por e-mail:** cada pessoa tem um endereço próprio no Mago OS; encaminhar um e-mail para ele cria a tarefa, com o
  texto e os anexos. Só vale o que vem dos e-mails confirmados dela
- [ ] O endereço das tarefas pede um registro no DNS, com o ok escrito do Sandro na hora
- [ ] Testes: remetente falso, resposta fora da troca, e-mail repetido e item que nasceria sem responsável

### M13-08 E-mail de cada funcionário, só com clientes e leads

Precisa da aprovação do Sandro (segurança e Política de Privacidade).

- [ ] O administrador liga **"Pode conectar o próprio e-mail"** pessoa por pessoa, e define quantas caixas cada uma pode ter.
  Vem desligado para todos
- [ ] Só a própria pessoa conecta, pelo Perfil, depois de ler e confirmar um aviso do que será lido e guardado
- [ ] Entram **só as trocas com contatos marcados como cliente ou lead**. Dá para excluir um contato específico. O resto não é
  gravado
- [ ] Os e-mails são **registrados na ficha**, não atendidos: não abrem conversa, não avisam ninguém, e a pessoa continua
  respondendo no programa dela
- [ ] Veem a própria pessoa, a equipe da área dela e o administrador. Os agentes só leem para quem já pode ver
- [ ] Marcar uma troca como privada a tira do Mago OS
- [ ] Desligada pelo administrador ou com a pessoa desativada, a leitura para na hora. O que já está na ficha continua
- [ ] Testes: e-mail com fornecedor e com contato excluído (não entram), troca privada, colega de outra área e pessoa desativada

### M13-09 Microsoft: e-mail e agenda

- [ ] Primeira entrega: a M13-06 e a M13-08 para contas do Outlook e do Microsoft 365
- [ ] Segunda entrega: a M13-02 para a agenda da Microsoft, nos dois sentidos
- [ ] Pelo app do Mago OS na Microsoft, com o editor verificado, que é grátis. Passo a passo para o Sandro fazer a verificação
- [ ] Nas empresas com Microsoft 365, o administrador da Microsoft costuma precisar aprovar o acesso uma vez. A tela explica
  isso e gera a mensagem com o link para ele

### M13-10 Importação de contatos, negócios, tarefas, catálogo e perguntas

- [ ] Primeira entrega: **contatos**, por planilha (CSV e Excel) ou pelo arquivo de contatos do celular (.vcf), escolhendo
  quais entram; e **produtos e serviços** do catálogo
- [ ] Segunda entrega: **negócios**, **tarefas** e **perguntas e respostas**, que vão para a base de conhecimento dos agentes
- [ ] As colunas são ligadas sozinhas, inclusive as das planilhas exportadas do HubSpot, Pipedrive, ClickUp e Trello, e a
  pessoa confere
- [ ] Antes de gravar, a prévia: o que será criado, o que já existe e o que tem erro, com o motivo de cada um
- [ ] Contatos repetidos pelo telefone ou e-mail não duplicam. Sem responsável na planilha, a pessoa escolhe um para todos
- [ ] Importação grande roda na fila, com o andamento na tela, e pode ser **desfeita** enquanto ninguém mexeu nos registros
- [ ] Ninguém importado recebe mensagem automática sem uma pessoa ligar
- [ ] Testes: arquivo com fórmula ou instrução escondida, acentos e formatos de data, repetidos, desfazer e isolamento

## Decisões do Sandro

**Tomadas em 29 e 30/12/2026, na conversa sobre a primeira versão:**

1. O M13 fica menor e só com o que é núcleo.
2. Várias contas do Google por pessoa na agenda.
3. Gmail ligado direto, sem a Composio, que fica como opção para programas que só um ou outro cliente usa.
4. Endereços da mesma caixa separados pelo destino, e a opção de canal visto só pela área e pelo administrador.
5. O e-mail de cada funcionário entra agora, habilitado pelo administrador pessoa por pessoa, só com clientes e leads.
6. A Microsoft entra agora, com o e-mail e a agenda.
7. O Assistente de e-mail de cada pessoa fica no M14.
8. A visão "E-mails" na tela Conversas, para as caixas da equipe.

**Aprovado em 30/12/2026:** o escopo das 10 tarefas, a ordem e o destino do que saiu, com o M16 novo para os módulos
opcionais.

**O que vai depender do Sandro durante o marco:** enviar a verificação do app do Google, fazer a verificação do editor na
Microsoft, aprovar os textos da Política de Privacidade e dar o ok do registro no DNS da tarefa por e-mail.

## O que foi conferido (páginas oficiais, 29 e 30/12/2026)

- **Agenda do Google:** a permissão é "sensível" e pede a [verificação do
  Google](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification), sem a
  avaliação de segurança paga. Até ela sair, [até 100 pessoas](https://support.google.com/cloud/answer/15549945) podem
  conectar, com um aviso do Google.
- **Gmail:** ler a caixa é uma permissão [restrita](https://developers.google.com/workspace/gmail/api/auth/scopes). Um app
  nosso para todos os clientes exigiria a [avaliação de segurança todo
  ano](https://support.google.com/cloud/answer/13465431), e o Google não publica o preço. Em novembro tínhamos anotado de
  US$ 500 a 4.500 por ano (decisão 0046). Fica para quando houver muitos clientes.
- **App interno:** o app usado só por pessoas da mesma organização do Google Workspace [não passa pela verificação nem pelo
  limite de 100 pessoas](https://support.google.com/cloud/answer/13464323). O projeto precisa ser da própria empresa.
- **Senha de app:** precisa da verificação em duas etapas, pode não aparecer em contas de trabalho, é cancelada quando a pessoa
  troca a senha do Google, e o [Google não a recomenda](https://support.google.com/accounts/answer/185833). Por isso fica só para
  o @gmail.com, e a tela avisa quando ela for cancelada.
- **Microsoft:** a [verificação do editor é
  grátis](https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview). O padrão atual do
  Microsoft 365 [pede a aprovação do
  administrador](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/manage-app-consent-policies) para um
  programa de fora ler e-mails e agendas.
