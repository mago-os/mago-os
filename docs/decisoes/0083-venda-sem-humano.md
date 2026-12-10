# 0083 Venda sem humano (opção por canal)

- **Data:** 10/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 10/12/2026, com as recomendações das perguntas A, B e C, e C configurável)
- **Tarefa:** M9-11, cartão #310

## Contexto

Hoje o agente do canal (SDR ou especialista) qualifica, põe os itens e o desconto no negócio e passa a conversa ao
vendedor. A proposta, o desconto acima do limite e o negócio perdido ficam sempre com uma pessoa. O Sandro pediu, no
teste do marco (decisão 6 da spec do M9), uma opção por canal para o agente vender do começo ao fim, sem uma pessoa a
cada passo, para produtos e serviços simples. Como a opção manda propostas e mensagens para fora sem uma pessoa ver
antes, ela precisa da aprovação dele.

## Decisão

1. **Onde liga.** Em Canais, no canal, a seção nova "Venda sem humano", só para o administrador e desligada por
   padrão. Para ligar, o canal precisa estar com o agente respondendo sozinho e ter o agente geral. A pessoa informa o
   **valor máximo por negócio** (obrigatório) e, se quiser, as **condições que vão em toda proposta** (pergunta B).
   Ligar, desligar e mudar o valor entram na auditoria. Vale para o canal inteiro, também com o time de vendas do
   funil (M9-13): quem atende pelo canal é que vende.
2. **O agente cria e envia a proposta.** Ferramenta nova do atendimento, `enviar_proposta_ao_cliente`: monta a
   proposta com os itens do negócio (preço do catálogo e o desconto que já está nele), com a validade padrão de 15
   dias e as condições do canal, e manda o link na própria conversa, sem pedir aprovação. Ela só funciona com a opção
   ligada e recusa quando o negócio não tem itens do catálogo ou quando o valor passa do máximo: nesse caso, o agente
   passa a conversa para uma pessoa (`passar_para_uma_pessoa`, motivo novo `acima_do_valor_maximo`). Se já houver uma
   proposta enviada para o negócio, a nova vira a versão seguinte e a anterior para de valer, como hoje. O agente não
   escreve condições, prazo de pagamento nem cláusula: o que não está no catálogo nem nas condições do canal vai para
   uma pessoa. O aceite continua o mesmo (nome e código pela conversa) e marca o negócio como ganho.
3. **Desconto acima do limite.** Com a opção ligada, `oferecer_desconto` acima do limite não vira pedido de
   aprovação: a ferramenta devolve o maior desconto permitido (pelo desconto máximo e pelo valor mínimo do agente), e o
   agente recusa com educação e oferece esse máximo. O limite continua sendo o do agente (o especialista Negociação,
   como hoje). O agente geral sem limites não dá desconto: se o canal tem o Negociação, passa a conversa a ele.
4. **Perdido pelo agente.** Ferramenta nova `marcar_perdido_do_cliente`, só com a opção ligada: o agente marca o
   negócio do cliente como perdido, com um dos motivos de perda da empresa e uma observação, quando o cliente diz na
   conversa que não quer. E o sistema marca sozinho, nos negócios atendidos só pelo agente num canal com a opção
   ligada (nenhuma pessoa assumiu a conversa):
   - quando a cadência termina sem resposta, com o motivo "Parou de responder";
   - quando o cliente recusa a proposta pelo link, com o motivo "Outro" e o motivo que ele escreveu na observação
     (pergunta A).
   Se a empresa arquivou o motivo, ele volta à lista; se renomeou, um motivo com o nome original é criado (a mesma
   regra do lead frio da M9-12). O responsável pelo negócio recebe o aviso de sempre da recusa. Como na nutrição, a
   cadência espera uma semana depois do último passo antes de terminar sem resposta.
5. **Reunião opcional.** Com a opção ligada, as instruções do agente mudam: lead qualificado (passou da nota de lead
   quente) e com interesse vai direto para os itens e a proposta. A reunião com o vendedor só acontece se o cliente
   pedir.
6. **O cliente sempre pode pedir uma pessoa.** A passagem continua valendo do mesmo jeito (o Decreto 11.034/2022
   exige essa opção no atendimento ao consumidor dos setores regulados), e os assuntos que sempre vão para uma pessoa
   também. Com uma pessoa na conversa, o agente volta a só sugerir e nada sai sozinho.
7. **Resumo diário.** Todo dia, às 8h no fuso da empresa, um aviso no app a quem recebe o resumo do canal (pergunta C):
   até 5 pessoas que o administrador escolhe na seção, começando pelo responsável pelo agente geral do canal, com o que os agentes fizeram no dia anterior nesse canal: negócios ganhos e perdidos, propostas
   enviadas e descontos dados, com o link para Vendas. Sem nada no dia, não há aviso. Como todo aviso, também chega
   pelo Telegram ou WhatsApp conforme as preferências da pessoa. Quem saiu da empresa deixa de receber; sem ninguém
   ativo na lista, vai para os administradores (nada sem dono).

A cobrança gerada pelo aceite continua no M10: até lá, o pagamento fica com uma pessoa.

## Perguntas para o Sandro (respondidas em 10/12/2026: as três recomendações; C configurável)

- **A) Recusa pelo link vira perdido sozinha?** Recomendo que sim, como está acima: sem uma pessoa no canal, o negócio
  ficaria aberto sem ninguém cuidando. A alternativa é deixar aberto e só avisar o responsável.
- **B) Condições da proposta.** Recomendo um texto opcional no canal ("Pagamento por Pix em até 3 dias após o aceite",
  por exemplo) que vai em toda proposta do agente, porque ele não pode inventar condição. A alternativa é a proposta
  sair sem condições.
- **C) Quem recebe o resumo diário.** Recomendo o responsável pelo agente geral do canal (quem já responde pelo
  agente). A alternativa são todos os administradores.

## Banco

Migração 0082: em `canais_de_contato`, `venda_sem_humano` (desligada por padrão),
`valor_maximo_sem_humano_centavos` (obrigatório com a opção ligada), `condicoes_sem_humano` e `resumo_sem_humano_para` (as pessoas do resumo); a tabela
`resumos_da_venda_sem_humano` (um por canal e dia, para não mandar duas vezes, com RLS); e o tipo de aviso
`resumo_da_venda_sem_humano`. Nenhuma mudança no isolamento entre empresas além da tabela nova, que segue a regra 2.

## Fica de fora

- A cobrança e o pagamento pelo aceite (M10).
- O agente mudar preço, criar item ou escrever condições.
- A venda sem humano pelo coordenador ou pelos agentes de fora (só o agente do canal, na conversa).
