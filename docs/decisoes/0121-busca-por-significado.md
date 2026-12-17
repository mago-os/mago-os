# 0121 Busca por significado: vetores, busca híbrida, data e ligações

- **Data:** 17/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 17/12/2026, com as opções recomendadas nas perguntas A a E)
- **Tarefa:** M12-02, cartão #439

## Contexto

Hoje a base de conhecimento, a central de ajuda e a memória acham só por palavras (`tsvector` em português, sem
acento). Quem pergunta "quanto tempo demora?" não acha o trecho "o prazo de entrega é de 30 dias". A spec do M12
(decisão A, aprovada em 17/12/2026) escolheu um modelo aberto e pequeno no servidor, o multilingual-e5-small, grátis,
sem conta de IA e sem mandar texto para fora, com a camada trocável. Esta decisão diz onde ele roda, como os vetores
ficam no banco, como as duas buscas se juntam e como entram a data e as ligações (ideias do Hindsight, decisão I).

## Teste feito antes de propor (17/12/2026, no Mac)

Rodei o modelo com a biblioteca `@huggingface/transformers` 4.3.2 (ONNX, pesos de 8 bits, 1 linha de execução):

- "quanto tempo demora para ficar pronto?" achou "O prazo de entrega dos sites é de 30 dias úteis"; "posso pagar com
  cartão?" achou "Aceitamos pagamento por Pix e boleto"; a mesma pergunta em inglês achou o trecho em português.
- Carregar: meio segundo (com o modelo já no disco). Uma pergunta: cerca de 5 ms. 64 trechos de cem palavras: 0,4 s.
- O modelo ocupa 118 MB no disco; o processo ficou entre 460 e 650 MB de memória com ele carregado.
- Vetores de 384 números.

## Decisão

1. **Onde o modelo roda (pergunta A):** num serviço pequeno à parte, o `vetores`, da mesma imagem do Mago OS
   (`node nucleo/src/vetores/servidor.ts`), um por ambiente (teste e produção), só na rede interna dos containers,
   com limite de 768 MB e meia CPU. Motivo: a API hoje usa cerca de 150 MB de 768 MB; com o modelo dentro dela, cada
   publicação azul e verde carregaria o modelo duas vezes e a API correria risco de estourar a memória. À parte, o
   modelo carrega uma vez, a API fica igual e, se o serviço cair, a busca volta para a de palavras sem erro. A VPS02
   tem hoje 4,8 GB livres; os dois serviços somam no máximo 1,5 GB. O modelo vai dentro da imagem (montada no
   GitHub), sem baixar nada da internet na VPS. A imagem cresce cerca de 300 MB (biblioteca e modelo).
2. **A camada trocável:** a API fala com o serviço por uma interface só (`vetorizar(textos, tipo)`). Cada vetor
   guarda o nome do modelo; trocar de modelo um dia é refazer os vetores pela mesma rotina de fundo.
3. **Banco (pergunta B):** a extensão `vector` (pgvector, que já vem na imagem do banco da VPS02 e na local) e, nas
   tabelas que já existem, as colunas `vetor vector(384)` e `vetor_modelo`: `trechos_de_conhecimento`,
   `trechos_de_artigo` e `memorias`. Índice HNSW por distância de cosseno em cada uma. Nenhuma tabela nova e nenhuma
   regra de isolamento nova: as linhas continuam com a empresa e a mesma RLS.
4. **Fila de fundo:** a rotina do sistema pega até 64 linhas sem vetor (ou com modelo antigo) por minuto, em todas as
   empresas, e grava os vetores. Ao mudar um documento, os trechos são refeitos como hoje e só eles ficam sem vetor.
   O que já existe é processado assim, aos poucos, sem travar a VPS02 dividida.
5. **Busca híbrida (pergunta C):** as 20 melhores por palavras e as 20 melhores por significado, juntadas por RRF
   (cada resultado soma 1/(60 + posição) em cada lista). Sempre com o filtro da empresa e das permissões de quem
   pediu, nas duas listas. `procurar_na_central`, a busca da base de conhecimento e `buscar_memoria` passam a usar a
   híbrida sem mudar nome nem contrato. Se o serviço não responder em 2 segundos, vale só a de palavras e fica um
   registro no log.
6. **Busca por data (pergunta D):** sem IA, por regras: "em junho", "em junho de 2026", "em 2026", "ontem", "hoje",
   "semana passada", "mês passado", "nos últimos 30 dias", "de março a maio" e datas como 15/06. O período, no fuso da
   empresa, filtra a data da memória (quando foi dita). Sem período reconhecido, não filtra. Ajuste na codificação
   (17/12/2026): o período não filtra os documentos da base nem os artigos da central, porque uma política antiga
   continua valendo e sumiria da resposta; lá a pergunta segue pelo significado e pelas palavras.
7. **Ligações (pergunta E):** quando a memória achada é de um contato, a busca traz junto, numa lista curta à parte
   (até 5 itens), o que está ligado a ele pelo banco: a organização, os negócios e os chamados abertos e a última
   conversa. Quando é de uma organização, traz os contatos dela e os negócios e chamados abertos. Só o que quem pediu
   pode ver, sem IA e sem banco de grafo. A organização já é um contato no Mago OS (`contatos_em_organizacoes`), então
   "a Clínica Sorriso paga sempre no dia 10" já cabe na memória de contato, sem escopo novo. A busca pela organização
   traz também as memórias dos contatos dela.
8. **Testes:** os da spec ("quanto tempo demora" acha "prazo de entrega"; "em junho" só traz junho; a organização traz
   os negócios e chamados; um trecho de outra empresa nunca aparece; sem o serviço, cai para palavras sem erro). Nos
   testes automáticos o modelo de verdade roda uma vez (no GitHub, com o modelo guardado em cache); os outros usam um
   vetorizador falso, para não pesar.

## Perguntas para o Sandro (com a recomendação)

- **A. Onde roda o modelo:** recomendo o serviço à parte (item 1). A outra opção é dentro da API, subindo o limite
  dela para 1,25 GB: uma peça a menos, mas o dobro de memória em cada publicação e um risco maior de a API cair.
- **B. Banco:** recomendo as colunas nas três tabelas que já existem (item 3), sem tabela nova.
- **C. Busca híbrida:** recomendo RRF, 20 + 20, e cair para palavras em 2 segundos (item 5).
- **D. Data:** recomendo as regras do item 6 já no M12-02; datas mais soltas ("no começo do ano") ficam para quando
  aparecer a necessidade.
- **E. Ligações:** recomendo trazer as ligações numa lista à parte de até 5 itens (item 7). Isso acrescenta um campo
  opcional, `ligados`, na saída de `buscar_memoria` (contrato entre módulos); as entradas não mudam.

## Consequências

- A busca acha pelo sentido, inclusive entre português, inglês e espanhol, sem custo por uso e sem texto saindo do
  servidor.
- Um container a mais por ambiente para cuidar (saúde, publicação e limite), e a imagem fica maior.
- Na publicação, o serviço novo sobe antes da API; enquanto ele não estiver no ar, tudo continua pela busca de
  palavras.
