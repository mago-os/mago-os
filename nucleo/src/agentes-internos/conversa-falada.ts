/**
 * A conversa falada com o coordenador (M12-15, decisão 0133). Por voz, a ferramenta de dinheiro, de envio para fora
 * ou de apagar não roda: o núcleo guarda a chamada exata (a ferramenta, os parâmetros e o hash, como nas aprovações) e
 * a pessoa confirma falando ou no cartão. Uma ação guardada por conversa de cada vez; qualquer outra mensagem cancela.
 * Quem confirma e roda a chamada é o confirmar-por-voz.ts.
 */
import {
  type ConfirmacaoDeVoz,
  MINUTOS_PARA_CONFIRMAR,
  type SituacaoDaConfirmacao,
} from "@mago-os/contratos";
import type pg from "pg";
import { conferenciaDe, resumoDaAcao } from "../agentes/regras.ts";
import { comEmpresa } from "../empresa.ts";
import type { ContextoDaFerramenta, ResultadoDaFerramenta } from "./ferramentas.ts";

interface LinhaDaConfirmacao {
  id: string;
  conversa_id: string;
  pessoa_id: string;
  agente_id: string;
  execucao_id: string | null;
  ferramenta: string;
  parametros: Record<string, unknown>;
  conferencia: string;
  resumo: string;
  situacao: SituacaoDaConfirmacao;
  observacao: string | null;
  criada_em: Date;
  vence_em: Date;
  decidida_em: Date | null;
}

export type ConfirmacaoGuardada = ConfirmacaoDeVoz & {
  pessoaId: string;
  agenteId: string;
  execucaoId: string | null;
  parametros: Record<string, unknown>;
  conferencia: string;
  venceEm: string;
};

const paraConfirmacao = (l: LinhaDaConfirmacao): ConfirmacaoGuardada => ({
  id: l.id,
  conversaId: l.conversa_id,
  ferramenta: l.ferramenta,
  resumo: l.resumo,
  situacao: l.situacao,
  observacao: l.observacao,
  criadaEm: l.criada_em.toISOString(),
  decididaEm: l.decidida_em?.toISOString() ?? null,
  pessoaId: l.pessoa_id,
  agenteId: l.agente_id,
  execucaoId: l.execucao_id,
  parametros: l.parametros,
  conferencia: l.conferencia,
  venceEm: l.vence_em.toISOString(),
});

/** O que vai para a tela (sem os parâmetros). */
export function confirmacaoParaATela(c: ConfirmacaoGuardada): ConfirmacaoDeVoz {
  return {
    id: c.id,
    conversaId: c.conversaId,
    ferramenta: c.ferramenta,
    resumo: c.resumo,
    situacao: c.situacao,
    observacao: c.observacao,
    criadaEm: c.criadaEm,
    decididaEm: c.decididaEm,
  };
}

/** A pessoa falou a última mensagem da conversa (a resposta a ela segue as regras da conversa falada). */
export async function ultimaFoiFalada(c: pg.PoolClient, conversaId: string): Promise<boolean> {
  const r = await c.query<{ por_voz: boolean }>(
    `select por_voz from mensagens_de_conversa where conversa_id = $1 and empresa_id = empresa_ativa()
        and autor_pessoa_id is not null order by criada_em desc limit 1`,
    [conversaId],
  );
  return r.rows[0]?.por_voz === true;
}

/**
 * Decisão 0146: a pessoa que pediu está nesta conversa dentro do Mago OS (a última mensagem dela veio do app, por
 * escrito ou falada). Então o que pede aprovação vira confirmação na própria conversa.
 */
export async function pessoaEstaNaConversa(
  c: pg.PoolClient,
  conversaId: string,
  pessoaId: string,
): Promise<boolean> {
  const r = await c.query<{ canal: string; autor_pessoa_id: string }>(
    `select m.canal, m.autor_pessoa_id from mensagens_de_conversa m
       join conversas v on v.id = m.conversa_id and v.empresa_id = m.empresa_id
      where m.conversa_id = $1 and m.empresa_id = empresa_ativa() and m.autor_pessoa_id is not null
        and v.pessoa_id = $2
      order by m.criada_em desc limit 1`,
    [conversaId, pessoaId],
  );
  const l = r.rows[0];
  return l?.canal === "app" && l.autor_pessoa_id === pessoaId;
}

/**
 * Cancela a ação guardada da conversa (a pessoa mandou outra mensagem, ou uma ação nova chegou). Também marca como
 * cancelada a que passou do prazo. Devolve as canceladas agora.
 */
export async function cancelarPendentes(
  c: pg.PoolClient,
  conversaId: string,
  observacao: string,
): Promise<number> {
  const r = await c.query(
    `update confirmacoes_de_voz set situacao = 'cancelada', decidida_em = now(), observacao = $2
      where conversa_id = $1 and empresa_id = empresa_ativa() and situacao = 'pendente'`,
    [conversaId, observacao],
  );
  return r.rowCount ?? 0;
}

/** As ações guardadas mais recentes da conversa, para os cartões (a vencida aparece como cancelada). */
export async function listarConfirmacoes(c: pg.PoolClient, conversaId: string): Promise<ConfirmacaoDeVoz[]> {
  await c.query(
    `update confirmacoes_de_voz set situacao = 'cancelada', decidida_em = now(),
        observacao = 'Passou o prazo para confirmar.'
      where conversa_id = $1 and empresa_id = empresa_ativa() and situacao = 'pendente' and vence_em <= now()`,
    [conversaId],
  );
  const r = await c.query<LinhaDaConfirmacao>(
    `select * from confirmacoes_de_voz where conversa_id = $1 and empresa_id = empresa_ativa()
      order by criada_em desc limit 10`,
    [conversaId],
  );
  return r.rows.map((l) => confirmacaoParaATela(paraConfirmacao(l)));
}

/** A ação guardada, travada para a decisão (dois "sim" ao mesmo tempo não rodam duas vezes). */
export async function buscarConfirmacaoParaDecidir(
  c: pg.PoolClient,
  id: string,
): Promise<ConfirmacaoGuardada | null> {
  const r = await c.query<LinhaDaConfirmacao>(
    "select * from confirmacoes_de_voz where id = $1 and empresa_id = empresa_ativa() for update",
    [id],
  );
  const l = r.rows[0];
  return l ? paraConfirmacao(l) : null;
}

export async function marcarConfirmacao(
  c: pg.PoolClient,
  id: string,
  situacao: Exclude<SituacaoDaConfirmacao, "pendente">,
  observacao: string | null,
): Promise<void> {
  await c.query(
    `update confirmacoes_de_voz set situacao = $2, observacao = $3, decidida_em = coalesce(decidida_em, now())
      where id = $1 and empresa_id = empresa_ativa()`,
    [id, situacao, observacao],
  );
}

/**
 * Guarda a chamada e devolve ao modelo que ela espera o "sim". A anterior da conversa, se houver, é cancelada: uma
 * ação de cada vez.
 */
export async function guardarParaConfirmar(
  ctx: ContextoDaFerramenta,
  falada: { conversaId: string; pessoaId: string },
  ferramenta: string,
  parametros: Record<string, unknown>,
): Promise<ResultadoDaFerramenta> {
  const guardada = await comEmpresa(ctx.poolApp, ctx.empresaId, async (c) => {
    await cancelarPendentes(c, falada.conversaId, "Chegou outra ação para confirmar.");
    const resumo = (await resumoDaAcao(c, ferramenta, parametros)).slice(0, 300);
    const r = await c.query<{ id: string }>(
      `insert into confirmacoes_de_voz (empresa_id, conversa_id, pessoa_id, agente_id, execucao_id, ferramenta,
          parametros, conferencia, resumo, vence_em)
        values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, now() + make_interval(mins => $9))
        returning id`,
      [
        falada.conversaId,
        falada.pessoaId,
        ctx.agente.id,
        ctx.semExecucao ? null : ctx.execucao.id,
        ferramenta,
        parametros,
        conferenciaDe(parametros),
        resumo,
        MINUTOS_PARA_CONFIRMAR,
      ],
    );
    return { id: (r.rows[0] as { id: string }).id, resumo };
  });
  return {
    conteudo: {
      acaoGuardada: guardada.id,
      resumo: guardada.resumo,
      aviso:
        "A ação não rodou: está guardada esperando a confirmação da pessoa, e a tela lê este resumo para ela. Responda só que está esperando a confirmação. Não chame a ferramenta de novo.",
    },
  };
}
