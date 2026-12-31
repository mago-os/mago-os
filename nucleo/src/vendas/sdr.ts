/**
 * Agente SDR (M9-06, decisão 0074): o perfil de cliente ideal da empresa, a nota do lead (com o aviso de lead quente),
 * o modelo pronto "SDR" num canal e as ferramentas do atendimento presas ao cliente da conversa e ao negócio aberto
 * dele (ver, abrir, dar a nota, mover, atualizar, horários livres e marcar a reunião na agenda do vendedor).
 *
 * Tudo roda numa conexão já aberta na empresa. As ferramentas do atendimento recebem quem olha os negócios (a
 * permissão de quem responde pelo agente) e nunca alcançam outro cliente.
 */
import {
  type HorarioDoCanal,
  type Negocio,
  NOMES_DOS_PORTES,
  NOTA_DE_LEAD_QUENTE,
  type NotaDoLead,
  type PerfilDeClienteIdeal,
} from "@mago-os/contratos";
import type pg from "pg";
import { linkLigadoDaPessoa, type OpcoesDoAgendamento } from "../agenda/agendamento.ts";
import { avisoDoHorario, disponibilidades, feriadosEntre } from "../agenda/expediente.ts";
import { somarDias } from "../agenda/ocorrencias.ts";
import { avisarPessoas, criarEvento, listarAgenda, quandoEmTexto } from "../agenda/servico.ts";
import { definirSkillsDoAgente, salvarInstrucoes } from "../instrucoes/servico.ts";
import { diaNoFuso, momentoNoFuso } from "../rotinas/horarios.ts";
import { fusoDaEmpresa } from "../tarefas/planejamento.ts";
import { entrarNaCadencia } from "./cadencias.ts";
import {
  type AutorDoNegocio,
  buscarNegocio,
  criarNegocio,
  moverNegocio,
  mudarNegocio,
  pessoaQueCuida,
  type QuemOlhaNegocios,
  RecusaDeVendas,
  registrarAcontecimento,
} from "./servico.ts";

const TODOS: QuemOlhaNegocios[] = [{ pessoaId: "", alcance: "tudo", areas: [] }];

// ---------------------------------------------------------------------------------------------------------------
// Perfil de cliente ideal

export const PERFIL_VAZIO: PerfilDeClienteIdeal = {
  texto: "",
  segmentos: [],
  portes: [],
  regioes: [],
  orcamentoMinimoCentavos: null,
  vendedorPadraoId: null,
  duracaoDaReuniao: 30,
  notaDeLeadQuente: NOTA_DE_LEAD_QUENTE,
};

export async function buscarPerfil(c: pg.PoolClient): Promise<PerfilDeClienteIdeal> {
  const r = await c.query<{
    texto: string;
    segmentos: string[];
    portes: PerfilDeClienteIdeal["portes"];
    regioes: string[];
    orcamento: string | null;
    vendedor: string | null;
    duracao: number;
    quente: number;
  }>(
    `select texto, segmentos, portes, regioes, orcamento_minimo_centavos as orcamento, vendedor_padrao_id as vendedor,
            duracao_da_reuniao as duracao, nota_de_lead_quente as quente
       from perfis_de_cliente_ideal where empresa_id = empresa_ativa()`,
  );
  const l = r.rows[0];
  if (!l) return PERFIL_VAZIO;
  return {
    texto: l.texto,
    segmentos: l.segmentos,
    portes: l.portes,
    regioes: l.regioes,
    orcamentoMinimoCentavos: l.orcamento === null ? null : Number(l.orcamento),
    vendedorPadraoId: l.vendedor,
    duracaoDaReuniao: l.duracao as PerfilDeClienteIdeal["duracaoDaReuniao"],
    notaDeLeadQuente: l.quente,
  };
}

const semRepetir = (lista: string[]) => [...new Set(lista.map((x) => x.trim()).filter((x) => x.length > 0))];

export async function salvarPerfil(
  c: pg.PoolClient,
  pessoaId: string,
  p: PerfilDeClienteIdeal,
): Promise<PerfilDeClienteIdeal> {
  if (p.vendedorPadraoId) {
    const v = await c.query(
      "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
      [p.vendedorPadraoId],
    );
    if (!v.rowCount)
      throw new RecusaDeVendas("O vendedor padrão precisa ser uma pessoa ativa desta empresa.");
  }
  await c.query(
    `insert into perfis_de_cliente_ideal (empresa_id, texto, segmentos, portes, regioes, orcamento_minimo_centavos,
       vendedor_padrao_id, duracao_da_reuniao, atualizado_por, atualizado_em, nota_de_lead_quente)
     values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, now(), coalesce($9, 70))
     on conflict (empresa_id) do update set texto = excluded.texto, segmentos = excluded.segmentos,
       portes = excluded.portes, regioes = excluded.regioes, orcamento_minimo_centavos = excluded.orcamento_minimo_centavos,
       vendedor_padrao_id = excluded.vendedor_padrao_id, duracao_da_reuniao = excluded.duracao_da_reuniao,
       atualizado_por = excluded.atualizado_por, atualizado_em = now(),
       nota_de_lead_quente = coalesce($9, perfis_de_cliente_ideal.nota_de_lead_quente)`,
    [
      p.texto.trim(),
      semRepetir(p.segmentos),
      p.portes,
      semRepetir(p.regioes),
      p.orcamentoMinimoCentavos,
      p.vendedorPadraoId,
      p.duracaoDaReuniao,
      pessoaId,
      p.notaDeLeadQuente ?? null,
    ],
  );
  return buscarPerfil(c);
}

const reais = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " ");

/** O perfil como instrução para o agente de atendimento (texto da empresa); vazio quando não foi preenchido. */
export function perfilComoInstrucao(p: PerfilDeClienteIdeal): string {
  const linhas: string[] = [];
  if (p.texto.trim()) linhas.push(p.texto.trim());
  if (p.segmentos.length) linhas.push(`- Segmentos: ${p.segmentos.join(", ")}.`);
  if (p.portes.length) linhas.push(`- Porte: ${p.portes.map((x) => NOMES_DOS_PORTES[x]).join(", ")}.`);
  if (p.regioes.length) linhas.push(`- Cidades ou estados: ${p.regioes.join(", ")}.`);
  if (p.orcamentoMinimoCentavos !== null)
    linhas.push(`- Orçamento mínimo: ${reais(p.orcamentoMinimoCentavos)}.`);
  if (linhas.length === 0) return "";
  return `${linhas.join("\n")}\n- Reunião com o vendedor: ${p.duracaoDaReuniao} minutos. Nota de ${p.notaDeLeadQuente ?? NOTA_DE_LEAD_QUENTE} para cima é lead quente.`;
}

// ---------------------------------------------------------------------------------------------------------------
// Nota do lead

async function ativa(c: pg.PoolClient, pessoaId: string | null): Promise<boolean> {
  if (!pessoaId) return false;
  const r = await c.query(
    "select 1 from vinculos where empresa_id = empresa_ativa() and pessoa_id = $1 and situacao = 'ativo'",
    [pessoaId],
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * Quem recebe o lead quente: a regra "nada sem dono" (o responsável, o vendedor padrão, o gestor da área do canal ou
 * o administrador), para o aviso sempre chegar a alguém.
 */
async function quemCuidaDoNegocio(c: pg.PoolClient, n: Negocio): Promise<string | null> {
  return pessoaQueCuida(c, {
    responsavelPessoaId: n.responsavel?.tipo === "pessoa" ? n.responsavel.pessoaId : null,
    canalId: n.canalId ?? null,
  });
}

/** A nota de um negócio aberto, na ficha e na linha do tempo. Passou para 70 ou mais: vira aviso de lead quente. */
export async function darNota(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  id: string,
  nota: NotaDoLead,
): Promise<{ negocio: Negocio; antes: number | null; ficouQuente: boolean } | null> {
  const antes = await buscarNegocio(c, olham, id, true);
  if (!antes) return null;
  if (antes.situacao !== "aberto")
    throw new RecusaDeVendas("O negócio já foi fechado: a nota é só dos abertos.");
  await c.query(
    `update negocios set nota = $2, motivo_da_nota = $3, nota_em = now(), atualizado_em = now()
      where id = $1 and empresa_id = empresa_ativa()`,
    [id, nota.valor, nota.motivo.trim()],
  );
  const notaAntes = antes.nota?.valor ?? null;
  await registrarAcontecimento(c, id, "avaliou", autor, {
    detalhes: { nota: nota.valor, ...(notaAntes !== null ? { antes: notaAntes } : {}) },
  });
  const negocio = (await buscarNegocio(c, TODOS, id)) as Negocio;
  const ficouQuente = await avisarSeFicouQuente(c, negocio, notaAntes, nota.valor);
  return { negocio, antes: notaAntes, ficouQuente };
}

/** A nota que passou da nota de lead quente da empresa vira aviso a quem cuida do negócio (nada sem dono). */
export async function avisarSeFicouQuente(
  c: pg.PoolClient,
  negocio: Negocio,
  antes: number | null,
  agora: number,
): Promise<boolean> {
  const quente = (await buscarPerfil(c)).notaDeLeadQuente ?? NOTA_DE_LEAD_QUENTE;
  const ficouQuente = (antes === null || antes < quente) && agora >= quente;
  if (!ficouQuente) return false;
  const para = await quemCuidaDoNegocio(c, negocio);
  if (para)
    await avisarPessoas(c, {
      tipo: "lead_quente",
      texto: `Lead quente: ${negocio.contato.nome} (nota ${agora}) no negócio "${negocio.titulo}".`,
      link: `/vendas/${negocio.id}`,
      para: [para],
    });
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// O modelo pronto "SDR" num canal

export const INSTRUCOES_DO_SDR = `Você é o SDR da empresa: conversa com quem chega pelos canais, entende o que a pessoa procura, qualifica pelo perfil de cliente ideal e leva o lead pronto ao vendedor.

1. Responda primeiro ao que o cliente perguntou. Depois, uma pergunta por vez, entenda o que ele precisa, o prazo, o orçamento e quem decide.
2. Quando houver interesse de compra, abra o negócio (abrir_negocio_do_cliente). Veja os critérios de qualificação do funil (ver_negocio_do_cliente) e marque cada um com avaliar_lead (sim, não ou ainda não sei, com o que o cliente disse); o sistema soma a nota. Pergunte o que falta, uma coisa por vez, e marque de novo quando aprender algo.
3. Preço só do catálogo (procurar_no_catalogo). Mande a mídia certa quando ajudar (listar_midias e enviar_midia_ao_cliente).
4. Lead quente (a nota passou da nota de lead quente da empresa) e com interesse: mova o negócio para a etapa certa e ofereça a reunião com o vendedor: mande o link de agendamento dele (link_de_agendamento_do_vendedor), para o cliente escolher o horário; sem link, ofereça os horários (horarios_livres e marcar_reuniao). Ou passe a conversa ao vendedor (passar_para_uma_pessoa, motivo lead_qualificado) com um resumo.
5. Desconto, condição especial, contrato e dúvida técnica vão para uma pessoa da equipe.`;

const SKILLS_DO_SDR = [
  "plataforma:qualificar-lead",
  "plataforma:agendar-reuniao",
  "plataforma:fazer-follow-up",
];

/**
 * "Usar o agente SDR" num canal: reaproveita o SDR da empresa ou cria um (pausado, com as instruções e as skills de
 * vendas, que a empresa ajusta em Agentes) e o põe no canal. Nulo se o canal não existe.
 */
export async function usarAgenteSdr(
  c: pg.PoolClient,
  pessoaId: string,
  canalId: string,
): Promise<{ agenteId: string; criou: boolean } | null> {
  const canal = await c.query(
    "select 1 from canais_de_contato where id = $1 and empresa_id = empresa_ativa()",
    [canalId],
  );
  if (!canal.rowCount) return null;
  // Dois pedidos ao mesmo tempo não criam dois SDR.
  await c.query("select pg_advisory_xact_lock(hashtextextended(empresa_ativa()::text || ':agente-sdr', 0))");
  const existente = await c.query<{ id: string }>(
    `select id from agentes where empresa_id = empresa_ativa() and modelo_pronto = 'sdr' and situacao <> 'desligado'
      order by criado_em limit 1`,
  );
  let agenteId = existente.rows[0]?.id ?? null;
  let criou = false;
  if (!agenteId) {
    // O nome é único entre os agentes ativos: se já houver um "SDR" feito à mão, o novo vira "SDR 2" (e assim por diante).
    const usados = await c.query<{ nome: string }>(
      `select lower(nome) as nome from agentes
        where empresa_id = empresa_ativa() and situacao <> 'desligado' and lower(nome) like 'sdr%'`,
    );
    const ocupados = new Set(usados.rows.map((l) => l.nome));
    let nome = "SDR";
    for (let i = 2; ocupados.has(nome.toLowerCase()); i += 1) nome = `SDR ${i}`;
    const novo = await c.query<{ id: string }>(
      `insert into agentes (empresa_id, nome, descricao, tipo, responsavel_id, situacao, papel, modelo_pronto)
       values (empresa_ativa(), $2, 'Qualifica os leads nos canais, marca reuniões com o vendedor e passa os prontos.',
               'interno', $1, 'pausado', 'atendimento', 'sdr')
       returning id`,
      [pessoaId, nome],
    );
    agenteId = novo.rows[0]?.id as string;
    criou = true;
    await salvarInstrucoes(c, "agente", agenteId, INSTRUCOES_DO_SDR, pessoaId);
    await definirSkillsDoAgente(c, agenteId, SKILLS_DO_SDR, pessoaId);
  }
  await c.query(
    "update canais_de_contato set agente_id = $2, atualizado_em = now() where id = $1 and empresa_id = empresa_ativa()",
    [canalId, agenteId],
  );
  // M9-07: o agente geral do canal não fica também na lista de especialistas dele.
  await c.query(
    "delete from especialistas_do_canal where canal_id = $1 and agente_id = $2 and empresa_id = empresa_ativa()",
    [canalId, agenteId],
  );
  await c.query(
    "update conversas_com_contatos set agente_atual_id = null where canal_id = $1 and agente_atual_id = $2 and empresa_id = empresa_ativa()",
    [canalId, agenteId],
  );
  return { agenteId, criou };
}

// ---------------------------------------------------------------------------------------------------------------
// As ferramentas do atendimento: só o cliente da conversa e o negócio aberto dele

interface ClienteDaConversa {
  contatoId: string;
  contatoNome: string;
  canalId: string;
  canalNome: string;
  horario: HorarioDoCanal;
}

async function clienteDaConversa(c: pg.PoolClient, conversaId: string): Promise<ClienteDaConversa> {
  const r = await c.query<{
    contato_id: string;
    contato: string;
    canal_id: string;
    canal: string;
    horario: HorarioDoCanal;
  }>(
    `select cv.contato_id, k.nome as contato, cn.id as canal_id, cn.nome as canal, cn.horario
       from conversas_com_contatos cv
       join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
       join contatos k on k.id = cv.contato_id and k.empresa_id = cv.empresa_id
      where cv.id = $1 and cv.empresa_id = empresa_ativa()`,
    [conversaId],
  );
  const l = r.rows[0];
  if (!l) throw new RecusaDeVendas("A conversa desta execução não existe mais.");
  return {
    contatoId: l.contato_id,
    contatoNome: l.contato,
    canalId: l.canal_id,
    canalNome: l.canal,
    horario: l.horario,
  };
}

/**
 * O negócio aberto do cliente (o deste canal primeiro, depois o mexido por último). Achado sem filtro, para todas as
 * ferramentas falarem do mesmo negócio; se quem olha não o alcança, recusa (em vez de dizer que não há negócio).
 */
async function negocioAberto(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  cliente: ClienteDaConversa,
  travar = false,
): Promise<Negocio | null> {
  const r = await c.query<{ id: string }>(
    `select n.id from negocios n where n.empresa_id = empresa_ativa() and n.contato_id = $1 and n.situacao = 'aberto'
      order by (n.canal_id = $2) desc nulls last, n.atualizado_em desc limit 1`,
    [cliente.contatoId, cliente.canalId],
  );
  const id = r.rows[0]?.id;
  if (!id) return null;
  const n = await buscarNegocio(c, olham, id, travar);
  if (!n)
    throw new RecusaDeVendas(
      "O cliente tem um negócio aberto que quem responde por este agente não alcança: passe a conversa para uma pessoa.",
    );
  return n;
}

const SEM_NEGOCIO =
  "O cliente ainda não tem negócio aberto: abra com abrir_negocio_do_cliente quando houver interesse de compra.";

async function nomeDaPessoa(c: pg.PoolClient, pessoaId: string): Promise<string> {
  const r = await c.query<{ nome: string }>("select nome from pessoas where id = $1", [pessoaId]);
  return r.rows[0]?.nome ?? "o vendedor";
}

export async function verNegocioDoCliente(c: pg.PoolClient, olham: QuemOlhaNegocios[], conversaId: string) {
  const cliente = await clienteDaConversa(c, conversaId);
  const n = await negocioAberto(c, olham, cliente);
  if (!n) return { negocio: null, mensagem: SEM_NEGOCIO };
  const etapas = await c.query<{ id: string; nome: string; tipo: string }>(
    "select id, nome, tipo from etapas_de_funil where funil_id = $1 and empresa_id = empresa_ativa() order by ordem",
    [n.funilId],
  );
  let responsavel: string | null = null;
  if (n.responsavel?.tipo === "pessoa") responsavel = await nomeDaPessoa(c, n.responsavel.pessoaId);
  else if (n.responsavel?.tipo === "agente") {
    const a = await c.query<{ nome: string }>(
      "select nome from agentes where id = $1 and empresa_id = empresa_ativa()",
      [n.responsavel.agenteId],
    );
    responsavel = a.rows[0]?.nome ?? null;
  }
  return {
    negocio: {
      id: n.id,
      titulo: n.titulo,
      etapa: etapas.rows.find((e) => e.id === n.etapaId)?.nome ?? null,
      etapaId: n.etapaId,
      valorCentavos: n.valorCentavos,
      moeda: n.moeda,
      itens: n.itens.map((i) => ({ nome: i.nome, quantidade: i.quantidade })),
      nota: n.nota ? { valor: n.nota.valor, motivo: n.nota.motivo } : null,
      responsavel,
      previsaoDeFechamento: n.previsaoDeFechamento,
    },
    etapas: etapas.rows,
    // M9-12: os critérios de qualificação do funil, com a marca de cada um (sem marca: ainda não sei), e a nota de
    // lead quente. O agente marca com avaliar_lead e pergunta o que falta, uma coisa por vez.
    qualificacao: {
      notaDeLeadQuente: (await buscarPerfil(c)).notaDeLeadQuente ?? NOTA_DE_LEAD_QUENTE,
      criterios: (
        await c.query<{ criterioId: string; nome: string; pergunta: string; pontos: number; marca: string }>(
          `select k.id as "criterioId", k.nome, k.pergunta, k.pontos, coalesce(m.marca, 'nao_sei') as marca
             from criterios_de_qualificacao k
             left join marcas_de_criterio m on m.criterio_id = k.id and m.negocio_id = $2 and m.empresa_id = k.empresa_id
            where k.funil_id = $1 and k.empresa_id = empresa_ativa() order by k.ordem`,
          [n.funilId, n.id],
        )
      ).rows,
    },
  };
}

export async function abrirNegocioDoCliente(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  conversaId: string,
  titulo: string,
): Promise<Negocio> {
  const cliente = await clienteDaConversa(c, conversaId);
  // Dois pedidos ao mesmo tempo não abrem dois negócios para o mesmo cliente.
  await c.query(
    "select pg_advisory_xact_lock(hashtextextended(empresa_ativa()::text || ':negocio-do-cliente:' || $1, 0))",
    [cliente.contatoId],
  );
  const aberto = await negocioAberto(c, olham, cliente);
  if (aberto)
    throw new RecusaDeVendas(
      `O cliente já tem um negócio aberto ("${aberto.titulo}"): veja com ver_negocio_do_cliente.`,
    );
  // Sem responsável no pedido: quem só alcança "os meus" fica como responsável (a regra de criarNegocio).
  return criarNegocio(c, olham, autor, { titulo, contatoId: cliente.contatoId }, "agente", cliente.canalId);
}

/** O negócio aberto do cliente, ou a recusa que manda abrir antes. */
export async function exigirNegocio(c: pg.PoolClient, olham: QuemOlhaNegocios[], conversaId: string) {
  const cliente = await clienteDaConversa(c, conversaId);
  const n = await negocioAberto(c, olham, cliente, true);
  if (!n) throw new RecusaDeVendas(SEM_NEGOCIO);
  return { cliente, negocio: n };
}

/** M9-09: o cliente da conversa (o negócio aberto dele) entra numa cadência de follow-up. */
export async function colocarClienteNaCadencia(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  conversaId: string,
  cadenciaId: string,
) {
  const { negocio } = await exigirNegocio(c, olham, conversaId);
  return { negocio, inscricao: await entrarNaCadencia(c, negocio.id, cadenciaId, "agente", autor) };
}

export async function moverNegocioDoCliente(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  conversaId: string,
  etapaId: string,
) {
  const { negocio } = await exigirNegocio(c, olham, conversaId);
  return moverNegocio(c, olham, autor, negocio.id, { etapaId }, true);
}

export async function atualizarNegocioDoCliente(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  conversaId: string,
  m: { valorCentavos?: number | null; previsaoDeFechamento?: string | null },
) {
  const { negocio } = await exigirNegocio(c, olham, conversaId);
  return mudarNegocio(c, olham, autor, negocio.id, {
    ...(m.valorCentavos !== undefined ? { valorCentavos: m.valorCentavos } : {}),
    ...(m.previsaoDeFechamento !== undefined ? { previsaoDeFechamento: m.previsaoDeFechamento } : {}),
  });
}

/** O vendedor da reunião: o responsável pelo negócio (pessoa ativa) ou o vendedor padrão, que vira o responsável. */
async function vendedorDaReuniao(
  c: pg.PoolClient,
  negocio: Negocio | null,
): Promise<{ pessoaId: string; nome: string; viraResponsavel: boolean }> {
  if (negocio?.responsavel?.tipo === "pessoa" && (await ativa(c, negocio.responsavel.pessoaId))) {
    const pessoaId = negocio.responsavel.pessoaId;
    return { pessoaId, nome: await nomeDaPessoa(c, pessoaId), viraResponsavel: false };
  }
  const padrao = (await buscarPerfil(c)).vendedorPadraoId;
  if (!padrao || !(await ativa(c, padrao)))
    throw new RecusaDeVendas(
      "A empresa não tem um vendedor padrão ativo (Vendas > Configurações): passe a conversa para uma pessoa.",
    );
  return { pessoaId: padrao, nome: await nomeDaPessoa(c, padrao), viraResponsavel: true };
}

/** Até quantos dias à frente o agente marca reunião. */
export const DIAS_PARA_MARCAR = 60;
/** A reunião começa pelo menos uma hora depois de agora. */
const ANTECEDENCIA_MS = 60 * 60_000;
const PASSO_EM_MINUTOS = 30;

const DIAS_DA_SEMANA = ["", "segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];

function diaDaSemanaIso(dia: string): number {
  const [a, m, d] = dia.split("-").map(Number) as [number, number, number];
  const js = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return js === 0 ? 7 : js;
}

const emMinutos = (hora: string) => {
  const [h, m] = hora.split(":").map(Number) as [number, number];
  return h * 60 + m;
};
const emHora = (minutos: number) =>
  `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;

interface Livres {
  vendedor: { pessoaId: string; nome: string; viraResponsavel: boolean };
  dia: string;
  duracaoEmMinutos: number;
  fuso: string;
  horarios: string[];
  mensagem?: string;
}

async function calcularLivres(
  c: pg.PoolClient,
  cliente: ClienteDaConversa,
  negocio: Negocio | null,
  dia: string,
  agora: Date,
): Promise<Livres> {
  const vendedor = await vendedorDaReuniao(c, negocio);
  const fuso = await fusoDaEmpresa(c);
  const duracao = (await buscarPerfil(c)).duracaoDaReuniao;
  const base = { vendedor, dia, duracaoEmMinutos: duracao, fuso };
  const hoje = diaNoFuso(agora, fuso);
  if (dia < hoje) throw new RecusaDeVendas("Esse dia já passou.");
  const limite = new Date(Date.parse(`${hoje}T00:00:00Z`) + DIAS_PARA_MARCAR * 86_400_000)
    .toISOString()
    .slice(0, 10);
  if (dia > limite) throw new RecusaDeVendas(`Marque para os próximos ${DIAS_PARA_MARCAR} dias.`);
  const h = cliente.horario;
  if (!h.dias.includes(diaDaSemanaIso(dia)))
    return {
      ...base,
      horarios: [],
      mensagem: `O canal não atende nesse dia. Dias de atendimento: ${h.dias.map((d) => DIAS_DA_SEMANA[d]).join(", ")}.`,
    };
  const ocupados = (
    await listarAgenda(c, [{ pessoaId: vendedor.pessoaId, alcance: "tudo", areas: [] }], {
      de: dia,
      ate: dia,
      pessoas: [vendedor.pessoaId],
      fuso,
    })
  )
    .filter((o) => o.minhaResposta !== "nao_vou")
    .map((o) => ({ de: Date.parse(o.inicioEm), ate: Date.parse(o.fimEm) }));
  // M13-03: o horário do canal só vale dentro do expediente do vendedor, fora dos feriados e das ausências dele.
  const disponibilidade = (
    await disponibilidades(c, [vendedor.pessoaId], somarDias(dia, -1), somarDias(dia, 1))
  ).get(vendedor.pessoaId);
  const feriados = await feriadosEntre(c, somarDias(dia, -1), somarDias(dia, 1));
  const feriado = disponibilidade?.segueFeriados ? feriados.get(dia) : undefined;
  if (feriado) return { ...base, horarios: [], mensagem: `É feriado (${feriado}): ofereça outro dia.` };
  const horarios: string[] = [];
  for (let m = emMinutos(h.inicio); m + duracao <= emMinutos(h.fim); m += PASSO_EM_MINUTOS) {
    const de = momentoNoFuso(dia, emHora(m), fuso).getTime();
    const ate = de + duracao * 60_000;
    if (de < agora.getTime() + ANTECEDENCIA_MS) continue;
    if (ocupados.some((o) => o.de < ate && o.ate > de)) continue;
    if (disponibilidade && avisoDoHorario(disponibilidade, feriados, new Date(de), new Date(ate)) !== null)
      continue;
    horarios.push(emHora(m));
  }
  return {
    ...base,
    horarios,
    ...(horarios.length === 0 ? { mensagem: "Nenhum horário livre nesse dia: ofereça outro dia." } : {}),
  };
}

export async function horariosLivres(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  conversaId: string,
  dia: string,
  agora = new Date(),
) {
  const cliente = await clienteDaConversa(c, conversaId);
  const negocio = await negocioAberto(c, olham, cliente);
  const l = await calcularLivres(c, cliente, negocio, dia, agora);
  return {
    vendedor: l.vendedor.nome,
    dia: l.dia,
    duracaoEmMinutos: l.duracaoEmMinutos,
    horarios: l.horarios,
    ...(l.mensagem ? { mensagem: l.mensagem } : {}),
  };
}

/**
 * M13-05: o link de agendamento do vendedor da reunião (o responsável pelo negócio ou o vendedor padrão). Sem o link
 * ligado, diz para oferecer os horários como antes.
 */
export async function linkDoVendedor(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  conversaId: string,
  o: OpcoesDoAgendamento,
): Promise<{ vendedor: string; link: string | null; duracaoEmMinutos?: number; mensagem: string }> {
  const cliente = await clienteDaConversa(c, conversaId);
  const negocio = await negocioAberto(c, olham, cliente);
  const vendedor = await vendedorDaReuniao(c, negocio);
  const l = await linkLigadoDaPessoa(c, o, vendedor.pessoaId);
  return l
    ? {
        vendedor: vendedor.nome,
        link: l.url,
        duracaoEmMinutos: l.duracaoEmMinutos,
        mensagem: "Mande o link ao cliente: ele escolhe o horário e recebe o convite por e-mail.",
      }
    : {
        vendedor: vendedor.nome,
        link: null,
        mensagem:
          "O vendedor ainda não ligou o link de agendamento. Ofereça os horários com horarios_livres.",
      };
}

/**
 * Marca a reunião na agenda do vendedor, num horário livre, e liga ao negócio (na linha do tempo). O vendedor recebe o
 * aviso como um convite; sem responsável pelo negócio, o vendedor padrão vira o responsável. Uma reunião futura já
 * marcada para o negócio impede outra (mudar fica com uma pessoa).
 */
export async function marcarReuniao(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: { pessoaId: string | null; agenteId: string },
  conversaId: string,
  e: { dia: string; hora: string; titulo?: string },
  agora = new Date(),
): Promise<{
  eventoId: string;
  negocioId: string;
  dia: string;
  hora: string;
  fim: string;
  vendedor: string;
}> {
  const { cliente, negocio } = await exigirNegocio(c, olham, conversaId);
  const jaMarcada = await c.query<{ inicio_em: Date; fuso: string }>(
    `select ev.inicio_em, ev.fuso from acontecimentos_de_negocio a
       join eventos ev on ev.id = (a.detalhes->>'eventoId')::uuid and ev.empresa_id = a.empresa_id
      where a.negocio_id = $1 and a.empresa_id = empresa_ativa() and a.tipo = 'marcou_reuniao'
        and ev.situacao = 'marcado' and ev.inicio_em > $2
      order by ev.inicio_em limit 1`,
    [negocio.id, agora.toISOString()],
  );
  const marcada = jaMarcada.rows[0];
  if (marcada) {
    const quando = new Intl.DateTimeFormat("pt-BR", {
      timeZone: marcada.fuso,
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(marcada.inicio_em);
    throw new RecusaDeVendas(
      `Já há reunião marcada para este negócio (${quando}). Para mudar, passe a conversa para uma pessoa.`,
    );
  }
  // Duas conversas ao mesmo tempo não marcam o mesmo vendedor no mesmo horário.
  const quem = await vendedorDaReuniao(c, negocio);
  await c.query(
    "select pg_advisory_xact_lock(hashtextextended(empresa_ativa()::text || ':agenda-do-vendedor:' || $1, 0))",
    [quem.pessoaId],
  );
  const livres = await calcularLivres(c, cliente, negocio, e.dia, agora);
  if (!livres.horarios.includes(e.hora))
    throw new RecusaDeVendas("Esse horário não está livre: veja horarios_livres de novo e ofereça outro.");
  const vendedor = livres.vendedor;
  const fim = emHora(emMinutos(e.hora) + livres.duracaoEmMinutos);
  const agente = await c.query<{ nome: string }>(
    "select nome from agentes where id = $1 and empresa_id = empresa_ativa()",
    [autor.agenteId],
  );
  const nomeDoAgente = agente.rows[0]?.nome ?? "O agente";
  const evento = await criarEvento(
    c,
    { pessoaId: vendedor.pessoaId },
    {
      titulo: (e.titulo?.trim() || `Reunião com ${cliente.contatoNome}`).slice(0, 200),
      descricao: `Marcada por ${nomeDoAgente} na conversa com ${cliente.contatoNome} (canal ${cliente.canalNome}).\nNegócio: ${negocio.titulo} (/vendas/negocios/${negocio.id})\nConversa: /conversas/${conversaId}`,
      inicio: { dia: e.dia, hora: e.hora },
      fim: { dia: e.dia, hora: fim },
      fuso: livres.fuso,
      participantes: [vendedor.pessoaId],
    },
    autor.agenteId,
  );
  // O vendedor padrão vira o responsável pelo caminho normal (com as permissões de quem responde pelo agente).
  if (vendedor.viraResponsavel)
    await mudarNegocio(c, olham, autor, negocio.id, {
      responsavel: { tipo: "pessoa", pessoaId: vendedor.pessoaId },
    });
  await registrarAcontecimento(c, negocio.id, "marcou_reuniao", autor, {
    detalhes: { eventoId: evento.id, dia: e.dia, hora: e.hora },
  });
  // O vendedor é quem "criou" o evento na agenda (não recebe convite): o aviso sai aqui, como um convite.
  await avisarPessoas(c, {
    tipo: "convite_de_evento",
    texto: `${nomeDoAgente} marcou uma reunião com ${cliente.contatoNome}: ${quandoEmTexto(evento)}.`,
    link: `/agenda/${evento.id}`,
    para: [vendedor.pessoaId],
  });
  return {
    eventoId: evento.id,
    negocioId: negocio.id,
    dia: e.dia,
    hora: e.hora,
    fim,
    vendedor: vendedor.nome,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Itens e desconto no negócio do cliente (M9-07, decisão 0075)

/** Põe os itens do catálogo no negócio aberto do cliente (troca a lista; o valor vira a soma, sem desconto). */
export async function itensDoNegocioDoCliente(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  conversaId: string,
  itens: { itemId: string; quantidade: number }[],
) {
  const { negocio } = await exigirNegocio(c, olham, conversaId);
  return mudarNegocio(c, olham, autor, negocio.id, {
    itens: itens.map((i) => ({ itemId: i.itemId, quantidade: i.quantidade, descontoPorcento: 0 })),
  });
}

export interface LimitesDeNegociacao {
  descontoMaximoPorcento: number | null;
  valorMinimoCentavos: number | null;
}

/** O valor do negócio com o mesmo desconto em todos os itens. */
const valorComDesconto = (n: Negocio, d: number) =>
  Math.round(n.itens.reduce((s, i) => s + i.precoCentavos * i.quantidade * (1 - d / 100), 0));

/**
 * O desconto (o mesmo % em todos os itens) no negócio aberto do cliente. Dentro dos limites (desconto máximo e valor
 * mínimo), ou já aprovado por uma pessoa, aplica; senão devolve o pedido de aprovação a fazer, com o resumo (o
 * contato, o negócio e os valores).
 */
export async function oferecerDesconto(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  conversaId: string,
  pedido: { descontoPorcento: number; motivo: string },
  limites: LimitesDeNegociacao,
  aprovado: boolean,
): Promise<
  | { tipo: "aplicado"; negocioId: string; valorCentavos: number }
  | { tipo: "pedir_aprovacao"; resumo: string; motivoDoLimite: string }
> {
  const { cliente, negocio } = await exigirNegocio(c, olham, conversaId);
  if (negocio.itens.length === 0)
    throw new RecusaDeVendas(
      "O negócio ainda não tem itens do catálogo: ponha antes com itens_do_negocio_do_cliente.",
    );
  const d = pedido.descontoPorcento;
  const novo = valorComDesconto(negocio, d);
  const cheio = valorComDesconto(negocio, 0);
  const acima =
    limites.descontoMaximoPorcento === null
      ? "você não tem limite de desconto"
      : d > limites.descontoMaximoPorcento
        ? `o seu limite é ${limites.descontoMaximoPorcento.toLocaleString("pt-BR")}%`
        : limites.valorMinimoCentavos !== null && novo < limites.valorMinimoCentavos
          ? `o negócio não pode ficar abaixo de ${reais(limites.valorMinimoCentavos)}`
          : null;
  if (acima && !aprovado)
    return {
      tipo: "pedir_aprovacao",
      motivoDoLimite: acima,
      resumo: `Desconto de ${d.toLocaleString("pt-BR")}% para ${cliente.contatoNome} no negócio “${negocio.titulo.slice(0, 80)}” (de ${reais(cheio)} para ${reais(novo)})`,
    };
  const feito = await mudarNegocio(c, olham, autor, negocio.id, {
    itens: negocio.itens.map((i) => ({ itemId: i.itemId, quantidade: i.quantidade, descontoPorcento: d })),
  });
  if (!feito) throw new RecusaDeVendas("O negócio do cliente não está mais ao seu alcance.");
  // M9-11: a linha do tempo guarda o % do desconto (o resumo diário da venda sem humano conta os descontos dados).
  if (feito.campos.length > 0)
    await c.query(
      `update acontecimentos_de_negocio set detalhes = detalhes || jsonb_build_object('descontoPorcento', $2::numeric)
        where id = (select id from acontecimentos_de_negocio where negocio_id = $1 and empresa_id = empresa_ativa()
                      and tipo = 'mudou' order by criado_em desc, id desc limit 1)`,
      [negocio.id, d],
    );
  return { tipo: "aplicado", negocioId: negocio.id, valorCentavos: feito.negocio.valorCentavos ?? novo };
}
