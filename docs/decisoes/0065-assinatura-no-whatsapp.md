# 0065 Assinatura das mensagens no WhatsApp

- **Data:** 01/12/2026
- **Situação:** aceita (escolhida pelo Sandro no chat em 01/12/2026: "Sim, antes de fechar o M8")
- **Tarefa:** ajuste do M8 (conversas), na sequência da [decisão 0063](0063-nomes-no-balao.md)

## Contexto

No balão do site, cada mensagem da empresa mostra o nome de quem escreveu, configurável por canal (decisão 0063). No WhatsApp isso não existe: todas as mensagens saem do número da empresa, e o cliente só vê o nome e a foto do perfil do número (definidos no próprio WhatsApp para a Evolution; no perfil do número na Meta para o oficial). O Mago OS mandava o texto como foi escrito, e o agente se apresentava com o nome dele em Agentes. O Sandro quis o mesmo controle no WhatsApp.

## Decisão

Em cada número de WhatsApp, a tela Canais ganha o bloco "Assinatura nas mensagens", guardado em `canais_de_contato.assinatura_no_whatsapp` (contrato `AssinaturaNoWhatsapp`):

1. **Nome do agente:** vazio usa o nome do agente. É também o nome com que o agente se apresenta nas conversas deste número.
2. **Assinar as mensagens do agente:** desligado por padrão. Ligado, o texto começa com o nome em negrito, com a marca de IA opcional e editável: `*Mago (IA):* Boa noite!`. A tela lembra que, em alguns países, a lei exige avisar o cliente.
3. **Assinatura da equipe:** sem assinatura (padrão), primeiro nome (`*Sandro:*`), primeiro nome e empresa (`*Sandro, da 4xpert:*`) ou um nome fixo.
4. **Mensagens automáticas** (fora do horário, passagem para uma pessoa): vazio, sem assinatura; com um nome, `*4xpert:*`.

- **Emoji opcional por origem** (ajuste de 01/12/2026, escolhido pelo Sandro): agente, equipe e automáticas podem ter um emoji antes do nome em negrito, por exemplo `🤖 *Mago (IA):* Boa noite!`. O WhatsApp não aceita cor no texto, e o emoji funciona em qualquer celular. Vazio, sem emoji. Aceita só emoji ou poucos símbolos (sem letras, números nem espaços, até 8 caracteres); sem assinatura, o emoji sozinho não entra. A etiqueta cinza (fonte de código) foi descartada porque aparece diferente em celulares mais antigos.
- O padrão não assina nada: os números que já existem continuam exatamente como antes.
- A assinatura entra só no envio (`enviarPendente`). O texto guardado e a caixa da equipe ficam como foram escritos, mostrando quem escreveu de verdade.
- Vale só para as conversas com clientes. Os avisos, as aprovações e o coordenador pelo número da equipe (M8-13) não levam assinatura.
- Texto com assinatura; foto e documento com legenda levam a assinatura na legenda (sem legenda, nada); mensagem de voz não leva (não tem texto).
- Mensagem mandada pelo próprio celular do número não passa pelo Mago OS e não leva assinatura.
- Na M8-10 (WhatsApp oficial), a mensagem livre leva a assinatura do mesmo jeito; os modelos aprovados pela Meta não, porque o texto deles é fixo.

## O que foi descartado

- Reaproveitar os "Nomes que o visitante vê" do balão: no WhatsApp o padrão precisa ser sem assinatura nenhuma (no balão, o padrão mostra o nome), e a equipe precisa da opção "sem assinatura".
- Assinatura no fim da mensagem: no começo, o cliente vê quem escreve antes de ler.
