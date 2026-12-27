# 0133 Conversa falada com o coordenador pelo aparelho

- **Data:** 19/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 19/12/2026, com as opções recomendadas nas perguntas A a G)
- **Tarefa:** M12-15
- **Mudou em 27/12/2026:** a voz do aparelho (o reconhecimento e a voz do navegador) saiu. Sem a voz em tempo real paga, a conversa com o coordenador fica em texto, e na falha ou no limite a conversa falada termina e segue por escrito. Ver a [decisão 0141](0141-voz-so-paga.md).

## Contexto

Hoje a pessoa escreve ao coordenador na tela Conversa (ou pelo Telegram e pelo WhatsApp), e a tela pergunta a cada 2
segundos se ele já respondeu. A spec do M12 (decisão E, aprovada em 17/12/2026) pede a conversa falada pelo próprio
aparelho, grátis e sempre disponível (opção 3 do plano), com:

- resposta falada, interrupção no meio da frase e a transcrição na tela;
- respostas longas, listas e tabelas resumidas na voz e mostradas na tela como cartão;
- as mesmas ferramentas e permissões do chat, com o trabalho demorado em segundo plano;
- confirmação falada, e também em cartão, para pagar, mandar algo para cliente ou apagar;
- o aviso no aparelho que não reconhece fala em português.

A voz em tempo real paga (opção 1) é a M12-16, e a navegação por voz é a M12-17.

## O que pesquisei (19/12/2026)

- **Reconhecimento de fala no navegador** (`SpeechRecognition`, ainda com o nome `webkitSpeechRecognition` no Chrome):
  funciona no Chrome e no Edge do computador, no Safari do Mac e do iPhone (desde o 14.5) e no Chrome do Android, com
  `lang = "pt-BR"`. O Firefox não tem. No Chrome, o áudio vai para o serviço de reconhecimento do Google; no Safari, para
  o da Apple; o Edge já reconhece no próprio aparelho. As fontes divergem sobre o suporte em cada celular, então o
  código pergunta ao navegador se existe e trata a falha.
- **Fala do aparelho** (`speechSynthesis`): existe em todos os navegadores atuais, com vozes em português do Brasil no
  Android, no iPhone, no Mac e no Windows. Ela pode ser parada no meio (`cancel()`).
- **Eco:** com o alto-falante ligado, o reconhecimento pode ouvir a própria fala do aparelho. O navegador não tira esse
  eco com segurança, então a interrupção por voz precisa conferir se o que ouviu não é a própria resposta.

## Decisão

1. **O botão e o modo falado (pergunta A):** um botão de microfone ao lado do campo da conversa, no computador e no
   celular. Tocar abre a "conversa falada": o aparelho ouve; quando a pessoa termina a frase, o texto reconhecido vai
   como uma mensagem comum da conversa (a mesma rota de hoje, com a marca `porVoz`), o coordenador responde, o aparelho
   fala a resposta e volta a ouvir. A transcrição do que a pessoa disse e a resposta ficam na tela, como no chat. Um
   botão "Encerrar" sempre à vista fecha o modo. Nenhum áudio vai ao servidor do Mago OS: só o texto reconhecido.
   - **Aviso na primeira vez:** "O reconhecimento usa o serviço do seu navegador (Google no Chrome, Apple no Safari).
     O áudio não passa pelo Mago OS." A pessoa aceita uma vez por aparelho.
2. **Interrupção (pergunta B):** enquanto o aparelho fala, ele continua ouvindo. Se ouvir pelo menos duas palavras que
   não estão no trecho que está falando, para a fala e trata o que ouviu como a próxima mensagem. Tocar na tela, no
   botão "Parar de falar" ou na própria resposta também para. Sem fone, quando o eco atrapalha, o toque sempre funciona.
3. **O que é falado e o que vai para a tela (pergunta C):** a mensagem com `porVoz` leva ao coordenador a instrução de
   responder curto, em até três frases faladas, e de pôr listas, tabelas e detalhes num bloco que vai para a tela. O
   aparelho fala só a parte em prosa, com as regras da resposta em áudio da M12-14: links, valores, números longos,
   listas e código não são falados, e a fala termina com "Os detalhes estão na tela." A regra passa para
   `@mago-os/contratos`, para a tela e o núcleo usarem a mesma. A resposta inteira aparece na tela como cartão.
4. **Ações e trabalho demorado (pergunta D):** o coordenador usa as mesmas ferramentas, regras e permissões do chat
   escrito; nada muda no que ele pode fazer. O trabalho demorado continua como hoje: ele cria a tarefa, passa ao
   especialista e responde na hora que começou. Quando a resposta de uma tarefa chega na conversa com o modo falado
   aberto, o aparelho fala "Chegou a resposta de [tarefa]" e o resumo dela.
5. **Confirmação falada (pergunta E):** na mensagem `porVoz`, as ferramentas que mexem com dinheiro (lançar, pagar,
   dar baixa, cobrar, aprovar reembolso), mandam algo para fora (mensagem, mídia, proposta ou resposta a um contato ou
   cliente) ou apagam e esquecem (como `esquecer`) não rodam na hora:
   - **o núcleo guarda a chamada exata** (a ferramenta e os parâmetros, com a conferência por hash, como nas
     aprovações), e o coordenador responde "Vou [resumo]. Confirma?";
   - **na tela,** um cartão com o resumo e os botões Confirmar e Cancelar;
   - **"sim", "confirmo" ou "pode" falado,** ou o botão, roda exatamente a chamada guardada, sem a IA gerar de novo:
     um erro de reconhecimento não muda o valor nem o destinatário. "Não", "cancela" ou qualquer outra mensagem cancela,
     e o cartão fica marcado "cancelada";
   - **depois de confirmada,** a ação ainda passa pelas regras do agente: se pede aprovação, vai para a aprovação como
     hoje. As ações de alto risco continuam só no app, como hoje (não são ferramentas).

   A lista fica no contrato (`FERRAMENTAS_QUE_CONFIRMAM_NA_VOZ`), e um teste barra ferramenta nova de dinheiro, de
   envio ou de apagar fora dela. No chat escrito nada muda.
6. **Sem reconhecimento em português (pergunta F):** no navegador sem `SpeechRecognition` (o Firefox, por exemplo) ou
   que recusa o português, o botão mostra "Este navegador não reconhece fala. Use o Chrome, o Edge ou o Safari." A
   oferta da voz em tempo real entra junto com ela, na M12-16. Sem permissão do microfone, o aviso explica como liberar.
7. **Idioma (pergunta G):** português do Brasil, com a voz pt-BR do aparelho (a primeira que ele tiver). O inglês fica
   para quando houver pedido.

## Banco (migração 0134)

- Tabela nova `confirmacoes_de_voz`: a empresa, a pessoa, a conversa, a execução, o agente, a ferramenta, os parâmetros
  (jsonb), a conferência (hash), o resumo, a situação (`pendente`, `confirmada`, `cancelada`, `falhou`) e o resultado.
  Com `empresa_id`, RLS com `empresa_ativa()` e a pessoa só vê as dela.
- `mensagens_de_conversa` ganha `por_voz boolean`, para o coordenador saber que a mensagem foi falada e para a
  auditoria.

## Fora desta tarefa

- A voz em tempo real paga (M12-16) e a navegação por voz (M12-17).
- O modo falado no Telegram e no WhatsApp (lá a pessoa já manda áudio, que é transcrito).
- Guardar o áudio da pessoa.

## Testes

- Teste de tela com o reconhecimento e a fala simulados (um `SpeechRecognition` e um `speechSynthesis` falsos no
  navegador do teste): pedido falado vira mensagem, a resposta é falada sem a lista, a interrupção para a fala, a
  confirmação falada roda a ação guardada e o "não" cancela; o navegador sem reconhecimento mostra o aviso.
- Testes do núcleo: a ferramenta da lista não roda com `porVoz` e guarda a chamada; "sim" roda exatamente a guardada;
  outra mensagem cancela; a outra pessoa e a outra empresa não confirmam; no chat escrito, nada muda.

## Perguntas para o Sandro

- **A.** O botão de microfone na conversa com o coordenador, com o modo falado e o aviso do serviço do navegador.
- **B.** A interrupção pela voz, conferindo o eco, e sempre pelo toque.
- **C.** Respostas curtas faladas e os detalhes na tela como cartão, com as regras da M12-14.
- **D.** As mesmas ferramentas e permissões do chat, e o aviso falado quando chega a resposta de uma tarefa.
- **E.** A confirmação falada para dinheiro, envio para fora e apagar, guardando a chamada exata.
- **F.** O aviso no navegador sem reconhecimento.
- **G.** Só português do Brasil por enquanto.

## Ajustes feitos na codificação (19/12/2026)

- **O "sim" e o "não" vão por uma rota própria** (`POST /conversas/:id/confirmacoes/:confirmacaoId`): a tela reconhece
  a resposta curta (`respostaDaConfirmacao`, no contrato) e manda a decisão, sem passar pelo modelo. O "Sim" ou o "Não"
  entram na conversa como mensagem falada, e o resultado ("Feito: ...", "Foi para a aprovação: ..." ou "Não deu
  certo: ...") como mensagem do sistema, que a tela fala. A ação guardada espera 10 minutos; depois, conta como
  cancelada.
- **O que a tela lê na confirmação é o resumo guardado pelo núcleo** (o mesmo das aprovações, montado dos parâmetros),
  seguido de "Confirma?", e não o texto do modelo: a pessoa ouve exatamente o que vai rodar.
- **Interrupção:** além de duas palavras novas, uma resposta curta inteira nova ("sim", "não", "para") também para a
  fala, para a pessoa responder antes de o aparelho terminar a pergunta.
- **Respostas de tarefas:** com a conversa falada ligada, a tela pergunta a cada 3 segundos e fala toda mensagem nova
  do agente ou do sistema (também a resposta de uma tarefa que termina depois), resumida pelas regras da M12-14.
- **As regras da fala passaram para `@mago-os/contratos`** (`conversas/fala.ts`, com o tipo `IdiomaDaFala`), usadas pelo
  núcleo (M12-14) e pela tela, com o fim "Os detalhes estão na tela." na conversa falada.
- **O botão vale em toda conversa da tela Conversa** (também a conversa direta com um especialista, para quem pode),
  com a mesma confirmação.
