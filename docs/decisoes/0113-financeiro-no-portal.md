# 0113 Atendimento: faturas, propostas e contratos no portal do cliente

- **Data:** 15/12/2026
- **Situação:** proposta (M11-10 iniciada pelo Sandro em 15/12/2026; aguarda o "ok merge": banco, contratos e rotas
  públicas)
- **Tarefa:** M11-10, cartão #390 (primeiro PR: banco, contratos, serviço, rotas e testes; segundo PR: as telas)

## Contexto

A spec da M11-10 pede que o cliente veja no portal as faturas (as contas a receber com cobrança do M10-05, com a
situação, o link de pagamento, a segunda via e o recibo das pagas), as propostas enviadas a ele com o aceite do M9-08 e
os contratos do M10-07 com a vigência e o valor do período, e que cada aba só apareça quando o módulo está ligado na
empresa. O alcance é o da decisão D (o contato e, com "vê tudo", as organizações dele).

## Decisão

1. **As abas são ligadas na configuração do portal.** Não existe "módulo ligado" por empresa no Mago OS. Por isso
   `portais_do_cliente` ganha `mostra_faturas`, `mostra_propostas` e `mostra_contratos`, todas desligadas por padrão: o
   financeiro não aparece ao cliente sem a empresa escolher. A aba desligada responde 404, como a página que não existe,
   e some do início.
2. **O alcance.** Faturas, propostas e contratos do contato do cliente e, com "vê tudo da organização", das organizações
   dele (`alcanceDoCliente`). Outro cliente ou outra empresa: 404 (a RLS e o filtro na consulta).
3. **Faturas.** As contas a receber não canceladas com alguma cobrança que não foi cancelada (ou já pagas). A cobrança
   mostrada é a mais nova em andamento. A situação vem em palavras do cliente: "Em aberto", "Vencida", "Pagamento em
   análise", "Paga" e "Estornada". O vencimento é o da cobrança (a segunda via muda o vencimento só nela). O link de
   pagamento e o boleto aparecem só na em aberto ou vencida.
4. **A segunda via vira um chamado.** Gerar a segunda via cria uma cobrança no gateway e pede o segundo fator da
   equipe (M10-05), então não sai do portal. O cliente pede, e o pedido vira um chamado do portal ("Segunda via: ..."),
   que já tem fila, dono e prazo (M11-02, regra 13). Com um chamado da mesma fatura ainda aberto, o portal devolve esse,
   sem abrir outro. O limite de chamados por hora do portal vale aqui também.
5. **O recibo é uma página.** A fatura paga tem a página do recibo (a empresa, quem pagou, a descrição, o valor e a
   data do pagamento), para imprimir ou salvar em PDF pelo navegador. Ela diz que não substitui a nota fiscal. Não há
   PDF gerado no servidor nem dado novo no banco.
6. **Propostas.** As já enviadas (enviada, vista, aceita, recusada e vencida), sem rascunho e sem as substituídas (a
   versão mais nova de cada uma). O aceite continua na página pública da proposta (M9-08, com o código): o portal leva
   o cliente até ela pelo mesmo link do envio. Nada do aceite foi duplicado.
7. **Contratos.** Os recorrentes do cliente, com o valor de cada período, a periodicidade, o início, o fim da vigência,
   a renovação automática, o próximo vencimento (vazio no encerrado), a situação e os itens (nome e quantidade, sem o
   preço de cada um).
8. **O início** mostra as faturas em aberto (as vencidas primeiro, até 10) e quantas propostas esperam resposta.
9. **Sem ferramenta nova para os agentes.** O portal só lê o que o financeiro e as vendas já têm, e os agentes já
   listam e veem os lançamentos, as cobranças e os contratos (M10).
10. **Auditoria:** `portal.pediu_segunda_via` (com o lançamento e o chamado), só quando abre um chamado novo.

## Telas

- **Atendimento > Configurações > Portal do cliente** ganha as três chaves: "Mostrar as faturas", "Mostrar as
  propostas" e "Mostrar os contratos".
- **No portal:** as abas ligadas no menu; "Faturas" com a situação, o vencimento, "Pagar" (o link), "Boleto", "Pedir
  segunda via" (leva ao chamado aberto) e "Recibo" na paga; a página do recibo com "Imprimir"; "Propostas" com
  "Abrir a proposta" (a página do aceite); "Contratos" com o valor do período, a vigência e os itens. O início mostra as
  faturas em aberto e as propostas esperando resposta.

## Consequências

- O financeiro ao cliente é escolha da empresa, aba por aba.
- Nada do gateway é chamado pelo portal: a segunda via passa pela equipe, pelo chamado.
- Ver docs/banco/decisoes.md, seção 115.
