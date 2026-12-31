# App do Google do Mago OS para a agenda (M13-01, decisão 0152)

O que o Sandro precisa fazer no Google para a agenda funcionar (M13-02), com os textos prontos. Conferido nas páginas
oficiais em 30/12/2026:
[verificação de permissões sensíveis](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification),
[requisitos da verificação](https://support.google.com/cloud/answer/13464321) e
[permissões da API do Google Agenda](https://developers.google.com/workspace/calendar/api/auth).

## Situação

| Passo | Quem | Situação |
| --- | --- | --- |
| 1. Acrescentar as permissões da agenda no projeto do login com Google | Sandro, no Google Cloud | Feito em 30/12/2026 |
| 2. Cadastrar os endereços de retorno do teste e da produção | Sandro, no Google Cloud | Feito em 30/12/2026 |
| 3. Aprovar o trecho novo da Política de Privacidade | Sandro | Aprovado em 30/12/2026; versão 2 no ar no teste e na produção (app.osmago.com/privacidade) em 30/12/2026 |
| 4. Gravar o vídeo da demonstração | Sandro gravou no teste, Claude editou (lista de contas borrada, esperas cortadas) | Feito em 30/12/2026: https://youtu.be/AQoCpdfnNuI (não listado) |
| 4b. Confirmar a posse de osmago.com no Search Console e verificar a marca | Sandro, conta nlk.osmago77 | Feito em 30/12/2026: registro TXT `google-site-verification` na zona osmago.com da Cloudflare (pelo atalho da própria Cloudflare); marca verificada e publicada |
| 5. Enviar para a verificação (Central de verificação › Prepare for verification) | Sandro, no Google Cloud | Enviado em 30/12/2026 (só `calendar.events` é tratada como sensível; a justificativa avisa que o vídeo usa o cliente "Mago OS teste"). Resposta por e-mail na nlk.osmago77 |

**Não apague** o registro TXT `google-site-verification=...` de osmago.com na Cloudflare: sem ele, o Google perde a
confirmação do domínio e a marca deixa de valer. Os endereços cadastrados no Branding são a página inicial
https://app.osmago.com/sobre e a política https://app.osmago.com/privacidade (osmago.com sozinho não tem site).

Até a verificação sair, até 100 pessoas conseguem conectar, vendo um aviso do Google de app não verificado. O Google
diz que a verificação de permissões sensíveis leva por volta de 10 dias, contando as perguntas e os reenvios. A
agenda não é uma permissão restrita, então não há a avaliação de segurança paga.

## 1. Permissões (o mínimo para a M13-02)

No projeto do Google Cloud do login com Google (pergunta E: o mesmo projeto, com o nome "Mago OS" na tela de
permissão), em **Google Auth Platform › Acesso a dados › Adicionar ou remover escopos**:

- `https://www.googleapis.com/auth/calendar.events`: ver e mudar os eventos das agendas (criar, mudar e cancelar
  nos dois sentidos).
- `https://www.googleapis.com/auth/calendar.calendarlist.readonly`: ver a lista de agendas da pessoa, para ela
  escolher quais entram.
- `openid` e `email` (já usados pelo login): saber qual conta foi conectada.

A M13-02 confere de novo se essas duas permissões bastam (a "só ocupado" usa os eventos da própria agenda). Se alguma
mudar, este arquivo muda junto, antes do envio.

Também ligar a **Google Calendar API** em **APIs e serviços › Biblioteca**.

## 2. Endereços de retorno

Há dois clientes web do login, um por ambiente. Em **Google Auth Platform › Clientes › (o cliente) › URIs de
redirecionamento autorizados**, acrescentar um endereço em cada (feito pelo Sandro em 30/12/2026):

- no cliente **Mago OS teste**: `https://teste.osmago.com/api/integracoes/retorno`
- no cliente **Mago OS**: `https://app.osmago.com/api/integracoes/retorno`

Os endereços que já estavam (os do login, que terminam em `/callback/google`) ficam. O ID e o segredo de cada cliente
são os mesmos do login daquele ambiente (`MAGO_GOOGLE_ID` e `MAGO_GOOGLE_SEGREDO`, no Infisical). Nada de segredo novo.

## 3. Trecho novo da Política de Privacidade (aprovado pelo Sandro em 30/12/2026)

Substitui a seção 5 de `telas/src/textos/politica-de-privacidade.md`, que hoje diz que não pedimos acesso à agenda. A
versão da política sobe para 2, com a data do dia em que for publicada, e quem usa o Mago OS recebe o aviso (seção 14).
Só entra no ar junto com a M13-02, antes de a agenda ser ligada na produção.

> ## 5. Google: login e agenda
>
> **Login.** Se você entra com o Google, recebemos do Google apenas o seu nome, e-mail, foto e um identificador da
> sua conta, só para criar e reconhecer o seu acesso ao Mago OS.
>
> **Agenda.** Se você mesmo conectar a sua agenda do Google pelo seu Perfil, o Mago OS lê e muda os eventos das
> agendas que você escolher, para mostrar os seus compromissos no Mago OS, marcar reuniões nos horários livres e
> manter as duas agendas iguais. Os eventos ficam guardados no Mago OS só enquanto a conexão existir. A autorização
> fica guardada cifrada e nunca aparece na tela, nos registros nem para os agentes de IA. Você desliga quando quiser,
> pelo Perfil ou pela sua conta do Google, e ao desligar nós cancelamos a autorização também no Google. Quando você
> sai da empresa, a conexão para na hora.
>
> **O que não fazemos.** Não pedimos acesso ao seu Gmail, Drive ou contatos do Google. Não vendemos os dados do
> Google, não os usamos para anúncios e não os usamos para treinar modelos de inteligência artificial. Os agentes de
> IA da sua empresa só leem um evento quando uma pessoa que pode vê-lo pede.
>
> O uso dos dados recebidos das APIs do Google segue a
> [Política de Dados do Usuário dos Serviços de API do Google](https://developers.google.com/terms/api-services-user-data-policy),
> incluindo os requisitos de uso limitado.

## 4. Roteiro do vídeo (em inglês, como o Google pede)

O vídeo vai para o YouTube como **não listado**. Precisa mostrar a tela de permissão com exatamente as permissões
pedidas, o nome do app e o ID do cliente, e o uso de cada permissão dentro do Mago OS. Gravado no teste, com uma conta
do Google de teste e uma agenda sem dados reais, depois da M13-02.

1. Abrir `https://teste.osmago.com`, entrar, e mostrar a barra do navegador com o endereço.
2. Ir a **Perfil › My connections** (Minhas conexões) e tocar em **Conectar** no Google Agenda.
3. Na página do Google, dar zoom na barra de endereço para mostrar o `client_id`, e mostrar a tela de permissão com o
   nome "Mago OS" e as duas permissões da agenda. Aceitar.
4. De volta ao Mago OS, mostrar a conexão "Funcionando" e o que ela acessa.
5. `calendar.calendarlist.readonly`: mostrar a lista de agendas da conta e escolher uma.
6. `calendar.events`: criar um evento no Mago OS e mostrá-lo aparecendo no Google Agenda; mudar um evento no Google
   Agenda e mostrá-lo mudando no Mago OS.
7. Desligar a conexão no Perfil e mostrar, em myaccount.google.com/permissions, que o acesso do Mago OS sumiu.

## 5. Textos do formulário de envio (em inglês)

**App purpose:**

> Mago OS is a business operating system where teams and AI agents work together on tasks, projects and customer
> conversations. Each employee can connect their own Google Calendar from their profile so their meetings appear in
> Mago OS, new meetings booked in Mago OS (for example, by a sales representative with a customer) are created in
> their Google Calendar, and changes made on either side stay in sync. The connection is optional, made only by the
> calendar owner, and can be removed at any time, which also revokes the token at Google.

**Why `calendar.events` (and why a narrower scope is not enough):**

> We need to create, update and cancel events in the calendars the user selects, and read changes made in Google
> Calendar, to keep both calendars in sync in both directions. `calendar.events.readonly` would not let us create the
> meetings booked in Mago OS, and `calendar.events.owned` would not cover events the user was invited to, which also
> block their availability when meetings are booked. We do not request the full `calendar` scope: we never create,
> delete or share calendars or change their settings.

**Why `calendar.calendarlist.readonly`:**

> We show the user the list of their calendars so they can choose which ones are synced with Mago OS and which one
> receives new events. We only read the list; we never change it.

**Data handling:**

> Tokens are encrypted at rest with a per-company key (AES-256-GCM) and are never shown in the interface, logs or to
> AI models. Google user data is used only to provide the calendar features visible to the user, is not sold, not
> used for advertising and not used to train AI models, in compliance with the Google API Services User Data Policy,
> including the Limited Use requirements.
