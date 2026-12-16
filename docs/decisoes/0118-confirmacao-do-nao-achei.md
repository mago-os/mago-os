# 0118 O "não achei" da central de ajuda confirma por e-mail que o pedido chegou

- **Data:** 16/12/2026
- **Situação:** proposta (aguarda o "ok merge" do Sandro)
- **Origem:** teste do marco M11 (etapa 5). O Sandro mandou um pedido pelo "não achei" da central de ajuda: o chamado
  abriu, mas o cliente não recebeu nenhum aviso. A spec do M11 não pedia essa confirmação; o Sandro aprovou a melhoria.

## Contexto

O "não achei, falar com a equipe" (M11-06, decisão 0109) abre um chamado com origem central para o contato de quem
pediu e mostra o número na tela. Nenhum e-mail saía: o cliente só ouvia falar do pedido quando a equipe respondia.

O formulário é público e não pede login. Qualquer pessoa pode digitar o e-mail de outra, então um e-mail que repetisse
o texto do visitante deixaria a central servir para mandar mensagens a terceiros em nome da empresa.

## Decisão

1. **Um e-mail de confirmação por pedido**, pela fila dos e-mails ao contato (M10-13), com o tipo novo
   `confirmacao_do_chamado`, ligado ao chamado. Ele vai para o e-mail principal do contato achado ou criado pelo pedido.
2. **Texto fixo:** o assunto é "Recebemos seu pedido (número N)", com o nome e o logo da empresa. O texto diz que a
   equipe vai responder por e-mail, traz o link do chamado no portal quando o contato tem acesso ativo e termina com
   "Se não foi você que fez este pedido, é só ignorar esta mensagem". Nada do que o visitante escreveu vai no e-mail.
3. **Limites:** os mesmos do "não achei" (por endereço de internet e por empresa), que já barram o pedido antes de o
   e-mail entrar na fila.
4. **Só por e-mail:** quem deixa só o WhatsApp não recebe confirmação, porque a mensagem automática pelo WhatsApp tem
   as regras de horário de silêncio e de limite por contato.
5. **Nada sem dono (regra 13):** a confirmação que não sai depois das tentativas avisa quem cuida do chamado, porque a
   resposta por e-mail também não sairia.

## Consequências

- Migração 0116: o tipo novo nas restrições de `emails_aos_contatos` (sem mudar o isolamento entre empresas).
- O contrato `TIPOS_DE_EMAIL_AO_CONTATO` ganha `confirmacao_do_chamado`.
- O chamado não ganha acontecimento novo na linha do tempo: a confirmação é automática e igual para todos.
