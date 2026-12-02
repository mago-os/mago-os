# 0074 Agente SDR

- **Data:** 02/12/2026
- **Situação:** aceita (contratos e esta nota aprovados pelo Sandro em 02/12/2026)
- **Tarefa:** M9-06, cartão #293

## Contexto

Com o catálogo (M9-03), o CRM (M9-04) e as mídias (M9-05), falta o agente que conversa com o lead, qualifica, move o
negócio, marca a reunião e passa ao vendedor.

## Decisão

1. **O SDR é um agente de atendimento** (o mesmo motor, a mesma caixa, os mesmos modos do canal: só pessoas, sugere ou
   responde sozinho). Em Canais, ao lado de "Usar o agente Atendimento", entra **"Usar o agente SDR"**: cria (uma vez
   por empresa) o agente "SDR", pausado, com as instruções de vendas e as skills `qualificar-lead`, `agendar-reuniao`
   e `fazer-follow-up` (da plataforma, editáveis pela empresa como as outras). Cada canal escolhe qual agente atende.
2. **Perfil de cliente ideal** (Vendas > Configurações, um por empresa, só o administrador muda): um texto livre que o
   SDR lê e critérios simples (segmentos, portes, cidades ou estados, orçamento mínimo), o **vendedor padrão** (quem
   recebe as reuniões quando o negócio ainda não tem responsável) e a duração da reunião (30, 45 ou 60 minutos).
3. **Nota do lead:** de 0 a 100, com o motivo, gravada no negócio (com a data), na linha do tempo e no Kanban. Nota de
   70 para cima é **lead quente**: sobe na central de prioridades do responsável pelo negócio (ou do vendedor padrão).
   Uma pessoa também pode dar ou corrigir a nota na ficha do negócio.
4. **Ferramentas novas do atendimento** (para o SDR e também para o agente Atendimento, que pode usá-las se as
   instruções pedirem), todas presas ao cliente da conversa e ao negócio aberto dele, executando sem aprovação (como
   responder ao cliente): `ver_negocio_do_cliente`, `abrir_negocio_do_cliente`, `avaliar_lead`,
   `mover_negocio_do_cliente` (só etapas abertas), `atualizar_negocio_do_cliente` (valor e previsão),
   `horarios_livres` e `marcar_reuniao`. Ganho, perdido e desconto ficam com as pessoas (o agente de negociação da
   M9-07 cuida do desconto com limite).
5. **Reunião:** na agenda do responsável pelo negócio (ou do vendedor padrão, que vira o responsável), só num horário
   livre dentro do horário de atendimento do canal, com a duração padrão; o evento leva o nome do cliente e o link do
   negócio; o vendedor é avisado como em qualquer convite (app, push, Telegram). O agente confirma o dia e a hora ao
   cliente na resposta. O convite por e-mail ou calendário do cliente fica para o M13 (integrações de agenda).
6. **Passagem para o vendedor:** motivo novo `lead_qualificado` em `passar_para_uma_pessoa`. Com ele, a conversa vai
   para o responsável pelo negócio (ou o vendedor padrão) quando ele vê o canal; senão, como antes (responsável pelo
   contato ou equipe do canal), sempre com o resumo do agente.
7. **Segurança:** o texto do cliente continua "texto de outros" (M4-04); preço só pelo catálogo; os tetos, limites e a
   parada dos agentes valem igual.

## Contratos

`contratos/src/vendas/sdr.ts` (`PerfilDeClienteIdeal`, `NotaDoLead`, `PORTES_DE_EMPRESA`, `DURACOES_DE_REUNIAO`,
`NOTA_DE_LEAD_QUENTE` e as entradas das ferramentas); `Negocio.nota` e `ResumoDoNegocio.nota`; o motivo
`lead_qualificado`; as sete ferramentas em `agentes/internos.ts` com as regras; as três skills em
`agentes/instrucoes.ts`.

## Ajustes ao construir

- **O SDR é marcado no banco** (`agentes.modelo_pronto = 'sdr'`, um por empresa): assim "Usar o agente Atendimento"
  não pega o SDR, e "Usar o agente SDR" não pega o Atendimento. Se a empresa já tiver um agente chamado "SDR", o novo
  nasce "SDR 2". Em Canais, o canal mostra o nome do agente e os botões "Usar o Atendimento" e "Usar o SDR".
- **Lead quente vira aviso** (tipo novo `lead_quente`, no contrato dos avisos): vai à pessoa responsável pelo negócio
  ou, sem ela (inclusive quando o responsável é um agente ou saiu da empresa), ao vendedor padrão ativo, e entra na
  central de prioridades.
  Sai uma vez cada vez que a nota passa de abaixo de 70 para 70 ou mais.
- **Reunião:** em horários de 30 em 30 minutos, pelo menos uma hora depois de agora, até 60 dias à frente; os eventos
  em que o vendedor respondeu "não vou" não ocupam. Uma reunião futura já marcada para o negócio impede outra (mudar
  fica com uma pessoa). Duas conversas ao mesmo tempo não marcam o mesmo vendedor no mesmo horário (trava por
  vendedor). O vendedor é quem "cria" o evento na agenda dele, então o aviso sai como um convite. Quando o vendedor
  padrão vira o responsável, a mudança passa pelas permissões de quem responde pelo agente.
- **O negócio do cliente** é sempre o mesmo para todas as ferramentas (o aberto deste canal primeiro, depois o mexido
  por último). Se quem responde pelo agente não o alcança, as ferramentas recusam e mandam passar para uma pessoa (o
  agente não abre um segundo negócio). O negócio que o SDR abre segue a regra normal do responsável (quem só alcança
  "os meus" fica como responsável).
- **Passagem lead qualificado:** o responsável pelo negócio e, se ele não puder (saiu ou não vê o canal), o vendedor
  padrão; sem nenhum dos dois, como nos outros motivos.
- **Modo do canal:** com uma pessoa na conversa, o agente só lê o negócio e os horários. No modo "sugere", marcar a
  reunião é recusado (a resposta só sai depois de uma pessoa ver; a reunião também fica com ela).
- **Instruções:** o perfil de cliente ideal (quando preenchido) e o dia de hoje no fuso da empresa entram nas
  instruções dos agentes de atendimento.
- O botão "Configurar funis" em Vendas virou "Configurações" (a página agora tem o perfil também).

## O que fica de fora

- Prospecção ativa e cadência (a cadência é a M9-09).
- Convite de reunião no e-mail ou no calendário do cliente (M13).
- Aprendizado com os negócios ganhos e perdidos (M12).
