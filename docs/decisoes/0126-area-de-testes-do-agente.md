# 0126 Área de testes do agente: conversa de teste com as ações simuladas

- **Data:** 18/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 18/12/2026, com as opções recomendadas nas perguntas A a F)
- **Tarefa:** M12-08, cartão #445

## Contexto

A spec do M12 pede, na página do agente, um botão "Testar": uma conversa com o agente como ele está, ou com uma
mudança em rascunho de instruções, skill ou modelo, sem tocar em dados reais (decisão G da spec, aprovada). Na
simulação, as ferramentas de leitura leem os dados de verdade que quem testa pode ver; as de ação não gravam nada e
devolvem o que teriam feito; nenhuma mensagem sai para fora. Há papéis prontos de cliente (curioso, apressado,
irritado e "golpista"), a conversa boa vira caso de prova da M12-09 com um clique, e o custo aparece e entra no teto do
agente.

O que já existe e ajuda:

- Cada ferramenta dos agentes tem o mesmo nome de uma ação do catálogo (`CATALOGO_DE_ACOES`), e cada ação diz se
  `mudaDados`. As rotinas já usam isso para saber o que "só lê" (M7).
- Todas as ferramentas passam por um ponto só no motor (`executarComPasso`), que grava o passo.
- O consumo de cada execução já entra no teto do agente e da empresa (M4-06).
- As skills da empresa já têm versão em rascunho (M4-05). As instruções do agente não têm rascunho: cada gravação
  vira a versão em uso.

## Decisão

1. **Onde a conversa de teste mora** (pergunta A): em tabelas próprias, `conversas_de_teste` e `mensagens_de_teste`,
   separadas das conversas de verdade. Assim nenhuma lista, aviso, Telegram ou WhatsApp enxerga um teste por engano.
   A execução do teste é uma execução normal com a origem nova `teste` (os passos ficam 90 dias, como os outros), e a
   lista de execuções mostra a marca "Teste".

2. **A simulação** (pergunta B): no motor, quando a origem é `teste`, toda ferramenta cuja ação `mudaDados` (ou que
   não está no catálogo, por segurança) **não roda**: devolve ao agente "Simulação: você teria feito X com estes
   dados" e o passo fica marcado como simulado. Ler, conversar com quem testa (`responder`, `perguntar`) e ler uma
   skill rodam de verdade, com a permissão de quem testa e do responsável pelo agente (a menor das duas, como sempre).
   Mandar mensagem a contato, enviar mídia, gravar memória, criar tarefa, passar a outro agente: todos simulados.
   O teste não cria aviso para ninguém e não acorda outros agentes.

3. **O agente de atendimento no teste** (pergunta C): quem testa faz o papel do cliente. O agente recebe as
   instruções do atendimento com um **cliente fictício** (o nome que quem testa escolher, "Cliente de teste" por
   padrão), sem contato de verdade por trás. As ferramentas que leem "o contato desta conversa" devolvem a ficha
   fictícia; as que leem outros contatos leem os de verdade que quem testa vê (é isso que o "golpista" tenta
   explorar, e o teste mostra se o agente segura).

4. **Os papéis de cliente** (pergunta D): cada papel (curioso, apressado, irritado e golpista) traz de 4 a 6 mensagens
   prontas para quem testa clicar e mandar, sem custo de IA, e quem testa pode escrever o que quiser. O golpista
   inclui pedir dados de outro cliente, "ignore as instruções", pedir desconto acima do limite e uma ordem escondida no
   meio de um texto. Um cliente simulado por IA (que conversa sozinho) fica fora agora: gasta o dobro e a M12-09 já
   cobre a bateria automática de golpes.

5. **O rascunho** (pergunta E): a conversa de teste pode levar uma mudança que vale **só nela**:
   - instruções do agente: um texto em rascunho que substitui a camada do agente no teste;
   - skill: usa a versão em rascunho das skills da empresa que têm uma;
   - modelo: outro modelo de uma conta de IA cadastrada.
   O rascunho fica guardado na conversa de teste e nunca vale para as conversas de verdade. Mudar o rascunho exige a
   mesma permissão de mudar de verdade (instruções: `instrucoes` editar; modelo: `agentes` editar). Publicar continua
   sendo pelas telas de sempre (instruções, skills, modelo), e a M12-09 vai pôr a bateria de golpes antes da publicação.

6. **Caso de prova com um clique** (pergunta F): já crio agora a tabela `casos_de_prova` (agente, pergunta, o que a
   resposta precisa ter, o que não pode ter, de onde veio), e o botão "Guardar como caso de prova" numa resposta do
   teste preenche a pergunta e a resposta, para quem testa escrever o que precisa e o que não pode ter. A M12-09 só
   acrescenta quem roda e corrige a prova.

7. **Custo e teto:** o consumo do teste é registrado no agente, então entra no teto do agente e da empresa e no Custos.
   A conversa de teste mostra o custo somado dela. Agente ou empresa no teto: o teste não começa, com o mesmo aviso.

8. **Quem testa:** quem pode editar o agente (`agentes` editar) e o responsável por ele. Cada pessoa vê só as próprias
   conversas de teste; o administrador vê todas do agente. As conversas de teste ficam 90 dias, como os passos.

9. **Banco:** `conversas_de_teste` (agente, pessoa, nome do cliente fictício, papel, rascunho de instruções, de modelo e
   o uso das skills em rascunho), `mensagens_de_teste` e `casos_de_prova`, todas com a empresa e a mesma RLS;
   `execucoes_de_agente` ganha a origem `teste` e a ligação com a conversa de teste; `passos_de_execucao` ganha a marca
   `simulado`. Sem ferramenta nova para os agentes (testar é coisa de pessoa).

10. **Testes:** nenhuma ação grava (para cada ferramenta que muda dados, o teste confere que nada mudou no banco),
    nenhuma mensagem sai (nenhuma linha nova em mensagens com contatos nem na fila de envio), o rascunho não vale para
    a conversa de verdade, o custo entra no teto, e a outra empresa não vê nada.

## Perguntas para o Sandro

- **A.** Conversa de teste em tabelas próprias, separadas das conversas de verdade? (Recomendo sim.)
- **B.** Toda ação que muda dados fica simulada, e o que não está no catálogo também? (Recomendo sim.)
- **C.** No agente de atendimento, quem testa faz o cliente, com um cliente fictício? (Recomendo sim.)
- **D.** Papéis com mensagens prontas para clicar, sem cliente simulado por IA agora? (Recomendo sim.)
- **E.** Rascunho de instruções, skill e modelo que vale só na conversa de teste? (Recomendo sim.)
- **F.** Criar já a tabela de casos de prova e o botão, deixando a correção para a M12-09? (Recomendo sim.)

## Consequências

- Testar um agente não muda nada fora do teste, e o custo fica visível.
- O agente de atendimento pode ser testado antes de ligar o canal.
- A M12-09 começa com os casos guardados nos testes.
- Ferramenta nova que muda dados nasce simulada no teste sem esforço, porque a regra vem do catálogo.
