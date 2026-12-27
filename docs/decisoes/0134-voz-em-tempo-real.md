# 0134 Voz em tempo real paga e quem pode usar

- **Data:** 19/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 19/12/2026, com OpenAI, ElevenLabs e Google em A e as opções recomendadas de B a G)
- **Tarefa:** M12-16
- **Mudou em 27/12/2026:** a voz do aparelho (o reconhecimento e a voz do navegador) saiu. Sem a voz em tempo real paga, a conversa com o coordenador fica em texto, e na falha ou no limite a conversa falada termina e segue por escrito. Ver a [decisão 0141](0141-voz-so-paga.md).

## Contexto

A M12-15 (decisão 0133) entregou a conversa falada pelo aparelho: o navegador reconhece a fala e fala a resposta,
grátis. Ela funciona, mas a voz do aparelho é robotizada, o reconhecimento erra mais em ambiente com barulho e o
Firefox não tem reconhecimento. A spec do M12 (decisão D, aprovada em 17/12/2026) pede a opção 1 do plano: um modelo de
voz em tempo real, pago pela conta da empresa, atrás de uma camada própria trocável, com:

- o coordenador continuando como o cérebro, com as ferramentas do núcleo;
- a conta de voz em Agentes › Contas de IA;
- em Configurações, o administrador escolhe quem pode usar (todos, por perfil ou por pessoa) e o limite mensal de gasto
  com voz, com o aviso aos 80% e a volta para a voz do aparelho no limite;
- cada pessoa escolhe a opção nas preferências ou num botão rápido na conversa.

A regra 14 já tem a exceção por escrito: a voz em tempo real pede uma chave de API, e sem ela a conversa usa a voz do
aparelho.

## O que pesquisei (19/12/2026, nas páginas oficiais)

- **OpenAI Realtime** (developers.openai.com): os modelos `gpt-realtime-2.1` (US$ 32 por milhão de tokens de áudio
  que entram e US$ 64 que saem) e `gpt-realtime-2.1-mini` (US$ 10 e US$ 20). O navegador conecta direto à OpenAI por
  WebRTC com uma **chave temporária** que o servidor cria em `POST /v1/realtime/client_secrets` (vale de 10 segundos a 2
  horas; a sessão continua depois). Ao criar a chave, o **servidor fixa** o modelo, as instruções, as ferramentas e a
  voz (marin, cedar, coral e outras): o navegador não consegue trocar isso. Também transcreve o que a pessoa fala.
  As ferramentas chegam ao navegador como eventos e a resposta volta por eles.
- **Google Gemini Live** (aistudio.google.com): `gemini-live-1`, com mais de 70 idiomas (a página não confirma o
  português do Brasil pelo nome), ferramentas e chaves temporárias; áudio a cerca de US$ 0,005 por minuto que entra e
  US$ 0,018 que sai. Hoje o Mago OS não tem conta do Google em Contas de IA.
- **ElevenLabs Agents** (elevenlabs.io): o servidor pede um código temporário
  (`GET /v1/convai/conversation/token`, com a chave) e o navegador conversa direto por WebRTC. Aceita ferramentas que
  rodam no navegador (o resultado volta ao agente) e troca, por conversa, as instruções, a primeira fala, o idioma e a
  voz, desde que essas trocas estejam ligadas no agente. Precisa de um "agente" criado na conta (pela API ou pela tela
  dela). Preço: **US$ 0,08 por minuto**, mais o modelo de texto que conversa, cobrado à parte; os planos incluem minutos
  (ex.: Creator, US$ 22 por mês, 275 minutos). A lista de idiomas diz "português", sem nomear o do Brasil.
- **Quanto custa por minuto de conversa:** os provedores cobram por token, não por minuto, e o custo cresce com a
  conversa (o contexto é reenviado). Estimativas de terceiros, que conferem com a tabela: US$ 0,02 a 0,05 por minuto no
  `gpt-realtime-2.1-mini` e US$ 0,06 a 0,11 no `gpt-realtime-2.1`.
- **O servidor não vê o áudio:** no WebRTC, o áudio vai do navegador direto à OpenAI. O gasto de verdade só aparece na
  fatura do provedor; o Mago OS mede pelo tempo de sessão aberta.

## Decisão proposta

### A. Os provedores: OpenAI Realtime, ElevenLabs Agents e Google Gemini Live

Uma conta "compatível com OpenAI" com chave de API, uma conta da ElevenLabs ou uma conta do Google ganha em Contas de IA o botão **"Usar
para a voz em tempo real"**, com o modelo (na OpenAI, padrão `gpt-realtime-2.1-mini`; na ElevenLabs, a voz da
biblioteca) e o preço por minuto. Uma conta por empresa, como a conta que fala e a de transcrição. Na ElevenLabs, ao
escolher a conta, o Mago OS cria pela chave o agente "Mago OS" na conta dela, com as trocas por conversa ligadas, e
guarda o id. Lá, as instruções vão do navegador, e não travadas pelo servidor como na OpenAI: o risco é pequeno, porque
as ferramentas só chamam as rotas do Mago OS, com as permissões da pessoa. (Ajuste pedido pelo Sandro em 19/12/2026:
a ElevenLabs entra junto.) A camada própria (`nucleo/src/voz-em-tempo-real/`) esconde o provedor: a tela só recebe a
chave temporária, o endereço e a lista de ferramentas, e o Gemini Live pode entrar depois como outro provedor sem mudar
a tela. **Google (pedido pelo Sandro em 19/12/2026):** entra em Contas de IA o provedor novo **"Google (Gemini)"**, só com
chave de API do Google AI Studio (os planos de assinatura do Google, como o Google AI Pro, não liberam a API para outros
sistemas, a mesma exceção da regra 14). Nesta tarefa ele serve só para a voz em tempo real (modelo padrão
`gemini-live-1`); usar o Gemini nos agentes fica para outra tarefa. O servidor cria a chave temporária
(`POST /v1beta/auth_tokens`) travando o modelo e a configuração, e o navegador conversa direto, com as mesmas três
ferramentas.

### B. O cérebro continua o coordenador

O modelo de voz não recebe as ferramentas do núcleo. Ele recebe **três ferramentas próprias**, fixadas pelo servidor
na chave temporária:

- `pedir_ao_coordenador(texto)`: manda o pedido da pessoa ao coordenador, como a mensagem falada da M12-15 (mesmas
  permissões, regras e confirmação falada). A tela espera a resposta e a devolve ao modelo de voz, que a fala.
- `confirmar_acao` e `cancelar_acao`: decidem a ação guardada da decisão 0133, pela mesma rota. O "sim" roda
  exatamente o que foi guardado.

As instruções do modelo de voz mandam: falar curto, em português do Brasil, e para qualquer pedido, consulta ou ação,
chamar `pedir_ao_coordenador` (enquanto espera, dizer "Um momento"); nunca inventar dados. Conversa social simples
("bom dia", "obrigado") ele responde sozinho. A transcrição do que a pessoa falou e do que o modelo falou fica na tela,
como mensagens da conversa (com a marca "falada"), e os detalhes continuam na tela como na M12-15.

**Por quê:** as regras, as permissões, a auditoria, a memória e a confirmação ficam num lugar só. O preço é a espera:
um pedido ao coordenador leva alguns segundos, como hoje no chat. **Alternativa** (não recomendo): dar as ferramentas
do núcleo direto ao modelo de voz, o que duplicaria as regras e passaria por fora do coordenador.

### C. O preço por minuto e como o gasto é medido

O gasto é medido pelo **tempo de sessão aberta**, a cada minuto: a tela avisa o servidor que a sessão continua, e o
servidor registra o minuto com o preço por minuto da conta (o do administrador ou o de referência). Preços de
referência: **US$ 0,05 por minuto** no `gpt-realtime-2.1-mini`, **US$ 0,15** no `gpt-realtime-2.1` (o alto das
estimativas, para o limite não estourar antes da fatura) **US$ 0,10** na ElevenLabs (os US$ 0,08 mais o modelo de
texto) e **US$ 0,03** no `gemini-live-1` (US$ 0,005 que entra e US$ 0,018 que sai, com folga). O minuto entra no gasto do mês da empresa, da conta e da
pessoa, no painel de Custos, como tipo "voz em tempo real". Sem o aviso por mais de 2 minutos, o servidor dá a sessão
por encerrada.

### D. Quem pode usar: em Configurações › Voz

O administrador escolhe as opções liberadas:

- **Voz do aparelho:** sempre liberada para todos (não dá para desligar: é grátis e é a volta).
- **Voz em tempo real:** ninguém (o padrão), todos, alguns perfis ou algumas pessoas.

Sem conta de voz em tempo real em Contas de IA, a opção aparece desligada, com o link para cadastrar.
**Recomendo:** começar em "ninguém", para nenhuma empresa ter gasto novo sem escolher.

### E. O limite mensal de gasto com voz

Em Configurações › Voz, o **limite mensal da voz em tempo real**, em dólares (vazio: sem limite próprio; o teto de IA
da empresa continua valendo). Aos 80%, um aviso no sino para os administradores (uma vez por mês). No limite, a chave
temporária não é mais criada, a sessão aberta termina no próximo minuto, e a tela volta para a voz do aparelho com o
aviso "O limite de voz em tempo real deste mês acabou. Continuando com a voz do aparelho". O mesmo vale para o teto da
empresa e da conta. **Recomendo:** sem limite próprio por padrão, com o campo bem à vista ao liberar.

### F. A escolha da pessoa

Em Perfil › Preferências, **"Voz na conversa": do aparelho ou em tempo real** (só aparece com a opção liberada para
ela). No painel da conversa falada, um botão rápido troca entre as duas. O padrão é "do aparelho". A primeira vez em
tempo real mostra o aviso: "Na voz em tempo real, o áudio vai direto do seu aparelho para o provedor de voz (OpenAI,
ElevenLabs ou Google), e o gasto entra na conta da empresa".

### G. Duração da sessão

Cada sessão dura no máximo **15 minutos**; depois, a tela pede uma chave nova e continua (a pessoa não percebe). Sem
fala por 2 minutos, a sessão fecha sozinha e volta a precisar do botão. A chave temporária vale 60 segundos (só para
conectar). **Recomendo:** esses valores, que limitam o gasto de uma sessão esquecida aberta a 2 minutos.

## O que muda

- **Banco (migração 0135):** em `contas_de_ia`, o modelo e o preço da voz em tempo real (com a regra de uma conta por
  empresa); a tabela `sessoes_de_voz` (pessoa, conta, modelo, início, último minuto, fim, minutos); as liberações e o
  limite em `configuracoes_de_voz` (por empresa) e a escolha de cada pessoa. Tudo com `empresa_id` e RLS.
- **Contratos:** os formatos de Configurações › Voz, da preferência, da sessão e das três ferramentas do modelo de voz.
- **Núcleo:** a camada `voz-em-tempo-real` (provedor OpenAI e o falso para os testes), as rotas para abrir, manter e
  fechar a sessão (conferindo a liberação, os limites e a conta), o registro do minuto no consumo, o aviso aos 80% e as
  ferramentas que reaproveitam as rotas da M12-15.
- **Telas:** Contas de IA (botão e modelo), Configurações › Voz, a preferência no Perfil, o botão rápido e o modo em
  tempo real na conversa falada (WebRTC), com a volta para o aparelho.
- **Testes:** com o provedor falso: liberação por perfil e por pessoa, o limite mensal, o aviso aos 80%, a volta para o
  aparelho, a sessão que cai sem aviso e a tela com o WebRTC simulado.

## Perguntas ao Sandro

- **A.** OpenAI, ElevenLabs e Google, este com o provedor novo "Google (Gemini)" por chave de API (pedidos pelo Sandro
  em 19/12/2026).
- **B.** O coordenador continua o cérebro, com o modelo de voz chamando `pedir_ao_coordenador`?
- **C.** Gasto medido pelo tempo de sessão, com referência de US$ 0,05 (mini) e US$ 0,15 (completo) por minuto?
- **D.** Começa liberada para ninguém, e o administrador escolhe todos, perfis ou pessoas?
- **E.** Sem limite próprio por padrão, aviso aos 80% para os administradores e volta para o aparelho no limite?
- **F.** Padrão "do aparelho", com a escolha no Perfil e o botão rápido na conversa?
- **G.** Sessão de até 15 minutos que renova sozinha, e fecha depois de 2 minutos sem fala?

## Ajustes feitos na codificação (19/12/2026)

- A tela de configuração ficou em **Agentes › Voz** (`/agentes/voz`), ao lado de Custos e Contas de IA, porque o Mago
  OS não tem uma página geral de Configurações. Quem vê e edita as contas de IA (o administrador, por padrão) vê e
  edita a voz.
- A escolha de cada pessoa ficou no cartão **Voz na conversa**, no Perfil. O botão rápido dentro da conversa entra com
  o modo em tempo real da conversa falada (PR 2).
- O consumo da voz em tempo real não tem agente: a migração liberou `consumo_de_ia` sem agente também para o tipo
  `voz_em_tempo_real`, com a pessoa que conversou em `pessoa_id`.
- A ElevenLabs guarda o agente criado na conta dela (`agente_no_provedor`); trocar o modelo apaga, e a próxima sessão
  cria outro.
- Avisos da tela em menos de 50 segundos não contam um minuto de novo.
- **A política de conteúdo da tela** (`connect-src`) passou a aceitar `https://api.openai.com`,
  `wss://api.elevenlabs.io` e `wss://generativelanguage.googleapis.com`, nos três lugares que o teste confere
  (`telas/cabecalhos-de-seguranca.ts` e os dois Caddy). Sem isso, o navegador barra a conexão direta com o provedor.
  Uma conta "compatível com OpenAI" com outro endereço não funciona na voz em tempo real pelo navegador.
- Na tela, o áudio da OpenAI vai por WebRTC; o da ElevenLabs e o do Google, por WebSocket, com o microfone em PCM de
  16 kHz e a fala tocada em fila (a interrupção para o que está tocando). Sem biblioteca nova.
- Quando a voz em tempo real não abre (sem conta, não liberada, limite, falha do provedor ou do microfone), a conversa
  liga a voz do aparelho e mostra o motivo. O botão rápido na faixa da conversa troca entre as duas vozes, com o aviso
  da primeira vez.
