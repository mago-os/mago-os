# 0098 Vendas: apagar o rascunho da proposta que nunca foi enviado

- **Data:** 12/12/2026
- **Situação:** proposta (aguarda o "ok merge" do Sandro, que pediu o ajuste em 12/12/2026)
- **Tarefa:** M9-08 (ajuste), cartão #370

## Contexto

Pela decisão 0076, nenhuma proposta se apaga: cada versão fica guardada, e o banco nem tem política de DELETE em
`propostas`. No teste da M10-13 e da M10-14 (12/12/2026), um clique a mais em "Nova proposta" criou cinco rascunhos
iguais em 4 segundos (o botão aceitava vários cliques enquanto o pedido andava), e não havia como tirar os errados da
ficha do negócio. O Sandro pediu o botão travado e o "Apagar" no rascunho.

## Decisão

1. **Só o rascunho da primeira versão se apaga.** Ele nunca saiu da empresa: sem link, sem PDF enviado, sem aceite.
   A proposta enviada, vista, aceita, recusada, vencida ou substituída continua guardada, como manda a 0076.
2. **O rascunho de uma versão nova (2 em diante) não se apaga**, porque a versão anterior já foi substituída e o link
   dela parou: apagar deixaria a proposta sem versão viva. Muda-se o rascunho e envia-se de novo.
3. **A trava fica no banco:** uma política de DELETE só para `situacao = 'rascunho' AND versao = 1`, na empresa ativa
   (migração 0099). A API confere antes e recusa com uma mensagem clara; se o banco não apagar a linha, a API dá erro
   em vez de dizer que apagou. Os itens saem junto (ON DELETE CASCADE).
4. **Quem apaga:** quem pode editar em vendas e alcança o negócio (o mesmo alcance de mudar a proposta), com o
   negócio aberto ou já fechado. Vira o evento de auditoria `proposta.apagou`, com o número e o negócio. Os agentes não
   ganham ferramenta de apagar: o rascunho errado do agente sai pela tela.
5. **O número pode voltar:** o número da proposta é o maior da empresa mais um, então apagar o último rascunho libera
   o número para a próxima. Como o rascunho nunca saiu da empresa, ninguém de fora viu aquele número.
6. **Um pedido por vez na tela:** na ficha do negócio, "Nova proposta", "Enviar pela conversa", "Gerar o link para
   copiar" e "Apagar" ficam travados enquanto um pedido anda, e o clique a mais é ignorado.

## O que fica de fora

- Apagar ou arquivar a proposta enviada (o histórico do que foi ao cliente continua intocável).
- A ferramenta dos agentes para apagar rascunho.
