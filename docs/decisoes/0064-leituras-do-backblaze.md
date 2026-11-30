# 0064 Leituras do Backblaze: envio do WAL do teste a cada hora e aviso de falha

- **Data:** 30/11/2026
- **Situação:** aceita (escolhida pelo Sandro no chat em 30/11/2026: "Teste de hora em hora + aviso")
- **Tarefa:** manutenção do backup (M0-11, M6-05)

## Contexto

Em 30/11/2026, às 23h17 UTC, a conta do Backblaze chegou ao limite diário de leituras (Class B) da conta grátis: 2.500 por dia, somando o teste e a produção. Desde então, o envio contínuo do backup (WAL) dos dois ambientes falhou com "Transaction cap exceeded", e a leitura de anexos e de arquivos das conversas também. Os backups completos e os testes de restauração do dia tinham dado certo. O limite volta à 00:00 UTC, e o PostgreSQL reenvia sozinho o que ficou pendente. Ninguém foi avisado da falha.

O maior consumo é o próprio envio do WAL: cada `archive-push` lê o `archive.info` dos 3 depósitos (diário, semanal e mensal). Com `archive_timeout=300` e o banco sempre com alguma atividade, são uns 290 WAL por dia em cada ambiente, umas 870 leituras por ambiente, cerca de 1.740 no total. Somam-se o backup diário, o expire, o teste de restauração de segunda-feira e as leituras de arquivos. Em dia de restauração e de testes, passa do limite.

Em 24/11/2026, o Sandro decidiu usar só a conta grátis do Backblaze por enquanto.

## Decisão

1. **Teste com `archive_timeout=3600`** (no `infra/vps02/compose.yaml`): o teste só tem dados falsos, então a perda máxima de 1 hora não importa. São uns 24 WAL por dia e umas 72 leituras, contra 870 hoje. O total estimado cai para 1.250 a 1.450 leituras por dia, com folga.
2. **Produção continua com `archive_timeout=300`** (perda máxima de uns 5 minutos).
3. **Aviso:** o `recursos.sh` (a cada 5 minutos, vigia "recursos" no Uptime Kuma) avisa "falha" quando o envio do WAL do teste ou da produção falha há mais de 10 minutos (`pg_stat_archiver`: falha mais nova que o último envio bom). O Kuma só avisa quando a situação muda, então a mesma falha não gera aviso a cada 5 minutos.

## O que foi descartado

- **`archive-async` do pgBackRest:** o processo assíncrono sai quando a fila esvazia e lê o `archive.info` de novo a cada execução. Com 1 WAL a cada 5 minutos, a economia seria quase nenhuma.
- **Produção com `archive_timeout=900`:** daria mais folga, mas a perda máxima na produção iria de 5 para 15 minutos.
- **Mandar o WAL só ao depósito diário:** o pgBackRest manda a todos os depósitos configurados, e os backups semanal e mensal precisam do WAL para ficar consistentes (o `archive-copy` exige o `archive-check`). Arriscaria um backup que não restaura.
- **Subir o limite no Backblaze:** custaria uns centavos por mês (US$ 0,004 por 10.000 leituras acima do grátis), mas exige cartão na conta. Fica de reserva.

## Consequências

- Aplicar no teste exige recriar o container do banco do teste (o `archive_timeout` vem da linha de comando, que vale mais que o `ALTER SYSTEM`): uns segundos com o teste fora do ar. A produção e a Ratoeira não mudam.
- O `recursos.sh` da produção (`/opt/mago-os-producao/bin`) é copiado de `infra/vps02/bin/recursos.sh`.
