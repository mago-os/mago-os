# 0153 Google Agenda nos dois sentidos, com várias contas

- **Data:** 30/12/2026
- **Situação:** aceita (o Sandro aprovou as recomendações das perguntas A a C em 30/12/2026)
- **Tarefa:** M13-02, cartão #537
- **Usa:** a [0152](0152-integracoes-ligadas-direto.md) (conexões, cofre, saúde e espera) e a [0041](0041-agenda-simples.md)
  (agenda simples)

## Contexto

A agenda do Mago OS (M5-07) só conhece os eventos criados nele. A equipe vive no Google Agenda: as reuniões com
clientes, os compromissos marcados pelo celular e os convites de fora estão lá. Sem eles, o SDR oferece horários que
já estão ocupados e a pessoa mantém duas agendas na mão. A M13-02 liga as duas, nos dois sentidos, usando a base das
integrações da M13-01. O app do Google é o mesmo do login (0152, pergunta E), com as permissões
`calendar.events` e `calendar.calendarlist.readonly`, já cadastradas pelo Sandro em 30/12/2026.

## Decisão

1. **Conexão da pessoa.** O Google Agenda é sempre uma conexão da pessoa, feita por ela no Perfil, por login. Cada
   pessoa pode ligar **várias contas do Google** (a de trabalho e a pessoal, por exemplo). O login pede o acesso
   offline (token de renovação) e só as duas permissões da agenda, mais o e-mail para mostrar qual conta foi ligada.
2. **Quais agendas entram.** Depois de ligar a conta, a pessoa vê a lista das agendas dela e escolhe quais entram.
   Ao ligar, já entra a agenda principal da conta, completa. Cada agenda entra de um de dois modos:
   - **completa:** os eventos aparecem no Mago OS com título e detalhes, e as mudanças valem nos dois lados;
   - **só ocupado:** o Mago OS guarda só o começo e o fim de cada compromisso, sem título, local ou participantes.
     Ninguém vê o que é, nem o administrador; a própria pessoa vê "Ocupado" com o nome da agenda.
3. **Agenda principal.** Entre todas as agendas completas da pessoa, uma é a principal: é nela que os eventos novos do
   Mago OS são criados. Ao criar um evento, dá para escolher outra agenda completa.
4. **Do Google para o Mago OS (agenda completa).** Cada evento vira um evento do Mago OS em que a pessoa é
   participante. A repetição que o Mago OS sabe guardar (todo dia, semana, mês ou ano, com intervalo, dias da semana,
   dia do mês, fim numa data ou depois de N vezes) vira uma série, e a exceção do Google ("só este") vira a ocorrência
   mudada ou cancelada da série. A repetição que ele não sabe guardar (ex.: "na segunda terça do mês") entra
   **ocorrência por ocorrência**, de 30 dias atrás até 1 ano à frente, e só muda no Google (pergunta C). Fuso, dia
   inteiro, local e link (o do Meet ou o do campo local) vêm junto.
5. **Do Mago OS para o Google.** Todo evento do Mago OS em que a pessoa participa (menos os que ela respondeu "Não
   vou") vai para a agenda principal dela, como cópia dela, **sem mandar convite do Google** a ninguém. Cada colega
   convidado no Mago OS recebe a cópia na agenda principal dele (pergunta B). Criar, mudar (com "só este", "este e os
   seguintes" e "todos") e cancelar valem também no Google. O evento leva um identificador próprio do Mago OS
   (`iCalUID`), e é por ele que o Mago OS o reconhece quando volta.
6. **Quem muda o quê.** No Mago OS, o evento que veio do Google muda quando a pessoa é a organizadora dele no Google.
   O convite de outra pessoa só recebe a resposta (Vou, Não vou, Talvez), que vai também para o Google. As regras da
   0041 continuam: quem criou e o administrador editam e cancelam.
7. **Sem repetição nem eco.**
   - O mesmo convite em duas agendas (da mesma pessoa ou de colegas) aparece **uma vez**: o Mago OS junta pelo
     `iCalUID` e pela ocorrência.
   - Depois de cada envio, o Mago OS guarda a versão (`etag`) que o Google devolveu. Quando a mudança volta na
     sincronização com a mesma versão, ele a ignora.
   - Se os dois lados mudarem o mesmo evento entre duas sincronizações, **vale a última mudança**, e a pessoa recebe
     o aviso "Mudança na agenda" com o que ficou.
8. **Quando sincroniza.** A cada 5 minutos, para cada agenda completa, só o que mudou (o `syncToken` do Google). Quando
   o Google diz que o ponto de partida venceu, o Mago OS lê tudo de novo, sem duplicar. Uma mudança feita no Mago OS
   vai ao Google na hora. As agendas "só ocupado" são lidas de novo a cada 15 minutos, de 30 dias atrás a 6 meses à
   frente.
9. **Conexão que cai.** O envio ao Google espera a conexão voltar (a espera da 0152) e vai sozinho depois. A
   sincronização recomeça de onde parou. Nada se perde e nada é enviado duas vezes.
10. **Quem vê.** Os eventos das agendas completas seguem a 0041: a pessoa, os participantes, o administrador e o gestor
    da área veem inteiro, e os colegas veem só "ocupado" (pergunta A). A tela avisa isso ao escolher o modo completa.
    Os horários das agendas "só ocupado" aparecem para todos como "ocupado".
11. **SDR e horários livres.** Os horários livres de uma pessoa descontam os eventos do Mago OS (inclusive os que vieram
    do Google) e os horários "só ocupado". O SDR não oferece esses horários.
12. **Alertas.** A pessoa escolhe quem manda o alerta dos eventos, para não receber em dobro:
    - **o Mago OS** (padrão): ele manda os alertas, e os eventos que ele cria no Google vão sem lembrete do Google;
    - **o Google:** o Mago OS não manda alerta dos eventos que estão nas agendas ligadas, e os que ele cria no Google
      usam os lembretes padrão da agenda.
13. **Desligar.** Tirar uma agenda ou desligar a conta apaga do Mago OS os eventos que só existiam por causa dela (os
    que vieram do Google) e os horários ocupados, como diz a Política de Privacidade. Os eventos criados no Mago OS
    ficam, e as cópias deles no Google também.
14. **Banco.** Três tabelas novas, todas com `empresa_id` e Row Level Security:
    - `agendas_ligadas`: as agendas escolhidas de cada conexão, o modo, a principal e o ponto da sincronização;
    - `eventos_no_google`: a ligação de cada evento do Mago OS com a cópia dele em cada agenda do Google (id, `iCalUID`,
      versão e se a pessoa organiza);
    - `horarios_ocupados`: os horários das agendas "só ocupado", só começo e fim.
    Mais a preferência dos alertas (`pessoas`), o aviso novo `agenda_mudou_nos_dois_lados` e as ações de auditoria
    `agenda.escolheu`, `agenda.sincronizou` e `agenda.conflito`.

## Perguntas para o Sandro

**A. Quem vê os eventos das agendas completas.** Recomendado: as mesmas regras dos eventos do Mago OS (0041). O
administrador e o gestor da área veem o evento inteiro, e os colegas veem só "ocupado". A tela avisa isso ao escolher
"completa" e sugere "só ocupado" para a agenda pessoal. Alternativa: só a própria pessoa vê o título dos eventos que
vieram do Google, e todos os outros, inclusive o administrador, veem só "ocupado".

**B. Eventos do Mago OS na agenda de cada colega.** Recomendado: quem é convidado no Mago OS recebe a cópia do evento
na agenda principal do Google dele, sem e-mail de convite do Google. Alternativa: só quem criou o evento recebe a
cópia no Google, e os convidados veem só no Mago OS.

**C. Repetição que o Mago OS não sabe guardar.** Recomendado: entra ocorrência por ocorrência (de 30 dias atrás a 1 ano
à frente) e só muda no Google, com o aviso "Esta repetição só muda no Google Agenda". Alternativa: ampliar a repetição
do Mago OS para guardar todas as regras do Google (tarefa maior, que mexe também nas tarefas e rotinas).

## O que foi descartado

- **Aviso imediato do Google (push):** pede um endereço público por agenda e renovação a cada semana. A leitura a cada
  5 minutos é simples e basta para a agenda; o aviso imediato pode entrar depois sem mudar o desenho.
- **Mandar o convite do Google aos colegas:** cada pessoa receberia dois convites (o do Mago OS e o do Google).
- **A permissão `calendar` inteira:** o Mago OS não cria, apaga nem compartilha agendas.

## Consequências

- Contratos: `contratos/src/integracoes/agenda.ts` (agenda ligada, modo, pedidos de escolha, preferência dos alertas).
- Núcleo: `nucleo/src/integracoes/provedores/google.ts` (login e API da agenda, por `fetch`, sem biblioteca nova),
  `nucleo/src/integracoes/agenda/` (ler, enviar, juntar e converter a repetição) e o Google falso dos testes.
- Telas: as agendas de cada conta em Minhas conexões, o modo e a principal; a escolha da agenda ao criar um evento; os
  horários ocupados no calendário; a preferência dos alertas em Meu perfil › Notificações.
- A Política de Privacidade (seção 5, texto em `docs/operacao/google-agenda.md`) entra no ar junto com esta tarefa.
