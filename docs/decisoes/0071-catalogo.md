# 0071 Catálogo de produtos e serviços

- **Data:** 02/12/2026
- **Situação:** proposta (spec do M9 aprovada pelo Sandro em 02/12/2026; contratos e esta nota esperam o "aprovado" dele)
- **Tarefa:** M9-03, cartão #290

## Contexto

O SDR (M9-06), as propostas (M9-08), o financeiro (M10) e os funis precisam de uma base única de produtos, serviços
e preços. O plano põe o catálogo no núcleo, como os contatos, porque vários módulos dependem dele.

## Decisão

1. **Itens:** produto ou serviço, com nome, descrição, código (SKU, opcional e único na empresa, entre itens e
   pacotes), unidade (unidade, hora, dia, mês, ano ou projeto), preço em **centavos** (inteiro, até R$ 1 bilhão),
   moeda (BRL, USD ou EUR; padrão BRL), recorrência (avulso, mensal ou anual; padrão avulso), situação e etiquetas
   (as mesmas etiquetas das tarefas e dos contatos, até 20).
2. **Pacotes:** juntam itens ativos da mesma moeda do pacote (até 50, sem repetir, quantidade com até 2 casas, como
   1,5 hora), com preço próprio. A tela e os agentes veem também a soma dos itens, para comparar.
3. **Nada é apagado de vez:** item e pacote são **arquivados** (somem das escolhas e da busca de quem vende, e
   continuam nas propostas antigas). Arquivar um item que está num pacote ativo é recusado com o nome do pacote.
4. **Preço guardado na proposta:** o catálogo é a referência do momento; a proposta (M9-08) copia o preço quando é
   montada, então mudar o catálogo não muda proposta enviada.
5. **Permissões (módulo novo `catalogo`):** ver, todos da empresa; criar e editar (inclui arquivar), o administrador
   e quem ele liberar. Não há ação de apagar.
6. **Ferramentas dos agentes (regra 12):** `procurar_no_catalogo` e `ver_item_do_catalogo` executam; o agente de
   atendimento dos canais também pode usá-las (para responder preço com o catálogo, nunca inventando).
   `criar_item_do_catalogo` e `atualizar_item_do_catalogo` existem, mas **pedem aprovação por padrão**, para
   internos e externos, porque preço é sensível. **Muda a spec**, que falava em "só leitura para os agentes"; a
   regra 12 do repositório pede ferramentas de leitura e de ação em todo módulo novo, e a aprovação mantém uma
   pessoa decidindo. Pacotes, por enquanto, só pela tela.
7. **Busca e API:** itens e pacotes entram na busca (Ctrl+K) para quem vê o catálogo; a API pública ganha o módulo
   `catalogo` (ler e escrever, com o alcance da pessoa da chave), com listar, ver, cadastrar e mudar item.
8. **Auditoria:** `catalogo.criou`, `catalogo.mudou` (com os campos e, para o preço, o antes e o depois) e
   `catalogo.arquivou`.

## Contratos

`contratos/src/catalogo/catalogo.ts`: `TIPOS_DE_ITEM`, `UNIDADES_DO_CATALOGO`, `RECORRENCIAS_DO_CATALOGO`, `MOEDAS`,
`ItemDoCatalogo`, `PedidoDeItemDoCatalogo`, `PedidoDeMudarItemDoCatalogo`, `PacoteDoCatalogo`, `PedidoDePacote`,
`PedidoDeMudarPacote`, `FiltroDoCatalogo`, `ResumoDoCatalogo` e `precoParaMostrar`. As quatro ferramentas em
`agentes/internos.ts` e `mcp/ferramentas.ts`, e as regras em `agentes/regras.ts`.

## O que fica de fora

- Estoque, fornecedores e nota fiscal por item (módulo de estoque, depois).
- Preço por tabela ou por cliente, e desconto no catálogo (o desconto entra na proposta e no agente de negociação).
- Imagens do item (a biblioteca de mídias da M9-05 liga as fotos aos itens).
