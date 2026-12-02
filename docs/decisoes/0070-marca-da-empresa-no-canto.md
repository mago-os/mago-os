# 0070 Marca da empresa no canto do menu, última empresa usada e o botão do mago

- **Data:** 02/12/2026
- **Situação:** aceita (decisões do Sandro em 01/12/2026, no plano; contratos e esta nota aprovados por ele em 02/12/2026)
- **Tarefa:** M9-02, cartão #282 (segue a [decisão 0069](0069-area-mago-plataforma.md))

## Contexto

O alto do menu mostra o logo e o texto "Mago OS" para todo mundo, e a empresa aberta aparece num seletor separado na
barra de cima. O Sandro decidiu em 01/12/2026: no canto do menu ficam o logo e o nome da empresa aberta (iniciais sem
logo); clicar ali troca de empresa, com um sinal claro de que dá para trocar; na Mago Plataforma o canto mostra o
Mago; o login abre direto na última empresa usada; e o administrador de cada empresa escolhe o texto e o ícone do
botão "Falar com o mago".

## Decisão

1. **Logo da empresa no banco, numa tabela própria** (`logos_de_empresa`: a imagem, o formato, a impressão digital
   SHA-256 e a data, com `empresa_id`, RLS e a marca `[empresa]`). Uma por empresa. Fica no banco, e não no Backblaze,
   porque é pequeno (até 1 MB) e aparece em toda tela: no Backblaze cada abertura gastaria leituras da conta grátis
   (decisão 0064). O navegador guarda a imagem por um ano, pelo endereço com a versão (os 16 primeiros caracteres
   da impressão digital); trocar o logo muda o endereço.
2. **Formatos: PNG, JPG ou WebP, até 1 MB.** O sistema confere o formato pelos primeiros bytes do arquivo, não pelo
   nome. **SVG fica de fora** (a spec falava em "SVG limpo"): um SVG pode levar código, e limpar com segurança exige
   uma biblioteca a mais. Quem só tem SVG exporta em PNG.
3. **Antivírus na hora:** o logo passa pelo ClamAV antes de ser guardado (como os anexos). Se o antivírus estiver
   fora do ar, o envio é recusado com "tente de novo em alguns minutos"; nada fica guardado sem conferir.
4. **Quem troca:** só o administrador (módulo `empresa`, ação `editar`), na tela Dados da empresa, com "Trocar logo"
   e "Tirar logo". Cada troca vai para a auditoria (`empresa.alterou`, campos `logo`), sem a imagem.
5. **Quem vê o logo:** qualquer pessoa com vínculo ativo na empresa. A lista do canto mostra o logo de cada empresa
   da pessoa, e o endereço da imagem confere o vínculo naquela empresa (o banco confere, como no resto).
6. **Última empresa usada, no servidor:** coluna `ultima_empresa_id` em `pessoas` (marca `[pessoal]`), gravada a cada
   troca de empresa. No login, a empresa da sessão nova é: a única, se a pessoa tiver só uma; senão a última usada,
   se o vínculo ainda estiver ativo; senão a primeira em ordem alfabética. Assim toda sessão nasce com empresa, e a
   tela "Escolha a empresa" deixa de aparecer. Vale em qualquer aparelho.
7. **Botão "Falar com o mago":** colunas `texto_do_botao_do_mago` (até 30 caracteres; vazio = "Falar com o mago") e
   `icone_do_botao_do_mago` (mago, brilho, conversa, robô, varinha, fone ou lâmpada; padrão mago) em `empresas`.
   Só o administrador muda, nos Dados da empresa, com a auditoria. O atalho Ctrl+J e o botão do mago no centro do
   menu de baixo do celular continuam iguais.
8. **O canto do menu:** logo (ou um quadrado com as iniciais, na cor da tinta) e o nome da empresa aberta; o nome sai
   da barra de cima. Quem tem mais de uma empresa, ou é o Dono, vê uma setinha: clicar abre a lista das empresas,
   cada uma com o logo, o nome e o número do que espera nela, e a Mago Plataforma no fim para o Dono. A lista
   substitui o seletor da barra de cima. Quem tem uma empresa só não vê a setinha, e o canto não abre nada. Na
   Mago Plataforma, o canto mostra o Mago e "Mago Plataforma". No celular, o mesmo canto fica no alto da tela, com
   toques de pelo menos 44 px.
9. **Contratos novos** em `contratos/src/identidade/empresa.ts`: `TIPOS_DE_LOGO`, `TAMANHO_MAXIMO_DO_LOGO`,
   `ICONES_DO_BOTAO_DO_MAGO`, `BotaoDoMago` (com a conferência) e `EmpresaDaPessoa` (o que `/conta/empresas` devolve
   de cada empresa, agora com a versão do logo e o botão do mago).

## Rotas

- `GET /api/conta/empresas`: cada empresa ganha `logo` (versão ou nulo) e `botaoDoMago`.
- `GET /api/conta/empresas/:id/logo?v=<versão>`: a imagem, para quem tem vínculo ativo; cache de um ano. Como as
  outras rotas de `/conta`, é da pessoa (mostra o logo de todas as empresas dela), então não passa pelo verificador
  de permissões da empresa aberta: o banco confere o vínculo (`empresa_ativa()`).
- `POST /api/empresa/logo` (a imagem no corpo) e `POST /api/empresa/logo/remover`: só o administrador.
- `GET /api/empresa/botao-do-mago` (quem vê os dados da empresa) e `POST /api/empresa/botao-do-mago` (só o
  administrador). A tela lê o botão pela lista `/conta/empresas`; o GET fica para a API pública e os agentes.

## O que fica de fora

- O kit de marca completo (cores principal e secundária da empresa e do revendedor): fica para o M14.
- Logo em SVG e recorte da imagem na tela: depois, se fizer falta.
