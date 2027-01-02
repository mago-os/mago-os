/**
 * Regras por ação e aprovações (M4-03, decisão 0025). Cada função roda na transação de quem chamou (o banco já
 * isola a empresa).
 *
 * - O modo de uma ação vem do ajuste do administrador (regras_de_agente) ou do padrão do catálogo para o tipo do agente.
 * - "executa_nas_dele": executa nas tarefas de que o agente é responsável ou que pegou (e nas subtarefas delas); nas
 *   outras, pede aprovação.
 * - Pedido de aprovação: guarda os parâmetros exatos, um resumo montado aqui (não é texto do agente) e o resumo
 *   SHA-256 dos parâmetros, que quem aprova manda de volta.
 */
import { createHash } from "node:crypto";
import {
  type Aprovacao,
  CATALOGO_DE_ACOES,
  type CanalDoArquivoRecebido,
  HORAS_PARA_VENCER,
  MINUTOS_PARA_CONFIRMAR_NA_CONVERSA,
  type ModoDeAcao,
  maisRestrito,
  modoDepoisDeTextoDeOutros,
  PELO_CANAL_DO_ARQUIVO,
  padraoDaAcao,
  type RegraDeAgente,
  type SituacaoDaAprovacao,
  sempreComAprovacao,
} from "@mago-os/contratos";
import type pg from "pg";
import { criarAviso } from "../avisos/index.ts";
import { FORMATO_UUID } from "../comum.ts";

export type TipoDoAgente = "interno" | "externo";

/** O modo da ação para o agente: o ajuste, se houver, ou o padrão. Ação fora do catálogo: bloqueada. */
export async function modoDaAcao(
  c: pg.PoolClient,
  agente: { id: string; tipo: TipoDoAgente },
  acao: string,
): Promise<ModoDeAcao> {
  const padrao = padraoDaAcao(acao, agente.tipo);
  if (!padrao) return "bloqueado";
  const r = await c.query<{ modo: ModoDeAcao | null }>(
    "select modo from regras_de_agente where agente_id = $1 and acao = $2 and empresa_id = empresa_ativa()",
    [agente.id, acao],
  );
  return r.rows[0]?.modo ?? padrao;
}

/** A tarefa é do agente: ele é o responsável ou pegou, ou é subtarefa de uma assim. */
export async function tarefaEhDoAgente(
  c: pg.PoolClient,
  agenteId: string,
  tarefaId: string,
): Promise<boolean> {
  if (!FORMATO_UUID.test(tarefaId)) return false;
  const r = await c.query(
    `select 1 from tarefas t left join tarefas m on m.id = t.tarefa_mae_id and m.empresa_id = t.empresa_id
      where t.id = $2 and t.empresa_id = empresa_ativa()
        and ($1 in (t.responsavel_agente_id, t.travada_por_agente_id)
             or $1 in (m.responsavel_agente_id, m.travada_por_agente_id))`,
    [agenteId, tarefaId],
  );
  return (r.rowCount ?? 0) > 0;
}

/** aprovacao_por_texto: a regra deixava executar, mas a execução leu texto de outros antes (M4-04). */
export type Avaliacao = "executa" | "aprovacao" | "aprovacao_por_texto" | "bloqueado";

/** O que fazer com uma chamada de ferramenta, pela regra (a permissão de quem pediu é conferida depois, na ação). */
export async function avaliarAcao(
  c: pg.PoolClient,
  agente: { id: string; tipo: TipoDoAgente },
  acao: string,
  entrada: Record<string, unknown>,
  opcoes: { textoDeOutros?: boolean } = {},
): Promise<Avaliacao> {
  const modo = await modoDaAcao(c, agente, acao);
  if (modo === "bloqueado") return "bloqueado";
  if (modo === "pede_aprovacao") return "aprovacao";
  // M13-06: o que sempre pede aprovação (o e-mail a um destinatário novo) não executa sozinho, nem liberado.
  if (sempreComAprovacao(acao)) return "aprovacao";
  // executa_nas_dele: sem tarefa na entrada (ex.: criar), executa; com tarefa, só se for do agente.
  const tarefaId = typeof entrada.tarefaId === "string" ? entrada.tarefaId : null;
  if (modo === "executa_nas_dele" && tarefaId && !(await tarefaEhDoAgente(c, agente.id, tarefaId)))
    return "aprovacao";
  // A regra deixaria executar: depois de texto de outros, o que muda dados pede aprovação (M4-04).
  if (opcoes.textoDeOutros && modoDepoisDeTextoDeOutros(acao, modo) === "pede_aprovacao")
    return "aprovacao_por_texto";
  return "executa";
}

/** As regras do agente, como a tela mostra (só as ações que existem para o tipo dele). */
export async function listarRegras(
  c: pg.PoolClient,
  agente: { id: string; tipo: TipoDoAgente },
): Promise<RegraDeAgente[]> {
  const r = await c.query<{ acao: string; modo: ModoDeAcao | null; aprovadas_sem_edicao: number }>(
    "select acao, modo, aprovadas_sem_edicao from regras_de_agente where agente_id = $1 and empresa_id = empresa_ativa()",
    [agente.id],
  );
  const ajustes = new Map(r.rows.map((l) => [l.acao, l]));
  return CATALOGO_DE_ACOES.flatMap((a) => {
    const padrao = agente.tipo === "interno" ? a.padraoInterno : a.padraoExterno;
    if (!padrao) return [];
    const ajuste = ajustes.get(a.acao);
    return [
      {
        acao: a.acao,
        nome: a.nome,
        area: a.area,
        mudaDados: a.mudaDados,
        modo: ajuste?.modo ?? padrao,
        padrao,
        ajustada: ajuste?.modo != null,
        aprovadasSemEdicao: ajuste?.aprovadas_sem_edicao ?? 0,
      },
    ];
  });
}

/**
 * Muda as regras. O administrador muda qualquer uma; o responsável do agente só deixa mais restrito do que está.
 * Ação que não muda dados nunca pede aprovação (só executa ou bloqueado). Devolve as mudanças feitas, ou o problema.
 */
export async function mudarRegras(
  c: pg.PoolClient,
  agente: { id: string; tipo: TipoDoAgente },
  mudancas: { acao: string; modo: ModoDeAcao | null }[],
  quem: { pessoaId: string; administrador: boolean },
): Promise<{ problema: string } | { mudou: { acao: string; de: ModoDeAcao; para: ModoDeAcao }[] }> {
  if (new Set(mudancas.map((m) => m.acao)).size !== mudancas.length)
    return { problema: "A mesma ação apareceu mais de uma vez no pedido." };
  const atuais = new Map((await listarRegras(c, agente)).map((r) => [r.acao, r]));
  const mudou: { acao: string; de: ModoDeAcao; para: ModoDeAcao }[] = [];
  for (const m of mudancas) {
    const atual = atuais.get(m.acao);
    if (!atual) return { problema: `A ação ${m.acao} não existe para este agente.` };
    const para = m.modo ?? atual.padrao;
    if (!atual.mudaDados && (para === "pede_aprovacao" || para === "executa_nas_dele"))
      return { problema: `${atual.nome} só lê: fica em executa ou bloqueado.` };
    if (sempreComAprovacao(m.acao) && para !== "pede_aprovacao" && para !== "bloqueado")
      return { problema: `${atual.nome} sempre pede aprovação: fica em pede aprovação ou bloqueado.` };
    if (!quem.administrador && !maisRestrito(atual.modo, para))
      return { problema: "O responsável pelo agente só pode deixar as regras mais restritas." };
    if (para === atual.modo) continue;
    await c.query(
      `insert into regras_de_agente (empresa_id, agente_id, acao, modo, mudada_por, mudada_em)
       values (empresa_ativa(), $1, $2, $3, $4, now())
       on conflict (agente_id, acao) do update set modo = excluded.modo, mudada_por = excluded.mudada_por,
          mudada_em = excluded.mudada_em, aprovadas_sem_edicao = 0`,
      [agente.id, m.acao, m.modo, quem.pessoaId],
    );
    mudou.push({ acao: m.acao, de: atual.modo, para });
  }
  return { mudou };
}

/** JSON com as chaves em ordem: o mesmo objeto dá sempre o mesmo texto (e o mesmo resumo SHA-256). */
export function jsonCanonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(jsonCanonico).join(",")}]`;
  if (valor && typeof valor === "object")
    return `{${Object.keys(valor)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${jsonCanonico((valor as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(valor ?? null);
}

export function conferenciaDe(parametros: Record<string, unknown>): string {
  return createHash("sha256").update(jsonCanonico(parametros)).digest("hex");
}

/** Valor em centavos na moeda (R$ 1.234,56), com espaço comum. */
const emDinheiro = (centavos: number, moeda: string) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: moeda }).replace(/\s/g, " ");

/** O resumo do pedido, montado pelo núcleo a partir dos dados (não do texto do agente). */
export async function resumoDaAcao(
  c: pg.PoolClient,
  acao: string,
  p: Record<string, unknown>,
): Promise<string> {
  const nomeDaAcao = CATALOGO_DE_ACOES.find((a) => a.acao === acao)?.nome ?? acao;
  const titulo = async (id: unknown) => {
    if (typeof id !== "string" || !FORMATO_UUID.test(id)) return null;
    const r = await c.query<{ titulo: string }>(
      "select titulo from tarefas where id = $1 and empresa_id = empresa_ativa()",
      [id],
    );
    return r.rows[0]?.titulo ?? null;
  };
  const nome = async (resp: unknown) => {
    const r = resp as { tipo?: string; pessoaId?: string; agenteId?: string } | null;
    const id = r?.tipo === "pessoa" ? r.pessoaId : r?.agenteId;
    if (!id || !FORMATO_UUID.test(id)) return "alguém";
    const q = await c.query<{ nome: string }>(
      `select nome from pessoas where id = $1
       union all select nome from agentes where id = $1 and empresa_id = empresa_ativa() limit 1`,
      [id],
    );
    return q.rows[0]?.nome ?? "alguém";
  };
  const t = await titulo(p.tarefaId);
  const naTarefa = t ? ` “${t.slice(0, 120)}”` : "";
  let frase: string;
  if (acao === "atribuir") frase = `Atribuir${naTarefa} a ${await nome(p.responsavel)}`;
  else if (acao === "mudar_prazo") {
    const partes: string[] = [];
    if (p.prazo !== undefined) {
      const prazo = p.prazo as { dia?: string; hora?: string | null } | null;
      partes.push(
        prazo?.dia ? `prazo para ${prazo.dia}${prazo.hora ? ` ${prazo.hora}` : ""}` : "tirar o prazo",
      );
    }
    if (p.prioridade !== undefined)
      partes.push(p.prioridade ? `prioridade ${String(p.prioridade)}` : "tirar a prioridade");
    frase = `Mudar${naTarefa}: ${partes.join(" e ")}`;
  } else if (acao === "mudar_status") frase = `Mudar o status de${naTarefa} para ${String(p.status)}`;
  else if (acao === "anexar_arquivo") {
    const id = typeof p.arquivoId === "string" && FORMATO_UUID.test(p.arquivoId) ? p.arquivoId : null;
    const a = id
      ? await c.query<{ nome: string; canal: CanalDoArquivoRecebido }>(
          "select nome, canal from arquivos_recebidos where id = $1 and empresa_id = empresa_ativa()",
          [id],
        )
      : null;
    const arquivo = a?.rows[0];
    frase = `Anexar “${(arquivo?.nome ?? "um arquivo").slice(0, 100)}”${arquivo ? `, mandado ${PELO_CANAL_DO_ARQUIVO[arquivo.canal]},` : ""} em${naTarefa || " uma tarefa"}`;
  } else if (acao === "criar_evento") {
    const inicio = p.inicio as { dia?: string; hora?: string | null } | undefined;
    const n = Array.isArray(p.participantes) ? p.participantes.length : 0;
    frase = `Marcar “${String(p.titulo).slice(0, 100)}” em ${inicio?.dia ?? "?"}${inicio?.hora ? ` às ${inicio.hora}` : ""}${n > 0 ? `, com ${n} convidado(s)` : ""}`;
  } else if (acao === "criar_rotina") {
    const gatilho = p.gatilho as { horas?: string[] } | undefined;
    const horas = gatilho?.horas?.slice(0, 3).join(", ");
    frase = `Criar a rotina “${String(p.nome).slice(0, 100)}”${horas ? ` (às ${horas})` : ""}, que nasce desligada`;
  } else if (acao === "ligar_rotina" || acao === "parar_rotina") {
    const id = typeof p.rotinaId === "string" && FORMATO_UUID.test(p.rotinaId) ? p.rotinaId : null;
    const r = id
      ? await c.query<{ nome: string }>(
          "select nome from rotinas where id = $1 and empresa_id = empresa_ativa()",
          [id],
        )
      : null;
    frase = `${acao === "ligar_rotina" ? "Ligar" : "Desligar"} a rotina “${(r?.rows[0]?.nome ?? "?").slice(0, 120)}”`;
  } else if (acao === "escrever_email") {
    // M13-06: os destinatários, o assunto e o começo do texto exatos que a pessoa aprova.
    const lista = (x: unknown) =>
      Array.isArray(x) ? x.filter((e): e is string => typeof e === "string").slice(0, 10) : [];
    const para = lista(p.para);
    const cc = lista(p.cc);
    frase = `Mandar um e-mail novo a ${para.join(", ").slice(0, 200) || "?"}${cc.length > 0 ? `, com cópia a ${cc.join(", ").slice(0, 160)}` : ""}, com o assunto “${String(p.assunto ?? "").slice(0, 120)}”: “${String(p.texto ?? "").slice(0, 160)}”`;
  } else if (
    acao === "mandar_mensagem_ao_contato" ||
    acao === "escrever_nota_na_conversa" ||
    acao === "atribuir_conversa" ||
    acao === "resolver_conversa" ||
    acao === "enviar_midia"
  ) {
    // Conversas (M8-11): o contato da conversa e, no que tem texto, o texto exato que a pessoa vai aprovar.
    const id = typeof p.conversaId === "string" && FORMATO_UUID.test(p.conversaId) ? p.conversaId : null;
    const cv = id
      ? await c.query<{ nome: string }>(
          `select ct.nome from conversas_com_contatos cv join contatos ct on ct.id = cv.contato_id
            and ct.empresa_id = cv.empresa_id where cv.id = $1 and cv.empresa_id = empresa_ativa()`,
          [id],
        )
      : null;
    const contato = `“${(cv?.rows[0]?.nome ?? "?").slice(0, 80)}”`;
    const texto = typeof p.texto === "string" ? `: “${p.texto.slice(0, 160)}”` : "";
    if (acao === "mandar_mensagem_ao_contato") frase = `Mandar a ${contato}${texto}`;
    else if (acao === "enviar_midia") {
      // Mídia comercial (M9-05): o contato, o nome da mídia e a legenda exata.
      const mid = typeof p.midiaId === "string" && FORMATO_UUID.test(p.midiaId) ? p.midiaId : null;
      const m = mid
        ? await c.query<{ nome: string }>(
            "select nome from midias_comerciais where id = $1 and empresa_id = empresa_ativa()",
            [mid],
          )
        : null;
      const legenda =
        typeof p.legenda === "string" && p.legenda.trim()
          ? `, com a legenda “${p.legenda.slice(0, 140)}”`
          : "";
      frase = `Mandar a mídia “${(m?.rows[0]?.nome ?? "?").slice(0, 80)}” a ${contato}${legenda}`;
    } else if (acao === "escrever_nota_na_conversa") frase = `Nota na conversa com ${contato}${texto}`;
    else if (acao === "atribuir_conversa")
      frase = `Passar a conversa com ${contato} para ${await nome({ tipo: "pessoa", pessoaId: p.pessoaId })}`;
    else frase = `Resolver a conversa com ${contato}`;
  } else if (acao === "criar_cobranca") {
    // M10-05: o lançamento, o contato que vai ser cobrado, a forma e o vencimento.
    const id =
      typeof p.lancamentoId === "string" && FORMATO_UUID.test(p.lancamentoId) ? p.lancamentoId : null;
    const l = id
      ? await c.query<{ descricao: string; contato: string | null }>(
          `select l.descricao, ct.nome as contato from lancamentos_financeiros l
             left join contatos ct on ct.empresa_id = l.empresa_id and ct.id = l.contato_id
            where l.id = $1 and l.empresa_id = empresa_ativa()`,
          [id],
        )
      : null;
    const formas: Record<string, string> = {
      boleto: "boleto",
      pix: "Pix",
      cartao: "cartão",
      o_cliente_escolhe: "a forma que o cliente escolher",
    };
    const linha = l?.rows[0];
    const venc =
      typeof p.vencimento === "string"
        ? `, com vencimento em ${p.vencimento.split("-").reverse().join("/")}`
        : "";
    frase = `Gerar no Asaas a cobrança de “${(linha?.descricao ?? "?").slice(0, 100)}”${linha?.contato ? ` para “${linha.contato.slice(0, 80)}”` : ""} por ${formas[String(p.forma)] ?? "?"}${venc}`;
  } else if (acao === "escrever_na_base") {
    // M9-14: o título e o começo do texto exato que vai valer para os agentes.
    const id = typeof p.documentoId === "string" && FORMATO_UUID.test(p.documentoId) ? p.documentoId : null;
    const d = id
      ? await c.query<{ titulo: string }>(
          "select titulo from documentos_de_conhecimento where id = $1 and empresa_id = empresa_ativa()",
          [id],
        )
      : null;
    const texto = typeof p.texto === "string" ? `: “${p.texto.slice(0, 160)}”` : "";
    frase = id
      ? `Trocar o texto de “${(d?.rows[0]?.titulo ?? "?").slice(0, 80)}” na base de conhecimento${texto}`
      : `Criar “${String(p.titulo).slice(0, 80)}” na base de conhecimento${texto}`;
  } else if (acao === "enviar_proposta") {
    // M9-08: o número, o valor e o contato da proposta que vai sair.
    const id = typeof p.propostaId === "string" && FORMATO_UUID.test(p.propostaId) ? p.propostaId : null;
    const r = id
      ? await c.query<{
          numero: number;
          versao: number;
          titulo: string;
          valor: string;
          moeda: string;
          nome: string;
        }>(
          `select p.numero, p.versao, p.titulo, p.valor_centavos as valor, p.moeda, k.nome
             from propostas p join negocios n on n.id = p.negocio_id and n.empresa_id = p.empresa_id
             join contatos k on k.id = n.contato_id and k.empresa_id = n.empresa_id
            where p.id = $1 and p.empresa_id = empresa_ativa()`,
          [id],
        )
      : null;
    const l = r?.rows[0];
    frase = l
      ? `Mandar a proposta Nº ${l.numero} (versão ${l.versao}, “${l.titulo.slice(0, 80)}”, ${(Number(l.valor) / 100).toLocaleString("pt-BR", { style: "currency", currency: l.moeda }).replace(/\s/g, " ")}) a “${l.nome.slice(0, 80)}”`
      : nomeDaAcao;
  } else if (acao === "colocar_na_cadencia") {
    // M9-09: o negócio, o contato e a cadência em que ele vai entrar.
    const negocioId = typeof p.negocioId === "string" && FORMATO_UUID.test(p.negocioId) ? p.negocioId : null;
    const cadenciaId =
      typeof p.cadenciaId === "string" && FORMATO_UUID.test(p.cadenciaId) ? p.cadenciaId : null;
    const r =
      negocioId && cadenciaId
        ? await c.query<{ titulo: string; contato: string; cadencia: string }>(
            `select n.titulo, k.nome as contato, (select nome from cadencias where id = $2 and empresa_id = empresa_ativa()) as cadencia
               from negocios n join contatos k on k.id = n.contato_id and k.empresa_id = n.empresa_id
              where n.id = $1 and n.empresa_id = empresa_ativa()`,
            [negocioId, cadenciaId],
          )
        : null;
    const l = r?.rows[0];
    frase = l
      ? `Colocar o negócio “${l.titulo.slice(0, 80)}” (${l.contato.slice(0, 60)}) na cadência “${(l.cadencia ?? "?").slice(0, 80)}”: as mensagens saem sozinhas para o contato`
      : nomeDaAcao;
  } else if (acao === "decidir_reembolso") {
    // M10-12: quem pediu o reembolso, o que foi pago e o valor.
    const id = typeof p.reembolsoId === "string" && FORMATO_UUID.test(p.reembolsoId) ? p.reembolsoId : null;
    const r = id
      ? await c.query<{ descricao: string; valor_centavos: string; moeda: string; nome: string | null }>(
          `select r.descricao, r.valor_centavos, r.moeda, pe.nome from reembolsos r
             left join pessoas pe on pe.id = r.pessoa_id
            where r.id = $1 and r.empresa_id = empresa_ativa()`,
          [id],
        )
      : null;
    const x = r?.rows[0];
    frase = x
      ? `${p.decisao === "recusar" ? "Recusar" : "Aprovar"} o reembolso de ${(x.nome ?? "uma pessoa").slice(0, 60)}: “${x.descricao.slice(0, 80)}”, ${emDinheiro(Number(x.valor_centavos), x.moeda)}`
      : nomeDaAcao;
  } else if (acao === "dar_baixa") {
    // M10-12: o lançamento, o dia e o valor pago (sem ele, o que falta).
    const id =
      typeof p.lancamentoId === "string" && FORMATO_UUID.test(p.lancamentoId) ? p.lancamentoId : null;
    const r = id
      ? await c.query<{ descricao: string; tipo: string; moeda: string; falta: string }>(
          `select l.descricao, l.tipo, l.moeda,
                  l.valor_centavos - coalesce((select sum(b.valor_pago_centavos - b.juros_centavos - b.multa_centavos
                                                          + b.desconto_centavos)
                                                 from baixas_financeiras b
                                                where b.empresa_id = l.empresa_id and b.lancamento_id = l.id
                                                  and b.estornada_em is null), 0) as falta
             from lancamentos_financeiros l where l.id = $1 and l.empresa_id = empresa_ativa()`,
          [id],
        )
      : null;
    const x = r?.rows[0];
    const valor =
      typeof p.valorPagoCentavos === "number"
        ? p.valorPagoCentavos
        : x
          ? Number(x.falta) +
            Number(p.jurosCentavos ?? 0) +
            Number(p.multaCentavos ?? 0) -
            Number(p.descontoCentavos ?? 0)
          : null;
    const dia = typeof p.pagoEm === "string" ? p.pagoEm.split("-").reverse().join("/") : "?";
    frase = x
      ? `Dar baixa em “${x.descricao.slice(0, 80)}”: ${x.tipo === "receita" ? "recebido" : "pago"} em ${dia}${valor !== null ? `, ${emDinheiro(valor, x.moeda)}` : ""} (só registra, não envia dinheiro)`
      : nomeDaAcao;
  } else if (acao === "oferecer_desconto")
    // M9-07: o resumo completo (contato e valores) vem pronto do núcleo; este é o do pedido editado.
    frase = `Desconto de ${Number(p.descontoPorcento).toLocaleString("pt-BR")}% no negócio do cliente da conversa`;
  else if (acao === "criar_tarefa" || acao === "criar_subtarefa")
    frase = `${nomeDaAcao}: “${String(p.titulo).slice(0, 120)}”`;
  else frase = `${nomeDaAcao}${naTarefa}`;
  return frase.slice(0, 300);
}

interface LinhaDaAprovacao {
  id: string;
  empresa_id: string;
  agente_id: string;
  execucao_id: string | null;
  pedido_por: string;
  acao: string;
  tarefa_id: string | null;
  parametros: Record<string, unknown>;
  resumo: string;
  motivo: string | null;
  conferencia: string;
  situacao: SituacaoDaAprovacao;
  decidida_por: string | null;
  decidida_em: Date | null;
  observacao: string | null;
  editada: boolean;
  por_texto_de_outros: boolean;
  criada_em: Date;
  vence_em: Date;
  conversa_id: string | null;
  na_conversa_ate: Date | null;
}

function paraAprovacao(l: LinhaDaAprovacao): Aprovacao {
  return {
    id: l.id,
    empresaId: l.empresa_id,
    agenteId: l.agente_id,
    execucaoId: l.execucao_id,
    pedidoPor: l.pedido_por,
    acao: l.acao,
    tarefaId: l.tarefa_id,
    parametros: l.parametros,
    resumo: l.resumo,
    motivo: l.motivo,
    conferencia: l.conferencia,
    situacao: l.situacao,
    decididaPor: l.decidida_por,
    decididaEm: l.decidida_em?.toISOString() ?? null,
    observacao: l.observacao,
    editada: l.editada,
    porTextoDeOutros: l.por_texto_de_outros,
    criadaEm: l.criada_em.toISOString(),
    venceEm: l.vence_em.toISOString(),
    conversaId: l.conversa_id,
    naConversaAte: l.na_conversa_ate?.toISOString() ?? null,
  };
}

const COLUNAS_DA_APROVACAO = `id, empresa_id, agente_id, execucao_id, pedido_por, acao, tarefa_id, parametros, resumo,
  motivo, conferencia, situacao, decidida_por, decidida_em, observacao, editada, por_texto_de_outros, criada_em,
  vence_em, conversa_id, na_conversa_ate`;

/** Grava o pedido e avisa quem pediu e o responsável pelo agente (no sino e no celular). */
export async function criarAprovacao(
  c: pg.PoolClient,
  d: {
    agenteId: string;
    execucaoId: string | null;
    pedidoPor: string;
    acao: string;
    parametros: Record<string, unknown>;
    motivo: string | null;
    /** Saiu porque o agente leu texto de outros (a regra dizia executa; M4-04). */
    porTextoDeOutros?: boolean;
    /** O resumo já montado pelo núcleo, quando ele precisa de dados fora dos parâmetros (o desconto, M9-07). */
    resumo?: string;
    /**
     * Decisão 0146: quem pediu está nesta conversa com o agente. O pedido espera a confirmação nela, sem aviso, por
     * MINUTOS_PARA_CONFIRMAR_NA_CONVERSA; depois vira pedido comum (soltarDaConversa).
     */
    naConversa?: string | null;
  },
): Promise<Aprovacao> {
  const tarefaId =
    typeof d.parametros.tarefaId === "string" && FORMATO_UUID.test(d.parametros.tarefaId)
      ? d.parametros.tarefaId
      : null;
  const existe = tarefaId
    ? ((await c.query("select 1 from tarefas where id = $1 and empresa_id = empresa_ativa()", [tarefaId]))
        .rowCount ?? 0) > 0
    : false;
  const r = await c.query<LinhaDaAprovacao>(
    `insert into aprovacoes (empresa_id, agente_id, execucao_id, pedido_por, acao, tarefa_id, parametros, resumo,
       motivo, conferencia, vence_em, por_texto_de_outros, conversa_id, na_conversa_ate)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, now() + make_interval(hours => $10), $11,
       $12::uuid, case when $12::uuid is null then null else now() + make_interval(mins => $13) end)
     returning ${COLUNAS_DA_APROVACAO}`,
    [
      d.agenteId,
      d.execucaoId,
      d.pedidoPor,
      d.acao,
      existe ? tarefaId : null,
      JSON.stringify(d.parametros),
      d.resumo?.slice(0, 300) ?? (await resumoDaAcao(c, d.acao, d.parametros)),
      d.motivo?.trim().slice(0, 1000) || null,
      conferenciaDe(d.parametros),
      HORAS_PARA_VENCER,
      d.porTextoDeOutros ?? false,
      d.naConversa ?? null,
      MINUTOS_PARA_CONFIRMAR_NA_CONVERSA,
    ],
  );
  const aprovacao = paraAprovacao(r.rows[0] as LinhaDaAprovacao);
  // Na conversa (decisão 0146), o aviso só sai se a pessoa não confirmar a tempo.
  if (!aprovacao.naConversaAte) await avisarDoPedido(c, aprovacao);
  return aprovacao;
}

/** O aviso de pedido novo, para quem pediu e para o responsável pelo agente (no sino e no celular). */
async function avisarDoPedido(c: pg.PoolClient, aprovacao: Aprovacao): Promise<void> {
  const agente = await c.query<{ nome: string; responsavel_id: string }>(
    "select nome, responsavel_id from agentes where id = $1 and empresa_id = empresa_ativa()",
    [aprovacao.agenteId],
  );
  const a = agente.rows[0];
  for (const pessoaId of new Set(
    [aprovacao.pedidoPor, a?.responsavel_id].filter((x): x is string => Boolean(x)),
  ))
    await criarAviso(c, {
      pessoaId,
      tipo: "aprovacao_pedida",
      texto: `${a?.nome ?? "Um agente"} pede aprovação: ${aprovacao.resumo}`,
      link: `/aprovacoes/${aprovacao.id}`,
    });
}

/**
 * Decisão 0146: a confirmação na conversa passou do prazo sem resposta. Ela vira pedido comum: sai da conversa e
 * os avisos saem agora. Devolve falso se o pedido já não esperava na conversa.
 */
export async function soltarDaConversa(c: pg.PoolClient, aprovacaoId: string): Promise<boolean> {
  const r = await c.query<LinhaDaAprovacao>(
    `update aprovacoes set na_conversa_ate = null
      where id = $1 and empresa_id = empresa_ativa() and situacao = 'pendente' and na_conversa_ate is not null
      returning ${COLUNAS_DA_APROVACAO}`,
    [aprovacaoId],
  );
  const l = r.rows[0];
  if (!l) return false;
  await avisarDoPedido(c, paraAprovacao(l));
  return true;
}

/** Decisão 0146: o que espera a confirmação de quem pediu nesta conversa (o vencido vira pedido comum antes). */
export async function pedidosNaConversa(
  c: pg.PoolClient,
  conversaId: string,
  pessoaId: string,
): Promise<{ id: string; resumo: string; conferencia: string; naConversaAte: string }[]> {
  const vencidos = await c.query<{ id: string }>(
    `select id from aprovacoes where conversa_id = $1 and empresa_id = empresa_ativa() and situacao = 'pendente'
        and na_conversa_ate is not null and na_conversa_ate <= now()`,
    [conversaId],
  );
  for (const v of vencidos.rows) await soltarDaConversa(c, v.id);
  const r = await c.query<{ id: string; resumo: string; conferencia: string; na_conversa_ate: Date }>(
    `select id, resumo, conferencia, na_conversa_ate from aprovacoes
      where conversa_id = $1 and empresa_id = empresa_ativa() and pedido_por = $2 and situacao = 'pendente'
        and na_conversa_ate > now()
      order by criada_em`,
    [conversaId, pessoaId],
  );
  return r.rows.map((l) => ({
    id: l.id,
    resumo: l.resumo,
    conferencia: l.conferencia,
    naConversaAte: l.na_conversa_ate.toISOString(),
  }));
}

export async function buscarAprovacao(
  c: pg.PoolClient,
  id: string,
  paraMudar = false,
): Promise<Aprovacao | null> {
  if (!FORMATO_UUID.test(id)) return null;
  const r = await c.query<LinhaDaAprovacao>(
    `select ${COLUNAS_DA_APROVACAO} from aprovacoes where id = $1 and empresa_id = empresa_ativa()
      ${paraMudar ? "for update" : ""}`,
    [id],
  );
  return r.rows[0] ? paraAprovacao(r.rows[0]) : null;
}

/** Quem pode decidir: quem pediu, o responsável pelo agente e os administradores. */
export async function podeDecidir(
  c: pg.PoolClient,
  aprovacao: Aprovacao,
  pessoaId: string,
  administrador: boolean,
): Promise<boolean> {
  if (administrador || aprovacao.pedidoPor === pessoaId) return true;
  const r = await c.query(
    "select 1 from agentes where id = $1 and empresa_id = empresa_ativa() and responsavel_id = $2",
    [aprovacao.agenteId, pessoaId],
  );
  return (r.rowCount ?? 0) > 0;
}

/** Os pedidos que a pessoa pode decidir (pendentes) e os recentes dela, mais novos primeiro. */
export async function listarAprovacoes(
  c: pg.PoolClient,
  pessoaId: string,
  administrador: boolean,
  situacao: SituacaoDaAprovacao | null,
): Promise<(Aprovacao & { agenteNome: string })[]> {
  const r = await c.query<LinhaDaAprovacao & { agente_nome: string }>(
    `select ${COLUNAS_DA_APROVACAO.split(",")
      .map((x) => `a.${x.trim()}`)
      .join(", ")}, g.nome as agente_nome
       from aprovacoes a join agentes g on g.id = a.agente_id and g.empresa_id = a.empresa_id
      where a.empresa_id = empresa_ativa() and ($3::text is null or a.situacao = $3)
        and ($2::boolean or a.pedido_por = $1 or g.responsavel_id = $1)
      order by (a.situacao = 'pendente') desc, a.criada_em desc limit 100`,
    [pessoaId, administrador, situacao],
  );
  return r.rows.map((l) => ({ ...paraAprovacao(l), agenteNome: l.agente_nome }));
}

/**
 * Recusa ou vence um pedido pendente. Devolve null se ele já não estava pendente (outra pessoa decidiu antes, ou
 * venceu): quem chamou não deve avisar nada.
 */
export async function registrarDecisao(
  c: pg.PoolClient,
  aprovacao: Aprovacao,
  d: { situacao: "recusada" | "vencida"; decididaPor: string | null; observacao: string | null },
): Promise<Aprovacao | null> {
  const r = await c.query<LinhaDaAprovacao>(
    `update aprovacoes set situacao = $2, decidida_por = $3, decidida_em = now(), observacao = $4
      where id = $1 and empresa_id = empresa_ativa() and situacao = 'pendente'
      returning ${COLUNAS_DA_APROVACAO}`,
    [aprovacao.id, d.situacao, d.decididaPor, d.observacao?.slice(0, 1000) ?? null],
  );
  if (!r.rows[0]) return null;
  if (d.situacao === "recusada") await contarAprovacao(c, aprovacao, false);
  return paraAprovacao(r.rows[0]);
}

/**
 * Aprovar, passo 1: marca o pedido como aprovado antes de executar, numa troca atômica de "pendente". Só uma
 * aprovação ganha (dois cliques ao mesmo tempo, ou a verificação do vencimento, não fazem a ação duas vezes).
 * Devolve null se o pedido já não estava pendente ou venceu.
 */
export async function reservarAprovacao(
  c: pg.PoolClient,
  aprovacao: Aprovacao,
  d: { decididaPor: string; parametros: Record<string, unknown>; editada: boolean; resumo: string },
): Promise<Aprovacao | null> {
  const r = await c.query<LinhaDaAprovacao>(
    `update aprovacoes set situacao = 'aprovada', decidida_por = $2, decidida_em = now(), parametros = $3::jsonb,
            editada = $4, resumo = $5
      where id = $1 and empresa_id = empresa_ativa() and situacao = 'pendente' and vence_em > now()
      returning ${COLUNAS_DA_APROVACAO}`,
    [aprovacao.id, d.decididaPor, JSON.stringify(d.parametros), d.editada, d.resumo.slice(0, 300)],
  );
  return r.rows[0] ? paraAprovacao(r.rows[0]) : null;
}

/** Aprovar, passo 2: grava o que a ação devolveu, ou o erro (o pedido passa a "falhou"). */
export async function concluirAprovacao(
  c: pg.PoolClient,
  aprovacao: Aprovacao,
  d: { erro: string } | { resultado: unknown },
): Promise<Aprovacao> {
  const resultado = "resultado" in d ? JSON.stringify(d.resultado ?? null) : null;
  const r = await c.query<LinhaDaAprovacao>(
    `update aprovacoes set situacao = $2, observacao = $3, resultado = $4::jsonb
      where id = $1 and empresa_id = empresa_ativa() and situacao = 'aprovada'
      returning ${COLUNAS_DA_APROVACAO}`,
    [
      aprovacao.id,
      "erro" in d ? "falhou" : "aprovada",
      "erro" in d ? d.erro.slice(0, 1000) : null,
      resultado && resultado.length > 50_000 ? JSON.stringify({ grande: true }) : resultado,
    ],
  );
  await contarAprovacao(c, aprovacao, !("erro" in d) && !aprovacao.editada);
  return r.rows[0] ? paraAprovacao(r.rows[0]) : aprovacao;
}

/**
 * Aprovações seguidas sem edição contam para a sugestão de liberar; recusa, edição ou falha zeram. Os pedidos que
 * saíram por texto de outros não mexem no contador (a regra já deixava executar).
 */
async function contarAprovacao(c: pg.PoolClient, aprovacao: Aprovacao, conta: boolean): Promise<void> {
  if (aprovacao.porTextoDeOutros) return;
  await c.query(
    `insert into regras_de_agente (empresa_id, agente_id, acao, aprovadas_sem_edicao)
     values (empresa_ativa(), $1, $2, $3)
     on conflict (agente_id, acao) do update set aprovadas_sem_edicao =
       case when $3 = 1 then regras_de_agente.aprovadas_sem_edicao + 1 else 0 end`,
    [aprovacao.agenteId, aprovacao.acao, conta ? 1 : 0],
  );
}
