# 0144 A conversa falada com o coordenador continua quando ele abre outra tela

- **Data:** 29/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 29/12/2026: A, B e C; D para depois)
- **Tarefa:** pedido do Sandro depois do teste do marco do M12 ("ao abrir a nova tela, manter a conversa com o
  coordenador ativa"), com a solução A escolhida por ele no chat

## Contexto

Na conversa falada, o coordenador abre telas para a pessoa (M12-17, decisão 0135). Hoje isso encerra a conversa: o app
muda de tela com `window.location.assign`, que recarrega a página inteira, e o recarregamento derruba a sessão de voz e
o microfone. O mesmo vale para qualquer clique num menu ou link: cada troca de tela é uma página nova.

A voz em tempo real também mora dentro da tela Conversa (`useVozEmTempoReal`, em `telas/src/telas/Conversa.tsx`):
mesmo sem recarregar, sair dessa tela desmontaria a sessão.

## Decisão proposta

**A. Trocar de tela sem recarregar a página.** Um módulo pequeno de navegação (`telas/src/navegacao.ts`, sem biblioteca
nova) guarda o endereço com `history.pushState` e avisa o App, que escolhe a tela pelo endereço como hoje.
- Os links internos (`<a href="/...">`, menus e listas) passam por ele sem mudar cada tela: um único ouvinte de clique
  na casca do app pega o clique comum num link do próprio Mago OS. Clique com Ctrl/Cmd, botão do meio, `target`,
  download e endereço de fora continuam como o navegador faz.
- Voltar e avançar do navegador também trocam a tela sem recarregar.
- A tela nova é montada do zero a cada troca, como acontece hoje com o recarregamento: as telas que leem o endereço ao
  abrir continuam funcionando sem mudança. As telas que já mudam o próprio endereço (como a caixa de Conversas)
  continuam como estão.
- O que de propósito recarrega (entrar, sair, trocar de empresa, sessão vencida) continua recarregando. Isso encerra a
  conversa falada, de propósito: a pessoa ou a empresa mudou.

Recomendo sim. Vantagem extra: a troca de tela fica mais rápida (o app não baixa tudo de novo).

**B. A conversa falada sobe para cima das telas.** A sessão de voz e o que ela usa para falar com o coordenador
(mandar o pedido para a conversa e esperar a resposta) saem da tela Conversa para um provedor no App. A tela Conversa
passa a usar esse provedor. A sessão só existe na conversa com o coordenador, como hoje, e as regras de voz não mudam:
quem pode usar, o limite do mês, a reserva, 1 minuto sem fala e as confirmações faladas (decisão 0141).
- Quando o coordenador abre uma tela no meio da conversa falada, o app troca de tela sem recarregar, e a conversa
  continua.

Recomendo sim.

**C. A caixa flutuante.** Fora da tela Conversa, com a conversa falada ligada, aparece uma caixa pequena:
- no computador, no canto de baixo à direita; no celular, uma barra em cima da navegação de baixo;
- com o rosto (ou o ícone) e o estado ("Ouvindo", "Pensando", "Falando"), a última resposta curta do coordenador,
  e os botões "Encerrar" e "Voltar à conversa";
- com um campo para escrever ao coordenador sem sair da tela (a resposta aparece na própria caixa, curta, e inteira na
  conversa);
- com a mesma frase e a mesma marca (ampulheta, ✓) da conversa falada na tela Conversa, e sem animação para quem pediu
  menos movimento no aparelho.

Recomendo sim.

**D. A caixa também sem a conversa falada?** Abrir a caixa flutuante para conversar por escrito com o coordenador em
qualquer tela, mesmo sem voz. É útil, mas muda o desenho do app inteiro e não foi pedido agora. Recomendo deixar para
depois.

## O que não muda

- Contratos, banco, API e permissões: a mudança é só nas telas.
- A regra do coordenador de abrir telas (decisão 0135): quando a resposta chega depois ou a conversa é antiga, continua
  aparecendo o botão "Abrir".
- A segurança: a navegação aceita só caminhos internos (`caminhoInterno`), como hoje.

## Testes

- De tela (Playwright): clicar num menu não recarrega a página (um marcador na janela sobrevive), voltar e avançar
  funcionam, e Ctrl+clique abre outra aba.
- A conversa falada (com o provedor falso de voz dos testes) continua ligada depois de o coordenador abrir outra tela;
  a caixa flutuante aparece, "Voltar à conversa" leva à conversa certa e "Encerrar" fecha a sessão.
- No celular e no computador, a caixa não cobre a navegação nem os botões principais.
