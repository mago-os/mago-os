# 0100 Verificação: testes de tela em 4 partes e pulados nos PRs só de documentação

- **Data:** 13/12/2026
- **Situação:** proposta (aguarda o "ok merge" do Sandro, que pediu o ajuste em 13/12/2026)
- **Tarefa:** M0-07 (ajuste), cartão #376

## Contexto

A checagem "Testes de tela" (Playwright, celular e computador) levava uns 10 minutos em todo PR, a mais lenta da
verificação, e atrasava o merge. O Sandro perguntou se dava para desligá-la. Desligar tiraria a proteção da main
(decisão 0038): uma tela quebrada entraria sem ninguém ver.

## Decisão

1. **4 partes ao mesmo tempo:** os testes de tela rodam em 4 trabalhos paralelos ("Testes de tela (parte N de 4)"),
   cada um com o próprio banco, e o Playwright divide os arquivos entre eles (`--shard`). O repositório é público, e
   o GitHub Actions não cobra os minutos dele.
2. **A checagem exigida continua:** o trabalho "Testes de tela", que a proteção da main exige, passa a juntar o
   resultado: verde só se as 4 partes passaram.
3. **PR só de documentação pula:** quando o PR muda só `docs/` e arquivos `.md`, as partes não rodam e "Testes de
   tela" fica verde dizendo por quê. Na main, no agendamento semanal e à mão, os testes sempre rodam.
4. Os outros trabalhos ("Tipos, estilo e testes", "Segurança", "Banco novo com a versão anterior") ficam como estão.
