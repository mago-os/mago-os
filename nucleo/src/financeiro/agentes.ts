/**
 * O agente aprova reembolsos e dá baixa (M10-12, decisão 0095): opcional e bloqueado por padrão nas regras do agente
 * (o catálogo de ações). Quando a empresa libera, valem as travas, em qualquer modo:
 * 1. O agente nunca passa da permissão de quem o comanda: quem pediu e o responsável por ele precisam de "aprovar" no
 *    financeiro para listar e decidir reembolsos, e de "editar" (com o menor alcance) e da verificação em duas etapas
 *    ligada para dar baixa, como na tela.
 * 2. Ninguém decide o próprio reembolso nem dá baixa no pagamento dele, nem por meio de um agente: quem pede ao agente
 *    e quem aprova o pedido dele nunca são o dono. Se o responsável pelo agente for o dono, vai para outra pessoa.
 * 3. O teto de valor da empresa (em reais): acima dele, sem teto definido, ou em outra moeda, vai sempre para uma
 *    pessoa, mesmo no modo "executa".
 * Dar baixa só registra o pagamento: enviar dinheiro (Pix ou banco) fica fora. Tudo vira evento de auditoria com o
 * agente como ator e quem pediu (e quem aprovou) nos detalhes.
 */
import {
  conferir,
  conferirDecisaoDoAgente,
  decisaoDoAgente,
  EntradaDeDarBaixa,
  FiltroDeReembolsos,
  type Lancamento,
  MOEDA_DO_TETO_DOS_AGENTES,
  type PedidoDeBaixa,
  PedidoDeTetoDosAgentes,
  type TetoDosAgentes,
} from "@mago-os/contratos";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import { auditar, type DadosDoEvento } from "../auditoria/registrar.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { filtroDoAlcance } from "../permissoes/calcular.ts";
import { acessoDo, type PermissoesNaEmpresa, type Verificador } from "../permissoes/verificar.ts";
import { menorAlcance } from "./ferramentas.ts";
import { buscarLancamento, darBaixa, hojeNaEmpresa, valorPagoDaBaixa } from "./lancamentos.ts";
import { buscarReembolso, decidirReembolso, listarReembolsos } from "./reembolsos.ts";
import { RecusaDoFinanceiro } from "./servico.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const FERRAMENTAS_DOS_AGENTES_NO_FINANCEIRO = [
  "listar_reembolsos",
  "decidir_reembolso",
  "dar_baixa",
] as const;
export type FerramentaDosAgentesNoFinanceiro = (typeof FERRAMENTAS_DOS_AGENTES_NO_FINANCEIRO)[number];

export const eFerramentaDosAgentesNoFinanceiro = (nome: string): nome is FerramentaDosAgentesNoFinanceiro =>
  (FERRAMENTAS_DOS_AGENTES_NO_FINANCEIRO as readonly string[]).includes(nome);

/** R$ 1.234,56 (com espaço comum, para caber em aviso e mensagem). */
export const emReais = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " ");

// --- O teto da empresa -------------------------------------------------------------------------------------------

export async function lerTetoDosAgentes(c: pg.PoolClient): Promise<TetoDosAgentes> {
  const r = await c.query<{ teto_centavos: string | null; nome: string | null; mudada_em: Date }>(
    `select x.teto_centavos, p.nome, x.mudada_em
       from regras_financeiras_dos_agentes x left join pessoas p on p.id = x.mudada_por
      where x.empresa_id = empresa_ativa()`,
  );
  const x = r.rows[0];
  return {
    tetoCentavos: x?.teto_centavos == null ? null : Number(x.teto_centavos),
    moeda: MOEDA_DO_TETO_DOS_AGENTES,
    mudadaPorNome: x?.nome ?? null,
    mudadaEm: x?.mudada_em.toISOString() ?? null,
  };
}

export async function mudarTetoDosAgentes(
  c: pg.PoolClient,
  pessoaId: string,
  tetoCentavos: number | null,
): Promise<void> {
  await c.query(
    `insert into regras_financeiras_dos_agentes (empresa_id, teto_centavos, mudada_por)
     values (empresa_ativa(), $1, $2)
     on conflict (empresa_id) do update
       set teto_centavos = excluded.teto_centavos, mudada_por = excluded.mudada_por, mudada_em = now()`,
    [tetoCentavos, pessoaId],
  );
}

/** Em Financeiro › Configurações: quem vê o financeiro vê o teto; só o administrador muda. */
export function registrarRotasDosAgentesNoFinanceiro(
  app: FastifyInstance,
  verificador: Verificador,
  poolApp: pg.Pool,
): void {
  const naEmpresa = <T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) => {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  };

  app.get(
    "/financeiro/agentes/teto",
    { preHandler: verificador.exigir("financeiro", "ver") },
    async (pedido) => naEmpresa(pedido, (c) => lerTetoDosAgentes(c)),
  );

  app.post(
    "/financeiro/agentes/teto",
    { preHandler: verificador.exigir("financeiro", "aprovar") },
    async (pedido, resposta) => {
      const { sessao, permissoes } = acessoDo(pedido);
      if (permissoes.perfil !== "administrador")
        return resposta.code(403).send({
          code: "SEM_PERMISSAO",
          message: "Só o administrador muda o teto de valor dos agentes.",
        });
      const r = conferir(PedidoDeTetoDosAgentes, pedido.body);
      if (!r.ok) {
        const p = r.problemas[0];
        return resposta.code(400).send({
          code: "PEDIDO_INVALIDO",
          message: `Confira ${p?.caminho || "o pedido"}: ${p?.mensagem}.`,
        });
      }
      const teto = await naEmpresa(pedido, async (c) => {
        await mudarTetoDosAgentes(c, sessao.pessoa.id, r.valor.tetoCentavos);
        return lerTetoDosAgentes(c);
      });
      // Como as outras configurações do financeiro: sem valores na auditoria.
      await auditar(
        poolApp,
        {
          empresaId: sessao.empresaId,
          ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
          acao: "financeiro.configurou",
          alvo: { tipo: "teto_dos_agentes", id: sessao.empresaId },
          origem: origemDoPedido(pedido),
          rastreio: pedido.id,
          detalhes: { campos: ["teto"], comTeto: r.valor.tetoCentavos !== null },
        },
        pedido.log,
      );
      return teto;
    },
  );
}

// --- As travas ---------------------------------------------------------------------------------------------------

export interface ContextoDoAgenteNoFinanceiro {
  poolApp: pg.Pool;
  empresaId: string;
  agenteId: string;
  /** Quem pediu ao agente. */
  pedidoPor: string;
  /** As permissões de todos que limitam o agente: quem pediu e o responsável por ele (vale a menor). */
  permissoes: PermissoesNaEmpresa[];
  /** A ação veio de um pedido de aprovação: quem aprovou (o teto e a regra já foram cumpridos por uma pessoa). */
  aprovadaPor: string | null;
  origem: DadosDoEvento["origem"];
  /** Entram nos detalhes da auditoria (a execução). */
  detalhes?: Record<string, unknown>;
  log?: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
}

export type ResultadoDoAgenteNoFinanceiro =
  | { tipo: "feito"; conteudo: Record<string, unknown> }
  /** Uma pessoa precisa confirmar (acima do teto, sem teto, outra moeda, ou o dono é o responsável pelo agente). */
  | { tipo: "pedir_aprovacao"; motivo: string };

interface Conferido {
  /** A pessoa dona do reembolso (na baixa, a do reembolso ligado ao lançamento). */
  dono: string | null;
  /** O responsável pelo agente. */
  responsavelId: string;
  valorCentavos: number;
  moeda: string;
  lancamento: Lancamento | null;
}

const podeAprovar = (p: PermissoesNaEmpresa) =>
  (p.modulos.get("financeiro")?.acoes.aprovar ?? "nada") !== "nada";

const NAO_O_PROPRIO_REEMBOLSO =
  "Ninguém decide o próprio pedido de reembolso, nem por um agente: outra pessoa precisa decidir.";
const NAO_A_PROPRIA_BAIXA =
  "Ninguém dá baixa no pagamento do próprio reembolso, nem por um agente: outra pessoa precisa registrar.";

/** O dono do reembolso que a ação mexe (para a trava do próprio pedido, também na hora de aprovar). */
export async function donoDaAcaoDoAgente(
  c: pg.PoolClient,
  acao: string,
  parametros: Record<string, unknown>,
): Promise<string | null> {
  if (acao === "decidir_reembolso" && typeof parametros.reembolsoId === "string") {
    if (!UUID.test(parametros.reembolsoId)) return null;
    const r = await c.query<{ pessoa_id: string }>(
      "select pessoa_id from reembolsos where empresa_id = empresa_ativa() and id = $1",
      [parametros.reembolsoId],
    );
    return r.rows[0]?.pessoa_id ?? null;
  }
  if (acao === "dar_baixa" && typeof parametros.lancamentoId === "string") {
    if (!UUID.test(parametros.lancamentoId)) return null;
    const r = await c.query<{ pessoa_id: string }>(
      "select pessoa_id from reembolsos where empresa_id = empresa_ativa() and lancamento_id = $1",
      [parametros.lancamentoId],
    );
    return r.rows[0]?.pessoa_id ?? null;
  }
  return null;
}

/**
 * Confere as travas 1 e 2 (a permissão de quem comanda e o próprio pedido) e devolve o valor e o dono para a trava 3.
 * Vale antes de executar, antes de pedir aprovação (o pedido não nasce para falhar) e depois de aprovado.
 */
export async function conferirTravas(
  c: pg.PoolClient,
  ctx: Pick<ContextoDoAgenteNoFinanceiro, "agenteId" | "pedidoPor" | "permissoes" | "aprovadaPor">,
  nome: FerramentaDosAgentesNoFinanceiro,
  entrada: Record<string, unknown>,
): Promise<Conferido> {
  if (ctx.permissoes.length === 0) throw new RecusaDoFinanceiro("Não sei em nome de quem você está agindo.");
  const ag = await c.query<{ responsavel_id: string }>(
    "select responsavel_id from agentes where empresa_id = empresa_ativa() and id = $1",
    [ctx.agenteId],
  );
  const responsavelId = ag.rows[0]?.responsavel_id;
  if (!responsavelId) throw new RecusaDoFinanceiro("Agente não encontrado.");
  let conferido: Conferido;
  if (nome === "listar_reembolsos" || nome === "decidir_reembolso") {
    if (!ctx.permissoes.every(podeAprovar))
      throw new RecusaDoFinanceiro(
        "Quem você atende não aprova reembolsos no financeiro, e você nunca pode mais que essa pessoa e a responsável por você.",
      );
    if (nome === "listar_reembolsos")
      return {
        dono: null,
        responsavelId,
        valorCentavos: 0,
        moeda: MOEDA_DO_TETO_DOS_AGENTES,
        lancamento: null,
      };
    const r = await c.query<{ pessoa_id: string; situacao: string; valor_centavos: string; moeda: string }>(
      `select pessoa_id, situacao, valor_centavos, moeda from reembolsos
        where empresa_id = empresa_ativa() and id = $1`,
      [entrada.reembolsoId],
    );
    const x = r.rows[0];
    if (!x) throw new RecusaDoFinanceiro("Pedido de reembolso não encontrado.");
    if (x.situacao !== "enviado") throw new RecusaDoFinanceiro("Esse pedido já foi decidido.");
    conferido = {
      dono: x.pessoa_id,
      responsavelId,
      valorCentavos: Number(x.valor_centavos),
      moeda: x.moeda,
      lancamento: null,
    };
  } else {
    const alcance = filtroDoAlcance(menorAlcance(ctx.permissoes, "editar"), ctx.pedidoPor, ["financeiro"]);
    if (!alcance)
      throw new RecusaDoFinanceiro(
        "Quem você atende não dá baixa no financeiro, e você nunca pode mais que essa pessoa e a responsável por você.",
      );
    // Como na tela: registrar pagamento pede a verificação em duas etapas ligada, de quem pede, do responsável pelo
    // agente e de quem aprova.
    for (const pessoa of new Set([
      ctx.pedidoPor,
      responsavelId,
      ...(ctx.aprovadaPor ? [ctx.aprovadaPor] : []),
    ])) {
      const t = await c.query<{ tem: boolean }>("select tem_segundo_fator($1) as tem", [pessoa]);
      if (!t.rows[0]?.tem)
        throw new RecusaDoFinanceiro(
          pessoa === ctx.pedidoPor
            ? "Para registrar pagamentos, quem pede precisa ligar a verificação em duas etapas na conta."
            : "Para registrar pagamentos, a pessoa responsável por você (e quem aprova) precisa ter a verificação em duas etapas ligada.",
        );
    }
    // O próprio pagamento antes do alcance: a pessoa sabe do próprio reembolso, e a recusa diz o porquê.
    const dono = await donoDaAcaoDoAgente(c, "dar_baixa", entrada);
    if (dono && (dono === ctx.pedidoPor || dono === ctx.aprovadaPor))
      throw new RecusaDoFinanceiro(NAO_A_PROPRIA_BAIXA);
    const l = await buscarLancamento(c, entrada.lancamentoId as string, alcance, await hojeNaEmpresa(c));
    if (!l)
      throw new RecusaDoFinanceiro("Lançamento não encontrado entre os que quem você atende pode mexer.");
    if (l.situacao === "pago") throw new RecusaDoFinanceiro("Esse lançamento já está pago.");
    if (l.situacao === "cancelado") throw new RecusaDoFinanceiro("Esse lançamento foi cancelado.");
    conferido = {
      dono,
      responsavelId,
      valorCentavos: valorPagoDaBaixa(l, pedidoDeBaixa(entrada)),
      moeda: l.moeda,
      lancamento: l,
    };
  }
  if (conferido.dono && (conferido.dono === ctx.pedidoPor || conferido.dono === ctx.aprovadaPor))
    throw new RecusaDoFinanceiro(nome === "dar_baixa" ? NAO_A_PROPRIA_BAIXA : NAO_O_PROPRIO_REEMBOLSO);
  return conferido;
}

/** Por que uma pessoa precisa confirmar (o dono é o responsável pelo agente, ou a trava do teto); nulo: pode seguir. */
async function motivoParaUmaPessoa(c: pg.PoolClient, x: Conferido): Promise<string | null> {
  if (x.dono && x.dono === x.responsavelId) return "o reembolso é da pessoa responsável pelo agente";
  if (x.moeda !== MOEDA_DO_TETO_DOS_AGENTES)
    return `o valor está em ${x.moeda}, e o teto da empresa vale em reais`;
  const { tetoCentavos } = await lerTetoDosAgentes(c);
  if (tetoCentavos === null) return "a empresa ainda não definiu o teto de valor dos agentes";
  if (x.valorCentavos > tetoCentavos) return `o valor passa do teto de ${emReais(tetoCentavos)} da empresa`;
  return null;
}

function pedidoDeBaixa(entrada: Record<string, unknown>): PedidoDeBaixa {
  const { lancamentoId: _, ...pedido } = entrada;
  return pedido as PedidoDeBaixa;
}

const problema = (r: { problemas: { caminho: string; mensagem: string }[] }) =>
  new RecusaDoFinanceiro(`Confira ${r.problemas[0]?.caminho || "o pedido"}: ${r.problemas[0]?.mensagem}.`);

// --- As ferramentas ----------------------------------------------------------------------------------------------

export async function executarFerramentaDosAgentesNoFinanceiro(
  ctx: ContextoDoAgenteNoFinanceiro,
  nome: FerramentaDosAgentesNoFinanceiro,
  entrada: Record<string, unknown>,
): Promise<ResultadoDoAgenteNoFinanceiro> {
  const naEmpresa = <T>(trabalho: (c: pg.PoolClient) => Promise<T>) =>
    comEmpresa(ctx.poolApp, ctx.empresaId, trabalho);
  const registrar = (acao: string, alvo: { tipo: string; id: string }, detalhes: Record<string, unknown>) =>
    auditar(
      ctx.poolApp,
      {
        empresaId: ctx.empresaId,
        ator: { tipo: "agente", agenteId: ctx.agenteId },
        acao,
        alvo,
        origem: ctx.origem,
        rastreio: null,
        detalhes: { ...ctx.detalhes, pedidoPor: ctx.pedidoPor, aprovadaPor: ctx.aprovadaPor, ...detalhes },
      },
      ctx.log,
    );

  if (nome === "listar_reembolsos") {
    const r = conferir(FiltroDeReembolsos, entrada);
    if (!r.ok) throw problema(r);
    return naEmpresa(async (c) => {
      await conferirTravas(c, ctx, nome, entrada);
      const reembolsos = await listarReembolsos(
        c,
        {
          situacoes: r.valor.situacoes?.length ? r.valor.situacoes : ["enviado"],
          ...(r.valor.pessoaId ? { pessoaId: r.valor.pessoaId } : {}),
        },
        100,
      );
      return { tipo: "feito", conteudo: { reembolsos } };
    });
  }

  if (nome === "decidir_reembolso") {
    const r = conferirDecisaoDoAgente(entrada);
    if (!r.ok) throw problema(r);
    const e = r.valor;
    const feito = await naEmpresa(async (c) => {
      const conferido = await conferirTravas(c, ctx, nome, e);
      if (!ctx.aprovadaPor) {
        const motivo = await motivoParaUmaPessoa(c, conferido);
        if (motivo) return { tipo: "pedir_aprovacao" as const, motivo };
      }
      const d = await decidirReembolso(
        c,
        ctx.aprovadaPor ?? ctx.pedidoPor,
        e.reembolsoId,
        decisaoDoAgente(e),
        await hojeNaEmpresa(c),
        ctx.agenteId,
      );
      if (!d) throw new RecusaDoFinanceiro("Pedido de reembolso não encontrado.");
      return { tipo: "decidido" as const, ...d, reembolso: await buscarReembolso(c, e.reembolsoId) };
    });
    if (feito.tipo === "pedir_aprovacao") return feito;
    await registrar(
      feito.situacao === "aprovado" ? "financeiro.aprovou_reembolso" : "financeiro.recusou_reembolso",
      { tipo: "reembolso", id: e.reembolsoId },
      { lancamentoId: feito.lancamentoId },
    );
    return {
      tipo: "feito",
      conteudo: {
        reembolso: feito.reembolso,
        mensagem:
          feito.situacao === "aprovado"
            ? "Reembolso aprovado: a conta a pagar foi criada e a pessoa foi avisada."
            : "Reembolso recusado: a pessoa foi avisada com o motivo.",
      },
    };
  }

  const r = conferir(EntradaDeDarBaixa, entrada);
  if (!r.ok) throw problema(r);
  const e = r.valor;
  const feito = await naEmpresa(async (c) => {
    const conferido = await conferirTravas(c, ctx, nome, e);
    if (!ctx.aprovadaPor) {
      const motivo = await motivoParaUmaPessoa(c, conferido);
      if (motivo) return { tipo: "pedir_aprovacao" as const, motivo };
    }
    const b = await darBaixa(
      c,
      ctx.aprovadaPor ?? ctx.pedidoPor,
      conferido.lancamento as Lancamento,
      pedidoDeBaixa(e),
      await hojeNaEmpresa(c),
      ctx.agenteId,
    );
    return { tipo: "baixa" as const, ...b };
  });
  if (feito.tipo === "pedir_aprovacao") return feito;
  await registrar(
    "financeiro.deu_baixa",
    { tipo: "lancamento_financeiro", id: e.lancamentoId },
    { baixaId: feito.baixaId, situacao: feito.situacao },
  );
  return {
    tipo: "feito",
    conteudo: {
      lancamentoId: e.lancamentoId,
      baixaId: feito.baixaId,
      situacao: feito.situacao,
      mensagem:
        feito.situacao === "pago"
          ? "Baixa registrada: o lançamento está pago. Nenhum dinheiro foi enviado."
          : "Baixa parcial registrada: ainda falta uma parte. Nenhum dinheiro foi enviado.",
    },
  };
}
