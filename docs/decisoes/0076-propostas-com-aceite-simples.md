# 0076 Propostas com aceite simples

- **Data:** 02/12/2026
- **Situação:** aceita (contratos e esta nota aprovados pelo Sandro em 02/12/2026)
- **Tarefa:** M9-08, cartão #295

## Contexto

Com o catálogo (M9-03), os negócios (M9-04) e os agentes de venda (M9-06 e M9-07), falta o documento que vai ao
cliente e o aceite dele. A decisão 3 da spec do M9 escolheu o aceite simples agora (sem custo, válido entre empresas
para a maioria das vendas) e a decisão 5 deixou a assinatura avançada do próprio Mago OS para o M14.

## Decisão

1. **A proposta nasce do negócio** (Vendas > ficha do negócio > Propostas): número sequencial na empresa, título,
   itens do catálogo com o preço do momento (guardados como estavam), quantidade e desconto, condições (texto livre) e
   validade (padrão 15 dias). Situações: rascunho, enviada, vista, aceita, recusada, vencida e substituída.
2. **Versões:** mudar uma proposta enviada ou vista cria a versão seguinte (o mesmo número); a anterior fica guardada
   como substituída, e o link dela deixa de valer. Aceita, recusada ou vencida não muda mais (faz-se uma proposta nova).
   Desde 12/12/2026 (decisão 0098), o rascunho da primeira versão, que nunca foi enviado, pode ser apagado.
3. **PDF com a marca:** ao enviar, o núcleo gera o PDF da versão (logo da empresa da M9-02, nome, itens, total,
   condições, validade), guarda no depósito e calcula a impressão digital SHA-256. A empresa e o contato baixam o mesmo
   arquivo. Biblioteca nova no catálogo de versões: **pdf-lib** (JavaScript puro, sem dependência do sistema, licença
   MIT). **Cores:** hoje a empresa só tem o logo; o PDF usa um tom neutro (a cor da marca entra quando a empresa puder
   escolher a cor, fora desta tarefa).
4. **Envio por link:** endereço longo e difícil de adivinhar (32 bytes derivados do segredo do servidor; o banco guarda
   só o hash), que vale
   até a validade da proposta. Pela conversa do contato (WhatsApp ou chat do site), com uma mensagem curta, ou copiando
   o link. Abrir o link marca "vista" (uma vez) e avisa ninguém (aparece na ficha).
5. **Aceite simples:** na página do link, o contato confirma o nome e pede o código; o código (6 dígitos, 10 minutos)
   chega pela conversa por onde a proposta foi enviada (ou pela conversa mais recente dele num canal da empresa). No
   máximo 3 códigos a cada 15 minutos; 5 tentativas erradas travam o aceite por 30 minutos. Com o código certo, o
   sistema guarda as provas: nome, meio (WhatsApp ou chat do site) e destino confirmado, data e hora, IP, aparelho
   (navegador) e a impressão digital do PDF; e gera o **comprovante do aceite** (PDF), que fica na proposta. Recusar
   pede um motivo opcional.
6. **Formato das provas para o M14:** cada envio de código é um registro próprio de confirmação de identidade (meio,
   destino, enviado em, confirmado em, IP, aparelho, tentativas), ligado à impressão digital do PDF. A assinatura
   avançada vai acrescentar outros meios (e-mail, selfie) no mesmo formato.
7. **Depois do aceite:** o negócio vai para **ganho** (a etapa de ganho do funil), a linha do tempo registra "pela
   proposta Nº", o responsável pelo negócio e quem enviou são avisados (aviso novo `proposta_aceita`; a recusa avisa
   com `proposta_recusada`), e, se o funil tem um **espaço para projetos** (campo novo em Vendas > Configurações >
   Funis), nasce um projeto nesse espaço com o nome do negócio, o responsável pelo negócio como diretor e os itens na
   descrição. Modelo de projeto não existe ainda no Mago OS: quando existir, entra no item ou no funil. A cobrança fica
   para o M10.
8. **Permissões** no módulo `vendas` (ver, criar o rascunho, editar e enviar), com o alcance do negócio. **Ferramentas
   dos agentes** (coordenador e especialista): `criar_proposta` e `ver_proposta` executam; `enviar_proposta` sai da
   empresa e pede aprovação por padrão. **Webhooks:** proposta enviada, aceita e recusada (só os ids).
9. **Segurança da página pública:** sem login; só pelo link; mostra só a proposta (nunca outros dados do contato ou da
   empresa); o link vencido, substituído ou de outra empresa responde "não encontrado"; o teste de vazamento cobre as
   rotas públicas.

## Contratos

`contratos/src/vendas/propostas.ts` (`Proposta`, `ItemDaProposta`, `AceiteDaProposta`, `PedidoDeProposta`,
`PedidoDeMudarProposta`, `PedidoDeEnviarProposta`, `PropostaPublica`, `PedidoDeCodigoDoAceite`, `PedidoDeAceite`,
`PedidoDeRecusa`, os limites e as entradas das ferramentas); `Funil.espacoParaProjetoId`; os eventos de webhook
`proposta.*`; os avisos `proposta_aceita` e `proposta_recusada`; as três ferramentas com as regras.

## Ajustes ao construir

- **O link** é derivado da versão com o segredo do servidor (HMAC-SHA256): a equipe copia o link de novo quando
  quiser, sem o banco guardar o código. Versão substituída ou vencida perde o link.
- **O código errado** é uma resposta (não um erro): a tentativa fica gravada, e a trava de meia hora vale para o
  aceite (o código certo também é recusado enquanto travado). O nome do aceite precisa ser o mesmo de quando o código
  foi pedido (sem diferença de maiúsculas, acentos e espaços).
- **O PDF** tem o logo quando ele é PNG ou JPG (o WebP fica só com o nome da empresa). O comprovante é um PDF com as
  provas e a impressão digital do PDF aceito; os dois ficam no depósito, em `propostas/<empresa>/`.
- **O aviso da proposta aceita ou recusada** vai à pessoa responsável pelo negócio, a quem enviou e a quem criou.
- **A proposta aparece** na ficha do negócio (Propostas); a página pública fica em `/p/<código>`; o espaço do projeto
  fica no editor do funil (Vendas > Configurações).
- **O código escondido da equipe:** a mensagem com o código fica na conversa com o código escondido (`******`); só o
  contato recebe o código inteiro (coluna própria, que a caixa e a API não mostram). Assim ninguém da equipe aceita no
  lugar do contato pelo Mago OS. (No WhatsApp do próprio número da empresa a mensagem continua visível: é o limite do
  aceite simples, que a assinatura avançada do M14 resolve.)
- **Negócio fechado:** a proposta enviada de um negócio que foi fechado (ganho por outra proposta, ou perdido) vence e
  perde o link; aceitar exige o negócio aberto. O código vai só por conversa de canal conectado (ou o chat do site).
- **Os efeitos do aceite** (o negócio ganho e o projeto) não travam o aceite: se um deles falhar, o aceite fica
  registrado e o aviso diz o que fazer pela tela.
- **Os agentes** usam o segredo do servidor nas opções do motor para mandar o link (`enviar_proposta`, com aprovação);
  o pedido de aprovação mostra o número, a versão, o valor e o contato.

## O que fica de fora

- Assinatura avançada (vários meios de identidade, carimbo do tempo) e assinatura com certificado digital: M14.
- Cobrança gerada pelo aceite: M10.
- Modelos de projeto e a cor da marca da empresa.
- Proposta pelo agente de atendimento direto ao cliente (o agente Negociação passa ao vendedor, que envia).
