# 0112 Atendimento: os projetos do cliente no portal

- **Data:** 14/12/2026
- **Situação:** proposta (M11-09 iniciada pelo Sandro em 14/12/2026; aguarda o "ok merge": banco, contratos e rotas
  públicas)
- **Tarefa:** M11-09, cartão #389 (primeiro PR: banco, contratos, serviço, rotas, rotina do prazo e testes; segundo PR:
  as telas)

## Contexto

A spec da M11-09 pede que a equipe marque o que é visível ao cliente nos projetos (o padrão é nada visível), que uma
tarefa possa pedir a aprovação do cliente com os anexos da entrega, que o cliente aprove (com código) ou peça ajuste
com o comentário, que ele veja os projetos em que é contato, as etapas e as tarefas visíveis e comente nelas, e que a
equipe seja avisada quando o prazo da aprovação passar sem resposta (regra 13).

## Decisão

1. **Marcar o que o cliente vê.** `visivel_ao_cliente` (padrão `false`) em projetos, listas e tarefas. A tarefa aparece
   só com o projeto, a lista e ela mesma marcados, o projeto ativo e o portal no ar. Subtarefa e tarefa cancelada nunca
   aparecem. Marcar pede `projetos.editar` no alcance de quem pede (o diretor, ou quem edita todos). A equipe vê, na
   tarefa, se o cliente a vê e, se não, por quê.
2. **O alcance do cliente.** O projeto aparece para o contato que é contato do projeto (`contatos_de_projeto`) e, com
   "vê tudo da organização" (decisão 0110), para quem é da organização que é contato do projeto. Fora disso, 404, igual
   ao que não existe.
3. **O que o cliente vê.** Do projeto: nome, cor, datas e a contagem de tarefas. Da tarefa: título, situação em três
   palavras ("A fazer", "Em andamento", "Concluída"), prazo, as entregas (menos as canceladas) e a conversa com o
   cliente. Nunca: a descrição, os comentários da equipe, o responsável, o checklist e os anexos que não fazem parte de
   uma entrega.
4. **A conversa com o cliente é uma tabela própria** (`comentarios_com_o_cliente`), separada de
   `comentarios_de_tarefa`. Assim um comentário interno nunca vira público por engano e o formato do comentário da
   equipe (autor pessoa ou agente) não muda. Escrevem a pessoa da equipe (`tarefas.editar`) e o cliente; aprovar e
   pedir ajuste deixam uma linha do cliente na conversa.
5. **A entrega para aprovar** (`entregas_para_aprovar`): o recado, os anexos da própria tarefa já liberados pelo
   antivírus (até 20), o prazo do cliente em dias (padrão 5, de 1 a 60) e a situação (pendente, aprovada, ajuste ou
   cancelada). Uma pendente por tarefa (índice único). Pedir pede `tarefas.editar`, a tarefa visível e pelo menos um
   contato do projeto com acesso ao portal; cada um recebe o e-mail com o link da tarefa no portal. A equipe pode
   cancelar a pendente.
6. **Aprovar pede um código**, mandado na hora ao e-mail principal do cliente, preso à sessão e à entrega (finalidade
   `aprovar_entrega` em `codigos_do_portal`, as mesmas regras do código da troca de e-mail: 10 minutos, 5 tentativas e
   o limite de 15 minutos). O código de uma sessão não vale em outra.
7. **Pedir ajuste pede o comentário.** A tarefa concluída volta a "a fazer" (sem o resultado) e quem cuida dela é
   avisado.
8. **Os avisos terminam numa pessoa (regra 13):** o responsável pela tarefa (pessoa ativa); sem ele, quem pediu a
   aprovação; depois o gerente e o diretor do projeto, que é obrigatório. Avisos novos: `entrega_aprovada`,
   `ajuste_pedido`, `entrega_sem_resposta` e `comentario_do_cliente` (este, no máximo um a cada 5 minutos por tarefa).
9. **O prazo.** A rotina de cada minuto procura as pendentes vencidas sem aviso (`entregas_sem_resposta(agora)`,
   `SECURITY DEFINER`, só ids) e avisa uma vez quem cuida.
10. **Sem ferramenta nova para os agentes.** Pedir a aprovação manda e-mail ao cliente em nome da empresa, e a regra 12
    deixa de fora o que fala com o cliente sem uma pessoa. Os agentes continuam vendo a tarefa pelas ferramentas de
    tarefas. Se o Sandro quiser, uma ferramenta de leitura do lado do cliente entra depois.
11. **Limites:** 60 comentários por hora por cliente e 10 pedidos de código por 15 minutos por endereço de internet,
    além dos limites do portal.

## Telas

- **Na equipe, o projeto** ganha "Portal do cliente (visível/oculto)", aberto só para quem edita o projeto: marcar o
  projeto, cada lista (etapa) e cada tarefa (a marca da tarefa fica apagada enquanto a lista não estiver marcada), e
  quem do projeto entra no portal. A marca muda na hora e volta se a API recusar.
- **Na equipe, a tarefa** ganha o cartão "Portal do cliente" quando o cliente a vê (ou já houve entrega ou conversa): o
  motivo de não ver, as entregas com quem decidiu, "Pedir aprovação do cliente" (escolher os anexos liberados, o recado
  e o prazo em dias), "Cancelar o pedido" e a conversa com o cliente.
- **No portal:** o início mostra "Meus projetos" (só para quem tem algum) com as entregas esperando aprovação; a lista
  de projetos com o progresso; o projeto com as etapas e as tarefas; a tarefa com a entrega (baixar os arquivos,
  "Aprovar", que manda o código ao e-mail e pede o código, ou "Pedir ajuste" com o comentário) e a conversa com a
  equipe. Endereços: `/portal/<endereço>/projetos`, `/projetos/<id>` e `/tarefas/<id>`.

## Consequências

- O portal ganha os projetos sem mudar as permissões da equipe nem o formato das tarefas.
- Marcar uma tarefa sem marcar a lista não mostra nada; a tela da equipe precisa deixar isso claro (segundo PR).
- Compatível com a versão anterior da API (decisão 0044): colunas com padrão, tabelas novas e uma finalidade e quatro
  tipos de aviso a mais. Ver docs/banco/decisoes.md, seção 114.
