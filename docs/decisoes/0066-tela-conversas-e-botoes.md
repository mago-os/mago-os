# 0066 Tela Conversas em três colunas e botões que mostram o clique

- **Data:** 01/12/2026
- **Situação:** aceita (pedido do Sandro em 01/12/2026: "Analise tudo com cuidado e melhore tudo que você achar necessário"; os pontos de gosto ficam listados no PR para ele opinar)
- **Tarefa:** ajuste da M8-04 (caixa única), cartão #273

## Contexto

O Sandro usou a tela Conversas num computador de ~1900 px e apontou cinco problemas:

1. A organização estava confusa: a lista de conversas ficava colada na conversa (~15 px).
2. Em conversa longa, para clicar em "Assumir" era preciso rolar a página toda para cima: os botões ficavam no alto e sumiam com a rolagem.
3. Sobrava espaço nas laterais (~220 px à esquerda e ~200 px à direita): a tela estava num contêiner centralizado com largura máxima (`max-w-7xl`).
4. Não dava para saber de relance quem falou cada mensagem: todas as caixas no mesmo cinza, só com "Contato · data", "Equipe · data", "Agente · data" em letra pequena.
5. No sistema todo: o clique nos botões não aparecia, o botão de copiar nem sempre avisava que copiou e as bordas eram arredondadas demais.

Ele mandou também um modelo para a área da conversa (linha do tempo vertical, cliente à esquerda em bege, agente à direita em cartões brancos com o nome no alto, eventos do sistema como linhas discretas com ícone). A ideia era aproveitar o que servisse, não copiar.

Os prints de antes e depois (1920 e 1366 px e celular, claro e escuro) estão no PR e em `Gestao/Docs & Guias/Docs/telas/` do cliente.

## Decisão

### Organização da tela

1. **A tela ocupa a largura e a altura da janela**, sem contêiner centralizado. A casca ganhou a opção `telaCheia`: a página não rola, e cada coluna rola sozinha. Só a tela Conversas usa (as outras continuam como estavam).
2. **Três colunas separadas por borda**: a lista (304 px; 336 px a partir de 1280 px), a conversa (o resto) e a ficha do contato (304 px; 336 px a partir de 1536 px).
3. **A ficha** é a terceira coluna, recolhível pelo botão "Ficha" no cabeçalho da conversa. Abre sozinha só nas telas a partir de 1536 px; entre 1280 e 1536 px começa fechada, para a conversa ter espaço (com a lista e o menu, sobrariam ~520 px). A escolha da pessoa fica guardada no navegador. Abaixo de 1280 px, a ficha abre por cima da conversa, encostada à direita; no celular, numa tela própria com "Conversa" para voltar.
4. **No celular**, lista, conversa e ficha são telas separadas, com "voltar".

### A conversa

5. **O cabeçalho fica sempre à vista**: nome do contato, canal, situação, com quem está e as ações (Assumir, Passar para, Devolver ao agente, Resolver ou Reabrir, Criar tarefa). Quando cabe, as ações ficam na mesma linha do nome; quando não, na linha de baixo. No celular, as ações ficam numa faixa que rola para o lado, com 44 px de altura. O aviso da passagem para a equipe continua no cabeçalho, com o resumo em uma linha no celular e duas no computador (toque para ver inteiro).
6. **Só as mensagens rolam**, e o campo de resposta fica fixo embaixo. A conversa abre no fim. Quem está no fim acompanha o que chega; quem está lendo mais acima fica onde está e vê o botão "Nova mensagem" (ou "N novas mensagens"), que leva ao fim. Isso substitui o ajuste de 29/11/2026 que rolava a página para o campo de resposta não sair do lugar: agora o campo nunca sai do lugar.
7. **Quem falou, de relance** (cada lado com posição e tom próprios):
   - **contato:** à esquerda, num cinza neutro, com o nome do contato;
   - **equipe:** à direita, na tinta (preto no claro, branco no escuro), com o nome de quem respondeu ou "Você";
   - **agente:** à direita, num cartão com a borda âmbar, o nome do agente, um ícone de brilho e a marca "IA" (âmbar = agentes, como no design aprovado);
   - **mensagem automática** (fora do horário, passagem): à direita, só com o contorno tracejado e o texto mais claro, com "Mensagem automática";
   - **nota interna:** no meio, amarela e tracejada, como antes, com "Só a equipe vê".
8. **Nome e hora por grupo**: mensagens seguidas do mesmo autor com até 5 minutos entre elas ficam num grupo, com o nome e a hora uma vez só (a hora exata de cada uma aparece ao parar o mouse em cima). Um separador marca cada dia ("Hoje", "Ontem", "29 de novembro").
9. **Os acontecimentos da conversa** viram linhas pequenas e centralizadas, com ícone e hora, sem caixa (a ideia que mais valia do modelo): passada para a equipe (com o motivo), gestor avisado e resolvida (com quem resolveu). Vêm dos dados que a conversa já tinha (`passagem`, `resolvidaEm`, `resolvidaPor`); assumir e passar ainda não ficam guardados com a hora e por isso não aparecem (ver "Fica para depois").
10. **O campo de resposta** ficou mais baixo: começa com uma linha e cresce com o texto. Responder e Nota interna viraram um seletor ao lado dos botões de emoji, voz e anexo. Ctrl+Enter (Cmd+Enter no Mac) envia.
11. **A lista** virou uma lista contínua com separadores (no lugar de um cartão por conversa), com as iniciais do contato, a conversa aberta marcada por uma barra à esquerda e um ponto laranja em "Esperando a equipe". Os filtros quebram a linha em vez de cortar. A prévia da última mensagem diz de quem é ("Agente:", "Equipe:", "Automática:").

### Botões no sistema todo

12. **O clique aparece**: o componente `Button` escurece (ou clareia, nos botões escuros) e afunda 1 px enquanto está apertado. Os outros botões (filtros, itens de lista, abas) ganharam o mesmo efeito por uma regra geral no `estilo.css`. Quem pediu menos movimento no aparelho não vê o afundar, só a mudança de tom. No iPhone, a página escuta o toque para o Safari mostrar o estado apertado.
13. **Um único botão de copiar** (`BotaoDeCopiar`, em `componentes/ui/copiar.tsx`): troca para "Copiado", com um ícone de confirmação, por 2 segundos, e avisa leitores de tela. Quando o navegador não deixa copiar, mostra "Não copiou". Substitui as cinco variações que existiam ("Copiada!", "Copiado!", "Copiada", "Copiado" e os botões que copiavam sem avisar nada, em Dois fatores e na linha de código do balão).
14. **Bordas menores**: o raio dos botões e campos (`--radius-md`) passou de 10 para 6 px, e o dos cartões (`--radius-cartao`) de 14 para 8 px. Os botões de filtro em formato de pílula (Conversas, Tarefas, Projetos, Painéis, Planejamento, Parada e a faixa do administrador no celular) passaram a usar o mesmo raio de 6 px. As etiquetas de situação (que não são botões) continuam arredondadas, para não parecerem clicáveis.
15. **Foco para teclado**: continua o contorno de 2 px na cor da tinta em tudo o que recebe foco.

## O que foi descartado

- **A linha do tempo vertical no centro, do modelo:** fica bonita para ler uma conversa, mas tira largura das mensagens e não combina com a lista ao lado; os separadores de dia e os acontecimentos centralizados dão a mesma orientação.
- **Fundo bege para o cliente:** a base do design aprovado é monocromática; o cinza neutro faz o mesmo papel sem trazer outra cor.
- **Todas as mensagens da empresa na tinta:** misturaria agente e pessoa; o Sandro quer as origens separadas (decisão 0063).
- **Botões de ação embaixo, junto do campo de resposta:** ficariam longe do nome e da situação, que decidem se a pessoa assume.
- **Cartão com altura fixa dentro da página que rola:** resolveria o "Assumir", mas a página ainda rolaria em duas camadas; a tela inteira na altura da janela é mais simples de usar.

## Fica para depois

- Guardar quem assumiu, passou e devolveu a conversa, com a hora, para mostrar esses acontecimentos na linha da conversa (mexe no núcleo e no contrato).
- Usar a tela inteira também em outras telas que tenham lista e detalhe (Tarefas, Contatos), se o Sandro gostar do resultado.

## Ajuste de 01/12/2026: a situação da conversa com rótulo e a correção do "devolver"

O Sandro perguntou, olhando a tela no teste, como saber a situação atual da conversa. A linha embaixo do nome ("Esperando a equipe · Equipe · com o agente") não se explicava sozinha: eram três palavras soltas, e o canal chamado "Equipe" se confundia com a situação. O print mostrava também um erro: a conversa estava "com o agente" e, ao mesmo tempo, "Esperando a equipe", e contava no número do menu. Ele escolheu "Etiquetas claras e corrigir".

1. **Etiquetas com rótulo** no cabeçalho da conversa: "Situação", "Com quem" e "Canal", cada uma com o seu valor. Na lista, a versão compacta: a etiqueta da situação, com quem está e o canal com o ícone dele. A ficha do contato mostra também a situação e com quem está.
2. **Uma cor por situação**, numa etiqueta redonda (não é botão): laranja quando a equipe precisa responder, cinza quando o cliente é quem responde, verde resolvida e neutra aberta. O texto laranja e o verde usam uma mistura da cor com a tinta (`text-alerta-texto`, `text-ok-texto`) para ter contraste AA nos dois temas. O âmbar continua só para o agente ("Com quem: Agente", com o ícone de brilho).
3. **A correção:** a situação diz quem responde a seguir (a mensagem que chega põe "esperando a equipe" e a que sai põe "esperando o cliente"). A mensagem automática da passagem entra sem mudar a situação, e "devolver ao agente" também não mudava. Quando a conversa era devolvida logo depois da passagem, ela ficava presa em "esperando a equipe". Agora, ao devolver, se a última mensagem (sem as notas internas) é da empresa, a situação passa a "esperando o cliente". Se é do contato, nada muda: o agente é chamado e a resposta dele atualiza a situação. As conversas que já ficaram presas se corrigem quando alguém responde, resolve ou devolve de novo.

## Ajuste de 01/12/2026: uma cor para cada pessoa da equipe

Olhando a conversa no teste, o Sandro achou que o nome em cima das mensagens das pessoas e o das mensagens automáticas ficavam na mesma cor. Ele pediu uma cor para cada pessoa que pode escrever, o quadro da mensagem da pessoa no mesmo estilo do agente (com a cor da pessoa) e o primeiro nome, com "(você)" quando é a própria pessoa.

1. **Mensagens da equipe** saem do balão cheio na tinta e passam ao cartão do agente: fundo do cartão e borda colorida, com a cor da pessoa no lugar do âmbar. O nome em cima vai na mesma cor. Continuam à direita. Sem pessoa (respondida pelo celular), a borda é neutra.
2. **Nome:** sempre o primeiro nome; para quem está olhando, "Sandro (você)". Vale também para as notas ("Nota de Sandro (você)"), para "Com quem" e para "Resolvida por".
3. **A cor de cada pessoa** vem de uma paleta fixa de 8 tons (azul, fúcsia, ciano, violeta, rosa, índigo, azul-céu e roxo), sem o âmbar dos agentes, o amarelo das notas, as cores de situação e de erro (laranja, verde e vermelho) e o verde-azulado da cor secundária. Cada tom tem uma versão para o claro e outra para o escuro, com contraste AA conferido por teste (`pessoas-na-conversa.test.ts`).
4. **Sem repetir e sem mudar:** a cor segue a ordem em que as pessoas entraram na empresa (o id do vínculo nasce em ordem de tempo), contando também as desligadas. Assim as 8 primeiras nunca repetem, e a cor de ninguém muda quando alguém entra ou sai. Não precisou mexer no banco nem no contrato. Quem não pode ver a lista da equipe vê a cor calculada pelo id da pessoa, que também é sempre a mesma.
5. **Mensagem automática:** o nome "Mensagem automática" fica em cinza neutro, para não se confundir com nenhuma pessoa. O contato (cinza, à esquerda) e a nota interna (amarela) não mudam.

Limite: a ordem vem da lista de pessoas que cada um pode ver. Um gestor que só vê a própria área pode ver cores diferentes das que o administrador vê para as mesmas pessoas. Esse limite foi corrigido no ajuste seguinte.

## Ajuste de 01/12/2026: o nome e a cor de quem escreveu vêm com a conversa

Logado como uma pessoa que só vê a própria área na lista de pessoas ("pessoas.ver" com alcance "meus"), o Sandro abriu uma conversa e viu "Alguém da equipe" nas mensagens que ele mesmo enviou como administrador, e as cores mudavam de um perfil para outro. A causa: a tela tirava os nomes e a ordem das cores de `GET /empresa/pessoas`, que filtra pelo alcance de "pessoas.ver". Perguntado se o nome de quem escreveu aparece para todos que veem a conversa, ele escolheu "Sim, nome e cor vêm com a conversa". Isso mudou o contrato (cartão #283).

1. **A conversa traz as pessoas dela** (`PessoaNaConversa`, em `contratos/src/conversas/conversas.ts`): em `GET /conversas-com-contatos/:id`, quem escreveu mensagens ou notas, quem está com a conversa e quem a resolveu; em `GET /conversas-com-contatos`, quem está com cada conversa da lista (o "Com quem").
2. **Só o id, o primeiro nome e a posição da cor.** Nada de e-mail, perfil ou área: quem não vê a lista de pessoas passa a ver só o nome e a cor de quem aparece nas conversas que já pode ver.
3. **A posição é calculada no servidor** sobre todas as pessoas da empresa (a ordem do id do vínculo, inclusive as desligadas), a mesma regra do ajuste anterior. Assim a cor de cada pessoa é igual para todos que olham. A consulta corre dentro de `comPessoa`, com o RLS e o filtro da empresa ativa: pessoas de outra empresa nunca entram, nem na conta da posição.
4. **A tela** usa esses dados para o nome, o "(você)" e a cor (mensagens, notas, "Com quem", "Resolvida por") e deixou de depender de `/empresa/pessoas` para isso. A lista "Passar para..." continua com as pessoas que cada um pode ver. Sem a posição (pessoa sem vínculo na empresa), a cor continua saindo do id.
5. **Sem migração:** só uma consulta nova sobre as tabelas que já existiam.

Limites conhecidos (da revisão automática, ficam como estão):

- **Convites contam na ordem.** O vínculo nasce no convite, então um convite ainda não aceito também ocupa uma posição de cor. Tirar os convidados da conta faria a cor de todos mudar quando um convite antigo fosse aceito; contar todos mantém a cor fixa. O código não apaga vínculos (desligar só muda a situação), por isso ninguém muda de cor quando alguém sai.
- **"Está respondendo..."** ainda usa a lista de pessoas de quem olha para o nome de quem digita, quando essa pessoa ainda não escreveu, não está com a conversa e não a resolveu. Nesse caso, quem só vê a própria área lê "Alguém". Corrigir pede que o aviso em tempo real traga o primeiro nome, e fica para quando o Sandro pedir.

