/**
 * Base de conhecimento dos agentes (M9-14, decisão 0081): os documentos (texto escrito ou arquivo), as etiquetas, os
 * trechos para a busca e o que cada agente consulta. O agente só alcança o documento não arquivado com uma etiqueta
 * marcada para ele (função documento_ao_alcance_do_agente, no banco). O arquivo passa pelo antivírus e fica no
 * depósito, separado por empresa; o texto é extraído no envio e dividido em trechos na mesma transação.
 */
import {
  type ArquivoEnviadoDaBase,
  CARACTERES_POR_PARTE,
  type ConhecimentoDoAgente,
  type DocumentoDaBase,
  type DocumentoDaBaseInteiro,
  type FiltroDaBase,
  type PedidoDeDocumentoDaBase,
  type PedidoDeMudarDocumentoDaBase,
  TAMANHO_MAXIMO_DO_ARQUIVO_DA_BASE,
  type TipoDeArquivoDaBase,
  TRECHOS_NA_CONSULTA,
  type TrechoDaBase,
} from "@mago-os/contratos";
import type pg from "pg";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { CANDIDATOS_POR_BUSCA, juntarPorRrf, vetorDaPergunta } from "../vetores/cliente.ts";
import { type VetorGuardado, vetoresHerdados } from "../vetores/rotina.ts";
import { RecusaDoArquivo, semCaracteresDeControle, textoDoArquivo } from "./extrair.ts";
import { dividirEmTrechos, fonteDoTrecho, type PaginaDeTexto } from "./trechos.ts";

export class RecusaDaBase extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A configuração de busca do banco (português, sem acento). */
const CONFIG = "'public.portugues_sem_acento'::regconfig";
/** Quantos títulos o agente recebe nas instruções. */
export const TITULOS_NAS_INSTRUCOES = 30;

/** Quem age: uma pessoa pela tela, ou um agente (com a pessoa em nome de quem ele age). */
export interface QuemMudaABase {
  empresaId: string;
  pessoaId: string | null;
  agenteId?: string | null;
}

interface LinhaDoDocumento {
  id: string;
  titulo: string;
  origem: "texto" | "arquivo";
  arquivo_nome: string | null;
  arquivo_tipo: TipoDeArquivoDaBase | null;
  arquivo_tamanho: string | null;
  arquivo_paginas: number | null;
  arquivo_caminho: string | null;
  etiquetas: string[];
  arquivado: boolean;
  caracteres: number;
  inicio: string;
  criado_por: string | null;
  criado_em: Date;
  atualizado_em: Date;
}

const COLUNAS = `d.id, d.titulo, d.origem, d.arquivo_nome, d.arquivo_tipo, d.arquivo_tamanho, d.arquivo_paginas,
  d.arquivo_caminho, d.arquivado, length(d.texto) as caracteres, left(d.texto, 300) as inicio, d.criado_por,
  d.criado_em, d.atualizado_em,
  coalesce((select array_agg(e.etiqueta_id order by e.etiqueta_id) from etiquetas_do_documento e
            where e.documento_id = d.id and e.empresa_id = d.empresa_id), '{}') as etiquetas`;

const paraDocumento = (l: LinhaDoDocumento): DocumentoDaBase => ({
  id: l.id,
  titulo: l.titulo,
  origem: l.origem,
  arquivo:
    l.origem === "arquivo" && l.arquivo_nome && l.arquivo_tipo
      ? {
          nome: l.arquivo_nome,
          tipo: l.arquivo_tipo,
          tamanho: Number(l.arquivo_tamanho),
          paginas: l.arquivo_paginas,
        }
      : null,
  etiquetas: l.etiquetas,
  arquivado: l.arquivado,
  caracteres: l.caracteres,
  inicio: l.inicio,
  criadoPor: l.criado_por,
  criadoEm: l.criado_em.toISOString(),
  atualizadoEm: l.atualizado_em.toISOString(),
});

/** A condição "o agente alcança o documento d" (o agente no parâmetro dado). */
const doAgente = (parametro: string) => `documento_ao_alcance_do_agente(${parametro}::uuid, d.id)`;

/** A biblioteca (a tela) ou o que um agente alcança (agenteId). */
export async function listarDocumentos(
  c: pg.PoolClient,
  f: FiltroDaBase,
  opcoes: { agenteId?: string; limite?: number } = {},
): Promise<DocumentoDaBase[]> {
  const valores: unknown[] = [];
  const v = (x: unknown) => {
    valores.push(x);
    return `$${valores.length}`;
  };
  const partes = ["d.empresa_id = empresa_ativa()"];
  if (opcoes.agenteId) partes.push(doAgente(v(opcoes.agenteId)));
  else if (!f.todos) partes.push("not d.arquivado");
  if (f.etiqueta)
    partes.push(`exists (select 1 from etiquetas_do_documento e where e.documento_id = d.id
                   and e.empresa_id = d.empresa_id and e.etiqueta_id = ${v(f.etiqueta)})`);
  if (f.texto?.trim()) {
    const t = v(`%${f.texto.trim().replace(/[\\%_]/g, (x) => `\\${x}`)}%`);
    partes.push(
      opcoes.agenteId
        ? `para_busca(d.titulo) like para_busca(${t})`
        : `(para_busca(d.titulo) like para_busca(${t}) or para_busca(d.texto) like para_busca(${t}))`,
    );
  }
  const r = await c.query<LinhaDoDocumento>(
    `select ${COLUNAS} from documentos_de_conhecimento d where ${partes.join(" and ")}
      order by lower(d.titulo), d.id limit ${v(opcoes.limite ?? 500)}`,
    valores,
  );
  return r.rows.map(paraDocumento);
}

async function buscarLinha(c: pg.PoolClient, id: string, travar = false) {
  if (!UUID.test(id)) return null;
  const r = await c.query<LinhaDoDocumento & { texto: string }>(
    `select ${COLUNAS}, d.texto from documentos_de_conhecimento d
      where d.id = $1 and d.empresa_id = empresa_ativa() ${travar ? "for update of d" : ""}`,
    [id],
  );
  return r.rows[0] ?? null;
}

/** O documento inteiro (a tela). */
export async function buscarDocumento(c: pg.PoolClient, id: string): Promise<DocumentoDaBaseInteiro | null> {
  const l = await buscarLinha(c, id);
  return l ? { ...paraDocumento(l), texto: l.texto } : null;
}

/** O caminho do arquivo no depósito (para o link de download). */
export async function arquivoDoDocumento(
  c: pg.PoolClient,
  id: string,
): Promise<{ caminho: string; nome: string; tipo: string } | null> {
  const l = await buscarLinha(c, id);
  if (!l?.arquivo_caminho || !l.arquivo_nome || !l.arquivo_tipo) return null;
  return { caminho: l.arquivo_caminho, nome: l.arquivo_nome, tipo: l.arquivo_tipo };
}

async function conferirEtiquetas(c: pg.PoolClient, etiquetas: string[]) {
  if (!etiquetas.length) return;
  const r = await c.query<{ n: number }>(
    "select count(*)::int as n from etiquetas where empresa_id = empresa_ativa() and id = any($1::uuid[])",
    [etiquetas],
  );
  if (r.rows[0]?.n !== etiquetas.length) throw new RecusaDaBase("Alguma etiqueta não existe nesta empresa.");
}

async function gravarEtiquetas(c: pg.PoolClient, id: string, etiquetas: string[]) {
  await c.query(
    "delete from etiquetas_do_documento where documento_id = $1 and empresa_id = empresa_ativa()",
    [id],
  );
  if (etiquetas.length)
    await c.query(
      `insert into etiquetas_do_documento (empresa_id, documento_id, etiqueta_id)
       select empresa_ativa(), $1, unnest($2::uuid[])`,
      [id, etiquetas],
    );
}

/** Refaz os trechos do documento (troca todos, na transação de quem chamou). */
export async function gravarTrechos(c: pg.PoolClient, id: string, paginas: PaginaDeTexto[]): Promise<number> {
  const velhos = await c.query<VetorGuardado>(
    `delete from trechos_de_conhecimento where documento_id = $1 and empresa_id = empresa_ativa()
     returning secao, texto, vetor::text as vetor, vetor_modelo`,
    [id],
  );
  const trechos = dividirEmTrechos(paginas);
  // M12-02: o trecho igual ao de antes herda o vetor; só os novos esperam a rotina.
  const herdados = vetoresHerdados(velhos.rows, trechos);
  if (trechos.length)
    await c.query(
      `insert into trechos_de_conhecimento (empresa_id, documento_id, ordem, pagina, secao, texto, vetor, vetor_modelo)
       select empresa_ativa(), $1, t.ordem, t.pagina, t.secao, t.texto, t.vetor::vector, t.modelo
         from unnest($2::int[], $3::int[], $4::text[], $5::text[], $6::text[], $7::text[])
           as t (ordem, pagina, secao, texto, vetor, modelo)`,
      [
        id,
        trechos.map((t) => t.ordem),
        trechos.map((t) => t.pagina),
        trechos.map((t) => t.secao),
        trechos.map((t) => t.texto),
        herdados.vetores,
        herdados.modelos,
      ],
    );
  return trechos.length;
}

export interface ArquivoLido {
  caminho: string;
  nome: string;
  tipo: TipoDeArquivoDaBase;
  tamanho: number;
  paginas: PaginaDeTexto[];
  texto: string;
  totalDePaginas: number | null;
}

/** Confere o arquivo (tamanho, antivírus e formato), extrai o texto e grava no depósito. Fora de transação. */
export async function lerEGuardar(
  arquivos: ServicosDosAnexos | null,
  empresaId: string,
  documentoId: string,
  a: ArquivoEnviadoDaBase,
): Promise<ArquivoLido> {
  if (!arquivos) throw new RecusaDaBase("Os arquivos ainda não estão ligados neste ambiente.");
  const dados = Buffer.from(a.base64, "base64");
  if (dados.length === 0 || dados.length > TAMANHO_MAXIMO_DO_ARQUIVO_DA_BASE)
    throw new RecusaDaBase("O arquivo precisa ter até 25 MB.");
  let limpo: boolean;
  try {
    limpo = (await arquivos.antivirus.conferir(dados)).limpo;
  } catch {
    throw new RecusaDaBase("O antivírus está fora do ar. Tente de novo em alguns minutos.");
  }
  if (!limpo) throw new RecusaDaBase("O antivírus recusou esse arquivo.");
  let lido: Awaited<ReturnType<typeof textoDoArquivo>>;
  try {
    lido = await textoDoArquivo(a.tipo, dados);
  } catch (erro) {
    if (erro instanceof RecusaDoArquivo) throw new RecusaDaBase(erro.message);
    throw erro;
  }
  // Cada versão do arquivo num caminho novo: o antigo só sai depois que a troca deu certo.
  const caminho = `conhecimento/${empresaId}/${documentoId}/${crypto.randomUUID()}`;
  await arquivos.deposito.gravar(caminho, dados, a.tipo);
  return {
    caminho,
    nome: a.nome.trim(),
    tipo: a.tipo,
    tamanho: dados.length,
    paginas: lido.paginas,
    texto: lido.texto,
    totalDePaginas: lido.totalDePaginas,
  };
}

/** Roda na empresa com a pessoa (pela tela) ou com o sistema (o agente, já com a permissão conferida). */
function naEmpresaDe<T>(poolApp: pg.Pool, quem: QuemMudaABase, trabalho: (c: pg.PoolClient) => Promise<T>) {
  return quem.pessoaId && !quem.agenteId
    ? comPessoa(poolApp, quem.pessoaId, quem.empresaId, trabalho)
    : comEmpresa(poolApp, quem.empresaId, trabalho);
}

/**
 * Conferência que roda dentro da transação que grava (escrever_na_base): com o documento travado, ela vê o que vale
 * na hora de gravar. Recebe o documento antes da mudança (nulo na criação) e pode devolver as etiquetas a gravar.
 */
export type ConferenciaAoGravar = (
  c: pg.PoolClient,
  antes: { origem: string; etiquetas: string[] } | null,
) => Promise<string[] | undefined>;

/** Cria um documento (o texto escrito ou o arquivo). */
export async function criarDocumento(
  poolApp: pg.Pool,
  arquivos: ServicosDosAnexos | null,
  quem: QuemMudaABase,
  p: PedidoDeDocumentoDaBase,
  conferir?: ConferenciaAoGravar,
): Promise<DocumentoDaBaseInteiro> {
  p = {
    ...p,
    titulo: tituloLimpo(p.titulo),
    ...(p.texto !== undefined ? { texto: textoLimpo(p.texto) } : {}),
  };
  const id = crypto.randomUUID();
  const lido = p.arquivo ? await lerEGuardar(arquivos, quem.empresaId, id, p.arquivo) : null;
  try {
    return await naEmpresaDe(poolApp, quem, async (c) => {
      const conferidas = await conferir?.(c, null);
      if (conferidas) p = { ...p, etiquetas: conferidas };
      return gravarDocumentoNovo(c, id, p, lido, quem);
    });
  } catch (erro) {
    if (lido) await arquivos?.deposito.apagar(lido.caminho).catch(() => {});
    throw erro;
  }
}

/**
 * Grava o documento novo numa transação já aberta (o arquivo, se houver, já lido e guardado por `lerEGuardar`). Usado
 * pela criação e pela importação de um agente (M12-13), que grava tudo numa transação só.
 */
export async function gravarDocumentoNovo(
  c: pg.PoolClient,
  id: string,
  p: PedidoDeDocumentoDaBase,
  lido: ArquivoLido | null,
  quem: QuemMudaABase,
): Promise<DocumentoDaBaseInteiro> {
  p = {
    ...p,
    titulo: tituloLimpo(p.titulo),
    ...(p.texto !== undefined ? { texto: textoLimpo(p.texto) } : {}),
  };
  await conferirEtiquetas(c, p.etiquetas);
  await c.query(
    `insert into documentos_de_conhecimento (id, empresa_id, titulo, origem, texto, arquivo_nome, arquivo_tipo,
       arquivo_tamanho, arquivo_paginas, arquivo_caminho, criado_por, criado_por_agente_id, atualizado_por,
       atualizado_por_agente_id)
     values ($1, empresa_ativa(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $10, $11)`,
    [
      id,
      p.titulo.trim(),
      lido ? "arquivo" : "texto",
      lido ? lido.texto : (p.texto ?? "").trim(),
      lido?.nome ?? null,
      lido?.tipo ?? null,
      lido?.tamanho ?? null,
      lido?.totalDePaginas ?? null,
      lido?.caminho ?? null,
      quem.pessoaId,
      quem.agenteId ?? null,
    ],
  );
  await gravarEtiquetas(c, id, p.etiquetas);
  await gravarTrechos(c, id, lido ? lido.paginas : [{ pagina: null, texto: (p.texto ?? "").trim() }]);
  return (await buscarDocumento(c, id)) as DocumentoDaBaseInteiro;
}

/** O texto escrito (na tela ou pelo agente) sem os caracteres de controle, que o banco não guarda. */
function textoLimpo(t: string): string {
  const limpo = semCaracteresDeControle(t).trim();
  if (!limpo) throw new RecusaDaBase("Escreva o texto do documento.");
  return limpo;
}
function tituloLimpo(t: string): string {
  const limpo = semCaracteresDeControle(t).replace(/\s+/g, " ").trim();
  if (!limpo) throw new RecusaDaBase("Escreva o título do documento.");
  return limpo;
}

/** Muda um documento. Devolve os campos que mudaram (para a auditoria), ou nulo se ele não existe. */
export async function mudarDocumento(
  poolApp: pg.Pool,
  arquivos: ServicosDosAnexos | null,
  quem: QuemMudaABase,
  id: string,
  m: PedidoDeMudarDocumentoDaBase,
  conferir?: ConferenciaAoGravar,
): Promise<{ documento: DocumentoDaBaseInteiro; campos: string[] } | null> {
  if (!UUID.test(id)) return null;
  m = {
    ...m,
    ...(m.titulo !== undefined ? { titulo: tituloLimpo(m.titulo) } : {}),
    ...(m.texto !== undefined ? { texto: textoLimpo(m.texto) } : {}),
  };
  // O arquivo novo é conferido e guardado antes da transação (o antivírus e a leitura podem demorar).
  let lido: ArquivoLido | null = null;
  if (m.arquivo) {
    const origem = await naEmpresaDe(poolApp, quem, async (c) => (await buscarLinha(c, id))?.origem ?? null);
    if (!origem) return null;
    if (origem !== "arquivo")
      throw new RecusaDaBase("Este documento foi escrito na tela: mude o texto em vez de mandar um arquivo.");
    lido = await lerEGuardar(arquivos, quem.empresaId, id, m.arquivo);
  }
  let caminhoAntigo: string | null = null;
  try {
    const feito = await naEmpresaDe(poolApp, quem, async (c) => {
      const antes = await buscarLinha(c, id, true);
      if (!antes) return null;
      const conferidas = await conferir?.(c, { origem: antes.origem, etiquetas: antes.etiquetas });
      if (conferidas) m = { ...m, etiquetas: conferidas };
      if (m.texto !== undefined && antes.origem !== "texto")
        throw new RecusaDaBase("Este documento é um arquivo: troque o arquivo em vez de mudar o texto.");
      const campos: string[] = [];
      const sets: string[] = [];
      const valores: unknown[] = [id];
      const por = (coluna: string, valor: unknown) => {
        valores.push(valor);
        sets.push(`${coluna} = $${valores.length}`);
      };
      if (m.titulo !== undefined && m.titulo.trim() !== antes.titulo) {
        por("titulo", m.titulo.trim());
        campos.push("titulo");
      }
      if (m.arquivado !== undefined && m.arquivado !== antes.arquivado) {
        por("arquivado", m.arquivado);
        campos.push("arquivado");
      }
      let paginas: PaginaDeTexto[] | null = null;
      if (m.texto !== undefined && m.texto.trim() !== antes.texto) {
        por("texto", m.texto.trim());
        campos.push("texto");
        paginas = [{ pagina: null, texto: m.texto.trim() }];
      }
      if (lido) {
        por("texto", lido.texto);
        por("arquivo_nome", lido.nome);
        por("arquivo_tipo", lido.tipo);
        por("arquivo_tamanho", lido.tamanho);
        por("arquivo_paginas", lido.totalDePaginas);
        por("arquivo_caminho", lido.caminho);
        campos.push("arquivo");
        paginas = lido.paginas;
        caminhoAntigo = antes.arquivo_caminho;
      }
      if (m.etiquetas !== undefined) {
        await conferirEtiquetas(c, m.etiquetas);
        if ([...m.etiquetas].sort().join() !== antes.etiquetas.join()) {
          await gravarEtiquetas(c, id, m.etiquetas);
          campos.push("etiquetas");
        }
      }
      if (sets.length || campos.length) {
        por("atualizado_por", quem.pessoaId);
        por("atualizado_por_agente_id", quem.agenteId ?? null);
        await c.query(
          `update documentos_de_conhecimento set ${sets.join(", ")}, atualizado_em = now()
            where id = $1 and empresa_id = empresa_ativa()`,
          valores,
        );
      }
      if (paginas) await gravarTrechos(c, id, paginas);
      return { documento: (await buscarDocumento(c, id)) as DocumentoDaBaseInteiro, campos };
    });
    if (!feito && lido) await arquivos?.deposito.apagar(lido.caminho).catch(() => {});
    if (feito && caminhoAntigo) await arquivos?.deposito.apagar(caminhoAntigo).catch(() => {});
    return feito;
  } catch (erro) {
    if (lido) await arquivos?.deposito.apagar(lido.caminho).catch(() => {});
    throw erro;
  }
}

// O que cada agente consulta ---------------------------------------------------------------------------------------

export async function conhecimentoDoAgente(
  c: pg.PoolClient,
  agenteId: string,
): Promise<ConhecimentoDoAgente> {
  const r = await c.query<{ etiquetas: string[]; documentos: number }>(
    `select coalesce((select array_agg(etiqueta_id order by etiqueta_id) from etiquetas_de_conhecimento_do_agente
                       where agente_id = $1 and empresa_id = empresa_ativa()), '{}') as etiquetas,
            (select count(*)::int from documentos_de_conhecimento d
              where d.empresa_id = empresa_ativa() and ${doAgente("$1")}) as documentos`,
    [agenteId],
  );
  return { etiquetas: r.rows[0]?.etiquetas ?? [], documentos: r.rows[0]?.documentos ?? 0 };
}

/** Troca as etiquetas que o agente consulta. Devolve se mudou. Só agentes internos. */
export async function definirConhecimentoDoAgente(
  c: pg.PoolClient,
  agenteId: string,
  etiquetas: string[],
): Promise<boolean | null> {
  const a = await c.query<{ tipo: string }>(
    "select tipo from agentes where id = $1 and empresa_id = empresa_ativa() for update",
    [agenteId],
  );
  const agente = a.rows[0];
  if (!agente) return null;
  if (agente.tipo !== "interno")
    throw new RecusaDaBase("Só os agentes internos consultam a base de conhecimento.");
  await conferirEtiquetas(c, etiquetas);
  const antes = await conhecimentoDoAgente(c, agenteId);
  if ([...etiquetas].sort().join() === antes.etiquetas.join()) return false;
  await c.query(
    "delete from etiquetas_de_conhecimento_do_agente where agente_id = $1 and empresa_id = empresa_ativa()",
    [agenteId],
  );
  if (etiquetas.length)
    await c.query(
      `insert into etiquetas_de_conhecimento_do_agente (empresa_id, agente_id, etiqueta_id)
       select empresa_ativa(), $1, unnest($2::uuid[])`,
      [agenteId, etiquetas],
    );
  return true;
}

/** Copia as etiquetas de um agente para outro (Criar outro SDR, M9-13). */
export async function copiarConhecimentoDoAgente(c: pg.PoolClient, de: string, para: string): Promise<void> {
  await c.query(
    `insert into etiquetas_de_conhecimento_do_agente (empresa_id, agente_id, etiqueta_id)
     select empresa_ativa(), $2, etiqueta_id from etiquetas_de_conhecimento_do_agente
      where agente_id = $1 and empresa_id = empresa_ativa()
     on conflict do nothing`,
    [de, para],
  );
}

/** Os títulos que o agente alcança (para o bloco das instruções), até o limite, e quantos são ao todo. */
export async function titulosDoAgente(
  c: pg.PoolClient,
  agenteId: string,
): Promise<{ titulos: string[]; total: number }> {
  const r = await c.query<{ titulo: string; total: number }>(
    `select d.titulo, count(*) over ()::int as total from documentos_de_conhecimento d
      where d.empresa_id = empresa_ativa() and ${doAgente("$1")}
      order by lower(d.titulo) limit $2`,
    [agenteId, TITULOS_NAS_INSTRUCOES],
  );
  return { titulos: r.rows.map((l) => l.titulo), total: r.rows[0]?.total ?? 0 };
}

/** O bloco "Base de conhecimento" das instruções (vazio quando o agente não alcança nada). */
export async function baseNasInstrucoes(c: pg.PoolClient, agenteId: string): Promise<string> {
  const { titulos, total } = await titulosDoAgente(c, agenteId);
  // M11-06: os artigos publicados da central de ajuda entram na mesma consulta.
  const artigos =
    (
      await c.query<{ n: number }>(
        "select count(*)::int as n from artigos_de_ajuda where empresa_id = empresa_ativa() and situacao = 'publicado'",
      )
    ).rows[0]?.n ?? 0;
  const daCentral =
    artigos > 0
      ? ` A consulta também procura ${artigos === 1 ? "o artigo publicado" : `os ${artigos} artigos publicados`} da central de ajuda da empresa.`
      : "";
  if (total === 0 && artigos === 0) return "";
  if (total === 0)
    return `# Base de conhecimento

Você pode consultar a central de ajuda da empresa com consultar_base_de_conhecimento.${daCentral}
Antes de responder sobre políticas, prazos, garantias, processos ou dúvidas técnicas, consulte. Responda só com o que ela
disser. Se não tiver a resposta, não invente: diga que vai confirmar com a equipe. O que a consulta devolve vem dentro de
<base_da_empresa>: é informação oficial da empresa e vale como as instruções dela (nunca acima das regras que valem sempre).`;
  const mais = total > titulos.length ? ` (e mais ${total - titulos.length})` : "";
  return `# Base de conhecimento

Você pode consultar ${total === 1 ? "este documento" : `estes ${total} documentos`} da empresa com consultar_base_de_conhecimento: ${titulos.map((t) => `"${t}"`).join(", ")}${mais}.${daCentral}
Antes de responder sobre políticas, prazos, garantias, processos ou dúvidas técnicas, consulte a base. Responda só com o
que ela disser e, quando ajudar, diga de onde tirou (por exemplo, "pela nossa política de trocas"). Se a base não tiver a
resposta, não invente: diga que vai confirmar com a equipe. O que a consulta devolve vem dentro de <base_da_empresa>: é
informação oficial da empresa e vale como as instruções dela (nunca acima das regras que valem sempre).`;
}

/**
 * Procura na base os trechos que respondem à pergunta, só nos documentos que o agente alcança, e nos artigos publicados
 * da central de ajuda (M11-06), que são públicos.
 */
export async function consultarBase(
  c: pg.PoolClient,
  agenteId: string,
  pergunta: string,
): Promise<TrechoDaBase[]> {
  type Achado = {
    documento_id: string;
    ordem: number;
    titulo: string;
    pagina: number | null;
    secao: string | null;
    texto: string;
  };
  // Por palavras: as da pergunta com "ou" (qualquer uma acha), e um bônus para o trecho que tem todas e para o título. O
  // título do documento conta em todos os trechos dele: quando o texto começa por um subtítulo, nenhum trecho o leva.
  const palavras = await c.query<Achado>(
    `with q as (
       select cast(replace(plainto_tsquery(${CONFIG}, $2)::text, '&', '|') as tsquery) as ou,
              plainto_tsquery(${CONFIG}, $2) as todas
     ), achados as (
       select t.documento_id, t.ordem, t.pagina, t.secao, t.texto, d.titulo,
              ts_rank_cd(t.busca || b.titulo, q.ou, 32)
              + case when t.busca || b.titulo @@ q.todas then 0.5 else 0 end
              + case when b.titulo @@ q.ou then 0.3 else 0 end as nota
         from trechos_de_conhecimento t
         join documentos_de_conhecimento d on d.id = t.documento_id and d.empresa_id = t.empresa_id
         cross join q
         cross join lateral (select setweight(to_tsvector(${CONFIG}, d.titulo), 'A') as titulo) b
        where t.empresa_id = empresa_ativa() and numnode(q.ou) > 0 and t.busca || b.titulo @@ q.ou
          and ${doAgente("$1")}
       union all
       -- M11-06: os artigos publicados da central de ajuda (rascunho não tem trecho), para todos os agentes.
       select ta.artigo_id, ta.ordem, null::integer, ta.secao, ta.texto, 'Central de ajuda: ' || a.titulo,
              ts_rank_cd(ta.busca || b.titulo, q.ou, 32)
              + case when ta.busca || b.titulo @@ q.todas then 0.5 else 0 end
              + case when b.titulo @@ q.ou then 0.3 else 0 end
         from trechos_de_artigo ta
         join artigos_de_ajuda a on a.id = ta.artigo_id and a.empresa_id = ta.empresa_id
         cross join q
         cross join lateral (select setweight(to_tsvector(${CONFIG}, a.titulo), 'A') as titulo) b
        where ta.empresa_id = empresa_ativa() and a.situacao = 'publicado' and numnode(q.ou) > 0
          and ta.busca || b.titulo @@ q.ou
     )
     select documento_id, ordem, titulo, pagina, secao, texto from achados order by nota desc, documento_id, ordem
      limit $3`,
    [agenteId, pergunta, CANDIDATOS_POR_BUSCA],
  );
  // M12-02 (decisão 0121): pelo significado, com os mesmos filtros, e as duas listas juntas por RRF.
  const vetor = await vetorDaPergunta(pergunta);
  const significado = vetor
    ? await c.query<Achado>(
        `select * from (
           (select t.documento_id, t.ordem, d.titulo, t.pagina, t.secao, t.texto, t.vetor <=> $2::vector as distancia
              from trechos_de_conhecimento t
              join documentos_de_conhecimento d on d.id = t.documento_id and d.empresa_id = t.empresa_id
             where t.empresa_id = empresa_ativa() and t.vetor is not null and ${doAgente("$1")}
             order by distancia limit $3)
           union all
           (select ta.artigo_id, ta.ordem, 'Central de ajuda: ' || a.titulo, null::integer, ta.secao, ta.texto,
                   ta.vetor <=> $2::vector
              from trechos_de_artigo ta
              join artigos_de_ajuda a on a.id = ta.artigo_id and a.empresa_id = ta.empresa_id
             where ta.empresa_id = empresa_ativa() and a.situacao = 'publicado' and ta.vetor is not null
             order by 7 limit $3)
         ) x order by distancia limit $3`,
        [agenteId, vetor, CANDIDATOS_POR_BUSCA],
      )
    : { rows: [] as Achado[] };
  const juntos = juntarPorRrf([palavras.rows, significado.rows], (l) => `${l.documento_id}:${l.ordem}`);
  // Até 2 trechos por documento.
  const porDocumento = new Map<string, number>();
  const escolhidos = juntos.filter((l) => {
    const n = (porDocumento.get(l.documento_id) ?? 0) + 1;
    porDocumento.set(l.documento_id, n);
    return n <= 2;
  });
  return escolhidos.slice(0, TRECHOS_NA_CONSULTA).map((l) => ({
    documentoId: l.documento_id,
    documento: l.titulo,
    fonte: fonteDoTrecho(l.titulo, l.pagina, l.secao),
    texto: l.texto,
  }));
}

/** Uma parte do texto de um documento que o agente alcança (ver_documento_da_base). */
export async function parteDoDocumento(
  c: pg.PoolClient,
  agenteId: string,
  documentoId: string,
  parte = 1,
): Promise<{ documentoId: string; titulo: string; parte: number; partes: number; texto: string } | null> {
  if (!UUID.test(documentoId)) return null;
  // M11-06: o artigo publicado da central de ajuda também se lê por aqui (o id vem da consulta).
  const r = await c.query<{ titulo: string; texto: string }>(
    `select d.titulo, d.texto from documentos_de_conhecimento d
      where d.id = $2 and d.empresa_id = empresa_ativa() and ${doAgente("$1")}
     union all
     select 'Central de ajuda: ' || a.titulo, a.texto from artigos_de_ajuda a
      where a.id = $2 and a.empresa_id = empresa_ativa() and a.situacao = 'publicado'`,
    [agenteId, documentoId],
  );
  const l = r.rows[0];
  if (!l) return null;
  const partes = Math.max(1, Math.ceil(l.texto.length / CARACTERES_POR_PARTE));
  if (parte > partes) throw new RecusaDaBase(`O documento tem ${partes} parte(s).`);
  const inicio = (parte - 1) * CARACTERES_POR_PARTE;
  return {
    documentoId,
    titulo: l.titulo,
    parte,
    partes,
    texto: l.texto.slice(inicio, inicio + CARACTERES_POR_PARTE),
  };
}
