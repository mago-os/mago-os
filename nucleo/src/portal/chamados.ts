/**
 * Os chamados do cliente no portal (M11-08, decisão 0111). Tudo roda dentro da empresa (RLS) e filtra pelo alcance do
 * cliente (o contato dele e, com "vê tudo da organização", as organizações dele). Da linha do tempo saem só as partes
 * públicas; as notas internas e os detalhes de envio nunca.
 */
import {
  type AcontecimentoNoPortal,
  ANEXOS_NO_PORTAL_POR_HORA,
  type AnexoNoPortal,
  type CategoriaNoPortal,
  CHAMADOS_NO_PORTAL_POR_HORA,
  type ChamadoAbertoNoPortal,
  type ChamadoNoPortal,
  type InicioDoPortal,
  type PedidoDeChamadoNoPortal,
  RESPOSTAS_NO_PORTAL_POR_HORA,
  type SituacaoDoChamado,
  type TipoDeAnexoDoChamado,
} from "@mago-os/contratos";
import type pg from "pg";
import { MINUTOS_ENTRE_AVISOS_DO_CHAMADO } from "../atendimento/conversas.ts";
import { acertarRelogio } from "../atendimento/filas.ts";
import {
  anexosDoChamado,
  apagarAnexoDoChamado,
  criarChamado,
  gravarAnexoDoChamado,
  mensagemDoCliente,
  RecusaDoAtendimento,
  registrarNoChamado,
} from "../atendimento/index.ts";
import { pesquisasNoPortal } from "../atendimento/satisfacao.ts";
import { criarAviso } from "../avisos/index.ts";
import { alcanceDoCliente, type ClienteDaSessao, RecusaDoPortal } from "./acesso.ts";
import { financeiroNoInicio } from "./financeiro.ts";
import { entregasEsperando } from "./projetos.ts";

interface LinhaDoChamadoNoPortal {
  id: string;
  numero: number;
  titulo: string;
  descricao: string;
  origem: string;
  situacao: SituacaoDoChamado;
  contato_nome: string;
  categoria_nome: string | null;
  responsavel_pessoa_id: string;
  criado_em: Date;
  atualizado_em: Date;
}

const paraChamado = (l: LinhaDoChamadoNoPortal): ChamadoNoPortal => ({
  id: l.id,
  numero: l.numero,
  titulo: l.titulo,
  situacao: l.situacao,
  contato: l.contato_nome,
  categoria: l.categoria_nome,
  criadoEm: l.criado_em.toISOString(),
  atualizadoEm: l.atualizado_em.toISOString(),
  precisaDeVoce: l.situacao === "esperando_cliente" || l.situacao === "resolvido",
});

/** Os chamados do alcance do cliente (sem os juntados a outro), do mais recente ao mais antigo. */
async function chamadosDoCliente(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  filtro: { id?: string; emAndamento?: boolean; limite?: number } = {},
): Promise<LinhaDoChamadoNoPortal[]> {
  const alcance = await alcanceDoCliente(c, cliente);
  const r = await c.query<LinhaDoChamadoNoPortal>(
    `select ch.id, ch.numero, ch.titulo, ch.descricao, ch.origem, ch.situacao, k.nome as contato_nome,
            cat.nome as categoria_nome, ch.responsavel_pessoa_id, ch.criado_em, ch.atualizado_em
       from chamados ch
       join contatos k on k.empresa_id = ch.empresa_id and k.id = ch.contato_id
       left join categorias_de_chamado cat on cat.empresa_id = ch.empresa_id and cat.id = ch.categoria_id
      where ch.empresa_id = empresa_ativa() and ch.juntado_em_id is null
        and (ch.contato_id = $1 or ch.organizacao_id = any($2::uuid[]))
        and ($3::uuid is null or ch.id = $3)
        and (not $4 or ch.situacao <> 'fechado')
      order by ch.atualizado_em desc, ch.id desc
      limit $5`,
    [
      alcance.contatoId,
      alcance.organizacoes,
      filtro.id ?? null,
      filtro.emAndamento ?? false,
      filtro.limite ?? 200,
    ],
  );
  return r.rows;
}

export async function inicioDoPortal(c: pg.PoolClient, cliente: ClienteDaSessao): Promise<InicioDoPortal> {
  const abertos = (await chamadosDoCliente(c, cliente, { emAndamento: true })).map(paraChamado);
  const entregas = await entregasEsperando(c, cliente);
  return {
    esperandoVoce: abertos.filter((x) => x.precisaDeVoce),
    emAndamento: abertos.filter((x) => x.situacao !== "resolvido").length,
    entregasParaAprovar: entregas.entregas,
    temProjetos: entregas.temProjetos,
    financeiro: await financeiroNoInicio(c, cliente),
    pesquisas: await pesquisasNoPortal(c, cliente.contatoId),
  };
}

export async function chamadosNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
): Promise<ChamadoNoPortal[]> {
  return (await chamadosDoCliente(c, cliente)).map(paraChamado);
}

/** A linha do tempo pública: abertura, respostas, mensagens do cliente, anexos e mudanças de situação. */
export async function linhaDoTempoPublica(
  c: pg.PoolClient,
  chamado: { id: string; origem: string; contato_nome: string },
  /** O contato de quem olha: marca os anexos dele (só ele pode apagá-los). */
  contatoQueOlha: string | null = null,
): Promise<AcontecimentoNoPortal[]> {
  const r = await c.query<{
    id: string;
    tipo: string;
    contato_nome: string | null;
    pessoa_nome: string | null;
    agente_nome: string | null;
    texto: string | null;
    detalhes: Record<string, unknown>;
    criado_em: Date;
    anexo_nome: string | null;
    anexo_contato_id: string | null;
  }>(
    `select e.id, e.tipo, k.nome as contato_nome, p.nome as pessoa_nome, a.nome as agente_nome, e.texto, e.detalhes,
            e.criado_em, ax.nome as anexo_nome, ax.enviado_por_contato_id as anexo_contato_id
       from acontecimentos_de_chamado e
       left join contatos k on k.id = e.contato_id and k.empresa_id = e.empresa_id
       left join pessoas p on p.id = e.pessoa_id
       left join agentes a on a.id = e.agente_id and a.empresa_id = e.empresa_id
       left join anexos_de_chamado ax on e.tipo = 'anexou' and ax.empresa_id = e.empresa_id
                                     and ax.chamado_id = e.chamado_id and ax.id::text = e.detalhes ->> 'anexoId'
      where e.empresa_id = empresa_ativa() and e.chamado_id = $1
        and e.tipo in ('criou', 'resposta', 'mensagem_do_cliente', 'anexou', 'apagou_anexo', 'mudou', 'reabriu',
                       'fechou_sozinho')
      order by e.criado_em, e.id`,
    [chamado.id],
  );
  // Aberto pelo portal, pela central ou pelo "Falar com o suporte", quem abriu foi o cliente (o registro não tem pessoa nem agente).
  const abriuOCliente =
    chamado.origem === "portal" || chamado.origem === "central" || chamado.origem === "plataforma";
  const saida: AcontecimentoNoPortal[] = [];
  for (const l of r.rows) {
    const autor = l.contato_nome
      ? { lado: "cliente" as const, nome: l.contato_nome }
      : { lado: "equipe" as const, nome: l.pessoa_nome ?? l.agente_nome ?? "Equipe" };
    const base = { id: l.id, autor, texto: null, situacao: null, anexo: null, em: l.criado_em.toISOString() };
    if (l.tipo === "criou")
      saida.push({
        ...base,
        tipo: "abriu",
        ...(abriuOCliente && !l.pessoa_nome && !l.agente_nome
          ? { autor: { lado: "cliente" as const, nome: chamado.contato_nome } }
          : {}),
      });
    else if (l.tipo === "resposta") saida.push({ ...base, tipo: "resposta", texto: l.texto });
    else if (l.tipo === "mensagem_do_cliente") saida.push({ ...base, tipo: "mensagem", texto: l.texto });
    else if (l.tipo === "anexou" && l.anexo_nome)
      saida.push({
        ...base,
        tipo: "anexo",
        anexo: {
          id: String(l.detalhes.anexoId),
          nome: l.anexo_nome,
          meu: contatoQueOlha !== null && l.anexo_contato_id === contatoQueOlha,
        },
      });
    else if (l.tipo === "apagou_anexo") saida.push({ ...base, tipo: "anexo_apagado" });
    else if (l.tipo === "fechou_sozinho")
      saida.push({
        ...base,
        autor: { lado: "equipe", nome: "Equipe" },
        tipo: "situacao",
        situacao: "fechado",
      });
    else if (l.tipo === "reabriu" || l.tipo === "mudou") {
      // Só a situação: prioridade, fila, responsável e o resto são da equipe.
      const mudancas = l.detalhes.mudancas as Record<string, { para?: unknown }> | undefined;
      const para = mudancas?.situacao?.para;
      if (typeof para === "string")
        saida.push({ ...base, tipo: "situacao", situacao: para as SituacaoDoChamado });
      else if (l.tipo === "reabriu") saida.push({ ...base, tipo: "situacao", situacao: "aberto" });
    }
  }
  return saida;
}

export async function chamadoNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  id: string,
): Promise<ChamadoAbertoNoPortal | null> {
  const l = (await chamadosDoCliente(c, cliente, { id }))[0];
  if (!l) return null;
  // O portal mostra só o arquivo; quem anexou já aparece na linha do tempo.
  const anexos: AnexoNoPortal[] = (await anexosDoChamado(c, id)).map((a) => ({
    id: a.id,
    nome: a.nome,
    tipo: a.tipo,
    tamanho: a.tamanho,
    enviadoEm: a.enviadoEm,
  }));
  return {
    chamado: paraChamado(l),
    descricao: l.origem === "portal" || l.origem === "central" ? l.descricao || null : null,
    acontecimentos: await linhaDoTempoPublica(c, l, cliente.contatoId),
    anexos,
  };
}

export async function categoriasNoPortal(c: pg.PoolClient): Promise<CategoriaNoPortal[]> {
  const r = await c.query<{ id: string; nome: string; pai_id: string | null }>(
    `select id, nome, pai_id from categorias_de_chamado
      where empresa_id = empresa_ativa() and ativa order by pai_id nulls first, nome`,
  );
  return r.rows.map((x) => ({ id: x.id, nome: x.nome, paiId: x.pai_id }));
}

async function contarNaUltimaHora(c: pg.PoolClient, sql: string, valores: unknown[]): Promise<number> {
  const r = await c.query<{ n: number }>(sql, valores);
  return Number(r.rows[0]?.n ?? 0);
}

export async function abrirChamadoNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  p: PedidoDeChamadoNoPortal,
): Promise<string> {
  const n = await contarNaUltimaHora(
    c,
    `select count(*)::int as n from chamados where empresa_id = empresa_ativa() and contato_id = $1
        and origem = 'portal' and criado_em > now() - interval '1 hour'`,
    [cliente.contatoId],
  );
  if (n >= CHAMADOS_NO_PORTAL_POR_HORA)
    throw new RecusaDoPortal("Você abriu muitos chamados na última hora. Tente de novo mais tarde.");
  if (p.categoriaId) {
    const cat = await c.query(
      "select 1 from categorias_de_chamado where empresa_id = empresa_ativa() and id = $1 and ativa",
      [p.categoriaId],
    );
    if (!cat.rowCount) throw new RecusaDoPortal("Escolha um assunto da lista.");
  }
  // Sem assunto escolhido, vale a categoria e a fila da central de ajuda (o mesmo caminho do pedido pela central).
  const central = (
    await c.query<{ categoria: string | null; fila: string | null }>(
      `select categoria_do_chamado_id as categoria, fila_do_chamado_id as fila from centrais_de_ajuda
        where empresa_id = empresa_ativa()`,
    )
  ).rows[0];
  // A organização: a única em que o contato está na ficha (com mais de uma, a equipe escolhe).
  const orgs = await c.query<{ id: string }>(
    `select o.id from contatos_em_organizacoes co
       join contatos o on o.empresa_id = co.empresa_id and o.id = co.organizacao_id and o.situacao = 'ativo'
      where co.empresa_id = empresa_ativa() and co.pessoa_id = $1`,
    [cliente.contatoId],
  );
  try {
    const ch = await criarChamado(
      c,
      { pessoaId: null, agenteId: null },
      {
        titulo: p.titulo.trim(),
        descricao: p.texto.trim(),
        contatoId: cliente.contatoId,
        ...(orgs.rows.length === 1 && orgs.rows[0] ? { organizacaoId: orgs.rows[0].id } : {}),
        ...(p.categoriaId
          ? { categoriaId: p.categoriaId }
          : {
              ...(central?.categoria ? { categoriaId: central.categoria } : {}),
              ...(central?.fila ? { filaId: central.fila } : {}),
            }),
      },
      "portal",
    );
    return ch.id;
  } catch (erro) {
    if (erro instanceof RecusaDoAtendimento) throw new RecusaDoPortal(erro.message);
    throw erro;
  }
}

/** Avisa o responsável que o cliente escreveu pelo portal (sem repetir dentro de alguns minutos). */
async function avisarResponsavel(
  c: pg.PoolClient,
  chamado: { id: string; numero: number; responsavel: string },
  quem: string,
) {
  const link = `/atendimento/chamados/${chamado.id}`;
  const recente = await c.query(
    `select 1 from avisos where empresa_id = empresa_ativa() and pessoa_id = $1 and tipo = 'mensagem_no_chamado'
        and link = $2 and criado_em > now() - make_interval(mins => $3) limit 1`,
    [chamado.responsavel, link, MINUTOS_ENTRE_AVISOS_DO_CHAMADO],
  );
  if (recente.rowCount) return;
  await criarAviso(c, {
    pessoaId: chamado.responsavel,
    tipo: "mensagem_no_chamado",
    texto: `Chamado #${chamado.numero}: ${quem} escreveu pelo portal.`,
    link,
  });
}

/**
 * O cliente responde: entra na linha do tempo (resolvido reabre; fechado abre outro chamado ligado ao anterior).
 * Devolve o chamado onde a mensagem ficou.
 */
export async function responderNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  id: string,
  texto: string,
): Promise<string | null> {
  const l = (await chamadosDoCliente(c, cliente, { id }))[0];
  if (!l) return null;
  const n = await contarNaUltimaHora(
    c,
    `select count(*)::int as n from acontecimentos_de_chamado where empresa_id = empresa_ativa() and contato_id = $1
        and tipo = 'mensagem_do_cliente' and detalhes ->> 'canal' = 'portal' and criado_em > now() - interval '1 hour'`,
    [cliente.contatoId],
  );
  if (n >= RESPOSTAS_NO_PORTAL_POR_HORA)
    throw new RecusaDoPortal("Você mandou muitas mensagens na última hora. Tente de novo mais tarde.");
  // A mensagem leva quem escreveu (com "vê tudo da organização", pode não ser o contato do chamado).
  const feito = await mensagemDoCliente(c, id, texto.trim(), { canal: "portal" }, cliente.contatoId);
  if (!feito.reabriu && !feito.novo) {
    const quem = await c.query<{ nome: string }>(
      "select nome from contatos where empresa_id = empresa_ativa() and id = $1",
      [cliente.contatoId],
    );
    await avisarResponsavel(
      c,
      { id: l.id, numero: l.numero, responsavel: l.responsavel_pessoa_id },
      `o cliente ${quem.rows[0]?.nome ?? ""}`.trim(),
    );
  }
  return feito.chamadoId;
}

/** O cliente confirma que resolveu: o chamado fecha (o relógio para), e a equipe vê na linha do tempo. */
export async function encerrarNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  id: string,
): Promise<boolean> {
  const l = (await chamadosDoCliente(c, cliente, { id }))[0];
  if (!l) return false;
  if (l.situacao === "fechado") throw new RecusaDoPortal("Este chamado já está encerrado.");
  await c.query(
    `update chamados set situacao = 'fechado', fechado_em = now(), resolvido_em = coalesce(resolvido_em, now()),
            atualizado_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [id],
  );
  await acertarRelogio(c, id);
  await registrarNoChamado(
    c,
    id,
    "mudou",
    { contatoId: cliente.contatoId },
    {
      detalhes: {
        campos: ["situacao"],
        mudancas: { situacao: { de: l.situacao, para: "fechado" } },
        canal: "portal",
      },
    },
  );
  return true;
}

/** Confere o alcance e os limites antes de gravar o anexo no depósito. */
export async function podeAnexarNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  id: string,
): Promise<boolean> {
  const l = (await chamadosDoCliente(c, cliente, { id }))[0];
  if (!l) return false;
  if (l.situacao === "fechado") throw new RecusaDoPortal("O chamado encerrado não recebe anexos.");
  const n = await contarNaUltimaHora(
    c,
    `select count(*)::int as n from anexos_de_chamado where empresa_id = empresa_ativa() and enviado_por_contato_id = $1
        and enviado_em > now() - interval '1 hour'`,
    [cliente.contatoId],
  );
  if (n >= ANEXOS_NO_PORTAL_POR_HORA)
    throw new RecusaDoPortal("Você mandou muitos anexos na última hora. Tente de novo mais tarde.");
  return true;
}

export async function anexarNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  id: string,
  dados: { id: string; nome: string; tipo: TipoDeAnexoDoChamado; tamanho: number; caminho: string },
): Promise<void> {
  try {
    await gravarAnexoDoChamado(c, { contatoId: cliente.contatoId }, id, dados);
  } catch (erro) {
    if (erro instanceof RecusaDoAtendimento) throw new RecusaDoPortal(erro.message);
    throw erro;
  }
}

/** O caminho do anexo no depósito, só se o chamado está no alcance do cliente. */
export async function anexoNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  id: string,
  anexoId: string,
): Promise<{ caminho: string; nome: string; tipo: string } | null> {
  const l = (await chamadosDoCliente(c, cliente, { id }))[0];
  if (!l) return null;
  const r = await c.query<{ caminho: string; nome: string; tipo: string }>(
    "select caminho, nome, tipo from anexos_de_chamado where empresa_id = empresa_ativa() and chamado_id = $1 and id = $2",
    [id, anexoId],
  );
  return r.rows[0] ?? null;
}

/** O cliente apaga um anexo que ele mesmo mandou, num chamado do alcance dele (decisão 0119). */
export async function apagarNoPortal(
  c: pg.PoolClient,
  cliente: ClienteDaSessao,
  id: string,
  anexoId: string,
): Promise<boolean> {
  const l = (await chamadosDoCliente(c, cliente, { id }))[0];
  if (!l) return false;
  return apagarAnexoDoChamado(c, { contatoId: cliente.contatoId }, id, anexoId);
}
