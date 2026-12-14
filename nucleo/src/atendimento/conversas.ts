/**
 * O chamado a partir das conversas (M11-04, decisão 0105). A conversa vira chamado uma vez só: pelo botão "Abrir
 * chamado" da caixa, no canal de suporte (a conversa atendida por pessoas, na primeira mensagem do cliente) ou na
 * passagem do agente para uma pessoa num canal de suporte (com o resumo do agente). Enquanto o chamado não fecha, as
 * mensagens novas da conversa entram na linha do tempo dele: as do cliente como mensagem do cliente, as da equipe e do
 * agente como resposta (a primeira conta como primeira resposta). Nada sem dono (regra 13): o chamado nasce com
 * responsável pela fila, e o cliente que escreve num chamado de outra pessoa gera um aviso a ela.
 */
import {
  type Chamado,
  MAXIMO_DE_CONVERSAS_NO_CHAMADO,
  MENSAGENS_LEVADAS_AO_CHAMADO,
  type PedidoDeChamadoDaConversa,
} from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import { fusoDaEmpresa } from "../tarefas/planejamento.ts";
import {
  type AutorDoChamado,
  buscarChamado,
  chamadoEmAndamentoDaConversa,
  criarChamado,
  escreverNoChamado,
  mensagemDoCliente,
  RecusaDoAtendimento,
  registrarNoChamado,
  travarConversa,
} from "./servico.ts";

/** O aviso de mensagem nova num chamado sai no máximo uma vez a cada tantos minutos, por chamado. */
export const MINUTOS_ENTRE_AVISOS_DO_CHAMADO = 5;

const TUDO = [{ pessoaId: "", alcance: "tudo" as const }];
const SISTEMA: AutorDoChamado = { pessoaId: null, agenteId: null };

const SEM_TEXTO: Record<string, string> = {
  foto: "(foto)",
  documento: "(documento)",
  audio: "(áudio)",
  localizacao: "(localização)",
  contato: "(cartão de contato)",
};

/** O texto que a mensagem leva ao chamado: o escrito ou, sem ele, o que ela é. */
export function textoDaMensagem(tipo: string, texto: string | null | undefined): string {
  const limpo = texto?.trim();
  if (limpo) return limpo.slice(0, 10000);
  return SEM_TEXTO[tipo] ?? "(mensagem sem texto)";
}

/** O título que vem da mensagem: a primeira linha, até 120 letras. */
export function tituloDaMensagem(texto: string | null | undefined): string | null {
  const linha = texto?.trim().split("\n")[0]?.trim();
  if (!linha) return null;
  return linha.length > 120 ? `${linha.slice(0, 117).trimEnd()}...` : linha;
}

interface ConversaParaChamado {
  id: string;
  contatoId: string;
  contato: string;
  canalId: string;
  canal: string;
  comAgente: boolean;
  resolvida: boolean;
  donoId: string | null;
  suporte: { categoriaId: string | null; filaId: string | null } | null;
}

async function conversaParaChamado(
  c: pg.PoolClient,
  conversaId: string,
): Promise<ConversaParaChamado | null> {
  const r = await c.query<{
    id: string;
    contato_id: string;
    contato: string;
    canal_id: string;
    canal: string;
    com_agente: boolean;
    situacao: string;
    dono_id: string | null;
    abre_chamado: boolean;
    categoria_do_chamado_id: string | null;
    fila_do_chamado_id: string | null;
  }>(
    `select cv.id, cv.contato_id, k.nome as contato, cn.id as canal_id, cn.nome as canal, cv.com_agente, cv.situacao,
            cv.dono_id, cn.abre_chamado, cn.categoria_do_chamado_id, cn.fila_do_chamado_id
       from conversas_com_contatos cv
       join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
       join contatos k on k.id = cv.contato_id and k.empresa_id = cv.empresa_id
      where cv.id = $1 and cv.empresa_id = empresa_ativa()`,
    [conversaId],
  );
  const l = r.rows[0];
  if (!l) return null;
  return {
    id: l.id,
    contatoId: l.contato_id,
    contato: l.contato,
    canalId: l.canal_id,
    canal: l.canal,
    comAgente: l.com_agente,
    resolvida: l.situacao === "resolvida",
    donoId: l.dono_id,
    suporte: l.abre_chamado ? { categoriaId: l.categoria_do_chamado_id, filaId: l.fila_do_chamado_id } : null,
  };
}

/** As últimas mensagens da conversa (sem as notas internas), da mais antiga para a mais nova, para a descrição. */
async function ultimasMensagens(c: pg.PoolClient, conversaId: string): Promise<string> {
  const r = await c.query<{ autor: string; tipo: string; texto: string | null; enviada_em: Date }>(
    `select autor, tipo, texto, enviada_em from mensagens_com_contatos
      where conversa_id = $1 and empresa_id = empresa_ativa() and tipo <> 'nota'
      order by enviada_em desc, id desc limit $2`,
    [conversaId, MENSAGENS_LEVADAS_AO_CHAMADO],
  );
  if (r.rows.length === 0) return "";
  const fuso = await fusoDaEmpresa(c);
  const quando = new Intl.DateTimeFormat("pt-BR", {
    timeZone: fuso,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const quem: Record<string, string> = {
    contato: "Cliente",
    pessoa: "Equipe",
    agente: "Agente",
    sistema: "Sistema",
  };
  return r.rows
    .reverse()
    .map(
      (m) =>
        `${quem[m.autor] ?? "Sistema"} (${quando.format(m.enviada_em)}): ${textoDaMensagem(m.tipo, m.texto)}`,
    )
    .join("\n");
}

/** O título padrão: a última mensagem do cliente, ou "Conversa de <contato> em <canal>". */
async function tituloPadrao(c: pg.PoolClient, cv: ConversaParaChamado): Promise<string> {
  const r = await c.query<{ texto: string | null }>(
    `select texto from mensagens_com_contatos
      where conversa_id = $1 and empresa_id = empresa_ativa() and autor = 'contato' and texto is not null
      order by enviada_em desc, id desc limit 1`,
    [cv.id],
  );
  return tituloDaMensagem(r.rows[0]?.texto) ?? `Conversa de ${cv.contato} em ${cv.canal}`.slice(0, 200);
}

/** O último chamado fechado da conversa: o novo nasce ligado a ele. */
async function ultimoFechado(c: pg.PoolClient, conversaId: string): Promise<string | null> {
  const r = await c.query<{ id: string }>(
    `select ch.id from conversas_de_chamado cc
       join chamados ch on ch.id = cc.chamado_id and ch.empresa_id = cc.empresa_id
      where cc.empresa_id = empresa_ativa() and cc.conversa_id = $1 and ch.situacao = 'fechado'
      order by ch.criado_em desc, ch.id desc limit 1`,
    [conversaId],
  );
  return r.rows[0]?.id ?? null;
}

/**
 * Abre o chamado da conversa, ou devolve o que ela já tem em andamento (`novo` falso). A categoria e a fila vêm do
 * pedido e, no canal de suporte, do canal. A descrição leva o resumo (a passagem do agente) e as últimas mensagens.
 */
export async function abrirChamadoDaConversa(
  c: pg.PoolClient,
  autor: AutorDoChamado,
  conversaId: string,
  p: PedidoDeChamadoDaConversa & { resumo?: string | null; descricao?: string },
): Promise<{ chamado: Chamado; novo: boolean }> {
  const cv = await conversaParaChamado(c, conversaId);
  if (!cv) throw new RecusaDoAtendimento("Conversa não encontrada.");
  await travarConversa(c, conversaId);
  const ja = await chamadoEmAndamentoDaConversa(c, conversaId);
  if (ja) return { chamado: (await buscarChamado(c, TUDO, ja.id)) as Chamado, novo: false };
  const mensagens = p.descricao ?? (await ultimasMensagens(c, conversaId));
  const descricao = [
    p.resumo?.trim() ? `Resumo do agente: ${p.resumo.trim()}` : "",
    mensagens ? `${p.descricao === undefined ? "Últimas mensagens da conversa:\n" : ""}${mensagens}` : "",
  ]
    .filter((x) => x.length > 0)
    .join("\n\n")
    .slice(0, 10000);
  const chamado = await criarChamado(
    c,
    autor,
    {
      titulo: p.titulo?.trim() || (await tituloPadrao(c, cv)),
      descricao,
      contatoId: cv.contatoId,
      ...(p.prioridade ? { prioridade: p.prioridade } : {}),
      categoriaId: p.categoriaId !== undefined ? p.categoriaId : (cv.suporte?.categoriaId ?? null),
      filaId: cv.suporte?.filaId ?? null,
      conversaId,
    },
    "conversa",
    { chamadoAnteriorId: await ultimoFechado(c, conversaId) },
  );
  // Aberto pelo sistema (canal de suporte ou passagem): a conversa sem dono fica com o responsável pelo chamado, para
  // a caixa e o chamado terem a mesma pessoa. O chamado que espera na fila deixa a conversa para quem pegar.
  if (!autor.pessoaId && !autor.agenteId && !chamado.naFila)
    await c.query(
      "update conversas_com_contatos set dono_id = $2 where id = $1 and empresa_id = empresa_ativa() and dono_id is null",
      [conversaId, chamado.responsavel.id],
    );
  return { chamado, novo: true };
}

/** Avisa o responsável pelo chamado (se não for o dono da conversa, que já recebe o aviso da caixa), sem repetir. */
async function avisarMensagemNoChamado(
  c: pg.PoolClient,
  chamado: { id: string; numero: number; responsavelId: string },
  cv: ConversaParaChamado,
) {
  if (chamado.responsavelId === cv.donoId) return;
  const link = `/atendimento/chamados/${chamado.id}`;
  const recente = await c.query(
    `select 1 from avisos where empresa_id = empresa_ativa() and pessoa_id = $1 and tipo = 'mensagem_no_chamado'
        and link = $2 and criado_em > now() - make_interval(mins => $3) limit 1`,
    [chamado.responsavelId, link, MINUTOS_ENTRE_AVISOS_DO_CHAMADO],
  );
  if ((recente.rowCount ?? 0) > 0) return;
  await criarAviso(c, {
    pessoaId: chamado.responsavelId,
    tipo: "mensagem_no_chamado",
    texto: `Chamado #${chamado.numero}: o cliente ${cv.contato} escreveu de novo.`,
    link,
  });
}

/**
 * A mensagem do cliente que chegou na conversa (dentro de receberMensagem, na mesma transação). Com um chamado em
 * andamento, entra nele. Sem ele, no canal de suporte e com a conversa atendida por pessoas: segue no chamado em
 * andamento do mesmo contato neste canal (a conversa nova fica ligada a ele) ou abre um. Devolve o chamado onde ficou.
 */
export async function mensagemDoClienteNaConversa(
  c: pg.PoolClient,
  conversaId: string,
  m: { mensagemId: string; tipo: string; texto: string | null },
): Promise<string | null> {
  const cv = await conversaParaChamado(c, conversaId);
  if (!cv) return null;
  await travarConversa(c, conversaId);
  const texto = textoDaMensagem(m.tipo, m.texto);
  const detalhes = { conversaId, mensagemId: m.mensagemId };
  let ativo = await chamadoEmAndamentoDaConversa(c, conversaId);
  if (!ativo && cv.suporte && !cv.comAgente && !cv.resolvida) {
    // O mesmo contato com um chamado em andamento que veio deste canal: a conversa nova continua nele.
    const outro = await c.query<{
      id: string;
      numero: number;
      responsavel_pessoa_id: string;
      conversas: number;
    }>(
      `select ch.id, ch.numero, ch.responsavel_pessoa_id,
              (select count(*)::int from conversas_de_chamado x where x.chamado_id = ch.id and x.empresa_id = ch.empresa_id)
                as conversas
         from chamados ch
        where ch.empresa_id = empresa_ativa() and ch.contato_id = $1 and ch.situacao <> 'fechado'
          and exists (select 1 from conversas_de_chamado cc
                        join conversas_com_contatos o on o.id = cc.conversa_id and o.empresa_id = cc.empresa_id
                       where cc.chamado_id = ch.id and cc.empresa_id = ch.empresa_id and o.canal_id = $2)
        order by ch.criado_em desc, ch.id desc limit 1`,
      [cv.contatoId, cv.canalId],
    );
    const o = outro.rows[0];
    if (o && o.conversas < MAXIMO_DE_CONVERSAS_NO_CHAMADO) {
      await c.query(
        `insert into conversas_de_chamado (empresa_id, chamado_id, conversa_id) values (empresa_ativa(), $1, $2)
         on conflict do nothing`,
        [o.id, conversaId],
      );
      await registrarNoChamado(c, o.id, "ligou", SISTEMA, { detalhes: { conversaId } });
      ativo = { id: o.id, numero: o.numero, responsavelId: o.responsavel_pessoa_id };
    } else {
      // O chamado novo leva a própria mensagem na descrição (e não repete a mensagem na linha do tempo).
      const { chamado } = await abrirChamadoDaConversa(c, SISTEMA, conversaId, {
        ...(m.texto?.trim() ? { titulo: tituloDaMensagem(m.texto) as string } : {}),
        descricao: texto,
      });
      return chamado.id;
    }
  }
  if (!ativo) return null;
  const feito = await mensagemDoCliente(c, ativo.id, texto, detalhes);
  if (!feito.reabriu && !feito.novo) await avisarMensagemNoChamado(c, ativo, cv);
  return feito.chamadoId;
}

/**
 * A mensagem da equipe ou do agente que saiu pela conversa (a caixa, a API ou a ferramenta do agente): com um chamado
 * em andamento, entra nele como resposta (a resposta pelo próprio chamado não passa por aqui).
 */
export async function respostaNaConversa(
  c: pg.PoolClient,
  conversaId: string,
  autor: { pessoaId: string } | { agenteId: string },
  m: { mensagemId: string; tipo: string; texto: string | null },
): Promise<string | null> {
  const ativo = await chamadoEmAndamentoDaConversa(c, conversaId);
  if (!ativo) return null;
  await escreverNoChamado(
    c,
    TUDO,
    "pessoaId" in autor
      ? { pessoaId: autor.pessoaId, agenteId: null }
      : { pessoaId: null, agenteId: autor.agenteId },
    ativo.id,
    { tipo: "resposta", texto: textoDaMensagem(m.tipo, m.texto) },
    async () => ({ canal: "conversa", conversaId, mensagemId: m.mensagemId, pelaCaixa: true }),
  );
  return ativo.id;
}

/**
 * A passagem do agente para uma pessoa num canal de suporte: abre o chamado com o resumo do agente (o prazo começa a
 * contar). Com um chamado em andamento, o resumo entra nele como nota. Devolve se abriu um chamado novo (aí os avisos
 * do chamado substituem os da passagem).
 */
export async function chamadoNaPassagem(
  c: pg.PoolClient,
  conversaId: string,
  p: { motivo: string; resumo: string | null },
): Promise<boolean> {
  const cv = await conversaParaChamado(c, conversaId);
  if (!cv?.suporte) return false;
  const feito = await abrirChamadoDaConversa(c, SISTEMA, conversaId, { resumo: p.resumo });
  if (!feito.novo && p.resumo?.trim())
    await registrarNoChamado(c, feito.chamado.id, "nota", SISTEMA, {
      texto: `O agente passou a conversa para a equipe. Resumo: ${p.resumo.trim()}`.slice(0, 10000),
    });
  return feito.novo;
}

/** O resumo que o agente escreve depois de o sistema passar a conversa: vira nota no chamado em andamento. */
export async function resumoDaPassagemNoChamado(c: pg.PoolClient, conversaId: string, resumo: string) {
  const limpo = resumo.trim();
  if (!limpo) return;
  const ativo = await chamadoEmAndamentoDaConversa(c, conversaId);
  if (!ativo) return;
  await registrarNoChamado(c, ativo.id, "nota", SISTEMA, {
    texto: `Resumo do agente na passagem: ${limpo}`.slice(0, 10000),
  });
}
