# 0148 A galeria do coordenador passa a ter só rostos futuristas, em cor e luz

- **Data:** 29/12/2026
- **Situação:** proposta (pedidos do Sandro em 29/12/2026; vale com o "pode" dele no PR)
- **Muda:** a galeria da [0136](0136-rosto-animado-do-mago.md) (o resto dela continua valendo)

## Contexto

O Sandro pediu desenhos melhores para o rosto que se mexe enquanto o coordenador fala, mandou duas imagens de
referência (um mago geométrico roxo, com um anel e uma esfera de luz, e uma rede de pontos ligados por linhas) e pediu
mais alguns, mais futuristas e tecnológicos. Ao ver os novos ao lado dos 12 de pontos, decidiu ficar só com os novos.

## Decisão

1. **A galeria tem oito rostos,** com motor próprio (`telas/src/componentes/rostos-de-luz.ts`): Mago neon (a primeira
   imagem), Rede neural (a segunda), Holograma, Androide, Aurora, Anéis, Circuito e Galáxia. São desenhados por código,
   em vetor, sem arquivo de imagem.
2. **Os 12 rostos de pontos saem** da galeria, do contrato e do código. O padrão passa a ser o **Mago neon**.
3. **Quem usava um antigo** passa ao Mago neon (a empresa) ou ao padrão da empresa (a pessoa). Quem desligou o rosto
   continua com ele desligado.
4. **Cada rosto reage ao que acontece:** ouvindo segue o microfone, pensando tem um movimento próprio (o cometa, o
   radar, os impulsos na rede) e falando segue o volume da voz. A passagem de um estado para o outro é suave.
5. **O mago da marca não muda:** no menu, na entrada e nos ícones do app ele continua em pontos, na cor da tinta
   (`desenho-do-mago.ts`, agora só dele).
6. **Tema claro:** os rostos feitos só de luz ganham um disco escuro atrás.
7. **Continua valendo da 0136:** tudo no aparelho, sem IA, sem servidor e sem custo; 30 quadros por segundo (15 em
   aparelho fraco, com menos linhas e pontos); para fora da tela e com a aba escondida; parado com "reduzir
   movimento"; só na conversa com o coordenador; e a pessoa pode desligar.

## Banco e contrato

A migração `0146_rostos-futuristas.sql` troca as escolhas antigas, muda o padrão da coluna e põe os oito nomes nas duas
listas. A checagem ainda aceita os 12 antigos, para a versão anterior da API funcionar durante a publicação (decisão
0044); o núcleo novo os lê como o padrão. Na volta, a empresa fica com o mago e a pessoa, com o padrão da empresa: a
escolha antiga de cada um não volta.

## O que ficou de fora

- Imagem ou vídeo gerado por IA como rosto: não acompanha a voz ao vivo e pesa no aparelho.
- WebGL ou uma biblioteca 3D: o canvas comum dá conta, sem dependência nova.
- O mago da marca no tema claro: na versão publicada ele sai em negativo (a publicação encurta `#ffffff` para `#fff`, e
  a conferência antiga do tema não reconhece). A correção muda a aparência dele na entrada, e espera a escolha do
  Sandro.
