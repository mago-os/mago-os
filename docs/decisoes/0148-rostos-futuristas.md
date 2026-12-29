# 0148 Rostos futuristas do coordenador, em cor e luz, e cor nos rostos de pontos

- **Data:** 29/12/2026
- **Situação:** proposta (pedido do Sandro em 29/12/2026; vale com o "pode" dele no PR)
- **Completa:** [0136](0136-rosto-animado-do-mago.md)

## Contexto

O Sandro pediu desenhos melhores para o rosto que se mexe enquanto o coordenador fala, mandou duas imagens de
referência (um mago geométrico roxo, com um anel e uma esfera de luz, e uma rede de pontos ligados por linhas) e pediu
mais alguns, mais futuristas e tecnológicos. O motor da decisão 0136 só desenhava pontos numa cor.

## Decisão

1. **Oito rostos novos, com motor próprio** (`telas/src/componentes/rostos-de-luz.ts`): Mago neon (a primeira imagem),
   Rede neural (a segunda), Holograma, Androide, Aurora, Anéis, Circuito e Galáxia. São desenhados por código, em
   vetor, sem arquivo de imagem.
2. **Cada um reage ao que acontece:** ouvindo segue o microfone, pensando tem um movimento próprio (o cometa, o radar,
   os impulsos na rede) e falando segue o volume da voz. A passagem de um estado para o outro é suave, sem saltos.
3. **Os 12 rostos de pontos ganham cor,** pontos mais finos, brilho nos olhos e um leve balanço da cabeça. A boca
   abre conforme o volume, sem tremer. A cabeça do alienígena, que era cortada reta em cima, ficou redonda.
4. **O mago da marca não muda:** no menu, na entrada e nos ícones do app ele continua na cor da tinta. A cor só existe
   quando a tela pede um personagem da galeria.
5. **Tema claro:** os rostos feitos só de luz ganham um disco escuro atrás; os de pontos usam a mesma cor mais funda.
6. **Continua valendo da 0136:** tudo no aparelho, sem IA, sem servidor e sem custo; 30 quadros por segundo (15 em
   aparelho fraco, com menos linhas e pontos); para fora da tela e com a aba escondida; parado com "reduzir
   movimento"; e só na conversa com o coordenador. O mago de pontos segue como padrão das empresas.

## Banco e contrato

A migração `0146_rostos-futuristas.sql` só aumenta a lista de nomes aceitos em `configuracoes_de_voz.personagem` e em
`preferencias_de_voz.rosto`. Na volta, quem usa um rosto novo passa ao mago (a empresa) ou ao da empresa (a pessoa).
No contrato, `PERSONAGENS_FUTURISTAS` entra em `PERSONAGENS`.

## O que ficou de fora

- Imagem ou vídeo gerado por IA como rosto: não acompanha a voz ao vivo e pesa no aparelho.
- WebGL ou uma biblioteca 3D: o canvas comum dá conta, sem dependência nova.
- O mago da marca no tema claro: na versão publicada ele sai em negativo (a publicação encurta `#ffffff` para `#fff`, e
  a conferência antiga do tema não reconhece). Nos rostos da galeria isto foi corrigido (`temaEhClaro`); no da marca, a
  correção muda a aparência dele na entrada e no menu, e espera a escolha do Sandro.
