/**
 * Venda sem humano (M9-11, decisão 0083): com a opção ligada no canal, o agente envia a proposta, dá desconto até o
 * limite dele e marca o negócio como perdido, sem uma pessoa a cada passo, até o valor máximo por negócio. O sistema
 * também marca perdido sozinho (a cadência terminou sem resposta, a proposta foi recusada no link) nos negócios
 * atendidos só pelo agente, e manda o resumo diário a quem o canal escolheu.
 */
import type { ResumoDaVendaSemHumano } from "@mago-os/contratos";
import { DIAS_DE_VALIDADE_DA_PROPOSTA } from "@mago-os/contratos";
import type pg from "pg";
import { somarDias } from "../agenda/ocorrencias.ts";
import type { QuemOlhaConversas } from "../conversas/servico.ts";
import {
  criarProposta,
  enviarProposta,
  hoje,
  mudarProposta,
  type OpcoesDasPropostas,
  vencerAsAntigas,
} from "./propostas.ts";
import { exigirNegocio, type LimitesDeNegociacao } from "./sdr.ts";
import {
  type AutorDoNegocio,
  etapaDeFechamento,
  moverNegocio,
  type QuemOlhaNegocios,
  RecusaDeVendas,
} from "./servico.ts";

export interface VendaSemHumanoNoCanal {
  canalId: string;
  valorMaximoCentavos: number;
  condicoes: string;
}

interface LinhaDaVenda {
  canal_id: string;
  valor: string;
  condicoes: string;
}

const paraVenda = (l: LinhaDaVenda | undefined): VendaSemHumanoNoCanal | null =>
  l ? { canalId: l.canal_id, valorMaximoCentavos: Number(l.valor), condicoes: l.condicoes } : null;

/**
 * A venda sem humano da conversa: o canal tem a opção ligada, o agente responde sozinho e nenhuma pessoa assumiu a
 * conversa. Nula em qualquer outro caso (as ferramentas recusam, e o desconto volta a pedir aprovação).
 */
export async function vendaSemHumanoDaConversa(
  c: pg.PoolClient,
  conversaId: string,
): Promise<VendaSemHumanoNoCanal | null> {
  const r = await c.query<LinhaDaVenda>(
    `select cn.id as canal_id, cn.valor_maximo_sem_humano_centavos as valor, cn.condicoes_sem_humano as condicoes
       from conversas_com_contatos cv
       join canais_de_contato cn on cn.id = cv.canal_id and cn.empresa_id = cv.empresa_id
      where cv.id = $1 and cv.empresa_id = empresa_ativa() and cn.venda_sem_humano and cn.modo = 'sozinho'
        and cn.agente_id is not null and cv.dono_id is null`,
    [conversaId],
  );
  return paraVenda(r.rows[0]);
}

/**
 * A venda sem humano de um negócio: a conversa mais recente do contato está num canal com a opção ligada, com o agente
 * respondendo sozinho e sem uma pessoa nela. É o que permite ao sistema marcar o negócio como perdido sozinho.
 */
export async function vendaSemHumanoDoNegocio(
  c: pg.PoolClient,
  negocioId: string,
): Promise<VendaSemHumanoNoCanal | null> {
  const r = await c.query<{ id: string }>(
    `select cv.id from negocios n
       join conversas_com_contatos cv on cv.contato_id = n.contato_id and cv.empresa_id = n.empresa_id
      where n.id = $1 and n.empresa_id = empresa_ativa()
      order by cv.ultima_mensagem_em desc nulls last, cv.aberta_em desc limit 1`,
    [negocioId],
  );
  const conversa = r.rows[0]?.id;
  return conversa ? vendaSemHumanoDaConversa(c, conversa) : null;
}

const SEM_A_OPCAO =
  "A venda sem humano não está ligada neste canal (ou uma pessoa cuida da conversa): siga as suas instruções de sempre.";

const reais = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " ");

/**
 * O maior desconto (o mesmo % em todos os itens) dentro do desconto máximo e do valor mínimo do agente. Sem desconto
 * máximo, zero: na venda sem humano, o agente sem limites não dá desconto.
 */
export function maiorDescontoPermitido(
  itens: { precoCentavos: number; quantidade: number }[],
  limites: LimitesDeNegociacao,
): number {
  if (limites.descontoMaximoPorcento === null) return 0;
  const valor = (d: number) =>
    Math.round(itens.reduce((s, i) => s + i.precoCentavos * i.quantidade * (1 - d / 100), 0));
  const cheio = valor(0);
  let d = limites.descontoMaximoPorcento;
  if (limites.valorMinimoCentavos !== null) {
    if (cheio <= 0 || cheio <= limites.valorMinimoCentavos) return 0;
    d = Math.min(d, Math.floor((1 - limites.valorMinimoCentavos / cheio) * 10000 + 1e-6) / 100);
    while (d > 0 && valor(d) < limites.valorMinimoCentavos) d = Math.round((d - 0.01) * 100) / 100;
  }
  return Math.max(0, d);
}

/**
 * A proposta do agente na venda sem humano: os itens e o desconto do negócio aberto do cliente, com a validade padrão
 * e as condições do canal, enviada pela própria conversa. Já havendo uma enviada, a nova vira a versão seguinte.
 */
export async function enviarPropostaAoCliente(
  c: pg.PoolClient,
  o: OpcoesDasPropostas,
  empresaId: string,
  olham: QuemOlhaNegocios[],
  olhamConversas: QuemOlhaConversas[],
  autor: { pessoaId: string; agenteId: string },
  conversaId: string,
  mensagem: string | null,
) {
  const venda = await vendaSemHumanoDaConversa(c, conversaId);
  if (!venda) throw new RecusaDeVendas(SEM_A_OPCAO);
  const { negocio } = await exigirNegocio(c, olham, conversaId);
  if (negocio.itens.length === 0)
    throw new RecusaDeVendas(
      "O negócio ainda não tem itens do catálogo: ponha antes com itens_do_negocio_do_cliente.",
    );
  const valor = negocio.valorCentavos ?? 0;
  if (valor > venda.valorMaximoCentavos)
    throw new RecusaDeVendas(
      `O negócio (${reais(valor)}) passou do valor máximo da venda sem humano (${reais(venda.valorMaximoCentavos)}): passe a conversa para uma pessoa com passar_para_uma_pessoa, motivo acima_do_valor_maximo.`,
    );
  const itens = negocio.itens.map((i) => ({
    itemId: i.itemId,
    quantidade: i.quantidade,
    descontoPorcento: i.descontoPorcento,
  }));
  // A anterior já vencida não muda mais: vence antes, e a nova sai como proposta nova.
  await vencerAsAntigas(c);
  const enviada = await c.query<{ id: string }>(
    `select p.id from propostas p
      where p.empresa_id = empresa_ativa() and p.negocio_id = $1 and p.situacao in ('enviada', 'vista')
        and p.versao = (select max(versao) from propostas q where q.empresa_id = p.empresa_id and q.numero = p.numero)
      order by p.criada_em desc limit 1`,
    [negocio.id],
  );
  const autorDaProposta: AutorDoNegocio = autor;
  const rascunho = enviada.rows[0]
    ? await mudarProposta(c, olham, autorDaProposta, enviada.rows[0].id, {
        itens,
        condicoes: venda.condicoes,
        validaAte: somarDias(await hoje(c), DIAS_DE_VALIDADE_DA_PROPOSTA),
      })
    : await criarProposta(c, olham, autorDaProposta, {
        negocioId: negocio.id,
        itens,
        condicoes: venda.condicoes,
      });
  if (!rascunho) throw new RecusaDeVendas("O negócio do cliente não está mais ao seu alcance.");
  // Os preços vêm de novo do catálogo: a proposta em si também não passa do valor máximo (a transação volta atrás).
  if (rascunho.valorCentavos > venda.valorMaximoCentavos)
    throw new RecusaDeVendas(
      `A proposta (${reais(rascunho.valorCentavos)}) passou do valor máximo da venda sem humano (${reais(venda.valorMaximoCentavos)}): passe a conversa para uma pessoa com passar_para_uma_pessoa, motivo acima_do_valor_maximo.`,
    );
  const feito = await enviarProposta(c, o, empresaId, olham, olhamConversas, autor, rascunho.id, {
    meio: "conversa",
    conversaId,
    ...(mensagem?.trim() ? { mensagem: mensagem.trim() } : {}),
  });
  if (!feito) throw new RecusaDeVendas("O negócio do cliente não está mais ao seu alcance.");
  return { ...feito, negocioId: negocio.id, novaVersao: Boolean(enviada.rows[0]) };
}

/** O agente marca o negócio do cliente como perdido, com um motivo da empresa (não arquivado) e o que ele disse. */
export async function marcarPerdidoDoCliente(
  c: pg.PoolClient,
  olham: QuemOlhaNegocios[],
  autor: AutorDoNegocio,
  conversaId: string,
  motivoDaPerdaId: string,
  observacao: string,
) {
  if (!(await vendaSemHumanoDaConversa(c, conversaId))) throw new RecusaDeVendas(SEM_A_OPCAO);
  const { negocio } = await exigirNegocio(c, olham, conversaId);
  const motivo = await c.query(
    "select 1 from motivos_de_perda where id = $1 and empresa_id = empresa_ativa() and not arquivado",
    [motivoDaPerdaId],
  );
  if ((motivo.rowCount ?? 0) === 0)
    throw new RecusaDeVendas("Escolha um dos motivos de perda da lista de ver_negocio_do_cliente.");
  const feito = await moverNegocio(c, olham, autor, negocio.id, {
    etapaId: await etapaDeFechamento(c, negocio.funilId, "perdido"),
    motivoDaPerdaId,
    observacao: `Pelo agente, na venda sem humano: ${observacao.trim()}`.slice(0, 1000),
  });
  if (!feito) throw new RecusaDeVendas("O negócio do cliente não está mais ao seu alcance.");
  return feito;
}

/** Os motivos de perda da empresa, para o agente escolher (só na venda sem humano). */
export async function motivosDePerdaParaOAgente(c: pg.PoolClient) {
  const r = await c.query<{ id: string; nome: string }>(
    "select id, nome from motivos_de_perda where empresa_id = empresa_ativa() and not arquivado order by ordem, nome",
  );
  return r.rows;
}

/** As instruções a mais do agente geral e dos especialistas num canal com a venda sem humano. */
export function instrucoesDaVendaSemHumano(v: VendaSemHumanoNoCanal): string {
  return `# Venda sem humano (ligada neste canal)

Você pode vender do começo ao fim, sem passar a conversa ao vendedor, em negócios de até ${reais(v.valorMaximoCentavos)}.
1. Lead qualificado (passou da nota de lead quente) e com interesse: ponha os itens do catálogo no negócio (itens_do_negocio_do_cliente) e mande a proposta com enviar_proposta_ao_cliente. A reunião com o vendedor só acontece se o cliente pedir.
2. Desconto só com oferecer_desconto. Se a ferramenta devolver o maior desconto permitido, recuse o pedido com educação e ofereça esse.
3. Acima de ${reais(v.valorMaximoCentavos)}, passe a conversa para uma pessoa (passar_para_uma_pessoa, motivo acima_do_valor_maximo).
4. Se o cliente disser claramente que não quer, marque o negócio como perdido (marcar_perdido_do_cliente) com o motivo e agradeça.
5. Condições, prazo de pagamento e contrato: só o que está na proposta. O resto vai para uma pessoa. O cliente pode pedir uma pessoa a qualquer momento.`;
}

// ---------------------------------------------------------------------------------------------------------------
// Resumo diário

/** O que os agentes fizeram num dia (no fuso da empresa) nas conversas de um canal. */
export async function resumoDoDia(
  c: pg.PoolClient,
  canalId: string,
  dia: string,
  fuso: string,
): Promise<ResumoDaVendaSemHumano> {
  const r = await c.query<{
    ganhos: number;
    valor: string;
    perdidos: number;
    propostas: number;
    descontos: number;
    geradas: number;
    pagas: number;
  }>(
    `with janela as (
       select ($2::date::timestamp at time zone $3) as de, (($2::date + 1)::timestamp at time zone $3) as ate
     ), do_canal as (
       -- Os negócios cujo contato fala por último neste canal (um contato em dois canais conta num só).
       select n.id, n.situacao, n.valor_centavos, n.fechado_em, n.observacao_da_perda
         from negocios n
         cross join lateral (
           select cv.canal_id from conversas_com_contatos cv
            where cv.contato_id = n.contato_id and cv.empresa_id = n.empresa_id
            order by cv.ultima_mensagem_em desc nulls last, cv.aberta_em desc limit 1
         ) ultima
        where n.empresa_id = empresa_ativa() and ultima.canal_id = $1
     ), ganhos as (
       select d.id, d.valor_centavos from do_canal d, janela j
        where d.situacao = 'ganho' and d.fechado_em >= j.de and d.fechado_em < j.ate
          and exists (select 1 from propostas p
                        join conversas_com_contatos cv on cv.id = p.conversa_id and cv.empresa_id = p.empresa_id
                       where p.negocio_id = d.id and p.empresa_id = empresa_ativa() and p.situacao = 'aceita'
                         and p.enviada_por_agente_id is not null and cv.canal_id = $1)
     ), do_aceite as (
       -- Os negócios com proposta do agente aceita neste canal (as cobranças geradas pelo aceite, M10-06).
       select p.negocio_id from propostas p
         join conversas_com_contatos cv on cv.id = p.conversa_id and cv.empresa_id = p.empresa_id
        where p.empresa_id = empresa_ativa() and p.situacao = 'aceita' and p.enviada_por_agente_id is not null
          and p.lancamento_id is not null and cv.canal_id = $1
     )
     select
       (select count(*)::int from ganhos) as ganhos,
       (select coalesce(sum(valor_centavos), 0) from ganhos) as valor,
       (select count(*)::int from do_canal d, janela j, acontecimentos_de_negocio a
         where a.negocio_id = d.id and a.empresa_id = empresa_ativa() and a.tipo = 'perdeu'
           and a.criado_em >= j.de and a.criado_em < j.ate
           and (d.observacao_da_perda like 'Pelo agente, na venda sem humano:%'
                or d.observacao_da_perda like 'Venda sem humano:%')) as perdidos,
       (select count(*)::int from propostas p, janela j
         where p.empresa_id = empresa_ativa() and p.enviada_por_agente_id is not null
           and p.enviada_em >= j.de and p.enviada_em < j.ate
           and p.conversa_id in (select id from conversas_com_contatos where canal_id = $1 and empresa_id = empresa_ativa())) as propostas,
       (select count(*)::int from do_canal d, janela j, acontecimentos_de_negocio a
         where a.negocio_id = d.id and a.empresa_id = empresa_ativa() and a.tipo = 'mudou' and a.agente_id is not null
           and a.detalhes ? 'descontoPorcento' and a.criado_em >= j.de and a.criado_em < j.ate) as descontos,
       (select count(*)::int from cobrancas cb, janela j
         where cb.empresa_id = empresa_ativa() and cb.criada_em >= j.de and cb.criada_em < j.ate
           and exists (select 1 from do_aceite x where x.negocio_id = (select negocio_id from lancamentos_financeiros l
                         where l.id = cb.lancamento_id and l.empresa_id = cb.empresa_id))) as geradas,
       (select count(*)::int from cobrancas cb
         where cb.empresa_id = empresa_ativa() and cb.paga_em = $2::date
           and exists (select 1 from do_aceite x where x.negocio_id = (select negocio_id from lancamentos_financeiros l
                         where l.id = cb.lancamento_id and l.empresa_id = cb.empresa_id))) as pagas`,
    [canalId, dia, fuso],
  );
  const l = r.rows[0];
  return {
    canalId,
    dia,
    ganhos: l?.ganhos ?? 0,
    valorGanhoCentavos: Number(l?.valor ?? 0),
    perdidos: l?.perdidos ?? 0,
    propostasEnviadas: l?.propostas ?? 0,
    descontosDados: l?.descontos ?? 0,
    cobrancasGeradas: l?.geradas ?? 0,
    cobrancasPagas: l?.pagas ?? 0,
  };
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function textoDoResumo(canal: string, r: ResumoDaVendaSemHumano): string {
  const partes = [
    plural(r.ganhos, "negócio ganho", "negócios ganhos") +
      (r.ganhos ? ` (${reais(r.valorGanhoCentavos)})` : ""),
    plural(r.perdidos, "perdido", "perdidos"),
    plural(r.propostasEnviadas, "proposta enviada", "propostas enviadas"),
    plural(r.descontosDados, "desconto dado", "descontos dados"),
    plural(r.cobrancasGeradas, "cobrança gerada", "cobranças geradas"),
    plural(r.cobrancasPagas, "cobrança paga", "cobranças pagas"),
  ];
  const [a, m, d] = r.dia.split("-");
  return `Venda sem humano no canal ${canal}, ${d}/${m}/${a}: ${partes.join(", ")}.`.slice(0, 500);
}

/** A hora do resumo diário, no fuso da empresa. */
export const HORA_DO_RESUMO_SEM_HUMANO = "08:00";

/** Quem recebe o resumo do canal: as pessoas escolhidas que estão ativas; sem ninguém, os administradores ativos. */
export async function quemRecebeOResumo(c: pg.PoolClient, canalId: string): Promise<string[]> {
  const r = await c.query<{ pessoa_id: string }>(
    `select v.pessoa_id from canais_de_contato cn
       join vinculos v on v.pessoa_id = any(cn.resumo_sem_humano_para) and v.empresa_id = cn.empresa_id
                      and v.situacao = 'ativo'
      where cn.id = $1 and cn.empresa_id = empresa_ativa()`,
    [canalId],
  );
  if (r.rows.length > 0) return r.rows.map((l) => l.pessoa_id);
  const adm = await c.query<{ pessoa_id: string }>(
    "select pessoa_id from vinculos where empresa_id = empresa_ativa() and situacao = 'ativo' and perfil = 'administrador'",
  );
  return adm.rows.map((l) => l.pessoa_id);
}

/**
 * O resumo diário de uma empresa: a partir das 8h no fuso dela, cada canal com a venda sem humano ganha o resumo do
 * dia anterior (uma vez por dia, marcado na tabela). Sem nada no dia, não há aviso. Devolve quantos avisos saíram.
 */
export async function mandarResumosDaEmpresa(c: pg.PoolClient, agora: Date): Promise<number> {
  const { diaNoFuso, momentoNoFuso } = await import("../rotinas/horarios.ts");
  const { fusoDaEmpresa } = await import("../tarefas/planejamento.ts");
  const { criarAviso } = await import("../avisos/index.ts");
  const fuso = await fusoDaEmpresa(c);
  const hoje = diaNoFuso(agora, fuso);
  if (agora < momentoNoFuso(hoje, HORA_DO_RESUMO_SEM_HUMANO, fuso)) return 0;
  const [a, m, d] = hoje.split("-").map(Number) as [number, number, number];
  const ontem = new Date(Date.UTC(a, m - 1, d - 1)).toISOString().slice(0, 10);
  const canais = await c.query<{ id: string; nome: string }>(
    `insert into resumos_da_venda_sem_humano (empresa_id, canal_id, dia)
     select empresa_ativa(), id, $1::date from canais_de_contato where empresa_id = empresa_ativa() and venda_sem_humano
     on conflict do nothing
     returning canal_id as id, (select nome from canais_de_contato where id = canal_id and empresa_id = empresa_ativa()) as nome`,
    [ontem],
  );
  let avisos = 0;
  for (const canal of canais.rows) {
    const r = await resumoDoDia(c, canal.id, ontem, fuso);
    if (r.ganhos + r.perdidos + r.propostasEnviadas + r.descontosDados === 0) continue;
    const texto = textoDoResumo(canal.nome, r);
    for (const pessoaId of await quemRecebeOResumo(c, canal.id)) {
      await criarAviso(c, { pessoaId, tipo: "resumo_da_venda_sem_humano", texto, link: "/vendas" });
      avisos += 1;
    }
  }
  return avisos;
}

/** A verificação a cada 15 minutos: as empresas com a venda sem humano ligada em algum canal. */
export async function cuidarDosResumosSemHumano(o: {
  poolApp: pg.Pool;
  log: { error(obj: unknown, msg?: string): void };
  agora?: Date;
}): Promise<number> {
  const { comEmpresa } = await import("../empresa.ts");
  const empresas = await o.poolApp.query<{ empresa_id: string }>(
    "select empresa_id from empresas_com_venda_sem_humano()",
  );
  let total = 0;
  for (const { empresa_id } of empresas.rows) {
    try {
      total += await comEmpresa(o.poolApp, empresa_id, (c) =>
        mandarResumosDaEmpresa(c, o.agora ?? new Date()),
      );
    } catch (erro) {
      o.log.error({ erro, empresaId: empresa_id }, "Venda sem humano: o resumo diário da empresa falhou");
    }
  }
  return total;
}
