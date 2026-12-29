/**
 * A sugestão pedida pelo botão (decisão 0150): com a opção "sugerir sozinho" do canal desligada e a conversa com a
 * equipe, quem responde pede uma sugestão ao agente quando quiser. A execução é a mesma da sugestão automática (M8-06,
 * tipo "sugerir"); muda só quem a pede, e por isso o agente age com a permissão dessa pessoa.
 */
import type pg from "pg";
import { haParadaAtiva } from "../agentes/parada.ts";
import { RecusaDasConversas } from "./servico.ts";

/** O que a tela precisa saber: se o botão aparece e como está o último pedido. */
export interface SugestaoPedida {
  /** O botão aparece: a opção do canal está desligada, a conversa está com a equipe e o agente está no ar. */
  pode: boolean;
  /** Um pedido na fila ou rodando, ainda sem a sugestão. */
  escrevendo: boolean;
  /** O último pedido (dos últimos minutos) terminou sem sugestão, com o motivo quando foi uma falha. */
  semSugestao: { motivo: string | null } | null;
}

/** Depois disto, um pedido antigo não conta mais (nem como "escrevendo", nem como falha). */
const MINUTOS_DO_PEDIDO = 10;

interface Situacao {
  situacao: string;
  com_agente: boolean;
  modo: string;
  sugere_sozinho: boolean;
  agente_id: string | null;
  agente_situacao: string | null;
  responsavel_id: string | null;
  especialista_parado: boolean;
}

async function lerSituacao(c: pg.PoolClient, conversaId: string, travar: boolean): Promise<Situacao | null> {
  const r = await c.query<Situacao>(
    `select cv.situacao, cv.com_agente, cn.modo, cn.sugerir_com_pessoa as sugere_sozinho,
            a.id as agente_id, a.situacao as agente_situacao, a.responsavel_id,
            (cv.agente_atual_id is not null and ea.situacao is distinct from 'ativo') as especialista_parado
       from conversas_com_contatos cv
       join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
       left join agentes ea on ea.id = cv.agente_atual_id and ea.empresa_id = cv.empresa_id
       left join agentes a on a.empresa_id = cv.empresa_id
                          and a.id = case when ea.situacao = 'ativo' then ea.id else agente_geral_do_canal(cn.id) end
      where cv.id = $1 and cv.empresa_id = empresa_ativa()${travar ? " for update of cv" : ""}`,
    [conversaId],
  );
  return r.rows[0] ?? null;
}

/** Por que não dá para pedir agora; nulo quando dá. */
async function porQueNao(c: pg.PoolClient, s: Situacao): Promise<string | null> {
  if (s.situacao === "resolvida") return "Reabra a conversa antes.";
  if (s.com_agente) return "O agente está atendendo esta conversa: ele já responde sozinho.";
  if (!s.agente_id || s.modo === "so_pessoas") return "Este canal não tem um agente que responda.";
  if (s.sugere_sozinho) return "Neste canal, o agente já sugere sozinho a cada mensagem.";
  if (s.agente_situacao !== "ativo" || !s.responsavel_id || (await haParadaAtiva(c)))
    return "O agente deste canal está pausado ou parado.";
  return null;
}

/** O último pedido de sugestão desta conversa, dos últimos minutos. */
async function ultimoPedido(c: pg.PoolClient, conversaId: string) {
  const r = await c.query<{ situacao: string; resumo: string | null; sugeriu: boolean }>(
    `select e.situacao, e.resumo,
            exists (select 1 from sugestoes_de_resposta s
                     where s.execucao_id = e.id and s.empresa_id = e.empresa_id) as sugeriu
       from execucoes_de_agente e
      where e.conversa_com_contato_id = $1 and e.empresa_id = empresa_ativa() and e.tipo_de_atendimento = 'sugerir'
        and e.criada_em > now() - make_interval(mins => $2)
      order by e.criada_em desc, e.id desc limit 1`,
    [conversaId, MINUTOS_DO_PEDIDO],
  );
  return r.rows[0] ?? null;
}

const emAndamento = (situacao: string) => situacao === "na_fila" || situacao === "rodando";

export async function lerSugestaoPedida(c: pg.PoolClient, conversaId: string): Promise<SugestaoPedida> {
  const s = await lerSituacao(c, conversaId, false);
  if (!s || (await porQueNao(c, s)) !== null) return { pode: false, escrevendo: false, semSugestao: null };
  const p = await ultimoPedido(c, conversaId);
  if (!p || p.sugeriu) return { pode: true, escrevendo: false, semSugestao: null };
  if (emAndamento(p.situacao)) return { pode: true, escrevendo: true, semSugestao: null };
  return {
    pode: true,
    escrevendo: false,
    semSugestao: { motivo: p.situacao === "concluida" ? null : p.resumo },
  };
}

/**
 * Põe o pedido na fila e devolve a execução a acordar. Nulo quando já há um pedido em andamento (o segundo clique não
 * gasta de novo).
 */
export async function pedirSugestao(
  c: pg.PoolClient,
  conversaId: string,
  pessoaId: string,
): Promise<string | null> {
  const s = await lerSituacao(c, conversaId, true);
  const recusa = s ? await porQueNao(c, s) : "Conversa não encontrada.";
  if (!s || recusa) throw new RecusaDasConversas(recusa ?? "Conversa não encontrada.");
  const p = await ultimoPedido(c, conversaId);
  if (p && !p.sugeriu && emAndamento(p.situacao)) return null;
  // O especialista foi pausado ou desligado com a conversa (M9-07): ela volta ao agente geral.
  if (s.especialista_parado)
    await c.query(
      "update conversas_com_contatos set agente_atual_id = null where id = $1 and empresa_id = empresa_ativa()",
      [conversaId],
    );
  const r = await c.query<{ id: string }>(
    `insert into execucoes_de_agente (empresa_id, agente_id, pedido_por, origem, conversa_com_contato_id,
                                      leu_texto_de_outros, tipo_de_atendimento)
     values (empresa_ativa(), $1, $2, 'atendimento', $3, true, 'sugerir')
     on conflict (conversa_com_contato_id) where situacao = 'na_fila' do nothing
     returning id`,
    [s.agente_id, pessoaId, conversaId],
  );
  // Outro trabalho do agente nesta conversa ainda espera na fila (o resumo da passagem, um follow-up).
  if (!r.rows[0])
    throw new RecusaDasConversas(
      "O agente ainda está terminando outro trabalho nesta conversa. Tente de novo em alguns segundos.",
    );
  return r.rows[0].id;
}
