# 0154 Expediente, feriados e sugestão de horários

- **Data:** 30/12/2026
- **Situação:** aceita (o Sandro aprovou as recomendações das perguntas A a E em 30/12/2026)
- **Tarefa:** M13-03, cartão #538
- **Usa:** a [0041](0041-agenda-simples.md) (agenda simples), a [0153](0153-google-agenda.md) (Google Agenda) e os
  feriados e o horário do atendimento (M11-02)

## Contexto

A agenda do Mago OS sabe quem está ocupado, mas não sabe quando cada pessoa trabalha. Por isso o SDR oferece qualquer
horário dentro do horário do canal, um evento pode ser marcado num feriado ou às 22h de um colega em outro fuso, e não
há como pedir "acha 1 hora em que o time todo pode esta semana". O atendimento já tem um horário da empresa e uma lista
de feriados (M11-02), usados só no relógio dos prazos.

## Decisão

1. **Expediente de cada pessoa.** Cada pessoa tem um expediente por dia da semana, no fuso dela (o do Perfil), com
   até 4 intervalos por dia, para caber o almoço (ex.: 9h às 12h e 13h às 18h). O formato é o mesmo do horário do
   atendimento. Quem não preencheu segue o **expediente padrão da empresa**, que nasce igual ao horário do
   atendimento (pergunta A). A pessoa muda o dela no Perfil; o administrador e o gestor da área mudam o de quem cuidam.
2. **Ausências.** A pessoa marca ausências de dias inteiros (férias, folga, viagem), com um motivo opcional. Nos dias
   de ausência ela não recebe sugestão nem reunião do SDR. Os colegas veem "Ausente" na agenda dela, sem o motivo
   (pergunta B). Ausência de algumas horas continua sendo um evento comum.
3. **Feriados da empresa, uma lista só.** A lista de feriados do atendimento vira a lista de feriados da empresa,
   usada pelo atendimento e pela agenda, num lugar só (Configurações › Feriados). Os nacionais do Brasil entram
   sozinhos a cada ano; os estaduais, os municipais e os da empresa são acrescentados na tela. Cada pessoa pode
   marcar no Perfil que **não segue os feriados da empresa** (ex.: quem mora em outro país) (pergunta C).
4. **Pular feriado nas repetições.** Ao criar uma repetição, a opção "Pular feriados" deixa de fora as ocorrências que
   caem num feriado da empresa. Ela vale para os feriados que já estão na lista; um feriado acrescentado depois tira
   as ocorrências futuras que caem nele.
5. **O horário de cada um ao marcar.** Na tela de evento, cada participante aparece com o horário no fuso dele (ex.:
   "Ana: 14h, São Paulo · Sandro: 17h, Lisboa"). Se o evento cai fora do expediente de alguém, num feriado que a
   pessoa segue ou numa ausência, a tela avisa antes de salvar, com o motivo, e a pessoa decide: **é só um aviso,
   nunca bloqueia** (pergunta D). O coordenador faz o mesmo: conta o aviso e só marca depois de a pessoa confirmar.
6. **Sugerir horários.** Dados os participantes da empresa, a duração e o período (padrão: os próximos 7 dias), o Mago
   OS acha os horários em que todos estão no expediente, sem feriado, sem ausência e sem compromisso (inclusive os das
   agendas do Google, completas ou só ocupado). Ele devolve até 5 sugestões, em passos de 30 minutos, a partir de 1
   hora depois de agora, as mais cedo primeiro e no máximo 2 por dia, para dar opções em dias diferentes
   (pergunta E). Na tela, o botão "Sugerir horários" no evento novo; pelo coordenador, a ferramenta
   `sugerir_horarios` ("marca 1 hora com o time do projeto X esta semana": ele sugere, a pessoa escolhe e ele marca).
7. **SDR.** `horarios_livres` passa a usar o cruzamento do horário do canal com o expediente do vendedor, tirando os
   feriados que ele segue, as ausências dele e os compromissos de todas as agendas dele, inclusive as do Google.
8. **Permissões e privacidade.** Ver o expediente e as ausências de um colega segue a regra da agenda: quem vê a
   agenda dele vê quando ele trabalha. A sugestão só diz os horários em que todos podem, nunca o que cada um tem.

## Perguntas para o Sandro (com a recomendação)

- **A. Expediente padrão:** quem não preencheu segue o padrão da empresa, que nasce igual ao horário do atendimento
  (segunda a sexta, 8h às 18h, se a empresa não mudou). *Recomendado.* A outra opção é ninguém ter expediente até
  preencher, e aí a sugestão e o SDR não funcionam para essa pessoa.
- **B. Motivo da ausência:** os colegas veem só "Ausente"; o administrador e o gestor da área veem o motivo.
  *Recomendado.*
- **C. Feriados:** uma lista só para a empresa, com a opção por pessoa de não segui-la. *Recomendado.* A outra opção
  é uma lista por cidade ou estado, com cada pessoa escolhendo a dela, que dá mais trabalho a quem configura.
- **D. Fora do expediente:** só avisa, nunca bloqueia. *Recomendado.*
- **E. Sugestões:** até 5, no máximo 2 por dia, nos próximos 7 dias. *Recomendado.*

## Consequências

- A tabela `feriados_do_atendimento` vira a lista da empresa toda, sem trocar o nome (menos risco para os prazos do
  atendimento, que continuam usando a mesma lista). As rotas antigas dos feriados continuam respondendo, e Dados da
  empresa ganha as suas.
- Na cópia do Google, os feriados pulados vão como `EXDATE` (até dois anos à frente). Um feriado cadastrado depois só
  chega ao Google na próxima mudança do evento; no Mago OS ele vale na hora.
- Contratos novos: expediente, ausência, sugestão e o aviso de fora do expediente; a ferramenta `sugerir_horarios`
  entra com a descrição congelada por teste (regra 12) e confere `ctx.responsavel`.
- Os clientes (de fora da empresa) entram na sugestão na M13-04.
