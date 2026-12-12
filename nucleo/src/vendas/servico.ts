/**
 * Funis e negócios (M9-04, decisão 0072). Tudo roda numa conexão já aberta na empresa (comEmpresa ou comPessoa). O
 * alcance de cada ação (módulo de permissão "vendas") vira o filtro: tudo; equipe (os meus e os dos canais das minhas
 * áreas); meus (sou o responsável ou cadastrei). A situação do negócio e a data de fechamento vêm do banco (gatilho).
 */
import {
  type Alcance,
  CANAIS_DA_COBRANCA,
  type FiltroDeNegocios,
  FUNIL_PADRAO,
  type Funil,
  type ItemNoNegocio,
  MOTIVOS_DE_PERDA_PADRAO,
  type MotivoDePerda,
  type Negocio,
  type OrigemDeNegocio,
  type PedidoDeFunil,
  type PedidoDeMoverNegocio,
  type PedidoDeMudarNegocio,
  type PedidoDeNegocio,
  type Responsavel,
  type ResumoDoNegocio,
  type TipoDeEtapa,
} from "@mago-os/contratos";
import type pg from "pg";
import { avisarPessoas } from "../agenda/servico.ts";
import { condicaoDosContatos, type QuemOlhaContatos } from "../contatos/servico.ts";
import { areasDaAcao, type PermissoesNaEmpresa } from "../permissoes/verificar.ts";
import { cadenciaDaEtapa, pararCadenciaDoNegocio } from "./cadencias.ts";
import { inserirCriteriosPadrao } from "./criterios-padrao.ts";
import { pessoaQueCuida } from "./quem-cuida.ts";
import { RecusaDeVendas } from "./recusa.ts";

export { pessoaQueCuida, RecusaDeVendas };

export type AcaoEmVendas = "ver" | "criar" | "editar" | "aprovar";

export interface QuemOlhaNegocios {
  pessoaId: string;
  alcance: Alcance;
  areas: string[];
}

export function quemOlhaNegocios(
  p: PermissoesNaEmpresa,
  pessoaId: string,
  acao: AcaoEmVendas,
): QuemOlhaNegocios {
  return {
    pessoaId,
    alcance: p.modulos.get("vendas")?.acoes[acao] ?? "nada",
    areas: areasDaAcao(p, "vendas", acao),
  };
}

export const naoAlcanca = (olham: QuemOlhaNegocios[]) => olham.some((q) => q.alcance === "nada");

/** A condição SQL (sobre o apelido "n") dos negócios que todos os que olham alcançam. */
export function condicaoDosNegocios(olham: QuemOlhaNegocios[], valores: unknown[], n = "n"): string {
  const v = (x: unknown) => {
    valores.push(x);
    return `$${valores.length}`;
  };
  const partes = olham.map((q) => {
    if (q.alcance === "nada") return "false";
    if (q.alcance === "tudo") return "true";
    const eu = v(q.pessoaId);
    const meus = `(${n}.responsavel_pessoa_id = ${eu} or ${n}.criado_por = ${eu})`;
    if (q.alcance === "equipe" && q.areas.length > 0)
      return `(${meus} or exists (select 1 from canais_de_contato cc where cc.id = ${n}.canal_id
                 and cc.empresa_id = ${n}.empresa_id and cc.area = any(${v(q.areas)}::text[])))`;
    return meus;
  });
  return partes.length === 0 ? "false" : `(${partes.join(" and ")})`;
}

// ---------------------------------------------------------------------------------------------------------------
// Funis e motivos

/**
 * M9-15 (decisão 0082): a etapa nova usa a cadência padrão do funil quando é aberta e não é a primeira aberta (na
 * primeira, o SDR ainda está conversando com o cliente).
 */
function usaCadenciaPadraoAoNascer(etapas: { tipo: TipoDeEtapa }[]): (i: number) => boolean {
  const primeira = etapas.findIndex((e) => e.tipo === "aberta");
  return (i) => etapas[i]?.tipo === "aberta" && i !== primeira;
}

/** O funil padrão e os motivos de perda nascem na primeira vez que a empresa usa vendas. */
export async function garantirFunilPadrao(c: pg.PoolClient): Promise<void> {
  const tem = await c.query("select 1 from funis where empresa_id = empresa_ativa() limit 1");
  if (tem.rowCount) return;
  // Dois pedidos ao mesmo tempo: só um cria (a trava vale até o fim da transação).
  await c.query("select pg_advisory_xact_lock(hashtext('funil-padrao:' || empresa_ativa()::text))");
  if ((await c.query("select 1 from funis where empresa_id = empresa_ativa() limit 1")).rowCount) return;
  const f = await c.query<{ id: string }>(
    "insert into funis (empresa_id, nome, padrao) values (empresa_ativa(), $1, true) returning id",
    [FUNIL_PADRAO.nome],
  );
  const funilId = f.rows[0]?.id as string;
  const padrao = usaCadenciaPadraoAoNascer(FUNIL_PADRAO.etapas);
  await c.query(
    `insert into etapas_de_funil (empresa_id, funil_id, nome, tipo, ordem, usa_cadencia_padrao)
     select empresa_ativa(), $1, x.nome, x.tipo, x.ordem, x.padrao
       from unnest($2::text[], $3::text[], $4::boolean[]) with ordinality as x(nome, tipo, padrao, ordem)`,
    [
      funilId,
      FUNIL_PADRAO.etapas.map((e) => e.nome),
      FUNIL_PADRAO.etapas.map((e) => e.tipo),
      FUNIL_PADRAO.etapas.map((_, i) => padrao(i)),
    ],
  );
  await inserirCriteriosPadrao(c, funilId);
  if (!(await c.query("select 1 from motivos_de_perda where empresa_id = empresa_ativa() limit 1")).rowCount)
    await c.query(
      `insert into motivos_de_perda (empresa_id, nome, ordem)
       select empresa_ativa(), x.nome, x.ordem from unnest($1::text[]) with ordinality as x(nome, ordem)`,
      [MOTIVOS_DE_PERDA_PADRAO],
    );
}

export async function listarFunis(c: pg.PoolClient, comArquivados = false): Promise<Funil[]> {
  await garantirFunilPadrao(c);
  const r = await c.query<{
    id: string;
    nome: string;
    padrao: boolean;
    arquivado: boolean;
    etapas: Funil["etapas"];
    espaco: string | null;
    cadencia_padrao: string | null;
    gerar_cobranca: boolean;
    categoria: string | null;
    canais: string[] | null;
  }>(
    `select f.id, f.nome, f.padrao, f.arquivado, f.espaco_para_projeto_id as espaco,
            f.cadencia_padrao_id as cadencia_padrao, f.gerar_cobranca_ao_aceitar as gerar_cobranca,
            f.categoria_da_receita_id as categoria, f.canais_da_cobranca as canais,
            coalesce((select json_agg(json_build_object('id', e.id, 'nome', e.nome, 'tipo', e.tipo, 'ordem', e.ordem,
                                                    'cadenciaId', e.cadencia_id,
                                                    'usaCadenciaPadrao', e.usa_cadencia_padrao)
                                 order by e.ordem, e.nome)
                        from etapas_de_funil e where e.funil_id = f.id and e.empresa_id = f.empresa_id), '[]') as etapas
       from funis f where f.empresa_id = empresa_ativa() ${comArquivados ? "" : "and not f.arquivado"}
      order by f.padrao desc, f.ordem, f.nome`,
  );
  return r.rows.map(({ espaco, cadencia_padrao, gerar_cobranca, categoria, canais, ...f }) => ({
    ...f,
    espacoParaProjetoId: espaco,
    cadenciaPadraoId: cadencia_padrao,
    gerarCobrancaAoAceitar: gerar_cobranca,
    categoriaDaReceitaId: categoria,
    canaisDaCobranca: canais?.length ? CANAIS_DA_COBRANCA.filter((k) => canais.includes(k)) : null,
  }));
}

/** Cria (id nulo) ou muda um funil, com a lista completa das etapas. */
export async function salvarFunil(c: pg.PoolClient, id: string | null, p: PedidoDeFunil): Promise<Funil> {
  await garantirFunilPadrao(c);
  let funilId = id;
  if (!funilId) {
    const n = await c.query<{ n: number }>(
      "select count(*)::int as n from funis where empresa_id = empresa_ativa()",
    );
    if ((n.rows[0]?.n ?? 0) >= 20) throw new RecusaDeVendas("A empresa já tem 20 funis.");
    const f = await c.query<{ id: string }>(
      "insert into funis (empresa_id, nome, ordem) values (empresa_ativa(), $1, $2) returning id",
      [p.nome.trim(), n.rows[0]?.n ?? 0],
    );
    funilId = f.rows[0]?.id as string;
    await inserirCriteriosPadrao(c, funilId);
  } else {
    const f = await c.query(
      "update funis set nome = $2, atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()",
      [funilId, p.nome.trim()],
    );
    if (!f.rowCount) throw new RecusaDeVendas("Funil não encontrado.");
  }
  const antes = await c.query<{ id: string; tipo: string; nome: string }>(
    "select id, tipo, nome from etapas_de_funil where funil_id = $1 and empresa_id = empresa_ativa() for update",
    [funilId],
  );
  const existentes = new Map(antes.rows.map((e) => [e.id, e]));
  for (const e of p.etapas) {
    if (!e.id) continue;
    const velha = existentes.get(e.id);
    if (!velha) throw new RecusaDeVendas("Alguma etapa não é deste funil.");
    if (velha.tipo !== e.tipo) throw new RecusaDeVendas(`O tipo da etapa ${velha.nome} não muda.`);
  }
  const ficam = new Set(p.etapas.flatMap((e) => (e.id ? [e.id] : [])));
  const saem = antes.rows.filter((e) => !ficam.has(e.id));
  if (saem.length > 0) {
    const ocupadas = await c.query<{ nome: string }>(
      `select e.nome from etapas_de_funil e where e.id = any($1::uuid[])
         and exists (select 1 from negocios n where n.etapa_id = e.id and n.empresa_id = e.empresa_id)`,
      [saem.map((e) => e.id)],
    );
    if (ocupadas.rowCount)
      throw new RecusaDeVendas(
        `A etapa ${ocupadas.rows[0]?.nome} tem negócios: mova-os antes de tirar a etapa.`,
      );
    await c.query("delete from etapas_de_funil where id = any($1::uuid[]) and empresa_id = empresa_ativa()", [
      saem.map((e) => e.id),
    ]);
  }
  // M9-09: a cadência de cada etapa aberta (ganho e perdido não têm). A cadência nova numa etapa precisa estar ligada
  // nesta empresa; a que já estava pode ficar (a tela mostra "desligada").
  const atuais = new Map(
    (
      await c.query<{ id: string; cadencia_id: string | null }>(
        "select id, cadencia_id from etapas_de_funil where funil_id = $1 and empresa_id = empresa_ativa()",
        [funilId],
      )
    ).rows.map((l) => [l.id, l.cadencia_id]),
  );
  const novas = [
    ...new Set(
      p.etapas.flatMap((e) =>
        e.tipo === "aberta" && e.cadenciaId && (!e.id || atuais.get(e.id) !== e.cadenciaId)
          ? [e.cadenciaId]
          : [],
      ),
    ),
  ];
  if (novas.length > 0) {
    const n = await c.query<{ n: number }>(
      "select count(*)::int as n from cadencias where empresa_id = empresa_ativa() and id = any($1::uuid[]) and ativa",
      [novas],
    );
    if ((n.rows[0]?.n ?? 0) !== novas.length)
      throw new RecusaDeVendas("Alguma cadência não existe nesta empresa ou está desligada.");
  }
  // M9-15: sem o campo, a etapa que já existe fica como está; a nova segue a regra de quando nasce.
  const padraoAoNascer = usaCadenciaPadraoAoNascer(p.etapas);
  for (const [ordem, e] of p.etapas.entries()) {
    const cadencia = e.tipo === "aberta" ? (e.cadenciaId ?? null) : null;
    const usaPadrao = e.tipo === "aberta" ? (e.usaCadenciaPadrao ?? null) : false;
    if (e.id)
      await c.query(
        `update etapas_de_funil set nome = $2, ordem = $3,
                cadencia_id = case when $4::boolean then $5 else cadencia_id end,
                usa_cadencia_padrao = coalesce($6, usa_cadencia_padrao)
          where id = $1 and empresa_id = empresa_ativa()`,
        [e.id, e.nome.trim(), ordem, e.tipo !== "aberta" || e.cadenciaId !== undefined, cadencia, usaPadrao],
      );
    else
      await c.query(
        `insert into etapas_de_funil (empresa_id, funil_id, nome, tipo, ordem, cadencia_id, usa_cadencia_padrao)
         values (empresa_ativa(), $1, $2, $3, $4, $5, $6)`,
        [funilId, e.nome.trim(), e.tipo, ordem, cadencia, usaPadrao ?? padraoAoNascer(ordem)],
      );
  }
  // M9-15: a cadência padrão do funil. A escolhida agora precisa estar ligada nesta empresa; a que já estava pode
  // ficar (desligada, ninguém entra nela).
  if (p.cadenciaPadraoId !== undefined) {
    const antes = await c.query<{ cadencia: string | null }>(
      "select cadencia_padrao_id as cadencia from funis where id = $1 and empresa_id = empresa_ativa()",
      [funilId],
    );
    if (p.cadenciaPadraoId !== (antes.rows[0]?.cadencia ?? null)) {
      if (p.cadenciaPadraoId) {
        const k = await c.query(
          "select 1 from cadencias where id = $1 and empresa_id = empresa_ativa() and ativa",
          [p.cadenciaPadraoId],
        );
        if (!k.rowCount)
          throw new RecusaDeVendas("Escolha uma cadência ligada desta empresa para o padrão do funil.");
      }
      await c.query(
        "update funis set cadencia_padrao_id = $2 where id = $1 and empresa_id = empresa_ativa()",
        [funilId, p.cadenciaPadraoId],
      );
    }
  }
  // M9-08: o espaço onde nasce o projeto quando uma proposta é aceita (um espaço ativo desta empresa).
  const espacoAntes = (
    await c.query<{ espaco: string | null }>(
      "select espaco_para_projeto_id as espaco from funis where id = $1 and empresa_id = empresa_ativa()",
      [funilId],
    )
  ).rows[0]?.espaco;
  if (p.espacoParaProjetoId !== undefined && p.espacoParaProjetoId !== espacoAntes) {
    if (p.espacoParaProjetoId) {
      const e = await c.query(
        "select 1 from espacos where id = $1 and empresa_id = empresa_ativa() and situacao = 'ativo'",
        [p.espacoParaProjetoId],
      );
      if (!e.rowCount) throw new RecusaDeVendas("Escolha um espaço ativo desta empresa para os projetos.");
    }
    await c.query(
      "update funis set espaco_para_projeto_id = $2 where id = $1 and empresa_id = empresa_ativa()",
      [funilId, p.espacoParaProjetoId],
    );
  }
  // M10-06: gerar a cobrança ao aceitar e a categoria de receita (uma categoria de receita ativa desta empresa).
  if (p.categoriaDaReceitaId) {
    const k = await c.query(
      "select 1 from categorias_financeiras where id = $1 and empresa_id = empresa_ativa() and tipo = 'receita' and situacao = 'ativa'",
      [p.categoriaDaReceitaId],
    );
    if (!k.rowCount) throw new RecusaDeVendas("Escolha uma categoria de receita ativa desta empresa.");
  }
  if (p.gerarCobrancaAoAceitar !== undefined || p.categoriaDaReceitaId !== undefined)
    await c.query(
      `update funis set gerar_cobranca_ao_aceitar = coalesce($2, gerar_cobranca_ao_aceitar),
              categoria_da_receita_id = case when $3 then $4::uuid else categoria_da_receita_id end
        where id = $1 and empresa_id = empresa_ativa()`,
      [
        funilId,
        p.gerarCobrancaAoAceitar ?? null,
        p.categoriaDaReceitaId !== undefined,
        p.categoriaDaReceitaId ?? null,
      ],
    );
  // M10-14: os canais da cobrança das vendas deste funil (nulo: os da empresa).
  if (p.canaisDaCobranca !== undefined)
    await c.query("update funis set canais_da_cobranca = $2 where id = $1 and empresa_id = empresa_ativa()", [
      funilId,
      p.canaisDaCobranca?.length ? CANAIS_DA_COBRANCA.filter((k) => p.canaisDaCobranca?.includes(k)) : null,
    ]);
  if (p.padrao) {
    await c.query(
      "update funis set padrao = false where empresa_id = empresa_ativa() and padrao and id <> $1",
      [funilId],
    );
    await c.query(
      "update funis set padrao = true, arquivado = false where id = $1 and empresa_id = empresa_ativa()",
      [funilId],
    );
  }
  return (await listarFunis(c, true)).find((f) => f.id === funilId) as Funil;
}

export async function arquivarFunil(c: pg.PoolClient, id: string, arquivado: boolean): Promise<void> {
  const r = await c.query<{ padrao: boolean }>(
    "select padrao from funis where id = $1 and empresa_id = empresa_ativa()",
    [id],
  );
  if (!r.rowCount) throw new RecusaDeVendas("Funil não encontrado.");
  if (arquivado && r.rows[0]?.padrao)
    throw new RecusaDeVendas("O funil padrão não arquiva: escolha outro padrão antes.");
  await c.query(
    "update funis set arquivado = $2, atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()",
    [id, arquivado],
  );
}

export async function listarMotivos(c: pg.PoolClient, comArquivados = false): Promise<MotivoDePerda[]> {
  await garantirFunilPadrao(c);
  const r = await c.query<MotivoDePerda>(
    `select id, nome, arquivado from motivos_de_perda where empresa_id = empresa_ativa()
       ${comArquivados ? "" : "and not arquivado"} order by ordem, nome`,
  );
  return r.rows;
}

/** A lista completa dos motivos: com id muda o nome ou arquiva; sem id é novo. Motivo nunca se apaga. */
export async function salvarMotivos(
  c: pg.PoolClient,
  motivos: { id?: string; nome: string; arquivado?: boolean }[],
): Promise<MotivoDePerda[]> {
  await garantirFunilPadrao(c);
  for (const [ordem, m] of motivos.entries()) {
    if (m.id) {
      const r = await c.query(
        "update motivos_de_perda set nome = $2, arquivado = $3, ordem = $4 where id = $1 and empresa_id = empresa_ativa()",
        [m.id, m.nome.trim(), m.arquivado ?? false, ordem],
      );
      if (!r.rowCount) throw new RecusaDeVendas("Algum motivo não é desta empresa.");
    } else
      await c.query(
        "insert into motivos_de_perda (empresa_id, nome, ordem) values (empresa_ativa(), $1, $2)",
        [m.nome.trim(), ordem],
      );
  }
  return listarMotivos(c, true);
}

// ---------------------------------------------------------------------------------------------------------------
// Negócios

interface LinhaDoNegocio {
  id: string;
  titulo: string;
  contato_id: string;
  contato_nome: string;
  organizacao_id: string | null;
  organizacao_nome: string | null;
  funil_id: string;
  etapa_id: string;
  situacao: Negocio["situacao"];
  valor_centavos: string | null;
  moeda: Negocio["moeda"];
  responsavel_pessoa_id: string | null;
  responsavel_agente_id: string | null;
  origem: OrigemDeNegocio;
  canal_id: string | null;
  previsao: string | null;
  motivo_id: string | null;
  motivo_nome: string | null;
  observacao_da_perda: string | null;
  nota: number | null;
  motivo_da_nota: string | null;
  nota_em: Date | null;
  criado_em: Date;
  atualizado_em: Date;
  fechado_em: Date | null;
}

const COLUNAS = `n.id, n.titulo, n.contato_id, k.nome as contato_nome,
  (select o.id from contatos_em_organizacoes co join contatos o on o.id = co.organizacao_id and o.empresa_id = co.empresa_id
    where co.pessoa_id = n.contato_id and co.empresa_id = n.empresa_id order by co.organizacao_id limit 1) as organizacao_id,
  (select o.nome from contatos_em_organizacoes co join contatos o on o.id = co.organizacao_id and o.empresa_id = co.empresa_id
    where co.pessoa_id = n.contato_id and co.empresa_id = n.empresa_id order by co.organizacao_id limit 1) as organizacao_nome,
  n.funil_id, n.etapa_id, n.situacao, n.valor_centavos, n.moeda, n.responsavel_pessoa_id, n.responsavel_agente_id,
  n.origem, n.canal_id, to_char(n.previsao_de_fechamento, 'YYYY-MM-DD') as previsao, n.motivo_da_perda_id as motivo_id,
  m.nome as motivo_nome, n.observacao_da_perda, n.nota, n.motivo_da_nota, n.nota_em, n.criado_em, n.atualizado_em,
  n.fechado_em`;

const DE = `from negocios n
  join contatos k on k.id = n.contato_id and k.empresa_id = n.empresa_id
  left join motivos_de_perda m on m.id = n.motivo_da_perda_id and m.empresa_id = n.empresa_id`;

const responsavelDe = (l: { responsavel_pessoa_id: string | null; responsavel_agente_id: string | null }) =>
  l.responsavel_pessoa_id
    ? { tipo: "pessoa" as const, pessoaId: l.responsavel_pessoa_id }
    : l.responsavel_agente_id
      ? { tipo: "agente" as const, agenteId: l.responsavel_agente_id }
      : null;

function paraResumo(l: LinhaDoNegocio): ResumoDoNegocio {
  return {
    id: l.id,
    titulo: l.titulo,
    contato: { id: l.contato_id, nome: l.contato_nome },
    funilId: l.funil_id,
    etapaId: l.etapa_id,
    situacao: l.situacao,
    valorCentavos: l.valor_centavos === null ? null : Number(l.valor_centavos),
    moeda: l.moeda,
    responsavel: responsavelDe(l),
    previsaoDeFechamento: l.previsao,
    nota: l.nota,
    atualizadoEm: l.atualizado_em.toISOString(),
  };
}

async function itensDo(c: pg.PoolClient, negocioId: string): Promise<ItemNoNegocio[]> {
  const r = await c.query<{
    item_id: string;
    nome: string;
    quantidade: string;
    preco_centavos: string;
    desconto: string;
  }>(
    `select item_id, nome, quantidade, preco_centavos, desconto_porcento as desconto from itens_do_negocio
      where negocio_id = $1 and empresa_id = empresa_ativa() order by ordem, nome`,
    [negocioId],
  );
  return r.rows.map((l) => ({
    itemId: l.item_id,
    nome: l.nome,
    quantidade: Number(l.quantidade),
    precoCentavos: Number(l.preco_centavos),
    descontoPorcento: Number(l.desconto),
  }));
}

async function paraNegocio(c: pg.PoolClient, l: LinhaDoNegocio): Promise<Negocio> {
  return {
    id: l.id,
    titulo: l.titulo,
    contato: { id: l.contato_id, nome: l.contato_nome },
    organizacao: l.organizacao_id ? { id: l.organizacao_id, nome: l.organizacao_nome ?? "" } : null,
    funilId: l.funil_id,
    etapaId: l.etapa_id,
    situacao: l.situacao,
    valorCentavos: l.valor_centavos === null ? null : Number(l.valor_centavos),
    moeda: l.moeda,
    itens: await itensDo(c, l.id),
    responsavel: responsavelDe(l),
    origem: l.origem,
    canalId: l.canal_id,
    previsaoDeFechamento: l.previsao,
    motivoDaPerda: l.motivo_id ? { id: l.motivo_id, nome: l.motivo_nome ?? "" } : null,
    observacaoDaPerda: l.observacao_da_perda,
    nota:
      l.nota !== null && l.motivo_da_nota !== null && l.nota_em !== null
        ? { valor: l.nota, motivo: l.motivo_da_nota, em: l.nota_em.toISOString() }
        : null,
    criadoEm: l.criado_em.toISOString(),
    atualizadoEm: l.atualizado_em.toISOString(),
    fechadoEm: l.fechado_em ? l.fechado_em.toISOString() : null,
  };
}

export async function listarNegocios(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  f: FiltroDeNegocios,
  limite = 500,
): Promise<ResumoDoNegocio[]> {
  const valores: unknown[] = [];
  const v = (x: unknown) => {
    valores.push(x);
    return `$${valores.length}`;
  };
  const partes = ["n.empresa_id = empresa_ativa()", condicaoDosNegocios(olham, valores)];
  partes.push(`n.situacao = ${v(f.situacao ?? "aberto")}`);
  if (f.funilId) partes.push(`n.funil_id = ${v(f.funilId)}`);
  if (f.etapaId) partes.push(`n.etapa_id = ${v(f.etapaId)}`);
  if (f.responsavelPessoaId) partes.push(`n.responsavel_pessoa_id = ${v(f.responsavelPessoaId)}`);
  if (f.responsavelAgenteId) partes.push(`n.responsavel_agente_id = ${v(f.responsavelAgenteId)}`);
  if (f.origem) partes.push(`n.origem = ${v(f.origem)}`);
  if (f.contatoId) partes.push(`n.contato_id = ${v(f.contatoId)}`);
  if (f.previsaoAte) partes.push(`n.previsao_de_fechamento <= ${v(f.previsaoAte)}::date`);
  if (f.texto?.trim()) {
    const t = v(`%${f.texto.trim().replace(/[\\%_]/g, (x) => `\\${x}`)}%`);
    partes.push(`(unaccent(n.titulo) ilike unaccent(${t}) or unaccent(k.nome) ilike unaccent(${t}))`);
  }
  const r = await c.query<LinhaDoNegocio>(
    `select ${COLUNAS} ${DE} where ${partes.join(" and ")} order by n.atualizado_em desc limit ${v(limite)}`,
    valores,
  );
  return r.rows.map(paraResumo);
}

export async function buscarNegocio(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  id: string,
  travar = false,
): Promise<Negocio | null> {
  const valores: unknown[] = [id];
  const r = await c.query<LinhaDoNegocio>(
    `select ${COLUNAS} ${DE} where n.id = $1 and n.empresa_id = empresa_ativa() and ${condicaoDosNegocios(olham, valores)}
     ${travar ? "for update of n" : ""}`,
    valores,
  );
  return r.rows[0] ? paraNegocio(c, r.rows[0]) : null;
}

/** O responsável existe na empresa (pessoa com vínculo ativo ou agente ligado). */
async function conferirResponsavel(c: pg.PoolClient, r: Responsavel | null | undefined) {
  if (!r) return;
  const ok =
    r.tipo === "pessoa"
      ? await c.query(
          "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
          [r.pessoaId],
        )
      : await c.query(
          "select 1 from agentes where empresa_id = empresa_ativa() and id = $1 and situacao <> 'desligado'",
          [r.agenteId],
        );
  if (!ok.rowCount) throw new RecusaDeVendas("O responsável não está ativo nesta empresa.");
}

/** Os itens do catálogo com o preço de agora (ativos, na moeda do negócio). */
async function itensDoCatalogo(
  c: pg.PoolClient,
  itens: { itemId: string; quantidade: number; descontoPorcento?: number }[],
  moeda: string,
): Promise<ItemNoNegocio[]> {
  if (itens.length === 0) return [];
  const r = await c.query<{
    id: string;
    nome: string;
    preco_centavos: string;
    moeda: string;
    situacao: string;
  }>(
    "select id, nome, preco_centavos, moeda, situacao from itens_do_catalogo where empresa_id = empresa_ativa() and id = any($1::uuid[])",
    [itens.map((i) => i.itemId)],
  );
  const porId = new Map(r.rows.map((l) => [l.id, l]));
  return itens.map((i) => {
    const l = porId.get(i.itemId);
    if (!l) throw new RecusaDeVendas("Algum item não existe no catálogo.");
    if (l.situacao !== "ativo") throw new RecusaDeVendas(`O item ${l.nome} está arquivado no catálogo.`);
    if (l.moeda !== moeda)
      throw new RecusaDeVendas(`O item ${l.nome} tem outra moeda: use a mesma do negócio.`);
    return {
      itemId: l.id,
      nome: l.nome,
      quantidade: i.quantidade,
      precoCentavos: Number(l.preco_centavos),
      descontoPorcento: i.descontoPorcento ?? 0,
    };
  });
}

/** A soma dos itens, com o desconto de cada um. */
export const somaDosItens = (itens: ItemNoNegocio[]) =>
  Math.round(itens.reduce((s, i) => s + i.precoCentavos * i.quantidade * (1 - i.descontoPorcento / 100), 0));

async function gravarItens(c: pg.PoolClient, negocioId: string, itens: ItemNoNegocio[]) {
  await c.query("delete from itens_do_negocio where negocio_id = $1 and empresa_id = empresa_ativa()", [
    negocioId,
  ]);
  for (const [ordem, i] of itens.entries())
    await c.query(
      `insert into itens_do_negocio (empresa_id, negocio_id, item_id, nome, quantidade, preco_centavos, desconto_porcento, ordem)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7)`,
      [negocioId, i.itemId, i.nome, i.quantidade, i.precoCentavos, i.descontoPorcento, ordem],
    );
}

export interface AutorDoNegocio {
  pessoaId: string | null;
  agenteId: string | null;
}

export async function registrarAcontecimento(
  c: pg.PoolClient,
  negocioId: string,
  tipo:
    | "criou"
    | "mudou"
    | "moveu"
    | "ganhou"
    | "perdeu"
    | "reabriu"
    | "avaliou"
    | "marcou_reuniao"
    | "criou_tarefa",
  autor: AutorDoNegocio,
  extra: { de?: string; para?: string; detalhes?: Record<string, unknown> } = {},
) {
  await c.query(
    `insert into acontecimentos_de_negocio (empresa_id, negocio_id, tipo, pessoa_id, agente_id, de_etapa_id, para_etapa_id, detalhes)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7)`,
    [
      negocioId,
      tipo,
      autor.pessoaId,
      autor.agenteId,
      extra.de ?? null,
      extra.para ?? null,
      extra.detalhes ?? {},
    ],
  );
}

/** Funil e etapa do pedido (ou o padrão, na primeira aberta), conferidos. */
async function funilEEtapa(c: pg.PoolClient, funilId?: string, etapaId?: string) {
  await garantirFunilPadrao(c);
  const f = await c.query<{ id: string }>(
    funilId
      ? "select id from funis where id = $1 and empresa_id = empresa_ativa() and not arquivado"
      : "select id from funis where empresa_id = empresa_ativa() and padrao",
    funilId ? [funilId] : [],
  );
  const funil = f.rows[0]?.id;
  if (!funil) throw new RecusaDeVendas("Funil não encontrado.");
  const e = await c.query<{ id: string; tipo: string }>(
    etapaId
      ? "select id, tipo from etapas_de_funil where id = $2 and funil_id = $1 and empresa_id = empresa_ativa()"
      : "select id, tipo from etapas_de_funil where funil_id = $1 and empresa_id = empresa_ativa() and tipo = 'aberta' order by ordem limit 1",
    etapaId ? [funil, etapaId] : [funil],
  );
  const etapa = e.rows[0];
  if (!etapa) throw new RecusaDeVendas("Etapa não encontrada neste funil.");
  if (etapa.tipo !== "aberta") throw new RecusaDeVendas("O negócio novo começa numa etapa aberta.");
  return { funilId: funil, etapaId: etapa.id };
}

/**
 * A linha do resumo do dia com os negócios abertos sem responsável (nada sem dono), só para quem configura vendas da
 * empresa inteira (alcance "tudo" em "aprovar"): quem vê só a própria área não recebe números de outras áreas.
 */
export async function linhaDosNegociosSemDono(
  c: pg.PoolClient,
  p: PermissoesNaEmpresa | null,
): Promise<string> {
  if ((p?.modulos.get("vendas")?.acoes.aprovar ?? "nada") !== "tudo") return "";
  const r = await c.query<{ n: number }>(
    `select count(*)::int as n from negocios where empresa_id = empresa_ativa() and situacao = 'aberto'
        and responsavel_pessoa_id is null and responsavel_agente_id is null`,
  );
  const n = r.rows[0]?.n ?? 0;
  return n === 0
    ? ""
    : n === 1
      ? "\n\n1 negócio aberto sem responsável em Vendas."
      : `\n\n${n} negócios abertos sem responsável em Vendas.`;
}

export async function criarNegocio(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  p: PedidoDeNegocio,
  origem: OrigemDeNegocio,
  canalId: string | null = null,
  /** Quem olha os contatos (a pessoa e o responsável pelo agente): o negócio só nasce para um contato que todos veem. */
  olhamContatos: QuemOlhaContatos[] | null = null,
): Promise<Negocio> {
  if (naoAlcanca(olham)) throw new RecusaDeVendas("Sem permissão para cadastrar negócios.");
  const valoresK: unknown[] = [p.contatoId];
  const contato = await c.query(
    `select 1 from contatos k where k.id = $1 and k.empresa_id = empresa_ativa() and k.situacao <> 'juntado'
       and ${olhamContatos ? condicaoDosContatos(olhamContatos, valoresK) : "true"}`,
    valoresK,
  );
  if (!contato.rowCount) throw new RecusaDeVendas("Contato não encontrado.");
  const { funilId, etapaId } = await funilEEtapa(c, p.funilId, p.etapaId);
  await conferirResponsavel(c, p.responsavel);
  const moeda = p.moeda ?? "BRL";
  const itens = await itensDoCatalogo(c, p.itens ?? [], moeda);
  // Quem só alcança "os meus" e cadastra sem responsável fica como responsável (senão não veria o próprio negócio).
  let responsavel =
    p.responsavel !== undefined
      ? p.responsavel
      : autor.pessoaId && olham.some((q) => q.alcance !== "tudo")
        ? { tipo: "pessoa" as const, pessoaId: autor.pessoaId }
        : null;
  // Nada sem dono (08/12/2026): o negócio que nasce pelo canal, ou por um agente que não escolheu o responsável, fica
  // com quem cuida (vendedor padrão ou administrador), que é avisado. Uma pessoa que cadastra à mão escolhe.
  let avisar: string | null = null;
  if (!responsavel && (origem === "canal" || (autor.agenteId && p.responsavel === undefined))) {
    avisar = await pessoaQueCuida(c, { responsavelPessoaId: null, canalId });
    if (avisar) responsavel = { tipo: "pessoa", pessoaId: avisar };
  }
  const valor =
    p.valorCentavos !== undefined && p.valorCentavos !== null
      ? p.valorCentavos
      : itens.length
        ? somaDosItens(itens)
        : null;
  const r = await c.query<{ id: string }>(
    `insert into negocios (empresa_id, titulo, contato_id, funil_id, etapa_id, valor_centavos, moeda, responsavel_pessoa_id,
       responsavel_agente_id, origem, canal_id, previsao_de_fechamento, criado_por, criado_por_agente_id)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
    [
      p.titulo.trim(),
      p.contatoId,
      funilId,
      etapaId,
      valor,
      moeda,
      responsavel?.tipo === "pessoa" ? responsavel.pessoaId : null,
      responsavel?.tipo === "agente" ? responsavel.agenteId : null,
      origem,
      canalId,
      p.previsaoDeFechamento ?? null,
      autor.pessoaId,
      autor.agenteId,
    ],
  );
  const id = r.rows[0]?.id as string;
  await gravarItens(c, id, itens);
  await registrarAcontecimento(c, id, "criou", autor, { para: etapaId });
  if (avisar)
    await avisarPessoas(c, {
      tipo: "negocio_para_voce",
      texto: `O negócio novo "${p.titulo.trim().slice(0, 120)}" ficou com você.`,
      link: `/vendas/${id}`,
      para: [avisar],
    });
  // M9-09: a etapa com cadência põe o negócio nela (sem travar o cadastro).
  await cadenciaDaEtapa(c, id, etapaId, autor);
  return (await buscarNegocio(c, [{ pessoaId: "", alcance: "tudo", areas: [] }], id)) as Negocio;
}

export async function mudarNegocio(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  id: string,
  m: PedidoDeMudarNegocio,
): Promise<{ negocio: Negocio; campos: string[] } | null> {
  const antes = await buscarNegocio(c, olham, id, true);
  if (!antes) return null;
  const campos: string[] = [];
  const sets: string[] = [];
  const valores: unknown[] = [id];
  const por = (coluna: string, valor: unknown, campo: string) => {
    campos.push(campo);
    valores.push(valor);
    sets.push(`${coluna} = $${valores.length}`);
  };
  if (m.titulo !== undefined && m.titulo.trim() !== antes.titulo) por("titulo", m.titulo.trim(), "titulo");
  const moeda = m.moeda ?? antes.moeda;
  if (m.moeda !== undefined && m.moeda !== antes.moeda) por("moeda", m.moeda, "moeda");
  let itens: ItemNoNegocio[] | null = null;
  if (m.itens !== undefined) itens = await itensDoCatalogo(c, m.itens, moeda);
  else if (m.moeda !== undefined && m.moeda !== antes.moeda && antes.itens.length > 0)
    throw new RecusaDeVendas("Trocar a moeda pede a lista de itens de novo (na moeda nova).");
  if (m.valorCentavos !== undefined) {
    if (m.valorCentavos !== antes.valorCentavos) por("valor_centavos", m.valorCentavos, "valor");
  } else if (itens) {
    const soma = itens.length ? somaDosItens(itens) : null;
    if (soma !== antes.valorCentavos) por("valor_centavos", soma, "valor");
  }
  if (m.responsavel !== undefined && JSON.stringify(m.responsavel) !== JSON.stringify(antes.responsavel)) {
    await conferirResponsavel(c, m.responsavel);
    campos.push("responsavel");
    valores.push(m.responsavel?.tipo === "pessoa" ? m.responsavel.pessoaId : null);
    sets.push(`responsavel_pessoa_id = $${valores.length}`);
    valores.push(m.responsavel?.tipo === "agente" ? m.responsavel.agenteId : null);
    sets.push(`responsavel_agente_id = $${valores.length}`);
  }
  if (m.previsaoDeFechamento !== undefined && m.previsaoDeFechamento !== antes.previsaoDeFechamento)
    por("previsao_de_fechamento", m.previsaoDeFechamento, "previsao");
  if (sets.length > 0)
    await c.query(
      `update negocios set ${sets.join(", ")}, atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()`,
      valores,
    );
  if (itens) {
    await gravarItens(c, id, itens);
    if (!campos.includes("itens")) campos.push("itens");
  }
  if (campos.length > 0) await registrarAcontecimento(c, id, "mudou", autor, { detalhes: { campos } });
  return {
    negocio: (await buscarNegocio(c, [{ pessoaId: "", alcance: "tudo", areas: [] }], id)) as Negocio,
    campos,
  };
}

export interface Movimento {
  negocio: Negocio;
  deEtapaId: string;
  paraEtapaId: string;
  tipo: "moveu" | "ganhou" | "perdeu" | "reabriu";
}

/** Move para outra etapa do mesmo funil; perdido pede o motivo (ativo). */
export async function moverNegocio(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  id: string,
  p: PedidoDeMoverNegocio,
  soEtapasAbertas = false,
): Promise<Movimento | null> {
  const antes = await buscarNegocio(c, olham, id, true);
  if (!antes) return null;
  const e = await c.query<{ id: string; tipo: string; nome: string }>(
    "select id, tipo, nome from etapas_de_funil where id = $1 and funil_id = $2 and empresa_id = empresa_ativa()",
    [p.etapaId, antes.funilId],
  );
  const etapa = e.rows[0];
  if (!etapa) throw new RecusaDeVendas("Essa etapa não é do funil do negócio.");
  if (soEtapasAbertas && etapa.tipo !== "aberta")
    throw new RecusaDeVendas("Para ganho ou perdido, use fechar_negocio.");
  // Reabrir um negócio ganho ou perdido apaga a data e o motivo: pelo agente, não (só uma pessoa, pela tela).
  if (soEtapasAbertas && antes.situacao !== "aberto")
    throw new RecusaDeVendas("Esse negócio já foi fechado; só uma pessoa reabre, pela tela de Vendas.");
  if (etapa.id === antes.etapaId)
    return { negocio: antes, deEtapaId: antes.etapaId, paraEtapaId: etapa.id, tipo: "moveu" };
  let motivo: string | null = null;
  if (etapa.tipo === "perdido") {
    if (!p.motivoDaPerdaId) throw new RecusaDeVendas("Diga o motivo da perda.");
    const mo = await c.query(
      "select 1 from motivos_de_perda where id = $1 and empresa_id = empresa_ativa() and not arquivado",
      [p.motivoDaPerdaId],
    );
    if (!mo.rowCount) throw new RecusaDeVendas("Motivo da perda não encontrado.");
    motivo = p.motivoDaPerdaId;
  }
  await c.query(
    `update negocios set etapa_id = $2, motivo_da_perda_id = $3, observacao_da_perda = $4, atualizado_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [id, etapa.id, motivo, etapa.tipo === "perdido" ? p.observacao?.trim() || null : null],
  );
  const tipo =
    etapa.tipo === "ganho"
      ? "ganhou"
      : etapa.tipo === "perdido"
        ? "perdeu"
        : antes.situacao !== "aberto"
          ? "reabriu"
          : "moveu";
  await registrarAcontecimento(c, id, tipo, autor, {
    de: antes.etapaId,
    para: etapa.id,
    ...(motivo ? { detalhes: { motivoDaPerdaId: motivo } } : {}),
  });
  // M9-09: fechado, a cadência para; numa etapa aberta com cadência, o negócio entra nela.
  if (etapa.tipo === "aberta") await cadenciaDaEtapa(c, id, etapa.id, autor);
  else await pararCadenciaDoNegocio(c, id, "o negócio foi fechado");
  return {
    negocio: (await buscarNegocio(c, [{ pessoaId: "", alcance: "tudo", areas: [] }], id)) as Negocio,
    deEtapaId: antes.etapaId,
    paraEtapaId: etapa.id,
    tipo,
  };
}

/** A etapa de ganho ou de perdido do funil do negócio (para fechar sem saber o id). */
export async function etapaDeFechamento(
  c: pg.PoolClient,
  funilId: string,
  tipo: "ganho" | "perdido",
): Promise<string> {
  const r = await c.query<{ id: string }>(
    "select id from etapas_de_funil where funil_id = $1 and empresa_id = empresa_ativa() and tipo = $2",
    [funilId, tipo],
  );
  const id = r.rows[0]?.id;
  if (!id) throw new RecusaDeVendas(`O funil não tem etapa de ${tipo}.`);
  return id;
}

export interface AcontecimentoDoNegocio {
  tipo: string;
  pessoaId: string | null;
  agenteId: string | null;
  deEtapaId: string | null;
  paraEtapaId: string | null;
  detalhes: Record<string, unknown>;
  criadoEm: string;
}

export async function acontecimentosDoNegocio(
  c: pg.PoolClient,
  id: string,
): Promise<AcontecimentoDoNegocio[]> {
  const r = await c.query<{
    tipo: string;
    pessoa_id: string | null;
    agente_id: string | null;
    de_etapa_id: string | null;
    para_etapa_id: string | null;
    detalhes: Record<string, unknown>;
    criado_em: Date;
  }>(
    `select tipo, pessoa_id, agente_id, de_etapa_id, para_etapa_id, detalhes, criado_em from acontecimentos_de_negocio
      where negocio_id = $1 and empresa_id = empresa_ativa() order by criado_em, id`,
    [id],
  );
  return r.rows.map((l) => ({
    tipo: l.tipo,
    pessoaId: l.pessoa_id,
    agenteId: l.agente_id,
    deEtapaId: l.de_etapa_id,
    paraEtapaId: l.para_etapa_id,
    detalhes: l.detalhes,
    criadoEm: l.criado_em.toISOString(),
  }));
}

/**
 * O canal com "criar negócio para contato novo" ligado (decisão 2 da spec do M9): o contato novo vindo dele ganha um
 * negócio na primeira etapa aberta do funil escolhido (ou do padrão), sem responsável. Roda dentro da transação que
 * criou o contato; sem a opção, não faz nada.
 */
export async function negocioParaContatoNovo(
  c: pg.PoolClient,
  canalId: string,
  contatoId: string,
): Promise<string | null> {
  const r = await c.query<{ nome: string; ligado: boolean; funil: string | null }>(
    `select nome, negocio_para_contato_novo as ligado, funil_para_contato_novo as funil from canais_de_contato
      where id = $1 and empresa_id = empresa_ativa()`,
    [canalId],
  );
  const canal = r.rows[0];
  if (!canal?.ligado) return null;
  const funil = canal.funil
    ? (
        await c.query(
          "select 1 from funis where id = $1 and empresa_id = empresa_ativa() and not arquivado",
          [canal.funil],
        )
      ).rowCount
      ? canal.funil
      : undefined
    : undefined;
  const negocio = await criarNegocio(
    c,
    [{ pessoaId: "", alcance: "tudo", areas: [] }],
    { pessoaId: null, agenteId: null },
    {
      titulo: `Contato pelo ${canal.nome}`.slice(0, 200),
      contatoId,
      ...(funil ? { funilId: funil } : {}),
      responsavel: null,
    },
    "canal",
    canalId,
  );
  return negocio.id;
}
