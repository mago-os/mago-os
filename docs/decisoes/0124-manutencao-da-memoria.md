# 0124 Manutenção de madrugada da memória e ligações sem IA

- **Data:** 18/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 18/12/2026, com as opções recomendadas nas perguntas A a F)
- **Tarefa:** M12-05, cartão #442

## Contexto

Com a M12-01 a M12-04, a memória cresce sozinha: memórias dos agentes, fatos dos clientes e a ficha viva de cada
contato. A spec do M12 pede uma **manutenção de madrugada** que cuide dela sem mudar nada sozinha: sugerir juntar
contatos repetidos (a decisão continua humana, como no M7), achar o que se contradiz, mandar o que está velho para
revisão e marcar o que mais importa de cada contato. Pede também **ligações sem IA**: quando uma tarefa, um comentário
ou uma conversa cita um contato, uma organização ou um projeto já cadastrado, o sistema liga os dois na hora, sem
custo, marcado como "indício". O resumo do que a manutenção achou vai como aviso para o responsável pela memória.

Muito disso já existe e não precisa de IA nova: a ficha viva (M12-04) já aponta as contradições de cada contato, a
conferência da M12-01 já barra a memória que contradiz outra, e a tela da memória já tem a lista "revisar" (memórias
de mais de 12 meses). A manutenção junta tudo num relatório e acrescenta o que falta.

## Decisão

1. **Quando:** uma vez por noite, a partir das 3h no fuso da empresa, pela fila (sem estado no servidor). Cada empresa
   roda no máximo uma vez por dia (fica guardado quando rodou).

2. **Contatos repetidos, por regras e sem IA** (pergunta B): um par vira sugestão quando os dois são do mesmo tipo e
   (a) têm um e-mail ou telefone igual, ou (b) têm o nome quase igual (sem acento e sem maiúsculas, semelhança de
   pelo menos 0,8 pelo `pg_trgm`, que já está no banco) e mais uma pista em comum (a mesma organização, o mesmo
   domínio de e-mail ou os últimos 8 dígitos do telefone). Só nome parecido, sem pista, não vira sugestão (há muitas
   "Ana Souza"). A sugestão fica numa tabela própria, com a situação `pendente`, `juntada` ou `descartada`; descartar
   não deixa o mesmo par voltar. Quem decide é uma pessoa, na tela do contato, com o "juntar" que já existe.

3. **Contradições** (pergunta C): sem IA nova. O relatório conta os pontos de contradição das fichas vivas (M12-04) e
   as memórias que esperam aprovação por contradição (M12-01), com o link de cada um.

4. **O que está velho:** o relatório lista as memórias que entraram na lista "revisar" (mais de 12 meses sem mudar) e
   as que venceram, e os compromissos vencidos com a tarefa ainda aberta. Nada é apagado nem mudado.

5. **O que mais importa de cada contato** (pergunta D): marcado por regras, sem IA, numa coluna `importancia` (0 a 100)
   nos fatos: compromisso em aberto, fato corrigido pela equipe, quantas vezes foi dito, confiança e se é recente. O
   cartão sem IA e "o que vai para o agente" passam a usar essa ordem. A IA da ficha (M12-04) continua escolhendo o
   que vai no cartão feito por ela.

6. **IA na manutenção** (pergunta A): com as regras acima, **a manutenção não gasta IA nenhuma** nesta tarefa. O
   "modelo barato" da spec fica para quando uma regra não der conta (por exemplo, confirmar par repetido só por nome
   parecido); se for preciso, entra depois com o modelo reserva do coordenador e um teto por noite, com aprovação.

7. **Ligações sem IA, como "indício"** (pergunta E): uma coluna `origem` (`pessoa` ou `indicio`) nas ligações de
   contato com tarefa e com projeto. A fila olha, a cada minuto, o que entrou de novo:
   - **Tarefa (título e descrição) e comentário** que citam o nome de um contato ou organização: liga o contato à
     tarefa como indício.
   - **Mensagem de uma conversa** que cita o nome de um projeto: liga o contato da conversa ao projeto como indício.
   - O nome só conta inteiro, sem acento e sem maiúsculas, e com pelo menos 2 palavras ou 6 letras (para "Ana" não ligar
     a tudo). Contato arquivado ou juntado não entra. Ligação que já existe não muda, e uma pessoa que tira um indício
     não o vê voltar.
   - Na tela, o indício aparece com a marca "indício" e um botão para confirmar (vira `pessoa`) ou tirar.
     **Ajuste do teste do marco (22/12/2026, pedido do Sandro):** o indício já vale como ligação, então o confirmar
     saiu. A marca virou "ligado pelo sistema" e o x ("Não é deste contato") tira a ligação, que não volta.

8. **Quem recebe o relatório** (pergunta F): uma configuração nova da empresa, "Responsável pela memória", com uma
   pessoa ativa. Sem ela, todos os administradores ativos (regra 13: nunca sem dono). O relatório é um aviso no sino e
   na central de prioridades, **só nas noites em que achou algo**, com o número de cada item e o link para uma seção
   nova "Achados da madrugada" na tela Agentes › Memória: repetidos para decidir, contradições, o que está velho.

9. **Isolamento e auditoria:** a sugestão de repetidos e a importância ficam com a empresa e a mesma RLS. A rotina acha
   as empresas por uma função SECURITY DEFINER que só devolve ids. Confirmar ou tirar um indício e descartar uma
   sugestão viram eventos de auditoria, só com ids.

## Perguntas para o Sandro

- **A. IA na manutenção:** recomendo **nenhuma IA nesta tarefa** (regras resolvem repetidos, importância e
  ligações; contradições já vêm da ficha). Alternativa: usar o modelo reserva do coordenador, com um teto de
  US$ 0,50 por noite, para julgar repetidos só por nome parecido.
- **B. Repetidos:** recomendo **identificador igual, ou nome quase igual com mais uma pista**. Alternativa: aceitar
  nome quase igual sozinho (mais sugestões, mais falsos).
- **C. Contradições:** recomendo **reusar a ficha viva e a conferência da M12-01**, sem passar a IA de novo à noite.
- **D. Importância:** recomendo **regras, sem IA**, com a ordem usada pelo cartão sem IA e pelo que vai ao agente.
- **E. Indícios:** recomendo **tarefas, comentários e mensagens de conversa, com a regra do nome inteiro**, ligando na
  hora (pela fila de cada minuto) e mostrando a marca "indício" com confirmar ou tirar.
- **F. Responsável pela memória:** recomendo **uma configuração da empresa com uma pessoa, e sem ela os
  administradores**; o relatório só quando achar algo, no sino e na central de prioridades.

## Consequências

- Uma migração (tabela de sugestões de repetidos, `importancia` nos fatos, `origem` nas ligações, o responsável pela
  memória e quando a manutenção rodou), compatível com a versão anterior da API (decisão 0044).
- Contratos novos: a sugestão de repetidos, a origem da ligação e o relatório. Nenhuma ferramenta nova de agente
  muda dados: os agentes só leem o relatório (a sugestão de juntar continua com as pessoas).
- Nada muda sozinho: a manutenção só sugere, marca a ordem e avisa.
