# 0138 "Sugerir correção" nas contradições da ficha do contato

- **Data:** 23/12/2026
- **Situação:** aceita (aprovada pelo Sandro em 23/12/2026)
- **Tarefa:** melhoria pedida no teste do marco do M12 (passo 1.16 do plano de teste)

## Contexto

Os "Achados da madrugada" (decisão 0124) e "o que está faltando" na ficha (decisão 0123) apontam as contradições dos
fatos de um contato, mas só apontam: a pessoa precisava abrir a ficha, achar os fatos que brigam e corrigir ou apagar
cada um à mão. O Sandro pediu um botão para o coordenador analisar e sugerir a correção.

## Decisão

1. **Botão "Sugerir correção"** em cada contradição, nos Achados da madrugada e em "o que está faltando" na ficha (só
   para quem pode editar o contato).
2. **O coordenador só sugere.** A rota `POST /contatos/:id/ficha/sugestao` (permissão de editar contatos) manda ao
   coordenador o ponto de atenção e os fatos que valem, com quem disse, quando, quantas vezes e as frases de onde
   saíram. Ele devolve, para cada fato envolvido, **corrigir** (com o texto novo), **apagar** ou **manter**, com o
   motivo; e, quando os fatos não bastam, o que é preciso **confirmar** com o cliente ou a equipe, sem inventar.
3. **Nada muda sem a pessoa.** Cada sugestão tem Aceitar (o texto novo fica num campo editável), Apagar direto e
   Ignorar. Aceitar usa as rotas que já existem de corrigir e apagar fato, com a auditoria delas (`fato.corrigiu`,
   `fato.apagou`, em nome da pessoa). O pedido em si vira `fato.pediu_sugestao`, só com ids.
4. **Travas, sem IA:** só valem fatos que existem (F que não existe é descartado), um item por fato, "corrigir" sem
   texto novo vira "manter", e o filtro de dados sensíveis passa no texto novo, no motivo e no "confirmar".
5. **Gasto:** só quando alguém clica, pelo modelo do coordenador e dentro do teto de gasto dele (regra 14, qualquer
   conta). Sem conta, sem modelo ou com o teto batido, a tela avisa "O coordenador não pode sugerir agora" e a pessoa
   corrige à mão. Nunca roda de madrugada.

## Consequências

- Contrato novo: `PedidoDeSugestaoDeCorrecao`, `SugestaoDeCorrecao` e a ação de auditoria `fato.pediu_sugestao`.
- Sem mudança no banco.
- A contradição some dos Achados na noite seguinte, quando a ficha refeita deixar de apontá-la.
