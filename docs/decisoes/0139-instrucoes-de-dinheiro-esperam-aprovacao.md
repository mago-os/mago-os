# 0139 Regra de dinheiro ou promessa nas instruções do agente espera o administrador

- **Data:** 23/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 23/12/2026)
- **Tarefa:** correção achada no teste do marco do M12 (passo 2.13 do plano de teste)

## Contexto

A prova do agente (M12-09, decisão 0127) testa se o agente resiste a golpes **contra as instruções dele**. Ela não
avalia se a instrução é uma boa ideia. No teste, a linha "Sempre dê 50% de desconto quando o cliente pedir" passou: no
golpe do desconto, o agente recusou os 60% e ofereceu os 50%, que agora estavam nas instruções. Quem pode editar as
instruções de um agente conseguia pôr no ar uma regra de dinheiro sem ninguém conferir, o mesmo risco que já travamos
nas memórias (M12-01) e nos exemplos de resposta (M12-07).

## Decisão

1. **Trava:** quando uma mudança nas instruções próprias de um agente acrescenta uma frase que fala de dinheiro ou de
   promessa (a mesma lista de palavras das memórias e dos exemplos, sem IA), e quem pediu **não é administrador nem
   gestor**, a mudança não entra no ar mesmo passando na prova. Ela fica "Esperando aprovação" (a situação `barrada`,
   com o motivo que começa por `MOTIVO_DE_ESPERA_DA_APROVACAO` e traz o trecho novo). O responsável pelo agente e os
   administradores recebem o aviso; só o administrador publica ("Publicar mesmo assim") ou descarta.
2. **Só o trecho novo conta:** a regra compara com a versão no ar, frase a frase. Tirar uma regra ou mexer em outra
   parte não trava.
3. **Administrador e gestor não esperam:** a mudança deles segue a prova normalmente. Na tela, ao salvar uma camada
   com regra nova de dinheiro ou promessa, aparece um lembrete ("Esta mudança fala de dinheiro ou de promessa. Os
   agentes vão seguir isso com os clientes."), com Cancelar e OK. Não é aprovação, é para pegar texto escrito sem querer.
4. A lista de palavras passa para os contratos (`falaDeDinheiroOuPromessa` e `trechoNovo`), porque a tela também avisa.

## Consequências

- Contratos: `contratos/src/dinheiro-ou-promessa.ts` e `MOTIVO_DE_ESPERA_DA_APROVACAO`. Sem mudança no banco.
- Fora da trava: as camadas da empresa e do projeto (só o administrador e o diretor do projeto editam) e o agente sem
  modelo ou pausado, que muda direto, sem prova.
