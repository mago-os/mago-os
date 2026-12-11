# 0092 Caixa única de arquivos recebidos

- **Data:** 11/12/2026
- **Situação:** proposta (aguarda o "ok" do Sandro no PR: mexe no banco com isolamento e nos contratos das ferramentas)
- **Tarefa:** M10-09, cartão #339

## Contexto

Desde a M5-03 (decisão 0034), o arquivo que a pessoa manda pelo Telegram espera 24 horas em `arquivos_do_telegram`
e, quando o agente usa, vira anexo de uma tarefa ou (M10-02) o comprovante de um pedido de reembolso. As próximas
tarefas trazem arquivos por outros canais: o WhatsApp da equipe (M10-10) e o botão de anexar no chat do app (M10-11).
O WhatsApp da Meta entrega um endereço de mídia que vence em minutos, e o app envia o arquivo direto. Os dois
precisam guardar os bytes; o Telegram, não (o bot baixa pelo número do arquivo a qualquer hora).

## Decisão

1. **Uma caixa só, `arquivos_recebidos`**, a mesma tabela renomeada: os arquivos que já existiam continuam com os
   mesmos ids (os pedidos de aprovação e os reembolsos que apontam para eles seguem valendo) e passam a ser do canal
   `telegram`. A coluna `canal` diz por onde chegou: `telegram`, `whatsapp` ou `app`.
2. **De onde vêm os bytes:** o Telegram guarda só o número no canal (`id_no_canal`, `[sensivel]`), baixado na hora do
   uso, como antes. WhatsApp e app guardam o arquivo no depósito, em `caixa/<empresa>/<arquivo>`. O banco confere que
   o caminho é sempre o da própria empresa e do próprio arquivo, que só o Telegram tem número e que nunca há os dois.
3. **Mesmas regras para todos os canais:** espera 24 horas; só quem mandou vê e usa (a consulta filtra pela empresa
   ativa e pela pessoa); o antivírus confere antes do uso (o anexo passa pela quarentena; o comprovante, pelo
   antivírus e pelo tipo real nos primeiros bytes); programa (pela extensão ou pelo tipo) e arquivo acima de 25 MB
   (o limite dos anexos) não entram. O Telegram continua limitado a 20 MB pelo próprio Telegram.
4. **Um uso por arquivo:** anexado vira `anexado`, e o comprovante de reembolso vira a situação nova `usado` (antes, o
   arquivo do comprovante continuava esperando e podia ser anexado também). Os comprovantes que já existiam passam a
   `usado` na migração. A segunda tentativa, mesmo ao mesmo tempo, é recusada (a linha é travada e conferida de novo).
5. **O guardado sai do depósito** quando é usado (a cópia que vale é a do anexo ou a do comprovante) e quando vence,
   pela fila dos arquivos para apagar, que já existia para os anexos. A fila dos anexos passa a vencer os arquivos da
   caixa (`empresas_com_anexos_para_cuidar()` também acha os guardados vencidos); a verificação do Telegram continua
   vencendo os dela. Um arquivo com pedido de aprovação para anexar esperando decisão não vence, como antes.
6. **Ferramentas:** `arquivos_recebidos` mostra também o canal; `anexar_arquivo` e `pedir_reembolso` aceitam arquivo de
   qualquer canal, e as mensagens dizem o canal certo ("mande de novo pelo WhatsApp"). O anexo guarda o canal
   (`anexos.canal` aceita `whatsapp`, e a tela mostra "pelo WhatsApp"); a auditoria registra a origem pelo canal (o
   chat do app conta como o painel). O aviso de arquivo bloqueado pelo antivírus continua indo pelo Telegram só para o
   que veio pelo Telegram (o bloqueio já gera o aviso no app para todos).
7. **Quem guarda:** `guardarArquivoRecebido` (em `nucleo/src/anexos/caixa.ts`) é o caminho único para o WhatsApp
   (M10-10) e o app (M10-11) porem um arquivo na caixa.

8. **Compatível com a versão anterior da API** (decisão 0044), que roda sobre o banco novo durante a publicação: a
   visão `arquivos_do_telegram` (com a permissão e a RLS de quem consulta, sem DELETE) mostra só os arquivos do
   Telegram com os nomes antigos; o `canal` tem o padrão `telegram` para o que ela grava; e
   `reembolsos.arquivo_do_telegram_id` fica com o nome, valendo para qualquer canal. A visão e o padrão saem numa
   migração futura, quando a produção já estiver nesta versão.

## Alternativas descartadas

- **Uma tabela nova ao lado da do Telegram:** duas caixas com as mesmas regras, e as ferramentas teriam de procurar
  nas duas. Renomear mantém os ids e os dados sem copiar nada.
- **Baixar também o Telegram na chegada:** gastaria depósito com arquivos que muitas vezes nunca são usados; o número
  no Telegram continua valendo pelo tempo da caixa.
- **Deixar o comprovante também virar anexo:** a spec pede um uso por arquivo; quem quiser o comprovante na tarefa
  manda o arquivo de novo.

## Consequências

- Os contratos de `arquivos_recebidos`, `anexar_arquivo` e `pedir_reembolso` (descrições congeladas) mudaram; o
  `ver_tarefa` do MCP mudou porque o anexo ganhou o canal `whatsapp`.
- `ArquivoDoTelegram` saiu dos contratos (não era usado) e deu lugar a `ArquivoRecebido`, em
  `contratos/src/canais/arquivos-recebidos.ts`, com `textoDoArquivoParaOAgente` agora por canal.
- A M10-10 e a M10-11 só precisam receber o arquivo e chamar `guardarArquivoRecebido`.
