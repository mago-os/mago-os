# 0069 Área "Mago Plataforma" para o Dono, fora das empresas

- **Data:** 02/12/2026
- **Situação:** proposta (decisão do Sandro em 01/12/2026, no plano; spec do M9 aprovada em 02/12/2026; o merge espera o ok escrito dele)
- **Tarefa:** M9-01, cartão #281

## Contexto

Até aqui, o Dono da plataforma via as telas de administração da plataforma misturadas ao menu da empresa aberta: o
item "Empresas" (lista de contas, convites e o freio "Parar todos os agentes" de todas as empresas) e o cartão
"Plataforma inteira" dentro da tela Segurança da empresa. Um erro numa tela de cliente podia levar a mexer na
plataforma, e o contrário. O Sandro decidiu em 01/12/2026 que a administração da plataforma fica numa área à parte,
escolhida no seletor de empresas, e que ela não é uma empresa no banco.

## Decisão

1. **Uma área da tela, não uma empresa.** A Mago Plataforma são as telas em `/plataforma/*`. Não há linha em
   `empresas`, nem vínculo, nem empresa ativa nova: a empresa ativa da sessão continua a mesma, e nenhuma rota de
   empresa passa a aceitar a plataforma. Escolher a Mago Plataforma só leva ao endereço dela.
2. **Só o Dono vê.** O seletor de empresas mostra "Mago Plataforma" no fim da lista só para quem tem o papel de Dono,
   mesmo que ele esteja numa empresa só (ou em nenhuma). Os outros não veem a opção, e o endereço `/plataforma/*`
   abre o Início para eles. As rotas da API continuam exigindo o Dono, como já faziam (`/api/plataforma/*`).
3. **O menu da área tem só a plataforma:** Empresas (`/plataforma/empresas`, com a lista, os convites e o freio de
   todas as empresas) e Regras da plataforma (`/plataforma/regras`, a regra "Administradores e Dono só com
   passkey"). Ali não aparecem o "Falar com o mago", a busca, o sino, os avisos da empresa nem o menu de baixo do
   celular, porque são coisas de dentro de uma empresa. No celular, os dois itens ficam na faixa de cima.
4. **O menu da empresa perde as telas do Dono:** o item "Empresas" sai, e a tela Segurança mostra só as regras da
   empresa (o Dono vê Segurança como qualquer pessoa, pela permissão dele na empresa).
5. **Voltar para uma empresa:** escolher uma empresa no seletor estando na Mago Plataforma abre o Início dela (mesmo
   que já fosse a ativa). O endereço antigo `/empresas` leva para `/plataforma/empresas`.
6. **O que vem depois:** a M9-02 troca o seletor pelo canto do menu (com o logo e o nome do Mago na área da
   plataforma). Revenda, suporte com registro, cobrança e exclusão ou exportação de empresa entram nesta área nos
   marcos seguintes.

## O que fica de fora

- Mudança no banco ou nas permissões: nenhuma. A área usa as rotas que já existem.
- O Dono entrar nas empresas das quais não é membro: continua proibido (o suporte com registro fica para depois).
