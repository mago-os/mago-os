# 0119 Apagar o anexo do chamado

- **Data:** 16/12/2026
- **Situação:** proposta (aguarda o "ok merge" do Sandro)
- **Origem:** teste do print no "Falar com o suporte" (decisão 0116). O Sandro perguntou como apagar uma imagem já
  mandada; não havia jeito. Ele aprovou o desenho abaixo.

## Contexto

Os anexos do chamado (decisão 0102) não tinham DELETE: depois de enviado, o arquivo ficava para sempre, no chamado da
equipe, no portal do cliente e em "Meus pedidos ao suporte". Um print que mostrou dado de cliente por engano não tinha
como sair.

## Decisão

1. **Quem apaga:** quem anexou apaga o próprio arquivo (a pessoa da equipe, o cliente pelo portal, quem pediu ajuda ao
   suporte). O administrador e o gestor do atendimento (quem tem "aprovar" no atendimento) apagam qualquer anexo dos
   chamados que veem. O membro não apaga o arquivo de outra pessoa, e o cliente não apaga o da equipe. Vale também no
   chamado fechado: o motivo mais comum (um dado à mostra) não depende da situação.
2. **O que acontece:** o registro sai do banco, e um gatilho põe o arquivo na mesma fila que apaga do depósito os
   anexos das tarefas (`arquivos_para_apagar`). A linha do tempo ganha o acontecimento "apagou_anexo" (só o id e o
   formato nos detalhes), que o portal e "Meus pedidos ao suporte" mostram como "apagou um arquivo". A ação vira evento
   de auditoria (`chamado.apagou_anexo`, `portal.apagou_anexo` e `suporte.apagou_anexo`), sem o nome do arquivo.
3. **Rotas:** `DELETE /atendimento/chamados/:id/anexos/:anexo` (pede "criar", como anexar, e devolve a ficha),
   `DELETE /publico/portal/:endereco/chamados/:id/anexos/:anexo` (sessão do cliente, devolve o chamado) e
   `DELETE /suporte/pedidos/:id/anexos/:anexo` (só a própria pessoa, 204). Quem não vê o chamado recebe 404; quem vê e
   não pode apagar aquele arquivo, 400 com o motivo.
4. **Telas:** um "Apagar" na lista "Anexos" da ficha do chamado, ao lado do anexo do portal e na faixa e no visor de
   "Imagens do pedido", sempre com confirmação. O botão só aparece para quem pode.
5. **Contratos:** o `enviadoPor` do anexo do chamado ganha o `id` de quem anexou (para a tela saber se foi a própria
   pessoa), e o anexo no portal ganha `meu`. Sem quebrar quem já usa a API (campos novos).

## Consequências

- Migração 0117: a política de DELETE na empresa ativa, o gatilho que manda o arquivo para a fila e o tipo novo na
  linha do tempo. Não muda o isolamento entre empresas.
- A ferramenta `ver_chamado` dos agentes passa a devolver o `id` de quem anexou (assinatura congelada atualizada).
  Apagar não vira ferramenta dos agentes.
