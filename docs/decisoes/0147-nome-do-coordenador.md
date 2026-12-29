# 0147. O nome do coordenador: o da empresa e, se o administrador deixar, o de cada pessoa

- **Data:** 29/12/2026
- **Situação:** proposta (espera o "aprovado" do Sandro, com as perguntas A a E)

## Contexto

Pedido do Sandro em 29/12/2026: ao começar uma conversa, o agente se apresenta como "coordenador", que é a função dele. O Sandro quer chamá-lo por um nome. O administrador pode escolher um nome único para todos, ou deixar cada pessoa escolher o seu.

Hoje:

- O coordenador é um agente com nome (`agentes.nome`), e o administrador já pode trocar esse nome em Agentes. Por escrito, o agente se apresenta com esse nome (`Você é ${nome}, o coordenador dos agentes...`).
- A conversa falada não usa esse nome. A instrução da voz é fixa: "Você é o coordenador do Mago OS" (decisão 0134).
- O rosto da conversa falada (decisão 0137) já segue o mesmo desenho que este pedido: a empresa escolhe o personagem (`configuracoes_de_voz.personagem`), diz se cada pessoa pode escolher o seu (`pessoas_escolhem_personagem`), e a pessoa escolhe em Perfil (`preferencias_de_voz.rosto`).

## Decisão (perguntas para o Sandro)

**A. O nome da empresa é o nome do agente.** Continua em Agentes › Coordenador › Nome, como hoje, sem campo novo. A voz passa a usar esse nome. Ela se apresenta como "Sou o Mago, o coordenador da sua empresa", sem falar em voz, modelo ou provedor. Recomendo sim.

**B. O administrador escolhe se cada pessoa pode dar outro nome.** Uma chave "Cada pessoa pode escolher como chamar o coordenador", desligada de fábrica (vale o nome único). Ela fica na tela Voz, junto da chave do rosto. Recomendo sim.

**C. Cada pessoa, quando liberado, escolhe em Perfil.** Fica em "Como você quer chamar o coordenador", junto do rosto. São de 1 a 40 letras; vazio volta ao nome da empresa. O nome não pode ser igual ao de outro agente da empresa, para ninguém confundir quem faz o quê. Recomendo sim.

**D. Onde o nome escolhido aparece, só para essa pessoa:**

- na conversa com o coordenador: o nome em cima das respostas e no cabeçalho;
- na caixa flutuante;
- na voz;
- no que o agente escreve. A instrução dele ganha: "A pessoa chama você de X. Responda a esse nome; para o resto da empresa, você é o Coordenador."

Para os outros e nos registros, nada muda: auditoria, aprovações, histórico de execuções, tarefas e avisos mostram o nome oficial do agente. Assim todos leem os mesmos registros. Recomendo sim.

**E. Se o administrador desligar a chave depois,** o nome de cada pessoa fica guardado, mas deixa de valer: todos voltam ao nome da empresa. Se ligar de novo, volta. Recomendo sim.

## Mudanças

- **Banco (uma migração, com o caminho de volta):**
  - `configuracoes_de_voz.pessoas_escolhem_nome boolean NOT NULL DEFAULT false`, marcada `[empresa]`;
  - `preferencias_de_voz.nome_do_coordenador text` (1 a 40 caracteres, nula = o da empresa), marcada `[pessoal]`.

  As duas tabelas já têm RLS pela empresa ativa.
- **Contrato:**
  - `ConfiguracaoDeVoz` ganha `pessoasEscolhemNome`;
  - `MinhaVoz` ganha `nomeDoCoordenador { escolhido, efetivo, podeEscolher }`;
  - `PedidoDePreferenciaDeVoz` aceita `nomeDoCoordenador`.
- **Núcleo:**
  - a instrução da voz recebe o nome efetivo;
  - a execução do coordenador para essa pessoa recebe a linha do apelido;
  - quando o nome é igual ao de outro agente, a resposta é 409.
- **Telas:**
  - a chave na tela Voz;
  - o campo em Perfil;
  - o nome na conversa, na caixa flutuante e no "Pode falar".
- **Testes:**
  - integração: o nome único, o apelido liberado e desligado, e o nome igual ao de outro agente;
  - tela: Perfil e a conversa mostrando o apelido.

## Fora desta decisão

- Mudar o nome do Gerente de projetos ou de outros agentes por pessoa: só o coordenador, que é quem conversa com todos.
- A voz do provedor (masculina ou feminina) combinar com o nome: continua a voz que o administrador escolheu.
