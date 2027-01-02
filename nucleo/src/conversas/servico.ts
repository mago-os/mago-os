/**
 * Conversas com contatos (M8-01, decisão 0051). Quem vê vem do alcance do módulo "conversas": tudo; equipe (as
 * conversas dos canais da área da pessoa, as dos canais sem equipe e as de que ela é dona); meus (só as de que é
 * dona). O banco isola as empresas. Cada função recebe uma lista de quem olha: na tela é a pessoa; no agente, quem
 * pediu e o responsável por ele (vale o menor dos dois, M4-04).
 */

import { randomBytes } from "node:crypto";
import {
  type Alcance,
  type CabecalhoDoEmail,
  type Canal,
  type ConversaComContato,
  type FiltroDeConversas,
  type MensagemDaConversa,
  type MensagemQueChegou,
  MINUTOS_DE_FOLGA_DEPOIS_DE_RESOLVER,
  MINUTOS_ENTRE_AVISOS_DA_CONVERSA,
  type MotivoDaPassagem,
  type PessoaNaConversa,
  type ProvedorDeCanal,
  type ResumoDaConversa,
  type SituacaoDaTranscricao,
} from "@mago-os/contratos";
import type pg from "pg";
import { mensagemDoClienteNaConversa } from "../atendimento/conversas.ts";
import { criarAviso } from "../avisos/index.ts";
import { areasDaAcao, type PermissoesNaEmpresa } from "../permissoes/verificar.ts";
import { negocioParaContatoNovo } from "../vendas/servico.ts";
import { formasDoTelefone, telefoneInternacional } from "./telefone.ts";

/** Recusa com texto para a tela e para o agente. */
export class RecusaDasConversas extends Error {}

export interface QuemOlhaConversas {
  pessoaId: string;
  alcance: Alcance;
  /** As áreas que "equipe" cobre (decisão 0068): a pessoa pode estar em várias. */
  areas: string[];
  /**
   * M13-06 (decisão 0157, pergunta H): o canal "só da área" fica só para o administrador e para quem é da área dele.
   * Sem estes campos (trabalho do sistema), a regra não se aplica.
   */
  administrador?: boolean;
  minhasAreas?: string[];
}

/** A regra do canal "só da área" (pergunta H da decisão 0157): o canal é visto por quem olha? */
export function vePeloCanalRestrito(
  q: QuemOlhaConversas,
  canal: { soDaArea: boolean; area: string | null },
): boolean {
  if (!canal.soDaArea || q.administrador === undefined || q.administrador) return true;
  return canal.area !== null && (q.minhasAreas ?? []).includes(canal.area);
}

export type AcaoNasConversas = "ver" | "criar" | "editar" | "excluir";

export function quemOlhaConversas(
  p: PermissoesNaEmpresa,
  pessoaId: string,
  acao: AcaoNasConversas,
): QuemOlhaConversas {
  return {
    pessoaId,
    alcance: p.modulos.get("conversas")?.acoes[acao] ?? "nada",
    areas: areasDaAcao(p, "conversas", acao),
    administrador: p.perfil === "administrador",
    minhasAreas: p.areas.map((a) => a.area),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A condição SQL (sobre a conversa "cv" e o canal "cn") das conversas que todos os que olham alcançam. Acrescenta
 * os valores em "valores". Alguém com "nada": nenhuma conversa.
 */
export function condicaoDasConversas(
  olham: QuemOlhaConversas[],
  valores: unknown[],
  cv = "cv",
  cn = "cn",
): string {
  const v = (x: unknown) => {
    valores.push(x);
    return `$${valores.length}`;
  };
  const partes = olham.map((q) => {
    if (q.alcance === "nada") return "false";
    // O canal "só da área" (M13-06): fora dele, nem o dono da conversa vê, a não ser o administrador.
    const restrito =
      q.administrador === undefined || q.administrador
        ? ""
        : ` and (not ${cn}.so_da_area or ${cn}.area = any(${v(q.minhasAreas ?? [])}::text[]))`;
    if (q.alcance === "tudo") return restrito ? `(true${restrito})` : "true";
    const minhas = `${cv}.dono_id = ${v(q.pessoaId)}::uuid`;
    if (q.alcance === "meus") return `((${minhas})${restrito})`;
    const daEquipe = q.areas.length === 0 ? "false" : `${cn}.area = any(${v(q.areas)}::text[])`;
    return `((${minhas} or ${cn}.area is null or ${daEquipe})${restrito})`;
  });
  return partes.length === 0 ? "false" : `(${partes.join(" and ")})`;
}

interface LinhaDaConversa {
  id: string;
  por_email: boolean;
  assunto: string | null;
  empresa_id: string;
  canal_id: string;
  canal_nome: string;
  canal_provedor: ProvedorDeCanal;
  canal_situacao: Canal["situacao"];
  contato_id: string;
  contato_nome: string;
  contato_identificado: boolean;
  identificador: string;
  mais_de_um_contato: boolean;
  dono_id: string | null;
  com_agente: boolean;
  situacao: ConversaComContato["situacao"];
  ultimo_a_responder: ConversaComContato["ultimoAResponder"];
  ultima_mensagem_em: Date | null;
  aberta_em: Date;
  resolvida_em: Date | null;
  resolvida_por: string | null;
  passada_em: Date | null;
  motivo_da_passagem: MotivoDaPassagem | null;
  resumo_da_passagem: string | null;
  escalada_em: Date | null;
  passagem_respondida: boolean;
  pode_ser_contato_id: string | null;
  idioma_do_cliente: string | null;
  agente_atual_id: string | null;
  agente_atual_nome: string | null;
  agente_especialista: boolean;
}

const COLUNAS = `cv.id, cv.empresa_id, cv.canal_id, cn.nome as canal_nome, cn.provedor as canal_provedor,
  cn.situacao as canal_situacao, cv.contato_id, k.nome as contato_nome, k.identificado as contato_identificado,
  cv.identificador, cv.mais_de_um_contato, cv.dono_id, cv.com_agente, cv.situacao, cv.ultimo_a_responder,
  cv.ultima_mensagem_em, cv.aberta_em, cv.resolvida_em, cv.resolvida_por, cv.passada_em, cv.motivo_da_passagem,
  cv.resumo_da_passagem, cv.escalada_em, cv.pode_ser_contato_id, cv.idioma_do_cliente, cv.por_email, cv.assunto, ag.id as agente_atual_id, ag.nome as agente_atual_nome,
  (cv.agente_atual_id is not null) as agente_especialista,
  (cv.passada_em is not null and exists (select 1 from mensagens_com_contatos mp where mp.conversa_id = cv.id
     and mp.empresa_id = cv.empresa_id and mp.direcao = 'saiu' and mp.autor = 'pessoa'
     and mp.enviada_em > cv.passada_em)) as passagem_respondida`;

// Quem atende (M9-07): o especialista da conversa, ou o agente geral do canal.
const DE = `conversas_com_contatos cv
  join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
  join contatos k on k.id = cv.contato_id and k.empresa_id = cv.empresa_id
  left join agentes ag on ag.id = coalesce(cv.agente_atual_id, agente_geral_do_canal(cn.id)) and ag.empresa_id = cv.empresa_id`;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function paraConversa(l: LinhaDaConversa): ConversaComContato {
  return {
    id: l.id,
    empresaId: l.empresa_id,
    canal: { id: l.canal_id, nome: l.canal_nome, provedor: l.canal_provedor, situacao: l.canal_situacao },
    contatoId: l.contato_id,
    contatoNome: l.contato_nome,
    contatoIdentificado: l.contato_identificado,
    identificador: l.identificador,
    maisDeUmContato: l.mais_de_um_contato,
    donoId: l.dono_id,
    comAgente: l.com_agente,
    situacao: l.situacao,
    ultimoAResponder: l.ultimo_a_responder,
    ultimaMensagemEm: iso(l.ultima_mensagem_em),
    abertaEm: l.aberta_em.toISOString(),
    resolvidaEm: iso(l.resolvida_em),
    resolvidaPor: l.resolvida_por,
    podeSerContatoId: l.pode_ser_contato_id,
    idiomaDoCliente: l.idioma_do_cliente,
    agenteAtual:
      l.com_agente && l.agente_atual_id
        ? { id: l.agente_atual_id, nome: l.agente_atual_nome ?? "", especialista: l.agente_especialista }
        : null,
    // M13-06: no e-mail, cada troca tem o seu assunto.
    ...(l.por_email ? { assunto: l.assunto } : {}),
    passagem:
      l.passada_em && l.motivo_da_passagem
        ? {
            em: l.passada_em.toISOString(),
            motivo: l.motivo_da_passagem,
            resumo: l.resumo_da_passagem,
            escaladaEm: iso(l.escalada_em),
            respondida: l.passagem_respondida,
          }
        : null,
  };
}

/** A lista de conversas que todos os que olham veem, da mais recente para a mais antiga (até "limite"). */
export async function listarConversas(
  c: pg.PoolClient,
  olham: QuemOlhaConversas[],
  filtro: FiltroDeConversas,
  limite = 200,
): Promise<ResumoDaConversa[]> {
  const valores: unknown[] = [];
  const v = (x: unknown) => {
    valores.push(x);
    return `$${valores.length}`;
  };
  const partes = [condicaoDasConversas(olham, valores)];
  if (filtro.situacoes) partes.push(`cv.situacao = any(${v(filtro.situacoes)}::text[])`);
  if (filtro.canalId) partes.push(`cv.canal_id = ${v(filtro.canalId)}::uuid`);
  if (filtro.contatoId) partes.push(`cv.contato_id = ${v(filtro.contatoId)}::uuid`);
  if (filtro.donoId === "sem") partes.push("cv.dono_id is null");
  else if (filtro.donoId) partes.push(`cv.dono_id = ${v(filtro.donoId)}::uuid`);
  if (filtro.comAgente !== undefined) partes.push(`cv.com_agente = ${v(filtro.comAgente)}`);
  if (filtro.porEmail !== undefined) partes.push(`cv.por_email = ${v(filtro.porEmail)}`);
  // Busca (M8-04): o nome do contato (com erro de digitação), o telefone e o texto das mensagens, sem acento.
  if (filtro.texto) {
    const Q = `para_busca(${v(filtro.texto)}::text)`;
    const contem = `('%' || replace(replace(replace(${Q}, '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%')`;
    const digitos = filtro.texto.replace(/[\s().+-]/g, "");
    const noTelefone = /^[0-9]{4,15}$/.test(digitos)
      ? ` or cv.identificador like '%' || ${v(digitos)} || '%'`
      : "";
    // M13-06: no e-mail, também o assunto da troca e o endereço de quem escreveu.
    partes.push(`(para_busca(k.nome) like ${contem} or ${Q} <% para_busca(k.nome)${noTelefone}
       or (cv.por_email and (para_busca(coalesce(cv.assunto, '')) like ${contem} or lower(cv.identificador) like ${contem}))
       or exists (select 1 from mensagens_com_contatos mt where mt.conversa_id = cv.id and mt.empresa_id = cv.empresa_id
                    and para_busca(coalesce(mt.texto, '')) like ${contem}))`);
  }
  const r = await c.query<
    LinhaDaConversa & { ultima_autor: string | null; ultima_tipo: string | null; ultima_texto: string | null }
  >(
    `select ${COLUNAS}, u.autor as ultima_autor, u.tipo as ultima_tipo, left(u.texto, 140) as ultima_texto
       from ${DE}
       left join lateral (select m.autor, m.tipo, m.texto from mensagens_com_contatos m
                           where m.conversa_id = cv.id and m.empresa_id = cv.empresa_id and m.direcao <> 'interna'
                           order by m.enviada_em desc, m.id desc limit 1) u on true
      where cv.empresa_id = empresa_ativa() and ${partes.join(" and ")}
      order by coalesce(cv.ultima_mensagem_em, cv.aberta_em) desc, cv.id desc
      limit ${Math.max(1, Math.min(limite, 500))}`,
    valores,
  );
  return r.rows.map((l) => ({
    conversa: paraConversa(l),
    ultimaMensagem: l.ultima_autor
      ? {
          autor: l.ultima_autor as MensagemDaConversa["autor"],
          tipo: l.ultima_tipo as MensagemDaConversa["tipo"],
          trecho: l.ultima_texto,
        }
      : null,
  }));
}

/** A conversa, se todos os que olham a alcançam. "Para mudar" trava a linha até o fim da transação. */
export async function buscarConversa(
  c: pg.PoolClient,
  olham: QuemOlhaConversas[],
  id: string,
  paraMudar = false,
): Promise<ConversaComContato | null> {
  if (!UUID.test(id)) return null;
  const valores: unknown[] = [id];
  const alcance = condicaoDasConversas(olham, valores);
  const r = await c.query<LinhaDaConversa>(
    `select ${COLUNAS} from ${DE}
      where cv.id = $1 and cv.empresa_id = empresa_ativa() and ${alcance} ${paraMudar ? "for update of cv" : ""}`,
    valores,
  );
  const l = r.rows[0];
  return l ? paraConversa(l) : null;
}

interface LinhaDaMensagem {
  id: string;
  conversa_id: string;
  direcao: MensagemDaConversa["direcao"];
  autor: MensagemDaConversa["autor"];
  autor_pessoa_id: string | null;
  autor_agente_id: string | null;
  tipo: MensagemDaConversa["tipo"];
  texto: string | null;
  enviada_em: Date;
  pelo_celular: boolean;
  entrega: MensagemDaConversa["entrega"];
  motivo_da_falha: string | null;
  arquivo: MensagemDaConversa["arquivo"];
  pagina_url: string | null;
  pagina_titulo: string | null;
  transcricao: string | null;
  transcricao_situacao: SituacaoDaTranscricao | null;
  chave_de_api_id: string | null;
  voz: string | null;
  traducao: string | null;
  reacao_da_equipe: string | null;
  reacao_da_equipe_por: string | null;
  reacao_do_contato: string | null;
  pode_reagir: boolean;
  email: CabecalhoDoEmail | null;
  tem_html: boolean;
}

const paraMensagem = (l: LinhaDaMensagem): MensagemDaConversa => ({
  id: l.id,
  conversaId: l.conversa_id,
  direcao: l.direcao,
  autor: l.autor,
  autorPessoaId: l.autor_pessoa_id,
  autorAgenteId: l.autor_agente_id,
  tipo: l.tipo,
  texto: l.texto,
  enviadaEm: l.enviada_em.toISOString(),
  peloCelular: l.pelo_celular,
  entrega: l.entrega,
  motivoDaFalha: l.motivo_da_falha,
  arquivo: l.arquivo,
  pagina: l.pagina_url ? { url: l.pagina_url, titulo: l.pagina_titulo } : null,
  transcricao: l.transcricao_situacao ? { situacao: l.transcricao_situacao, texto: l.transcricao } : null,
  ...(l.chave_de_api_id ? { pelaApi: true as const } : {}),
  ...(l.voz ? { voz: l.voz } : {}),
  ...(l.traducao ? { traducao: l.traducao } : {}),
  ...(l.reacao_da_equipe || l.reacao_do_contato
    ? {
        reacoes: {
          ...(l.reacao_da_equipe
            ? { equipe: { emoji: l.reacao_da_equipe, pessoaId: l.reacao_da_equipe_por } }
            : {}),
          ...(l.reacao_do_contato ? { contato: { emoji: l.reacao_do_contato } } : {}),
        },
      }
    : {}),
  ...(l.pode_reagir ? { podeReagir: true as const } : {}),
  // M13-06: os cabeçalhos do e-mail e se ele tem a versão formatada (a tela pede à parte).
  ...(l.email ? { email: l.email } : {}),
  ...(l.tem_html ? { temHtml: true as const } : {}),
});

/** As últimas mensagens da conversa (já conferida), na ordem em que aconteceram. */
export async function mensagensDaConversa(
  c: pg.PoolClient,
  conversaId: string,
  limite = 200,
): Promise<MensagemDaConversa[]> {
  const r = await c.query<LinhaDaMensagem>(
    `select * from (
       select m.id, m.conversa_id, m.direcao, m.autor, m.autor_pessoa_id, m.autor_agente_id, m.tipo, m.texto,
              m.enviada_em, m.pelo_celular, m.entrega, m.motivo_da_falha, m.pagina_url, m.pagina_titulo,
              m.transcricao, m.transcricao_situacao, m.chave_de_api_id, m.voz, m.traducao,
              m.reacao_da_equipe, m.reacao_da_equipe_por, m.reacao_do_contato, m.email, (m.html is not null) as tem_html,
              (m.direcao = 'chegou' and m.id_no_provedor is not null and exists (select 1 from canais_de_contato cr
                 where cr.id = m.canal_id and cr.empresa_id = m.empresa_id and cr.provedor = 'evolution')) as pode_reagir,
              (select json_build_object('id', a.id, 'nome', a.nome, 'tipo', a.tipo, 'tamanho', a.tamanho,
                                        'situacao', a.situacao)
                 from arquivos_de_conversa a where a.mensagem_id = m.id and a.empresa_id = m.empresa_id) as arquivo
         from mensagens_com_contatos m where m.conversa_id = $1 and m.empresa_id = empresa_ativa()
        order by enviada_em desc, id desc limit ${Math.max(1, Math.min(limite, 1000))}) m
      order by enviada_em, id`,
    [conversaId],
  );
  return r.rows.map(paraMensagem);
}

/**
 * As pessoas da equipe que aparecem nas conversas (decisão 0066, ajuste de 01/12/2026): as que escreveram mensagens
 * ou notas (com "comMensagens"), a dona atual e quem resolveu. Vem com a conversa para todos que a veem, mesmo quem
 * não vê a lista de pessoas, e por isso leva só o id, o primeiro nome e a posição da cor. A posição é a ordem de
 * entrada na empresa (o id do vínculo nasce em ordem de tempo), contada sobre todas as pessoas da empresa, inclusive
 * as desligadas: é a mesma para todos que olham. As conversas já foram conferidas por quem chama.
 */
export async function pessoasDasConversas(
  c: pg.PoolClient,
  conversaIds: readonly string[],
  comMensagens: boolean,
): Promise<PessoaNaConversa[]> {
  if (conversaIds.length === 0) return [];
  const r = await c.query<{ id: string; nome: string; posicao: number }>(
    `with ordem as (
       select v.pessoa_id, (row_number() over (order by v.id) - 1)::int as posicao
         from vinculos v where v.empresa_id = empresa_ativa()),
     nas_conversas as (
       select cv.dono_id as pessoa_id from conversas_com_contatos cv
        where cv.id = any($1::uuid[]) and cv.empresa_id = empresa_ativa()
       union
       select cv.resolvida_por from conversas_com_contatos cv
        where cv.id = any($1::uuid[]) and cv.empresa_id = empresa_ativa()
       union
       select m.autor_pessoa_id from mensagens_com_contatos m
        where $2 and m.conversa_id = any($1::uuid[]) and m.empresa_id = empresa_ativa())
     select p.id, p.nome, o.posicao
       from nas_conversas n
       join ordem o on o.pessoa_id = n.pessoa_id
       join pessoas p on p.id = n.pessoa_id
      order by o.posicao`,
    [conversaIds, comMensagens],
  );
  return r.rows.map((l) => ({
    id: l.id,
    primeiroNome: l.nome.trim().split(/\s+/)[0] || l.nome,
    posicao: l.posicao,
  }));
}

/** A conversa resolvida logo antes desta, do mesmo contato no mesmo canal (o contexto da "conversa anterior"). */
export async function conversaAnterior(
  c: pg.PoolClient,
  olham: QuemOlhaConversas[],
  conversa: ConversaComContato,
): Promise<ConversaComContato | null> {
  const valores: unknown[] = [conversa.canal.id, conversa.contatoId, conversa.abertaEm, conversa.id];
  const alcance = condicaoDasConversas(olham, valores);
  const r = await c.query<LinhaDaConversa>(
    `select ${COLUNAS} from ${DE}
      where cv.empresa_id = empresa_ativa() and cv.canal_id = $1 and cv.contato_id = $2
        and cv.aberta_em <= $3 and cv.id <> $4 and cv.situacao = 'resolvida' and ${alcance}
      order by cv.aberta_em desc, cv.id desc limit 1`,
    valores,
  );
  const l = r.rows[0];
  return l ? paraConversa(l) : null;
}

// Canais -------------------------------------------------------------------------------------------------------

interface LinhaDoCanal {
  id: string;
  empresa_id: string;
  nome: string;
  provedor: ProvedorDeCanal;
  situacao: Canal["situacao"];
  identificador: string | null;
  area: string | null;
  agente_id: string | null;
  criado_por: string;
  criado_em: Date;
  modo: NonNullable<Canal["modo"]>;
  instrucoes: string | null;
  horario: NonNullable<Canal["horario"]>;
  mensagem_fora_do_horario: string;
  limite_de_autonomia: number;
  sugestoes_sem_edicao: number;
  assuntos_para_pessoas: string[];
  prazo_para_assumir: number;
  mensagem_de_passagem: string;
  sugerir_com_pessoa: boolean;
  finalidade: "clientes" | "equipe" | "clientes_e_equipe";
  chave_publica: string | null;
  dominios: string[];
  cor: string;
  posicao: "direita" | "esquerda";
  boas_vindas: string;
  politica_url: string | null;
  whatsapp_canal_id: string | null;
  nomes_no_balao: NonNullable<Canal["nomesNoBalao"]>;
  mostrar_central: boolean;
  assinatura_no_whatsapp: NonNullable<Canal["assinaturaNoWhatsapp"]>;
  respostas_do_agente: NonNullable<Canal["respostasDoAgente"]>;
  idioma_padrao: NonNullable<Canal["idiomaPadrao"]>;
  responder_no_idioma_do_cliente: boolean;
  venda_sem_humano: boolean;
  valor_maximo_sem_humano_centavos: string | null;
  condicoes_sem_humano: string;
  resumo_sem_humano_para: string[];
  abre_chamado: boolean;
  categoria_do_chamado_id: string | null;
  fila_do_chamado_id: string | null;
  conexao_id: string | null;
  principal_da_caixa: boolean;
  so_da_area: boolean;
  assinatura_do_email: string | null;
}

const COLUNAS_DO_CANAL = `id, empresa_id, nome, provedor, situacao, identificador, area, agente_id, criado_por, criado_em,
  modo, instrucoes, horario, mensagem_fora_do_horario, limite_de_autonomia, sugestoes_sem_edicao,
  assuntos_para_pessoas, prazo_para_assumir, mensagem_de_passagem, sugerir_com_pessoa, finalidade, chave_publica, dominios, cor,
  posicao, boas_vindas, politica_url, whatsapp_canal_id, nomes_no_balao, assinatura_no_whatsapp, venda_sem_humano,
  valor_maximo_sem_humano_centavos, condicoes_sem_humano, resumo_sem_humano_para, abre_chamado, categoria_do_chamado_id,
  fila_do_chamado_id, mostrar_central, respostas_do_agente, idioma_padrao, responder_no_idioma_do_cliente,
  conexao_id, principal_da_caixa, so_da_area, assinatura_do_email`;

const paraCanal = (l: LinhaDoCanal): Canal => ({
  id: l.id,
  empresaId: l.empresa_id,
  nome: l.nome,
  provedor: l.provedor,
  situacao: l.situacao,
  identificador: l.identificador,
  area: l.area,
  agenteId: l.agente_id,
  modo: l.modo,
  instrucoes: l.instrucoes,
  horario: l.horario,
  mensagemForaDoHorario: l.mensagem_fora_do_horario,
  limiteDeAutonomia: l.limite_de_autonomia,
  sugestoesSemEdicao: l.sugestoes_sem_edicao,
  assuntosParaPessoas: l.assuntos_para_pessoas,
  prazoParaAssumir: l.prazo_para_assumir,
  mensagemDePassagem: l.mensagem_de_passagem,
  sugerirComPessoa: l.sugerir_com_pessoa,
  responderNoIdiomaDoCliente: l.responder_no_idioma_do_cliente,
  finalidade: l.finalidade,
  vendaSemHumano: l.venda_sem_humano
    ? {
        valorMaximoCentavos: Number(l.valor_maximo_sem_humano_centavos),
        condicoes: l.condicoes_sem_humano,
        quemRecebeOResumo: l.resumo_sem_humano_para,
      }
    : null,
  chamados: l.abre_chamado ? { categoriaId: l.categoria_do_chamado_id, filaId: l.fila_do_chamado_id } : null,
  ...(l.provedor === "evolution"
    ? { assinaturaNoWhatsapp: l.assinatura_no_whatsapp, respostasDoAgente: l.respostas_do_agente }
    : {}),
  idiomaPadrao: l.idioma_padrao,
  ...(l.provedor === "email"
    ? {
        ...(l.conexao_id ? { conexaoId: l.conexao_id } : {}),
        principalDaCaixa: l.principal_da_caixa,
        soDaArea: l.so_da_area,
        assinaturaDoEmail: l.assinatura_do_email,
      }
    : {}),
  ...(l.provedor === "site"
    ? {
        chavePublica: l.chave_publica,
        dominios: l.dominios,
        cor: l.cor,
        posicao: l.posicao,
        boasVindas: l.boas_vindas,
        politicaUrl: l.politica_url,
        whatsappCanalId: l.whatsapp_canal_id,
        nomesNoBalao: l.nomes_no_balao,
        mostrarCentral: l.mostrar_central,
      }
    : {}),
  criadoEm: l.criado_em.toISOString(),
});

/** Os canais da empresa (ou só um, pelo id; "para mudar" trava a linha até o fim da transação). */
export async function listarCanais(
  c: pg.PoolClient,
  so: { id: string; paraMudar?: boolean } | null = null,
): Promise<Canal[]> {
  const r = await c.query<LinhaDoCanal>(
    `select ${COLUNAS_DO_CANAL} from canais_de_contato where empresa_id = empresa_ativa()
      ${so ? "and id = $1" : ""} order by lower(nome), id ${so?.paraMudar ? "for update" : ""}`,
    so ? [so.id] : [],
  );
  return r.rows.map(paraCanal);
}

/**
 * Cadastra um canal (a tela de canais é a M8-02 e a M8-07). Um número fica preso a uma empresa só: o banco recusa o
 * número que já está em outro canal, de qualquer empresa.
 */
export async function criarCanal(
  c: pg.PoolClient,
  autorId: string,
  dados: {
    nome: string;
    provedor: ProvedorDeCanal;
    identificador?: string | null;
    area?: string | null;
    /** No balão do site (M8-07). */
    dominios?: string[];
    politicaUrl?: string | null;
    /** No e-mail (M13-06): a caixa, se é o canal principal dela, se só a área vê e a assinatura. */
    email?: { conexaoId: string; principal: boolean; soDaArea: boolean; assinatura: string | null };
  },
): Promise<Canal> {
  try {
    await c.query("savepoint criar_canal");
    const r = await c.query<LinhaDoCanal>(
      `insert into canais_de_contato (empresa_id, nome, provedor, identificador, area, criado_por, chave_publica,
                                      dominios, politica_url, situacao, conexao_id, principal_da_caixa, so_da_area,
                                      assinatura_do_email)
       values (empresa_ativa(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, coalesce($11, false), coalesce($12, false), $13)
       returning ${COLUNAS_DO_CANAL}`,
      [
        dados.nome.trim(),
        dados.provedor,
        dados.identificador ?? null,
        dados.area ?? null,
        autorId,
        dados.provedor === "site" ? novaChaveDoBalao() : null,
        dados.dominios ?? [],
        dados.politicaUrl ?? null,
        dados.provedor === "site" || dados.provedor === "email" ? "conectado" : "esperando_conexao",
        dados.email?.conexaoId ?? null,
        dados.email?.principal ?? null,
        dados.email?.soDaArea ?? null,
        dados.email?.assinatura ?? null,
      ],
    );
    await c.query("release savepoint criar_canal");
    return paraCanal(r.rows[0] as LinhaDoCanal);
  } catch (erro) {
    await c.query("rollback to savepoint criar_canal");
    if ((erro as { constraint?: string }).constraint === "canais_de_contato_numero_unico")
      throw new RecusaDasConversas(
        dados.provedor === "email"
          ? "Esse endereço de e-mail já está em outro canal."
          : "Esse número já está conectado em outro canal.",
      );
    if ((erro as { constraint?: string }).constraint === "canais_de_contato_um_principal_por_caixa")
      throw new RecusaDasConversas("Essa caixa já tem um canal principal.");
    throw erro;
  }
}

/** A chave pública do balão (M8-07): 22 letras e números ao acaso (cerca de 131 bits). */
export function novaChaveDoBalao(): string {
  const letras = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = randomBytes(44);
  let chave = "";
  for (const b of bytes) {
    if (b >= 248) continue; // 248 = 62 * 4: sem viés
    chave += letras[b % 62];
    if (chave.length === 22) return chave;
  }
  return novaChaveDoBalao();
}

// Achar o contato e receber a mensagem ------------------------------------------------------------------------

/**
 * O contato do telefone (decisão 0051, item 2), procurando também a forma com e sem o nono dígito: o contato em que o
 * telefone é o principal; empatado, o que tem o telefone marcado como WhatsApp; ainda empatado, o mais antigo. Os
 * juntados não aparecem (os identificadores passaram para o que ficou). "varios": o telefone está em mais de um.
 */
export async function acharContatoPeloTelefone(
  c: pg.PoolClient,
  telefone: string,
): Promise<{ contatoId: string; varios: boolean } | null> {
  const r = await c.query<{ contato_id: string }>(
    `select i.contato_id from identificadores_de_contato i
       join contatos k on k.id = i.contato_id and k.empresa_id = i.empresa_id and k.situacao <> 'juntado'
      where i.empresa_id = empresa_ativa() and i.tipo = 'telefone' and i.valor = any($1::text[])
      group by i.contato_id, k.criado_em
      order by bool_or(i.principal) desc, bool_or(i.whatsapp) desc, k.criado_em, i.contato_id`,
    [formasDoTelefone(telefone)],
  );
  const primeiro = r.rows[0];
  return primeiro ? { contatoId: primeiro.contato_id, varios: r.rows.length > 1 } : null;
}

/** O contato do visitante do site (M8-07), se ele já tiver um. */
async function contatoDoVisitante(
  c: pg.PoolClient,
  visitanteId: string,
): Promise<{ contatoId: string; varios: boolean } | null> {
  if (!UUID.test(visitanteId)) return null;
  const r = await c.query<{ contato_id: string | null }>(
    `select v.contato_id from visitantes_do_site v join contatos k on k.id = v.contato_id and k.empresa_id = v.empresa_id
      where v.id = $1 and v.empresa_id = empresa_ativa() and k.situacao = 'ativo'`,
    [visitanteId],
  );
  const id = r.rows[0]?.contato_id;
  return id ? { contatoId: id, varios: false } : null;
}

/** O endereço da página sem o que vem depois do "?" e do "#" (onde costumam ir e-mails e códigos), até 500 letras. */
export function paginaSemDados(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${u.origin}${u.pathname}`.slice(0, 500);
  } catch {
    return null;
  }
}

export interface MensagemRecebida {
  conversaId: string;
  contatoId: string;
  /** Nula quando a mensagem já tinha chegado (o provedor mandou o aviso de novo). */
  mensagemId: string | null;
  contatoNovo: boolean;
  conversaNova: boolean;
  /** Caiu na conversa resolvida, na folga depois de resolver. */
  naFolga: boolean;
}

/** O identificador de quem escreve: o telefone no formato internacional, ou o visitante do site. */
function identificadorDoContato(provedor: ProvedorDeCanal, bruto: string): string {
  if (provedor === "site") {
    if (!/^visitante:[0-9a-zA-Z_-]{8,80}$/.test(bruto))
      throw new RecusaDasConversas("Visitante do site sem identificação válida.");
    return bruto;
  }
  // O WhatsApp às vezes esconde o telefone atrás de um endereço LID (M8-03): sem o telefone, fica o LID.
  if (/^lid:[0-9]{5,40}$/.test(bruto)) return bruto;
  const telefone = telefoneInternacional(bruto);
  if (!telefone) throw new RecusaDasConversas("Telefone de quem escreveu fora do formato.");
  return telefone;
}

/**
 * Grava a mensagem que chegou de um contato (trabalho do sistema, dentro de comEmpresa): acha o contato pelo
 * telefone (ou cria um "não identificado"), continua a conversa não resolvida dele no canal (ou abre outra) e grava
 * a mensagem sem repetir. Depois de resolvida, a mensagem que chega na folga de 1 hora cai na conversa resolvida,
 * sem reabrir; passada a folga, abre outra conversa (decisão 1 da spec do M8, aprovada com a folga em 27/11/2026).
 */
export async function receberMensagem(c: pg.PoolClient, m: MensagemQueChegou): Promise<MensagemRecebida> {
  if (!UUID.test(m.canalId)) throw new RecusaDasConversas("Canal não encontrado.");
  const canal = (
    await c.query<{ provedor: ProvedorDeCanal; criado_por: string }>(
      "select provedor, criado_por from canais_de_contato where id = $1 and empresa_id = empresa_ativa()",
      [m.canalId],
    )
  ).rows[0];
  if (!canal) throw new RecusaDasConversas("Canal não encontrado.");
  const identificador = identificadorDoContato(canal.provedor, m.identificador);
  const formas = identificador.startsWith("+") ? formasDoTelefone(identificador) : [identificador];
  const enviadaEm = m.enviadaEm ?? new Date().toISOString();

  // Duas mensagens do mesmo número ao mesmo tempo não criam dois contatos nem duas conversas.
  await c.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `${m.canalId}:${[...formas].sort()[0]}`,
  ]);

  if (m.idNoProvedor) {
    const ja = await c.query<{ conversa_id: string; contato_id: string }>(
      `select m.conversa_id, cv.contato_id from mensagens_com_contatos m
         join conversas_com_contatos cv on cv.id = m.conversa_id and cv.empresa_id = m.empresa_id
        where m.empresa_id = empresa_ativa() and m.canal_id = $1 and m.id_no_provedor = $2`,
      [m.canalId, m.idNoProvedor],
    );
    const l = ja.rows[0];
    if (l)
      return {
        conversaId: l.conversa_id,
        contatoId: l.contato_id,
        mensagemId: null,
        contatoNovo: false,
        conversaNova: false,
        naFolga: false,
      };
  }

  // A conversa mais recente desse telefone no canal: a não resolvida, ou a resolvida ainda na folga.
  const ultima = (
    await c.query<{ id: string; contato_id: string; situacao: string; na_folga: boolean }>(
      `select id, contato_id, situacao,
              (situacao = 'resolvida' and resolvida_em >= now() - make_interval(mins => $3)) as na_folga
         from conversas_com_contatos
        where empresa_id = empresa_ativa() and canal_id = $1 and identificador = any($2::text[])
        order by (situacao <> 'resolvida') desc, aberta_em desc, id desc limit 1`,
      [m.canalId, formas, MINUTOS_DE_FOLGA_DEPOIS_DE_RESOLVER],
    )
  ).rows[0];

  let conversaId: string;
  let contatoId: string;
  let contatoNovo = false;
  let conversaNova = false;
  let naFolga = false;
  if (ultima && (ultima.situacao !== "resolvida" || ultima.na_folga)) {
    conversaId = ultima.id;
    contatoId = ultima.contato_id;
    naFolga = ultima.situacao === "resolvida";
  } else {
    const achado = identificador.startsWith("+")
      ? await acharContatoPeloTelefone(c, identificador)
      : identificador.startsWith("visitante:")
        ? await contatoDoVisitante(c, identificador.slice(10))
        : null;
    if (achado) {
      contatoId = achado.contatoId;
    } else {
      contatoId = await criarContatoNaoIdentificado(c, m.canalId, canal, identificador, m.nomeDoPerfil);
      contatoNovo = true;
      // O visitante do site (M8-07) fica com o contato: as próximas conversas dele no balão continuam nesse contato.
      if (identificador.startsWith("visitante:") && UUID.test(identificador.slice(10)))
        await c.query(
          "update visitantes_do_site set contato_id = $2 where id = $1 and empresa_id = empresa_ativa()",
          [identificador.slice(10), contatoId],
        );
    }
    // O mesmo contato pode ter uma conversa aberta neste canal por outro número (ex.: o celular e o fixo): continua.
    const aberta = (
      await c.query<{ id: string }>(
        `select id from conversas_com_contatos where empresa_id = empresa_ativa() and canal_id = $1
            and contato_id = $2 and situacao <> 'resolvida'`,
        [m.canalId, contatoId],
      )
    ).rows[0];
    if (aberta) {
      conversaId = aberta.id;
    } else {
      const nova = await c.query<{ id: string }>(
        // A conversa nova num canal com agente (e fora de "só pessoas") nasce com o agente (M8-05).
        `insert into conversas_com_contatos (empresa_id, canal_id, contato_id, identificador, mais_de_um_contato, com_agente)
         select empresa_ativa(), $1, $2, $3, $4,
                (agente_geral_do_canal(cn.id) is not null and cn.modo <> 'so_pessoas' and not coalesce($5, false))
           from canais_de_contato cn where cn.id = $1 and cn.empresa_id = empresa_ativa()
         returning id`,
        [m.canalId, contatoId, identificador, achado?.varios ?? false, m.doCelular ?? false],
      );
      conversaId = nova.rows[0]?.id as string;
      conversaNova = true;
    }
  }

  if (m.doCelular) {
    const mensagemId = await gravarDoCelular(c, conversaId, m, enviadaEm);
    return { conversaId, contatoId, mensagemId, contatoNovo, conversaNova, naFolga };
  }
  const gravada = await c.query<{ id: string }>(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto,
                                         id_no_provedor, enviada_em, pagina_url, pagina_titulo)
     values (empresa_ativa(), $1, $2, 'chegou', 'contato', $3, $4, $5, $6, $7, $8)
     on conflict (canal_id, id_no_provedor) where id_no_provedor is not null do nothing
     returning id`,
    [
      conversaId,
      m.canalId,
      m.tipo,
      m.texto?.trim() || null,
      m.idNoProvedor ?? null,
      enviadaEm,
      m.pagina ? paginaSemDados(m.pagina.url) : null,
      m.pagina?.titulo?.trim().slice(0, 200) || null,
    ],
  );
  const mensagemId = gravada.rows[0]?.id ?? null;
  if (mensagemId) {
    // A mensagem que chegou atrasada (mais antiga que a última) não muda quem respondeu por último.
    await c.query(
      `update conversas_com_contatos set
          ultimo_a_responder = case when ultima_mensagem_em is null or ultima_mensagem_em <= $2
                                    then 'contato' else ultimo_a_responder end,
          ultima_mensagem_em = greatest(coalesce(ultima_mensagem_em, $2), $2),
          situacao = case when situacao = 'resolvida' then situacao else 'esperando_equipe' end
        where id = $1 and empresa_id = empresa_ativa()`,
      [conversaId, enviadaEm],
    );
    // O chamado da conversa (M11-04): a mensagem entra no chamado em andamento, ou o canal de suporte abre um.
    await mensagemDoClienteNaConversa(c, conversaId, { mensagemId, tipo: m.tipo, texto: m.texto ?? null });
    await avisarDaMensagemNova(c, conversaId, conversaNova, naFolga);
  }
  return { conversaId, contatoId, mensagemId, contatoNovo, conversaNova, naFolga };
}

/**
 * Os avisos da caixa (M8-04, decisão 0054): a conversa nova sem dono vai para a equipe do canal (sem equipe, os
 * administradores e os gestores); a mensagem nova numa conversa com dono vai para o dono, no máximo uma vez a cada 5
 * minutos por conversa. A mensagem que cai na folga depois de resolver (regra 13) avisa o dono ou, sem dono, a equipe
 * do canal, também no máximo uma vez a cada 5 minutos. O texto do aviso nunca leva o que o cliente escreveu.
 */
export async function avisarDaMensagemNova(
  c: pg.PoolClient,
  conversaId: string,
  conversaNova: boolean,
  /** A mensagem caiu na folga de 1 hora depois de resolver: a conversa segue resolvida, mas alguém precisa saber. */
  naFolga = false,
) {
  const r = await c.query<{
    dono_id: string | null;
    com_agente: boolean;
    area: string | null;
    so_da_area: boolean;
    canal: string;
    contato: string;
  }>(
    // O dono que saiu da empresa conta como sem dono (regra 13: o aviso precisa chegar a alguém).
    `select case when exists (select 1 from vinculos v where v.empresa_id = cv.empresa_id
                                and v.pessoa_id = cv.dono_id and v.situacao = 'ativo') then cv.dono_id end as dono_id,
            cv.com_agente, cn.area, cn.so_da_area, cn.nome as canal, k.nome as contato
       from conversas_com_contatos cv
       join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
       join contatos k on k.id = cv.contato_id and k.empresa_id = cv.empresa_id
      where cv.id = $1 and cv.empresa_id = empresa_ativa()`,
    [conversaId],
  );
  const cv = r.rows[0];
  if (!cv) return;
  const link = `/conversas/${conversaId}`;
  /** No máximo um aviso a cada 5 minutos por conversa (a mensagem nova para o dono e a da folga). */
  const podeAvisar = async () =>
    ((
      await c.query(
        `update conversas_com_contatos set avisado_em = now()
          where id = $1 and empresa_id = empresa_ativa()
            and (avisado_em is null or avisado_em < now() - make_interval(mins => $2)) returning id`,
        [conversaId, MINUTOS_ENTRE_AVISOS_DA_CONVERSA],
      )
    ).rowCount ?? 0) > 0;
  if ((conversaNova || naFolga) && !cv.dono_id && !cv.com_agente) {
    if (naFolga && !(await podeAvisar())) return;
    // A equipe da área do canal; sem ninguém ativo nela (ou canal sem área), os administradores e os gestores.
    const equipe = await c.query<{ pessoa_id: string }>(
      `with da_area as (
         select pessoa_id from vinculos where empresa_id = empresa_ativa() and situacao = 'ativo' and $1::text is not null
            and exists (select 1 from areas_do_vinculo av where av.vinculo_id = vinculos.id and av.area = $1))
       select pessoa_id from da_area
       union
       select pessoa_id from vinculos where empresa_id = empresa_ativa() and situacao = 'ativo'
          and (perfil = 'administrador' or (perfil = 'gestor_area' and not $2)) and not exists (select 1 from da_area)`,
      // O canal "só da área" (M13-06): sem ninguém da área, só os administradores.
      [cv.area, cv.so_da_area],
    );
    for (const p of equipe.rows)
      await criarAviso(c, {
        pessoaId: p.pessoa_id,
        tipo: naFolga ? "mensagem_na_conversa" : "conversa_nova",
        texto: naFolga
          ? `"${cv.contato}" mandou mensagem depois de a conversa no canal "${cv.canal}" ser resolvida.`
          : `Conversa nova de "${cv.contato}" no canal "${cv.canal}", esperando a equipe.`,
        link,
      });
    return;
  }
  if (!cv.dono_id) return;
  if (await podeAvisar())
    await criarAviso(c, {
      pessoaId: cv.dono_id,
      tipo: "mensagem_na_conversa",
      texto: naFolga
        ? `"${cv.contato}" mandou mensagem depois de a conversa no canal "${cv.canal}" ser resolvida.`
        : `"${cv.contato}" mandou mensagem nova na conversa do canal "${cv.canal}".`,
      link,
    });
}

/**
 * A mensagem que o próprio número mandou (M8-03, decisão 0053 item 4): entra como "saiu", "pelo celular". Se a caixa
 * acabou de mandar o mesmo texto e a Evolution ainda não devolveu o número, junta-se a ela em vez de repetir.
 */
async function gravarDoCelular(
  c: pg.PoolClient,
  conversaId: string,
  m: MensagemQueChegou,
  enviadaEm: string,
): Promise<string | null> {
  const texto = m.texto?.trim() || null;
  if (m.idNoProvedor && texto) {
    const junta = await c.query<{ id: string }>(
      `update mensagens_com_contatos set id_no_provedor = $3, entrega = case when entrega = 'pendente' then 'enviada' else entrega end
        where id = (select id from mensagens_com_contatos
                     where empresa_id = empresa_ativa() and conversa_id = $1 and direcao = 'saiu'
                       and id_no_provedor is null and texto = $2 and not pelo_celular
                       and recebida_em > now() - interval '2 minutes'
                     order by recebida_em limit 1)
        returning id`,
      [conversaId, texto, m.idNoProvedor],
    );
    if (junta.rows[0]) return null;
  }
  const gravada = await c.query<{ id: string }>(
    `insert into mensagens_com_contatos (empresa_id, conversa_id, canal_id, direcao, autor, tipo, texto,
                                         id_no_provedor, enviada_em, pelo_celular, entrega, enviada_ao_provedor_em)
     values (empresa_ativa(), $1, $2, 'saiu', 'pessoa', $3, $4, $5, $6, true, 'enviada', $6)
     on conflict (canal_id, id_no_provedor) where id_no_provedor is not null do nothing
     returning id`,
    [conversaId, m.canalId, m.tipo, texto, m.idNoProvedor ?? null, enviadaEm],
  );
  const mensagemId = gravada.rows[0]?.id ?? null;
  if (mensagemId)
    await c.query(
      `update conversas_com_contatos set
          ultimo_a_responder = case when ultima_mensagem_em is null or ultima_mensagem_em <= $2
                                    then 'pessoa' else ultimo_a_responder end,
          ultima_mensagem_em = greatest(coalesce(ultima_mensagem_em, $2), $2),
          situacao = case when situacao = 'resolvida' then situacao else 'esperando_cliente' end
        where id = $1 and empresa_id = empresa_ativa()`,
      [conversaId, enviadaEm],
    );
  return mensagemId;
}

/**
 * O contato "não identificado" (decisão 0051, item 2): pessoa, com o nome do perfil do WhatsApp (ou o telefone, ou
 * "Visitante do site"), o telefone como principal e com WhatsApp, sem responsável. Quem "cadastrou" é quem conectou
 * o canal (o contato precisa de alguém, e o canal é dele).
 */
async function criarContatoNaoIdentificado(
  c: pg.PoolClient,
  canalId: string,
  canal: { provedor: ProvedorDeCanal; criado_por: string },
  identificador: string,
  nomeDoPerfil: string | null | undefined,
): Promise<string> {
  const perfil = nomeDoPerfil?.replace(/\s+/g, " ").trim().slice(0, 200);
  const nome = perfil || (canal.provedor === "site" ? "Visitante do site" : identificador);
  const r = await c.query<{ id: string }>(
    `insert into contatos (empresa_id, tipo, nome, responsavel_id, criado_por, identificado, origem_canal_id)
     values (empresa_ativa(), 'pessoa', $1, null, $2, false, $3) returning id`,
    [nome, canal.criado_por, canalId],
  );
  const id = r.rows[0]?.id as string;
  if (identificador.startsWith("+"))
    await c.query(
      `insert into identificadores_de_contato (empresa_id, contato_id, tipo, valor, principal, whatsapp)
       values (empresa_ativa(), $1, 'telefone', $2, true, true)`,
      [id, identificador],
    );
  // M9-04: o canal com "criar negócio para contato novo" ligado já põe o contato no funil.
  await negocioParaContatoNovo(c, canalId, id);
  return id;
}

/** Resolve a conversa (a caixa é a M8-04). */
export async function resolverConversa(
  c: pg.PoolClient,
  conversaId: string,
  pessoaId: string | null,
): Promise<void> {
  await c.query(
    `update conversas_com_contatos set situacao = 'resolvida', resolvida_em = now(), resolvida_por = $2, com_agente = false,
            agente_atual_id = null, passagens_entre_agentes = 0
      where id = $1 and empresa_id = empresa_ativa() and situacao <> 'resolvida'`,
    [conversaId, pessoaId],
  );
}

/**
 * Liga a conversa a outro contato (o telefone está em mais de um contato). Vale para as próximas mensagens dela. O
 * contato precisa estar ativo e não ter outra conversa aberta no mesmo canal.
 */
export async function trocarContatoDaConversa(
  c: pg.PoolClient,
  conversa: ConversaComContato,
  contatoId: string,
): Promise<void> {
  if (conversa.contatoId === contatoId) return;
  if (conversa.situacao !== "resolvida") {
    const outra = await c.query(
      `select 1 from conversas_com_contatos where empresa_id = empresa_ativa() and canal_id = $1
          and contato_id = $2 and situacao <> 'resolvida'`,
      [conversa.canal.id, contatoId],
    );
    if ((outra.rowCount ?? 0) > 0)
      throw new RecusaDasConversas("Esse contato já tem uma conversa aberta neste canal.");
  }
  await c.query(
    `update conversas_com_contatos set contato_id = $2, mais_de_um_contato = false
      where id = $1 and empresa_id = empresa_ativa()`,
    [conversa.id, contatoId],
  );
}
