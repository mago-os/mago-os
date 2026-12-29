/**
 * Regras e aprovações pela tela (M4-03, decisão 0025): ver e mudar as regras de um agente, ver os pedidos, aprovar
 * (podendo editar) ou recusar, e a verificação a cada minuto que vence os pedidos de mais de 24 horas.
 *
 * A ação aprovada roda como o agente: o interno pelas ferramentas dele, com a permissão de quem pediu conferida de
 * novo; o externo pela mesma função do MCP. Antes, o núcleo confere que os parâmetros são os que a pessoa viu.
 */
import {
  type Aprovacao,
  conferir,
  type DeclaracaoDeModulo,
  FERRAMENTAS_INTERNAS,
  FERRAMENTAS_MCP,
  type PapelDeAgente,
  PedidoDeDecisao,
  PedidoDeMudarRegras,
  SITUACOES_DA_APROVACAO,
  type SituacaoDaAprovacao,
} from "@mago-os/contratos";
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type pg from "pg";
import { origemDoPedido } from "../acesso/rotas.ts";
import type { OpcoesDaChave } from "../agentes/chaves.ts";
import {
  buscarAprovacao,
  concluirAprovacao,
  conferenciaDe,
  listarAprovacoes,
  listarRegras,
  mudarRegras,
  podeDecidir,
  registrarDecisao,
  reservarAprovacao,
  resumoDaAcao,
  soltarDaConversa,
} from "../agentes/regras.ts";
import { buscarAgente } from "../agentes/servico.ts";
import { auditar, type DadosDoEvento } from "../auditoria/registrar.ts";
import { criarAviso } from "../avisos/index.ts";
import { anotarEAcordar } from "../conversas/atendimento.ts";
import { comEmpresa, comPessoa } from "../empresa.ts";
import { donoDaAcaoDoAgente } from "../financeiro/agentes.ts";
import { executar, RecusaDaFerramenta } from "../mcp/index.ts";
import { acessoDo, permissoesNaEmpresa, type Verificador } from "../permissoes/verificar.ts";
import { buscarConversa, buscarExecucao, type ExecucaoComInstrucoes, gravarMensagem } from "./dados.ts";
import { executarFerramenta, responsavelDoContexto } from "./ferramentas.ts";
import { registrarPasso } from "./passos.ts";

export interface OpcoesDasAprovacoes {
  verificador: Verificador;
  poolApp: pg.Pool;
  catalogo: Map<string, DeclaracaoDeModulo>;
  opcoesMcp: OpcoesDaChave;
  acordar(empresaId: string, execucaoId: string): void;
}

const naoEncontrado = (r: FastifyReply, o = "Pedido de aprovação") =>
  r.code(404).send({ code: "NAO_ENCONTRADO", message: `${o} não encontrado.` });

/** Executa a ação aprovada como o agente. Devolve o resultado, ou lança RecusaDaFerramenta com o motivo. */
export async function executarAprovado(
  o: Omit<OpcoesDasAprovacoes, "verificador">,
  empresaId: string,
  aprovacao: Aprovacao,
  parametros: Record<string, unknown>,
  log: FastifyRequest["log"],
): Promise<unknown> {
  const feito = await executarComoOAgente(o, empresaId, { ...aprovacao, parametros }, log, {
    aprovada: true,
    aprovadaPor: aprovacao.decididaPor,
  });
  return feito;
}

/** Uma chamada guardada de um agente (a aprovação ou a confirmação falada da M12-15). */
export interface ChamadaGuardada {
  id: string;
  agenteId: string;
  pedidoPor: string;
  execucaoId: string | null;
  tarefaId: string | null;
  acao: string;
  parametros: Record<string, unknown>;
  criadaEm: string;
}

/**
 * Roda a chamada guardada como o agente, com a permissão de quem pediu e a menor das duas (M4-04). aprovada: a regra
 * da ação já foi cumprida (a aprovação). Sem ela (a confirmação falada), as regras valem: o que pede aprovação vai
 * para a aprovação. Devolve o conteúdo, ou lança RecusaDaFerramenta com o motivo.
 */
export async function executarComoOAgente(
  o: Omit<OpcoesDasAprovacoes, "verificador">,
  empresaId: string,
  aprovacao: ChamadaGuardada,
  log: FastifyBaseLogger,
  opcoes: { aprovada?: boolean; aprovadaPor?: string | null },
): Promise<unknown> {
  const { parametros } = aprovacao;
  const agente = await comEmpresa(o.poolApp, empresaId, async (c) => {
    const r = await c.query<{
      id: string;
      nome: string;
      tipo: string;
      papel: PapelDeAgente | null;
      situacao: string;
      responsavel_id: string;
    }>(
      "select id, nome, tipo, papel, situacao, responsavel_id from agentes where id = $1 and empresa_id = empresa_ativa()",
      [aprovacao.agenteId],
    );
    return r.rows[0] ?? null;
  });
  if (!agente || agente.situacao === "desligado") throw new RecusaDaFerramenta("O agente foi desligado.");
  if (agente.tipo === "externo") {
    if (!FERRAMENTAS_MCP.some((f) => f.nome === aprovacao.acao))
      throw new RecusaDaFerramenta("Ação desconhecida.");
    return executar(
      aprovacao.acao as never,
      parametros as never,
      { empresaId, agenteId: agente.id, chaveId: "" },
      o.opcoesMcp,
      { log },
    );
  }
  if (!agente.papel) throw new RecusaDaFerramenta("O agente não é um agente interno.");
  const permissoes = await permissoesNaEmpresa(o.poolApp, aprovacao.pedidoPor, empresaId, o.catalogo);
  if (!permissoes) throw new RecusaDaFerramenta("Quem pediu não está mais ativo na empresa.");
  // A menor das duas também vale na hora de executar o aprovado (M4-04).
  const responsavel = await responsavelDoContexto(
    o.poolApp,
    empresaId,
    agente.responsavel_id,
    aprovacao.pedidoPor,
    o.catalogo,
  );
  if (responsavel === "inativo")
    throw new RecusaDaFerramenta("A pessoa responsável pelo agente não está mais ativa na empresa.");
  // A execução de origem (se ainda existir) dá quem pediu e a conversa; sem ela, uma execução só de contexto, que
  // não vai para o banco (semExecucao: a delegação e a auditoria não citam esse id).
  const origem = aprovacao.execucaoId
    ? await comEmpresa(o.poolApp, empresaId, (c) => buscarExecucao(c, aprovacao.execucaoId as string))
    : null;
  const execucao: ExecucaoComInstrucoes = origem ?? {
    id: aprovacao.id,
    empresaId,
    agenteId: agente.id,
    pedidoPor: aprovacao.pedidoPor,
    origem: "tarefa",
    conversaId: null,
    tarefaId: aprovacao.tarefaId,
    execucaoMaeId: null,
    situacao: "concluida",
    modeloUsado: null,
    leuTextoDeOutros: false,
    passouAoReservaPorque: null,
    resumo: null,
    criadaEm: aprovacao.criadaEm,
    iniciadaEm: aprovacao.criadaEm,
    terminadaEm: aprovacao.criadaEm,
    instrucoes: null,
  };
  const feito = await executarFerramenta(
    {
      poolApp: o.poolApp,
      empresaId,
      agente: { id: agente.id, nome: agente.nome, papel: agente.papel },
      execucao: { ...execucao, pedidoPor: aprovacao.pedidoPor },
      permissoes,
      opcoesMcp: o.opcoesMcp,
      log,
      acordar: (id) => o.acordar(empresaId, id),
      semExecucao: !origem,
      responsavel,
    },
    aprovacao.acao,
    parametros,
    opcoes,
  );
  return feito.conteudo;
}

/** A notícia da decisão na conversa de onde o pedido saiu (do agente interno). */
async function avisarNaConversa(c: pg.PoolClient, aprovacao: Aprovacao, texto: string): Promise<void> {
  if (!aprovacao.execucaoId) return;
  const execucao = await buscarExecucao(c, aprovacao.execucaoId);
  let conversaId = execucao?.conversaId ?? null;
  if (!conversaId && execucao?.execucaoMaeId)
    conversaId = (await buscarExecucao(c, execucao.execucaoMaeId))?.conversaId ?? null;
  const conversa = conversaId ? await buscarConversa(c, conversaId) : null;
  if (conversa)
    await gravarMensagem(c, conversa, { tipo: "sistema" }, texto, {
      tarefas: aprovacao.tarefaId ? [aprovacao.tarefaId] : [],
    });
}

/**
 * O desconto acima do limite (M9-07): a decisão entra na conversa com o cliente como nota interna, e o agente que
 * atende é acordado para avisar o cliente. Uma falha aqui não desfaz a decisão.
 */
async function avisarOClienteDoDesconto(
  o: Omit<OpcoesDasAprovacoes, "verificador">,
  aprovacao: Aprovacao,
  texto: string,
  log: FastifyBaseLogger,
): Promise<void> {
  if (aprovacao.acao !== "oferecer_desconto" || !aprovacao.execucaoId) return;
  const execucaoOrigem = aprovacao.execucaoId;
  const acordar = await comEmpresa(o.poolApp, aprovacao.empresaId, async (c) => {
    const e = await buscarExecucao(c, execucaoOrigem);
    return e?.conversaComContatoId ? anotarEAcordar(c, e.conversaComContatoId, texto) : null;
  }).catch((erro) => {
    log.error({ erro, aprovacaoId: aprovacao.id }, "Aprovação do desconto: o cliente não foi avisado");
    return null;
  });
  if (acordar) o.acordar(aprovacao.empresaId, acordar);
}

const porcentoDo = (a: Aprovacao) => `${Number(a.parametros.descontoPorcento).toLocaleString("pt-BR")}%`;

/** A ferramenta de uma ação (para conferir os parâmetros editados). */
function entradaDa(acao: string, tipo: string) {
  return tipo === "externo"
    ? FERRAMENTAS_MCP.find((f) => f.nome === acao)?.entrada
    : (FERRAMENTAS_INTERNAS.find((f) => f.nome === acao)?.entrada ??
        FERRAMENTAS_MCP.find((f) => f.nome === acao)?.entrada);
}

export function registrarRotasDasAprovacoes(app: FastifyInstance, o: OpcoesDasAprovacoes): void {
  const { verificador, poolApp } = o;

  function naEmpresa<T>(pedido: FastifyRequest, trabalho: (c: pg.PoolClient) => Promise<T>) {
    const { sessao } = acessoDo(pedido);
    return comPessoa(poolApp, sessao.pessoa.id, sessao.empresaId, trabalho);
  }
  const ehAdministrador = (pedido: FastifyRequest) => acessoDo(pedido).permissoes.perfil === "administrador";
  function registrar(
    pedido: FastifyRequest,
    acao: string,
    alvo: { tipo: string; id: string },
    detalhes: Record<string, unknown>,
  ) {
    const { sessao } = acessoDo(pedido);
    return auditar(
      poolApp,
      {
        empresaId: sessao.empresaId,
        ator: { tipo: "pessoa", pessoaId: sessao.pessoa.id },
        acao,
        alvo,
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        detalhes,
      },
      pedido.log,
    );
  }

  // Regras de um agente: todos veem; o administrador muda; o responsável pelo agente só deixa mais restrito.
  app.get(
    "/agentes/:id/regras",
    { preHandler: verificador.exigir("agentes", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const { sessao } = acessoDo(pedido);
      const feito = await naEmpresa(pedido, async (c) => {
        const agente = await buscarAgente(c, id);
        if (!agente) return null;
        return {
          regras: await listarRegras(c, agente),
          podeMudar: ehAdministrador(pedido)
            ? ("tudo" as const)
            : agente.responsavelId === sessao.pessoa.id
              ? ("restringir" as const)
              : ("nada" as const),
        };
      });
      return feito ?? naoEncontrado(resposta, "Agente");
    },
  );

  app.post(
    "/agentes/:id/regras",
    { preHandler: verificador.exigir("agentes", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeMudarRegras, pedido.body);
      if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
      const { sessao } = acessoDo(pedido);
      const administrador = ehAdministrador(pedido);
      const feito = await naEmpresa(pedido, async (c) => {
        const agente = await buscarAgente(c, id, true);
        if (!agente) return { erro: 404 as const };
        if (!administrador && agente.responsavelId !== sessao.pessoa.id) return { erro: 403 as const };
        if (agente.situacao === "desligado") return { erro: 409 as const };
        const m = await mudarRegras(c, agente, r.valor.regras, { pessoaId: sessao.pessoa.id, administrador });
        if ("problema" in m) return { problema: m.problema };
        return { mudou: m.mudou, regras: await listarRegras(c, agente) };
      });
      if ("erro" in feito) {
        if (feito.erro === 404) return naoEncontrado(resposta, "Agente");
        if (feito.erro === 409)
          return resposta
            .code(409)
            .send({ code: "AGENTE_DESLIGADO", message: "Agente desligado não muda mais." });
        return resposta.code(403).send({
          code: "SEM_PERMISSAO",
          message: "Só o administrador e o responsável pelo agente mudam as regras.",
        });
      }
      if ("problema" in feito)
        return resposta.code(400).send({ code: "REGRA_INVALIDA", message: feito.problema });
      for (const m of feito.mudou) await registrar(pedido, "agente.mudou_regra", { tipo: "agente", id }, m);
      return feito.regras;
    },
  );

  // Pedidos de aprovação: quem pediu, o responsável pelo agente e os administradores veem e decidem.
  app.get("/aprovacoes", { preHandler: verificador.exigir("tarefas", "ver") }, async (pedido) => {
    const q = pedido.query as { situacao?: string };
    const situacao = SITUACOES_DA_APROVACAO.includes(q.situacao as SituacaoDaAprovacao)
      ? (q.situacao as SituacaoDaAprovacao)
      : null;
    const { sessao } = acessoDo(pedido);
    return naEmpresa(pedido, (c) => listarAprovacoes(c, sessao.pessoa.id, ehAdministrador(pedido), situacao));
  });

  app.get(
    "/aprovacoes/:id",
    { preHandler: verificador.exigir("tarefas", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const { sessao } = acessoDo(pedido);
      const feito = await naEmpresa(pedido, async (c) => {
        const a = await buscarAprovacao(c, id);
        if (!a || !(await podeDecidir(c, a, sessao.pessoa.id, ehAdministrador(pedido)))) return null;
        const agente = await buscarAgente(c, a.agenteId);
        return {
          ...a,
          agenteNome: agente?.nome ?? "Agente",
          vencida: a.situacao === "pendente" && Date.parse(a.venceEm) <= Date.now(),
        };
      });
      return feito ?? naoEncontrado(resposta);
    },
  );

  app.post(
    "/aprovacoes/:id/decidir",
    { preHandler: verificador.exigir("tarefas", "ver") },
    async (pedido, resposta) => {
      const { id } = pedido.params as { id: string };
      const r = conferir(PedidoDeDecisao, pedido.body);
      if (!r.ok) return resposta.code(400).send({ code: "PEDIDO_INVALIDO", problemas: r.problemas });
      const { sessao } = acessoDo(pedido);
      const feito = await decidirAprovacao(o, {
        empresaId: sessao.empresaId,
        pessoaId: sessao.pessoa.id,
        administrador: ehAdministrador(pedido),
        aprovacaoId: id,
        conferencia: r.valor.conferencia,
        decisao: r.valor.decisao,
        motivo: r.valor.decisao === "recusar" ? r.valor.motivo : undefined,
        parametros: r.valor.decisao === "aprovar" ? r.valor.parametros : undefined,
        origem: origemDoPedido(pedido),
        rastreio: pedido.id,
        log: pedido.log,
      });
      if ("erro" in feito) {
        if (feito.erro === "nao_encontrado") return naoEncontrado(resposta);
        if (feito.erro === "invalido")
          return resposta.code(400).send({ code: "PARAMETROS_INVALIDOS", message: feito.message });
        return resposta.code(409).send({
          code: "PEDIDO_MUDOU",
          message: feito.message ?? "Este pedido já foi decidido ou venceu.",
        });
      }
      return feito.aprovacao;
    },
  );
}

export type OpcoesDeDecidir = Omit<OpcoesDasAprovacoes, "verificador">;

export interface PedidoDeDecidir {
  empresaId: string;
  pessoaId: string;
  administrador: boolean;
  aprovacaoId: string;
  /** A conferência que a pessoa viu (na tela, ou na mensagem do Telegram). */
  conferencia: string;
  decisao: "aprovar" | "recusar";
  motivo?: string | undefined;
  /** Parâmetros editados antes de aprovar (só no app). */
  parametros?: Record<string, unknown> | undefined;
  origem: DadosDoEvento["origem"];
  rastreio: string | null;
  log: FastifyBaseLogger;
}

export type ResultadoDaDecisao =
  | { aprovacao: Aprovacao }
  | { erro: "nao_encontrado" }
  | { erro: "mudou"; message?: string }
  | { erro: "invalido"; message: string };

/**
 * Decide um pedido de aprovação, do app ou do Telegram (M5-04, decisão 0035): o mesmo caminho, a mesma auditoria e os
 * mesmos avisos; muda só a origem. Ao aprovar, a ação roda como o agente, fora da transação do pedido.
 */
export async function decidirAprovacao(o: OpcoesDeDecidir, d: PedidoDeDecidir): Promise<ResultadoDaDecisao> {
  const { poolApp } = o;
  const naEmpresa = <T>(trabalho: (c: pg.PoolClient) => Promise<T>) =>
    comPessoa(poolApp, d.pessoaId, d.empresaId, trabalho);
  const id = d.aprovacaoId;
  const registrar = (acao: string, detalhes: Record<string, unknown>) =>
    auditar(
      poolApp,
      {
        empresaId: d.empresaId,
        ator: { tipo: "pessoa", pessoaId: d.pessoaId },
        acao,
        alvo: { tipo: "aprovacao", id },
        origem: d.origem,
        rastreio: d.rastreio,
        detalhes: { ...detalhes, canal: d.origem.canal },
      },
      d.log,
    );
  const nomeDe = await naEmpresa(async (c) => {
    const p = await c.query<{ nome: string }>("select nome from pessoas where id = $1", [d.pessoaId]);
    return p.rows[0]?.nome ?? "Alguém";
  });
  const peloTelegram =
    d.origem.canal === "telegram" ? " pelo Telegram" : d.origem.canal === "whatsapp" ? " pelo WhatsApp" : "";
  // Decisão 0146: quem pediu confirmou (ou não) na própria conversa: a mensagem é curta e ninguém mais é avisado.
  const naConversa = (a: Aprovacao) => Boolean(a.naConversaAte) && a.pedidoPor === d.pessoaId;

  // 1. Confere o pedido e, ao aprovar, os parâmetros editados; depois troca "pendente" pela decisão numa
  // operação só, para dois cliques ao mesmo tempo não fazerem a ação duas vezes.
  const conferido = await naEmpresa(async (c) => {
    const a = await buscarAprovacao(c, id, true);
    if (!a || !(await podeDecidir(c, a, d.pessoaId, d.administrador)))
      return { erro: "nao_encontrado" as const };
    if (a.situacao !== "pendente" || Date.parse(a.venceEm) <= Date.now()) return { erro: "mudou" as const };
    if (d.conferencia !== a.conferencia)
      return {
        erro: "mudou" as const,
        message: "O pedido mudou desde que você abriu. Abra de novo e confira.",
      };
    // Reembolso e baixa pelo agente (M10-12): quem é dono do reembolso não decide o pedido, nem editado.
    for (const p of d.parametros ? [a.parametros, d.parametros] : [a.parametros])
      if ((await donoDaAcaoDoAgente(c, a.acao, p)) === d.pessoaId)
        return {
          erro: "invalido" as const,
          message: "Esse pedido é sobre um reembolso seu: outra pessoa precisa decidir.",
        };
    if (d.decisao === "recusar") {
      const motivo = d.motivo ?? "Sem motivo.";
      const r = await registrarDecisao(c, a, {
        situacao: "recusada",
        decididaPor: d.pessoaId,
        observacao: motivo,
      });
      if (!r) return { erro: "mudou" as const };
      await avisarNaConversa(
        c,
        a,
        naConversa(a)
          ? `Não feito: ${a.resumo}.`
          : `${nomeDe} recusou${peloTelegram}: ${a.resumo}. Motivo: ${motivo}`,
      );
      return { recusada: r };
    }
    const agente = await buscarAgente(c, a.agenteId);
    const editados = d.parametros;
    let parametros = a.parametros;
    let editada = false;
    if (editados) {
      const formato = entradaDa(a.acao, agente?.tipo ?? "interno");
      if (!formato || !conferir(formato as never, editados).ok)
        return {
          erro: "invalido" as const,
          message: "Os parâmetros editados estão fora do formato da ação.",
        };
      // A tarefa não muda ao aprovar: o pedido, o resumo e a regra são daquela tarefa.
      if (editados.tarefaId !== a.parametros.tarefaId)
        return {
          erro: "invalido" as const,
          message: "Não dá para trocar a tarefa ao aprovar. Recuse e peça de novo.",
        };
      editada = conferenciaDe(editados) !== a.conferencia;
      parametros = editados;
    }
    const resumo = editada ? await resumoDaAcao(c, a.acao, parametros) : a.resumo;
    const reservada = await reservarAprovacao(c, a, { decididaPor: d.pessoaId, parametros, editada, resumo });
    if (!reservada) return { erro: "mudou" as const };
    return { aprovacao: reservada };
  });
  if ("erro" in conferido) return conferido as ResultadoDaDecisao;
  if ("recusada" in conferido) {
    const r = conferido.recusada;
    await registrar("aprovacao.recusou", { acao: r.acao });
    if (!naConversa(r)) await avisarDecisao(o, r, d, `${nomeDe} recusou${peloTelegram}: ${r.resumo}`);
    await avisarOClienteDoDesconto(
      o,
      r,
      `A equipe recusou o desconto de ${porcentoDo(r)}${r.observacao ? ` (${r.observacao})` : ""}. Avise o cliente e siga a negociação sem esse desconto.`,
      d.log,
    );
    return { aprovacao: r };
  }

  // 2. Executa como o agente (fora da transação do pedido) e registra o resultado.
  const { aprovacao } = conferido;
  let resultado: unknown = null;
  let erro: string | null = null;
  try {
    resultado = await executarAprovado(o, d.empresaId, aprovacao, aprovacao.parametros, d.log);
  } catch (e) {
    if (!(e instanceof RecusaDaFerramenta)) {
      d.log.error({ erro: e, aprovacaoId: id }, "Aprovação: a ação falhou");
      erro = "Não foi possível concluir a ação agora.";
    } else erro = e.message;
  }
  const feita = await naEmpresa(async (c) => {
    const r = await concluirAprovacao(c, aprovacao, erro ? { erro } : { resultado });
    await avisarNaConversa(
      c,
      aprovacao,
      naConversa(aprovacao)
        ? erro
          ? `Não deu certo: ${aprovacao.resumo}. ${erro}`
          : `Feito: ${aprovacao.resumo}.`
        : erro
          ? `${nomeDe} aprovou${peloTelegram}, mas não deu certo: ${aprovacao.resumo}. ${erro}`
          : `${nomeDe} aprovou${peloTelegram}: ${aprovacao.resumo}. Feito.`,
    );
    return r;
  });
  // A ação aprovada entra no passo a passo da execução que pediu (ou na atividade do externo na tarefa), numa
  // transação à parte: uma falha aqui não desfaz a conclusão do pedido.
  await comEmpresa(poolApp, d.empresaId, (c) =>
    registrarPasso(c, {
      execucaoId: aprovacao.execucaoId,
      agenteId: aprovacao.agenteId,
      tarefaId: aprovacao.tarefaId,
      tipo: "ferramenta",
      ferramenta: aprovacao.acao,
      entrada: aprovacao.parametros,
      resultado: erro ?? resultado,
      erro: erro !== null,
      aprovacaoId: aprovacao.id,
    }),
  ).catch((e) => d.log.error({ erro: e, aprovacaoId: id }, "Aprovação: o passo não foi registrado"));
  await registrar(erro ? "aprovacao.falhou" : "aprovacao.aprovou", {
    acao: aprovacao.acao,
    editada: aprovacao.editada,
  });
  if (!naConversa(aprovacao))
    await avisarDecisao(
      o,
      aprovacao,
      d,
      `${nomeDe} aprovou${peloTelegram}: ${aprovacao.resumo}${erro ? " (não deu certo)" : ""}`,
    );
  const valor = (resultado as { valorCentavos?: number } | null)?.valorCentavos;
  await avisarOClienteDoDesconto(
    o,
    aprovacao,
    erro
      ? `A equipe aprovou o desconto de ${porcentoDo(aprovacao)}, mas ele não pôde ser aplicado (${erro}). Avise o cliente que a equipe vai responder.`
      : `A equipe aprovou o desconto de ${porcentoDo(aprovacao)}${typeof valor === "number" ? `: o negócio agora vale ${(valor / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " ")}` : ""}. Avise o cliente.`,
    d.log,
  );
  return { aprovacao: feita ?? aprovacao };
}

/**
 * Avisa quem pediu e o responsável pelo agente da decisão (menos quem decidiu). Pelo Telegram (decisão 0035), avisa
 * também quem decidiu e os administradores: uma decisão fora do app sempre aparece no app.
 */
async function avisarDecisao(o: OpcoesDeDecidir, aprovacao: Aprovacao, d: PedidoDeDecidir, texto: string) {
  await comEmpresa(o.poolApp, aprovacao.empresaId, async (c) => {
    const r = await c.query<{ responsavel_id: string }>(
      "select responsavel_id from agentes where id = $1 and empresa_id = empresa_ativa()",
      [aprovacao.agenteId],
    );
    const pessoas = new Set([aprovacao.pedidoPor, r.rows[0]?.responsavel_id]);
    pessoas.delete(d.pessoaId);
    if (d.origem.canal === "telegram" || d.origem.canal === "whatsapp") {
      pessoas.add(d.pessoaId);
      const adms = await c.query<{ pessoa_id: string }>(
        "select pessoa_id from vinculos where empresa_id = empresa_ativa() and situacao = 'ativo' and perfil = 'administrador'",
      );
      for (const a of adms.rows) pessoas.add(a.pessoa_id);
    }
    for (const pessoaId of pessoas)
      if (pessoaId)
        await criarAviso(c, {
          pessoaId,
          tipo: "aprovacao_decidida",
          texto,
          link: `/aprovacoes/${aprovacao.id}`,
        });
  }).catch(() => {});
}

/** Verificação a cada minuto: pedidos de mais de 24 horas vencem (a ação não acontece) e quem pediu é avisado. */
export async function verificarAprovacoesVencidas(
  poolApp: pg.Pool,
  log: { error(obj: unknown, msg?: string): void },
): Promise<number> {
  // Decisão 0146: a confirmação na conversa sem resposta vira pedido comum, e os avisos saem agora.
  const naConversa = await poolApp.query<{ empresa_id: string; aprovacao_id: string }>(
    "select empresa_id, aprovacao_id from aprovacoes_na_conversa_vencidas()",
  );
  for (const v of naConversa.rows)
    await comEmpresa(poolApp, v.empresa_id, (c) => soltarDaConversa(c, v.aprovacao_id)).catch((erro) =>
      log.error({ erro, aprovacaoId: v.aprovacao_id }, "Aprovações: não soltou a confirmação na conversa"),
    );
  const r = await poolApp.query<{ empresa_id: string; aprovacao_id: string }>(
    "select empresa_id, aprovacao_id from aprovacoes_vencidas()",
  );
  for (const v of r.rows) {
    try {
      const vencida = await comEmpresa(poolApp, v.empresa_id, async (c) => {
        const a = await buscarAprovacao(c, v.aprovacao_id, true);
        if (a?.situacao !== "pendente") return null;
        if (!(await registrarDecisao(c, a, { situacao: "vencida", decididaPor: null, observacao: null })))
          return null;
        await avisarNaConversa(c, a, `O pedido venceu sem decisão (24 horas): ${a.resumo}. Nada foi feito.`);
        await criarAviso(c, {
          pessoaId: a.pedidoPor,
          tipo: "aprovacao_decidida",
          texto: `Venceu sem decisão: ${a.resumo}`,
          link: `/aprovacoes/${a.id}`,
        });
        return a;
      });
      if (vencida)
        await auditar(
          poolApp,
          {
            empresaId: v.empresa_id,
            ator: { tipo: "sistema", servico: "aprovacoes" },
            acao: "aprovacao.venceu",
            alvo: { tipo: "aprovacao", id: v.aprovacao_id },
            origem: { canal: "sistema", ip: null, aparelho: null },
            rastreio: null,
            detalhes: { acao: vencida.acao },
          },
          log,
        );
    } catch (erro) {
      log.error({ erro, aprovacaoId: v.aprovacao_id }, "Aprovações: não venceu o pedido");
    }
  }
  return r.rowCount ?? 0;
}
