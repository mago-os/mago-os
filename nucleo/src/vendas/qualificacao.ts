/**
 * Qualificação por critérios com pontos (M9-12, decisão 0079). Os critérios de cada funil (somando 100), as marcas de
 * cada critério no negócio (a última vale), a nota como soma dos "sim", o aviso de lead quente pela nota da empresa e a
 * regra do lead que fica abaixo dela depois de responder tudo (nutrir, perder ou deixar).
 */
import {
  type LeadFrioDoFunil,
  type MarcaDoCriterio,
  NOTA_DE_LEAD_QUENTE,
  type PedidoDeQualificacaoDoFunil,
  type QualificacaoDoFunil,
  type QualificacaoDoNegocio,
} from "@mago-os/contratos";
import type pg from "pg";
import { avisarPessoas } from "../agenda/servico.ts";
import { entrarNaCadencia } from "./cadencias.ts";
import { pessoaQueCuida } from "./quem-cuida.ts";
import { RecusaDeVendas } from "./recusa.ts";
import { avisarSeFicouQuente, buscarPerfil, exigirNegocio } from "./sdr.ts";
import {
  type AutorDoNegocio,
  buscarNegocio,
  etapaDeFechamento,
  moverNegocio,
  type QuemOlhaNegocios,
  registrarAcontecimento,
} from "./servico.ts";

const TODOS: QuemOlhaNegocios[] = [{ pessoaId: "", alcance: "tudo", areas: [] }];

/** Os motivos de perda que a regra do lead frio usa (os padrões; criados se a empresa os tirou). */
const MOTIVO_FORA_DO_PERFIL = "Não era o perfil";
const MOTIVO_SEM_RESPOSTA = "Parou de responder";

// ---------------------------------------------------------------------------------------------------------------
// A qualificação do funil

export async function qualificacaoDoFunil(
  c: pg.PoolClient,
  funilId: string,
): Promise<QualificacaoDoFunil | null> {
  const f = await c.query<{
    lead_frio: LeadFrioDoFunil["regra"];
    etapa: string | null;
    cadencia: string | null;
    perder: boolean;
  }>(
    `select lead_frio, etapa_de_nutricao_id as etapa, cadencia_de_nutricao_id as cadencia, perder_sem_resposta as perder
       from funis where id = $1 and empresa_id = empresa_ativa()`,
    [funilId],
  );
  const l = f.rows[0];
  if (!l) return null;
  const k = await c.query<{ id: string; nome: string; pergunta: string; pontos: number }>(
    `select id, nome, pergunta, pontos from criterios_de_qualificacao
      where funil_id = $1 and empresa_id = empresa_ativa() order by ordem`,
    [funilId],
  );
  return {
    funilId,
    criterios: k.rows,
    leadFrio: {
      regra: l.lead_frio,
      etapaDeNutricaoId: l.etapa,
      cadenciaDeNutricaoId: l.cadencia,
      perderSemResposta: l.perder,
    },
  };
}

/**
 * Salva a lista inteira dos critérios (os que vêm com id são mantidos, com as marcas; os que saem levam as marcas
 * junto) e a regra do lead frio. As notas dos negócios abertos do funil que já têm marcas são refeitas.
 */
export async function salvarQualificacaoDoFunil(
  c: pg.PoolClient,
  funilId: string,
  p: PedidoDeQualificacaoDoFunil,
): Promise<QualificacaoDoFunil | null> {
  const atual = await qualificacaoDoFunil(c, funilId);
  if (!atual) return null;
  if (p.leadFrio.regra === "nutrir") {
    const e = await c.query(
      "select 1 from etapas_de_funil where id = $1 and funil_id = $2 and empresa_id = empresa_ativa() and tipo = 'aberta'",
      [p.leadFrio.etapaDeNutricaoId, funilId],
    );
    if (!e.rowCount)
      throw new RecusaDeVendas("A etapa de nutrição precisa ser uma etapa aberta deste funil.");
    const k = await c.query(
      "select 1 from cadencias where id = $1 and empresa_id = empresa_ativa() and ativa",
      [p.leadFrio.cadenciaDeNutricaoId],
    );
    if (!k.rowCount) throw new RecusaDeVendas("A cadência de nutrição não existe ou está desligada.");
  }
  const existentes = new Set(atual.criterios.map((x) => x.id));
  const ficam = p.criterios.flatMap((x) => (x.id && existentes.has(x.id) ? [x.id] : []));
  await c.query(
    "delete from criterios_de_qualificacao where funil_id = $1 and empresa_id = empresa_ativa() and not (id = any($2::uuid[]))",
    [funilId, ficam],
  );
  // A ordem é trocada em duas voltas para não bater no limite de 0 a 11 nem no nome único.
  await c.query(
    "update criterios_de_qualificacao set ordem = ordem, nome = '~' || id::text where funil_id = $1 and empresa_id = empresa_ativa()",
    [funilId],
  );
  for (const [ordem, x] of p.criterios.entries()) {
    if (x.id && existentes.has(x.id))
      await c.query(
        `update criterios_de_qualificacao set ordem = $2, nome = $3, pergunta = $4, pontos = $5
          where id = $1 and empresa_id = empresa_ativa()`,
        [x.id, ordem, x.nome.trim(), x.pergunta.trim(), x.pontos],
      );
    else
      await c.query(
        `insert into criterios_de_qualificacao (empresa_id, funil_id, ordem, nome, pergunta, pontos)
         values (empresa_ativa(), $1, $2, $3, $4, $5)`,
        [funilId, ordem, x.nome.trim(), x.pergunta.trim(), x.pontos],
      );
  }
  const n = p.leadFrio;
  await c.query(
    `update funis set lead_frio = $2, etapa_de_nutricao_id = $3, cadencia_de_nutricao_id = $4, perder_sem_resposta = $5,
            atualizado_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [
      funilId,
      n.regra,
      n.regra === "nutrir" ? n.etapaDeNutricaoId : null,
      n.regra === "nutrir" ? n.cadenciaDeNutricaoId : null,
      n.regra === "nutrir" && n.perderSemResposta,
    ],
  );
  // As notas dos negócios abertos com marcas são refeitas com os pontos novos (sem aviso: ninguém marcou nada).
  await c.query(
    `update negocios n set nota = coalesce((select sum(k.pontos)::int from marcas_de_criterio m
                                            join criterios_de_qualificacao k on k.id = m.criterio_id
                                             and k.empresa_id = m.empresa_id
                                           where m.negocio_id = n.id and m.empresa_id = n.empresa_id
                                             and m.marca = 'sim'), 0),
            atualizado_em = now()
      where n.funil_id = $1 and n.empresa_id = empresa_ativa() and n.situacao = 'aberto'
        and exists (select 1 from marcas_de_criterio m where m.negocio_id = n.id and m.empresa_id = n.empresa_id)`,
    [funilId],
  );
  return qualificacaoDoFunil(c, funilId);
}

// ---------------------------------------------------------------------------------------------------------------
// A qualificação do negócio

export async function notaDeLeadQuente(c: pg.PoolClient): Promise<number> {
  return (await buscarPerfil(c)).notaDeLeadQuente ?? NOTA_DE_LEAD_QUENTE;
}

/** A conta da nota: cada critério do funil do negócio, a marca (sem marca: "ainda não sei"), os pontos e quem marcou. */
export async function qualificacaoDoNegocio(
  c: pg.PoolClient,
  negocioId: string,
): Promise<QualificacaoDoNegocio> {
  const r = await c.query<{
    id: string;
    nome: string;
    pergunta: string;
    pontos: number;
    marca: MarcaDoCriterio | null;
    trecho: string | null;
    pessoa_id: string | null;
    pessoa: string | null;
    agente_id: string | null;
    agente: string | null;
    em: Date | null;
  }>(
    `select k.id, k.nome, k.pergunta, k.pontos, m.marca, m.trecho, m.pessoa_id, p.nome as pessoa, m.agente_id,
            a.nome as agente, m.marcada_em as em
       from negocios n
       join criterios_de_qualificacao k on k.funil_id = n.funil_id and k.empresa_id = n.empresa_id
       left join marcas_de_criterio m on m.negocio_id = n.id and m.criterio_id = k.id and m.empresa_id = n.empresa_id
       left join pessoas p on p.id = m.pessoa_id
       left join agentes a on a.id = m.agente_id and a.empresa_id = m.empresa_id
      where n.id = $1 and n.empresa_id = empresa_ativa()
      order by k.ordem`,
    [negocioId],
  );
  const criterios = r.rows.map((l) => ({
    criterioId: l.id,
    nome: l.nome,
    pergunta: l.pergunta,
    pontos: l.pontos,
    marca: l.marca ?? ("nao_sei" as const),
    trecho: l.trecho,
    // Quando um agente marca, a pessoa é o responsável por quem ele agiu: a ficha mostra o agente.
    por: l.agente_id
      ? { tipo: "agente" as const, id: l.agente_id, nome: l.agente ?? "" }
      : l.pessoa_id
        ? { tipo: "pessoa" as const, id: l.pessoa_id, nome: l.pessoa ?? "" }
        : null,
    em: l.em?.toISOString() ?? null,
  }));
  const nota = criterios.reduce((s, k) => s + (k.marca === "sim" ? k.pontos : 0), 0);
  return {
    nota,
    quente: nota >= (await notaDeLeadQuente(c)),
    completa: criterios.length > 0 && criterios.every((k) => k.marca !== "nao_sei"),
    criterios,
  };
}

/** Acha (ou cria, se a empresa o tirou) um motivo de perda pelo nome. */
async function motivoPeloNome(c: pg.PoolClient, nome: string): Promise<string> {
  const r = await c.query<{ id: string }>(
    `select id from motivos_de_perda where empresa_id = empresa_ativa() and lower(nome) = lower($1)
      order by arquivado limit 1`,
    [nome],
  );
  const id = r.rows[0]?.id;
  if (id) {
    await c.query(
      "update motivos_de_perda set arquivado = false where id = $1 and empresa_id = empresa_ativa()",
      [id],
    );
    return id;
  }
  const n = await c.query<{ id: string }>(
    `insert into motivos_de_perda (empresa_id, nome, ordem)
     values (empresa_ativa(), $1, (select coalesce(max(ordem), 0) + 1 from motivos_de_perda where empresa_id = empresa_ativa()))
     returning id`,
    [nome],
  );
  return n.rows[0]?.id as string;
}

const MOTIVO_OUTRO = "Outro";

/**
 * Fecha o negócio como perdido com o motivo: pela regra do lead frio, pela nutrição sem resposta e, na venda sem
 * humano (M9-11), pela cadência que terminou sem resposta ou pela proposta recusada no link (com o que o cliente disse).
 */
export async function perderPelaRegra(
  c: pg.PoolClient,
  negocioId: string,
  motivo: "fora_do_perfil" | "sem_resposta" | "sem_resposta_sem_humano" | "recusou_a_proposta",
  autor: AutorDoNegocio,
  detalhe: string | null = null,
): Promise<boolean> {
  const n = await buscarNegocio(c, TODOS, negocioId, true);
  if (n?.situacao !== "aberto") return false;
  const nome =
    motivo === "fora_do_perfil"
      ? MOTIVO_FORA_DO_PERFIL
      : motivo === "recusou_a_proposta"
        ? MOTIVO_OUTRO
        : MOTIVO_SEM_RESPOSTA;
  const observacao =
    motivo === "fora_do_perfil"
      ? "Pela regra do funil: o lead ficou abaixo da nota depois de responder todos os critérios."
      : motivo === "sem_resposta"
        ? "Pela regra do funil: a nutrição terminou sem resposta."
        : motivo === "sem_resposta_sem_humano"
          ? "Venda sem humano: a cadência terminou sem resposta."
          : `Venda sem humano: o cliente recusou a proposta${detalhe?.trim() ? `: ${detalhe.trim()}` : "."}`;
  await moverNegocio(c, TODOS, autor, negocioId, {
    etapaId: await etapaDeFechamento(c, n.funilId, "perdido"),
    motivoDaPerdaId: await motivoPeloNome(c, nome),
    observacao: observacao.slice(0, 1000),
  });
  return true;
}

/**
 * Marca critérios do negócio aberto (o agente ou uma pessoa). Só valem os critérios do funil do negócio. A nota é a
 * soma dos "sim"; passou da nota de lead quente, quem cuida é avisado; abaixo dela com tudo respondido, vale a regra do
 * lead frio do funil; de volta acima dela vindo da nutrição, o negócio volta ao fluxo.
 */
export async function marcarCriterios(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  negocioId: string,
  marcas: { criterioId: string; marca: MarcaDoCriterio; trecho?: string }[],
  resumo: string | null,
): Promise<{ qualificacao: QualificacaoDoNegocio; ficouQuente: boolean; leadFrio: string | null } | null> {
  const antes = await buscarNegocio(c, olham, negocioId, true);
  if (!antes) return null;
  if (antes.situacao !== "aberto")
    throw new RecusaDeVendas("O negócio já foi fechado: a nota é só dos abertos.");
  const validos = await c.query<{ id: string }>(
    `select id from criterios_de_qualificacao where funil_id = $1 and empresa_id = empresa_ativa() and id = any($2::uuid[])`,
    [antes.funilId, marcas.map((m) => m.criterioId)],
  );
  const ok = new Set(validos.rows.map((x) => x.id));
  const fora = marcas.filter((m) => !ok.has(m.criterioId));
  if (fora.length > 0)
    throw new RecusaDeVendas(
      "Algum critério não é do funil deste negócio: veja os critérios em ver_negocio_do_cliente.",
    );
  const qAntes = await qualificacaoDoNegocio(c, negocioId);
  for (const m of marcas)
    await c.query(
      `insert into marcas_de_criterio (empresa_id, negocio_id, criterio_id, marca, trecho, pessoa_id, agente_id, marcada_em)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6, now())
       on conflict (negocio_id, criterio_id) do update set marca = excluded.marca,
         -- Sem trecho novo, o trecho de antes fica se a marca não mudou (uma pessoa confirmando o que o agente viu).
         trecho = case when excluded.trecho is not null then excluded.trecho
                       when marcas_de_criterio.marca = excluded.marca then marcas_de_criterio.trecho end,
         pessoa_id = excluded.pessoa_id, agente_id = excluded.agente_id, marcada_em = now()`,
      [
        negocioId,
        m.criterioId,
        m.marca,
        m.trecho?.trim().slice(0, 500) || null,
        autor.pessoaId,
        autor.agenteId,
      ],
    );
  const q = await qualificacaoDoNegocio(c, negocioId);
  const notaAntes = antes.nota?.valor ?? null;
  await c.query(
    `update negocios set nota = $2, motivo_da_nota = coalesce($3, motivo_da_nota, 'Soma dos critérios marcados na ficha.'), nota_em = now(), atualizado_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [negocioId, q.nota, resumo?.trim().slice(0, 500) || null],
  );
  await registrarAcontecimento(c, negocioId, "avaliou", autor, {
    detalhes: { nota: q.nota, ...(notaAntes !== null ? { antes: notaAntes } : {}), criterios: marcas.length },
  });
  const negocio = await buscarNegocio(c, TODOS, negocioId);
  if (!negocio) return null;
  const ficouQuente = await avisarSeFicouQuente(c, negocio, notaAntes, q.nota);
  const regra = await qualificacaoDoFunil(c, negocio.funilId);
  let leadFrio: string | null = null;
  // A nutrição do negócio: ativa agora, ou já houve (o cliente respondeu e a verificação parou a cadência).
  const nutricao = (
    await c.query<{ ativa: boolean }>(
      `select situacao = 'ativa' as ativa from inscricoes_em_cadencia
        where empresa_id = empresa_ativa() and negocio_id = $1 and de_nutricao`,
      [negocioId],
    )
  ).rows;
  const nutrindo = nutricao.some((x) => x.ativa);
  const naEtapaDeNutricao = regra?.leadFrio.etapaDeNutricaoId === negocio.etapaId;
  const etapasAbertas = (
    await c.query<{ id: string }>(
      `select id from etapas_de_funil where funil_id = $1 and empresa_id = empresa_ativa() and tipo = 'aberta'
        order by ordem`,
      [negocio.funilId],
    )
  ).rows.map((e) => e.id);
  if (q.quente && (nutrindo || (nutricao.length > 0 && naEtapaDeNutricao))) {
    // Voltou a esquentar: a nutrição para e, se ainda está na etapa de nutrição, o negócio volta para a primeira etapa
    // aberta depois de "Novo lead" (sem ser a de nutrição). O aviso de lead quente já foi acima.
    await c.query(
      `update inscricoes_em_cadencia set situacao = 'parada', motivo = 'o lead esquentou', terminou_em = now(),
              proximo_em = null, proximo_passo = null
        where empresa_id = empresa_ativa() and negocio_id = $1 and situacao = 'ativa' and de_nutricao`,
      [negocioId],
    );
    leadFrio = "voltou da nutrição";
    const destino = etapasAbertas.slice(1).find((id) => id !== negocio.etapaId);
    if (naEtapaDeNutricao && destino) await moverNegocio(c, TODOS, autor, negocioId, { etapaId: destino });
  } else if (
    // A regra do lead frio vale uma vez: na primeira etapa aberta (a qualificação), quando o lead acaba de ficar
    // abaixo da nota com tudo respondido, e só se ele nunca passou pela nutrição. Depois disso, uma pessoa decide.
    regra &&
    q.completa &&
    !q.quente &&
    !(qAntes.completa && !qAntes.quente) &&
    nutricao.length === 0 &&
    negocio.etapaId === etapasAbertas[0]
  ) {
    const avisar = async (texto: string) => {
      const para = await pessoaQueCuida(c, {
        responsavelPessoaId: negocio.responsavel?.tipo === "pessoa" ? negocio.responsavel.pessoaId : null,
        canalId: negocio.canalId ?? null,
      });
      if (para)
        await avisarPessoas(c, {
          tipo: "negocio_para_voce",
          texto,
          link: `/vendas/${negocio.id}`,
          para: [para],
        });
    };
    const frio = `Lead abaixo da nota: ${negocio.contato.nome} (nota ${q.nota}) no negócio "${negocio.titulo}"`;
    const nutrir = regra.leadFrio;
    if (nutrir.regra === "perder") {
      await perderPelaRegra(c, negocioId, "fora_do_perfil", autor);
      leadFrio = "perdido: fora do perfil";
    } else if (nutrir.regra === "nutrir" && nutrir.etapaDeNutricaoId && nutrir.cadenciaDeNutricaoId) {
      const etapaDeNutricao = nutrir.etapaDeNutricaoId;
      await c.query("savepoint nutricao");
      try {
        if (negocio.etapaId !== etapaDeNutricao)
          await moverNegocio(c, TODOS, autor, negocioId, { etapaId: etapaDeNutricao });
        const i = await entrarNaCadencia(c, negocioId, nutrir.cadenciaDeNutricaoId, "etapa", autor);
        await c.query(
          "update inscricoes_em_cadencia set de_nutricao = true where id = $1 and empresa_id = empresa_ativa()",
          [i.id],
        );
        await c.query("release savepoint nutricao");
        leadFrio = "nutrição";
      } catch (erro) {
        await c.query("rollback to savepoint nutricao");
        if (!(erro instanceof RecusaDeVendas)) throw erro;
        // Nada sem dono: sem a nutrição, o negócio fica onde está e quem cuida decide.
        leadFrio = `nutrição não começou: ${erro.message}`;
        await avisar(`${frio}. A nutrição não começou (${erro.message}): decida o próximo passo.`);
      }
    } else {
      // "Deixar" (ou nutrir sem a etapa e a cadência): quem cuida do negócio decide, e é avisado.
      leadFrio = "uma pessoa decide";
      await avisar(`${frio}, com todos os critérios respondidos: decida o próximo passo.`);
    }
  }
  return { qualificacao: await qualificacaoDoNegocio(c, negocioId), ficouQuente, leadFrio };
}

/** avaliar_lead (M9-12): o agente de atendimento marca os critérios do negócio aberto do cliente da conversa. */
export async function avaliarLeadDoCliente(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  conversaId: string,
  entrada: { marcas: { criterioId: string; marca: MarcaDoCriterio; trecho?: string }[]; resumo: string },
) {
  const { negocio } = await exigirNegocio(c, olham, conversaId);
  const feito = await marcarCriterios(c, olham, autor, negocio.id, entrada.marcas, entrada.resumo);
  return feito ? { ...feito, negocioId: negocio.id } : null;
}
