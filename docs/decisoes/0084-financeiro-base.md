# 0084 Financeiro: plano de contas, centros de custo e contas bancárias

- **Data:** 10/12/2026
- **Situação:** proposta, com as respostas A, B e C do Sandro (10/12/2026); falta o "pode" final
- **Tarefa:** M10-01, cartão #327

## Contexto

Primeira tarefa do M10 (spec `docs/spec/M10-financeiro.md`). Os lançamentos (M10-02), o fluxo de caixa (M10-03) e as
cobranças (M10-04 em diante) precisam de onde classificar o dinheiro (categorias e centros de custo) e de onde ele
está (contas bancárias e caixas). O plano pede que um funcionário possa lançar despesas sem ver o saldo, e que os
dados financeiros só apareçam para quem tem liberação explícita.

## Decisão

1. **Módulo novo `financeiro`, com a área `financeiro`.** As ações são as do núcleo, com este sentido:
   - `ver`: ver lançamentos, categorias, centros de custo e o nome das contas;
   - `criar`: lançar (receita ou despesa, com comprovante);
   - `editar`: mudar lançamentos, dar baixa e estornar, gerar e enviar cobranças;
   - `aprovar`: configurar (plano de contas, centros de custo, contas, o Asaas e a régua) e aprovar as cobranças
     avulsas criadas por agentes;
   - `excluir`: apagar lançamentos (as configurações só são arquivadas);
   - `ver_sensiveis`: ver **saldos, extratos, fluxo de caixa, saldo inicial e dados bancários** (agência e número).
   Pelo padrão do núcleo para módulo com área: o administrador pode tudo e vê os dados sensíveis; o gestor da área
   financeiro pode todas as ações; quem é membro da área vê, lança e edita os próprios lançamentos; as outras pessoas
   não veem o financeiro. Os dados sensíveis aparecem de saída para o administrador e para o gestor da área
   financeiro, quando a empresa tiver um (resposta do Sandro à pergunta A, 10/12/2026); os outros só com uma liberação
   do administrador em Permissões. Isso pede uma exceção pequena no cálculo das permissões, que hoje só dá os dados
   sensíveis ao administrador. No financeiro, "equipe" vale como **todos os lançamentos da empresa** (o financeiro é uma área só);
   "meus" são os que a pessoa lançou ou de que é responsável.

   **Meu financeiro, para todos** (resposta do Sandro à pergunta C, 10/12/2026): fora das permissões do módulo, toda
   pessoa ativa da empresa tem uma área própria, "Meu financeiro", só com o que é dela: lançar as próprias despesas
   para reembolso (com o comprovante), acompanhar cada pedido (enviado, aprovado, recusado com o motivo, pago) e
   guardar os próprios dados para receber (chave Pix ou conta, `[sensivel]`, vistos só por ela e por quem vê os dados
   sensíveis do financeiro). Ela não vê saldos, contas nem lançamentos de ninguém. O pedido de reembolso é aprovado
   por quem tem `aprovar` no financeiro (o gestor da área financeiro e, sem ele, os administradores: nada sem dono) e,
   aprovado, vira uma conta a pagar para a pessoa. Construído na M10-02, junto com os lançamentos; aqui fica só a
   regra de permissão. Outras informações próprias (por exemplo, holerite) entram quando o RH existir.
2. **Plano de contas** (tabela `categorias_financeiras`): tipo (receita ou despesa), nome, código opcional (único na
   empresa), categoria de cima (até 3 níveis), ordem e situação (ativa ou arquivada). O lançamento usa só a categoria
   do último nível ou uma sem filhas. Categoria nunca é apagada: é arquivada (some das escolhas e continua nos
   lançamentos antigos). Arquivar a de cima arquiva as de baixo.
3. **Plano de contas começa vazio, com modelos para escolher** (resposta do Sandro à pergunta B, 10/12/2026). Enquanto
   a empresa não tem nenhuma categoria, a tela mostra "Usar um modelo", com três opções, e "Começar do zero". O modelo
   só cria as categorias; depois a empresa renomeia, arquiva e cria à vontade. Os três modelos:
   - **Serviços** (agência, consultoria, escritório): receitas Vendas de serviços, Mensalidades e contratos,
     Rendimentos e Outras receitas; despesas Pessoal (Salários, Pró-labore, Benefícios), Impostos e taxas,
     Ferramentas e software (com IA), Marketing e anúncios, Infraestrutura (hospedagem, internet e telefone),
     Escritório, Serviços de terceiros, Tarifas bancárias e de pagamento e Outras despesas.
   - **Comércio e produtos** (loja física ou on-line): receitas Vendas de produtos, Fretes cobrados, Rendimentos e
     Outras receitas; despesas Compra de mercadorias, Fretes e entregas, Embalagens, Pessoal, Impostos e taxas,
     Marketing e anúncios, Plataformas e marketplaces, Aluguel e contas, Tarifas bancárias e de pagamento e Outras
     despesas.
   - **Autônomo e MEI**: receitas Serviços prestados, Vendas e Outras receitas; despesas DAS do MEI e impostos,
     Ferramentas e software, Material de trabalho, Transporte, Telefone e internet, Cursos, Tarifas bancárias e de
     pagamento e Outras despesas.
   Outros modelos (por exemplo, assinaturas ou clínica) entram depois pelo mesmo caminho, se a procura mostrar.
   **Depois de escolher** (Sandro, 10/12/2026): o plano fica todo editável, e os modelos continuam do sistema
   (iguais para todas as empresas). Para mudar de modelo: sem nenhum lançamento, **"Trocar de modelo"** arquiva as
   categorias atuais e cria as do outro modelo; com lançamentos, **"Trazer categorias de outro modelo"** acrescenta
   só as que faltam (pelo nome e pelo tipo, sem repetir) e a empresa arquiva as que não quer. As duas são do
   `aprovar` (configurar) e ficam na auditoria.
4. **Centros de custo** (tabela `centros_de_custo`): nome, código opcional, ligação opcional a um projeto **ou** a
   um contato (cliente), e situação. Opcional em cada lançamento; com projeto ou contato ligados, a ficha deles mostra
   o resultado depois (M10-03).
5. **Contas bancárias e caixas** (tabela `contas_financeiras`): nome, tipo (conta corrente, poupança, caixa, cartão
   de crédito, carteira de pagamento), banco (texto livre e código do banco opcional), agência e número
   (`[sensivel]`), moeda (BRL, USD ou EUR, a mesma lista do catálogo; uma conta tem uma moeda só), saldo inicial em
   centavos e a data dele (`[sensivel]`), conta padrão para receber (uma por moeda) e situação. A carteira do Asaas
   (M10-04) é uma conta do tipo "carteira de pagamento". Conta nunca é apagada, é arquivada.
6. **Banco:** as três tabelas com `empresa_id`, `ENABLE` e `FORCE ROW LEVEL SECURITY` e política por
   `empresa_ativa()`, sem `DELETE` para o usuário da API, colunas com as marcas (`[sensivel]` para valores e dados
   bancários). Migração com o caminho de volta. Valores em centavos (inteiro, até 1 trilhão de centavos).
7. **Telas:** "Financeiro" no menu (para quem vê o módulo), com **Configurações** (plano de contas em árvore, centros
   de custo e contas). A tela de contas esconde saldo inicial e dados bancários de quem não tem `ver_sensiveis`.
8. **Ferramentas dos agentes (regra 12):** `listar_categorias_financeiras` e `listar_contas_financeiras`, só leitura,
   executam, nunca devolvem dados sensíveis a quem não os vê e respeitam o responsável pelo agente. As de ação
   (`lancar_despesa` e `lancar_receita`) chegam com os lançamentos, na M10-02. Configurar o financeiro não vira
   ferramenta.
9. **API pública e MCP:** módulo `financeiro` com listar e ver categorias, centros de custo e contas (leitura nesta
   tarefa), com o alcance da pessoa da chave e sem dados sensíveis para quem não os vê.
10. **Auditoria:** `financeiro.configurou` (criou, mudou ou arquivou categoria, centro de custo ou conta, com os campos
    mudados e sem valores nem dados bancários nos detalhes).
11. **Nada sem dono:** esta tarefa não cria avisos. O teste de "nada sem dono" do módulo entra com os primeiros
    avisos, na M10-02.

## Contratos

`contratos/src/financeiro/`: `TIPOS_DE_CATEGORIA`, `TIPOS_DE_CONTA_FINANCEIRA`, `CategoriaFinanceira`,
`PedidoDeCategoria`, `CentroDeCusto`, `PedidoDeCentroDeCusto`, `ContaFinanceira` (com os campos sensíveis opcionais),
`PedidoDeContaFinanceira`, os filtros e as duas ferramentas. A moeda reusa `MOEDAS` do catálogo.

## O que fica de fora

- Saldo calculado e fluxo de caixa (M10-03), lançamentos (M10-02), Asaas (M10-04).
- Fatura do cartão de crédito (fechamento e vencimento): o cartão entra como conta, e a fatura fica para depois.
- Importar plano de contas de planilha ou de outro sistema.

## Perguntas para o Sandro

- **A. Quem vê saldos e dados bancários:** respondida pelo Sandro em 10/12/2026: **o administrador e o gestor da área
  financeiro, quando houver**, já de saída; os outros, com a liberação do administrador.
- **B. Modelo do plano de contas:** respondida pelo Sandro em 10/12/2026: **começar vazio** e oferecer o modelo de
  serviços, com mais modelos se fizer sentido (ficaram três: serviços, comércio e autônomo/MEI, item 3).
- **C. Lançar despesa fora da área financeiro:** respondida pelo Sandro em 10/12/2026: **todas as pessoas** cuidam das
  próprias informações financeiras (despesas próprias e o que mais for delas), sem acesso ao módulo inteiro ("Meu
  financeiro", item 1).
