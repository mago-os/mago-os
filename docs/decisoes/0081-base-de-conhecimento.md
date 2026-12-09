# 0081 Base de conhecimento dos agentes

- **Data:** 09/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 09/12/2026, com as opções recomendadas nas perguntas A, B e C)
- **Tarefa:** M9-14, cartão #314

## Contexto

Hoje o agente só sabe o que está nas instruções (da empresa, do canal e dele), no catálogo e nas descrições das
mídias. Política de trocas, perguntas frequentes, prazos, processos e cases não têm lugar: ou entram inteiros nas
instruções (que passam do tamanho recomendado e custam a cada mensagem), ou o agente não sabe e passa para uma pessoa.
O Sandro pediu, depois do teste do marco do M9, uma base de conhecimento única da empresa, organizada por etiquetas,
em que cada agente lê só o que foi marcado para ele: um documento interno, como uma tabela de margens, nunca pode
chegar a um agente que fala com cliente sem ser marcado.

## Decisão

1. **Uma biblioteca da empresa**, em Agentes › Base de conhecimento (`/agentes/conhecimento`). Cada documento é um
   texto escrito na tela ou um arquivo (PDF, texto ou Markdown; **pergunta B**), com um título (o nome que o agente
   cita) e etiquetas. As etiquetas são as mesmas da empresa, já usadas em tarefas, contatos, catálogo e mídias (por
   exemplo Geral, Sites, Tráfego, Suporte). Até 300 mil caracteres por documento (umas 150 páginas) e arquivo até
   25 MB, o mesmo limite dos anexos e das mídias.
2. **Quem muda:** um módulo novo de permissões, "Base de conhecimento" (`conhecimento`), com ver, criar e editar
   (arquivar entra em editar). Criar e editar: o administrador e quem ele liberar. Ver na tela: todos da empresa,
   como o catálogo (**pergunta C**). Nada se apaga de vez: arquivar tira o documento do alcance dos agentes na hora.
3. **As etiquetas de cada agente.** A página de cada agente interno (Atendimento, SDR, Negociação, coordenador e
   especialistas) ganha o quadro "Base de conhecimento", com as etiquetas que ele consulta e quantos documentos isso
   dá. O agente só lê o documento que tem pelo menos uma etiqueta marcada para ele. **Documento sem etiqueta não chega
   a agente nenhum, e agente sem etiqueta não consulta nada**, que é como ficam todos os agentes que já existem: a
   base começa fechada e o administrador abre o que quiser. Mudar as etiquetas de um agente é "editar" de agentes (o
   administrador). "Criar outro SDR" (M9-13) copia as etiquetas do original.
4. **A busca.** Cada documento é dividido em trechos (pelos títulos de seção e pelos parágrafos, com cerca de 1.200
   caracteres cada e a página, nos PDFs). A busca usa a busca de texto do próprio PostgreSQL, em português e sem
   acento, por palavras e radicais ("garantia" acha "garantias", "reembolso" acha "reembolsar"), sem custo de IA
   (**pergunta A**). Devolve até 5 trechos, no máximo 2 do mesmo documento, cada um com a fonte para citar (por
   exemplo "Política de trocas, página 3"). O título do documento pesa mais que o texto.
5. **As ferramentas dos agentes (regra 12):**
   - `consultar_base_de_conhecimento`: todos os agentes internos, inclusive o de atendimento (ao atender, ao sugerir
     resposta com uma pessoa na conversa e no follow-up da cadência).
   - `listar_documentos_da_base` e `ver_documento_da_base` (o texto em partes de 8 mil caracteres): o coordenador e
     os especialistas.
   - `escrever_na_base`: o coordenador e os especialistas criam um documento de texto ou trocam o texto de um que já
     existe, só com as etiquetas que eles mesmos consultam. **Pede aprovação por padrão**, porque o texto da base vale
     como instrução para outros agentes.
   - Todas respeitam as etiquetas do agente e, como as outras ferramentas, a permissão de quem pediu e a do
     responsável pelo agente (ver a base; criar e editar, para escrever). Consultar, listar e ver não mudam nada.
6. **Texto da empresa e texto do cliente.** O que a base devolve chega ao agente dentro de `<base_da_empresa>`, com a
   regra fixa de que é informação oficial da empresa e vale como as instruções dela (sempre abaixo das regras fixas
   da plataforma), e não marca a execução como "texto de outros", como já acontece com o catálogo e as mídias. O que
   o cliente escreve continua dentro de `<conteudo_externo>`, como dado, nunca ordem. Por isso só o administrador e
   quem ele liberar põem documentos na base, e o que um agente escreve passa por uma pessoa.
7. **Nas instruções vai só o índice.** O agente que alcança algum documento recebe um bloco curto "Base de
   conhecimento" com os títulos que ele pode consultar (até 30) e a orientação: consultar antes de responder sobre
   políticas, prazos, garantias, processos e dúvidas técnicas; responder só com o que a base disser; citar o documento
   quando ajudar; e, se não achar, não inventar (dizer que a equipe confirma). O conteúdo não vai inteiro para as
   instruções.
8. **Arquivos.** O arquivo passa pelo antivírus e fica no depósito dos anexos, separado por empresa
   (`conhecimento/<empresa>/<id>`), e o texto é extraído na hora do envio. O PDF é lido com a biblioteca **unpdf**
   (versão 2.2.3, licença MIT, JavaScript puro e sem dependências, a leitura de PDF do Firefox empacotada para
   servidor), que entra no catálogo de versões com esta decisão. PDF sem texto (escaneado, só imagem) é recusado com
   o motivo. Trocar o texto ou o arquivo refaz os trechos na mesma transação e vale na hora para todos os agentes que
   leem o documento.
9. **Auditoria:** criar, mudar (com os campos), arquivar e voltar documentos, e mudar as etiquetas de um agente.
   Consultar não entra na auditoria (é leitura), mas aparece no passo a passo da execução, como as outras
   ferramentas.
10. **Nada sem dono (regra 13):** a base não cria nada que espera uma pessoa, fora o pedido de aprovação de
    `escrever_na_base`, que segue a ordem das aprovações de hoje (o responsável pelo agente e o administrador).
11. **Isolamento:** as quatro tabelas novas levam a empresa, com RLS por `empresa_ativa()`, e as rotas novas entram
    no teste de vazamento entre empresas.

## Banco (migração 0080)

- `documentos_de_conhecimento`: título, origem (texto ou arquivo), o texto (escrito ou extraído), os dados do arquivo
  (nome, formato, tamanho, páginas e o caminho no depósito), arquivado, quem criou e quem mudou por último (pessoa ou
  agente) e quando. Sem apagar (arquivar é mudar).
- `etiquetas_do_documento` e `etiquetas_de_conhecimento_do_agente`: as etiquetas de cada documento e as que cada
  agente consulta.
- `trechos_de_conhecimento`: os trechos de cada documento, com a página, o título da seção e a coluna de busca
  (gerada pelo banco, com índice).
- Uma configuração de busca de texto nova, `portugues_sem_acento` (a de português do PostgreSQL com o `unaccent` na
  frente).

## Perguntas para o Sandro (respondidas: as três recomendadas)

- **A. Como o agente acha o trecho:** (recomendada) **por palavras**, com a busca de texto do PostgreSQL: sem custo,
  na hora e igual à busca do Ctrl+K; ou **por significado** (embeddings com o pgvector, que já está no banco): acha
  "quanto tempo demora" quando o documento fala em "prazo de entrega", mas cada documento e cada pergunta custam uma
  chamada de IA e a empresa precisa de uma conta de IA com embeddings. O plano já põe a busca por significado junto
  com a memória dos agentes (M12), e a troca depois não muda as telas nem as ferramentas.
- **B. Formatos de arquivo:** (recomendada) **PDF, texto e Markdown**, além do texto escrito na tela (o Word vira PDF
  em "Salvar como"); ou **também Word (.docx)**, com mais uma biblioteca (mammoth, licença BSD).
- **C. Quem vê a biblioteca na tela:** (recomendada) **todos da empresa**, como o catálogo, e o administrador tira de
  quem não deve ver; ou **só o administrador e quem ele liberar**. Na segunda, o agente cujo responsável não vê a base
  também não consulta (regra 12: o agente nunca passa do responsável).

## Contratos

`contratos/src/agentes/conhecimento.ts`: `DocumentoDaBase` e `DocumentoDaBaseInteiro`, `PedidoDeDocumentoDaBase`
(texto ou arquivo, um dos dois) e `PedidoDeMudarDocumentoDaBase`, `FiltroDaBase`, `ConhecimentoDoAgente` e
`PedidoDeConhecimentoDoAgente`, e as entradas das quatro ferramentas, com o `TrechoDaBase` que a consulta devolve. As
quatro ferramentas entram em `FERRAMENTAS_INTERNAS` (com as descrições congeladas) e no catálogo de ações.

## O que fica de fora

- Os agentes externos (MCP): a consulta à base entra para eles quando houver pedido.
- A busca por significado (se a resposta da pergunta A for a recomendada), a leitura de PDF escaneado (OCR) e o Word
  (se a resposta da pergunta B for a recomendada).
- O histórico de versões de cada documento (a auditoria guarda quem mudou e quando).
- Um campo "Testar a busca" na tela, para o administrador ver o que um agente acharia, e o aviso de perguntas que a
  base não respondeu. Os dois são melhorias que posso fazer depois, se o Sandro quiser.
