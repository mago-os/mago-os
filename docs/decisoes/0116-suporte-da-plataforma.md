# 0116 Atendimento: o "Falar com o suporte" vira chamado na Mago Plataforma

- **Data:** 15/12/2026
- **Situação:** proposta (M11-13 iniciada pelo Sandro em 15/12/2026; caminho escolhido por Claude e avisado no mesmo dia)
- **Tarefa:** M11-13, cartão #393

## Contexto

A spec da M11-13 pede um botão "Falar com o suporte" no menu de ajuda e no aviso de erro, que abra um chamado no
service desk da Mago Plataforma com a tela, o erro, o número de rastreio e os últimos passos; o Dono (e quem ele puser
na fila) atende pela mesma tela de chamados, e quem abriu acompanha pelo próprio Mago OS. A Mago Plataforma não é uma
empresa no banco (decisão 0069): não existe lugar para os chamados dela.

## Decisão

1. **O Dono escolhe uma empresa dele para atender o suporte da plataforma** (Regras da plataforma > Suporte da
   plataforma), entre as empresas em que é administrador. A escolha fica em `acesso.regras_da_plataforma`
   (`empresa_do_suporte_id`), e só muda pela função `mudar_empresa_do_suporte`, que confere o Dono e o vínculo de
   administrador. Os chamados ficam nessa empresa, com a fila, a distribuição, o prazo, o painel e as notas de lá:
   nada novo para atender, e o "nada sem dono" vem da distribuição que já existe.
2. **O chamado tem a origem `plataforma`** e guarda quem pediu (`pessoa_solicitante_id`), a empresa de onde pediu
   (`empresa_de_origem_id`) e o contexto (`contexto_do_pedido`: a tela, o número de rastreio e os últimos passos). O
   contato é o da pessoa pelo e-mail (achado ou criado na empresa do suporte). O texto do chamado leva também esse
   contexto, para quem atende ler sem abrir nada.
3. **Quem pediu acompanha em "Meus pedidos ao suporte"** (`/suporte`), com a linha do tempo pública (a mesma do
   portal): a abertura, as respostas, as próprias mensagens e a mudança de situação. As rotas `/suporte/*` são da
   própria pessoa (como `/conta`): rodam dentro da empresa do suporte e filtram pela pessoa da sessão. A empresa de
   onde ela pediu não guarda nem vê nada.
4. **A resposta do suporte** sai "Pelo Mago OS": fica no chamado, e quem pediu recebe um e-mail com a resposta e o link
   do pedido. A mensagem de quem pediu avisa o responsável no sino. No chamado encerrado, a mensagem abre outro, que
   segue com quem pediu.
5. **Os últimos passos** são os endereços das últimas 10 telas abertas na aba, sem o que vem depois do "?": nada do
   que a pessoa digitou. A janela diz o que vai junto.
6. **Sem empresa escolhida, o botão não aparece** e a rota recusa o pedido. Limites: 5 pedidos e 60 mensagens por
   pessoa a cada hora.
7. **Sem ferramenta nova para os agentes:** o chamado é um chamado comum da empresa do suporte, e os agentes dela já
   leem e respondem chamados. Abrir pedido de ajuda é coisa de pessoa.
8. **O print da tela vai junto** (acrescentado em 16/12/2026, a pedido do Sandro): o pedido e as respostas aceitam até 5
   imagens de cada vez, coladas (Cmd + V ou Ctrl + V), tiradas da própria aba pelo botão "Tirar print desta tela" (a
   captura do navegador, que pede licença a cada vez e some onde não existe, como no iPhone) ou anexadas. A pessoa vê
   cada imagem antes de mandar e pode tirá-la, porque a tela pode ter dados de clientes. As imagens viram anexos do
   chamado na empresa do suporte, em nome do contato de quem pediu, com o formato conferido, o antivírus, até 25 MB
   cada e 20 por pessoa a cada hora; só quem pediu e a equipe do suporte as abrem. Em "Meus pedidos ao suporte", todas as
   imagens do pedido ficam num quadro só, "Imagens do pedido", numa faixa que rola na horizontal, com miniaturas do
   mesmo tamanho, quem anexou e quando; a imagem abre grande na própria tela, com setas para a próxima e a anterior, e o
   histórico só diz quando as imagens chegaram. Na ficha do chamado, a
   equipe vê a lista dos arquivos (nome, quem anexou, quando e o tamanho), que abrem no clique. "Meus pedidos ao
   suporte" está no menu quando o suporte está no ar.

## Consequências

- O suporte da plataforma usa tudo o que o M11 construiu, sem uma caixa à parte.
- Seis ferramentas dos agentes mudaram de assinatura só porque a origem do chamado ganhou o valor `plataforma`.
- Quando o revendedor chegar (Fase 2), a escolha pode virar uma por revendedor.
