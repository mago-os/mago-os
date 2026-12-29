# 0145. Publicação no teste mais rápida

- **Data:** 29/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 29/12/2026)

## Contexto

No teste do M12, cada correção pequena levava uns 15 minutos entre o PR aberto e a mudança no teste: verificação do PR (5 a 8 minutos), a mesma verificação de novo na main depois do merge (5 minutos) e a publicação (2,5 minutos). O Sandro pediu para encurtar. Medimos as rodadas de 28 e 29/12: o passo que baixa o navegador dos testes de tela e instala as bibliotecas dele levava de 20 segundos a 4 minutos e meio, e era ele que fazia uma das quatro partes dos testes de tela demorar o dobro das outras.

## Decisão

1. **A publicação no teste roda logo que um PR entra na main**, sem esperar a verificação da main. O código é o mesmo que já passou na verificação do PR, porque a proteção da main (decisão 0038) só deixa entrar PR verde e em dia com ela. A verificação da main continua rodando ao lado, como rede de segurança: se ela falhar, o GitHub avisa, e a correção vem antes de qualquer outra tarefa (regra 6). A **produção só aceita uma versão com a verificação da main verde** (conferido em `publicacao-producao.yml`).
2. **O navegador dos testes de tela fica guardado entre as rodadas** (`actions/cache`, pela versão do Playwright), e as bibliotecas que ele usa já vêm no sistema do GitHub. Sem o download, as quatro partes ficam parecidas.
3. **Prévia no teste antes do merge.** Ao abrir um PR, o agente publica a branch no teste (`Publicação no teste › Run workflow`, com `versao` = a branch). O Sandro confere enquanto a verificação do PR roda. A prévia não entra no histórico de versões e não pode ir para a produção (só vai o que está na main). PR que muda o banco (`nucleo/migracoes`) não tem prévia: as migrações rodariam no teste antes do merge. Se o PR não entrar, o agente publica a main de novo no teste.

## O que não mudou

A verificação completa continua rodando em todo PR, e não só no fim do marco: em 28/12 ela pegou defeitos antes de chegarem ao Sandro (a janela do suporte que ficava aberta por cima da tela nova, o texto apagado em Instruções). O merge continua precisando do "ok" do Sandro.

## Resultado esperado

O Sandro vê a mudança no teste uns 3 minutos depois de o PR abrir (prévia) e ela fica de vez uns 3 minutos depois do merge.
