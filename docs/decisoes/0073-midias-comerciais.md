# 0073 Biblioteca de mídias comercial

- **Data:** 02/12/2026
- **Situação:** aceita (contratos e esta nota aprovados pelo Sandro em 02/12/2026)
- **Tarefa:** M9-05, cartão #292

## Contexto

O SDR (M9-06) e o atendimento precisam mandar fotos de produtos, catálogos e apresentações em PDF, tabelas de preço,
vídeos curtos e áudios no momento certo da conversa. A spec do M9 pede uma biblioteca com a descrição para o agente,
etiquetas, validade e os itens do catálogo ligados.

## Decisão

1. **Os arquivos:** fotos (JPG, PNG, WebP), PDF, vídeo MP4 e áudio (MP3, OGG), até 25 MB (o limite dos anexos e das
   conversas). O formato é conferido também pelos primeiros bytes. O arquivo passa pelo antivírus **na hora do envio**
   (como o logo da M9-02): sem antivírus no ar, o envio é recusado; nada fica guardado sem conferir. Fica no mesmo
   depósito dos anexos (Backblaze), separado por empresa, e conta no espaço que o administrador já vê.
2. **Para o agente:** cada mídia tem o nome, a **descrição obrigatória** (o que é e quando mandar, até 1000 letras),
   etiquetas da empresa e até 20 itens do catálogo ligados.
3. **Validade (opcional):** mídia vencida não aparece para o agente e não pode ser mandada. Uma semana antes de vencer,
   os administradores recebem um aviso (uma vez). Arquivar esconde a mídia sem apagar; apagar de vez não existe (o
   arquivo continua nas conversas em que foi mandado, como cópia da conversa).
4. **Quem mexe:** ver a biblioteca, quem vê vendas; enviar, mudar e arquivar, quem tem `vendas.aprovar` (padrão: o
   administrador), como configurar funis.
5. **Ferramentas dos agentes (regra 12):**
   - `listar_midias` (executa): para os internos, o MCP e também o agente de atendimento dos canais;
   - `enviar_midia` (conversa e mídia, para os internos e o MCP): **pede aprovação por padrão**, como mandar mensagem
     ao contato (sai da empresa);
   - `enviar_midia_ao_cliente` (só o agente de atendimento, na própria conversa): segue o modo do canal. No "responde
     sozinho", a mídia sai na hora; no "sugere", vira uma sugestão com a mídia, que a pessoa envia ou descarta na caixa.
   A mídia sai pelo WhatsApp como foto ou documento, com a legenda, e fica na conversa e na linha do tempo do contato.
   **Ajuste ao construir:** pelo chat do site a mídia ainda não sai (o balão só mostra texto desde o M8-07); o agente
   recebe a recusa e descreve ou manda o link. A sugestão com mídia mostra o nome da mídia na caixa, e o texto vira a
   legenda (pode ficar vazio).
6. **Correção da M9-03 que entra junto:** o agente de atendimento passa a ter de fato `procurar_no_catalogo` e
   `ver_item_do_catalogo` na lista de ferramentas dele (a M9-03 declarou, mas a lista fechada do atendimento não as
   oferecia).
7. **Descrição sugerida pela IA: fica para o M12.** A spec pedia uma descrição gerada pela IA na hora do envio, mas os
   modelos do Mago OS ainda não leem imagens (nenhum provedor está ligado para isso hoje). Ler imagem é o mesmo trabalho
   de "imagens recebidas" do plano, no M12 (agentes mais fortes). Até lá, quem envia escreve a descrição.

## Contratos

`contratos/src/vendas/midias.ts`: `TIPOS_DE_MIDIA`, `TAMANHO_MAXIMO_DA_MIDIA`, `Midia`, `PedidoDeMidia`,
`PedidoDeMudarMidia`, `FiltroDeMidias` e `PedidoDeEnviarMidia`; as três ferramentas em `agentes/internos.ts` e
`mcp/ferramentas.ts`, com as regras em `agentes/regras.ts`.

## O que fica de fora

- A descrição gerada pela IA (item 7).
- Pastas e versões da mesma mídia.
