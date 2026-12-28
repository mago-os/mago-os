# 0141 Voz só paga: sai a voz do aparelho, e sem voz paga a conversa é em texto

- **Data:** 27/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 27/12/2026, com "pode" para as perguntas A a G; A a F no PR #500 e o G, a conta de reserva, no PR seguinte, migração 0141)
- **Tarefa:** mudança pedida pelo Sandro no teste do marco do M12 (bloco 4), sobre a M12-15 (decisão 0133) e a M12-16
  (decisão 0134)

## Contexto

A conversa falada com o coordenador (M12-15) nasceu com a voz do aparelho: o reconhecimento de fala e a voz do próprio
navegador, grátis. A voz em tempo real paga (M12-16) veio por cima, e em qualquer falha ou no limite do mês a conversa
caía de volta para a voz do aparelho. A regra 14 do repositório registra isso como exceção: "a conversa falada usa a voz
do aparelho (grátis)".

No teste, o Sandro achou a qualidade da voz do aparelho muito ruim e pediu: "não quero que o sistema disponibilize a voz
grátis. Quero sempre usar vozes pagas e, quando não tiver nenhuma configurada, o sistema e os agentes respondem em
texto." A resposta em áudio no WhatsApp já é assim (sem conta que fala, sai por escrito, M12-14); a mudança é na
conversa com o coordenador.

## Decisão

### 1. A conversa falada só existe com a voz em tempo real paga

- O reconhecimento de fala e a voz do navegador saem do sistema (`ConversaFalada.tsx` e o caminho do aparelho em
  `Conversa.tsx`).
- O botão do microfone na conversa com o coordenador só aparece quando a voz em tempo real está liberada para a pessoa
  (conta de tempo real da empresa, pessoa liberada, dentro do limite).
- Sem isso, a conversa é em texto, e o microfone não aparece. Um aviso discreto explica por quê (o mesmo motivo que já
  existe: "A empresa ainda não tem uma conta de voz em tempo real", "A empresa não liberou a voz em tempo real para
  você", "O limite deste mês acabou").

### 2. Na falha ou no limite, a conversa volta para o texto

- Se a voz em tempo real não conectar, cair no meio ou bater o limite do mês, a conversa falada termina e a tela mostra
  o motivo exato (PR #499), terminando em "Continue por escrito." A conversa e o que foi dito ficam na tela.
- Nada passa para a voz do aparelho.

### 3. A preferência da pessoa vira "Só texto" ou "Voz em tempo real"

- No Perfil, o cartão "Voz na conversa" troca "Voz do aparelho (grátis)" por **"Só texto"**. "Voz em tempo real (paga
  pela empresa)" continua, com o aviso aceito na primeira vez.
- A preferência guardada `aparelho` passa a se chamar `texto` (migração com o caminho de volta). O padrão continua o
  texto até a pessoa escolher a voz. Na conversa, o botão rápido "Usar a voz do aparelho" sai.
- Em Agentes › Voz, "Ninguém (só a voz do aparelho)" vira **"Ninguém (só texto)"**.

### 4. O resto continua

- A resposta em áudio no WhatsApp (M12-14) e a transcrição dos áudios (M12-13) não mudam: já são pagas, e sem conta
  saem por escrito ou vão para uma pessoa.
- O rosto animado (M12-18) continua na voz em tempo real.
- O mesmo vale no computador e no celular.

### 5. Uma conta de reserva para cada voz

Pedido do Sandro na mesma conversa: hoje a empresa escolhe uma conta só para cada voz, sem reserva. Passa a poder
escolher uma segunda, como o modelo principal e o reserva dos agentes:

- **Voz em tempo real:** em Contas de IA, além de "Usar para a voz em tempo real", a opção **"Usar como reserva da voz
  em tempo real"** numa segunda conta (OpenAI, ElevenLabs ou Google).
- **Voz das respostas em áudio:** além de "Usar para falar", **"Usar como reserva para falar"** numa segunda conta
  (OpenAI ou ElevenLabs).
- **Quando troca:** só na falha do provedor ao abrir (fora do ar, chave recusada, plano que não deixa, erro 5xx). O
  servidor tenta a principal e, se ela falhar, a reserva, e a pessoa nem percebe. A falha que acontece no navegador
  depois de conectado (a ligação cai no meio) não troca: termina e segue em texto, com o motivo.
- **Não troca** por limite: o limite do mês da voz em tempo real é da empresa e vale para as duas contas juntas. O teto
  de cada conta continua valendo para ela.
- **A voz escolhida:** a voz de cada provedor é diferente. Se a voz do agente (ou a da voz em tempo real) não existir na
  reserva, vale a voz padrão da reserva.
- **Aviso:** quando a reserva entra porque a principal falhou, os administradores recebem um aviso (no máximo um por
  dia por conta), com o motivo. Ninguém fica sem saber que a principal está com problema.
- O custo de cada minuto entra na conta que falou de verdade.

### 6. A regra 14 muda

Na exceção da regra 14 (`AGENTS.md` e `CLAUDE.md`), "a conversa falada usa a voz do aparelho (grátis)" passa a ser "a
conversa com o coordenador fica em texto". As decisões 0133 e 0134 ganham a nota de que a voz do aparelho saiu.

## Perguntas para o Sandro

- **A.** Sem voz em tempo real, a conversa com o coordenador fica **só em texto**, sem microfone. Recomendo assim.
  (Alternativa: uma conversa falada "por turnos" com as contas pagas que já existem, a transcrição da OpenAI e a conta
  que fala, sem tempo real. É mais lenta e não deixa interromper.)
- **B.** Na falha ou no limite, a conversa falada termina e segue em texto, com o motivo na tela. Recomendo assim.
- **C.** No Perfil, as opções viram "Só texto" e "Voz em tempo real", e o padrão é "Só texto". Recomendo assim.
- **D.** A preferência guardada muda de `aparelho` para `texto` (contrato e migração). Recomendo assim, para o nome não
  enganar quem ler o código.
- **E.** O microfone só aparece para quem pode usar a voz em tempo real. Recomendo assim. (Alternativa: o microfone
  sempre aparece e, sem voz paga, explica por que não dá.)
- **F.** A regra 14 e as decisões 0133 e 0134 são atualizadas no mesmo PR. Recomendo assim.
- **G.** Uma conta de reserva para cada voz (a do tempo real e a das respostas em áudio), que entra sozinha só quando a
  principal falha ao abrir, com aviso aos administradores. Recomendo assim, e fazer numa segunda parte, depois de A a F,
  porque mexe no banco (a marca de reserva nas contas).

## Consequências

- Menos código no navegador (sai o reconhecimento de fala e a voz do navegador) e um teste de tela a menos para manter.
- Quem não tem a voz em tempo real liberada perde a conversa falada e passa a escrever.
- A voz da conversa tem sempre a mesma qualidade, a do provedor pago.

## Complemento de 28/12/2026: a reserva também entra quando o provedor recusa no navegador

No teste 4.20 do M12, a ElevenLabs aceitou abrir a sessão (o servidor recebeu o endereço) e fechou a conversa no
navegador no primeiro segundo, com o código 3000 ("agent not available"), porque a conta estava sem créditos. A reserva
não entrou, porque só era tentada quando o servidor não conseguia abrir. Aprovado pelo Sandro em 28/12/2026:

- Se o provedor fechar a conversa **antes da primeira fala** (da pessoa ou do agente), a tela encerra a sessão como
  falha e pede de novo, só com a reserva (`POST /voz/sessoes` com `{ reserva: { motivo } }`). Os administradores
  recebem o aviso de que a reserva entrou, com o motivo. Sem reserva, a resposta é 409 `SEM_RESERVA`, e a tela mostra o
  motivo da principal e segue por escrito.
- Depois da primeira fala, a queda continua sem trocar de conta.
- O código 3000 da ElevenLabs aparece em português: "A ElevenLabs recusou a conversa: os créditos da conta podem ter
  acabado. Confira o painel da ElevenLabs."

## Complemento de 28/12/2026: a conversa falada fecha com 1 minuto sem fala

A ElevenLabs puxa assunto a cada 30 segundos de silêncio (o máximo que ela aceita), e a instrução para falar uma vez só
não segurou o modelo: no teste 4.20 ele disse "Estou aqui quando precisar" quatro vezes antes dos 2 minutos. Aprovado pelo
Sandro em 28/12/2026: a conversa falada fecha com **1 minuto** sem fala da pessoa (era 2, item G da decisão 0134),
conferido a cada 5 segundos. A voz fala no máximo uma vez no silêncio, e gasta menos minutos.

## Complemento de 28/12/2026: o coordenador fala na língua de quem pergunta

Pedido do Sandro no fim do teste do M12:

- A voz em tempo real se apresenta como **o coordenador** ("Você é o coordenador do Mago OS"), e não como "a voz do
  coordenador". Se perguntarem quem ela é, diz que é o coordenador, sem falar em voz, modelo ou provedor.
- O coordenador e os agentes internos respondem **na língua da última mensagem da pessoa** (português do Brasil, se não
  der para saber), por escrito e na voz.
- **ElevenLabs:** o agente começa em português, aceita o inglês (`language_presets`) e troca sozinho pela ferramenta de
  sistema `language_detection`. O ajuste vai por PATCH a cada conversa, com o prompt inteiro (para não apagar as
  ferramentas); se a ElevenLabs recusar, a conversa abre com o agente como estava. A conversa não fixa mais a língua.
- **OpenAI:** a transcrição não fixa mais a língua.
- **Google:** sem mudança (`languageCode` pt-BR na fala); fica para quando houver necessidade.
- A fala curta escolhe o aviso "Os detalhes estão na tela." em português ou inglês pela língua da resposta.
- O atendimento aos clientes (WhatsApp, Telegram, e-mail) segue em português: a resposta na língua do cliente é uma
  decisão à parte.
