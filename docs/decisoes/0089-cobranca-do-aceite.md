# 0089 Financeiro: cobrança gerada pelo aceite da proposta

- **Data:** 11/12/2026
- **Situação:** proposta (aguarda o "ok" do Sandro no PR)
- **Tarefa:** M10-06, cartão #332

## Contexto

Sexta tarefa do M10 (spec `docs/spec/M10-financeiro.md`). O aceite simples da proposta (M9-08, decisão 0076) já marca
o negócio como ganho e cria o projeto, mas o dinheiro ainda dependia de alguém lançar a conta a receber e gerar a
cobrança. Com a cobrança no Asaas pronta (decisão 0088), o aceite passa a fazer isso sozinho, também na venda sem
humano (M9-11).

## Decisão

1. **Condições de pagamento estruturadas na proposta:** parcelas mensais (1 a 12; 1 é à vista), a forma (boleto, Pix,
   cartão ou o cliente escolhe) e em quantos dias depois do aceite vence a primeira (0 a 90, padrão 3). Aparecem numa
   frase no PDF, na página pública e na tela. A versão nova da proposta herda as condições da anterior. O texto livre
   "Condições" continua para prazo de entrega e garantia.
2. **O aceite cria a conta a receber uma vez só:** no valor da proposta, com o contato, o negócio, o projeto (quando o
   funil cria), a descrição "Proposta Nº n: título" e o vencimento do dia do aceite mais os dias; parcelada, nasce um
   lançamento por parcela. A proposta guarda o lançamento (`lancamento_id`), com a linha travada: o aceite repetido
   não duplica. Responsável: quem cuida do negócio; sem ninguém, quem cuida do financeiro (regra 13).
3. **Categoria de receita no funil:** o funil escolhe a categoria das contas a receber dos aceites. Sem ela, o
   lançamento nasce sem categoria.
4. **"Gerar cobrança ao aceitar" (opção do funil, desligada por padrão):** com o Asaas ligado e a proposta em real, o
   aceite gera a cobrança de cada parcela de uma vez, na forma da proposta, e manda a primeira pela conversa da
   proposta (mensagem do sistema, com o link), marcando a cobrança como enviada. O cliente já aceitou o valor
   (decisão D da spec), então não pede aprovação. As outras parcelas a empresa manda depois, pela tela.
5. **Venda sem humano:** a proposta mandada pelo agente numa conversa de canal com a venda sem humano gera e manda a
   cobrança mesmo sem a opção do funil, desde que o Asaas esteja ligado. O resumo diário passa a contar as cobranças
   geradas e as pagas no dia dos negócios com proposta do agente aceita no canal.
6. **Sem o Asaas, sem a opção ou com falha:** a conta a receber nasce em aberto e o aviso do aceite a quem cuida diz o
   vencimento e pede para cobrar. Se o Asaas recusar (por exemplo, contato sem CPF ou CNPJ), o Mago OS cancela lá as
   cobranças que já tinha criado nesse aceite, mantém a conta a receber e o aviso diz o motivo. O aceite nunca falha
   por causa da cobrança.
7. **Itens recorrentes do catálogo:** o aceite lança só o primeiro período (o valor da proposta), lista os itens
   recorrentes nas observações do lançamento e o aviso lembra que os próximos períodos virão com a recorrência
   (M10-07).

## Alternativas descartadas

- **Ler as condições do texto livre:** a empresa escreve de muitos jeitos e um erro de leitura vira cobrança errada.
- **Gerar só a primeira parcela no Asaas:** a empresa teria de lembrar de gerar as outras todo mês; gerando todas, a
  baixa automática cuida de cada uma.
- **Pedir aprovação de uma pessoa para cobrar:** o cliente acabou de aceitar o valor pelo código; a espera atrasaria o
  pagamento, que é o objetivo da venda sem humano.

## Consequências

- A cobrança enviada pelo sistema fica com `enviada_em` e sem `enviada_por` (a regra do banco passou a pedir só que
  quem mandou tenha a data).
- A mensagem com o link sai só na conversa aberta da proposta e do mesmo contato; sem ela, o aviso diz para mandar
  pela tela.
- Ainda sem teste contra o sandbox de verdade do Asaas: os testes usam o Asaas falso.
