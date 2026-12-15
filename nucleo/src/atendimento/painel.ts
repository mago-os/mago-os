/**
 * O painel do atendimento (M11-12, decisão 0115). A consulta traz os chamados que importam ao período (os em andamento
 * agora, os abertos e os resolvidos no período), no alcance de quem vê, e a conta é feita aqui, em funções puras: a
 * primeira resposta em minutos de horário de atendimento (`minutosUteis`, com o calendário da empresa) e a solução pelo
 * relógio do prazo (`minutos_contados`: só conta em "novo" e "aberto", então as esperas pelo cliente ou por terceiros,
 * as pausas, ficam de fora).
 */
import {
  DIAS_DO_PAINEL_PADRAO,
  type FiltroDoPainel,
  type PainelDoAtendimento,
  SITUACOES_DO_CHAMADO,
  type SituacaoDoChamado,
} from "@mago-os/contratos";
import type pg from "pg";
import { calendarioDaEmpresa } from "./filas.ts";
import { type Calendario, minutosUteis } from "./relogio.ts";
import { condicaoDosChamados, type QuemOlhaChamados } from "./servico.ts";

const DIA_MS = 24 * 60 * 60 * 1000;
const TERMINADAS: readonly SituacaoDoChamado[] = ["resolvido", "fechado"];

/** Um chamado como a conta do painel precisa. */
export interface ChamadoDoPainel {
  situacao: SituacaoDoChamado;
  fila: { id: string; nome: string } | null;
  categoria: { id: string; nome: string } | null;
  pessoa: { id: string; nome: string };
  agente: { id: string; nome: string } | null;
  criadoEm: Date;
  primeiraRespostaEm: Date | null;
  resolvidoEm: Date | null;
  /** Minutos de horário de atendimento contados pelo relógio do prazo (sem as pausas). */
  minutosContados: number;
  estourou: boolean;
  vencendo: boolean;
}

/** Uma pesquisa respondida no período, com quem atendeu. */
export interface NotaDoPainel {
  nota: number;
  pessoa: { id: string; nome: string } | null;
  agente: { id: string; nome: string } | null;
}

const media = (xs: number[]) =>
  xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null;

/** As contas do painel (puras: o teste de unidade passa o calendário e o "agora"). */
export function contasDoPainel(
  chamados: readonly ChamadoDoPainel[],
  notas: readonly NotaDoPainel[],
  cal: Calendario,
  dias: number,
  agora: Date,
): PainelDoAtendimento {
  const de = new Date(agora.getTime() - dias * DIA_MS);
  const emAndamento = chamados.filter((c) => !TERMINADAS.includes(c.situacao));
  const abertos = chamados.filter((c) => c.criadoEm >= de);
  const resolvidos = chamados.filter((c) => c.resolvidoEm !== null && c.resolvidoEm >= de);
  const primeira = (cs: readonly ChamadoDoPainel[]) =>
    media(
      cs.flatMap((c) => (c.primeiraRespostaEm ? [minutosUteis(c.criadoEm, c.primeiraRespostaEm, cal)] : [])),
    );
  const solucao = (cs: readonly ChamadoDoPainel[]) => media(cs.map((c) => c.minutosContados));

  const contar = <T>(xs: readonly T[], chave: (x: T) => string) => {
    const m = new Map<string, { item: T; quantidade: number }>();
    for (const x of xs) {
      const k = chave(x);
      const atual = m.get(k);
      if (atual) atual.quantidade += 1;
      else m.set(k, { item: x, quantidade: 1 });
    }
    return [...m.values()].sort((a, b) => b.quantidade - a.quantidade);
  };

  // Por quem: cada pessoa responsável e cada agente que atendeu.
  type Quem = { pessoa: { id: string; nome: string } | null; agente: { id: string; nome: string } | null };
  const quens = new Map<string, Quem>();
  const chaveDe = (q: Quem) => (q.agente ? `a:${q.agente.id}` : `p:${q.pessoa?.id}`);
  for (const c of chamados) {
    quens.set(`p:${c.pessoa.id}`, { pessoa: c.pessoa, agente: null });
    if (c.agente) quens.set(`a:${c.agente.id}`, { pessoa: null, agente: c.agente });
  }
  for (const n of notas) {
    const q: Quem = n.agente ? { pessoa: null, agente: n.agente } : { pessoa: n.pessoa, agente: null };
    if (q.agente || q.pessoa) quens.set(chaveDe(q), q);
  }
  const dele = (q: Quem) => (c: ChamadoDoPainel) =>
    q.agente ? c.agente?.id === q.agente.id : c.pessoa.id === q.pessoa?.id;
  const porQuem = [...quens.values()].map((q) => {
    const meus = notas.filter((n) =>
      q.agente ? n.agente?.id === q.agente.id : !n.agente && n.pessoa?.id === q.pessoa?.id,
    );
    const r = resolvidos.filter(dele(q));
    return {
      pessoa: q.pessoa,
      agente: q.agente,
      emAndamento: emAndamento.filter(dele(q)).length,
      resolvidos: r.length,
      minutosAtePrimeiraResposta: primeira(abertos.filter(dele(q))),
      minutosAteSolucao: solucao(r),
      respondidas: meus.length,
      media: media(meus.map((n) => n.nota)),
    };
  });
  porQuem.sort(
    (a, b) =>
      b.emAndamento + b.resolvidos - (a.emAndamento + a.resolvidos) ||
      (a.pessoa?.nome ?? a.agente?.nome ?? "").localeCompare(b.pessoa?.nome ?? b.agente?.nome ?? "", "pt-BR"),
  );

  return {
    dias,
    emAndamentoPorSituacao: SITUACOES_DO_CHAMADO.filter((s) => !TERMINADAS.includes(s)).map((situacao) => ({
      situacao,
      quantidade: emAndamento.filter((c) => c.situacao === situacao).length,
    })),
    emAndamentoPorFila: contar(emAndamento, (c) => c.fila?.id ?? "").map((x) => ({
      fila: x.item.fila,
      quantidade: x.quantidade,
    })),
    vencendo: emAndamento.filter((c) => c.vencendo && !c.estourou).length,
    estourados: emAndamento.filter((c) => c.estourou).length,
    abertos: abertos.length,
    resolvidos: resolvidos.length,
    minutosAtePrimeiraResposta: primeira(abertos),
    minutosAteSolucao: solucao(resolvidos),
    porCategoria: contar(abertos, (c) => c.categoria?.id ?? "").map((x) => ({
      categoria: x.item.categoria,
      quantidade: x.quantidade,
    })),
    satisfacao: { respondidas: notas.length, media: media(notas.map((n) => n.nota)) },
    porQuem,
  };
}

interface Linha {
  situacao: SituacaoDoChamado;
  fila_id: string | null;
  fila: string | null;
  categoria_id: string | null;
  categoria: string | null;
  pessoa_id: string;
  pessoa: string;
  agente_id: string | null;
  agente: string | null;
  criado_em: Date;
  primeira_resposta_em: Date | null;
  resolvido_em: Date | null;
  minutos_contados: number;
  estourou: boolean;
  vencendo: boolean;
}

const nome = (id: string | null, n: string | null) => (id ? { id, nome: n ?? "" } : null);

/** O painel, no alcance de quem vê (o mesmo da lista de chamados e da satisfação). */
export async function painelDoAtendimento(
  c: pg.PoolClient,
  olham: QuemOlhaChamados[],
  f: FiltroDoPainel,
  agora = new Date(),
): Promise<PainelDoAtendimento> {
  const dias = f.dias ?? DIAS_DO_PAINEL_PADRAO;
  const de = new Date(agora.getTime() - dias * DIA_MS);
  const valores: unknown[] = [agora, de];
  const v = (x: unknown) => {
    valores.push(x);
    return `$${valores.length}`;
  };
  const onde = [
    "ch.empresa_id = empresa_ativa()",
    "ch.juntado_em_id is null",
    "(ch.situacao not in ('resolvido', 'fechado') or ch.criado_em >= $2 or ch.resolvido_em >= $2)",
    condicaoDosChamados(olham, valores),
  ];
  if (f.filaId) onde.push(`ch.fila_id = ${v(f.filaId)}`);
  if (f.pessoaId) onde.push(`ch.responsavel_pessoa_id = ${v(f.pessoaId)}`);
  if (f.agenteId) onde.push(`ch.agente_id = ${v(f.agenteId)}`);
  const r = await c.query<Linha>(
    `select ch.situacao, ch.fila_id, fi.nome as fila, ch.categoria_id, ca.nome as categoria,
            ch.responsavel_pessoa_id as pessoa_id, p.nome as pessoa, ch.agente_id, a.nome as agente,
            ch.criado_em, ch.primeira_resposta_em, ch.resolvido_em, ch.minutos_contados,
            (ch.estourou_resposta or ch.estourou_solucao or ch.responder_ate <= $1 or ch.resolver_ate <= $1) as estourou,
            coalesce((ch.avisar_resposta_em <= $1 and ch.primeira_resposta_em is null)
                     or ch.avisar_solucao_em <= $1, false) as vencendo
       from chamados ch
       join pessoas p on p.id = ch.responsavel_pessoa_id
       left join filas_de_atendimento fi on fi.id = ch.fila_id and fi.empresa_id = ch.empresa_id
       left join categorias_de_chamado ca on ca.id = ch.categoria_id and ca.empresa_id = ch.empresa_id
       left join agentes a on a.id = ch.agente_id and a.empresa_id = ch.empresa_id
      where ${onde.join(" and ")}
      limit 20000`,
    valores,
  );

  // As notas do período, com o mesmo alcance da lista de satisfação (quem atendeu ou quem responde pelo agente).
  const nv: unknown[] = [de];
  const nOnde = ["ps.empresa_id = empresa_ativa()", "ps.situacao = 'respondida'", "ps.respondida_em >= $1"];
  for (const q of olham) {
    if (q.alcance === "nada") nOnde.push("false");
    else if (q.alcance !== "tudo" && q.alcance !== "equipe") {
      nv.push(q.pessoaId);
      nOnde.push(`(ps.pessoa_id = $${nv.length} or a.responsavel_id = $${nv.length})`);
    }
  }
  if (f.pessoaId) {
    nv.push(f.pessoaId);
    nOnde.push(`ps.pessoa_id = $${nv.length}`);
  }
  if (f.agenteId) {
    nv.push(f.agenteId);
    nOnde.push(`ps.agente_id = $${nv.length}`);
  }
  if (f.filaId) {
    nv.push(f.filaId);
    nOnde.push(`exists (select 1 from chamados fc where fc.id = ps.chamado_id and fc.empresa_id = ps.empresa_id
                          and fc.fila_id = $${nv.length})`);
  }
  const n = await c.query<{
    nota: number;
    pessoa_id: string | null;
    pessoa: string | null;
    agente_id: string | null;
    agente: string | null;
  }>(
    `select ps.nota, ps.pessoa_id, p.nome as pessoa, ps.agente_id, a.nome as agente
       from pesquisas_de_satisfacao ps
       left join pessoas p on p.id = ps.pessoa_id
       left join agentes a on a.id = ps.agente_id and a.empresa_id = ps.empresa_id
      where ${nOnde.join(" and ")}`,
    nv,
  );

  return contasDoPainel(
    r.rows.map((l) => ({
      situacao: l.situacao,
      fila: nome(l.fila_id, l.fila),
      categoria: nome(l.categoria_id, l.categoria),
      pessoa: { id: l.pessoa_id, nome: l.pessoa },
      agente: nome(l.agente_id, l.agente),
      criadoEm: l.criado_em,
      primeiraRespostaEm: l.primeira_resposta_em,
      resolvidoEm: l.resolvido_em,
      minutosContados: l.minutos_contados,
      estourou: l.estourou === true,
      vencendo: l.vencendo === true,
    })),
    n.rows.map((x) => ({
      nota: x.nota,
      pessoa: nome(x.pessoa_id, x.pessoa),
      agente: nome(x.agente_id, x.agente),
    })),
    await calendarioDaEmpresa(c),
    dias,
    agora,
  );
}
