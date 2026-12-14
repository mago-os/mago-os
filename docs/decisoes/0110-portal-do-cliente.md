# 0110 Atendimento: o acesso do cliente ao portal

- **Data:** 14/12/2026
- **Situação:** proposta (M11-07 iniciada pelo Sandro em 14/12/2026; aguarda o "ok merge": login, segurança e
  isolamento)
- **Tarefa:** M11-07, cartão #387 (primeiro PR: banco, contratos, serviço, rotas e testes; segundo PR: as telas)

## Contexto

A spec da M11-07 pede o perfil Cliente, separado da equipe: o contato entra no portal sem senha (decisão D: link por
e-mail e, como opção, código pelo WhatsApp), com sessão própria e saída em todos os aparelhos; ação sensível pede um
código na hora; o cliente vê o que é dele e, com "vê tudo da organização" (desligado por padrão), o da organização; a
equipe convida, vê o último acesso e tira o acesso pela ficha do contato; e o acesso pode vir sozinho quando o contato
abre um chamado ou entra num projeto, se a empresa ligar. O plano diz que o cliente do portal não conta como usuário e
entra sem 2FA, porque o acesso é limitado.

## Decisão

1. **Um endereço público por empresa.** O portal usa o endereço e a cor da central de ajuda (M11-06): a decisão C da
   spec põe os dois no mesmo `<empresa>` (`portal.osmago.com/<empresa>` e `ajuda.osmago.com/<empresa>`). Ligar o portal
   pede esse endereço (a central pode ficar desligada). Até haver o DNS, a página mora em `/portal/<endereço>` e a API
   em `/publico/portal/<endereço>/...`, como as outras rotas públicas (propostas, pagamentos e central).
2. **Quem é cliente.** Um contato ativo do tipo pessoa, com uma linha em `acessos_ao_portal`. Não vira pessoa do sistema
   nem vínculo com a empresa: não conta no plano, não tem perfil de equipe e não passa nas rotas da equipe.
3. **Convite pela ficha.** Ver o acesso pede `contatos.ver`; convidar (ou mandar de novo), mudar o "vê tudo da
   organização" e tirar o acesso pedem `contatos.editar`, sempre no alcance de quem pede (o contato que a pessoa não
   alcança não existe para ela). O convite pede o portal no ar e o e-mail na ficha, e recusa o e-mail que já entra em
   outro contato com acesso (a entrada ficaria ambígua: junte os contatos antes). O e-mail do convite leva um link de 72
   horas, de uso único (o cliente pode demorar a abrir). Convidar quem teve o acesso tirado devolve o acesso.
4. **Entrar sem senha.** Pelo e-mail: a página pede o link, que vale 15 minutos e uma vez só. O link leva o código
   depois do `#` (`/portal/<endereço>/entrar#<código>`): ele não vai para os registros do servidor nem para outros
   sites, e o leitor de links do e-mail não gasta o link (só a página, com o clique, manda o código). Pelo WhatsApp (se
   a empresa ligar): o código de 6 dígitos, 10 minutos e 5 tentativas, vai pela conversa mais recente do contato num
   WhatsApp conectado da empresa, com o mesmo número; a equipe vê a mensagem com o código escondido, como no aceite da
   proposta (decisão 0076). Sem essa conversa, o código não sai (o WhatsApp oficial pede conversa aberta).
5. **Ninguém descobre quem é cliente.** Pedir o link ou o código responde sempre igual, tenha o e-mail ou o telefone
   acesso ou não. Limites: no máximo 3 links ou códigos por cliente a cada 15 minutos (o que passar não sai, com a
   mesma resposta), 20 pedidos por endereço de internet por hora e 30 tentativas de entrar a cada 15 minutos
   (`acesso.limites`, como os convites).
6. **A sessão do portal.** Cookie `mago_portal`, aleatório (32 bytes), `HttpOnly`, `SameSite=Strict`, `Secure` fora do
   Mac, só no caminho `/api/publico/portal/<endereço>` (o cookie de uma empresa nem vai para o portal de outra). O banco guarda
   só o resumo SHA-256. A sessão cai depois de 7 dias sem uso e, mesmo em uso, depois de 30 (o cliente entra pouco; a
   equipe tem 3 e 30). Toda rota confere a sessão, o acesso ativo e o contato ativo: tirar o acesso derruba a sessão na
   hora. "Sair" encerra esta sessão; "sair de todos os aparelhos", todas. Os POST do portal só aceitam a origem do
   próprio Mago OS.
7. **Quem vê o quê (decisão D).** `alcanceDoCliente` devolve o contato do cliente e, só com "vê tudo da organização",
   as organizações ativas em que ele está na ficha. As telas do portal (M11-08 em diante) filtram por aqui, na consulta
   ao banco (nunca só na tela).
8. **Ação sensível com código.** O mecanismo fica em `codigos_do_portal` (o código pertence à sessão que pediu). A
   primeira ação é trocar o e-mail: o código vai para o e-mail novo (prova que é dele), e com ele o e-mail novo entra
   no lugar do principal e as outras sessões caem. Aprovar entrega (M11-09) e aceitar proposta (M11-10) usam o mesmo
   mecanismo.
9. **Acesso automático.** Com o portal no ar e a opção ligada, um gatilho do banco dá o acesso ao contato ativo do tipo
   pessoa do chamado novo ou do projeto, venha de onde vier (tela, API, agente, conversa ou central). Não manda e-mail:
   o cliente pede o link na página. Um acesso tirado pela equipe não volta sozinho.
10. **Auditoria.** A equipe: `portal.configurou`, `portal.convidou`, `portal.mudou_acesso` e `portal.tirou_acesso`
    (ator: a pessoa). O cliente: `portal.entrou`, `portal.saiu` e `portal.trocou_email` (ator: o sistema, serviço
    `portal`, com o contato como alvo). Nunca o e-mail, o link ou o código nos detalhes.
11. **Agentes.** Dar ou tirar o acesso ao portal entra nas ações de alto risco (`ACOES_DE_ALTO_RISCO`): nenhuma
    ferramenta de agente mexe nisso, e o agente aponta a ficha do contato.

## Telas

- **Ficha do contato (pessoa):** o cartão "Portal do cliente" com o acesso (desde quando e de onde veio), o último
  convite e o último acesso; para quem edita o contato, convidar ou mandar o convite de novo, o "vê tudo da
  organização" e tirar o acesso (com confirmação). Com o portal desligado, o cartão aponta onde ligar.
- **Atendimento › Configurações:** o cartão "Portal do cliente" com o endereço (o da central de ajuda; sem ele, o link
  para definir) e as três opções: no ar, entrada pelo WhatsApp e acesso automático.
- **Página do cliente** (`/portal/<endereço>`, sem a casca do sistema, com o logo e a cor da empresa): entrar pelo link
  do e-mail ou pelo código do WhatsApp; o link `/portal/<endereço>/entrar#<código>` entra uma vez e tira o código do
  endereço na hora; o início mostra os dados do cliente, a troca de e-mail com código, "sair" e "sair de todos os
  aparelhos". As áreas do cliente (chamados, projetos e financeiro) entram nas próximas tarefas.

## Contratos

`contratos/src/portal/acesso.ts`: `ConfiguracaoDoPortal`, `PedidoDeConfiguracaoDoPortal`, `AcessoAoPortal`,
`AcessoDoContatoAoPortal`, `PedidoDeConviteAoPortal`, `PedidoDeMudarAcessoAoPortal`, `PortalPublico`,
`PedidoDeLinkDoPortal`, `PedidoDeCodigoDoPortal`, `PedidoDeEntrarNoPortal`, `ClienteNoPortal`,
`PedidoDeTrocarEmailNoPortal`, `PedidoDeConfirmarCodigoDoPortal` e os prazos e limites. Em
`contratos/src/agentes/regras.ts`, o item novo do alto risco.

## Descartado

- **Usar o login da equipe (Better Auth) para o cliente:** misturaria cliente e equipe nas mesmas sessões e pessoas, e
  o cliente contaria como usuário. A sessão própria deixa a separação no banco.
- **Senha para o cliente:** a decisão D escolheu entrar sem senha.
- **Link no endereço sem o `#`:** o código iria para os registros do servidor e seria gasto pelos leitores de links dos
  e-mails.
- **Endereço próprio do portal:** dois endereços por empresa para a mesma marca; a decisão C já põe os dois no mesmo
  `<empresa>`.

## Consequências

- M11-08 a M11-10 usam `clienteDaSessao` e `alcanceDoCliente` em todas as rotas do portal e o código de ação sensível
  para aprovar entrega e aceitar proposta.
- O DNS de `portal.osmago.com` continua esperando a aprovação escrita do Sandro.
