# 0151: A memória é do sistema, com uma aba para cada uma, e "Escrever correção"

- **Situação:** aceita (aprovada pelo Sandro em 30/12/2026)
- **Data:** 30/12/2026
- **Complementa:** [0120](0120-memorias-dos-agentes.md), [0123](0123-ficha-viva-do-contato.md),
  [0124](0124-manutencao-da-memoria.md) e [0138](0138-sugerir-correcao-de-contradicao.md)

## Contexto

O Sandro abriu um aviso da madrugada (dois e-mails diferentes no mesmo contato) e quis duas coisas: escrever a correção
com as próprias palavras, em vez de só pedir uma sugestão, e ter um lugar para gerenciar as memórias. A tela já existia,
mas dentro de Agentes e com o nome "Memória dos agentes", e não mostrava o que se sabe dos contatos.

## Decisão

1. **"Memória" é um item do menu**, com o título "Memória da empresa", no endereço `/memoria`. O antigo
   (`/agentes/memoria`, dos avisos já enviados) leva ao novo.
2. **Uma aba para cada memória:** Empresa, Áreas, Contatos, Pessoas e Agentes, com busca, gravar, corrigir e apagar. A
   primeira, "Para revisar", junta o que pede uma decisão: as que esperam aprovação, os achados da madrugada e as que
   estão há mais de 12 meses sem mudar. O aviso da madrugada abre nela.
3. **A aba Contatos mostra os mesmos fatos da ficha** (`GET /contatos/fatos`), sem cópia: o que muda num lugar aparece
   no outro. A busca é por palavras, sem acento, na informação ou no nome do contato.
4. **"Escrever correção"**, ao lado de "Sugerir correção": a pessoa escreve o que está certo, o coordenador traduz em
   mudanças nos fatos (corrigir, apagar e, se ela contou algo novo, um fato novo), a tela mostra como cada um vai ficar,
   e um clique em "Confirmar" faz todas. O texto passa pelo filtro de dados sensíveis antes de ir ao modelo.

**Não muda:** quem vê e quem edita cada memória, o que está guardado e a ficha do contato. A gravação continua pelas
rotas que já existiam, com a mesma auditoria.
