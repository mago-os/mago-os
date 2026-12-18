/**
 * A rotina de fundo da busca por significado (M12-02, decisão 0121): a cada minuto, até 64 trechos e memórias sem o
 * vetor do modelo atual, de todas as empresas, ganham o vetor. O que já existe é processado assim, aos poucos, sem
 * travar o servidor. Ao mudar um documento, só os trechos novos ficam sem vetor (os iguais herdam o velho).
 */
import type pg from "pg";
import { comEmpresa } from "../empresa.ts";
import { ESPERA_DO_LOTE_MS, paraVetor, type Vetorizador, vetorizadorAtual } from "./cliente.ts";

export const PENDENTES_POR_RODADA = 64;
const POR_LOTE = 32;

type Tabela = "trechos_de_conhecimento" | "trechos_de_artigo" | "memorias" | "exemplos_de_resposta";

/** O texto que vira vetor, por tabela: o trecho leva o título do documento e a seção. */
const TEXTOS: Record<Tabela, string> = {
  trechos_de_conhecimento: `select t.id, concat_ws(E'\\n', d.titulo, t.secao, t.texto) as texto
      from trechos_de_conhecimento t join documentos_de_conhecimento d on d.id = t.documento_id and d.empresa_id = t.empresa_id
     where t.empresa_id = empresa_ativa() and t.id = any($1::uuid[])`,
  trechos_de_artigo: `select t.id, concat_ws(E'\\n', a.titulo, t.secao, t.texto) as texto
      from trechos_de_artigo t join artigos_de_ajuda a on a.id = t.artigo_id and a.empresa_id = t.empresa_id
     where t.empresa_id = empresa_ativa() and t.id = any($1::uuid[])`,
  memorias: "select id, texto from memorias where empresa_id = empresa_ativa() and id = any($1::uuid[])",
  // M12-07: o exemplo é achado pelo pedido (o que se parece com o pedido de agora).
  exemplos_de_resposta:
    "select id, pedido as texto from exemplos_de_resposta where empresa_id = empresa_ativa() and id = any($1::uuid[])",
};

async function vetorizarNaEmpresa(
  c: pg.PoolClient,
  v: Vetorizador,
  tabela: Tabela,
  ids: string[],
): Promise<number> {
  const r = await c.query<{ id: string; texto: string }>(TEXTOS[tabela], [ids]);
  let feitos = 0;
  for (let i = 0; i < r.rows.length; i += POR_LOTE) {
    const lote = r.rows.slice(i, i + POR_LOTE);
    const vetores = await v.vetorizar(
      lote.map((l) => l.texto),
      "trecho",
      ESPERA_DO_LOTE_MS,
    );
    await c.query(
      `update ${tabela} x set vetor = u.vetor::vector, vetor_modelo = $3
         from unnest($1::uuid[], $2::text[]) as u (id, vetor)
        where x.id = u.id and x.empresa_id = empresa_ativa()`,
      [lote.map((l) => l.id), vetores.map(paraVetor), v.modelo],
    );
    feitos += lote.length;
  }
  return feitos;
}

/** Uma rodada. Devolve quantos ganharam vetor (zero sem o serviço, ou se ele falhar: tenta de novo no próximo minuto). */
export async function vetorizarPendentes(
  poolApp: pg.Pool,
  log: { warn(dados: object, msg: string): void },
  v: Vetorizador | null = vetorizadorAtual(),
): Promise<number> {
  if (!v) return 0;
  const r = await poolApp.query<{ empresa_id: string; tabela: Tabela; id: string }>(
    "select * from vetores_pendentes($1, $2)",
    [v.modelo, PENDENTES_POR_RODADA],
  );
  const grupos = new Map<string, { empresaId: string; tabela: Tabela; ids: string[] }>();
  for (const l of r.rows) {
    const k = `${l.empresa_id}:${l.tabela}`;
    const g = grupos.get(k) ?? { empresaId: l.empresa_id, tabela: l.tabela, ids: [] };
    g.ids.push(l.id);
    grupos.set(k, g);
  }
  let feitos = 0;
  try {
    for (const g of grupos.values())
      feitos += await comEmpresa(poolApp, g.empresaId, (c) => vetorizarNaEmpresa(c, v, g.tabela, g.ids));
  } catch (erro) {
    log.warn(
      { erro: String(erro) },
      "Busca por significado: a rodada de vetores parou (tenta de novo no próximo minuto)",
    );
  }
  return feitos;
}

/** Ao refazer os trechos de um documento: os vetores dos trechos iguais (mesma seção e texto), para herdar. */
export interface VetorGuardado {
  secao: string | null;
  texto: string;
  vetor: string | null;
  vetor_modelo: string | null;
}

export function vetoresHerdados(
  velhos: VetorGuardado[],
  novos: { secao: string | null; texto: string }[],
): { vetores: (string | null)[]; modelos: (string | null)[] } {
  const guardados = new Map(
    velhos.filter((v) => v.vetor && v.vetor_modelo).map((v) => [`${v.secao ?? ""}\u0000${v.texto}`, v]),
  );
  const achados = novos.map((n) => guardados.get(`${n.secao ?? ""}\u0000${n.texto}`) ?? null);
  return {
    vetores: achados.map((a) => a?.vetor ?? null),
    modelos: achados.map((a) => a?.vetor_modelo ?? null),
  };
}
