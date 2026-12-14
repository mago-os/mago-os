/**
 * A resposta do agente ao cliente no chamado (M11-05, decisão 0106). Segue o modo do canal: pela conversa, "só pessoas"
 * recusa, "sugere" deixa a resposta esperando uma pessoa e "sozinho" manda. Pelo e-mail e pelo portal, por enquanto,
 * sempre espera uma pessoa (decisão G: o portal começa em "sugere"). O agente de fora (MCP) nunca manda sozinho.
 * Também a trava do "resolvido": o agente só resolve ou fecha o chamado depois que o cliente respondeu.
 */
import type { CanalDaResposta, Chamado, ModoDoCanal, SugestaoDoChamado } from "@mago-os/contratos";
import type pg from "pg";
import type { ServicosDosAnexos } from "../anexos/servico.ts";
import { criarAviso } from "../avisos/index.ts";
import { mandarResposta, type RespostaMandada } from "./acoes.ts";
import {
  type AutorDoChamado,
  buscarChamado,
  escreverNoChamado,
  naoAlcanca,
  ondeResponder,
  type QuemOlhaChamados,
  RecusaDoAtendimento,
} from "./servico.ts";

const TODOS: QuemOlhaChamados[] = [{ pessoaId: "", alcance: "tudo" }];

interface LinhaDaSugestao {
  id: string;
  agente_id: string | null;
  agente_nome: string | null;
  canal: CanalDaResposta;
  conversa_id: string | null;
  texto: string;
  criada_em: Date;
}

/** A sugestão que espera uma pessoa neste chamado (uma por vez). */
export async function sugestaoPendente(
  c: pg.PoolClient,
  chamadoId: string,
): Promise<SugestaoDoChamado | null> {
  const r = await c.query<LinhaDaSugestao>(
    `select s.id, s.agente_id, a.nome as agente_nome, s.canal, s.conversa_id, s.texto, s.criada_em
       from sugestoes_do_chamado s
       left join agentes a on a.id = s.agente_id and a.empresa_id = s.empresa_id
      where s.empresa_id = empresa_ativa() and s.chamado_id = $1 and s.situacao = 'pendente'`,
    [chamadoId],
  );
  const l = r.rows[0];
  if (!l) return null;
  return {
    id: l.id,
    agente: l.agente_id ? { id: l.agente_id, nome: l.agente_nome ?? "Agente" } : null,
    canal: l.canal,
    conversaId: l.conversa_id,
    texto: l.texto,
    criadaEm: l.criada_em.toISOString(),
  };
}

/** O modo do canal da conversa (só pessoas, sugere ou sozinho). */
async function modoDaConversa(c: pg.PoolClient, conversaId: string): Promise<ModoDoCanal> {
  const r = await c.query<{ modo: ModoDoCanal }>(
    `select cn.modo from conversas_com_contatos cv
       join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
      where cv.id = $1 and cv.empresa_id = empresa_ativa()`,
    [conversaId],
  );
  return r.rows[0]?.modo ?? "so_pessoas";
}

export interface RespostaDoAgente {
  /** enviada: saiu ao cliente (canal em "sozinho"); sugerida: espera uma pessoa enviar ou descartar. */
  como: "enviada" | "sugerida";
  chamado: Chamado;
  /** A mensagem que a fila de envio leva (só na enviada pela conversa). */
  mensagemId: string | null;
}

/**
 * O agente responde ao cliente no chamado. Sem canal: a conversa aberta ligada ao chamado, senão o portal. "externo":
 * o agente de fora (MCP), que nunca manda sozinho.
 */
export async function responderComoAgente(
  o: { poolApp: pg.Pool; arquivos: ServicosDosAnexos | null; urlPublica?: string | null },
  c: pg.PoolClient,
  empresaId: string,
  olham: QuemOlhaChamados[],
  autor: AutorDoChamado & { agenteId: string },
  p: { chamadoId: string; texto: string; canal?: CanalDaResposta; conversaId?: string; externo: boolean },
): Promise<RespostaDoAgente | null> {
  if (naoAlcanca(olham)) return null;
  const chamado = await buscarChamado(c, olham, p.chamadoId, true);
  if (!chamado) return null;
  if (chamado.situacao === "fechado")
    throw new RecusaDoAtendimento(
      "O chamado fechado não recebe resposta. Escreva uma nota ou abra outro chamado.",
    );
  const texto = p.texto.trim();
  if (!texto) throw new RecusaDoAtendimento("Escreva o texto da resposta.");
  const onde = await ondeResponder(c, chamado);
  const aberta = onde.conversas.find((x) => x.aberta);
  const canal: CanalDaResposta = p.canal ?? (p.conversaId || aberta ? "conversa" : "portal");
  let conversaId: string | null = null;
  let modo: ModoDoCanal = "sugere";
  if (canal === "conversa") {
    const escolhida = p.conversaId ? onde.conversas.find((x) => x.id === p.conversaId) : aberta;
    if (!escolhida)
      throw new RecusaDoAtendimento(
        p.conversaId
          ? "Essa conversa não está ligada ao chamado."
          : "O chamado não tem conversa aberta. Responda pelo portal ou por e-mail.",
      );
    if (!escolhida.aberta)
      throw new RecusaDoAtendimento(
        "A conversa está resolvida: a resposta precisa de uma pessoa reabrir a conversa.",
      );
    conversaId = escolhida.id;
    modo = await modoDaConversa(c, escolhida.id);
    if (modo === "so_pessoas")
      throw new RecusaDoAtendimento(
        "Neste canal só pessoas respondem ao cliente. Deixe a sua sugestão numa nota interna do chamado.",
      );
  }
  if (canal === "email" && !onde.email)
    throw new RecusaDoAtendimento("O contato não tem e-mail. Responda pela conversa ou pelo portal.");
  // Só a conversa em "sozinho" manda direto, e só para o agente de dentro.
  if (canal === "conversa" && modo === "sozinho" && !p.externo) {
    let mandada: RespostaMandada | null = null;
    const feito = await escreverNoChamado(
      c,
      TODOS,
      autor,
      chamado.id,
      { tipo: "resposta", texto },
      async (ch) => {
        mandada = await mandarResposta(o, c, empresaId, autor, ch, {
          canal: "conversa",
          ...(conversaId ? { conversaId } : {}),
          texto,
        });
        return mandada.detalhes;
      },
    );
    return {
      como: "enviada",
      chamado: feito as Chamado,
      mensagemId: (mandada as RespostaMandada | null)?.mensagemId ?? null,
    };
  }
  await guardarSugestao(c, chamado, autor.agenteId, { canal, conversaId, texto });
  return { como: "sugerida", chamado, mensagemId: null };
}

/** Guarda a sugestão (a pendente anterior é descartada) e avisa o responsável pelo chamado (regra 13). */
export async function guardarSugestao(
  c: pg.PoolClient,
  chamado: Chamado,
  agenteId: string | null,
  p: { canal: CanalDaResposta; conversaId: string | null; texto: string },
): Promise<string> {
  await c.query(
    `update sugestoes_do_chamado set situacao = 'descartada', decidida_em = now()
      where empresa_id = empresa_ativa() and chamado_id = $1 and situacao = 'pendente'`,
    [chamado.id],
  );
  const r = await c.query<{ id: string }>(
    `insert into sugestoes_do_chamado (empresa_id, chamado_id, agente_id, canal, conversa_id, texto)
     values (empresa_ativa(), $1, $2, $3, $4, $5) returning id`,
    [chamado.id, agenteId, p.canal, p.conversaId, p.texto.slice(0, 4096)],
  );
  await criarAviso(c, {
    pessoaId: chamado.responsavel.id,
    tipo: "sugestao_no_chamado",
    texto: `Chamado #${chamado.numero}: o agente sugeriu uma resposta ao cliente. Confira e envie ou descarte.`,
    link: `/atendimento/chamados/${chamado.id}`,
  });
  return (r.rows[0] as { id: string }).id;
}

/**
 * A pessoa envia a sugestão (como veio ou mudada) pelo canal guardado. Nula quando o chamado não está ao alcance ou a
 * sugestão já foi decidida.
 */
export async function enviarSugestao(
  o: { poolApp: pg.Pool; arquivos: ServicosDosAnexos | null; urlPublica?: string | null },
  c: pg.PoolClient,
  empresaId: string,
  olham: QuemOlhaChamados[],
  pessoaId: string,
  chamadoId: string,
  sugestaoId: string,
  textoNovo?: string,
): Promise<{ chamado: Chamado; mensagemId: string | null; editada: boolean } | null> {
  if (naoAlcanca(olham)) return null;
  const chamado = await buscarChamado(c, olham, chamadoId, true);
  if (!chamado) return null;
  const s = await c.query<{ canal: CanalDaResposta; conversa_id: string | null; texto: string }>(
    `select canal, conversa_id, texto from sugestoes_do_chamado
      where id = $1 and chamado_id = $2 and empresa_id = empresa_ativa() and situacao = 'pendente' for update`,
    [sugestaoId, chamadoId],
  );
  const sugestao = s.rows[0];
  if (!sugestao) throw new RecusaDoAtendimento("Essa sugestão já foi enviada ou descartada.");
  const texto = (textoNovo ?? sugestao.texto).trim();
  if (!texto) throw new RecusaDoAtendimento("Escreva o texto da resposta.");
  const editada = texto !== sugestao.texto.trim();
  const autor = { pessoaId, agenteId: null };
  let mandada: RespostaMandada | null = null;
  const feito = await escreverNoChamado(
    c,
    olham,
    autor,
    chamadoId,
    { tipo: "resposta", texto },
    async (ch) => {
      mandada = await mandarResposta(o, c, empresaId, autor, ch, {
        canal: sugestao.canal,
        ...(sugestao.conversa_id ? { conversaId: sugestao.conversa_id } : {}),
        texto,
      });
      return { ...mandada.detalhes, sugestaoId };
    },
  );
  if (!feito) return null;
  await c.query(
    `update sugestoes_do_chamado set situacao = $2, decidida_por = $3, decidida_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [sugestaoId, editada ? "editada" : "enviada", pessoaId],
  );
  return { chamado: feito, mensagemId: (mandada as RespostaMandada | null)?.mensagemId ?? null, editada };
}

/** A pessoa descarta a sugestão. Falso quando ela já foi decidida ou o chamado não está ao alcance. */
export async function descartarSugestao(
  c: pg.PoolClient,
  olham: QuemOlhaChamados[],
  pessoaId: string,
  chamadoId: string,
  sugestaoId: string,
): Promise<boolean> {
  if (naoAlcanca(olham)) return false;
  if (!(await buscarChamado(c, olham, chamadoId))) return false;
  const r = await c.query(
    `update sugestoes_do_chamado set situacao = 'descartada', decidida_por = $3, decidida_em = now()
      where id = $1 and chamado_id = $2 and empresa_id = empresa_ativa() and situacao = 'pendente'`,
    [sugestaoId, chamadoId, pessoaId],
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * A trava do "resolvido" (M11-05): o agente só resolve ou fecha o chamado quando a última coisa dita entre a equipe e
 * o cliente foi do cliente, depois de uma resposta (a confirmação ao "isso resolveu?"). Sem isso, fica com uma pessoa.
 */
export async function clienteRespondeuPorUltimo(c: pg.PoolClient, chamadoId: string): Promise<boolean> {
  const r = await c.query<{ ok: boolean }>(
    `with ultima as (
       select tipo, criado_em, id from acontecimentos_de_chamado
        where empresa_id = empresa_ativa() and chamado_id = $1 and tipo in ('resposta', 'mensagem_do_cliente')
        order by criado_em desc, id desc limit 1)
     select u.tipo = 'mensagem_do_cliente' and exists (
              select 1 from acontecimentos_de_chamado e
               where e.empresa_id = empresa_ativa() and e.chamado_id = $1 and e.tipo = 'resposta'
                 and (e.criado_em, e.id) < (u.criado_em, u.id)) as ok
       from ultima u`,
    [chamadoId],
  );
  return r.rows[0]?.ok === true;
}

export const RECUSA_DO_RESOLVIDO =
  "Só marque o chamado como resolvido depois que o cliente confirmar: pergunte a ele se isso resolveu e espere a resposta. Sem a confirmação, o chamado fica com uma pessoa.";
