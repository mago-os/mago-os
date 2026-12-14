# 0103 Atendimento: filas, categorias, distribuição e prazos

- **Data:** 14/12/2026
- **Situação:** proposta (aguarda o "ok merge" do Sandro, que aprovou a spec do M11 em 13/12/2026)
- **Tarefa:** M11-02, cartão #382

## Contexto

O M11-01 deu dono e situação ao chamado, mas todo chamado sem responsável escolhido caía em quem cuida do atendimento,
e nada media o tempo. A spec do M11 pede filas com distribuição, categorias, prazos de resposta e de solução contados no
horário da empresa (decisão F: dias, horas e feriados cadastrados à mão, com um botão para os nacionais) e avisos que
sempre chegam a alguém (regra 13).

## Decisão

1. **Filas** (`filas_de_atendimento` e `membros_da_fila`): nome, gestor, distribuição e as pessoas e os agentes. Uma
   fila padrão por empresa (índice único parcial); quando a empresa ainda não tem nenhuma, a primeira leitura (ou o
   primeiro chamado) cria "Atendimento", com quem cuida do atendimento como gestor e única pessoa. Toda fila tem ao menos
   uma pessoa ativa (o contrato pede `pessoaIds` com um item no mínimo); a padrão não se apaga, e apagar outra leva os
   chamados dela para a padrão.
2. **Distribuição:** sem responsável escolhido, a fila (a escolhida, a da categoria ou a padrão) distribui. No
   **rodízio**, vai para a pessoa ativa e disponível da fila que recebeu há mais tempo (`ultimo_chamado_em`). No
   **manual**, ou sem ninguém disponível, o chamado fica **na fila** (`na_fila`) com um responsável provisório: o
   responsável pelo contato se ele está na fila, o gestor da fila se ativo, ou quem cuida do atendimento. As pessoas
   disponíveis da fila e o provisório recebem o aviso `chamado_na_fila`; quem pega (escolhe a si como responsável) tira o
   chamado da fila. A pessoa da equipe que abre sem escolher fila continua ficando com o chamado (como no M11-01).
3. **Disponibilidade:** cada pessoa marca "fora" (`disponivel = false`) e férias (`ausente_ate`) para si; o gestor
   marca pela pessoa. Não há horário por pessoa: "fora do horário" da spec é a pessoa marcar fora. Quem está fora ou de
   férias não entra no rodízio nem recebe o aviso de chamado novo na fila.
4. **Quem vê:** o alcance "meus" passa a incluir os chamados das filas em que a pessoa está (a spec do M11: "o
   funcionário vê os chamados das filas em que está e os que são dele").
5. **Categorias** (`categorias_de_chamado`): dois níveis no máximo (o banco confere), com a fila e a prioridade padrão;
   a de baixo herda as da de cima quando não tem as suas. Sem DELETE: arquivar é `ativa = false`.
6. **Prazos** (`regras_de_prazo`): minutos para responder e para resolver, por prioridade, e, se quiser, por categoria
   ou contrato. Vale o mais específico: contrato, a categoria (ou a de cima), a geral e, sem regra, os padrões
   (urgente 1 h e 4 h, alta 2 h e 8 h, normal 4 h e 24 h, baixa 8 h e 40 h, em horas de atendimento). O prazo é copiado
   para o chamado ao abrir e quando a prioridade, a categoria ou o contrato mudam; mudar a regra não mexe nos chamados
   em andamento.
7. **Relógio:** conta só no horário de atendimento (por dia da semana, com intervalos, no fuso da empresa e com os
   feriados) e só em "novo" e "aberto"; para em "esperando o cliente", "esperando terceiros" e "resolvido". O chamado
   guarda os minutos já contados e desde quando conta; a cada mudança, `acertarRelogio` recalcula o prazo da resposta,
   o da solução e os momentos dos avisos (80% do prazo por padrão, a empresa escolhe de 50 a 95). Sem horário
   configurado, vale segunda a sexta das 8h às 18h. A conta é feita no código (`relogio.ts`, funções puras), não no
   banco.
8. **Avisos de prazo** (rotina de cada minuto, `chamados_com_prazo_para_avisar`, só ids): perto do prazo ao responsável;
   estourado ao responsável, ao gestor da fila e aos gestores da área atendimento; sem nenhum deles ativo, aos
   administradores. Cada aviso sai uma vez (marcas no chamado). O estouro fica guardado no chamado (`estourou_resposta`,
   `estourou_solucao`) para o painel do M11-12. Os três avisos novos entram na central de prioridades e seguem as
   preferências de cada pessoa (app, Telegram ou WhatsApp).
9. **Feriados nacionais:** o botão traz os do Brasil no ano pedido (os fixos da lei e a Sexta-feira Santa, pela data da
   Páscoa); dias já cadastrados ficam como estão.
10. **Ferramentas dos agentes (regra 12):** `ver_filas_do_atendimento` (filas e categorias ativas) nos internos e no MCP;
    `abrir_chamado` e `listar_chamados` passam a aceitar a categoria e a fila. Configurar filas, prazos e feriados fica
    só nas telas.

## O que fica para depois

- As telas de **Atendimento > Configurações** (categorias, filas, prazos e horário) vêm no segundo PR da M11-02. A lista
  com as visões prontas e o prazo em cor é a M11-03.

## Consequências

- Todo chamado novo tem fila; os do M11-01 ficam sem fila e sem prazo até mudarem de fila.
- Ver `docs/banco/decisoes.md`, seção 106.
