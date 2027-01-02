# 0157 E-mail da empresa em Conversas

- **Data:** 01/01/2027
- **Situação:** aceita (o Sandro aprovou as recomendações das perguntas A a K em 01/01/2027, depois de pedir mais explicação de A, B, C, G e H)
- **Tarefa:** M13-06, cartão #541
- **Usa:** a [0152](0152-integracoes-ligadas-direto.md) (conexões, cofre, saúde e avisos), a
  [0051](0051-conversas-com-contatos.md) (canais, conversas e alcance) e o antivírus dos anexos

## Contexto

Hoje Conversas atende WhatsApp e o balão do site. A spec do M13 pede que cada e-mail da empresa (comercial@, suporte@,
financeiro@) vire um canal, com equipe, agente e modo próprios, ligado direto ao provedor, sem intermediário. A tarefa é
G e começa com uma prova em caixas de teste sem dados reais.

E-mail é diferente do WhatsApp em quatro pontos que mudam o desenho: o cliente escreve trocas separadas (cada assunto é
uma conversa), uma troca pode ter várias pessoas (cópia), chega muita coisa que não é de gente (propaganda, resposta
automática, aviso de sistema) e o conteúdo vem em HTML, com imagens de fora que rastreiam quem abriu.

## Decisão

1. **Um protocolo para todos: IMAP para ler e SMTP para enviar** (pergunta A).
   - **Google Workspace:** o administrador cria um app interno no Google Cloud da própria empresa, com o nosso passo a
     passo, e cola o ID e o segredo do cliente em Integrações (vão para o cofre). Cada caixa autoriza com o login do
     Google. O IMAP do Google pede a permissão completa do Gmail (`https://mail.google.com/`), que num app externo
     exigiria a verificação restrita paga; num app interno não há verificação.
   - **@gmail.com:** senha de app de 16 dígitos, que o Google só mostra com a verificação em duas etapas ligada.
   - **Outros provedores** (Hostinger, Locaweb, Zoho, UOL e parecidos): e-mail e senha, com servidor e porta preenchidos
     quando o domínio é de um provedor conhecido (pelo MX), e editáveis.
   - Bibliotecas novas, todas de código aberto (MIT) e do mesmo autor: `imapflow` (ler), `mailparser` (abrir o e-mail)
     e `nodemailer` (enviar), pelo catálogo do `pnpm-workspace.yaml`.
2. **Leitura a cada minuto, pela fila** (pergunta A). A API não guarda conexão aberta (regra 9), então uma rotina
   pergunta a cada caixa o que chegou desde o último número lido (UID do IMAP). O e-mail aparece em até 1 ou 2 minutos.
   Se a caixa recusar a senha, a conexão fica "autorização vencida" e o aviso da M13-01 vai a quem conectou.
3. **Cada troca é uma conversa** (pergunta B). As respostas se juntam pelo cabeçalho do e-mail (`In-Reply-To` e
   `References`), e, sem ele, pelo assunto sem "Re:" com os mesmos participantes nos últimos 30 dias. O cliente pode ter
   várias trocas abertas no mesmo canal (no WhatsApp continua uma só). Quem está em cópia entra como participante e
   vira contato, sem duplicar (procura pelo e-mail). Responder sai para o remetente; "responder a todos", para todos.
4. **O Mago OS só lê a caixa, não mexe nela** (pergunta C). Não marca como lido, não move e não apaga. Lê a Caixa de
   entrada e os Enviados (para a resposta dada pelo Gmail ou pelo Outlook aparecer na troca), só a partir do momento em
   que a caixa foi conectada. O que sai pelo Mago OS fica nos Enviados da caixa, como se a pessoa tivesse mandado.
5. **Apelidos** (pergunta D). Uma caixa conectada alimenta um ou mais canais, cada um com o seu endereço (ex.: a caixa
   contato@ recebe vendas@ e suporte@). O e-mail vai para o canal do endereço a que o cliente escreveu (`To`, `Cc` e
   `Delivered-To`); endereço sem canal vai para o canal principal da caixa. A resposta sai com o endereço do canal.
6. **Filtrados** (pergunta E). Propaganda (`List-Unsubscribe`, `Precedence: bulk`), resposta automática
   (`Auto-Submitted`, fora do escritório) e aviso de sistema (`MAILER-DAEMON`, `no-reply`) não abrem conversa nem
   chamam a IA. Ficam em "Filtrados" na visão E-mails por 30 dias, e uma pessoa pode tirar de lá, o que abre a
   conversa. O Mago OS nunca responde sozinho a um e-mail automático, e no máximo 3 respostas automáticas por hora vão
   para o mesmo endereço (contra laço entre dois robôs).
7. **Conteúdo** (pergunta F). O e-mail aparece formatado, com o HTML limpo (sem scripts nem formulários) e **sem as
   imagens de fora até a pessoa tocar em "Mostrar imagens"**. A IA lê só o texto, marcado como dado de fora, nunca como
   ordem. Anexos até 25 MB passam pelo antivírus; o infectado fica bloqueado e não é baixado nem lido pela IA.
8. **Agente** (pergunta G). Cada canal de e-mail começa no modo "só sugerir": o agente escreve a resposta e uma pessoa
   envia. O administrador pode liberar o envio sozinho por canal. Mesmo liberado, e-mail para destinatário novo ou com
   anexo, escrito por um agente, pede aprovação (regra do M13).
9. **Canal restrito** (pergunta H). Opção do canal "só a área do canal e o administrador": gestores de outras áreas não
   veem (exceção à decisão 0051), nem os agentes que agem por eles. Serve para o financeiro@.
10. **A visão "E-mails" em Conversas.** À esquerda, as caixas da equipe com quantas trocas esperam resposta e os
    Filtrados. No meio, a lista com remetente, assunto, começo do texto, hora e responsável. Ao abrir, a troca inteira,
    com anexos e a sugestão do agente. Escrever novo, responder, responder a todos, encaminhar, rascunho que fica
    guardado, passar para um colega, resolver e buscar por pessoa, assunto ou texto. Assinatura por caixa.
11. **Nada sem dono.** A troca nova fica com a equipe do canal (sem equipe, com quem cuida do contato e depois o
    administrador), como as conversas de hoje. Caixa que parou avisa quem conectou e o administrador.
12. **LGPD.** Assunto, texto e anexos são `[pessoal]` e não entram na auditoria, que registra só quem enviou, quando e
    para quantos. Apagar o contato apaga os e-mails que vieram só dele. Desconectar a caixa para a leitura na hora e
    mantém o que já está nas conversas.

## A prova (pergunta I)

Antes da tela, a leitura e o envio são provados em três caixas de teste sem dados reais: uma do Google Workspace, uma
@gmail.com e uma da Hostinger. A prova confere: o e-mail chega em até 2 minutos, a resposta cai na mesma troca no Gmail
do cliente, anexo nos dois sentidos, e a reconexão depois de trocar a senha. Até as caixas existirem, a mesma prova roda
num servidor de e-mail falso local (nos testes automáticos ele fica para sempre).

## Como entra (pergunta J)

Em dois PRs. O primeiro: banco, conectar a caixa (os três jeitos), ler, filtrar, juntar em trocas, enviar, antivírus,
canal restrito e a prova. O segundo: a visão E-mails completa, rascunho, encaminhar, busca, assinatura e as ferramentas
dos agentes.

## Política de Privacidade (pergunta K)

Trecho novo, para o Sandro aprovar antes de ligar o recurso:

> **E-mail da empresa.** Se o administrador da sua empresa conectar uma caixa de e-mail da empresa (por exemplo,
> contato@ ou suporte@), o Mago OS lê os e-mails que chegam e os que saem dessa caixa a partir da conexão, para que a
> equipe e os agentes de IA da empresa atendam por ali, e envia as respostas escritas no Mago OS. O Mago OS não apaga,
> não move e não marca nada como lido na caixa. A senha ou autorização fica guardada cifrada e nunca aparece na tela,
> nos registros nem para os agentes. Os e-mails ficam guardados enquanto a empresa usar o Mago OS, e quem escreveu para
> a empresa pode pedir que sejam apagados. No Google Workspace, a conexão usa um app da própria empresa, criado pelo
> administrador dela; não usamos os dados para anúncios nem para treinar modelos de inteligência artificial.

## Alternativas

- **API do Gmail no lugar do IMAP para o Google:** aviso instantâneo pelo Pub/Sub do Google, mas o administrador teria
  de criar também um tópico e dar permissão a ele, e o código teria dois caminhos. O IMAP a cada minuto atende "receber
  em poucos minutos".
- **Conexão IMAP aberta (IDLE):** chega em segundos, mas prende a conexão a um processo e quebra a regra 9.
- **Uma conversa por cliente, como no WhatsApp:** mistura assuntos diferentes na mesma tela e estraga o "responder" no
  Gmail do cliente.
- **Marcar como lido na caixa:** quem ainda usa o Gmail perderia a noção do que é novo.
