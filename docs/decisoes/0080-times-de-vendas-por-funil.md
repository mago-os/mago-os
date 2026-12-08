# 0080 Times de vendas por funil e agentes personalizáveis

- **Data:** 08/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 08/12/2026, com as opções recomendadas nas perguntas A e B)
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

## Perguntas para o Sandro (respondidas: as duas recomendadas)

- **A. Canal sem funil:** (recomendada, escolhida) fica como hoje, com o agente e os especialistas do canal; ou todo canal passa a
  escolher um funil, e os especialistas só existem nos times.
- **B. Conflito na migração** (dois canais do mesmo funil com times diferentes): (recomendada, escolhida) o mais antigo vira o time
  do funil e os outros mantêm o time no canal até alguém escolher; ou cada canal diferente ganha um funil novo, cópia do
  original, com o time dele.

## Contratos

`contratos/src/vendas/times.ts`: `TimeDeVendas`, `PedidoDeTimeDeVendas` e a conferência (sem agente repetido, o geral
não é especialista, especialista só com geral), `PedidoDeDuplicarAgente` e `PedidoDeDuplicarSkill`. "Voltar ao
original" não tem corpo. As ferramentas dos agentes não mudam.

## Ajustes ao construir

- **Quem atende é decidido no banco.** As funções `time_do_canal` e `agente_geral_do_canal` e a visão
  `especialistas_por_canal` dão o time, o agente geral e os especialistas de cada canal, e o atendimento, a passagem,
  a caixa, a transcrição e as cadências passaram a olhar só para elas. Assim não há dois lugares para a mesma regra.
- **O funil arquivado não atende:** o canal cujo funil foi arquivado usa o time do funil padrão.
- **O time sem agente geral não atende.** Salvar sem geral e sem especialistas apaga o time; desligar o agente geral
  deixa o time sem geral (os canais voltam ao time do funil padrão ou ao agente deles) e avisa todos os
  administradores com o aviso "agente desligado" (nada sem dono). Os especialistas desligados saem dos times.
- **A cópia guarda o modelo numa coluna nova**, `agentes.copia_do_modelo`, porque o modelo pronto continua um por
  empresa (`agentes_um_por_modelo_pronto`): "Usar o agente SDR" segue achando o original, e o "Usar o agente
  Atendimento" não pega uma cópia do SDR. A cópia também leva o teto de gasto do agente.
- **"Usar o time do funil"** (rota `POST /canais/:id/time/usar-do-funil`) tira o canal do time próprio que a migração
  deixou e apaga a lista do canal. A lista própria do canal que usa um time é recusada (`/canais/:id/especialistas`),
  com o caminho para mudar no funil.
- **Rotas de leitura a mais, sem contrato novo:** `GET /canais/:id/time` (o funil, se é atendido por time, de que funil
  e o agente geral de agora) e `GET /agentes/:id/modelo-de-origem` (`sdr`, `negociacao` ou nada), para as telas.
- **Permissões:** o time do funil muda com "aprovar" de vendas; o canal, com "editar" de canais; duplicar o agente,
  com "criar" de agentes; voltar ao original, com "editar" de instruções; duplicar a skill pronta, com "aprovar" de
  instruções (a cópia já nasce publicada).
- **Na tela:** o time fica no editor do funil (Vendas › Configurações); o canal com time mostra "Atendido pelo time do
  funil" no lugar da lista de especialistas; a página do agente de atendimento ganha o quadro "Personalizar". Os
  campos de cada especialista foram para um componente único (`Especialistas.tsx`), usado no canal e no time.

## O que fica de fora

- Times por canal e por funil ao mesmo tempo (o canal com funil sempre usa o time do funil).
- Mudar as skills prontas da plataforma (a empresa edita a cópia).
- A base de conhecimento por agente (M9-14) e as cadências por funil (M9-15).
