/**
 * O resumo semanal da memória dos agentes (M12-01, decisão 0120, item 9): na segunda-feira, a partir das 8h no fuso da
 * empresa, só na semana em que algo mudou ou com memória esperando aprovação. Os administradores recebem o da empresa
 * toda; o gestor de cada área, o da área dele. Vai para o sino e para a central de prioridades; nada nele pede
 * aprovação (as pendentes têm o aviso próprio e aparecem também aqui, como lembrete).
 */
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import { comEmpresa } from "../empresa.ts";

export interface NumerosDaSemana {
  novas: number;
  mudadas: number;
  recusadas: number;
  apagadas: number;
  pendentes: number;
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** O texto do aviso (nulo quando não há nada a contar). */
export function textoDoResumo(n: NumerosDaSemana, area: string | null): string | null {
  const partes = [
    n.novas > 0 ? plural(n.novas, "nova", "novas") : null,
    n.mudadas > 0 ? plural(n.mudadas, "corrigida", "corrigidas") : null,
    n.recusadas > 0 ? plural(n.recusadas, "recusada", "recusadas") : null,
    n.apagadas > 0 ? plural(n.apagadas, "apagada", "apagadas") : null,
  ].filter((p): p is string => p !== null);
  if (partes.length === 0 && n.pendentes === 0) return null;
  const onde = area ? ` da área ${area}` : "";
  const mudou =
    partes.length > 0
      ? `Memória dos agentes${onde} na última semana: ${
          partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(", ")} e ${partes.at(-1)}`
        }.`
      : `Memória dos agentes${onde}:`;
  const espera =
    n.pendentes > 0 ? ` ${plural(n.pendentes, "memória espera", "memórias esperam")} aprovação.` : "";
  return `${mudou}${espera}`;
}

async function numeros(c: pg.PoolClient, area: string | null, agora: Date): Promise<NumerosDaSemana> {
  const r = await c.query<NumerosDaSemana>(
    `select count(*) filter (where situacao in ('ativa', 'conferindo') and criada_em > $2::timestamptz - interval '7 days')::int
              as novas,
            count(*) filter (where situacao in ('ativa', 'conferindo') and criada_em <= $2::timestamptz - interval '7 days'
                              and atualizada_em > $2::timestamptz - interval '7 days')::int as mudadas,
            count(*) filter (where situacao = 'recusada' and atualizada_em > $2::timestamptz - interval '7 days')::int
              as recusadas,
            count(*) filter (where situacao = 'apagada' and apagada_em > $2::timestamptz - interval '7 days')::int
              as apagadas,
            count(*) filter (where situacao = 'aguardando_aprovacao'
                              and ($1::text is null or aprovador_area = $1))::int as pendentes
       from memorias
      where empresa_id = empresa_ativa() and ($1::text is null or area = $1 or aprovador_area = $1)`,
    [area, agora],
  );
  return r.rows[0] as NumerosDaSemana;
}

/** Monta e manda o resumo de uma empresa. Devolve quantos avisos saíram. */
export async function resumirMemoriaDaEmpresa(c: pg.PoolClient, agora = new Date()): Promise<number> {
  let enviados = 0;
  const geral = textoDoResumo(await numeros(c, null, agora), null);
  if (geral) {
    const admins = await c.query<{ pessoa_id: string }>(
      "select pessoa_id from vinculos where empresa_id = empresa_ativa() and situacao = 'ativo' and perfil = 'administrador'",
    );
    for (const a of admins.rows) {
      await criarAviso(c, {
        pessoaId: a.pessoa_id,
        tipo: "resumo_da_memoria",
        texto: geral,
        link: "/agentes/memoria",
      });
      enviados += 1;
    }
  }
  // O gestor de cada área (que não é administrador) recebe o da área dele.
  const gestores = await c.query<{ pessoa_id: string; area: string }>(
    `select v.pessoa_id, av.area from vinculos v join areas_do_vinculo av on av.vinculo_id = v.id
      where v.empresa_id = empresa_ativa() and v.situacao = 'ativo' and v.perfil <> 'administrador'
        and av.papel = 'gestor'`,
  );
  for (const g of gestores.rows) {
    const texto = textoDoResumo(await numeros(c, g.area, agora), g.area);
    if (!texto) continue;
    await criarAviso(c, {
      pessoaId: g.pessoa_id,
      tipo: "resumo_da_memoria",
      texto,
      link: "/agentes/memoria",
    });
    enviados += 1;
  }
  return enviados;
}

/** A rotina (a cada minuto): as empresas na hora do resumo. Devolve quantas receberam. */
export async function resumirMemorias(poolApp: pg.Pool, agora = new Date()): Promise<number> {
  const r = await poolApp.query<{ empresa_id: string }>(
    "select * from empresas_para_o_resumo_da_memoria($1)",
    [agora],
  );
  let feitas = 0;
  for (const l of r.rows)
    if ((await comEmpresa(poolApp, l.empresa_id, (c) => resumirMemoriaDaEmpresa(c, agora))) > 0) feitas += 1;
  return feitas;
}
