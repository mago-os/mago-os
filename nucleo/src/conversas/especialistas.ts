/**
 * Agentes especialistas no canal (M9-07, decisão 0075): a lista de cada canal (assuntos, etapas do funil e limites de
 * negociação), o modelo pronto "Negociação" e o especialista em branco, a passagem entre o agente geral e os
 * especialistas (com nota interna e a proteção contra o laço) e o que entra nas instruções de cada um.
 *
 * Tudo roda numa conexão já aberta na empresa.
 */
import {
  type EspecialistaDoCanal,
  MAXIMO_DE_ESPECIALISTAS,
  MAXIMO_DE_PASSAGENS_ENTRE_AGENTES,
  type PedidoDeNovoEspecialista,
} from "@mago-os/contratos";
import type pg from "pg";
import { definirSkillsDoAgente, salvarInstrucoes } from "../instrucoes/servico.ts";
import { passarParaUmaPessoa } from "./passagem.ts";
import { RecusaDasConversas } from "./servico.ts";

// ---------------------------------------------------------------------------------------------------------------
// A lista do canal

export async function listarEspecialistas(c: pg.PoolClient, canalId: string): Promise<EspecialistaDoCanal[]> {
  const r = await c.query<{
    agente_id: string;
    assuntos: string[];
    desconto: string | null;
    minimo: string | null;
    etapas: string[];
  }>(
    `select e.agente_id, e.assuntos, e.desconto_maximo_porcento as desconto, e.valor_minimo_centavos as minimo,
            coalesce((select array_agg(t.etapa_id::text order by t.etapa_id) from etapas_do_especialista t
                       where t.especialista_id = e.id and t.empresa_id = e.empresa_id), '{}') as etapas
       from especialistas_do_canal e
      join agentes a on a.id = e.agente_id and a.empresa_id = e.empresa_id and a.situacao <> 'desligado'
      where e.canal_id = $1 and e.empresa_id = empresa_ativa()
      order by e.ordem, e.criado_em`,
    [canalId],
  );
  return r.rows.map((l) => ({
    agenteId: l.agente_id,
    assuntos: l.assuntos,
    etapas: l.etapas,
    descontoMaximoPorcento: l.desconto === null ? null : Number(l.desconto),
    valorMinimoCentavos: l.minimo === null ? null : Number(l.minimo),
  }));
}

/** O canal usa um time de funil (M9-13): a lista do próprio canal não vale, e o time se muda em Vendas. */
async function recusarSeUsaTime(c: pg.PoolClient, canalId: string): Promise<void> {
  const r = await c.query<{ usa: boolean }>("select time_do_canal($1) is not null as usa", [canalId]);
  if (r.rows[0]?.usa)
    throw new RecusaDasConversas(
      "Este canal é atendido pelo time do funil. Mude os especialistas em Vendas › Configurações, no funil.",
    );
}

/**
 * Troca a lista do canal. Cada especialista é um agente de atendimento ativo ou pausado desta empresa, diferente do
 * agente geral do canal; as etapas existem. As conversas com um especialista que saiu voltam ao agente geral.
 */
export async function salvarEspecialistas(
  c: pg.PoolClient,
  canalId: string,
  lista: EspecialistaDoCanal[],
): Promise<EspecialistaDoCanal[] | null> {
  const canal = await c.query<{ agente_id: string | null }>(
    "select agente_id from canais_de_contato where id = $1 and empresa_id = empresa_ativa() for update",
    [canalId],
  );
  if (!canal.rows[0]) return null;
  await recusarSeUsaTime(c, canalId);
  const geral = canal.rows[0].agente_id;
  if (lista.length > MAXIMO_DE_ESPECIALISTAS)
    throw new RecusaDasConversas(`No máximo ${MAXIMO_DE_ESPECIALISTAS} especialistas por canal.`);
  if (lista.length > 0 && !geral)
    throw new RecusaDasConversas("Escolha antes o agente geral do canal (Atendimento ou SDR).");
  const ids = lista.map((e) => e.agenteId);
  if (geral && ids.includes(geral))
    throw new RecusaDasConversas("O agente geral do canal não pode ser especialista no mesmo canal.");
  if (ids.length > 0) {
    const a = await c.query<{ n: number }>(
      `select count(*)::int as n from agentes where empresa_id = empresa_ativa() and id = any($1::uuid[])
          and papel = 'atendimento' and situacao <> 'desligado'`,
      [ids],
    );
    if ((a.rows[0]?.n ?? 0) !== ids.length)
      throw new RecusaDasConversas("Os especialistas precisam ser agentes de atendimento desta empresa.");
  }
  const etapas = [...new Set(lista.flatMap((e) => e.etapas))];
  if (etapas.length > 0) {
    const e = await c.query<{ n: number }>(
      "select count(*)::int as n from etapas_de_funil where empresa_id = empresa_ativa() and id = any($1::uuid[])",
      [etapas],
    );
    if ((e.rows[0]?.n ?? 0) !== etapas.length)
      throw new RecusaDasConversas("Alguma etapa não existe nesta empresa.");
  }
  await c.query("delete from especialistas_do_canal where canal_id = $1 and empresa_id = empresa_ativa()", [
    canalId,
  ]);
  for (const [ordem, e] of lista.entries()) {
    const r = await c.query<{ id: string }>(
      `insert into especialistas_do_canal (empresa_id, canal_id, agente_id, assuntos, desconto_maximo_porcento,
         valor_minimo_centavos, ordem)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6) returning id`,
      [
        canalId,
        e.agenteId,
        [...new Set(e.assuntos.map((x) => x.trim()).filter((x) => x.length > 0))],
        e.descontoMaximoPorcento,
        e.valorMinimoCentavos,
        ordem,
      ],
    );
    for (const etapaId of e.etapas)
      await c.query(
        "insert into etapas_do_especialista (empresa_id, especialista_id, etapa_id) values (empresa_ativa(), $1, $2)",
        [r.rows[0]?.id, etapaId],
      );
  }
  await c.query(
    `update conversas_com_contatos set agente_atual_id = null, passagens_entre_agentes = 0
      where canal_id = $1 and empresa_id = empresa_ativa() and agente_atual_id is not null
        and not (agente_atual_id = any($2::uuid[]))`,
    [canalId, ids],
  );
  return listarEspecialistas(c, canalId);
}

// ---------------------------------------------------------------------------------------------------------------
// Criar o especialista (o modelo pronto "Negociação" ou um em branco)

export const INSTRUCOES_DA_NEGOCIACAO = `Você é o agente de negociação da empresa: entra quando o cliente já quer comprar e falta acertar o que ele leva e o preço.

1. Leia o resumo de quem passou a conversa e veja o negócio (ver_negocio_do_cliente).
2. Confirme com o cliente o que ele quer levar e ponha os itens do catálogo no negócio (itens_do_negocio_do_cliente). Preço só do catálogo.
3. Desconto só com uma razão e só com oferecer_desconto. Se passar dos seus limites, a ferramenta pede aprovação: diga ao cliente que vai confirmar com a equipe, sem prometer o valor.
4. Prazo de pagamento, contrato e condição especial vão para uma pessoa (passar_para_uma_pessoa).
5. Quando o cliente aceitar, passe ao vendedor (passar_para_uma_pessoa, motivo lead_qualificado) com um resumo. Se o assunto não for mais negociação, devolva ao agente geral (devolver_ao_agente_geral).`;

/** Um nome livre entre os agentes ativos ("Negociação", "Negociação 2"...). */
async function nomeLivre(c: pg.PoolClient, base: string): Promise<string> {
  const usados = await c.query<{ nome: string }>(
    `select lower(nome) as nome from agentes
      where empresa_id = empresa_ativa() and situacao <> 'desligado' and lower(nome) like lower($1) || '%'`,
    [base],
  );
  const ocupados = new Set(usados.rows.map((l) => l.nome));
  let nome = base;
  for (let i = 2; ocupados.has(nome.toLowerCase()); i += 1) nome = `${base} ${i}`;
  return nome;
}

/**
 * Cria o especialista e o põe no canal. "Negociação" reaproveita o da empresa (um por empresa) e entra nas etapas
 * Proposta e Negociação do funil padrão; o em branco nasce sem instruções. Os dois pausados, sem limites (todo desconto
 * pede aprovação até o administrador definir). Nulo se o canal não existe.
 */
export async function novoEspecialista(
  c: pg.PoolClient,
  pessoaId: string,
  canalId: string,
  p: PedidoDeNovoEspecialista,
): Promise<{ agenteId: string; criou: boolean; especialistas: EspecialistaDoCanal[] } | null> {
  const canal = await c.query<{ agente_id: string | null }>(
    "select agente_id from canais_de_contato where id = $1 and empresa_id = empresa_ativa() for update",
    [canalId],
  );
  if (!canal.rows[0]) return null;
  await recusarSeUsaTime(c, canalId);
  const atuais = await listarEspecialistas(c, canalId);
  await c.query(
    "select pg_advisory_xact_lock(hashtextextended(empresa_ativa()::text || ':agente-especialista', 0))",
  );
  let agenteId: string | null = null;
  let criou = false;
  if (p.modelo === "negociacao") {
    const existente = await c.query<{ id: string }>(
      `select id from agentes where empresa_id = empresa_ativa() and modelo_pronto = 'negociacao' and situacao <> 'desligado'
        order by criado_em limit 1`,
    );
    agenteId = existente.rows[0]?.id ?? null;
  }
  if (agenteId && atuais.some((e) => e.agenteId === agenteId))
    return { agenteId, criou: false, especialistas: atuais };
  if (atuais.length >= MAXIMO_DE_ESPECIALISTAS)
    throw new RecusaDasConversas(`No máximo ${MAXIMO_DE_ESPECIALISTAS} especialistas por canal.`);
  if (!canal.rows[0].agente_id)
    throw new RecusaDasConversas("Escolha antes o agente geral do canal (Atendimento ou SDR).");
  if (!agenteId) {
    const negociacao = p.modelo === "negociacao";
    const nome = await nomeLivre(c, negociacao ? "Negociação" : (p.nome ?? "").trim().slice(0, 80));
    const novo = await c.query<{ id: string }>(
      `insert into agentes (empresa_id, nome, descricao, tipo, responsavel_id, situacao, papel, modelo_pronto)
       values (empresa_ativa(), $2, $3, 'interno', $1, 'pausado', 'atendimento', $4) returning id`,
      [
        pessoaId,
        nome,
        negociacao
          ? "Negocia itens e preço com o cliente, dentro dos limites do canal, e passa ao vendedor."
          : "Agente especialista de atendimento.",
        negociacao ? "negociacao" : null,
      ],
    );
    agenteId = novo.rows[0]?.id as string;
    criou = true;
    if (negociacao) {
      await salvarInstrucoes(c, "agente", agenteId, INSTRUCOES_DA_NEGOCIACAO, pessoaId);
      await definirSkillsDoAgente(c, agenteId, ["plataforma:negociar"], pessoaId);
    }
  }
  // O Negociação entra nas etapas Proposta e Negociação do funil padrão (se ainda existirem com esses nomes).
  const etapas =
    p.modelo === "negociacao"
      ? (
          await c.query<{ id: string }>(
            `select e.id from etapas_de_funil e join funis f on f.id = e.funil_id and f.empresa_id = e.empresa_id
              where e.empresa_id = empresa_ativa() and f.padrao and e.tipo = 'aberta'
                and lower(e.nome) in ('proposta', 'negociação', 'negociacao')
              order by e.ordem`,
          )
        ).rows.map((l) => l.id)
      : [];
  const especialistas = await salvarEspecialistas(c, canalId, [
    ...atuais,
    {
      agenteId,
      assuntos: p.modelo === "negociacao" ? ["desconto", "preço", "negociação"] : [],
      etapas,
      descontoMaximoPorcento: null,
      valorMinimoCentavos: null,
    },
  ]);
  return { agenteId, criou, especialistas: especialistas ?? [] };
}

// ---------------------------------------------------------------------------------------------------------------
// A passagem entre os agentes do canal

interface QuemAtende {
  canalId: string;
  geral: string | null;
  atual: string | null;
  passagens: number;
  comAgente: boolean;
  situacao: string;
}

async function quemAtende(c: pg.PoolClient, conversaId: string): Promise<QuemAtende> {
  const r = await c.query<{
    canal_id: string;
    geral: string | null;
    atual: string | null;
    passagens: number;
    com_agente: boolean;
    situacao: string;
  }>(
    `select cv.canal_id, agente_geral_do_canal(cn.id) as geral, cv.agente_atual_id as atual, cv.passagens_entre_agentes as passagens,
            cv.com_agente, cv.situacao
       from conversas_com_contatos cv
       join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
      where cv.id = $1 and cv.empresa_id = empresa_ativa() for update of cv`,
    [conversaId],
  );
  const l = r.rows[0];
  if (!l) throw new RecusaDasConversas("A conversa desta execução não existe mais.");
  return {
    canalId: l.canal_id,
    geral: l.geral,
    atual: l.atual,
    passagens: l.passagens,
    comAgente: l.com_agente,
    situacao: l.situacao,
  };
}

export type ResultadoDaPassagemEntreAgentes =
  | { tipo: "passou"; paraAgenteId: string | null }
  | { tipo: "para_uma_pessoa"; mensagemId: string | null };

/**
 * Passa a conversa de um agente do canal a outro (para: o especialista; nulo: o agente geral), com o resumo numa nota
 * interna de quem passou. A quarta passagem seguida sem resposta ao cliente vai para uma pessoa. Quem chama acorda o
 * agente novo depois da transação.
 */
export async function passarEntreAgentes(
  c: pg.PoolClient,
  conversaId: string,
  deAgenteId: string,
  paraAgenteId: string | null,
  resumo: string,
  execucaoId: string | null,
  /** Só confere (a ferramenta, antes de encerrar a execução): nada muda. */
  soConferir = false,
): Promise<ResultadoDaPassagemEntreAgentes> {
  const q = await quemAtende(c, conversaId);
  if (!q.comAgente || q.situacao === "resolvida")
    throw new RecusaDasConversas("A conversa não está mais com os agentes.");
  if ((q.atual ?? q.geral) !== deAgenteId)
    throw new RecusaDasConversas("Você não é quem atende esta conversa agora.");
  let nomeDoDestino: string;
  if (paraAgenteId === null) {
    if (q.atual === null) throw new RecusaDasConversas("Você já é o agente geral deste canal.");
    if (!q.geral)
      throw new RecusaDasConversas("O canal está sem agente geral: passe a conversa para uma pessoa.");
    const g = await c.query<{ nome: string }>(
      "select nome from agentes where id = $1 and empresa_id = empresa_ativa()",
      [q.geral],
    );
    nomeDoDestino = g.rows[0]?.nome ?? "o agente geral";
  } else {
    if (paraAgenteId === deAgenteId) throw new RecusaDasConversas("Você já atende esta conversa.");
    const e = await c.query<{ nome: string; situacao: string }>(
      `select a.nome, a.situacao from especialistas_por_canal e join agentes a on a.id = e.agente_id and a.empresa_id = e.empresa_id
        where e.canal_id = $1 and e.agente_id = $2 and e.empresa_id = empresa_ativa()`,
      [q.canalId, paraAgenteId],
    );
    const destino = e.rows[0];
    if (!destino)
      throw new RecusaDasConversas(
        "Esse agente não é especialista deste canal (veja a lista nas instruções).",
      );
    if (destino.situacao !== "ativo")
      throw new RecusaDasConversas(`${destino.nome} está pausado: siga você ou passe para uma pessoa.`);
    nomeDoDestino = destino.nome;
  }
  if (soConferir) return { tipo: "passou", paraAgenteId };
  // Contra o laço (M4-08): a quarta passagem seguida entre agentes vai para uma pessoa.
  if (q.passagens >= MAXIMO_DE_PASSAGENS_ENTRE_AGENTES) {
    const passou = await passarParaUmaPessoa(c, conversaId, {
      motivo: "em_circulos",
      resumo: `Os agentes passaram a conversa entre si ${MAXIMO_DE_PASSAGENS_ENTRE_AGENTES} vezes seguidas. Último resumo: ${resumo}`,
      agenteId: deAgenteId,
      execucaoId,
    });
    await c.query(
      "update conversas_com_contatos set passagens_entre_agentes = 0 where id = $1 and empresa_id = empresa_ativa()",
      [conversaId],
    );
    return { tipo: "para_uma_pessoa", mensagemId: passou?.mensagemId ?? null };
  }
  await c.query(
    `update conversas_com_contatos set agente_atual_id = $2, passagens_entre_agentes = passagens_entre_agentes + 1
      where id = $1 and empresa_id = empresa_ativa()`,
    [conversaId, paraAgenteId],
  );
  await c.query(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, autor_agente_id, tipo, texto)
     values (empresa_ativa(), $1, $2, 'interna', 'agente', $3, 'nota', $4)`,
    [
      conversaId,
      q.canalId,
      deAgenteId,
      `${paraAgenteId === null ? "Devolvi" : "Passei"} a conversa para ${nomeDoDestino}: ${resumo.trim().slice(0, 2000)}`,
    ],
  );
  return { tipo: "passou", paraAgenteId };
}

// ---------------------------------------------------------------------------------------------------------------
// O que entra nas instruções e os limites

/** Os limites de negociação do agente nesta conversa (só o especialista do canal os tem). */
export async function limitesDoAgente(
  c: pg.PoolClient,
  conversaId: string,
  agenteId: string,
): Promise<{ descontoMaximoPorcento: number | null; valorMinimoCentavos: number | null }> {
  const r = await c.query<{ desconto: string | null; minimo: string | null }>(
    `select e.desconto_maximo_porcento as desconto, e.valor_minimo_centavos as minimo
       from conversas_com_contatos cv
       join especialistas_por_canal e on e.canal_id = cv.canal_id and e.empresa_id = cv.empresa_id and e.agente_id = $2
      where cv.id = $1 and cv.empresa_id = empresa_ativa() and cv.agente_atual_id = $2`,
    [conversaId, agenteId],
  );
  const l = r.rows[0];
  return {
    descontoMaximoPorcento: l?.desconto == null ? null : Number(l.desconto),
    valorMinimoCentavos: l?.minimo == null ? null : Number(l.minimo),
  };
}

const reais = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " ");

/**
 * A parte das instruções sobre os especialistas: para o especialista, o papel dele (assuntos, limites e como
 * devolver); para o agente geral, a lista dos especialistas do canal e, se o negócio do cliente está numa etapa de
 * um deles, o aviso para passar. Vazio num canal sem especialistas.
 */
export async function especialistasNasInstrucoes(
  c: pg.PoolClient,
  conversaId: string,
  agenteId: string,
): Promise<string> {
  const r = await c.query<{
    agente_id: string;
    nome: string;
    situacao: string;
    assuntos: string[];
    etapas: string[];
    ids_das_etapas: string[];
    desconto: string | null;
    minimo: string | null;
    atual: string | null;
  }>(
    `select e.agente_id, a.nome, a.situacao, e.assuntos, e.desconto_maximo_porcento as desconto,
            e.valor_minimo_centavos as minimo, cv.agente_atual_id as atual,
            coalesce((select array_agg(f.nome order by f.ordem) from etapas_do_especialista t
                        join etapas_de_funil f on f.id = t.etapa_id and f.empresa_id = t.empresa_id
                       where t.especialista_id = e.id and t.empresa_id = e.empresa_id), '{}') as etapas,
            coalesce((select array_agg(t.etapa_id::text) from etapas_do_especialista t
                       where t.especialista_id = e.id and t.empresa_id = e.empresa_id), '{}') as ids_das_etapas
       from conversas_com_contatos cv
       join especialistas_por_canal e on e.canal_id = cv.canal_id and e.empresa_id = cv.empresa_id
       join agentes a on a.id = e.agente_id and a.empresa_id = e.empresa_id
      where cv.id = $1 and cv.empresa_id = empresa_ativa()
      order by e.ordem, e.criado_em`,
    [conversaId],
  );
  if (r.rows.length === 0) return "";
  const eu = r.rows.find((l) => l.agente_id === agenteId && l.atual === agenteId);
  if (eu) {
    const limites =
      eu.desconto === null
        ? "Você não tem limite de desconto: todo desconto pede aprovação a uma pessoa."
        : `Você dá até ${Number(eu.desconto).toLocaleString("pt-BR")}% de desconto${eu.minimo === null ? "" : `, sem o negócio ficar abaixo de ${reais(Number(eu.minimo))}`}; acima disso, o desconto pede aprovação a uma pessoa.`;
    return `# Você é especialista neste canal

O agente geral passou esta conversa a você (o resumo está numa nota interna). Seus assuntos: ${eu.assuntos.join(", ") || "os das suas instruções"}.${eu.etapas.length ? ` Suas etapas do funil: ${eu.etapas.join(", ")}.` : ""}
${limites}
Se o assunto do cliente não for mais um dos seus, devolva com devolver_ao_agente_geral e um resumo (sem responder ao cliente).`;
  }
  // O agente geral: a lista e o aviso da etapa.
  const ativos = r.rows.filter((l) => l.situacao === "ativo");
  if (ativos.length === 0) return "";
  const etapa = await c.query<{ etapa: string; etapa_id: string }>(
    `select f.nome as etapa, n.etapa_id from negocios n
       join conversas_com_contatos cv on cv.contato_id = n.contato_id and cv.empresa_id = n.empresa_id
       join etapas_de_funil f on f.id = n.etapa_id and f.empresa_id = n.empresa_id
      where cv.id = $1 and n.empresa_id = empresa_ativa() and n.situacao = 'aberto'
      order by (n.canal_id = cv.canal_id) desc nulls last, n.atualizado_em desc limit 1`,
    [conversaId],
  );
  const etapaDoNegocio = etapa.rows[0]?.etapa ?? null;
  const idDaEtapa = etapa.rows[0]?.etapa_id ?? null;
  const dono = idDaEtapa ? ativos.find((l) => l.ids_das_etapas.includes(idDaEtapa)) : undefined;
  const lista = ativos
    .map(
      (l) =>
        `- ${l.nome} (agenteId ${l.agente_id}): assuntos ${l.assuntos.join(", ") || "(nenhum)"}${l.etapas.length ? `; etapas ${l.etapas.join(", ")}` : ""}.`,
    )
    .join("\n");
  return `# Especialistas deste canal

Quando o assunto do cliente for de um deles, ou o negócio dele estiver numa etapa dele, passe a conversa com passar_para_especialista e um resumo (sem responder ao cliente).
${lista}${dono ? `\nO negócio do cliente está na etapa ${etapaDoNegocio}, que é de ${dono.nome}: passe a conversa a ele, a não ser que o cliente fale de outra coisa.` : ""}`;
}

/** O especialista ativo deste canal que entra na etapa (para avisar o agente que acabou de mover o negócio). */
export async function especialistaDaEtapa(
  c: pg.PoolClient,
  conversaId: string,
  etapaId: string,
  agenteId: string,
): Promise<{ agenteId: string; nome: string } | null> {
  const r = await c.query<{ agente_id: string; nome: string }>(
    `select e.agente_id, a.nome from conversas_com_contatos cv
       join especialistas_por_canal e on e.canal_id = cv.canal_id and e.empresa_id = cv.empresa_id
       join etapas_do_especialista t on t.especialista_id = e.id and t.empresa_id = e.empresa_id
       join agentes a on a.id = e.agente_id and a.empresa_id = e.empresa_id
      where cv.id = $1 and cv.empresa_id = empresa_ativa() and t.etapa_id = $2 and a.situacao = 'ativo'
        and e.agente_id <> $3
      order by e.ordem limit 1`,
    [conversaId, etapaId, agenteId],
  );
  const l = r.rows[0];
  return l ? { agenteId: l.agente_id, nome: l.nome } : null;
}

/** O agente virou o geral do canal: sai da lista de especialistas dele (as conversas com ele seguem com o geral). */
export async function tirarDosEspecialistas(
  c: pg.PoolClient,
  canalId: string,
  agenteId: string,
): Promise<void> {
  await c.query(
    "delete from especialistas_do_canal where canal_id = $1 and agente_id = $2 and empresa_id = empresa_ativa()",
    [canalId, agenteId],
  );
  await c.query(
    `update conversas_com_contatos set agente_atual_id = null
      where canal_id = $1 and agente_atual_id = $2 and empresa_id = empresa_ativa()`,
    [canalId, agenteId],
  );
}
