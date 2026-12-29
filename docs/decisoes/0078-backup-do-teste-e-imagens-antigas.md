# 0078 Backup do teste só diário e limpeza das imagens antigas

- **Data:** 08/12/2026
- **Situação:** proposta (a opção de ficar no plano grátis do Backblaze foi pedida pelo Sandro em 08/12/2026)
- **Tarefa:** incidente de 08/12/2026 (disco cheio na VPS02)

## Contexto

Em 08/12/2026 o disco da VPS02 chegou a 100% e o teste e a produção caíram (os dois bancos não subiam). Duas causas:

1. **Imagens antigas:** cada publicação baixa a mesma etiqueta de novo, e a imagem anterior fica sem nome. A limpeza
   do `publicar.sh` só olhava as imagens com nome, e 152 imagens sem nome somavam 64 GB.
2. **Backup parado:** a conta grátis do Backblaze (10 GB, dividida entre teste e produção) passou do limite, e desde
   04/12/2026 o Backblaze recusava os envios. O WAL da produção ficou preso no disco (19 GB em 4 dias). Os avisos do
   `recursos.sh` (Backblaze acima de 7 GB e envio falhando) dispararam desde 01/12/2026.

Os dois bancos voltaram sem perda depois de apagar as imagens sem uso (com o ok do Sandro). A trava (Object Lock) de
30 dias impede apagar qualquer arquivo do bucket antes de o lacre vencer.

## Decisão

1. **O `publicar.sh` passa a apagar as imagens sem nome** que não são a atual nem a anterior de nenhum ambiente, além
   das com nome (como já fazia).
   **Correção de 29/12/2026:** a anterior estava sendo apagada. Quando a etiqueta passa para a versão nova, a imagem
   anterior perde o nome, e o Docker não a acha mais por "repositório@sha256"; por isso ela não entrava na lista das
   protegidas. Agora vale também a impressão digital escrita em `estado/anterior`, e o `voltar` baixa a imagem se ela
   faltar. Teste: `testes/src/publicar-limpeza.test.ts`.
2. **O teste guarda só o repo1, por 7 dias** (antes: 30 dias, mais o semanal de 90 dias e o mensal de 1 ano). Os dados
   do teste são falsos. A produção continua igual (30, 90 e 365 dias).
3. **Como:** `BACKUP_DEPOSITOS` no `ambiente.conf` (o teste ganha `/opt/mago-os/ambiente.conf` com `"1"`; a produção
   escreve `"1 2 3"`, que também é o padrão). O `backup.sh` só faz o semanal e o mensal onde estão na lista, e o
   `segredos.sh` só grava no `backup.env` as chaves dos depósitos da lista (um depósito sem tipo no
   `pgbackrest.conf` viraria um depósito local).

## O que fica de fora

- Subir o limite do Backblaze (decisão do Sandro, no painel dele) e voltar ao plano inicial quando ele assinar.
- Apagar os depósitos semanal e mensal antigos do teste: ficam lá até o lacre vencer; depois disso, só com o ok do Sandro.
