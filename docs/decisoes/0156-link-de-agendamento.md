# 0156 Link de agendamento

- **Data:** 31/12/2026
- **Situação:** aceita (o Sandro aprovou as recomendações das perguntas A a G em 31/12/2026)
- **Tarefa:** M13-05, cartão #540
- **Usa:** a [0153](0153-google-agenda.md) (Google Agenda), a [0154](0154-expediente-feriados-e-sugestao.md) (expediente,
  feriados e sugestão de horários), a [0155](0155-cliente-no-evento.md) (cliente no evento, convite e página do link) e
  a prova de trabalho do balão do site (M8), contra robôs

## Contexto

Hoje o cliente só entra numa reunião quando alguém da empresa a marca por ele. Para combinar o horário, o vendedor e o
cliente trocam mensagens até acertar, e o SDR oferece horários um a um na conversa. A M13-03 já sabe achar os horários
em que todos podem (expediente, feriados, ausências e compromissos, inclusive os do Google) e a M13-04 já manda o
convite, recebe a resposta e lembra o cliente. Falta deixar o próprio cliente escolher o horário.

Também ficou combinado com o Sandro, em 30/12/2026 (comentário no #540), que nesta tarefa a volta do Google para o Mago
OS fica mais rápida (aviso de mudança do Google) e que o horário é conferido no Google na hora de confirmar.

## Decisão

1. **Dois tipos de link.**
   - **O link da pessoa:** cada pessoa tem um, que ela liga e configura em Perfil › Agendamento: duração, antecedência
     mínima, intervalo entre reuniões, limite por dia, até quantos dias à frente e um texto de boas-vindas. Os horários
     oferecidos são os do expediente dela (M13-03), fora dos feriados, das ausências e dos compromissos.
   - **O link de uma reunião:** criado no evento, no negócio, no chamado ou pelo agente, para uma reunião com título,
     duração e as pessoas da equipe que vão participar. Oferece só os horários em que todas estão livres. Vale para uma
     marcação só e vence em 14 dias (pergunta B).
2. **O endereço.** O link da pessoa é legível e fixo: `app.osmago.com/agendar/<endereço da empresa>/<apelido>` (o
   endereço é o mesmo da central de ajuda e do portal; o apelido nasce do nome e a pessoa muda). O link de uma reunião é
   um código aleatório: `app.osmago.com/agendar/<código>` (pergunta A).
3. **A página.** Sem cadastro, com o logo e o nome da empresa, o nome e a foto de quem atende, a duração e os horários
   livres no fuso do navegador do cliente (com troca de fuso). Ao escolher, ele informa nome, e-mail (obrigatório, é
   para onde vai o convite) e WhatsApp (opcional) e, se quiser, o assunto (pergunta C).
4. **Contra abuso.** Limite de pedidos por endereço de internet, a mesma prova de trabalho do balão do site (sem captcha
   de terceiros, que manda dados do cliente para fora), no máximo 2 reuniões futuras por e-mail em cada link e a lista
   de horários sem dizer o que cada pessoa tem marcado (pergunta F).
5. **Quem marca vira contato, sem duplicar.** O Mago OS procura o contato pelo e-mail e pelo telefone, como o balão e as
   conversas. Achou: liga a ele e não muda a ficha. Não achou: cria o contato com o papel "lead", com quem atende como
   responsável e a origem "link de agendamento" (pergunta D).
6. **O evento.** A marcação cria o evento da M13-04 com o contato dentro (convite por e-mail com o arquivo de agenda,
   lembretes e avisos), ligado ao negócio ou ao chamado quando o link veio deles. Quem atende é avisado no sino e no
   Telegram (aviso novo `cliente_marcou_pelo_link`), e o horário entra na agenda do Google dele pelo caminho da M13-02.
7. **Dois clientes não pegam o mesmo horário.** A confirmação trava as agendas de quem atende (uma trava por pessoa, no
   banco), confere de novo o horário no Mago OS e, quando a pessoa tem Google ligado, pergunta ao Google na hora
   (consulta de livre e ocupado, pela permissão que já temos). Ocupou no meio do caminho: a página diz que o horário
   acabou de ser pego e mostra os livres de novo.
8. **Remarcar e cancelar pela mesma página.** A página do convite da M13-04 ganha, em "Remarcar", os horários livres
   para o cliente escolher na hora, com a mesma conferência do item 7. Vale para o evento que veio de um link e também
   para o evento marcado pela equipe com cliente dentro, com as regras do link da pessoa que marcou (ou, sem link, a
   duração do evento e o expediente). O pedido com texto da M13-04 continua para quem não acha horário (pergunta E).
9. **Os agentes mandam o link.** Ferramentas novas para os agentes internos: `ver_link_de_agendamento` (o link de uma
   pessoa) e `criar_link_de_reuniao` (o link de uma reunião, com as pessoas e a duração). O SDR passa a mandar o link do
   vendedor na conversa em vez de oferecer horários um a um, quando o vendedor tem o link ligado; sem link, continua como
   hoje. O agente nunca passa do responsável por ele (regra 12).
10. **A volta rápida do Google.** Para cada agenda completa, o Mago OS pede ao Google o aviso de mudança (canais de
    notificação da Calendar API), num endereço público que só recebe o "mudou" e dispara a leitura daquela agenda. Os
    canais vencem em até 7 dias e são renovados antes. A leitura a cada 5 minutos continua, como garantia (combinado
    com o Sandro em 30/12/2026).
11. **Valores padrão do link da pessoa** (pergunta G): 30 minutos, antecedência mínima de 4 horas, 15 minutos entre
    reuniões, até 6 por dia e até 14 dias à frente.

## Banco (resumo; os detalhes vão em `docs/banco/decisoes.md`)

- `links_de_agendamento`: o link da pessoa (uma linha por pessoa) e os links de reunião, com as regras, o tipo, o
  apelido ou o código, quem criou, as pessoas da reunião, o negócio ou o chamado, a validade e se já foi usado. RLS por
  empresa; a página pública acha a empresa pelo endereço ou pelo código por uma função que devolve só ids, como a
  `convite_do_link` da 0155.
- `eventos.link_de_agendamento_id`: de que link veio o evento.
- `canais_do_google`: o canal de aviso de cada agenda ligada, com o vencimento e o segredo que o Google devolve em
  cada aviso (para recusar aviso falso).
- Um tipo de aviso novo: `cliente_marcou_pelo_link`.

## Fora desta tarefa

- Pagamento antes de marcar, perguntas personalizadas e várias durações num mesmo link.
- Distribuir as marcações entre vários vendedores (rodízio). Pode vir depois, em cima do link de uma reunião.
- Ler o "Sim / Não" do convite no Gmail e no Outlook: continua para a M13-06 (caixa de e-mail da empresa).

## Perguntas para o Sandro

- **A.** O link da pessoa com endereço legível (`/agendar/<empresa>/<apelido>`) e o da reunião com código aleatório?
- **B.** O link de uma reunião vale para uma marcação só e vence em 14 dias?
- **C.** O cliente informa nome, e-mail obrigatório, WhatsApp opcional e o assunto opcional?
- **D.** Quem marca sem ficha vira contato com o papel "lead" e o dono do link como responsável, sem mudar a ficha de
  quem já existe?
- **E.** "Remarcar" mostra os horários livres em todo evento com cliente, e não só nos que vieram de um link?
- **F.** Contra abuso: limite por endereço de internet, prova de trabalho do balão e no máximo 2 reuniões futuras por
  e-mail em cada link, sem captcha de terceiros?
- **G.** Os valores padrão: 30 minutos, 4 horas de antecedência, 15 minutos entre reuniões, até 6 por dia e 14 dias à
  frente?

Recomendação: sim nas sete.
