/**
 * Os episódios da memória de relacionamento (M12-03, decisão 0122, item 1). A rotina do sistema (a cada minuto) guarda
 * como episódio a conversa resolvida ou parada há 6 horas (só as mensagens depois do episódio anterior dela), o
 * chamado resolvido e o negócio ganho ou perdido. O episódio leva o que o cliente e o nosso lado disseram, com quem
 * disse; as notas internas nunca entram. A conversa curta é guardada, mas não vai para a IA (pergunta D).
 */
import {
  CARACTERES_DO_EPISODIO,
  CARACTERES_MINIMOS_DO_CLIENTE,
  MENSAGENS_MINIMAS_DO_CLIENTE,
  type QuemDisse,
  type TipoDeEpisodio,
} from "@mago-os/contratos";
import type pg from "pg";
import { comEmpresa } from "../empresa.ts";

/** Uma fala do episódio, como fica guardada (não muda depois). */
export interface Fala {
  quem: QuemDisse;
  pessoaId?: string | null;
  agenteId?: string | null;
  nome: string | null;
  texto: string;
  em: string;
}

interface Log {
  error(obj: unknown, msg?: string): void;
}

/** Corta as falas no limite, ficando com as mais novas (a última fala cortada perde o começo). */
export function cortarFalas(falas: Fala[], limite = CARACTERES_DO_EPISODIO): Fala[] {
  const fica: Fala[] = [];
  let usados = 0;
  for (let i = falas.length - 1; i >= 0; i--) {
    const f = falas[i] as Fala;
    if (usados >= limite) break;
    const resta = limite - usados;
    const texto = f.texto.length > resta ? f.texto.slice(f.texto.length - resta) : f.texto;
    fica.unshift({ ...f, texto });
    usados += texto.length;
  }
  return fica;
}

/** Sem acento e em minúsculas, para as marcas abaixo. */
const simples = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * O cliente contou algo sobre ele (ajuste do teste do marco do M12): família, preferência, nome, onde mora, data,
 * gosto. Uma marca barata, sem IA; errar para mais custa uma extração, errar para menos perde o fato.
 */
const DADO_DO_CLIENTE =
  /\b(meu|minha|meus|minhas|prefiro|preferimos|se chama|me chamo|moro|moramos|trabalho|nasci|aniversario|sou|tenho|temos|gosto|gostamos|odeio|alergic[oa]|casad[oa]|filh[oa]s?|esposa|marido|empresa)\b/;

/** O nosso lado prometeu algo com prazo ou retorno (regra 13: o compromisso precisa virar tarefa). */
const PROMESSA_NOSSA =
  /\b(prometo|prometemos|mando|mandamos|envio|enviamos|retorno|retornamos|vou (mandar|enviar|ligar|retornar|verificar|confirmar)|vamos (mandar|enviar|ligar|retornar|verificar|confirmar)|ate (segunda|terca|quarta|quinta|sexta|sabado|domingo|amanha|hoje|o dia))\b/;

/**
 * A conversa é curta demais para ensinar algo (pergunta D): menos de 3 mensagens ou 200 caracteres do cliente, e
 * sem um dado do cliente nem uma promessa nossa. "Oi" e "obrigado" não vão para a IA; "meu filho se chama João" vai.
 */
export function conversaCurta(falas: Fala[]): boolean {
  const doCliente = falas.filter((f) => f.quem === "contato");
  const caracteres = doCliente.reduce((s, f) => s + f.texto.trim().length, 0);
  if (doCliente.length >= MENSAGENS_MINIMAS_DO_CLIENTE && caracteres >= CARACTERES_MINIMOS_DO_CLIENTE)
    return false;
  if (doCliente.some((f) => DADO_DO_CLIENTE.test(simples(f.texto)))) return false;
  if (falas.some((f) => f.quem !== "contato" && PROMESSA_NOSSA.test(simples(f.texto)))) return false;
  return true;
}

const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());

/** Guarda os episódios que faltam (de todas as empresas). Devolve quantos guardou. */
export async function criarEpisodios(poolApp: pg.Pool, log: Log, limite = 50): Promise<number> {
  const r = await poolApp.query<{
    empresa_id: string;
    tipo: TipoDeEpisodio;
    origem_id: string;
    evento_em: Date;
  }>("select * from episodios_a_criar($1)", [limite]);
  let feitos = 0;
  for (const l of r.rows) {
    try {
      const novo = await comEmpresa(poolApp, l.empresa_id, (c) =>
        guardarEpisodio(c, l.tipo, l.origem_id, l.evento_em),
      );
      if (novo) feitos += 1;
    } catch (erro) {
      log.error(
        { erro, tipo: l.tipo, origemId: l.origem_id },
        "Episódio da memória de relacionamento não guardado",
      );
    }
  }
  return feitos;
}

/** Guarda um episódio (na empresa ativa). Devolve o id, ou nulo quando já existia ou não há o que guardar. */
export async function guardarEpisodio(
  c: pg.PoolClient,
  tipo: TipoDeEpisodio,
  origemId: string,
  eventoEm: Date,
): Promise<string | null> {
  const montado =
    tipo === "conversa"
      ? await daConversa(c, origemId)
      : tipo === "chamado"
        ? await doChamado(c, origemId)
        : await doNegocio(c, origemId);
  if (!montado) return null;
  const falas = cortarFalas(montado.falas);
  // Sem nada dito (só mensagens sem texto): o episódio entra como pulado, para a rotina não voltar a ele.
  const pulada = falas.length === 0 || (tipo === "conversa" && conversaCurta(falas));
  const coluna = tipo === "conversa" ? "conversa_id" : tipo === "chamado" ? "chamado_id" : "negocio_id";
  const ins = await c.query<{ id: string }>(
    `insert into episodios_de_contato (empresa_id, contato_id, tipo, ${coluna}, falas, evento_em, extracao)
     values (empresa_ativa(), $1, $2, $3, $4::jsonb, $5, $6)
     on conflict do nothing returning id`,
    [montado.contatoId, tipo, origemId, JSON.stringify(falas), eventoEm, pulada ? "pulada" : "pendente"],
  );
  return ins.rows[0]?.id ?? null;
}

/** Até quando o episódio anterior da mesma origem já foi (a fala mais nova dele). */
async function fimDoAnterior(c: pg.PoolClient, coluna: string, origemId: string): Promise<Date | null> {
  const r = await c.query<{ ate: Date | null }>(
    `select max(greatest(ep.evento_em, (select max((f->>'em')::timestamptz) from jsonb_array_elements(ep.falas) f))) as ate
       from episodios_de_contato ep where ep.empresa_id = empresa_ativa() and ep.${coluna} = $1`,
    [origemId],
  );
  return r.rows[0]?.ate ?? null;
}

async function daConversa(
  c: pg.PoolClient,
  conversaId: string,
): Promise<{ contatoId: string; falas: Fala[] } | null> {
  const cv = await c.query<{ contato_id: string }>(
    "select contato_id from conversas_com_contatos where id = $1 and empresa_id = empresa_ativa()",
    [conversaId],
  );
  const contatoId = cv.rows[0]?.contato_id;
  if (!contatoId) return null;
  const desde = await fimDoAnterior(c, "conversa_id", conversaId);
  // Só o que o cliente e o nosso lado disseram: sem notas internas e sem mensagens do sistema.
  const m = await c.query<{
    autor: "contato" | "pessoa" | "agente";
    autor_pessoa_id: string | null;
    autor_agente_id: string | null;
    nome: string | null;
    texto: string;
    recebida_em: Date;
  }>(
    `select m.autor, m.autor_pessoa_id, m.autor_agente_id,
            case m.autor when 'contato' then k.nome when 'pessoa' then p.nome else a.nome end as nome,
            m.texto, m.recebida_em
       from mensagens_com_contatos m
       join contatos k on k.id = $3 and k.empresa_id = m.empresa_id
       left join pessoas p on p.id = m.autor_pessoa_id
       left join agentes a on a.id = m.autor_agente_id and a.empresa_id = m.empresa_id
      where m.empresa_id = empresa_ativa() and m.conversa_id = $1 and m.direcao <> 'interna'
        and m.autor in ('contato', 'pessoa', 'agente') and m.texto is not null and length(trim(m.texto)) > 0
        and ($2::timestamptz is null or m.recebida_em > $2)
      order by m.recebida_em, m.id`,
    [conversaId, desde, contatoId],
  );
  return {
    contatoId,
    falas: m.rows.map((x) => ({
      quem: x.autor,
      pessoaId: x.autor_pessoa_id,
      agenteId: x.autor_agente_id,
      nome: x.nome,
      texto: x.texto,
      em: iso(x.recebida_em),
    })),
  };
}

async function doChamado(
  c: pg.PoolClient,
  chamadoId: string,
): Promise<{ contatoId: string; falas: Fala[] } | null> {
  const ch = await c.query<{
    contato_id: string;
    numero: number;
    titulo: string;
    descricao: string;
    criado_em: Date;
  }>(
    "select contato_id, numero, titulo, descricao, criado_em from chamados where id = $1 and empresa_id = empresa_ativa()",
    [chamadoId],
  );
  const chamado = ch.rows[0];
  if (!chamado) return null;
  const desde = await fimDoAnterior(c, "chamado_id", chamadoId);
  const falas: Fala[] = [];
  // O primeiro episódio do chamado leva o pedido (título e descrição).
  if (!desde)
    falas.push({
      quem: "registro",
      nome: null,
      texto: `Chamado #${chamado.numero}: ${chamado.titulo}${chamado.descricao.trim() ? `\n${chamado.descricao.trim()}` : ""}`,
      em: iso(chamado.criado_em),
    });
  // As respostas ao cliente e as mensagens dele; as notas internas ficam de fora.
  const a = await c.query<{
    tipo: "resposta" | "mensagem_do_cliente";
    pessoa_id: string | null;
    agente_id: string | null;
    nome: string | null;
    texto: string;
    criado_em: Date;
  }>(
    `select ac.tipo, ac.pessoa_id, ac.agente_id,
            case when ac.tipo = 'mensagem_do_cliente' then k.nome else coalesce(p.nome, ag.nome) end as nome,
            ac.texto, ac.criado_em
       from acontecimentos_de_chamado ac
       join contatos k on k.id = $3 and k.empresa_id = ac.empresa_id
       left join pessoas p on p.id = ac.pessoa_id
       left join agentes ag on ag.id = ac.agente_id and ag.empresa_id = ac.empresa_id
      where ac.empresa_id = empresa_ativa() and ac.chamado_id = $1 and ac.tipo in ('resposta', 'mensagem_do_cliente')
        and ($2::timestamptz is null or ac.criado_em > $2)
      order by ac.criado_em, ac.id`,
    [chamadoId, desde, chamado.contato_id],
  );
  for (const x of a.rows)
    falas.push({
      quem: x.tipo === "mensagem_do_cliente" ? "contato" : x.agente_id ? "agente" : "pessoa",
      pessoaId: x.tipo === "resposta" ? x.pessoa_id : null,
      agenteId: x.agente_id,
      nome: x.nome,
      texto: x.texto,
      em: iso(x.criado_em),
    });
  return { contatoId: chamado.contato_id, falas };
}

const reais = (centavos: number, moeda: string) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda }).format(centavos / 100);

async function doNegocio(
  c: pg.PoolClient,
  negocioId: string,
): Promise<{ contatoId: string; falas: Fala[] } | null> {
  const n = await c.query<{
    contato_id: string;
    titulo: string;
    situacao: "ganho" | "perdido";
    valor_centavos: string | null;
    moeda: string;
    etapa: string | null;
    motivo: string | null;
    observacao: string | null;
    fechado_em: Date;
  }>(
    `select n.contato_id, n.titulo, n.situacao, n.valor_centavos, n.moeda, e.nome as etapa, mp.nome as motivo,
            n.observacao_da_perda as observacao, n.fechado_em
       from negocios n
       left join etapas_de_funil e on e.id = n.etapa_id and e.empresa_id = n.empresa_id
       left join motivos_de_perda mp on mp.id = n.motivo_da_perda_id and mp.empresa_id = n.empresa_id
      where n.id = $1 and n.empresa_id = empresa_ativa() and n.situacao in ('ganho', 'perdido')`,
    [negocioId],
  );
  const x = n.rows[0];
  if (!x) return null;
  const linhas = [
    `Negócio "${x.titulo}" ${x.situacao === "ganho" ? "ganho" : "perdido"}.`,
    x.valor_centavos !== null ? `Valor: ${reais(Number(x.valor_centavos), x.moeda)}.` : "",
    x.etapa ? `Etapa: ${x.etapa}.` : "",
    x.motivo ? `Motivo da perda: ${x.motivo}.` : "",
    x.observacao?.trim() ? `Observação: ${x.observacao.trim()}` : "",
  ].filter(Boolean);
  return {
    contatoId: x.contato_id,
    falas: [{ quem: "registro", nome: null, texto: linhas.join("\n"), em: iso(x.fechado_em) }],
  };
}
