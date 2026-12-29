# 0136 Rosto animado do mago e a galeria de personagens

- **Data:** 20/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 20/12/2026, com as opções recomendadas nas perguntas A a G)
- **Tarefa:** M12-18
- **Mudou em 29/12/2026:** a galeria, pela decisão [0148](0148-rostos-futuristas.md)

## Contexto

A spec do M12 pede um rosto de pontos (cerca de 2.000 pontos, 30 quadros por segundo, desenhado no navegador, sem IA
nem servidor) com os estados parado, ouvindo (reage ao volume), pensando e falando (a boca acompanha o áudio); pausa
fora da tela e menos movimento em aparelho fraco ou com "reduzir movimento"; uma galeria pronta (o mago e mais 11
personagens no mesmo estilo), com o padrão da empresa, a escolha de cada pessoa e a opção de desligar; e que ele
apareça só na conversa falada e no chat com o coordenador.

## O que encontrei no código (20/12/2026)

- O mago em meio-tom já existe (`telas/src/componentes/desenho-do-mago.ts` e `Mago.tsx`, desde o M0-06): os quatro
  estados, 30 quadros por segundo, pausa fora da tela e parado com "reduzir movimento". Mas o "ouvindo" e o "falando"
  são uma animação fixa: não ouvem o volume nem acompanham a voz.
- Na conversa, ele aparece pequeno (32 px) no cabeçalho do chat. A conversa falada (M12-15) e a voz em tempo real
  (M12-16) não mostram rosto.
- A voz do aparelho (`speechSynthesis`) não entrega o áudio para medir; entrega só o começo de cada palavra. A voz em
  tempo real entrega o áudio (a trilha da OpenAI, e o áudio que tocamos da ElevenLabs e do Google).
- As configurações e as preferências de voz já têm tabela (`configuracoes_de_voz` e `preferencias_de_voz`, migração 0135).

## Decisão proposta

### A. Um motor só, o do mago, com personagens como desenhos
Cada personagem é uma função de sombra (como a do mago), com as mesmas marcas de olho, boca e contorno. O motor de
pontos, os estados e a pausa ficam iguais para todos. Nada vem de fora: tudo é código no navegador, sem custo.

### B. O rosto ouve e fala de verdade
- **Ouvindo:** o brilho segue o volume do microfone. Na voz em tempo real, mede o áudio que já vai para o provedor. Na
  voz do aparelho, o reconhecimento não entrega o áudio, então o rosto usa o "começou e parou de falar" do navegador e
  a animação de hoje, sem abrir o microfone uma segunda vez (no iPhone isso derruba o reconhecimento).
- **Falando:** na voz em tempo real, a boca segue o volume do áudio que toca. Na voz do aparelho, a boca abre a cada
  palavra que o navegador anuncia.
- **Pensando:** enquanto o coordenador trabalha no pedido.

### C. Onde aparece
- **Conversa falada:** um rosto grande (cerca de 160 px, 2.000 pontos) acima da faixa, com o estado da voz.
- **Chat com o coordenador:** o rosto pequeno do cabeçalho passa a usar o personagem escolhido.
- **Nunca** nas telas de trabalho. O ícone do app, o menu e a tela de entrada continuam com o mago.

### D. A galeria
O mago (padrão) e os outros 11 do plano: robô, coruja, gato, cachorro, leão, senhor de idade, mulher, homem,
alienígena, esfera e onda. As figuras de pessoa ficam estilizadas (contorno, olhos e boca em pontos), sem imitar
ninguém.

### E. Quem escolhe
- **Agentes › Voz** ganha a parte "Rosto": o personagem padrão da empresa, se cada pessoa pode escolher (sim por padrão)
  e uma amostra de cada personagem.
- **Perfil**, no cartão "Voz na conversa": a pessoa escolhe o personagem (se puder) ou "Desligado, só o ícone".
- Guardado nas tabelas que já existem (`configuracoes_de_voz` e `preferencias_de_voz`), com uma migração pequena.

### F. Desempenho
Pausa com a tela escondida ou fora da vista (já existe). Com "reduzir movimento", fica parado. Em aparelho fraco (4
núcleos ou menos, ou pouca memória), cai para 15 quadros por segundo e menos pontos.

### G. Fora desta tarefa
- **Personagem por descrição ou imagem própria:** M14, com o kit de marca (decisão H da spec).
- **A conversa falada ligada ao mudar de tela** (ficou da M12-17): pede tirar a conversa falada da tela Conversa e
  vale uma tarefa própria. Recomendo deixar para depois.

### Testes
O motor de cada personagem (desenha pontos e muda nos quatro estados), a boca seguindo o volume, a pausa fora da tela,
o "reduzir movimento", a escolha na empresa e na pessoa, o "Desligado" e o rosto ausente nas telas de trabalho.

## Ajustes feitos na codificação (20/12/2026)

- **Onde ficou a escolha:** no cartão "Rosto da conversa" de Agentes › Voz (o padrão e se a pessoa escolhe) e no cartão
  "Voz na conversa" do Perfil (o da empresa, escolher o meu, ou desligado). Sem poder escolher, vale o padrão da
  empresa; o "desligado" a pessoa sempre pode.
- **Os pontos:** de 1.300 a 3.500 por personagem no tamanho grande (160 px), conforme o desenho; em aparelho fraco, o
  passo dos pontos aumenta e o desenho cai para 15 quadros por segundo. O cachorro, o senhor e o robô são desenhados um
  pouco maiores, para todos ocuparem o quadro por igual.
- **O volume:** um medidor só (`nivel-da-voz.ts`) recebe o microfone e o áudio que toca na voz em tempo real, e os
  pulsos das palavras na voz do aparelho. O ícone do app, o menu e a tela de entrada continuam com o mago parado.
