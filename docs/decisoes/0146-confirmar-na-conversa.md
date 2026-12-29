# 0146. Confirmar na conversa, em vez de pedir aprovação

- **Data:** 29/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 29/12/2026, A a E)

## Contexto

No teste de 29/12/2026, o Sandro (administrador) pediu ao coordenador, na conversa, para mudar o prazo de uma tarefa do Pedro EP. A regra "Mudar prazo e prioridade" vem como "pede aprovação" (M4-03), então o coordenador criou um pedido em Aprovações e o aviso chegou no WhatsApp do Sandro. Ele estranhou: foi ele mesmo que pediu.

Quem pode decidir um pedido é quem pediu, o responsável pelo agente e os administradores (`podeDecidir`). Quando a pessoa está na conversa e acabou de pedir, o pedido de aprovação é, na prática, uma conferência dela mesma: "o agente entendeu certo?". Essa conferência vale a pena (tarefa, data ou contato errado), mas não precisa sair da conversa.

## Decisão (perguntas para o Sandro)

**A. Onde vale.** Nas conversas de uma pessoa com um agente interno dentro do Mago OS: a tela Conversa, a conversa falada e a caixa flutuante. Quando a ação pede aprovação, o pedido nasce como **confirmação na conversa**: a resposta do agente vem com um quadro "Mudar 'Definir tema e plugins': prazo para 10/01/2027" e os botões **Fazer** e **Não fazer**. Tocar em Fazer aprova o pedido em nome de quem pediu, e a ação roda na hora, como numa aprovação comum (mesma conferência, auditoria e histórico). Recomendo sim.

**B. Sem aviso enquanto a pessoa está ali.** A confirmação na conversa não gera o aviso "pede aprovação" (nem o WhatsApp). Se a pessoa não responder em **15 minutos**, ela vira um pedido comum: o aviso sai para quem pediu e para o responsável pelo agente, como hoje, e continua valendo por 24 horas. O pedido aparece em Aprovações desde o começo, como "Esperando confirmação na conversa". Recomendo sim.

**C. Pela voz.** Na conversa falada, o agente pergunta "Posso fazer?" e a pessoa responde "sim" ou "não". A decisão vai pela **sessão da própria pessoa**, pelo mesmo caminho do "sim" da decisão 0133: a tela, ao ouvir o sim, chama a rota das aprovações em nome dela. Na hora de fazer, troquei a ferramenta `confirmar_na_conversa` da proposta por esse caminho, que é mais seguro: o agente nunca decide o pedido, nem com a pessoa calada. Os botões também aparecem na caixa da voz. Recomendo sim.

**D. O que não muda.**
- Continuam como hoje: os pedidos de rotinas, do atendimento aos clientes, das tarefas que os agentes pegam sozinhos e os que nasceram depois de o agente ler texto de outra pessoa (decisão 0026, `aprovacao_por_texto`). Neles, quem pediu não está conferindo na hora.
- A regra "bloqueado" continua bloqueando.
- A ação continua conferindo a permissão de quem pediu.

**E. A sugestão de liberar.** Hoje, depois de 20 aprovações seguidas sem edição, a tela de regras sugere "deixar executar sozinho". A confirmação na conversa conta para essa sugestão do mesmo jeito. Recomendo sim.

## Mudanças

- Banco: coluna `aprovacoes.na_conversa_ate` (`timestamptz`, nula), o prazo da confirmação na conversa, e `aprovacoes.conversa_id` (a conversa onde nasceu). Migração com o caminho de volta. Sem mudança de isolamento: a tabela já tem RLS.
- Contrato: o pedido de aprovação ganha `conversaId` e `naConversaAte` (opcionais). Sem ferramenta nova para os agentes (ver C).
- Rotina do sistema: a cada minuto, a confirmação vencida vira pedido comum e solta os avisos.
- Telas: o quadro com Fazer e Não fazer na conversa e na caixa da voz; em Aprovações, o pedido mostra "Esperando confirmação na conversa".
- Quem confirmou na conversa foi quem pediu: a mensagem na conversa é curta ("Feito: ..." ou "Não feito: ...") e ninguém mais recebe o aviso da decisão.
