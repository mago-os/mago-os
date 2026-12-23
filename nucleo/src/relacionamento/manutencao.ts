/**
 * A manutenção de madrugada da memória (M12-05, decisão 0124). Uma vez por noite, a partir das 3h no fuso da empresa:
 * acha contatos repetidos por regras, marca a importância dos fatos, junta as contradições das fichas vivas e o que está
 * velho, e avisa o responsável pela memória (sem ele, os administradores), só quando achou algo. Nada muda sozinho e
 * não gasta IA: só sugere, ordena e avisa.
 */
import { type AchadosDaMemoria, MESES_ATE_REVISAR, type SugestaoDeJuntar } from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import { comEmpresa } from "../empresa.ts";
import { semNumerosDeFato } from "./ficha.ts";

/** Semelhança mínima dos nomes (pg_trgm, sem acento e sem maiúsculas) para o par com mais uma pista. */
export const SEMELHANCA_DOS_NOMES = 0.8;

/** Acha os pares de contatos repetidos e guarda os novos como sugestão. Devolve quantos entraram. */
export async function acharRepetidos(c: pg.PoolClient): Promise<number> {
  const r = await c.query(
    `with ativos as (
       select id, tipo, lower(unaccent(nome)) as nome from contatos
        where empresa_id = empresa_ativa() and situacao = 'ativo'),
     ids as (
       select contato_id, tipo, case when tipo = 'telefone' then regexp_replace(valor, '\\D', '', 'g')
                                     else lower(trim(valor)) end as valor
         from identificadores_de_contato where empresa_id = empresa_ativa() and tipo in ('email', 'telefone')),
     por_identificador as (
       select distinct least(a.id, b.id) as a, greatest(a.id, b.id) as b, 'identificador' as motivo
         from ids i1 join ids i2 on i1.tipo = i2.tipo and i1.valor = i2.valor and i1.contato_id < i2.contato_id
         join ativos a on a.id = i1.contato_id join ativos b on b.id = i2.contato_id
        where a.tipo = b.tipo and length(i1.valor) >= 6),
     por_nome as (
       select a.id as a, b.id as b, 'nome_e_pista' as motivo
         from ativos a join ativos b on a.id < b.id and a.tipo = b.tipo
        where similarity(a.nome, b.nome) >= $1
          and (exists (select 1 from contatos_em_organizacoes oa join contatos_em_organizacoes ob
                          on ob.organizacao_id = oa.organizacao_id and ob.empresa_id = oa.empresa_id
                        where oa.empresa_id = empresa_ativa() and oa.pessoa_id = a.id and ob.pessoa_id = b.id)
               or exists (select 1 from ids ea join ids eb on ea.tipo = 'email' and eb.tipo = 'email'
                                and split_part(ea.valor, '@', 2) = split_part(eb.valor, '@', 2)
                                and split_part(ea.valor, '@', 2) not in
                                    ('gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'yahoo.com.br',
                                     'icloud.com', 'live.com', 'uol.com.br', 'bol.com.br', 'terra.com.br')
                           where ea.contato_id = a.id and eb.contato_id = b.id)
               or exists (select 1 from ids ta join ids tb on ta.tipo = 'telefone' and tb.tipo = 'telefone'
                                and length(ta.valor) >= 8 and right(ta.valor, 8) = right(tb.valor, 8)
                           where ta.contato_id = a.id and tb.contato_id = b.id)))
     insert into sugestoes_de_juntar (empresa_id, contato_a, contato_b, motivo)
     select empresa_ativa(), x.a, x.b, min(x.motivo)
       from (select * from por_identificador union all select * from por_nome) x
      group by x.a, x.b
      limit 200
     on conflict (empresa_id, contato_a, contato_b) do nothing`,
    [SEMELHANCA_DOS_NOMES],
  );
  return r.rowCount ?? 0;
}

/**
 * A importância de cada fato (0 a 100), por regras: compromisso em aberto, correção da equipe, quantas vezes foi dito,
 * a confiança e se é recente. O fato que não vale mais fica com 0. Não mexe em atualizado_em (a ficha não é refeita).
 */
export async function marcarImportancia(c: pg.PoolClient): Promise<number> {
  const r = await c.query(
    `update fatos_de_contato f set importancia = n.nota
       from (select f2.id,
                    case when f2.valido_ate is not null
                           or (f2.tipo = 'compromisso' and f2.situacao_do_compromisso <> 'aberto') then 0
                    else least(100,
                      (case when f2.tipo = 'compromisso' then 40 else 0 end)
                      + (case when f2.corrigido_em is not null then 25 else 0 end)
                      + least((select count(*) from provas_de_fato p where p.fato_id = f2.id), 5)::int * 5
                      + (case f2.confianca when 'alta' then 10 when 'media' then 5 else 0 end)
                      + (case when f2.atualizado_em > now() - interval '30 days' then 10
                              when f2.atualizado_em > now() - interval '90 days' then 5 else 0 end))
                    end as nota
               from fatos_de_contato f2 where f2.empresa_id = empresa_ativa()) n
      where f.id = n.id and f.empresa_id = empresa_ativa() and f.importancia <> n.nota`,
  );
  return r.rowCount ?? 0;
}

/** Os achados de agora (para a tela e para o aviso). */
export async function achadosDaMemoria(c: pg.PoolClient): Promise<AchadosDaMemoria> {
  const repetidos = await c.query<{
    id: string;
    motivo: SugestaoDeJuntar["motivo"];
    a: string;
    nome_a: string;
    b: string;
    nome_b: string;
    criada_em: Date;
  }>(
    `select s.id, s.motivo, a.id as a, a.nome as nome_a, b.id as b, b.nome as nome_b, s.criada_em
       from sugestoes_de_juntar s
       join contatos a on a.id = s.contato_a and a.empresa_id = s.empresa_id and a.situacao = 'ativo'
       join contatos b on b.id = s.contato_b and b.empresa_id = s.empresa_id and b.situacao = 'ativo'
      where s.empresa_id = empresa_ativa() and s.situacao = 'pendente'
      order by s.criada_em limit 50`,
  );
  const contradicoes = await c.query<{ contato_id: string; nome: string; texto: string }>(
    `select k.id as contato_id, k.nome, a->>'texto' as texto
       from fichas_de_contato f join contatos k on k.id = f.contato_id and k.empresa_id = f.empresa_id
       cross join lateral jsonb_array_elements(f.atencao) a
      where f.empresa_id = empresa_ativa() and k.situacao = 'ativo'
      order by f.feita_em desc limit 50`,
  );
  const vencidos = await c.query<{ contato_id: string; nome: string; texto: string }>(
    `select k.id as contato_id, k.nome, f.texto || ' (prazo ' || to_char(f.prazo, 'DD/MM/YYYY') || ')' as texto
       from fatos_de_contato f join contatos k on k.id = f.contato_id and k.empresa_id = f.empresa_id
      where f.empresa_id = empresa_ativa() and f.tipo = 'compromisso' and f.situacao_do_compromisso = 'aberto'
        and f.valido_ate is null and f.prazo < current_date
      order by f.prazo limit 50`,
  );
  const memorias = await c.query<{ contradicao: number; revisar: number; vencidas: number }>(
    `select count(*) filter (where situacao = 'aguardando_aprovacao' and motivo_da_aprovacao = 'contradicao')::int as contradicao,
            count(*) filter (where situacao = 'ativa'
                               and atualizada_em < now() - make_interval(months => ${MESES_ATE_REVISAR}))::int as revisar,
            count(*) filter (where situacao = 'ativa' and valida_ate < current_date)::int as vencidas
       from memorias where empresa_id = empresa_ativa()`,
  );
  const e = await c.query<{ responsavel_pela_memoria: string | null; dia: string | null }>(
    "select responsavel_pela_memoria, to_char(manutencao_da_memoria_em, 'YYYY-MM-DD') as dia from empresas where id = empresa_ativa()",
  );
  const m = memorias.rows[0] ?? { contradicao: 0, revisar: 0, vencidas: 0 };
  const corte = (t: string) => t.slice(0, 300);
  return {
    repetidos: repetidos.rows.map((l) => ({
      id: l.id,
      motivo: l.motivo,
      contatos: [
        { id: l.a, nome: l.nome_a },
        { id: l.b, nome: l.nome_b },
      ],
      criadaEm: l.criada_em.toISOString(),
    })),
    contradicoes: contradicoes.rows.map((l) => ({
      contatoId: l.contato_id,
      nome: l.nome,
      texto: corte(semNumerosDeFato(l.texto)),
    })),
    compromissosVencidos: vencidos.rows.map((l) => ({
      contatoId: l.contato_id,
      nome: l.nome,
      texto: corte(l.texto),
    })),
    memoriasEmContradicao: m.contradicao,
    memoriasParaRevisar: m.revisar,
    memoriasVencidas: m.vencidas,
    responsavelId: e.rows[0]?.responsavel_pela_memoria ?? null,
    ultimaManutencao: e.rows[0]?.dia ?? null,
  };
}

/** O texto do aviso, ou nulo quando não há nada (o aviso só sai nas noites em que achou algo). */
export function textoDosAchados(a: AchadosDaMemoria, novosRepetidos: number): string | null {
  const partes: string[] = [];
  const n = (x: number, um: string, varios: string) => `${x} ${x === 1 ? um : varios}`;
  if (novosRepetidos > 0)
    partes.push(n(novosRepetidos, "par de contatos repetidos", "pares de contatos repetidos"));
  if (a.contradicoes.length > 0)
    partes.push(n(a.contradicoes.length, "contradição nas fichas", "contradições nas fichas"));
  if (a.memoriasEmContradicao > 0)
    partes.push(n(a.memoriasEmContradicao, "memória em contradição", "memórias em contradição"));
  if (a.compromissosVencidos.length > 0)
    partes.push(n(a.compromissosVencidos.length, "compromisso vencido", "compromissos vencidos"));
  if (a.memoriasParaRevisar > 0)
    partes.push(n(a.memoriasParaRevisar, "memória para revisar", "memórias para revisar"));
  if (a.memoriasVencidas > 0) partes.push(n(a.memoriasVencidas, "memória vencida", "memórias vencidas"));
  if (partes.length === 0) return null;
  return `A manutenção da memória achou: ${partes.join(", ")}. Nada foi mudado: veja e decida em Achados da madrugada.`;
}

/** Quem recebe os achados: o responsável pela memória (se ativo) ou os administradores ativos (nunca sem dono). */
export async function quemRecebeOsAchados(c: pg.PoolClient): Promise<string[]> {
  const r = await c.query<{ pessoa_id: string }>(
    `select v.pessoa_id from empresas e join vinculos v on v.empresa_id = e.id and v.pessoa_id = e.responsavel_pela_memoria
      where e.id = empresa_ativa() and v.situacao = 'ativo'`,
  );
  if (r.rows.length > 0) return r.rows.map((l) => l.pessoa_id);
  const admins = await c.query<{ pessoa_id: string }>(
    "select pessoa_id from vinculos where empresa_id = empresa_ativa() and situacao = 'ativo' and perfil = 'administrador'",
  );
  return admins.rows.map((l) => l.pessoa_id);
}

/** A manutenção de uma empresa (na transação dela). Devolve quantos avisos saíram. */
export async function manterMemoriaDaEmpresa(c: pg.PoolClient, agora = new Date()): Promise<number> {
  await c.query(
    "update empresas set manutencao_da_memoria_em = ($1::timestamptz at time zone fuso_horario)::date where id = empresa_ativa()",
    [agora],
  );
  const novos = await acharRepetidos(c);
  await marcarImportancia(c);
  const texto = textoDosAchados(await achadosDaMemoria(c), novos);
  if (!texto) return 0;
  // Só os repetidos novos contam como novidade: se só sobraram coisas antigas, um aviso por semana basta.
  if (novos === 0) {
    const recente = await c.query(
      "select 1 from avisos where empresa_id = empresa_ativa() and tipo = 'achados_da_memoria' and criado_em > $1::timestamptz - interval '6 days' limit 1",
      [agora],
    );
    if (recente.rows.length > 0) return 0;
  }
  const pessoas = await quemRecebeOsAchados(c);
  for (const pessoaId of pessoas)
    await criarAviso(c, { pessoaId, tipo: "achados_da_memoria", texto, link: "/agentes/memoria" });
  return pessoas.length;
}

/** A rotina (a cada minuto): as empresas na hora da manutenção. Devolve quantas rodaram. */
export async function manterMemorias(
  poolApp: pg.Pool,
  log: { error(obj: unknown, msg?: string): void },
  agora = new Date(),
): Promise<number> {
  const r = await poolApp.query<{ empresa_id: string }>("select * from empresas_para_a_manutencao($1)", [
    agora,
  ]);
  let feitas = 0;
  for (const l of r.rows) {
    try {
      await comEmpresa(poolApp, l.empresa_id, (c) => manterMemoriaDaEmpresa(c, agora));
      feitas += 1;
    } catch (erro) {
      log.error({ erro, empresaId: l.empresa_id }, "Manutenção da memória falhou");
    }
  }
  return feitas;
}
