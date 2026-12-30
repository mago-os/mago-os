# 0152 Integrações ligadas direto ao núcleo: conexões da empresa e da pessoa, cofre, saúde e avisos

- **Data:** 30/12/2026
- **Situação:** aceita (o Sandro aprovou as recomendações das perguntas A a F em 30/12/2026)
- **Tarefa:** M13-01, cartão #536
- **Substitui:** a [0046](0046-email-pelo-agregador.md) (e-mail dos clientes só por um agregador)

## Contexto

O M13 liga o Mago OS ao que a empresa já usa fora dele: agendas do Google e da Microsoft, caixas de e-mail da equipe e
de cada funcionário. Em 30/12/2026 o Sandro decidiu que tudo isso é ligado **direto ao núcleo, sem intermediário**:
nenhum e-mail passa por outra empresa (spec do M13, decisão 3). Isso desfaz a 0046, que mandava o e-mail por um
agregador (Composio) para fugir da avaliação de segurança anual do Google. O caminho novo evita a avaliação de outro
jeito: o Google Workspace pelo app interno da própria empresa, o @gmail.com pela senha de app, e a Microsoft pelo
nosso app com o editor verificado, que é grátis.

Antes de qualquer provedor, falta a base que todos vão usar: onde fica a conexão, de quem ela é, onde fica o token,
como saber que ela caiu, quem é avisado e o que acontece com o trabalho que dependia dela. Hoje já existem
"conexões" soltas (contas de IA, gateways de pagamento, WhatsApp), cada uma do seu jeito. A M13-01 cria uma camada
única para as integrações novas; as antigas continuam como estão.

## Decisão

1. **Ligação direta.** Google, Microsoft e os provedores de e-mail falam direto com o núcleo. Os agentes pedem a ação
   ao núcleo (com as permissões, aprovações e auditoria de sempre), nunca ao provedor. Cada provedor fica atrás de
   uma camada própria (`nucleo/src/integracoes/provedores/<nome>.ts`) e tem uma versão falsa para os testes.
2. **Dois tipos de conexão:**
   - **da empresa:** o administrador conecta uma vez e ela serve a empresa (ex.: a caixa suporte@). Tem sempre um
     **responsável**, que começa sendo quem conectou e pode ser trocado por outro administrador.
   - **da pessoa:** só a própria pessoa conecta, pelo Perfil, e só ela usa (ex.: a agenda dela, o e-mail dela
     quando o administrador liberar, na M13-08). O responsável é ela.
3. **Duas formas de conectar:** **login na página do provedor** (OAuth 2.0 com PKCE e `state` de uso único, que vence
   em 10 minutos e fica no banco, porque a API não guarda estado) ou **senha guardada no cofre** (senha de app do
   @gmail.com e IMAP dos outros provedores, na M13-06). O endereço de retorno é um só por ambiente
   (`/api/integracoes/retorno`).
4. **O token nunca sai do cofre.** O token de acesso, o de renovação e a senha ficam cifrados no cofre da empresa
   (decisão 0021, rótulo `integracoes:<id da conexão>`), num campo só de escrita. Nenhuma rota, tela, ferramenta,
   registro, auditoria ou agente recebe o token. Ele só é aberto dentro da camada do provedor, durante a chamada, por
   uma função única (`comCredencial`). A tela mostra a conta (ex.: o e-mail), o que a conexão acessa e desde quando.
5. **O mínimo de acesso.** Cada provedor declara no catálogo as permissões que pede, com um texto simples do que
   cada uma deixa fazer ("ver e mudar os eventos das agendas que você escolher"). A conexão guarda as permissões que o
   provedor de fato concedeu; se faltar alguma, a tela diz o que não vai funcionar.
6. **Testar e desligar com um toque.** Testar faz uma chamada barata ao provedor e atualiza a saúde. Desligar apaga o
   segredo do cofre na hora e, quando o provedor permite (Google e Microsoft permitem), **cancela a autorização lá
   também**. Se o cancelamento no provedor falhar, a conexão fica desligada aqui do mesmo jeito, e a tela mostra o
   link para a pessoa tirar o acesso na conta dela.
7. **Saúde:** cada conexão está em um de quatro estados:
   - **funcionando**;
   - **autorização vencida** (o provedor recusou o token ou a senha: senha trocada, acesso cancelado lá, token
     vencido sem renovação). Só volta com a pessoa reconectando;
   - **provedor fora do ar** (erro do lado deles ou tempo esgotado). Volta sozinha;
   - **parada** (desligada por regra, como a pessoa desligada, item 9).

   A saúde é atualizada a cada uso e por um teste da fila a cada hora (pergunta D).
8. **O trabalho espera e continua sozinho.** O que depende de uma conexão que não está funcionando não falha nem se
   perde: vai para a espera daquela conexão (`esperas_de_conexao`, só com ids, sem conteúdo) e volta para a fila
   quando a conexão volta a funcionar, na ordem em que chegou. Com o provedor fora do ar, a fila testa de novo de
   15 em 15 minutos.
9. **Avisos (nada sem dono, regra 13):**
   - autorização vencida: aviso **na hora** para o responsável, com o botão **Reconectar**, que abre o login do
     provedor de novo e mantém a mesma conexão (o que esperava continua);
   - provedor fora do ar: aviso só depois de **1 hora** seguida fora (pergunta D), para não avisar por instabilidade;
   - se o responsável de uma conexão da empresa não estiver mais ativo, o aviso vai para os administradores.
10. **Pessoa desligada da empresa:** no mesmo pedido que desliga o vínculo, as conexões **da pessoa** param (estado
    parada, segredo apagado do cofre e autorização cancelada no provedor, pergunta C), e os administradores recebem
    um aviso com a lista do que dependia delas (cada provedor diz o que depende de cada conexão: agendas, caixas,
    trabalhos esperando). As conexões **da empresa** em que ela era a responsável continuam funcionando, e a
    responsabilidade passa para os administradores, que recebem o mesmo aviso para escolher um novo responsável.
11. **Intermediário no futuro, sem mudar o resto.** A conexão tem o campo `via` (hoje sempre `direto`). Um
    intermediário (Composio ou outro, só quando um cliente pedir um programa que não temos) entra como mais uma
    implementação da mesma camada, guardando no cofre o identificador da conta dele em vez do token. Nenhum é
    ligado agora.
12. **Quem vê e quem mexe** (módulo de permissão novo `integracoes`, sensível):
    - administrador: vê, conecta, testa, troca o responsável e desliga as conexões da empresa; vê que existem as
      conexões das pessoas (provedor, conta, desde quando, saúde) e pode desligar uma, mas nunca usa (pergunta A);
    - cada pessoa: vê, conecta, testa e desliga só as próprias, pelo Perfil, sem precisar de permissão;
    - os agentes: nunca veem conexões nem tokens; só pedem ao núcleo as ações que os provedores oferecem (M13-02 em
      diante), com a permissão de quem pediu.
13. **Auditoria:** `integracao.conectou`, `integracao.reconectou`, `integracao.testou`, `integracao.desligou`,
    `integracao.trocou_responsavel`, `integracao.caiu` e `integracao.parou`, com o provedor e a conta, nunca o token.
14. **Banco (migração 0148):**
    - `conexoes`: empresa, provedor, tipo (`empresa` ou `pessoa`), pessoa dona (só no tipo pessoa), responsável,
      quem conectou, conta no provedor (`[pessoal]`), permissões concedidas, forma (`login` ou `senha`), `via`,
      segredo cifrado (`[sensivel]`), estado, último erro (sem segredo), falhas seguidas, quando conectou, quando
      testou e quando desligou;
    - `pedidos_de_conexao`: o `state` do login (só o resumo), o verificador do PKCE cifrado, quem pediu, a conexão
      que está sendo reconectada e quando vence (10 minutos, uso único);
    - `esperas_de_conexao`: a conexão, a fila e os ids do trabalho que espera.

    As três com `empresa_id`, RLS forçado e as marcas. Uma conexão da pessoa só aparece para ela e para o
    administrador, também no banco (política própria, além da da empresa).
15. **App do Google do Mago OS para a agenda:** usa o mesmo projeto do login com Google (a tela de permissão mostra
    "Mago OS"), com as permissões da agenda acrescentadas e enviadas para a verificação (pergunta E). Os textos da
    verificação, o roteiro do vídeo e o trecho novo da Política de Privacidade ficam em `docs/operacao/` e na
    `Gestao/Docs & Guias/`, para o Sandro aprovar e enviar.

## Perguntas ao Sandro (com a recomendação)

- **A. Conexões das pessoas para o administrador:** ele vê que existem (provedor, conta, desde quando, saúde) e pode
  desligar uma, mas não usa nem vê o conteúdo. *Recomendo assim.*
- **B. Responsável da conexão da empresa:** quem conectou, trocável por outro administrador; sem ele ativo, os
  administradores. *Recomendo assim.*
- **C. Pessoa desligada:** as conexões dela param, o segredo é apagado e a autorização é cancelada no provedor na
  hora (se ela voltar, conecta de novo). As da empresa em que ela era responsável continuam e passam aos
  administradores. *Recomendo assim.*
- **D. Saúde:** teste a cada hora; "provedor fora do ar" só avisa depois de 1 hora seguida; autorização vencida
  avisa na hora; enquanto a conexão estiver caída, o aviso volta a cada 3 dias, e o trabalho espera sem prazo.
  *Recomendo assim.*
- **E. Google:** o mesmo projeto do login com Google, com o mesmo nome "Mago OS" na tela de permissão. A outra opção
  é um projeto só para a agenda, que separa a verificação mas mostra outro nome e pede outra configuração.
  *Recomendo o mesmo projeto.*
- **F. Vídeo da verificação do Google:** o Google pede um vídeo mostrando o uso da agenda, que só existe depois da
  M13-02. Na M13-01 ficam prontos os textos, o roteiro e o trecho da Política de Privacidade; o vídeo é gravado no
  teste assim que a M13-02 mostrar a agenda. *Recomendo assim.*

## Descartado

- **Agregador para o e-mail (decisão 0046):** o conteúdo dos e-mails passaria por outra empresa, com custo por
  aviso acima do limite grátis e a tela de permissão com o nome dele. Fica só para programas que um cliente pedir,
  na conta do cliente.
- **Uma tabela de conexões por provedor:** cada provedor novo repetiria cofre, saúde, avisos e o desligamento da
  pessoa. Os dados próprios de cada um (agendas escolhidas, caixas) ficam nas tabelas da tarefa que os usa, ligadas
  à conexão.
- **Juntar as contas de IA, os gateways e o WhatsApp nesta camada agora:** funcionam e têm testes. Mudar não traz nada
  ao M13; pode vir depois, se valer a pena.
- **Guardar o `state` do login na memória da API:** quebraria a regra de não guardar estado no servidor (regra 9) e
  falharia com duas cópias da API.

## Consequências

- Contrato em `contratos/src/integracoes.ts`; código em `nucleo/src/integracoes/`; tela **Integrações** no menu do
  administrador e **Minhas conexões** no Perfil.
- A M13-02 (Google Agenda) é a primeira a usar a camada; as M13-06, 08 e 09 vêm depois.
- A Política de Privacidade muda antes de a agenda do Google ser ligada na produção, com o texto aprovado pelo Sandro.
- O endereço de retorno de cada ambiente precisa ser cadastrado no Google (e, na M13-09, na Microsoft) pelo Sandro,
  com o passo a passo em `docs/operacao/`.
