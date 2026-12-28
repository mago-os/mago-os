# 0142 Contas de IA por funcionalidade, e uma reserva para a transcrição

- **Data:** 28/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 28/12/2026: A, B e C sim; D fica para depois)
- **Tarefa:** pedido do Sandro no teste do marco do M12, depois da conta de reserva das vozes (decisão 0141, item G)

## Contexto

Na tela **Agentes › Contas de IA**, cada conta guarda, dentro dela, para que serve: a transcrição de áudio, a voz das
respostas em áudio e a voz em tempo real com o coordenador. Para saber quem faz o quê, é preciso abrir conta por conta.
O Sandro perguntou se não seria melhor organizar a tela pelas funcionalidades.

Ele perguntou também se a transcrição tem principal e reserva, como as vozes. Não tem: é uma conta só (compatível com
OpenAI, por chave de API). Se ela falhar, o áudio do cliente vai para uma pessoa da equipe, com aviso, e o agente não
responde aquele áudio.

Os modelos dos agentes já têm principal e reserva, escolhidos na página de cada agente. Isso não muda.

## Decisão

### 1. A tela ganha "Para que serve cada conta"

No topo de **Agentes › Contas de IA**, um quadro com uma linha por funcionalidade:

| Funcionalidade | Principal | Reserva |
| --- | --- | --- |
| Transcrição de áudio | conta e modelo, ou "Nenhuma" | conta e modelo, ou "Nenhuma" |
| Voz nas respostas em áudio | conta e modelo, ou "Nenhuma" | conta e modelo, ou "Nenhuma" |
| Voz em tempo real com o coordenador | conta e modelo, ou "Nenhuma" | conta e modelo, ou "Nenhuma" |

- Em cada lugar, **"Escolher"** abre um formulário curto: a conta (só as que servem para aquela funcionalidade), o
  modelo (já preenchido com o sugerido para o provedor) e o preço por minuto (vazio: o de referência). **"Tirar"**
  deixa o lugar vazio.
- Uma linha sem principal diz o que acontece sem ela: o áudio vai para uma pessoa, a resposta sai por escrito, a
  conversa com o coordenador é por escrito.
- Só quem edita as contas de IA escolhe; quem só vê, vê o quadro sem os botões.
- As rotas são as que já existem (`/ia/contas/:id/transcricao`, `/voz` e `/tempo-real`, com `reserva`): o quadro só
  as reúne num lugar.

### 2. Embaixo, as conexões

A lista de contas continua embaixo, com o título **"Conexões"**: a chave, a situação, o teto e os modelos liberados.
Dentro de cada conta, os três quadros de transcrição e voz saem e dão lugar a uma linha **"Usada em"** (por exemplo:
"Voz em tempo real (reserva), Transcrição de áudio (principal)"), com um link para o quadro de cima. No cartão fechado
continuam as etiquetas de hoje, mais a da transcrição.

### 3. A transcrição ganha uma reserva

Igual às vozes (decisão 0141, item G):

- A reserva é outra conta compatível com OpenAI, por chave de API.
- **Quando troca:** só na falha do provedor ao transcrever (fora do ar, chave recusada, erro 5xx). Não troca por
  teto: a principal no teto segue como hoje (o áudio vai para uma pessoa). O teto da reserva vale para ela.
- O custo entra na conta que transcreveu de verdade.
- Quando a reserva entra, os administradores recebem o aviso de sempre (no máximo um por dia por conta principal), com
  o motivo. O nome do aviso passa a ser "A conta principal de uma IA falhou e a reserva entrou", porque vale para as
  três funcionalidades.
- **Banco:** a coluna `transcricao_reserva` em `contas_de_ia` e o índice único passa a ser um por empresa e por papel,
  como nas vozes. Migração com volta e compatível com a versão anterior da API.

## Perguntas para o Sandro

- **A.** O quadro "Para que serve cada conta" no topo e as conexões embaixo, como no item 1 e 2? **Recomendo sim.**
- **B.** Tirar os três quadros de transcrição e voz de dentro de cada conta, com a linha "Usada em" no lugar? Assim a
  escolha fica num lugar só e não há dois caminhos para a mesma coisa. **Recomendo sim.**
- **C.** A reserva da transcrição como no item 3? **Recomendo sim.**
- **D.** A transcrição continua só com contas compatíveis com OpenAI? A ElevenLabs e o Google também transcrevem, mas
  isso é um provedor novo na transcrição, com custo e teste próprios. **Recomendo deixar para depois**, como tarefa
  separada, se você quiser.

## Consequências

- A pessoa vê numa tela só quem faz cada coisa e o que acontece quando falta alguém.
- A transcrição deixa de depender de uma conta só.
- Os testes de tela de Contas de IA mudam de lugar (o quadro de cima), e os testes do núcleo da transcrição ganham os
  casos da reserva.
