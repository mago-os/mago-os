# Spec da Fase 1: M1 Acesso

Parte da [spec da Fase 1](README.md). Estado em 18/11/2026: **concluído**. As 11 tarefas (M1-01 a M1-11) estão na main e no ar em teste.osmago.com, e o Sandro fez o teste do "Pronto quando" pelo celular em 18/11/2026: entrou com Google e passkey, convidou um funcionário (que aceitou no computador), desconectou um aparelho, desligou o funcionário e viu tudo na auditoria (acesso.entrou, vinculo.convidou, vinculo.aceitou, sessao.encerrou, vinculo.desligou).

**Pronto quando:** o Sandro entra em teste.osmago.com com Google e passkey, convida um funcionário de teste, vê e encerra sessões, e cada uma dessas ações aparece na auditoria. Os testes provam que uma empresa não vê dados da outra.

| Número | Tarefa | Depende de | Tamanho |
| --- | --- | --- | --- |
| M1-01 | Contratos de identidade | M0 | P |
| M1-02 | Empresas e uma pessoa em várias empresas | M1-01 | M |
| M1-03 | Login por e-mail e senha | M1-01 | M |
| M1-04 | Login com Google | M1-03 | P |
| M1-05 | Autenticação em 2 fatores | M1-03 | M |
| M1-06 | Perfis e permissões por módulo | M1-02 | M |
| M1-07 | Convites e desligamento | M1-03, M1-06 | M |
| M1-11 | Convite para criar empresa (pedido do Sandro em 17/11/2026) | M1-07 | M |
| M1-08 | Sessões e aparelhos | M1-03 | M |
| M1-09 | Auditoria à prova de alteração | M1-01 | M |
| M1-10 | Telas de acesso | M1-03 a M1-08 | M |

### M1-01 Contratos de identidade

- [x] Definir na pasta de contratos os formatos de pessoa, empresa, vínculo (pessoa numa empresa, com perfil), sessão e evento de auditoria
- [x] Aprovação do Sandro (é contrato): aprovado em 17/11/2026, ver [decisão 0008](../decisoes/0008-contratos-com-typebox.md)

Pronto quando: os formatos estão aprovados e as outras tarefas usam só eles.

### M1-02 Empresas e uma pessoa em várias empresas

- [x] Criar a empresa 4xpert e o Sandro como Dono da plataforma (comando `pnpm plataforma:iniciar`, que roda de novo para cada empresa dele: Nolask, CandleFast, DFO e outras)
- [x] Estrutura para o mesmo login estar em várias empresas, cada uma com as próprias permissões (o seletor completo fica para a Fase 2)
- [x] A empresa ativa vai junto em cada pedido e o banco só mostra dados dela
- [x] Teste de vazamento com duas empresas e uma pessoa nas duas

Pronto quando: a mesma pessoa em duas empresas nunca vê dados de uma na outra.

### M1-03 Login por e-mail e senha

- [x] Better Auth com e-mail e senha ([decisão 0009](../decisoes/0009-login-com-better-auth.md))
- [x] Bloqueio de senhas que já vazaram na internet e trava após várias tentativas erradas
- [x] Recuperação de senha por link (o envio pelo Resend fica numa tarefa própria; até lá, o link vai para o log no teste)

Pronto quando: entrar, sair e recuperar a senha funcionam, e a trava age após as tentativas erradas.

### M1-04 Login com Google

- [x] Configurar o login Google no console do Google (com o Sandro, em 17/11/2026; ver docs/operacao/acesso.md)
- [x] O convite fica ligado ao e-mail: quem entra com Google precisa usar a conta daquele e-mail
- [x] Pedir só nome, e-mail e foto ([decisão 0010](../decisoes/0010-login-com-google.md))

Pronto quando: o Sandro entra com a conta Google dele.

### M1-05 Autenticação em 2 fatores

- [x] App autenticador e passkey ([decisão 0011](../decisoes/0011-dois-fatores.md))
- [x] Obrigatório para Dono da plataforma e Administrador; o admin pode exigir de todos (a opção existe no banco; a tela de configuração da empresa vem na M1-10)
- [x] Códigos de recuperação e "confiar neste aparelho por 30 dias"

Pronto quando: o Sandro entra com passkey, e um admin sem 2FA não consegue entrar.

### M1-06 Perfis e permissões por módulo

- [x] Perfis Dono da plataforma, Administrador, Gestor de área e Funcionário ([decisão 0012](../decisoes/0012-permissoes.md))
- [x] Ajuste por módulo: ver, criar, editar, aprovar e excluir, com alcance "tudo", "da minha equipe" ou "só meus itens"
- [x] Uma verificação central no núcleo, usada por todas as rotas
- [x] Testes para cada perfil

Pronto quando: um funcionário de teste é barrado no que não foi liberado para ele.

### M1-07 Convites e desligamento

- [x] Admin convida por e-mail, a pessoa aceita e define senha ou entra com Google ([decisão 0015](../decisoes/0015-convites.md); e-mail pelo Resend)
- [x] Desligar uma pessoa corta tudo na hora: login, sessões e chaves ligadas a ela (sem outra empresa, todas as sessões caem; com outra, só saem desta)

Pronto quando: a pessoa desligada perde o acesso no mesmo instante, em todos os aparelhos.

### M1-11 Convite para criar empresa

Entrou em 17/11/2026, a pedido do Sandro, antes do teste final do M1 ([decisão 0016](../decisoes/0016-convite-para-criar-empresa.md)).

- [x] O Dono convida uma conta nova pela tela Empresas (nome e e-mail do responsável)
- [x] O responsável cria a senha, usa o Google do e-mail convidado (ou entra, se já tem conta) e preenche os dados: obrigatórios só o nome no Mago OS e o fuso; empresa com CNPJ ou pessoa física com CPF (conferidos pelos dígitos), razão social e telefone podem ficar para depois
- [x] Quem cria vira administrador; o Dono vê só a lista de contas
- [x] Várias marcas podem ter o mesmo documento, uma conta por marca (opção A do Sandro); CPF tratado como dado pessoal
- [ ] Depois: o administrador completar e corrigir os dados ("Dados da empresa"), incluindo as contas antigas sem documento

Pronto quando: o Sandro convida uma conta nova, a pessoa cria a conta pelo link e entra como administradora, sem o Sandro dentro dela.

### M1-08 Sessões e aparelhos

- [x] Lista de aparelhos conectados, com desconectar um ou todos ([decisão 0013](../decisoes/0013-sessoes-e-aparelhos.md))
- [x] Sessão expira por inatividade (3 dias sem uso; 30 dias no máximo)
- [x] Alerta de login em aparelho novo (aviso no próprio Mago OS; o aviso por e-mail fica para depois da M1-07)
- [x] Correção de 12/12/2026 (cartão #364, pedido do Sandro nos testes do M10): o sistema saía com a pessoa usando. Duas causas: o cookie da sessão não era renovado com o uso (só o prazo no banco), então o navegador o apagava 3 dias depois do login; e a tela mandava para entrar diante de qualquer falha ao conferir a sessão (internet oscilando, o computador voltando do repouso, o servidor reiniciando numa publicação). Agora toda rota que confere a sessão devolve o cookie renovado, e a tela só sai quando o servidor diz que a sessão acabou; numa falha, tenta de novo sem tirar a pessoa da tela

Pronto quando: o Sandro desconecta o celular pelo computador e o celular sai na hora.

### M1-09 Auditoria à prova de alteração

- [x] Registro de quem fez o quê, quando e de onde, incluindo agentes ([decisão 0014](../decisoes/0014-auditoria.md))
- [x] Cada registro encadeado ao anterior, para que qualquer alteração seja percebida
- [x] Cópia guardada fora do alcance de quem administra o sistema (Backblaze com trava compliance de 1 ano)
- [x] Consulta simples para o administrador (rota; a tela vem na M1-10)
- [x] Ajuste de 12/12/2026 (cartão #365, pedido do Sandro nos testes do M10): a ação feita por um agente mostra o nome dele na auditoria, também de agente desligado (antes, só "Agente")

Pronto quando: alterar um registro à mão no banco é detectado pela verificação.

### M1-10 Telas de acesso

- [x] Entrar, 2FA, aceitar convite, meu perfil, minhas sessões e usuários da empresa (aceitar convite, convidar e desligar entraram com a M1-07)
- [x] Pensadas primeiro para o celular, no design aprovado
- [x] Testes de tela com Playwright
- [x] Ajuste de 01/12/2026 (decisão 0067, cartão #285): a tela de permissões da pessoa ganhou pesquisa, filtros, resumo por módulo e o que cada ação faz em cada módulo, e o administrador passou a trocar o perfil e a área de quem já está na empresa
- [x] Ajuste de 02/12/2026 (decisão 0068, cartão #287): a pessoa pode estar em várias áreas, sem limite, como gestora ou membro em cada uma

Pronto quando: o fluxo inteiro do "Pronto quando" do M1 funciona pelo celular.

