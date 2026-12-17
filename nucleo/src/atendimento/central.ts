/**
 * A central de ajuda pública (M11-06, decisão 0109): a configuração, as categorias, os artigos (e as perguntas
 * frequentes), as imagens, a busca e o "não achei". Só o publicado tem trechos, então só ele aparece na página pública e
 * na busca dos agentes; o rascunho é só da equipe. O que o visitante escreve vai só para o chamado.
 */
import { createHash } from "node:crypto";
import {
  type AchadoNaCentral,
  type ArtigoDeAjuda,
  type ArtigoDeAjudaNaLista,
  type ArtigoPublico,
  type CategoriaDaAjuda,
  type CentralPublica,
  type ConfiguracaoDaCentral,
  ENDERECOS_RESERVADOS,
  type FiltroDeArtigos,
  type ImagemDoArtigo,
  type PedidoDeArtigo,
  type PedidoDeCategoriaDaAjuda,
  type PedidoDeConfiguracaoDaCentral,
  type PedidoDeMudarArtigo,
  type PedidoDeMudarCategoriaDaAjuda,
  type PedidoDeNaoAchei,
  type SituacaoDoArtigo,
  TAMANHO_MAXIMO_DA_IMAGEM,
  type TipoDeArtigo,
} from "@mago-os/contratos";
import type pg from "pg";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { criarAviso } from "../avisos/index.ts";
import { dividirEmTrechos } from "../conhecimento/trechos.ts";
import { agendarConfirmacaoDoChamado } from "../financeiro/emails.ts";
import { linkDoChamadoNoPortal } from "../portal/aviso.ts";
import { CANDIDATOS_POR_BUSCA, juntarPorRrf, vetorDaPergunta } from "../vetores/cliente.ts";
import { type VetorGuardado, vetoresHerdados } from "../vetores/rotina.ts";
import { destinatariosDoChamado } from "./filas.ts";
import {
  buscarChamado,
  criarChamado,
  pessoaQueCuidaDoAtendimento,
  type QuemOlhaChamados,
  RecusaDoAtendimento,
} from "./servico.ts";

const CONFIG = "'public.portugues_sem_acento'::regconfig";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Os limites da página pública (por endereço de internet e por empresa). */
export const LIMITES_DA_CENTRAL = {
  /** "Não achei" de um endereço de internet numa hora. */
  naoAcheiPorEndereco: 3,
  /** "Não achei" de uma empresa numa hora. */
  naoAcheiPorEmpresa: 30,
  /** Votos de um endereço de internet numa hora (em todos os artigos). */
  votosPorEndereco: 30,
};

/** O pedido passou do limite da página pública. */
export class LimiteDaCentral extends Error {}

const PADRAO: ConfiguracaoDaCentral = {
  endereco: null,
  ligada: false,
  titulo: "Central de ajuda",
  boasVindas: null,
  cor: "#4f46e5",
  categoriaDoChamadoId: null,
  filaDoChamadoId: null,
};

interface LinhaDaCentral {
  endereco: string;
  ligada: boolean;
  titulo: string;
  boas_vindas: string | null;
  cor: string;
  categoria_do_chamado_id: string | null;
  fila_do_chamado_id: string | null;
  atualizada_por: string | null;
}

async function linhaDaCentral(c: pg.PoolClient): Promise<LinhaDaCentral | null> {
  const r = await c.query<LinhaDaCentral>(
    `select endereco, ligada, titulo, boas_vindas, cor, categoria_do_chamado_id, fila_do_chamado_id, atualizada_por
       from centrais_de_ajuda where empresa_id = empresa_ativa()`,
  );
  return r.rows[0] ?? null;
}

export async function configuracaoDaCentral(c: pg.PoolClient): Promise<ConfiguracaoDaCentral> {
  const l = await linhaDaCentral(c);
  if (!l) return { ...PADRAO };
  return {
    endereco: l.endereco,
    ligada: l.ligada,
    titulo: l.titulo,
    boasVindas: l.boas_vindas,
    cor: l.cor,
    categoriaDoChamadoId: l.categoria_do_chamado_id,
    filaDoChamadoId: l.fila_do_chamado_id,
  };
}

/** Salva a configuração: o endereço livre e não reservado; ligar pede o endereço. */
export async function salvarConfiguracaoDaCentral(
  c: pg.PoolClient,
  pessoaId: string,
  p: PedidoDeConfiguracaoDaCentral,
): Promise<ConfiguracaoDaCentral> {
  const atual = await configuracaoDaCentral(c);
  const novo: ConfiguracaoDaCentral = {
    endereco: p.endereco ?? atual.endereco,
    ligada: p.ligada ?? atual.ligada,
    titulo: p.titulo?.trim() ?? atual.titulo,
    boasVindas: p.boasVindas === undefined ? atual.boasVindas : p.boasVindas?.trim() || null,
    cor: p.cor ?? atual.cor,
    categoriaDoChamadoId:
      p.categoriaDoChamadoId === undefined ? atual.categoriaDoChamadoId : p.categoriaDoChamadoId,
    filaDoChamadoId: p.filaDoChamadoId === undefined ? atual.filaDoChamadoId : p.filaDoChamadoId,
  };
  // A central nasce com o endereço: sem ele, nada se grava.
  if (!novo.endereco)
    throw new RecusaDoAtendimento(
      novo.ligada
        ? "Escolha o endereço da central antes de colocá-la no ar."
        : "Escolha o endereço da central primeiro.",
    );
  if (p.endereco !== undefined) {
    if (p.endereco.includes("--") || ENDERECOS_RESERVADOS.includes(p.endereco))
      throw new RecusaDoAtendimento("Esse endereço não pode ser usado. Escolha outro.");
    const livre = await c.query<{ livre: boolean }>("select endereco_da_central_livre($1) as livre", [
      p.endereco,
    ]);
    if (!livre.rows[0]?.livre) throw new RecusaDoAtendimento("Esse endereço já está em uso. Escolha outro.");
  }
  if (novo.categoriaDoChamadoId) {
    const r = await c.query(
      "select 1 from categorias_de_chamado where id = $1 and empresa_id = empresa_ativa() and ativa",
      [novo.categoriaDoChamadoId],
    );
    if (!r.rowCount) throw new RecusaDoAtendimento("Escolha uma categoria ativa do atendimento.");
  }
  if (novo.filaDoChamadoId) {
    const r = await c.query(
      "select 1 from filas_de_atendimento where id = $1 and empresa_id = empresa_ativa()",
      [novo.filaDoChamadoId],
    );
    if (!r.rowCount) throw new RecusaDoAtendimento("Fila não encontrada.");
  }
  try {
    await c.query("savepoint central");
    await c.query(
      `insert into centrais_de_ajuda (empresa_id, endereco, ligada, titulo, boas_vindas, cor, categoria_do_chamado_id,
                                      fila_do_chamado_id, atualizada_por)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (empresa_id) do update set endereco = excluded.endereco, ligada = excluded.ligada,
         titulo = excluded.titulo, boas_vindas = excluded.boas_vindas, cor = excluded.cor,
         categoria_do_chamado_id = excluded.categoria_do_chamado_id, fila_do_chamado_id = excluded.fila_do_chamado_id,
         atualizada_por = excluded.atualizada_por, atualizada_em = now()`,
      [
        novo.endereco,
        novo.ligada,
        novo.titulo,
        novo.boasVindas,
        novo.cor,
        novo.categoriaDoChamadoId,
        novo.filaDoChamadoId,
        pessoaId,
      ],
    );
    await c.query("release savepoint central");
  } catch (erro) {
    // Duas empresas escolhendo o mesmo endereço ao mesmo tempo: a segunda recebe a recusa.
    if ((erro as { code?: string }).code === "23505") {
      await c.query("rollback to savepoint central");
      throw new RecusaDoAtendimento("Esse endereço já está em uso. Escolha outro.");
    }
    throw erro;
  }
  return configuracaoDaCentral(c);
}

// --- Categorias ---

export async function listarCategoriasDaAjuda(c: pg.PoolClient): Promise<CategoriaDaAjuda[]> {
  const r = await c.query<{ id: string; nome: string; descricao: string | null; ordem: number }>(
    `select id, nome, descricao, ordem from categorias_da_ajuda where empresa_id = empresa_ativa()
      order by ordem, lower(nome)`,
  );
  return r.rows;
}

async function nomeDaCategoriaLivre(c: pg.PoolClient, nome: string, menosId: string | null) {
  const r = await c.query(
    `select 1 from categorias_da_ajuda where empresa_id = empresa_ativa() and lower(trim(nome)) = lower(trim($1))
        and id is distinct from $2`,
    [nome, menosId],
  );
  if (r.rowCount) throw new RecusaDoAtendimento("Já existe uma categoria com esse nome.");
}

export async function criarCategoriaDaAjuda(
  c: pg.PoolClient,
  p: PedidoDeCategoriaDaAjuda,
): Promise<CategoriaDaAjuda> {
  await nomeDaCategoriaLivre(c, p.nome, null);
  const n = await c.query<{ n: number }>(
    "select count(*)::int as n from categorias_da_ajuda where empresa_id = empresa_ativa()",
  );
  if ((n.rows[0]?.n ?? 0) >= 100) throw new RecusaDoAtendimento("A central tem até 100 categorias.");
  const r = await c.query<CategoriaDaAjuda>(
    `insert into categorias_da_ajuda (empresa_id, nome, descricao, ordem) values (empresa_ativa(), $1, $2, $3)
     returning id, nome, descricao, ordem`,
    [p.nome.trim(), p.descricao?.trim() || null, p.ordem ?? 0],
  );
  return r.rows[0] as CategoriaDaAjuda;
}

export async function mudarCategoriaDaAjuda(
  c: pg.PoolClient,
  id: string,
  p: PedidoDeMudarCategoriaDaAjuda,
): Promise<CategoriaDaAjuda | null> {
  if (!UUID.test(id)) return null;
  if (p.nome) await nomeDaCategoriaLivre(c, p.nome, id);
  const r = await c.query<CategoriaDaAjuda>(
    `update categorias_da_ajuda set nome = coalesce($2, nome),
            descricao = case when $3::boolean then $4 else descricao end, ordem = coalesce($5, ordem)
      where id = $1 and empresa_id = empresa_ativa() returning id, nome, descricao, ordem`,
    [id, p.nome?.trim() ?? null, p.descricao !== undefined, p.descricao?.trim() || null, p.ordem ?? null],
  );
  return r.rows[0] ?? null;
}

/** Apagar a categoria deixa os artigos dela sem categoria (nada some da central). */
export async function apagarCategoriaDaAjuda(c: pg.PoolClient, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const r = await c.query("delete from categorias_da_ajuda where id = $1 and empresa_id = empresa_ativa()", [
    id,
  ]);
  return (r.rowCount ?? 0) > 0;
}

// --- Artigos ---

interface LinhaDoArtigo {
  id: string;
  tipo: TipoDeArtigo;
  titulo: string;
  categoria_id: string | null;
  categoria_nome: string | null;
  situacao: SituacaoDoArtigo;
  ordem: number;
  leituras: number;
  ajudou: number;
  nao_ajudou: number;
  escrito_por: string | null;
  pessoa_nome: string | null;
  escrito_por_agente_id: string | null;
  agente_nome: string | null;
  sugerido_do_chamado_id: string | null;
  chamado_numero: number | null;
  publicado_em: Date | null;
  atualizado_em: Date;
}

const SELECT_DO_ARTIGO = `
  select a.id, a.tipo, a.titulo, a.categoria_id, g.nome as categoria_nome, a.situacao, a.ordem, a.leituras, a.ajudou,
         a.nao_ajudou, a.escrito_por, p.nome as pessoa_nome, a.escrito_por_agente_id, ag.nome as agente_nome,
         a.sugerido_do_chamado_id, ch.numero as chamado_numero, a.publicado_em, a.atualizado_em
    from artigos_de_ajuda a
    left join categorias_da_ajuda g on g.id = a.categoria_id and g.empresa_id = a.empresa_id
    left join pessoas p on p.id = a.escrito_por
    left join agentes ag on ag.id = a.escrito_por_agente_id and ag.empresa_id = a.empresa_id
    left join chamados ch on ch.id = a.sugerido_do_chamado_id and ch.empresa_id = a.empresa_id`;

function paraArtigoNaLista(l: LinhaDoArtigo): ArtigoDeAjudaNaLista {
  return {
    id: l.id,
    tipo: l.tipo,
    titulo: l.titulo,
    categoria: l.categoria_id ? { id: l.categoria_id, nome: l.categoria_nome ?? "" } : null,
    situacao: l.situacao,
    ordem: l.ordem,
    leituras: l.leituras,
    ajudou: l.ajudou,
    naoAjudou: l.nao_ajudou,
    escritoPor: l.escrito_por_agente_id
      ? { tipo: "agente", id: l.escrito_por_agente_id, nome: l.agente_nome ?? "" }
      : l.escrito_por
        ? { tipo: "pessoa", id: l.escrito_por, nome: l.pessoa_nome ?? "" }
        : null,
    sugeridoDoChamado:
      l.sugerido_do_chamado_id && l.chamado_numero !== null
        ? { id: l.sugerido_do_chamado_id, numero: l.chamado_numero }
        : null,
    publicadoEm: l.publicado_em?.toISOString() ?? null,
    atualizadoEm: l.atualizado_em.toISOString(),
  };
}

export async function listarArtigos(
  c: pg.PoolClient,
  f: FiltroDeArtigos = {},
): Promise<ArtigoDeAjudaNaLista[]> {
  const condicoes = ["a.empresa_id = empresa_ativa()"];
  const valores: unknown[] = [];
  const v = (x: unknown) => {
    valores.push(x);
    return `$${valores.length}`;
  };
  if (f.situacao) condicoes.push(`a.situacao = ${v(f.situacao)}`);
  if (f.categoriaId) condicoes.push(`a.categoria_id = ${v(f.categoriaId)}`);
  if (f.texto?.trim())
    condicoes.push(`a.titulo ilike ${v(`%${f.texto.trim().replace(/[%_\\]/g, "\\$&")}%`)}`);
  const r = await c.query<LinhaDoArtigo>(
    `${SELECT_DO_ARTIGO} where ${condicoes.join(" and ")}
      order by g.ordem nulls last, lower(g.nome) nulls last, a.ordem, lower(a.titulo) limit 500`,
    valores,
  );
  return r.rows.map(paraArtigoNaLista);
}

async function imagensDoArtigo(c: pg.PoolClient, id: string): Promise<ImagemDoArtigo[]> {
  const r = await c.query<{ id: string; nome: string; tipo: string; tamanho: string }>(
    `select id, nome, tipo, tamanho from imagens_de_artigo where artigo_id = $1 and empresa_id = empresa_ativa()
      order by enviada_em`,
    [id],
  );
  return r.rows.map((l) => ({ id: l.id, nome: l.nome, tipo: l.tipo, tamanho: Number(l.tamanho) }));
}

export async function buscarArtigo(c: pg.PoolClient, id: string): Promise<ArtigoDeAjuda | null> {
  if (!UUID.test(id)) return null;
  const r = await c.query<LinhaDoArtigo & { texto: string }>(
    `${SELECT_DO_ARTIGO.replace("select a.id,", "select a.texto, a.id,")} where a.id = $1 and a.empresa_id = empresa_ativa()`,
    [id],
  );
  const l = r.rows[0];
  if (!l) return null;
  return { ...paraArtigoNaLista(l), texto: l.texto, imagens: await imagensDoArtigo(c, id) };
}

async function conferirCategoriaDaAjuda(c: pg.PoolClient, id: string | null | undefined) {
  if (!id) return;
  const r = await c.query(
    "select 1 from categorias_da_ajuda where id = $1 and empresa_id = empresa_ativa()",
    [id],
  );
  if (!r.rowCount) throw new RecusaDoAtendimento("Categoria da central não encontrada.");
}

/** Os trechos do artigo publicado (o título e as seções do texto), com a mesma divisão da base de conhecimento. */
async function gravarTrechosDoArtigo(c: pg.PoolClient, id: string) {
  const velhos = await c.query<VetorGuardado>(
    `delete from trechos_de_artigo where artigo_id = $1 and empresa_id = empresa_ativa()
     returning secao, texto, vetor::text as vetor, vetor_modelo`,
    [id],
  );
  const r = await c.query<{ titulo: string; texto: string; situacao: SituacaoDoArtigo }>(
    "select titulo, texto, situacao from artigos_de_ajuda where id = $1 and empresa_id = empresa_ativa()",
    [id],
  );
  const a = r.rows[0];
  if (!a || a.situacao !== "publicado") return;
  const trechos = dividirEmTrechos([{ pagina: null, texto: `# ${a.titulo}\n\n${a.texto}` }]).map((t) => ({
    ordem: t.ordem,
    secao: (t.secao ?? a.titulo).slice(0, 200),
    texto: t.texto.slice(0, 4000),
  }));
  // M12-02: o trecho igual ao de antes herda o vetor; só os novos esperam a rotina.
  const herdados = vetoresHerdados(velhos.rows, trechos);
  for (const [i, t] of trechos.entries())
    await c.query(
      `insert into trechos_de_artigo (empresa_id, artigo_id, ordem, secao, texto, vetor, vetor_modelo)
       values (empresa_ativa(), $1, $2, $3, $4, $5::vector, $6)`,
      [id, t.ordem, t.secao, t.texto, herdados.vetores[i], herdados.modelos[i]],
    );
}

export interface AutorDoArtigo {
  pessoaId: string | null;
  agenteId: string | null;
}

export async function criarArtigo(
  c: pg.PoolClient,
  autor: AutorDoArtigo,
  p: PedidoDeArtigo,
  sugeridoDoChamadoId: string | null = null,
): Promise<string> {
  await conferirCategoriaDaAjuda(c, p.categoriaId);
  const n = await c.query<{ n: number }>(
    "select count(*)::int as n from artigos_de_ajuda where empresa_id = empresa_ativa()",
  );
  if ((n.rows[0]?.n ?? 0) >= 2000) throw new RecusaDoAtendimento("A central tem até 2.000 artigos.");
  const r = await c.query<{ id: string }>(
    `insert into artigos_de_ajuda (empresa_id, categoria_id, tipo, titulo, texto, ordem, escrito_por,
                                   escrito_por_agente_id, sugerido_do_chamado_id)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [
      p.categoriaId ?? null,
      p.tipo ?? "artigo",
      p.titulo.trim(),
      p.texto.trim(),
      p.ordem ?? 0,
      autor.agenteId ? null : autor.pessoaId,
      autor.agenteId,
      sugeridoDoChamadoId,
    ],
  );
  return (r.rows[0] as { id: string }).id;
}

/** Muda o artigo. O publicado continua publicado, com os trechos novos. */
export async function mudarArtigo(c: pg.PoolClient, id: string, p: PedidoDeMudarArtigo): Promise<boolean> {
  if (!UUID.test(id)) return false;
  if (p.categoriaId) await conferirCategoriaDaAjuda(c, p.categoriaId);
  const r = await c.query(
    `update artigos_de_ajuda set tipo = coalesce($2, tipo), titulo = coalesce($3, titulo), texto = coalesce($4, texto),
            categoria_id = case when $5::boolean then $6 else categoria_id end, ordem = coalesce($7, ordem),
            atualizado_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [
      id,
      p.tipo ?? null,
      p.titulo?.trim() ?? null,
      p.texto?.trim() ?? null,
      p.categoriaId !== undefined,
      p.categoriaId ?? null,
      p.ordem ?? null,
    ],
  );
  if (!r.rowCount) return false;
  await gravarTrechosDoArtigo(c, id);
  return true;
}

/** Publica ou volta para rascunho. Devolve se mudou (nulo: não encontrado). */
export async function publicarArtigo(
  c: pg.PoolClient,
  id: string,
  pessoaId: string,
  publicar: boolean,
): Promise<boolean | null> {
  if (!UUID.test(id)) return null;
  const antes = await c.query<{ situacao: SituacaoDoArtigo }>(
    "select situacao from artigos_de_ajuda where id = $1 and empresa_id = empresa_ativa() for update",
    [id],
  );
  const situacao = antes.rows[0]?.situacao;
  if (!situacao) return null;
  const quer: SituacaoDoArtigo = publicar ? "publicado" : "rascunho";
  if (situacao === quer) return false;
  await c.query(
    `update artigos_de_ajuda set situacao = $2, publicado_em = case when $2 = 'publicado' then now() end,
            publicado_por = case when $2 = 'publicado' then $3::uuid end
      where id = $1 and empresa_id = empresa_ativa()`,
    [id, quer, pessoaId],
  );
  await gravarTrechosDoArtigo(c, id);
  return true;
}

/** Apaga o artigo e devolve os caminhos das imagens dele no depósito (para apagar depois do commit). */
export async function apagarArtigo(c: pg.PoolClient, id: string): Promise<string[] | null> {
  if (!UUID.test(id)) return null;
  const imagens = await c.query<{ caminho: string }>(
    "select caminho from imagens_de_artigo where artigo_id = $1 and empresa_id = empresa_ativa()",
    [id],
  );
  const r = await c.query("delete from artigos_de_ajuda where id = $1 and empresa_id = empresa_ativa()", [
    id,
  ]);
  return r.rowCount ? imagens.rows.map((l) => l.caminho) : null;
}

// --- Imagens ---

function tipoDaImagem(dados: Buffer): (typeof TIPOS)[number] | null {
  if (
    dados.length >= 8 &&
    dados.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return "image/png";
  if (dados.length >= 3 && dados[0] === 0xff && dados[1] === 0xd8 && dados[2] === 0xff) return "image/jpeg";
  if (
    dados.length >= 12 &&
    dados.subarray(0, 4).toString("latin1") === "RIFF" &&
    dados.subarray(8, 12).toString("latin1") === "WEBP"
  )
    return "image/webp";
  return null;
}
const TIPOS = ["image/jpeg", "image/png", "image/webp"] as const;

/** Confere (formato pelos primeiros bytes, tamanho e antivírus) e guarda a imagem no depósito. */
export async function guardarImagemDoArtigo(
  arquivos: ServicosDosAnexos | null,
  empresaId: string,
  base64: string,
): Promise<{ id: string; caminho: string; tamanho: number; tipo: (typeof TIPOS)[number] }> {
  if (!arquivos) throw new RecusaDoAtendimento("Os arquivos ainda não estão ligados neste ambiente.");
  const dados = Buffer.from(base64, "base64");
  if (dados.length === 0 || dados.length > TAMANHO_MAXIMO_DA_IMAGEM)
    throw new RecusaDoAtendimento("A imagem precisa ter até 5 MB.");
  const tipo = tipoDaImagem(dados);
  if (!tipo) throw new RecusaDoAtendimento("Use uma imagem PNG, JPG ou WebP.");
  let limpo: boolean;
  try {
    limpo = (await arquivos.antivirus.conferir(dados)).limpo;
  } catch {
    throw new RecusaDoAtendimento("O antivírus está fora do ar. Tente de novo em alguns minutos.");
  }
  if (!limpo) throw new RecusaDoAtendimento("O antivírus recusou essa imagem.");
  const id = crypto.randomUUID();
  const caminho = `central/${empresaId}/${id}`;
  await arquivos.deposito.gravar(caminho, dados, tipo);
  return { id, caminho, tamanho: dados.length, tipo };
}

export async function gravarImagemDoArtigo(
  c: pg.PoolClient,
  artigoId: string,
  pessoaId: string,
  d: { id: string; nome: string; tipo: string; tamanho: number; caminho: string },
): Promise<ImagemDoArtigo> {
  const n = await c.query<{ n: number }>(
    "select count(*)::int as n from imagens_de_artigo where artigo_id = $1 and empresa_id = empresa_ativa()",
    [artigoId],
  );
  if ((n.rows[0]?.n ?? 0) >= 30) throw new RecusaDoAtendimento("Cada artigo tem até 30 imagens.");
  await c.query(
    `insert into imagens_de_artigo (id, empresa_id, artigo_id, nome, tipo, tamanho, caminho, enviada_por)
     values ($1, empresa_ativa(), $2, $3, $4, $5, $6, $7)`,
    [d.id, artigoId, d.nome.trim().slice(0, 200), d.tipo, d.tamanho, d.caminho, pessoaId],
  );
  return { id: d.id, nome: d.nome.trim().slice(0, 200), tipo: d.tipo, tamanho: d.tamanho };
}

/** A imagem de um artigo (a equipe vê a de qualquer artigo; a página pública, só a do publicado). */
export async function imagemDoArtigo(
  c: pg.PoolClient,
  id: string,
  soPublicado: boolean,
): Promise<{ caminho: string; nome: string; tipo: string } | null> {
  if (!UUID.test(id)) return null;
  const r = await c.query<{ caminho: string; nome: string; tipo: string }>(
    `select i.caminho, i.nome, i.tipo from imagens_de_artigo i
       join artigos_de_ajuda a on a.id = i.artigo_id and a.empresa_id = i.empresa_id
      where i.id = $1 and i.empresa_id = empresa_ativa() and ($2 = false or a.situacao = 'publicado')`,
    [id, soPublicado],
  );
  return r.rows[0] ?? null;
}

// --- A busca (página pública e agentes) ---

/**
 * Procura nos trechos dos artigos publicados: o melhor trecho de cada artigo, com bônus para o título. O título conta
 * em todos os trechos do artigo: quando o texto começa por um subtítulo, nenhum trecho leva o título do artigo, e a
 * busca pelas palavras dele não achava nada (teste do marco do M11).
 */
export async function buscarNaCentral(
  c: pg.PoolClient,
  pergunta: string,
  limite = 10,
): Promise<AchadoNaCentral[]> {
  type Achado = { id: string; tipo: TipoDeArtigo; titulo: string; texto: string };
  const quantos = Math.min(Math.max(limite, 1), 20);
  const palavras = await c.query<Achado>(
    `with q as (
       select cast(replace(plainto_tsquery(${CONFIG}, $1)::text, '&', '|') as tsquery) as ou,
              plainto_tsquery(${CONFIG}, $1) as todas
     ), achados as (
       select a.id, a.tipo, a.titulo, t.texto, t.ordem,
              ts_rank_cd(t.busca || b.titulo, q.ou, 32)
              + case when t.busca || b.titulo @@ q.todas then 0.5 else 0 end
              + case when b.titulo @@ q.ou then 0.3 else 0 end as nota
         from trechos_de_artigo t
         join artigos_de_ajuda a on a.id = t.artigo_id and a.empresa_id = t.empresa_id
         cross join q
         cross join lateral (select setweight(to_tsvector(${CONFIG}, a.titulo), 'A') as titulo) b
        where t.empresa_id = empresa_ativa() and a.situacao = 'publicado' and numnode(q.ou) > 0
          and t.busca || b.titulo @@ q.ou
     ), numerados as (
       select *, row_number() over (partition by id order by nota desc, ordem) as n from achados
     )
     select id, tipo, titulo, texto from numerados where n = 1 order by nota desc, id limit $2`,
    [pergunta.slice(0, 300), CANDIDATOS_POR_BUSCA],
  );
  // M12-02 (decisão 0121): pelo significado, o melhor trecho de cada artigo, e as duas listas juntas por RRF.
  const vetor = await vetorDaPergunta(pergunta.slice(0, 300));
  const significado = vetor
    ? await c.query<Achado>(
        `select id, tipo, titulo, texto from (
           select distinct on (a.id) a.id, a.tipo, a.titulo, t.texto, t.vetor <=> $1::vector as distancia
             from trechos_de_artigo t
             join artigos_de_ajuda a on a.id = t.artigo_id and a.empresa_id = t.empresa_id
            where t.empresa_id = empresa_ativa() and a.situacao = 'publicado' and t.vetor is not null
            order by a.id, distancia
         ) x order by distancia limit $2`,
        [vetor, CANDIDATOS_POR_BUSCA],
      )
    : { rows: [] as Achado[] };
  return juntarPorRrf([palavras.rows, significado.rows], (l) => l.id)
    .slice(0, quantos)
    .map((l) => ({ id: l.id, tipo: l.tipo, titulo: l.titulo, trecho: resumoDoTrecho(l.texto) }));
}

/** Até 300 caracteres do trecho, sem as marcas do Markdown (títulos, negrito, imagens). */
export function resumoDoTrecho(texto: string): string {
  const limpo = texto
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return limpo.length > 300 ? `${limpo.slice(0, 297).trimEnd()}...` : limpo;
}

/** O caminho público de um artigo (com a central no ar), para mandar ao cliente. */
export async function linkDoArtigo(c: pg.PoolClient, urlPublica: string | null, artigoId: string) {
  const l = await linhaDaCentral(c);
  if (!l?.ligada || !urlPublica) return null;
  return `${urlPublica.replace(/\/$/, "")}/ajuda/${l.endereco}/${artigoId}`;
}

// --- A página pública ---

/** O logo da empresa, para a página pública. */
export async function logoDaCentral(c: pg.PoolClient): Promise<{ imagem: Buffer; tipo: string } | null> {
  const r = await c.query<{ imagem: Buffer; tipo: string }>(
    "select imagem, tipo from logos_de_empresa where empresa_id = empresa_ativa()",
  );
  return r.rows[0] ?? null;
}

/** A empresa do endereço, com a central no ar (só o id). */
export async function empresaDaCentral(poolApp: pg.Pool, endereco: string): Promise<string | null> {
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(endereco)) return null;
  const r = await poolApp.query<{ empresa: string | null }>("select central_do_endereco($1) as empresa", [
    endereco,
  ]);
  return r.rows[0]?.empresa ?? null;
}

export async function centralPublica(c: pg.PoolClient): Promise<CentralPublica | null> {
  const l = await linhaDaCentral(c);
  if (!l?.ligada) return null;
  const empresa = await c.query<{ nome: string; logo: boolean }>(
    `select e.nome, exists (select 1 from logos_de_empresa lg where lg.empresa_id = e.id) as logo
       from empresas e where e.id = empresa_ativa()`,
  );
  const categorias = await listarCategoriasDaAjuda(c);
  const artigos = await c.query<{
    id: string;
    tipo: TipoDeArtigo;
    titulo: string;
    texto: string;
    categoria_id: string | null;
  }>(
    `select id, tipo, titulo, texto, categoria_id from artigos_de_ajuda
      where empresa_id = empresa_ativa() and situacao = 'publicado' order by ordem, lower(titulo)`,
  );
  const grupo = (id: string | null) =>
    artigos.rows
      .filter((a) => a.categoria_id === id)
      .map((a) => ({
        id: a.id,
        tipo: a.tipo,
        titulo: a.titulo,
        texto: a.tipo === "pergunta" ? a.texto : null,
      }));
  const lista: CentralPublica["categorias"] = categorias
    .map((g) => ({ id: g.id, nome: g.nome, descricao: g.descricao, artigos: grupo(g.id) }))
    .filter((g) => g.artigos.length > 0);
  const soltos = grupo(null);
  if (soltos.length > 0) lista.push({ id: null, nome: "Outros assuntos", descricao: null, artigos: soltos });
  return {
    endereco: l.endereco,
    empresa: { nome: empresa.rows[0]?.nome ?? "", temLogo: empresa.rows[0]?.logo ?? false },
    titulo: l.titulo,
    boasVindas: l.boas_vindas,
    cor: l.cor,
    categorias: lista,
  };
}

/** O artigo publicado; abrir conta uma leitura. */
export async function artigoPublico(c: pg.PoolClient, id: string): Promise<ArtigoPublico | null> {
  if (!UUID.test(id)) return null;
  const r = await c.query<{
    id: string;
    tipo: TipoDeArtigo;
    titulo: string;
    texto: string;
    categoria_id: string | null;
    atualizado_em: Date;
  }>(
    `update artigos_de_ajuda set leituras = leituras + 1
      where id = $1 and empresa_id = empresa_ativa() and situacao = 'publicado'
      returning id, tipo, titulo, texto, categoria_id, atualizado_em`,
    [id],
  );
  const l = r.rows[0];
  if (!l) return null;
  const g = l.categoria_id
    ? await c.query<{ nome: string }>(
        "select nome from categorias_da_ajuda where id = $1 and empresa_id = empresa_ativa()",
        [l.categoria_id],
      )
    : null;
  return {
    id: l.id,
    tipo: l.tipo,
    titulo: l.titulo,
    texto: l.texto,
    categoria: l.categoria_id ? { id: l.categoria_id, nome: g?.rows[0]?.nome ?? "" } : null,
    atualizadoEm: l.atualizado_em.toISOString(),
  };
}

/** O resumo do endereço de internet (com sal), para os limites. O endereço não é guardado. */
export function resumoDoEndereco(segredo: string, ip: string | null): string {
  return createHash("sha256")
    .update(`${segredo}:central:${ip ?? "sem-ip"}`)
    .digest("hex");
}

async function contarPedidos(c: pg.PoolClient, tipo: "voto" | "nao_achei", ipHash: string | null) {
  const r = await c.query<{ n: number }>(
    `select count(*)::int as n from pedidos_da_central
      where empresa_id = empresa_ativa() and tipo = $1 and ($2::text is null or ip_hash = $2)
        and criado_em > now() - interval '1 hour'`,
    [tipo, ipHash],
  );
  return r.rows[0]?.n ?? 0;
}

/** "Isto ajudou?": um voto por endereço de internet e artigo a cada dia. Devolve se contou. */
export async function votarNoArtigo(
  c: pg.PoolClient,
  artigoId: string,
  ajudou: boolean,
  ipHash: string,
): Promise<boolean | null> {
  if (!UUID.test(artigoId)) return null;
  const a = await c.query(
    "select 1 from artigos_de_ajuda where id = $1 and empresa_id = empresa_ativa() and situacao = 'publicado'",
    [artigoId],
  );
  if (!a.rowCount) return null;
  if ((await contarPedidos(c, "voto", ipHash)) >= LIMITES_DA_CENTRAL.votosPorEndereco)
    throw new LimiteDaCentral();
  const ja = await c.query(
    `select 1 from pedidos_da_central where empresa_id = empresa_ativa() and tipo = 'voto' and artigo_id = $1
        and ip_hash = $2 and criado_em > now() - interval '1 day'`,
    [artigoId, ipHash],
  );
  if (ja.rowCount) return false;
  await c.query(
    "delete from pedidos_da_central where empresa_id = empresa_ativa() and criado_em < now() - interval '1 day'",
  );
  await c.query(
    "insert into pedidos_da_central (empresa_id, tipo, artigo_id, ip_hash) values (empresa_ativa(), 'voto', $1, $2)",
    [artigoId, ipHash],
  );
  await c.query(
    `update artigos_de_ajuda set ajudou = ajudou + case when $2 then 1 else 0 end,
            nao_ajudou = nao_ajudou + case when $2 then 0 else 1 end
      where id = $1 and empresa_id = empresa_ativa()`,
    [artigoId, ajudou],
  );
  return true;
}

/** O contato de quem pediu: o que já tem o e-mail ou o WhatsApp; senão, um novo, cadastrado por quem cuida. */
async function contatoDoVisitante(
  c: pg.PoolClient,
  p: PedidoDeNaoAchei,
  quemCadastra: string,
): Promise<string> {
  const email = p.email?.trim().toLowerCase() || null;
  const achado = await c.query<{ contato_id: string }>(
    `select i.contato_id from identificadores_de_contato i
       join contatos k on k.id = i.contato_id and k.empresa_id = i.empresa_id and k.situacao = 'ativo'
      where i.empresa_id = empresa_ativa()
        and ((i.tipo = 'email' and lower(i.valor) = $1) or (i.tipo = 'telefone' and i.valor = $2))
      order by (i.tipo = 'email') desc, k.criado_em limit 1`,
    [email, p.whatsapp ?? null],
  );
  if (achado.rows[0]) return achado.rows[0].contato_id;
  const r = await c.query<{ id: string }>(
    `insert into contatos (empresa_id, tipo, nome, responsavel_id, criado_por, identificado)
     values (empresa_ativa(), 'pessoa', $1, null, $2, true) returning id`,
    [p.nome.replace(/\s+/g, " ").trim().slice(0, 200), quemCadastra],
  );
  const id = (r.rows[0] as { id: string }).id;
  if (email)
    await c.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal)
       values (empresa_ativa(), $1, 'email', $2, true)`,
      [id, email],
    );
  if (p.whatsapp)
    await c.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal, whatsapp)
       values (empresa_ativa(), $1, 'telefone', $2, true, true)`,
      [id, p.whatsapp],
    );
  return id;
}

/**
 * "Não achei, falar com a equipe": abre o chamado (origem central) com a categoria e a fila da central, para o contato
 * de quem pediu, e põe na fila o e-mail que confirma que o pedido chegou (decisão 0118). Os limites valem por endereço
 * de internet e por empresa, e valem também para a confirmação. Devolve o número do chamado.
 */
export async function naoAchei(
  c: pg.PoolClient,
  p: PedidoDeNaoAchei,
  ipHash: string,
  urlPublica: string | null = null,
): Promise<{ chamadoId: string; numero: number }> {
  const l = await linhaDaCentral(c);
  if (!l?.ligada) throw new RecusaDoAtendimento("A central de ajuda não está no ar.");
  if ((await contarPedidos(c, "nao_achei", ipHash)) >= LIMITES_DA_CENTRAL.naoAcheiPorEndereco)
    throw new LimiteDaCentral();
  if ((await contarPedidos(c, "nao_achei", null)) >= LIMITES_DA_CENTRAL.naoAcheiPorEmpresa)
    throw new LimiteDaCentral();
  await c.query(
    "delete from pedidos_da_central where empresa_id = empresa_ativa() and criado_em < now() - interval '1 day'",
  );
  await c.query(
    "insert into pedidos_da_central (empresa_id, tipo, ip_hash) values (empresa_ativa(), 'nao_achei', $1)",
    [ipHash],
  );
  // Quem cadastra o contato novo: quem configurou a central (se ainda ativo) ou quem cuida do atendimento.
  const ativo = l.atualizada_por
    ? await c.query(
        "select 1 from vinculos where pessoa_id = $1 and empresa_id = empresa_ativa() and situacao = 'ativo'",
        [l.atualizada_por],
      )
    : null;
  const quemCadastra = ativo?.rowCount
    ? (l.atualizada_por as string)
    : await pessoaQueCuidaDoAtendimento(c, null);
  const contatoId = await contatoDoVisitante(c, p, quemCadastra);
  const mensagem = p.mensagem.trim();
  const titulo = mensagem.split("\n")[0]?.slice(0, 120).trim() || "Pedido pela central de ajuda";
  const busca = p.busca?.trim();
  const chamado = await criarChamado(
    c,
    { pessoaId: null, agenteId: null },
    {
      contatoId,
      titulo,
      descricao: busca ? `${mensagem}\n\nBusca na central de ajuda: "${busca}"` : mensagem,
      categoriaId: l.categoria_do_chamado_id,
      filaId: l.fila_do_chamado_id,
    },
    "central",
  );
  await agendarConfirmacaoDoChamado(c, {
    contatoId,
    chamadoId: chamado.id,
    numero: chamado.numero,
    linkDoPortal: await linkDoChamadoNoPortal(c, urlPublica, chamado.id, contatoId),
  });
  return { chamadoId: chamado.id, numero: chamado.numero };
}

// --- O agente sugere artigo ---

/**
 * O agente sugere um artigo a partir de um chamado resolvido ou fechado que ele alcança: fica em rascunho, e quem cuida
 * do chamado recebe o aviso para revisar e publicar (nada sem dono).
 */
export async function sugerirArtigo(
  c: pg.PoolClient,
  olham: QuemOlhaChamados[],
  agenteId: string,
  p: { chamadoId: string; titulo: string; texto: string; tipo?: TipoDeArtigo; categoriaId?: string | null },
): Promise<ArtigoDeAjudaNaLista> {
  const chamado = await buscarChamado(c, olham, p.chamadoId);
  if (!chamado) throw new RecusaDoAtendimento("Chamado não encontrado entre os que você alcança.");
  if (chamado.situacao !== "resolvido" && chamado.situacao !== "fechado")
    throw new RecusaDoAtendimento("Sugira o artigo depois que o chamado estiver resolvido.");
  const id = await criarArtigo(
    c,
    { pessoaId: null, agenteId },
    { titulo: p.titulo, texto: p.texto, tipo: p.tipo ?? "artigo", categoriaId: p.categoriaId ?? null },
    chamado.id,
  );
  for (const pessoaId of await destinatariosDoChamado(c, chamado.id, false))
    await criarAviso(c, {
      pessoaId,
      tipo: "artigo_sugerido",
      texto: `Chamado #${chamado.numero}: o agente sugeriu um artigo para a central de ajuda. Revise e publique.`,
      link: `/atendimento/central/artigos/${id}`,
    });
  const { texto: _texto, imagens: _imagens, ...naLista } = (await buscarArtigo(c, id)) as ArtigoDeAjuda;
  return naLista;
}
