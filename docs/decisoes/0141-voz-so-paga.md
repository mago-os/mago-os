# 0141 Voz só paga: sai a voz do aparelho, e sem voz paga a conversa é em texto

- **Data:** 27/12/2026
- **Situação:** proposta (espera o "aprovado" do Sandro, com as perguntas A a F)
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

### 5. A regra 14 muda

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

## Consequências

- Menos código no navegador (sai o reconhecimento de fala e a voz do navegador) e um teste de tela a menos para manter.
- Quem não tem a voz em tempo real liberada perde a conversa falada e passa a escrever.
- A voz da conversa tem sempre a mesma qualidade, a do provedor pago.
