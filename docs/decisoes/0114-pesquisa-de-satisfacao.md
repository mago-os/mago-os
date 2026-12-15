# 0114 Atendimento: a pesquisa de satisfação

- **Data:** 15/12/2026
- **Situação:** proposta (M11-11 iniciada pelo Sandro em 15/12/2026; aguarda o "ok merge": banco, contratos, rotas
  públicas e mensagens enviadas para fora sem uma pessoa a cada vez)
- **Tarefa:** M11-11, cartão #391 (primeiro PR: banco, contratos, serviço, rotas, rotina e testes; segundo PR: as telas)

## Contexto

A spec da M11-11 pede uma nota de 1 a 5, com comentário opcional, depois do chamado resolvido, da entrega aprovada e da
conversa encerrada pelo agente, cada uma ligada ou desligada pela empresa. A pesquisa sai pelo canal do atendimento,
uma vez só por chamado, respeita o silêncio, o limite por contato e quem pediu para sair. A nota baixa avisa o
responsável e o gestor do atendimento, e a nota fica ligada à pessoa ou ao agente que atendeu. O NPS fica no M14.

## Decisão

1. **Nasce desligada e só vale daqui para a frente.** As três chaves (`pesquisa_do_chamado_desde`,
   `pesquisa_da_entrega_desde`, `pesquisa_da_conversa_desde`) guardam quando foram ligadas: só o que termina depois
   disso ganha pesquisa. Desligar apaga a data; salvar a configuração sem mexer na chave não muda nada.
2. **Uma rotina cria e manda.** A cada volta das cadências (FILA_CADENCIAS), `cuidarDasPesquisas` procura o que
   terminou (chamado resolvido, entrega aprovada, conversa resolvida com mensagem do agente e sem mensagem de pessoa da
   equipe nem chamado ligado), espera o tempo configurado (padrão 1 hora, até 48) e manda. Não há gancho nas ações:
   reabrir e resolver de novo não cria outra (um índice único por origem garante uma só por chamado, entrega ou
   conversa).
3. **Os limites.** Contato inativo ou que pediu para não receber mensagens automáticas: pulada. Contato que recebeu
   uma pesquisa nos últimos dias (padrão 7, até 90): pulada. Dentro do horário de silêncio das mensagens automáticas de
   vendas, no fuso da empresa: espera o fim dele. A pulada fica registrada com o motivo.
4. **O canal.** A conversa do chamado (ou a própria conversa), se houver; senão o e-mail principal do contato; senão o
   portal (a pesquisa aparece no início do portal). Sem nenhum: pulada. A mensagem na conversa sai como "sistema" e não
   reabre a conversa resolvida.
5. **A resposta é pelo link, não por um número na conversa.** A mensagem leva um link público (`/s/<código>`, um código
   HMAC de 43 caracteres; o banco guarda só o resumo). Responder "4" na conversa não conta: a mensagem do cliente numa
   conversa resolvida abre uma conversa nova com o agente, e misturar as duas coisas confundiria o atendimento. O
   cliente do portal também responde no portal (só a pesquisa do próprio contato). O link vale 7 dias e aceita uma
   resposta só (depois: 409; vencido: 410).
6. **A nota baixa (1 ou 2)** avisa quem atendeu, os gestores da área de atendimento e o responsável pelo agente (quando
   foi o agente), com o link do chamado, da tarefa ou da conversa. Sem nenhum deles ativo, vai a quem cuida do
   atendimento (regra 13). O comentário do cliente não vai no aviso. A nota baixa dada a um agente fica marcada para a
   melhoria (`para_melhoria`), e a ferramenta filtra por ela.
7. **A ferramenta `ver_satisfacao`** (só leitura, para os agentes internos e o MCP) lista as pesquisas com a média e as
   notas baixas do período. O comentário é texto de fora da empresa.
8. **Auditoria:** `atendimento.pesquisa_respondida` (só a nota) e `portal.respondeu_pesquisa`.

## Telas

- **Atendimento > Configurações** ganha a seção "Pesquisa de satisfação": as três chaves, a espera e os dias entre
  pesquisas.
- **A página pública** `/s/<código>`: as notas de 1 a 5 e o comentário.
- **A ficha do chamado** mostra a nota e o comentário; **o portal** mostra "Avalie o atendimento" no início.

## Consequências

- Nenhuma mensagem sai sem a empresa ligar a pesquisa.
- Ver docs/banco/decisoes.md, seção 116.
