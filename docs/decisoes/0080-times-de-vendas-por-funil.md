# 0080 Times de vendas por funil e agentes personalizáveis

- **Data:** 08/12/2026
- **Situação:** proposta (spec aprovada pelo Sandro em 08/12/2026, decisão 8 do M9; contratos e esta nota esperam o
  "aprovado" dele)
- **Tarefa:** M9-13, cartão #313

## Contexto

Hoje o time de vendas mora no canal: cada canal tem um agente geral (o Atendimento ou o SDR) e até cinco especialistas
(M9-07), cada um com as etapas do funil em que entra. Quem vende produtos diferentes, por exemplo um funil de tráfego
pago e outro de indicação, precisa de um SDR e de especialistas diferentes para cada funil, e hoje teria de repetir a
configuração em cada canal. O Sandro pediu que o time siga o funil, que dê para criar outros SDRs e que o SDR padrão
seja totalmente personalizável.

## Decisão

1. **O time é do funil.** Cada funil pode ter um time: o agente geral e até cinco especialistas, com as etapas daquele
   funil (a mesma forma dos especialistas de hoje). Fica numa tabela nova, `times_de_vendas` (um por funil), e os
   especialistas passam a apontar para o time em vez do canal.
2. **O canal escolhe o funil**, e o time vem junto. O funil do canal é o mesmo de "Criar negócio para contato novo"
   (Configurações › Canais), que passa a valer também com a criação desligada: "este canal vende por este funil".
3. **Funil sem time usa o time do funil padrão.** Não há um "time padrão" separado: o time padrão da empresa é o do
   funil padrão. Se nem o funil padrão tem time, o canal atende com o agente dele, como hoje.
4. **Canal sem funil** (o de suporte, por exemplo) continua exatamente como hoje: o agente do canal e os especialistas
   do canal. Assim nada que não é venda muda. **(Pergunta A, abaixo.)**
5. **A migração** leva a configuração atual sozinha: para cada canal de vendas (com o SDR ou com especialistas que
   têm etapas), o funil dele (o de contato novo ou, sem ele, o padrão) ganha o time do canal, se ainda não tiver um.
   Se dois canais do mesmo funil tinham times diferentes, o primeiro (o mais antigo) vira o time do funil, e os outros
   ficam como estão, com o time no canal, até alguém escolher. **(Pergunta B, abaixo.)**
6. **Qual agente atende:** a conversa nova num canal com funil começa com o agente geral do time; a passagem para o
   especialista olha as etapas do negócio no funil do time. A conversa que já está com um especialista continua com ele.
7. **"Criar outro SDR"** (e duplicar qualquer agente de atendimento): a cópia leva as instruções atuais, as skills, o
   modelo, os limites e as regras, nasce pausada, com o mesmo responsável, e guarda de que modelo pronto veio.
8. **"Voltar ao original"** nas instruções de um agente que nasceu de um modelo pronto (SDR, Negociação): grava uma
   versão nova com o texto atual do modelo. O histórico fica, e dá para voltar a qualquer versão como já é hoje.
9. **"Duplicar e editar"** uma skill pronta da plataforma no agente: vira uma skill da empresa com o mesmo texto e o
   nome escolhido, e só aquele agente troca a pronta pela cópia.
10. **Nada sem dono (regra 13):** o agente duplicado nasce com o responsável do original (uma pessoa ativa; senão, quem
    pediu). O canal de vendas cujo time ficar sem agente geral (o agente foi desligado ou apagado) avisa o
    administrador.

## Perguntas para o Sandro

- **A. Canal sem funil:** (recomendada) fica como hoje, com o agente e os especialistas do canal; ou todo canal passa a
  escolher um funil, e os especialistas só existem nos times.
- **B. Conflito na migração** (dois canais do mesmo funil com times diferentes): (recomendada) o mais antigo vira o time
  do funil e os outros mantêm o time no canal até alguém escolher; ou cada canal diferente ganha um funil novo, cópia do
  original, com o time dele.

## Contratos

`contratos/src/vendas/times.ts`: `TimeDeVendas`, `PedidoDeTimeDeVendas` e a conferência (sem agente repetido, o geral
não é especialista, especialista só com geral), `PedidoDeDuplicarAgente` e `PedidoDeDuplicarSkill`. "Voltar ao
original" não tem corpo. As ferramentas dos agentes não mudam.

## O que fica de fora

- Times por canal e por funil ao mesmo tempo (o canal com funil sempre usa o time do funil).
- Mudar as skills prontas da plataforma (a empresa edita a cópia).
- A base de conhecimento por agente (M9-14) e as cadências por funil (M9-15).
